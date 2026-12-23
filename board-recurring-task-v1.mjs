// Scoped planner/writer for completing a recurring task and creating its successor.
// The existing recurrence engine chooses the next date and builds the two records.
// Rules must independently authorize every leaf, revision and relationship.
import {verifyHistoricalTaskReferenceIndex} from './task-reference-index-v1.mjs';
import {scopedWorkflowMutationTargets} from './board-workflow-scope-v1.mjs';

const own=(o,k)=>Object.hasOwn(o,k);
const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const reserved=new Set(['__proto__','constructor','prototype']);
const safeId=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v)&&!reserved.has(v);
const safeRoom=v=>typeof v==='string'&&v.length>0&&v.length<=60&&!/[.#$/\[\]\x00-\x1f\x7f]/.test(v)&&!reserved.has(v);
const safeName=v=>typeof v==='string'&&v.length>0&&v.length<=12&&v===v.normalize('NFKC')&&!/\s/u.test(v);
const integer=v=>Number.isSafeInteger(v)&&v>=0;
const positive=v=>integer(v)&&v>0;
const date=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00.000Z'))&&new Date(v+'T00:00:00.000Z').toISOString().slice(0,10)===v;
const COMPLETE='\u5b8c\u4e86';
const modes=new Set(['dates','daily','weekdays','weekly','monthlyDay','monthlyNth','monthEnd','lastWeekday','yearly']);
const empty=v=>v===undefined||v==='';
const relation=(row,key)=>row[key]??'';
const stable=v=>Array.isArray(v)?'['+v.map(stable).join(',')+']':record(v)?'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+stable(v[k])).join(',')+'}':JSON.stringify(v);
const fail=error=>({ok:false,error});

// Native root IDs have a reserved namespace, distinct from legacy push IDs.
export const isFormalNativeRootId=id=>typeof id==='string'&&/^native-task-v1-[0-9a-f]{32}$/.test(id);
const rootProofPath=(prefix,id)=>prefix+'taskRecurrenceHistoryV1/nativeRoots/'+id;

// Candidate creation patch. The server proves this ID did not previously
// exist and issues the immutable lifecycle marker in the same atomic write.
export function planFormalNativeRootCreation({scope,roomId,task}={}){
 if(scope?.status!=='bound'||scope.roomId!==roomId||!safeRoom(roomId)||!safeId(scope.uid)||!safeName(scope.displayName)||!['editor','admin'].includes(scope.role))return fail('permission-denied');
 if(!record(task)||!isFormalNativeRootId(task.id)||task.revision!==1||task.createdBy!==scope.displayName||task.updatedBy!==scope.displayName||!positive(task.createdAt)||!positive(task.updatedAt)||task.updatedAt<task.createdAt||typeof task.status!=='string'||!task.status||!['recurringParentId','nextRecurringTaskId','operationId','duplicateOf'].every(k=>empty(task[k])))return fail('invalid-input');
 const rule=task.recurrenceRule,active=modes.has(task.recurrence);
 if(!record(rule)||rule.generatedCount!==0||(!active&&task.recurrence!=='none')||(active?(rule.seriesId!==''&&rule.seriesId!==task.id):rule.seriesId!==''))return fail('invalid-input');
 const prefix='rooms/'+roomId+'/',id=task.id;
 const patch={[prefix+'tasks/'+id]:structuredClone(task),[rootProofPath(prefix,id)]:'unused'};
 if(active)patch[prefix+'taskRefsV1/'+id+'/tasks/'+id+'/recurrenceSeriesId']=true;
 return {ok:true,patch};
}

// Only task-root creators use this namespace; comments, schedules and issued
// messaging IDs keep their existing identity contracts.
export function createFormalNativeRootId(randomUUID=()=>globalThis.crypto.randomUUID()){
 let value;
 try{value=randomUUID();}catch{throw Error('write-not-available');}
 if(typeof value!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value))throw Error('write-not-available');
 return 'native-task-v1-'+value.replace(/-/g,'');
}

