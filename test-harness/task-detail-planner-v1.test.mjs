import test from 'node:test';
import assert from 'node:assert/strict';
import {planRoomTaskDetailEditV1,planRoomTaskEditV578} from '../security/staged-task-edit-contract-v577.mjs';
const current={assignee:'Alice',category:'IT',priority:'中',requester:'',dueDate:'',dueTime:'',pinned:false};
const trusted={uid:'alice',now:1796428800000};
const room=()=>({access:{members:{alice:'editor'}},internal:{identities:{alice:{approved:true,displayName:'Alice'}},meta:{users:['Alice','Carol'],categories:['IT','General']}},shared:{tasks:{'task-a':{id:'task-a',title:'Old',description:'Old description',revision:1,recurrence:'none',status:'未着手',...current,history:[{text:'history'}],comments:[{text:'comment'}],unknown:{preserve:1}}}}});
const edit={taskKey:'task-a',requestId:'detail-a',expectedRevision:1,title:'Updated',description:'New',details:{...current,assignee:'Carol',category:'General',dueDate:'2028-02-29',dueTime:'09:30',priority:'高',requester:'Bob',pinned:true}};
test('ordinary detail edit reuses the original ledger and preserves unrelated fields',()=>{
  const before=room(),original=structuredClone(before),result=planRoomTaskDetailEditV1(before,edit,trusted);
  assert.equal(result.action,'commit');
  assert.deepEqual(result.room.shared.tasks['task-a'],{...original.shared.tasks['task-a'],...edit.details,title:'Updated',description:'New',revision:2,updatedAt:trusted.now});
  assert.equal(result.room.operations.taskEdits.alice['detail-a'].revision,2);
  assert.deepEqual(before,original);
  const replay=planRoomTaskDetailEditV1(result.room,edit,{...trusted,now:trusted.now+1});
  assert.equal(replay.action,'replayed');assert.deepEqual(replay.room,result.room);
  const damaged=structuredClone(result.room);damaged.shared.tasks['task-a'].pinned=false;
  assert.equal(planRoomTaskDetailEditV1(damaged,edit,trusted).action,'deny');
  assert.equal(planRoomTaskDetailEditV1(result.room,{...edit,details:{...edit.details,pinned:false}},trusted).action,'deny');
});
test('detail edits deny recurrence, invalid metadata, stale revision, viewer, and missing fields',()=>{
  const cases=[r=>r.shared.tasks['task-a'].recurrence='weekly',r=>r.shared.tasks.child={recurringParentId:'task-a'},r=>delete r.internal.meta,r=>r.shared.tasks['task-a'].revision=2,r=>r.access.members.alice='viewer',r=>delete r.shared.tasks['task-a'].pinned];
  for(const change of cases){const r=room();change(r);assert.equal(planRoomTaskDetailEditV1(r,edit,trusted).action,'deny');}
  assert.equal(planRoomTaskDetailEditV1(room(),{...edit,details:{...edit.details,assignee:'Unconfigured'}},trusted).action,'deny');
});
test('legacy planner cannot accept the extended command',()=>{
  assert.equal(planRoomTaskEditV578(room(),edit,trusted).action,'deny');
  const {details,...legacy}=edit;assert.equal(planRoomTaskEditV578(room(),legacy,trusted).action,'commit');
});
