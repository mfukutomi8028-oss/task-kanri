import test from 'node:test';
import assert from 'node:assert/strict';
import * as mod from './staged-auth-ui-v580/formal-schedule-editor.mjs';
const scope={status:'bound',uid:'alice',roomId:'room-a',role:'editor',displayName:'Alice',canWriteShared:true};
const id='formalSchedule_'+'a'.repeat(64);
const row={id,title:'Meeting',startAt:'2026-12-04T01:00:00.000Z',endAt:'2026-12-04T02:00:00.000Z',editor:{revision:4,assignee:'Alice',category:'Meeting',location:'Room',memo:'Memo'}};
const tasks=[{id:'task-a',title:'Task A',revision:4,description:'Details'},{id:'task-b',title:'Task B',revision:7}];
const linked={...row,editor:{...row.editor,relatedTaskId:'task-a'}};
const choice=()=>{assert.equal(typeof mod.scheduleRelationChoices,'function','relation choice projection missing');return mod.scheduleRelationChoices(tasks);};
const change=(before,selected,latest=tasks,choices=choice())=>{assert.equal(typeof mod.scheduleRelationChange,'function','relation change validation missing');return mod.scheduleRelationChange(before,selected,choices,latest);};
test('linked draft is lossless and cannot advertise deletion',()=>{
 const draft=mod.scheduleEditorDraft(linked);assert.ok(draft);assert.equal(draft.relatedTaskId,'task-a');assert.equal(draft.revision,4);assert.equal(mod.mayRequestScheduleDelete(linked),false);assert.equal(mod.mayRequestScheduleDelete(row),true);
 for(const v of ['',null,'../bad','__proto__'])assert.equal(mod.scheduleEditorDraft({...row,editor:{...row.editor,relatedTaskId:v}}),null);
 assert.equal(mod.scheduleEditorDraft({...linked,editor:{...linked.editor,extra:true}}),null);
});
test('task choices capture immutable ids, titles and revisions only',()=>{
 const choices=choice();assert.deepEqual(choices,[{id:'task-a',title:'Task A',revision:4},{id:'task-b',title:'Task B',revision:7}]);assert.ok(Object.isFrozen(choices));assert.ok(choices.every(Object.isFrozen));
 for(const bad of [null,{},[tasks[0],tasks[0]],[{...tasks[0],id:'../bad'}],[{...tasks[0],title:' '}],[{...tasks[0],revision:-1}],Array(501).fill(tasks[0])])assert.equal(mod.scheduleRelationChoices(bad),null);
});
test('unchanged selection omits relation and explicit none unlinks',()=>{
 assert.deepEqual(change('',''),{});assert.deepEqual(change('task-a','task-a'),{});assert.deepEqual(change('task-a',''),{relation:{taskId:'',expectedTaskRevision:null}});
 assert.deepEqual(change('','task-b'),{relation:{taskId:'task-b',expectedTaskRevision:7}});assert.deepEqual(change('task-a','task-b'),{relation:{taskId:'task-b',expectedTaskRevision:7}});
});
test('missing choices, invalid selection or stale target cannot silently unlink or rebase',()=>{
 for(const selected of [null,undefined,'missing','../bad'])assert.equal(change('task-a',selected),null);
 assert.equal(change('task-a','',[],choice()),null);assert.equal(change('task-a','task-a',[],choice()),null);assert.equal(change('','task-a',[{...tasks[0],revision:5},tasks[1]],choice()),null);
 assert.equal(change('task-a','task-b',[tasks[0],{...tasks[1],revision:8}],choice()),null);assert.equal(change('task-a','',tasks,null),null);
 assert.deepEqual(change('task-a','task-a',[{...tasks[0],revision:5},tasks[1]],choice()),{});
});
test('review captures and freezes nested relation before asynchronous confirmation',async()=>{
 const relation={taskId:'task-a',expectedTaskRevision:4};const intent={kind:'create',requestId:'rel1',title:row.title,startAt:row.startAt,endAt:row.endAt,location:'Room',memo:'Memo',relation};
 const result=await mod.prepareScheduleSubmission({scope,intent,isCurrent:()=>true,reviewSchedule:async(s,c)=>{assert.equal(c.relation.taskId,'task-a');relation.taskId='task-b';return {status:'ok',review:{status:'clear',conflicts:[]}};}});
 assert.equal(result.status,'ready');assert.deepEqual(result.intent.relation,{taskId:'task-a',expectedTaskRevision:4});assert.ok(Object.isFrozen(result.intent.relation));assert.throws(()=>{result.intent.relation.taskId='other';},TypeError);
});
