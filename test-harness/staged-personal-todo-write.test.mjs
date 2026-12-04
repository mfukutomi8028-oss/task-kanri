import test from 'node:test';
import assert from 'node:assert/strict';
import {planPersonalTodoWrite} from '../security/staged-personal-todo-write.mjs';

const actor={uid:'alice',now:2000};
const fixture=()=>({access:{members:{alice:'viewer',bob:'admin'}},internal:{identities:{alice:{approved:true,displayName:'Alice'},bob:{approved:true,displayName:'Bob'}}},shared:{tasks:{t:{title:'shared'}}},personal:{alice:{todos:{old:{id:'old',ownerUid:'alice',owner:'Former label',text:'original',memo:'memo',revision:0,completed:false,completedAt:0,order:-1024,createdAt:1000,updatedAt:1000,unknown:{keep:true}}},inbox:{i:{body:'keep'}}},bob:{todos:{foreign:{id:'foreign',ownerUid:'bob',text:'private',revision:1,order:0}}}}});
const create={kind:'create',requestId:'reqA',text:' New ',memo:' Note ',completed:false};
const edit={kind:'update',requestId:'reqB',todoId:'old',expectedRevision:0,text:'changed',memo:'edited',completed:true};
const remove={kind:'delete',requestId:'reqC',todoId:'old',expectedRevision:0};
const run=(room,intent,who=actor)=>planPersonalTodoWrite(room,intent,who);

