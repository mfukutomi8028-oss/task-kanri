// Isolated browser transport. The server still owns authorization and paths.
// No cookies, client-selected room paths, or persistent record/draft cache.
import {validStatusSettingsList,validPersonalStatusSettingsIntent,projectPersonalStatusSettingsWriteAck,statusSettingsWriteBodyLimit,stagedTaskDefaultStatuses,validStagedTaskTransitionStatus,sameStagedTaskStatus} from '../../security/staged-status-settings-contract.mjs';
const unknown=()=>({status:'indeterminate',retrySameRequestId:true});
const statuses=new Map([['updated',200],['applied',200],['already-applied',200],['invalid-request',400],['unauthenticated',401],['forbidden',403],['conflict',409],['unavailable',503],['indeterminate',503]]);
// The server validates the deterministic create key against the authenticated UID.
// The browser accepts only the lifecycle ACK contract, not a generic HTTP 200.
function lifecycleResult(intent,result){
  if(['applied','already-applied','updated'].includes(result?.status)){
    const creating=intent.kind==='create';
    if(result.status==='updated'||Object.keys(result).length!==3||
      !Number.isSafeInteger(result.revision)||result.revision!==(creating?1:intent.expectedRevision+1)||
      typeof result.taskKey!=='string'||(creating?!/^formalTask_[0-9a-f]{64}$/.test(result.taskKey):result.taskKey!==intent.taskKey))return unknown();
    return result;
  }
  return result;
}
const stickyRequestId=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(value)&&!['constructor','prototype','__proto__'].includes(value);
const digestHex=async value=>Array.from(new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),b=>b.toString(16).padStart(2,'0')).join('');
async function stickyResult(intent,result){
  if(!['applied','already-applied','updated'].includes(result?.status))return result;
  if(result.status==='updated'||Object.keys(result).length!==2||typeof result.noteId!=='string'||
    !/^[A-Za-z0-9_-]{1,128}$/.test(result.noteId)||['constructor','prototype','__proto__'].includes(result.noteId))return unknown();
  // The server also checks this deterministic identity. No record content,
  // aggregate revision, or client-selected ownership belongs in a sticky ACK.
  const expected=intent.kind==='create'?'formalNote_'+await digestHex(intent.requestId):intent.noteId;
  return result.noteId===expected?result:unknown();
}
async function scheduleResult(uid,intent,result){
  if(!['applied','already-applied','updated'].includes(result?.status))return result;
  const creating=intent.kind==='create';
  if(result.status==='updated'||Object.keys(result).length!==3||
    !Number.isSafeInteger(result.revision)||result.revision!==(creating?1:intent.expectedRevision+1)||typeof result.scheduleId!=='string')return unknown();
  const expected=creating?'formalSchedule_'+await digestHex(JSON.stringify([uid,intent.requestId])):intent.scheduleId;
  return result.scheduleId===expected?result:unknown();
}
const unavailable=()=>({status:'unavailable'});
const readStatuses=new Map([['ok',200],['ready',200],['not-in-use',200],['invalid-request',400],['unauthenticated',401],['forbidden',403],['conflict',409],['unreviewed',409],['over-limit',409],['unavailable',503]]);
const exact=(value,keys)=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
const scopeKeys=['uid','roomId','displayName','role','canWriteShared'];
const scheduleLabel=value=>typeof value==='string'&&value.length>0&&value.length<=64&&value.trim()===value&&!/[\u0000-\u001f\u007f]/.test(value);
const scheduleKey=value=>typeof value==='string'&&value.length>0&&new TextEncoder().encode(value).length<=768&&!/[.#$\/\[\]\u0000-\u001f\u007f]/.test(value)&&!['constructor','prototype','__proto__'].includes(value);
const scheduleRevision=value=>Number.isSafeInteger(value)&&value>=0&&value<Number.MAX_SAFE_INTEGER;
const scheduleRelationValid=intent=>!Object.hasOwn(intent??{},'relation')||
  (['create','update'].includes(intent.kind)&&exact(intent.relation,['taskId','expectedTaskRevision'])&&
    (intent.relation.taskId===''?intent.relation.expectedTaskRevision===null:scheduleKey(intent.relation.taskId)&&scheduleRevision(intent.relation.expectedTaskRevision)));
// The browser checks the exact wire shape before any async credential work;
// the trusted planner still owns semantic validation and configured labels.
const compositeValueKeys=['title','description','assignee','category','status','priority','dueDate','dueTime','requester','tags','checklist','pinned','recurrence'];
const wireRecord=(value,keys)=>exact(value,keys)&&Reflect.ownKeys(value).length===keys.length;
const denseList=(value,max)=>Array.isArray(value)&&value.length<=max&&Reflect.ownKeys(value).length===value.length+1&&Array.from({length:value.length},(_,i)=>Object.hasOwn(value,i)).every(Boolean);
function compositeCommandValid(intent){
  if(!wireRecord(intent,['kind','requestId','scheduleId','expectedScheduleRevision','values'])||intent.kind!=='create-from-schedule'||!stickyRequestId(intent.requestId)||!scheduleKey(intent.scheduleId)||!scheduleRevision(intent.expectedScheduleRevision))return false;
  const v=intent.values;
  return wireRecord(v,compositeValueKeys)&&compositeValueKeys.filter(key=>!['tags','checklist','pinned'].includes(key)).every(key=>typeof v[key]==='string')&&
    typeof v.pinned==='boolean'&&denseList(v.tags,20)&&v.tags.every(item=>typeof item==='string'&&item.length<=64)&&
    denseList(v.checklist,40)&&v.checklist.every(item=>wireRecord(item,['text','done'])&&typeof item.text==='string'&&item.text.length<=200&&typeof item.done==='boolean');
}
async function compositeResult(uid,intent,result){
  if(!['applied','already-applied','updated'].includes(result?.status))return exact(result,['status'])||exact(result,['status','retrySameRequestId'])&&result.status==='indeterminate'&&result.retrySameRequestId===true?result:unknown();
  if(result.status==='updated'||!exact(result,['status','taskKey','revision','scheduleId','scheduleRevision'])||result.revision!==1||result.scheduleId!==intent.scheduleId||result.scheduleRevision!==intent.expectedScheduleRevision+1)return unknown();
  const expected='formalTask_'+await digestHex(JSON.stringify([uid,intent.requestId]));
  return result.taskKey===expected?result:unknown();
}
const scheduleInstant=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value;
function scheduleChoiceList(values,max){
  return Array.isArray(values)&&values.length>0&&values.length<=max&&values.every(scheduleLabel)&&
    new Set(values.map(value=>value.normalize('NFKC').toLowerCase().replace(/\s+/g,''))).size===values.length;
}
function scheduleReadResult(body,scope,intent){
  if(body?.status!=='ok')return exact(body,['status'])&&readStatuses.has(body.status)?body:unavailable();
  const field=intent===undefined?'options':'review';
  if(!exact(body,['status','scope',field])||!exact(body.scope,scopeKeys)||scopeKeys.some(key=>body.scope[key]!==scope[key]))return unavailable();
  if(field==='options'){
    const value=body.options;
    return value===null||exact(value,['assignees','categories'])&&scheduleChoiceList(value.assignees,501)&&scheduleChoiceList(value.categories,500)?{status:'ok',options:value}:unavailable();
  }
  const value=body.review;
  if(intent.kind==='delete')return exact(value,['status'])&&value.status==='eligible'?{status:'ok',review:{status:'eligible'}}:unavailable();
  if(exact(value,['status','conflicts'])&&value.status==='clear'&&Array.isArray(value.conflicts)&&!value.conflicts.length)return {status:'ok',review:value};
  if(!exact(value,['status','conflicts','confirmation'])||value.status!=='overlap'||typeof value.confirmation!=='string'||! /^[0-9a-f]{64}$/.test(value.confirmation)||
    !Array.isArray(value.conflicts)||value.conflicts.length<1||value.conflicts.length>500)return unavailable();
  const assignee=intent.assignment?.assignee??(intent.kind==='create'?scope.displayName:value.conflicts[0]?.assignee);
  if(!scheduleLabel(assignee)||!value.conflicts.every((row,i)=>exact(row,['id','revision','title','startAt','endAt','assignee'])&&scheduleKey(row.id)&&row.id!==intent.scheduleId&&
    (!i||value.conflicts[i-1].id<row.id)&&scheduleRevision(row.revision)&&typeof row.title==='string'&&row.title.trim().length>0&&row.title.length<=80&&
    row.assignee===assignee&&scheduleInstant(row.startAt)&&scheduleInstant(row.endAt)&&row.startAt<row.endAt&&row.startAt<intent.endAt&&row.endAt>intent.startAt))return unavailable();
  return {status:'ok',review:value};
}
// A review request has no approval; a write must carry exactly the captured
// confirmation. Both are checked before asynchronous credential lookup.
function taskDeletionCommandValid(intent,approved){
  return wireRecord(intent,['kind','requestId','taskKey','expectedRevision',...(approved?['scheduleUnlinkApproval']:[])])&&intent.kind==='delete'&&stickyRequestId(intent.requestId)&&scheduleKey(intent.taskKey)&&scheduleRevision(intent.expectedRevision)&&
    (!approved||typeof intent.scheduleUnlinkApproval==='string'&&/^[0-9a-f]{64}$/.test(intent.scheduleUnlinkApproval));
}
function taskDeletionReadResult(body,scope,intent,mixed=false){
  if(body?.status!=='ok')return exact(body,['status'])&&readStatuses.has(body.status)?body:unavailable();
  if(!exact(body,['status','scope','review'])||!exact(body.scope,scopeKeys)||scopeKeys.some(key=>body.scope[key]!==scope[key]))return unavailable();
  const value=body.review,task=value?.task;
  const title=(text,max)=>typeof text==='string'&&text.length<=max&&text.trim().length>0;
  if(!exact(value,['status','task','schedules','confirmation',...(mixed?['knowledge']:[])])||value.status!=='eligible'||typeof value.confirmation!=='string'||!/^[0-9a-f]{64}$/.test(value.confirmation)||
    !exact(task,['id','title','revision'])||task.id!==intent.taskKey||task.revision!==intent.expectedRevision||!title(task.title,120)||
    !denseList(value.schedules,50)||!value.schedules.every((row,i)=>exact(row,['id','title','startAt','endAt','revision'])&&scheduleKey(row.id)&&(!i||value.schedules[i-1].id<row.id)&&scheduleRevision(row.revision)&&title(row.title,80)&&scheduleInstant(row.startAt)&&scheduleInstant(row.endAt)&&row.startAt<row.endAt))return unavailable();
  if(mixed&&(!denseList(value.knowledge,1)||!value.knowledge.every(row=>wireRecord(row,['id','title','revision'])&&formalKnowledgeKey(row.id)&&knowledgeLabel(row.title,120)&&knowledgeRevision(row.revision))||!Number.isSafeInteger(intent.expectedRevision+1+value.knowledge.length)))return unavailable();
  return {status:'ok',review:value};
}
function approvedTaskDeletionResult(intent,result){
  if(['applied','already-applied','updated'].includes(result?.status))return lifecycleResult(intent,result);
  return exact(result,['status'])&&statuses.has(result.status)&&result.status!=='indeterminate'||exact(result,['status','retrySameRequestId'])&&result.status==='indeterminate'&&result.retrySameRequestId===true?result:unknown();
}
// New commands are captured before async auth; keep the trusted server as the
// authority for provenance, dependencies, and mutation. Browser-side checks
// prevent accidental malformed requests and false success on invalid replies.
const formalTaskKey=value=>typeof value==='string'&&/^formalTask_[0-9a-f]{64}$/.test(value);
const formalKnowledgeKey=value=>typeof value==='string'&&/^formalKnowledge_[0-9a-f]{64}$/.test(value);
const knowledgeRevision=value=>Number.isSafeInteger(value)&&value>0&&value<Number.MAX_SAFE_INTEGER;
const knowledgeBody=(value,max)=>typeof value==='string'&&value.length<=max&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\uD800-\uDFFF]/u.test(value);
const knowledgeLabel=(value,max)=>knowledgeBody(value,max)&&value.length>0&&value.trim()===value&&!/[\t\r\n\u2028\u2029]/u.test(value);
const knowledgeFields=['title','summary','symptom','action','checkpoint'];
const validKnowledgeValues=v=>wireRecord(v,knowledgeFields)&&knowledgeLabel(v.title,120)&&knowledgeBody(v.summary,2000)&&knowledgeBody(v.symptom,2000)&&knowledgeBody(v.action,2000)&&knowledgeBody(v.checkpoint,8192);
export function validKnowledgeCommand(intent){
  if(!intent||!['create','edit','unlink'].includes(intent.kind))return false;
  const creating=intent.kind==='create',unlinking=intent.kind==='unlink';
  const keys=['kind','requestId','taskKey','expectedTaskRevision',...(creating?[]:['knowledgeId','expectedKnowledgeRevision']),...(unlinking?[]:['values'])];
  if(!wireRecord(intent,keys)||!stickyRequestId(intent.requestId)||!formalTaskKey(intent.taskKey)||!knowledgeRevision(intent.expectedTaskRevision)||!creating&&(!formalKnowledgeKey(intent.knowledgeId)||!knowledgeRevision(intent.expectedKnowledgeRevision)))return false;
  const v=intent.values;
  return unlinking||validKnowledgeValues(v);
}
const validKnowledgeDetailQuery=value=>wireRecord(value,['taskKey','expectedTaskRevision'])&&formalTaskKey(value.taskKey)&&knowledgeRevision(value.expectedTaskRevision);
function knowledgeDetailReadResult(body,scope,intent){
  if(body?.status!=='ok')return exact(body,['status'])&&readStatuses.has(body.status)?body:unavailable();
  if(!wireRecord(body,['status','scope','detail'])||!wireRecord(body.scope,scopeKeys)||!sameKnowledgeScope(scope,body.scope))return unavailable();
  const d=body.detail,k=d?.knowledge;
  if(!wireRecord(d,['taskKey','taskRevision','knowledge','actions'])||d.taskKey!==intent.taskKey||d.taskRevision!==intent.expectedTaskRevision||!denseList(d.actions,2))return unavailable();
  if(k===null){
    if(d.actions.length>1||d.actions.length===1&&d.actions[0]!=='create')return unavailable();
  }else{
    if(!wireRecord(k,['id','revision','values'])||!formalKnowledgeKey(k.id)||!knowledgeRevision(k.revision)||k.revision>500||!validKnowledgeValues(k.values))return unavailable();
    const allowed=k.revision===500?['unlink']:['edit','unlink'];
    if(d.actions.length!==allowed.length||allowed.some((action,i)=>action!==d.actions[i]))return unavailable();
  }
  return {status:'ok',detail:Object.freeze({taskKey:d.taskKey,taskRevision:d.taskRevision,knowledge:k===null?null:Object.freeze({id:k.id,revision:k.revision,values:Object.freeze({...k.values})}),actions:Object.freeze([...d.actions])})};
}
function captureKnowledgeScope(scope){
  if(!scope||!stickyRequestId(scope.uid)||!stickyRequestId(scope.roomId)||!knowledgeLabel(scope.displayName,64)||!['editor','admin'].includes(scope.role)||scope.canWriteShared!==true)return null;
  return Object.fromEntries(scopeKeys.map(key=>[key,scope[key]]));
}
const sameKnowledgeScope=(a,b)=>Boolean(a&&b&&scopeKeys.every(key=>a[key]===b[key]));
const validMixedReviewCommand=intent=>taskDeletionCommandValid(intent,false)&&formalTaskKey(intent.taskKey)&&knowledgeRevision(intent.expectedRevision);
const validWriteError=result=>exact(result,['status'])&&['invalid-request','unauthenticated','forbidden','conflict','unavailable'].includes(result.status)||exact(result,['status','retrySameRequestId'])&&result.status==='indeterminate'&&result.retrySameRequestId===true;
export async function knowledgeWriteResult(scope,intent,result){
  if(!['applied','already-applied'].includes(result?.status))return validWriteError(result)?result:unknown();
  const creating=intent.kind==='create';
  if(!wireRecord(result,['status','taskKey','taskRevision','knowledgeId','knowledgeRevision'])||result.taskKey!==intent.taskKey||result.taskRevision!==intent.expectedTaskRevision+1||result.knowledgeRevision!==(creating?1:intent.expectedKnowledgeRevision+1))return unknown();
  const expected=creating?'formalKnowledge_'+await digestHex(JSON.stringify(['knowledge-create-key-v1',scope.roomId,scope.uid,intent.requestId])):intent.knowledgeId;
  return result.knowledgeId===expected?result:unknown();
}
function mixedWriteResult(intent,expectedRevision,result){
  if(!['applied','already-applied'].includes(result?.status))return validWriteError(result)?result:unknown();
  return wireRecord(result,['status','taskKey','revision'])&&result.taskKey===intent.taskKey&&result.revision===expectedRevision?result:unknown();
}
function freezeMixedReview(value){
  return Object.freeze({...value,task:Object.freeze({...value.task}),schedules:Object.freeze(value.schedules.map(row=>Object.freeze({...row}))),knowledge:Object.freeze(value.knowledge.map(row=>Object.freeze({...row})))});
}
export function createFormalBoardTransport({auth,sdk,guard,roomId,fetcher=fetch}={}){
  async function request(path,token,intent,scheduleRead=false){
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),6000);
    try{
      const headers={authorization:'Bearer '+token};
      const options={method:'POST',credentials:'omit',cache:'no-store',headers,signal:controller.signal};
      if(intent!==undefined){headers['content-type']='application/json';options.body=JSON.stringify(intent);}
      const response=await fetcher(path,options);
      if(scheduleRead){
        const body=await response.json();
        return body&&readStatuses.get(body.status)===response.status?body:unavailable();
      }
      if(intent!==undefined){
        const body=await response.json();
        return body&&statuses.get(body.status)===response.status?body:unknown();
      }
      if(response.status===401||response.status===403)return null;
      if(!response.ok)throw Error('Formal read unavailable');
      return await response.json();
    }finally{clearTimeout(timer);}
  }
  const userFor=scope=>scope.roomId===roomId&&auth.currentUser?.uid===scope.uid&&auth.currentUser.isAnonymous===false&&!guard.isPending()?auth.currentUser:null;
  async function credentialFor(user,scope){
    const credential=await sdk.getIdTokenResult(user,false);
    return userFor(scope)===user&&credential.signInProvider==='password'&&credential.claims?.sub===scope.uid&&credential.claims?.email_verified===true&&typeof credential.token==='string'&&credential.token?credential.token:null;
  }
  const validSettingsScope=scope=>scope&&stickyRequestId(scope.uid)&&stickyRequestId(scope.roomId)&&
    typeof scope.displayName==='string'&&Boolean(scope.displayName.trim())&&scope.displayName.length<=64&&
    ['viewer','editor','admin'].includes(scope.role)&&scope.canWriteShared===(scope.role!=='viewer');

  const sharedStatusBodyLimit=131072;
  const customStatus=value=>validStagedTaskTransitionStatus(value)&&!stagedTaskDefaultStatuses.includes(value);
  function validSharedStatusIntent(intent,withConfirmation=false){
    const kind=intent?.kind;
    const keys=kind==='rename-shared'
      ?['kind','requestId','baseline','status','nextStatus']
      :kind==='delete-shared'
        ?['kind','requestId','baseline','status','replacementStatus']:[];
    if(!keys.length)return false;
    if(withConfirmation)keys.push('confirmation');
    if(!exact(intent,keys)||!stickyRequestId(intent.requestId)||!validStatusSettingsList(intent.baseline)||
      !customStatus(intent.status)||!intent.baseline.includes(intent.status))return false;
    const target=kind==='rename-shared'?intent.nextStatus:intent.replacementStatus;
    if(!validStagedTaskTransitionStatus(target)||target==='完了'||target===intent.status)return false;
    if(kind==='rename-shared'){
      if(!customStatus(target)||intent.baseline.some(value=>sameStagedTaskStatus(value,target)))return false;
    }else if(!intent.baseline.includes(target))return false;
    return !withConfirmation||typeof intent.confirmation==='string'&&/^[0-9a-f]{64}$/.test(intent.confirmation);
  }
  async function reviewSharedStatusRetirement(scope,intent,isCurrent){
    try{
      if(typeof isCurrent!=='function'||!isCurrent()||!validSettingsScope(scope)||scope.canWriteShared!==true||
        !['editor','admin'].includes(scope.role)||!validSharedStatusIntent(intent,false))return unavailable();
      scope=Object.fromEntries(scopeKeys.map(key=>[key,scope[key]]));
      const encoded=JSON.stringify(intent);
      if(new TextEncoder().encode(encoded).length>sharedStatusBodyLimit)return unavailable();
      intent=JSON.parse(encoded);
      if(!validSharedStatusIntent(intent,false))return unavailable();
      const user=userFor(scope);if(!user)return unavailable();
      const token=await credentialFor(user,scope);
      if(!token||!isCurrent()||userFor(scope)!==user)return unavailable();
      const body=await request('/formal/shared-status-review',token,intent,true);
      if(!isCurrent()||userFor(scope)!==user)return unavailable();
      if(exact(body,['status'])&&body.status==='not-in-use')return {status:'not-in-use'};
      const target=intent.kind==='rename-shared'?intent.nextStatus:intent.replacementStatus;
      if(exact(body,['status','count','targetStatus','confirmation'])&&body.status==='ready'&&
        Number.isSafeInteger(body.count)&&body.count>=1&&body.count<=50&&body.targetStatus===target&&
        typeof body.confirmation==='string'&&/^[0-9a-f]{64}$/.test(body.confirmation))
        return {status:'ready',count:body.count,targetStatus:body.targetStatus,confirmation:body.confirmation};
      if(exact(body,['status'])&&['invalid-request','unauthenticated','forbidden','conflict','unreviewed','over-limit','unavailable'].includes(body.status))return body;
      return unavailable();
    }catch{return unavailable();}
  }
  async function writeSharedStatusRetirement(scope,intent,isCurrent){
    let dispatched=false;
    try{
      if(typeof isCurrent!=='function'||!isCurrent()||!validSettingsScope(scope)||scope.canWriteShared!==true||
        !['editor','admin'].includes(scope.role)||!validSharedStatusIntent(intent,true))return unavailable();
      scope=Object.fromEntries(scopeKeys.map(key=>[key,scope[key]]));
      const encoded=JSON.stringify(intent);
      if(new TextEncoder().encode(encoded).length>sharedStatusBodyLimit)return unavailable();
      intent=JSON.parse(encoded);
      if(!validSharedStatusIntent(intent,true))return unavailable();
      const user=userFor(scope);if(!user)return unavailable();
      const token=await credentialFor(user,scope);
      if(!token||!isCurrent()||userFor(scope)!==user)return unavailable();
      dispatched=true;
      const result=await request('/formal/shared-status-retirement',token,intent);
      if(!isCurrent()||userFor(scope)!==user)return unknown();
      if(exact(result,['status','requestId','count'])&&
        ['applied','already-applied'].includes(result.status)&&result.requestId===intent.requestId&&
        Number.isSafeInteger(result.count)&&result.count>=1&&result.count<=50)return result;
      if(exact(result,['status'])&&['invalid-request','unauthenticated','forbidden','conflict','unavailable'].includes(result.status))return result;
      return unknown();
    }catch{return dispatched?unknown():unavailable();}
  }
  async function readStatusSettings(scope,isCurrent){
    try{
      if(typeof isCurrent!=='function'||!isCurrent()||!validSettingsScope(scope))return unavailable();
      scope=Object.fromEntries(scopeKeys.map(key=>[key,scope[key]]));
      const user=userFor(scope);if(!user)return unavailable();
      const token=await credentialFor(user,scope);
      if(!token||!isCurrent()||userFor(scope)!==user)return unavailable();
      const body=await request('/formal/status-settings',token,undefined,true);
      if(!isCurrent()||userFor(scope)!==user)return unavailable();
      if(body?.status!=='ok')return exact(body,['status'])&&['invalid-request','unauthenticated','forbidden','unavailable'].includes(body.status)?body:unavailable();
      if(!exact(body,['status','scope','settings'])||!exact(body.scope,scopeKeys)||scopeKeys.some(key=>body.scope[key]!==scope[key]))return unavailable();
      if(body.settings===null)return {status:'ok',settings:null};
      if(!exact(body.settings,['statuses'])||!validStatusSettingsList(body.settings.statuses))return unavailable();
      return {status:'ok',settings:{statuses:[...body.settings.statuses]}};
    }catch{return unavailable();}
  }
  // No automatic retry: the caller must keep the immutable request ID
  // and show an uncertain result only after dispatch if authority changes.
  async function writeStatusSettings(scope,intent,isCurrent){
    let dispatched=false;
    try{
      if(typeof isCurrent!=='function'||!isCurrent()||!validSettingsScope(scope)||!validPersonalStatusSettingsIntent(intent))return unavailable();
      scope=Object.fromEntries(scopeKeys.map(key=>[key,scope[key]]));
      const encoded=JSON.stringify(intent);
      if(new TextEncoder().encode(encoded).length>statusSettingsWriteBodyLimit)return unavailable();
      intent=JSON.parse(encoded);
      if(!validPersonalStatusSettingsIntent(intent))return unavailable();
      const user=userFor(scope);if(!user)return unavailable();
      const token=await credentialFor(user,scope);
      if(!token||!isCurrent()||userFor(scope)!==user)return unavailable();
      dispatched=true;
      const result=await request('/formal/status-settings-write',token,intent);
      if(!isCurrent()||userFor(scope)!==user)return unknown();
      const ack=projectPersonalStatusSettingsWriteAck(intent,result);
      return ack??(validWriteError(result)?result:unknown());
    }catch{return dispatched?unknown():unavailable();}
  }
  async function readSchedule(scope,intent,isCurrent,deleting=false){
    try{
      if(typeof isCurrent!=='function'||!isCurrent()||scope?.canWriteShared!==true||!['editor','admin'].includes(scope.role))return unavailable();
      scope={...scope};
      if(deleting){
        // Capture only an exact delete command. This is a read, never an
        // authorization grant, reservation or a substitute for the writer.
        const valid=value=>exact(value,['kind','requestId','scheduleId','expectedRevision'])&&value.kind==='delete'&&stickyRequestId(value.requestId)&&scheduleKey(value.scheduleId)&&scheduleRevision(value.expectedRevision);
        if(!valid(intent))return unavailable();
        intent=JSON.parse(JSON.stringify(intent));
        if(!valid(intent))return unavailable();
      }else if(intent!==undefined){
        if(!scheduleRelationValid(intent))return unavailable();
        intent=JSON.parse(JSON.stringify(intent));
        if(!scheduleRelationValid(intent))return unavailable();
        if(!['create','update'].includes(intent?.kind)||!stickyRequestId(intent.requestId)||Object.hasOwn(intent,'overlapApproval')||
          (intent.kind==='update'&&(!scheduleKey(intent.scheduleId)||!scheduleRevision(intent.expectedRevision))))return unavailable();
      }
      const user=userFor(scope);if(!user)return unavailable();
      const token=await credentialFor(user,scope);
      if(!token||!isCurrent()||userFor(scope)!==user)return unavailable();
      const body=await request(deleting?'/formal/schedule-delete-review':intent===undefined?'/formal/schedule-options':'/formal/schedule-review',token,intent,true);
      return isCurrent()&&userFor(scope)===user?scheduleReadResult(body,scope,intent):unavailable();
    }catch{return unavailable();}
  }
  async function reviewTaskDeletion(scope,intent,isCurrent){
    try{
      if(typeof isCurrent!=='function'||!isCurrent()||scope?.canWriteShared!==true||!['editor','admin'].includes(scope.role)||!taskDeletionCommandValid(intent,false))return unavailable();
      scope={...scope};intent=JSON.parse(JSON.stringify(intent));
      if(!taskDeletionCommandValid(intent,false))return unavailable();
      const user=userFor(scope);if(!user)return unavailable();
      const token=await credentialFor(user,scope);
      if(!token||!isCurrent()||userFor(scope)!==user)return unavailable();
      const body=await request('/formal/task-delete-review',token,intent,true);
      return isCurrent()&&userFor(scope)===user?taskDeletionReadResult(body,scope,intent):unavailable();
    }catch{return unavailable();}
  }
  // In-memory only, keyed by the exact immutable review handed to the UI.
  // No raw approval is accepted from the caller, no token is retained, and
  // a copied/forged review is not usable. The server still rechecks consent.
  const mixedReviews=new WeakMap();
  async function reviewTaskDeletionV2(scope,intent,isCurrent){
    try{
      if(typeof isCurrent!=='function'||!isCurrent()||!validMixedReviewCommand(intent))return unavailable();
      scope=captureKnowledgeScope(scope);if(!scope)return unavailable();
      intent=JSON.parse(JSON.stringify(intent));if(!validMixedReviewCommand(intent))return unavailable();
      const user=userFor(scope);if(!user)return unavailable();
      const token=await credentialFor(user,scope);
      if(!token||!isCurrent()||userFor(scope)!==user)return unavailable();
      const body=await request('/formal/task-delete-review-v2',token,intent,true);
      if(!isCurrent()||userFor(scope)!==user)return unavailable();
      const checked=taskDeletionReadResult(body,scope,intent,true);
      if(checked.status!=='ok')return checked;
      const review=freezeMixedReview(checked.review);
      mixedReviews.set(review,{scope,user,isCurrent,intent:Object.freeze({...intent,effectsApproval:review.confirmation}),expectedRevision:intent.expectedRevision+1+review.knowledge.length,pending:false});
      return {status:'ok',review};
    }catch{return unavailable();}
  }
  async function writeReviewedTaskDeletionV2(scope,review,isCurrent){
    let entry,dispatched=false,locked=false;
    try{
      if(typeof isCurrent!=='function'||!isCurrent()||!review||typeof review!=='object')return unavailable();
      scope=captureKnowledgeScope(scope);entry=mixedReviews.get(review);
      if(!entry||entry.pending||!sameKnowledgeScope(scope,entry.scope)||!entry.isCurrent()||userFor(scope)!==entry.user)return unavailable();
      entry.pending=true;locked=true;
      const current=()=>isCurrent()&&entry.isCurrent()&&userFor(scope)===entry.user;
      const token=await credentialFor(entry.user,scope);
      if(!token||!current())return unavailable();
      dispatched=true;
      const result=await request('/formal/task-delete-v2',token,entry.intent);
      if(!current())return unknown();
      return mixedWriteResult(entry.intent,entry.expectedRevision,result);
    }catch{return dispatched?unknown():unavailable();}
    finally{if(locked)entry.pending=false;}
  }
  async function readKnowledgeDetail(scope,intent,isCurrent){
    try{
      if(typeof isCurrent!=='function'||!isCurrent()||!validKnowledgeDetailQuery(intent))return unavailable();
      scope=captureKnowledgeScope(scope);if(!scope)return unavailable();
      intent=JSON.parse(JSON.stringify(intent));if(!validKnowledgeDetailQuery(intent))return unavailable();
      const user=userFor(scope);if(!user)return unavailable();
      const token=await credentialFor(user,scope);
      if(!token||!isCurrent()||userFor(scope)!==user)return unavailable();
      const body=await request('/formal/knowledge-detail',token,intent,true);
      return isCurrent()&&userFor(scope)===user?knowledgeDetailReadResult(body,scope,intent):unavailable();
    }catch{return unavailable();}
  }
  async function writeKnowledge(scope,intent,isCurrent){
    let dispatched=false;
    try{
      if(typeof isCurrent!=='function'||!isCurrent()||!validKnowledgeCommand(intent))return unavailable();
      scope=captureKnowledgeScope(scope);if(!scope)return unavailable();
      const encoded=JSON.stringify(intent);
      if(new TextEncoder().encode(encoded).length>131072)return unavailable();
      intent=JSON.parse(encoded);if(!validKnowledgeCommand(intent))return unavailable();
      const user=userFor(scope);if(!user)return unavailable();
      const token=await credentialFor(user,scope);
      if(!token||!isCurrent()||userFor(scope)!==user)return unavailable();
      dispatched=true;
      const result=await request('/formal/knowledge-write',token,intent);
      if(!isCurrent()||userFor(scope)!==user)return unknown();
      const checked=await knowledgeWriteResult(scope,intent,result);
      return isCurrent()&&userFor(scope)===user?checked:unknown();
    }catch{return dispatched?unknown():unavailable();}
  }
  return Object.freeze({
    reviewTaskDeletion,
    reviewTaskDeletionV2,
    writeReviewedTaskDeletionV2,
    readKnowledgeDetail,
    writeKnowledge,
    readStatusSettings,
    writeStatusSettings,
    reviewSharedStatusRetirement,
    writeSharedStatusRetirement,
    readScheduleOptions:(scope,isCurrent)=>readSchedule(scope,undefined,isCurrent),
    reviewSchedule:(scope,intent,isCurrent)=>intent===undefined?Promise.resolve(unavailable()):readSchedule(scope,intent,isCurrent),
    reviewScheduleDeletion:(scope,intent,isCurrent)=>readSchedule(scope,intent,isCurrent,true),
    async readAccess({uid,roomId:scope,token}){
      if(scope!==roomId)return null;
      const body=await request('/formal/access',token);
      return body?.status==='bound'&&body.session?.uid===uid&&body.session.roomId===scope?body.session:null;
    },
    async readBoard(scope){
      const user=userFor(scope);if(!user)return null;
      const token=await credentialFor(user,scope);if(!token)return null;
      const body=await request('/formal/board',token);
      return userFor(scope)===user&&body?.status==='ok'?body.board:null;
    },
    async writeBoard(scope,route,intent,isCurrent){
      try{
        if(!['task-edit','todo-write','task-lifecycle','sticky-write','schedule-write'].includes(route)||typeof isCurrent!=='function'||!isCurrent())return {status:'unavailable'};
        const lifecycle=route==='task-lifecycle',sticky=route==='sticky-write',schedule=route==='schedule-write';
        const composite=lifecycle&&intent?.kind==='create-from-schedule';
        const approvedDelete=lifecycle&&Object.hasOwn(intent??{},'scheduleUnlinkApproval');
        if(approvedDelete){
          if(!taskDeletionCommandValid(intent,true))return unavailable();
          intent=JSON.parse(JSON.stringify(intent));scope={...scope};
          if(!taskDeletionCommandValid(intent,true))return unavailable();
        }
        // Preserve the exact command across async credential/response checks.
        if(composite){
          if(!compositeCommandValid(intent))return unavailable();
          const encoded=JSON.stringify(intent);
          if(new TextEncoder().encode(encoded).length>131072)return unavailable();
          intent=JSON.parse(encoded);scope={...scope};
          if(!compositeCommandValid(intent))return unavailable();
        }
        if(schedule){
          if(!scheduleRelationValid(intent))return unavailable();
          intent=JSON.parse(JSON.stringify(intent));
          if(!scheduleRelationValid(intent))return unavailable();
          if(scope.canWriteShared!==true||!['editor','admin'].includes(scope.role)||!['create','update','delete'].includes(intent?.kind)||!stickyRequestId(intent.requestId)||
            (intent.kind!=='create'&&(typeof intent.scheduleId!=='string'||!intent.scheduleId||!Number.isSafeInteger(intent.expectedRevision)||intent.expectedRevision<0||intent.expectedRevision>=Number.MAX_SAFE_INTEGER)))return {status:'unavailable'};
        }
        if(sticky&&(!['viewer','editor','admin'].includes(scope.role)||!['create','update','move','delete'].includes(intent?.kind)||!stickyRequestId(intent.requestId)))return {status:'unavailable'};
        if(lifecycle&&(scope.canWriteShared!==true||!['editor','admin'].includes(scope.role)||!['create','status','delete','create-from-schedule'].includes(intent?.kind)))return {status:'unavailable'};
        const user=userFor(scope);if(!user)return {status:'unavailable'};
        const token=await credentialFor(user,scope);
        if(!token||!isCurrent()||userFor(scope)!==user)return {status:'unavailable'};
        const result=await request('/formal/'+route,token,intent);
        if(!isCurrent()||userFor(scope)!==user)return unknown();
        if(sticky){
          const checked=await stickyResult(intent,result);
          return isCurrent()&&userFor(scope)===user?checked:unknown();
        }
        if(schedule){
          const checked=await scheduleResult(user.uid,intent,result);
          return isCurrent()&&userFor(scope)===user?checked:unknown();
        }
        if(composite){
          const checked=await compositeResult(user.uid,intent,result);
          return isCurrent()&&userFor(scope)===user?checked:unknown();
        }
        if(approvedDelete)return approvedTaskDeletionResult(intent,result);
        return lifecycle?lifecycleResult(intent,result):result;
      }catch{return unknown();}
    }
  });
}
