import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = file => fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const manifest = read('release-manifest.js');
const index = read('index.html');
const app = read('app.js');
const config = read('config.js');

test('startup: the unfinished page is covered before the first paint', () => {
  assert.ok(manifest.indexOf('root.classList.add(bootClass);') > 0);
});

test('startup: reveal requires app, assets, and selected display', () => {
  assert.match(manifest, /!assetsReady \|\| !coreReady \|\| !displayReady\(\)/);
  assert.match(manifest, /root.dataset.modernOriginReady === 'true'/);
  assert.doesNotMatch(manifest, /paletteNextRoot|palette-display-v358|palette-next-v369/);
  assert.doesNotMatch(manifest, /setTimeout\(revealCurrentUi,\s*4000\)/);
  assert.match(index, /id="wbBootScreen"/);
  assert.match(index, /id="wbBootRetry"/);
  assert.doesNotMatch(index + manifest, /wbBootFallback/);
  assert.match(manifest, /retry\.hidden = false/);
  assert.match(app, /WORK_BOARD_CORE_READY = true/);
  assert.match(read('origin-modern-v372.js'), /new Event\('workboard:display-ready'\)/);
});

test('startup: retired cache deletion controls and handlers are fully removed', () => {
  assert.doesNotMatch(index, /(?:roomCacheHelp|clearRoomCache)/);
  assert.doesNotMatch(app, /(?:roomCacheHelp|clearRoomCache|roomCacheKeys|syncRoomCacheClearUi)/);
  for (const file of ['style.css','color-themes-v329.css'])
    assert.doesNotMatch(read(file), /(?:roomCacheHelp|clearRoomCache)/);
});

test('startup: parallel preload keeps dependency-sensitive JS execution order', () => {
  assert.match(config, /SCRIPT_PRELOAD_AHEAD = 6/);
  assert.match(config, /link.rel = 'preload'/);
  assert.match(config, /preloadUpcomingScripts\(scriptIndex\+\+\)/);
  assert.match(config, /await loadScript\(src, marker\)/);
  assert.match(config, /const stylesReady = bundled \? loadBundledStyles\(\) : Promise\.all\(/);
  assert.match(config, /styleResults\.push\(\.\.\.await stylesReady\)/);
  assert.ok(config.indexOf('const stylesReady = bundled ? loadBundledStyles() : Promise.all(') < config.lastIndexOf('await loadScript(src, marker)'));
  assert.ok(config.lastIndexOf('await loadScript(src, marker)') < config.indexOf('await stylesReady'));
  assert.ok(config.indexOf('await stylesReady') < config.lastIndexOf('notifyAssetsReady(styleResults, scriptResults)'));
});

test('Origin personal sticky loader is registered and executed before the Origin view', () => {
  const dynamicLine = manifest.split('\n').find(line => line.trim().startsWith('dynamicScripts: ['));
  assert.ok(dynamicLine, 'dynamicScripts declaration is present');
  const format = dynamicLine.indexOf('"note-text-format-v671.js"');
  const memo = dynamicLine.indexOf('"work-features-v167.js"');
  const editor = dynamicLine.indexOf('"origin-note-editor-v671.js"');
  const sticky = dynamicLine.indexOf('"origin-personal-sticky-v659.js"');
  const origin = dynamicLine.indexOf('"origin-modern-v372.js"');
  assert.ok(format >= 0 && format < memo && memo < editor && editor < sticky,
    'the shared note model starts before persistence, and the editor before Origin sticky UI');
  assert.ok(sticky >= 0, 'Origin sticky must be in dynamicScripts');
  assert.ok(sticky < origin, 'Origin sticky loads before Origin view activates');
});
