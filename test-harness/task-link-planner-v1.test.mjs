import test from 'node:test';
import assert from 'node:assert/strict';
import {planRoomTaskLinkV1} from '../security/staged-task-link-v1.mjs';
import {taskLinkAckV1} from '../security/task-link-wire-v1.mjs';
const actor={uid:'alice',roomId:'room',now:1800000000000};
const room=()=>({access:{members:{alice:'editor',bob:'viewer'}},shared:{tasks:{a:{id:'a',revision:2,status:'open'},b:{id:'b',revision:3,status:'open'}}},internal:{identities:{alice:{approved:true},bob:{approved:true}},workflowV148Rest:{savedViews:{keep:{x:1}}}},personal:{bob:{todos:{keep:{text:'private'}}}}});
const cmd=(more={})=>({kind:'related',requestId:'link-1',taskKey:'a',peerKey:'b',expectedRevision:2,expected:{forward:false,reverse:false},linked:true,...more});
test('commits only the migrated sidecar and opaque receipt, preserving task revisions and private collections',()=>{
  const r=room(),before=structuredClone(r),out=planRoomTaskLinkV1(r,cmd(),actor);assert.equal(out.action,'commit');
  assert.deepEqual(out.room.internal.workflowV148Rest,{savedViews:{keep:{x:1}},relations:{a:{b:true},b:{a:true}}});
  assert.deepEqual(out.room.shared,before.shared);assert.deepEqual(out.room.personal,before.personal);assert.deepEqual(out.room.access,before.access);assert.deepEqual(r,before);
  assert.match(out.room.operations.taskLinkWrites.alice['link-1'].digest,/^[0-9a-f]{64}$/);assert.deepEqual(Object.keys(out.room.operations.taskLinkWrites.alice['link-1']).sort(),['committedAt','digest']);
});
test('viewer, suspended actor and missing approval cannot mutate or replay',()=>{
  const r=room();assert.equal(planRoomTaskLinkV1(r,cmd(),{...actor,uid:'bob'}).reason,'not-authorized');
  const out=planRoomTaskLinkV1(r,cmd(),actor);assert.equal(out.action,'commit');out.room.internal.identities.alice.suspendedAt=actor.now;assert.equal(planRoomTaskLinkV1(out.room,cmd(),actor).reason,'not-authorized');
  const unapproved=room();unapproved.internal.identities.alice.approved=false;assert.equal(planRoomTaskLinkV1(unapproved,cmd(),actor).reason,'not-authorized');
});
test('retries return only the historical ACK and never resurrect a later removed edge',()=>{
  const first=planRoomTaskLinkV1(room(),cmd(),actor);assert.equal(first.action,'commit');
  const remove=cmd({requestId:'unlink-1',linked:false,expected:{forward:true,reverse:true}}),second=planRoomTaskLinkV1(first.room,remove,actor);assert.equal(second.action,'commit');
  assert.deepEqual(planRoomTaskLinkV1(second.room,cmd(),actor),{action:'replayed',taskKey:'a',peerKey:'b',requestId:'link-1',kind:'related',linked:true});
  assert.equal(planRoomTaskLinkV1(second.room,cmd({kind:'prerequisite'}),actor).reason,'request-id-reused');assert.equal(second.room.internal.workflowV148Rest.relations,undefined);
});
test('stale revision or edge baseline is rejected with no new receipt',()=>{
  const r=room();r.internal.workflowV148Rest.relations={b:{a:true}};
  assert.equal(planRoomTaskLinkV1(r,cmd(),actor).action,'deny');assert.equal(planRoomTaskLinkV1(room(),cmd({expectedRevision:1}),actor).action,'deny');assert.equal(r.operations,undefined);
});
test('ACK is exact and bound to command identity, direction and operation',()=>{
  const ack={status:'applied',taskKey:'a',peerKey:'b',requestId:'link-1',kind:'related',linked:true};assert.deepEqual(taskLinkAckV1(cmd(),ack),ack);
  for(const x of [{...ack,peerKey:'c'},{...ack,requestId:'wrong'},{...ack,linked:false},{...ack,kind:'prerequisite'},{...ack,extra:'private'}])assert.equal(taskLinkAckV1(cmd(),x),null);
});
