import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import * as audit from '../security/native-login-room-readiness-v1.mjs';

const actor='PRIVATE-USER';
const stamps={createdAt:10,createdBy:actor,updatedAt:20,updatedBy:actor,revision:2};
const base=()=>({meta:{users:[actor]},tasks:{t:{...stamps,id:'t',title:'PRIVATE-TITLE',dueDate:'2026-12-20',knowledgeId:'k'}},
 schedules:{s:{...stamps,id:'s',title:'Meeting',startAt:'2026-12-20T01:00:00.000Z',endAt:'2026-12-20T02:00:00.000Z',assignee:actor,category:'IT',location:'',memo:'',relatedTaskId:'t',recurrenceSeriesId:'',recurrenceDate:''}},
 knowledge:{k:{id:'k',taskId:'t',title:'Guide',summary:'',symptom:'',action:'Procedure',checkpoint:'',author:actor,createdAt:10,revision:1}},
 businessMemos:{m:{...stamps,id:'m',title:'Memo',body:'Text',category:'\u305d\u306e\u4ed6',pinned:false,paperColor:'ivory'}},
 taskStarts:{t:{date:'2026-12-16',revision:1,updatedAt:20,updatedBy:actor}}});
const check=input=>audit.auditNativeLoginRoomReadiness(input);

