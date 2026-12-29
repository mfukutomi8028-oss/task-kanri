// 公開用のファイルの中で、起動時に読む画面部品（CSSとJS）を少ない数にまとめる。
// 元のファイルも公開したままにし、まとめたものを読めないときは config.js が1つずつの読み込みへ切り替える。
import fs from 'node:fs';
import path from 'node:path';

const SCRIPT_BUNDLES = 2;
const SLOT = 'const BUNDLES = null;';

const listOf = (manifest, key) => [...(manifest.match(new RegExp(`${key}:\\s*\\[([\\s\\S]*?)\\]`))?.[1] || '').matchAll(/"([^"]+)"/g)].map(([, name]) => name);

// 順番を変えずに、だいたい同じ大きさになるところで分ける。
export function splitBySize(items, sizeOf, count) {
  const total = items.reduce((sum, item) => sum + sizeOf(item), 0), groups = [[]];
  let used = 0;
  for (const item of items) {
    if (groups.at(-1).length && groups.length < count && used + sizeOf(item) / 2 > total * groups.length / count) groups.push([]);
    groups.at(-1).push(item);
    used += sizeOf(item);
  }
  return groups;
}

export function bundlePages(output, manifest) {
  const configFile = path.join(output, 'config.js');
  if (!/bundleAssets:\s*true/.test(manifest) || !fs.existsSync(configFile)) return [];
  const version = manifest.match(/\bversion:\s*"(\d+)"/)?.[1], config = fs.readFileSync(configFile, 'utf8');
  if (!version || config.split(SLOT).length !== 2) throw new Error('まとめたファイルの一覧を入れる場所が config.js に見つかりません');
  const read = name => fs.readFileSync(path.join(output, name), 'utf8').replace(/^\uFEFF/, '');

  const styles = listOf(manifest, 'dynamicStyles'), styleFile = `bundle-${version}.css`;
  for (const name of styles) if (/@import|@charset/.test(read(name))) throw new Error(`まとめられないCSSです: ${name}`);
  fs.writeFileSync(path.join(output, styleFile), styles.map(name => `/* ${name} */\n${read(name)}`).join('\n'));

  const scripts = splitBySize(listOf(manifest, 'dynamicScripts'), name => Buffer.byteLength(read(name)), SCRIPT_BUNDLES)
    .map((names, index) => ({ file: `bundle-${version}-${index + 1}.js`, names }));
  for (const { file, names } of scripts) {
    // 途中で止まった場所が分かるよう、1つ終わるごとに印を付ける。
    fs.writeFileSync(path.join(output, file), names.map(name => `// ${name}\n${read(name)}\n;WORK_BOARD_BUNDLE_DONE(${JSON.stringify(name)});`).join('\n'));
  }
  fs.writeFileSync(configFile, config.replace(SLOT, () => `const BUNDLES = ${JSON.stringify({ styles: { file: styleFile }, scripts })};`));
  return [styleFile, ...scripts.map(({ file }) => file)];
}
