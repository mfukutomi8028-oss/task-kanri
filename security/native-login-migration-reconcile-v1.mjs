// Offline plan of the exact native login projection of a complete legacy room,
// and its comparison with a staged room. The operator CLI writes this plan;
// this module has no network, writer, data export or authorization.
import {readFileSync,statSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {encodeSharedLabels,encodeSharedColors} from '../board-shared-labels-v1.mjs';
import {encodeSharedTemplates} from '../board-shared-templates-v1.mjs';
import {normalizeTodo} from '../todo-sync-v136.js';
import {planLegacyScheduleSeries} from './native-login-legacy-schedule-series-v1.mjs';
import {planInitialScheduleTaskRefs} from './native-login-schedule-task-refs-v1.mjs';
import {planInitialWorkflowRelationGuard,planInitialWorkflowDependencyOrder,projectLegacyWorkflow} from './native-login-room-readiness-v1.mjs';
import {planInitialTaskRecurrenceHistory} from './native-login-task-recurrence-history-v1.mjs';

const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&[Object.prototype,null].includes(Object.getPrototypeOf(v));
const own=(o,k)=>Object.hasOwn(o,k);
const exact=(o,keys)=>record(o)&&Object.keys(o).length===keys.length&&keys.every(k=>own(o,k));
const reserved=new Set(['__proto__','constructor','prototype']);
const key=v=>typeof v==='string'&&v.length>0&&!reserved.has(v)&&!/[.#$/\[\]\x00-\x1f\x7f]/.test(v)&&Buffer.byteLength(v,'utf8')<=768;
const uid=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v)&&!reserved.has(v);
const integer=v=>Number.isSafeInteger(v)&&v>=0;
const shared=['tasks','schedules','knowledge','businessMemos','taskStarts'];
const rootFields=[...shared,'todos','personalStickyNotes','workflowV148','workflowV152','meta'];
const metaFields=['users','userColors','usersUpdatedAt','categories','categoriesUpdatedAt','roomName','roomNameUpdatedAt','taskTemplates','taskTemplatesUpdatedAt'];
const statusFields=['statuses','statusesByUser','statusesUpdatedAt'];
// Everything that the initial migration may add beside meta/sharedV1.
export const derivedPaths=['workflowSharedV1','workflowRelationGuardV1','workflowDependencyRevisionV1','workflowDependencyOrderV1','scheduleLegacySeriesV1','taskRefsV1','taskRefsV1Meta','taskDeletionV1','taskRecurrenceHistoryV1'];
const inputFields=['sourceBefore','sourceAfter','targetRoom','targetPrivate','mappings'];
const countFields=['users',...shared,'todos','stickyNotes','dependencies','relations','archives','duplicates','reminders','inbox','savedViews','statusSettings','retainedOwners','retainedRecords','deletedTaskWorkflowRows','deletedTaskReceipts'];
const reasons=new Set(['invalid-inventory','source-changed','unsupported-source-field','invalid-source-shape','invalid-shared-metadata','invalid-identity-mapping','unmapped-private-owner','sticky-owner-review','legacy-schedule-series-review','schedule-task-refs-review','recurrence-history-review','workflow-relation-guard-review','workflow-dependency-order-review','shared-content-mismatch','private-content-mismatch']);
const reject=reason=>{throw Error(reason);};
const report=(reason,sourceUnchanged=false,counts)=>({result:'NO_GO',scope:'offline-native-layout-comparison',reason,sourceUnchanged,contentMatched:reason==='content-matched',...(counts?{counts}:{}),productionReady:false});

// Bound work and reject ambiguous, non-JSON or unsafe keys before comparing.
function safeJson(value){
 const seen=new WeakSet();let nodes=0,bytes=0;
 function visit(v,depth){
  if(depth>40||++nodes>200000)return false;
  if(v===null||typeof v==='boolean')return true;
  if(typeof v==='number')return Number.isFinite(v)&&!Object.is(v,-0);
  if(typeof v==='string'){bytes+=Buffer.byteLength(v,'utf8');return bytes<=8000000;}
  if(!record(v)&&!Array.isArray(v)||seen.has(v))return false;
  seen.add(v);
  const keys=Object.keys(v);
  if(keys.length>20000)return false;
  if(Array.isArray(v)){
   if(keys.length!==v.length||!keys.every((k,i)=>k===String(i)))return false;
  }else if(!keys.every(key))return false;
  for(const k of keys){bytes+=Buffer.byteLength(k,'utf8');if(bytes>8000000||!visit(v[k],depth+1))return false;}
  return true;
 }
 try{return visit(value,0)&&Buffer.byteLength(JSON.stringify(value),'utf8')<=10000000;}catch{return false;}
}
const canonical=v=>Array.isArray(v)?v.map(canonical):record(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const same=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
function knownFields(v,fields){
 if(!record(v))reject('invalid-source-shape');
 if(Object.keys(v).some(k=>!fields.includes(k)))reject('unsupported-source-field');
 return v;
}
function group(v){
 if(v===undefined)return {};
 if(!record(v)||Object.values(v).some(item=>!record(item)))reject('invalid-source-shape');
 return v;
}
const nonempty=v=>Object.keys(v).length>0;
// Match the existing legacy storage key contracts, not identity evidence:
// workflow-core-v150.js sanitize() and personal-sticky-store-v659.js
// userKeyFromDisplayName(). Names must already be canonical via the codec.
const workflowKey=name=>name.replace(/[.#$/\[\]]/g,'-').slice(0,60);
const stickyKey=name=>'u_'+Buffer.from(name,'utf8').toString('hex');
const statusesValid=v=>Array.isArray(v)&&v.length>0&&v.length<=256&&new Set(v).size===v.length&&v.includes('\u5b8c\u4e86')&&v.every(s=>typeof s==='string'&&s.length>0&&s.length<=20&&s===s.normalize('NFKC').trim()&&!/[\x00-\x1f\x7f-\x9f]/.test(s));

// Names that own private legacy records, including people who already left the
// roster. The operator maps every one of them; nothing is matched by guessing.
export function legacyPrivateOwners(source){
 const names=new Set(Array.isArray(source.meta?.users)?source.meta.users:[]),w148=source.workflowV148??{},w152=source.workflowV152??{};
 const maps=v=>record(v)?v:{};
 for(const todo of Object.values(maps(source.todos)))if(typeof todo?.owner==='string'&&todo.owner)names.add(todo.owner);
 for(const name of Object.keys(maps(source.meta?.statusesByUser)))names.add(name);
 for(const k of Object.keys(maps(source.personalStickyNotes)))if(/^u_(?:[0-9a-f]{2})+$/.test(k)){
  const name=Buffer.from(k.slice(2),'hex').toString('utf8');if(stickyKey(name)===k)names.add(name);
 }
 // A workflow key can only name a new owner if no known name produces it.
 const known=new Set([...names].map(workflowKey));
 for(const k of [...Object.keys(maps(w148.reminders)),...Object.keys(maps(w152.inbox)),...Object.keys(maps(w148.savedViews)).filter(k=>k.startsWith('origin-')).map(k=>k.slice(7))])if(!known.has(k)){known.add(k);names.add(k);}
 return [...names];
}

// The formal reader accepts only a complete view. Fill what an older version
// did not store with the same defaults that the board applied when reading it.
function completeSavedView(view){
 if(!record(view))reject('invalid-source-shape');
 const keys=['due','priority','updated','assignee','title'],sort=record(view.columnSort)?view.columnSort:{};
 const taskLayout=['list','board','timeline'].includes(view.taskLayout)?view.taskLayout:'list';
 const key=keys.includes(sort.key)?sort.key:'due';
 const secondaryKey=['none',...keys].includes(sort.secondaryKey)?(sort.secondaryKey===key?'none':sort.secondaryKey):key==='due'?'priority':'due';
 return {taskLayout,taskGrouping:['deadline','status','assignee'].includes(view.taskGrouping)?view.taskGrouping:taskLayout==='board'?'status':'deadline',
  columnSort:{key,direction:sort.direction==='desc'?'desc':'asc',secondaryKey,secondaryDirection:sort.secondaryDirection==='desc'?'desc':'asc'},updatedAt:integer(view.updatedAt)?view.updatedAt:0};
}

// Returns only the new paths. The legacy records stay unchanged in the room.
// A mapping row is {displayName, uid}; uid:null is the operator's explicit
// statement that this person gets no account, so their private records are
// counted and stay in the legacy location only.
function planMigration(source,mappings){
 knownFields(source,rootFields);
 const meta=knownFields(source.meta,[...metaFields,'_revisions',...statusFields]);
 const w148=knownFields(own(source,'workflowV148')?source.workflowV148:{},['dependencies','relations','reminders','savedViews']);
 const w152=knownFields(own(source,'workflowV152')?source.workflowV152:{},['archives','duplicates','inbox']);
 const derived={},privateData={},counts=Object.fromEntries(countFields.map(k=>[k,0]));
 const sharedMeta={};
 try{
  sharedMeta.users=encodeSharedLabels(meta.users,'users');
  if(own(meta,'categories'))sharedMeta.categories=encodeSharedLabels(meta.categories,'categories');
  if(own(meta,'userColors'))sharedMeta.userColors=encodeSharedColors(meta.userColors);
  if(own(meta,'taskTemplates'))sharedMeta.taskTemplates=encodeSharedTemplates(meta.taskTemplates);
 }catch{reject('invalid-shared-metadata');}
 for(const field of metaFields.filter(k=>k==='roomName'||k.endsWith('UpdatedAt'))){
  if(!own(meta,field))continue;
  if(field==='roomName'?typeof meta[field]!=='string':!integer(meta[field]))reject('invalid-source-shape');
  sharedMeta[field]=meta[field];
 }
 if(own(meta,'_revisions')){
  if(!record(meta._revisions)||!Object.values(meta._revisions).every(integer))reject('invalid-source-shape');
  knownFields(meta._revisions,[...metaFields,...statusFields]);
  // Every status save of the old board counted here. Statuses become private
  // settings with their own revision, so only the shared fields continue.
  const revisions=Object.fromEntries(Object.entries(meta._revisions).filter(([k])=>!statusFields.includes(k)));
  if(nonempty(revisions))sharedMeta._revisions=revisions;
 }
 derived.meta={sharedV1:sharedMeta};
 const names=new Set(meta.users),owners=new Set(legacyPrivateOwners(source)),byName=new Map(),byWorkflow=new Map(),bySticky=new Map(),uids=new Set();
 for(const m of mappings){
  if(!exact(m,['displayName','uid'])||!owners.has(m.displayName)||byName.has(m.displayName))reject('invalid-identity-mapping');
  // Formal login requires the name in the roster; a former member gets null.
  if(m.uid!==null&&(!uid(m.uid)||uids.has(m.uid)||!names.has(m.displayName)))reject('invalid-identity-mapping');
  const w=workflowKey(m.displayName),k=stickyKey(m.displayName);
  if(byWorkflow.has(w)||bySticky.has(k))reject('invalid-identity-mapping');
  byName.set(m.displayName,m.uid);if(m.uid!==null)uids.add(m.uid);byWorkflow.set(w,m.uid);bySticky.set(k,m.uid);
 }
 if([...names].some(name=>!byName.has(name)))reject('invalid-identity-mapping');
 if([...owners].some(name=>!byName.has(name)))reject('unmapped-private-owner');
 counts.users=names.size;counts.retainedOwners=[...byName.values()].filter(v=>v===null).length;
 const owner=(map,name)=>{if(!map.has(name))reject('unmapped-private-owner');return map.get(name);};
 const personal=id=>privateData[id]??={};
 const workflow=id=>personal(id).workflowV1??={};
 for(const name of shared)counts[name]=Object.keys(group(source[name])).length;
 const legacySeries=planLegacyScheduleSeries(source);
 if(legacySeries.status!=='CLEAR')reject('legacy-schedule-series-review');
 if(legacySeries.counts.series)derived.scheduleLegacySeriesV1=legacySeries.manifests;
 const taskRefs=planInitialScheduleTaskRefs(source);
 if(taskRefs.status!=='CLEAR')reject('schedule-task-refs-review');
 derived.taskRefsV1Meta=taskRefs.taskRefsV1Meta;
 for(const field of ['taskRefsV1','taskDeletionV1'])if(nonempty(taskRefs[field]))derived[field]=taskRefs[field];
 counts.deletedTaskReceipts=taskRefs.counts.deletedTaskReceipts;
 const history=planInitialTaskRecurrenceHistory(source);
 if(history.status!=='CLEAR')reject('recurrence-history-review');
 derived.taskRecurrenceHistoryV1=history.taskRecurrenceHistoryV1;
 for(const [name,origin] of [['dependencies',w148],['relations',w148],['archives',w152],['duplicates',w152]])counts[name]=Object.keys(group(origin[name])).length;
 const legacyWorkflow=projectLegacyWorkflow(source),sharedWorkflow=legacyWorkflow.workflow;
 counts.deletedTaskWorkflowRows=legacyWorkflow.deletedTaskRows;
 const dependencyOrder=planInitialWorkflowDependencyOrder(source);
 if(dependencyOrder.status!=='CLEAR')reject('workflow-dependency-order-review');
 if(own(dependencyOrder,'dependencyRevision')){
  sharedWorkflow.dependencyRevision=dependencyOrder.dependencyRevision;
  derived.workflowDependencyRevisionV1=dependencyOrder.workflowDependencyRevisionV1;
  derived.workflowDependencyOrderV1=dependencyOrder.workflowDependencyOrderV1;
 }
 if(nonempty(sharedWorkflow))derived.workflowSharedV1=sharedWorkflow;
 const relationGuard=planInitialWorkflowRelationGuard(source);
 if(relationGuard.status!=='CLEAR')reject('workflow-relation-guard-review');
 derived.workflowRelationGuardV1=relationGuard.workflowRelationGuardV1;
 // One path for every private record: a mapped owner receives it, an owner
 // without an account is counted. The totals always cover the whole source.
 const give=(id,write)=>{if(id===null)counts.retainedRecords++;else write(id);};
 for(const [id,todo] of Object.entries(group(source.todos))){
  counts.todos++;
  // Nobody could ever see a ToDo without an owner, so there is no one to give
  // it to. Fields that an early version did not store get the reader's default.
  give(todo.owner===undefined||todo.owner===''?null:owner(byName,todo.owner),uid=>{(personal(uid).todos??={})[id]={...normalizeTodo({...todo,id}),...todo};});
 }
 for(const [name,rows] of Object.entries(group(source.personalStickyNotes))){
  const id=owner(bySticky,name),items=group(rows);
  for(const [noteId,note] of Object.entries(items)){
   counts.stickyNotes++;
   // Before formal login the owner field held the storage key of the name.
   if(own(note,'ownerUid')&&note.ownerUid!==name&&note.ownerUid!==id)reject('sticky-owner-review');
   give(id,uid=>{(personal(uid).stickyNotes??={})[noteId]=own(note,'ownerUid')?{...note,ownerUid:uid}:note;});
  }
 }
 for(const [field,origin] of [['reminders',w148],['inbox',w152]])for(const [name,rows] of Object.entries(group(origin[field]))){
  const id=owner(byWorkflow,name);
  for(const [key,item] of Object.entries(group(rows))){counts[field]++;give(id,uid=>{(workflow(uid)[field]??={})[key]=item;});}
 }
 for(const [name,view] of Object.entries(group(w148.savedViews))){
  // Shared presets of the former Classic board have no reader any more.
  counts.savedViews++;
  give(name.startsWith('origin-')?owner(byWorkflow,name.slice(7)):null,uid=>{workflow(uid).savedView=completeSavedView(view);});
 }
 const statuses=own(meta,'statusesByUser')?meta.statusesByUser:{};
 if(!record(statuses)||!Object.values(statuses).every(statusesValid)||own(meta,'statuses')&&!statusesValid(meta.statuses)||own(meta,'statusesUpdatedAt')&&!integer(meta.statusesUpdatedAt))reject('invalid-source-shape');
 // The old board used the room-wide list only while no per-person list was
 // stored. Beside per-person lists it is just a copy of the last edited one.
 const lists=own(meta,'statusesByUser')?Object.entries(statuses):own(meta,'statuses')?[...names].map(name=>[name,meta.statuses]):[];
 for(const [name,list] of lists){
  counts.statusSettings++;
  give(owner(byName,name),uid=>{personal(uid).statusSettings={statuses:list,revision:1,updatedAt:meta.statusesUpdatedAt??0};});
 }
 return {derived,privateData,counts};
}

// The staged room is the unchanged source plus the derived paths. Throws a
// fixed reason code only; the CLI and the review translate it to a report.
export function planNativeLoginStage({room,mappings}){
 if(!safeJson(room)||!record(room)||!safeJson(mappings)||!Array.isArray(mappings))reject('invalid-inventory');
 // Plain copies: the room-wide status list may be given to several people, and
 // the snapshot checks refuse an object that occurs twice.
 const {counts,...planned}=planMigration(room,mappings),{derived,privateData}=JSON.parse(JSON.stringify(planned));
 const staged={...structuredClone(room),...structuredClone(derived),meta:{...structuredClone(room.meta),...structuredClone(derived.meta)}};
 return {derived,privateData:nonempty(privateData)?privateData:null,room:staged,counts};
}
export const migrationReason=error=>reasons.has(error?.message)?error.message:'invalid-inventory';

export function verifyNativeLoginMigration(input){
 let sourceUnchanged=false;
 try{
  if(!exact(input,inputFields)||!inputFields.every(k=>safeJson(input[k]))||!record(input.sourceBefore)||!record(input.sourceAfter)||!record(input.targetRoom)||!record(input.targetPrivate)||!Array.isArray(input.mappings))return report('invalid-inventory');
  const {sourceBefore:source,sourceAfter,targetRoom,targetPrivate,mappings}=input;
  if(!same(source,sourceAfter))return report('source-changed');
  sourceUnchanged=true;
  const {derived,privateData,counts}=planMigration(source,mappings);
  const expectedRoom={...derived};
  for(const name of shared)if(nonempty(group(source[name])))expectedRoom[name]=source[name];
  // The caller supplies the exact new shared projection and private branch;
  // unexpected records are mismatches, not overwritten or silently ignored.
  if(!same(expectedRoom,targetRoom))return report('shared-content-mismatch',true,counts);
  if(!same(privateData,targetPrivate))return report('private-content-mismatch',true,counts);
  return report('content-matched',true,counts);
 }catch(error){return report(migrationReason(error),sourceUnchanged);}
}

// Native login preserves the legacy room during staging. Compare the whole old
// room before/after, excluding only the explicitly derived destination paths.
// The shared records remain in place; privateAfter is the full UID branch for
// the SAME room. This function cannot prove that the exports were complete,
// taken during a write freeze, or obtained from the intended database.
export function verifyNativeLoginRoomExports(input){
 try{
  if(!exact(input,['before','after','privateAfter','mappings'])||!Object.values(input).every(safeJson)||!record(input.before)||!record(input.after)||!record(input.after.meta))return report('invalid-inventory');
  const {before,after,privateAfter,mappings}=input;
  const sourceAfter={...after,meta:{...after.meta}},targetRoom={};
  if(own(after.meta,'sharedV1')){targetRoom.meta={sharedV1:after.meta.sharedV1};delete sourceAfter.meta.sharedV1;}
  for(const key of derivedPaths)if(own(after,key)){targetRoom[key]=after[key];delete sourceAfter[key];}
  for(const name of shared)if(own(after,name))targetRoom[name]=after[name];
  return verifyNativeLoginMigration({sourceBefore:before,sourceAfter,targetRoom,targetPrivate:privateAfter===null?{}:privateAfter,mappings});
 }catch{return report('invalid-inventory');}
}

function readLocalJson(path){
 const info=statSync(path);
 if(!info.isFile()||info.size>10000000)throw Error('invalid-inventory');
 const bytes=readFileSync(path);
 if(bytes.length>10000000)throw Error('invalid-inventory');
 return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
}
// Explicit read-only local CLI. Never print exceptions, paths or raw records.
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 let result=report('invalid-inventory');
 try{
  const [flag,...files]=process.argv.slice(2);
  if(flag==='--offline-compare'&&files.length===4){
   const [before,after,privateAfter,mappings]=files.map(readLocalJson);
   result=verifyNativeLoginRoomExports({before,after,privateAfter,mappings});
  }
 }catch{/* Fixed metadata-only rejection. */}
 process.stdout.write(JSON.stringify(result,null,2)+'\n');
 process.exitCode=result.contentMatched?0:2;
}
