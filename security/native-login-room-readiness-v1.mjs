// Offline preflight of selected shared-record invariants for native login.
// Never changes a snapshot, authenticates, connects to Firebase or grants release.
import {readFileSync,statSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {buildWorkflowDependencyOrder,validReciprocalWorkflowRelations,validWorkflowDuplicates} from '../board-workflow-scope-v1.mjs';
import {sourceSeries} from '../task-reference-index-v1.mjs';
import {legacyDeletionReceipts} from './native-login-schedule-task-refs-v1.mjs';

const collections=['tasks','schedules','knowledge','businessMemos','taskStarts','knowledgeDeletionV1','scheduleDeletionV1','memoDeletionV1'];
const fences=[['knowledgeDeletionV1','knowledge','knowledgeRevision'],['scheduleDeletionV1','schedules','scheduleRevision'],['memoDeletionV1','businessMemos','memoRevision']];
const own=(o,k)=>Object.hasOwn(o,k);
const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&[Object.prototype,null].includes(Object.getPrototypeOf(v));
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v)&&!['__proto__','constructor','prototype'].includes(v);
const int=(v,min=0,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
const str=(v,min,max)=>typeof v==='string'&&v.length>=min&&v.length<=max;
const link=v=>v===''||id(v);
const date=v=>v===''||(typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00.000Z'))&&new Date(v+'T00:00:00.000Z').toISOString().slice(0,10)===v);
const instant=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const textFields=(row,limits)=>Object.entries(limits).every(([k,[min,max]])=>str(row[k],min,max));
const optionalLink=(row,k)=>own(row,k)?row[k]:'';
const get=(rows,k)=>own(rows,k)&&record(rows[k])?rows[k]:null;
const validStamps=r=>str(r.createdBy,1,64)&&str(r.updatedBy,1,64)&&int(r.createdAt)&&int(r.updatedAt);
const fieldSets={
 schedules:['id','title','startAt','endAt','assignee','category','location','memo','relatedTaskId','recurrenceSeriesId','recurrenceDate','createdAt','createdBy','updatedAt','updatedBy','revision','lastChange'],
 knowledge:['id','taskId','title','summary','symptom','action','checkpoint','author','createdAt','revision'],
 businessMemos:['id','title','body','category','pinned','paperColor','createdBy','createdAt','updatedBy','updatedAt','revision','tags','bodyFormat'],
 taskStarts:['date','revision','updatedAt','updatedBy']
};
const result=(status,counts={},issues={})=>({scope:'selected-shared-room-readiness',status,counts,issues,productionReady:false});
const maxBytes=10000000;
function boundedJson(value){
 const stack=[[value,0]],seen=new WeakSet();let nodes=0,bytes=0;
 while(stack.length){
  const [v,depth]=stack.pop();if(++nodes>200000||depth>40)return false;
  if(v===null||typeof v==='boolean')continue;
  if(typeof v==='string'){bytes+=Buffer.byteLength(v,'utf8');if(bytes>maxBytes)return false;continue;}
  if(typeof v==='number'){if(!Number.isFinite(v))return false;continue;}
  if((!record(v)&&!Array.isArray(v))||seen.has(v))return false;seen.add(v);
  const keys=Object.keys(v);if(keys.length>20000||stack.length+keys.length>200000)return false;
  if(Array.isArray(v)&&keys.length!==v.length)return false;
  for(const k of keys){bytes+=Buffer.byteLength(k,'utf8');if(bytes>maxBytes)return false;stack.push([v[k],depth+1]);}
 }
 return true;
}

// The board before formal login deleted a task without clearing its workflow
// rows, and never displayed them again. The formal destination takes only the
// rows of tasks that still exist; the legacy rows stay where they are. Every
// other irregularity is copied unchanged, so that the checks below report it.
export function projectLegacyWorkflow(room){
 const tasks=room.tasks??{},graph=room.workflowV148??{},history=room.workflowV152??{};
 const gone=key=>id(key)&&!own(tasks,key);
 let deletedTaskRows=0;
 const rows=(value,keep)=>record(value)?Object.fromEntries(Object.entries(value).flatMap(([key,row])=>{
  if(gone(key)){deletedTaskRows++;return [];}
  const next=keep(row);
  return next===undefined?[]:[[key,next]];
 })):value;
 const edges=row=>{
  if(!record(row))return row;
  const next=Object.fromEntries(Object.entries(row).filter(([target])=>!gone(target)));
  deletedTaskRows+=Object.keys(row).length-Object.keys(next).length;
  return Object.keys(next).length||!Object.keys(row).length?next:undefined;
 };
 const projected={dependencies:rows(graph.dependencies,edges),relations:rows(graph.relations,edges),archives:rows(history.archives,row=>row),duplicates:rows(history.duplicates,row=>row)};
 const workflow=Object.fromEntries(Object.entries(projected).filter(([,value])=>value!==undefined&&!(record(value)&&!Object.keys(value).length)));
 return {workflow,deletedTaskRows};
}

// Inspect the original graph rather than the UI's normalized projection:
// normalization may hide invalid flags, missing reverse edges or orphan rows.
// A review finding never repairs or deletes a record.
function auditWorkflow(input,tasks,add){
 const sources=[];
 const readMap=(parent,name)=>{
  if(!own(parent,name))return {};
  if(!record(parent[name])){add('invalidWorkflowCollection');return {};}
  return parent[name];
 };
 // After the cutover the legacy rows are a frozen copy and no longer describe
 // the live tasks, so only the shared graph is checked.
 let deletedTaskRows=0;
 if(!own(input.meta??{},'sharedV1')&&(own(input,'workflowV148')||own(input,'workflowV152'))){
  readMap(input,'workflowV148');readMap(input,'workflowV152');
  const legacy=projectLegacyWorkflow({tasks,workflowV148:record(input.workflowV148)?input.workflowV148:{},workflowV152:record(input.workflowV152)?input.workflowV152:{}});
  deletedTaskRows=legacy.deletedTaskRows;
  sources.push(Object.fromEntries(['dependencies','relations','archives','duplicates'].map(name=>[name,readMap(legacy.workflow,name)])));
 }
 const shared=own(input,'workflowSharedV1')?readMap(input,'workflowSharedV1'):{};
 if(own(input,'workflowSharedV1')){
  const families=['dependencies','relations','archives','duplicates'];
  if(Object.keys(shared).some(name=>!families.includes(name)&&!['relationRevision','dependencyRevision'].includes(name)))add('unknownSharedWorkflowCollection');
  sources.push(Object.fromEntries(families.map(name=>[name,readMap(shared,name)])));
 }
 // A restored or staged room must not pair a stale graph with a newer CAS
 // witness. An initial migrated graph has neither marker nor mirror; an
 // empty versioned graph retains only its historical marker outside shared.
 if(own(input,'workflowRelationGuardV1')&&input.workflowRelationGuardV1!==true)add('invalidWorkflowRelationGuard');
 const markerPresent=own(input,'workflowRelationRevisionV1'),mirrorPresent=own(shared,'relationRevision');
 if(!markerPresent){
  if(mirrorPresent)add('workflowRelationRevisionMismatch');
 }else{
  const marker=input.workflowRelationRevisionV1,relations=record(shared.relations)?shared.relations:{};
  const empty=Object.keys(relations).length===0;
  if(!record(marker)||Object.keys(marker).length!==5||!int(marker.revision,1)
    ||!id(marker.taskId)||!id(marker.peerId)||marker.taskId===marker.peerId
    ||typeof marker.linked!=='boolean'||typeof marker.empty!=='boolean')add('invalidWorkflowRelationWitness');
  else{
   if(marker.empty!==empty||(empty?mirrorPresent:!mirrorPresent||shared.relationRevision!==marker.revision))add('workflowRelationRevisionMismatch');
   const forward=get(relations,marker.taskId)?.[marker.peerId],reverse=get(relations,marker.peerId)?.[marker.taskId];
   if(marker.linked?(forward!==true||reverse!==true):(forward!==undefined||reverse!==undefined))add('workflowRelationWitnessMismatch');
  }
 }
 if(own(shared,'dependencies')||own(shared,'dependencyRevision')||own(input,'workflowDependencyRevisionV1')||own(input,'workflowDependencyOrderV1')){
  const proof=auditWorkflowDependencyOrder(input);
  for(const code of Object.keys(proof.issues))add(code);
 }
 if(!sources.length)sources.push({dependencies:{},relations:{},archives:{},duplicates:{}});
 const live=key=>id(key)&&get(tasks,key)?.id===key;
 for(const {dependencies,relations,archives,duplicates} of sources){
  const graph={};
  for(const [kind,rows] of [['dependencies',dependencies],['relations',relations]])for(const [source,peers] of Object.entries(rows)){
   if(!id(source)||!record(peers)||!Object.keys(peers).length){add('invalidWorkflowGraph');continue;}
   if(!live(source))add('orphanWorkflowSource');
   for(const [target,flag] of Object.entries(peers)){
    if(!id(target)||source===target||flag!==true){add('invalidWorkflowEdge');continue;}
    if(!live(target))add('orphanWorkflowTarget');
    if(kind==='relations'){
     if(get(rows,target)?.[source]!==true)add('asymmetricWorkflowRelation');
    }else{
     if(!own(graph,source))graph[source]={};
     graph[source][target]=true;
    }
   }
  }
  // The shape/endpoint findings above operate on the raw graph. Use the
  // shared certificate builder only on the valid edges, preserving the
  // existing single-cycle-finding behavior (including orphan endpoints).
  try{buildWorkflowDependencyOrder(graph);}
  catch(error){if(error.message==='dependency-cycle')add('workflowDependencyCycle');else throw error;}
  for(const [key,row] of Object.entries(archives)){
   if(!live(key))add('orphanWorkflowArchive');
   if(!record(row)||Object.keys(row).length!==3||!int(row.archivedAt,1)||!str(row.archivedBy,1,64)||!['manual','auto','duplicate'].includes(row.reason)){add('invalidWorkflowArchive');continue;}
   if(row.reason==='duplicate'&&!get(duplicates,key))add('workflowDuplicateMismatch');
  }
  for(const [key,row] of Object.entries(duplicates)){
   if(!record(row)||Object.keys(row).length!==3||!id(row.targetId)||key===row.targetId||!int(row.mergedAt,1)||!str(row.mergedBy,1,64)){add('invalidWorkflowDuplicate');continue;}
   if(!live(key)||!live(row.targetId))add('orphanWorkflowDuplicate');
   if(get(tasks,key)?.duplicateOf!==row.targetId||get(archives,key)?.reason!=='duplicate')add('workflowDuplicateMismatch');
   if(own(duplicates,row.targetId)||get(tasks,row.targetId)?.duplicateOf)add('workflowDuplicateChain');
  }
  for(const [key,row] of Object.entries(tasks))if(record(row)&&row.duplicateOf&&get(duplicates,key)?.targetId!==row.duplicateOf)add('workflowDuplicateMismatch');
 }
 return deletedTaskRows;
}

// A dependency certificate is a derived projection, not authorization to
// write to a real room. Only a frozen, uninitialized legacy graph can seed
// revision zero. Empty RTDB graphs must have no proof or mirror at all.
export function planInitialWorkflowDependencyOrder(room){
 if(!record(room)||!boundedJson(room)||!record(room.meta)||!Array.isArray(room.meta.users)
   ||(own(room,'tasks')&&!record(room.tasks))||(own(room,'workflowV148')&&!record(room.workflowV148)))return result('INVALID_INPUT');
 if(own(room.meta,'sharedV1')||['workflowSharedV1','workflowDependencyRevisionV1','workflowDependencyOrderV1'].some(k=>own(room,k)))return result('REVIEW',{}, {initializedDependencyPaths:1});
 const tasks=room.tasks??{},graph=projectLegacyWorkflow(room).workflow.dependencies??{};
 if(Object.entries(tasks).some(([key,row])=>!id(key)||!record(row)||row.id!==key))return result('REVIEW',{}, {invalidWorkflowTaskRecord:1});
 if(!record(graph)||own(room.workflowV148??{},'dependencies')&&room.workflowV148.dependencies===null)return result('REVIEW',{}, {invalidWorkflowDependencyGraph:1});
 let certificate;
 try{certificate=buildWorkflowDependencyOrder(graph,key=>own(tasks,key)&&tasks[key]?.id===key);}
 catch(error){return result('REVIEW',{}, {[error.message==='dependency-cycle'?'workflowDependencyCycle':'invalidWorkflowDependencyGraph']:1});}
 const counts={edges:Object.values(certificate.incoming).reduce((sum,row)=>sum+Object.keys(row).length,0),vertices:Object.keys(certificate.ranks).length};
 if(!counts.edges)return result('CLEAR',counts);
 return {...result('CLEAR',counts),dependencyRevision:0,
  workflowDependencyRevisionV1:{revision:0,slot:'b',taskId:'',peerId:'',linked:false},
  workflowDependencyOrderV1:{b:certificate}};
}
export function verifyInitialWorkflowDependencyOrderStage(before,staged){
 const plan=planInitialWorkflowDependencyOrder(before);
 if(plan.status!=='CLEAR')return result(plan.status,plan.counts,plan.issues);
 if(!record(staged)||!boundedJson(staged))return result('INVALID_INPUT');
 const issues={},expected=projectLegacyWorkflow(before).workflow.dependencies??{},shared=staged.workflowSharedV1??{};
 if(Object.keys(expected).length?!isDeepStrictEqual(expected,shared.dependencies):own(shared,'dependencies'))issues.workflowDependencyGraphMismatch=1;
 for(const [field,code] of [['workflowDependencyRevisionV1','workflowDependencyMarkerMismatch'],['workflowDependencyOrderV1','workflowDependencyOrderMismatch']]){
  if(own(plan,field)?!isDeepStrictEqual(plan[field],staged[field]):own(staged,field))issues[code]=1;
 }
 if(own(plan,'dependencyRevision')?shared.dependencyRevision!==plan.dependencyRevision:own(shared,'dependencyRevision'))issues.workflowDependencyMirrorMismatch=1;
 if(!isDeepStrictEqual(before.tasks,staged.tasks))issues.taskContentChanged=1;
 return result(Object.keys(issues).length?'DIFFERENT':'MATCH',plan.counts,issues);
}
// For existing formal exports verify both directions and rank inequalities.
// The initial-stage checker above additionally compares deterministic ranks
// to the exact original graph. Later valid ranks need not be canonical.
function auditWorkflowDependencyOrder(room){
 const shared=room.workflowSharedV1??{},marker=room.workflowDependencyRevisionV1,proof=room.workflowDependencyOrderV1;
 const issues={},graph=shared.dependencies??null,tasks=room.tasks??{};
 let cert;
 try{cert=buildWorkflowDependencyOrder(graph,key=>get(tasks,key)?.id===key);}
 catch{return result('REVIEW',{}, {invalidWorkflowDependencyGraph:1});}
 const empty=!Object.keys(cert.ranks).length;
 if(!record(marker)||Object.keys(marker).length!==5||!int(marker.revision)||marker.slot!==(marker.revision%2?'a':'b')||
    (marker.revision===0?(empty||marker.taskId!==''||marker.peerId!==''||marker.linked!==false):
     (!id(marker.taskId)||!id(marker.peerId)||marker.taskId===marker.peerId||typeof marker.linked!=='boolean'))){
  return result('REVIEW',{}, {invalidWorkflowDependencyMarker:1});
 }
 if(marker.revision>0){
  const edge=get(graph??{},marker.taskId)?.[marker.peerId];
  if(marker.linked?edge!==true:edge!==undefined)issues.workflowDependencyWitnessMismatch=1;
 }
 if(empty){
  if(own(shared,'dependencies')||own(shared,'dependencyRevision')||own(room,'workflowDependencyOrderV1'))issues.workflowDependencyOrderMismatch=1;
 }else{
  if(shared.dependencyRevision!==marker.revision)issues.workflowDependencyMirrorMismatch=1;
  const slot=record(proof)&&Object.keys(proof).length===1?proof[marker.slot]:null;
  if(!record(slot)||Object.keys(slot).length!==2||!isDeepStrictEqual(slot.incoming,cert.incoming)||!record(slot.ranks)
    ||Object.keys(slot.ranks).length!==Object.keys(cert.ranks).length
    ||Object.keys(cert.ranks).some(k=>!own(slot.ranks,k)||!int(slot.ranks[k]))
    ||Object.entries(graph).some(([from,row])=>Object.keys(row).some(to=>slot.ranks[from]>=slot.ranks[to])))issues.workflowDependencyOrderMismatch=1;
 }
 return result(Object.keys(issues).length?'REVIEW':'CLEAR',{},issues);
}

// Certify only the relation and duplicate invariants needed by the narrow
// deletion, cadence and merge fences.
// The complete migration review independently checks every shared/private
// family and exact frozen source/target content. A local plan alone is not
// permission to set the server-owned marker or perform the cutover.
export function planInitialWorkflowRelationGuard(room){
 if(!record(room)||!boundedJson(room)||!record(room.meta)||!Array.isArray(room.meta.users)
   ||(own(room,'tasks')&&!record(room.tasks))||(own(room,'workflowV148')&&!record(room.workflowV148))||(own(room,'workflowV152')&&!record(room.workflowV152)))return result('INVALID_INPUT');
 if(own(room.meta,'sharedV1')||['workflowSharedV1','workflowRelationRevisionV1','workflowRelationGuardV1','workflowDependencyRevisionV1','workflowDependencyOrderV1'].some(k=>own(room,k)))return result('REVIEW',{}, {initializedWorkflowPaths:1});
 if(Object.keys(room.workflowV148??{}).some(k=>!['dependencies','relations','reminders','savedViews'].includes(k))
   ||Object.keys(room.workflowV152??{}).some(k=>!['archives','duplicates','inbox'].includes(k)))return result('REVIEW',{}, {unknownLegacyWorkflowCollection:1});
 const tasks=room.tasks??{},workflow=projectLegacyWorkflow(room).workflow,graph=workflow.relations;
 if(Object.entries(tasks).some(([key,row])=>!id(key)||!record(row)||row.id!==key))return result('REVIEW',{}, {invalidWorkflowTaskRecord:1});
 if(graph!==undefined&&(!record(graph)||Object.keys(graph).length&&!validReciprocalWorkflowRelations(graph,key=>own(tasks,key))))return result('REVIEW',{}, {invalidWorkflowRelationGraph:1});
 if(!validWorkflowDuplicates(workflow,tasks))return result('REVIEW',{}, {invalidWorkflowDuplicates:1});
 return {...result('CLEAR'),workflowRelationGuardV1:true};
}

// Compare to the frozen baseline, not only the marker itself. This is an
// additional check, not a replacement for exact room and private comparison.
export function verifyInitialWorkflowRelationGuardStage(before,staged){
 const plan=planInitialWorkflowRelationGuard(before);
 if(plan.status!=='CLEAR')return result(plan.status,plan.counts,plan.issues);
 if(!record(staged)||!boundedJson(staged))return result('INVALID_INPUT');
 const issues={};
 if(staged.workflowRelationGuardV1!==true)issues.workflowRelationGuardMismatch=1;
 const legacy=projectLegacyWorkflow(before).workflow,expected=legacy.relations??{},actual=staged.workflowSharedV1?.relations;
 if(Object.keys(expected).length?!isDeepStrictEqual(expected,actual):actual!==undefined)issues.workflowRelationGraphMismatch=1;
 for(const [name,code] of [['archives','workflowArchiveMismatch'],['duplicates','workflowDuplicateMismatch']]){
  const rows=legacy[name]??{},stagedRows=staged.workflowSharedV1?.[name];
  if(Object.keys(rows).length?!isDeepStrictEqual(rows,stagedRows):stagedRows!==undefined)issues[code]=1;
 }
 if(!isDeepStrictEqual(before.tasks,staged.tasks))issues.taskContentChanged=1;
 return result(Object.keys(issues).length?'DIFFERENT':'MATCH',{},issues);
}

// At initial migration, neither the durable relation operation witness nor
// the snapshot mirror may exist. The first authorized edit creates them.
// Never invent a revision from legacy task relationships or a data export.
export function auditInitialWorkflowRelationRevision(room){
 if(!record(room))return result('INVALID_INPUT');
 if(own(room,'workflowSharedV1')&&!record(room.workflowSharedV1))return result('INVALID_INPUT');
 const issues={};
 if(own(room,'workflowRelationRevisionV1'))issues.initializedRelationMarker=1;
 if(own(room.workflowSharedV1??{},'relationRevision'))issues.initializedRelationMirror=1;
 return result(Object.keys(issues).length?'REVIEW':'CLEAR',{},issues);
}

// The staged room must retain the complete legacy task/workflow inputs and
// reproduce exactly the shared projection and derived inverse edges. Reports
// intentionally contain aggregate counts only, even on failure. Empty maps
// cannot be staged as RTDB collections; absence is the canonical representation.
export function verifyWorkflowTaskRefsStage(before,staged){
 const plan=planInitialWorkflowTaskRefs(before);
 if(plan.status!=='CLEAR')return result(plan.status,plan.counts,plan.issues);
 if(!record(staged)||!boundedJson(staged)||!record(staged.meta))return result('INVALID_INPUT');
 const issues={};
 if(!isDeepStrictEqual(before.tasks,staged.tasks))issues.taskContentChanged=1;
 const {sharedV1:ignored,...legacyMeta}=staged.meta;
 if(!isDeepStrictEqual(before.meta,legacyMeta))issues.legacyMetadataChanged=1;
 for(const name of ['workflowV148','workflowV152'])if(!isDeepStrictEqual(before[name],staged[name]))issues.legacyWorkflowChanged=(issues.legacyWorkflowChanged??0)+1;
 for(const [name,code] of [['workflowSharedV1','sharedWorkflowMismatch'],['workflowIndexMismatch']]){
  const expected=plan[name];
  if(Object.keys(expected).length?(!own(staged,name)||!isDeepStrictEqual(staged[name],expected)):own(staged,name))issues[code]=1;
 }
 return result(Object.keys(issues).length?'DIFFERENT':'MATCH',plan.counts,issues);
}

export function auditNativeLoginRoomReadiness(input){
 try{
  // A room export must have its room metadata, not a database-root or bare
  // collection. Completeness and origin still require operator confirmation.
  if(!record(input)||!boundedJson(input)||!record(input.meta)||
     !(Array.isArray(input.meta.users)||(record(input.meta.sharedV1)&&record(input.meta.sharedV1.users))))return result('INVALID_INPUT');
  const counts={},issues={},rows={};
  const add=(code)=>{issues[code]=(issues[code]??0)+1;};
  for(const name of collections){
   const raw=own(input,name)?input[name]:null;
   if(raw!==null&&!record(raw)){add('invalidCollection');rows[name]={};counts[name]=0;continue;}
   rows[name]=raw??{};counts[name]=Object.keys(rows[name]).length;
  }
  const tasks=rows.tasks,knowledge=rows.knowledge;
  const taskBacklinks=new Map(),knowledgeBacklinks=new Map();
  const countLink=(map,key)=>map.set(key,(map.get(key)??0)+1);
  // A recurrence link may outlive its task if the deletion left a receipt.
  // Before the cutover, use the receipts that the migration would record.
  const receipts=own(input.meta,'sharedV1')?(record(input.taskDeletionV1)?input.taskDeletionV1:{}):legacyDeletionReceipts({tasks,taskStarts:rows.taskStarts});
  const deletedMember=(row,key,target)=>own(receipts,target)&&receipts[target]?.recurrenceSeriesId===sourceSeries(row,key);
  const checkTaskLink=(key,target,row)=>{if(!link(target))add('invalidLink');else if(target&&(target===key||!get(tasks,target)&&!(row&&deletedMember(row,key,target))))add('danglingTaskLink');};
  let deletedTaskStarts=0;
  for(const name of collections.slice(0,5))for(const [key,row] of Object.entries(rows[name])){
   if(!record(row)){add('invalidRecord');continue;}
   if(!id(key)||(name!=='taskStarts'&&row.id!==key))add('invalidId');
   // A max-safe revision has no next writable revision; legacy zero or
   // absent revisions need review even if some ordinary edits accept zero.
   if(!int(row.revision,1,Number.MAX_SAFE_INTEGER-1))add('invalidRevision');
   if(fieldSets[name]&&Object.keys(row).some(k=>!fieldSets[name].includes(k)))add('unknownFields');
   if(name==='tasks'){
    if(!str(row.title,1,1000)||!validStamps(row))add('requiredShape');
    if(own(row,'dueDate')&&!date(row.dueDate))add('invalidDate');
    for(const k of ['nextRecurringTaskId','recurringParentId'])checkTaskLink(key,optionalLink(row,k),row);
    checkTaskLink(key,optionalLink(row,'duplicateOf'));
    if(own(row,'recurrenceRule')&&!record(row.recurrenceRule))add('invalidTaskRelation');
    else {const series=optionalLink(row.recurrenceRule??{},'seriesId')||(row.recurrence&&row.recurrence!=='none'?key:'');if(series&&(!id(series)||!get(tasks,series)&&!deletedMember(row,key,series)))add('danglingTaskLink');}
    const target=optionalLink(row,'knowledgeId');
    if(!link(target))add('invalidLink');else if(target){countLink(taskBacklinks,target);if(get(knowledge,target)?.taskId!==key)add('knowledgeMismatch');}
   }else if(name==='schedules'){
    if(!validStamps(row)||!textFields(row,{title:[1,80],assignee:[1,64],category:[1,64],location:[0,60],memo:[0,1000]})||!['relatedTaskId','recurrenceSeriesId','recurrenceDate'].every(k=>own(row,k)))add('requiredShape');
    if(!instant(row.startAt)||!instant(row.endAt))add('invalidDate');else if(row.endAt<=row.startAt)add('reversedDate');
    const target=optionalLink(row,'relatedTaskId'),series=optionalLink(row,'recurrenceSeriesId'),day=optionalLink(row,'recurrenceDate');
    if(!link(target))add('invalidLink');else if(target&&!get(tasks,target))add('danglingTaskLink');
    if(!link(series))add('invalidLink');if(!date(day))add('invalidDate');
    if(Boolean(series)!==Boolean(day))add('incompleteSeries');
   }else if(name==='knowledge'){
    if(!int(row.createdAt)||!textFields(row,{title:[1,80],summary:[0,6000],symptom:[0,6000],action:[1,6000],checkpoint:[0,6000],author:[1,64]})||!own(row,'taskId'))add('requiredShape');
    const target=optionalLink(row,'taskId');
    if(!link(target))add('invalidLink');else if(target){countLink(knowledgeBacklinks,target);if(get(tasks,target)?.knowledgeId!==key)add('knowledgeMismatch');}
   }else if(name==='businessMemos'){
    if(!validStamps(row)||!textFields(row,{title:[1,80],body:[1,6000]})||typeof row.pinned!=='boolean'||!['\u5b9a\u578b\u60c5\u5831','\u5b9b\u5148\u30fb\u9023\u7d61\u5148','\u624b\u9806','URL\u30fb\u30ea\u30f3\u30af','\u305d\u306e\u4ed6'].includes(row.category)||!['ivory','lemon','peach','mint','sky','lavender'].includes(row.paperColor))add('requiredShape');
    if(own(row,'bodyFormat')&&(!record(row.bodyFormat)||row.bodyFormat.text!==row.body||!(record(row.bodyFormat.runs)||Array.isArray(row.bodyFormat.runs))))add('invalidFormat');
   }else{
    if(!int(row.updatedAt,1)||!str(row.updatedBy,1,64))add('requiredShape');
    if(!date(row.date))add('invalidDate');
    // The board before formal login kept the start date of a deleted task.
    const task=get(tasks,key);if(!task)deletedTaskStarts++;
    else if(date(row.date)&&row.date&&date(task.dueDate)&&task.dueDate&&row.date>task.dueDate)add('reversedDate');
   }
  }
  for(const map of [taskBacklinks,knowledgeBacklinks])for(const n of map.values())if(n>1)add('duplicateKnowledge');
  for(const [name,live,revision] of fences)for(const [key,row] of Object.entries(rows[name])){
   const fields=[revision,'deletedBy','deletedAt',...(name==='knowledgeDeletionV1'?['taskId','taskRevision']:[])];
   if(!record(row)||!id(key)||Object.keys(row).length!==fields.length||!fields.every(k=>own(row,k))||!int(row[revision],1)||!str(row.deletedBy,1,64)||!int(row.deletedAt,1)||
      (name==='knowledgeDeletionV1'&&(!link(row.taskId)||!int(row.taskRevision,0,Number.MAX_SAFE_INTEGER-1)||(row.taskId===''&&row.taskRevision!==0))))add('invalidFence');
   if(own(rows[live],key))add('fenceCollision');
  }
  const deletedTaskRows=auditWorkflow(input,tasks,add);
  // Kept in place and reported, never a reason to edit the source.
  if(deletedTaskRows)counts.deletedTaskWorkflowRows=deletedTaskRows;
  if(deletedTaskStarts)counts.deletedTaskStarts=deletedTaskStarts;
  return result(Object.keys(issues).length?'REVIEW':'CLEAR',counts,issues);
 }catch{return result('INVALID_INPUT');}
}

// Metadata-only CLI; never print source values, paths, or parse exceptions.
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 let report=result('INVALID_INPUT');
 try{
  const [flag,file,...extra]=process.argv.slice(2);
  if(flag==='--audit-room'&&file&&!extra.length){
   const info=statSync(file);if(info.isFile()&&info.size<=maxBytes){
    const bytes=readFileSync(file);if(bytes.length<=maxBytes)report=auditNativeLoginRoomReadiness(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)));
   }
  }
 }catch{/* Keep the fixed invalid-input report. */}
 process.stdout.write(JSON.stringify(report,null,2)+'\n');process.exitCode=report.status==='CLEAR'?0:2;
}
