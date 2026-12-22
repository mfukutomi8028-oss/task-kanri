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

test('workflow inventory accepts canonical legacy and scoped graphs without changing records',()=>{
 const room=base();room.tasks.u={...room.tasks.t,id:'u',knowledgeId:''};room.tasks.v={...room.tasks.t,id:'v',knowledgeId:'',duplicateOf:'u'};
 const graph={dependencies:{t:{u:true}},relations:{t:{u:true},u:{t:true}},archives:{v:{archivedAt:30,archivedBy:actor,reason:'duplicate'}},duplicates:{v:{targetId:'u',mergedAt:30,mergedBy:actor}}};
 room.workflowV148={dependencies:graph.dependencies,relations:graph.relations};room.workflowV152={archives:graph.archives,duplicates:graph.duplicates};
 for(const candidate of [room,{...base(),tasks:room.tasks,workflowSharedV1:graph}]){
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
