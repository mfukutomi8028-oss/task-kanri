import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { REMINDER_SNOOZE_MS, reminderTiming, visibleReminders } from '../reminder-center.js';

const NOW = Date.parse('2026-12-28T10:00:00+09:00'), MINUTE = 60000;
const schedule = (key, start, end = start + 60) => ({ key, kind: 'schedule', at: NOW + start * MINUTE, until: NOW + end * MINUTE });

test('予定は残り時間を切り上げ、開始後は「始まっています」になる', () => {
  assert.equal(reminderTiming(schedule('a', 15), NOW).label, 'あと15分で始まります');
  assert.equal(reminderTiming(schedule('a', 0.2), NOW).label, 'あと1分で始まります');
  assert.equal(reminderTiming(schedule('a', 0), NOW).label, '始まっています');
  assert.equal(reminderTiming({ kind: 'task', at: NOW - 1 }, NOW).label, '確認の時間です');
});

test('確認するまで残り、確認済みと終了後は出ない', () => {
  const items = [schedule('later', 10), schedule('running', -5), schedule('ended', -60, 0), schedule('done', 3)];
  const { visible } = visibleReminders(items, { done: { done: true } }, NOW);
  assert.deepEqual(visible.map(item => item.key), ['running', 'later']);
});

test('「5分後に再通知」は指定時刻まで隠れ、その時刻に目が覚める', () => {
  const item = { key: 'task', kind: 'task', at: NOW - MINUTE };
  const records = { task: { snoozeUntil: NOW + REMINDER_SNOOZE_MS } };
  assert.deepEqual(visibleReminders([item], records, NOW), { visible: [], nextAt: NOW + REMINDER_SNOOZE_MS });
  assert.equal(visibleReminders([item], records, NOW + REMINDER_SNOOZE_MS).visible.length, 1);
  // 確認リマインダーだけなら、残り時間を書き換えるタイマーは不要。
  assert.equal(visibleReminders([item], {}, NOW).nextAt, 0);
});

test('残り分数の境目と終了時刻のうち早いほうで描き直す', () => {
  assert.equal(visibleReminders([schedule('a', 10.5)], {}, NOW).nextAt, NOW + 30000);
  assert.equal(visibleReminders([schedule('a', 10)], {}, NOW).nextAt, NOW + MINUTE);
  assert.equal(visibleReminders([schedule('a', -5, 20)], {}, NOW).nextAt, NOW + 20 * MINUTE);
});

test('Windows通知は消すまで残し、件名や内容を端末へ保存しない', async () => {
  const source = await readFile(new URL('../reminder-center.js', import.meta.url), 'utf8');
  assert.match(source, /requireInteraction: true/);
  assert.doesNotMatch(source, /setInterval/);
  assert.equal(source.match(/localStorage\.setItem/g).length, 1);
  assert.doesNotMatch(source, /record\([^)]*(title|note)/);
});
