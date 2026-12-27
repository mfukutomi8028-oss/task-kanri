import test from 'node:test';
import assert from 'node:assert/strict';
import { messagingListTime } from '../origin-messaging.js';

const at = value => new Date(value + '+09:00').getTime();
test('会話一覧の時刻は、今日・昨日・それ以前で読み取れる形になる', () => {
  const now = at('2027-01-02T09:30:00');
  assert.equal(messagingListTime(at('2027-01-02T08:05:00'), now), '08:05');
  assert.equal(messagingListTime(at('2027-01-01T23:59:00'), now), '昨日');
  assert.equal(messagingListTime(at('2026-12-31T10:00:00'), now), '2026/12/31');
  assert.equal(messagingListTime(at('2027-03-04T10:00:00'), at('2027-05-01T10:00:00')), '3/4');
});
