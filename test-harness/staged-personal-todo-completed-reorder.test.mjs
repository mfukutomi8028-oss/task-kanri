import test from 'node:test';
import assert from 'node:assert/strict';
import {planPersonalTodoWrite as plan,validPersonalTodoIntent as valid} from '../security/staged-personal-todo-write.mjs';
const midnight=Date.parse('2026-12-03T00:00:00+09:00');
const now=midnight+3600000, actor={uid:'alice',now};
const todo=(id,order,completedAt=midnight,patch={})=>({id,ownerUid:'alice',owner:'Member',text:id,memo:'Keep memo',completed:true,completedAt,order,revision:1,createdAt:midnight-86400000,updatedAt:completedAt,extra:{keep:true},...patch});
const fixture=()=>({access:{members:{alice:'viewer',bob:'admin'}},internal:{identities:{alice:{approved:true,displayName:'Member'},bob:{approved:true,displayName:'Member'}}},personal:{alice:{todos:{a:todo('a',0),b:todo('b',1024,midnight+1),c:todo('c',2048,now),old:todo('old',-1024,midnight-1),active:todo('active',-2048,0,{completed:false})},inbox:{keep:true}},bob:{todos:{foreign:todo('foreign',0,midnight,{ownerUid:'bob'})}}},shared:{keep:true},operations:{other:{keep:true}}});
const move={kind:'reorder',requestId:'doneMove',todoId:'b',expectedRevision:1,direction:'up',segment:'completed-today',day:'2026-12-03',baseline:[['a',1],['b',1],['c',1]]};
const drop={kind:'reorder',requestId:'doneDrop',todoId:'c',expectedRevision:1,targetId:'a',after:false,segment:'completed-today',day:'2026-12-03',baseline:move.baseline};
function run(room,command=move,who=actor){const before=structuredClone(room);const r=plan(room,command,who);assert.deepEqual(room,before);return r;}
function applied(room,command=move,who=actor){const r=run(room,command,who);assert.equal(r.action,'commit',r.reason);return r;}
const order=room=>Object.values(room.personal.alice.todos).filter(r=>r.completed&&r.completedAt>=midnight&&r.completedAt<=now).sort((a,b)=>a.order-b.order||a.createdAt-b.createdAt||a.id.localeCompare(b.id)).map(r=>r.id);
test('same-day adjacent move uses Japan midnight and preserves archive, active and other UID records',()=>{
 const room=fixture(),r=applied(room);assert.deepEqual(order(r.room),['b','a','c']);assert.equal(r.revision,2);
 const saved=r.room.personal.alice.todos,old=room.personal.alice.todos;
 assert.deepEqual(saved.b,{...old.b,order:0,revision:2,updatedAt:now});assert.deepEqual(saved.a,{...old.a,order:1024,revision:2,updatedAt:now});
 for(const id of ['c','old','active'])assert.deepEqual(saved[id],old[id]);
 assert.deepEqual(r.room.personal.bob,room.personal.bob);assert.deepEqual(r.room.personal.alice.inbox,room.personal.alice.inbox);assert.deepEqual(r.room.shared,room.shared);assert.deepEqual(r.room.operations.other,room.operations.other);
});
test('same-day placement moves only source, with tie repair scoped to that day',()=>{
 const room=fixture(),r=applied(room,drop);assert.deepEqual(order(r.room),['c','a','b']);assert.deepEqual(r.room.personal.alice.todos.c,{...room.personal.alice.todos.c,order:-1024,revision:2,updatedAt:now});
 for(const id of ['a','b','old','active'])assert.deepEqual(r.room.personal.alice.todos[id],room.personal.alice.todos[id]);
 for(const id of ['a','b','c'])room.personal.alice.todos[id].order=0;
 const tied=applied(room,{...drop,targetId:'b'});assert.deepEqual(order(tied.room),['a','c','b']);assert.deepEqual(tied.room.personal.alice.todos.old,room.personal.alice.todos.old);assert.deepEqual(tied.room.personal.alice.todos.active,room.personal.alice.todos.active);
});
test('date is mandatory, exact and server-derived; stale day never mutates, historical retry remains valid',()=>{
 assert.equal(valid(move),true);assert.equal(valid(drop),true);
 for(const command of [{...move,day:'2026-12-3'},{...move,day:undefined},{...move,segment:'active'},{...move,segment:'completed'},{...move,direction:'down',targetId:'a',after:false},{...move,day:'2026-12-02',segment:undefined}])assert.equal(valid(command),false);
 const room=fixture(),tomorrow={...actor,now:midnight+86400000};
 assert.equal(run(room,move,tomorrow).action,'deny');assert.equal(run(room,{...move,day:'2026-12-04'}).action,'deny');
 const r=applied(room);assert.deepEqual(run(r.room,move,tomorrow),{action:'replayed',todoId:'b',revision:2});assert.equal(run(r.room,{...move,day:'2026-12-04'},tomorrow).action,'deny');
});
test('completed segment denies stale revisions, newly completed, reopened or malformed records',()=>{
 for(const patch of [r=>r.personal.alice.todos.a.revision++,r=>r.personal.alice.todos.c.completed=false,r=>r.personal.alice.todos.active=todo('active',-2048,now),r=>r.personal.alice.todos.b.completedAt=midnight-1,r=>r.personal.alice.todos.b.completedAt=now+1,r=>delete r.personal.alice.todos.b.completedAt,r=>r.personal.alice.todos.b.completedAt='1796223600000',r=>r.personal.alice.todos.b.ownerUid='bob']){const room=fixture();patch(room);assert.equal(run(room).action,'deny');}
 for(const targetId of ['old','active','foreign']){const command={...drop,targetId,baseline:[['a',1],['b',1],['c',1],[targetId,1]]};assert.equal(run(fixture(),command).action,'deny');}
});
test('completed legacy missing or zero timestamps do not become today; malformed nonzero timestamps disable safe reorder',()=>{
 const room=fixture();room.personal.alice.todos.unknown=todo('unknown',1,0);delete room.personal.alice.todos.unknown.completedAt;
 const r=applied(room);assert.deepEqual(r.room.personal.alice.todos.unknown,room.personal.alice.todos.unknown);
 room.personal.alice.todos.unknown.completedAt=0;assert.equal(run(room).action,'commit');
 room.personal.alice.todos.unknown.completedAt=-1;assert.equal(run(room).action,'deny');
});
test('first millisecond of Japan day is eligible, prior millisecond is not, and retry requires current approval',()=>{
 const room=fixture();room.personal.alice.todos.b.completedAt=midnight;room.personal.alice.todos.c.completedAt=midnight;
 const r=applied(room,move,{...actor,now:midnight});assert.deepEqual(order(r.room),['b','a','c']);
 r.room.internal.identities.alice.suspendedAt=now;assert.deepEqual(run(r.room,move),{action:'deny',reason:'not-authorized'});
});
