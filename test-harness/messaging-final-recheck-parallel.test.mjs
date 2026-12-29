// Latency: final re-checks of an already authorized actor run their independent
// reads together; first authorizations stay sequential (no store read before an
// approved binding). Result precedence is unchanged. Synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createFirebaseMessagingMutationService as createFirebaseMessagingMutationServiceRaw} from '../security/messaging-mutation-service.mjs';
import {createMessagingDirectoryService} from '../security/messaging-directory-service.mjs';
import {createMessagingConversationService} from '../security/messaging-conversation-service.mjs';
import {withCompanyMember} from './messaging-company-fixture.mjs';
const createFirebaseMessagingMutationService=withCompanyMember(createFirebaseMessagingMutationServiceRaw);

const personId='p_'+'a'.repeat(32),peer='p_'+'b'.repeat(32),roomId='roomA',conversationId='dm_'+personId+'_'+peer;
const requestId='q_'+'c'.repeat(32),messageId='msg_'+personId+'_'+requestId,uid='uidA';
const binding=()=>({uid,roomId,personId,approved:true,active:true});
const control=()=>({id:conversationId,roomId,kind:'direct',status:'active',revision:3,createdAt:900,updatedAt:1000,members:{[personId]:{active:true,joinedAt:1000,role:'member'},[peer]:{active:true,joinedAt:1000,role:'member'}}});
const send={token:'synthetic-token',roomId,conversationId,expectedPersonId:personId,command:{type:'send',requestId,input:{body:'synthetic body'}}};
const tick=()=>new Promise(resolve=>setTimeout(resolve,5));

// Every named read waits until all names have started. A read that would only
// start after another finished (sequential code) waits alone and fails.
function rendezvous(names,ms=1000){
  const seen=new Set();let open;const ready=new Promise(resolve=>{open=resolve;});
  return async name=>{
    seen.add(name);if(names.every(n=>seen.has(n)))open();
    let timer;
    try{await Promise.race([ready,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('sequential read: '+name)),ms);})]);}
    finally{clearTimeout(timer);}
  };
}

function mutationSetup({afterCommit=async()=>{},beforeCommit=async()=>{},publish=async()=>{},bindingAfter=binding}={}){
  let committed=false,stored=null;const log=[];
  const database={ref(path){return {
    async get(){
      const name=path.startsWith('messagingAccessV1/')?'binding':'control';log.push((committed?'after:':'before:')+name);
      await (committed?afterCommit(name):beforeCommit(name));
      return {val:()=>name==='binding'?(committed?bindingAfter():binding()):control()};
    },
    async set(){log.push('publish');if(committed)await afterCommit('publish');await publish();}
  };}};
  const ref={on(){},off(){},async once(){return {val:()=>stored};},async transaction(decide){const value=decide(stored);if(value===undefined)return {committed:false};stored=structuredClone(value);committed=true;return {committed:true};}};
  const service=createFirebaseMessagingMutationService({auth:{async verifyIdToken(){return {uid};}},database,digestKey:new Uint8Array(32).fill(7),clock:()=>2000,
    withActorDatabase:async(_override,operation)=>operation({ref:()=>ref}),reserveSend:async()=>({status:'ok'})});
  return {service,log,get stored(){return stored;}};
}

test('after a commit, the activity signal and both final re-check reads run together',async()=>{
  const f=mutationSetup({afterCommit:rendezvous(['binding','control','publish'])});
  assert.deepEqual(await f.service.mutate(send),{status:'sent',id:messageId});
  assert.equal(f.stored.body,'synthetic body');
});

test('the first authorization of a mutation reads the conversation only after an approved binding',async()=>{
  let bindingDone=false;
  const f=mutationSetup({beforeCommit:async name=>{if(name==='binding'){await tick();bindingDone=true;}else assert.equal(bindingDone,true,'control read before the binding was approved');}});
  assert.deepEqual(await f.service.mutate(send),{status:'sent',id:messageId});
  assert.deepEqual(f.log.slice(0,2),['before:binding','before:control']);
});

test('a revoked binding after commit still answers forbidden although the signal was published',async()=>{
  const f=mutationSetup({bindingAfter:()=>({...binding(),active:false})});
  assert.deepEqual(await f.service.mutate(send),{status:'forbidden'});
  assert.ok(f.log.includes('publish'));assert.equal(f.stored.body,'synthetic body');
});

