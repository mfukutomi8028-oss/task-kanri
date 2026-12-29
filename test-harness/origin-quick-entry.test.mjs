import test from 'node:test';
import assert from 'node:assert/strict';
import '../task-csv-core.js';
import '../origin-task-grid.js';
import '../origin-quick-entry.js';

const { parse } = globalThis.WorkBoardOriginQuickEntry;
const board = { today: '2030-01-09', assignees: ['山田 太郎', '山本 花子', '自分'], categories: ['保守', '会議'] };
const read = (text, more = {}) => {
  const { title, tokens } = parse(text, { ...board, ...more });
  return { title, ...Object.fromEntries(tokens.map(token => [token.field, token.value || token.options])) };
};

test('空白で区切った語から、期限・担当・優先度・分類を読み取る', () => {
  assert.deepEqual(read('電話機の交換 明日 @花子 !高 #保守'), { title: '電話機の交換', due: '2030-01-10', assignee: '山本 花子', priority: '高', category: '保守' });
  assert.deepEqual(read('電話機の交換　１／１５　１５：００　＠山田太郎　！緊急'), { title: '電話機の交換', due: '2030-01-15', dueTime: '15:00', assignee: '山田 太郎', priority: '緊急' });
});
test('件名の一部の言葉や、読み取れない語は残す', () => {
  for (const text of ['明日の会議の資料', '受付番号 #123 の確認', '3-5 番の配線', '15:00 開始の会議', '開始 13/45', '明日', '@だれか へ連絡', '電話!高い'])
    assert.deepEqual(read(text), { title: text }, text);
});
test('候補が2人以上なら選んでもらい、外した語は件名に戻す', () => {
  assert.deepEqual(read('点検 @山'), { title: '点検 @山', assignee: ['山田 太郎', '山本 花子'] });
  assert.deepEqual(read('点検 明日 !高', { ignored: new Set(['明日']) }), { title: '点検 明日', priority: '高' });
});
test('曜日と、月や年をまたぐ日付', () => {
  // 2030-01-09 は水曜。
  for (const [word, date] of [['金曜', '2030-01-11'], ['水曜日', '2030-01-16'], ['来週の月曜', '2030-01-14'], ['来週日曜', '2030-01-20'], ['月末', '2030-01-31'], ['30日後', '2030-02-08'], ['2月3日', '2030-02-03']])
    assert.equal(read(`点検 ${word}`).due, date, word);
  assert.equal(read('点検 1/5', { today: '2029-12-28' }).due, '2030-01-05');
});
