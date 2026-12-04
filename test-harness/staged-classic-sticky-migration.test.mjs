import test from 'node:test';
import assert from 'node:assert/strict';
import {auditLegacyRoomForV574 as audit} from '../security/legacy-room-schema-audit-v574.mjs';
import {evaluateLosslessSchemaV576,prepareSyntheticLosslessDraftV582,verifySyntheticPersistedRoundTripV582} from '../security/classic-lossless-schema-v576.mjs';
import {userKeyFromDisplayName} from '../personal-sticky-store-v659.js';
import {isStickyNote} from '../personal-sticky-core-v659.js';
import {syntheticRoomV582,syntheticUidMapV582,syntheticStickyRoomV582,syntheticStickyUidMapV582,syntheticEmulatorOptionsV582} from './synthetic-room-v582.mjs';
const source=syntheticStickyRoomV582,map=syntheticStickyUidMapV582,options=syntheticEmulatorOptionsV582;
const nameA='\u8077\u54e1A',nameB='\u8077\u54e1B',nameC='\u8077\u54e1C';
const ownerA='u_e881b7e593a141',ownerB='u_e881b7e593a142',ownerC='u_e881b7e593a143';
function demo(fn){const prior=process.env.FIREBASE_DATABASE_EMULATOR_HOST;process.env.FIREBASE_DATABASE_EMULATOR_HOST='127.0.0.1:9001';try{return fn();}finally{if(prior===undefined)delete process.env.FIREBASE_DATABASE_EMULATOR_HOST;else process.env.FIREBASE_DATABASE_EMULATOR_HOST=prior;}}
const prepare=(r=source(),m=map(),o=options())=>demo(()=>prepareSyntheticLosslessDraftV582(r,m,o));
const verify=(r,m,d,after)=>demo(()=>verifySyntheticPersistedRoundTripV582(r,m,d,after,options()));
function privateReport(report){const s=JSON.stringify(report);for(const value of [nameA,nameB,nameC,ownerA,ownerB,ownerC,'uidA','uidB','uidC','noteShared','synthetic-extra','\u91cd\u8981\u4e8b\u9805'])assert.equal(s.includes(value),false);assert.equal(report.result,'NO_GO');}
function denied(result,reason){assert.equal(result.draft,undefined);assert.equal(result.report.reason,reason);assert.equal(result.report.draftDeployable,false);privateReport(result.report);}

