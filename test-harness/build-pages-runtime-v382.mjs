// 公開するファイルだけを .pages-runtime へ集める。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bundlePages } from './pages-bundles.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STATIC_EXT = new Set(['.html', '.css', '.js', '.webmanifest']);
// 以前の名称（業務管理ボード、Matomia）のときの画像のURL。端末へ追加済みのアプリや、残っている通知の処理から参照される。
export const PREVIOUS_IMAGE_URLS = Object.freeze({
  'assets/brand-v184.svg': 'assets/matoria-icon.svg',
  'assets/notification-brand-v319.svg': 'assets/matoria-notification.svg',
  'assets/app-180.png': 'assets/matoria-app-180.png',
  'assets/app-192.png': 'assets/matoria-app-192.png',
  'assets/app-512.png': 'assets/matoria-app-512.png',
  'assets/app-maskable-512.png': 'assets/matoria-app-maskable-512.png',
  'assets/matomia-app-180.png': 'assets/matoria-app-180.png',
  'assets/matomia-app-192.png': 'assets/matoria-app-192.png',
  'assets/matomia-app-512.png': 'assets/matoria-app-512.png',
  'assets/matomia-app-maskable-512.png': 'assets/matoria-app-maskable-512.png',
  'assets/matomia-icon.png': 'assets/matoria-icon.png',
  'assets/matomia-icon.svg': 'assets/matoria-icon.svg',
  'assets/matomia-notification.svg': 'assets/matoria-notification.svg',
});

const copy = (source, destination) => {
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.copyFileSync(source, destination);
};

export function buildPages(sourceRoot = ROOT, target = path.join(sourceRoot, '.pages-runtime')) {
  const root = path.resolve(sourceRoot), output = path.resolve(target);
  if (output === root || !output.startsWith(root + path.sep)) {
    throw new Error('Output must be an isolated subdirectory of source root');
  }
  if (path.relative(root, output).split(path.sep)[0] !== '.pages-runtime') {
    throw new Error('Only .pages-runtime output is allowed');
  }
  if (!fs.existsSync(path.join(root, 'index.html'))
      || !fs.existsSync(path.join(root, 'release-manifest.js'))
      || !fs.existsSync(path.join(root, 'assets'))) {
    throw new Error('Required web runtime files missing');
  }
  // Stage C Ver.450: publish only explicitly declared root web assets.
  // Keep the source-only config.example.js in Git for local setup, never in Pages.
  const manifest = fs.readFileSync(path.join(root, 'release-manifest.js'), 'utf8');
  const declaredAssets = new Set();
  for (const key of ['requiredAssets', 'dynamicScripts', 'dynamicStyles']) {
    const a = manifest.match(new RegExp(key + ':\\s*\\[([\\s\\S]*?)\\]'));
    if (!a) throw new Error('Missing runtime inventory: ' + key);
    for (const [, asset] of a[1].matchAll(/"([^"]+)"/g)) declaredAssets.add(asset);
  }
  // Bootstrap files are mandatory even for minimal historical test manifests.
  const bootstrapFiles = new Set(['index.html', 'release-manifest.js']);
  const developerOnly = new Set(['config.example.js']);
  const rootFiles = fs.readdirSync(root, { withFileTypes: true });
  for (const item of rootFiles) {
    if (!item.isFile()) continue;
    if (!STATIC_EXT.has(path.extname(item.name)) && item.name !== '.nojekyll') continue;
    if (developerOnly.has(item.name)) {
      if (declaredAssets.has(item.name)) throw new Error('Developer-only asset declared active: ' + item.name);
      continue;
    }
    if (item.name !== '.nojekyll' && !bootstrapFiles.has(item.name) && !declaredAssets.has(item.name)) {
      throw new Error('Unclassified root runtime asset: ' + item.name);
    }
  }
  fs.rmSync(output, { recursive: true, force: true });
  fs.mkdirSync(output, { recursive: true });
  const written = [];
  for (const item of rootFiles) {
    if (!item.isFile()) continue;
    if (!STATIC_EXT.has(path.extname(item.name)) && item.name !== '.nojekyll') continue;
    if (developerOnly.has(item.name)) continue;
    copy(path.join(root, item.name), path.join(output, item.name));
    written.push(item.name);
  }
  function assets(directory, relative = '') {
    for (const item of fs.readdirSync(directory, { withFileTypes: true })) {
      if (item.isSymbolicLink()) throw new Error('Symlink not allowed in published assets: ' + item.name);
      const rel = path.posix.join('assets', relative, item.name);
      const source = path.join(directory, item.name);
      if (item.isDirectory()) assets(source, path.posix.join(relative, item.name));
      else if (item.isFile()) {
        copy(source, path.join(output, rel));
        written.push(rel);
      }
    }
  }
  assets(path.join(root, 'assets'));
  const index = fs.readFileSync(path.join(output, 'index.html'), 'utf8');
  for (const [previous, current] of Object.entries(PREVIOUS_IMAGE_URLS)) {
    if (!declaredAssets.has(current)) continue; // 検査用の最小構成には画像が無い。
    copy(path.join(output, current), path.join(output, previous));
    written.push(previous);
  }
  // Resolve manifest requirements against the staged Pages package.
  for (const asset of declaredAssets) {
    if (!fs.existsSync(path.join(output, asset))) throw new Error('Runtime asset missing: ' + asset);
  }
  const direct = [...index.matchAll(/(?:src|href)="([^"#]+)"/g)]
    .map(x => x[1].split('?')[0])
    .filter(x => !/^(?:https?:|data:|mailto:|tel:|\/)/i.test(x) && !x.startsWith('#'));
  for (const ref of direct) {
    if (!fs.existsSync(path.join(output, ref))) throw new Error('Bootstrap resource missing: ' + ref);
  }
  written.push(...bundlePages(output, manifest));
  const bytes = written.reduce((a, rel) => a + fs.statSync(path.join(output, rel)).size, 0);
  return { count: written.length, bytes, files: written.sort() };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = buildPages();
  process.stdout.write(JSON.stringify({ files: result.count, bytes: result.bytes }) + '\n');
}
