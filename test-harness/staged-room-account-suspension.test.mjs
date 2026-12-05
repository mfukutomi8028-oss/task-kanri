import test from 'node:test';
import assert from 'node:assert/strict';
import * as suspension from '../security/staged-room-account-suspension.mjs';
const roomId='room-a', project='demo-task-kanri-v568', person='p_'+'a'.repeat(32), other='p_'+'b'.repeat(32);
const uid='target', actor='chief';
const bind=(uid,personId=person)=>({uid,roomId,personId,displayName:'Synthetic',approved:true,active:true});
const initial=()=>({roomId,room:{access:{members:{chief:'admin',target:'editor',peer:'viewer'}},internal:{identities:{chief:{approved:true,displayName:'Chief'},target:{approved:true,displayName:'Target',personId:person},peer:{approved:true,personId:other}}},shared:{tasks:{keep:{title:'Preserve'}}},personal:{target:{todos:{keep:{text:'Preserve'}}}}},roster:{revision:2,people:{[person]:{displayName:'Target'},[other]:{displayName:'Peer'}}},bindings:{target:bind(uid),oldPC:bind('oldPC'),oldPhone:bind('oldPhone'),peer:bind('peer',other)}});
const claims=()=>({uid:actor,aud:project,iss:'https://securetoken.google.com/'+project,email_verified:true,firebase:{sign_in_provider:'password'}});
const request=()=>({authorizationHeader:'Bearer synthetic-chief-token',roomId,intent:{uid,personId:person}});
function fixture(){
 let state=initial(),token=claims(),calls=0,writes=0,race=null,lost=false,override;
 const service={expectedProjectId:project,async verifyIdToken(t,revoked){assert.equal(t,'synthetic-chief-token');assert.equal(revoked,true);if(!token)throw Error('revoked');return structuredClone(token);},now:()=>2000,async transactAccountScope(id,update){assert.equal(id,roomId);calls++;let next=update(structuredClone(state));if(race){race(state);race=null;next=update(structuredClone(state));}if(next!==undefined){state=structuredClone(next);writes++;}if(lost){lost=false;throw Error('lost ACK');}return override??{committed:next!==undefined,snapshot:{val:()=>structuredClone(state)}};}};
 return {service,read:()=>structuredClone(state),mutate:fn=>fn(state),token:v=>{token=v;},race:fn=>{race=fn;},lost:()=>{lost=true;},override:v=>{override=v;},stats:()=>({calls,writes})};
}
const run=(f,req=request())=>{assert.equal(typeof suspension.handleStagedRoomAccountSuspension,'function','staged suspension handler not implemented');return suspension.handleStagedRoomAccountSuspension(req,f.service);};
test('one confirmed stop disables board approval and all existing matching device bindings without touching history or other users',async()=>{
 const f=fixture(),before=f.read();assert.deepEqual(await run(f),{status:'applied'});const after=f.read();assert.equal(after.room.internal.identities.target.approved,false);assert.equal(after.room.internal.identities.target.suspendedAt,2000);assert.equal(after.room.internal.identities.target.suspendedByUid,'chief');assert.equal(after.room.internal.identities.target.personId,person);
 for(const key of ['target','oldPC','oldPhone'])assert.deepEqual(after.bindings[key],{...before.bindings[key],approved:false,active:false});
 assert.deepEqual(after.room.access,before.room.access);assert.deepEqual(after.room.personal,before.room.personal);assert.deepEqual(after.room.shared,before.room.shared);assert.deepEqual(after.roster,before.roster);assert.deepEqual(after.bindings.peer,before.bindings.peer);assert.deepEqual(after.room.internal.identities.peer,before.room.internal.identities.peer);assert.equal(f.stats().writes,1);
});
test('unverified, anonymous, revoked or wrong project credentials do not enter a transaction',async()=>{
 for(const token of [null,{...claims(),email_verified:false},{...claims(),firebase:{sign_in_provider:'anonymous'}},{...claims(),aud:'wrong'}]){const f=fixture();f.token(token);assert.deepEqual(await run(f),{status:'unauthenticated'});assert.deepEqual(f.stats(),{calls:0,writes:0});assert.deepEqual(f.read(),initial());}
});
test('a non-admin, revoked admin or self-suspension cannot stop anyone',async()=>{
 for(const mutate of [s=>s.room.access.members.chief='editor',s=>s.room.internal.identities.chief.approved=false,s=>delete s.room.access.members.chief]){const f=fixture();f.mutate(mutate);const before=f.read();assert.deepEqual(await run(f),{status:'forbidden'});assert.deepEqual(f.read(),before);assert.equal(f.stats().writes,0);}
 const f=fixture();assert.deepEqual(await run(f,{...request(),intent:{uid:actor,personId:person}}),{status:'forbidden'});assert.equal(f.stats().writes,0);
});
test('forged actor, wrong room syntax and malformed target are rejected before the transaction',async()=>{
 const f=fixture();for(const r of [{...request(),uid:'peer'},{...request(),roomId:'../room'},{...request(),intent:{uid,personId:other,actorUid:'chief'}},{...request(),intent:{uid:'__proto__',personId:person}},{...request(),intent:{uid,personId:'bad'}}])assert.deepEqual(await run(f,r),{status:'invalid-request'});assert.deepEqual(f.stats(),{calls:0,writes:0});
});
test('unmapped, mismatched or duplicate formal identity cannot be inferred from display name',async()=>{
 for(const mutate of [s=>delete s.room.internal.identities.target.personId,s=>s.room.internal.identities.target.personId=other,s=>s.room.internal.identities.peer.personId=person,s=>delete s.roster.people[person],s=>s.bindings.target.personId=other]){const f=fixture();f.mutate(mutate);const before=f.read();assert.deepEqual(await run(f),{status:'conflict'});assert.deepEqual(f.read(),before);assert.equal(f.stats().writes,0);}
});
test('already-stopped and lost ACK retries do not repeat the mutation or restore access',async()=>{
 const f=fixture();f.lost();assert.deepEqual(await run(f),{status:'indeterminate',retrySameTarget:true});const after=f.read();assert.equal(after.room.internal.identities.target.approved,false);assert.deepEqual(await run(f),{status:'already-stopped'});assert.deepEqual(f.read(),after);assert.equal(f.stats().writes,1);
});
test('newly discovered alias in a retry is included and acting admin approval is checked again',async()=>{
 const f=fixture();f.race(s=>s.bindings.newAlias=bind('newAlias'));assert.deepEqual(await run(f),{status:'applied'});assert.equal(f.read().bindings.newAlias.active,false);
 const g=fixture();g.race(s=>s.room.internal.identities.chief.approved=false);assert.deepEqual(await run(g),{status:'forbidden'});assert.equal(g.stats().writes,0);assert.equal(g.read().room.internal.identities.target.approved,true);
});
test('a mismatched scope or malformed binding collection fails closed rather than dropping records',async()=>{
 for(const mutate of [s=>s.roomId='other-room',s=>s.bindings=[],s=>s.bindings.oldPC.uid='wrong',s=>s.bindings.oldPhone.roomId='room-b',s=>s.bindings.oldPC.active='true',s=>s.bindings.oldPC.personId='bad']){const f=fixture();f.mutate(mutate);const before=f.read();assert.deepEqual(await run(f),{status:'indeterminate',retrySameTarget:true});assert.deepEqual(f.read(),before);assert.equal(f.stats().writes,0);}
});
test('committed flag without a final confirmed stop cannot yield success',async()=>{
 const f=fixture();f.override({committed:true,snapshot:{val:()=>initial()}});assert.deepEqual(await run(f),{status:'indeterminate',retrySameTarget:true});
 const g=fixture();g.override({committed:true,snapshot:{val(){throw Error('invalid');}}});assert.deepEqual(await run(g),{status:'indeterminate',retrySameTarget:true});
});
test('room without a formal messaging binding can still stop its verified existing anonymous aliases',async()=>{
 const f=fixture();f.mutate(s=>delete s.bindings.target);assert.deepEqual(await run(f),{status:'applied'});assert.equal(f.read().bindings.oldPC.active,false);assert.equal(f.read().bindings.oldPhone.active,false);assert.equal(f.read().bindings.target,undefined);
});
test('another formal account cannot be silently revoked as a legacy alias',async()=>{
 for(const key of ['chief','peer']){const f=fixture();f.mutate(s=>s.bindings[key]=bind(key));const before=f.read();assert.deepEqual(await run(f),{status:'conflict'});assert.deepEqual(f.read(),before);assert.equal(f.stats().writes,0);}
});
test('a stopped board account cannot create private ToDos through the existing formal writer',async()=>{
 const f=fixture();assert.deepEqual(await run(f),{status:'applied'});const {handlePersonalTodoWrite}=await import('../security/room-promotion-request-v572.mjs');const after=f.read();let writes=0;
 const res=await handlePersonalTodoWrite({authorizationHeader:'Bearer synthetic-target-token',roomId,intent:{kind:'create',requestId:'afterStop',text:'Blocked',memo:'',completed:false}},{expectedProjectId:project,verifyIdToken:async()=>({...claims(),uid}),now:()=>2001,async transactRoom(id,update){assert.equal(id,roomId);const next=update(structuredClone(after.room));if(next!==undefined)writes++;return {committed:next!==undefined,snapshot:{val:()=>structuredClone(next??after.room)}};}});
 assert.deepEqual(res,{status:'forbidden'});assert.equal(writes,0);
});
