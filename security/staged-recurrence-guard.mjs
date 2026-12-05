// Source-grounded inactive recurrence guard for isolated trusted planners.
// Missing dormant fields (including RTDB's elided empty array) are allowed;
// contradictory active metadata must never silently become an ordinary task.
import {record,own} from './staged-personal-write-scope.mjs';

const ruleFields=new Set(['interval','weekdays','nth','weekday','monthDay','anchorDate','occurrenceDate','seriesId','endMode','count','endDate','generatedCount','selectedDates']);
const absentOr=(row,key,predicate)=>!own(row,key)||predicate(row[key]);
const integer=(value,min,max)=>Number.isSafeInteger(value)&&value>=min&&value<=max;
const weekday=value=>integer(value,0,6);
const weekdays=value=>Array.isArray(value)&&value.length>0&&value.length<=7&&Reflect.ownKeys(value).length===value.length+1&&Array.from({length:value.length},(_,i)=>own(value,i)&&weekday(value[i])).every(Boolean)&&new Set(value).size===value.length;

// With a trusted task collection, reject incoming recurrence links as well.
// The two-argument form is only a row-shape check (e.g. historical proofs).
export function isExplicitNonrecurringTask(task,id,tasks){
  if(tasks!==undefined&&(!record(tasks)||Object.entries(tasks).some(([key,other])=>key!==id&&record(other)&&(
    other.recurringParentId===id||other.nextRecurringTaskId===id||
    (record(other.recurrenceRule)&&other.recurrenceRule.seriesId===id)))))return false;
  if(!record(task)||task.recurrence!=='none'||!absentOr(task,'recurringParentId',v=>v==='')||!absentOr(task,'nextRecurringTaskId',v=>v===''))return false;
  if(!own(task,'recurrenceRule'))return true;
  const rule=task.recurrenceRule;
  if(!record(rule)||!Reflect.ownKeys(rule).every(k=>ruleFields.has(k)))return false;
  // Retain the previously reviewed self-series compatibility; never accept
  // another series, a date, a generated child or a noncanonical falsy value.
  return absentOr(rule,'seriesId',v=>v===''||v===id)&&
    ['anchorDate','occurrenceDate','endDate'].every(k=>absentOr(rule,k,v=>v===''))&&
    absentOr(rule,'generatedCount',v=>v===0)&&absentOr(rule,'endMode',v=>v==='count')&&
    absentOr(rule,'selectedDates',v=>Array.isArray(v)&&v.length===0&&Reflect.ownKeys(v).length===1)&&
    absentOr(rule,'interval',v=>integer(v,1,36))&&absentOr(rule,'weekdays',weekdays)&&
    absentOr(rule,'nth',v=>['1','2','3','4','5','last'].includes(v))&&absentOr(rule,'weekday',weekday)&&
    absentOr(rule,'monthDay',v=>integer(v,1,31))&&absentOr(rule,'count',v=>integer(v,1,Number.MAX_SAFE_INTEGER));
}
