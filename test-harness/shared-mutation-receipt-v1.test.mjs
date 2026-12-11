import assert from 'node:assert/strict';
import {test} from 'node:test';
import * as receipts from '../security/shared-mutation-receipt-v1.mjs';

const scope=Object.freeze({status:'bound',roomId:'demo-room',uid:'editor_1',role:'editor',displayName:'Alice'});
const now=1700000000000;
const fingerprint=JSON.stringify({archive:null,edges:{incoming:[],out:[]},knowledge:{},schedules:{},start:null,task:{id:'task-a',revision:3,title:'synthetic'}});
const deletion={kind:'delete-task',base:{roomId:scope.roomId,uid:scope.uid,displayName:scope.displayName,id:'task-a',fingerprint}};
const merge={kind:'merge-duplicate',source:'task-a',target:'task-b',expectedSourceRevision:3,expectedTargetRevision:5};
const prepare=(overrides={})=>receipts.prepareSharedMutationReceipt({scope,operationId:'op-1',mode:'submit',request:deletion,existingReceipt:null,now,...overrides});

test('new deletion candidate contains identity, revision and digest but no record content',()=>{
  const r=prepare();assert.equal(r.ok,true);assert.equal(r.status,'candidate');
  assert.equal(r.path,'boardPrivateV1/demo-room/editor_1/sharedMutationReceiptsV1/op-1');
  assert.deepEqual(Object.keys(r.record).sort(),['committedAt','expectedRevision','kind','operationId','requestDigest','roomId','taskId','uid','version'].sort());
  assert.equal(r.record.taskId,'task-a');assert.equal(r.record.expectedRevision,3);
  assert.equal(r.record.committedAt,now);assert.match(r.record.requestDigest,/^[0-9a-f]{64}$/);
  assert.ok(!JSON.stringify(r.record).includes('synthetic'));assert.ok(Object.isFrozen(r.record));
});
test('matching authoritative receipt returns the original committed outcome without a new candidate',()=>{
  const original=prepare().record;
  const r=prepare({mode:'recover',existingReceipt:original,now:now+100});
  assert.equal(r.status,'committed');assert.deepEqual(r.record,original);
  assert.equal(prepare({existingReceipt:original,now:now+200}).status,'committed');
});
test('missing recovery receipt and absent authoritative read are unknown, not permission to retry',()=>{
  assert.deepEqual(prepare({mode:'recover'}),{ok:false,reason:'outcome-unknown'});
  assert.deepEqual(prepare({existingReceipt:undefined}),{ok:false,reason:'outcome-unknown'});
});
test('operation ID reuse with different request, target, revision or confirmation conflicts',()=>{
  const original=prepare().record;
  const changed={...deletion,base:{...deletion.base,fingerprint:fingerprint.replace('synthetic','changed')}};
  assert.equal(prepare({request:changed,existingReceipt:original}).reason,'receipt-conflict');
  assert.equal(prepare({request:merge,existingReceipt:original}).reason,'receipt-conflict');
  const m=prepare({request:merge}).record;
  assert.equal(prepare({request:{...merge,target:'task-c'},existingReceipt:m}).reason,'receipt-conflict');
  assert.equal(prepare({request:{...merge,expectedTargetRevision:6},existingReceipt:m}).reason,'receipt-conflict');
});
test('merge binds both task IDs and both revisions in immutable result',()=>{
  const r=prepare({request:merge});assert.equal(r.status,'candidate');
  assert.equal(r.record.kind,'merge-duplicate');assert.equal(r.record.taskId,'task-a');
  assert.equal(r.record.expectedRevision,3);assert.equal(r.record.targetId,'task-b');assert.equal(r.record.expectedTargetRevision,5);
  assert.notEqual(r.record.requestDigest,prepare().record.requestDigest);
});
test('replay cannot borrow another account, room or operation receipt',()=>{
  const original=prepare({request:merge}).record;
  assert.equal(prepare({request:merge,scope:{...scope,uid:'editor_2'},existingReceipt:original}).reason,'receipt-conflict');
  assert.equal(prepare({request:merge,scope:{...scope,roomId:'other-room'},existingReceipt:original}).reason,'receipt-conflict');
  assert.equal(prepare({request:merge,operationId:'op-2',existingReceipt:original}).reason,'receipt-conflict');
});
test('malformed receipt cannot be accepted as proof of commit',()=>{
  const original=prepare().record;
  for(const existingReceipt of [{...original,committedAt:0},{...original,version:2},{...original,extra:true},{...original,expectedRevision:4},false,[]]){
    assert.equal(prepare({existingReceipt}).reason,'receipt-conflict');
  }
});
test('invalid scope and invalid identifiers or confirmed revisions fail closed',()=>{
  for(const invalid of [{...scope,role:'viewer'},{...scope,status:'expired'},{...scope,uid:'__proto__'},{...scope,roomId:'a/b'}])assert.equal(prepare({scope:invalid}).reason,'invalid-scope');
  for(const operationId of ['','a/b','constructor','x'.repeat(97)])assert.equal(prepare({operationId}).reason,'invalid-request');
  for(const request of [{...merge,target:'task-a'},{...merge,expectedTargetRevision:-1},{...merge,expectedSourceRevision:Number.MAX_SAFE_INTEGER},{...deletion,base:{...deletion.base,uid:'other'}},{...deletion,base:{...deletion.base,fingerprint:'{}'}},{...deletion,base:{...deletion.base,id:'task-b'}},{...merge,actor:'spoof'}])assert.equal(prepare({request}).reason,'invalid-request');
});
test('invalid clock and unsupported request mode cannot propose a receipt',()=>{
  assert.equal(prepare({now:0}).reason,'invalid-request');
  assert.equal(prepare({mode:'retry'}).reason,'invalid-request');
});
