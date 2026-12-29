import test from 'node:test';
import assert from 'node:assert/strict';
import '../calendar-export-core.js';

const core = globalThis.WorkBoardCalendarExport;
const schedule = (id, startAt, endAt, change = {}) => ({ id, title: `合成${id}`, startAt, endAt, assignee: '田中', location: '', memo: '', revision: 2, ...change });
const snapshot = {
  roomId: 'test', roomName: 'システム課', currentUser: '田中',
  schedules: [schedule('a', '2027-01-10T09:30', '2027-01-10T10:00', { location: '会議室;2, 奥', memo: '1行目\n2行目' }), schedule('night', '2027-01-09T22:00', '2027-01-10T01:00'), schedule('days', '2027-01-11T00:00', '2027-01-13T00:00'),
    schedule('whole', '2027-01-14T00:00', '2027-01-14T23:59'), schedule('utc', '2027-01-10T03:00:00.000Z', '2027-01-10T04:00:00.000Z'), schedule('other', '2027-01-10T09:00', '2027-01-10T10:00', { assignee: '佐藤' }),
    schedule('everyone', '2027-01-10T09:00', '2027-01-10T10:00', { assignee: 'システム課' }), schedule('broken', 'x', 'y'), schedule('out', '2027-02-01T09:00', '2027-02-01T10:00'), schedule('zero', '2027-01-15T09:00', '2027-01-15T09:00')],
  tasks: [{ id: 't1', title: '発注', dueDate: '2027-01-12', dueTime: '17:00', assignee: '田中', projectId: 'p1', description: '説明', revision: 5 }, { id: 't2', title: '済み', dueDate: '2027-01-12', completed: true }, { id: 't3', title: '別の人', dueDate: '2027-01-12', assignee: '佐藤' }, { id: 't4', title: '期限なし', dueDate: '' }],
  projects: [{ id: 'p1', name: '合成の計画', revision: 3, milestones: { m1: { name: '開始', dueDate: '2027-01-20', done: false }, m2: { name: '終わり', dueDate: '2027-01-21', done: true } } }, { id: 'p2', name: '古い', archived: true, milestones: { m3: { name: '古', dueDate: '2027-01-20' } } }]
};
const all = { schedules: true, tasks: true, milestones: true };
const pick = change => core.collect({ snapshot, from: '2027-01-10', to: '2027-01-31', kinds: all, ...change });
const ids = items => items.map(item => item.id);
const events = text => text.replace(/\r\n /g, '').split('BEGIN:VEVENT\r\n').slice(1).map(block => Object.fromEntries(block.split('\r\n').filter(line => line.includes(':')).map(line => [line.slice(0, line.indexOf(':')), line.slice(line.indexOf(':') + 1)])));

test('期間に重なるものだけを、種類・自分の分・プロジェクトで選ぶ', () => {
  assert.deepEqual(ids(pick()), ['schedule-a', 'schedule-night', 'schedule-days', 'schedule-whole', 'schedule-utc', 'schedule-other', 'schedule-everyone', 'schedule-zero', 'task-t1', 'task-t3', 'milestone-p1-m1']);
  assert.deepEqual(ids(pick({ mine: true, kinds: { schedules: true, tasks: true } })), ['schedule-a', 'schedule-night', 'schedule-days', 'schedule-whole', 'schedule-utc', 'schedule-everyone', 'schedule-zero', 'task-t1']);
  assert.deepEqual(ids(pick({ projectId: 'p1' })), ['task-t1', 'milestone-p1-m1']);
  assert.equal(ids(pick({ from: '2027-01-11' })).includes('schedule-night'), false, '日をまたぐ予定は、終わった日の翌日からは含めない');
  for (const range of [{ from: '2027-02-01' }, { from: 'x' }, { to: '2030-01-01' }]) assert.equal(pick(range), null);
});

test('時刻は世界標準時、終日は日付で書き、終わりの日は翌日にする', () => {
  const [a, night, days, whole, utc, zero] = events(core.write(pick({ mine: true }), { roomId: 'test', title: '予定' })).filter((_, index) => [0, 1, 2, 3, 4, 6].includes(index));
  const at = text => new Date(text).toISOString().slice(0, 19).replace(/[-:]/g, '') + 'Z';
  assert.deepEqual([a.DTSTART, a.DTEND], [at('2027-01-10T09:30'), at('2027-01-10T10:00')]);
  assert.deepEqual([night.DTSTART, night.DTEND], [at('2027-01-09T22:00'), at('2027-01-10T01:00')]);
  assert.deepEqual([days['DTSTART;VALUE=DATE'], days['DTEND;VALUE=DATE']], ['20270111', '20270113']);
  assert.deepEqual([whole['DTSTART;VALUE=DATE'], whole['DTEND;VALUE=DATE']], ['20270114', '20270115']);
  assert.equal(utc.DTSTART, '20270110T030000Z');
  assert.notEqual(zero.DTSTART, zero.DTEND, '長さの無い予定は1時間にする');
});

test('番号は毎回同じで、直すと版が上がる。記号と改行は決まりどおりに書く', () => {
  const write = now => core.write(pick({ mine: true }), { roomId: 'test', title: '予定', now });
  const [first] = events(write(1)), [again] = events(write(2)), task = events(write(1)).find(item => item.UID.startsWith('task-'));
  assert.equal(first.UID, again.UID); assert.equal(first.SEQUENCE, '2'); assert.equal(task.SEQUENCE, '5');
  assert.equal(first.LOCATION, '会議室\\;2\\, 奥'); assert.equal(first.DESCRIPTION, '担当：田中', 'メモは選ばないと入らない');
  assert.equal(events(core.write(pick({ withMemo: true }), { roomId: 'test', title: 'x' }))[0].DESCRIPTION, '担当：田中\\n1行目\\n2行目');
  assert.equal(task.SUMMARY, '期限：発注'); assert.equal(task.TRANSP, 'TRANSPARENT'); assert.equal(first.TRANSP, 'OPAQUE');
});

test('1行は75バイトまでで、文字の途中では折らない', () => {
  const long = 'とても長い件名😀'.repeat(20), text = core.write([{ id: 'x', title: long, from: '2027-01-01', to: '2027-01-01' }], { roomId: 'test', title: 'x' });
  for (const line of text.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75);
  assert.equal(events(text)[0].SUMMARY, long); assert.equal(text.includes('\ufffd'), false);
});
