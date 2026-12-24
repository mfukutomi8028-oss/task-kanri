import test from 'node:test';
import assert from 'node:assert/strict';
import * as migration from '../security/native-login-migration-reconcile-v1.mjs';

function fixture(){
  const sourceBefore={
    tasks:{a:{id:'a',title:'Synthetic task',revision:2,comments:[{body:'Synthetic comment'}],extension:{keep:true}},b:{id:'b',revision:1,status:'\u5b8c\u4e86',duplicateOf:'a'}},
    schedules:{s:{id:'s',relatedTaskId:'a',revision:1}},knowledge:{k:{id:'k',taskId:'a'}},businessMemos:{m:{id:'m',body:'Synthetic memo'}},taskStarts:{a:{date:'2026-12-01',revision:1}},
    todos:{ta:{id:'ta',owner:'Alice',text:'Synthetic private A',memo:'',completed:false,completedAt:0,order:1,revision:1,createdAt:5,updatedAt:6},tb:{id:'tb',owner:'Bob',text:'Synthetic private B',memo:'',completed:false,completedAt:0,order:2,revision:1,createdAt:5,updatedAt:6}},
    personalStickyNotes:{u_416c696365:{sa:{id:'sa',body:'Synthetic sticky A'}},u_426f62:{sb:{id:'sb',body:'Synthetic sticky B'}}},
    workflowV148:{dependencies:{a:{b:true}},relations:{a:{b:true},b:{a:true}},reminders:{Alice:{a:{at:100,note:'Synthetic reminder'}}},savedViews:{'origin-Alice':{taskLayout:'board',updatedAt:100}}},
    workflowV152:{archives:{a:{archivedAt:101,archivedBy:'Alice',reason:'manual'},b:{archivedAt:102,archivedBy:'Bob',reason:'duplicate'}},duplicates:{b:{targetId:'a',mergedAt:102,mergedBy:'Bob'}},inbox:{Bob:{n:{taskId:'a',body:'Synthetic inbox',readAt:50}}}},
    meta:{users:['Alice','Bob'],categories:['IT'],userColors:{Alice:'#123456'},roomName:'Synthetic room',usersUpdatedAt:99,_revisions:{users:2},statusesByUser:{Alice:['Open','\u5b8c\u4e86'],Bob:['Open','\u5b8c\u4e86']},statuses:['Open','\u5b8c\u4e86'],statusesUpdatedAt:88}
  };
  const targetRoom={
    workflowRelationGuardV1:true,
    taskRefsV1:{a:{schedules:{s:true},duplicates:{b:true}}},
    taskRefsV1Meta:{version:1,complete:true,initialTaskCount:2,initialScheduleCount:1,initialLinkedSchedules:1,initialLinkedTaskReferences:1},
    taskRecurrenceHistoryV1:{version:1,complete:false,partialDeleteGuardComplete:true,partialDeleteProtected:{a:true,b:true},protected:{a:true,b:true}},
    tasks:structuredClone(sourceBefore.tasks),schedules:structuredClone(sourceBefore.schedules),knowledge:structuredClone(sourceBefore.knowledge),businessMemos:structuredClone(sourceBefore.businessMemos),taskStarts:structuredClone(sourceBefore.taskStarts),
    meta:{sharedV1:{users:{n_alice:{name:'Alice',position:0},n_bob:{name:'Bob',position:1}},categories:{n_it:{name:'IT',position:0}},userColors:{n_alice:{name:'Alice',color:'#123456'}},roomName:'Synthetic room',usersUpdatedAt:99,_revisions:{users:2}}},
    workflowDependencyRevisionV1:{revision:0,slot:'b',taskId:'',peerId:'',linked:false},workflowDependencyOrderV1:{b:{incoming:{b:{a:true}},ranks:{a:0,b:1}}},
    workflowSharedV1:{dependencyRevision:0,dependencies:{a:{b:true}},relations:{a:{b:true},b:{a:true}},archives:{a:{archivedAt:101,archivedBy:'Alice',reason:'manual'},b:{archivedAt:102,archivedBy:'Bob',reason:'duplicate'}},duplicates:{b:{targetId:'a',mergedAt:102,mergedBy:'Bob'}}}
  };
  const targetPrivate={uidA:{todos:{ta:structuredClone(sourceBefore.todos.ta)},stickyNotes:{sa:{id:'sa',body:'Synthetic sticky A'}},statusSettings:{statuses:['Open','\u5b8c\u4e86'],revision:1,updatedAt:88},workflowV1:{reminders:{a:{at:100,note:'Synthetic reminder'}},savedView:{taskLayout:'board',taskGrouping:'status',columnSort:{key:'due',direction:'asc',secondaryKey:'priority',secondaryDirection:'asc'},updatedAt:100}}},uidB:{todos:{tb:structuredClone(sourceBefore.todos.tb)},stickyNotes:{sb:{id:'sb',body:'Synthetic sticky B'}},statusSettings:{statuses:['Open','\u5b8c\u4e86'],revision:1,updatedAt:88},workflowV1:{inbox:{n:{taskId:'a',body:'Synthetic inbox',readAt:50}}}}};
  return {sourceBefore,sourceAfter:structuredClone(sourceBefore),targetRoom,targetPrivate,mappings:[{displayName:'Alice',uid:'uidA'},{displayName:'Bob',uid:'uidB'}]};
}
const inspect=f=>{assert.equal(typeof migration.verifyNativeLoginMigration,'function','native migration verifier missing');return migration.verifyNativeLoginMigration(f);};
const changeSource=(f,fn)=>{fn(f.sourceBefore);f.sourceAfter=structuredClone(f.sourceBefore);return f;};
function matched(f){const r=inspect(f);assert.equal(r.reason,'content-matched');assert.equal(r.sourceUnchanged,true);assert.equal(r.contentMatched,true);assert.equal(r.result,'NO_GO');return r;}
function rejected(f,reason){const r=inspect(f);assert.equal(r.result,'NO_GO');assert.equal(r.contentMatched,false);assert.equal(r.reason,reason);return r;}
test('reconciles all supported exact record partitions and encoded shared metadata without mutation',()=>{
  const f=fixture(),before=structuredClone(f),r=matched(f);
  assert.deepEqual(r.counts,{users:2,tasks:2,schedules:1,knowledge:1,businessMemos:1,taskStarts:1,todos:2,stickyNotes:2,dependencies:1,relations:2,archives:2,duplicates:1,reminders:1,inbox:1,savedViews:1,statusSettings:2,retainedOwners:0,retainedRecords:0,deletedTaskWorkflowRows:0,deletedTaskReceipts:0});
  assert.deepEqual(f,before);
});
test('checks source stability before accepting target',()=>{
  const f=fixture();f.sourceAfter.tasks.a.comments[0].body='Changed';const r=rejected(f,'source-changed');assert.equal(r.sourceUnchanged,false);
});
test('shared comparison detects missing history, graph and unknown extension changes',()=>{
  for(const change of [v=>delete v.tasks.a.comments,v=>v.tasks.a.extension.keep=false,v=>delete v.workflowSharedV1.relations.b,v=>v.schedules.s.relatedTaskId='b',v=>v.meta.sharedV1.users.n_alice.position=1]){const f=fixture();change(f.targetRoom);rejected(f,'shared-content-mismatch');}
});
test('UID partitions reject cross-owner data, omitted records and unexpected target data',()=>{
  for(const change of [v=>{v.uidB.todos.ta=v.uidA.todos.ta;delete v.uidA.todos.ta;},v=>delete v.uidA.stickyNotes.sa,v=>v.uidB.workflowV1.inbox.n.readAt=0,v=>v.uidA.workflowV1.savedView.updatedAt=0,v=>v.uidC={todos:{}},v=>v.uidA.todoPromotions={unexpected:true}]){const f=fixture();change(f.targetPrivate);rejected(f,'private-content-mismatch');}
});
test('one-to-one exact explicit mapping is required, not inferred from matching names',()=>{
  for(const change of [v=>v.pop(),v=>{v[1].uid='uidA';},v=>{v[1].displayName='Alice';},v=>v.push({displayName:'Unknown',uid:'uidC'}),v=>{v[0].uid='a/b';}]){const f=fixture();change(f.mappings);rejected(f,'invalid-identity-mapping');}
});
test('does not silently discard unknown source collections, workflow keys or owners',()=>{
  const cases=[[v=>v.unlisted={x:true},'unsupported-source-field'],[v=>v.workflowV148.otherSettings={x:true},'unsupported-source-field'],[v=>v.meta.extra='value','unsupported-source-field'],[v=>v.todos.ta.owner='Unknown','unmapped-private-owner'],[v=>v.personalStickyNotes.u_556e6b6e6f776e={x:{id:'x'}},'unmapped-private-owner'],[v=>v.workflowV152.inbox.Unknown={x:{id:'x'}},'unmapped-private-owner']];
  for(const [change,reason] of cases)rejected(changeSource(fixture(),change),reason);
});
test('statuses follow the published reader: own list first, room-wide list only while no own list exists',()=>{
  // Every save of the published board writes both lists and their revisions.
  const saved=changeSource(fixture(),v=>{v.meta.statusesByUser.Bob=['Different','\u5b8c\u4e86'];v.meta.statuses=['Last edited','\u5b8c\u4e86'];Object.assign(v.meta._revisions,{statusesByUser:4,statuses:4,statusesUpdatedAt:4});});
  saved.targetPrivate.uidB.statusSettings.statuses=['Different','\u5b8c\u4e86'];matched(saved);
  const onlyAlice=changeSource(fixture(),v=>delete v.meta.statusesByUser.Bob);delete onlyAlice.targetPrivate.uidB.statusSettings;assert.equal(matched(onlyAlice).counts.statusSettings,1);
  const early=changeSource(fixture(),v=>{delete v.meta.statusesByUser;v.meta.statuses=['Shared','\u5b8c\u4e86'];});
  for(const uid of ['uidA','uidB'])early.targetPrivate[uid].statusSettings.statuses=['Shared','\u5b8c\u4e86'];matched(early);
});
test('a sticky note owned by its name key moves to the UID, and any other owner is reviewed',()=>{
  const f=changeSource(fixture(),v=>{v.personalStickyNotes.u_416c696365.sa.ownerUid='u_416c696365';});
  f.targetPrivate.uidA.stickyNotes.sa.ownerUid='uidA';matched(f);
  assert.equal(f.sourceBefore.personalStickyNotes.u_416c696365.sa.ownerUid,'u_416c696365');
  for(const other of ['u_426f62','uidB',''])rejected(changeSource(fixture(),v=>{v.personalStickyNotes.u_416c696365.sa.ownerUid=other;}),'sticky-owner-review');
});
test('records of a former member need an explicit null decision and stay in the legacy location',()=>{
  const left=()=>changeSource(fixture(),v=>{v.todos.old={id:'old',owner:'Former',text:'Synthetic old'};v.personalStickyNotes.u_466f726d6572={x:{id:'x'}};v.meta.statusesByUser.Former=['Open','\u5b8c\u4e86'];v.workflowV152.inbox.Former={x:{taskId:'a'}};});
  rejected(left(),'unmapped-private-owner');
  const f=left();f.mappings.push({displayName:'Former',uid:null});const r=matched(f);
  assert.equal(r.counts.retainedOwners,1);assert.equal(r.counts.retainedRecords,4);
  const account=left();account.mappings.push({displayName:'Former',uid:'uidC'});rejected(account,'invalid-identity-mapping');
  // A current member may also have no account; their row must still exist.
  const none=fixture();none.mappings[1].uid=null;delete none.targetPrivate.uidB;assert.equal(matched(none).counts.retainedOwners,1);
});
test('unreadable leftovers are counted, and fields that an early version omitted get the reader default',()=>{
  const f=changeSource(fixture(),v=>{v.workflowV148.savedViews.custom={taskLayout:'list'};v.todos.nobody={id:'nobody',owner:'',text:'Synthetic'};delete v.todos.ta.memo;delete v.todos.ta.revision;});
  f.targetPrivate.uidA.todos.ta.revision=0;assert.equal(matched(f).counts.retainedRecords,2);
});
test('rows and recurrence links of tasks deleted before the cutover do not block or enter the formal destination',()=>{
  const f=changeSource(fixture(),v=>{
    Object.assign(v.tasks.a,{recurrence:'weekly',nextRecurringTaskId:'gone',recurrenceRule:{seriesId:'a'}});
    v.taskStarts.gone={date:'2026-12-02',revision:3};
    v.workflowV148.relations.a.gone=true;v.workflowV148.relations.gone={a:true};v.workflowV148.dependencies.gone={a:true};v.workflowV152.archives.gone={archivedAt:1,archivedBy:'Bob',reason:'manual'};
  });
  Object.assign(f.targetRoom,{tasks:structuredClone(f.sourceBefore.tasks),taskStarts:structuredClone(f.sourceBefore.taskStarts),
    taskDeletionV1:{gone:{actorUid:'pre-cutover',deletedBy:'\u79fb\u884c\u524d',deletedAt:1,taskRevision:1,startRevision:3,knowledgeId:'',knowledgeRevision:0,recurrenceSeriesId:'a'}}});
  f.targetRoom.taskRefsV1.a.tasks={a:{recurrenceSeriesId:true}};f.targetRoom.taskRefsV1.gone={tasks:{a:{nextRecurringTaskId:true}}};
  f.targetRoom.taskRefsV1Meta.initialLinkedTaskReferences=migration.planNativeLoginStage({room:f.sourceBefore,mappings:f.mappings}).derived.taskRefsV1Meta.initialLinkedTaskReferences;
  const r=matched(f);assert.equal(r.counts.deletedTaskWorkflowRows,4);assert.equal(r.counts.deletedTaskReceipts,1);
});
test('the staging plan adds only formal paths and is accepted by the independent export comparison',()=>{
  const f=fixture(),before=structuredClone(f.sourceBefore),plan=migration.planNativeLoginStage({room:f.sourceBefore,mappings:f.mappings});
  assert.deepEqual(f.sourceBefore,before);assert.deepEqual(plan.privateData,f.targetPrivate);
  const {meta,...rest}=plan.derived;assert.deepEqual(Object.keys(meta),['sharedV1']);assert.equal(Object.keys(rest).every(k=>migration.derivedPaths.includes(k)),true);
  assert.equal(migration.verifyNativeLoginRoomExports({before,after:plan.room,privateAfter:plan.privateData,mappings:f.mappings}).contentMatched,true);
});
test('canonical Japanese owner labels use the original sticky and workflow keys',()=>{
  const f=fixture();changeSource(f,v=>{v.meta.users[0]='\u798f';v.todos.ta.owner='\u798f';delete v.meta.userColors;delete v.meta.statuses;v.meta.statusesByUser['\u798f']=v.meta.statusesByUser.Alice;delete v.meta.statusesByUser.Alice;v.personalStickyNotes.u_e7a68f=v.personalStickyNotes.u_416c696365;delete v.personalStickyNotes.u_416c696365;v.workflowV148.reminders['\u798f']=v.workflowV148.reminders.Alice;delete v.workflowV148.reminders.Alice;v.workflowV148.savedViews['origin-\u798f']=v.workflowV148.savedViews['origin-Alice'];delete v.workflowV148.savedViews['origin-Alice'];});
  f.mappings[0].displayName='\u798f';f.targetPrivate.uidA.todos.ta.owner='\u798f';delete f.targetRoom.meta.sharedV1.userColors;delete f.targetRoom.meta.sharedV1.users.n_alice;f.targetRoom.meta.sharedV1.users['n_\u798f']={name:'\u798f',position:0};matched(f);
});
test('incompatible source labels, encoded collisions and malformed data fail closed',()=>{
  const f=changeSource(fixture(),v=>v.meta.users.push('alice'));f.mappings.push({displayName:'alice',uid:'uidC'});rejected(f,'invalid-shared-metadata');
  for(const change of [v=>v.tasks.a=null,v=>v.workflowV148.reminders.Alice=[],v=>v.meta.statusesUpdatedAt=-1,v=>v.meta.statusesByUser.Alice=['Open','Open','\u5b8c\u4e86']])rejected(changeSource(fixture(),change),'invalid-source-shape');
  const g=fixture();g.sourceBefore.tasks.a.bad=Infinity;rejected(g,'invalid-inventory');
});
test('report never includes identifiers, names, text, hashes or copied data',()=>{
  const f=fixture();for(const report of [matched(f),rejected(changeSource(fixture(),v=>v.todos.ta.owner='Unknown'),'unmapped-private-owner')]){const s=JSON.stringify(report);for(const term of ['Alice','Bob','uidA','uidB','Synthetic','Unknown','sourceBefore','targetPrivate','u_416c696365'])assert.equal(s.includes(term),false);}
});
test('empty private data stays absent rather than manufacturing empty UID records',()=>{
  const f=changeSource(fixture(),v=>{delete v.todos;delete v.personalStickyNotes;delete v.workflowV148.reminders;delete v.workflowV148.savedViews;delete v.workflowV152.inbox;delete v.meta.statuses;delete v.meta.statusesByUser;delete v.meta.statusesUpdatedAt;});f.targetPrivate={};matched(f);
});

