import test from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../security/formal-task-layout-v1.mjs';
const scope={status:'bound',role:'viewer',uid:'alice',roomId:'room'};
const today='2026-12-09',key='formal-task-timeline-v1:room:alice';
const storage=()=>{const data=new Map();return {data,getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)};};
const rows=['old','a','b','c','next','none','unknown','reserved'].map(id=>({id}));
const hints=[['old','2026-12-08T23:59'],['a','2026-12-09T09:00'],['b','2026-12-09T23:59'],['c','2026-12-22T23:59'],['next','2026-12-23T00:00'],['none',''],['unknown',null],['reserved','2026-12-12T00:00']].map(([id,due])=>({id,due}));
test('14-day window includes both boundaries and moves by seven days',()=>{
  const p=m.formalTimelinePeriodV1('14',today);
  assert.deepEqual(p,{range:'14',start:today,end:'2026-12-22',days:14});
  assert.deepEqual(m.shiftFormalTimelineV1(p,1),{range:'14',start:'2026-12-16',end:'2026-12-29',days:14});
  assert.equal(m.shiftFormalTimelineV1(p,-1).start,'2026-12-02');
});
test('month window normalizes to first day and handles leap years and year boundaries',()=>{
  assert.deepEqual(m.formalTimelinePeriodV1('month','2028-02-29'),{range:'month',start:'2028-02-01',end:'2028-02-29',days:29});
  const p=m.formalTimelinePeriodV1('month','2026-12-20');assert.equal(m.shiftFormalTimelineV1(p,1).start,'2027-01-01');assert.equal(m.shiftFormalTimelineV1(p,-1).end,'2026-11-30');
  for(const [range,start] of [['7',today],['14','2026-02-30'],['month','bad'],['14','9999-12-31']])assert.equal(m.formalTimelinePeriodV1(range,start),null);
});
test('deadline groups retain every active card once, preserve same-day order and isolate undated or unknown',()=>{
  const ids=['b','old','a','c','next','none','unknown'],p=m.formalTimelinePeriodV1('14',today),before=structuredClone(rows);
  const groups=m.groupFormalTaskTimelineV1(rows,ids,hints,p);
  assert.deepEqual(groups.map(g=>[g.key,g.ids]),[['before',['old']],['date:2026-12-09',['b','a']],['date:2026-12-22',['c']],['after',['next']],['none',['none']],['unknown',['unknown']]]);
  assert.equal(groups.find(g=>g.key==='date:2026-12-09').date,today);assert.deepEqual(rows,before);
});
test('missing projection is unknown, invalid hint coverage or duplicate card ID fails closed',()=>{
  const p=m.formalTimelinePeriodV1('14',today);
  assert.deepEqual(m.groupFormalTaskTimelineV1(rows,['a','b'],null,p).map(g=>[g.key,g.ids]),[['unknown',['a','b']]]);
  assert.equal(m.groupFormalTaskTimelineV1(rows,['a'],hints.slice(1),p),null);
  assert.equal(m.groupFormalTaskTimelineV1(rows,['a','a'],hints,p),null);
  assert.equal(m.groupFormalTaskTimelineV1(rows,['missing'],hints,p),null);
  const malformed=hints.map(h=>h.id==='a'?{...h,due:'2026-02-30T23:59'}:h);assert.equal(m.groupFormalTaskTimelineV1(rows,['a'],malformed,p),null);
});
test('timeline mode and period persist only for current bound account and room',()=>{
  const s=storage();s.data.set('system-task-layout:room','timeline');
  assert.deepEqual(m.reviewLegacyTaskLayoutV1(s,scope),{status:'available',mode:'timeline'});
  assert.equal(m.importLegacyTaskLayoutV1(s,scope,'timeline').mode,'timeline');
  assert.deepEqual(m.readFormalTimelineV1(s,scope,today),{status:'ok',range:'14',start:today,stored:null});
  assert.equal(m.setFormalTimelineV1(s,scope,today,null,'month','2026-12-12').status,'ok');
  assert.equal(s.data.get(key),'month:2026-12-01');assert.equal(m.readFormalTimelineV1(s,{...scope,uid:'bob'},today).range,'14');
  assert.equal(m.readFormalTimelineV1(s,{...scope,roomId:'other'},today).start,today);assert.equal(m.readFormalTimelineV1(s,{...scope,status:'checking'},today).status,'invalid');
});
test('period preference compares observed value, preserves unknown storage and checks readback',()=>{
  const s=storage();s.data.set(key,'unknown');assert.equal(m.setFormalTimelineV1(s,scope,today,null,'14',today).status,'unavailable');assert.equal(s.data.get(key),'unknown');s.data.delete(key);
  assert.equal(m.setFormalTimelineV1(s,scope,today,null,'14',today).status,'ok');assert.equal(m.setFormalTimelineV1(s,scope,today,null,'month',today).status,'conflict');
  s.setItem=()=>{};assert.equal(m.setFormalTimelineV1(s,scope,today,'14:'+today,'month',today).status,'unavailable');
  assert.equal(m.readFormalTimelineV1(null,scope,today).status,'unavailable');
});
