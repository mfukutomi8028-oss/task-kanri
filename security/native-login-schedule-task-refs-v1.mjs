// Offline initial-cutover reverse references, derived from a complete room
// export during a write freeze. Never connect to Firebase or alter source data.
import {isDeepStrictEqual} from 'node:util';
import {planTaskReferenceIndex} from '../task-reference-index-v1.mjs';
const own=(o,k)=>Object.hasOwn(o,k);
const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&[Object.prototype,null].includes(Object.getPrototypeOf(v));
const invalid=()=>({status:'INVALID_INPUT',counts:{linkedSchedules:0,linkedTaskReferences:0,referencedTasks:0},issues:{}});

export function planInitialScheduleTaskRefs(room){
 if(!record(room)||!record(room.meta)||!Array.isArray(room.meta.users)
   ||['tasks','schedules'].some(k=>own(room,k)&&(!record(room[k])||Object.keys(room[k]).length>20000)))return invalid();
 if(['taskRefsV1','taskRefsV1Meta','taskDeletionV1'].some(key=>own(room,key)))
  return {status:'REVIEW',counts:{linkedSchedules:0,linkedTaskReferences:0,referencedTasks:0},issues:{initializedTaskPaths:1}};
 const result=planTaskReferenceIndex({tasks:room.tasks??{},schedules:room.schedules??{}});
 if(!result.ok)return {status:'REVIEW',counts:result.counts??{linkedSchedules:0,linkedTaskReferences:0,referencedTasks:0},issues:result.issues??{invalidTaskReferences:1}};
 const taskRefsV1Meta={
  version:1,complete:true,
  initialTaskCount:Object.keys(room.tasks??{}).length,
  initialScheduleCount:Object.keys(room.schedules??{}).length,
  initialLinkedSchedules:result.counts.linkedSchedules,
  initialLinkedTaskReferences:result.counts.linkedTaskReferences
 };
 return {status:'CLEAR',counts:result.counts,issues:{},taskRefsV1:result.taskRefsV1,taskRefsV1Meta};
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
 const hasReferences=plan.counts.linkedSchedules>0||plan.counts.linkedTaskReferences>0;
 if(hasReferences?(!own(staged,'taskRefsV1')||!isDeepStrictEqual(plan.taskRefsV1,staged.taskRefsV1)):own(staged,'taskRefsV1'))issues.indexMismatch=1;
 if(!isDeepStrictEqual(plan.taskRefsV1Meta,staged.taskRefsV1Meta))issues.indexMetaMismatch=1;
 if(own(staged,'taskDeletionV1'))issues.initializedTaskPaths=1;
 return {status:Object.keys(issues).length?'DIFFERENT':'MATCH',counts:plan.counts,issues};
}
