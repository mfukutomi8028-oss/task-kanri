import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const css = read('modern-display-v356.css');
const js = read('modern-display-v356.js');
const themeCss = read('color-themes-v329.css');
const manifest = read('release-manifest.js');

test('画面の切り替えは表示だけを受け持ち、業務データや別の保存経路を持たない', () => {
  assert.doesNotMatch(js, /\b(?:initializeApp|getDatabase|onValue|runTransaction|deleteTask|saveTask)\s*\(/);
  assert.doesNotMatch(js, /iframe|contentWindow|document\.write|innerHTML/i);
  assert.match(js, /dialog\[open\]/);
  assert.match(js, /task-dragging/);
});

test('通常の画面はOriginだけで、予備の画面はこの端末の選択として残る', () => {
  assert.match(manifest, /=== 'classic' \? 'classic' : 'modern'/);
  assert.match(manifest, /workBoardFallbackDisplay/);
  assert.doesNotMatch(manifest, /workBoardDisplayV356|journal|palette/i);
  assert.doesNotMatch(js, /journal|palette/i);
  assert.equal((js.match(/dataset\.wbDisplayChoice = /g) || []).length, 1);
});

test('Originの準備が済むまで、保存を受け持つ従来の画面を隠さない', () => {
  assert.equal((css.match(/\{/g) || []).length, (css.match(/\}/g) || []).length);
  for (const rule of css.match(/html\[data-wb-display="modern"\][^{,]*app-shell[^{,]*/g))
    assert.match(rule, /data-modern-origin-ready="true"/);
  assert.match(css, /#modernOriginRoot \{display:none !important;\}/);
});

test('撤去した画面のファイルが残っていない', () => {
  for (const name of ['palette-display-v358.css', 'palette-display-v358.js', 'palette-next-v369.css', 'palette-next-v369.js',
    'journal-display-v367.css', 'journal-display-v367.js'])
    assert.equal(existsSync(new URL('../' + name, import.meta.url)), false, name);
  assert.doesNotMatch(read('patch-responsibilities.json'), /"id": "(?:journal|palette)-display"/);
  assert.doesNotMatch(read('app.js'), /journal/i);
});

test('8 pure, 6 pastel and 5 dark color themes stay available', () => {
  for (const type of [
    'pure-blue','pure-red','pure-green','pure-yellow','pure-orange','pure-purple','pure-cyan','pure-pink',
    'pastel-blue','pastel-lilac','pastel-mint','pastel-rose','pastel-peach','pastel-lemon',
    'night-navy','night-charcoal','night-forest','night-plum','night-mocha'
  ]) assert.ok(themeCss.includes('data-wb-color-theme="' + type + '"'), type + ' missing');
});
