import test from 'node:test';
import assert from 'node:assert/strict';
const model=await import('../security/formal-task-filter-v1.mjs').catch(e=>{if(e.code!=='ERR_MODULE_NOT_FOUND')throw e;return {};});
const today='2026-12-09',done='完了',open='未着手';
const rows=[
 {id:'a',title:'ＰＣ 設定',description:'初期設定',lifecycleStatus:open,details:{assignee:'福冨',category:'PC',requester:'依頼者A',priority:'高',pinned:true,dueDate:'2026-12-08'},collections:{tags:['端末']},commentPreview:{recent:[{type:'作業メモ',text:'現在の本文'}]},history:[{text:'旧削除本文'}],secret:'秘密'},
 {id:'b',title:'Network',description:'配線',lifecycleStatus:done,details:{assignee:'土屋',category:'ネットワーク',priority:'低',pinned:false,dueDate:'2026-12-08'}},
 {id:'c',title:'プリンタ',customLifecycleStatus:'確認待ち',details:{assignee:'福冨',category:'プリンタ',priority:'高',pinned:false,dueDate:'2026-12-09'}},
 {id:'d',title:'未確認'},
 {id:'e',title:'明日の案件',lifecycleStatus:open}
];
const hints=[{id:'a',pinned:true,priority:1,due:'2026-12-08T23:59'},{id:'b',pinned:false,priority:3,due:'2026-12-08T23:59'},{id:'c',pinned:false,priority:1,due:'2026-12-09T09:00'},{id:'d',pinned:null,priority:null,due:null},{id:'e',pinned:false,priority:2,due:'2026-12-10T23:59'}];
const index=()=>model.buildFormalTaskFilterV1(rows,hints);
const matches=(conditions={},i=index())=>model.filterFormalTaskIdsV1(i,{...model.emptyFormalTaskFilterV1(),...conditions},today);
test('keyword search normalizes width, case and whitespace, using only projected fields',()=>{
 for(const [query,want] of [['pc設定',['a']],['NETWORK',['b']],['依頼者a',['a']],['端末',['a']],['現在の本文',['a']],['旧削除本文',[]],['秘密',[]],['確認待ち',['c']]])assert.deepEqual(matches({query}),want);
});
test('status and date filters distinguish completed, overdue, due today, future and unknown tasks',()=>{
 assert.deepEqual(matches({status:'open'}),['a','c','e']);assert.deepEqual(matches({status:'done'}),['b']);assert.deepEqual(matches({status:'status:確認待ち'}),['c']);
 assert.deepEqual(matches({date:'overdue'}),['a']);assert.deepEqual(matches({date:'today'}),['a','b','c']);assert.deepEqual(matches(),['a','b','c','d','e']);
});
test('multiple filters intersect instead of replacing one another',()=>{
 assert.deepEqual(matches({assignee:'福冨',priority:'高'}),['a','c']);assert.deepEqual(matches({assignee:'福冨',category:'PC',pinnedOnly:true,query:'端末'}),['a']);assert.deepEqual(matches({assignee:'福冨',category:'ネットワーク'}),[]);
});
test('viewer projection can use existing sort hints without guessing unavailable assignment or category',()=>{
 const viewer=model.buildFormalTaskFilterV1([{id:'a',title:'PC',lifecycleStatus:open},{id:'e',title:'明日',lifecycleStatus:open}],hints);
 assert.deepEqual(viewer.choices.assignee,[]);assert.deepEqual(viewer.choices.category,[]);assert.deepEqual(matches({priority:'高'},viewer),['a']);assert.deepEqual(matches({pinnedOnly:true},viewer),['a']);assert.deepEqual(matches({date:'overdue'},viewer),['a']);assert.deepEqual(matches({assignee:'福冨'},viewer),[]);
});
test('without sort hints use authorized detail fields, never infer unknown dates or status',()=>{
 const i=model.buildFormalTaskFilterV1(rows);assert.deepEqual(matches({pinnedOnly:true},i),['a']);assert.deepEqual(matches({date:'today'},i),['a','b','c']);assert.deepEqual(matches({priority:'高'},i),['a','c']);assert.equal(i.choices.hasDue,true);assert.equal(i.choices.hasStatus,true);
});
test('malformed filter conditions do not accidentally match all rows; unavailable fields remain explicit',()=>{
 assert.equal(matches({date:'unknown'}),null);assert.equal(matches({pinnedOnly:'yes'}),null);assert.equal(matches({query:'x'.repeat(201)}),null);
 const i=model.buildFormalTaskFilterV1([{id:'d',title:'未確認',details:{dueDate:'2026-02-30',priority:'wrong',pinned:'yes'}}]);assert.equal(i.choices.hasDue,false);assert.equal(i.choices.hasPinned,false);assert.deepEqual(i.choices.priority,[]);assert.deepEqual(matches({date:'today'},i),[]);
});
