import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { classifyPaths } from './ci-scope-v590.mjs';

test('CI scope: a style-only change needs targeted browser, not Firebase or Auth', () => {
  const result = classifyPaths(['style.css']);
  assert.equal(result.mode, 'targeted');
  assert.deepEqual(result.shards, [1]);
  assert.match(result.targets, /origin-modern-v372/);
  assert.equal(result.firebase, false);
  assert.equal(result.authorization, false);
});

test('CI scope: Origin keeps its browser contract', () => {
  const result = classifyPaths(['origin-modern-v372.js']);
  assert.equal(result.mode, 'targeted');
  assert.match(result.targets, /origin-modern-v372/);
  assert.deepEqual(result.shards, [1]);
  assert.equal(result.firebase, false);
});

test('CI scope: a deleted spec is never scheduled; the core checks run instead', () => {
  const result = classifyPaths(['tests/removed-example.spec.mjs']);
  assert.doesNotMatch(result.targets, /removed-example/);
  assert.match(result.targets, /origin-modern-v372/);
});

test('CI scope: every spec named by the classifier exists', () => {
  const targets = classifyPaths(['origin-gantt-print.js', 'recurrence-series-v354.js', 'color-themes-v329.css', 'style.css']).targets.split(' ');
  for (const file of targets) assert.ok(fs.existsSync(new URL('../' + file, import.meta.url)), file);
});

test('CI scope: shared application data code is always full-risk', () => {
  const result = classifyPaths(['app.js']);
  assert.deepEqual(result.shards, [1, 2, 3, 4]);
  assert.equal(result.shardCount, 4);
  assert.equal(result.mode, 'full');
  assert.equal(result.firebase, true);
  assert.equal(result.authorization, true);
});

test('CI scope: write-side shared code protects Firebase and quick browser routes', () => {
  const result = classifyPaths(['workspace-write-v538.js']);
  assert.equal(result.mode, 'targeted');
  assert.equal(result.firebase, true);
  assert.equal(result.authorization, false);
  assert.match(result.targets, /startup-direct-mode/);
});

test('CI scope: auth rules trigger both security and database emulator checks', () => {
  const result = classifyPaths(['firebase.messaging.candidate.json']);
  assert.equal(result.authorization, true);
  assert.equal(result.firebase, true);
});

test('CI scope: release notes and manifests stay fast, with Protocol always enforced by workflow', () => {
  const result = classifyPaths(['release-manifest.js', 'release-notes.md']);
  assert.equal(result.mode, 'protocol-only');
  assert.equal(result.browser, false);
  assert.equal(result.firebase, false);
});

test('CI scope: changed Playwright spec runs itself, while changed emulator spec runs emulator', () => {
  const browser = classifyPaths(['tests/origin-keys-guide-v710.spec.mjs']);
  assert.equal(browser.targets, 'tests/origin-keys-guide-v710.spec.mjs');
  const emulator = classifyPaths(['tests/firebase-emulator-todo.spec.mjs']);
  assert.equal(emulator.firebase, true);
  assert.equal(emulator.browser, false);
});

test('CI scope: CI infrastructure and unknown runtime scripts fail closed to full suites', () => {
  for (const path of ['.github/workflows/regression-checks.yml', 'package-lock.json', 'new-unsafe-module.js']) {
    assert.equal(classifyPaths([path]).mode, 'full', path);
  }
});

test('CI scope: manual and scheduled checks always run all suites independently of changed paths', () => {
  for (const event of ['schedule', 'workflow_dispatch']) {
    const result = classifyPaths([], event);
    assert.equal(result.mode, 'full');
    assert.deepEqual(result.shards, [1, 2, 3, 4]);
    assert.equal(result.shardCount, 4);
    assert.equal(result.firebase, true);
    assert.equal(result.authorization, true);
  }
});

test('CI scope: results are deterministic, sorted and never include arbitrary shell targets', () => {
  const result = classifyPaths(['style.css', 'recurrence-series-v354.js', 'style.css']);
  const targets = result.targets.split(' ');
  assert.deepEqual(targets, [...new Set(targets)].sort());
  assert.ok(targets.every(file => /^tests\/[a-z0-9-]+\.spec\.mjs$/.test(file)));
});

test('messaging changes require the messaging release gate; unrelated changes skip it; scheduled runs always run it', () => {
  for (const file of ['app.js', 'config.js', 'origin-messaging.js', 'workspace-messaging-store.js', 'origin-modern-v372.js',
    'security/supabase/workboard-messaging/index.ts', 'security/database.rules.messaging.candidate.json',
    'tests/origin-messaging-record-link.spec.mjs', 'test-harness/edge-boot-smoke.mjs', '.github/workflows/regression-checks.yml'])
    assert.equal(classifyPaths([file]).messaging, true, file);
  for (const file of ['docs/messaging-operations.md', 'tests/origin-hallmark-v668.spec.mjs', 'README.md'])
    assert.equal(classifyPaths([file]).messaging, false, file);
  assert.equal(classifyPaths([], 'schedule').messaging, true);
  assert.equal(classifyPaths([], 'workflow_dispatch').messaging, true);
});
