import test from 'node:test';
import assert from 'node:assert/strict';
import * as wire from '../security/personal-reminder-wire-v1.mjs';
import {planPersonalReminderWriteV1 as planWrite} from '../security/staged-personal-reminder-v1.mjs';
import * as runtime from './staged-auth-ui-v580/formal-personal-reminder-runtime-v1.mjs';
const now=Date.parse('2027-01-02T14:59:30.000Z'),midnight=now+30000;
const scope={status:'bound',uid:'alice',roomId:'room',role:'viewer',displayName:'Alice',canWriteShared:false};
const old={at:now-60000,note:'check',updatedAt:now-120000};
const complete={kind:'reminder-completed-clear',requestId:'auto1',taskKey:'done',expected:old,expectedTaskRevision:4};
const room=()=>({access:{members:{alice:'viewer',bob:'editor'}},internal:{identities:{alice:{approved:true},bob:{approved:true}}},shared:{tasks:{done:{id:'done',status:'\u5b8c\u4e86',revision:4}}},personal:{alice:{reminders:{done:old}},bob:{reminders:{done:old}}}});
const trusted={uid:'alice',roomId:'room',now};
const makeBoard=()=>({uid:'alice',roomId:'room',tasks:[{id:'due',title:'Due',revision:1},{id:'later',title:'Later',revision:2},{id:'done',title:'Done',revision:4}],personalReminderTaskIds:['due','later'],personalReminderCompletedTaskIds:['done'],reminders:[{id:'due',...old},{id:'later',at:now+45000,note:'later',updatedAt:now-1000},{id:'done',...old},{id:'orphan',...old}]});
const project=(...args)=>{assert.equal(typeof runtime.projectFormalReminderDayV1,'function');return runtime.projectFormalReminderDayV1(...args);};
function harness(initial=makeBoard()){
  assert.equal(typeof runtime.createFormalPersonalReminderRuntimeV1,'function');
  let clock=now,ctx={scope,board:initial,canWork:true},next=0;
  const timers=new Map(),views=[],notices=[],cleanups=[];let wakes=0;
  const controller=runtime.createFormalPersonalReminderRuntimeV1({now:()=>clock,setTimer:(cb,ms)=>{const id=++next;timers.set(id,{cb,at:clock+ms});return id;},clearTimer:id=>timers.delete(id),getContext:()=>ctx,onView:view=>views.push(view),onDue:items=>notices.push(items.map(x=>x.id)),onWake:()=>{wakes++;},onCleanup:async(items,_context,claim)=>{for(const item of items)if(claim(item))cleanups.push(item.taskKey);}});
  return {controller,timers,views,notices,cleanups,wakes:()=>wakes,setContext:value=>{ctx=value;},getContext:()=>ctx,setClock:value=>{clock=value;},fire(){const [id,t]=[...timers].sort((a,b)=>a[1].at-b[1].at)[0];timers.delete(id);clock=t.at;t.cb();}};
}
test('automatic clear binds the exact completed task revision and preserves the other owner',()=>{
  assert.equal(wire.validPersonalReminderIntentV1(complete),true);
  const r=room(),out=planWrite(r,complete,trusted);
  assert.equal(out.action,'commit');assert.equal(out.cleared,true);
  assert.equal(out.room.personal.alice,undefined);assert.deepEqual(out.room.personal.bob,r.personal.bob);assert.deepEqual(out.room.shared,r.shared);
  assert.deepEqual(wire.personalReminderAckV1(complete,{status:'applied',taskKey:'done',requestId:'auto1',cleared:true}),{status:'applied',taskKey:'done',requestId:'auto1',cleared:true});
});
test('automatic clear refuses a reopened, changed, deleted or replaced task and stale baseline',()=>{
  assert.equal(wire.validPersonalReminderIntentV1(complete),true);
  for(const task of [null,{status:'\u5bfe\u5fdc\u4e2d',revision:4},{status:'\u5b8c\u4e86',revision:5},{id:'other',status:'\u5b8c\u4e86',revision:4},{status:' \u5b8c\u4e86 ',revision:4}]){
    const r=room();if(task)r.shared.tasks.done=task;else delete r.shared.tasks.done;
    assert.equal(planWrite(r,complete,trusted).action,'deny');assert.deepEqual(r.personal.alice.reminders.done,old);
  }
  const stale=room();stale.personal.alice.reminders.done={...old,note:'changed'};assert.equal(planWrite(stale,complete,trusted).action,'deny');
});
test('automatic replay cannot erase a later reminder or reuse a receipt with a different revision',()=>{
  const first=planWrite(room(),complete,trusted);assert.equal(first.action,'commit');
  const changed=first.room;changed.shared.tasks.done={status:'\u5bfe\u5fdc\u4e2d',revision:5};changed.personal.alice={reminders:{done:{...old,updatedAt:now+1}}};
  assert.equal(planWrite(changed,complete,trusted).action,'replayed');assert.equal(planWrite(changed,{...complete,expectedTaskRevision:5},trusted).reason,'request-id-reused');
  assert.equal(changed.personal.alice.reminders.done.updatedAt,now+1);
});
test('completion capability is explicit, disjoint, and revision-bound',()=>{
  const b=makeBoard();assert.equal(wire.validPersonalReminderBoardV1(b),true);
  assert.equal(wire.validPersonalReminderBoardV1({...b,personalReminderCompletedTaskIds:['due']}),false);
  assert.equal(wire.validPersonalReminderBoardV1({...b,personalReminderCompletedTaskIds:['missing']}),false);
  assert.equal(wire.validPersonalReminderBoardV1({...b,personalReminderCompletedTaskIds:['done','done']}),false);
  const wrong=structuredClone(b);delete wrong.tasks[2].revision;assert.equal(wire.validPersonalReminderBoardV1(wrong),false);
  const {personalReminderTaskIds,...missing}=b;assert.equal(wire.validPersonalReminderBoardV1(missing),false);
});
test('today uses Japan midnight, excludes completed and unknown tasks, and builds reviewed cleanup candidates',()=>{
  const b=makeBoard(),p=project(b,now);
  assert.deepEqual(p.today.map(x=>x.id),['due']);assert.deepEqual(p.due.map(x=>x.id),['due']);assert.equal(p.nextAt,midnight);
  assert.deepEqual(p.cleanup,[{taskKey:'done',expected:old,expectedTaskRevision:4}]);
  assert.deepEqual(project(b,midnight).today.map(x=>x.id),['due','later']);assert.equal(project(b,midnight).nextAt,now+45000);
  const unreviewed=structuredClone(b);delete unreviewed.reminders[2].updatedAt;assert.deepEqual(project(unreviewed,now).cleanup,[]);
  const {personalReminderCompletedTaskIds,...legacy}=b;assert.deepEqual(project(legacy,now).cleanup,[]);
});
test('single wakeup refreshes before announcing newly due records and same-account reload does not duplicate',async()=>{
  const h=harness();h.controller.sync();await Promise.resolve();await Promise.resolve();
  assert.deepEqual(h.notices,[['due']]);assert.deepEqual(h.cleanups,['done']);assert.equal(h.timers.size,1);
  h.controller.sync();assert.equal(h.timers.size,1);assert.equal(h.notices.length,1);
  h.fire();assert.equal(h.wakes(),1);assert.equal(h.notices.length,1);
  h.setContext({...h.getContext(),board:makeBoard()});h.controller.sync();assert.equal(h.notices.length,1);assert.equal(h.cleanups.length,1);
  h.fire();assert.equal(h.wakes(),2);assert.equal(h.notices.length,1);
  h.setContext({...h.getContext(),board:makeBoard()});h.controller.sync();assert.deepEqual(h.notices,[['due'],['later']]);
});
test('busy editor defers fresh read and cleanup until work is safe, without zero-delay loops',async()=>{
  const h=harness();h.setContext({...h.getContext(),canWork:false});h.controller.sync();assert.deepEqual(h.notices,[['due']]);assert.deepEqual(h.cleanups,[]);
  h.fire();assert.equal(h.wakes(),0);assert.equal(h.timers.size,1);assert.ok([...h.timers.values()][0].at>midnight);
  h.setContext({...h.getContext(),canWork:true});h.controller.sync();assert.equal(h.wakes(),1);
  h.setContext({...h.getContext(),board:makeBoard()});h.controller.sync();await Promise.resolve();assert.deepEqual(h.cleanups,['done']);
});
test('scope loss cancels the timer and a late callback cannot publish or refresh private state',()=>{
  const h=harness();h.controller.sync();const late=[...h.timers.values()][0].cb;
  h.setContext(null);h.controller.reset();assert.equal(h.timers.size,0);late();assert.equal(h.wakes(),0);assert.equal(h.views.at(-1),null);
  const bob={...scope,uid:'bob',displayName:'Bob'},b={...makeBoard(),uid:'bob',reminders:[]};h.setContext({scope:bob,board:b,canWork:true});h.controller.sync();assert.deepEqual(h.views.at(-1).today,[]);assert.deepEqual(h.notices,[['due']]);
});
