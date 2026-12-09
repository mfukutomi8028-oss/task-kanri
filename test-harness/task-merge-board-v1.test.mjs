import test from 'node:test';
import assert from 'node:assert/strict';
const model=await import('../security/task-merge-board-v1.mjs').catch(error=>{if(error.code!=='ERR_MODULE_NOT_FOUND')throw error;return {};});
const active={status:'bound',role:'editor',canWriteShared:true};
const task=(id,revision=1,extra={})=>({id,title:id,revision,lifecycleStatus:'open',...extra});
const row=(taskKey,extra={})=>({taskKey,completed:false,canBePrerequisite:true,canBeRelated:true,prerequisites:[],related:[],...extra});
const board=()=>({taskCreationDetailsAvailable:true,tasks:[task('a',2),task('b',3),task('c'),task('d'),task('e',1,{lifecycleStatus:null})],taskLinks:[row('a'),row('b'),row('c'),row('d',{canBeRelated:false}),row('e')],taskArchives:[{id:'d',archive:null,duplicateTargetId:'c'}]});
const query={taskKey:'a',targetKey:'b',expectedRevision:2,expectedTargetRevision:3};
const review={...query,approval:'a'.repeat(64),addsDescription:true,addedTags:1,addedChecklist:2,addedComments:3,movedRelations:4};
test('selection lists ordinary active targets and excludes source, archived duplicates and recurring or unreviewed tasks',()=>{
  assert.deepEqual(model.taskMergeSelectionV1(board(),'a',active),{issue:null,candidates:['b','c']});
  assert.deepEqual(model.taskMergeQueryV1(board(),'a','b',active),query);
  assert.equal(model.taskMergeQueryV1(board(),'a','e',active),null);
});
test('source archived, duplicate-chain target and dependency use cannot start a review',()=>{
  const b=board();assert.equal(model.taskMergeSelectionV1(b,'d',active).issue,'archived');assert.equal(model.taskMergeSelectionV1(b,'c',active).issue,'duplicate-target');
  b.taskLinks[0].prerequisites=[{taskKey:'b',reverse:false}];assert.equal(model.taskMergeSelectionV1(b,'a',active).issue,'dependency');
  b.taskLinks[0].prerequisites=[];b.taskLinks[1].prerequisites=[{taskKey:'a',reverse:false}];assert.equal(model.taskMergeSelectionV1(b,'a',active).issue,'dependency');
});
test('unavailable graph or archive projection and noneditor sessions never yield a command',()=>{
  for(const b of [{...board(),taskLinks:null},{...board(),taskArchives:undefined},{...board(),taskCreationDetailsAvailable:false}])assert.equal(model.taskMergeQueryV1(b,'a','b',active),null);
  for(const scope of [{...active,canWriteShared:false},{...active,role:'viewer'},{...active,status:'checking'}])assert.equal(model.taskMergeQueryV1(board(),'a','b',scope),null);
});
test('missing or duplicate related peers are blocked; source self and target relation do not themselves prevent review',()=>{
  const b=board();b.taskLinks[0].related=[{taskKey:'gone',forward:true,reverse:false}];assert.equal(model.taskMergeSelectionV1(b,'a',active).issue,'related');
  b.taskLinks[0].related=[{taskKey:'d',forward:true,reverse:true}];b.taskLinks[3].related=[{taskKey:'a',forward:true,reverse:true}];assert.equal(model.taskMergeSelectionV1(b,'a',active).issue,'related');
  b.taskLinks[3].related=[];b.taskLinks[0].related=[{taskKey:'b',forward:true,reverse:true}];b.taskLinks[1].related=[{taskKey:'a',forward:true,reverse:true}];assert.equal(model.taskMergeQueryV1(b,'a','b',active)?.targetKey,'b');
});
test('reviewed confirmation binds the exact current pair, revision, and approval to an immutable command',()=>{
  const b=board(),command=model.prepareReviewedTaskMergeV1(b,active,query,review,'request-1');
  assert.deepEqual(command,{...query,kind:'task-merge',requestId:'request-1',approval:'a'.repeat(64)});assert.equal(Object.isFrozen(command),true);
  b.tasks[1].revision++;assert.equal(model.prepareReviewedTaskMergeV1(b,active,query,review,'request-1'),null);
});
test('malformed or mismatched reviews cannot create a commit command',()=>{
  for(const r of [null,{...review,addedComments:201},{...review,targetKey:'c'},{...review,approval:'bad'},{...review,extra:'private'}])assert.equal(model.prepareReviewedTaskMergeV1(board(),active,query,r,'request-1'),null);
  assert.equal(model.prepareReviewedTaskMergeV1(board(),active,query,review,'__proto__'),null);
});
