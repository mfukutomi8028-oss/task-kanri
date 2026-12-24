// Synthetic data only. Reuse the existing dedicated demo emulator config.
// This test loads a generated candidate in the emulator, never production.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {initializeTestEnvironment,assertFails,assertSucceeds} from '@firebase/rules-unit-testing';
import {get,ref,set,update,runTransaction,serverTimestamp} from 'firebase/database';
import {initializeApp,deleteApp} from 'firebase-admin/app';
import {getDatabase} from 'firebase-admin/database';
import {createFirebaseMessagingMutationService} from '../security/messaging-mutation-service.mjs';
import {createFirebaseMessagingConversationService} from '../security/messaging-conversation-service.mjs';
import {createFormalNativeRootId,planFormalTaskCreation} from '../board-recurring-task-v1.mjs';
import {planFormalScheduleBatch} from '../board-schedule-batch-v1.mjs';
import {composeFormalMessagingRules} from '../security/compose-formal-messaging-rules.mjs';
const projectId='demo-task-kanri-native-login',host='127.0.0.1',port=9017;
if(process.env.FIREBASE_DATABASE_EMULATOR_HOST!==host+':'+port||process.env.GCLOUD_PROJECT!==projectId)throw Error('Dedicated native-login demo emulator required');
function pinned(path,expected){
 const raw=readFileSync(new URL(path,import.meta.url));
 const hash=bytes=>createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
 // A Windows checkout may convert line endings; accept only the identical LF blob.
 const bytes=hash(raw)===expected?raw:Buffer.from(raw.toString('utf8').replace(/\r\n/g,'\n'),'utf8');
 assert.equal(hash(bytes),expected,'Reviewed Rules source changed; review before composing');
 return JSON.parse(bytes.toString('utf8'));
}
const rules=JSON.stringify(composeFormalMessagingRules(
 pinned('../security/database.rules.firebase-native-login-v1.candidate.json','0e0629404b4231bf90836514267e77d7e46e5ec3'),
 pinned('../security/database.rules.messaging.candidate.json','520f2bb8755d45017e64b46f4b6eddb3cf23e2aa')));
