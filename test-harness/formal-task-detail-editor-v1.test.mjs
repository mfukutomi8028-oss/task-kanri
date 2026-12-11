import test from 'node:test';
import assert from 'node:assert/strict';
const mod=await import('./staged-auth-ui-v580/formal-task-detail-editor-v1.mjs').catch(()=>({}));
const {taskDetailEditorChoices,prepareTaskDetailEdit}=mod;
const original={assignee:'Legacy',category:'Old',priority:'中',requester:'',dueDate:'',dueTime:'',pinned:false};
const options={assignees:['Alice','Bob'],categories:['IT']};
const row={id:'task-a',revision:1,title:'Before',description:'Old',details:original};
const values={...original,assignee:'Bob',category:'IT',dueDate:'2028-02-29',dueTime:'09:30',pinned:true};
test('reviewed options retain the exact original legacy values without mutating choices',()=>{
  assert.deepEqual(taskDetailEditorChoices(original,options),{assignees:['Alice','Bob','Legacy'],categories:['IT','Old']});
  assert.deepEqual(options,{assignees:['Alice','Bob'],categories:['IT']});
});
test('reject malformed or ambiguous option lists',()=>{
  for(const bad of [null,{...options,assignees:[]},{...options,assignees:['Alice','Alice']},{...options,assignees:['Alice',' alice ']},{...options,categories:['IT\nX']},{...options,extra:true}])assert.equal(taskDetailEditorChoices(original,bad),null);
});
test('valid detail submission captures exact immutable seven fields',()=>{
  const draft={...values};const result=prepareTaskDetailEdit({row,options,title:'After',description:'New',details:draft,requestId:'op-a'});
  assert.equal(result.status,'ready');assert.deepEqual(result.intent,{taskKey:'task-a',expectedRevision:1,requestId:'op-a',title:'After',description:'New',details:values});
  draft.pinned=false;assert.equal(result.intent.details.pinned,true);assert.ok(Object.isFrozen(result.intent.details));assert.ok(Object.isFrozen(result.intent));
});
test('no invalid or unreviewed details fall back to a title-only command',()=>{
  const base={row,options,title:'After',description:'New',details:values,requestId:'op-a'};
  for(const invalid of [{...base,options:null},{...base,row:{...row,details:null}},{...base,details:{...values,assignee:'Unknown'}},{...base,details:{...values,dueDate:''}},{...base,details:{...values,checklist:[]}}])assert.equal(prepareTaskDetailEdit(invalid).status,'invalid');
});
test('unchanged legacy assignments remain valid',()=>{
  const result=prepareTaskDetailEdit({row,options,title:'After',description:'New',details:original,requestId:'op-a'});
  assert.equal(result.status,'ready');assert.equal(result.intent.details.assignee,'Legacy');assert.equal(result.intent.details.category,'Old');
});
