import test from 'node:test';
import assert from 'node:assert/strict';
const mod=await import('./staged-auth-ui-v580/formal-schedule-editor.mjs').catch(e=>{if(e.code==='ERR_MODULE_NOT_FOUND')return {};throw e;});
const draft=row=>{assert.equal(typeof mod.scheduleEditorDraft,'function','schedule editor draft missing');return mod.scheduleEditorDraft(row);};
const values=input=>{assert.equal(typeof mod.scheduleEditorValues,'function','schedule editor validation missing');return mod.scheduleEditorValues(input);};
const row={id:'schedule-a',title:'Meeting',startAt:'2026-12-31T15:00:12.345Z',endAt:'2026-12-31T16:00:12.345Z',editor:{revision:4,assignee:'Alice',category:'Meeting',location:'Room A',memo:'Agenda\nSecond line'}};
const input={title:'Meeting',startLocal:'2027-01-01T00:00:12.345',endLocal:'2027-01-01T01:00:12.345',location:'Room A',memo:'Agenda\nSecond line'};
const canonical={title:'Meeting',startAt:row.startAt,endAt:row.endAt,location:'Room A',memo:'Agenda\nSecond line'};
test('schedule form draft preserves original revision, labels and precise JST times',()=>{
 assert.deepEqual(draft(row),{...input,...canonical,revision:4,assignee:'Alice',category:'Meeting'});assert.deepEqual(values(draft(row)),canonical);
});
test('unreviewed or lossy stored data remains read only rather than changing on an unrelated edit',()=>{
 for(const r of [{...row,editor:undefined},{...row,title:' Leading space'},{...row,title:'Line\nBreak'},{...row,id:'../bad'},{...row,startAt:'2026-12-31T15:00'},{...row,endAt:row.startAt},{...row,endAt:'9999-12-31T20:00:00.000Z'},...([{revision:-1},{revision:Number.MAX_SAFE_INTEGER},{location:'Room\nA'},{memo:'A\r\nB'},{memo:' trailing '},{assignee:' '},{category:'A\u0000B'},{extra:'unknown'}].map(patch=>({...row,editor:{...row.editor,...patch}})))])assert.equal(draft(r),null,JSON.stringify(r));
});
test('create and update fields use strict JST, bounded trimmed values and an increasing interval',()=>{
 assert.deepEqual(values({...input,title:' Meeting ',location:' Room A ',memo:' Agenda\nSecond line '}),canonical);
 for(const patch of [{title:' '},{title:'x'.repeat(81)},{title:'A\nB'},{location:'x'.repeat(61)},{location:'A\nB'},{memo:'x'.repeat(1001)},{memo:'A\rB'},{startLocal:'2026-02-30T09:00'},{startLocal:'2027-01-01T01:00:12.345'},{endLocal:'2026-12-31T23:59'},{endLocal:''},{startLocal:'2027-01-01T00:00Z'}])assert.equal(values({...input,...patch}),null,JSON.stringify(patch));
});
