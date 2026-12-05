import test from 'node:test';
import assert from 'node:assert/strict';
import {validDetailedTaskCreationV1} from '../security/task-creation-fields-v1.mjs';
const m=await import('../security/task-recurrence-create-v1.mjs').catch(error=>{if(error.code==='ERR_MODULE_NOT_FOUND')return {};throw error;});
const values={title:'Inspection',description:'Memo',assignee:'Alice',category:'IT',status:'\u672a\u7740\u624b',priority:'\u4e2d',dueDate:'',dueTime:'',requester:'',tags:['IT'],checklist:[{text:'Check',done:false}],pinned:true,recurrence:'none'};
const repeat={method:'monthlyDay',rule:{anchorDate:'2027-01-01',interval:1,weekdays:[5],nth:'1',weekday:5,monthDay:25,endMode:'count',count:4,endDate:'',selectedDates:[]}};
const cmd={kind:'create',requestId:'new-a',values,repeat};
const now=Date.parse('2026-12-05T12:00:00Z');
const row={id:'formalTask_root',revision:1,recurrence:'none',title:'Inspection',dueDate:'',dueTime:'',createdAt:now,history:[{text:'Created'}],checklist:[{id:'check-a',text:'Check',done:false}]};
test('new recurring intent is distinct from ordinary creation and excludes client series state',()=>{
  assert.equal(m.validRecurringTaskCreationV1(cmd),true);assert.equal(validDetailedTaskCreationV1(cmd),false);
  for(const bad of [{...cmd,uid:'alice'},{...cmd,repeat:{...repeat,seriesId:'fake'}},{...cmd,repeat:{...repeat,rule:{...repeat.rule,generatedCount:1}}},{...cmd,values:{...values,recurrence:'daily'}},{...cmd,values:{...values,dueDate:'2026-02-30'}}])assert.equal(m.validRecurringTaskCreationV1(bad),false);
});
test('root derives series ID, initial count and links from trusted created task; preserves ordinary fields',()=>{
  const source=structuredClone(row),result=m.buildRecurringTaskRootV1(row,repeat,now);
  const {selectedDates,...config}=repeat.rule;
  assert.deepEqual(result,{...row,recurrence:'monthlyDay',recurrenceRule:{...config,seriesId:row.id,occurrenceDate:'',generatedCount:0},recurringParentId:'',nextRecurringTaskId:''});
  assert.deepEqual(row,source);assert.equal(Object.hasOwn(result.recurrenceRule,'selectedDates'),false);
  assert.equal(m.buildRecurringTaskRootV1({...row,recurringParentId:'foreign'},repeat,now),null);
  assert.equal(m.buildRecurringTaskRootV1({...row,revision:2},repeat,now),null);
});
test('new series without a valid future successor is rejected rather than silently becoming ordinary',()=>{
  assert.equal(m.buildRecurringTaskRootV1(row,{method:'dates',rule:{...repeat.rule,endMode:'dates',selectedDates:['2026-12-01']}},now),null);
  assert.equal(m.buildRecurringTaskRootV1(row,{method:'monthlyDay',rule:{...repeat.rule,anchorDate:'2027-02-01',interval:12,monthDay:31}},now),null);
  const next=m.buildRecurringTaskRootV1(row,{method:'dates',rule:{...repeat.rule,endMode:'dates',selectedDates:['2027-01-02','2027-01-05']}},now);
  assert.deepEqual(next.recurrenceRule.selectedDates,['2027-01-02','2027-01-05']);
});
test('canonical repeat is detached from mutable input and stable across property insertion order',()=>{
  const mutable=structuredClone(repeat),result=m.canonicalTaskRecurrenceV1(mutable);
  mutable.rule.weekdays.push(1);assert.deepEqual(result,repeat);
  const reversed={rule:Object.fromEntries(Object.entries(repeat.rule).reverse()),method:repeat.method};
  assert.equal(JSON.stringify(m.canonicalTaskRecurrenceV1(reversed)),JSON.stringify(result));
});