test('legacy workflow-key collisions are rejected even when stable shared label keys differ',()=>{
  const f=changeSource(fixture(),v=>{v.meta.users=['A.B','A-B'];});f.mappings=[{displayName:'A.B',uid:'uidA'},{displayName:'A-B',uid:'uidB'}];rejected(f,'invalid-identity-mapping');
});
test('canonical templates use the existing stable-key codec and preserve every field and order',()=>{
  const t={id:'sample',name:'Example',title:'Example task',priority:'\u4e2d',category:'IT',tags:'A',description:'Synthetic description',checklist:'Synthetic checklist'};
  const f=changeSource(fixture(),v=>{v.meta.taskTemplates=[t];});f.targetRoom.meta.sharedV1.taskTemplates={t_sample:{...t,position:0}};matched(f);
  f.targetRoom.meta.sharedV1.taskTemplates.t_sample.checklist='';rejected(f,'shared-content-mismatch');
});

// Exports of the actual same-room layout: the old paths are retained until
// cutover, and only the explicit derived target paths are excluded from source comparison.
function exportsFixture(){
 const f=fixture(),after=structuredClone(f.sourceAfter);
 after.meta.sharedV1=structuredClone(f.targetRoom.meta.sharedV1);
 after.workflowSharedV1=structuredClone(f.targetRoom.workflowSharedV1);
 after.workflowRelationGuardV1=f.targetRoom.workflowRelationGuardV1;for(const key of ['workflowDependencyRevisionV1','workflowDependencyOrderV1'])after[key]=structuredClone(f.targetRoom[key]);
 after.taskRefsV1=structuredClone(f.targetRoom.taskRefsV1);after.taskRefsV1Meta=structuredClone(f.targetRoom.taskRefsV1Meta);after.taskRecurrenceHistoryV1=structuredClone(f.targetRoom.taskRecurrenceHistoryV1);
 return {before:f.sourceBefore,after,privateAfter:f.targetPrivate,mappings:f.mappings};
}
const exportsInspect=input=>{assert.equal(typeof migration.verifyNativeLoginRoomExports,'function','raw export verifier missing');return migration.verifyNativeLoginRoomExports(input);};
test('raw same-room exports can be reconciled without manually filtering or deleting legacy paths',()=>{
 const input=exportsFixture(),before=structuredClone(input);const result=exportsInspect(input);
 assert.equal(result.contentMatched,true);assert.equal(result.result,'NO_GO');assert.deepEqual(input,before);
});
test('raw export comparison never hides unexpected legacy fields or overwritten old source data',()=>{
 for(const change of [v=>v.after.unknown={data:true},v=>delete v.after.todos,v=>v.after.meta.statuses[0]='Changed']){const f=exportsFixture();change(f);assert.equal(exportsInspect(f).reason,'source-changed');}
 const f=exportsFixture();delete f.after.meta.sharedV1;assert.equal(exportsInspect(f).reason,'shared-content-mismatch');
});

