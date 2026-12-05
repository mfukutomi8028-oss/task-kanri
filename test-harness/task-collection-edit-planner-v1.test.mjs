import test from 'node:test';
import assert from 'node:assert/strict';
import {planRoomTaskCollectionEditV1,planRoomTaskDetailEditV1} from '../security/staged-task-edit-contract-v577.mjs';
const trusted={uid:'alice',roomId:'room-a',now:1796428800000};
const details={assignee:'Alice',category:'IT',priority:'中',requester:'',dueDate:'',dueTime:'',pinned:false};
const before={id:'task-a',title:'Task',description:'Body',revision:1,status:'未着手',recurrence:'none',...details,tags:['Network'],checklist:[{id:'old-a',text:'Inspect',done:false},{id:'old-b',text:'Report',done:true}],comments:[{id:'c1',text:'Keep'}],history:[{id:'h1',text:'Keep'}],unknown:{preserve:1}};
const fixture=()=>({access:{members:{alice:'editor'}},internal:{identities:{alice:{approved:true,displayName:'Alice'}},meta:{users:['Alice'],categories:['IT']}},shared:{tasks:{'task-a':structuredClone(before)}}});
const command={taskKey:'task-a',expectedRevision:1,requestId:'collection-a',title:'Task',description:'Body',details,collections:{tags:['IT'],checklist:[{id:'old-b',text:'Report changed',done:false},{id:'',text:'New',done:true}]}};
test('retains existing IDs, allocates new IDs, appends history and preserves unrelated data',()=>{
  const room=fixture(),original=structuredClone(room),result=planRoomTaskCollectionEditV1(room,command,trusted);
  assert.equal(result.action,'commit');const saved=result.room.shared.tasks['task-a'];assert.equal(saved.revision,2);assert.equal(saved.updatedBy,'Alice');assert.deepEqual(saved.tags,['IT']);
  assert.deepEqual(saved.checklist[0],{id:'old-b',text:'Report changed',done:false});assert.match(saved.checklist[1].id,/^taskChecklist_[0-9a-f]{64}$/);assert.equal(saved.checklist[1].done,true);
  assert.deepEqual(saved.comments,before.comments);assert.deepEqual(saved.unknown,before.unknown);assert.deepEqual(saved.history[0],before.history[0]);assert.equal(saved.history.length,2);assert.deepEqual(room,original);
  assert.equal(planRoomTaskCollectionEditV1(result.room,command,trusted).action,'replayed');
  const bad=structuredClone(result.room);bad.shared.tasks['task-a'].checklist[0].done=true;
  assert.equal(planRoomTaskCollectionEditV1(bad,command,trusted).action,'deny');
  assert.equal(planRoomTaskCollectionEditV1(result.room,{...command,collections:{...command.collections,tags:['Different']}},trusted).action,'deny');
});
test('explicit clear elides both lists without removing history or comments',()=>{
  const intent={...command,collections:{tags:[],checklist:[]}},result=planRoomTaskCollectionEditV1(fixture(),intent,trusted);
  assert.equal(result.action,'commit');const saved=result.room.shared.tasks['task-a'];assert.equal(Object.hasOwn(saved,'tags'),false);assert.equal(Object.hasOwn(saved,'checklist'),false);assert.deepEqual(saved.comments,before.comments);assert.equal(planRoomTaskCollectionEditV1(result.room,intent,trusted).action,'replayed');
});
test('denies forged IDs, malformed legacy lists, recurrence, stale revision and revoked identity',()=>{
  const invalid={...command,collections:{tags:[],checklist:[{id:'foreign',text:'Forged',done:false}]}};
  assert.equal(planRoomTaskCollectionEditV1(fixture(),invalid,trusted).action,'deny');
  for(const mutate of [r=>r.shared.tasks['task-a'].checklist=[{text:'legacy',done:false}],r=>r.shared.tasks['task-a'].recurrence='weekly',r=>r.shared.tasks['task-a'].revision++,r=>r.internal.identities.alice.approved=false,r=>r.access.members.alice='viewer']){
    const room=fixture();mutate(room);assert.equal(planRoomTaskCollectionEditV1(room,command,trusted).action,'deny');
  }
  assert.equal(planRoomTaskDetailEditV1(fixture(),command,trusted).action,'deny');
});
