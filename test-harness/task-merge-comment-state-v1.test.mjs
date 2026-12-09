import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewTaskMergeV1,planRoomTaskMergeV1} from '../security/staged-task-merge-v1.mjs';
import {projectTaskCommentThreadV1,projectTaskCommentPreviewV1,buildTaskCommentMutationV1} from '../security/task-activity-v1.mjs';
const now=1800000000000,actor={uid:'alice',roomId:'room',now};
const type='\u4f5c\u696d\u30e1\u30e2';
const comment=(id,text,extra={})=>({id,text,author:'Alice',authorUid:'alice',type,createdAt:now-100,...extra});
const row=(id,comments,history=[],revision=1)=>({id,title:id,description:'',revision,status:'\u672a\u7740\u624b',recurrence:'none',comments,history});
const event=(n,activity,uid='alice')=>({id:'taskActivity_'+n.toString(16).padStart(64,'0'),author:uid==='alice'?'Alice':'Bob',text:activity.kind==='comment-edit'?'\u30b3\u30e1\u30f3\u30c8\u3092\u7de8\u96c6\u3057\u307e\u3057\u305f\u3002':activity.kind==='comment-delete'?'\u30b3\u30e1\u30f3\u30c8\u3092\u524a\u9664\u3057\u307e\u3057\u305f\u3002':'\u30ea\u30a2\u30af\u30b7\u30e7\u30f3\u3092\u66f4\u65b0\u3057\u307e\u3057\u305f\u3002',createdAt:now-10,commentMutationV1:{actorUid:uid,revision:n,activity}});
const edit=(id,text)=>({kind:'comment-edit',commentId:id,type,text});
const del=id=>({kind:'comment-delete',commentId:id});
const react=(id,enabled=true)=>({kind:'comment-reaction-set',commentId:id,reaction:'\u{1f44d}',enabled});
const room=()=>({access:{members:{alice:'editor',bob:'editor'}},internal:{identities:{alice:{approved:true,displayName:'Alice'},bob:{approved:true,displayName:'Bob'}}},shared:{tasks:{a:row('a',[comment('edited','OLD_EDIT'),comment('deleted','OLD_DELETE'),comment('reply','reply',{replyTo:'deleted'})],[event(2,edit('edited','current')),event(3,react('edited'),'bob'),event(4,del('deleted'))],4),b:row('b',[comment('target','target old')],[event(2,edit('target','target current'))],2)}}});
const query={taskKey:'a',targetKey:'b',expectedRevision:4,expectedTargetRevision:2};
const review=r=>reviewTaskMergeV1(r,query,actor);
const merge=r=>{const x=review(r);assert.ok(x);const result=planRoomTaskMergeV1(r,{...query,kind:'task-merge',requestId:'merge-state',approval:x.approval},actor);assert.equal(result.action,'commit');return result.room;};
const thread=(r,uid='alice')=>projectTaskCommentThreadV1(r,{taskKey:r.id,expectedRevision:r.revision,offset:0},true,{uid,owns:()=>true});
test('merge carries effective edited text and deleted placeholder without copying historical raw bodies',()=>{
 const r=room(),before=structuredClone(r),saved=merge(r),b=saved.shared.tasks.b;
 assert.equal(review(r).addedComments,3);assert.deepEqual(r,before);
 assert.equal(b.comments.find(c=>c.id==='edited').text,'current');assert.equal(b.comments.find(c=>c.id==='deleted').text,'\u524a\u9664\u3055\u308c\u305f\u30b3\u30e1\u30f3\u30c8');
 assert.equal(JSON.stringify(b).includes('OLD_EDIT'),false);assert.equal(JSON.stringify(b).includes('OLD_DELETE'),false);
 assert.deepEqual(saved.shared.tasks.a.comments,before.shared.tasks.a.comments);assert.deepEqual(saved.shared.tasks.a.history.slice(0,3),before.shared.tasks.a.history);
 assert.deepEqual(b.history[0],before.shared.tasks.b.history[0]);
 const projected=thread(b);assert.ok(projected);assert.equal(projected.comments[0].text,'target current');assert.equal(projected.comments[1].interaction.edited,true);assert.equal(projected.comments[2].interaction.deleted,true);assert.equal(projected.comments[3].replyTo,'deleted');
 assert.equal(projectTaskCommentPreviewV1(b,true).recent[1].text,'\u524a\u9664\u3055\u308c\u305f\u30b3\u30e1\u30f3\u30c8');
});
test('imported edited and deleted comments do not grant ownership; original target ownership remains',()=>{
 const b=merge(room()).shared.tasks.b,comments=thread(b).comments;
 assert.equal(comments[0].interaction.canEdit,true);assert.equal(comments[1].interaction.canEdit,false);assert.equal(comments[1].interaction.canDelete,false);assert.equal(comments[2].interaction.canReact,false);
 assert.equal(buildTaskCommentMutationV1(b,edit('edited','overwrite'),{uid:'alice',author:'Alice',now,eventId:'taskActivity_'+'f'.repeat(64),revision:4,owns:true}),null);
});
test('reactions retain original UID membership and permit subsequent own removal without mutating the source',()=>{
 const b=merge(room()).shared.tasks.b;
 assert.deepEqual(thread(b,'bob').comments[1].interaction.reactions[0],{reaction:'\u{1f44d}',count:1,mine:true});
 assert.equal(thread(b,'alice').comments[1].interaction.reactions[0].mine,false);
 const mutation=buildTaskCommentMutationV1(b,react('edited',false),{uid:'bob',author:'Bob',now,eventId:'taskActivity_'+'f'.repeat(64),revision:4,owns:false});assert.ok(mutation);
 const next={...b,revision:4,history:[...b.history,mutation.event]};assert.equal(thread(next,'bob').comments[1].interaction.reactions[0].count,0);
 assert.equal(thread(b,'bob').comments[1].interaction.reactions[0].count,1);
});
test('malformed, unauthorized or impossible mutations and raw legacy reactions remain blocked',()=>{
 for(const mutate of [r=>r.shared.tasks.a.history[0].commentMutationV1.actorUid='bob',r=>r.shared.tasks.a.history[0].commentMutationV1.activity.commentId='missing',r=>r.shared.tasks.a.history[1].commentMutationV1.revision=2,r=>r.shared.tasks.a.comments[0].reactions={legacy:true},r=>r.shared.tasks.b.history[0].commentMutationV1.activity.text='']){const r=room();mutate(r);assert.equal(review(r),null);}
});
test('an identical raw ID is not deduplicated when either side has its own mutation state',()=>{
 const r=room();r.shared.tasks.b.comments.push({...r.shared.tasks.a.comments[0]});assert.equal(review(r),null);
});
test('review becomes stale if comment mutation changes before commit',()=>{
 const r=room(),x=review(r);assert.ok(x);r.shared.tasks.a.history[0].commentMutationV1.activity.text='newer';const result=planRoomTaskMergeV1(r,{...query,kind:'task-merge',requestId:'merge-state',approval:x.approval},actor);assert.equal(result.action,'deny');
});
