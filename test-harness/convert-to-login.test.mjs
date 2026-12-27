import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { convertRooms, verifyBoard } from '../security/convert-to-login.mjs';
import { newSticky, isStickyNote } from '../personal-sticky-core-v659.js';
import { userKeyFromDisplayName } from '../personal-sticky-store-v659.js';

const sticky = (id, name) => newSticky({ id, ownerUid: userKeyFromDisplayName(name), roomId: 'room-a', now: 100 }).note;
const room = () => ({
  tasks: { t1: { title: '合成', assignee: '山田', revision: 4 } }, schedules: { s1: { title: '予定' } },
  knowledge: { k1: { text: '共有' } }, businessMemos: { m1: { title: 'メモ' } }, taskStarts: { t1: { date: '2026-12-01', revision: 1 } },
  todos: { d1: { id: 'd1', text: 'A', owner: '山田', revision: 2 }, d2: { id: 'd2', text: 'B', owner: '鈴木', revision: 1 } },
  personalStickyNotes: { [userKeyFromDisplayName('山田')]: { n1: sticky('n1', '山田') }, [userKeyFromDisplayName('鈴木')]: { n2: sticky('n2', '鈴木') } },
  meta: { users: ['山田', '鈴木'], statuses: ['未着手', '完了'], statusesByUser: { 山田: ['着手前', '完了'] }, _revisions: { users: 3, statusesByUser: 5 } },
  workflowV148: {
    dependencies: { t1: { t2: true } }, relations: {}, reminders: { 山田: { t1: { at: 9, note: '', updatedAt: 1 } } },
    savedViews: { 'origin-山田': { name: 'a' }, 共通: { name: 'b' } }
  },
  workflowV152: { archives: { t9: { archivedAt: 1 } }, duplicates: {}, inbox: { 鈴木: { e1: { taskId: 't1', readAt: 0 } } } }
});
const plan = (extra = {}) => ({ 'room-a': { members: { uidY: { name: '山田', role: 'admin' }, uidS: { name: '鈴木', role: 'editor' } }, ...extra } });

test('共有データはそのまま、個人データは持ち主の保存場所へ移る', () => {
  const source = room(), untouched = structuredClone(source);
  const { roomsV2, userBoards, report, skipped } = convertRooms({ rooms: { 'room-a': source, 'room-b': {} } }, plan());
  const { access, shared, personal } = roomsV2['room-a'];
  assert.deepEqual(source, untouched);
  assert.deepEqual(access.members, { uidY: { name: '山田', role: 'admin' }, uidS: { name: '鈴木', role: 'editor' } });
  assert.deepEqual(userBoards, { uidY: { 'room-a': true }, uidS: { 'room-a': true } });
  assert.deepEqual(shared.tasks, source.tasks);
  assert.deepEqual(shared.workflowV148.savedViews, { 共通: { name: 'b' } });
  assert.deepEqual(Object.keys(personal.uidY.todos), ['d1']);
  assert.deepEqual(personal.uidY.statusSettings, { list: ['着手前', '完了'], revision: 1 });
  assert.deepEqual(personal.uidY.savedViews, { 'origin-山田': { name: 'a' } });
  assert.deepEqual(Object.keys(personal.uidY.reminders), ['t1']);
  assert.deepEqual(Object.keys(personal.uidS.inbox), ['e1']);
  assert.equal(personal.uidS.stickyNotes.n2.ownerUid, 'uidS');
  assert.ok(isStickyNote(personal.uidS.stickyNotes.n2));
  assert.doesNotMatch(JSON.stringify(shared), /statusesByUser|stickyNotes|"owner"/, '個人データが共有側に残らない');
  assert.deepEqual(report, { 'room-a': { shared: 5, personal: 8, ignored: 0 } });
  assert.deepEqual(skipped, ['room-b']);
});

test('持ち主や移し先が決まらないデータがあれば、変換を止める', () => {
  const orphan = room(); orphan.todos.d3 = { id: 'd3', owner: '退職者' };
  assert.throws(() => convertRooms({ 'room-a': orphan }, plan()), /退職者（1件）/);
  assert.equal(convertRooms({ 'room-a': orphan }, plan({ ignoreOwners: ['退職者'] })).report['room-a'].ignored, 1);
  const unknown = room(); unknown.futureData = { a: 1 };
  assert.throws(() => convertRooms({ 'room-a': unknown }, plan()), /futureData/);
  const broken = room(); broken.personalStickyNotes[userKeyFromDisplayName('山田')].n1.content = null;
  assert.throws(() => convertRooms({ 'room-a': broken }, plan()), /読み取れない付箋/);
  assert.throws(() => convertRooms({ 'room-a': room() }, { 'room-a': { members: { uidY: { name: '山田', role: 'editor' } } } }), /管理者がいません/);
  assert.throws(() => convertRooms({ 'room-a': room() }, { 'room-a': { members: { uidY: { name: '山田', role: 'admin' }, uidX: { name: '山　田', role: 'editor' } } } }), /同じ名前/);
  assert.throws(() => convertRooms({ 'room-a': room() }, { 'room-x': plan()['room-a'] }), /room-x がありません/);
});

test('突き合わせは、欠けた個人データと変わった共有データを見つける', () => {
  const source = room(), { roomsV2 } = convertRooms({ 'room-a': source }, plan());
  const counts = { shared: 5, ignored: 0 };
  const lost = structuredClone(roomsV2['room-a']); delete lost.personal.uidS.inbox;
  assert.throws(() => verifyBoard(source, lost, counts), /件数が一致しません/);
  const changed = structuredClone(roomsV2['room-a']); changed.shared.tasks.t1.title = '別';
  assert.throws(() => verifyBoard(source, changed, counts), /tasks/);
});

test('コマンドは件数だけを表示し、既にある出力を上書きしない', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'convert-login-'));
  try {
    const file = name => path.join(folder, name);
    fs.writeFileSync(file('rooms.json'), JSON.stringify({ 'room-a': room() }));
    fs.writeFileSync(file('plan.json'), `\uFEFF${JSON.stringify(plan())}`);
    const run = () => spawnSync(process.execPath,
      [fileURLToPath(new URL('../security/convert-to-login.mjs', import.meta.url)), file('rooms.json'), file('plan.json'), file('out')], { encoding: 'utf8' });
    const first = run();
    assert.equal(first.status, 0, first.stderr);
    assert.match(first.stdout, /共有 5件、個人 8件、対象外 0件/);
    assert.doesNotMatch(first.stdout, /山田|鈴木|合成/);
    assert.equal(run().status, 1);
  } finally { fs.rmSync(folder, { recursive: true, force: true }); }
});