test('a failed signal keeps the send successful with activityPending; a failed re-check read is unavailable after the signal settled',async()=>{
  const failed=mutationSetup({publish:async()=>{throw Error('synthetic signal failure');}});
  assert.deepEqual(await failed.service.mutate(send),{status:'sent',id:messageId,activityPending:true});
  let signalSettled=false;
  const broken=mutationSetup({publish:async()=>{await tick();await tick();signalSettled=true;},afterCommit:async name=>{if(name==='binding')throw Error('synthetic read failure');}});
  assert.deepEqual(await broken.service.mutate(send),{status:'unavailable'});
  assert.equal(signalSettled,true,'the answer must wait for the signal');
});

test('a changed join time or person at the final re-check is forbidden',async()=>{
  const moved=mutationSetup({bindingAfter:()=>({...binding(),personId:peer})});
  assert.deepEqual(await moved.service.mutate(send),{status:'forbidden'});
  let committed=false;
  const rejoined=createFirebaseMessagingMutationService({auth:{async verifyIdToken(){return {uid};}},digestKey:new Uint8Array(32).fill(7),clock:()=>2000,reserveSend:async()=>({status:'ok'}),
    database:{ref(path){return {async get(){return {val:()=>path.startsWith('messagingAccessV1/')?binding():committed?{...control(),members:{...control().members,[personId]:{active:true,joinedAt:1500,role:'member'}}}:control()};},async set(){}};}},
    withActorDatabase:async(_o,operation)=>operation({ref:()=>({on(){},off(){},async once(){return {val:()=>null};},async transaction(decide){decide(null);committed=true;return {committed:true};}})})});
  assert.deepEqual(await rejoined.mutate(send),{status:'forbidden'});
});

test('attachment re-authorization reads binding and conversation together',async()=>{
  const attachmentId='00000000-0000-4000-8000-000000000001';let claimed=false;
  const meet=rendezvous(['binding','control']);
  const database={ref(path){return {async get(){const name=path.startsWith('messagingAccessV1/')?'binding':'control';if(claimed&&!database.after){await meet(name);}return {val:()=>name==='binding'?binding():control()};},async set(){}};}};
  const ref={on(){},off(){},async once(){return {val:()=>null};},async transaction(decide){const v=decide(null);database.after=true;return {committed:v!==undefined};}};
  const service=createFirebaseMessagingMutationService({auth:{async verifyIdToken(){return {uid};}},database,digestKey:new Uint8Array(32).fill(7),clock:()=>2000,reserveSend:async()=>({status:'ok'}),
    withActorDatabase:async(_o,operation)=>operation({ref:()=>ref}),claimAttachments:async()=>{claimed=true;return {status:'ok'};},acquireAttachmentLease:async()=>({status:'ok',release:async()=>({status:'ok'})})});
  assert.deepEqual(await service.mutate({...send,command:{...send.command,input:{body:'synthetic body',attachmentIds:[attachmentId]}}}),{status:'sent',id:messageId});
});

function directorySetup({final=async()=>{},cursorAfter=null,bindingFinal=binding,revisionFinal=3}={}){
  let pageRead=false,personalReads=0,controlReads=0,bindingReads=0;
  const service=createMessagingDirectoryService({
    verifyToken:async()=>({uid}),
    readBinding:async()=>{bindingReads++;const late=pageRead;if(late)await final('binding');return late?bindingFinal():binding();},
    readControl:async()=>{controlReads++;const late=pageRead;if(late)await final('control');return late?{...control(),revision:revisionFinal}:control();},
    readIndexPage:async()=>[{id:conversationId,revision:3,state:'member'}],
    readPersonal:async()=>{personalReads++;if(personalReads===2){await final('personal');return {cursor:cursorAfter,muted:false};}return {cursor:null,muted:false};},
    readUnreadPage:async()=>{pageRead=true;return [{id:'msg_'+peer+'_'+'q_'+'d'.repeat(32),senderId:peer,createdAt:1500,deletedAt:null}];}
  });
  return {service,counts:()=>({personalReads,controlReads,bindingReads}),markLate(){pageRead=true;}};
}
const unreadRequest={token:'synthetic-token',roomId,conversationId,expectedPersonId:personId};

