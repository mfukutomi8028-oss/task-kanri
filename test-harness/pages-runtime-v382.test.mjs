import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPages, PREVIOUS_IMAGE_URLS } from './build-pages-runtime-v382.mjs';

import { fingerprintPagesDirectory } from './pages-payload-fingerprint-v506.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const output = path.join(root, '.pages-runtime');

test('公開物には必要なファイルと以前の画像のURLだけが入り、開発用のファイルは入らない', () => {
  try {
    const result = buildPages(root, output);
    assert.equal(result.count, result.files.length);
    for (const required of ['index.html', 'app.js', 'release-manifest.js', 'request.html', 'admin.html']) {
      assert.ok(result.files.includes(required), required);
    }
    for (const excluded of ['README.md', 'package.json', 'config.example.js', 'firebase-rules.json', 'firebase.json',
      'release-check.ps1', 'test-harness', 'tests', '.github', 'docs']) {
      assert.equal(fs.existsSync(path.join(output, excluded)), false, '公開してはいけない: ' + excluded);
    }
    for (const [previous, current] of Object.entries(PREVIOUS_IMAGE_URLS)) {
      assert.equal(fs.existsSync(path.join(root, previous)), false, previous);
      assert.ok(result.files.includes(previous), previous);
      assert.deepEqual(fs.readFileSync(path.join(output, previous)), fs.readFileSync(path.join(root, current)), previous);
    }
  } finally {
    fs.rmSync(output, { recursive: true, force: true });
  }
});

test('Ver.382 fails closed when manifest references a missing runtime asset', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pages-v382-'));
  try {
    fs.writeFileSync(path.join(tmp,'index.html'), '<html></html>');
    fs.writeFileSync(path.join(tmp,'release-manifest.js'),
      'requiredAssets: ["index.html","missing.js"], dynamicScripts: [], dynamicStyles: []');
    fs.mkdirSync(path.join(tmp,'assets'));
    assert.throws(() => buildPages(tmp,path.join(tmp,'.pages-runtime')), /Runtime asset missing: missing\.js/);
    assert.throws(() => buildPages(tmp,tmp), /isolated subdirectory/);
  } finally {fs.rmSync(tmp,{recursive:true,force:true});}
});


test('Ver.450 source-only config example stays in Git but is not staged for public Pages', () => {
  const sample = path.join(root, 'config.example.js');
  assert.ok(fs.existsSync(sample), 'retain setup example in source repository');
  const manifest = fs.readFileSync(path.join(root, 'release-manifest.js'), 'utf8');
  assert.doesNotMatch(manifest, /"config\.example\.js"/, 'developer example must not be declared active');
  assert.doesNotMatch(fs.readFileSync(path.join(root, 'index.html'), 'utf8'),
    /config\.example\.js/, 'bootstrap must not depend on example');
  assert.doesNotMatch(fs.readFileSync(path.join(root, 'config.js'), 'utf8'),
    /config\.example\.js/, 'runtime loader must not depend on example');
});

