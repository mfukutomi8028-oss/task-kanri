import test from 'node:test';
import assert from 'node:assert/strict';
import '../company-brand-core.js';
const core = globalThis.WorkBoardCompanyBrandCore;

test('企業の色は、白い文字が読める濃さになるまで暗くする', () => {
  assert.equal(core.readable('#2a3bb7'), '#2a3bb7');
  for (const color of ['#ffff00', '#ffffff', '#ff8800', '#00ff00', '#777777']) assert.ok(core.contrast(core.readable(color), '#ffffff') >= 4.5, color);
  assert.equal(core.readable('red'), ''); assert.equal(core.readable(undefined), '');
  assert.equal(Math.round(core.contrast('#000000', '#ffffff')), 21);
});
test('ロゴは比を保って枠に収め、小さい画像は大きくしない', () => {
  assert.deepEqual(core.fit(1200, 400), { width: 240, height: 80 });
  assert.deepEqual(core.fit(100, 1000), { width: 8, height: 80 });
  assert.deepEqual(core.fit(40, 20), { width: 40, height: 20 });
  assert.equal(core.fit(0, 10), null);
});
test('ロゴとして受け取るのは、決まった形の小さな画像だけ', () => {
  assert.ok(core.isLogo('data:image/png;base64,iVBORw0KGgo='));
  for (const value of ['data:image/svg+xml;base64,PHN2Zz4=', 'https://example.com/a.png', 'data:image/png;base64,"onerror', `data:image/png;base64,${'A'.repeat(28001)}`, null]) assert.equal(core.isLogo(value), false);
});
