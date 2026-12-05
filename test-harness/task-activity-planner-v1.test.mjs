import test from 'node:test';
import assert from 'node:assert/strict';
import {planRoomTaskActivityV1} from '../security/staged-task-activity-write-v1.mjs';
const trusted={uid:'alice',roomId:'room-a',now:1796428800000};
const row={id:'task-a',title:'Inspection',description:'Body',status:'未着手',revision:3,recurrence:'none',tags:['IT'],checklist:[{id:'check-a',text:'Inspect',done:false},{id:'check-b',text:'Report',done:true}],comments:[{id:'comment-old',author:'Member',text:'Old',type:'作業メモ',createdAt:1796428700000,reactions:{like:true}}],history:[{id:'history-old',text:'Original'}],unknown:{preserve:true}};
const fixture=()=>({access:{members:{alice:'editor'}},internal:{identities:{alice:{approved:true,displayName:'Alice'}}},shared:{tasks:{'task-a':structuredClone(row),'task-b':{id:'task-b',title:'Other',recurrence:'none'}},businessMemos:{memo:{title:'Keep'}}}});
const toggle={taskKey:'task-a',expectedRevision:3,requestId:'activity-check-a',activity:{kind:'checklist-set',itemId:'check-a',done:true}};
const add={taskKey:'task-a',expectedRevision:3,requestId:'activity-comment-a',activity:{kind:'comment-add',type:'業者回答',text:' New response '}};
test('direct toggle updates only target item and audit metadata, not unrelated task fields',()=>{
  const room=fixture(),original=structuredClone(room),result=planRoomTaskActivityV1(room,toggle,trusted);
  assert.equal(result.action,'commit');const saved=result.room.shared.tasks['task-a'];
  assert.equal(saved.revision,4);assert.equal(saved.updatedBy,'Alice');assert.equal(saved.updatedAt,trusted.now);
  assert.deepEqual(saved.checklist,[{...row.checklist[0],done:true},row.checklist[1]]);
  for(const key of ['title','description','status','tags','comments','unknown'])assert.deepEqual(saved[key],row[key]);
  assert.deepEqual(saved.history[0],row.history[0]);assert.equal(saved.history[1].author,'Alice');assert.equal(saved.history.length,2);
  assert.deepEqual(result.room.shared.tasks['task-b'],original.shared.tasks['task-b']);assert.deepEqual(result.room.shared.businessMemos,original.shared.businessMemos);assert.deepEqual(room,original);
  assert.equal(planRoomTaskActivityV1(result.room,toggle,trusted).action,'replayed');
  const corrupt=structuredClone(result.room);corrupt.shared.tasks['task-a'].checklist[0].done=false;
  assert.equal(planRoomTaskActivityV1(corrupt,toggle,trusted).action,'deny');
  const later=structuredClone(result.room);later.shared.tasks['task-a'].revision++;later.shared.tasks['task-a'].checklist[0].done=false;
  assert.equal(planRoomTaskActivityV1(later,toggle,trusted).action,'replayed');
});
test('append has deterministic server identity and time, preserves prior metadata, and replays only exact payload',()=>{
  const result=planRoomTaskActivityV1(fixture(),add,trusted);assert.equal(result.action,'commit');
  const saved=result.room.shared.tasks['task-a'];assert.deepEqual(saved.comments[0],row.comments[0]);assert.match(saved.comments[1].id,/^taskComment_[0-9a-f]{64}$/);
  assert.deepEqual({...saved.comments[1],id:'new'},{id:'new',author:'Alice',authorUid:'alice',type:'業者回答',text:'New response',createdAt:trusted.now});
  assert.deepEqual(saved.checklist,row.checklist);assert.equal(saved.history.length,2);
  assert.equal(planRoomTaskActivityV1(result.room,add,{...trusted,now:trusted.now+100}).action,'replayed');
  assert.equal(planRoomTaskActivityV1(result.room,{...add,activity:{...add.activity,text:'Different'}},trusted).action,'deny');
  const corrupt=structuredClone(result.room);corrupt.shared.tasks['task-a'].comments[1].author='Forged';assert.equal(planRoomTaskActivityV1(corrupt,add,trusted).action,'deny');
});
test('denies stale, recurring, missing item, legacy malformed thread and unapproved actors',()=>{
  for(const mutate of [r=>r.access.members.alice='viewer',r=>r.internal.identities.alice.approved=false,r=>r.internal.identities.alice.suspendedAt=1,r=>r.shared.tasks['task-a'].revision++,r=>r.shared.tasks['task-a'].recurrence='weekly',r=>r.shared.tasks['task-b'].recurringParentId='task-a']){
    const room=fixture();mutate(room);assert.equal(planRoomTaskActivityV1(room,toggle,trusted).action,'deny');
  }
  const legacy=fixture();legacy.shared.tasks['task-a'].comments=[{text:'Legacy'}];assert.equal(planRoomTaskActivityV1(legacy,add,trusted).action,'deny');
  assert.equal(planRoomTaskActivityV1(fixture(),{...toggle,activity:{...toggle.activity,itemId:'absent'}},trusted).action,'deny');
});

test('reply stays in same task, preserves original comment and uses exact historical receipt',()=>{
  const command={...add,requestId:'reply-a',activity:{kind:'comment-reply',type:'作業メモ',text:'Reply',replyTo:'comment-old'}};
  const result=planRoomTaskActivityV1(fixture(),command,trusted);assert.equal(result.action,'commit');
  const saved=result.room.shared.tasks['task-a'];assert.deepEqual(saved.comments[0],row.comments[0]);
  assert.equal(saved.comments[1].replyTo,'comment-old');assert.equal(saved.comments[1].authorUid,'alice');
  assert.equal(planRoomTaskActivityV1(result.room,command,trusted).action,'replayed');
  assert.equal(planRoomTaskActivityV1(result.room,{...command,activity:{...command.activity,replyTo:'elsewhere'}},trusted).action,'deny');
  assert.equal(planRoomTaskActivityV1(fixture(),{...command,activity:{...command.activity,replyTo:'elsewhere'}},trusted).action,'deny');
});
