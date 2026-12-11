import test from 'node:test';
import assert from 'node:assert/strict';
const m=await import('../security/task-recurring-scope-v1.mjs').catch(error=>{if(error.code==='ERR_MODULE_NOT_FOUND')return {};throw error;});
const repeat={method:'weekly',rule:{anchorDate:'2026-12-01',interval:1,weekdays:[1,5],nth:'1',weekday:1,monthDay:1,endMode:'count',count:4,endDate:'',selectedDates:[]}};
const series={root:'root',ids:['root','child-1','child-2'],repeat};
const rows={root:{id:'root',revision:3,title:'Root',history:[{id:'created'}]},'child-1':{id:'child-1',revision:2,title:'Child 1'},'child-2':{id:'child-2',revision:1,title:'Child 2'},other:{id:'other',revision:1,title:'Other'}};
const scope={uid:'alice',roomId:'room-a',role:'editor',displayName:'Alice'};
test('one, following and all are resolved from reviewed chain order, never task title',()=>{
  assert.deepEqual(m.recurringScopeTargetsV1(series,'child-1','one'),['child-1']);
  assert.deepEqual(m.recurringScopeTargetsV1(series,'child-1','following'),['child-1','child-2']);
  assert.deepEqual(m.recurringScopeTargetsV1(series,'child-1','all'),['root','child-1','child-2']);
  assert.equal(m.recurringScopeTargetsV1(series,'other','all'),null);
  assert.equal(m.recurringScopeTargetsV1({...series,ids:['root','child-1','child-1']},'child-1','all'),null);
  assert.equal(m.recurringScopeTargetsV1(series,'child-1','everything'),null);
});
test('termination-only change keeps existing cadence and a changed cadence after generation needs a series split',()=>{
  assert.equal(m.recurringRuleChangeKindV1(series,'child-2',{...repeat,rule:{...repeat.rule,count:1}}),'termination');
  assert.equal(m.recurringRuleChangeKindV1(series,'child-2',{...repeat,rule:{...repeat.rule,weekdays:[5,1],endMode:'unlimited'}}),'termination');
  assert.equal(m.recurringRuleChangeKindV1(series,'child-2',{...repeat,rule:{...repeat.rule,interval:2}}),null);
  assert.equal(m.recurringRuleChangeKindV1(series,'child-1',{...repeat,rule:{...repeat.rule,count:8}}),null);
  assert.equal(m.recurringRuleChangeKindV1(series,'child-2',repeat),null);
  assert.equal(m.recurringRuleChangeKindV1({...series,ids:['root']},'root',{...repeat,rule:{...repeat.rule,interval:2}}),'cadence');
});
test('confirmation binds full series snapshot, actor, operation and scope, not insertion order',()=>{
  const intent={kind:'recurring-delete-review',taskKey:'child-1',scope:'following',requestId:'op-a',expectedRevision:2};
  const bind=(r=rows,i=intent,s=scope,effect={targets:['child-1','child-2']})=>m.recurringScopeConfirmationV1(series,r,i,s,effect);
  const digest=bind();assert.match(digest,/^[a-f0-9]{64}$/);
  const reordered=Object.fromEntries(Object.entries(rows).reverse().map(([id,row])=>[id,Object.fromEntries(Object.entries(row).reverse())]));assert.equal(bind(reordered),digest);
  for(const changed of [{...rows,root:{...rows.root,title:'Edited'}},{...rows,'child-2':{...rows['child-2'],revision:2}}])assert.notEqual(bind(changed),digest);
  assert.notEqual(bind(rows,{...intent,scope:'all'}),digest);assert.notEqual(bind(rows,intent,{...scope,uid:'bob'}),digest);assert.notEqual(bind(rows,intent,scope,{targets:['child-1']}),digest);
  assert.equal(bind({...rows,root:null}),null);
});
test('immutable root rule proof can advance only through ordered receipt-backed history',()=>{
  const a='a'.repeat(64),b='b'.repeat(64),c='c'.repeat(64);
  const r1={previousRuleDigest:a,recurrenceDigest:b,revision:3},r2={previousRuleDigest:b,recurrenceDigest:c,revision:5};
  assert.equal(m.reviewRecurringRuleProofChainV1(a,c,[r2,r1]),true);
  assert.equal(m.reviewRecurringRuleProofChainV1(a,a,[]),true);
  for(const invalid of [[r2],[r1,{...r2,previousRuleDigest:a}],[r1,{...r2,revision:3}],[r1,{...r2,recurrenceDigest:'wrong'}],[r1,r2,r2]])assert.equal(m.reviewRecurringRuleProofChainV1(a,c,invalid),false);
  assert.equal(m.reviewRecurringRuleProofChainV1(a,b,[]),false);
});
test('deletion review separates owned start records from dependencies and never reveals private reference content',()=>{
  const room={shared:{tasks:{root:{id:'root',nextRecurringTaskId:'child-1'},'child-1':{id:'child-1',recurringParentId:'root',nextRecurringTaskId:'child-2'},'child-2':{id:'child-2',recurringParentId:'child-1'},other:{id:'other'}},taskStarts:{'child-1':{date:'2026-12-02'}},schedules:{s1:{relatedTaskId:'child-1'}}},personal:{alice:{inbox:{n:{taskId:'child-2',title:'SECRET'}}}},operations:{taskLifecycleWrites:{alice:{a:{taskKey:'child-1'}}}}};
  const result=m.reviewRecurringDeleteReferencesV1(room,series,['child-1','child-2']);
  assert.deepEqual(result,{startIds:['child-1'],scheduleCount:1,otherReferenceCount:1});
  assert.ok(!JSON.stringify(result).includes('SECRET'));assert.deepEqual(m.reviewRecurringDeleteReferencesV1(room,series,['other']),null);
  const clean=structuredClone(room);delete clean.shared.schedules;delete clean.personal;assert.deepEqual(m.reviewRecurringDeleteReferencesV1(clean,series,['child-1','child-2']),{startIds:['child-1'],scheduleCount:0,otherReferenceCount:0});
  clean.shared.tasks.other.recurringParentId='child-1';assert.equal(m.reviewRecurringDeleteReferencesV1(clean,series,['child-1']).otherReferenceCount,1);
});
test('rule row builder preserves occurrence dates, counters and unrelated task data while appending audit history',()=>{
  const tasks={root:{id:'root',revision:3,recurrence:'weekly',recurrenceRule:{...repeat.rule,seriesId:'root',occurrenceDate:'',generatedCount:1},history:[{id:'create'}],comments:[{text:'Keep'}],updatedAt:100},'child-1':{id:'child-1',revision:2,recurrence:'weekly',recurrenceRule:{...repeat.rule,seriesId:'root',occurrenceDate:'2026-12-04',generatedCount:2},history:[{id:'old'}],updatedAt:200},'child-2':{id:'child-2',revision:1,recurrence:'weekly',recurrenceRule:{...repeat.rule,seriesId:'root',occurrenceDate:'2026-12-07',generatedCount:2},history:[],updatedAt:1000},other:{id:'other',revision:1}};
  const prior=structuredClone(tasks),next={...repeat,rule:{...repeat.rule,count:1}},actor={uid:'alice',requestId:'rule-a',author:'Alice',now:500};
  const result=m.buildRecurringRuleRowsV1(tasks,series,next,actor);assert.ok(result);
  assert.deepEqual(tasks,prior);assert.deepEqual(result.other,prior.other);
  for(const id of series.ids){const row=result[id],old=prior[id];assert.equal(row.revision,old.revision+1);assert.equal(row.recurrenceRule.count,1);assert.equal(row.recurrenceRule.generatedCount,old.recurrenceRule.generatedCount);assert.equal(row.recurrenceRule.occurrenceDate,old.recurrenceRule.occurrenceDate);assert.equal(row.recurrenceRule.seriesId,'root');assert.deepEqual(row.history.slice(0,-1),old.history);assert.equal(row.history.at(-1).author,'Alice');assert.equal(row.history.at(-1).createdAt,500);assert.equal(row.updatedAt,Math.max(old.updatedAt,500));}
  assert.deepEqual(result.root.comments,prior.root.comments);assert.equal(Object.hasOwn(result.root.recurrenceRule,'selectedDates'),false);
  assert.equal(m.buildRecurringRuleRowsV1({...tasks,root:{...tasks.root,history:[result.root.history.at(-1)]}},series,next,actor),null);
});
test('full-series deletion candidate removes only reviewed tasks and exact owned start records, with revision tombstones',()=>{
  const room={shared:{tasks:{root:{id:'root',revision:3,nextRecurringTaskId:'child-1'},'child-1':{id:'child-1',revision:2,recurringParentId:'root',nextRecurringTaskId:'child-2'},'child-2':{id:'child-2',revision:1,recurringParentId:'child-1'},other:{id:'other',revision:1}},taskStarts:{root:{date:''},'child-1':{date:'2026-12-04'},other:{date:'2026-12-05'}},schedules:{keep:{title:'Keep'}}},operations:{taskLifecycleWrites:{alice:{old:{taskKey:'root'}}},taskLifecycleTombstones:{old:2}},personal:{alice:{todos:{keep:{text:'Keep'}}}}};
  const before=structuredClone(room),result=m.buildFullRecurringDeleteV1(room,series,series.ids);
  assert.ok(result);assert.deepEqual(room,before);assert.deepEqual(result.shared.tasks,{other:before.shared.tasks.other});assert.deepEqual(result.shared.taskStarts,{other:before.shared.taskStarts.other});assert.deepEqual(result.shared.schedules,before.shared.schedules);assert.deepEqual(result.personal,before.personal);assert.deepEqual(result.operations.taskLifecycleWrites,before.operations.taskLifecycleWrites);assert.deepEqual(result.operations.taskLifecycleTombstones,{old:2,root:4,'child-1':3,'child-2':2});
  assert.equal(m.buildFullRecurringDeleteV1(room,series,['child-1']),null);
  for(const change of [r=>r.shared.schedules.keep.relatedTaskId='root',r=>r.personal.alice.todos.keep.taskId='root',r=>r.shared.tasks.root.knowledgeId='k',r=>r.shared.taskStarts.root.extra='unknown',r=>r.operations.taskLifecycleTombstones.root=4]){const invalid=structuredClone(room);change(invalid);assert.equal(m.buildFullRecurringDeleteV1(invalid,series,series.ids),null);}
});
