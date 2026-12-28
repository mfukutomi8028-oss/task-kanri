import test from 'node:test';
import assert from 'node:assert/strict';
import '../document-text.js';

const text = globalThis.WorkBoardDocumentText;

test('見出し・箇条書き・表・チェック・手順のコードを組み立てる', () => {
  const html = text.markup('# 目的\n本文1\n本文2\n\n・親\n　・子\n・次\n[ ] 未\n[x] 済\n2. 二\n3. 三\n> 引用\n---\n| 品名 | 数 |\n| --- | --- |\n| PC | 3 |\n```\nping **x**\n```');
  assert.equal(html, '<h3 id="doc-h1" tabindex="-1">目的</h3><p>本文1<br>本文2</p><ul><li>親<ul><li>子</li></ul></li><li>次</li></ul>'
    + '<ul class="doc-checks"><li><label><input type="checkbox" data-doc-check="7" disabled><span>未</span></label></li><li class="is-done"><label><input type="checkbox" data-doc-check="8" checked disabled><span>済</span></label></li></ul>'
    + '<ol start="2"><li>二</li><li>三</li></ol><blockquote>引用</blockquote><hr>'
    + '<div class="doc-table" tabindex="0" role="region" aria-label="表"><table><thead><tr><th>品名</th><th>数</th></tr></thead><tbody><tr><td>PC</td><td>3</td></tr></tbody></table></div><pre><code>ping **x**</code></pre>');
  assert.deepEqual(text.outline('■ 概要\n## **手順**'), [{ id: 1, level: 1, text: '概要' }, { id: 2, level: 2, text: '手順' }]);
});

test('HTMLや危ないリンクは、文字のまま出す', () => {
  const html = text.markup('<img src=x onerror=alert(1)> **<b>太字</b>** [押す](javascript:alert(1)) [社内](https://example.test/a?b="c") `<i>`\n| <script> |');
  assert.ok(!/<img|<b>|<i>|<script|href="javascript/.test(html));
  assert.match(html, /<strong>&lt;b&gt;太字/);
  assert.match(html, /<a href="https:\/\/example\.test\/a\?b=%22c%22" target="_blank" rel="noopener noreferrer">社内<\/a>/);
  assert.match(text.inline('詳しくは https://example.test/x。'), /href="https:\/\/example\.test\/x"/);
});

test('タスクの呼び出しは、番号だけを拾う', () => {
  assert.deepEqual(text.mentions('#12 と「#3」、a#4 と https://example.test/#5 と `#6` と #7a と #12'), [12, 3]);
  assert.equal(text.inline('#12 済', number => `<i>${number}</i>`), '<i>12</i> 済');
});

test('チェックの付け外しと、書くときの手伝い', () => {
  assert.equal(text.toggle('a\n　[ ] 確認', 1), 'a\n　[x] 確認');
  assert.equal(text.toggle('a', 0), null);
  assert.deepEqual(['・a', '　2. b', '[x] c', '・', 'd', '> e'].map(text.continuation), ['・', '　3. ', '[ ] ', null, '', '> ']);
  assert.deepEqual(text.mark(['a', '', '・b'], 'ol'), ['1. a', '', '2. b']);
  assert.deepEqual(text.mark(['・a', '・b'], 'ul'), ['a', 'b']);
  assert.deepEqual(text.mark(['## a'], 'h1'), ['# a']);
  assert.deepEqual(text.indent(text.indent(['・a'], 1), -1), ['・a']);
  assert.equal(text.fromTsv('品名\t数\nA|B\t3\n'), '| 品名 | 数 |\n| --- | --- |\n| A\\|B | 3 |');
  assert.equal(text.fromTsv('ふつうの文\n2行目'), '');
  assert.match(text.markup(text.fromTsv('品名\t数\nA|B\t3')), /<td>A\|B<\/td><td>3<\/td>/);
  assert.equal(text.fromNote('大事 な所', [{ start: 0, end: 3, flags: 1 }]), '**大事** な所');
});

test('版の違いを、足した行と消した行で示す', () => {
  assert.deepEqual(text.diff('a\nb\nc', 'a\nx\nc\nd').map(row => row.type[0] + row.text), ['sa', 'cb', 'ax', 'sc', 'ad']);
  assert.deepEqual(text.diff('', '').map(row => row.type), ['same']);
});

test('別の段落の変更は両方残し、同じ段落だけを選んでもらう', () => {
  const base = '目的\n\n手順1\n手順2\n\n連絡先';
  assert.equal(text.merge(base, base.replace('目的', '目的A'), `${base}\n追記`).text, '目的A\n\n手順1\n手順2\n\n連絡先\n追記');
  assert.equal(text.merge(base, base.replace('手順1\n', ''), base.replace('連絡先', '窓口')).text, '目的\n\n手順2\n\n窓口');
  assert.equal(text.merge(base, 'x', 'x').text, 'x');
  const both = text.merge(base, base.replace('手順2', '手順2（私）'), base.replace('手順2', '手順2（相手）'));
  assert.equal(both.conflicts, 1);
  assert.equal(both.text, null);
  const pick = choice => text.resolve(both.parts, [choice]);
  assert.equal(pick('mine'), base.replace('手順2', '手順2（私）'));
  assert.equal(pick('theirs'), base.replace('手順2', '手順2（相手）'));
  assert.equal(pick('all'), base.replace('手順2', '手順2（相手）\n手順2（私）'));
  // どの直し方でも、相手の文章が黙って消えない。
  const lines = Array.from({ length: 60 }, (_, index) => `行${index}`);
  for (let seed = 1; seed < 200; seed += 1) {
    const at = seed * 7 % 60, other = seed * 13 % 60, mine = [...lines], theirs = [...lines];
    mine[at] = `私${seed}`; theirs.splice(other, seed % 3 ? 1 : 0, `相手${seed}`);
    const result = text.merge(lines.join('\n'), mine.join('\n'), theirs.join('\n'));
    const all = result.text ?? text.resolve(result.parts, result.parts.filter(part => part.type === 'both').map(() => 'all'));
    assert.ok(all.includes(`私${seed}`) && all.includes(`相手${seed}`), String(seed));
  }
});

test('大きな文書でも、待たせずに計算する', () => {
  const long = Array.from({ length: 4000 }, (_, index) => `・項目 ${index} **太字** https://example.test/${index}`).join('\n');
  const started = Date.now();
  text.markup(long); text.diff(long, long.replace('項目 5 ', '変更 5 ').replace('項目 3990 ', '変更 ')); text.merge(long, `x\n${long}`, `${long}\ny`);
  assert.ok(Date.now() - started < 2500, `${Date.now() - started}ms`);
});

test('画像は、文書に付けたファイルだけを指し、外のサイトの画像は読み込まない', () => {
  const id = '0a1b2c3d-0000-4000-8000-000000000001', body = `前 ![配<線](file:${id}) 後\n![外](https://example.com/a.png)`;
  assert.deepEqual(text.pictures(body), [id]);
  assert.equal(text.markup(body).includes('<img'), false);
  assert.ok(text.markup(body).includes('（画像：配&lt;線）'));
  assert.ok(text.markup(body, { picture: (file, label) => `[${file}|${label}]` }).includes(`前 [${id}|配<線] 後`));
  assert.equal(text.plainInline(`![配線](file:${id})を見る`), '配線を見る');
});
