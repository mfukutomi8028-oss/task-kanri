import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {planStagedKnowledgeLifecycle as plan} from '../security/staged-knowledge-lifecycle.mjs';
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const taskKey='formalTask_'+hash(['alice','taskA']);
const now=1796263200000,actor={uid:'alice',roomId:'room-a',now:now+100};
const values={title:'Guide',summary:' Details\n',symptom:'Issue',action:'Fix',checkpoint:''};
const intent={kind:'create',requestId:'knowledgeA',taskKey,expectedTaskRevision:1,values};
const id='formalKnowledge_'+hash(['knowledge-create-key-v1','room-a','alice','knowledgeA']);
function fixture(){return {access:{members:{alice:'editor',bob:'viewer',admin:'admin'}},internal:{identities:{alice:{approved:true,displayName:'Alice'},bob:{approved:true,displayName:'Bob'},admin:{approved:true,displayName:'Admin'}}},shared:{tasks:{[taskKey]:{id:taskKey,title:'Task',description:'Original',status:'未着手',recurrence:'none',revision:1,createdBy:'Alice',createdAt:now,updatedBy:'Alice',updatedAt:now,history:[{id:'taskAction_'+hash(['alice','taskA']),author:'Alice',text:'タスクを作成しました。',createdAt:now}]},legacy:{title:'Keep'}},knowledge:{other:{title:'Legacy',unknown:true}},schedules:{s:{relatedTaskId:taskKey}},taskStarts:{}},personal:{bob:{reminders:{other:{note:'Private'}}}},operations:{taskLifecycleWrites:{alice:{taskA:{kind:'create',taskKey,revision:1,digest:hash(['task-lifecycle-v1','create',taskKey,1,'Task','Original']),authorUid:'alice',committedAt:now}}},unrelated:{keep:true}}};}
function run(r,i=intent,a=actor){const before=structuredClone(r),result=plan(r,i,a);assert.deepEqual(r,before);return result;}
function commit(r=fixture(),i=intent,a=actor){const result=run(r,i,a);assert.equal(result.action,'commit',result.reason);return result;}
function rejected(r=fixture(),i=intent,a=actor){const result=run(r,i,a);assert.equal(result.action,'deny');assert.equal(Object.hasOwn(result,'room'),false);}
test('creates a single atomic candidate with trusted metadata, link and append-only history',()=>{
 const r=fixture(),result=commit(r),t=result.room.shared.tasks[taskKey];
 assert.equal(result.knowledgeId,id);assert.equal(result.knowledgeRevision,1);assert.equal(result.taskRevision,2);
 assert.deepEqual(result.room.shared.knowledge[id],{...values,id,taskId:taskKey,author:'Alice',revision:1,createdAt:actor.now});
 assert.equal(t.knowledgeId,id);assert.equal(t.revision,2);assert.equal(t.updatedBy,'Alice');assert.deepEqual(t.history.slice(0,-1),r.shared.tasks[taskKey].history);
 assert.equal(t.history.at(-1).text,'タスクをナレッジ化しました。');assert.equal(t.history.at(-1).author,'Alice');
 for(const k of ['access','internal','personal'])assert.deepEqual(result.room[k],r[k]);
 for(const k of ['schedules','taskStarts'])assert.deepEqual(result.room.shared[k],r.shared[k]);
 assert.deepEqual(result.room.shared.tasks.legacy,r.shared.tasks.legacy);assert.deepEqual(result.room.shared.knowledge.other,r.shared.knowledge.other);
 assert.deepEqual(result.room.operations.taskLifecycleWrites,r.operations.taskLifecycleWrites);assert.deepEqual(result.room.operations.unrelated,r.operations.unrelated);
 const receipt=result.room.operations.knowledgeWrites.alice.knowledgeA;assert.equal(receipt.knowledgeId,id);assert.equal(receipt.taskRevision,2);assert.equal(receipt.kind,'create');assert.equal(Object.hasOwn(receipt,'values'),false);
});
test('denies invalid actor, room, suspended approval and forged command even on replay',()=>{
 const saved=commit().room;
 for(const r of [fixture(),saved]){
  rejected(r,intent,{...actor,uid:'bob'});rejected(r,intent,{...actor,roomId:''});rejected(r,{...intent,author:'Admin'});rejected(r,intent,{...actor,uid:'unknown'});
  for(const patch of [{approved:false},{suspendedAt:0}]){const s=structuredClone(r);Object.assign(s.internal.identities.alice,patch);rejected(s);}
 }
});
test('rejects stale revision, unproven or recurring task, incompatible history and tombstone',()=>{
 for(const change of [r=>r.shared.tasks[taskKey].revision=2,r=>delete r.operations.taskLifecycleWrites.alice.taskA,r=>r.operations.taskLifecycleWrites.alice.taskA.digest='bad',r=>r.shared.tasks[taskKey].createdAt++,r=>r.shared.tasks[taskKey].recurrence='monthly',r=>r.shared.tasks[taskKey].history={},r=>r.operations.taskLifecycleTombstones={[taskKey]:2},r=>r.operations.taskLifecycleWrites.alice.taskA.kind='create-from-schedule']){const r=fixture();change(r);rejected(r);}
});
test('rejects existing association and generated ID collision anywhere in the snapshot',()=>{
 for(const change of [r=>r.shared.tasks[taskKey].knowledgeId='other',r=>r.shared.knowledge.other.taskId=taskKey,r=>r.shared.knowledge[id]={title:'Collision'},r=>r.personal.bob.reminders.other.knowledgeId=id,r=>r.operations.knowledgeTombstones={[id]:2}]){const r=fixture();change(r);rejected(r);}
 rejected(commit().room,{...intent,requestId:'another',expectedTaskRevision:2});
});
test('exact retry returns historical acknowledgement without a second candidate',()=>{
 const r=commit().room,ack={action:'replayed',taskKey,taskRevision:2,knowledgeId:id,knowledgeRevision:1};
 assert.deepEqual(run(r),ack);r.shared.tasks[taskKey].revision=3;assert.deepEqual(run(r),ack);
 rejected(r,{...intent,values:{...values,action:'Different'}});rejected(r,intent,{...actor,roomId:'other'});
});
test('corrupt receipt, changed saved knowledge, missing link or history deny replay',()=>{
 for(const change of [r=>r.operations.knowledgeWrites.alice.knowledgeA.digest='bad',r=>r.shared.knowledge[id].action='Changed',r=>delete r.shared.knowledge[id],r=>r.shared.tasks[taskKey].knowledgeId='',r=>r.shared.tasks[taskKey].history.pop(),r=>r.operations.knowledgeTombstones={[id]:2}]){const r=commit().room;change(r);rejected(r);}
});
test('rejects unproven edit, unsupported unlink and oversized room',()=>{
 rejected(fixture(),{...intent,kind:'edit',knowledgeId:id,expectedKnowledgeRevision:1});
 const {values:ignored,...base}=intent;rejected(fixture(),{...base,kind:'unlink',knowledgeId:id,expectedKnowledgeRevision:1});
 const r=fixture();r.internal.large='x'.repeat(2097152);rejected(r);
 const s=fixture();let p=s;for(let n=0;n<66;n++){p.deep={};p=p.deep;}rejected(s);
});
test('rejects malformed current display name during replay',()=>{
 const r=commit().room;r.internal.identities.alice.displayName=' ';rejected(r);
});
test('rejects malformed recurrence link fields instead of treating falsy values as empty',()=>{
 for(const patch of [{recurringParentId:null},{nextRecurringTaskId:false},{recurrenceRule:{occurrenceDate:0}}]){const r=fixture();Object.assign(r.shared.tasks[taskKey],patch);rejected(r);}
});