test('Ver.450 Pages build rejects unclassified new root JavaScript instead of silently publishing it', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pages-allowlist-v450-'));
  const stage = path.join(tmp, '.pages-runtime');
  try {
    fs.mkdirSync(path.join(tmp, 'assets'));
    fs.writeFileSync(path.join(tmp, 'index.html'), '<!doctype html><title>fixture</title>');
    fs.writeFileSync(path.join(tmp, 'release-manifest.js'),
      'requiredAssets: ["index.html","release-manifest.js","app.js"], dynamicScripts: [], dynamicStyles: []');
    fs.writeFileSync(path.join(tmp, 'app.js'), "'use strict';");
    fs.writeFileSync(path.join(tmp, 'config.example.js'), 'window.firebaseConfig = {};');
    fs.writeFileSync(path.join(tmp, 'untracked-runtime-v450.js'), "console.log('unexpected');");
    assert.throws(() => buildPages(tmp, stage), /Unclassified root runtime asset: untracked-runtime-v450\.js/);
    assert.equal(fs.existsSync(stage), false, 'unclassified source must fail before touching the stage');
    fs.rmSync(path.join(tmp, 'untracked-runtime-v450.js'));
    const result = buildPages(tmp, stage);
    assert.deepEqual(result.files, ['app.js', 'index.html', 'release-manifest.js']);
    assert.equal(fs.existsSync(path.join(stage, 'config.example.js')), false);
    assert.ok(fs.existsSync(path.join(tmp, 'config.example.js')), 'source example remains untouched');
    fs.writeFileSync(path.join(tmp, 'release-manifest.js'),
      'requiredAssets: ["index.html","release-manifest.js","app.js","config.example.js"], dynamicScripts: [], dynamicStyles: []');
    assert.throws(() => buildPages(tmp, stage), /Developer-only asset declared active: config\.example\.js/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});


test('Ver.506 Pages payload fingerprint is stable for identical bytes despite changed timestamps and write order', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pages-fingerprint-v506-'));
  try {
    const put = (relative, content) => {
      const target = path.join(tmp, relative);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, content);
    };
    put('index.html', 'ABCD');
    put('assets/icon.svg', 'WXYZ');
    const initial = fingerprintPagesDirectory(tmp);
    assert.equal(initial.files, 2);
    assert.equal(initial.bytes, 8);
    assert.match(initial.sha256, /^[a-f0-9]{64}$/);
    fs.utimesSync(path.join(tmp, 'index.html'), new Date('2020-01-01T00:00:00Z'),
      new Date('2020-01-01T00:00:00Z'));
    fs.unlinkSync(path.join(tmp, 'assets/icon.svg'));
    put('assets/icon.svg', 'WXYZ');
    assert.deepEqual(fingerprintPagesDirectory(tmp), initial, 'mtime and write order must not change digest');

    put('index.html', 'ABCE');
    const changedContent = fingerprintPagesDirectory(tmp);
    assert.equal(changedContent.files, initial.files);
    assert.equal(changedContent.bytes, initial.bytes);
    assert.notEqual(changedContent.sha256, initial.sha256, 'same-sized content corruption must be visible');

    put('index.html', 'ABCD');
    fs.renameSync(path.join(tmp, 'assets/icon.svg'), path.join(tmp, 'assets/mark.svg'));
    const changedPath = fingerprintPagesDirectory(tmp);
    assert.equal(changedPath.files, initial.files);
    assert.equal(changedPath.bytes, initial.bytes);
    assert.notEqual(changedPath.sha256, initial.sha256, 'same-sized renamed URLs must be visible');
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('Ver.506 Pages payload fingerprint refuses missing, empty and symlink-containing packages', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pages-fingerprint-guard-v506-'));
  try {
    assert.throws(() => fingerprintPagesDirectory(path.join(tmp, 'missing')), /ENOENT/);
    assert.throws(() => fingerprintPagesDirectory(tmp), /no files/);
    fs.writeFileSync(path.join(tmp, 'index.html'), 'ok');
    const initial = fingerprintPagesDirectory(tmp);
    try {
      fs.symlinkSync(path.join(tmp, 'index.html'), path.join(tmp, 'alias.html'));
    } catch (error) {
      if (!['EPERM', 'EACCES', 'ENOTSUP'].includes(error?.code)) throw error;
      return; // Windows without symlink privilege cannot run this part.
    }
    assert.throws(() => fingerprintPagesDirectory(tmp), /symlink/);
    assert.equal(initial.files, 1);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('Ver.506 fingerprint records exactly the staged Pages fixture without altering its public payload', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pages-fingerprint-builder-v506-'));
  const stage = path.join(tmp, '.pages-runtime');
  try {
    fs.mkdirSync(path.join(tmp, 'assets'));
    fs.writeFileSync(path.join(tmp, 'index.html'), '<img src="assets/icon.svg"><script src="app.js"></script>');
    fs.writeFileSync(path.join(tmp, 'app.js'), "'use strict';");
    fs.writeFileSync(path.join(tmp, 'assets/icon.svg'), '<svg></svg>');
    fs.writeFileSync(path.join(tmp, 'release-manifest.js'),
      'window.WORK_BOARD_RELEASE = { requiredAssets: ["index.html","release-manifest.js","app.js","assets/icon.svg"], dynamicStyles: [], dynamicScripts: [] };');
    const firstBuild = buildPages(tmp, stage);
    const first = fingerprintPagesDirectory(stage);
    assert.equal(first.files, firstBuild.count);
    assert.equal(first.bytes, firstBuild.bytes);
    const outputBefore = fs.readFileSync(path.join(stage, 'index.html'));
    assert.deepEqual(fs.readFileSync(path.join(stage, 'index.html')), outputBefore);
    const secondBuild = buildPages(tmp, stage);
    assert.deepEqual(fingerprintPagesDirectory(stage), first, 'fresh independent staging must be byte-stable');
    assert.equal(secondBuild.count, first.files);
    assert.equal(secondBuild.bytes, first.bytes);
    assert.deepEqual(fs.readFileSync(path.join(stage, 'index.html')), outputBefore);
    const pagesWorkflow = fs.readFileSync(path.join(root, '.github/workflows/pages.yml'), 'utf8');
    assert.match(pagesWorkflow,
      /run: node test-harness\/pages-payload-fingerprint-v506\.mjs \.pages-runtime/);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});
