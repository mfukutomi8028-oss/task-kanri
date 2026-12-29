import {loginClaims,loginOf} from './board-access.mjs';
import {createCompanyBindingReader,readApprovedMessagingActor} from './messaging-authorization.mjs';
// Server-side orchestration. Persistence must enforce the exact supplied actor,
// membership epoch and record at commit time, not just before a transaction.
import {messagingBudgetDecision} from './messaging-budget.mjs';
import {mayPost} from './messaging-conversation-commands.mjs';
import {createMessagingMessageCommands} from './messaging-message-commands.mjs';
import {createFirebaseMessagingActivityPublisher} from './messaging-activity-publisher.mjs';
import {isConversationId,isMessageId,isMessagingRoomId,isMessagingTimestamp,isPersonId,messageIdFor,validateRoomMessageInput} from '../workspace-messaging-core.js';
const record=v=>v!==null&&typeof v==='object'&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
const requestFields=new Set(['token','roomId','conversationId','command','expectedPersonId']);
const commandFields={send:['type','requestId','input'],edit:['type','messageId','expectedRevision','input'],remove:['type','messageId','expectedRevision']};
const fail=status=>({status});
// Log only fixed categories. Exception messages, stacks, paths, tokens and
// payloads can contain confidential data and are never passed to the sink.
function report(diagnostic,stage,error=null){
  if(typeof diagnostic!=='function')return;
  try{
    const code=error?.code, name=error?.name, message=typeof error?.message==='string'?error.message:'';
    let kind='unavailable';
    if(code==='ERR_INVALID_ARG_TYPE'||code==='ERR_INVALID_ARG_VALUE')kind='invalid-argument';
    else if(/permission.denied/i.test(String(code??message)))kind='permission-denied';
    else if(/Invalid scoped database actor/.test(message))kind='invalid-scope';
    else if(/Scoped database capacity reached/.test(message))kind='capacity';
    else if(/not implemented|not supported/i.test(message))kind='unsupported';
    else if(/read.only|not extensible|Cannot assign to/i.test(message))kind='immutable-value';
    else if(/undefined|null/.test(message)&&name==='TypeError')kind='missing-value';
    else if(name==='TypeError')kind='type-error';
    else if(name==='ReferenceError')kind='reference-error';
    else if(name==='RangeError')kind='range-error';
    else if(error!==null)kind='exception';
    diagnostic({stage,kind});
  }catch(_){/* Observability must not change the result. */}
}

