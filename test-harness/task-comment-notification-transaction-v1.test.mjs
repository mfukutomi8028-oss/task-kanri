import test from 'node:test';
import assert from 'node:assert/strict';
import {planRoomTaskActivityV1} from '../security/staged-task-activity-write-v1.mjs';
const trusted={uid:'alice',roomId:'room-a',now:1796428800000};
const room=()=>({access:{members:{alice:'editor',bob:'editor',carol:'viewer'}},internal:{identities:{alice:{approved:true,displayName:'Alice'},bob:{approved:true,displayName:'Bob'},carol:{approved:true,displayName:'Carol'}}},shared:{tasks:{'task-a':{id:'task-a',title:'Inspection',description:'Body',assignee:'Bob',status:'未着手',revision:1,recurrence:'none'}}}});
const command=(revision,requestId,activity)=>({taskKey:'task-a',expectedRevision:revision,requestId,activity});
const root=command(1,'post-a',{kind:'comment-add',type:'作業メモ',text:'Check @{Bob} @{Carol}'});
const inbox=(r,uid)=>Object.values(r.personal?.[uid]?.inbox??{});
test('same atomic task commit contains private notifications; replay does not recreate unread state',()=>{
  const source=room(),prior=structuredClone(source),result=planRoomTaskActivityV1(source,root,trusted);
  assert.equal(result.action,'commit');assert.deepEqual(source,prior);assert.equal(result.room.shared.tasks['task-a'].comments.length,1);
  assert.equal(inbox(result.room,'bob').length,1);assert.equal(inbox(result.room,'carol').length,1);assert.equal(inbox(result.room,'alice').length,0);
  const saved=structuredClone(result.room);inbox(saved,'bob')[0].readAt=trusted.now+100;
  const replay=planRoomTaskActivityV1(saved,root,{...trusted,now:trusted.now+200});
  assert.equal(replay.action,'replayed');assert.deepEqual(replay.room,saved);assert.equal(inbox(replay.room,'bob')[0].readAt,trusted.now+100);
  const changed=structuredClone(saved);changed.internal.identities.bob.suspendedAt=trusted.now+300;
  assert.equal(planRoomTaskActivityV1(changed,root,{...trusted,now:trusted.now+400}).action,'replayed');
});
test('unknown mention or full destination leaves task and receipt unchanged',()=>{
  for(const source of [room(),{...room(),personal:{bob:{inbox:Object.fromEntries(Array.from({length:500},(_,i)=>['n'+i,{readAt:0}]))}}}]){
    const original=structuredClone(source);
    const intent=source.personal?root:{...root,activity:{...root.activity,text:'@{Missing}'}};
    assert.equal(planRoomTaskActivityV1(source,intent,trusted).action,'deny');assert.deepEqual(source,original);
  }
});
test('verified reply/reaction route to original author and not the actor or assignee',()=>{
  const source=room(),post=planRoomTaskActivityV1(source,command(1,'post-b',{kind:'comment-add',type:'作業メモ',text:'Original'}),{...trusted,uid:'bob'});
  assert.equal(post.action,'commit');const parent=post.room.shared.tasks['task-a'].comments[0].id;
  const reply=planRoomTaskActivityV1(post.room,command(2,'reply-a',{kind:'comment-reply',type:'作業メモ',text:'Reply',replyTo:parent}),trusted);
  assert.equal(reply.action,'commit');assert.equal(inbox(reply.room,'bob').length,1);assert.equal(inbox(reply.room,'bob')[0].type,'reply');
  const reaction=planRoomTaskActivityV1(reply.room,command(3,'react-a',{kind:'comment-reaction-set',commentId:parent,reaction:'👍',enabled:true}),trusted);
  assert.equal(reaction.action,'commit');assert.deepEqual(inbox(reaction.room,'bob').map(row=>row.type).sort(),['reaction','reply']);assert.equal(inbox(reaction.room,'alice').length,0);
});
