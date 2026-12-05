import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateLosslessSchemaV576,prepareSyntheticLosslessDraftV582} from '../security/classic-lossless-schema-v576.mjs';
import {syntheticRoomV582,syntheticUidMapV582,syntheticEmulatorOptionsV582} from './synthetic-room-v582.mjs';
const loaded=await import('../security/legacy-browser-storage-inventory.mjs').catch(e=>{if(e.code==='ERR_MODULE_NOT_FOUND'&&e.message.includes('legacy-browser-storage-inventory.mjs'))return {};throw e;});
const inspect=keys=>{assert.equal(typeof loaded.auditLegacyBrowserStorageKeys,'function','missing device key inventory');return loaded.auditLegacyBrowserStorageKeys(keys);};
const nameA='\u8077\u54e1A';
const nameB='\u8077\u54e1B';
function demo(fn){const prior=process.env.FIREBASE_DATABASE_EMULATOR_HOST;process.env.FIREBASE_DATABASE_EMULATOR_HOST='127.0.0.1:9001';try{return fn();}finally{if(prior===undefined)delete process.env.FIREBASE_DATABASE_EMULATOR_HOST;else process.env.FIREBASE_DATABASE_EMULATOR_HOST=prior;}}
function collision(alias,ownerKey,section){
 const room=syntheticRoomV582(),mapping=syntheticUidMapV582();
 room.meta.users.push(alias,ownerKey);mapping[alias]='aliasUid';mapping[ownerKey]='keyUid';
 const parent=section==='inbox'?room.workflowV152.inbox:room.workflowV148.reminders;
 parent[ownerKey]=section==='inbox'?{privateEvent:{taskId:'taskA',body:'Synthetic private event'}}:{taskA:{at:1795230000000,note:'Synthetic private reminder'}};
 return {room,mapping};
}
test('workflow migration refuses punctuation aliases in both private sidecar collections',()=>{
 for(const [alias,key] of [['A.B','A-B'],['A/B','A-B'],['A#B','A-B'],['A[B]','A-B-']])for(const section of ['inbox','reminders']){
  const {room,mapping}=collision(alias,key,section),before=structuredClone(room);
  const result=evaluateLosslessSchemaV576(room,mapping);
  assert.equal(result.reason,'workflow-owner-key-ambiguous');assert.equal(result.roundTripVerified,false);assert.equal(result.result,'NO_GO');
  const projection=demo(()=>prepareSyntheticLosslessDraftV582(room,mapping,syntheticEmulatorOptionsV582()));
  assert.equal(projection.draft,undefined);assert.equal(projection.report.reason,'workflow-owner-key-ambiguous');assert.deepEqual(room,before);
  assert.equal(JSON.stringify(projection.report).includes('Synthetic private'),false);
 }
});
test('workflow migration catches normalized, truncated, and historical ToDo owner aliases',()=>{
 for(const [alias,key] of [['\uff21-B','A-B'],[' A-B ','A-B'],['A'.repeat(60)+'Z','A'.repeat(60)],['ABCDEFGHIJKL-other','ABCDEFGHIJKL']]){
  const {room,mapping}=collision(alias,key,'inbox');
  assert.equal(evaluateLosslessSchemaV576(room,mapping).reason,'workflow-owner-key-ambiguous');
 }
 const {room,mapping}=collision('Old.Name','Old-Name','reminders');room.meta.users=room.meta.users.filter(n=>n!=='Old.Name');room.todos.todoA.owner='Old.Name';
 assert.equal(evaluateLosslessSchemaV576(room,mapping).reason,'workflow-owner-key-ambiguous');
});
test('duplicate listed workflow owner cannot silently acquire one private partition',()=>{
 const room=syntheticRoomV582();room.meta.users.push(nameA);
 assert.equal(evaluateLosslessSchemaV576(room,syntheticUidMapV582()).reason,'workflow-owner-key-ambiguous');
});
test('unaffected legacy names remain losslessly reviewable when no alias partition exists',()=>{
 const room=syntheticRoomV582(),mapping=syntheticUidMapV582();room.meta.users.push('Other.Name');mapping['Other.Name']='otherUid';
 assert.equal(evaluateLosslessSchemaV576(room,mapping).roundTripVerified,true);
 const prepared=demo(()=>prepareSyntheticLosslessDraftV582(room,mapping,syntheticEmulatorOptionsV582()));
 assert.equal(prepared.report.reason,'emulator-projection-only');assert.deepEqual(prepared.draft.personal.uidA.inbox,room.workflowV152.inbox[nameA]);assert.deepEqual(prepared.draft.personal.uidB.reminders,room.workflowV148.reminders[nameB]);
});
test('device key inventory distinguishes possible local records, settings, preferences and retired intents without exposing keys',()=>{
 const keys=['system-task-tasks:private-room','system-task-schedules:private-room','system-task-knowledge:private-room','system-task-todos:private-room','system-business-memos:private-room','system-task-start-dates:private-room','work-board-workflow-v148:private-room','work-board-workflow-v152:private-room','system-task-sticky-v659:private-room:private-owner','system-task-sticky-v659:another-room:other-owner','system-task-users:private-room','system-task-templates:private-room','system-task-statuses:private-room:private-owner','system-task-statuses-by-user:private-room','system-task-favorites:private-room:private-owner','system-task-origin-memo-v660:private-room:private-owner','system-task-origin-fold-v663:private-room:private-owner','originStickyPageV660:private-room:private-owner','workBoardMemoOrderV531:private-room:private-owner','workBoardTodayPanelOrderV531:private-room:private-owner','work-board-base-sort:private-room','systemTaskUser','systemTaskRoomId','wb-messaging-pending-links-v1|private-intent','firebase:authUser:private-key','unrecognized-private-key'];
 const before=structuredClone(keys),r=inspect(keys);
 assert.equal(r.result,'NO_GO');assert.equal(r.keysVerified,true);assert.equal(r.totalKeys,26);assert.deepEqual(r.totals,{recordSources:10,settings:4,preferences:7,selection:2,retiredIntents:1,unclassified:2});
 assert.equal(r.families.personalStickyNotes,2);assert.equal(r.families.tasks,1);assert.equal(r.families.workflowV148,1);assert.equal(r.families.workflowV152,1);assert.equal(r.families.taskTemplates,1);assert.equal(r.requiresDeviceReconciliation,true);assert.equal(r.valuesInspected,false);assert.equal(r.ownershipVerified,false);
 assert.deepEqual(keys,before);for(const forbidden of ['private-room','private-owner','private-intent','private-key','unrecognized-private-key','another-room','other-owner','firebase:authUser'])assert.equal(JSON.stringify(r).includes(forbidden),false);
});
test('key-only inventory does not imply a room, owner, record count or verified empty device',()=>{
 const r=inspect([]);assert.equal(r.result,'NO_GO');assert.equal(r.keysVerified,true);assert.equal(r.totalKeys,0);assert.equal(r.valuesInspected,false);assert.equal(r.ownershipVerified,false);assert.equal(r.requiresDeviceReconciliation,true);
 assert.deepEqual(inspect(undefined),{result:'NO_GO',scope:'device-key-inventory',keysVerified:false,reason:'invalid-key-list'});
 const k=inspect(['system-task-tasks:room:with:colon','system-task-sticky-v659:room:with:colon:owner','system-task-tasks:','system-task-tasks-not-a-family:room']);assert.equal(k.totals.recordSources,2);assert.equal(k.totals.unclassified,2);assert.equal(k.ownershipVerified,false);
});
test('key inventory refuses malformed, duplicate, accessor, sparse and oversized input without reading values',()=>{
 let accessed=0;const getter=[];Object.defineProperty(getter,'0',{enumerable:true,get(){accessed++;return 'private';}});
 const extra=['key'];extra.secret='private';
 for(const value of [null,{},'key',[null],[''],['same','same'],Array(1),getter,extra,['x'.repeat(4097)],Array.from({length:10001},(_,i)=>String(i)),Array.from({length:300},(_,i)=>String(i).padEnd(4096,'x'))]){
  const r=inspect(value);assert.equal(r.result,'NO_GO');assert.equal(r.keysVerified,false);assert.equal(JSON.stringify(r).includes('private'),false);
 }
 assert.equal(accessed,0);
});
