import test from 'node:test';
import assert from 'node:assert/strict';
import * as contract from '../security/staged-status-settings-contract.mjs';
const module=await import('../security/staged-task-status-transition.mjs').catch(error=>{if(error.code==='ERR_MODULE_NOT_FOUND'&&error.message.includes('staged-task-status-transition.mjs'))return {};throw error;});
const done='\u5b8c\u4e86',open='\u5bfe\u5fdc\u4e2d',waiting='Waiting A';
const fixture=()=>({personal:{alice:{statusSettings:{ownerUid:'alice',statuses:[waiting,done]}},bob:{statusSettings:{ownerUid:'bob',statuses:['Waiting B',done]}}},internal:{meta:{statuses:['Global only',done]}}});
const review=(room,from,to,uid='alice')=>{assert.equal(typeof module.reviewStagedTaskStatusTransition,'function','status transition review not implemented');const copy=structuredClone(room);const result=module.reviewStagedTaskStatusTransition(room,uid,from,to);assert.deepEqual(room,copy);return result;};
test('canonical fixed states and exact owned custom target can be selected',()=>{
 const room=fixture();assert.equal(review(room,open,waiting),null);assert.equal(review(room,waiting,done),null);assert.equal(review(room,done,waiting),null);assert.equal(review({},done,open),null);
});
test('a canonical shared custom source can be left without borrowing its owner settings',()=>{
 assert.equal(review(fixture(),'Waiting B',done),null);assert.equal(review(fixture(),'Waiting B',waiting),null);assert.equal(review({},'Former label',open),null);
});
test('unregistered, other-account and global fallback targets are rejected',()=>{
 for(const target of ['Unknown','Waiting B','Global only','waiting a','Waiting  A'])assert.equal(review(fixture(),open,target),'unreviewed-status');
 assert.equal(review({},open,waiting),'unreviewed-status');assert.equal(review(fixture(),open,waiting,'bob'),'unreviewed-status');
});
test('malformed or misbound owned settings cannot authorize a custom target',()=>{
 for(const value of [null,{}, {ownerUid:'bob',statuses:[waiting,done]}, {ownerUid:'alice',statuses:[waiting]}, {ownerUid:'alice',statuses:[waiting,'waiting a',done]}, {ownerUid:'alice',statuses:[waiting,done],extra:true}]){
  const room=fixture();room.personal.alice.statusSettings=value;assert.equal(review(room,open,waiting),'unreviewed-status');assert.equal(review(room,open,done),null);
 }
});
test('normalized aliases of completion or built-in status are rejected rather than relabeled',()=>{
 for(const alias of ['\u5b8c \u4e86','\u5bfe \u5fdc\u4e2d']){
  assert.equal(review(fixture(),alias,open),'unreviewed-task');assert.equal(review(fixture(),open,alias),'invalid-intent');
 }
});
test('malformed source and target labels fail closed',()=>{
 for(const bad of [null,1,'',' ', ' x','x\n','\uff21','a\u202eb','\ud800','x'.repeat(21)]){
  assert.equal(review(fixture(),bad,open),'unreviewed-task');assert.equal(review(fixture(),open,bad),'invalid-intent');
 }
});
test('normalized no-op must not create a new revision',()=>{
 assert.equal(review(fixture(),waiting,waiting),'no-change');assert.equal(review(fixture(),'waiting a',waiting),'no-change');assert.equal(review(fixture(),done,done),'no-change');
});
test('transition syntax is bounded and never treats a completion alias as open',()=>{
 assert.equal(typeof contract.validStagedTaskTransitionStatus,'function','transition syntax not implemented');
 for(const value of [done,open,waiting,'x'.repeat(20)])assert.equal(contract.validStagedTaskTransitionStatus(value),true);
 for(const value of ['\u5b8c \u4e86','\u5bfe \u5fdc\u4e2d','x'.repeat(21),null,' A','\uff21','a\u202eb'])assert.equal(contract.validStagedTaskTransitionStatus(value),false);
});
