import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import * as review from '../security/native-login-migration-review-v1.mjs';

const member=(displayName,approved=true,role='editor')=>({displayName,approved,role});
function fixture(){
 const mappings=[{displayName:'Alice',uid:'uidA'},{displayName:'Bob',uid:'uidB'}];
 const todo={id:'todo',owner:'Alice',text:'SYNTHETIC-PRIVATE-TODO',memo:'',completed:false,completedAt:0,order:1,revision:2,createdAt:10,updatedAt:20};
 const part={revision:1,updatedAt:20};
 const sticky={schemaVersion:1,id:'note',ownerUid:'uidB',roomId:'room-a',createdAt:10,updatedAt:20,content:{...part,text:'SYNTHETIC-PRIVATE-NOTE'},appearance:{...part,color:'ivory'},layout:{...part,x:0,y:0,width:220,height:160,zIndex:0},mobile:{...part,order:0}};
 const reminder={at:50,note:'SYNTHETIC-REMINDER',updatedAt:20};
 const view={taskLayout:'board',taskGrouping:'status',columnSort:{key:'due',direction:'asc',secondaryKey:'none',secondaryDirection:'asc'},updatedAt:20};
 const room={meta:{users:['Alice','Bob'],categories:['IT'],statusesByUser:{Alice:['Open','\u5b8c\u4e86']},statusesUpdatedAt:20},tasks:{t:{id:'t',title:'SYNTHETIC-TASK',dueDate:'2026-12-20',revision:2,createdBy:'Alice',updatedBy:'Alice',createdAt:10,updatedAt:20}},todos:{todo},personalStickyNotes:{u_426f62:{note:sticky}},workflowV148:{reminders:{Alice:{t:reminder}},savedViews:{'origin-Bob':view}},workflowV152:{archives:{t:{archivedAt:20,archivedBy:'Alice',reason:'manual'}}}};
 const before={roomId:'room-a',room,privateData:null,access:{uidA:member('Alice'),old:member('Former',false)}};
 const staged=structuredClone(before);
 staged.room.meta.sharedV1={users:{n_alice:{name:'Alice',position:0},n_bob:{name:'Bob',position:1}},categories:{n_it:{name:'IT',position:0}}};
 staged.room.workflowRelationGuardV1=true;
 staged.room.workflowSharedV1={archives:{t:{archivedAt:20,archivedBy:'Alice',reason:'manual'}}};
 staged.room.taskRefsV1Meta={version:1,complete:true,initialTaskCount:1,initialScheduleCount:0,initialLinkedSchedules:0,initialLinkedTaskReferences:0};
 staged.room.taskRecurrenceHistoryV1={version:1,complete:false,partialDeleteGuardComplete:true,protected:{t:true}};
 staged.privateData={uidA:{todos:{todo:structuredClone(todo)},statusSettings:{statuses:['Open','\u5b8c\u4e86'],revision:1,updatedAt:20},workflowV1:{reminders:{t:structuredClone(reminder)}}},uidB:{stickyNotes:{note:structuredClone(sticky)},workflowV1:{savedView:structuredClone(view)}}};
 staged.access.uidB=member('Bob',true,'viewer');
 return {before,staged,restored:JSON.parse(JSON.stringify(staged)),mappings};
}
const inspect=input=>review.reviewNativeLoginMigration(input);
const preflight=before=>review.reviewNativeLoginPreflight(before);
const noLeak=r=>assert.doesNotMatch(JSON.stringify(r),/SYNTHETIC|Alice|Bob|Former|uidA|uidB|room-a/);

