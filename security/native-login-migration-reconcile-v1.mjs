// Offline comparison of complete legacy room snapshots and the exact native
// login target projection. No network, writer, data export or authorization.
import {readFileSync,statSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {encodeSharedLabels,encodeSharedColors} from '../board-shared-labels-v1.mjs';
import {encodeSharedTemplates} from '../board-shared-templates-v1.mjs';
import {planLegacyScheduleSeries} from './native-login-legacy-schedule-series-v1.mjs';
import {planInitialScheduleTaskRefs} from './native-login-schedule-task-refs-v1.mjs';
import {planInitialWorkflowRelationGuard,planInitialWorkflowDependencyOrder} from './native-login-room-readiness-v1.mjs';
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
const inputFields=['sourceBefore','sourceAfter','targetRoom','targetPrivate','mappings'];
const countFields=['users',...shared,'todos','stickyNotes','dependencies','relations','archives','duplicates','reminders','inbox','savedViews','statusSettings'];
const reasons=new Set(['invalid-inventory','source-changed','unsupported-source-field','invalid-source-shape','invalid-shared-metadata','invalid-identity-mapping','unmapped-private-owner','legacy-status-review','legacy-schedule-series-review','schedule-task-refs-review','recurrence-history-review','workflow-relation-guard-review','workflow-dependency-order-review','shared-content-mismatch','private-content-mismatch']);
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

export function verifyNativeLoginMigration(input){
 let sourceUnchanged=false;
 try{
  if(!exact(input,inputFields)||!inputFields.every(k=>safeJson(input[k]))||!record(input.sourceBefore)||!record(input.sourceAfter)||!record(input.targetRoom)||!record(input.targetPrivate)||!Array.isArray(input.mappings))return report('invalid-inventory');
  const {sourceBefore:source,sourceAfter,targetRoom,targetPrivate,mappings}=input;
  if(!same(source,sourceAfter))return report('source-changed');
  sourceUnchanged=true;
  knownFields(source,rootFields);
  const meta=knownFields(source.meta,[...metaFields,'_revisions',...statusFields]);
  const w148=knownFields(own(source,'workflowV148')?source.workflowV148:{},['dependencies','relations','reminders','savedViews']);
  const w152=knownFields(own(source,'workflowV152')?source.workflowV152:{},['archives','duplicates','inbox']);
  const expectedRoom={},expectedPrivate={},counts=Object.fromEntries(countFields.map(k=>[k,0]));
  const sharedMeta={};
  try{
   sharedMeta.users=encodeSharedLabels(meta.users,'users');
   if(own(meta,'categories'))sharedMeta.categories=encodeSharedLabels(meta.categories,'categories');
   if(own(meta,'userColors'))sharedMeta.userColors=encodeSharedColors(meta.userColors);
   if(own(meta,'taskTemplates'))sharedMeta.taskTemplates=encodeSharedTemplates(meta.taskTemplates);
  }catch{return report('invalid-shared-metadata',true);}
  for(const field of metaFields.filter(k=>k==='roomName'||k.endsWith('UpdatedAt'))){
   if(!own(meta,field))continue;
   if(field==='roomName'?typeof meta[field]!=='string':!integer(meta[field]))reject('invalid-source-shape');
   sharedMeta[field]=meta[field];
  }
  if(own(meta,'_revisions')){
   if(!record(meta._revisions)||!Object.values(meta._revisions).every(integer))reject('invalid-source-shape');
   if(Object.keys(meta._revisions).some(k=>statusFields.includes(k)))reject('legacy-status-review');
   knownFields(meta._revisions,metaFields);
   if(nonempty(meta._revisions))sharedMeta._revisions=meta._revisions;
  }
  expectedRoom.meta={sharedV1:sharedMeta};
  const names=new Set(meta.users),byName=new Map(),byWorkflow=new Map(),bySticky=new Map(),uids=new Set();
  if(mappings.length!==names.size)reject('invalid-identity-mapping');
  for(const m of mappings){
   if(!exact(m,['displayName','uid'])||!names.has(m.displayName)||!uid(m.uid)||byName.has(m.displayName)||uids.has(m.uid))reject('invalid-identity-mapping');
   const w=workflowKey(m.displayName),s=stickyKey(m.displayName);
   if(byWorkflow.has(w)||bySticky.has(s))reject('invalid-identity-mapping');
   byName.set(m.displayName,m.uid);uids.add(m.uid);byWorkflow.set(w,m.uid);bySticky.set(s,m.uid);
  }
  counts.users=names.size;
  const owner=(map,name)=>{if(!map.has(name))reject('unmapped-private-owner');return map.get(name);};
  const personal=id=>expectedPrivate[id]??=(Object.create(null));
  const workflow=id=>personal(id).workflowV1??=(Object.create(null));
  for(const name of shared){const rows=group(source[name]);counts[name]=Object.keys(rows).length;if(nonempty(rows))expectedRoom[name]=rows;}
  const legacySeries=planLegacyScheduleSeries(source);
  if(legacySeries.status!=='CLEAR')reject('legacy-schedule-series-review');
  if(legacySeries.counts.series)expectedRoom.scheduleLegacySeriesV1=legacySeries.manifests;
  const taskRefs=planInitialScheduleTaskRefs(source);
  if(taskRefs.status!=='CLEAR')reject('schedule-task-refs-review');
  expectedRoom.taskRefsV1Meta=taskRefs.taskRefsV1Meta;
  if(taskRefs.counts.linkedSchedules||taskRefs.counts.linkedTaskReferences)expectedRoom.taskRefsV1=taskRefs.taskRefsV1;
  const history=planInitialTaskRecurrenceHistory(source);
  if(history.status!=='CLEAR')reject('recurrence-history-review');
  expectedRoom.taskRecurrenceHistoryV1=history.taskRecurrenceHistoryV1;
  const sharedWorkflow={};
  for(const [name,origin] of [['dependencies',w148],['relations',w148],['archives',w152],['duplicates',w152]]){
   const rows=group(origin[name]);counts[name]=Object.keys(rows).length;if(nonempty(rows))sharedWorkflow[name]=rows;
  }
  const dependencyOrder=planInitialWorkflowDependencyOrder(source);
  if(dependencyOrder.status!=='CLEAR')reject('workflow-dependency-order-review');
  if(own(dependencyOrder,'dependencyRevision')){
   sharedWorkflow.dependencyRevision=dependencyOrder.dependencyRevision;
   expectedRoom.workflowDependencyRevisionV1=dependencyOrder.workflowDependencyRevisionV1;
   expectedRoom.workflowDependencyOrderV1=dependencyOrder.workflowDependencyOrderV1;
  }
  if(nonempty(sharedWorkflow))expectedRoom.workflowSharedV1=sharedWorkflow;
  const relationGuard=planInitialWorkflowRelationGuard(source);
  if(relationGuard.status!=='CLEAR')reject('workflow-relation-guard-review');
  expectedRoom.workflowRelationGuardV1=relationGuard.workflowRelationGuardV1;
  for(const [id,todo] of Object.entries(group(source.todos))){
   const p=personal(owner(byName,todo.owner));(p.todos??=Object.create(null))[id]=todo;counts.todos++;
  }
  for(const [name,rows] of Object.entries(group(source.personalStickyNotes))){
   const id=owner(bySticky,name),items=group(rows);counts.stickyNotes+=Object.keys(items).length;if(nonempty(items))personal(id).stickyNotes=items;
  }
  for(const [field,origin] of [['reminders',w148],['inbox',w152]])for(const [name,rows] of Object.entries(group(origin[field]))){
   const id=owner(byWorkflow,name),items=group(rows);counts[field]+=Object.keys(items).length;if(nonempty(items))workflow(id)[field]=items;
  }
  for(const [name,view] of Object.entries(group(w148.savedViews))){
   if(!name.startsWith('origin-'))reject('unmapped-private-owner');
   workflow(owner(byWorkflow,name.slice(7))).savedView=view;counts.savedViews++;
  }
  const statuses=own(meta,'statusesByUser')?meta.statusesByUser:{};
  if(!record(statuses)||!Object.values(statuses).every(statusesValid)||own(meta,'statuses')&&!statusesValid(meta.statuses)||own(meta,'statusesUpdatedAt')&&!integer(meta.statusesUpdatedAt))reject('invalid-source-shape');
  for(const name of Object.keys(statuses))owner(byName,name);
  // A legacy global fallback is not one user's private setting. Never guess
  // its intended owner or distribute it when explicit per-owner lists differ.
  if(own(meta,'statuses')&&[...names].some(name=>!own(statuses,name)||!same(meta.statuses,statuses[name]))||own(meta,'statusesUpdatedAt')&&!nonempty(statuses))reject('legacy-status-review');
  for(const [name,list] of Object.entries(statuses)){
   personal(owner(byName,name)).statusSettings={statuses:list,revision:1,updatedAt:meta.statusesUpdatedAt??0};counts.statusSettings++;
  }
  // The caller supplies the exact new shared projection and private branch;
  // unexpected records are mismatches, not overwritten or silently ignored.
  if(!same(expectedRoom,targetRoom))return report('shared-content-mismatch',true,counts);
  if(!same(expectedPrivate,targetPrivate))return report('private-content-mismatch',true,counts);
  return report('content-matched',true,counts);
 }catch(error){return report(reasons.has(error?.message)?error.message:'invalid-inventory',sourceUnchanged);}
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
  if(own(after.meta,'sharedV1'))targetRoom.meta={sharedV1:after.meta.sharedV1};
  if(own(after,'workflowSharedV1'))targetRoom.workflowSharedV1=after.workflowSharedV1;
  if(own(after,'workflowRelationGuardV1'))targetRoom.workflowRelationGuardV1=after.workflowRelationGuardV1;
  for(const key of ['workflowDependencyRevisionV1','workflowDependencyOrderV1'])if(own(after,key)){targetRoom[key]=after[key];delete sourceAfter[key];}
  if(own(after,'scheduleLegacySeriesV1'))targetRoom.scheduleLegacySeriesV1=after.scheduleLegacySeriesV1;
  if(own(after,'taskRefsV1'))targetRoom.taskRefsV1=after.taskRefsV1;
  if(own(after,'taskRefsV1Meta'))targetRoom.taskRefsV1Meta=after.taskRefsV1Meta;
  if(own(after,'taskRecurrenceHistoryV1'))targetRoom.taskRecurrenceHistoryV1=after.taskRecurrenceHistoryV1;
  delete sourceAfter.meta.sharedV1;delete sourceAfter.workflowSharedV1;delete sourceAfter.workflowRelationGuardV1;delete sourceAfter.scheduleLegacySeriesV1;delete sourceAfter.taskRefsV1;delete sourceAfter.taskRefsV1Meta;delete sourceAfter.taskRecurrenceHistoryV1;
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