// Canonical atomic root-creation patch, shared by the existing task, start
// date and ToDo-promotion writers. Legacy externally issued IDs stay valid.
export function planFormalTaskCreation({scope,roomId,task}={}){
 if(isFormalNativeRootId(task?.id))return planFormalNativeRootCreation({scope,roomId,task});
 if(scope?.status!=='bound'||scope.roomId!==roomId||!safeRoom(roomId)||!safeId(scope.uid)||!safeName(scope.displayName)||!['editor','admin'].includes(scope.role))return fail('permission-denied');
 if(!record(task)||!safeId(task.id)||task.id.startsWith('native-task-v1-')||task.id.startsWith('rec-native-task-v1-')||task.revision!==1||task.createdBy!==scope.displayName||task.updatedBy!==scope.displayName||!['recurringParentId','nextRecurringTaskId','operationId','duplicateOf'].every(k=>empty(task[k])))return fail('invalid-input');
 const recurrence=task.recurrence??'none',series=task.recurrenceRule?.seriesId??'';
 if((recurrence==='none'&&series!=='')||(recurrence!=='none'&&(!modes.has(recurrence)||(series!==''&&series!==task.id))))return fail('invalid-input');
 const prefix='rooms/'+roomId+'/',id=task.id,patch={[prefix+'tasks/'+id]:structuredClone(task)};
 if(recurrence!=='none')patch[prefix+'taskRefsV1/'+id+'/tasks/'+id+'/recurrenceSeriesId']=true;
 return {ok:true,patch};
}

