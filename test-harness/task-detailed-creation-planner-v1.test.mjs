import test from 'node:test';
import assert from 'node:assert/strict';
import {planRoomDetailedTaskCreationV1,planStagedTaskLifecycle,validStagedTaskLifecycleIntent,stagedTaskCreateKey} from '../security/staged-task-lifecycle.mjs';
const trusted={uid:'alice',roomId:'room-a',now:1796428800000};
const fixture=()=>({access:{members:{alice:'editor'}},internal:{identities:{alice:{approved:true,displayName:'Alice'}},meta:{users:['Alice','Carol'],categories:['IT']}},shared:{schedules:{keep:{title:'Keep unchanged'}}}});
const values={title:' Inspection ',description:'Body',assignee:'Carol',category:'IT',status:'未着手',priority:'高',dueDate:'2028-02-29',dueTime:'09:30',requester:'Bob',tags:[' network '],checklist:[{text:'Check',done:false}],pinned:true,recurrence:'none'};
const intent={kind:'create',requestId:'create-a',values};
test('detailed creation uses canonical ID, server actor and immutable unrelated schedules',()=>{
  const room=fixture(),before=structuredClone(room),result=planRoomDetailedTaskCreationV1(room,intent,trusted);
  assert.equal(result.action,'commit');const id=stagedTaskCreateKey('alice','create-a');assert.equal(result.taskKey,id);
  const row=result.room.shared.tasks[id];assert.equal(row.title,'Inspection');assert.equal(row.assignee,'Carol');assert.equal(row.createdBy,'Alice');assert.equal(row.dueTime,'09:30');assert.deepEqual(row.tags,['network']);assert.equal(row.checklist[0].done,false);assert.match(row.checklist[0].id,/^taskChecklist_[0-9a-f]{64}$/);assert.equal(row.pinned,true);
  assert.deepEqual(result.room.shared.schedules,before.shared.schedules);assert.deepEqual(room,before);
  assert.equal(planRoomDetailedTaskCreationV1(result.room,intent,trusted).action,'replayed');
  const corrupt=structuredClone(result.room);corrupt.shared.tasks[id].checklist[0].done=true;
  assert.equal(planRoomDetailedTaskCreationV1(corrupt,intent,trusted).action,'deny');
  assert.equal(planRoomDetailedTaskCreationV1(result.room,{...intent,values:{...values,title:'different'}},trusted).action,'deny');
});
test('empty lists survive RTDB elision and the legacy route rejects detailed creation',()=>{
  const command={...intent,values:{...values,tags:[],checklist:[]}};
  assert.equal(validStagedTaskLifecycleIntent(command),false);assert.equal(planStagedTaskLifecycle(fixture(),command,trusted).action,'deny');
  const result=planRoomDetailedTaskCreationV1(fixture(),command,trusted);assert.equal(result.action,'commit');
  const row=result.room.shared.tasks[result.taskKey];assert.equal(Object.hasOwn(row,'tags'),false);assert.equal(Object.hasOwn(row,'checklist'),false);
  assert.equal(planRoomDetailedTaskCreationV1(result.room,command,trusted).action,'replayed');
  assert.equal(planStagedTaskLifecycle(result.room,{kind:'create',requestId:command.requestId,title:'Other',description:''},trusted).action,'deny');
});
test('revoked approval, viewers, unknown choices and room capacity deny creation',()=>{
  for(const change of [r=>r.access.members.alice='viewer',r=>r.internal.identities.alice.approved=false,r=>delete r.internal.meta,r=>r.shared.tasks=Object.fromEntries(Array.from({length:500},(_,i)=>['task'+i,{}]))]){
    const room=fixture();change(room);assert.equal(planRoomDetailedTaskCreationV1(room,intent,trusted).action,'deny');
  }
  assert.equal(planRoomDetailedTaskCreationV1(fixture(),{...intent,values:{...values,assignee:'Unknown'}},trusted).action,'deny');
});
