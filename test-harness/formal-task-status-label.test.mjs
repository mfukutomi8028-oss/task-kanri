import test from 'node:test';
import assert from 'node:assert/strict';
import {taskStates,lifecycleReady,validTaskStatusFields,taskLabel,projectTaskStatusFields} from './staged-auth-ui-v580/formal-task-status-label.mjs';

test('stored custom label is preserved exactly without creating status write authority',()=>{
 for(const status of ['\u696d\u8005\u78ba\u8a8d\u4e2d','custom','\u5b8c \u4e86','<b>pending</b>','x'.repeat(20)]){
  const fields=projectTaskStatusFields(status,null),row={title:'Task',...fields};
  assert.deepEqual(fields,{readOnlyStatus:status});
  assert.equal(lifecycleReady(row),false);
  assert.equal(validTaskStatusFields(row),true);
  assert.equal(taskLabel(row),'Task / '+status+'\uff08\u53c2\u7167\u306e\u307f\uff09');
 }
});
test('reviewed built-in lifecycle fields remain unchanged; unsupported built-ins are not promoted',()=>{
 for(const status of taskStates){
  const fields=projectTaskStatusFields(status,status),row={title:'Task',...fields};
  assert.deepEqual(fields,{lifecycleStatus:status});assert.equal(lifecycleReady(row),true);assert.equal(validTaskStatusFields(row),true);assert.equal(taskLabel(row),'Task / '+status);
  assert.deepEqual(projectTaskStatusFields(status,null),{});
 }
});
test('malformed or noncanonical labels are omitted instead of silently rewritten',()=>{
 for(const status of [undefined,null,12,'',' ',' custom','custom ','a\n','a\u0085b','\uff23ustom','x'.repeat(21),'\ud800','A\u202eB']){
  assert.deepEqual(projectTaskStatusFields(status,null),{});
  assert.equal(validTaskStatusFields({readOnlyStatus:status}),false);
 }
});
test('a malformed or conflicting response cannot open a lifecycle editor',()=>{
 for(const row of [{lifecycleStatus:'custom'},{readOnlyStatus:'\u5b8c\u4e86'},{readOnlyStatus:'custom',lifecycleStatus:'\u5b8c\u4e86'}]){
  assert.equal(validTaskStatusFields(row),false);assert.equal(lifecycleReady(row),false);
 }
 assert.equal(validTaskStatusFields({title:'Task'}),true);
});
