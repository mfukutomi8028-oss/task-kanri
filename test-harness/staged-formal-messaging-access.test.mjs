import test from 'node:test';
import assert from 'node:assert/strict';
import * as authorization from '../security/messaging-authorization.mjs';
import { handleStagedRoomAccountSuspension } from '../security/staged-room-account-suspension.mjs';
const project='demo-task-kanri-v568', roomId='room-a', uid='alice', personId='p_'+'a'.repeat(32), otherId='p_'+'b'.repeat(32);
const token='synthetic-alice-token', root='roomsV2/'+roomId, bindingRoot='messagingAccessV1/'+roomId;
const profile={approved:true,displayName:'Alice',personId};
const binding={uid,roomId,personId,displayName:'Alice',approved:true,active:true};
const claims=(actor=uid)=>({uid:actor,aud:project,iss:'https://securetoken.google.com/'+project,email_verified:true,firebase:{sign_in_provider:'password'}});
function fixture(){
  const data={roomsV2:{[roomId]:{access:{members:{alice:'editor',chief:'admin',peer:'viewer'}},internal:{identities:{alice:{...profile},chief:{approved:true,displayName:'Chief'},peer:{approved:true,displayName:'Peer',personId:otherId}},messagingAccountUids:{[personId]:uid,[otherId]:'peer'}}}},messagingAccessV1:{[roomId]:{alice:{...binding},oldDevice:{...binding,uid:'oldDevice'},peer:{uid:'peer',roomId,personId:otherId,displayName:'Peer',approved:true,active:true}}}};
  const reads=[], verifies=[];let credential=claims(), beforeRead=()=>{};
  const get=path=>path.split('/').reduce((value,key)=>value?.[key],data)??null;
  const database={ref(path){assert.equal(typeof path,'string');return {async get(){reads.push(path);await beforeRead(path);const value=structuredClone(get(path));return {val:()=>value};}};}};
  const auth={async verifyIdToken(value,revoked){verifies.push([value,revoked]);if(!credential)throw Error('revoked');return structuredClone(credential);}};
  const access=()=>{assert.equal(typeof authorization.createFormalMessagingAccess,'function','formal messaging adapter missing');return authorization.createFormalMessagingAccess({auth,database,expectedProjectId:project});};
  const actor=(scope=roomId,value=token)=>authorization.readApprovedMessagingActor({token:value,roomId:scope,...access()});
  return {data,reads,verifies,access,actor,auth,database,setCredential:v=>{credential=v;},beforeRead:fn=>{beforeRead=fn;},get};
}
test('formal UID and verified person mapping allow the existing messaging authorizer without exposing profile fields',async()=>{
 const f=fixture();assert.deepEqual(await f.actor(),{uid,personId});assert.deepEqual(f.verifies,[[token,true]]);
 assert.ok(f.reads.every(path=>path.startsWith(root+'/')||path.startsWith(bindingRoot+'/')));assert.ok(!f.reads.includes(root));
 assert.deepEqual(await f.access().readApprovedAccount({roomId,uid}),{uid,roomId,personId,displayName:'Alice',role:'editor',approved:true});
});
test('anonymous, non-password, unverified, malformed or revoked token never reads database',async()=>{
 for(const invalid of [null,{...claims(),email_verified:false},{...claims(),email_verified:'true'},{...claims(),firebase:{sign_in_provider:'anonymous'}},{...claims(),firebase:{sign_in_provider:'custom'}},{...claims(),firebase:null},{...claims(),aud:'another-project'},{...claims(),iss:'https://securetoken.google.com/another-project'},claims('../other')]){
  const f=fixture();f.setCredential(invalid);assert.equal(await f.actor(),null);assert.deepEqual(f.reads,[]);assert.equal(f.verifies[0][1],true);
 }
});
test('legacy anonymous alias cannot re-enter even with an approved active binding or hypothetical password token',async()=>{
 const f=fixture();f.setCredential({...claims('oldDevice'),firebase:{sign_in_provider:'anonymous'}});assert.equal(await f.actor(),null);assert.deepEqual(f.reads,[]);
 f.setCredential(claims('oldDevice'));assert.equal(await f.actor(),null);
 f.data.roomsV2[roomId].internal.identities.oldDevice={...profile};f.data.roomsV2[roomId].access.members.oldDevice='editor';
 assert.equal(await f.actor(),null);assert.equal(await f.access().readApprovedAccount({roomId,uid:'oldDevice'}),null);
});
test('stop and accidental binding reapproval do not allow a formal account to read messages or provision again',async()=>{
 const f=fixture();const room=f.data.roomsV2[roomId];room.internal.identities.alice.approved=false;assert.equal(await f.actor(),null);
 f.data.messagingAccessV1[roomId].alice={...binding};assert.equal(await f.actor(),null);assert.equal(await f.access().readApprovedAccount({roomId,uid}),null);
 Object.assign(room.internal.identities.alice,{approved:true,suspendedAt:2000,suspendedByUid:'chief'});assert.equal(await f.actor(),null);
 assert.equal(await f.access().readApprovedAccount({roomId,uid}),null);
 f.setCredential(claims('peer'));assert.deepEqual(await f.actor(),{uid:'peer',personId:otherId});
});
test('membership, reverse mapping and person identity mismatches fail closed',async()=>{
 for(const mutate of [r=>delete r.access.members.alice,r=>r.access.members.alice='removed',r=>delete r.internal.identities.alice,r=>r.internal.identities.alice.personId=otherId,r=>delete r.internal.messagingAccountUids[personId],r=>r.internal.messagingAccountUids[personId]='peer',r=>r.internal.identities.alice.displayName='Other',r=>r.internal.identities.alice.approved='true']){
  const f=fixture();mutate(f.data.roomsV2[roomId]);assert.equal(await f.actor(),null);
 }
});
test('device binding must remain enabled and exact even for an approved formal account',async()=>{
 for(const patch of [{approved:false},{active:false},{uid:'peer'},{roomId:'room-b'},{personId:otherId},{displayName:'Wrong'}]){
  const f=fixture();Object.assign(f.data.messagingAccessV1[roomId].alice,patch);assert.equal(await f.actor(),null);
 }
});
test('invalid room or UID never forms a database path',async()=>{
 const f=fixture();for(const room of ['../room','constructor','a'.repeat(61),'room/a'])assert.equal(await f.actor(room),null);
 assert.equal(await f.access().readApprovedAccount({roomId,uid:'__proto__'}),null);assert.deepEqual(f.reads,[]);
});
test('server read error cannot be interpreted as authorization',async()=>{
 const f=fixture();f.beforeRead(path=>{if(path.endsWith('/access/members/alice'))throw Error('offline');});await assert.rejects(()=>f.actor(),/offline/);
});
test('stop during the multi-read account check is caught by final approval recheck',async()=>{
 const f=fixture();f.beforeRead(path=>{if(path.endsWith('/access/members/alice'))f.data.roomsV2[roomId].internal.identities.alice.approved=false;});assert.equal(await f.actor(),null);
});
test('existing room suspension result denies messaging even if legacy device approval is restored later',async()=>{
 const f=fixture(),room=f.data.roomsV2[roomId],bindings=f.data.messagingAccessV1[roomId];
 const state={roomId,room,roster:{revision:2,people:{[personId]:{displayName:'Alice'},[otherId]:{displayName:'Peer'}}},bindings};
 const result=await handleStagedRoomAccountSuspension({authorizationHeader:'Bearer synthetic-chief-token',roomId,intent:{uid,personId}},{expectedProjectId:project,verifyIdToken:async()=>claims('chief'),now:()=>2000,async transactAccountScope(id,apply){assert.equal(id,roomId);const next=apply(structuredClone(state));if(next){f.data.roomsV2[roomId]=next.room;f.data.messagingAccessV1[roomId]=next.bindings;}return {committed:next!==undefined,snapshot:{val:()=>structuredClone(next??state)}};}});
 assert.deepEqual(result,{status:'applied'});assert.equal(await f.actor(),null);
 f.data.messagingAccessV1[roomId].alice={...binding};f.data.messagingAccessV1[roomId].oldDevice={...binding,uid:'oldDevice'};assert.equal(await f.actor(),null);
 f.setCredential(claims('oldDevice'));assert.equal(await f.actor(),null);f.setCredential(claims('peer'));assert.deepEqual(await f.actor(),{uid:'peer',personId:otherId});
});

