import test from 'node:test';
import assert from 'node:assert/strict';
import * as activity from '../security/task-activity-v1.mjs';
const {validTaskActivityCommandV1,projectTaskCommentPreviewV1,validTaskCommentPreviewV1,prepareTaskActivityV1,buildTaskActivityPatchV1}=activity;
const memo='\u4f5c\u696d\u30e1\u30e2';
const comment=(id,text)=>({id,text,author:'Alice',type:memo,createdAt:1796428800000});
const row={id:'task-a',revision:3,tags:['IT'],checklist:[{id:'check-a',text:'Inspect',done:false},{id:'check-b',text:'Report',done:true}],comments:[{...comment('old','Existing'),replyTo:'prior',reactions:{like:true}}]};
const check={kind:'checklist-set',itemId:'check-a',done:true},add={kind:'comment-add',type:memo,text:' New memo\nline '};
const scope={status:'bound',uid:'alice',roomId:'room-a',role:'editor',canWriteShared:true};
const command={taskKey:'task-a',expectedRevision:3,requestId:'activity-a',activity:check};
const actor={author:'Alice',now:1796428801000,commentId:'comment-new'};
test('exact commands reject client authority, malformed IDs, empty bodies and unknown types',()=>{
  assert.equal(validTaskActivityCommandV1(command),true);
  assert.equal(validTaskActivityCommandV1({...command,activity:add}),true);
  for(const invalid of [{...command,uid:'alice'},{...command,requestId:'__proto__'},{...command,expectedRevision:Number.MAX_SAFE_INTEGER-1},{...command,activity:{...check,done:1}},{...command,activity:{...add,author:'Alice'}},{...command,activity:{...add,text:' '}},{...command,activity:{...add,type:'Other'}},{...command,activity:{...add,text:'x'.repeat(2001)}}])assert.equal(validTaskActivityCommandV1(invalid),false);
});
test('comment preview is bounded, whitelisted and explicitly reports the full count',()=>{
  const all=Array.from({length:7},(_,i)=>({...comment('id-'+i,'Text '+i),privateField:'do not return'}));
  const result=projectTaskCommentPreviewV1({comments:all},true);
  assert.deepEqual(result,{total:7,recent:all.slice(-3).map(({id,text,author,type,createdAt})=>({id,text,author,type,createdAt})),canAppend:true});
  assert.equal(validTaskCommentPreviewV1(result),true);
  assert.equal(projectTaskCommentPreviewV1({comments:all},false).canAppend,false);
  assert.deepEqual(projectTaskCommentPreviewV1({},true),{total:0,recent:[],canAppend:true});
  for(const bad of [{comments:null},{comments:{0:comment('a','x')}},{comments:[{text:'legacy'}]},{comments:[comment('a','x'),comment('a','y')]}])assert.equal(projectTaskCommentPreviewV1(bad,true),null);
  assert.equal(validTaskCommentPreviewV1({...result,total:2}),false);
});
test('direct checklist patch changes only the selected existing ID and never rewrites tags or comments',()=>{
  const before=structuredClone(row),result=buildTaskActivityPatchV1(row,check,actor);
  assert.deepEqual(result.patch,{checklist:[{...row.checklist[0],done:true},row.checklist[1]]});
  assert.deepEqual(row,before);assert.equal(buildTaskActivityPatchV1(row,{...check,itemId:'missing'},actor),null);
  assert.equal(buildTaskActivityPatchV1(row,{...check,done:false},actor),null);
  assert.equal(buildTaskActivityPatchV1({...row,checklist:[{text:'legacy',done:false}]},check,actor),null);
});
test('append preserves original comment metadata and binds new author and ID to trusted inputs',()=>{
  const before=structuredClone(row),result=buildTaskActivityPatchV1(row,add,actor);
  assert.deepEqual(result.patch,{comments:[row.comments[0],{id:'comment-new',author:'Alice',type:memo,text:'New memo\nline',createdAt:actor.now}]});
  assert.deepEqual(row,before);assert.equal(buildTaskActivityPatchV1(row,add,{...actor,commentId:'old'}),null);
  assert.equal(buildTaskActivityPatchV1({...row,comments:Array.from({length:200},(_,i)=>comment('c'+i,'x'))},add,actor),null);
});
test('preparation requires current reviewed capability, editor scope, exact revision and freezes operation',()=>{
  const projected={id:'task-a',revision:3,collections:{tags:row.tags,checklist:row.checklist},commentPreview:projectTaskCommentPreviewV1(row,true)};
  const mutable={...check},input={scope,row:projected,expectedRevision:3,requestId:'activity-a',activity:mutable};
  const result=prepareTaskActivityV1(input);assert.deepEqual(result,{status:'ready',intent:command});mutable.done=false;
  assert.deepEqual(result.intent,command);assert.ok(Object.isFrozen(result.intent)&&Object.isFrozen(result.intent.activity));
  for(const bad of [{...input,activity:check,expectedRevision:2},{...input,activity:check,scope:{...scope,role:'viewer',canWriteShared:false}},{...input,activity:check,row:{id:'task-a',revision:3}},{...input,activity:{...check,itemId:'missing'}},{...input,activity:add,row:{...projected,commentPreview:{...projected.commentPreview,canAppend:false}}}])assert.notEqual(prepareTaskActivityV1(bad).status,'ready');
  assert.equal(prepareTaskActivityV1({...input,activity:add}).status,'ready');
});
