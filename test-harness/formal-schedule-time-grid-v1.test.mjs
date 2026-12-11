import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as model from '../security/formal-schedule-display-v1.mjs';
const today='2026-12-11',week={range:'week',mode:'timegrid',anchor:today},day={range:'today',mode:'timegrid',anchor:null};
const row=(id,startAt,endAt)=>({id,title:id,startAt,endAt});
const makeGrid=(rows,p=week)=>{assert.equal(typeof model.buildScheduleTimeGridV1,'function');return model.buildScheduleTimeGridV1(rows,p,today);};
test('time-grid only supports today or rolling week and includes empty dates',()=>{
 assert.equal(model.scheduleDisplayPeriodV1(week,today)?.days,7);
 assert.equal(model.scheduleDisplayPeriodV1(day,today)?.days,1);
 assert.equal(model.scheduleDisplayPeriodV1({range:'month',mode:'timegrid',anchor:'2026-12-01'},today),null);
 assert.equal(model.shiftScheduleDisplayV1(week,today,1)?.anchor,'2026-12-18');
 assert.equal(makeGrid([]).days.length,7);
});
test('Japan time, 30-minute cells and short durations preserve one card',()=>{
 const g=makeGrid([row('a','2026-12-10T23:14:00Z','2026-12-10T23:16:00Z')]);
 assert.deepEqual(g.days[0].items,[{id:'a',startSlot:16,endSlot:17,lane:0,continues:false,carryIn:false,primary:true}]);
 assert.equal(g.days[0].lanes,1);
});
test('overlapping rounded cells use different lanes; adjacent cells reuse a lane',()=>{
 const g=makeGrid([row('a','2026-12-11T00:00:00Z','2026-12-11T01:00:00Z'),row('b','2026-12-11T00:15:00Z','2026-12-11T00:45:00Z'),row('c','2026-12-11T01:00:00Z','2026-12-11T01:30:00Z')]);
 assert.deepEqual(g.days[0].items.map(x=>x.lane),[0,1,0]);assert.equal(g.days[0].lanes,2);
});
test('midnight clipping, period-external and invalid records are explicit',()=>{
 const g=makeGrid([row('a','2026-12-11T14:59:00Z','2026-12-11T16:00:00Z'),row('b','2026-12-10T12:00:00Z','2026-12-11T01:00:00Z'),row('bad','2026-02-30T00:00:00Z','2026-03-01T00:00:00Z')],day);
 assert.deepEqual(g.days[0].items,[{id:'b',startSlot:0,endSlot:20,lane:0,continues:false,carryIn:true,primary:true},{id:'a',startSlot:47,endSlot:48,lane:0,continues:true,carryIn:false,primary:true}]);
 assert.deepEqual(g.outside,[]);assert.deepEqual(g.unknown,['bad']);
});
test('crowded dates fall back to a complete chronological list, not hidden cards',()=>{
 const rows=Array.from({length:5},(_,i)=>row('id'+i,'2026-12-11T01:00:00Z','2026-12-11T02:00:00Z'));
 const g=makeGrid(rows);assert.equal(g.days[0].dense,true);assert.deepEqual(g.days[0].ids,rows.map(x=>x.id));assert.equal(g.days[0].items.length,5);
});
test('duplicate record ids fail closed and old preference storage remains supported',()=>{
 const a=row('a','2026-12-11T01:00:00Z','2026-12-11T02:00:00Z');assert.equal(makeGrid([a,a]),null);
 const scope={status:'bound',role:'viewer',roomId:'room',uid:'u'},m=new Map(),storage={getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v)};
 const saved=model.setScheduleDisplayV1(storage,scope,today,null,week);assert.equal(saved.status,'ok');assert.deepEqual(model.readScheduleDisplayV1(storage,scope,today).preference,week);
});
