// Browser-safe canonical relationship index validator shared by migration and
// the task deletion planner. It derives only IDs and relationship kinds.
import {scopedWorkflowMutationTargets} from './board-workflow-scope-v1.mjs';
const own=(o,k)=>Object.hasOwn(o,k);
const map=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const safeId=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v)&&!['__proto__','constructor','prototype'].includes(v);
const sortedObject=entries=>Object.fromEntries(entries.sort(([a],[b])=>a.localeCompare(b)));
const stable=value=>value&&typeof value==='object'&&!Array.isArray(value)?'{'+Object.keys(value).sort().map(key=>JSON.stringify(key)+':'+stable(value[key])).join(',')+'}':Array.isArray(value)?'['+value.map(stable).join(',')+']':JSON.stringify(value);

export function planTaskReferenceIndex(input={}){
 return deriveTaskReferenceIndex(input);
}

// Missing targets are rejected by default, including in migration and current
// formal writers. Only the explicit transition projector can classify them.
function deriveTaskReferenceIndex({tasks={},schedules={}}={},acceptHistorical=null){
 if(!map(tasks)||!map(schedules)||Object.keys(tasks).length>20000||Object.keys(schedules).length>20000)return {ok:false,reason:'invalid-collections'};
 const issues={},groups=new Map();let linkedSchedules=0,linkedTaskReferences=0;
 const issue=key=>{issues[key]=(issues[key]??0)+1;};
 const group=target=>{if(!groups.has(target))groups.set(target,{schedules:{},tasks:{},duplicates:{}});return groups.get(target);};
 const addTask=(source,target,field,allowSelf=false)=>{
  if(!safeId(target)||(!allowSelf&&target===source)){issue('invalid-task-link');return;}
  if(!own(tasks,target)||!map(tasks[target])||tasks[target].id!==target){
   if(!own(tasks,target)&&acceptHistorical?.(target,source,field))return;
   issue('dangling-task-link');return;
  }
  // Keep merge sources outside the recurrence edges. Rules cannot enumerate
  // tasks/{source}/{kind}, but can test this one group by the target ID.
  if(field==='duplicateOf')group(target).duplicates[source]=true;
  else (group(target).tasks[source]??={})[field]=true;
  linkedTaskReferences++;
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
  if(Object.keys(refs.duplicates).length)value.duplicates=sortedObject(Object.entries(refs.duplicates));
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

// A historical target is not an ordinary missing task. Its immutable
// deletion receipt must carry the same canonical recurrence identity.
// This checker verifies coherent snapshots only; it cannot prove admission
// of a new edge. The eventual Rules must prove the transition independently.
function receiptSeries(receipt){
 return map(receipt)&&safeId(receipt.actorUid)&&typeof receipt.deletedBy==='string'&&receipt.deletedBy.length>0
  &&Number.isSafeInteger(receipt.deletedAt)&&receipt.deletedAt>0
  &&Number.isSafeInteger(receipt.taskRevision)&&receipt.taskRevision>0
  &&Number.isSafeInteger(receipt.startRevision)&&receipt.startRevision>=0
  &&(receipt.knowledgeId===''||safeId(receipt.knowledgeId))
  &&Number.isSafeInteger(receipt.knowledgeRevision)&&receipt.knowledgeRevision>=0
  &&safeId(receipt.recurrenceSeriesId)?receipt.recurrenceSeriesId:'';
}
export function sourceSeries(row,id){
 const series=row?.recurrenceRule?.seriesId;
 return safeId(series)?series:((series===undefined||series==='')&&typeof row?.recurrence==='string'&&row.recurrence!==''&&row.recurrence!=='none'?id:'');
}
// Live edges plus the edges whose deleted target left a matching receipt.
// The initial migration and the runtime verifier derive the same index.
export function planHistoricalTaskReferenceIndex({tasks={},schedules={},taskDeletionV1={}}={}){
 if(!map(tasks)||!map(taskDeletionV1)||Object.keys(tasks).some(id=>own(taskDeletionV1,id)))return {ok:false,reason:'invalid-history-baseline'};
 const historicalReferences=[];
 const live=deriveTaskReferenceIndex({tasks,schedules},(target,source,kind)=>{
  if(kind==='duplicateOf'||!own(taskDeletionV1,target))return false;
  const series=receiptSeries(taskDeletionV1[target]);
  if(!series||sourceSeries(tasks[source],source)!==series||(kind==='recurrenceSeriesId'&&target!==series))return false;
  historicalReferences.push({target,source,kind});return true;
 });
 if(!live.ok)return live;
 const combined=structuredClone(live.taskRefsV1);
 for(const {target,source,kind} of historicalReferences){
  const group=combined[target]??={tasks:{}};
  ((group.tasks??={})[source]??={})[kind]=true;
 }
 historicalReferences.sort((a,b)=>a.target.localeCompare(b.target)||a.source.localeCompare(b.source)||a.kind.localeCompare(b.kind));
 return {ok:true,counts:live.counts,taskRefsV1:combined,liveTaskRefsV1:live.taskRefsV1,historicalReferences};
}
export function verifyHistoricalTaskReferenceIndex({tasks={},schedules={},taskRefsV1,taskDeletionV1={}}={}){
 const plan=planHistoricalTaskReferenceIndex({tasks,schedules,taskDeletionV1});if(!plan.ok)return plan;
 if(!map(taskRefsV1??{})||stable(taskRefsV1??{})!==stable(plan.taskRefsV1))return {ok:false,reason:'task-reference-index-mismatch'};
 const {counts:ignored,...verified}=plan;return verified;
}

// Candidate-only transition projection for partial recurring deletion. A
// historical edge is NOT a grant to write a dangling reference. Its source
// must either retain an existing verified edge or be the planned successor
// of the selected deleted occurrence. Current index validation stays strict.
export function projectRecurringDeleteReferences({before,after,deletedIds,selectedId,createdTaskId='',historicalBaseline=false}={}){
 const fail=reason=>({ok:false,reason});
 if(!map(before)||!map(after)||!map(before.tasks)||!map(after.tasks)
  ||!map(before.taskDeletionV1)||!map(before.workflowSharedV1)
  ||!Array.isArray(deletedIds)||!deletedIds.length||!deletedIds.every(safeId)
  ||!safeId(selectedId)||!deletedIds.includes(selectedId)
  ||(createdTaskId!==''&&!safeId(createdTaskId)))return fail('invalid-transition');
 const verified=historicalBaseline===true?verifyHistoricalTaskReferenceIndex(before):verifyTaskReferenceIndex(before);
 if(!verified.ok)return verified;
 const workflowTargets=scopedWorkflowMutationTargets(before.workflowSharedV1,before.workflowRelationGuardV1,before.tasks);
 if(workflowTargets===null||deletedIds.some(id=>workflowTargets.has(id)))return fail('workflow-protected');
 if(stable(before.workflowSharedV1)!==stable(after.workflowSharedV1)||before.workflowRelationGuardV1!==after.workflowRelationGuardV1)return fail('workflow-changed');
 const deleted=new Set(deletedIds);
 if(deleted.size!==deletedIds.length||deletedIds.some(id=>!own(before.tasks,id)||own(after.tasks,id)||own(before.taskDeletionV1,id)))return fail('invalid-deletion-set');
 for(const id of deleted){
  if(before.tasks[id].duplicateOf||own(verified.taskRefsV1[id]??{},'duplicates'))return fail('duplicate-protected');
 }
 for(const [id,row] of Object.entries(before.tasks)){
  if(!deleted.has(id)&&(!own(after.tasks,id)||stable(after.tasks[id])!==stable(row)))return fail('survivor-changed');
 }
 const added=Object.keys(after.tasks).filter(id=>!own(before.tasks,id));
 if(added.length!==(createdTaskId?1:0)||(createdTaskId&&added[0]!==createdTaskId))return fail('unexpected-new-task');
 const parent=before.tasks[selectedId],series=parent.recurrenceRule?.seriesId||selectedId;
 if(createdTaskId){
  const child=after.tasks[createdTaskId],date=child?.recurrenceRule?.occurrenceDate;
  if(deleted.size!==1||parent.nextRecurringTaskId||parent.recurrence==='none'
   ||!safeId(series)||!map(child)||child.id!==createdTaskId||own(before.taskDeletionV1,createdTaskId)
   ||child.revision!==1||child.operationId!==createdTaskId||child.recurringParentId!==selectedId
   ||child.recurrence!==parent.recurrence||child.recurrenceRule?.seriesId!==series
   ||typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||createdTaskId!=='rec-'+series+'-'+date
   ||(parent.recurrenceRule?.occurrenceDate&&date<=parent.recurrenceRule.occurrenceDate)
   ||child.nextRecurringTaskId||child.duplicateOf||child.knowledgeId)return fail('invalid-successor');
 }
 const historicalReferences=[];
 const projected=deriveTaskReferenceIndex(after,(target,source,kind)=>{
  if(kind==='duplicateOf'||(!deleted.has(target)&&!(historicalBaseline===true&&own(before.taskDeletionV1,target))))return false;
  const targetSeries=deleted.has(target)?sourceSeries(before.tasks[target],target):receiptSeries(before.taskDeletionV1[target]);
  if(!targetSeries||sourceSeries(after.tasks[source],source)!==targetSeries||(kind==='recurrenceSeriesId'&&target!==targetSeries))return false;
  const retained=own(before.tasks,source)&&verified.taskRefsV1[target]?.tasks?.[source]?.[kind]===true;
  const successor=source===createdTaskId&&((kind==='recurringParentId'&&target===selectedId)
   ||(kind==='recurrenceSeriesId'&&target===series));
  if(!retained&&!successor)return false;
  historicalReferences.push({target,source,kind});
  return true;
 });
 if(!projected.ok)return projected;
 historicalReferences.sort((a,b)=>a.target.localeCompare(b.target)||a.source.localeCompare(b.source)||a.kind.localeCompare(b.kind));
 return {ok:true,liveTaskRefsV1:projected.taskRefsV1,historicalReferences};
}
