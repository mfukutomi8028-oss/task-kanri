import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import * as tools from '../security/native-login-backup-verify-v1.mjs';

const names=[{displayName:'PRIVATE-A',uid:'uidA'},{displayName:'PRIVATE-B',uid:'uidB'}];
const member=displayName=>({displayName,approved:true,role:'editor'});
const group={revision:1,updatedAt:20};
const fixture=()=>({messagingAccess:null,messagingRoster:null,messagingContent:null,roomId:'room-a',room:{meta:{users:names.map(m=>m.displayName)},tasks:{t:{id:'t',title:'PRIVATE-TASK'}},knowledgeDeletionV1:{k:{knowledgeRevision:2,taskId:'t',taskRevision:3,deletedBy:'PRIVATE-A',deletedAt:30}},scheduleDeletionV1:{s:{scheduleRevision:2,deletedBy:'PRIVATE-A',deletedAt:30}},memoDeletionV1:{m:{memoRevision:2,deletedBy:'PRIVATE-A',deletedAt:30}}},access:{uidA:member('PRIVATE-A'),uidB:member('PRIVATE-B')},privateData:{uidA:{todos:{todo:{id:'todo',owner:'PRIVATE-A',ownerUid:'uidA',text:'PRIVATE-TODO',memo:'',completed:true,completedAt:20,order:1,revision:3,createdAt:10,updatedAt:20}},stickyNotes:{note:{schemaVersion:1,id:'note',ownerUid:'uidA',roomId:'room-a',createdAt:10,updatedAt:20,content:{...group,text:'PRIVATE-NOTE'},appearance:{...group,color:'ivory'},layout:{...group,x:0,y:0,width:220,height:160,zIndex:0},mobile:{...group,order:0}}},todoPromotions:{todo:{2:{taskId:'t',sourceRevision:2,completedRevision:3,committedAt:20,startDate:''}}},statusSettings:{statuses:['Open','\u5b8c\u4e86'],revision:1,updatedAt:20}},uidB:{workflowV1:{savedView:{taskLayout:'board',taskGrouping:'status',columnSort:{key:'due',direction:'asc',secondaryKey:'none',secondaryDirection:'asc'},updatedAt:20},reminders:{t:{at:30,note:'PRIVATE-REMINDER',updatedAt:20}},inbox:{n:{taskId:'t',body:'PRIVATE-INBOX',readAt:0}}}}}});
const audit=(snapshot,mappings=names)=>tools.auditNativeLoginPrivateReadiness({snapshot,mappings});
const compare=(backup,restored)=>tools.verifyNativeLoginBackupRestore({backup,restored});

