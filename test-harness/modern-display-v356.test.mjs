import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const css = read('style.css');
const themeCss = read('color-themes-v329.css');
const THEMES = ['blue', 'pure-blue','pure-red','pure-green','pure-yellow','pure-orange','pure-purple','pure-cyan','pure-pink',
  'pastel-blue','pastel-lilac','pastel-mint','pastel-rose','pastel-peach','pastel-lemon',
  'night-navy','night-charcoal','night-forest','night-plum','night-mocha'];

test('画面はOriginだけで、準備が済むまで見せない', () => {
  assert.match(css, /#modernOriginRoot \{ display: none !important; \}/);
  assert.match(css, /html\[data-modern-origin-ready="true"\] #modernOriginRoot \{ display: block !important; \}/);
  for (const name of ['index.html', 'app.js', 'config.js', 'release-manifest.js', 'origin-modern-v372.js'])
    assert.doesNotMatch(read(name), /app-shell|wbDisplay|workBoardFallbackDisplay|journal|palette-next-v369/i, name);
});

test('撤去した画面のファイルが残っていない', () => {
  for (const name of ['modern-display-v356.js', 'modern-display-v356.css', 'palette-next-v369.js', 'journal-display-v367.js',
    'todo-ui-v142.css', 'compat'])
    assert.equal(existsSync(new URL('../' + name, import.meta.url)), false, name);
});

test('選べる色はすべて、共通の部品が使う色を持つ', () => {
  for (const theme of THEMES.slice(1)) assert.ok(themeCss.includes(`data-wb-color-theme="${theme}"`), theme);
  assert.match(themeCss, /color-scheme: ?dark/);
});
