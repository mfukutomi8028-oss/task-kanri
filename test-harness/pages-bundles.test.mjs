import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { bundlePages, splitBySize } from './pages-bundles.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const listOf = key => [...read('release-manifest.js').match(new RegExp(`${key}:\\s*\\[([\\s\\S]*?)\\]`))[1].matchAll(/"([^"]+)"/g)].map(([, name]) => name);
function staged(manifest = read('release-manifest.js')) {
  const output = fs.mkdtempSync(path.join(os.tmpdir(), 'bundles-'));
  for (const name of ['config.js', ...listOf('dynamicScripts'), ...listOf('dynamicStyles')]) fs.copyFileSync(path.join(root, name), path.join(output, name));
  try { return { files: bundlePages(output, manifest), texts: Object.fromEntries(fs.readdirSync(output).map(name => [name, fs.readFileSync(path.join(output, name), 'utf8')])) }; }
  finally { fs.rmSync(output, { recursive: true, force: true }); }
}

test('画面部品を、読む順番を変えずに、抜けや重なりなくまとめる', () => {
  const { files, texts } = staged();
  const bundles = JSON.parse(/const BUNDLES = (\{.*\});/.exec(texts['config.js'])[1]);
  assert.deepEqual(bundles.scripts.flatMap(({ names }) => names), listOf('dynamicScripts'));
  assert.deepEqual([bundles.styles.file, ...bundles.scripts.map(({ file }) => file)], files);
  for (const { file } of bundles.scripts) assert.doesNotThrow(() => new vm.Script(texts[file]), file);
  const order = listOf('dynamicStyles').map(name => texts[bundles.styles.file].indexOf(`/* ${name} */`));
  assert.ok(order.every((at, index) => at > (order[index - 1] ?? -1)));
});
test('まとめる部品は、別々に読んだときと同じ意味になるよう、名前を外へ出さない', () => {
  // ファイルの一番外で宣言した名前は、1つのファイルにまとめると、宣言の順番や重複の扱いが変わる。
  // そのため、全体が「(function…)(…)」だけでできていることを確かめる。
  for (const name of listOf('dynamicScripts')) {
    const code = read(name).replace(/^\uFEFF/, '').replace(/^(?:\s+|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)+/, '').trimEnd();
    assert.match(code, /^\((?:function\b|\()/, name);
    assert.match(code, /\)\([^()]*\);?$|\)\(\)\);?$/, name);
  }
});
test('設定を false にすると、まとめずに今までどおり公開する', () => {
  const { files, texts } = staged(read('release-manifest.js').replace('bundleAssets: true', 'bundleAssets: false'));
  assert.deepEqual(files, []);
  assert.equal(texts['config.js'], read('config.js'));
});
test('大きさをならして、順番どおりに分ける', () => {
  assert.deepEqual(splitBySize([5, 1, 1, 1, 6, 2], item => item, 2), [[5, 1, 1, 1], [6, 2]]);
  assert.deepEqual(splitBySize([9], item => item, 3), [[9]]);
});
test('先に受け取る部品の一覧が、app.js の読むものと一致する', () => {
  const index = read('index.html'), imports = JSON.parse(/<script type="importmap">([\s\S]*?)<\/script>/.exec(index)[1]).imports, needed = new Set();
  (function walk(name) {
    for (const [, next] of read(name).matchAll(/(?:from|import)\s*\(?\s*['"]\.\/([\w.-]+\.js)/g)) if (!needed.has(next)) { needed.add(next); walk(next); }
  })('app.js');
  const preloaded = [...index.matchAll(/<link rel="modulepreload" href="([^"]+)"/g)].map(([, href]) => href);
  assert.deepEqual(preloaded.sort(), [...needed].map(name => (imports[`./${name}`] || `./${name}`).slice(2)).sort());
});
