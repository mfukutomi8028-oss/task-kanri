import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import * as wire from '../security/task-mention-wire-v1.mjs';
import * as notify from '../security/task-comment-notifications-v1.mjs';
const now=1796428800000,roomId='room-a',taskKey='task-a',uid='alice';
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const fixture=()=>({access:{members:{alice:'editor',bob:'viewer',carol:'editor',suspended:'editor',unapproved:'editor'}},internal:{identities:{alice:{approved:true,displayName:'Alice'},bob:{approved:true,displayName:'Bob'},carol:{approved:true,displayName:'Carol Smith'},suspended:{approved:true,displayName:'Suspended',suspendedAt:now},unapproved:{approved:false,displayName:'Unapproved'},outside:{approved:true,displayName:'Outside'}}},shared:{tasks:{[taskKey]:{id:taskKey,title:'Inspection',assignee:'Bob',revision:2}}},personal:{carol:{todos:{t1:{text:'Keep'}}},unapproved:{inbox:{}}}});
const command=activity=>({uid,roomId,taskKey,requestId:'post-a',now,activity});
const root=text=>({kind:'comment-add',type:'作業メモ',text});
const inbox=(r,key)=>Object.values(r.personal?.[key]?.inbox??{});
test('only explicit exact mention tokens are parsed; duplicate names notify once',()=>{
  assert.deepEqual(wire.parseTaskMentionNamesV1('@{Carol Smith} @{Bob} @{Bob} email@Bob @Bob'),['Carol Smith','Bob']);
  assert.deepEqual(wire.parseTaskMentionNamesV1('No mention'),[]);
  for(const text of ['@{}','@{ Bob}','@{Bob','@{Bo{b}}','@{Bob\n}',Array.from({length:21},(_,i)=>'@{User'+i+'}').join(' ')])assert.equal(wire.parseTaskMentionNamesV1(text),null);
});
test('picker contains only uniquely named active same-room members other than sender',()=>{
  const room=fixture();assert.deepEqual(notify.projectTaskMentionOptionsV1(room,uid),{names:['Bob','Carol Smith']});
  room.internal.identities.other={approved:false,displayName:'Ｂｏｂ'};
  assert.deepEqual(notify.projectTaskMentionOptionsV1(room,uid),{names:['Carol Smith']});
  assert.equal(notify.projectTaskMentionOptionsV1(room,'bob'),null);
  assert.equal(wire.validTaskMentionOptionsV1({names:[]}),true);
  assert.equal(wire.validTaskMentionOptionsV1({names:['Bob','Ｂｏｂ']}),false);
  assert.equal(wire.validTaskMentionOptionsV1({names:['Bob'],uid:'bob'}),false);
});
test('post notifies mention and assignee once, with private UID leaves and no comment body',()=>{
  const room=fixture(),before=structuredClone(room),result=notify.planTaskCommentNotificationsV1(room,command(root('Sensitive note @{Bob} @{Carol Smith} @{Alice}')));
  assert.equal(result.status,'ok');assert.deepEqual(room,before);
  const out={...room,...result.patch};assert.equal(inbox(out,'alice').length,0);assert.equal(inbox(out,'bob').length,1);assert.equal(inbox(out,'carol').length,1);
  assert.deepEqual(out.personal.carol.todos,before.personal.carol.todos);
  for(const recipient of ['bob','carol']){
    const entry=inbox(out,recipient)[0];assert.equal(entry.ownerUid,recipient);assert.equal(entry.roomId,roomId);assert.equal(entry.taskId,taskKey);assert.equal(entry.readAt,0);assert.equal(entry.createdAt,now);assert.equal(entry.type,'mention');assert.equal(entry.actor,'Alice');assert.match(entry.title,/Inspection/);assert.ok(!JSON.stringify(entry).includes('Sensitive note'));
  }
  assert.equal(inbox(out,'suspended').length,0);assert.equal(inbox(out,'unapproved').length,0);
});
test('unknown, suspended, unapproved, outside and ambiguous explicit names fail closed',()=>{
  for(const name of ['Missing','Suspended','Unapproved','Outside'])assert.equal(notify.planTaskCommentNotificationsV1(fixture(),command(root('@{'+name+'}'))).status,'deny');
  const room=fixture();room.internal.identities.duplicate={approved:false,displayName:'Bob'};
  assert.equal(notify.planTaskCommentNotificationsV1(room,command(root('@{Bob}'))).status,'deny');
  assert.deepEqual(notify.planTaskCommentNotificationsV1(room,command(root('No mention'))),{status:'ok',patch:{}});
});
function ownedComment(room){
  const op='old-post',authorUid='carol',createdAt=now-1000,author='Carol Smith',type='作業メモ',text='Old';
  const seed=[roomId,authorUid,taskKey,op],id='taskComment_'+hash(seed);
  room.shared.tasks[taskKey].comments=[{id,authorUid,createdAt,author,type,text}];
  room.shared.tasks[taskKey].history=[{id:'taskActivity_'+hash(seed),author,createdAt,text:type+'を追加しました。'}];
  room.operations={taskEdits:{carol:{[op]:{taskKey,revision:2,digest:hash(['task-activity-v1',roomId,authorUid,taskKey,1,'comment-add',type,text]),authorUid,committedAt:createdAt}}}};
  return id;
}
test('reply and newly added reaction notify verified original author, not imported name or own actor',()=>{
  const room=fixture(),id=ownedComment(room);
  const reply=notify.planTaskCommentNotificationsV1(room,command({kind:'comment-reply',type:'作業メモ',text:'Reply @{Carol Smith}',replyTo:id}));
  assert.equal(reply.status,'ok');assert.equal(inbox({...room,...reply.patch},'carol')[0].type,'reply');assert.equal(inbox({...room,...reply.patch},'bob').length,0);
  const react={kind:'comment-reaction-set',commentId:id,reaction:'👍',enabled:true};
  assert.equal(inbox({...room,...notify.planTaskCommentNotificationsV1(room,command(react)).patch},'carol')[0].type,'reaction');
  assert.deepEqual(notify.planTaskCommentNotificationsV1(room,command({...react,enabled:false})),{status:'ok',patch:{}});
  delete room.operations;assert.deepEqual(notify.planTaskCommentNotificationsV1(room,command(react)),{status:'ok',patch:{}});
});
test('existing event is first-write-wins; full or malformed inbox cannot lose data',()=>{
  const room=fixture(),cmd=command(root('@{Carol Smith}')),first=notify.planTaskCommentNotificationsV1(room,cmd);
  const saved={...room,...first.patch},item=inbox(saved,'carol')[0];item.readAt=now+123;
  const retry=notify.planTaskCommentNotificationsV1(saved,cmd);assert.deepEqual(retry,{status:'ok',patch:{}});assert.equal(item.readAt,now+123);
  const full=fixture();full.personal.carol.inbox=Object.fromEntries(Array.from({length:500},(_,i)=>['n'+i,{readAt:0}]));
  assert.equal(notify.planTaskCommentNotificationsV1(full,cmd).status,'deny');
  const malformed=fixture();malformed.personal.carol.inbox=[];assert.equal(notify.planTaskCommentNotificationsV1(malformed,cmd).status,'deny');
  const collided=structuredClone(saved);inbox(collided,'carol')[0].title='Altered';assert.equal(notify.planTaskCommentNotificationsV1(collided,cmd).status,'deny');
});
test('a valid sender with a non-mentionable or ambiguous display name may still post normally',()=>{
  for(const displayName of ['Alice {IT}','Alice']){
    const room=fixture();room.internal.identities.alice.displayName=displayName;room.internal.identities.other={approved:false,displayName:'Ａｌｉｃｅ'};
    const result=notify.planTaskCommentNotificationsV1(room,command(root('Ordinary memo')));assert.equal(result.status,'ok');
    assert.equal(inbox({...room,...result.patch},'bob')[0].actor,displayName);
    assert.deepEqual(notify.projectTaskMentionOptionsV1(room,uid),{names:['Bob','Carol Smith']});
  }
});