test('valid explicit UID mapping and private records are counted without disclosing values',()=>{
 const input=fixture(),original=structuredClone(input),r=audit(input);
 assert.equal(r.status,'CLEAR');assert.equal(r.productionReady,false);assert.deepEqual(r.issues,{});
 assert.deepEqual(r.counts,{mappedUsers:2,withoutAccount:0,privateUsers:2,todos:1,stickyNotes:1,statusSettings:1,promotionReceipts:1,savedViews:1,reminders:1,inbox:1});assert.deepEqual(input,original);assert.doesNotMatch(JSON.stringify(r),/PRIVATE|uidA|uidB/);
});
test('mapping is complete and one-to-one and agrees with approved membership',()=>{
 for(const mappings of [[],[names[0]],[names[0],{...names[1],uid:'uidA'}],[names[0],{...names[1],displayName:'PRIVATE-A'}]])assert.equal(audit(fixture(),mappings).status,'REVIEW');
 const f=fixture();f.access.uidA.approved=false;f.access.uidB.displayName='PRIVATE-OTHER';f.privateData.uidC={todos:{}};
 const r=audit(f);assert.equal(r.issues.membershipMismatch,2);assert.equal(r.issues.unmappedPrivateUser,1);
});
test('private ownership cannot be swapped even when the original owner is approved',()=>{
 const f=fixture();f.privateData.uidA.todos.todo.owner='PRIVATE-B';f.privateData.uidA.todos.todo.ownerUid='uidB';f.privateData.uidA.stickyNotes.note.ownerUid='uidB';f.privateData.uidA.stickyNotes.note.roomId='wrong-room';
 const r=audit(f);assert.equal(r.issues.todoOwnerMismatch,1);assert.equal(r.issues.stickyOwnerMismatch,1);
});
test('legacy shapes, revision exhaustion, inconsistent formats and private workflow fields are flagged',()=>{
 const f=fixture();delete f.privateData.uidA.todos.todo.memo;f.privateData.uidA.todos.todo.revision=-1;
 const n=f.privateData.uidA.stickyNotes.note;n.content.format={revision:2,runs:[{start:0,end:99,flags:1}]};n.layout.width=1;n.mobile.revision=Number.MAX_SAFE_INTEGER;
 f.privateData.uidA.statusSettings.statuses=['Open'];delete f.privateData.uidB.workflowV1.savedView.columnSort;delete f.privateData.uidB.workflowV1.reminders.t.updatedAt;f.privateData.uidB.workflowV1.inbox.n.readAt=-1;
 const r=audit(f);for(const code of ['invalidTodo','invalidSticky','invalidStatusSettings','invalidSavedView','invalidReminder','invalidInbox'])assert.equal(r.issues[code],1,code);
});
test('historical receipts need not retain a live task or ToDo, but their revision and date binding must be valid',()=>{
 const f=fixture();delete f.privateData.uidA.todos;delete f.room.tasks;assert.equal(audit(f).status,'CLEAR');
 const receipt=f.privateData.uidA.todoPromotions.todo[2];receipt.completedRevision=4;receipt.startDate='2026-02-30';assert.equal(audit(f).issues.invalidReceipt,1);
});
test('exact offline backup comparison includes all fields, ignores only JSON object key ordering and is nonmutating',()=>{
 const b=fixture(),r=JSON.parse(JSON.stringify(b));r.room.meta={users:[...b.room.meta.users]};r.access={uidB:r.access.uidB,uidA:r.access.uidA};const original=structuredClone(r);
 assert.equal(compare(b,r).status,'MATCH');assert.equal(compare(b,r).productionReady,false);assert.deepEqual(r,original);
});
test('missing fences, private records, receipts, membership and room identity are detected',()=>{
 const b=fixture(),r=structuredClone(b);delete r.room.knowledgeDeletionV1;delete r.room.scheduleDeletionV1;delete r.room.memoDeletionV1;delete r.privateData.uidA.todoPromotions;delete r.privateData.uidA.stickyNotes;delete r.access.uidA;r.roomId='other';
 const report=compare(b,r);assert.equal(report.status,'DIFFERENT');assert.deepEqual(report.issues,{roomIdentityMismatch:1,roomMismatch:1,privateMismatch:1,accessMismatch:1,deletionFenceMismatch:3,promotionReceiptMismatch:1});assert.doesNotMatch(JSON.stringify(report),/PRIVATE|uidA|other/);
});
test('malformed, partial or ambiguous envelopes do not pass even when identical',()=>{
 for(const v of [null,{},[],{roomId:'room-a',room:{meta:{}},privateData:null,access:null},(({messagingRoster,...rest})=>rest)(fixture()),{...fixture(),roomId:'a/b'},{...fixture(),roomId:' a'},{...fixture(),messagingContent:[]},{...fixture(),privateData:[]},{...fixture(),extra:true}]){assert.equal(compare(v,v).status,'INVALID_INPUT');assert.equal(audit(v).status,'INVALID_INPUT');}
 const b=fixture();b.room.loop=b;assert.equal(compare(b,b).status,'INVALID_INPUT');
 const f=fixture();f.privateData.uidA.extra={data:true};assert.equal(audit(f).issues.unknownPrivateField,1);
});
test('CLI compares local files, reports only fixed codes, and never modifies the inputs',()=>{
 const dir=mkdtempSync(join(tmpdir(),'native-restore-test-'));try{
  const a=join(dir,'PRIVATE-BACKUP.json'),b=join(dir,'PRIVATE-RESTORE.json'),m=join(dir,'PRIVATE-MAPPING.json'),f=fixture();writeFileSync(a,JSON.stringify(f));writeFileSync(b,JSON.stringify(f));writeFileSync(m,JSON.stringify(names));
  const before=readFileSync(a),script=new URL('../security/native-login-backup-verify-v1.mjs',import.meta.url);const run=(...args)=>spawnSync(process.execPath,[fileURLToPath(script),...args],{encoding:'utf8'});
  const ok=run('--compare-backup',a,b);assert.equal(ok.status,0);assert.equal(JSON.parse(ok.stdout).status,'MATCH');
  const ready=run('--audit-private',a,m);assert.equal(ready.status,0);assert.equal(JSON.parse(ready.stdout).status,'CLEAR');
  delete f.room.memoDeletionV1;writeFileSync(b,JSON.stringify(f));const diff=run('--compare-backup',a,b);assert.equal(diff.status,2);assert.equal(JSON.parse(diff.stdout).status,'DIFFERENT');
  writeFileSync(b,'{PRIVATE-PARSE');const invalid=run('--compare-backup',a,b);assert.equal(invalid.status,2);assert.equal(JSON.parse(invalid.stdout).status,'INVALID_INPUT');
  assert.deepEqual(readFileSync(a),before);for(const x of [ok,ready,diff,invalid])assert.doesNotMatch(x.stdout+x.stderr,/PRIVATE|native-restore-test-/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test('an unmapped approved member is flagged even without private records; inactive membership is retained',()=>{
 const f=fixture();f.access.uidC=member('PRIVATE-C');assert.equal(audit(f).issues.unmappedApprovedMember,1);
 f.access.uidC.approved=false;assert.equal(audit(f).status,'CLEAR');
 const restored=structuredClone(f);delete restored.access.uidC;assert.equal(compare(f,restored).issues.accessMismatch,1);
});

test('relation revision restore compares durable marker and shared mirror independently',()=>{
 const backup=fixture();
 backup.room.workflowRelationRevisionV1={revision:3,taskId:'t',peerId:'former',linked:true,empty:false};
 backup.room.workflowSharedV1={relations:{t:{former:true},former:{t:true}},relationRevision:3};
 assert.equal(compare(backup,structuredClone(backup)).status,'MATCH');
 for(const [mutate,code] of [[r=>delete r.room.workflowRelationRevisionV1,'workflowRelationRevisionMismatch'],[r=>r.room.workflowSharedV1.relationRevision=2,'workflowRelationMirrorMismatch']]){
  const restored=structuredClone(backup);mutate(restored);const r=compare(backup,restored);
  assert.equal(r.status,'DIFFERENT');assert.equal(r.issues[code],1);assert.equal(r.issues.roomMismatch,1);assert.doesNotMatch(JSON.stringify(r),/PRIVATE|former|uidA/);
 }
});
test('room names of the published board are valid, and an inbox ID may contain Japanese',()=>{
 for(const roomId of ['\u8ab2\u5185 \u5171\u6709','a'.repeat(60)]){const f=fixture();f.roomId=roomId;f.privateData.uidA.stickyNotes.note.roomId=roomId;f.privateData.uidB.workflowV1.inbox['\u901a\u77e5_1']=structuredClone(f.privateData.uidB.workflowV1.inbox.n);assert.equal(audit(f).status,'CLEAR',roomId);}
});
test('a person without an account is counted, and every roster name still needs a row',()=>{
 const f=fixture();delete f.access.uidB;delete f.privateData.uidB;
 const r=audit(f,[names[0],{displayName:'PRIVATE-B',uid:null},{displayName:'PRIVATE-FORMER',uid:null}]);
 assert.equal(r.status,'CLEAR',JSON.stringify(r));assert.equal(r.counts.withoutAccount,2);assert.equal(audit(f,[names[0]]).issues.invalidMapping,1);
});
const person='p_'+'1'.repeat(32),linked=()=>({uid:'uidA',roomId:'room-a',personId:person,displayName:'PRIVATE-A',approved:true,active:true});
const withMessaging=()=>({...fixture(),messagingAccess:{anon:{uid:'anon',roomId:'room-a',personId:person,displayName:'PRIVATE-A',approved:true,active:true}},messagingRoster:{revision:1,people:{[person]:{displayName:'PRIVATE-A'}}},messagingContent:{members:{x:{y:true}}}});
test('messaging identity and history must survive the login change unchanged',()=>{
 const before=withMessaging(),staged=structuredClone(before);staged.messagingAccess.uidA=linked();
 const inspect=v=>tools.auditMessagingIdentity({before,staged:v,mappings:names}),ok=inspect(staged);
 assert.equal(ok.status,'CLEAR',JSON.stringify(ok));assert.deepEqual(ok.counts,{people:1,linked:1,withoutMessagingIdentity:1});assert.doesNotMatch(JSON.stringify(ok),/PRIVATE|uidA|p_1/);
 for(const [change,code] of [[v=>delete v.messagingAccess.uidA,'unlinkedPerson'],[v=>delete v.messagingAccess.anon,'existingBindingChanged'],[v=>v.messagingRoster.revision=2,'rosterChanged'],[v=>v.messagingContent=null,'contentChanged'],
  [v=>v.messagingAccess.uidA.displayName='PRIVATE-B','invalidBinding'],[v=>v.messagingAccess.uidA.personId='p_'+'2'.repeat(32),'invalidBinding'],[v=>v.messagingAccess.uidA.active=false,'invalidBinding'],[v=>v.messagingAccess.uidX={...linked(),uid:'uidX'},'unmappedBinding']]){
  const v=structuredClone(staged);change(v);const r=inspect(v);assert.equal(r.status,'REVIEW',code);assert.equal(r.issues[code],1,code);
 }
});
test('restore comparison covers each messaging branch',()=>{
 for(const branch of ['messagingAccess','messagingRoster','messagingContent']){const b=withMessaging(),r=structuredClone(b);r[branch]=null;assert.deepEqual(compare(b,r).issues,{[branch+'Mismatch']:1});}
});