export function planFormalRecurringCompletion({scope,roomId,currentParent,completedParent,child,startChange}={}){
 if(scope?.status!=='bound'||scope.roomId!==roomId||!safeRoom(roomId)||!safeId(scope.uid)||!safeName(scope.displayName)||!['editor','admin'].includes(scope.role))return fail('permission-denied');
 const p=currentParent,n=completedParent,c=child;
 if(![p,n,c].every(record)||!safeId(p.id)||n.id!==p.id||!safeId(c.id)||c.id===p.id||!positive(p.revision)||p.revision===Number.MAX_SAFE_INTEGER||n.revision!==p.revision+1||c.revision!==1)return fail('revision-or-relation-mismatch');
 if(p.status===COMPLETE||n.status!==COMPLETE||typeof c.status!=='string'||!c.status||c.status===COMPLETE||!empty(p.nextRecurringTaskId)||n.nextRecurringTaskId!==c.id||!empty(c.nextRecurringTaskId))return fail('revision-or-relation-mismatch');
 if(n.updatedBy!==scope.displayName||c.updatedBy!==scope.displayName||c.createdBy!==scope.displayName||!positive(n.updatedAt)||!positive(n.completedAt)||!positive(c.createdAt)||c.updatedAt!==c.createdAt||c.completedAt!==0)return fail('invalid-input');
 if(['createdBy','createdAt'].some(k=>own(p,k)&&n[k]!==p[k])||['knowledgeId','recurringParentId','operationId','duplicateOf'].some(k=>typeof relation(p,k)!=='string'||relation(p,k)!==relation(n,k))||!empty(p.duplicateOf)||!empty(c.duplicateOf)||!empty(c.knowledgeId)||c.recurringParentId!==p.id||c.operationId!==c.id)return fail('revision-or-relation-mismatch');
 const pr=p.recurrenceRule,nr=n.recurrenceRule,cr=c.recurrenceRule;
 if(!modes.has(p.recurrence)||n.recurrence!==p.recurrence||c.recurrence!==p.recurrence||![pr,nr,cr].every(record))return fail('invalid-input');
 const series=pr.seriesId||p.id;
 if(!safeId(series)||!(empty(pr.seriesId)||safeId(pr.seriesId))||(nr.seriesId||p.id)!==series||cr.seriesId!==series||c.id!=='rec-'+series+'-'+cr.occurrenceDate)return fail('revision-or-relation-mismatch');
 // Keep the existing parent's explicit/implicit identity unchanged on disk.
 // Every new successor carries the stable explicit series ID.
 const previous=pr.generatedCount??0,generated=previous+1;
 if(!integer(previous)||!positive(generated)||nr.generatedCount!==generated||cr.generatedCount!==generated||!date(cr.occurrenceDate)||!date(nr.anchorDate)||cr.occurrenceDate<nr.anchorDate||(!empty(pr.occurrenceDate)&&(!date(pr.occurrenceDate)||cr.occurrenceDate<=pr.occurrenceDate)))return fail('invalid-input');
 if((nr.occurrenceDate??'')!==(pr.occurrenceDate??''))return fail('revision-or-relation-mismatch');
 const {occurrenceDate:nextDate,...childRule}=cr;
 const {occurrenceDate:parentDate,...parentRule}=nr;
 if(stable(childRule)!==stable({...parentRule,seriesId:series}))return fail('invalid-input');
 if(nr.endMode==='count'){
  if(!positive(nr.count)||nr.count>200||generated>nr.count)return fail('series-ended');
 }else if(nr.endMode==='date'){
  if(!date(nr.endDate)||nextDate>nr.endDate)return fail('series-ended');
 }else if(nr.endMode==='dates'){
  if(p.recurrence!=='dates'||!Array.isArray(nr.selectedDates)||!nr.selectedDates.includes(nextDate))return fail('series-ended');
 }else if(nr.endMode!=='unlimited')return fail('invalid-input');
 const parent=structuredClone(n),successor=structuredClone(c);
 parent.recurrenceRule.seriesId=pr.seriesId??'';
 const prefix='rooms/'+roomId+'/',edge=(target,source,kind)=>prefix+'taskRefsV1/'+target+'/tasks/'+source+'/'+kind;
 const patch={
  [prefix+'tasks/'+p.id]:parent,
  [prefix+'tasks/'+c.id]:successor,
  [edge(c.id,p.id,'nextRecurringTaskId')]:true,
  [edge(p.id,c.id,'recurringParentId')]:true,
  [edge(series,c.id,'recurrenceSeriesId')]:true
 };
 // Once generated, a native root's proof cannot return to unused. Descendant
 // writes never touch it; deletion authority must preserve it permanently.
 if(isFormalNativeRootId(p.id)){
  if(!empty(p.recurringParentId)||series!==p.id)return fail('revision-or-relation-mismatch');
  if(previous===0)patch[rootProofPath(prefix,p.id)]='generated';
 }
 // A form may also change the parent's start date. Capture its independent
 // revision from the existing start-date owner; never write an inferred date.
 if(startChange!==undefined){
  if(!record(startChange))return fail('invalid-input');
  const {currentStart,expectedRevision,date:nextStart,now}=startChange;
  if(!integer(expectedRevision)||expectedRevision===Number.MAX_SAFE_INTEGER||!positive(now)||
   (currentStart===null?expectedRevision!==0:!record(currentStart)||!positive(currentStart.revision)||currentStart.revision!==expectedRevision))return fail('revision-or-relation-mismatch');
  const previousStart=currentStart===null?(p.recurringParentId?(pr.occurrenceDate??''):''):currentStart.date;
  const due=n.dueDate??'';
  if(![previousStart,nextStart,due].every(value=>value===''||date(value))||(nextStart&&due&&nextStart>due))return fail('invalid-input');
  if(nextStart!==previousStart)patch[prefix+'taskStarts/'+p.id]={date:nextStart,revision:expectedRevision+1,updatedAt:now,updatedBy:scope.displayName};
 }
 return {ok:true,createdId:c.id,patch};
}

