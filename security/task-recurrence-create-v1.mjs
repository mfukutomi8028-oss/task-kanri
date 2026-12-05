// Distinct recurring-create intent; the existing ordinary creator remains
// the authority for task fields, trusted role and configured assignments.
import {validDetailedTaskCreationV1} from './task-creation-fields-v1.mjs';
import {validTaskRecurrenceV1,nextTaskRecurrenceV1} from './task-recurrence-rule-v1.mjs';
const record=v=>v!==null&&typeof v==='object'&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
const own=(v,k)=>Object.hasOwn(v,k);
const fields=['anchorDate','interval','weekdays','nth','weekday','monthDay','endMode','count','endDate','selectedDates'];
export function validRecurringTaskCreationV1(v){
  if(!record(v)||Reflect.ownKeys(v).length!==4||!['kind','requestId','values','repeat'].every(k=>own(v,k)))return false;
  return validDetailedTaskCreationV1({kind:v.kind,requestId:v.requestId,values:v.values})&&validTaskRecurrenceV1(v.repeat);
}
export function canonicalTaskRecurrenceV1(value){
  if(!validTaskRecurrenceV1(value))return null;
  return {method:value.method,rule:Object.fromEntries(fields.map(k=>[k,Array.isArray(value.rule[k])?[...value.rule[k]]:value.rule[k]]))};
}
// Apply only to a new ordinary task constructed by the trusted existing
// planner. Never convert a stored record or accept client-owned series state.
export function buildRecurringTaskRootV1(row,value,now){
  const repeat=canonicalTaskRecurrenceV1(value);
  if(!repeat||!record(row)||row.recurrence!=='none'||row.revision!==1||row.createdAt!==now||['recurrenceRule','recurringParentId','nextRecurringTaskId'].some(k=>own(row,k)))return null;
  const rule={...repeat.rule,seriesId:row.id,occurrenceDate:'',generatedCount:0};
  if(!rule.selectedDates.length)delete rule.selectedDates;
  const candidate={...row,recurrence:repeat.method,recurrenceRule:rule,recurringParentId:'',nextRecurringTaskId:''};
  // Do not create a new series that cannot generate any reviewed successor.
  if(!nextTaskRecurrenceV1(candidate,now)?.date)return null;
  return candidate;
}
