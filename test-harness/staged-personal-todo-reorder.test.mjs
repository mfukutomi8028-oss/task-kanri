import test from 'node:test';
import assert from 'node:assert/strict';
import {planPersonalTodoWrite as plan,validPersonalTodoIntent as valid} from '../security/staged-personal-todo-write.mjs';
const actor={uid:'alice',now:3000};
const todo=(id,order,patch={})=>({id,ownerUid:'alice',owner:'Legacy label',text:'Text '+id,memo:'Keep memo',completed:false,completedAt:0,order,revision:1,createdAt:1000,updatedAt:2000,unknown:{keep:true},...patch});
const fixture=()=>({access:{members:{alice:'viewer',bob:'admin'}},internal:{identities:{alice:{approved:true,displayName:'Same label'},bob:{approved:true,displayName:'Same label'}}},personal:{alice:{todos:{a:todo('a',0),b:todo('b',1024),c:todo('c',2048),done:todo('done',-1024,{completed:true,completedAt:2000})},inbox:{notice:{text:'Keep'}}},bob:{todos:{other:todo('other',0,{ownerUid:'bob'})}}},shared:{tasks:{shared:{title:'Keep'}}},operations:{unrelated:{keep:true}}});
const intent={kind:'reorder',requestId:'moveA',todoId:'b',expectedRevision:1,direction:'up',baseline:[['a',1],['b',1],['c',1]]};
const active=room=>Object.values(room.personal.alice.todos).filter(t=>!t.completed).sort((a,b)=>a.order-b.order||a.createdAt-b.createdAt||a.id.localeCompare(b.id)).map(t=>t.id);
function run(room,command=intent,who=actor){const before=structuredClone(room),r=plan(room,command,who);assert.deepEqual(room,before);return r;}
function committed(room,command=intent){const r=run(room,command);assert.equal(r.action,'commit',r.reason);return r;}
test('viewer reorders own incomplete ToDos atomically, advancing only changed revisions and preserving unrelated data',()=>{
 const room=fixture(),r=committed(room);assert.equal(r.todoId,'b');assert.equal(r.revision,2);assert.deepEqual(active(r.room),['b','a','c']);
 assert.deepEqual(r.room.personal.alice.todos.b,{...room.personal.alice.todos.b,order:0,revision:2,updatedAt:3000});assert.deepEqual(r.room.personal.alice.todos.a,{...room.personal.alice.todos.a,order:1024,revision:2,updatedAt:3000});
 for(const id of ['c','done'])assert.deepEqual(r.room.personal.alice.todos[id],room.personal.alice.todos[id]);
 for(const field of ['access','internal','shared'])assert.deepEqual(r.room[field],room[field]);assert.deepEqual(r.room.personal.bob,room.personal.bob);assert.deepEqual(r.room.personal.alice.inbox,room.personal.alice.inbox);assert.deepEqual(r.room.operations.unrelated,room.operations.unrelated);
});
test('duplicate or tied ordering values are repaired only inside the active segment',()=>{
 const room=fixture();for(const id of ['a','b','c'])room.personal.alice.todos[id].order=0;
 const r=committed(room);assert.deepEqual(active(r.room),['b','a','c']);assert.equal(r.room.personal.alice.todos.b.revision,2);assert.deepEqual(r.room.personal.alice.todos.done,room.personal.alice.todos.done);
 for(const id of ['a','b','c']){const before=room.personal.alice.todos[id],after=r.room.personal.alice.todos[id];assert.deepEqual(after,{...before,order:after.order,revision:after.revision,updatedAt:after.updatedAt});assert.equal(after.revision,before.revision+(id==='b'||after.order!==before.order?1:0));}
});
test('full active baseline rejects concurrent insertion, deletion, completion, revision or order change',()=>{
 for(const change of [r=>r.personal.alice.todos.new=todo('new',512),r=>delete r.personal.alice.todos.c,r=>r.personal.alice.todos.a.completed=true,r=>r.personal.alice.todos.c.revision++,r=>r.personal.alice.todos.c.order=-2048]){const room=fixture();change(room);assert.equal(run(room).action,'deny');}
});
test('moves down using exact visible baseline and denies invalid boundary commands',()=>{
 const r=committed(fixture(),{...intent,direction:'down'});assert.deepEqual(active(r.room),['a','c','b']);assert.equal(r.room.personal.alice.todos.b.revision,2);
 for(const command of [{...intent,todoId:'a',direction:'up'},{...intent,todoId:'c',direction:'down'},{...intent,todoId:'done'},{...intent,direction:'left'},{...intent,baseline:[['b',1],['b',1]]},{...intent,baseline:[['a',1],['b',2],['c',1]]},{...intent,baseline:[['a',1],['b',1],['__proto__',1]]},{...intent,ownerUid:'bob'},{...intent,baseline:[['a',1],['b',1,0]]},{...intent,baseline:Array.from({length:501},(_,i)=>['id'+i,1])}]){assert.equal(valid(command),false);assert.deepEqual(run(fixture(),command),{action:'deny',reason:'invalid-intent'});}
});
test('reorder never modifies another owner, a completed row, or unmigrated records',()=>{
 for(const change of [r=>r.personal.alice.todos.a.ownerUid='bob',r=>delete r.personal.alice.todos.a.ownerUid,r=>r.personal.alice.todos.a.id='other',r=>r.personal.alice.todos.a.order=NaN,r=>r.personal.alice.todos.a.completed=undefined,r=>r.personal.alice.todos.a.createdAt='1000']){const room=fixture();change(room);assert.equal(run(room).action,'deny');}
 const room=fixture();room.access.members.alice='admin';assert.equal(run(room,{...intent,todoId:'other',baseline:[['other',1],['b',1]],direction:'down'}).action,'deny');
});
test('historical retry is immutable, cannot resurrect deletion, and requires current approval',()=>{
 const r=committed(fixture());assert.deepEqual(run(r.room),{action:'replayed',todoId:'b',revision:2});assert.equal(run(r.room,{...intent,direction:'down'}).action,'deny');
 const deleted=committed(r.room,{kind:'delete',requestId:'deleteB',todoId:'b',expectedRevision:2});assert.deepEqual(run(deleted.room),{action:'replayed',todoId:'b',revision:2});assert.equal(Object.hasOwn(deleted.room.personal.alice.todos,'b'),false);
 deleted.room.internal.identities.alice.suspendedAt=3001;assert.deepEqual(run(deleted.room),{action:'deny',reason:'not-authorized'});
});
test('reorder refuses revision exhaustion rather than producing a record the preview cannot read',()=>{
 const room=fixture();room.personal.alice.todos.a.revision=Number.MAX_SAFE_INTEGER-1;
 const command={...intent,baseline:[['a',Number.MAX_SAFE_INTEGER-1],['b',1],['c',1]]};assert.equal(run(room,command).action,'deny');
});