export function createMessagingMutationService({verifyToken,readBinding,readControl,transactMessage,digestKey,clock=Date.now,publishActivity=null,claimAttachments=null,reserveSend=null,acquireAttachmentLease=null,diagnostic=null,reportTiming=null}={}){
  if([verifyToken,readBinding,readControl,transactMessage,clock].some(fn=>typeof fn!=='function')||publishActivity!==null&&typeof publishActivity!=='function'||claimAttachments!==null&&typeof claimAttachments!=='function'||reserveSend!==null&&typeof reserveSend!=='function'||acquireAttachmentLease!==null&&typeof acquireAttachmentLease!=='function')throw new TypeError('Trusted mutation adapters required');
  if(reportTiming!==null&&typeof reportTiming!=='function')throw new TypeError('Invalid mutation timing reporter');
  // Bound timing records per warm service. All labels are fixed and no request
  // data, paths, identifiers or exceptions are included in the record.
  let timingWindow=-Infinity,timingCount=0;
  function claimTiming(){
    if(!reportTiming)return null;
    const now=performance.now();
    if(now-timingWindow>=60000){timingWindow=now;timingCount=0;}
    return timingCount++<30?now:null;
  }
  const commands=createMessagingMessageCommands({digestKey});
  async function authorize(token,roomId,conversationId){
    const actor=await readApprovedMessagingActor({token,roomId,verifyToken,readBinding});
    if(!actor)return null;
    const {uid,personId,login}=actor;
    const control=await readControl({roomId,conversationId});
    const member=control?.members?.[personId];
    if(control?.status!=='active'||member?.active!==true||!isMessagingTimestamp(member.joinedAt))return null;
    return {uid,login,roomId,conversationId,personId,joinedAt:member.joinedAt,members:control.members,controlRevision:control.revision,mayPost:mayPost(control,personId)};
  }
  // Re-check of an access that authorize() already granted in this request.
  // The first check stays sequential (no control read before an approved
  // binding). Here the person is known, so the binding and the conversation
  // control are read together (one round trip instead of two). The decision
  // equals authorize() followed by the uid, person and join-time comparison:
  // the binding is judged first, so a revoked binding is denied even when the
  // control read fails, and a control read error only matters after a valid
  // binding (as when control was read afterwards).
  async function stillAuthorized(token,roomId,conversationId,access){
    let identity;
    try{identity=await verifyToken(token);}catch(_){return false;}
    if(identity?.uid!==access.uid)return false;
    const [bindingRead,controlRead]=await Promise.allSettled([readBinding({roomId,uid:access.uid,login:loginOf(identity)}),readControl({roomId,conversationId})]);
    if(bindingRead.status==='rejected')throw bindingRead.reason;
    const binding=bindingRead.value;
    if(!binding||typeof binding!=='object'||Array.isArray(binding)||binding.uid!==access.uid||binding.roomId!==roomId
      ||binding.approved!==true||binding.active!==true||binding.personId!==access.personId)return false;
    if(controlRead.status==='rejected')throw controlRead.reason;
    const control=controlRead.value;
    const member=control?.members?.[access.personId];
    return control?.status==='active'&&member?.active===true&&member.joinedAt===access.joinedAt;
  }
  // Starts an operation now and always settles (sync throws become rejections).
  const start=operation=>{try{return Promise.resolve(operation());}catch(error){return Promise.reject(error);}};
  async function mutate(request){
    if(!record(request)||Object.keys(request).some(k=>!requestFields.has(k)))return fail('invalid');
    const {token,roomId,conversationId,command,expectedPersonId}=request;
    if(typeof token!=='string'||token.length<1||token.length>16384||!isMessagingRoomId(roomId)||!isConversationId(conversationId)||expectedPersonId!==undefined&&!isPersonId(expectedPersonId)||!record(command)||typeof command.type!=='string'||!Object.hasOwn(commandFields,command.type)||Object.keys(command).some(k=>!commandFields[command.type].includes(k)))return fail('invalid');
    const type=command.type;
    let clean;
    try{
      if(type==='send'){
        if(typeof command.requestId!=='string'||!/^q_[0-9a-f]{32}$/.test(command.requestId))return fail('invalid');
        clean={type,requestId:command.requestId,input:validateRoomMessageInput(command.input,roomId)};
      }else{
        if(!isMessageId(command.messageId)||!Number.isSafeInteger(command.expectedRevision)||command.expectedRevision<1)return fail('invalid');
        clean={type,messageId:command.messageId,expectedRevision:command.expectedRevision};
        if(type==='edit')clean.input=validateRoomMessageInput(command.input,roomId);
      }
    }catch(_){return fail('invalid');}
    const started=claimTiming(),stageMs=started===null?null:{};
    async function measured(label,operation){
      const begin=performance.now();
      try{return await operation();}finally{stageMs[label]=Math.round(performance.now()-begin);}
    }
    const timed=(label,operation)=>stageMs===null?operation():measured(label,operation);
    let stage='authorize',releaseAttachmentLease=null;
    try{
      const access=await timed('authorize',()=>authorize(token,roomId,conversationId));
      if(!access||expectedPersonId!==undefined&&access.personId!==expectedPersonId)return fail('forbidden');
      stage='prepare';
      const messageId=type==='send'?messageIdFor(access.personId,clean.requestId):clean.messageId;
      if(!messageId.startsWith('msg_'+access.personId+'_')||type==='send'&&!access.mayPost)return fail('forbidden');
      if(type==='send'&&reserveSend){
        stage='send-budget';
        const budget=messagingBudgetDecision(await timed('sendBudget',()=>reserveSend(access.personId)));
        if(budget.status!=='ok')return budget;
      }
      const now=clock();if(!isMessagingTimestamp(now)||now<=access.joinedAt)return fail('conflict');
      const {members,controlRevision,mayPost:_mayPost,...actor}=access;
      const requested=clean.input?.confirmationRequested===true;
      if(requested&&(!Number.isSafeInteger(controlRevision)||controlRevision<1))return fail('unavailable');
      if(type==='send'&&clean.input.attachmentIds.length){
        stage='attachment-claim';
        if(!claimAttachments)return fail('unavailable');
        const proposed=commands.apply(null,clean,{...access,now,active:true,conversationStatus:'active'});
        if(proposed.status!=='sent')return fail(proposed.status);
        const claim={roomId,conversationId,personId:access.personId,joinedAt:access.joinedAt,requestId:clean.requestId,messageId,attachmentIds:clean.input.attachmentIds};
        if(acquireAttachmentLease){
          const lease=await timed('attachmentLease',()=>acquireAttachmentLease(claim));
          if(lease?.status!=='ok'||typeof lease.release!=='function')return fail('unavailable');
          releaseAttachmentLease=lease.release;
        }
        const claimed=await timed('attachmentClaim',()=>claimAttachments(claim));
        if(claimed?.status!=='ok')return fail(['invalid','conflict','forbidden'].includes(claimed?.status)?claimed.status:claimed?.status==='expired'?'conflict':'unavailable');
        if(!await timed('attachmentReauthorize',()=>stillAuthorized(token,roomId,conversationId,access)))return fail('forbidden');
      }
      stage='transact';
      const scope=Object.freeze({...actor,messageId,...(requested?{controlRevision}:{})});
      const result=await timed('transaction',()=>transactMessage(scope,current=>commands.apply(current,clean,{...access,now,active:true,conversationStatus:'active'}),timed));
      if(result?.status!=='ok'){if(result?.status!=='forbidden')report(diagnostic,'transact-result');return fail(result?.status==='forbidden'?'forbidden':'unavailable');}
      stage='result';
      const decision=result.decision;
      const success=type==='send'&&decision?.status==='sent'&&decision.id===messageId?{status:'sent',id:messageId}:type!=='send'&&decision?.status==='ok'&&decision.message?.id===messageId?{status:'ok',message:decision.message}:null;
      // The message is already committed. A failed invalidation must not
      // change its outcome or invite a duplicate send. An idempotent send
      // retry also republishes the signal after a lost response or write.
      // The signal and the final re-check are independent (the signal carries no
      // data and is published for a committed message either way), so they run
      // together. Both settle before any answer is returned.
      const publishing=success&&publishActivity
        ?start(()=>timed('publishActivity',()=>publishActivity({roomId,conversationId}))).then(value=>value?.status!=='ok',()=>true)
        :Promise.resolve(false);
      stage='reauthorize';
      const [activity,latest]=await Promise.allSettled([publishing,start(()=>timed('reauthorize',()=>stillAuthorized(token,roomId,conversationId,access)))]);
      if(latest.status==='rejected')throw latest.reason;
      const activityPending=activity.status!=='fulfilled'||activity.value===true;
      if(!latest.value)return fail('forbidden');
      if(success)return activityPending?{...success,activityPending:true}:success;
      if(!['invalid','conflict','forbidden'].includes(decision?.status))report(diagnostic,'decision-result');
      return fail(['invalid','conflict','forbidden'].includes(decision?.status)?decision.status:'unavailable');
    }catch(error){report(diagnostic,stage,error);return fail('unavailable');}
    finally{
      if(releaseAttachmentLease)try{
        if((await timed('attachmentRelease',releaseAttachmentLease))?.status!=='ok')report(diagnostic,'attachment-fence-release');
      }catch(error){report(diagnostic,'attachment-fence-release',error);}
      if(stageMs!==null){
        try{Promise.resolve(reportTiming({command:type,stageMs,totalMs:Math.round(performance.now()-started)})).catch(()=>{});}catch(_){/* Diagnostics cannot affect a request. */}
      }
    }
  }
  return Object.freeze({mutate});
}

