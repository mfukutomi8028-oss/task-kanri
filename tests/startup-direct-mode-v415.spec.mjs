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
    // 初めて開く利用者と同じ状態にする（試験の既定は予備の画面）。
    localStorage.removeItem('workBoardFallbackDisplay');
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
  await expect(page.locator('html')).toHaveAttribute('data-wb-display', 'modern');
  await page.waitForTimeout(4350);
  await expect(page.locator('#wbBootScreen')).toBeVisible();
  await expect(page.locator('body')).toHaveCSS('visibility', 'hidden');
  await ready(page);
  await expect(page.locator('html')).not.toHaveClass(/wb-first-paint-v304/);
  await expect(page.locator('#modernOriginRoot')).toBeVisible();
  await expect(page.locator('.app-shell')).toBeHidden();
});

test('Originを読み込めないときは予備の画面で仕事を続けられ、いつでも戻れる', async ({ page }) => {
  test.setTimeout(90_000);
  await prepare(page);
  let broken = true;
  await page.route('**/origin-modern-v372.js?v=*', route => broken ? route.abort('failed') : route.continue());
  await page.goto('/?room=' + ROOM, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#wbBootFallback')).toBeVisible({ timeout: 30_000 });
  await page.locator('#wbBootFallback').click();
  await ready(page);
  await expect(page.locator('.app-shell')).toBeVisible();
  await expect(page.locator('#wbDisplayChoiceV356')).toContainText('予備の画面');

  await page.locator('[data-wb-display-choice="modern"]').evaluate(button => button.click());
  const layer = page.locator('#wbDisplaySwitchV459');
  await expect(layer.locator('[data-wb-display-retry]')).toBeVisible({ timeout: 15_000 });
  broken = false;
  await layer.locator('[data-wb-display-retry]').click();
  await expect(page.locator('#modernOriginRoot')).toBeVisible({ timeout: 15_000 });
  await expect(layer).toBeHidden();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await ready(page);
  await expect(page.locator('#modernOriginRoot')).toBeVisible();
});

test('読み込みの途中でも予備の画面へ退避でき、遅れて届いた画面が割り込まない', async ({ page }) => {
  await prepare(page, { workBoardFallbackDisplay: 'classic' });
  await page.route('**/origin-modern-v372.js?v=*', async route => {
    await new Promise(resolve => setTimeout(resolve, 2000));
    await route.continue();
  });
  await page.goto('/?room=' + ROOM, { waitUntil: 'domcontentloaded' });
  await ready(page);
  await page.locator('[data-wb-display-choice="modern"]').evaluate(button => button.click());
  await page.locator('#wbDisplaySwitchV459 [data-wb-display-classic]').click();
  await page.waitForTimeout(2300);
  await expect(page.locator('#wbDisplaySwitchV459')).toBeHidden();
  await expect(page.locator('.app-shell')).toBeVisible();
  await expect(page.locator('#modernOriginRoot')).toBeHidden();
});