const admin={uid:'admin',roomId:'room-a',now:actor.now+100};
const edit={kind:'edit',requestId:'editA',taskKey,expectedTaskRevision:2,knowledgeId:id,expectedKnowledgeRevision:1,values:{...values,action:'Updated'}};
const second={...edit,requestId:'editB',expectedTaskRevision:3,expectedKnowledgeRevision:2,values:{...values,title:'Revised',action:'Second update'}};
const edited=()=>commit(commit().room,edit,admin).room;
test('edits linked staged knowledge as another editor and retains immutable creation metadata',()=>{
 const old=commit().room,result=commit(old,edit,admin),next=result.room,t=next.shared.tasks[taskKey];
 assert.deepEqual(next.shared.knowledge[id],{...edit.values,id,taskId:taskKey,author:'Alice',revision:2,createdAt:actor.now});
 assert.equal(result.taskRevision,3);assert.equal(result.knowledgeRevision,2);assert.equal(t.knowledgeId,id);assert.equal(t.revision,3);assert.equal(t.updatedBy,'Admin');
 assert.deepEqual(t.history.slice(0,-1),old.shared.tasks[taskKey].history);assert.equal(t.history.at(-1).author,'Admin');
 assert.deepEqual(next.shared.knowledge.other,old.shared.knowledge.other);assert.deepEqual(next.shared.schedules,old.shared.schedules);assert.deepEqual(next.personal,old.personal);
 assert.deepEqual(next.operations.knowledgeWrites.alice,old.operations.knowledgeWrites.alice);
 const r=next.operations.knowledgeWrites.admin.editA;assert.equal(r.previousRowDigest,old.operations.knowledgeWrites.alice.knowledgeA.rowDigest);assert.equal(r.authorName,'Admin');assert.equal(Object.hasOwn(r,'values'),false);
});
test('historical create and edit retries do not roll back a later edit',()=>{
 const first=edited(),r=commit(first,second,{...actor,now:admin.now+1}).room;
 assert.deepEqual(run(r),{action:'replayed',taskKey,taskRevision:2,knowledgeId:id,knowledgeRevision:1});
 assert.deepEqual(run(r,edit,admin),{action:'replayed',taskKey,taskRevision:3,knowledgeId:id,knowledgeRevision:2});
 assert.deepEqual(run(r,second),{action:'replayed',taskKey,taskRevision:4,knowledgeId:id,knowledgeRevision:3});
 assert.equal(r.shared.knowledge[id].action,'Second update');
 rejected(r,{...edit,values:{...edit.values,action:'Forged'}},admin);
 rejected(r,edit,{...admin,roomId:'other'});
});
test('edit rejects stale task or knowledge revision, no-op, unauthorized actor, and reused request ID',()=>{
 const r=commit().room;
 for(const cmd of [{...edit,expectedTaskRevision:1},{...edit,expectedKnowledgeRevision:2},{...edit,values},{...edit,knowledgeId:'other'},{...edit,requestId:'knowledgeA'}])rejected(r,cmd);
 rejected(r,edit,{...actor,uid:'bob'});const next=edited();rejected(next,edit,{...admin,uid:'bob'});
 const suspended=structuredClone(next);suspended.internal.identities.admin.suspendedAt=0;rejected(suspended,edit,admin);
});
test('edit refuses imported or corrupted knowledge even when both links appear valid',()=>{
 for(const patch of [r=>delete r.operations.knowledgeWrites.alice.knowledgeA,r=>r.shared.knowledge[id].action='tampered',r=>r.shared.tasks[taskKey].history.pop(),r=>r.shared.tasks.legacy.knowledgeId=id,r=>r.shared.knowledge[id].createdAt++,r=>r.operations.knowledgeTombstones={[id]:2}]){const r=commit().room;patch(r);rejected(r,edit,admin);}
});
test('corrupted intermediate receipts or activity deny historical replay and new edit',()=>{
 const good=commit(edited(),second,{...actor,now:admin.now+1}).room;
 const next={...second,requestId:'editC',expectedTaskRevision:4,expectedKnowledgeRevision:3,values:{...second.values,action:'Third'}};
 for(const patch of [r=>delete r.operations.knowledgeWrites.admin.editA,r=>r.operations.knowledgeWrites.admin.editA.previousRowDigest='0'.repeat(64),r=>r.operations.knowledgeWrites.admin.editA.taskRevision=2,r=>r.operations.knowledgeWrites.admin.editA.knowledgeRevision=3,r=>r.shared.tasks[taskKey].history.splice(2,1),r=>r.operations.knowledgeWrites.admin.editA.authorName='Wrong',r=>r.shared.knowledge[id].title='Changed']){
  const r=structuredClone(good);patch(r);rejected(r);rejected(r,next,{...actor,now:admin.now+2});
 }
});
test('rejects duplicate or reordered knowledge activity in the historical chain',()=>{
 const original=commit(edited(),second,{...actor,now:admin.now+1}).room;
 for(const patch of [h=>h.push(h[1]),h=>[h[1],h[2]]=[h[2],h[1]]]){
  const r=structuredClone(original);patch(r.shared.tasks[taskKey].history);rejected(r);rejected(r,edit,admin);
 }
});
