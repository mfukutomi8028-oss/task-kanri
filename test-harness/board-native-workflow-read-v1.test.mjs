import test from 'node:test';
import assert from 'node:assert/strict';
import * as protocol from '../board-workflow-scope-v1.mjs';

const scope=Object.freeze({status:'bound',uid:'alice-uid',roomId:'room-a',displayName:'Alice',role:'editor'});
const sharedPath='rooms/room-a/workflowSharedV1';
const ownPath='boardPrivateV1/room-a/alice-uid/workflowV1';
function fixture(){
  let current=scope;
  const subs=new Map(),closed=[],changes=[],refCalls=[];
  const db={};
  const sdk={ref:(actual,path)=>{assert.equal(actual,db);refCalls.push(path);return path;},onValue:(path,receive,failed)=>{assert.ok(!subs.has(path));subs.set(path,{receive,failed});return ()=>closed.push(path);}};
  const reader=protocol.createScopedWorkflowReader({scope,readScope:()=>current,db,sdk,onChange:value=>changes.push(value)});
  return {reader,subs,changes,closed,refCalls,retire:()=>{current=null;},emit:(path,value)=>subs.get(path).receive({val:()=>value}),fail:path=>subs.get(path).failed(Error('permission-denied'))};
}
const shared={dependencies:{t1:{t2:true}},relations:{t1:{t3:true}},archives:{t1:{archivedAt:1}},duplicates:{t2:{targetId:'t1'}}};
const own={reminders:{t1:{at:12,note:'Private',updatedAt:1}},inbox:{i1:{taskId:'t1',title:'Private',readAt:0}},savedView:{taskLayout:'list',updatedAt:2}};

test('exactly two subscriptions replace mixed legacy parent reads',()=>{
  const f=fixture();f.reader.start();f.reader.start();assert.deepEqual(f.refCalls,[sharedPath,ownPath]);assert.equal(f.reader.read().state,'loading');
});
test('shared and owner snapshots are independently retained and become ready together',()=>{
  const f=fixture();f.reader.start();f.emit(ownPath,own);assert.equal(f.reader.read().state,'loading');f.emit(sharedPath,shared);
  assert.deepEqual(f.reader.read(),{state:'ready',shared,personal:own});assert.equal(f.changes.length,2);
  f.emit(sharedPath,{relations:{t2:{t1:true}}});assert.deepEqual(f.reader.read(),{state:'ready',shared:{relations:{t2:{t1:true}}},personal:own});
});
test('empty records are valid, unexpected mixed fields and malformed roots are rejected',()=>{
  const f=fixture();f.reader.start();f.emit(sharedPath,null);f.emit(ownPath,null);assert.deepEqual(f.reader.read(),{state:'ready',shared:{},personal:{}});
  f.emit(sharedPath,{...shared,inbox:{bob:{secret:'No'}}});assert.equal(f.reader.read().state,'error');assert.deepEqual(f.reader.read().shared,{});
  f.emit(sharedPath,shared);f.emit(ownPath,{...own,dependencies:{}});assert.equal(f.reader.read().state,'error');assert.deepEqual(f.reader.read().personal,{});
  f.emit(ownPath,own);f.emit(sharedPath,[]);assert.equal(f.reader.read().state,'error');assert.deepEqual(f.reader.read().shared,{});
});
test('permission failure clears only the failed partition, not a newer unrelated snapshot',()=>{
  const f=fixture();f.reader.start();f.emit(sharedPath,shared);f.emit(ownPath,own);f.fail(ownPath);assert.deepEqual(f.reader.read(),{state:'error',shared,personal:{}});
  f.emit(ownPath,{savedView:own.savedView});assert.deepEqual(f.reader.read(),{state:'ready',shared,personal:{savedView:own.savedView}});
});
test('retirement suppresses late callbacks and releases both subscriptions',()=>{
  const f=fixture();f.reader.start();f.emit(sharedPath,shared);f.emit(ownPath,own);f.retire();f.emit(ownPath,{inbox:{i2:{secret:'No'}}});assert.deepEqual(f.reader.read(),{state:'error',shared:{},personal:{}});assert.deepEqual(f.closed,[sharedPath,ownPath]);assert.equal(f.changes.length,2);
});
test('scope invalid before start, explicit disposal and unsafe path cannot subscribe',()=>{
  const f=fixture();f.retire();f.reader.start();assert.equal(f.refCalls.length,0);
  const g=fixture();g.reader.start();g.reader.dispose();g.reader.dispose();assert.equal(g.closed.length,2);assert.deepEqual(g.reader.read(),{state:'error',shared:{},personal:{}});
  assert.throws(()=>protocol.createScopedWorkflowReader({scope:{...scope,uid:'../bob'},readScope:()=>scope,db:{},sdk:{ref(){},onValue(){}},onChange(){}}));
});