function workflowReferenceFixture(){
 const room=base();
 for(const id of ['u','v','w'])room.tasks[id]={...room.tasks.t,id,knowledgeId:''};
 room.tasks.v.duplicateOf='u';
 room.workflowV148={dependencies:{t:{u:true},w:{u:true}},relations:{u:{t:true},t:{u:true}},reminders:{private:{t:{note:'PRIVATE-REMINDER'}}}};
 room.workflowV152={archives:{v:{archivedAt:30,archivedBy:actor,reason:'duplicate'}},duplicates:{v:{targetId:'u',mergedAt:30,mergedBy:actor}},inbox:{private:{message:{taskId:'t'}}}};
 return room;
}
function workflowStage(room,plan){
 const staged=structuredClone(room);
 for(const key of ['workflowSharedV1','workflowTaskRefsV1'])if(Object.keys(plan[key]).length)staged[key]=structuredClone(plan[key]);
 return staged;
}
test('workflow reference candidate derives exact directed reverse links and excludes private data',()=>{
 const room=workflowReferenceFixture(),snapshot=JSON.stringify(room),p=audit.planInitialWorkflowTaskRefs(room);
 assert.equal(p.status,'CLEAR');assert.equal(p.productionReady,false);assert.deepEqual(p.counts,{dependencies:2,relations:2,duplicates:1,referencedTasks:2});
 assert.deepEqual(p.workflowTaskRefsV1,{t:{relations:{u:true}},u:{dependencies:{t:true,w:true},duplicates:{v:true},relations:{t:true}}});
 assert.deepEqual(p.workflowSharedV1,{dependencies:room.workflowV148.dependencies,relations:room.workflowV148.relations,archives:room.workflowV152.archives,duplicates:room.workflowV152.duplicates});
 assert.doesNotMatch(JSON.stringify(p.workflowTaskRefsV1),/PRIVATE|note|title/);assert.doesNotMatch(JSON.stringify(p.workflowSharedV1),/REMINDER|inbox|message/);
 p.workflowSharedV1.dependencies.t.u=false;assert.equal(JSON.stringify(room),snapshot);
});
test('workflow reference candidate stage rejects omitted, forged, wrong-kind and extra backlinks',()=>{
 const room=workflowReferenceFixture(),plan=audit.planInitialWorkflowTaskRefs(room),stage=workflowStage(room,plan),verify=staged=>audit.verifyWorkflowTaskRefsStage(room,staged);
 const good=verify(stage);assert.equal(good.status,'MATCH');assert.equal(good.productionReady,false);assert.doesNotMatch(JSON.stringify(good),/PRIVATE|REMINDER/);
 for(const mutate of [s=>delete s.workflowTaskRefsV1,s=>delete s.workflowTaskRefsV1.u.dependencies.w,s=>s.workflowTaskRefsV1.u.dependencies.v=true,s=>s.workflowTaskRefsV1.t.relations.u=false,s=>s.workflowTaskRefsV1.u.archives={v:true},s=>s.workflowTaskRefsV1.w={dependencies:{t:true}}]){
  const changed=structuredClone(stage);mutate(changed);const r=verify(changed);assert.equal(r.status,'DIFFERENT');assert.equal(r.issues.workflowIndexMismatch,1);assert.doesNotMatch(JSON.stringify(r),/PRIVATE|REMINDER/);
 }
 for(const [mutate,code] of [[s=>s.workflowSharedV1.dependencies.t.u=false,'sharedWorkflowMismatch'],[s=>s.tasks.t.title='changed','taskContentChanged'],[s=>s.workflowV148.reminders.private.t.note='changed','legacyWorkflowChanged'],[s=>s.meta.users=['other'],'legacyMetadataChanged']]){
  const changed=structuredClone(stage);mutate(changed);assert.equal(verify(changed).issues[code],1);
 }
});
test('workflow reference candidate rejects invalid or already staged graphs with no materialization',()=>{
 for(const mutate of [s=>s.workflowV148.dependencies.u={t:true},s=>delete s.tasks.u,s=>delete s.workflowV148.relations.u,s=>s.workflowV152.duplicates.v.targetId='w',s=>s.workflowTaskRefsV1={},s=>s.workflowSharedV1={},s=>s.meta.sharedV1={},s=>s.tasks.u.id='wrong']){
  const room=workflowReferenceFixture();mutate(room);const p=audit.planInitialWorkflowTaskRefs(room);assert.equal(p.status,'REVIEW');assert.equal(p.productionReady,false);assert.equal(Object.hasOwn(p,'workflowTaskRefsV1'),false);assert.equal(Object.hasOwn(p,'workflowSharedV1'),false);assert.doesNotMatch(JSON.stringify(p),/PRIVATE|REMINDER/);
 }
});
test('workflow reference candidate uses absent empty collections and rejects malformed input',()=>{
 const room=base(),p=audit.planInitialWorkflowTaskRefs(room);
 assert.equal(p.status,'CLEAR');assert.deepEqual(p.workflowTaskRefsV1,{});assert.deepEqual(p.workflowSharedV1,{});
 assert.equal(audit.verifyWorkflowTaskRefsStage(room,structuredClone(room)).status,'MATCH');
 for(const key of ['workflowTaskRefsV1','workflowSharedV1'])assert.equal(audit.verifyWorkflowTaskRefsStage(room,{...structuredClone(room),[key]:{}}).status,'DIFFERENT');
 for(const input of [null,{}, {...base(),tasks:[]},{meta:{users:[]},tasks:{a:{id:'a',self:null}}}]){
  if(input?.tasks?.a)input.tasks.a.self=input.tasks.a;
  assert.equal(audit.planInitialWorkflowTaskRefs(input).status,'INVALID_INPUT');
 }
});

