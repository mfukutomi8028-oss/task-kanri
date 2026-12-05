import test from 'node:test';
import assert from 'node:assert/strict';
const mod=await import('../security/task-detail-fields-v1.mjs');
const fields={assignee:'Alice',category:'IT',priority:'\u9ad8',requester:'Bob',dueDate:'2028-02-29',dueTime:'09:30',pinned:true};
const command={taskKey:'task-a',expectedRevision:1,requestId:'edit-a',title:'Updated',description:'Description',details:fields};
const options={assignees:['Alice','Carol'],categories:['IT','General']};
test('accepts exact detail command and projects only the seven stored fields',()=>{
  assert.equal(mod.validTaskDetailEditCommandV1(command),true);
  const row={...fields,revision:1,history:[{text:'old'}],comments:[{text:'private'}],status:'Waiting'};
  assert.deepEqual(mod.projectTaskDetailFieldsV1(row),fields);
  assert.notEqual(mod.projectTaskDetailFieldsV1(row),row);
});
test('rejects extra command and detail keys, malformed dates, time without date and non-boolean pin',()=>{
  for(const bad of [{...command,uid:'alice'},{...command,expectedRevision:Number.MAX_SAFE_INTEGER-1},{...command,details:{...fields,status:'Done'}},{...command,details:{...fields,dueDate:'2027-02-29'}},{...command,details:{...fields,dueDate:''}},{...command,details:{...fields,dueTime:'24:00'}},{...command,details:{...fields,pinned:1}},{...command,details:{...fields,assignee:' Alice'}},{...command,details:{...fields,priority:'unknown'}}])assert.equal(mod.validTaskDetailEditCommandV1(bad),false);
});
test('does not synthesize missing or malformed legacy fields',()=>{
  const {pinned,...missing}=fields;
  assert.equal(mod.projectTaskDetailFieldsV1(missing),null);
  assert.equal(mod.projectTaskDetailFieldsV1({...fields,dueDate:'2026-04-31'}),null);
  assert.equal(mod.projectTaskDetailFieldsV1({...fields,requester:null}),null);
});
test('assignment must be configured or unchanged; malformed metadata never grants editing',()=>{
  assert.equal(mod.taskDetailAssignmentAllowedV1({...fields,assignee:'Carol'},fields,options),true);
  assert.equal(mod.taskDetailAssignmentAllowedV1({...fields,category:'Unknown'},fields,options),false);
  assert.equal(mod.taskDetailAssignmentAllowedV1({...fields,assignee:'Legacy'},{...fields,assignee:'Legacy'},options),true);
  assert.equal(mod.taskDetailAssignmentAllowedV1(fields,fields,null),false);
});
