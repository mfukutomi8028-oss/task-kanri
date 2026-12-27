import { test, expect } from '@playwright/test';

const ROOM = 'test-mobile-shell-ownership-v234';
const MOBILE_SHELL = 'mobile-shell-v234.js';
const LEGACY_MOBILE = 'mobile-fixes.js';
const MOBILE_CSS = 'ui-mobile-shell-v234.css';

async function bootMobile(page, { disableMobileShell = false } = {}) {
  await page.setViewportSize({ width: 430, height: 800 });
  await page.addInitScript(({ room }) => {
    localStorage.clear();
    localStorage.setItem('workBoardFallbackDisplay', 'classic'); // この試験は予備の画面から始める
    localStorage.setItem('systemTaskUser', '福冨');
    localStorage.setItem('systemTaskRoomId', room);
    Object.defineProperty(window, 'firebaseConfig', {
      configurable: true,
      get() { return null; },
      set() {}
    });
  }, { room: ROOM });

  await page.route('https://www.gstatic.com/firebasejs/**', route => route.abort('blockedbyclient'));
  await page.route(/https:\/\/[^/]*(?:firebaseio\.com|firebasedatabase\.app)\//i,
    route => route.abort('blockedbyclient'));

  let shellRequests = 0;
  let legacyRequests = 0;
  page.on('request', request => {
    try {
      const pathname = new URL(request.url()).pathname;
      if (pathname.endsWith(`/${MOBILE_SHELL}`)) shellRequests += 1;
      if (pathname.endsWith(`/${LEGACY_MOBILE}`)) legacyRequests += 1;
    } catch (_) {}
  });

  if (disableMobileShell) {
    await page.route(`**/${MOBILE_SHELL}*`, route => route.fulfill({
      status: 200,
      contentType: 'application/javascript',
      body: '/* Ver.234 test: conditional mobile shell intentionally disabled */'
    }));
  }

  await page.goto(`/?room=${ROOM}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true, undefined, { timeout: 30_000 });
  await page.waitForFunction(() => Number(window.WORK_BOARD_RELEASE?.version || 0) >= 234, undefined, { timeout: 8_000 });
  return {
    getShellRequests: () => shellRequests,
    getLegacyRequests: () => legacyRequests
  };
}

test('Ver.234 product: semantic mobile shell loads once with external CSS and does not reclaim version or schedule semantics', async ({ page }) => {
  const requests = await bootMobile(page);

  await expect(page.locator('#workMobileHeader')).toBeVisible();
  await expect(page.locator('.work-mobile-menu-button')).toBeVisible();
  await expect(page.locator('.work-mobile-action-button')).toBeVisible();
  await expect(page.locator(`link[data-workboard-style="${MOBILE_CSS}"]`)).toHaveCount(1);
  await expect(page.locator('#mobileUsabilityFixV101')).toHaveCount(0);

  const runtime = await page.evaluate(() => ({
    rollingWeekPrototypePatched: Object.prototype.hasOwnProperty.call(Date.prototype, '__workBoardOriginalGetDay'),
    versionClassCount: document.querySelectorAll('.workboard-version-display').length,
    legacyVersionClassCount: document.querySelectorAll('.app-version').length
  }));

  expect(requests.getShellRequests()).toBe(1);
  expect(requests.getLegacyRequests()).toBe(0);
  expect(runtime.rollingWeekPrototypePatched).toBe(false);
  expect(runtime.versionClassCount).toBeGreaterThan(0);
  expect(runtime.legacyVersionClassCount).toBe(0);

  const version = String(await page.evaluate(() => window.WORK_BOARD_RELEASE?.version || ''));
  await page.evaluate(() => {
    const display = document.querySelector('.workboard-version-display');
    if (!display) throw new Error('version display is missing');
    display.textContent = 'Ver.101';
    display.dataset.releaseVersion = '101';
    window.dispatchEvent(new Event('focus'));
  });
  await expect(page.locator('.workboard-version-display').first()).toHaveText(`Ver.${version}`);
  await expect(page.locator('.workboard-version-display').first()).toHaveAttribute('data-release-version', version);
});

test('Ver.234 product: status tabs keep mobile state, accessibility and vertical position', async ({ page }) => {
  await bootMobile(page);
  await page.evaluate(() => document.querySelector('.nav-item[data-layout="tasks"]')?.click());

  const tabs = page.locator('.work-mobile-status-tabs');
  const buttons = tabs.locator('.work-mobile-status-tab');
  await expect(tabs).toBeVisible();
  expect(await buttons.count()).toBeGreaterThan(1);

  await page.evaluate(() => window.scrollTo(0, 180));
  const beforeY = await page.evaluate(() => window.scrollY);
  const second = buttons.nth(1);
  await second.click();

  await expect(second).toHaveClass(/active/);
  await expect(second).toHaveAttribute('aria-pressed', 'true');
  await expect(buttons.first()).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.board-view .board-column.work-mobile-active-column')).toHaveCount(1);
  expect(await page.evaluate(() => localStorage.getItem('workBoardMobileBoardStatusIndex'))).toBe('1');
  expect(Math.abs((await page.evaluate(() => window.scrollY)) - beforeY)).toBeLessThanOrEqual(2);
});

test('Ver.234 product: mobile create menu delegates to canonical task and schedule entry points', async ({ page }) => {
  await bootMobile(page);

  const create = page.locator('.work-mobile-action-button');
  await create.click();
  await expect(page.locator('#workMobileCreateMenu')).toHaveClass(/open/);
  await page.locator('[data-mobile-create="task"]').click();
  await expect(page.locator('#taskDialog')).toBeVisible();
  await page.evaluate(() => document.getElementById('taskDialog')?.close());

  await create.click();
  await page.locator('[data-mobile-create="schedule"]').click();
  await expect(page.locator('#scheduleDialog')).toBeVisible({ timeout: 5_000 });
});

test('Ver.234 product: disabling semantic mobile JS removes only shell/tab behavior while canonical app entry points and version remain usable', async ({ page }) => {
  const requests = await bootMobile(page, { disableMobileShell: true });

  expect(requests.getShellRequests()).toBeGreaterThan(0);
  expect(requests.getLegacyRequests()).toBe(0);
  await expect(page.locator(`link[data-workboard-style="${MOBILE_CSS}"]`)).toHaveCount(1);
  await expect(page.locator('#workMobileHeader')).toHaveCount(0);
  await expect(page.locator('.work-mobile-status-tabs')).toHaveCount(0);
  expect(await page.evaluate(() => Object.prototype.hasOwnProperty.call(Date.prototype, '__workBoardOriginalGetDay'))).toBe(false);

  const version = String(await page.evaluate(() => window.WORK_BOARD_RELEASE?.version || ''));
  await expect(page.locator('.workboard-version-display').first()).toHaveText(`Ver.${version}`);
  await expect(page.locator('.workboard-version-display').first()).toHaveAttribute('data-release-version', version);

  await page.evaluate(() => document.querySelector('.nav-item[data-layout="tasks"]')?.click());
  await page.evaluate(() => document.getElementById('newTask')?.click());
  await expect(page.locator('#taskDialog')).toBeVisible();

  await page.evaluate(() => document.getElementById('taskDialog')?.close());
  await page.evaluate(() => document.querySelector('.nav-item[data-layout="schedule"]')?.click());
  await page.waitForFunction(() => document.querySelector('[data-new-schedule]'));
  await page.evaluate(() => document.querySelector('[data-new-schedule]')?.click());
  await expect(page.locator('#scheduleDialog')).toBeVisible({ timeout: 5_000 });
});