test('viewer can create their own ToDo using trusted UID and existing ordering convention',()=>{
  const room=fixture(),before=structuredClone(room),r=run(room,create);
  assert.equal(r.action,'commit');assert.equal(r.todoId,'formalTodo_8b6d89ef2931f92691bff8646238c31808afb568e8162ae7df68ca4f5f551c58');assert.equal(r.revision,1);
  assert.deepEqual(r.room.personal.alice.todos[r.todoId],{id:r.todoId,ownerUid:'alice',owner:'Alice',text:'New',memo:'Note',completed:false,completedAt:0,order:-2048,createdAt:2000,updatedAt:2000,revision:1});
  assert.deepEqual(r.room.personal.bob,before.personal.bob);assert.deepEqual(r.room.shared,before.shared);assert.deepEqual(r.room.personal.alice.inbox,before.personal.alice.inbox);assert.deepEqual(room,before);
});
test('update preserves legacy labels, unknown fields, and order while advancing revision',()=>{
  const room=fixture(),r=run(room,edit);assert.equal(r.action,'commit');assert.equal(r.revision,1);
  assert.deepEqual(r.room.personal.alice.todos.old,{...room.personal.alice.todos.old,text:'changed',memo:'edited',completed:true,completedAt:2000,updatedAt:2000,revision:1});
});
test('completion can be cleared without changing ordering or original creation timestamp',()=>{
  const room=fixture();Object.assign(room.personal.alice.todos.old,{completed:true,completedAt:1100});const r=run(room,{...edit,completed:false});assert.equal(r.action,'commit');assert.equal(r.room.personal.alice.todos.old.completedAt,0);assert.equal(r.room.personal.alice.todos.old.createdAt,1000);assert.equal(r.room.personal.alice.todos.old.order,-1024);
});
test('delete checks revision and records a permanent no-reuse marker',()=>{
  const room=fixture(),r=run(room,remove);assert.equal(r.action,'commit');assert.equal(r.revision,1);assert.equal(r.room.personal.alice.todos.old,undefined);assert.equal(r.room.operations.personalTodoTombstones.alice.old,1);assert.deepEqual(r.room.personal.bob,room.personal.bob);
});
test('missing membership or approval prevents every mutation and replay',()=>{
  for(const intent of [create,edit,remove]){
    for(const mutation of [r=>delete r.access.members.alice,r=>r.access.members.alice='removed',r=>r.internal.identities.alice.approved=false,r=>delete r.internal.identities.alice]){
      const room=fixture();mutation(room);const before=structuredClone(room);assert.deepEqual(run(room,intent),{action:'deny',reason:'not-authorized'});assert.deepEqual(room,before);
    }
    const applied=run(fixture(),intent);assert.equal(applied.action,'commit');applied.room.internal.identities.alice.approved=false;assert.deepEqual(run(applied.room,intent),{action:'deny',reason:'not-authorized'});
  }
});
test('forged owner or foreign record ID cannot modify another owner even as admin',()=>{
  const room=fixture();room.access.members.alice='admin';
  for(const intent of [{...edit,todoId:'foreign'},{...remove,todoId:'foreign'}])assert.equal(run(room,intent).action,'deny');
  assert.equal(run(room,{...create,ownerUid:'bob'}).action,'deny');
  assert.equal(run(room,{...edit,uid:'bob'}).action,'deny');
  assert.equal(run(room,{...remove,role:'admin'}).action,'deny');
  room.personal.alice.todos.old.ownerUid='bob';assert.equal(run(room,edit).action,'deny');assert.equal(run(room,remove).action,'deny');
  delete room.personal.alice.todos.old.ownerUid;assert.equal(run(room,edit).action,'deny');
});
test('stale revisions and invalid record keys fail closed',()=>{
  for(const intent of [{...edit,expectedRevision:2},{...remove,expectedRevision:1},{...edit,todoId:'../foreign'},{...remove,todoId:'constructor'},{...create,requestId:'__proto__'},{...edit,expectedRevision:Number.MAX_SAFE_INTEGER}])assert.equal(run(fixture(),intent).action,'deny');
});
test('invalid input is rejected instead of truncating or coercing it',()=>{
  for(const intent of [{...create,text:' '},{...create,text:'a'.repeat(101)},{...create,memo:'a'.repeat(1001)},{...create,completed:'true'},{...edit,text:3},{...edit,memo:null},{...create,extra:1}])assert.deepEqual(run(fixture(),intent),{action:'deny',reason:'invalid-intent'});
});
test('same request retries without a second write; conflicting payload cannot reuse an ID',()=>{
  for(const intent of [create,edit,remove]){const first=run(fixture(),intent);assert.equal(first.action,'commit');const replay=run(first.room,intent);assert.deepEqual(replay,{action:'replayed',todoId:first.todoId,revision:first.revision});const bad=intent.kind==='delete'?{...intent,expectedRevision:1}:{...intent,text:'different'};assert.equal(run(first.room,bad).action,'deny');}
});
test('old create retry does not resurrect a subsequently deleted ToDo',()=>{
  const first=run(fixture(),create);assert.equal(first.action,'commit');const deleted=run(first.room,{kind:'delete',requestId:'reqD',todoId:first.todoId,expectedRevision:1});assert.equal(deleted.action,'commit');assert.deepEqual(run(deleted.room,create),{action:'replayed',todoId:first.todoId,revision:1});assert.equal(deleted.room.personal.alice.todos[first.todoId],undefined);
  const other=fixture();other.personal.alice.todos.formalTodo_8b6d89ef2931f92691bff8646238c31808afb568e8162ae7df68ca4f5f551c58={...other.personal.alice.todos.old,id:'formalTodo_8b6d89ef2931f92691bff8646238c31808afb568e8162ae7df68ca4f5f551c58'};const removed=run(other,{...remove,todoId:'formalTodo_8b6d89ef2931f92691bff8646238c31808afb568e8162ae7df68ca4f5f551c58'});assert.equal(removed.action,'commit');assert.equal(run(removed.room,create).action,'deny');
});
test('malformed collection and ledger are not replaced by an empty map',()=>{
  for(const mutate of [r=>r.personal.alice.todos=[],r=>r.personal.alice.todos='bad',r=>r.operations={personalTodoWrites:{alice:[]}},r=>r.operations={personalTodoTombstones:{alice:'bad'}},r=>r.personal.alice.todos=null]){const room=fixture();mutate(room);const before=structuredClone(room);assert.equal(run(room,create).action,'deny');assert.deepEqual(room,before);}
});
test('generated ToDo IDs remain within the existing promotion handler key limit for long operation IDs',()=>{
  const r=run(fixture(),{...create,requestId:'A'.repeat(80)});assert.equal(r.action,'commit');assert.match(r.todoId,/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/);
});