// The caller supplies the existing operation lock and current subscribed base.
// No extra listener, read, retry or optimistic replacement of newer snapshots.
export async function commitFormalRecurringCompletion({db,available,firebaseModules,...intent}={}){
 if(!db||typeof available!=='function'||!available())throw Error('write-not-available');
 const result=planFormalRecurringCompletion(intent);
 if(!result.ok)throw Error(result.error);
 const {ref,update}=firebaseModules??{};
 if(typeof ref!=='function'||typeof update!=='function'||!available())throw Error('write-not-available');
 await update(ref(db),result.patch);
 if(!available())throw Error('write-not-available');
 return {committed:true,createdId:result.createdId,affectedPaths:Object.keys(result.patch),mutationKind:'recurring-completion'};
}

// Mode change before any successor generation. The server independently
// requires the immutable native-root proof; a client projection cannot grant it.
export function planFormalRecurringRootEdit({scope,roomId,root,id,expectedRevision,recurrence,recurrenceRule,now,nextTask,startChange}={}){
 if(scope?.status!=='bound'||scope.roomId!==roomId||!safeRoom(roomId)||!safeId(scope.uid)||!safeName(scope.displayName)||!['editor','admin'].includes(scope.role))return fail('permission-denied');
 if(!safeId(id)||!positive(expectedRevision)||expectedRevision===Number.MAX_SAFE_INTEGER||!positive(now))return fail('invalid-input');
 const collections=['tasks','schedules','taskRefsV1','taskRefsV1Meta','workflowSharedV1','taskDeletionV1'];
 if(!record(root)||!collections.every(k=>own(root,k)&&(root[k]===null||record(root[k]))))return fail('incomplete-or-invalid-shared-projection');
 const meta=root.taskRefsV1Meta;
 if(meta?.version!==1||meta.complete!==true||!['initialTaskCount','initialScheduleCount','initialLinkedSchedules','initialLinkedTaskReferences'].every(k=>integer(meta[k])))return fail('task-reference-index-incomplete');
 const tasks=root.tasks??{},schedules=root.schedules??{},refs=root.taskRefsV1??{},receipts=root.taskDeletionV1??{};
 if(!verifyHistoricalTaskReferenceIndex({tasks,schedules,taskRefsV1:refs,taskDeletionV1:receipts}).ok)return fail('task-reference-index-incomplete');
 const workflowTargets=scopedWorkflowMutationTargets(root.workflowSharedV1,root.workflowRelationGuardV1,tasks);
 if(workflowTargets===null||workflowTargets.has(id))return fail('workflow-protected');
 if(Object.keys(receipts).length>20000||!Object.entries(receipts).every(([key,value])=>safeId(key)&&record(value)))return fail('incomplete-or-invalid-shared-projection');
 const childPrefix='rec-'+id+'-';
 if(own(receipts,id)||own(refs[id]??{},'duplicates'))return fail('series-protected');
 const current=own(tasks,id)?tasks[id]:null;
 if(!record(current)||current.id!==id||current.revision!==expectedRevision)return fail('revision-or-relation-mismatch');
 if(typeof current.status!=='string'||!current.status||current.status===COMPLETE||!['nextRecurringTaskId','duplicateOf'].every(k=>empty(current[k])))return fail('series-protected');
 const previous=current.recurrence??'none',wasActive=modes.has(previous),active=modes.has(recurrence),stableActive=wasActive&&active;
 if((!wasActive&&previous!=='none')||(!active&&recurrence!=='none')||previous===recurrence)return fail('invalid-input');
 const oldRule=current.recurrenceRule??{},oldSeries=oldRule.seriesId??'';
 if((wasActive&&!record(current.recurrenceRule))||!record(oldRule))return fail('series-protected');
 const incoming=refs[id]?.tasks??{};
 const expectedIncoming=wasActive?{[id]:{recurrenceSeriesId:true}}:{};
 if(stableActive){
  // Editing an active pending occurrence changes only future cadence. Keep
  // the original identity, counter and occurrence even for historical roots.
  if(typeof oldRule.seriesId!=='string'||!integer(oldRule.generatedCount)||!(oldRule.occurrenceDate===''||date(oldRule.occurrenceDate)))return fail('series-protected');
  const series=oldSeries||id,descendant=!empty(current.recurringParentId);
  if(!safeId(series)||(descendant
   ?(!safeId(current.recurringParentId)||!safeId(oldSeries)||!date(oldRule.occurrenceDate)||id!=='rec-'+series+'-'+oldRule.occurrenceDate||current.operationId!==id)
   :(!empty(current.operationId)||(oldSeries!==''&&oldSeries!==id))))return fail('series-protected');
  if(refs[series]?.tasks?.[id]?.recurrenceSeriesId!==true||Object.values(incoming).some(kinds=>kinds.recurringParentId))return fail('series-protected');
  if(!descendant&&stable(incoming)!==stable(expectedIncoming))return fail('series-protected');
 }else{
  // Adding or removing recurrence edges still requires positive unused-root
  // authority. The server proves the marker independently of this projection.
  if(Object.keys(receipts).some(key=>key.startsWith(childPrefix)&&date(key.slice(childPrefix.length)))||!['recurringParentId','operationId'].every(k=>empty(current[k])))return fail('series-protected');
  if((own(oldRule,'generatedCount')&&oldRule.generatedCount!==0)||(wasActive?(oldSeries!==''&&oldSeries!==id):oldSeries!==''))return fail('series-protected');
  if(stable(incoming)!==stable(expectedIncoming))return fail('series-protected');
 }
 // Consume the canonical calendar engine's normalized rule, not a second
 // occurrence calculator. Never reset an established counter or date.
 const r=recurrenceRule;
 const fields=['interval','weekdays','nth','weekday','monthDay','anchorDate','occurrenceDate','seriesId','endMode','count','endDate','generatedCount','selectedDates'];
 const weekday=v=>integer(v)&&v<=6;
 if(!record(r)||Object.keys(r).length!==fields.length||!fields.every(k=>own(r,k))||r.generatedCount!==(stableActive?oldRule.generatedCount:0)||!positive(r.interval)||r.interval>36||!positive(r.count)||r.count>200||!positive(r.monthDay)||r.monthDay>31||!weekday(r.weekday)||!['1','2','3','4','5','last'].includes(r.nth)||!Array.isArray(r.weekdays)||r.weekdays.length<1||r.weekdays.length>7||!r.weekdays.every(weekday)||new Set(r.weekdays).size!==r.weekdays.length||!Array.isArray(r.selectedDates)||r.selectedDates.length>200||!r.selectedDates.every(date)||new Set(r.selectedDates).size!==r.selectedDates.length||r.occurrenceDate!==(stableActive?oldRule.occurrenceDate:''))return fail('invalid-input');
 if(active){
  if(!date(r.anchorDate)||(r.seriesId!==''&&r.seriesId!==(stableActive?(oldSeries||id):id))||!['count','date','unlimited','dates'].includes(r.endMode)||(r.endDate!==''&&!date(r.endDate))||(r.endMode==='date'&&(!date(r.endDate)||r.endDate<r.anchorDate))||(recurrence==='dates'?(r.endMode!=='dates'||r.selectedDates.length===0):(r.endMode==='dates'||r.selectedDates.length!==0)))return fail('invalid-input');
 }else if(r.seriesId!==''||r.anchorDate!==''||r.endDate!==''||r.endMode!=='count'||r.selectedDates.length!==0)return fail('invalid-input');
 // Ordinary form fields may be edited together, but this route cannot change
 // the status, creation metadata or any other relationship identity.
 if(nextTask!==undefined&&(!record(nextTask)||nextTask.id!==id||nextTask.revision!==expectedRevision+1||nextTask.updatedBy!==scope.displayName||nextTask.status!==current.status||nextTask.recurrence!==recurrence||stable(nextTask.recurrenceRule)!==stable(r)||['createdBy','createdAt'].some(k=>own(current,k)&&nextTask[k]!==current[k])||['knowledgeId','recurringParentId','nextRecurringTaskId','operationId','duplicateOf'].some(k=>typeof relation(nextTask,k)!=='string'||relation(nextTask,k)!==relation(current,k))))return fail('revision-or-relation-mismatch');
 const seriesId=active?(wasActive?oldSeries:id):'';
 const next={...structuredClone(nextTask??current),recurrence,recurrenceRule:{...structuredClone(r),seriesId},revision:expectedRevision+1,updatedAt:now,updatedBy:scope.displayName};
 const prefix='rooms/'+roomId+'/',patch={[prefix+'tasks/'+id]:next};
 if(active!==wasActive)patch[prefix+'taskRefsV1/'+id+'/tasks/'+id+'/recurrenceSeriesId']=active?true:null;
 if(startChange!==undefined){
  if(!record(startChange))return fail('invalid-input');
  const {currentStart,expectedRevision:expectedStart,date:nextStart}=startChange;
  if(!integer(expectedStart)||expectedStart===Number.MAX_SAFE_INTEGER||(currentStart===null?expectedStart!==0:!record(currentStart)||!positive(currentStart.revision)||currentStart.revision!==expectedStart))return fail('revision-or-relation-mismatch');
  const previousStart=currentStart===null?(current.recurringParentId?(oldRule.occurrenceDate??''):''):currentStart.date,due=next.dueDate??'';
  if(![previousStart,nextStart,due].every(value=>value===''||date(value))||(nextStart&&due&&nextStart>due))return fail('invalid-input');
  if(nextStart!==previousStart)patch[prefix+'taskStarts/'+id]={date:nextStart,revision:expectedStart+1,updatedAt:now,updatedBy:scope.displayName};
 }
 return {ok:true,patch};
}

