import test from 'node:test';
import assert from 'node:assert/strict';
import * as mod from './staged-auth-ui-v580/formal-schedule-editor.mjs';
const schedule={id:'schedule-a',title:'設備点検',startAt:'2026-12-04T14:30:12.345Z',endAt:'2026-12-04T16:15:00.000Z',editor:{revision:4,assignee:'職員B',category:'定期作業',location:'会議室',memo:'資料を確認\n持参する'}};
const seed=row=>{assert.equal(typeof mod.scheduleTaskCreationSeed,'function','schedule-to-task seed missing');return mod.scheduleTaskCreationSeed(row);};
test('new task draft retains the saved schedule context and JST deadline across midnight',()=>{
 const before=structuredClone(schedule),result=seed(schedule);
 assert.deepEqual(result,{source:{scheduleId:'schedule-a',expectedRevision:4},draft:{title:'設備点検の準備',description:'関連予定：設備点検\n日時：2026-12-04 23:30:12.345 ～ 2026-12-05 01:15 JST\n場所：会議室\nメモ：資料を確認\n持参する',assignee:'職員B',category:'定期作業',status:'未着手',priority:'中',dueDate:'2026-12-04',dueTime:'23:30',requester:'',tags:['予定関連'],checklist:[{text:'準備内容確認',done:false},{text:'関係者へ連絡',done:false},{text:'当日対応',done:false},{text:'完了確認',done:false}],pinned:false,recurrence:'none'}});
 assert.deepEqual(schedule,before);
});
test('seed omits empty location and memo and retains the actual Japanese calendar date',()=>{
 const result=seed({...schedule,startAt:'2026-12-04T15:00:00.000Z',endAt:'2026-12-04T16:00:00.000Z',editor:{...schedule.editor,location:'',memo:''}});
 assert.equal(result.draft.dueDate,'2026-12-05');assert.equal(result.draft.dueTime,'00:00');
 assert.equal(result.draft.description,'関連予定：設備点検\n日時：2026-12-05 00:00 ～ 2026-12-05 01:00 JST');
});
test('linked, legacy, lossy and invalid revision schedules cannot seed a new linked task',()=>{
 for(const row of [null,undefined,{...schedule,editor:undefined},{...schedule,id:'../bad'},{...schedule,title:' 設備点検'},{...schedule,editor:{...schedule.editor,relatedTaskId:'task-a'}},{...schedule,editor:{...schedule.editor,revision:-1}},{...schedule,endAt:schedule.startAt},{...schedule,editor:{...schedule.editor,unexpected:true}}])assert.equal(seed(row),null);
});
test('source identity and revision are independent of later changes to the selected schedule',()=>{
 const row=structuredClone(schedule),result=seed(row);row.id='other';row.editor.revision=5;row.title='Changed';row.editor.memo='Changed';
 assert.deepEqual(result.source,{scheduleId:'schedule-a',expectedRevision:4});assert.ok(Object.isFrozen(result.source));
 assert.equal(result.draft.title,'設備点検の準備');assert.match(result.draft.description,/資料を確認/);
 // The task draft is editable; another form must not share checklist or tags.
 result.draft.checklist[0].done=true;result.draft.tags.push('追加');
 const next=seed(schedule);assert.equal(next.draft.checklist[0].done,false);assert.deepEqual(next.draft.tags,['予定関連']);
});