test('one staged migration review combines the real source, private, reconciliation and restore checks',()=>{
 const input=fixture(),original=structuredClone(input);const result=inspect(input);
 assert.equal(result.status,'CLEAR');assert.equal(result.productionReady,false);
 assert.equal(result.checks.preflight.status,'CLEAR');assert.equal(result.checks.roomIdentity.status,'MATCH');
 assert.equal(result.checks.accessPreservation.status,'MATCH');assert.equal(result.checks.migration.contentMatched,true);
 assert.equal(result.checks.stagedShared.status,'CLEAR');assert.equal(result.checks.stagedPrivate.status,'CLEAR');assert.equal(result.checks.restore.status,'MATCH');
 assert.deepEqual(result.checks.stagedPrivate.counts,{mappedUsers:2,privateUsers:2,todos:1,stickyNotes:1,statusSettings:1,promotionReceipts:0,savedViews:1,reminders:1,inbox:0});
 assert.deepEqual(input,original);noLeak(result);
});
test('preflight rejects populated or already initialized destinations without treating them as fresh migration',()=>{
 assert.equal(preflight(fixture().before).status,'CLEAR');
 for(const change of [s=>s.privateData={uidA:{todos:{todo:{id:'todo'}}}},s=>s.room.meta.sharedV1={},s=>s.room.workflowSharedV1={},s=>s.room.taskRefsV1Meta={},s=>s.room.knowledgeDeletionV1={old:{}}]){
  const f=fixture();change(f.before);const r=preflight(f.before);assert.equal(r.status,'REVIEW');assert.equal(r.checks[Object.hasOwn(f.before.room,'taskRefsV1Meta')?'scheduleTaskRefs':'destination'].status,'REVIEW');assert.equal(inspect(f).status,'REVIEW');
 }
});
test('invalid source revision remains a review finding even when every copy is identical',()=>{
 const f=fixture();for(const s of [f.before,f.staged,f.restored])s.room.tasks.t.revision=0;
 const r=inspect(f);assert.equal(r.status,'REVIEW');assert.equal(r.checks.preflight.checks.shared.issues.invalidRevision,1);assert.equal(r.checks.migration.contentMatched,true);assert.equal(r.checks.restore.status,'MATCH');
});
test('different room IDs cannot pass even if content and restored copy agree',()=>{
 const f=fixture();f.staged.roomId='room-b';f.restored=structuredClone(f.staged);const r=inspect(f);
 assert.equal(r.status,'REVIEW');assert.equal(r.checks.roomIdentity.status,'DIFFERENT');assert.equal(r.checks.restore.status,'MATCH');
});
test('source edits or private partition swaps cannot be hidden by matching restored copies',()=>{
 const a=fixture();a.staged.room.todos.todo.text='changed';a.restored=structuredClone(a.staged);assert.equal(inspect(a).checks.migration.reason,'source-changed');assert.equal(inspect(a).status,'REVIEW');
 const b=fixture();b.staged.privateData.uidB.todos=b.staged.privateData.uidA.todos;delete b.staged.privateData.uidA.todos;b.restored=structuredClone(b.staged);const r=inspect(b);
 assert.equal(r.status,'REVIEW');assert.equal(r.checks.migration.reason,'private-content-mismatch');assert.equal(r.checks.stagedPrivate.issues.todoOwnerMismatch,1);
});
test('existing approved or revoked memberships cannot be silently changed or removed',()=>{
 const f=fixture();f.staged.access.uidA.role='admin';delete f.staged.access.old;f.staged.access.extra=member('Synthetic extra',false);f.restored=structuredClone(f.staged);const r=inspect(f);
 assert.equal(r.status,'REVIEW');assert.equal(r.checks.accessPreservation.status,'DIFFERENT');assert.deepEqual(r.checks.accessPreservation.issues,{changedExisting:2,unmappedAdded:1});
});
test('legacy sticky identity mismatch is reported even when the exact migration comparison passes',()=>{
 const f=fixture();for(const s of [f.before,f.staged,f.restored])s.room.personalStickyNotes.u_426f62.note.ownerUid='legacy-uid';for(const s of [f.staged,f.restored])s.privateData.uidB.stickyNotes.note.ownerUid='legacy-uid';
 const r=inspect(f);assert.equal(r.checks.migration.contentMatched,true);assert.equal(r.checks.stagedPrivate.issues.stickyOwnerMismatch,1);assert.equal(r.status,'REVIEW');
});
test('missing restore data and unexpected deletion fences prevent an all-clear',()=>{
 const f=fixture();delete f.restored.privateData.uidB.stickyNotes;f.restored.room.memoDeletionV1={old:{memoRevision:1,deletedBy:'Alice',deletedAt:30}};
 const r=inspect(f);assert.equal(r.status,'REVIEW');assert.equal(r.checks.restore.status,'DIFFERENT');assert.equal(r.checks.restore.issues.privateMismatch,1);assert.equal(r.checks.restore.issues.deletionFenceMismatch,1);
});
test('malformed envelopes and absent mappings cannot produce clear',()=>{
 for(const input of [undefined,{}, {...fixture(),restored:null},{...fixture(),mappings:null},{...fixture(),before:{roomId:'room-a',room:{meta:{users:['Alice']}}}}])assert.notEqual(inspect(input).status,'CLEAR');
 assert.equal(preflight(null).status,'INVALID_INPUT');
});
test('local CLI runs the complete synthetic file comparison and leaves all inputs unchanged',()=>{
 const dir=mkdtempSync(join(tmpdir(),'native-migration-review-'));
 try{
  const f=fixture(),files=['before','staged','restored','mappings'].map(key=>{const p=join(dir,'SYNTHETIC-'+key+'.json');writeFileSync(p,JSON.stringify(f[key]));return p;});const original=files.map(p=>readFileSync(p));
  const entry=fileURLToPath(new URL('../security/native-login-migration-review-v1.mjs',import.meta.url));
  const run=(...args)=>spawnSync(process.execPath,[entry,...args],{encoding:'utf8'});
  const p=run('--preflight',files[0]);assert.equal(p.status,0);assert.equal(JSON.parse(p.stdout).status,'CLEAR');
  const good=run('--verify',...files);assert.equal(good.status,0);assert.equal(JSON.parse(good.stdout).status,'CLEAR');
  assert.deepEqual(files.map(p=>readFileSync(p)),original);
  delete f.restored.access.old;writeFileSync(files[2],JSON.stringify(f.restored));const bad=run('--verify',...files);assert.equal(bad.status,2);assert.equal(JSON.parse(bad.stdout).status,'REVIEW');
  writeFileSync(files[2],'{SYNTHETIC-PARSE-ERROR');const invalid=run('--verify',...files);assert.equal(invalid.status,2);assert.equal(JSON.parse(invalid.stdout).status,'INVALID_INPUT');
  for(const r of [p,good,bad,invalid,run('--unknown',files[0]),run('--preflight',files[0]+'-missing')])assert.doesNotMatch(r.stdout+r.stderr,/SYNTHETIC|native-migration-review-|Alice|uidA/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test('initial cutover rejects reserved series or schedule IDs and preexisting batch receipts even if exports match',()=>{
 const schedule={id:'ordinary',title:'Meeting',startAt:'2026-12-13T01:00:00.000Z',endAt:'2026-12-13T02:00:00.000Z',assignee:'Alice',category:'IT',location:'',memo:'',relatedTaskId:'',recurrenceSeriesId:'copy-old',recurrenceDate:'2026-12-13',createdAt:10,updatedAt:20,createdBy:'Alice',updatedBy:'Alice',revision:1};
 const add=(f,row)=>{for(const s of [f.before,f.staged,f.restored])s.room.schedules={[row.id]:structuredClone(row)};f.staged.room.taskRefsV1Meta.initialScheduleCount=1;f.restored.room.taskRefsV1Meta.initialScheduleCount=1;};
 const good=fixture();add(good,schedule);
 const manifest={'copy-old':{seriesId:'copy-old',firstId:'ordinary',secondId:'',items:{ordinary:{slot:'s0',date:'2026-12-13'}},slots:{s0:'ordinary'},days:{'2026-12-13':'ordinary'}}};
 assert.equal(inspect(good).status,'REVIEW');assert.equal(inspect(good).checks.legacySeriesStage.status,'DIFFERENT');
 good.staged.room.scheduleLegacySeriesV1=structuredClone(manifest);good.restored=structuredClone(good.staged);
 const ready=inspect(good);assert.equal(ready.status,'CLEAR');assert.equal(ready.checks.legacySeriesStage.status,'MATCH');assert.equal(ready.checks.migration.contentMatched,true);
 noLeak(ready);
 const invalid=structuredClone(good);invalid.staged.room.scheduleLegacySeriesV1['copy-old'].items.ordinary.date='2026-12-14';invalid.restored=structuredClone(invalid.staged);
 const mismatch=inspect(invalid);assert.equal(mismatch.status,'REVIEW');assert.equal(mismatch.checks.migration.reason,'shared-content-mismatch');assert.equal(mismatch.checks.legacySeriesStage.status,'DIFFERENT');assert.equal(mismatch.checks.restore.status,'MATCH');
 for(const [row,code] of [[{...schedule,id:'native-batch-v1-occupied'},'reservedScheduleIds'],[{...schedule,recurrenceSeriesId:'native-batch-v1-occupied'},'reservedSeriesIds']]){
  const f=fixture();add(f,row);const r=inspect(f);assert.equal(r.status,'REVIEW');
  assert.deepEqual(r.checks.preflight.checks.scheduleBatchNamespace,{status:'REVIEW',issues:{[code]:1}});
  assert.deepEqual(r.checks.stagedScheduleBatchNamespace,{status:'REVIEW',issues:{[code]:1}});
  assert.equal(r.checks.restore.status,'MATCH');assert.equal(r.productionReady,false);noLeak(r);
 }
 const f=fixture();f.staged.room.scheduleBatchV1={unexpected:{actorUid:'uidA'}};f.restored=structuredClone(f.staged);
 const r=inspect(f);assert.equal(r.status,'REVIEW');assert.equal(r.checks.preflight.checks.scheduleBatchNamespace.status,'CLEAR');
 assert.deepEqual(r.checks.stagedScheduleBatchNamespace,{status:'REVIEW',issues:{initializedReceipts:1}});assert.equal(r.checks.restore.status,'MATCH');noLeak(r);
});

test('initial cutover prepares the exact local legacy series inventory without modifying the input or overwriting a file',()=>{
 const dir=mkdtempSync(join(tmpdir(),'native-legacy-series-'));
 try{
  const f=fixture(),row={id:'s',title:'Meeting',startAt:'2026-12-13T01:00:00.000Z',endAt:'2026-12-13T02:00:00.000Z',assignee:'Alice',category:'IT',location:'',memo:'',relatedTaskId:'',recurrenceSeriesId:'copy-old',recurrenceDate:'2026-12-13',createdAt:10,updatedAt:20,createdBy:'Alice',updatedBy:'Alice',revision:1};
  f.before.room.schedules={s:row};
  const input=join(dir,'SYNTHETIC-before.json'),output=join(dir,'SYNTHETIC-series.json'),invalidOutput=join(dir,'SYNTHETIC-invalid.json');
  writeFileSync(input,JSON.stringify(f.before));const original=readFileSync(input);
  const entry=fileURLToPath(new URL('../security/native-login-migration-review-v1.mjs',import.meta.url));
  const run=(target)=>spawnSync(process.execPath,[entry,'--prepare-legacy-series',input,target],{encoding:'utf8'});
  const good=run(output);assert.equal(good.status,0);assert.equal(good.stderr,'');const report=JSON.parse(good.stdout);assert.equal(report.status,'CLEAR');assert.equal(report.productionReady,false);noLeak(report);
  const expected={roomId:'room-a',workflowRelationGuardV1:true,scheduleLegacySeriesV1:{'copy-old':{seriesId:'copy-old',firstId:'s',secondId:'',items:{s:{slot:'s0',date:'2026-12-13'}},slots:{s0:'s'},days:{'2026-12-13':'s'}}},taskRefsV1Meta:{version:1,complete:true,initialTaskCount:1,initialScheduleCount:1,initialLinkedSchedules:0,initialLinkedTaskReferences:0},taskRecurrenceHistoryV1:{version:1,complete:false,partialDeleteGuardComplete:true,protected:{t:true}}};
  assert.deepEqual(JSON.parse(readFileSync(output,'utf8')),expected);assert.deepEqual(readFileSync(input),original);
  const saved=readFileSync(output);assert.equal(run(output).status,2);assert.deepEqual(readFileSync(output),saved);
  assert.equal(run(input).status,2);assert.deepEqual(readFileSync(input),original);
  f.before.room.schedules.s.recurrenceDate='';writeFileSync(input,JSON.stringify(f.before));
  assert.equal(run(invalidOutput).status,2);assert.throws(()=>readFileSync(invalidOutput),/ENOENT/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

function linkedScheduleMigrationFixture(){
 const f=fixture(),row={id:'s',title:'Synthetic linked schedule',startAt:'2026-12-13T01:00:00.000Z',endAt:'2026-12-13T02:00:00.000Z',assignee:'Alice',category:'IT',location:'',memo:'',relatedTaskId:'t',recurrenceSeriesId:'',recurrenceDate:'',createdAt:10,updatedAt:20,createdBy:'Alice',updatedBy:'Alice',revision:1};
 for(const s of [f.before,f.staged]){
  Object.assign(s.room.tasks.t,{nextRecurringTaskId:'child',recurrenceRule:{seriesId:'t'}});
  s.room.tasks.child={id:'child',title:'Synthetic child',revision:1,createdBy:'Alice',updatedBy:'Alice',createdAt:10,updatedAt:20,recurringParentId:'t',recurrenceRule:{seriesId:'t'}};
  s.room.tasks.duplicate={id:'duplicate',title:'Synthetic duplicate',revision:1,createdBy:'Alice',updatedBy:'Alice',createdAt:10,updatedAt:20,status:'\u5b8c\u4e86',completedAt:20,duplicateOf:'t'};
  s.room.schedules={s:structuredClone(row)};
 }
 // The source merge is complete: row, task link and archive move together.
 const merged={archives:{duplicate:{archivedAt:20,archivedBy:'Alice',reason:'duplicate'}},duplicates:{duplicate:{targetId:'t',mergedAt:20,mergedBy:'Alice'}}};
 f.before.room.workflowV152=structuredClone(merged);f.staged.room.workflowV152=structuredClone(merged);f.staged.room.workflowSharedV1=structuredClone(merged);
 f.staged.room.taskRefsV1={t:{schedules:{s:true},tasks:{t:{recurrenceSeriesId:true},child:{recurringParentId:true,recurrenceSeriesId:true}},duplicates:{duplicate:true}},child:{tasks:{t:{nextRecurringTaskId:true}}}};
 f.staged.room.taskRefsV1Meta={version:1,complete:true,initialTaskCount:3,initialScheduleCount:1,initialLinkedSchedules:1,initialLinkedTaskReferences:5};
 f.staged.room.taskRecurrenceHistoryV1={version:1,complete:false,partialDeleteGuardComplete:true,partialDeleteProtected:{duplicate:true,t:true},protected:{t:true,child:true,duplicate:true}};
 f.restored=structuredClone(f.staged);
 return f;
}
test('initial schedule backlinks are required by exact migration and restore checks',()=>{
 const good=linkedScheduleMigrationFixture(),original=structuredClone(good);
 const ready=inspect(good);assert.equal(ready.status,'CLEAR');assert.equal(ready.productionReady,false);
 assert.deepEqual(ready.checks.preflight.checks.scheduleTaskRefs,{status:'CLEAR',counts:{linkedSchedules:1,linkedTaskReferences:5,referencedTasks:2},issues:{}});
 assert.equal(ready.checks.scheduleTaskRefsStage.status,'MATCH');assert.equal(ready.checks.migration.contentMatched,true);assert.equal(ready.checks.restore.status,'MATCH');assert.deepEqual(good,original);noLeak(ready);
 for(const mutate of [r=>{delete r.taskRefsV1;},r=>{delete r.taskRefsV1Meta;},r=>{r.taskRefsV1Meta.complete=false;},r=>{r.taskRefsV1.t.schedules.extra=true;},r=>{r.taskRefsV1.t.schedules.s=false;},r=>{r.taskRefsV1.t.schedules.s=null;},r=>{r.taskDeletionV1={};}]){
  const f=linkedScheduleMigrationFixture();mutate(f.staged.room);f.restored=structuredClone(f.staged);
  const result=inspect(f);assert.equal(result.status,'REVIEW');assert.equal(result.checks.scheduleTaskRefsStage.status,'DIFFERENT');assert.equal(result.checks.migration.contentMatched,false);assert.equal(result.checks.restore.status,'MATCH');noLeak(result);
 }
 const lost=linkedScheduleMigrationFixture();delete lost.restored.room.taskRefsV1Meta;
 const mismatch=inspect(lost);assert.equal(mismatch.status,'REVIEW');assert.equal(mismatch.checks.restore.status,'DIFFERENT');assert.equal(mismatch.checks.restore.issues.taskRefsMetaMismatch,1);noLeak(mismatch);
 const occupied=linkedScheduleMigrationFixture();occupied.before.room.taskRefsV1Meta={version:1,complete:true};
 const rejected=preflight(occupied.before);assert.equal(rejected.status,'REVIEW');assert.equal(rejected.checks.scheduleTaskRefs.issues.initializedTaskPaths,1);noLeak(rejected);
});
test('incomplete or changed duplicate history blocks migration instead of weakening the merge fence',()=>{
 for(const mutate of [r=>delete r.workflowV152.duplicates,r=>delete r.workflowV152.archives,r=>delete r.tasks.duplicate.duplicateOf,r=>{r.workflowV152.duplicates.duplicate.targetId='child';},r=>{r.workflowV152.duplicates.t={targetId:'child',mergedAt:20,mergedBy:'Alice'};},r=>{r.workflowV152.archives.duplicate.reason='manual';}]){
  const f=linkedScheduleMigrationFixture();mutate(f.before.room);const r=preflight(f.before);
  assert.equal(r.status,'REVIEW',String(mutate));assert.equal(r.checks.relationGuard.issues.invalidWorkflowDuplicates,1);noLeak(r);
 }
 for(const [family,code] of [['duplicates','workflowDuplicateMismatch'],['archives','workflowArchiveMismatch']]){
  const f=linkedScheduleMigrationFixture();delete f.staged.room.workflowSharedV1[family];f.restored=structuredClone(f.staged);
  const r=inspect(f);assert.equal(r.status,'REVIEW');assert.equal(JSON.stringify(r).includes(code),true);assert.equal(r.checks.migration.contentMatched,false);noLeak(r);
 }
 const lost=linkedScheduleMigrationFixture();delete lost.restored.room.taskRefsV1.t.duplicates;
 assert.equal(inspect(lost).checks.restore.status,'DIFFERENT');
});
test('initial schedule backlinks are prepared in the existing exclusive local output',()=>{
 const dir=mkdtempSync(join(tmpdir(),'native-task-refs-'));
 try{
  const f=linkedScheduleMigrationFixture(),input=join(dir,'source.json'),output=join(dir,'inventory.json');
  writeFileSync(input,JSON.stringify(f.before));const original=readFileSync(input);
  const entry=fileURLToPath(new URL('../security/native-login-migration-review-v1.mjs',import.meta.url));
  const run=()=>spawnSync(process.execPath,[entry,'--prepare-legacy-series',input,output],{encoding:'utf8'});
  const ok=run();assert.equal(ok.status,0);assert.equal(ok.stderr,'');const report=JSON.parse(ok.stdout);assert.equal(report.productionReady,false);assert.deepEqual(report.checks.scheduleTaskRefs,{status:'CLEAR',counts:{linkedSchedules:1,linkedTaskReferences:5,referencedTasks:2},issues:{}});noLeak(report);
  assert.deepEqual(JSON.parse(readFileSync(output,'utf8')),{roomId:'room-a',workflowRelationGuardV1:true,scheduleLegacySeriesV1:{},taskRefsV1Meta:{version:1,complete:true,initialTaskCount:3,initialScheduleCount:1,initialLinkedSchedules:1,initialLinkedTaskReferences:5},taskRecurrenceHistoryV1:{version:1,complete:false,partialDeleteGuardComplete:true,partialDeleteProtected:{duplicate:true,t:true},protected:{t:true,child:true,duplicate:true}},taskRefsV1:{t:{schedules:{s:true},tasks:{t:{recurrenceSeriesId:true},child:{recurringParentId:true,recurrenceSeriesId:true}},duplicates:{duplicate:true}},child:{tasks:{t:{nextRecurringTaskId:true}}}}});assert.deepEqual(readFileSync(input),original);
  const previous=readFileSync(output);assert.equal(run().status,2);assert.deepEqual(readFileSync(output),previous);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test('initial recurrence history is required by migration and restore checks without granting activation',()=>{
 const good=fixture(),original=structuredClone(good),result=inspect(good);
 assert.equal(result.status,'CLEAR');assert.equal(result.productionReady,false);
 assert.deepEqual(result.checks.preflight.checks.recurrenceHistory,{status:'CLEAR',counts:{initialTasks:1,protectedTasks:1},issues:{},activationReady:false});
 assert.equal(result.checks.recurrenceHistoryStage.status,'MATCH');assert.equal(result.checks.recurrenceHistoryStage.activationReady,false);
 assert.deepEqual(good,original);noLeak(result);
 for(const mutate of [r=>delete r.taskRecurrenceHistoryV1,r=>{r.taskRecurrenceHistoryV1.complete=true;},r=>delete r.taskRecurrenceHistoryV1.protected.t]){
  const f=fixture();mutate(f.staged.room);f.restored=structuredClone(f.staged);const bad=inspect(f);
  assert.equal(bad.status,'REVIEW');assert.equal(bad.checks.recurrenceHistoryStage.status,'DIFFERENT');assert.equal(bad.checks.migration.contentMatched,false);noLeak(bad);
 }
 const lost=fixture();delete lost.restored.room.taskRecurrenceHistoryV1;
 const mismatch=inspect(lost);assert.equal(mismatch.status,'REVIEW');assert.equal(mismatch.checks.restore.issues.taskRecurrenceHistoryMismatch,1);
 const occupied=fixture();occupied.before.room.taskRecurrenceHistoryV1={version:1,complete:false};
 const rejected=preflight(occupied.before);assert.equal(rejected.status,'REVIEW');assert.equal(rejected.checks.recurrenceHistory.issues.initializedHistory,1);noLeak(rejected);
});
test('initial recurrence history is generated by the existing exclusive preparation CLI',()=>{
 const dir=mkdtempSync(join(tmpdir(),'native-recurrence-history-'));
 try{
  const f=fixture(),input=join(dir,'before.json'),output=join(dir,'inventory.json');
  writeFileSync(input,JSON.stringify(f.before));const original=readFileSync(input);
  const entry=fileURLToPath(new URL('../security/native-login-migration-review-v1.mjs',import.meta.url));
  const run=()=>spawnSync(process.execPath,[entry,'--prepare-legacy-series',input,output],{encoding:'utf8'});
  const ok=run();assert.equal(ok.status,0);assert.equal(ok.stderr,'');const report=JSON.parse(ok.stdout);
  assert.equal(report.productionReady,false);assert.equal(report.checks.recurrenceHistory.activationReady,false);noLeak(report);
  const saved=readFileSync(output);assert.deepEqual(JSON.parse(saved).taskRecurrenceHistoryV1,{version:1,complete:false,partialDeleteGuardComplete:true,protected:{t:true}});
  assert.deepEqual(readFileSync(input),original);assert.equal(run().status,2);assert.deepEqual(readFileSync(output),saved);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test('relation revision cutover requires pristine marker and mirror at source and stage',()=>{
 const initial=fixture();
 const baseline=inspect(initial);
 assert.equal(baseline.status,'CLEAR');
 assert.equal(baseline.checks.relationRevisionStage.status,'CLEAR');
 const marker={revision:1,taskId:'t',peerId:'old-peer',linked:false,empty:true};
 const occupied=fixture();occupied.before.room.workflowRelationRevisionV1=marker;
 const source=preflight(occupied.before);
 assert.equal(source.status,'REVIEW');
 assert.equal(source.checks.relationRevision.issues.initializedRelationMarker,1);
 for(const change of [room=>room.workflowRelationRevisionV1=marker,room=>room.workflowSharedV1.relationRevision=1]){
  const f=fixture();change(f.staged.room);f.restored=structuredClone(f.staged);
  const r=inspect(f);assert.equal(r.status,'REVIEW');assert.equal(r.checks.relationRevisionStage.status,'REVIEW');assert.equal(r.checks.restore.status,'MATCH');noLeak(r);
 }
});


function guardedRelationFixture(){
 const f=fixture();
 const peer={...f.before.room.tasks.t,id:'u',title:'Synthetic peer'};
 for(const snapshot of [f.before,f.staged]){
  snapshot.room.tasks.u=structuredClone(peer);
  snapshot.room.workflowV148.relations={t:{u:true},u:{t:true}};
 }
 f.staged.room.workflowSharedV1.relations={t:{u:true},u:{t:true}};
 f.staged.room.taskRefsV1Meta.initialTaskCount=2;
 f.staged.room.taskRecurrenceHistoryV1.protected.u=true;
 f.restored=structuredClone(f.staged);
 return f;
}
test('relation deletion guard migration certifies only a matching frozen reciprocal graph',()=>{
 const f=guardedRelationFixture(),original=structuredClone(f),r=inspect(f);
 assert.equal(r.status,'CLEAR',JSON.stringify(r));assert.equal(r.checks.relationGuardStage.status,'MATCH');
 assert.equal(r.checks.preflight.checks.relationGuard.status,'CLEAR');assert.deepEqual(f,original);
 for(const change of [
  room=>delete room.workflowRelationGuardV1,
  room=>room.workflowRelationGuardV1=false,
  room=>room.workflowRelationGuardV1='true',
  room=>delete room.workflowSharedV1.relations.u,
  room=>room.workflowSharedV1.relations.u.t=false
 ]){
  const invalid=guardedRelationFixture();change(invalid.staged.room);invalid.restored=structuredClone(invalid.staged);
  const review=inspect(invalid);assert.equal(review.status,'REVIEW');assert.equal(review.checks.relationGuardStage.status,'DIFFERENT');
  assert.equal(review.checks.migration.contentMatched,false);noLeak(review);
 }
 for(const change of [
  room=>room.workflowRelationGuardV1=true,
  room=>delete room.workflowV148.relations.u,
  room=>delete room.tasks.u,
  room=>room.workflowV148.relations.t.u=false,
  room=>room.workflowV148.unknown={}
 ]){
  const invalid=guardedRelationFixture();change(invalid.before.room);
  const r=preflight(invalid.before);assert.equal(r.status,'REVIEW');assert.equal(r.checks.relationGuard.status,'REVIEW');noLeak(r);
 }
 const lost=guardedRelationFixture();delete lost.restored.room.workflowRelationGuardV1;
 const review=inspect(lost);assert.equal(review.status,'REVIEW');assert.equal(review.checks.restore.issues.workflowRelationGuardMismatch,1);
});
test('relation deletion guard migration preparation emits only the validated immutable witness',()=>{
 const dir=mkdtempSync(join(tmpdir(),'workflow-guard-'));
 try{
  const f=guardedRelationFixture(),input=join(dir,'input.json'),output=join(dir,'staged.json');
  writeFileSync(input,JSON.stringify(f.before));const original=readFileSync(input);
  const entry=fileURLToPath(new URL('../security/native-login-migration-review-v1.mjs',import.meta.url));
  const run=target=>spawnSync(process.execPath,[entry,'--prepare-legacy-series',input,target],{encoding:'utf8'});
  const result=run(output);assert.equal(result.status,0,result.stdout);assert.equal(JSON.parse(readFileSync(output)).workflowRelationGuardV1,true);
  assert.deepEqual(readFileSync(input),original);
  delete f.before.room.workflowV148.relations.u;writeFileSync(input,JSON.stringify(f.before));
  const bad=run(join(dir,'rejected.json'));assert.equal(bad.status,2);assert.equal(JSON.parse(bad.stdout).status,'REVIEW');
 }finally{rmSync(dir,{recursive:true,force:true});}
});

function dependencyCertificateFixture(){
 const f=guardedRelationFixture();
 for(const snapshot of [f.before,f.staged])snapshot.room.workflowV148.dependencies={t:{u:true}};
 Object.assign(f.staged.room.workflowSharedV1,{dependencies:{t:{u:true}},dependencyRevision:0});
 f.staged.room.workflowDependencyRevisionV1={revision:0,slot:'b',taskId:'',peerId:'',linked:false};
 f.staged.room.workflowDependencyOrderV1={b:{incoming:{u:{t:true}},ranks:{t:0,u:1}}};
 f.restored=structuredClone(f.staged);
 return f;
}
test('initial dependency certificate migration and exact restore correspondence',()=>{
 const f=dependencyCertificateFixture(),original=structuredClone(f),r=inspect(f);
 assert.equal(r.status,'CLEAR',JSON.stringify(r));assert.equal(r.checks.dependencyOrderStage.status,'MATCH');
 assert.equal(r.checks.preflight.checks.dependencyOrder.status,'CLEAR');assert.deepEqual(f,original);
 for(const change of [
  room=>delete room.workflowDependencyOrderV1,
  room=>delete room.workflowDependencyRevisionV1,
  room=>delete room.workflowSharedV1.dependencyRevision,
  room=>room.workflowDependencyOrderV1.b.ranks.u=0,
  room=>room.workflowDependencyOrderV1.b.ranks.u=2,
  room=>room.workflowDependencyOrderV1.b.incoming.u.t=false,
  room=>room.workflowDependencyOrderV1.a={ranks:{u:1},incoming:{u:{t:true}}},
  room=>room.workflowSharedV1.dependencies.t.u=false
 ]){
  const invalid=dependencyCertificateFixture();change(invalid.staged.room);invalid.restored=structuredClone(invalid.staged);
  const review=inspect(invalid);assert.equal(review.status,'REVIEW');assert.equal(review.checks.dependencyOrderStage.status,'DIFFERENT');
  assert.equal(review.checks.migration.contentMatched,false);noLeak(review);
 }
 for(const change of [
  room=>room.workflowDependencyOrderV1={},
  room=>room.workflowV148.dependencies.u={t:true},
  room=>room.workflowV148.dependencies.t={missing:true}
 ]){
  const invalid=dependencyCertificateFixture();change(invalid.before.room);
  const r=preflight(invalid.before);assert.equal(r.status,'REVIEW');assert.equal(r.checks.dependencyOrder.status,'REVIEW');noLeak(r);
 }
 const lost=dependencyCertificateFixture();delete lost.restored.room.workflowDependencyOrderV1;
 const bad=inspect(lost);assert.equal(bad.status,'REVIEW');assert.equal(bad.checks.restore.issues.workflowDependencyOrderMismatch,1);
});
test('initial dependency certificate migration CLI emits the complete shared graph only for a frozen valid source',()=>{
 const dir=mkdtempSync(join(tmpdir(),'workflow-deps-'));
 try{
  const f=dependencyCertificateFixture(),input=join(dir,'input.json'),output=join(dir,'staged.json');
  writeFileSync(input,JSON.stringify(f.before));const raw=readFileSync(input);
  const entry=fileURLToPath(new URL('../security/native-login-migration-review-v1.mjs',import.meta.url));
  const run=target=>spawnSync(process.execPath,[entry,'--prepare-legacy-series',input,target],{encoding:'utf8'});
  const ok=run(output);assert.equal(ok.status,0,ok.stdout);
  const plan=JSON.parse(readFileSync(output,'utf8'));
  for(const key of ['workflowSharedV1','workflowDependencyOrderV1','workflowDependencyRevisionV1'])assert.deepEqual(plan[key],f.staged.room[key]);
  assert.deepEqual(readFileSync(input),raw);assert.equal(run(output).status,2);
  f.before.room.workflowV148.dependencies.u={t:true};writeFileSync(input,JSON.stringify(f.before));
  const bad=run(join(dir,'rejected.json'));assert.equal(bad.status,2);assert.equal(JSON.parse(bad.stdout).status,'REVIEW');
 }finally{rmSync(dir,{recursive:true,force:true});}
});
