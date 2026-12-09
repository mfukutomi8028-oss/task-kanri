import test from 'node:test';
import assert from 'node:assert/strict';
const model=await import('../security/formal-task-sort-v1.mjs').catch(e=>{if(e.code!=='ERR_MODULE_NOT_FOUND')throw e;return {};});
const actor={status:'bound',uid:'alice',roomId:'room',role:'viewer'};
const storage=()=>{const data=new Map();return {data,getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};};
const key='formal-task-sort-v1:room:alice',legacy='work-board-base-sort:room';
const tasks=[{id:'a',title:'A'},{id:'b',title:'B'},{id:'c',title:'C'},{id:'d',title:'D'},{id:'e',title:'E'}];
const raw={a:{pinned:false,priority:'\u7dca\u6025',dueDate:'2026-12-10',dueTime:'',updatedAt:4},b:{pinned:false,priority:'\u4f4e',dueDate:'2026-12-08',dueTime:'',updatedAt:2},c:{pinned:true,priority:'\u4f4e',dueDate:'',dueTime:'',updatedAt:1},d:{pinned:false,priority:'\u9ad8',dueDate:'2026-12-09',dueTime:'09:00',updatedAt:3},e:{pinned:false,priority:'\u9ad8',dueDate:'',dueTime:'',updatedAt:5}};
const ids=rows=>rows.map(r=>r.id);
const today='2026-12-09';
test('sort modes preserve pinned-first and legacy ranking using the supplied Japan calendar date',()=>{
 const hints=model.projectTaskSortHintsV1(raw),before=structuredClone(tasks);
 for(const [mode,want] of [['smart',['c','b','d','a','e']],['due',['c','b','d','a','e']],['updated',['c','e','a','d','b']],['priority',['c','a','d','e','b']]])assert.deepEqual(ids(model.sortFormalTasksV1(tasks,hints,mode,today)),want);
 assert.deepEqual(tasks,before);
});
test('projection exposes only reviewed sort fields and handles invalid legacy values without guessing',()=>{
 const hints=model.projectTaskSortHintsV1({a:{...raw.a,secret:'private'},b:{pinned:'yes',priority:'unknown',dueDate:'2026-02-30',dueTime:'99:99',updatedAt:-1}});
 assert.deepEqual(hints,[{id:'a',pinned:false,priority:0,due:'2026-12-10T23:59',updatedAt:4},{id:'b',pinned:null,priority:null,due:null,updatedAt:null}]);
 assert.equal(model.validTaskSortBoardV1({tasks:tasks.slice(0,2),taskSortHints:hints}),true);
});
test('incomplete or malformed sort projection cannot silently change ordering',()=>{
 const hints=model.projectTaskSortHintsV1(raw);
 for(const h of [hints.slice(1),[...hints,{...hints[0]}],[{...hints[0],due:'2026-02-30T23:59'},...hints.slice(1)]])assert.equal(model.validTaskSortBoardV1({tasks,taskSortHints:h}),false);
 assert.equal(model.validTaskSortBoardV1({tasks}),true);
 assert.deepEqual(model.sortFormalTasksV1(tasks,hints.slice(1),'smart',today),tasks);
});
test('sort preference is scoped to verified UID and room and never auto reads legacy',()=>{
 const s=storage();s.data.set(legacy,'due');assert.deepEqual(model.readFormalTaskSortV1(s,actor),{status:'ok',mode:'smart',stored:null});
 assert.deepEqual(model.setFormalTaskSortV1(s,actor,null,'priority'),{status:'ok',mode:'priority',stored:'priority'});
 assert.equal(s.data.get(key),'priority');assert.equal(model.readFormalTaskSortV1(s,{...actor,uid:'bob'}).mode,'smart');assert.equal(model.readFormalTaskSortV1(s,{...actor,roomId:'other'}).mode,'smart');assert.equal(s.data.get(legacy),'due');
});
test('explicit legacy room-wide sort import is non-destructive and refuses existing or changed settings',()=>{
 const s=storage();s.data.set(legacy,'due');assert.deepEqual(model.reviewLegacyTaskSortV1(s,actor),{status:'available',mode:'due'});s.data.set(legacy,'updated');assert.equal(model.importLegacyTaskSortV1(s,actor,'due').status,'conflict');assert.equal(s.data.has(key),false);
 assert.deepEqual(model.importLegacyTaskSortV1(s,actor,'updated'),{status:'ok',mode:'updated',stored:'updated'});assert.equal(s.data.get(legacy),'updated');assert.equal(model.reviewLegacyTaskSortV1(s,actor).status,'existing');assert.equal(model.importLegacyTaskSortV1(s,actor,'due').status,'conflict');assert.equal(s.data.get(key),'updated');
});
test('unknown settings, denied scope, and unconfirmed writes are not replaced or reported saved',()=>{
 const s=storage();s.data.set(key,'bad');assert.equal(model.setFormalTaskSortV1(s,actor,null,'due').status,'unavailable');assert.equal(s.data.get(key),'bad');assert.equal(model.readFormalTaskSortV1(s,{...actor,status:'locked'}).status,'invalid');s.data.delete(key);s.setItem=()=>{};assert.equal(model.setFormalTaskSortV1(s,actor,null,'due').status,'unavailable');assert.equal(model.readFormalTaskSortV1(null,actor).status,'unavailable');assert.equal(model.setFormalTaskSortV1(s,actor,null,'bad').status,'invalid');
});
