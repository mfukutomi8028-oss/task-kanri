import test from 'node:test';
import assert from 'node:assert/strict';
const m=await import('../security/task-recurrence-rule-v1.mjs').catch(error=>{if(error.code==='ERR_MODULE_NOT_FOUND')return {};throw error;});
const rule=(overrides={})=>({anchorDate:'2026-12-01',interval:1,weekdays:[2],nth:'1',weekday:2,monthDay:1,endMode:'count',count:4,endDate:'',selectedDates:[],...overrides});
const repeat=(method,overrides)=>({method,rule:rule(overrides)});
const dates=(method,overrides,after,limit=4,used=0)=>m.previewTaskRecurrenceV1(repeat(method,overrides),after,limit,used);
test('strict new rules reject impossible days, unknown methods, invalid modes and injected series metadata',()=>{
  assert.equal(m.validTaskRecurrenceV1(repeat('daily')),true);
  for(const input of [repeat('monthly'),repeat('daily',{anchorDate:'2026-02-30'}),repeat('daily',{interval:0}),repeat('weekly',{weekdays:[1,1]}),repeat('monthlyNth',{nth:'6'}),repeat('daily',{endMode:'date',endDate:''}),repeat('daily',{endMode:'dates'}),repeat('daily',{selectedDates:['2026-12-03']}),repeat('daily',{seriesId:'forged'}),repeat('dates',{endMode:'dates',selectedDates:['2026-12-09','2026-12-08']})])assert.equal(m.validTaskRecurrenceV1(input),false);
});
test('daily skips past cycles and preserves anchor interval; count is children, not elapsed dates',()=>{
  assert.deepEqual(dates('daily',{interval:3},'2026-12-06'),['2026-12-07','2026-12-10','2026-12-13','2026-12-16']);
  assert.deepEqual(dates('daily',{interval:3},'2026-12-06',4,3),['2026-12-07']);
  assert.deepEqual(dates('daily',{},'2026-12-06',4,4),[]);
  assert.deepEqual(dates('daily',{anchorDate:'2027-01-01'},'2026-12-05',1),['2027-01-01']);
});
test('weekday and multi-week schedules retain Monday week alignment',()=>{
  assert.deepEqual(dates('weekdays',{interval:3},'2026-12-04',3),['2026-12-07','2026-12-08','2026-12-09']);
  assert.deepEqual(dates('weekly',{interval:2,weekdays:[1,5]},'2026-12-04'),['2026-12-14','2026-12-18','2026-12-28','2027-01-01']);
});
test('monthly skips nonexistent day or nth weekday rather than rolling into another month',()=>{
  assert.deepEqual(dates('monthlyDay',{monthDay:31},'2026-12-01'),['2026-12-31','2027-01-31','2027-03-31','2027-05-31']);
  assert.deepEqual(dates('monthlyNth',{nth:'5',weekday:1},'2026-12-01',2),['2027-03-29','2027-05-31']);
  assert.deepEqual(dates('monthEnd',{},'2026-12-31',3),['2027-01-31','2027-02-28','2027-03-31']);
  assert.deepEqual(dates('lastWeekday',{},'2026-12-31',3),['2027-01-29','2027-02-26','2027-03-31']);
});
test('yearly leap-day rule skips invalid years and termination date is inclusive',()=>{
  assert.deepEqual(dates('yearly',{anchorDate:'2024-02-29',endMode:'unlimited'},'2026-12-05',2),['2028-02-29','2032-02-29']);
  assert.deepEqual(dates('daily',{endMode:'date',endDate:'2026-12-07'},'2026-12-05'),['2026-12-06','2026-12-07']);
  assert.deepEqual(dates('dates',{endMode:'dates',selectedDates:['2026-12-04','2026-12-06','2026-12-09']},'2026-12-05'),['2026-12-06','2026-12-09']);
  assert.equal(dates('daily',{},'2026-02-30'),null);
  assert.deepEqual(dates('daily',{anchorDate:'9999-12-31',endMode:'unlimited'},'9999-12-31'),[]);
});
test('completion uses explicit Japanese civil day and preserves deadline offset; early completion never repeats current occurrence',()=>{
  const base={id:'root',recurrence:'daily',recurrenceRule:{...rule({interval:3}),seriesId:'root',occurrenceDate:'2026-12-10',generatedCount:1},dueDate:'2026-12-12',dueTime:'09:00'};
  assert.equal(m.taskRecurrenceJapanDayV1(Date.parse('2026-12-05T15:01:00Z')),'2026-12-06');
  assert.deepEqual(m.nextTaskRecurrenceV1(base,Date.parse('2026-12-05T15:01:00Z')),{date:'2026-12-13',dueDate:'2026-12-15',dueTime:'09:00',generatedCount:2});
  assert.deepEqual(m.nextTaskRecurrenceV1({...base,dueDate:'',dueTime:''},Date.parse('2026-12-05T15:01:00Z')),{date:'2026-12-13',dueDate:'',dueTime:'',generatedCount:2});
  assert.equal(m.nextTaskRecurrenceV1({...base,recurrenceRule:{...base.recurrenceRule,generatedCount:4}},Date.parse('2026-12-05T15:01:00Z')).date,'');
  assert.equal(m.nextTaskRecurrenceV1({...base,recurrenceRule:{anchorDate:'2026-12-01'}},Date.parse('2026-12-05T15:01:00Z')),null);
});