test('unread: the final personal read, membership and identity re-checks run together',async()=>{
  const f=directorySetup({final:rendezvous(['personal','control','binding'])});
  const result=await f.service.readUnread(unreadRequest);
  assert.equal(result.status,'ok');assert.equal(result.unread,1);
});

test('unread: a stale summary still wins over a failing or revoking re-check, without stray rejections',async()=>{
  const cursorAfter={id:'msg_'+peer+'_'+'q_'+'d'.repeat(32),createdAt:1500};
  const revoked=directorySetup({cursorAfter,bindingFinal:()=>({...binding(),active:false})});
  assert.deepEqual(await revoked.service.readUnread(unreadRequest),{status:'stale'});
  const failing=directorySetup({cursorAfter,final:async name=>{if(name==='control')throw Error('synthetic read failure');}});
  assert.deepEqual(await failing.service.readUnread(unreadRequest),{status:'stale'});
  await tick();
});

test('unread: revocation, a changed revision and a failed re-check keep their previous answers',async()=>{
  assert.deepEqual(await directorySetup({bindingFinal:()=>({...binding(),approved:false})}).service.readUnread(unreadRequest),{status:'forbidden'});
  assert.deepEqual(await directorySetup({revisionFinal:4}).service.readUnread(unreadRequest),{status:'stale'});
  assert.deepEqual(await directorySetup({final:async name=>{if(name==='binding')throw Error('synthetic read failure');}}).service.readUnread(unreadRequest),{status:'unavailable'});
});

test('directory: the revision re-check and the final authorization run together; forbidden still wins over stale',async()=>{
  let collected=false;const meet=rendezvous(['control','binding']);let controlCalls=0,bindingCalls=0;
  const make=({revoke=false,bump=false}={})=>createMessagingDirectoryService({verifyToken:async()=>({uid}),
    readBinding:async()=>{bindingCalls++;if(collected){if(!revoke&&!bump)await meet('binding');return revoke?{...binding(),active:false}:binding();}return binding();},
    readControl:async()=>{controlCalls++;if(controlCalls>=2&&!revoke&&!bump){collected=true;await meet('control');}if(controlCalls>=2)collected=true;return {...control(),revision:bump&&controlCalls>=2?4:3};},
    readIndexPage:async()=>[{id:conversationId,revision:3,state:'member'}]});
  const ok=await make().readDirectory({token:'synthetic-token',roomId,expectedPersonId:personId});
  assert.equal(ok.status,'ok');assert.equal(ok.conversations.length,1);
  collected=false;controlCalls=0;
  assert.deepEqual(await make({revoke:true,bump:true}).readDirectory({token:'synthetic-token',roomId}),{status:'forbidden'});
  collected=false;controlCalls=0;
  assert.deepEqual(await make({bump:true}).readDirectory({token:'synthetic-token',roomId}),{status:'stale'});
});

function peopleSetup({late=async()=>{},rosterFinal=null,bindingFinal=binding}={}){
  let authorized=0,order=[];
  const roster={revision:2,people:{[personId]:{displayName:'Synthetic A'},[peer]:{displayName:'Synthetic B'}}};
  const service=createMessagingConversationService({verifyToken:async()=>{authorized++;return {uid};},
    readBinding:async()=>{const second=authorized>=2;order.push(second?'final:binding':'binding');if(second)await late('binding');else await tick();return second?bindingFinal():binding();},
    readRoster:async()=>{const second=authorized>=2;order.push(second?'final:roster':'roster');if(second)await late('roster');return second&&rosterFinal?rosterFinal:roster;},
    transactControl:async()=>({status:'unavailable'}),reconcileIndex:async()=>({status:'ok'})});
  return {service,order};
}
const peopleRequest={token:'synthetic-token',roomId,expectedPersonId:personId};

test('people: the first check reads the roster after the binding; the final check reads both together',async()=>{
  const f=peopleSetup({late:rendezvous(['binding','roster'])});
  const result=await f.service.readPeople(peopleRequest);
  assert.equal(result.status,'ok');assert.equal(result.people.length,2);
  assert.deepEqual(f.order.slice(0,2),['binding','roster']);
});

