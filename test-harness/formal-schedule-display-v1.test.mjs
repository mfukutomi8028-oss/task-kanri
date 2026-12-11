import {test} from 'node:test';
import assert from 'node:assert/strict';
import {scheduleDisplayPeriodV1,shiftScheduleDisplayV1,groupScheduleDisplayV1,readScheduleDisplayV1,setScheduleDisplayV1,scheduleDisplayKeyV1} from '../security/formal-schedule-display-v1.mjs';
const today='2026-12-09';
const scope={status:'bound',roomId:'room1',uid:'user1',role:'viewer'};
const memory=()=>{const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v)};};
const row=(id,startAt,endAt)=>({id,title:id,startAt,endAt});
test('today always follows the supplied Japan day; week and month have exclusive end',()=>{
 assert.deepEqual(scheduleDisplayPeriodV1({range:'today',mode:'list',anchor:null},today),{range:'today',mode:'list',start:today,end:'2026-12-10',days:1});
 assert.equal(scheduleDisplayPeriodV1({range:'week',mode:'list',anchor:'2026-12-29'},today).end,'2027-01-05');
 assert.equal(scheduleDisplayPeriodV1({range:'month',mode:'calendar',anchor:'2024-02-01'},today).days,29);
 assert.equal(scheduleDisplayPeriodV1({range:'week',mode:'calendar',anchor:today},today),null);
 assert.equal(scheduleDisplayPeriodV1({range:'month',mode:'list',anchor:'2026-02-30'},today),null);
});
test('previous and next use seven days or calendar months and today cannot shift',()=>{
 assert.deepEqual(shiftScheduleDisplayV1({range:'week',mode:'list',anchor:today},today,1),{range:'week',mode:'list',anchor:'2026-12-16'});
 assert.deepEqual(shiftScheduleDisplayV1({range:'month',mode:'calendar',anchor:'2026-12-01'},today,1),{range:'month',mode:'calendar',anchor:'2027-01-01'});
 assert.equal(shiftScheduleDisplayV1({range:'today',mode:'list',anchor:null},today,-1),null);
});
test('Japan date boundary, chronological grouping, outside and invalid rows',()=>{
 const rows=[row('late','2026-12-09T03:00:00.000Z','2026-12-09T04:00:00.000Z'),row('early','2026-12-08T15:00:00Z','2026-12-08T16:00:00Z'),row('outside','2026-12-09T15:00:00Z','2026-12-09T16:00:00Z'),row('bad','2026-02-30T01:00:00Z','2026-03-01T02:00:00Z')];
 assert.deepEqual(groupScheduleDisplayV1(rows,{range:'today',mode:'list',anchor:null},today),{days:[{date:today,ids:['early','late']}],outside:['outside'],unknown:['bad']});
});
test('calendar has every day, no duplicated records, and rejects ambiguous IDs',()=>{
 const p={range:'month',mode:'calendar',anchor:'2026-12-01'};
 const a=row('a','2026-12-01T00:00:00Z','2026-12-03T00:00:00Z');
 const g=groupScheduleDisplayV1([a],p,today);
 assert.equal(g.days.length,31);assert.deepEqual(g.days[0].ids,['a']);assert.equal(g.days.flatMap(x=>x.ids).length,1);
 assert.equal(groupScheduleDisplayV1([a,a],p,today),null);
});
test('account-local settings require confirmed readback and preserve other account',()=>{
 const s=memory(),v={range:'month',mode:'calendar',anchor:'2026-12-01'};
 assert.equal(readScheduleDisplayV1(s,scope,today).stored,null);
 const saved=setScheduleDisplayV1(s,scope,today,null,v);assert.equal(saved.status,'ok');assert.deepEqual(saved.preference,v);
 assert.equal(readScheduleDisplayV1(s,{...scope,uid:'user2'},today).stored,null);
 assert.equal(setScheduleDisplayV1(s,scope,today,null,v).status,'conflict');
 assert.equal(scheduleDisplayKeyV1({...scope,status:'locked'}),null);
});
test('unknown or failed storage remains unchanged and cannot claim save',()=>{
 const s=memory(),key=scheduleDisplayKeyV1(scope);s.setItem(key,'broken');
 assert.equal(readScheduleDisplayV1(s,scope,today).status,'unavailable');
 assert.equal(setScheduleDisplayV1(s,scope,today,null,{range:'today',mode:'list',anchor:null}).status,'unavailable');assert.equal(s.getItem(key),'broken');
 const noWrite={getItem:()=>null,setItem:()=>{}};
 assert.equal(setScheduleDisplayV1(noWrite,scope,today,null,{range:'week',mode:'list',anchor:today}).status,'unavailable');
});