const room='room-a',p='p_'+'1'.repeat(32),q='p_'+'2'.repeat(32),g='group_g_'+'3'.repeat(32),msg='msg_'+p+'_q_'+'4'.repeat(32);
const root='messagingV1/'+room,access='messagingAccessV1/'+room,board='boardAccessV1/'+room,roster='messagingRosterV1/'+room;
const control=root+'/control/'+g,message=root+'/messages/'+g+'/'+msg,personal=root+'/personal/'+p+'/'+g+'/1000/preferences/favorite';
const member=(displayName,role='viewer')=>({displayName,role,approved:true});
const binding=(uid,personId,displayName)=>({uid,roomId:room,personId,displayName,approved:true,active:true});
const body={id:msg,senderId:p,createdAt:2000,revision:1,body:'Synthetic message',sendDigest:'a'.repeat(64)};
const group={id:g,roomId:room,kind:'group',status:'active',revision:1,createdAt:1000,updatedAt:1000,title:'Synthetic group',members:{[p]:{active:true,joinedAt:1000,role:'owner'},[q]:{active:true,joinedAt:1000,role:'member'}}};
const seed={messagingControlV1:{enabled:true},boardAccessV1:{[room]:{alice:member('Alice'),bob:member('Bob','editor'),unbound:member('Unbound'),stale:member('Alice'),outsider:member('Outside')}},messagingRosterV1:{[room]:{revision:1,people:{[p]:{displayName:'Alice'},[q]:{displayName:'Bob'}}}},messagingAccessV1:{[room]:{alice:binding('alice',p,'Alice'),bob:binding('bob',q,'Bob'),stale:binding('stale',p,'Alice'),outsider:binding('outsider',q,'Bob')}},messagingV1:{[room]:{control:{[g]:group},messages:{[g]:{[msg]:body}},personal:{[p]:{[g]:{'1000':{preferences:{favorite:false}}}}}}}};
test('formal messaging direct Rules candidate; server commits are bound to current membership',{timeout:120000},async t=>{
 const env=await initializeTestEnvironment({projectId,database:{host,port,rules}});
 try{
  const admin=fn=>env.withSecurityRulesDisabled(ctx=>fn(ctx.database()));
  const at=(ctx,path)=>path?ref(ctx.database(),path):ref(ctx.database());
  const formal=(uid,extra={})=>env.authenticatedContext(uid,{email_verified:true,firebase:{sign_in_provider:'password'},...extra});
  const a=formal('alice'),b=formal('bob'),u=formal('unbound');
  const reset=()=>admin(db=>set(ref(db),seed));
  const patch=(path,value)=>admin(db=>set(ref(db,path),value));
  await t.test('verified viewer may read own binding and joined messages and write own preference',async()=>{
   await reset();await assertSucceeds(get(at(a,access+'/alice')));await assertSucceeds(get(at(a,control)));await assertSucceeds(get(at(a,message)));await assertSucceeds(get(at(b,message)));await assertSucceeds(set(at(a,personal),true));
   assert.equal((await get(at(a,personal))).val(),true);await assertFails(set(at(b,personal),false));
   const missing=await assertSucceeds(get(at(u,access+'/unbound')));assert.equal(missing.exists(),false);await assertFails(get(at(u,message)));
  });
  await t.test('anonymous, unverified, unrelated and conflicting identities cannot read or write messaging data',async()=>{
   await reset();const denied=[env.unauthenticatedContext(),formal('alice',{firebase:{sign_in_provider:'anonymous'}}),formal('alice',{email_verified:false}),formal('missing'),formal('outsider')];
   for(const ctx of denied){await assertFails(get(at(ctx,message)));await assertFails(set(at(ctx,personal),true));}
   await assertFails(get(at(b,access+'/alice')));await assertFails(get(at(a,'messagingV1/room-b/messages/'+g+'/'+msg)));
   for(const path of ['',root,root+'/messages',root+'/messages/'+g,access,roster])await assertFails(get(at(a,path)));
   await assertFails(set(at(a,board+'/alice/approved'),true));await assertFails(set(at(a,access+'/alice/active'),true));
  });
  await t.test('membership, binding and roster revocation are checked at subsequent read and write boundaries',async()=>{
   for(const [path,value] of [[board+'/alice/approved',false],[board+'/alice/role','unknown'],[board+'/alice/displayName','Other'],[access+'/alice/active',false],[access+'/alice/approved',false],[roster+'/people/'+p+'/displayName','Other'],[control+'/members/'+p+'/active',false],[control+'/members/'+p+'/joinedAt',2000],['messagingControlV1/enabled',false]]){
    await reset();await assertSucceeds(get(at(a,message)));await assertSucceeds(set(at(a,personal),true));await patch(path,value);
    await assertFails(get(at(a,message)));await assertFails(set(at(a,personal),false));
   }
  });
  const messageClaim={workboardMessageMutationV1:true,roomId:room,conversationId:g,personId:p,joinedAt:1000,messageId:msg};
  const controlClaim={workboardConversationMutationV1:true,roomId:room,conversationId:g,personId:p,rosterRevision:1};
  const edited={...body,revision:2,body:'Edited'},renamed={...group,revision:2,updatedAt:2000};
  // Same namespace as the Rules environment; this demo URL reaches only loopback.
  const options={projectId,databaseURL:'http://'+host+':'+port+'?ns='+projectId};let serial=0;
  async function withServer(override,operation){
   const app=initializeApp({...options,...(override?{databaseAuthVariableOverride:override}:{})},'formal-messaging-'+ ++serial);
   try{return await operation(getDatabase(app));}finally{await deleteApp(app);}
  }
  const as=(uid,token)=>operation=>withServer({uid,token},operation);
  const denied=promise=>assert.rejects(promise,/permission.denied/i);
  await t.test('no browser token can commit a message or conversation, even if it carries a mutation claim',async()=>{
   await reset();
   for(const ctx of [a,b,formal('alice',messageClaim),formal('alice',controlClaim),env.authenticatedContext('alice',messageClaim),env.authenticatedContext('alice',controlClaim)]){
    await assertFails(set(at(ctx,message),edited));await assertFails(set(at(ctx,control),renamed));
   }
   await assertFails(runTransaction(at(a,message),()=>edited,{applyLocally:false}));
   await admin(async db=>{assert.deepEqual((await get(ref(db,message))).val(),body);assert.deepEqual((await get(ref(db,control))).val(),group);});
  });
  await t.test('a server claim commits only its own exact message or conversation row',async()=>{
   await reset();
   await as('alice',messageClaim)(async db=>{
    await denied(db.ref(control).set(renamed));await denied(db.ref(personal).set(true));await denied(db.ref(access+'/alice').get());await denied(db.ref(message.replace(msg,'msg_'+p+'_q_'+'5'.repeat(32))).set(body));
    await db.ref(message).set(edited);
   });
   await as('alice',controlClaim)(async db=>{await denied(db.ref(message).set({...edited,revision:3}));await db.ref(control).set(renamed);});
   await as('bob',messageClaim)(db=>denied(db.ref(message).set({...edited,revision:3})));
   await as('alice',{...messageClaim,...controlClaim})(db=>denied(db.ref(message).set({...edited,revision:3})));
  });
  await t.test('every revocation is enforced at the commit itself, not only before it',async()=>{
   await as('alice',messageClaim)(m=>as('alice',controlClaim)(async c=>{
    for(const [path,value] of [[board+'/alice',null],[board+'/alice/approved',false],[board+'/alice/role','unknown'],[board+'/alice/displayName','Other'],[access+'/alice/active',false],[access+'/alice/approved',false],[access+'/alice/personId',q],[access+'/alice/displayName','Other'],[roster+'/people/'+p,null],[roster+'/people/'+p+'/displayName','Other'],['messagingControlV1/enabled',false]]){
     await reset();await patch(path,value);await denied(m.ref(message).set(edited));await denied(c.ref(control).set(renamed));await denied(m.ref(message).get());
    }
    for(const [path,value] of [[control+'/members/'+p+'/active',false],[control+'/members/'+p+'/joinedAt',1500],[control+'/status','archived']]){await reset();await patch(path,value);await denied(m.ref(message).set(edited));}
    await reset();await patch(roster+'/revision',2);await denied(c.ref(control).set(renamed));
   }));
  });
  await t.test('real message and conversation services commit through the scoped Admin SDK and stop on revocation in flight',async()=>{
   let beforeCommit=async()=>{};
   const withActorDatabase=(override,operation)=>withServer(override,async db=>{await beforeCommit();return operation(db);});
   const auth={verifyIdToken:async()=>({uid:'alice'})};
   const saved=path=>admin(db=>get(ref(db,path)).then(snapshot=>{stored=snapshot.val();}));let stored;
   await withServer(null,async database=>{
    const mutation=createFirebaseMessagingMutationService({auth,database,withActorDatabase,digestKey:new Uint8Array(32).fill(7)});
    const request=command=>mutation.mutate({token:'synthetic',roomId:room,conversationId:g,expectedPersonId:p,command});
    const input=text=>({body:text,refs:[],attachmentIds:[],replyTo:null});
    await reset();const sent=await request({type:'send',requestId:'q_'+'a'.repeat(32),input:input('Formal message')});assert.equal(sent.status,'sent',JSON.stringify(sent));
    const row=root+'/messages/'+g+'/'+sent.id;assert.equal((await get(at(b,row))).val().body,'Formal message');
    assert.equal((await request({type:'edit',messageId:sent.id,expectedRevision:1,input:input('Corrected')})).status,'ok');await saved(row);assert.equal(stored.body,'Corrected');
    assert.equal((await request({type:'remove',messageId:sent.id,expectedRevision:2})).status,'ok');await saved(row);assert.equal(stored.body,undefined);assert.ok(stored.deletedAt>0);
    // Approval is withdrawn after the service's own check, right before its commit.
    beforeCommit=()=>patch(board+'/alice/approved',false);
    assert.equal((await request({type:'send',requestId:'q_'+'b'.repeat(32),input:input('Must not be stored')})).status,'forbidden');
    await saved(root+'/messages/'+g+'/msg_'+p+'_q_'+'b'.repeat(32));assert.equal(stored,null);
    beforeCommit=async()=>{};await reset();
    const conversations=createFirebaseMessagingConversationService({auth,database,withActorDatabase}),own='self_'+p;
    const open=()=>conversations.execute({token:'synthetic',roomId:room,conversationId:own,expectedPersonId:p,command:{type:'openSelf'}});
    const opened=await open();assert.equal(opened.status,'ok',JSON.stringify(opened));await saved(root+'/control/'+own);assert.equal(stored.kind,'self');
    await patch(root+'/control/'+own,null);beforeCommit=()=>patch(board+'/alice/displayName','Other');
    assert.equal((await open()).status,'forbidden');await saved(root+'/control/'+own);assert.equal(stored,null);
   });
  });
  // Bob is an editor and a member of the group; a link needs a brand-new own record.
  const links=root+'/recordLinks/',link=(extra={})=>({conversationId:g,messageId:msg,createdBy:q,createdAt:serverTimestamp(),...extra});
  const scope={status:'bound',role:'editor',roomId:room,uid:'bob',displayName:'Bob'};
  const newTask=(id,extra={})=>({id,title:'Synthetic '+id,assignee:'Bob',status:'未着手',priority:'中',category:'IT',recurrence:'none',recurrenceRule:{interval:1,nth:'1',weekday:0,monthDay:1,anchorDate:'',occurrenceDate:'',seriesId:'',endMode:'count',count:4,endDate:'',generatedCount:0},pinned:false,completedAt:0,revision:1,createdAt:3000,updatedAt:3000,createdBy:'Bob',updatedBy:'Bob',...extra});
  const taskPatch=id=>{const plan=planFormalTaskCreation({scope,roomId:room,task:newTask(id)});assert.equal(plan.ok,true,plan.error);return plan.patch;};
  const shared=async()=>{await reset();await patch('rooms/'+room,{tasks:{existing:newTask('existing')},taskRecurrenceHistoryV1:{version:1},taskRefsV1Meta:{version:1,complete:true,initialTaskCount:1,initialScheduleCount:0,initialLinkedSchedules:0,initialLinkedTaskReferences:0}});};
  await t.test('a record link is created only together with the own new record',async()=>{
   await shared();const id=createFormalNativeRootId(),own=links+'task/'+id;
   await assertFails(set(at(b,own),link()));await assertFails(set(at(b,links+'task/existing'),link()));
   await assertFails(update(at(b),{...taskPatch(createFormalNativeRootId()),[own]:link()}));
   await assertSucceeds(update(at(b),{...taskPatch(id),[own]:link()}));
   const stored=(await get(at(a,own))).val();assert.deepEqual({...stored,createdAt:0},{conversationId:g,messageId:msg,createdBy:q,createdAt:0});assert.ok(Number.isSafeInteger(stored.createdAt));
   for(const value of [null,link(),link({messageId:msg.replace(/4/g,'5')})])await assertFails(set(at(b,own),value));
   await assertFails(get(at(u,own)));
  });
  await t.test('a refused link stores neither the link nor the record',async()=>{
   const id=createFormalNativeRootId(),attempt=(ctx,value,type='task')=>assertFails(update(at(ctx),{...taskPatch(id),[links+type+'/'+id]:value}));
   await shared();
   for(const value of [link({createdBy:p}),link({createdAt:3000}),link({extra:true}),link({messageId:msg.replace(/4/g,'5')}),link({conversationId:'self_'+p}),link({conversationId:g+'/members'}),{conversationId:g,messageId:msg,createdBy:q}])await attempt(b,value);
   await attempt(b,link(),'memo');await attempt(b,link(),'schedule');await attempt(a,link({createdBy:p}));await attempt(u,link());
   for(const [path,value] of [[control+'/members/'+q+'/active',false],[control+'/members/'+q+'/joinedAt',2000],[control+'/status','archived'],[message,{...body,body:null,deletedAt:2500}],[access+'/bob/active',false],[roster+'/people/'+q+'/displayName','Other'],['messagingControlV1/enabled',false]]){await shared();await patch(path,value);await attempt(b,link());
    // Control: only the link was refused; the same record saves without it.
    await assertSucceeds(update(at(b),taskPatch(id)));}
   await shared();
   await attempt(b,link({createdBy:p}));
   await admin(async db=>{assert.equal((await get(ref(db,'rooms/'+room+'/tasks/'+id))).exists(),false);assert.equal((await get(ref(db,links+'task'))).exists(),false);});
  });
  await t.test('a schedule batch and all its links commit together, up to the batch limit',async()=>{
   const plan=count=>{
    const series='native-batch-v1-series'+count,base={title:'Synthetic',assignee:'Bob',category:'IT',location:'',memo:'',relatedTaskId:''};
    const day=i=>new Date(Date.UTC(2027,0,1+i)).toISOString().slice(0,10);
    const items=Array.from({length:count},(_,i)=>({...base,id:'s-'+count+'-'+i,startAt:day(i)+'T01:00:00.000Z',endAt:day(i)+'T02:00:00.000Z',revision:0,recurrenceSeriesId:series,recurrenceDate:day(i),createdBy:'Bob',updatedBy:'Bob',createdAt:3000+i,updatedAt:3000+i}));
    const result=planFormalScheduleBatch({scope,sourceIsDraft:true,source:{...base,id:'draft-source',revision:0,startAt:day(0)+'T01:00:00.000Z',endAt:day(0)+'T02:00:00.000Z'},items});assert.equal(result.ok,true,result.error);
    return {patch:result.patch,links:Object.fromEntries(items.map(item=>[links+'schedule/'+item.id,link()]))};
   };
   await shared();const three=plan(3),[first,...rest]=Object.keys(three.links);
   await assertFails(update(at(b),{...three.patch,...three.links,[first]:link({createdBy:p})}));
   await admin(async db=>assert.equal((await get(ref(db,'rooms/'+room+'/schedules'))).exists(),false));
   await assertSucceeds(update(at(b),{...three.patch,...three.links}));assert.equal(rest.length,2);
   const full=plan(200);await assertSucceeds(update(at(b),{...full.patch,...full.links}));
   await admin(async db=>assert.equal((await get(ref(db,links+'schedule'))).size,203));
  });
 }finally{await env.cleanup();}
});