test('people: final revocation, a person outside the roster and a new roster revision keep their answers',async()=>{
  assert.deepEqual(await peopleSetup({bindingFinal:()=>({...binding(),approved:false})}).service.readPeople(peopleRequest),{status:'forbidden'});
  assert.deepEqual(await peopleSetup({rosterFinal:{revision:2,people:{[peer]:{displayName:'Synthetic B'}}}}).service.readPeople(peopleRequest),{status:'forbidden'});
  assert.deepEqual(await peopleSetup({rosterFinal:{revision:3,people:{[personId]:{displayName:'Synthetic A'}}}}).service.readPeople(peopleRequest),{status:'stale'});
  assert.deepEqual(await peopleSetup({rosterFinal:{revision:2,people:'broken'}}).service.readPeople(peopleRequest),{status:'unavailable'});
});

// Independent security review (c98cda68) L1: the binding decides first.
test('a revoked binding wins over a failing parallel read (mutation and people), a failing binding read is unavailable',async()=>{
  let committed=false;
  const service=(bindingAfter,controlFails)=>createFirebaseMessagingMutationService({auth:{async verifyIdToken(){return {uid};}},digestKey:new Uint8Array(32).fill(7),clock:()=>2000,reserveSend:async()=>({status:'ok'}),
    database:{ref(path){return {async get(){
      if(path.startsWith('messagingAccessV1/')){if(committed&&bindingAfter==='throw')throw Error('synthetic binding failure');return {val:()=>committed?bindingAfter():binding()};}
      if(committed&&controlFails)throw Error('synthetic control failure');return {val:()=>control()};},async set(){}};}},
    withActorDatabase:async(_o,operation)=>operation({ref:()=>({on(){},off(){},async once(){return {val:()=>null};},async transaction(decide){decide(null);committed=true;return {committed:true};}})})});
  assert.deepEqual(await service(()=>({...binding(),active:false}),true).mutate(send),{status:'forbidden'});
  committed=false;assert.deepEqual(await service('throw',false).mutate(send),{status:'unavailable'});
  committed=false;assert.deepEqual(await service(binding,true).mutate(send),{status:'unavailable'});
  let calls=0;
  const people=(bindingFinal,rosterFails)=>createMessagingConversationService({verifyToken:async()=>({uid}),
    readBinding:async()=>{calls++;return calls>=2?bindingFinal():binding();},
    readRoster:async()=>{if(calls>=2&&rosterFails)throw Error('synthetic roster failure');return {revision:2,people:{[personId]:{displayName:'Synthetic A'}}};},
    transactControl:async()=>({status:'unavailable'}),reconcileIndex:async()=>({status:'ok'})});
  calls=0;assert.deepEqual(await people(()=>({...binding(),active:false}),true).readPeople(peopleRequest),{status:'forbidden'});
  calls=0;assert.deepEqual(await people(binding,true).readPeople(peopleRequest),{status:'unavailable'});
});

// Review L2: on a long list the final authorization starts with the last
// revision batch, after every earlier re-check read finished.
test('directory: the final authorization starts only with the last revision re-check batch',async()=>{
  const peers=Array.from({length:17},(_,i)=>'p_'+'c'.repeat(30)+i.toString(16).padStart(2,'0'));
  const ids=peers.map(p=>'dm_'+personId+'_'+p);
  const controlOf=(id,p)=>({id,roomId,kind:'direct',status:'active',revision:3,updatedAt:1000,members:{[personId]:{active:true,joinedAt:1000,role:'member'},[p]:{active:true,joinedAt:1000,role:'member'}}});
  let recheckDone=0,doneAtFinal=null,bindingCalls=0;
  // Collection reads all 17 controls first; everything after that is the re-check.
  let reads=0;const wrapped=createMessagingDirectoryService({verifyToken:async()=>({uid}),
    readBinding:async()=>{if(++bindingCalls===2)doneAtFinal=recheckDone;await tick();return binding();},
    readControl:async({conversationId:id})=>{reads++;const late=reads>17;await tick();if(late)recheckDone++;return controlOf(id,peers[ids.indexOf(id)]);},
    readIndexPage:async()=>ids.map(id=>({id,revision:3,state:'member'}))});
  const result=await wrapped.readDirectory({token:'synthetic-token',roomId,expectedPersonId:personId});
  assert.equal(result.status,'ok');assert.equal(result.conversations.length,17);
  assert.equal(doneAtFinal,16,'final authorization must start after the first two re-check batches (16 reads) and with the last one');
  assert.equal(recheckDone,17);
});

