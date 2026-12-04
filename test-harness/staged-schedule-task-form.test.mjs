import test from 'node:test';
import assert from 'node:assert/strict';
import * as editor from './staged-auth-ui-v580/formal-schedule-editor.mjs';
import {validStagedTaskLifecycleIntent} from '../security/staged-task-lifecycle.mjs';
const scope={status:'bound',uid:'alice',roomId:'room-a',role:'editor',canWriteShared:true};
const row={id:'schedule-a',title:'設備点検',startAt:'2026-12-04T14:30:00.000Z',endAt:'2026-12-04T16:15:00.000Z',editor:{revision:4,assignee:'職員B',category:'定期作業',location:'会議室',memo:'確認'}};
const source={scheduleId:'schedule-a',expectedRevision:4};
const options={assignees:['職員A','職員B'],categories:['定期作業','その他']};
const values={title:'点検準備',description:'資料確認',assignee:'職員A',category:'その他',status:'対応中',priority:'高',dueDate:'2026-12-05',dueTime:'00:00',requester:'総務',tags:['予定関連','設備'],checklist:[{text:'資料',done:true},{text:'連絡',done:false}],pinned:true,recurrence:'none'};
const expected={kind:'create-from-schedule',requestId:'createA',scheduleId:'schedule-a',expectedScheduleRevision:4,values};
function prepare(patch={}){assert.equal(typeof editor.prepareScheduleTaskCreation,'function','task form submission gate missing');return editor.prepareScheduleTaskCreation({scope,source,row,options,values,requestId:'createA',...patch});}
test('all edited task fields become one exact server-compatible composite command',()=>{
 const draft=structuredClone(values),result=prepare({values:draft});assert.deepEqual(result,{status:'ready',intent:expected});assert.equal(validStagedTaskLifecycleIntent(result.intent),true);
 draft.tags[0]='Changed';draft.checklist[0].done=false;draft.title='Changed';assert.deepEqual(result.intent,expected);assert.ok(Object.isFrozen(result.intent));assert.ok(Object.isFrozen(result.intent.values));assert.ok(Object.isFrozen(result.intent.values.tags));assert.ok(Object.isFrozen(result.intent.values.checklist));assert.ok(Object.isFrozen(result.intent.values.checklist[0]));
});
test('a missing changed or already-linked source does not generate a new command',()=>{
 for(const next of [null,{...row,id:'other'},{...row,editor:{...row.editor,revision:5}},{...row,editor:{...row.editor,relatedTaskId:'task-a'}},{...row,editor:undefined}])assert.deepEqual(prepare({row:next}),{status:'stale'});
 assert.deepEqual(prepare({source:{...source,uid:'alice'}}),{status:'invalid-request'});
});
test('locked, revoked and read-only authority does not generate a command',()=>{
 for(const s of [null,{...scope,status:'checking'},{...scope,role:'viewer'},{...scope,canWriteShared:false}])assert.deepEqual(prepare({scope:s}),{status:'forbidden'});
});
test('unavailable settings or obsolete choices require correction, never fallback',()=>{
 for(const o of [null,{}, {...options,assignees:['職員B']},{...options,categories:['定期作業']},{...options,assignees:['職員A','職員A']},{...options,other:true}])assert.deepEqual(prepare({options:o}),{status:'invalid-request'});
});
test('invalid dates, noncanonical list inputs and unsupported task fields cannot be silently dropped',()=>{
 for(const patch of [{title:' '},{description:'x'.repeat(2001)},{dueDate:'2026-02-30'},{dueDate:'',dueTime:'09:00'},{dueTime:'24:00'},{status:'完了'},{priority:'invalid'},{tags:Array(1)},{tags:[' ']},{checklist:[{text:'x',done:false,id:undefined}]},{checklist:[{text:'x',done:1}]},{pinned:1},{recurrence:'weekly'},{extra:undefined}])assert.deepEqual(prepare({values:{...values,...patch}}),{status:'invalid-request'});
 for(const id of ['', '../bad','__proto__'])assert.deepEqual(prepare({requestId:id}),{status:'invalid-request'});
});
test('empty optional collections and no deadline remain valid without losing explicit fields',()=>{
 const v={...values,tags:[],checklist:[],requester:'',dueDate:'',dueTime:'',description:'',pinned:false};const result=prepare({values:v});assert.deepEqual(result,{status:'ready',intent:{...expected,values:v}});assert.equal(validStagedTaskLifecycleIntent(result.intent),true);
});
