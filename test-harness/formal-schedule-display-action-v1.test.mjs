import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as model from '../security/formal-schedule-display-v1.mjs';
const today='2026-12-11',week={range:'week',mode:'timegrid',anchor:today},month={range:'month',mode:'calendar',anchor:'2026-12-01'};
const scope={status:'bound',uid:'user1',roomId:'room1',role:'editor',displayName:'Editor',canWriteShared:true};
const row={id:'schedule1',title:'Existing',startAt:'2026-12-11T00:00:00.000Z',endAt:'2026-12-11T01:00:00.000Z'};
const context=(s=scope,rows=[row])=>({scope:s,board:{status:'ready',data:{...s,schedules:rows}},blocked:false,canWrite:true});
const create=(date=today,slot=18)=>({kind:'create',date,slot});
const resolve=(c,p,a)=>{assert.equal(typeof model.resolveScheduleDisplayActionV1,'function');return model.resolveScheduleDisplayActionV1(c,p,today,a);};
test('calendar date opens an unsaved one-hour local-time draft',()=>{
 assert.deepEqual(resolve(context(),month,create('2026-12-15')),{kind:'create',seed:{startLocal:'2026-12-15T09:00',endLocal:'2026-12-15T10:00'}});
});
test('time-grid starts at the exact selected half-hour and handles year rollover',()=>{
 assert.deepEqual(resolve(context(),week,create(today,23)),{kind:'create',seed:{startLocal:today+'T11:30',endLocal:today+'T12:30'}});
 assert.deepEqual(resolve(context(),month,create('2026-12-31',47)),null);
 assert.deepEqual(resolve(context(),{range:'week',mode:'timegrid',anchor:'2026-12-31'},create('2026-12-31',47)),{kind:'create',seed:{startLocal:'2026-12-31T23:30',endLocal:'2027-01-01T00:30'}});
});
test('out-of-period, invalid dates, slot indexes and extra action fields are rejected',()=>{
 for(const a of [create('2026-12-18'),create('2026-02-30'),create(today,-1),create(today,48),create(today,2.5),{...create(),id:'schedule1'}])assert.equal(resolve(context(),week,a),null);
});
test('edit targets only a unique current schedule and does not alter its record',()=>{
 const c=context(),a={kind:'edit',id:'schedule1'};
 assert.deepEqual(resolve(c,week,a),a);assert.deepEqual(c.board.data.schedules,[row]);
 assert.equal(resolve(c,week,{kind:'edit',id:'absent'}),null);
 assert.equal(resolve(context(scope,[row,{...row}]),week,a),null);
});
test('viewer, unbound, stale board, busy editor and unavailable writer cannot open a write draft',()=>{
 for(const c of [context({...scope,role:'viewer'}),context({...scope,status:'locked'}),{...context(),blocked:true},{...context(),canWrite:false},{...context(),board:null},{...context(),scope:{...scope,uid:'user2'}},context({...scope,canWriteShared:false})]){
  assert.equal(resolve(c,week,create()),null);assert.equal(resolve(c,week,{kind:'edit',id:'schedule1'}),null);
 }
});
test('full collection blocks creation, but existing record edit remains possible',()=>{
 const c=context(scope,Array.from({length:500},(_,i)=>({...row,id:'s'+i})));
 assert.equal(resolve(c,week,create()),null);assert.deepEqual(resolve(c,week,{kind:'edit',id:'s0'}),{kind:'edit',id:'s0'});
});