test('workflow inventory accepts canonical legacy and scoped graphs without changing records',()=>{
 const room=base();room.tasks.u={...room.tasks.t,id:'u',knowledgeId:''};room.tasks.v={...room.tasks.t,id:'v',knowledgeId:'',duplicateOf:'u'};
 const graph={dependencies:{t:{u:true}},relations:{t:{u:true},u:{t:true}},archives:{v:{archivedAt:30,archivedBy:actor,reason:'duplicate'}},duplicates:{v:{targetId:'u',mergedAt:30,mergedBy:actor}}};
 room.workflowV148={dependencies:graph.dependencies,relations:graph.relations};room.workflowV152={archives:graph.archives,duplicates:graph.duplicates};
 for(const candidate of [room,{...base(),tasks:room.tasks,workflowSharedV1:{...graph,dependencyRevision:0},workflowDependencyRevisionV1:{revision:0,slot:'b',taskId:'',peerId:'',linked:false},workflowDependencyOrderV1:{b:{incoming:{u:{t:true}},ranks:{t:0,u:1}}}}]){
  const input=JSON.parse(JSON.stringify(candidate)),snapshot=JSON.stringify(input),r=check(input);assert.equal(r.status,'CLEAR');assert.equal(r.productionReady,false);assert.deepEqual(r.issues,{});assert.equal(JSON.stringify(input),snapshot);
 }
});
test('workflow inventory detects cycles, asymmetry, orphan references and malformed edges',()=>{
 const room=base();room.tasks.u={...room.tasks.t,id:'u',knowledgeId:''};
 room.workflowV148={dependencies:{t:{u:true,missing:true},u:{t:true},ghost:{t:true}},relations:{t:{u:true,t:true,ghost:false}}};
 const r=check(room);assert.equal(r.status,'REVIEW');assert.equal(r.issues.workflowDependencyCycle,1);assert.equal(r.issues.asymmetricWorkflowRelation,1);assert.equal(r.issues.orphanWorkflowSource,1);assert.equal(r.issues.orphanWorkflowTarget,1);assert.equal(r.issues.invalidWorkflowEdge,2);
 assert.doesNotMatch(JSON.stringify(r),/PRIVATE|ghost|missing/);
});
test('workflow inventory reviews broken duplicate metadata and invalid archive claims',()=>{
 const room=base();room.tasks.u={...room.tasks.t,id:'u',knowledgeId:'',duplicateOf:'t'};room.tasks.v={...room.tasks.t,id:'v',knowledgeId:'',duplicateOf:'u'};
 room.workflowSharedV1={dependencies:[],duplicates:{u:{targetId:'t',mergedAt:30,mergedBy:actor},v:{targetId:'u',mergedAt:30,mergedBy:actor}},archives:{u:{archivedAt:30,archivedBy:actor,reason:'manual'},v:{archivedAt:30,archivedBy:actor,reason:'duplicate'},ghost:{archivedAt:0,archivedBy:actor,reason:'manual'}}};
 const r=check(room);assert.equal(r.status,'REVIEW');assert.equal(r.issues.invalidWorkflowCollection,1);assert.equal(r.issues.workflowDuplicateMismatch,1);assert.equal(r.issues.workflowDuplicateChain,1);assert.equal(r.issues.orphanWorkflowArchive,1);assert.equal(r.issues.invalidWorkflowArchive,1);assert.equal(check({...base(),workflowSharedV1:{archives:{t:{reason:'duplicate',archivedAt:30,archivedBy:actor}}}}).issues.workflowDuplicateMismatch,1);
});