const {createMessagingDeviceAdmin}=await import('../security/messaging-device-admin-service.mjs');
function provisioning(f,{formalOnly=true,beforeCommit=()=>{}}={}){
 const bindings=f.data.messagingAccessV1[roomId];let writes=0;
 const admin=createMessagingDeviceAdmin({formalOnly,readApprovedAccount:f.access().readApprovedAccount,
   lookupUid:async uid=>({uid,disabled:false,email:uid+'@example.invalid',emailVerified:true,providerData:[{providerId:'password'}]}),
   readRoster:async()=>({revision:2,people:{[personId]:{displayName:'Alice'},[otherId]:{displayName:'Peer'}}}),
   readBinding:async({uid})=>structuredClone(bindings[uid]??null),
   transactRoster:async()=>{throw Error('unexpected roster transaction');},
   async transactBinding({uid},apply){await beforeCommit();const decision=apply(structuredClone(bindings[uid]??null));if(decision.changed){bindings[uid]=structuredClone(decision.value);writes++;}return {decision,committed:decision.changed===true};}
 });
 return {admin,writes:()=>writes};
}
const approve={action:'approve-account',roomId,uid,personId,displayName:'Alice'};
test('formal provisioning mode disallows legacy device approval without changing legacy operator mode',async()=>{
 const f=fixture(),p=provisioning(f);const legacy={...approve,action:'approve-device',uid:'oldDevice'};
 assert.deepEqual(await p.admin.run(legacy),{status:'forbidden'});assert.deepEqual(await p.admin.run(legacy,{apply:true}),{status:'forbidden'});assert.equal(p.writes(),0);
 const old=provisioning(f,{formalOnly:false});assert.equal((await old.admin.run(legacy,{apply:true})).status,'ok');
});
test('formal account provisioning is denied after the board approval is withdrawn',async()=>{
 const f=fixture();delete f.data.messagingAccessV1[roomId].alice;const p=provisioning(f);
 f.data.roomsV2[roomId].internal.identities.alice.approved=false;
 assert.deepEqual(await p.admin.run(approve,{apply:true}),{status:'forbidden'});assert.equal(p.writes(),0);assert.equal(f.data.messagingAccessV1[roomId].alice,undefined);
});
test('formal provisioning cannot report success if suspension races the binding commit',async()=>{
 const f=fixture();delete f.data.messagingAccessV1[roomId].alice;const p=provisioning(f,{beforeCommit:()=>{Object.assign(f.data.roomsV2[roomId].internal.identities.alice,{approved:false,suspendedAt:2000,suspendedByUid:'chief'});}});
 assert.deepEqual(await p.admin.run(approve,{apply:true}),{status:'unavailable'});assert.equal(p.writes(),1);assert.equal(await f.actor(),null);
});
test('formal provisioning preserves successful and idempotent approval while authority remains valid',async()=>{
 const f=fixture();delete f.data.messagingAccessV1[roomId].alice;const p=provisioning(f);
 assert.deepEqual(await p.admin.run(approve),{status:'ok',changed:true,applied:false});assert.equal(p.writes(),0);
 assert.deepEqual(await p.admin.run(approve,{apply:true}),{status:'ok',changed:true,applied:true});assert.equal(p.writes(),1);assert.deepEqual(await f.actor(),{uid,personId});
 assert.deepEqual(await p.admin.run(approve,{apply:true}),{status:'ok',changed:false,applied:false});assert.equal(p.writes(),1);
});

test('existing Firebase device admin factory explicitly selects the formal adapter for isolated callers',async()=>{
 const {createFirebaseMessagingDeviceAdmin}=await import('../security/messaging-device-admin.mjs');
 const f=fixture();f.data.messagingRosterV1={[roomId]:{revision:1,people:{[personId]:{displayName:'Alice'}}}};
 f.auth.getUser=async uid=>({uid,disabled:false,email:uid+'@example.invalid',emailVerified:true,providerData:[{providerId:'password'}]});
 const legacy={...approve,action:'approve-device'};
 const admin=createFirebaseMessagingDeviceAdmin({auth:f.auth,database:f.database,formalAccountProjectId:project});
 assert.deepEqual(await admin.run(approve),{status:'ok',changed:false,applied:false});
 assert.deepEqual(await admin.run(legacy),{status:'forbidden'});
 f.data.roomsV2[roomId].internal.identities.alice.approved=false;
 assert.deepEqual(await admin.run(approve),{status:'forbidden'});
 const old=createFirebaseMessagingDeviceAdmin({auth:f.auth,database:f.database});
 assert.deepEqual(await old.run(legacy),{status:'ok',changed:false,applied:false});
 assert.deepEqual(await old.run(approve),{status:'unavailable'});
});
