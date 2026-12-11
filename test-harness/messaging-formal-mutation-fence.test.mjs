import test from 'node:test';
import assert from 'node:assert/strict';
import * as fence from '../security/messaging-formal-mutation-fence.mjs';
const room='room-a',uid='alice',p='p_'+'1'.repeat(32),q='p_'+'2'.repeat(32),g='group_g_'+'3'.repeat(32),msg='msg_'+p+'_q_'+'4'.repeat(32);
const paths={member:'boardAccessV1/'+room+'/'+uid,binding:'messagingAccessV1/'+room+'/'+uid,person:'messagingRosterV1/'+room+'/people/'+p,roster:'messagingRosterV1/'+room+'/revision',control:'messagingV1/'+room+'/control/'+g,enabled:'messagingControlV1/enabled'};
function fixture(){
 const data=new Map(Object.entries({[paths.member]:{approved:true,role:'viewer',displayName:'Alice',extra:'not projected'},[paths.binding]:{uid,roomId:room,personId:p,displayName:'Alice',approved:true,active:true},[paths.person]:{displayName:'Alice'},[paths.roster]:7,[paths.control]:{id:g,roomId:room,status:'active',revision:3,members:{[p]:{active:true,joinedAt:1000,role:'member'}}},[paths.enabled]:true}));
 const identity={uid,sub:uid,email_verified:true,firebase:{sign_in_provider:'password'}};
 const reads=[],verifies=[];
 const db={ref(path){reads.push(path);return {async get(){return {val:()=>structuredClone(data.get(path)??null)};}};}};
 const auth={async verifyIdToken(token,checkRevoked){verifies.push([token,checkRevoked]);return structuredClone(identity);}};
 const adapters=()=>{assert.equal(typeof fence.createFirebaseFormalMessagingReadAdapters,'function');return fence.createFirebaseFormalMessagingReadAdapters({auth,database:db});};
 const guard=()=>{assert.equal(typeof fence.createFormalMessagingMutationFence,'function');return fence.createFormalMessagingMutationFence(adapters());};
 return {data,identity,reads,verifies,db,auth,adapters,guard,request:{token:'synthetic-token',roomId:room,expectedPersonId:p,conversationId:g,kind:'message',messageId:msg}};
}
const expected={uid,roomId:room,personId:p,role:'viewer',conversationId:g,kind:'message',messageId:msg,joinedAt:1000,controlRevision:3};
function capture(f){return f.guard().capture(f.request);}
test('authoritative read adapter projects exact fields from narrow verified UID paths',async()=>{
 const f=fixture();const a=f.adapters(),value=await a.readAuthority({roomId:room,uid});
 assert.deepEqual(value,{membership:{approved:true,role:'viewer',displayName:'Alice'},binding:{uid,roomId:room,personId:p,displayName:'Alice',approved:true,active:true},person:{personId:p,displayName:'Alice'}});
 assert.deepEqual(f.reads.sort(),[paths.member,paths.binding,paths.person].sort());
});
test('invalid UID, room or binding cannot form unrelated or parent database paths',async()=>{
 const f=fixture(),a=f.adapters();
 for(const scope of [{roomId:room,uid:'../x'},{roomId:'room/a',uid},{roomId:room,uid:'constructor'},{roomId:'__proto__',uid},{roomId:room,uid,personId:q}])assert.equal(await a.readAuthority(scope),null);
 assert.equal(f.reads.length,0);
 f.data.get(paths.binding).personId='../../other';assert.equal(await a.readAuthority({roomId:room,uid}),null);assert.deepEqual(f.reads.sort(),[paths.binding,paths.member].sort());
});
test('captures only a current verified member and own message scope',async()=>{
 const f=fixture(),g=f.guard(),handle=await g.capture(f.request);
 assert.deepEqual(handle,expected);assert.ok(Object.isFrozen(handle));assert.deepEqual(f.verifies,[['synthetic-token',true]]);
 assert.deepEqual(f.reads.sort(),[paths.member,paths.binding,paths.person,paths.control,paths.enabled].sort());
 assert.ok(!Object.hasOwn(handle,'token'));
});
test('invalid request shape, foreign message ID and unverified token cannot capture a scope',async()=>{
 for(const patch of [{uid:'other'},{kind:'other'},{messageId:'msg_'+q+'_q_'+'4'.repeat(32)},{conversationId:'../other'},{roomId:'room/a'},{token:''}]){const f=fixture();Object.assign(f.request,patch);assert.equal(await capture(f),null);assert.equal(f.reads.length,0);}
 const f=fixture();f.identity.email_verified=false;assert.equal(await capture(f),null);assert.equal(f.reads.length,0);
});
test('message scope rejects archived, inactive, absent or malformed current control',async()=>{
 for(const change of [v=>v.status='archived',v=>v.members[p].active=false,v=>v.members[p].joinedAt=-1,v=>v.revision='3',v=>v.id='wrong',v=>v.roomId='room-b',v=>delete v.members[p]]){const f=fixture();change(f.data.get(paths.control));assert.equal(await capture(f),null);}
 const f=fixture();f.data.delete(paths.control);assert.equal(await capture(f),null);
});
test('membership, device approval, roster agreement and global stop are checked again before handoff',async()=>{
 for(const change of [f=>f.data.get(paths.member).approved=false,f=>f.data.get(paths.binding).active=false,f=>f.data.get(paths.person).displayName='Other',f=>f.data.set(paths.enabled,false),f=>f.data.get(paths.control).members[p].active=false,f=>f.identity.firebase.sign_in_provider='anonymous',f=>f.data.get(paths.member).role='editor',f=>f.data.get(paths.control).members[p].joinedAt++]){
  const f=fixture(),g=f.guard(),handle=await g.capture(f.request);assert.ok(handle);change(f);assert.equal(await g.recheck(handle),null);
 }
});
test('a changed conversation revision invalidates a message preflight even if still a member',async()=>{
 const f=fixture(),g=f.guard(),handle=await g.capture(f.request);f.data.get(paths.control).revision++;assert.equal(await g.recheck(handle),null);
});
test('opaque handoff is one-use, instance-bound and cannot be forged from a serialized scope',async()=>{
 const f=fixture(),g=f.guard(),handle=await g.capture(f.request);assert.ok(handle);assert.equal(await g.recheck({...handle}),null);assert.equal(await f.guard().recheck(handle),null);
 f.request.token='different';f.request.conversationId='wrong';
 const [first,second]=await Promise.all([g.recheck(handle),g.recheck(handle)]);
 assert.deepEqual(first,expected);assert.equal(second,null);assert.deepEqual(f.verifies,[['synthetic-token',true],['synthetic-token',true]]);
});
test('control preflight captures current roster and revision, without granting a conversation command',async()=>{
 const f=fixture(),g=f.guard(),{messageId,...request}=f.request;request.kind='control';const h=await g.capture(request);
 assert.deepEqual(h,{uid,roomId:room,personId:p,role:'viewer',conversationId:gId(),kind:'control',controlRevision:3,rosterRevision:7});
 function gId(){return request.conversationId;}
 f.data.set(paths.roster,8);assert.equal(await g.recheck(h),null);
});
test('control preflight supports creation from absence and rejects concurrent creation or invalid roster',async()=>{
 const f=fixture(),g=f.guard(),{messageId,...request}=f.request;request.kind='control';const previous=f.data.get(paths.control);f.data.delete(paths.control);const h=await g.capture(request);assert.equal(h.controlRevision,null);f.data.set(paths.control,previous);assert.equal(await g.recheck(h),null);
 f.data.set(paths.roster,0);assert.equal(await g.capture(request),null);
});
test('read or verification errors fail closed without returning details',async()=>{
 const f=fixture();f.db.ref=()=>{throw Error('private data path');};assert.equal(await capture(f),null);
 const h=fixture();h.auth.verifyIdToken=()=>{throw Error('private token');};assert.equal(await capture(h),null);assert.equal(h.reads.length,0);
});
