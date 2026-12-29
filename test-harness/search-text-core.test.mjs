import test from 'node:test';
import assert from 'node:assert/strict';
import '../search-text-core.js';
const { fold, words, matcher, ranges } = globalThis.WorkBoardSearchText;

test('全角・半角、大文字・小文字、ひらがな・カタカナを同じ文字として比べる', () => {
  assert.equal(fold('ﾊﾞｯｸｱｯﾌﾟ'), fold('バックアップ'));
  assert.equal(fold('ばっくあっぷ'), fold('バックアップ'));
  assert.equal(fold('ＶＰＮ１２'), 'vpn12');
  assert.notEqual(fold('ハ'), fold('バ'));
});
test('入力した言葉をすべて含むものだけを選び、空の検索では絞り込まない', () => {
  assert.equal(matcher('ｻｰﾊﾞｰ 更新')('サーバーの更新'), true);
  assert.equal(matcher('サーバー　交換')('サーバーの更新'), false);
  assert.equal(matcher('サーバー 担当')(['サーバー', null, undefined], '担当'), true);
  assert.equal(matcher('undefined')([undefined, null]), false);
  assert.equal(matcher('  ')('何でも'), true);
  assert.deepEqual(words(' Ａ　b '), ['a', 'b']);
});
test('見つけた場所を、元の文章の位置で返す', () => {
  const cut = (text, query) => ranges(text, words(query)).map(([from, to]) => text.slice(from, to));
  assert.deepEqual(cut('定期ﾊﾞｯｸｱｯﾌﾟの確認', 'バックアップ'), ['ﾊﾞｯｸｱｯﾌﾟ']);
  assert.deepEqual(cut('VPNとＶＰＮ', 'vpn'), ['VPN', 'ＶＰＮ']);
  assert.deepEqual(cut('㈱テスト', '株'), ['㈱']);
  assert.deepEqual(cut('😀テスト', 'てすと'), ['テスト']);
  assert.deepEqual(cut('あいう', 'あい いう'), ['あいう']);
  assert.deepEqual(cut('なし', '見つからない'), []);
});