test('consistent room reports clear selected checks but never authorizes production',()=>{
 const room=base(),before=JSON.stringify(room),result=check(room);
 assert.equal(result.status,'CLEAR');assert.equal(result.productionReady,false);assert.deepEqual(result.issues,{});
 assert.deepEqual(result.counts,{tasks:1,schedules:1,knowledge:1,businessMemos:1,taskStarts:1,knowledgeDeletionV1:0,scheduleDeletionV1:0,memoDeletionV1:0});
 assert.equal(JSON.stringify(room),before);
 const empty=check({meta:{users:[actor]}});assert.equal(empty.status,'CLEAR');assert.equal(empty.productionReady,false);
});
test('noncanonical keys, record ID mismatches and unusable revisions are counted',()=>{
 const room=base();room.tasks.t.revision=0;room.schedules.s.id='wrong';room.knowledge.k.revision='1';room.businessMemos.m.revision=Number.MAX_SAFE_INTEGER;
 room.tasks['unsafe key']={...room.tasks.t,id:'unsafe key',revision:1,knowledgeId:''};
 const r=check(room);assert.equal(r.status,'REVIEW');assert.equal(r.issues.invalidId,2);assert.equal(r.issues.invalidRevision,3);
});
test('invalid actual calendar dates, reversed dates and orphan starts require review',()=>{
 const room=base();room.tasks.t.dueDate='2026-12-10';room.taskStarts.extra={...room.taskStarts.t,date:'2026-02-30'};
 room.schedules.s.endAt='2026-12-20T00:00:00.000Z';room.schedules.s.recurrenceDate='2026-02-30';
 const r=check(room);assert.equal(r.issues.invalidDate,2);assert.equal(r.issues.reversedDate,2);assert.equal(r.issues.orphanStart,1);assert.equal(r.issues.incompleteSeries,1);
});
test('reciprocal knowledge links, duplicate backlinks and dangling task references are reviewed',()=>{
 const room=base();room.knowledge.k2={...room.knowledge.k,id:'k2'};
 room.tasks.t2={...room.tasks.t,id:'t2',nextRecurringTaskId:'missing',recurringParentId:'t2'};
 room.schedules.s.relatedTaskId='missing';
 const r=check(room);assert.equal(r.issues.knowledgeMismatch,2);assert.equal(r.issues.duplicateKnowledge,2);assert.equal(r.issues.danglingTaskLink,3);
});
test('valid historical fences may refer to deleted tasks but cannot overlap a live ID',()=>{
 const room=base();room.knowledgeDeletionV1={old:{knowledgeRevision:1,taskId:'old-task',taskRevision:2,deletedBy:actor,deletedAt:40}};
 room.scheduleDeletionV1={old:{scheduleRevision:1,deletedBy:actor,deletedAt:40}};
 assert.equal(check(room).status,'CLEAR');
 room.memoDeletionV1={m:{memoRevision:1,deletedBy:actor,deletedAt:40}};
 room.knowledgeDeletionV1.old.taskRevision=-1;room.scheduleDeletionV1.old.extra=true;
 const r=check(room);assert.equal(r.issues.fenceCollision,1);assert.equal(r.issues.invalidFence,2);
});
test('missing required fields, immutable metadata and inconsistent formatting are detected without exposing values',()=>{
 const room=base();delete room.schedules.s.location;delete room.knowledge.k.author;room.businessMemos.m.bodyFormat={text:'PRIVATE-BODY',runs:[{start:0,end:1}]};room.tasks.t.createdAt='10';room.businessMemos.m.extra='PRIVATE-EXTRA';
 const r=check(room);assert.equal(r.issues.requiredShape,3);assert.equal(r.issues.invalidFormat,1);assert.equal(r.issues.unknownFields,1);
 assert.doesNotMatch(JSON.stringify(r),/PRIVATE|Meeting|Procedure/);
});
test('whole database, malformed collections and cyclic input cannot appear clean',()=>{
 for(const input of [null,{},[],{rooms:{a:base()}},{meta:{users:[]},tasks:[]},{meta:{users:[]},tasks:{t:'secret'}}])assert.notEqual(check(input).status,'CLEAR');
 const cyclic=base();cyclic.tasks.t.self=cyclic;assert.equal(check(cyclic).status,'INVALID_INPUT');
});
test('read-only CLI returns counts and safe exit codes, never raw content or filenames',()=>{
 const root=mkdtempSync(join(tmpdir(),'wb-room-audit-'));
 try{
  const file=join(root,'PRIVATE-FILENAME.json'),entry=new URL('../security/native-login-room-readiness-v1.mjs',import.meta.url);
  const run=(...args)=>spawnSync(process.execPath,[fileURLToPath(entry),...args],{encoding:'utf8'});
  const room=base();writeFileSync(file,JSON.stringify(room));const original=readFileSync(file);
  const good=run('--audit-room',file);assert.equal(good.status,0);assert.equal(JSON.parse(good.stdout).status,'CLEAR');assert.deepEqual(readFileSync(file),original);
  room.tasks.t.revision=0;writeFileSync(file,JSON.stringify(room));const review=run('--audit-room',file);assert.equal(review.status,2);assert.equal(JSON.parse(review.stdout).status,'REVIEW');
  writeFileSync(file,'{PRIVATE-PARSE-ERROR');const bad=run('--audit-room',file);assert.equal(bad.status,2);assert.equal(JSON.parse(bad.stdout).status,'INVALID_INPUT');
  for(const r of [good,review,bad,run('--audit-room',file+'-missing'),run('--unexpected',file)])assert.doesNotMatch(r.stdout+r.stderr,/PRIVATE|wb-room-audit-/);
 }finally{rmSync(root,{recursive:true,force:true});}
});

