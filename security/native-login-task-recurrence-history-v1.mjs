// Offline migration preparation: existing records cannot prove the absence of
// previously deleted successors. Protect every pre-cutover task and keep the
// activation gate closed until trusted history maintenance is implemented.
import {isDeepStrictEqual} from 'node:util';
import {sourceSeries} from '../task-reference-index-v1.mjs';
import {planInitialScheduleTaskRefs} from './native-login-schedule-task-refs-v1.mjs';
const own=(o,k)=>Object.hasOwn(o,k);
const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&[Object.prototype,null].includes(Object.getPrototypeOf(v));
const path='taskRecurrenceHistoryV1';
const report=(status,counts={initialTasks:0,protectedTasks:0},issues={})=>({status,counts,issues,activationReady:false});

export function planInitialTaskRecurrenceHistory(room){
 if(!record(room))return report('INVALID_INPUT');
 if(own(room,path))return report('REVIEW',undefined,{initializedHistory:1});
 const refs=planInitialScheduleTaskRefs(room);
 if(refs.status!=='CLEAR')return report(refs.status,undefined,refs.issues);
 const ids=Object.keys(room.tasks??{}).sort();
 const reservedNativeTaskIds=ids.filter(id=>id.startsWith('native-task-v1-')||id.startsWith('rec-native-task-v1-')).length;
 if(reservedNativeTaskIds)return report('REVIEW',undefined,{reservedNativeTaskIds});
 const counts={initialTasks:ids.length,protectedTasks:ids.length};
 // Protect both endpoints of hard duplicate links and pre-cutover
 // recurrence links that cannot establish one canonical series. The current
 // Rules fence later merges by their own forward/reverse rows and admit only
 // validated new recurrence links.
 const partialDeleteProtected=new Set();
 for(const [target,group] of Object.entries(refs.taskRefsV1)){
  for(const source of Object.keys(group.duplicates??{})){partialDeleteProtected.add(target);partialDeleteProtected.add(source);}
  for(const [source,fields] of Object.entries(group.tasks??{})){
   const src=sourceSeries(room.tasks[source],source),dst=refs.taskDeletionV1[target]?.recurrenceSeriesId??sourceSeries(room.tasks[target],target);
   if(!src||src!==dst||(fields.recurrenceSeriesId===true&&target!==src)){
    partialDeleteProtected.add(target);partialDeleteProtected.add(source);
   }
  }
 }
 const taskRecurrenceHistoryV1={version:1,complete:false,partialDeleteGuardComplete:true};
 if(partialDeleteProtected.size)taskRecurrenceHistoryV1.partialDeleteProtected=Object.fromEntries([...partialDeleteProtected].sort().map(id=>[id,true]));
 // Do not emit an empty RTDB map: it would disappear when staged.
 if(ids.length)taskRecurrenceHistoryV1.protected=Object.fromEntries(ids.map(id=>[id,true]));
 return {...report('CLEAR',counts),taskRecurrenceHistoryV1};
}

// Only aggregate diagnostics leave this verifier. The protected IDs are
// materialized exclusively by the offline preparation output.
export function verifyTaskRecurrenceHistoryStage(before,staged){
 const plan=planInitialTaskRecurrenceHistory(before);
 if(plan.status!=='CLEAR')return report(plan.status,plan.counts,plan.issues);
 if(!record(staged)||!record(staged.meta))return report('INVALID_INPUT',plan.counts);
 const issues={};
 if(!isDeepStrictEqual(before.tasks,staged.tasks))issues.taskContentChanged=1;
 if(!isDeepStrictEqual(before.schedules,staged.schedules))issues.scheduleContentChanged=1;
 if(!own(staged,path)||!isDeepStrictEqual(plan.taskRecurrenceHistoryV1,staged[path]))issues.historyMismatch=1;
 return report(Object.keys(issues).length?'DIFFERENT':'MATCH',plan.counts,issues);
}
