import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { buildPages } from '../test-harness/build-pages-runtime-v382.mjs';

// 公開用にまとめたファイルで起動できること、まとめたものが使えないときに1つずつの読み込みへ戻ることを確認する。
const root = path.resolve('.');
let published = '';
test.beforeAll(({}, info) => { published = path.join(root, '.pages-runtime', `ui-${info.workerIndex}`); buildPages(root, published); });
test.afterAll(() => fs.rmSync(published, { recursive: true, force: true }));

async function open(page, { block = '', edit = null } = {}) {
  const asked = [];
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== 'http://127.0.0.1:4173') return route.abort('blockedbyclient');
    const name = url.pathname.slice(1) || 'index.html', file = path.join(published, name);
    asked.push(name);
    if (block && name.match(block) || !fs.existsSync(file)) return route.fulfill({ status: 404, body: '' });
    return route.fulfill({ path: file, ...(edit && name.match(edit.file) ? { body: edit.change(fs.readFileSync(file, 'utf8')) } : {}) });
  });
  await page.addInitScript(() => {
    Object.defineProperty(window, 'firebaseConfig', { configurable: true, get: () => null, set() {} });
    localStorage.setItem('systemTaskRoomId', 'test-bundles');
    localStorage.setItem('systemTaskUser', '田中');
    localStorage.setItem('system-task-users:test-bundles', JSON.stringify(['田中']));
    localStorage.removeItem('workBoardFallbackDisplay');
  });
  await page.goto('/?room=test-bundles');
  await page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true && document.documentElement.dataset.modernOriginReady === 'true');
  const summary = await page.evaluate(() => window.WORK_BOARD_ASSET_SUMMARY);
  await expect(page.locator('#modernOriginRoot').locator('#originSettingsToggle')).toBeVisible();
  return { asked, summary };
}
const parts = asked => asked.filter(name => name.startsWith('origin-') && name.endsWith('.js'));

for (const width of [1366, 390]) test(`${width}px：まとめたファイルだけで、すべての部品が動く`, async ({ page }) => {
  await page.setViewportSize({ width, height: 844 });
  const { asked, summary } = await open(page);
  expect([summary.scripts.failed, summary.styles.failed]).toEqual([0, 0]);
  expect(asked.filter(name => name.startsWith('bundle-')).length).toBe(new Set(asked.filter(name => name.startsWith('bundle-'))).size);
  // メッセージの入口は、画面を開いた後に読む別の部品。
  expect(parts(asked).filter(name => !name.startsWith('origin-messaging'))).toEqual([]);
});

test('まとめたファイルを読めないときは、1つずつ読んで起動する', async ({ page }) => {
  const { asked, summary } = await open(page, { block: /^bundle-/ });
  expect([summary.scripts.failed, summary.styles.failed]).toEqual([0, 0]);
  expect(parts(asked).length).toBeGreaterThan(30);
});

test('途中の部品が1つ止まっても、後の部品は動く', async ({ page }) => {
  const { summary } = await open(page, { edit: { file: /^bundle-\d+-1\.js$/, change: text => text.replace('// brand-v185.js\n', '// brand-v185.js\nthrow new Error("synthetic");\n') } });
  expect(summary.scripts.failed).toBe(0);
});