test('workflow relation witness inventory accepts migrated, live and historical empty states',()=>{
 const room=base();room.tasks.u={...room.tasks.t,id:'u',knowledgeId:''};room.tasks.v={...room.tasks.t,id:'v',knowledgeId:''};
 const shared={relations:{t:{u:true},u:{t:true}}};
 const witness={revision:2,taskId:'t',peerId:'u',linked:true,empty:false};
 for(const state of [
  {workflowSharedV1:shared},
  {workflowSharedV1:{...shared,relationRevision:2},workflowRelationRevisionV1:witness},
  {workflowSharedV1:{...shared,relationRevision:3},workflowRelationRevisionV1:{...witness,revision:3,peerId:'v',linked:false}},
  {workflowRelationRevisionV1:{...witness,linked:false,empty:true}}
 ]){
  const input={...structuredClone(room),...structuredClone(state)},before=JSON.stringify(input),r=check(input);
  assert.equal(r.status,'CLEAR',JSON.stringify(r.issues));assert.equal(r.productionReady,false);
  assert.equal(JSON.stringify(input),before);
 }
 // The last unlink witness is historical rather than a live task reference.
 const historical={...room,workflowRelationRevisionV1:{revision:3,taskId:'deleted-a',peerId:'deleted-b',linked:false,empty:true}};
 assert.equal(check(historical).status,'CLEAR');
});

test('workflow relation witness inventory detects stale, forged and malformed restored state',()=>{
 const room=base();room.tasks.u={...room.tasks.t,id:'u',knowledgeId:''};
 room.workflowSharedV1={relations:{t:{u:true},u:{t:true}},relationRevision:2};
 room.workflowRelationRevisionV1={revision:2,taskId:'t',peerId:'u',linked:true,empty:false};
 for(const [mutate,code] of [
  [s=>delete s.workflowRelationRevisionV1,'workflowRelationRevisionMismatch'],
  [s=>delete s.workflowSharedV1.relationRevision,'workflowRelationRevisionMismatch'],
  [s=>s.workflowSharedV1.relationRevision=1,'workflowRelationRevisionMismatch'],
  [s=>s.workflowRelationRevisionV1.empty=true,'workflowRelationRevisionMismatch'],
  [s=>s.workflowRelationRevisionV1.linked=false,'workflowRelationWitnessMismatch'],
  [s=>s.workflowRelationRevisionV1.peerId='missing','workflowRelationWitnessMismatch'],
  [s=>s.workflowRelationRevisionV1.revision=1.5,'invalidWorkflowRelationWitness'],
  [s=>s.workflowRelationRevisionV1.extra=true,'invalidWorkflowRelationWitness'],
  [s=>s.workflowSharedV1.unknown={private:'SECRET'},'unknownSharedWorkflowCollection'],
  [s=>delete s.workflowSharedV1.relations,'workflowRelationRevisionMismatch']
 ]){
  const input=structuredClone(room);mutate(input);const before=JSON.stringify(input),r=check(input);
  assert.equal(r.status,'REVIEW');assert.equal(r.issues[code],1,JSON.stringify(r.issues));
  assert.equal(r.productionReady,false);assert.equal(JSON.stringify(input),before);
  assert.doesNotMatch(JSON.stringify(r),/SECRET|missing/);
 }
});
