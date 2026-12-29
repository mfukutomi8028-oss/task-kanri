// Classify a single commit's changed paths into a fast required CI gate.
// Full integration runs are always available manually and run nightly.
// Conservative fallback: unknown JavaScript and CI infrastructure run every suite.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// 画面はOriginひとつ。どの画面部品を直しても、起動と主要操作の検査は必ず通す。
const CORE_SMOKE = ['tests/modern-display-v356.spec.mjs', 'tests/origin-modern-v372.spec.mjs', 'tests/startup-direct-mode-v415.spec.mjs'];
const SCHEDULE = [...CORE_SMOKE, 'tests/recurrence-reservation-v657.spec.mjs'];
const THEME = [...CORE_SMOKE, 'tests/origin-accessibility-v720.spec.mjs'];

function isFullInfrastructure(file) {
  return file.startsWith('.github/workflows/')
    || /^(package(-lock)?\.json|playwright\.config\.mjs|firebase\.json)$/.test(file)
    || /^(test-harness\/(run-protocol|static-server|run-firebase-browser)\.mjs)$/.test(file);
}

// Paths that can change messaging behavior or its Edge/Rules release surface.
export function isMessagingPath(file) {
  return isFullInfrastructure(file) || ['app.js', 'config.js', 'board-session.js'].includes(file)
    || /^(origin-messaging|workspace-messaging|origin-modern-v372)/.test(file)
    || /^security\//.test(file) || /^firebase\.messaging/.test(file)
    || /^tests\/origin-messaging-/.test(file) || /^test-harness\/(edge-|messaging-)/.test(file);
}

export function classifyPaths(changedFiles, eventName = 'pull_request') {
  if (!Array.isArray(changedFiles)) throw new TypeError('changedFiles must be an array');
  const files = [...new Set(changedFiles.map(p => String(p).trim()).filter(Boolean))];
  const forceFull = eventName === 'schedule' || eventName === 'workflow_dispatch';
  const targets = new Set();
  let fullBrowser = forceFull;
  let firebase = forceFull;
  let authorization = forceFull;
  // Messaging release gate (Edge type check, boot smoke, retries-0 messaging
  // browser specs on Chromium and WebKit): only for messaging-related changes.
  let messaging = forceFull;
  const add = (...items) => items.forEach(item => targets.add(item));
  // 名前を変えた・消した検査は、実行対象に入れると起動に失敗するため、主要検査で代える。
  const addSpec = file => fs.existsSync(path.join(ROOT, file)) ? add(file) : add(...CORE_SMOKE);
  for (const file of files) {
    if (isMessagingPath(file)) messaging = true;
    if (isFullInfrastructure(file) || file === 'app.js' || file === 'config.js') {
      fullBrowser = true; firebase = true; authorization = true;
      continue;
    }
    if (/^(firebase\..*\.json|firebase-rules\.json|database\.rules.*|.*\.rules\.json)$/.test(file)) {
      firebase = true; authorization = true; add(...CORE_SMOKE); continue;
    }
    if (/^(tests\/firebase-|tests\/firebase-emulator-)/.test(file)) {
      firebase = true; continue;
    }
    if (/^(tests\/staged-auth-|test-harness\/(security-rules|firebase-admin-staging|staged-auth|migration-roundtrip|synthetic-room|legacy-migration))/.test(file)) {
      authorization = true; continue;
    }
    if (file.startsWith('test-harness/')) {
      // Protocol discovers *.test.mjs automatically. Helpers are reviewed
      // through Protocol; unknown executable helpers fail closed.
      if (!file.endsWith('.test.mjs') && !/^test-harness\/(ci-scope-v590|ci-failure-digest|pages-|build-pages-runtime)/.test(file)) {
        fullBrowser = true; firebase = true; authorization = true;
      }
      continue;
    }
    if (file.startsWith('tests/') && file.endsWith('.spec.mjs')) {
      addSpec(file); continue;
    }
    if (/^origin-/.test(file)) {
      add(...CORE_SMOKE); continue;
    }
    if (/^(ui-date-segment-|date-segment-|recurrence-)/.test(file)) {
      add(...SCHEDULE);
      if (file.endsWith('.js')) firebase = true;
      continue;
    }
    if (/^color-themes-/.test(file)) {
      add(...THEME); continue;
    }
    if (/^(workspace-|todo-sync-|task-delete-|comment-|workflow-|dependencies-|reminders-|inbox-|archive-|duplicate-merge-|user-registration-)/.test(file) && file.endsWith('.js')) {
      add(...CORE_SMOKE); firebase = true;
      if (/user-registration|auth|permission|rule/.test(file)) authorization = true;
      continue;
    }
    if (/^(index\.html|.*\.css|assets\/)/.test(file)) {
      add(...CORE_SMOKE); continue;
    }
    if (/^(release-|docs\/|.*\.md$)/.test(file)) {
      // Deployment and release contracts remain covered by Protocol and
      // the separate Pages preflight/verification workflow.
      continue;
    }
    if (file.endsWith('.js') || file.endsWith('.mjs') || file.endsWith('.html') || file.endsWith('.json')) {
      fullBrowser = true; firebase = true; authorization = true;
    }
  }
  if (fullBrowser) {
    firebase = true;
    authorization = true;
  }
  const runBrowser = fullBrowser || targets.size > 0;
  const sortedTargets = [...targets].sort();
  // 全体実行は、件数の多いspecが1台を占有しないようテスト単位で4つに分ける。
  const shards = fullBrowser ? [1, 2, 3, 4] : runBrowser ? [1] : [];
  return Object.freeze({
    mode: fullBrowser ? 'full' : runBrowser ? 'targeted' : 'protocol-only',
    browser: runBrowser,
    firebase,
    authorization,
    messaging,
    fullBrowser,
    shardCount: shards.length,
    shards,
    targets: fullBrowser ? '' : sortedTargets.join(' ')
  });
}

function main() {
  const [filesPath, event] = process.argv.slice(2);
  if (!filesPath || !event) throw new Error('usage: ci-scope-v590.mjs changed-files.txt event');
  const files = fs.readFileSync(filesPath, 'utf8').split(/\r?\n/).filter(Boolean);
  const result = classifyPaths(files, event);
  const values = {
    mode: result.mode,
    browser: String(result.browser),
    firebase: String(result.firebase),
    authorization: String(result.authorization),
    messaging: String(result.messaging),
    full_browser: String(result.fullBrowser),
    shard_count: String(result.shardCount),
    shards: JSON.stringify(result.shards),
    targets: result.targets
  };
  for (const [name, value] of Object.entries(values)) console.log(name + '=' + value);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(); } catch (error) { console.error(error); process.exitCode = 1; }
}
