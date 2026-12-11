import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildScheduleTimeGridV1,groupScheduleDisplayV1} from '../security/formal-schedule-display-v1.mjs';
const today='2026-12-11',week={range:'week',mode:'timegrid',anchor:today},day={range:'today',mode:'timegrid',anchor:null};
const row=(id,startAt,endAt)=>({id,title:id,startAt,endAt});
const grid=(rows,p=week)=>buildScheduleTimeGridV1(rows,p,today);
const item=(id,startSlot,endSlot,lane,continues,carryIn=false,primary=true)=>({id,startSlot,endSlot,lane,continues,carryIn,primary});
test('overnight interval appears in both days with one primary record',()=>{
 const g=grid([row('night','2026-12-11T14:00:00Z','2026-12-11T17:00:00Z')]);
 assert.deepEqual(g.days[0].items,[item('night',46,48,0,true)]);
 assert.deepEqual(g.days[1].items,[item('night',0,4,0,false,true,false)]);
 assert.deepEqual(g.days.flatMap(d=>d.ids),['night']);
});
test('carry-in before selected period becomes its first visible primary card',()=>{
 const g=grid([row('carry','2026-12-10T12:00:00Z','2026-12-11T00:15:00Z')],day);
 assert.deepEqual(g.days[0].items,[item('carry',0,19,0,false,true)]);
 assert.deepEqual(g.days[0].ids,['carry']);assert.deepEqual(g.outside,[]);
});
test('exact midnight boundaries are half-open; no phantom next-day event',()=>{
 const g=grid([row('ends','2026-12-10T12:00:00Z','2026-12-10T15:00:00Z'),row('midnight','2026-12-11T13:00:00Z','2026-12-11T15:00:00Z'),row('starts','2026-12-11T15:00:00Z','2026-12-11T16:00:00Z')]);
 assert.deepEqual(g.outside,['ends']);assert.deepEqual(g.days[0].items,[item('midnight',44,48,0,false)]);
 assert.deepEqual(g.days[1].items,[item('starts',0,2,0,false)]);
});
test('multi-day continuation is clipped to seven days; counts remain unique',()=>{
 const rows=[row('long','2026-12-01T00:00:00Z','2026-12-31T00:00:00Z'),row('future','2026-12-17T15:00:00Z','2026-12-17T16:00:00Z')],before=JSON.stringify(rows);
 const g=grid(rows);assert.equal(g.days.length,7);assert.deepEqual(g.days.flatMap(d=>d.ids),['long']);assert.deepEqual(g.outside,['future']);
 for(const [i,d] of g.days.entries())assert.deepEqual(d.items,[item('long',0,48,0,true,true,i===0)]);
 assert.equal(JSON.stringify(rows),before);
});
test('continuations compete for lanes and dense-day fallback includes every segment',()=>{
 const rows=[row('carry','2026-12-11T14:00:00Z','2026-12-11T17:00:00Z'),...Array.from({length:4},(_,i)=>row('a'+i,'2026-12-11T15:00:00Z','2026-12-11T16:00:00Z'))];
 const g=grid(rows);assert.equal(g.days[1].dense,true);assert.equal(g.days[1].lanes,5);assert.deepEqual(g.days[1].items.map(x=>x.lane),[0,1,2,3,4]);assert.deepEqual(g.days[1].ids,['a0','a1','a2','a3']);
});
test('malformed times and duplicate identities remain explicit; list semantics unchanged',()=>{
 const rows=[row('invalid','2026-02-30T00:00:00Z','2026-03-01T00:00:00Z'),row('carry','2026-12-10T12:00:00Z','2026-12-11T00:15:00Z')];
 const g=grid(rows,day);assert.deepEqual(g.unknown,['invalid']);assert.deepEqual(g.days[0].ids,['carry']);assert.equal(grid([rows[1],rows[1]]),null);
 assert.deepEqual(groupScheduleDisplayV1(rows,{...day,mode:'list'},today),{days:[],outside:['carry'],unknown:['invalid']});
});
