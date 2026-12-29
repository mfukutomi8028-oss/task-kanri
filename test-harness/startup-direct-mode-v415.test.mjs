import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = file => fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const manifest = read('release-manifest.js');
const index = read('index.html');
const app = read('app.js');
const modern = read('modern-display-v356.js');
const config = read('config.js');

test('startup: the display is decided before the first paint', () => {
  const choice = manifest.indexOf('root.dataset.wbDisplay = readMode();');
  const guard = manifest.indexOf('root.classList.add(bootClass);');
  assert.ok(choice > 0 && choice < guard);
  assert.match(modern, /startup\.readMode\(\)/);
});

test('startup: reveal requires app, assets, and selected display', () => {
  assert.match(manifest, /!assetsReady \|\| !coreReady \|\| !selectedDisplayReady\(\)/);
  assert.match(manifest, /root.dataset.modernOriginReady === 'true'/);
  assert.doesNotMatch(manifest, /paletteNextRoot|palette-display-v358|palette-next-v369/);
  assert.doesNotMatch(manifest, /setTimeout\(revealCurrentUi,\s*4000\)/);
  assert.match(index, /id="wbBootScreen"/);
  assert.match(index, /id="wbBootFallback"/);
  assert.match(manifest, /button.hidden = false/);
  assert.match(app, /WORK_BOARD_CORE_READY = true/);
  assert.match(read('origin-modern-v372.js'), /new Event\('workboard:display-ready'\)/);
});

