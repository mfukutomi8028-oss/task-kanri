import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = relative => fs.readFileSync(path.join(ROOT, relative), 'utf8');

test('Firebase emulator configuration is isolated from production', () => {
  const config = JSON.parse(read('firebase.json'));
  assert.equal(config.database?.rules, 'firebase-rules.json', '本番と同じ規則で検査する');
  assert.equal(config.emulators?.auth?.host, '127.0.0.1');
  assert.equal(config.emulators?.auth?.port, 9099);
  assert.equal(config.emulators?.database?.host, '127.0.0.1');
  assert.equal(config.emulators?.database?.port, 9000);
  assert.equal(config.emulators?.ui?.enabled, false);

  const rules = JSON.parse(read('firebase-rules.json'));
  assert.equal(rules.rules?.['.read'], false);
  assert.equal(rules.rules?.['.write'], false);

  const pkg = JSON.parse(read('package.json'));
  assert.match(pkg.scripts?.['test:firebase'] || '', /emulators:exec/);
  assert.match(pkg.scripts?.['test:firebase'] || '', /--only auth,database .*account-rules-emulator\.mjs/);
  assert.match(pkg.scripts?.['test:firebase'] || '', /--project demo-task-kanri/);
  assert.equal(pkg.devDependencies?.['firebase-tools'], '15.30.0');
});

test('application emulator hook rejects unsafe hosts and non-test rooms', () => {
  const app = read('board-session.js');
  assert.match(app, /WORK_BOARD_TEST/);
  assert.match(app, /connectDatabaseEmulator\(db, host, port\)/);
  assert.match(app, /connectAuthEmulator\(auth,/);
  assert.match(app, /host === '127\.0\.0\.1' \|\| host === 'localhost'/);
  assert.match(app, /value >= 1 && value <= 65535/);
  assert.match(app, /productionUrl/);
  assert.match(app, /requestedRoom\(\) === '' \|\| \/\^\(\?:test\|b\|d\|p\)-\/\.test\(requestedRoom\(\)\)/);
  assert.match(app, /test-emulator-configuration-rejected/);
});

test('every emulator suite runs only on request, on test rooms, and never reaches the production database', () => {
  const files = fs.readdirSync(path.join(ROOT, 'tests')).filter(name => name.startsWith('firebase-emulator-'));
  assert.ok(files.length > 20);
  const helper = read('tests/helpers/remote-board.mjs');
  for (const name of files) {
    const source = read(`tests/${name}`), boundary = source.includes('./helpers/remote-board.mjs') ? source + helper : source;
    assert.match(name, /\.spec\.mjs$/, name);
    assert.match(source, /test\.skip\(process\.env\.WORK_BOARD_FIREBASE_E2E ?!== ?'1'/, name);
    assert.match(source, /'(?:test|d|p|b)-[a-z0-9-]+/, name);
    for (const required of [/demo-task-kanri/, /127\.0\.0\.1/, /WORK_BOARD_TEST/, /firebaseio\\\.com\|firebasedatabase\\\.app/, /route\.abort\(/])
      assert.match(boundary, required, `${name} ${required}`);
  }
});

test('the emulator runner discovers every suite, isolates each one, and reports all failures', () => {
  const pkg = JSON.parse(read('package.json')), runner = read('test-harness/run-firebase-browser.mjs');
  assert.equal(pkg.scripts['test:firebase:browser'], 'node test-harness/run-firebase-browser.mjs');
  assert.match(runner, /\^firebase-emulator-\.\+\\\.spec\\\.mjs\$/);
  assert.match(runner, /spawnSync\(process\.execPath/);
  assert.match(runner, /WORK_BOARD_FIREBASE_E2E: '1'/);
  assert.match(runner, /process\.exitCode = failed\.length \? 1 : 0/);
});
