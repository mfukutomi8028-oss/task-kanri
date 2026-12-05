import test from 'node:test';
import assert from 'node:assert/strict';
import * as api from './staged-auth-ui-v580/formal-task-status-label.mjs';
const done='\u5b8c\u4e86',open='\u5bfe\u5fdc\u4e2d';
const defaults=['\u672a\u7740\u624b',open,'\u78ba\u8a8d\u5f85\u3061','\u4fdd\u7559',done];
const row={title:'Task',lifecycleStatus:open};
const options=(r,settings)=>{assert.equal(typeof api.taskTransitionOptions,'function','missing transition options');return api.taskTransitionOptions(r,settings);};
const ready=r=>{assert.equal(typeof api.statusTransitionReady,'function','missing transition eligibility');return api.statusTransitionReady(r);};
test('reviewed custom source is separately projected and never enables built-in deletion hint',()=>{
 const r={title:'Task',...api.projectTaskStatusFields('Waiting B','Waiting B')};
 assert.deepEqual(r,{title:'Task',customLifecycleStatus:'Waiting B'});
 assert.equal(api.validTaskStatusFields(r),true);assert.equal(ready(r),true);assert.equal(api.lifecycleReady(r),false);
 assert.equal(api.taskLabel(r),'Task / Waiting B');
});
test('default destinations stay in existing order; only valid owned custom labels are appended',()=>{
 const settings=['Waiting A','<b>Review</b>',open,done];const before=structuredClone(settings);
 assert.deepEqual(options(row,settings),[...defaults,'Waiting A','<b>Review</b>']);assert.deepEqual(settings,before);
});
test('absent or malformed preferences cannot supply any custom choice',()=>{
 for(const settings of [null,undefined,{},['Waiting A'],['Waiting A','waiting a',done],[done,done]])assert.deepEqual(options(row,settings),defaults);
});
test('a peer current status is visible as the first current option, not a new destination',()=>{
 const r={title:'Task',customLifecycleStatus:'Waiting B'};
 assert.deepEqual(options(r,['Waiting A',done]),['Waiting B',...defaults,'Waiting A']);
 assert.equal(api.canSelectTaskTransition(r,'Waiting B',['Waiting A',done]),false);
 assert.equal(api.canSelectTaskTransition(r,'Waiting A',['Waiting A',done]),true);
 assert.equal(api.canSelectTaskTransition(r,done,null),true);
 assert.equal(api.canSelectTaskTransition(row,'Waiting B',['Waiting A',done]),false);
});
test('normalized aliases, invisible whitespace and no-op choices are never offered',()=>{
 const r={title:'Task',customLifecycleStatus:'Waiting A'};
 const settings=['waiting a','\u5bfe \u5fdc\u4e2d','\u2000','Review',done];
 // Noncanonical whitespace invalidates the entire list.
 assert.deepEqual(options(r,settings),['Waiting A',...defaults]);
 assert.deepEqual(options(r,['waiting a','\u5bfe \u5fdc\u4e2d','Review',done]),['Waiting A',...defaults,'Review']);
 assert.equal(api.canSelectTaskTransition(r,'waiting a',['waiting a',done]),false);
});
test('read-only or contradictory metadata can never open status transition controls',()=>{
 for(const r of [{title:'Task',readOnlyStatus:'Waiting A'},{...row,customLifecycleStatus:'Waiting A'},{title:'Task',customLifecycleStatus:'\u5b8c \u4e86'},{title:'Task',customLifecycleStatus:done},{title:'Task',customLifecycleStatus:'Waiting A',readOnlyStatus:'Waiting A'}]){
  assert.equal(ready(r),false);assert.deepEqual(options(r,['Waiting A',done]),[]);
  assert.equal(api.canSelectTaskTransition(r,done,['Waiting A',done]),false);
 }
 assert.deepEqual(api.projectTaskStatusFields('Waiting A',null),{readOnlyStatus:'Waiting A'});
 assert.deepEqual(api.projectTaskStatusFields('Waiting A','Waiting B'),{});
});
