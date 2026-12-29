import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import { discoverProtocolTests, protocolArgs, childExitCode } from './run-protocol.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = relative => fs.readFileSync(path.join(ROOT, relative), 'utf8');

function extractStringArray(source, name) {
  const match = source.match(new RegExp(`${name}:\\s*\\[([\\s\\S]*?)\\]\\s*(?:,|\\n\\s*\\})`));
  assert.ok(match, `${name} must exist in release-manifest.js`);
  return [...match[1].matchAll(/"([^"]+)"/g)].map(item => item[1]);
}

function listFiles(dir, suffix) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return listFiles(full, suffix);
    return entry.name.endsWith(suffix) ? [full] : [];
  });
}

test('release manifest points only to existing assets and keeps dynamic assets in inventory', () => {
  const manifest = read('release-manifest.js');
  const required = extractStringArray(manifest, 'requiredAssets');
  const styles = extractStringArray(manifest, 'dynamicStyles');
  const scripts = extractStringArray(manifest, 'dynamicScripts');

  assert.ok(required.length > 20, 'required asset inventory unexpectedly small');
  assert.equal(new Set(required).size, required.length, 'requiredAssets contains duplicates');
  assert.equal(new Set(styles).size, styles.length, 'dynamicStyles contains duplicates');
  assert.equal(new Set(scripts).size, scripts.length, 'dynamicScripts contains duplicates');

  for (const relative of required) {
    assert.ok(fs.existsSync(path.join(ROOT, relative)), `release asset is missing: ${relative}`);
  }

  for (const relative of [...styles, ...scripts]) {
    assert.ok(required.includes(relative), `dynamic asset must also be required: ${relative}`);
  }
});

test('every root script and style is declared in the manifest or loaded by a page', () => {
  const declared = new Set(extractStringArray(read('release-manifest.js'), 'requiredAssets'));
  const pages = fs.readdirSync(ROOT).filter(name => name.endsWith('.html')).map(read).join('\n');
  const unused = fs.readdirSync(ROOT)
    .filter(name => /\.(?:js|css)$/.test(name) && name !== 'config.example.js')
    .filter(name => !declared.has(name) && !pages.includes(name));
  assert.deepEqual(unused, [], '使われていないファイルが残っている');
});