import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const cli=fileURLToPath(new URL('../security/native-login-migration-reconcile-v1.mjs',import.meta.url));
test('offline CLI reads four local exports and reports only the sanitized comparison',()=>{
 const dir=mkdtempSync(join(tmpdir(),'native-migration-test-'));
 try{
  const f=exportsFixture();const files=Object.values(f).map((value,i)=>{const path=join(dir,i+'.json');writeFileSync(path,JSON.stringify(value),'utf8');return path;});
  const run=()=>spawnSync(process.execPath,[cli,'--offline-compare',...files],{encoding:'utf8'});
  const ok=run();assert.equal(ok.status,0);assert.equal(ok.stderr,'');assert.deepEqual(JSON.parse(ok.stdout),exportsInspect(f));
  f.privateAfter.uidB.workflowV1.inbox.n.readAt=0;writeFileSync(files[2],JSON.stringify(f.privateAfter));const bad=run();assert.equal(bad.status,2);assert.equal(JSON.parse(bad.stdout).reason,'private-content-mismatch');assert.equal(bad.stderr,'');assert.equal(bad.stdout.includes('Synthetic'),false);
  rmSync(files[2]);const missing=run();assert.equal(missing.status,2);assert.equal(JSON.parse(missing.stdout).reason,'invalid-inventory');assert.equal(missing.stderr,'');assert.equal(missing.stdout.includes(dir),false);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
