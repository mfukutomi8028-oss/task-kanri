// Offline initial-cutover reverse references, derived from a complete room
// export during a write freeze. Never connect to Firebase or alter source data.
import {isDeepStrictEqual} from 'node:util';
import {planHistoricalTaskReferenceIndex,sourceSeries} from '../task-reference-index-v1.mjs';
const own=(o,k)=>Object.hasOwn(o,k);
const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&[Object.prototype,null].includes(Object.getPrototypeOf(v));
const noCounts={linkedSchedules:0,linkedTaskReferences:0,referencedTasks:0};
const invalid=()=>({status:'INVALID_INPUT',counts:{...noCounts},issues:{}});
const taskId=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v)&&!['__proto__','constructor','prototype'].includes(v);

// The board before formal login deleted a task without clearing the
// recurrence links of its neighbours. Formal login accepts such a link only
// with a receipt for the deleted ID, so the migration records one. It states
// what the links prove (the ID existed in this series) and marks who and when
// as unknown. 'pre-cutover' is not a Firebase UID. A target claimed by two
// series, or by a source without a series, gets no receipt and stays a finding.
export function legacyDeletionReceipts(room){
 const tasks=room.tasks??{},series=new Map();
 for(const [source,row] of Object.entries(tasks)){
  if(!record(row))continue;
  const origin=sourceSeries(row,source);
  for(const target of new Set([row.nextRecurringTaskId,row.recurringParentId,record(row.recurrenceRule)?row.recurrenceRule.seriesId:''])){
   if(!taskId(target)||own(tasks,target))continue;
   series.set(target,origin&&(!series.has(target)||series.get(target)===origin)?origin:'');
  }
 }
 return Object.fromEntries([...series].filter(([,origin])=>origin).sort(([a],[b])=>a.localeCompare(b)).map(([target,origin])=>{
  const revision=record(room.taskStarts)&&record(room.taskStarts[target])?room.taskStarts[target].revision:0;
  return [target,{actorUid:'pre-cutover',deletedBy:'移行前',deletedAt:1,taskRevision:1,startRevision:Number.isSafeInteger(revision)&&revision>0?revision:0,knowledgeId:'',knowledgeRevision:0,recurrenceSeriesId:origin}];
 }));
}

export function planInitialScheduleTaskRefs(room){
 if(!record(room)||!record(room.meta)||!Array.isArray(room.meta.users)
   ||['tasks','schedules'].some(k=>own(room,k)&&(!record(room[k])||Object.keys(room[k]).length>20000)))return invalid();
 if(['taskRefsV1','taskRefsV1Meta','taskDeletionV1'].some(key=>own(room,key)))
  return {status:'REVIEW',counts:{...noCounts},issues:{initializedTaskPaths:1}};
 const taskDeletionV1=legacyDeletionReceipts(room);
 const result=planHistoricalTaskReferenceIndex({tasks:room.tasks??{},schedules:room.schedules??{},taskDeletionV1});
 if(!result.ok)return {status:'REVIEW',counts:result.counts??{...noCounts},issues:result.issues??{invalidTaskReferences:1}};
 const taskRefsV1Meta={
  version:1,complete:true,
  initialTaskCount:Object.keys(room.tasks??{}).length,
  initialScheduleCount:Object.keys(room.schedules??{}).length,
  initialLinkedSchedules:result.counts.linkedSchedules,
  initialLinkedTaskReferences:result.counts.linkedTaskReferences
 };
 const counts={...result.counts,deletedTaskReceipts:Object.keys(taskDeletionV1).length};
 return {status:'CLEAR',counts,issues:{},taskRefsV1:result.taskRefsV1,taskRefsV1Meta,taskDeletionV1};
}

// A staged room must retain source records exactly and contain only the
// derived backlinks and immutable completeness marker. Empty RTDB collections
// are absent, not empty objects. Reports never disclose business identifiers.
export function verifyScheduleTaskRefsStage(before,staged){
 const plan=planInitialScheduleTaskRefs(before);
 if(plan.status!=='CLEAR')return {status:plan.status,counts:plan.counts,issues:plan.issues};
 if(!record(staged)||!record(staged.meta))return invalid();
 const issues={};
 if(!isDeepStrictEqual(before.tasks,staged.tasks))issues.taskContentChanged=1;
 if(!isDeepStrictEqual(before.schedules,staged.schedules))issues.scheduleContentChanged=1;
 for(const [field,code] of [['taskRefsV1','indexMismatch'],['taskDeletionV1','deletionReceiptMismatch']])
  if(Object.keys(plan[field]).length?!isDeepStrictEqual(plan[field],staged[field]):own(staged,field))issues[code]=1;
 if(!isDeepStrictEqual(plan.taskRefsV1Meta,staged.taskRefsV1Meta))issues.indexMetaMismatch=1;
 return {status:Object.keys(issues).length?'DIFFERENT':'MATCH',counts:plan.counts,issues};
}
