import test from 'node:test';
import assert from 'node:assert/strict';
const mod=await import('./staged-auth-ui-v580/formal-schedule-time.mjs').catch(e=>{if(e.code==='ERR_MODULE_NOT_FOUND')return {};throw e;});
const to=value=>{assert.equal(typeof mod.scheduleUtcToJapanInput,'function','JST input codec missing');return mod.scheduleUtcToJapanInput(value);};
const from=value=>{assert.equal(typeof mod.scheduleJapanInputToUtc,'function','JST input codec missing');return mod.scheduleJapanInputToUtc(value);};
test('Japan midnight converts to previous UTC day and year regardless of host timezone',()=>{
 assert.equal(from('2027-01-01T00:00'),'2026-12-31T15:00:00.000Z');assert.equal(to('2026-12-31T15:00:00.000Z'),'2027-01-01T00:00:00.000');
});
test('roundtrip retains existing seconds and milliseconds and accepts browser minute normalization',()=>{
 for(const value of ['2026-12-04T09:30:12.345Z','2024-02-29T15:59:59.009Z','2026-12-04T00:00:00.000Z'])assert.equal(from(to(value)),value);
 assert.equal(from('2026-12-04T09:30:12.3'),'2026-12-04T00:30:12.300Z');assert.equal(from('2026-12-04T09:30:12'),'2026-12-04T00:30:12.000Z');
});
test('invalid local dates, timezone suffix, unsupported year and overflow are rejected rather than normalized',()=>{
 for(const value of ['','2026-02-29T09:30','2026-04-31T09:30','2026-12-04T24:00','2026-12-04T09:60','2026-12-04T09:30Z','2026-12-04T09:30+09:00','0000-12-04T09:30','0001-01-01T00:00','2026-12-04T09:30:00.0000'])assert.equal(from(value),null,value);
 for(const value of ['2026-12-04T00:30','2026-02-30T00:00:00.000Z','9999-12-31T20:00:00.000Z','0000-01-01T00:00:00.000Z'])assert.equal(to(value),null,value);
});
