import test from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../security/task-start-date-v1.mjs';
const actor={displayName:'Alice',now:1796428800000};
const current={date:'2027-01-02',revision:3,updatedAt:1796428700000,updatedBy:'Bob'};
const shared=()=>({tasks:{a:{title:'Task'},b:{title:'Other'}},taskStarts:{a:{...current},b:{date:'2027-02-01',revision:1}},schedules:{keep:{title:'Keep'}}});
const prepare=(s,date,due='2027-01-30',who=actor)=>m.prepareTaskStartV1?.(s,'a',date,due,who)??null;
const remove=s=>m.removeTaskStartV1?.(s,'a')??null;
test('sets the start date without mutating the source or another task',()=>{
  const s=shared(),before=structuredClone(s),next=prepare(s,'2027-01-05');assert.ok(next);assert.equal(next.changed,true);assert.deepEqual(next.shared.taskStarts.a,{date:'2027-01-05',revision:4,updatedAt:actor.now,updatedBy:'Alice'});assert.deepEqual(next.shared.taskStarts.b,s.taskStarts.b);assert.deepEqual(next.shared.tasks,s.tasks);assert.deepEqual(s,before);
});
test('clear is explicit and repeated equal dates do not increment the sidecar revision',()=>{
  const s=shared(),next=prepare(s,'');assert.ok(next);assert.equal(next.shared.taskStarts.a.date,'');assert.equal(next.shared.taskStarts.a.revision,4);
  assert.deepEqual(prepare(next.shared,''),{shared:next.shared,changed:false});
  const absent={tasks:{a:{}}};assert.deepEqual(prepare(absent,''),{shared:absent,changed:false});
});
test('date and due date must remain consistent even when an older client omits startDate',()=>{
  for(const date of ['2027-02-30','2027-01-31','0000-01-01',null,7])assert.equal(prepare(shared(),date),null);
  assert.equal(prepare(shared(),undefined,'2027-01-01'),null);assert.deepEqual(prepare(shared(),undefined),{shared:shared(),changed:false});
  assert.ok(prepare(shared(),'2027-01-30'));assert.ok(prepare(shared(),'2027-02-01',''));
});
test('invalid or unreviewed start records and malformed actors fail closed',()=>{
  for(const value of [{date:'2027-02-30',revision:1},{date:'',revision:-1},{date:'',revision:1,unknown:'keep'},{date:'',revision:1,updatedBy:'Bob'},{date:'',revision:Number.MAX_SAFE_INTEGER}]){const s=shared();s.taskStarts.a=value;assert.equal(prepare(s,'2027-01-04'),null);assert.equal(remove(s),null);}
  for(const who of [{displayName:'',now:1},{displayName:'Alice',now:0},{displayName:'Alice',now:1796428600000}])assert.equal(prepare(shared(),'2027-01-04','',who),null);
  assert.equal(prepare({taskStarts:[]},'2027-01-04'),null);
});
test('ordinary deletion removes only the exact reviewed sidecar and drops an empty map',()=>{
  const s=shared(),before=structuredClone(s),next=remove(s);assert.ok(next);assert.deepEqual(next.taskStarts,{b:s.taskStarts.b});assert.deepEqual(next.tasks,s.tasks);assert.deepEqual(s,before);
  assert.deepEqual(remove({taskStarts:{a:current},tasks:s.tasks}),{tasks:s.tasks});assert.deepEqual(remove({tasks:s.tasks}),{tasks:s.tasks});
});
