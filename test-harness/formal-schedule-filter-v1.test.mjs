import {test} from 'node:test';
import assert from 'node:assert/strict';
import {emptyScheduleFilterV1,buildScheduleFilterV1,filterScheduleIdsV1} from '../security/formal-schedule-filter-v1.mjs';
const scope={status:'bound',roomId:'r',uid:'u',role:'editor',displayName:'User',canWriteShared:true};
const row=(id,title,editor)=>({id,title,startAt:'2026-12-11T00:00:00.000Z',endAt:'2026-12-11T01:00:00.000Z',...(editor?{editor}:{})});
const meta=(assignee,category,extra={})=>({revision:1,assignee,category,location:'Room A',memo:'Check UPS',...extra});
const rows=[row('a','ＰＣ 点検',meta('User','IT',{relatedTaskId:'t'})),row('b','Meeting',meta('Other','Admin')),row('c','Legacy')];
const board=(s=scope,items=rows,tasks=[{id:'t',title:'Network setup'}])=>({...s,schedules:items,tasks});
const matches=(index,filter)=>filterScheduleIdsV1(index,{...emptyScheduleFilterV1(),...filter});
test('normalizes title and authorized memo/location/related task title',()=>{
 const i=buildScheduleFilterV1(board(),scope);
 assert.deepEqual(matches(i,{query:'pc\u3000点検'}),['a']);
 assert.deepEqual(matches(i,{query:'room a'}),['a','b']);
 assert.deepEqual(matches(i,{query:'check ups'}),['a','b']);
 assert.deepEqual(matches(i,{query:'network setup'}),['a']);
});
test('assignee and category are exact compound filters, not substring matches',()=>{
 const i=buildScheduleFilterV1(board(),scope);
 assert.deepEqual(i.assignees,['Other','User']);assert.deepEqual(i.categories,['Admin','IT']);
 assert.deepEqual(matches(i,{assignee:'User',category:'IT'}),['a']);
 assert.deepEqual(matches(i,{assignee:'User',category:'Admin'}),[]);
 assert.deepEqual(matches(i,{assignee:'Use'}),[]);
 assert.deepEqual(matches(i,{assignee:'User',query:'meeting'}),[]);
});
test('viewer may search titles only even if an unexpected editor object exists',()=>{
 const s={...scope,role:'viewer',canWriteShared:false},i=buildScheduleFilterV1(board(s),s);
 assert.deepEqual(i.assignees,[]);assert.deepEqual(i.categories,[]);
 assert.deepEqual(matches(i,{query:'pc'}),['a']);assert.deepEqual(matches(i,{query:'ups'}),[]);
 assert.deepEqual(matches(i,{assignee:'User'}),[]);
});
test('legacy and malformed editor fields do not become searchable metadata',()=>{
 const items=[row('a','Visible',meta('User','IT',{extra:'hidden'})),row('b','Legacy'),row('c','Other',meta('User','IT',{relatedTaskId:'absent'}))];
 const i=buildScheduleFilterV1(board(scope,items),scope);
 assert.deepEqual(matches(i,{query:'visible'}),['a']);assert.deepEqual(matches(i,{query:'ups'}),['c']);
 assert.deepEqual(matches(i,{query:'absent'}),[]);assert.deepEqual(matches(i,{category:'IT'}),['c']);
 assert.deepEqual(matches(i,{}),['a','b','c']);
});
test('duplicate record identities and stale or locked scope fail closed',()=>{
 assert.equal(buildScheduleFilterV1(board(scope,[rows[0],rows[0]]),scope),null);
 assert.equal(buildScheduleFilterV1(board(),{...scope,uid:'other'}),null);
 assert.equal(buildScheduleFilterV1(board(),{...scope,status:'locked'}),null);
 assert.equal(buildScheduleFilterV1(board(scope,rows,[{id:'t',title:'A'},{id:'t',title:'B'}]),scope),null);
});
test('invalid filter input is rejected; filters do not change input records',()=>{
 const b=board(),before=JSON.stringify(b),i=buildScheduleFilterV1(b,scope);
 assert.equal(filterScheduleIdsV1(i,{...emptyScheduleFilterV1(),query:'x'.repeat(201)}),null);
 assert.equal(filterScheduleIdsV1(i,{...emptyScheduleFilterV1(),extra:true}),null);
 assert.deepEqual(matches(i,{query:'missing'}),[]);assert.equal(JSON.stringify(b),before);
});