test('legacy inventory recognizes actual sticky partitions and reports only counts',()=>{
 const r=source(),before=structuredClone(r),report=audit(r);
 assert.equal(report.countsVerified,true);assert.equal(report.unknownTopLevelCollections,0);assert.equal(report.otherCollectionsPresent.personalStickyNotes,true);
 assert.deepEqual(report.relations.personalStickyNotes,{partitions:3,total:3});privateReport(report);assert.deepEqual(r,before);
 const malformed=source();malformed.personalStickyNotes[ownerA]=[];assert.equal(audit(malformed).countsVerified,false);
});
test('synthetic migration maps only ownership and logical room, preserving all note groups and independent same-ID records',()=>{
 const r=source(),before=structuredClone(r);assert.equal(userKeyFromDisplayName(nameA),ownerA);assert.equal(userKeyFromDisplayName(nameB),ownerB);assert.equal(userKeyFromDisplayName(nameC),ownerC);
 const prepared=prepare(r);assert.equal(prepared.report.reason,'emulator-projection-only');assert.equal(prepared.report.roundTripVerified,true);assert.equal(prepared.report.draftDeployable,false);
 assert.equal(prepared.report.counts.personalStickyNotes,3);privateReport(prepared.report);
 for(const [key,uid] of [[ownerA,'uidA'],[ownerB,'uidB'],[ownerC,'uidC']]){
  const note=prepared.draft.personal[uid].stickyNotes.noteShared;
  assert.deepEqual(note,{...before.personalStickyNotes[key].noteShared,ownerUid:uid,roomId:'demo-v582-target'});assert.equal(isStickyNote(note),true);
 }
 assert.deepEqual(Object.keys(prepared.draft.personal.uidC),['stickyNotes']);
 assert.equal(Object.hasOwn(prepared.draft.shared,'personalStickyNotes'),false);assert.equal(Object.hasOwn(prepared.draft,'access'),false);assert.equal(Object.hasOwn(prepared.draft,'operations'),false);
 assert.deepEqual(prepared.draft.shared.tasks,r.tasks);assert.deepEqual(prepared.draft.personal.uidA.todos.todoA,{...r.todos.todoA,ownerUid:'uidA'});
 assert.deepEqual(r,before);assert.equal(verify(r,map(),prepared.draft,r).persistedRoundTripVerified,true);
});
test('public metadata-only auditor does not infer a source room or output a sticky projection',()=>{
 const report=evaluateLosslessSchemaV576(source(),map());assert.equal(report.reason,'sticky-source-room-unverified');assert.equal(report.roundTripVerified,false);assert.equal(report.draftDeployable,false);privateReport(report);
 assert.equal(evaluateLosslessSchemaV576(syntheticRoomV582(),syntheticUidMapV582()).roundTripVerified,true);
});
test('ambiguous normalized sticky owner keys including whitespace, fullwidth and truncated labels are refused',()=>{
 for(const alias of ['\u8077\u54e1 A','\u8077\u54e1\uff21',nameA]){
  const r=source(),m=map();r.meta.users.push(alias);if(alias!==nameA)m[alias]='uidAlias';
  assert.equal(userKeyFromDisplayName(alias),ownerA);denied(prepare(r,m),'sticky-owner-key-collision');
 }
 const r=source(),m=map();const n1='abcdefghijkl-first',n2='abcdefghijkl-second';r.meta.users.push(n1,n2);m[n1]='uidD';m[n2]='uidE';
 assert.equal(userKeyFromDisplayName(n1),userKeyFromDisplayName(n2));denied(prepare(r,m),'sticky-owner-key-collision');
});
test('unmapped legacy partitions or unsupported formal owner keys never get a draft',()=>{
 const r=source(),m=map();delete r.personalStickyNotes[ownerA];r.personalStickyNotes.u_756e6b6e6f776e={noteShared:{...source().personalStickyNotes[ownerA].noteShared,ownerUid:'u_756e6b6e6f776e'}};denied(prepare(r,m),'sticky-owner-unmapped');
 const missing=map();delete missing[nameC];denied(prepare(source(),missing),'unmapped-display-name');
 denied(prepare(source(),{...map(),[nameA]:'uid A'}),'sticky-owner-unmapped');
 denied(prepare(source(),{...map(),[nameA]:'uidB'}),'identity-map-collision-or-invalid');
});
test('foreign room, forged owner/id and invalid sticky groups fail closed',()=>{
 for(const change of [n=>n.roomId='other-room',n=>n.ownerUid=ownerB,n=>n.id='other-note',n=>n.content.revision=-1,n=>n.appearance.color='unknown',n=>n.layout.page=6]){
  const r=source();change(r.personalStickyNotes[ownerA].noteShared);denied(prepare(r),'sticky-record-unreviewed');
 }
 const invalid=source();invalid.personalStickyNotes[ownerA].constructor={...structuredClone(invalid.personalStickyNotes[ownerA].noteShared),id:'constructor'};denied(prepare(invalid),'sticky-record-unreviewed');
});
test('sticky migration detects source changes, corrupted ownership or missing persisted formatting',()=>{
 const r=source(),prepared=prepare(r);assert.ok(prepared.draft);const altered=structuredClone(prepared.draft);delete altered.personal.uidA.stickyNotes.noteShared.content.format;
 assert.equal(verify(r,map(),altered,r).reason,'persisted-draft-mismatch');
 const wrong=structuredClone(prepared.draft);wrong.personal.uidA.stickyNotes.noteShared.ownerUid='uidB';assert.equal(verify(r,map(),wrong,r).reason,'persisted-draft-mismatch');
 const changed=structuredClone(r);changed.personalStickyNotes[ownerA].noteShared.content.text='Changed';assert.equal(verify(r,map(),prepared.draft,changed).reason,'source-changed-during-staging');
});
test('empty sticky partitions, unknown roots and non-demo destination remain blocked',()=>{
 const r=source();r.personalStickyNotes[ownerA]={};denied(prepare(r),'sticky-record-unreviewed');
 const empty=source();empty.personalStickyNotes={};denied(prepare(empty),'sticky-record-unreviewed');
 const unknown=source();unknown.unreviewedExtension={value:1};denied(prepare(unknown),'unknown-source-collection');
 denied(prepare(source(),map(),{...options(),targetRoomId:'other-room'}),'synthetic-emulator-only');
});
test('source within the existing byte limit cannot produce an oversized sticky migration draft',()=>{
 const r=source(),m={...map(),[nameA]:'a'.repeat(79),[nameB]:'b'.repeat(79),[nameC]:'c'.repeat(79)};
 r.meta.padding='';r.meta.padding='x'.repeat(1999990-Buffer.byteLength(JSON.stringify(r),'utf8'));
 assert.equal(Buffer.byteLength(JSON.stringify(r),'utf8'),1999990);
 denied(prepare(r,m),'projected-room-over-limit');
});
