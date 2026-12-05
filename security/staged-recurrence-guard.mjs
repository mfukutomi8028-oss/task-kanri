// Source-grounded recurrence guards for isolated trusted planners.
// Deletion remains explicitly nonrecurring. Status-only edits may preserve a
// validated series but never generate or rewrite occurrences.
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


// A status-only edit is safe for a well-formed recurrence member because the
// status-row builder preserves every recurrence field. Completion is excluded
// from this path because it must atomically create or reconcile the next child.
// Validate the whole connected series before permitting a status-only change.
const recurrenceKinds=new Set(['none','dates','daily','weekdays','weekly','monthlyDay','monthlyNth','monthEnd','lastWeekday','yearly','monthly']);
const validTaskKey=value=>typeof value==='string'&&value.length>0&&Buffer.byteLength(value,'utf8')<=768
  &&!/[.#$\/\[\]\u0000-\u001f\u007f]/.test(value)&&!['constructor','prototype','__proto__'].includes(value);
const validDate=value=>value===''||typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&!value.startsWith('0000-')
  &&Number.isFinite(Date.parse(value+'T00:00:00.000Z'))
  &&new Date(value+'T00:00:00.000Z').toISOString().slice(0,10)===value;
const dense=(value,max)=>Array.isArray(value)&&value.length<=max&&Reflect.ownKeys(value).length===value.length+1
  &&Array.from({length:value.length},(_,i)=>own(value,i)).every(Boolean);
const taskLinks=task=>!record(task)?{parent:null,next:null}:{
  parent:!own(task,'recurringParentId')?'':typeof task.recurringParentId==='string'?task.recurringParentId:null,
  next:!own(task,'nextRecurringTaskId')?'':typeof task.nextRecurringTaskId==='string'?task.nextRecurringTaskId:null
};
function taskSeriesId(task,id){
  const series=record(task?.recurrenceRule)?task.recurrenceRule.seriesId:'';
  if(typeof series==='string'&&series)return series;
  const links=record(task)?taskLinks(task):null;
  return task?.recurrence!=='none'&&links?.parent===''?id:'';
}
function validRuleForStatus(task,id,seriesIds){
  if(!own(task,'recurrenceRule'))return task.recurrence==='none'||taskLinks(task).parent==='';
  const rule=task.recurrenceRule;
  if(!record(rule)||!Reflect.ownKeys(rule).every(key=>ruleFields.has(key)))return false;
  if(own(rule,'seriesId')&&(typeof rule.seriesId!=='string'||rule.seriesId!==''&&(!validTaskKey(rule.seriesId)||!seriesIds.has(rule.seriesId))))return false;
  for(const key of ['anchorDate','occurrenceDate','endDate'])if(own(rule,key)&&!validDate(rule[key]))return false;
  if(own(rule,'interval')&&!integer(rule.interval,1,36))return false;
  if(own(rule,'weekdays')&&!weekdays(rule.weekdays))return false;
  if(own(rule,'nth')&&!['1','2','3','4','5','last'].includes(rule.nth))return false;
  if(own(rule,'weekday')&&!weekday(rule.weekday))return false;
  if(own(rule,'monthDay')&&!integer(rule.monthDay,1,31))return false;
  if(own(rule,'endMode')&&!['count','date','unlimited','dates'].includes(rule.endMode))return false;
  if(own(rule,'count')&&!integer(rule.count,1,200))return false;
  if(own(rule,'generatedCount')&&!integer(rule.generatedCount,0,Number.MAX_SAFE_INTEGER))return false;
  if(own(rule,'selectedDates')){
    if(!dense(rule.selectedDates,200)||!rule.selectedDates.every(validDate)||new Set(rule.selectedDates).size!==rule.selectedDates.length)return false;
  }
  if(rule.endMode==='date'&&(!rule.endDate||!validDate(rule.endDate)))return false;
  if(rule.endMode!=='date'&&rule.endDate)return false;
  if(rule.endMode==='dates'&&task.recurrence!=='dates')return false;
  if(task.recurrence==='dates'&&rule.endMode&&rule.endMode!=='dates')return false;
  if(task.recurrence!=='dates'&&Array.isArray(rule.selectedDates)&&rule.selectedDates.length)return false;
  if(rule.endMode==='count'&&Number.isSafeInteger(rule.count)&&Number.isSafeInteger(rule.generatedCount)&&rule.generatedCount>rule.count)return false;
  if(task.recurrence==='none'){
    if(rule.anchorDate||rule.occurrenceDate||rule.endDate||rule.generatedCount&&rule.generatedCount!==0)return false;
    if(rule.endMode&&rule.endMode!=='count')return false;
    if(Array.isArray(rule.selectedDates)&&rule.selectedDates.length)return false;
  }else if(!recurrenceKinds.has(task.recurrence))return false;
  return true;
}
function inspectTaskStatusSeries(task,id,tasks){
  if(!record(tasks)||!validTaskKey(id)||!record(task)||own(task,'id')&&task.id!==id||!recurrenceKinds.has(task.recurrence))return null;
  if(isExplicitNonrecurringTask(task,id,tasks))return {status:'ready',recurring:false,members:[id]};
  const members=new Set([id]),seriesIds=new Set();
  const addSeries=(key,row)=>{
    if(!record(row))return;
    const series=taskSeriesId(row,key);
    if(series)seriesIds.add(series);
  };
  addSeries(id,task);
  let changed=true;
  while(changed){
    changed=false;
    for(const [key,row] of Object.entries(tasks)){
      const links=record(row)?taskLinks(row):{parent:null,next:null};
      const rowSeries=record(row)?taskSeriesId(row,key):'';
      const connected=members.has(links.parent)||members.has(links.next)
        ||[...members].some(memberId=>{
          const member=tasks[memberId];
          if(!record(member))return false;
          const memberLinks=taskLinks(member);
          return memberLinks.parent===key||memberLinks.next===key;
        });
      if(!members.has(key)&&(connected||seriesIds.has(key)||Boolean(rowSeries&&seriesIds.has(rowSeries)))){
        members.add(key);addSeries(key,row);changed=true;
      }
    }
  }
  const ordered=[...members].sort();
  // A fully disabled historical chain has no active series ID, but its
  // reciprocal parent/child links still identify the records being preserved.
  if(!seriesIds.size&&(ordered.length<2||ordered.some(key=>tasks[key]?.recurrence!=='none')))return null;
  if([...seriesIds].some(value=>!validTaskKey(value)))return null;
  for(const series of seriesIds){
    if(!members.has(series)&&!ordered.some(key=>taskLinks(tasks[key]).parent===series))return null;
  }
  const occurrences=new Set();
  for(const key of ordered){
    const row=tasks[key];
    if(!record(row)||own(row,'id')&&row.id!==key||!recurrenceKinds.has(row.recurrence))return null;
    const links=taskLinks(row);
    if(links.parent===null||links.next===null
      ||links.parent!==''&&!validTaskKey(links.parent)
      ||links.next!==''&&!validTaskKey(links.next))return null;
    if(!validRuleForStatus(row,key,seriesIds))return null;
    const series=taskSeriesId(row,key),rule=record(row.recurrenceRule)?row.recurrenceRule:null;
    if(series&&!seriesIds.has(series))return null;
    if(row.recurrence!=='none'&&links.parent!==''&&!series&&(!own(tasks,links.parent)||!members.has(links.parent)))return null;
    if(links.parent!==''){
      if(own(tasks,links.parent)){
        const parent=tasks[links.parent];
        if(!record(parent)||!members.has(links.parent)||parent.nextRecurringTaskId!==key)return null;
      }else if(!seriesIds.has(links.parent)&&!ordered.some(memberId=>taskLinks(tasks[memberId]).next===links.parent))return null;
    }
    if(links.next!==''&&own(tasks,links.next)){
      const child=tasks[links.next];
      if(!record(child)||!members.has(links.next)||child.recurringParentId!==key)return null;
    }
    if(rule?.occurrenceDate){
      const parentSeries=links.parent&&own(tasks,links.parent)?taskSeriesId(tasks[links.parent],links.parent):'';
      const occurrenceSeries=rule.seriesId||series||parentSeries;
      if(occurrenceSeries){
        const occurrenceKey=occurrenceSeries+'|'+rule.occurrenceDate;
        if(occurrences.has(occurrenceKey))return null;
        occurrences.add(occurrenceKey);
      }
    }
  }
  // Existing live links must be reciprocal and acyclic. Missing links are
  // retained: "this one" and "following" deletion intentionally leave gaps.
  for(const start of ordered){
    const seen=new Set([start]);let current=start;
    for(let step=0;step<=ordered.length;step++){
      const parent=taskLinks(tasks[current]).parent;
      if(!parent||!own(tasks,parent))break;
      if(seen.has(parent))return null;
      seen.add(parent);current=parent;
      if(step===ordered.length)return null;
    }
  }
  return {status:'ready',recurring:true,members:ordered,seriesIds:[...seriesIds].sort()};
}
export function isReviewableTaskStatusRecord(task,id,tasks){
  return inspectTaskStatusSeries(task,id,tasks)?.status==='ready';
}
export function isRecurringTaskStatusRecord(task,id,tasks){
  const result=inspectTaskStatusSeries(task,id,tasks);
  return result?.status==='ready'&&result.recurring;
}
export function projectStagedTaskRecurrencePolicy(task,id,tasks){
  const result=inspectTaskStatusSeries(task,id,tasks);
  return result?.status==='ready'?(result.recurring?'recurring':'ordinary'):null;
}