// QA (c98cda68) mutations that no test detected: each re-check comparison and
// the hook position are pinned here.
test('QA: a denied attachment re-authorization stops before the write',async()=>{
  const attachmentId='00000000-0000-4000-8000-000000000001';let claimed=false,written=false;
  const service=createFirebaseMessagingMutationService({auth:{async verifyIdToken(){return {uid};}},digestKey:new Uint8Array(32).fill(7),clock:()=>2000,reserveSend:async()=>({status:'ok'}),
    database:{ref(path){return {async get(){return {val:()=>path.startsWith('messagingAccessV1/')?(claimed?{...binding(),active:false}:binding()):control()};},async set(){}};}},
    withActorDatabase:async(_o,operation)=>operation({ref:()=>({on(){},off(){},async once(){return {val:()=>null};},async transaction(decide){decide(null);written=true;return {committed:true};}})}),
    claimAttachments:async()=>{claimed=true;return {status:'ok'};},acquireAttachmentLease:async()=>({status:'ok',release:async()=>({status:'ok'})})});
  assert.deepEqual(await service.mutate({...send,command:{...send.command,input:{body:'synthetic body',attachmentIds:[attachmentId]}}}),{status:'forbidden'});
  assert.equal(written,false);
});

test('QA: a token of another uid at the final re-check is forbidden (mutation and people)',async()=>{
  let verifications=0;
  const service=createFirebaseMessagingMutationService({auth:{async verifyIdToken(){return {uid:++verifications>1?'uidB':uid};}},digestKey:new Uint8Array(32).fill(7),clock:()=>2000,reserveSend:async()=>({status:'ok'}),
    database:{ref(path){return {async get(){return {val:()=>path.startsWith('messagingAccessV1/')?binding():control()};},async set(){}};}},
    withActorDatabase:async(_o,operation)=>operation({ref:()=>({on(){},off(){},async once(){return {val:()=>null};},async transaction(decide){decide(null);return {committed:true};}})})});
  assert.deepEqual(await service.mutate(send),{status:'forbidden'});
  let peopleChecks=0;
  const people=createMessagingConversationService({verifyToken:async()=>({uid:++peopleChecks>1?'uidB':uid}),readBinding:async()=>binding(),
    readRoster:async()=>({revision:2,people:{[personId]:{displayName:'Synthetic A'}}}),transactControl:async()=>({status:'unavailable'}),reconcileIndex:async()=>({status:'ok'})});
  assert.deepEqual(await people.readPeople(peopleRequest),{status:'forbidden'});
});

test('QA: a binding moved to another rostered person at the final people check is forbidden',async()=>{
  let reads=0;
  const people=createMessagingConversationService({verifyToken:async()=>({uid}),readBinding:async()=>++reads>1?{...binding(),personId:peer}:binding(),
    readRoster:async()=>({revision:2,people:{[personId]:{displayName:'Synthetic A'},[peer]:{displayName:'Synthetic B'}}}),transactControl:async()=>({status:'unavailable'}),reconcileIndex:async()=>({status:'ok'})});
  assert.deepEqual(await people.readPeople(peopleRequest),{status:'forbidden'});
});

test('QA: the unread final re-checks start only after the page read finished',async()=>{
  let pageDone=false;const seen=[];
  const service=createMessagingDirectoryService({verifyToken:async()=>({uid}),
    readBinding:async()=>{seen.push(pageDone);return binding();},
    readControl:async()=>{seen.push(pageDone);return control();},
    readIndexPage:async()=>[],
    readPersonal:async()=>({cursor:null,muted:false}),
    readUnreadPage:async()=>{await tick();pageDone=true;return [];}});
  assert.equal((await service.readUnread(unreadRequest)).status,'ok');
  // First authorization (binding) and first control read happen before the page; the final two after it.
  assert.deepEqual(seen,[false,false,true,true]);
});
