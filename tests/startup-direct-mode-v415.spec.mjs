import { test, expect } from '@playwright/test';

const ROOM = 'test-startup-direct-mode-v415';
async function prepare(page, values = {}) {
  await page.route('**/*', route => new URL(route.request().url()).origin === 'http://127.0.0.1:4173'
    ? route.continue() : route.abort('blockedbyclient'));
  await page.addInitScript(({ room, values }) => {
    Object.defineProperty(window, 'firebaseConfig', { configurable: true, get: () => null, set: () => {} });
    if (sessionStorage.getItem('prepared')) return;
    sessionStorage.setItem('prepared', '1');
    localStorage.setItem('systemTaskRoomId', room);
    localStorage.setItem('systemTaskUser', '福冨');
    // 初めて開く利用者と同じ状態にする。
    for (const [key, value] of Object.entries(values)) localStorage.setItem(key, value);
  }, { room: ROOM, values });
}
const ready = page => page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true, undefined, { timeout: 60_000 });

test('以前の画面設定に関係なくOriginで始まり、準備が済むまで従来の画面を見せない', async ({ page }) => {
  test.setTimeout(90_000);
  await prepare(page, { [`workBoardDisplayV356:${ROOM}:${encodeURIComponent('福冨')}`]: 'journal' });
  await page.route('**/origin-modern-v372.js?v=*', async route => {
    await new Promise(resolve => setTimeout(resolve, 5500));
    await route.continue();
  });
  await page.goto('/?room=' + ROOM, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(4350);
  await expect(page.locator('#wbBootScreen')).toBeVisible();
  await expect(page.locator('body')).toHaveCSS('visibility', 'hidden');
  await ready(page);
  await expect(page.locator('html')).not.toHaveClass(/wb-first-paint-v304/);
  await expect(page.locator('#modernOriginRoot')).toBeVisible();
  await expect(page.locator('.app-shell')).toHaveCount(0);
});

test('画面を読み込めないときは、すぐに理由と再読み込みを案内し、直れば開ける', async ({ page }) => {
  await prepare(page);
  let broken = true;
  await page.route('**/origin-modern-v372.js?v=*', route => broken ? route.abort('failed') : route.continue());
  await page.goto('/?room=' + ROOM, { waitUntil: 'domcontentloaded' });
  await ready(page);
  await expect(page.locator('#wbBootMessage')).toContainText('画面を読み込めませんでした。', { timeout: 3_000 });
  await expect(page.locator('#wbBootScreen button:visible')).toHaveText(['再読み込み']);
  await expect(page.locator('.app-shell')).toHaveCount(0);
  broken = false;
  await page.locator('#wbBootRetry').click();
  await ready(page);
  await expect(page.locator('#modernOriginRoot')).toBeVisible();
});

test('前の版で以前の画面を選んでいた端末も、いまの画面で開く', async ({ page }) => {
  await prepare(page, { workBoardFallbackDisplay: 'classic' });
  await page.goto('/?room=' + ROOM, { waitUntil: 'domcontentloaded' });
  await ready(page);
  await expect(page.locator('#modernOriginRoot')).toBeVisible();
  await expect(page.locator('.app-shell')).toHaveCount(0);
});
