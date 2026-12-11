import test from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../security/task-activity-v1.mjs';
const type='\u4f5c\u696d\u30e1\u30e2',createdAt=1796428800000;
const row={id:'task-a',revision:4,comments:Array.from({length:31},(_,i)=>({id:'c-'+i,author:'Alice',type,text:'Note '+i,createdAt,...(i===30?{replyTo:'c-0',authorUid:'alice',reactions:{secret:'keep'}}:{})}))};
const query={taskKey:'task-a',expectedRevision:4,offset:0};
const scope={status:'bound',uid:'alice',roomId:'room-a',role:'editor',canWriteShared:true};
const reply={kind:'comment-reply',type,text:' Reply ',replyTo:'c-0'};
const intent={taskKey:'task-a',expectedRevision:4,requestId:'op-a',activity:reply};
test('bounded query cannot select a different path or supply its own page size',()=>{
  assert.equal(m.validTaskCommentThreadQueryV1(query),true);
  for(const bad of [{...query,offset:-1},{...query,offset:1},{...query,offset:200},{...query,limit:200},{...query,taskKey:'../x'},{...query,expectedRevision:4.5}])assert.equal(m.validTaskCommentThreadQueryV1(bad),false);
});
test('all 31 comments can be read in two revision-bound pages without leaking UID or arbitrary metadata',()=>{
  const first=m.projectTaskCommentThreadV1(row,query,true),second=m.projectTaskCommentThreadV1(row,{...query,offset:25},false);
  assert.deepEqual(Object.keys(first).sort(),['canAppend','comments','offset','revision','taskKey','total'].sort());
  assert.equal(first.total,31);assert.equal(first.comments.length,25);assert.equal(second.comments.length,6);assert.equal(first.canAppend,true);assert.equal(second.canAppend,false);
  assert.deepEqual([...first.comments,...second.comments].map(c=>c.id),row.comments.map(c=>c.id));
  assert.deepEqual(second.comments[5],{id:'c-30',author:'Alice',type,text:'Note 30',createdAt,replyTo:'c-0'});
  assert.equal(m.validTaskCommentThreadV1(first,query,scope),true);
  assert.equal(m.validTaskCommentThreadV1({...first,comments:[{...first.comments[0],authorUid:'alice'},...first.comments.slice(1)]},query,scope),false);
  assert.equal(m.validTaskCommentThreadV1(first,query,{...scope,role:'viewer',canWriteShared:false}),false);
});
test('stale revision, duplicate or forward references, and nonexistent pages fail closed',()=>{
  assert.equal(m.projectTaskCommentThreadV1(row,{...query,expectedRevision:3},true),null);
  assert.equal(m.projectTaskCommentThreadV1(row,{...query,offset:50},true),null);
  for(const comments of [[{...row.comments[0],replyTo:'c-1'},row.comments[1]],[{...row.comments[0],replyTo:'missing'}],[row.comments[0],row.comments[0]]])assert.equal(m.projectTaskCommentThreadV1({...row,comments},query,true),null);
  const empty=m.projectTaskCommentThreadV1({id:'task-a',revision:4},query,true);
  assert.deepEqual(empty,{taskKey:'task-a',revision:4,offset:0,total:0,comments:[],canAppend:true});
});
test('reply command is exact and requires a reviewed same-task parent',()=>{
  assert.equal(m.validTaskActivityCommandV1(intent),true);
  assert.equal(m.validTaskActivityCommandV1({...intent,activity:{...reply,authorUid:'alice'}}),false);
  const original=structuredClone(row),change=m.buildTaskActivityPatchV1(row,reply,{author:'Bob',uid:'bob',now:createdAt+1,commentId:'new-id'});
  assert.deepEqual(change.patch.comments.slice(0,-1),row.comments);
  assert.deepEqual(change.patch.comments.at(-1),{id:'new-id',author:'Bob',authorUid:'bob',type,text:'Reply',createdAt:createdAt+1,replyTo:'c-0'});
  assert.deepEqual(row,original);
  assert.equal(m.buildTaskActivityPatchV1(row,{...reply,replyTo:'not-in-task'},{author:'Bob',uid:'bob',now:createdAt+1,commentId:'new-id'}),null);
  assert.equal(m.buildTaskActivityPatchV1(row,reply,{author:'Bob',now:createdAt+1,commentId:'new-id'}),null);
});
test('new root comments bind UID only when supplied by trusted caller, preserving old wire compatibility',()=>{
  const add={kind:'comment-add',type,text:'Root'};
  assert.equal(m.buildTaskActivityPatchV1(row,add,{author:'Bob',uid:'bob',now:createdAt+1,commentId:'new-id'}).patch.comments.at(-1).authorUid,'bob');
  assert.equal(m.buildTaskActivityPatchV1(row,add,{author:'Bob',uid:'__proto__',now:createdAt+1,commentId:'new-id'}),null);
});
test('reply preparation requires current page and target; freezes request without copying the thread',()=>{
  const thread=m.projectTaskCommentThreadV1(row,query,true),projected={id:'task-a',revision:4,commentPreview:m.projectTaskCommentPreviewV1(row,true)};
  const mutable={...reply},input={scope,row:projected,thread,expectedRevision:4,requestId:'op-a',activity:mutable};
  const result=m.prepareTaskActivityV1(input);assert.deepEqual(result,{status:'ready',intent});mutable.replyTo='c-30';assert.deepEqual(result.intent,intent);
  for(const bad of [{...input,thread:null,activity:reply},{...input,thread:{...thread,revision:3},activity:reply},{...input,activity:{...reply,replyTo:'c-30'}},{...input,scope:{...scope,role:'viewer',canWriteShared:false},activity:reply}])assert.notEqual(m.prepareTaskActivityV1(bad).status,'ready');
});
