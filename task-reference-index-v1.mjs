// Browser-safe canonical relationship index validator shared by migration and
// the task deletion planner. It derives only IDs and relationship kinds.
const own=(o,k)=>Object.hasOwn(o,k);
const map=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const safeId=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v)&&!['__proto__','constructor','prototype'].includes(v);
const sortedObject=entries=>Object.fromEntries(entries.sort(([a],[b])=>a.localeCompare(b)));
const stable=value=>value&&typeof value==='object'&&!Array.isArray(value)?'{'+Object.keys(value).sort().map(key=>JSON.stringify(key)+':'+stable(value[key])).join(',')+'}':Array.isArray(value)?'['+value.map(stable).join(',')+']':JSON.stringify(value);

export function planTaskReferenceIndex({tasks={},schedules={}}={}){
 if(!map(tasks)||!map(schedules)||Object.keys(tasks).length>20000||Object.keys(schedules).length>20000)return {ok:false,reason:'invalid-collections'};
 const issues={},groups=new Map();let linkedSchedules=0,linkedTaskReferences=0;
 const issue=key=>{issues[key]=(issues[key]??0)+1;};
 const group=target=>{if(!groups.has(target))groups.set(target,{schedules:{},tasks:{}});return groups.get(target);};
 const addTask=(source,target,field,allowSelf=false)=>{
  if(!safeId(target)||(!allowSelf&&target===source)){issue('invalid-task-link');return;}
  if(!own(tasks,target)||!map(tasks[target])||tasks[target].id!==target){issue('dangling-task-link');return;}
  (group(target).tasks[source]??={})[field]=true;linkedTaskReferences++;
 };
 for(const [key,row] of Object.entries(tasks))if(!safeId(key)||!map(row)||row.id!==key)issue('invalid-task-record');
 for(const [key,row] of Object.entries(tasks)){
  if(!safeId(key)||!map(row)||row.id!==key)continue;
  for(const field of ['nextRecurringTaskId','recurringParentId','duplicateOf']){
   const target=own(row,field)?row[field]:'';
   if(target==='')continue;
   addTask(key,target,field);
  }
  let series='';
  if(own(row,'recurrenceRule')){
   if(!map(row.recurrenceRule)){issue('invalid-recurrence-rule');continue;}
   series=own(row.recurrenceRule,'seriesId')?row.recurrenceRule.seriesId:'';
   if(series!==''&&!safeId(series)){issue('invalid-series-link');continue;}
  }
  if(series===''&&own(row,'recurrence')&&row.recurrence!=='none'){
   if(typeof row.recurrence!=='string'){issue('invalid-recurrence-rule');continue;}
   if(row.recurrence)series=key;
  }
  if(series!=='')addTask(key,series,'recurrenceSeriesId',true);
 }
 for(const [key,row] of Object.entries(schedules)){
  if(!safeId(key)||!map(row)||row.id!==key){issue('invalid-schedule-record');continue;}
  if(!own(row,'relatedTaskId')||typeof row.relatedTaskId!=='string'){issue('invalid-schedule-link');continue;}
  const target=row.relatedTaskId;if(target==='')continue;
  if(!safeId(target)||!own(tasks,target)||!map(tasks[target])||tasks[target].id!==target){issue('dangling-schedule-link');continue;}
  group(target).schedules[key]=true;linkedSchedules++;
 }
 const counts={linkedSchedules,linkedTaskReferences,referencedTasks:groups.size};
 if(Object.keys(issues).length)return {ok:false,reason:'invalid-task-reference-index',counts,issues};
 const taskRefsV1=sortedObject([...groups].map(([target,refs])=>{
  const value={};const scheduleEntries=Object.entries(refs.schedules);const taskEntries=Object.entries(refs.tasks);
  if(scheduleEntries.length)value.schedules=sortedObject(scheduleEntries);
  if(taskEntries.length)value.tasks=sortedObject(taskEntries.map(([source,fields])=>[source,sortedObject(Object.entries(fields))]));
  return [target,value];
 }));
 return {ok:true,counts,taskRefsV1};
}

export function verifyTaskReferenceIndex({tasks={},schedules={},taskRefsV1}={}){
 const plan=planTaskReferenceIndex({tasks,schedules});if(!plan.ok)return plan;
 const actual=taskRefsV1??{};
 if(!map(actual)||stable(actual)!==stable(plan.taskRefsV1))return {ok:false,reason:'task-reference-index-mismatch',counts:plan.counts};
 return {ok:true,counts:plan.counts,taskRefsV1:plan.taskRefsV1};
}
