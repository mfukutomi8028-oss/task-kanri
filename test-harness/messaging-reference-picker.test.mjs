import {test} from 'node:test';
import assert from 'node:assert/strict';
import {projectPickerRow,filterSortPickerRows,createPickerSelection} from '../workspace-messaging-reference-picker.js';

const roomId='room-picker-test', now=Date.parse('2026-12-01T12:00:00+09:00');
const ref=(type,recordId)=>({roomId,type,recordId});
const available=(r,title)=>({status:'available',ref:r,title});
const items=[
  ['task',{id:'same',title:'外来PC初期設定',assignee:'担当A',status:'完了',completed:true,priority:'高',dueDate:'2026-11-30',updatedAt:now-86400000,createdAt:now-172800000}],
  ['task',{id:'new',title:'ネットワーク調査',assignee:'担当B',status:'進行中',completed:false,priority:'緊急',dueDate:'2026-12-03',updatedAt:now,createdAt:now-86400000}],
  ['task',{id:'undated',title:'古い未更新タスク',assignee:'担当A',status:'未着手',completed:false,priority:'低',updatedAt:0,createdAt:0}],
  ['schedule',{id:'future',title:'来月の予定',assignee:'担当A',startAt:'2027-01-01T10:00:00+09:00',endAt:'2027-01-01T11:00:00+09:00'}],
  ['schedule',{id:'overlap',title:'夜間対応',assignee:'担当B',startAt:'2026-11-30T23:00:00+09:00',endAt:'2026-12-01T02:00:00+09:00'}],
  ['memo',{id:'same',title:'PC手順書',updatedAt:now-1000}]
];
const projected=()=>items.map(([type,item])=>{const r=ref(type,item.id);return projectPickerRow(item,r,available(r,item.title));});
const ids=rows=>rows.map(row=>row.ref.type+':'+row.ref.recordId);
const filter=(options={})=>filterSortPickerRows(projected(),options,now);

test('default update order includes old completed and unchanged records, unknown timestamps last',()=>{
  assert.deepEqual(ids(filter()).slice(0,3),['task:new','memo:same','task:same']);
  assert.equal(filter().length,6);
  assert.ok(ids(filter()).includes('task:undated'));
  assert.ok(ids(filter()).includes('schedule:future'));
});

test('type, status and title or assignee search are independent of update timestamps',()=>{
  assert.deepEqual(ids(filter({type:'task',status:'完了'})),['task:same']);
  assert.deepEqual(ids(filter({type:'task',query:'担当A',completion:'open'})),['task:undated']);
  assert.deepEqual(ids(filter({query:'PC'})),['memo:same','task:same']);
  assert.deepEqual(ids(filter({type:'schedule',assignee:'担当A'})),['schedule:future']);
});

test('priority, deadline, oldest update and JST date intervals use actual values',()=>{
  assert.deepEqual(ids(filter({type:'task',sort:'priority'})),['task:new','task:same','task:undated']);
  assert.deepEqual(ids(filter({type:'task',sort:'date-asc'})),['task:same','task:new','task:undated']);
  assert.deepEqual(ids(filter({type:'task',sort:'updated-asc'})),['task:same','task:new','task:undated']);
  assert.deepEqual(ids(filter({type:'schedule',period:{from:'2026-12-01',to:'2026-12-01'}})),['schedule:overlap']);
  assert.deepEqual(ids(filter({type:'task',period:{from:'2026-12-01',to:'2026-12-31'}})),['task:new']);
});

test('projection never exposes an unavailable record or mismatched resolved reference',()=>{
  const [type,item]=items[0],r=ref(type,item.id);
  assert.equal(projectPickerRow(item,r,{status:'unavailable'}),null);
  assert.equal(projectPickerRow(item,r,available(ref('memo','same'),'wrong')),null);
});

test('selection retains distinct kinds, insertion order, and rejects a 21st distinct record',()=>{
  const selection=createPickerSelection();
  const task=ref('task','same'),memo=ref('memo','same');
  assert.equal(selection.add(task),true);
  assert.equal(selection.add(memo),true);
  assert.equal(selection.add(task),true);
  assert.deepEqual(selection.values(),[task,memo]);
  selection.move(memo,-1);
  assert.deepEqual(selection.values(),[memo,task]);
  selection.remove(task);
  for(let i=0;i<19;i++)assert.equal(selection.add(ref('task','extra'+i)),true);
  assert.equal(selection.values().length,20);
  assert.equal(selection.add(ref('task','overflow')),false);
  assert.equal(selection.values().length,20);
  selection.clear();assert.deepEqual(selection.values(),[]);
});


test('self and other-person filters distinguish actual assignees from missing metadata',()=>{
  assert.deepEqual(ids(filter({assigneeScope:'self',currentUser:'担当A'})),['task:same','task:undated','schedule:future']);
  assert.deepEqual(ids(filter({assigneeScope:'others',currentUser:'担当A'})),['task:new','schedule:overlap']);
  assert.deepEqual(ids(filter({assigneeScope:'unassigned',currentUser:'担当A'})),['memo:same']);
  assert.deepEqual(filter({assigneeScope:'self',currentUser:''}),[]);
  assert.deepEqual(filter({assigneeScope:'others',currentUser:''}),[]);
});

test('completion separates unfinished and finished records, treating ended events as finished and memos as open',()=>{
  const now=Date.parse('2026-12-27T12:00:00+09:00'),roomId='roomA';
  const row=(type,recordId,extra={})=>({ref:{roomId,type,recordId},title:recordId,assignee:'',status:'',completed:false,priority:'',updatedAt:1,createdAt:1,date:null,rangeEnd:null,day:'',...extra});
  const rows=[row('task','open'),row('task','done',{completed:true}),row('memo','memo'),
    row('schedule','ended',{date:now-7200000,rangeEnd:now-3600000}),row('schedule','running',{date:now-3600000,rangeEnd:now+3600000}),row('schedule','later',{date:now+3600000})];
  const names=completion=>filterSortPickerRows(rows,{completion,sort:'title'},now).map(item=>item.title).sort();
  assert.deepEqual(names('open'),['later','memo','open','running']);
  assert.deepEqual(names('finished'),['done','ended']);
  assert.equal(names('all').length,6);
});
test('every search word must match, in any order and across the listed keywords',()=>{
  const row={ref:{roomId:'roomA',type:'task',recordId:'a'},title:'月次バックアップ点検',assignee:'担当A',keywords:'サーバー 対応中',updatedAt:1,completed:false};
  const hits=query=>filterSortPickerRows([row],{query}).length;
  assert.deepEqual([hits('点検 月次'),hits('サーバー　月次'),hits('月次 該当なし')],[1,1,0]);
});
