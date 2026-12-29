// Firebase Emulator を使う画面検査（tests/firebase-emulator-*.spec.mjs）を、すべて実行する。
// Firebase の接続は Playwright が終わるまで残るため、1ファイルごとに別のプロセスで動かし、次の検査へ影響させない。
// ファイルを足せば自動で対象になる。登録の一覧は持たない。
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cli = path.join(ROOT, 'node_modules', '@playwright', 'test', 'cli.js');
const specs = fs.readdirSync(path.join(ROOT, 'tests')).filter(name => /^firebase-emulator-.+\.spec\.mjs$/.test(name)).sort();
if (!specs.length) throw new Error('Firebase Emulator の検査が見つかりません。');

// 途中で失敗しても残りを続け、直すべきものを一度に分かるようにする。
const failed = specs.filter(name => {
  const result = spawnSync(process.execPath, [cli, 'test', `tests/${name}`, '--workers=1'],
    { cwd: ROOT, stdio: 'inherit', env: { ...process.env, WORK_BOARD_FIREBASE_E2E: '1' } });
  if (result.error) console.error(result.error);
  return result.status !== 0;
});
console.log(failed.length ? `失敗した検査：${failed.join('、')}` : `${specs.length}ファイルの検査がすべて成功しました。`);
process.exitCode = failed.length ? 1 : 0;
