import test from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../security/task-activity-v1.mjs';
const type='作業メモ',now=1796428800000;
const raw={id:'c1',author:'Alice',authorUid:'alice',type,text:'Original',createdAt:now-1000};
const row={id:'task-a',revision:4,comments:[raw,{id:'c2',author:'Bob',type,text:'Reply',createdAt:now-1,replyTo:'c1'}],history:[{id:'old',text:'Previous history'}]};
const actor={uid:'alice',author:'Alice',now,eventId:'taskActivity_'+ 'a'.repeat(64),revision:5,owns:true};
const editor={status:'bound',roomId:'room-a',uid:'alice',role:'editor',canWriteShared:true};
const query={taskKey:'task-a',expectedRevision:4,offset:0};
const edit={kind:'comment-edit',commentId:'c1',type:'確認依頼',text:' Revised '};
const del={kind:'comment-delete',commentId:'c1'};
const like={kind:'comment-reaction-set',commentId:'c1',reaction:'👍',enabled:true};
const apply=(base,activity,who=actor)=>{const change=m.buildTaskCommentMutationV1(base,activity,who);assert.ok(change);return {...base,revision:who.revision,history:[...base.history,change.event]};};
const options={uid:'alice',owns:comment=>comment.id==='c1'};
const page=(base,opts=options,writable=true)=>m.projectTaskCommentThreadV1(base,{...query,expectedRevision:base.revision},writable,opts);
test('mutation commands reject actor spoofing and unknown reaction or empty text',()=>{
  const command=activity=>({taskKey:'task-a',requestId:'op-a',expectedRevision:4,activity});
  for(const activity of [edit,del,like])assert.equal(m.validTaskActivityCommandV1(command(activity)),true);
  for(const activity of [{...edit,uid:'alice'},{...edit,text:' '},{...del,authorUid:'alice'},{...like,reaction:'x'},{...like,enabled:1}])assert.equal(m.validTaskActivityCommandV1(command(activity)),false);
});
test('only verified owner can edit or delete and original comment remains immutable',()=>{
  assert.equal(m.buildTaskCommentMutationV1(row,edit,{...actor,owns:false}),null);
  assert.equal(m.buildTaskCommentMutationV1(row,del,{...actor,owns:false}),null);
  assert.equal(m.buildTaskCommentMutationV1(row,edit,{...actor,uid:'bob'}),null);
  const changed=apply(row,edit),p=page(changed);
  assert.deepEqual(changed.comments,row.comments);assert.equal(changed.history[0].text,'Previous history');
  assert.equal(p.comments[0].text,'Revised');assert.equal(p.comments[0].type,'確認依頼');assert.equal(p.comments[0].interaction.edited,true);assert.equal(p.comments[0].interaction.canEdit,true);
  assert.equal(p.comments[1].interaction.canEdit,false);assert.equal(m.projectTaskCommentPreviewV1(changed,true).recent[0].text,'Revised');
  assert.equal(m.validTaskCommentThreadV1(p,{...query,expectedRevision:5},editor),true);
});
test('delete hides original and edited body in all projections while retaining reply target',()=>{
  const changed=apply(row,edit),deleted=apply(changed,del,{...actor,revision:6,eventId:'taskActivity_'+ 'b'.repeat(64)}),p=page(deleted);
  assert.equal(p.comments[0].text,'削除されたコメント');assert.equal(p.comments[0].interaction.deleted,true);assert.equal(p.comments[0].interaction.canEdit,false);assert.equal(p.comments[1].replyTo,'c1');
  const projected=JSON.stringify([p,m.projectTaskCommentPreviewV1(deleted,true)]);assert.ok(!projected.includes('Original')&&!projected.includes('Revised')&&!projected.includes('authorUid'));
  assert.deepEqual(deleted.comments,row.comments);assert.equal(m.buildTaskCommentMutationV1(deleted,edit,{...actor,revision:7}),null);
  assert.equal(m.buildTaskActivityPatchV1(deleted,{kind:'comment-reply',type,text:'New reply',replyTo:'c1'},{...actor,commentId:'c3'}),null);
});
test('reaction state is UID-scoped, explicit and does not disturb other users or raw legacy data',()=>{
  const a=apply(row,like),b=apply(a,like,{...actor,uid:'bob',author:'Bob',owns:false,revision:6,eventId:'taskActivity_'+ 'b'.repeat(64)});
  assert.equal(page(b).comments[0].interaction.reactions.find(r=>r.reaction==='👍').count,2);
  assert.equal(page(b).comments[0].interaction.reactions.find(r=>r.reaction==='👍').mine,true);
  assert.equal(m.buildTaskCommentMutationV1(b,like,{...actor,revision:7}),null);
  const c=apply(b,{...like,enabled:false},{...actor,revision:7,eventId:'taskActivity_'+ 'c'.repeat(64)});
  assert.deepEqual(page(c).comments[0].interaction.reactions.find(r=>r.reaction==='👍'),{reaction:'👍',count:1,mine:false});
  assert.equal(page(c,{uid:'bob',owns:()=>false},false).comments[0].interaction.canReact,false);
  assert.deepEqual(c.comments,row.comments);
  const legacy={...row,comments:[{...raw,reactions:{'👍':['Alice']}},row.comments[1]]};
  assert.equal(m.buildTaskCommentMutationV1(legacy,like,actor),null);
  assert.equal(page(legacy).comments[0].interaction.canReact,false);
});
test('malformed mutation history fails closed instead of displaying the original text',()=>{
  const changed=apply(row,edit),bad={...changed,history:[...changed.history,{...changed.history.at(-1)}]};
  assert.equal(page(bad),null);assert.equal(m.projectTaskCommentPreviewV1(bad,true),null);
  assert.equal(m.buildTaskCommentMutationV1(bad,del,{...actor,revision:6}),null);
});
test('mutation preparation requires current page, permission and explicit desired reaction state',()=>{
  const p=page(row),projected={id:'task-a',revision:4,commentPreview:m.projectTaskCommentPreviewV1(row,true)};
  const prepare=(activity,overrides={})=>m.prepareTaskActivityV1({scope:editor,row:projected,thread:p,expectedRevision:4,requestId:'op-a',activity,...overrides});
  assert.equal(prepare(edit).status,'ready');assert.equal(prepare(del).status,'ready');assert.equal(prepare(like).status,'ready');
  assert.equal(prepare({...del,commentId:'c2'}).status,'invalid-request');assert.equal(prepare({...like,enabled:false}).status,'invalid-request');assert.equal(prepare(edit,{thread:null}).status,'invalid-request');
  assert.equal(prepare(edit,{scope:{...editor,role:'viewer',canWriteShared:false}}).status,'forbidden');
  const prepared=prepare(like);assert.ok(Object.isFrozen(prepared.intent.activity));
});
