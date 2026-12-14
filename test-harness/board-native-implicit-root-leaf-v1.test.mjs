import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../app.js',import.meta.url),'utf8');
const first=source.indexOf('    const prepare = current => {',source.indexOf('async function transactionRecord('));
const last=source.indexOf('\n    if (startIntent !== undefined)',first);
assert.ok(first>=0&&last>first);
const prepareSource=source.slice(first,last);
function prepareLeaf(current,draft,{create=false,expectedRevision=current?.revision??0}={}){
 const dependencies={available:()=>true,create,id:draft.id,expectedRevision,nextRecord:()=>draft,collection:'tasks',accountScope:{displayName:'Alice'}};
 return new Function(...Object.keys(dependencies),prepareSource+'\nreturn prepare;')(...Object.values(dependencies))(current);
}
function leafFixture(){
 const current={id:'root',revision:2,createdBy:'Alice',createdAt:10,updatedBy:'Alice',status:'\u5b8c\u4e86',recurrence:'daily',nextRecurringTaskId:'rec-root-2026-12-21',recurringParentId:'',recurrenceRule:{seriesId:'',generatedCount:1,interval:2,occurrenceDate:'2026-12-19'}};
 const draft={...structuredClone(current),status:'Open',recurrenceRule:{...current.recurrenceRule,seriesId:'root'}};
 return {current,draft};
}
test('implicit root leaf preserves the raw empty identity on ordinary edits without changing the draft',()=>{
 for(const absent of [false,true]){
  const {current,draft}=leafFixture();if(absent)delete current.recurrenceRule.seriesId;
  const original=structuredClone(draft),base=structuredClone(current);
  assert.deepEqual(prepareLeaf(current,draft),{...draft,revision:3,recurrenceRule:{...draft.recurrenceRule,seriesId:''}});
  assert.deepEqual(draft,original);assert.deepEqual(current,base);
 }
});
test('implicit root leaf rejects a different series, recurrence mode, parent or stale revision',()=>{
 for(const mutate of [x=>{x.draft.recurrenceRule.seriesId='foreign';},x=>{x.draft.recurrence='weekly';},x=>{x.draft.recurrence='none';},x=>{x.current.recurringParentId=x.draft.recurringParentId='other';},x=>{x.current.recurrence=x.draft.recurrence='none';},x=>{x.draft.nextRecurringTaskId='';},x=>{x.current.recurrenceRule.seriesId='other';}]){
  const x=leafFixture();mutate(x);assert.throws(()=>prepareLeaf(x.current,x.draft),/write-not-available/);
 }
 const {current,draft}=leafFixture();assert.throws(()=>prepareLeaf(current,draft,{expectedRevision:1}),/revision-or-relation-mismatch/);
});
test('implicit root leaf keeps explicit identities and new-root creation unchanged',()=>{
 const {current,draft}=leafFixture();current.recurrenceRule.seriesId='root';
 assert.deepEqual(prepareLeaf(current,draft),{...draft,revision:3});
 const fresh={...draft,revision:0,nextRecurringTaskId:''};
 assert.deepEqual(prepareLeaf(null,fresh,{create:true}),{...fresh,revision:1});
});