test('release version is the same in the manifest, every page and the notes', () => {
  const version = read('release-manifest.js').match(/version:\s*"(\d+)"/)?.[1];
  assert.match(read('release-manifest.js'), new RegExp(`const VERSION = '${version}'`));
  assert.equal(read('release-notes.md').match(/^## Ver\.(\d+)/m)?.[1], version);
  for (const page of ['index.html', 'request.html', 'admin.html']) {
    const versions = new Set([...read(page).matchAll(/\?v=(\d+)/g)].map(match => match[1]));
    assert.deepEqual([...versions], [version], `${page} の版番号`);
  }
});

test('release-check.ps1 runs the existing release contract', () => {
  const source = read('release-check.ps1');
  const files = [...source.matchAll(/'(test-harness\/[^']+\.test\.mjs)'/g)].map(match => match[1]);
  assert.deepEqual(files, ['test-harness/release-contract.test.mjs']);
  assert.match(source, /if \(\$exitCode -ne 0\)/);
});

test('bootstrap order keeps manifest before loader and application module', () => {
  const html = read('index.html');
  const manifestAt = html.indexOf('release-manifest.js');
  const configAt = html.indexOf('config.js');
  const appAt = html.indexOf('app.js');
  assert.ok(manifestAt >= 0 && configAt > manifestAt && appAt > configAt,
    'index.html must load release-manifest.js -> config.js -> app.js in that order');

  const config = read('config.js');
  assert.match(config, /window\.WORK_BOARD_RELEASE\?\.version/,
    'config.js must derive the runtime release from the manifest');
  assert.match(config, /workboard:assets-ready/,
    'asset loader must publish the assets-ready contract');
});

test('all root JavaScript files pass Node syntax parsing', () => {
  const files = fs.readdirSync(ROOT)
    .filter(name => name.endsWith('.js'))
    .sort();
  const failures = [];
  for (const file of files) {
    const result = spawnSync(process.execPath, ['--check', path.join(ROOT, file)], { encoding: 'utf8' });
    if (result.status !== 0) failures.push(`${file}: ${result.stderr || result.stdout}`);
  }
  assert.deepEqual(failures, []);
});

test('GitHub Pages has one deployment workflow', () => {
  const workflowDir = path.join(ROOT, '.github', 'workflows');
  const workflowFiles = [
    ...listFiles(workflowDir, '.yml'),
    ...listFiles(workflowDir, '.yaml')
  ];
  const deployers = workflowFiles.filter(file => fs.readFileSync(file, 'utf8').includes('actions/deploy-pages@'));
  assert.equal(deployers.length, 1,
    `expected exactly one Pages deploy workflow, found: ${deployers.map(file => path.relative(ROOT, file)).join(', ')}`);
  const pages = fs.readFileSync(deployers[0], 'utf8');
  assert.match(pages, /^concurrency:\s*\n\s*group: "pages"\s*\n\s*cancel-in-progress: false\s*$/m,
    'Pages must finish an active deployment instead of cancelling it on each main push');
  assert.match(pages, /needs: build/);
  assert.match(pages, /needs: deploy/);
});


test('CI keeps Protocol mandatory, selects impacted suites, and protects nightly full regression', () => {
  const yaml = read('.github/workflows/regression-checks.yml');
  const section = name => {
    const prefix = '\n  ' + name + ':\n';
    const start = yaml.indexOf(prefix);
    assert.ok(start >= 0, 'missing CI job: ' + name);
    const bodyStart = start + prefix.length;
    const remainder = yaml.slice(bodyStart);
    const nextJob = remainder.search(/\n  [a-z]+:\n/);
    return nextJob >= 0 ? remainder.slice(0, nextJob) : remainder;
  };
  const scope = section('scope');
  const protocol = section('protocol');
  const browser = section('browser');
  const authorization = section('authorization');
  const firebase = section('firebase');
  const gate = section('regression');
  // Messaging release gate (review 4): Edge type check and boot, retries-0 specs.
  const messaging = section('messaging');
  assert.match(messaging, /needs: scope[\s\S]*if: \$\{\{ needs\.scope\.outputs\.messaging == 'true' \}\}/);
  assert.match(messaging, /deno check --no-lock --node-modules-dir=none security\/supabase\/workboard-messaging\/index\.ts/);
  assert.match(messaging, /node test-harness\/edge-boot-smoke\.mjs/);
  assert.match(messaging, /npx playwright test -c playwright\.messaging\.config\.mjs/);
  assert.match(read('playwright.messaging.config.mjs'), /retries: 0/);

  // Concurrent PR/main updates may supersede each other. The nightly full
  // check must use a distinct concurrency key and never be cancelled by push.
  assert.match(yaml, /schedule:\s*\n\s*- cron: '0 18 \* \* \*'/);
  assert.match(yaml, /workflow_dispatch:/);
  assert.match(yaml, /group: regression-\$\{\{ github\.event_name \}\}-/);
  assert.match(yaml, /cancel-in-progress: \$\{\{ github\.event_name == 'push' \|\| github\.event_name == 'pull_request' \}\}/);
  assert.match(scope, /fetch-depth: 0/);
  assert.match(scope, /node test-harness\/ci-scope-v590\.mjs/);
  assert.match(scope, /Diff base unavailable: force full integration verification/);
  assert.match(scope, /mode: \$\{\{ steps\.select\.outputs\.mode \}\}/);
  assert.match(scope, /targets: \$\{\{ steps\.select\.outputs\.targets \}\}/);

  assert.match(protocol, /run: npm run test:protocol 2>&1 \| tee protocol-results\.log/);
  assert.match(protocol, /run: \.\/release-check\.ps1/);
  assert.doesNotMatch(protocol, /Install Chromium|Setup Java for Firebase RTDB Emulator/);

  // Full mode runs four isolated browser shards.
  // Other impacted specs use one shard; empty targets must fail closed.
  assert.match(browser, /needs: scope/);
  assert.match(browser, /if: \$\{\{ needs\.scope\.outputs\.browser == 'true' \}\}/);
  assert.match(browser, /fail-fast: false/);
  assert.match(browser, /shard: \$\{\{ fromJSON\(needs\.scope\.outputs\.shards\) \}\}/);
  assert.ok(browser.includes('npm run test:ui -- --fully-parallel --shard=${{ matrix.shard }}/${{ needs.scope.outputs.shard_count }}'));
  assert.match(read('playwright.config.mjs'), /workers:\s*process\.env\.CI \? 1/);
  assert.ok(browser.includes('Browser shard ${{ matrix.shard }}/${{ needs.scope.outputs.shard_count }}'));
  assert.match(browser, /npx playwright test "\$\{selected\[@\]\}"/);
  assert.match(browser, /Targeted checks must not be empty/);
  assert.match(browser, /name: browser-report-\$\{\{ github\.run_id \}\}-shard-\$\{\{ matrix\.shard \}\}/);
  assert.match(browser, /npx playwright install --with-deps chromium/);
  assert.doesNotMatch(browser, /continue-on-error:\s*true/);

  assert.match(authorization, /if: \$\{\{ needs\.scope\.outputs\.authorization == 'true' \}\}/);
  for (const command of ['test:rules:v568', 'test:rules:v577', 'test:admin:v573',
    'test:auth:ui:v580', 'test:migration:v582']) {
    assert.match(authorization, new RegExp('npm run ' + command));
    assert.doesNotMatch(firebase, new RegExp('npm run ' + command));
  }
  assert.match(firebase, /if: \$\{\{ needs\.scope\.outputs\.firebase == 'true' \}\}/);
  assert.match(firebase, /run: npm run test:firebase/);
  assert.match(firebase, /npx playwright install --with-deps chromium/);
  assert.match(firebase, /Setup Java for Firebase RTDB Emulator/);
  assert.doesNotMatch(firebase, /matrix:/);
  assert.doesNotMatch(firebase, /continue-on-error:\s*true/);

  for (const name of ['scope', 'protocol', 'browser', 'authorization', 'firebase']) {
    assert.match(gate, new RegExp('needs\\.' + name + '\\.result'));
  }
  assert.match(gate, /needs: \[scope, protocol, browser, authorization, firebase, messaging\]/);
  assert.match(gate, /if: \$\{\{ always\(\) \}\}/);
  assert.match(gate, /if \[\[ "\$SCOPE_RESULT" != success \|\| "\$PROTOCOL_RESULT" != success \]\]/);
  assert.match(gate, /if \[\[ "\$required" == true && "\$actual" != success \]\]/);
  assert.match(gate, /if \[\[ "\$required" == false && "\$actual" != skipped \]\]/);
  assert.match(gate, /name: Summarize and enforce selected required checks/);
  assert.match(gate, /GITHUB_STEP_SUMMARY/);

  // The immutable lockfile remains authoritative and every executed suite
  // uses an integrity-checked npm ci, never a mutable npm install.
  const cache = /uses: actions\/cache@v4[\s\S]*?path: ~\/\.npm[\s\S]*?key: npm-\$\{\{ runner\.os \}\}-node24-\$\{\{ hashFiles\('package-lock\.json'\) \}\}/;
  for (const job of [protocol, browser, authorization, firebase]) {
    assert.match(job, cache);
    assert.match(job, /run: npm ci --no-audit --no-fund/);
    assert.doesNotMatch(job, /run: npm install --no-audit --no-fund/);
  }
  assert.match(read('.github/workflows/pages.yml'), cache);
  assert.match(read('.github/workflows/pages.yml'), /run: npm ci --no-audit --no-fund/);
  const packageManifest = JSON.parse(read('package.json'));
  const packageLock = JSON.parse(read('package-lock.json'));
  assert.equal(packageLock.lockfileVersion, 3);
  assert.deepEqual(packageLock.packages[''].devDependencies, packageManifest.devDependencies);
  assert.ok(Object.keys(packageLock.packages).length >= 500);

  // Failure logs remain diagnostic. CI propagates failure through pipefail
  // and does not hide a failed suite behind the selection summary.
  assert.match(browser, /set -euo pipefail/);
  assert.match(browser, /browser-results\.log[\s\S]*?test-results\/\*\*\/error-context\.md/);
  assert.match(browser, /name: Summarize browser test failures[\s\S]*?if: failure\(\)/);
  assert.match(browser, /ci-failure-digest\.mjs browser-results\.log/);
  assert.match(firebase, /shell: bash[\s\S]*?run: npm run test:firebase 2>&1 \| tee firebase-results\.log/);
  assert.match(firebase, /name: Summarize emulator test failures[\s\S]*?if: failure\(\)/);
  assert.match(firebase, /ci-failure-digest\.mjs firebase-results\.log/);
  assert.doesNotMatch(gate, /test:ui|test:firebase|test:protocol/);
});

test('Ver.473: Protocol discovery is deterministic, direct-only and shell-independent', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'protocol-v473-'));
  try {
    const directory = path.join(root, 'test-harness');
    fs.mkdirSync(path.join(directory, 'nested'), { recursive: true });
    for (const file of ['z.test.mjs', 'a.test.mjs', 'helper.mjs', 'legacy.spec.mjs']) {
      fs.writeFileSync(path.join(directory, file), '');
    }
    fs.writeFileSync(path.join(directory, 'nested', 'hidden.test.mjs'), '');
    const tests = discoverProtocolTests(root);
    assert.deepEqual(tests, [
      path.join('test-harness', 'a.test.mjs'),
      path.join('test-harness', 'z.test.mjs')
    ]);
    assert.deepEqual(protocolArgs(tests), ['--test', ...tests]);
    assert.throws(() => protocolArgs([]), /実行対象が空/);
    assert.equal(childExitCode({ status: 0, signal: null }), 0);
    assert.equal(childExitCode({ status: 7, signal: null }), 7);
    assert.equal(childExitCode({ status: null, signal: 'SIGTERM' }), 1);
    assert.throws(() => childExitCode({ error: new Error('spawn error') }), /spawn error/);
    fs.rmSync(path.join(directory, 'a.test.mjs'));
    fs.rmSync(path.join(directory, 'z.test.mjs'));
    assert.throws(() => discoverProtocolTests(root), /見つかりません/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('Ver.473: npm Protocol runner discovers every direct test from the active checkout', () => {
  const packageJson = JSON.parse(read('package.json'));
  assert.equal(packageJson.scripts['test:protocol'], 'node test-harness/run-protocol.mjs');
  const tests = discoverProtocolTests(ROOT);
  const independent = fs.readdirSync(path.join(ROOT, 'test-harness'), { withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith('.test.mjs'))
    .map(entry => path.join('test-harness', entry.name)).sort();
  assert.deepEqual(tests, independent);
  assert.equal(new Set(tests).size, tests.length);
  assert.ok(tests.includes(path.join('test-harness', 'release-contract.test.mjs')));
  assert.ok(tests.includes(path.join('test-harness', 'firebase-access-boundary-v449.test.mjs')));
  assert.ok(!tests.some(p => p.startsWith('tests' + path.sep)));
});

test('PR release bump is strictly newer than main only when the PR changes it',()=>{
  // A non-release PR must not fail just because concurrent releases moved main.
  // Read the PR branch itself, not the synthetic merge checkout.
  const latest=process.env.WORK_BOARD_PR_BASE_SHA||'';
  const head=process.env.WORK_BOARD_PR_HEAD_SHA||'';
  if(!latest&&!head)return;
  for(const [name,sha] of [['main',latest],['PR head',head]])
    assert.match(sha,/^[0-9a-f]{40}$/i,name+' must be an exact SHA');
  function git(...args){
    const result=spawnSync('git',args,{cwd:ROOT,encoding:'utf8'});
    assert.equal(result.status,0,'PR release check: git '+args.join(' ')+
      (result.stderr?' ('+result.stderr.trim()+')':''));
    return result.stdout.trim();
  }
  const ancestor=git('merge-base',latest,head);
  const at=(sha,path)=>git('show',sha+':'+path);
  const proposed=at(head,'release-manifest.js');
  const old=at(ancestor,'release-manifest.js');
  if(proposed===old)return; // No release manifest change in this PR.
  const current=at(latest,'release-manifest.js');
  const version=source=>Number(source.match(/version:\s*"(\d+)"/)?.[1]||0);
  const releaseVersion=version(proposed),mainVersion=version(current);
  assert.ok(releaseVersion>mainVersion,
    'Release '+releaseVersion+' must be newer than main '+mainVersion+
    '. Rebase and choose the next available version.');
  const notesVersion=Number(at(head,'release-notes.md').match(/^## Ver\.(\d+)/m)?.[1]||0);
  assert.equal(notesVersion,releaseVersion,'Release notes must match the PR manifest.');
});
