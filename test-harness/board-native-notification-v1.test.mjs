import test from 'node:test';
import assert from 'node:assert/strict';
import * as protocol from '../board-notification-delivery-v1.mjs';
const members={alice:{approved:true,role:'editor',displayName:'Alice'},bob:{approved:true,role:'viewer',displayName:'Bob'},carol:{approved:true,role:'editor',displayName:'Carol'}};
const authority={roomId:'room-a',uid:'alice',members};
const event={taskId:'task-a',type:'mention',title:'Mention',body:'Please check',createdAt:100};
const input={authority,operationId:'op-1',existingBatch:null,events:[{recipientUid:'bob',event}]};
const prepare=(overrides={})=>{assert.equal(typeof protocol.prepareNotificationBatch,'function');return protocol.prepareNotificationBatch({...input,...overrides});};
const delivery=(args={})=>{assert.equal(typeof protocol.prepareNotificationDelivery,'function');const batch=prepare().batch;return protocol.prepareNotificationDelivery({authority,batch,eventId:'alice~op-1~0',existingEvent:null,now:200,...args});};
test('prepare binds sender and recipient UIDs and emits an immutable durable queue path',()=>{
  const r=prepare();assert.equal(r.ok,true);assert.equal(r.path,'boardNotificationOutboxV1/room-a/alice/op-1');
  assert.deepEqual(r.batch,{roomId:'room-a',senderUid:'alice',operationId:'op-1',events:{'alice~op-1~0':{recipientUid:'bob',event:{...event,actor:'Alice',readAt:0},deliveredAt:0}}});
  assert.deepEqual(prepare(),r);assert.equal(Object.hasOwn(event,'actor'),false);
});
test('explicit UID resolves same-display-name recipients without name-based guessing',()=>{
  const duplicate={...members,carol:{...members.carol,displayName:'Bob'}};
  const r=prepare({authority:{...authority,members:duplicate},events:[{recipientUid:'carol',event}]});assert.equal(r.ok,true);assert.equal(r.batch.events['alice~op-1~0'].recipientUid,'carol');
  assert.equal(prepare({authority:{...authority,members:duplicate},events:[{recipient:'Bob',event}]}).ok,false);
});
test('unknown, revoked, self and malformed recipient or forged actor are rejected',()=>{
  for(const entry of [{recipientUid:'missing',event},{recipientUid:'alice',event},{recipientUid:'__proto__',event},{recipientUid:'bob',event:{...event,actor:'Carol'}},{recipientUid:'bob',event:{...event,readAt:1}}])assert.equal(prepare({events:[entry]}).ok,false);
  assert.equal(prepare({authority:{...authority,members:{...members,bob:{...members.bob,approved:false}}}}).ok,false);
});
test('invalid sender authority, event identity, type or oversized payload cannot queue',()=>{
  for(const overrides of [{operationId:'a/b'},{operationId:'constructor'},{authority:{...authority,uid:'missing'}},{authority:{...authority,members:{...members,alice:{...members.alice,role:'viewer'}}}},{events:[{recipientUid:'bob',event:{...event,type:'unknown'}}]},{events:[{recipientUid:'bob',event:{...event,body:'x'.repeat(301)}}]},{events:[]},{events:[{recipientUid:'bob',event:{...event,createdAt:NaN}}]}])assert.equal(prepare(overrides).ok,false);
});
test('delivery and durable completion marker are one proposed atomic patch',()=>{
  const r=delivery();assert.equal(r.ok,true);assert.deepEqual(r.updates,{'boardPrivateV1/room-a/bob/workflowV1/inbox/alice~op-1~0':{...event,actor:'Alice',readAt:0},'boardNotificationOutboxV1/room-a/alice/op-1/events/alice~op-1~0/deliveredAt':200});
});
test('retry after delivery preserves read state; no overwrite of a different event',()=>{
  const old={...event,actor:'Alice',readAt:150};const r=delivery({existingEvent:old});assert.equal(r.ok,true);assert.deepEqual(r.updates,{'boardNotificationOutboxV1/room-a/alice/op-1/events/alice~op-1~0/deliveredAt':200});
  assert.equal(delivery({existingEvent:{...old,body:'other'}}).ok,false);assert.equal(delivery({existingEvent:{...old,readAt:-1}}).ok,false);
});
test('completed queue entry replay is a no-op and cannot recreate an absent inbox event',()=>{
  const batch=prepare().batch;batch.events['alice~op-1~0'].deliveredAt=200;
  const r=delivery({batch,existingEvent:null,now:300});assert.deepEqual(r,{ok:true,alreadyDelivered:true,updates:{}});
});
test('revoked recipients, room mismatch and malformed queued entries are not acknowledged',()=>{
  const batch=prepare().batch;assert.equal(delivery({authority:{...authority,members:{...members,bob:{...members.bob,approved:false}}}}).ok,false);
  assert.equal(delivery({authority:{...authority,roomId:'room-b'}}).ok,false);assert.equal(delivery({eventId:'other'}).ok,false);
  batch.events['alice~op-1~0'].event.readAt=10;assert.equal(delivery({batch}).ok,false);
});
test('multiple senders with the same operation ID cannot collide in a recipient inbox',()=>{
  const second=prepare({authority:{...authority,uid:'carol'}});const first=prepare();
  assert.equal(second.ok,true);assert.notEqual(Object.keys(first.batch.events)[0],Object.keys(second.batch.events)[0]);
});
test('an existing batch is immutable; identical replay does not reset delivery acknowledgements',()=>{
  const saved=prepare().batch;saved.events['alice~op-1~0'].deliveredAt=200;
  assert.deepEqual(prepare({existingBatch:saved}),{ok:true,alreadyQueued:true});
  assert.equal(prepare({existingBatch:saved,events:[{recipientUid:'bob',event:{...event,body:'different'}}]}).ok,false);
  assert.equal(prepare({existingBatch:undefined}).ok,false);
});
