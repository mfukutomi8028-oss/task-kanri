import test from 'node:test';
import assert from 'node:assert/strict';
import {planPersonalTodoWrite as plan,validPersonalTodoIntent as valid} from '../security/staged-personal-todo-write.mjs';
const actor={uid:'alice',now:3000};
const todo=(id,order,patch={})=>({id,ownerUid:'alice',owner:'Legacy label',text:'Text '+id,memo:'Keep',completed:false,completedAt:0,order,revision:1,createdAt:1000,updatedAt:2000,extra:{keep:true},...patch});
const fixture=()=>({access:{members:{alice:'viewer',bob:'admin'}},internal:{identities:{alice:{approved:true,displayName:'Member'},bob:{approved:true,displayName:'Member'}}},personal:{alice:{todos:{a:todo('a',0),b:todo('b',1024),c:todo('c',2048),d:todo('d',3072),done:todo('done',-1024,{completed:true,completedAt:2000})},inbox:{keep:true}},bob:{todos:{other:todo('other',0,{ownerUid:'bob'})}}},shared:{tasks:{keep:true}},operations:{other:{keep:true}}});
const command={kind:'reorder',requestId:'dropA',todoId:'d',expectedRevision:1,targetId:'b',after:false,baseline:[['a',1],['b',1],['c',1],['d',1]]};
const order=room=>Object.values(room.personal.alice.todos).filter(row=>!row.completed).sort((a,b)=>a.order-b.order||a.createdAt-b.createdAt||a.id.localeCompare(b.id)).map(row=>row.id);
function run(room,intent=command,who=actor){const before=structuredClone(room),result=plan(room,intent,who);assert.deepEqual(room,before);return result;}
function commit(room,intent=command){const result=run(room,intent);assert.equal(result.action,'commit',result.reason);return result;}
test('drop before a distant active row changes only source rank and revision',()=>{
 const before=fixture(),r=commit(before);assert.equal(r.todoId,'d');assert.equal(r.revision,2);assert.deepEqual(order(r.room),['a','d','b','c']);
 assert.deepEqual(r.room.personal.alice.todos.d,{...before.personal.alice.todos.d,order:512,revision:2,updatedAt:3000});
 for(const id of ['a','b','c','done'])assert.deepEqual(r.room.personal.alice.todos[id],before.personal.alice.todos[id]);
 assert.deepEqual(r.room.personal.bob,before.personal.bob);assert.deepEqual(r.room.personal.alice.inbox,before.personal.alice.inbox);assert.deepEqual(r.room.shared,before.shared);assert.deepEqual(r.room.operations.other,before.operations.other);
});
test('drop after distant row and at either edge produces exact visible order',()=>{
 for(const [patch,expected,rank] of [[{todoId:'a',targetId:'c',after:true},['b','c','a','d'],2560],[{todoId:'a',targetId:'d',after:true},['b','c','d','a'],4096],[{todoId:'d',targetId:'a',after:false},['d','a','b','c'],-1024]]){
  const r=commit(fixture(),{...command,...patch});assert.deepEqual(order(r.room),expected);assert.equal(r.room.personal.alice.todos[patch.todoId].order,rank);
 }
});
test('drop reindexes only active segment if rank cannot be represented or ties remain',()=>{
 for(const ranks of [[0,0,0,0],[0,1,1+Number.EPSILON,3],[Number.MAX_SAFE_INTEGER-3,Number.MAX_SAFE_INTEGER-2,Number.MAX_SAFE_INTEGER-1,Number.MAX_SAFE_INTEGER]]){
  const before=fixture();for(const [i,id] of ['a','b','c','d'].entries())before.personal.alice.todos[id].order=ranks[i];
  const r=commit(before,{...command,todoId:'a',targetId:'d',after:true});assert.deepEqual(order(r.room),['b','c','d','a']);
  assert.deepEqual(r.room.personal.alice.todos.done,before.personal.alice.todos.done);
  for(const id of ['a','b','c','d']){const old=before.personal.alice.todos[id],saved=r.room.personal.alice.todos[id];assert.ok(Number.isFinite(saved.order)&&Math.abs(saved.order)<=Number.MAX_SAFE_INTEGER);assert.deepEqual(saved,{...old,order:saved.order,revision:saved.revision,updatedAt:saved.updatedAt});assert.equal(saved.revision,old.revision+(id==='a'||old.order!==saved.order?1:0));}
 }
});
test('drop rejects mixed shapes, foreign/completed target, malformed placement and no-op',()=>{
 assert.equal(valid(command),true);
 for(const bad of [{...command,direction:'up'},{...command,after:'false'},{...command,targetId:'d'},{...command,targetId:'done'},{...command,targetId:'other'},{...command,targetId:'constructor'},{...command,ownerUid:'bob'}]){assert.equal(valid(bad),false);assert.deepEqual(run(fixture(),bad),{action:'deny',reason:'invalid-intent'});}
 const noop={...command,targetId:'c',after:true};assert.equal(valid(noop),true);assert.deepEqual(run(fixture(),noop),{action:'deny',reason:'no-change'});
});
test('drop detects changed baseline including target revision and preserves scope on replay',()=>{
 for(const change of [r=>r.personal.alice.todos.b.revision++,r=>r.personal.alice.todos.c.completed=true,r=>r.personal.alice.todos.a.order=9999,r=>r.personal.alice.todos.b.ownerUid='bob',r=>r.personal.alice.todos.e=todo('e',1536)]){const state=fixture();change(state);assert.equal(run(state).action,'deny');}
 const applied=commit(fixture());assert.deepEqual(run(applied.room),{action:'replayed',todoId:'d',revision:2});assert.equal(run(applied.room,{...command,after:true}).action,'deny');assert.equal(run(applied.room,{kind:'reorder',requestId:'dropA',todoId:'d',expectedRevision:1,direction:'up',baseline:command.baseline}).action,'deny');
 applied.room.internal.identities.alice.suspendedAt=3001;assert.deepEqual(run(applied.room),{action:'deny',reason:'not-authorized'});
});
test('drop historical retry never resurrects subsequently deleted source',()=>{
 const applied=commit(fixture());const deleted=commit(applied.room,{kind:'delete',requestId:'deleteD',todoId:'d',expectedRevision:2});assert.deepEqual(run(deleted.room),{action:'replayed',todoId:'d',revision:2});assert.equal(Object.hasOwn(deleted.room.personal.alice.todos,'d'),false);
});
