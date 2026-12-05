import test from 'node:test';
import assert from 'node:assert/strict';
import * as api from '../security/staged-status-settings-write.mjs';
import {validPersonalStatusSettingsIntent} from '../security/staged-status-settings-contract.mjs';
const done='\u5b8c\u4e86',open='\u672a\u7740\u624b',old='Waiting A',replacement='Review A',base=[open,old,done];
const actor={uid:'alice',now:1796428800000};
const initial=()=>({access:{members:{alice:'editor',bob:'viewer'}},internal:{identities:{alice:{approved:true,displayName:'Same'},bob:{approved:true,displayName:'Same'}},meta:{statuses:[old,done],statusesByUser:{Same:[old,done]}}},shared:{tasks:{other:{status:open,revision:1,history:[{text:'Formerly '+old}]}},schedules:{s:{relatedTaskId:'other'}},knowledge:{k:{text:'Previous discussion '+old}}},personal:{alice:{statusSettings:{ownerUid:'alice',statuses:[...base]},todos:{t:{text:old}}},bob:{statusSettings:{ownerUid:'bob',statuses:[old,done]}}},operations:{unrelated:{keep:old}}});
const rename=(patch={})=>({kind:'rename',requestId:'renameA',baseline:[...base],status:old,nextStatus:replacement,...patch});
const remove=(patch={})=>({kind:'delete',requestId:'deleteA',baseline:[...base],status:old,...patch});
function review(room,intent,context=actor){assert.equal(typeof api.reviewPersonalStatusSettingsRetirement,'function','missing retirement reviewer');const before=structuredClone(room),command=structuredClone(intent);const result=api.reviewPersonalStatusSettingsRetirement(room,intent,context);assert.deepEqual(room,before);assert.deepEqual(intent,command);return result;}
function plan(room,intent,context=actor){assert.equal(typeof api.planPersonalStatusSettingsWrite,'function','missing settings planner');const before=structuredClone(room),command=structuredClone(intent);const result=api.planPersonalStatusSettingsWrite(room,intent,context);assert.deepEqual(room,before);assert.deepEqual(intent,command);return result;}
function commit(room,intent,context=actor){const result=plan(room,intent,context);assert.equal(result.action,'commit',result.reason);return result.room;}
const clear={status:'eligible',exactTasks:0,aliasTasks:0,otherSharedReference:false};
const deny=(room,intent,reason,context=actor)=>assert.deepEqual(plan(room,intent,context),{action:'deny',reason});
test('unused custom rename replaces only own list position and preserves archival data',()=>{
 const room=initial();assert.deepEqual(review(room,rename()),clear);const next=commit(room,rename());
 assert.deepEqual(next.personal.alice.statusSettings,{ownerUid:'alice',statuses:[open,replacement,done]});
 assert.deepEqual(next.personal.bob,room.personal.bob);assert.deepEqual(next.personal.alice.todos,room.personal.alice.todos);
 assert.deepEqual(next.shared,room.shared);assert.deepEqual(next.internal,room.internal);assert.deepEqual(next.access,room.access);assert.deepEqual(next.operations.unrelated,room.operations.unrelated);
 const receipt=next.operations.personalStatusSettingsWrites.alice.renameA;assert.equal(receipt.kind,'rename');assert.equal(receipt.authorUid,'alice');assert.match(receipt.digest,/^[0-9a-f]{64}$/);assert.equal(JSON.stringify(receipt).includes(old),false);
});
test('viewer can remove unused own custom setting without editing shared tasks or peer list',()=>{
 const room=initial(),context={...actor,uid:'bob'},command=remove({baseline:[old,done]});assert.deepEqual(review(room,command,context),clear);const next=commit(room,command,context);
 assert.deepEqual(next.personal.bob.statusSettings,{ownerUid:'bob',statuses:[done]});assert.deepEqual(next.personal.alice,room.personal.alice);assert.deepEqual(next.shared,room.shared);assert.deepEqual(next.internal,room.internal);
});
test('all current exact shared task uses including recurrence block private retirement for every role',()=>{
 const room=initial();room.shared.tasks.one={status:old,revision:2};room.shared.tasks.two={status:old,recurrence:'monthly',revision:3};
 const expected={status:'shared-review-required',exactTasks:2,aliasTasks:0,otherSharedReference:false};
 assert.deepEqual(review(room,rename()),expected);deny(room,rename(),'shared-status-in-use');
 const context={...actor,uid:'bob'},command=remove({baseline:[old,done]});assert.deepEqual(review(room,command,context),expected);deny(room,command,'shared-status-in-use',context);
});
test('normalized aliases block even when exact task match is absent',()=>{
 const room=initial();room.shared.tasks.one={status:'waiting  a'};room.shared.tasks.two={status:'\uff37aiting A'};
 assert.deepEqual(review(room,remove()),{status:'shared-review-required',exactTasks:0,aliasTasks:2,otherSharedReference:false});deny(room,remove(),'shared-status-in-use');
});
test('exact or normalized references elsewhere in shared data are conservatively blocked',()=>{
 for(const change of [r=>{r.shared.tasks.other.extension={targetStatus:'waiting a'};},r=>{r.shared.schedules.s.statusFilter=old;},r=>{r.shared.extension={[old]:true};},r=>{r.shared.knowledge.k.snapshot={status:old};}]){
  const room=initial();change(room);assert.deepEqual(review(room,rename()),{status:'shared-review-required',exactTasks:0,aliasTasks:0,otherSharedReference:true});deny(room,rename(),'shared-status-in-use');
 }
});
test('malformed or incomplete task collections and room bounds do not prove unused',()=>{
 for(const shared of [[],{tasks:[]},{tasks:{broken:null}},{tasks:{broken:{title:'No status'}}},{tasks:{broken:{status:'\uff21'}}}]){
  const room=initial();room.shared=shared;assert.deepEqual(review(room,remove()),{status:'unreviewed'});deny(room,remove(),'unreviewed-shared-status');
 }
 const room=initial();room.shared.extension='x'.repeat(2097152);assert.deepEqual(review(room,remove()),{status:'unreviewed'});deny(room,remove(),'unreviewed-room');
 const empty=initial();delete empty.shared.tasks;assert.deepEqual(review(empty,remove()),clear);
});
test('protected default labels, aliases, missing sources and duplicate destinations remain rejected',()=>{
 const room=initial();for(const command of [rename({status:open}),remove({status:done}),remove({status:'Unknown'}),rename({nextStatus:done}),rename({nextStatus:old}),rename({nextStatus:'waiting a'}),rename({nextStatus:'\u5b8c \u4e86'}),rename({nextStatus:' x'}),rename({ownerUid:'bob'}),remove({nextStatus:replacement})]){
  assert.deepEqual(review(room,command),{status:'invalid-request'});deny(room,command,'invalid-intent');
 }
});
test('the shared command contract accepts reviewed retirement shapes but never authorizes shared changes',()=>{
 for(const command of [rename(),remove()]){
  assert.equal(validPersonalStatusSettingsIntent(command),true);
  const room=initial();room.shared.tasks.new={status:old};deny(room,command,'shared-status-in-use');
  for(const key of ['uid','roomId','ownerUid','force','fallback','tasks']){
   const forged={...command,[key]:'bob'};assert.equal(validPersonalStatusSettingsIntent(forged),false);deny(room,forged,'invalid-intent');
  }
 }
});
test('current membership, own exact baseline and newly appearing shared references are rechecked',()=>{
 const room=initial(),command=rename();assert.deepEqual(review(room,command),clear);
 room.shared.tasks.new={status:old};deny(room,command,'shared-status-in-use');delete room.shared.tasks.new;
 room.personal.alice.statusSettings.statuses=[old,open,done];assert.deepEqual(review(room,command),{status:'conflict'});deny(room,command,'stale-settings');
 const revoked=initial();revoked.internal.identities.alice.approved=false;assert.deepEqual(review(revoked,command),{status:'forbidden'});deny(revoked,command,'not-authorized');
 const missing=initial();delete missing.personal.alice.statusSettings;assert.deepEqual(review(missing,command),{status:'conflict'});deny(missing,command,'unreviewed-settings');
});
test('historical replay does not undo later settings or fail because later tasks use the former label',()=>{
 const room=commit(initial(),rename());room.shared.tasks.later={status:old};room.personal.alice.statusSettings.statuses=[replacement,open,done];
 assert.deepEqual(plan(room,rename()),{action:'replayed'});deny(room,rename({nextStatus:'Different'}),'request-id-reused');
 room.internal.identities.alice.suspendedAt=1;deny(room,rename(),'not-authorized');
});
test('impact checks include shared tasks beyond the first 500 projected rows',()=>{
 const room=initial();room.shared.tasks=Object.fromEntries(Array.from({length:501},(_,i)=>['task-'+i,{status:i===500?old:open,revision:1}]));
 assert.deepEqual(review(room,remove()),{status:'shared-review-required',exactTasks:1,aliasTasks:0,otherSharedReference:false});deny(room,remove(),'shared-status-in-use');
});
