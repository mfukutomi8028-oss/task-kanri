// Offline initial-cutover schedule backlinks, derived from a complete room
// export during a write freeze. Never connect to Firebase or alter source data.
import {isDeepStrictEqual} from 'node:util';
const own=(o,k)=>Object.hasOwn(o,k);
const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&[Object.prototype,null].includes(Object.getPrototypeOf(v));
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v)&&!['__proto__','constructor','prototype'].includes(v);
const collections=['tasks','schedules'];
const initialPaths=['taskRefsV1','taskDeletionV1'];
const invalid=()=>({status:'INVALID_INPUT',counts:{linkedSchedules:0,referencedTasks:0},issues:{}});

export function planInitialScheduleTaskRefs(room){
 if(!record(room)||!record(room.meta)||!Array.isArray(room.meta.users)||collections.some(k=>own(room,k)&&(!record(room[k])||Object.keys(room[k]).length>20000)))return invalid();
 const tasks=room.tasks??{},schedules=room.schedules??{},issues={},groups=new Map();
 const add=k=>{issues[k]=(issues[k]??0)+1;};
 for(const k of initialPaths)if(own(room,k))add('initializedTaskPaths');
 for(const [key,row] of Object.entries(tasks))if(!record(row)||!id(key)||row.id!==key)add('invalidTaskId');
 let linkedSchedules=0;
 for(const [key,row] of Object.entries(schedules)){
  if(!record(row)||!id(key)||row.id!==key){add('invalidScheduleId');continue;}
  if(!own(row,'relatedTaskId')||(row.relatedTaskId!==''&&!id(row.relatedTaskId))){add('invalidScheduleLink');continue;}
  const target=row.relatedTaskId;
  if(target==='')continue;
  if(!own(tasks,target)||!record(tasks[target])||tasks[target].id!==target){add('danglingScheduleLink');continue;}
  if(!groups.has(target))groups.set(target,[]);
  groups.get(target).push(key);linkedSchedules++;
 }
 const counts={linkedSchedules,referencedTasks:groups.size};
 if(Object.keys(issues).length)return {status:'REVIEW',counts,issues};
 const taskRefsV1=Object.fromEntries([...groups].sort(([a],[b])=>a.localeCompare(b)).map(([task,ids])=>[task,{schedules:Object.fromEntries(ids.sort().map(key=>[key,true]))}]));
 return {status:'CLEAR',counts,issues,taskRefsV1};
}

// A staged room must retain the source records exactly and contain only the
// derived backlinks. Empty RTDB collections are absent, not empty objects.
// Return aggregate diagnostics only; callers never log the derived IDs.
export function verifyScheduleTaskRefsStage(before,staged){
 const plan=planInitialScheduleTaskRefs(before);
 if(plan.status!=='CLEAR')return {status:plan.status,counts:plan.counts,issues:plan.issues};
 if(!record(staged)||!record(staged.meta))return invalid();
 const issues={};
 if(!isDeepStrictEqual(before.tasks,staged.tasks))issues.taskContentChanged=1;
 if(!isDeepStrictEqual(before.schedules,staged.schedules))issues.scheduleContentChanged=1;
 if(plan.counts.linkedSchedules?(!own(staged,'taskRefsV1')||!isDeepStrictEqual(plan.taskRefsV1,staged.taskRefsV1)):own(staged,'taskRefsV1'))issues.indexMismatch=1;
 if(own(staged,'taskDeletionV1'))issues.initializedTaskPaths=1;
 return {status:Object.keys(issues).length?'DIFFERENT':'MATCH',counts:plan.counts,issues};
}
