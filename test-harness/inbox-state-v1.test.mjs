import test from 'node:test';
import assert from 'node:assert/strict';
import * as wire from '../security/inbox-state-v1.mjs';
import * as planner from '../security/staged-inbox-write-v1.mjs';
const t={uid:'alice',roomId:'room-a',now:1796428800000};
const item={id:'notice-a',ownerUid:'alice',roomId:'room-a',taskId:'task-a',title:'Notice',readAt:0,createdAt:100,unknown:{keep:true}};
const room=()=>({access:{members:{alice:'viewer',bob:'editor'}},internal:{identities:{alice:{approved:true},bob:{approved:true}}},personal:{alice:{inbox:{'notice-a':structuredClone(item)},todos:{keep:{text:'Keep'}}},bob:{inbox:{'notice-a':{...item,ownerUid:'bob'}}}},shared:{tasks:{'task-a':{title:'Keep'}}}});
const intent=(revision,requestId,read,archived)=>({kind:'set-state',requestId,inboxId:'notice-a',expectedRevision:revision,read,archived});
const plan=(r,i,trusted=t)=>planner.planPersonalInboxWriteV1(r,i,trusted);
const commit=(r,i,trusted=t)=>{const result=plan(r,i,trusted);assert.equal(result.action,'commit');return result.room;};
test('wire rejects client authority and unsafe keys; projects verified legacy notice without guessing ownership',()=>{
  const cmd=intent(0,'read-a',true,false);assert.equal(wire.validInboxStateIntentV1(cmd),true);
  for(const bad of [{...cmd,uid:'bob'},{...cmd,inboxId:'../x'},{...cmd,expectedRevision:1.5},{...cmd,read:1},{...cmd,requestId:'__proto__'}])assert.equal(wire.validInboxStateIntentV1(bad),false);
  assert.deepEqual(wire.projectInboxStateV1('notice-a',item,t,false),{id:'notice-a',taskId:'task-a',title:'Notice',read:false,revision:0});
  const {ownerUid,roomId,...legacy}=item;assert.equal(wire.projectInboxStateV1('notice-a',legacy,t,false).revision,0);
  assert.equal(wire.projectInboxStateV1('notice-a',{...item,ownerUid:'bob'},t,false),null);
  assert.equal(wire.projectInboxStateV1('notice-a',{...item,roomId:'other'},t,false),null);
  assert.equal(wire.projectInboxStateV1('notice-a',{...item,inboxStateRevision:-1},t,false),null);
});
test('viewer can change only own read state and retains unrelated fields',()=>{
  const source=room(),before=structuredClone(source),saved=commit(source,intent(0,'read-a',true,false));
  assert.deepEqual(saved.personal.alice.inbox['notice-a'],{...item,readAt:t.now,inboxStateRevision:1});
  assert.deepEqual(saved.personal.bob,before.personal.bob);assert.deepEqual(saved.shared,before.shared);assert.deepEqual(saved.personal.alice.todos,before.personal.alice.todos);assert.deepEqual(source,before);
  const unread=commit(saved,intent(1,'unread-a',false,false));assert.equal(unread.personal.alice.inbox['notice-a'].readAt,0);
});
test('archive moves full record, frees active slot, preserves read timestamp, and restore returns it',()=>{
  const r=commit(room(),intent(0,'read-a',true,false));const moved=commit(r,intent(1,'archive-a',true,true),{...t,now:t.now+1});
  assert.equal(Object.hasOwn(moved.personal.alice,'inbox'),false);
  assert.deepEqual(moved.personal.alice.inboxArchive['notice-a'],{...item,readAt:t.now,inboxStateRevision:2,inboxArchivedAt:t.now+1});
  assert.equal(wire.projectInboxStateV1('notice-a',moved.personal.alice.inboxArchive['notice-a'],t,true).revision,2);
  const restored=commit(moved,intent(2,'restore-a',true,false),{...t,now:t.now+2});
  assert.equal(Object.hasOwn(restored.personal.alice,'inboxArchive'),false);
  assert.deepEqual(restored.personal.alice.inbox['notice-a'],{...item,readAt:t.now,inboxStateRevision:3});
});
test('retry is historical and cannot undo later state; mismatched receipt or current state is denied',()=>{
  const read=intent(0,'read-a',true,false),first=commit(room(),read),later=commit(first,intent(1,'archive-a',true,true));
  const replay=plan(later,read,{...t,now:t.now+500});assert.equal(replay.action,'replayed');assert.equal(replay.revision,1);assert.deepEqual(replay.room,later);
  assert.equal(plan(first,{...read,read:false}).action,'deny');
  const damaged=structuredClone(first);damaged.personal.alice.inbox['notice-a'].readAt=0;assert.equal(plan(damaged,read).action,'deny');
  assert.equal(plan(later,intent(1,'stale-a',false,true)).action,'deny');
});
test('suspended account, conflicting ownership, duplicate location and missing record cannot mutate',()=>{
  for(const change of [r=>r.internal.identities.alice.suspendedAt=1,r=>r.personal.alice.inbox['notice-a'].ownerUid='bob',r=>r.personal.alice.inboxArchive={'notice-a':{...item,inboxArchivedAt:100}},r=>delete r.personal.alice.inbox]){const r=room();change(r);const prior=structuredClone(r);assert.equal(plan(r,intent(0,'read-a',true,false)).action,'deny');assert.deepEqual(r,prior);}
});
test('full destination cannot drop records; archiving remains possible when active collection is full',()=>{
  const source=room();source.personal.alice.inboxArchive=Object.fromEntries(Array.from({length:500},(_,i)=>['arch-'+i,{id:'arch-'+i,taskId:'t',title:'Archived',readAt:1,inboxArchivedAt:1}]));
  const before=structuredClone(source);assert.equal(plan(source,intent(0,'archive-a',false,true)).action,'deny');assert.deepEqual(source,before);
  const full=room();for(let i=0;i<499;i++)full.personal.alice.inbox['active-'+i]={id:'active-'+i,taskId:'t',title:'Active',readAt:0};
  const archived=commit(full,intent(0,'archive-a',false,true));assert.equal(Object.keys(archived.personal.alice.inbox).length,499);
  archived.personal.alice.inbox.extra={id:'extra',taskId:'t',title:'Extra',readAt:0};assert.equal(plan(archived,intent(1,'restore-a',false,false)).action,'deny');
});
