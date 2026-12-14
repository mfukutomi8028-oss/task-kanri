import test from 'node:test';
import assert from 'node:assert/strict';
import * as batch from '../board-schedule-batch-v1.mjs';
const room='rooms/room-a/',scope={status:'bound',roomId:'room-a',uid:'alice',displayName:'Alice',role:'editor'};
const row=(id,date,series='',link='task-a',revision=0)=>({id,title:'Meeting',startAt:date+'T01:00:00.000Z',endAt:date+'T02:00:00.000Z',assignee:'Alice',category:'IT',location:'Office',memo:'Keep',relatedTaskId:link,recurrenceSeriesId:series,recurrenceDate:series?date:'',createdBy:'Alice',updatedBy:'Alice',createdAt:30,updatedAt:30,revision});
test('backlink patch contains only the changed relationship leaves',()=>{
 assert.equal(typeof batch.scheduleTaskRefPatch,'function');
 const plan=batch.scheduleTaskRefPatch;
 assert.deepEqual(plan('room-a','s','','task-a'),{[room+'taskRefsV1/task-a/schedules/s']:true});
 assert.deepEqual(plan('room-a','s','task-a',''),{[room+'taskRefsV1/task-a/schedules/s']:null});
 assert.deepEqual(plan('room-a','s','task-a','task-b'),{[room+'taskRefsV1/task-a/schedules/s']:null,[room+'taskRefsV1/task-b/schedules/s']:true});
 assert.deepEqual(plan('room-a','s','task-a','task-a'),{});
 assert.deepEqual(plan('room-a','s','',''),{});
 for(const args of [['bad/path','s','','task-a'],['room-a','bad/path','','task-a'],['room-a','s','__proto__',''],['room-a','s','','a/b'],['room-a','s',null,'']])assert.throws(()=>plan(...args),/invalid-input/);
});
test('linked batch contains each schedule backlink in the same patch as the receipt',()=>{
 const series='native-batch-v1-linked',source=row('draft','2026-12-13'),items=[row('a','2026-12-14',series),row('b','2026-12-15',series)];
 const result=batch.planFormalScheduleBatch({scope,source,sourceIsDraft:true,items});assert.equal(result.ok,true);
 const receipt={actorUid:'alice',sourceId:'',sourceRevision:0,seriesId:series,firstId:'a',secondId:'b',items:{a:{slot:'s0',date:'2026-12-14'},b:{slot:'s1',date:'2026-12-15'}},slots:{s0:'a',s1:'b'},days:{'2026-12-14':'a','2026-12-15':'b'}};
 assert.deepEqual(result.patch,{[room+'schedules/a']:{...items[0],revision:1},[room+'schedules/b']:{...items[1],revision:1},[room+'scheduleBatchV1/'+series]:receipt,[room+'taskRefsV1/task-a/schedules/a']:true,[room+'taskRefsV1/task-a/schedules/b']:true});
});
