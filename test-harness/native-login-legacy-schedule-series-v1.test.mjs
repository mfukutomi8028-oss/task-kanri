import test from 'node:test';
import assert from 'node:assert/strict';
import * as migration from '../security/native-login-legacy-schedule-series-v1.mjs';
import {commitFormalScheduleSeriesDelete} from '../board-schedule-series-delete-v1.mjs';

const row=(id,day,series='copy-old',revision=2)=>({id,recurrenceSeriesId:series,recurrenceDate:day,revision});
const room=()=>({meta:{users:['Alice']},schedules:{b:row('b','2026-12-15'),a:row('a','2026-12-14'),c:row('c','2026-12-16','copy-single'),ordinary:row('ordinary','','')}});
const expected={
 'copy-old':{seriesId:'copy-old',firstId:'a',secondId:'b',items:{a:{slot:'s0',date:'2026-12-14'},b:{slot:'s1',date:'2026-12-15'}},slots:{s0:'a',s1:'b'},days:{'2026-12-14':'a','2026-12-15':'b'}},
 'copy-single':{seriesId:'copy-single',firstId:'c',secondId:'',items:{c:{slot:'s0',date:'2026-12-16'}},slots:{s0:'c'},days:{'2026-12-16':'c'}}
};
test('initial inventory preserves old IDs and builds deterministic membership, including a one-member survivor',()=>{
 const source=room(),before=structuredClone(source);const result=migration.planLegacyScheduleSeries(source);
 assert.deepEqual(result,{status:'CLEAR',counts:{series:2,occurrences:3},issues:{},manifests:expected});assert.deepEqual(source,before);
});
test('no series creates no empty Firebase collection',()=>{
 assert.deepEqual(migration.planLegacyScheduleSeries({meta:{users:['Alice']},schedules:{ordinary:row('ordinary','','')}}),{status:'CLEAR',counts:{series:0,occurrences:0},issues:{},manifests:{}});
});
test('duplicate dates, invalid revision, malformed metadata and reserved IDs block the entire plan',()=>{
 for(const change of [r=>r.schedules.b.recurrenceDate='2026-12-14',r=>r.schedules.a.revision=0,r=>r.schedules.a.recurrenceDate='2026-02-30',r=>r.schedules.a.recurrenceSeriesId='',r=>r.schedules.a.id='different',r=>r.schedules.a.recurrenceSeriesId='native-batch-v1-x',r=>r.schedules.a.recurrenceSeriesId='constructor',r=>r.scheduleLegacySeriesV1={},r=>r.scheduleBatchV1={},r=>r.scheduleSeriesDeleteV1={}]){
  const source=room();change(source);const result=migration.planLegacyScheduleSeries(source);assert.notEqual(result.status,'CLEAR');assert.equal(Object.hasOwn(result,'manifests'),false);
 }
});
test('oversize historical series requires review rather than being truncated',()=>{
 const rows=Object.fromEntries(Array.from({length:201},(_,i)=>{const id='r'+i;return [id,row(id,new Date(Date.UTC(2027,0,1+i)).toISOString().slice(0,10))];}));
 const result=migration.planLegacyScheduleSeries({meta:{users:['Alice']},schedules:rows});assert.equal(result.status,'REVIEW');assert.equal(result.issues.oversizedSeries,1);assert.equal(Object.hasOwn(result,'manifests'),false);
});
test('migration readback must contain every exact manifest and no extras',()=>{
 const source=room();const staged={...structuredClone(source),scheduleLegacySeriesV1:structuredClone(expected)};
 assert.deepEqual(migration.verifyLegacyScheduleSeriesStage(source,staged),{status:'MATCH',counts:{series:2,occurrences:3},issues:{}});
 for(const change of [s=>delete s.scheduleLegacySeriesV1,s=>delete s.scheduleLegacySeriesV1['copy-single'],s=>s.scheduleLegacySeriesV1['copy-old'].items.a.date='2026-12-13',s=>s.scheduleLegacySeriesV1.extra={},s=>s.schedules.a.revision++,s=>s.schedules.a.title='changed']){
  const bad=structuredClone(staged);change(bad);assert.equal(migration.verifyLegacyScheduleSeriesStage(source,bad).status,'DIFFERENT');
 }
 assert.equal(migration.verifyLegacyScheduleSeriesStage({meta:{users:['Alice']}},{meta:{users:['Alice']}}).status,'MATCH');
});
test('the shared writer can delete migrated legacy members without rewriting the manifest',async()=>{
 const currentSchedules=room().schedules,scope={status:'bound',roomId:'room-a',uid:'alice',displayName:'Alice',role:'editor'},calls=[],db={};
 for(const [selectedId,memberIds,receipt] of [['b',['a','b'],expected['copy-old']],['c',['c'],expected['copy-single']]]){
  const result=await commitFormalScheduleSeriesDelete({scope,roomId:scope.roomId,selection:{kind:'schedule',collection:'schedules',selectedId,memberIds,fingerprints:Object.fromEntries(memberIds.map(id=>[id,{revision:2}]))},deleteScope:'all',currentSchedules,receipt,now:40,db,available:()=>true,firebaseModules:{ref:d=>d,update:async(d,p)=>calls.push(p)}});
  assert.deepEqual(result.deletedIds,memberIds);const patch=calls.at(-1);assert.deepEqual(Object.keys(patch).filter(k=>k.includes('/schedules/')).sort(),memberIds.map(id=>'rooms/room-a/schedules/'+id));assert.equal(Object.keys(patch).some(k=>k.includes('scheduleLegacySeriesV1')),false);
 }
});

test('receipt reader requests only the exact series leaf and refuses an expired or viewer scope',async()=>{
 const {readFormalScheduleSeriesReceipt}=await import('../board-schedule-series-delete-v1.mjs');
 const scope={status:'bound',roomId:'room-a',uid:'alice',displayName:'Alice',role:'editor'},db={},paths=[];let live=true;
 const base={scope,roomId:scope.roomId,db,available:()=>live,firebaseModules:{ref:(d,p)=>{assert.equal(d,db);return p;},get:async p=>{paths.push(p);return {val:()=>({seriesId:p.split('/').at(-1)})};}}};
 for(const [seriesId,path] of [['copy-old','rooms/room-a/scheduleLegacySeriesV1/copy-old'],['native-batch-v1-a','rooms/room-a/scheduleBatchV1/native-batch-v1-a']]){
  assert.deepEqual(await readFormalScheduleSeriesReceipt({...base,seriesId}),{seriesId});assert.equal(paths.at(-1),path);
 }
 for(const override of [{seriesId:'bad/key'},{seriesId:'native-batch-v1-'},{scope:{...scope,role:'viewer'},seriesId:'copy-old'},{roomId:'room-b',seriesId:'copy-old'}])await assert.rejects(()=>readFormalScheduleSeriesReceipt({...base,...override}));
 assert.equal(paths.length,2);
 const retired={...base,seriesId:'copy-old',firebaseModules:{...base.firebaseModules,get:async()=>{live=false;return {val:()=>({seriesId:'copy-old'})};}}};
 await assert.rejects(()=>readFormalScheduleSeriesReceipt(retired),/write-not-available/);
});