// The factory must create a server-only Admin database instance with this exact
// databaseAuthVariableOverride and dispose it after the callback. Never mint a
// client authentication token containing this reserved service scope.
/**
 * @param {{
 *   auth:any, database:any, withActorDatabase:any, digestKey:Uint8Array, clock?:()=>number,
 *   claimAttachments?:any, reserveSend?:any, acquireAttachmentLease?:any,
 *   diagnostic?:((event:{stage:string,kind:string})=>void)|null,
 *   reportTiming?:((event:{command:string,stageMs:Record<string,number>,totalMs:number})=>unknown)|null
 * }} options
 */
export function createFirebaseMessagingMutationService({auth,database,withActorDatabase,digestKey,clock,claimAttachments=null,reserveSend=null,acquireAttachmentLease=null,diagnostic=null,reportTiming=null}={}){
  if(typeof auth?.verifyIdToken!=='function'||typeof database?.ref!=='function'||typeof withActorDatabase!=='function')throw new TypeError('Scoped Firebase adapters required');
  const read=async path=>(await database.ref(path).get()).val();
  return createMessagingMutationService({digestKey,clock,claimAttachments,reserveSend,acquireAttachmentLease,diagnostic,reportTiming,publishActivity:createFirebaseMessagingActivityPublisher({database}),
    verifyToken:token=>auth.verifyIdToken(token,true),
    readBinding:createCompanyBindingReader(database),
    readControl:({roomId,conversationId})=>read('messagingV1/'+roomId+'/control/'+conversationId),
    async transactMessage(scope,decide,timed){
      const override={uid:scope.uid,token:{...loginClaims(scope.login),workboardMessageMutationV1:true,roomId:scope.roomId,conversationId:scope.conversationId,personId:scope.personId,joinedAt:scope.joinedAt,messageId:scope.messageId,...(scope.controlRevision===undefined?{}:{controlRevision:scope.controlRevision})}};
      let stage='scoped-app';
      try{
        return await withActorDatabase(override,async db=>{
          stage='scoped-read';
          const ref=db.ref('messagingV1/'+scope.roomId+'/messages/'+scope.conversationId+'/'+scope.messageId);
          const listener=()=>{};let decision;
          ref.on('value',listener,()=>{});
          try{
            await timed('scopedRead',()=>ref.once('value'));
            stage='scoped-transaction';
            const result=await timed('scopedTransaction',()=>ref.transaction(current=>{
              try{decision=decide(current);return decision.changed?decision.record:undefined;}
              catch(error){report(diagnostic,'scoped-decision',error);throw error;}
            },undefined,false));
            if(!decision||decision.changed&&!result.committed){report(diagnostic,'scoped-abort');return fail('unavailable');}
            stage='scoped-release';
            return {status:'ok',decision};
          }finally{ref.off('value',listener);}
        });
      }catch(error){const denied=/permission.denied/i.test(String(error?.code??error?.message??''));if(!denied)report(diagnostic,stage,error);return fail(denied?'forbidden':'unavailable');}
    }
  });
}