test('startup: retired cache deletion controls and handlers are fully removed', () => {
  assert.doesNotMatch(index, /(?:roomCacheHelp|clearRoomCache)/);
  assert.doesNotMatch(app, /(?:roomCacheHelp|clearRoomCache|roomCacheKeys|syncRoomCacheClearUi)/);
  for (const file of ['ui-sidebar-v180.css','modern-display-v356.css','color-themes-v329.css'])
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

test('startup: load only the active screen bundle; keep cascade slots across later mode changes', () => {
  assert.match(manifest, /deferredDisplayAssets:\s*\{/);
  assert.match(manifest, /modern:\s*\{ styles: \[\], scripts: \["origin-note-editor-v671\.js", "rich-text\.js", "origin-people-picker\.js", "origin-drafts\.js", "origin-comments\.js", "origin-bulk-edit\.js", "origin-personal-sticky-v659\.js", "work-report-core\.js", "task-csv-core\.js", "print-sheet\.js", "origin-task-grid\.js", "origin-work-tools\.js", "search-text-core\.js", "task-filter-core\.js", "origin-task-conditions\.js", "origin-task-columns\.js", "origin-history\.js", "origin-saved-filters\.js", "origin-keys\.js", "origin-guide\.js", "backup-core\.js", "board-backup\.js", "origin-backup\.js", "origin-retention\.js", "company-brand-core\.js", "origin-company-brand\.js", "origin-news\.js", "origin-text-size\.js", "origin-links\.js", "origin-connection\.js", "origin-undo\.js", "origin-date-picks\.js", "origin-quick-edit\.js", "origin-quick-entry\.js", "origin-list-entry\.js", "origin-comment-phrases\.js", "calendar-layout-core\.js", "origin-calendar\.js", "day-focus-core\.js", "origin-todo-days\.js", "origin-day-focus\.js", "origin-recent\.js", "origin-trash\.js", "origin-audit-log\.js", "origin-role-view\.js", "project-privacy-core\.js", "project-privacy\.js", "origin-project-privacy\.js", "origin-people\.js", "origin-guests\.js", "origin-departments\.js", "origin-people-groups\.js", "origin-routine-parts\.js", "origin-bookings\.js", "origin-duty\.js", "origin-meetings\.js", "origin-ledger\.js", "origin-automation\.js", "calendar-export-core\.js", "origin-calendar-export\.js", "notice-core\.js", "board-push\.js", "origin-app-install\.js", "origin-app-entry\.js", "origin-trouble\.js", "notice-settings\.js", "notice-list-core\.js", "notice-later\.js", "origin-notice-settings\.js", "origin-category-style\.js", "origin-gantt-print\.js", "origin-task-links\.js", "origin-work-logs\.js", "origin-weekly\.js", "origin-workload\.js", "origin-company-overview\.js", "origin-bulletin\.js", "origin-checks\.js", "origin-apply\.js", "project-templates\.js", "document-text\.js", "project-documents\.js", "board-files\.js", "origin-files\.js", "origin-documents\.js", "origin-project-setup\.js", "origin-projects\.js", "qr-code\.js", "origin-intake\.js", "origin-start-guide\.js", "origin-modern-v372\.js"\] \}/);
  assert.match(config, /const INITIAL_MODE = document\.documentElement\.dataset\.wbDisplay \|\| 'classic'/);
  assert.match(config, /const STYLES = ALL_STYLES\.filter/);
  assert.match(config, /const SCRIPTS = \[/);
  assert.match(config, /preserveStyleOrder\(\);/);
  assert.match(config, /document\.head\.insertBefore\(link, styleSlots\.get\(marker\) \|\| null\)/);
  assert.match(config, /new MutationObserver\(handleDisplayChange\)/);
  assert.match(config, /const styleResults = await Promise\.all\(/);
  assert.match(config, /for \(const \[src, marker\] of scripts\) scriptResults\.push\(await loadScript\(src, marker\)\)/);
  assert.match(config, /if \(document\.documentElement\.dataset\.wbDisplay !== INITIAL_MODE\) handleDisplayChange\(\)/);
});

test('mode switch: failed assets are retried and the old selected view remains recoverable', () => {
  const css = read('modern-display-v356.css');
  assert.match(config, /if \(link\.dataset\.failed\) link\.remove\(\)/);
  assert.match(config, /if \(existing\.dataset\.failed\) existing\.remove\(\)/);
  assert.match(config, /if \(!ok && displayLoads\.get\(mode\) === loading\) displayLoads\.delete\(mode\)/);
  assert.match(config, /window\.WorkBoardDisplayAssets = Object\.freeze\(\{ ensure: ensureDisplayAssets \}\)/);
  assert.match(modern, /beginSwitch\(mode\)/);
  assert.match(modern, /watchSwitchAssets\(mode\)/);
  assert.match(modern, /data-wb-display-retry/);
  assert.match(modern, /data-wb-display-classic/);
  assert.match(modern, /workboard:display-ready/);
  assert.match(css, /#wbDisplaySwitchV459\[hidden\]/);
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
  assert.ok(sticky >= 0, 'Origin sticky must be in dynamicScripts, not only deferredDisplayAssets');
  assert.ok(sticky < origin, 'Origin sticky loads before Origin view activates');
  assert.ok(manifest.includes('modern: { styles: [], scripts: ["origin-note-editor-v671.js", "rich-text.js", "origin-people-picker.js", "origin-drafts.js", "origin-comments.js", "origin-bulk-edit.js", "origin-personal-sticky-v659.js", "work-report-core.js", "task-csv-core.js", "print-sheet.js", "origin-task-grid.js", "origin-work-tools.js", "search-text-core.js", "task-filter-core.js", "origin-task-conditions.js", "origin-task-columns.js", "origin-history.js", "origin-saved-filters.js", "origin-keys.js", "origin-guide.js", "backup-core.js", "board-backup.js", "origin-backup.js", "origin-retention.js", "company-brand-core.js", "origin-company-brand.js", "origin-news.js", "origin-text-size.js", "origin-links.js", "origin-connection.js", "origin-undo.js", "origin-date-picks.js", "origin-quick-edit.js", "origin-quick-entry.js", "origin-list-entry.js", "origin-comment-phrases.js", "calendar-layout-core.js", "origin-calendar.js", "day-focus-core.js", "origin-todo-days.js", "origin-day-focus.js", "origin-recent.js", "origin-trash.js", "origin-audit-log.js", "origin-role-view.js", "project-privacy-core.js", "project-privacy.js", "origin-project-privacy.js", "origin-people.js", "origin-guests.js", "origin-departments.js", "origin-people-groups.js", "origin-routine-parts.js", "origin-bookings.js", "origin-duty.js", "origin-meetings.js", "origin-ledger.js", "origin-automation.js", "calendar-export-core.js", "origin-calendar-export.js", "notice-core.js", "board-push.js", "origin-app-install.js", "origin-app-entry.js", "origin-trouble.js", "notice-settings.js", "notice-list-core.js", "notice-later.js", "origin-notice-settings.js", "origin-category-style.js", "origin-gantt-print.js", "origin-task-links.js", "origin-work-logs.js", "origin-weekly.js", "origin-workload.js", "origin-company-overview.js", "origin-bulletin.js", "origin-checks.js", "origin-apply.js", "project-templates.js", "document-text.js", "project-documents.js", "board-files.js", "origin-files.js", "origin-documents.js", "origin-project-setup.js", "origin-projects.js", "qr-code.js", "origin-intake.js", "origin-start-guide.js", "origin-modern-v372.js"] }'));
});