// Reuse the existing subscribed task/schedule snapshots. Read the four
// supporting collections (and the guard if workflow exists) only for an explicit mode change, never on ordinary
// saves or in the background. Rules check the current proof and exact revisions.
export async function commitFormalRecurringRootEdit({db,available,firebaseModules,tasks,schedules,scope,roomId,id,expectedRevision,nextTask,startChange,now}={}){
 if(!db||typeof available!=='function'||!available())throw Error('write-not-available');
 if(scope?.status!=='bound'||scope.roomId!==roomId||!safeRoom(roomId)||!safeId(scope.uid)||!safeName(scope.displayName)||!['editor','admin'].includes(scope.role))throw Error('permission-denied');
 if(!record(tasks)||!record(schedules)||!record(nextTask))throw Error('invalid-input');
 if(!isFormalNativeRootId(id)&&!(modes.has(tasks[id]?.recurrence)&&modes.has(nextTask.recurrence)))throw Error('series-protected');
 const {ref,get,update}=firebaseModules??{};
 if(typeof ref!=='function'||typeof get!=='function'||typeof update!=='function')throw Error('write-not-available');
 const prefix='rooms/'+roomId+'/',root={tasks,schedules};
 const collections=['taskRefsV1','taskRefsV1Meta','workflowSharedV1','taskDeletionV1'];
 const entries=await Promise.all(collections.map(async key=>{
  const snapshot=await get(ref(db,prefix+key));
  if(!snapshot||typeof snapshot.val!=='function')throw Error('network-or-read-failure');
  return [key,snapshot.val()??null];
 }));
 Object.assign(root,Object.fromEntries(entries));
 if(record(root.workflowSharedV1)&&Object.keys(root.workflowSharedV1).length){
  const snapshot=await get(ref(db,prefix+'workflowRelationGuardV1'));
  if(!snapshot||typeof snapshot.val!=='function')throw Error('network-or-read-failure');
  root.workflowRelationGuardV1=snapshot.val()??null;
 }
 if(!available())throw Error('write-not-available');
 const result=planFormalRecurringRootEdit({scope,roomId,root,id,expectedRevision,recurrence:nextTask.recurrence,recurrenceRule:nextTask.recurrenceRule,now,nextTask,startChange});
 if(!result.ok)throw Error(result.error);
 await update(ref(db),result.patch);
 if(!available())throw Error('write-not-available');
 return {committed:true,affectedPaths:Object.keys(result.patch),mutationKind:'recurring-root-edit'};
}
