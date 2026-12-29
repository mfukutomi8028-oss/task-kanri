import test from 'node:test';
import assert from 'node:assert/strict';
await import('../sensitive-text-core.js');
const { find } = globalThis.WorkBoardSensitiveText;
const kinds = (text, rules) => find(text, rules).map(item => `${item.kind}:${item.text}`);

test('電話番号を、書き方の違いと全角に関わらず見つける', () => {
  const rules = { phone: true };
  for (const [text, expected] of [['折り返しは090-1234-5678まで', '090-1234-5678'], ['０９０－１２３４－５６７８', '090-1234-5678'], ['内線ではなく0312345678へ', '0312345678'], ['代表 042(123)4567', '042(123)4567'], ['03-1234-5678です', '03-1234-5678']])
    assert.deepEqual(kinds(text, rules), [`phone:${expected}`], text);
  for (const text of ['2027-01-12に実施', '01-12-2027', '#1234 を参照', '10,000円', '型番 0120-12', 'https://example.com/0312345678', '192.168.0.10']) assert.deepEqual(kinds(text, rules), [], text);
});
test('決めた桁数の番号だけを見つけ、日付、金額、件数は拾わない', () => {
  const rules = { digits: 8 };
  assert.deepEqual(kinds('患者 12345678 様、00012345も', rules), ['digits:12345678', 'digits:00012345']);
  for (const text of ['1234567', '123456789', '20270112', '12345678円', '12345678 件', '12,345,678', '¥12345678', 'A-12345678', '1234.5678', '12345678/2']) assert.deepEqual(kinds(text, rules), [], text);
  assert.deepEqual(kinds('270112', { digits: 6 }), [], '年月日の6桁は拾わない');
  assert.deepEqual(kinds('987654', { digits: 6 }), ['digits:987654']);
});
test('マイナンバーとカードの番号は、確かめ算が合うものだけ', () => {
  const rules = { number: true };
  assert.deepEqual(kinds('1234 5678 9018', rules), ['number:1234 5678 9018']);
  assert.deepEqual(kinds('123456789012', rules), []);
  assert.deepEqual(kinds('4111-1111-1111-1111', rules), ['number:4111-1111-1111-1111']);
  assert.deepEqual(kinds('4111111111111112', rules), []);
});
test('メールアドレス。決めていない種類は見つけず、同じものは1回だけ', () => {
  assert.deepEqual(kinds('a@example.com と a@example.com', { mail: true }), ['mail:a@example.com']);
  assert.deepEqual(kinds('a@example.com 090-1234-5678 12345678', {}), []);
  assert.deepEqual(find(undefined, { phone: true }), []);
  assert.deepEqual(kinds('09012345678', { phone: true, digits: 11 }), ['phone:09012345678'], '1つの番号を2回は数えない');
});
