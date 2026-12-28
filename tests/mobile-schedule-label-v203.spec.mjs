import { test, expect } from '@playwright/test';
import fs from 'node:fs';

const frozenMobileSource = JSON.parse(fs.readFileSync(
  new URL('../compat/frozen-legacy-runtime-v397.json', import.meta.url), 'utf8'))['mobile-fixes.js'];

const ROOM = 'test-mobile-schedule-label-v203';

async function boot(page) {
  await page.addInitScript(({ room }) => {
    try {
      localStorage.clear();
      localStorage.setItem('workBoardFallbackDisplay', 'classic'); // この試験は予備の画面から始める
      localStorage.setItem('systemTaskUser', '福冨');
      localStorage.setItem('systemTaskRoomId', room);
    } catch {}

    Object.defineProperty(window, 'firebaseConfig', {
      configurable: true,
      get() { return null; },
      set() {}
    });
  }, { room: ROOM });

  await page.route('https://www.gstatic.com/firebasejs/**', route => route.abort('blockedbyclient'));
  await page.route(/https:\/\/[^/]*(?:firebaseio\.com|firebasedatabase\.app)\//i,
    route => route.abort('blockedbyclient'));

  await page.goto(`/?room=${ROOM}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true, undefined, { timeout: 30_000 });
  await page.waitForFunction(() => {
    const version = String(window.WORK_BOARD_RELEASE?.version || '');
    return Boolean(version) && document.documentElement.dataset.firstPaintVersion === version;
  }, undefined, { timeout: 8_000 });
}

test('mobile schedule week label is canonically rendered by app.js after mobile duplicate retirement', async ({ page }) => {
  await page.setViewportSize({ width: 430, height: 800 });
  await boot(page);

  await page.evaluate(() => document.querySelector('.nav-item[data-layout="schedule"]')?.click());
  await expect(page.locator('#scheduleView')).toBeVisible();

  const week = page.locator('#scheduleView [data-schedule-range="week"]');
  await expect(week).toHaveText('7日間');
  await expect(week).toHaveAttribute('title', '今日から7日間を表示します');

  // Ver.227 no longer repairs arbitrary DOM mutations with the retired Schedule Today observer.
  // A legitimate app render must recreate the canonical label instead.
  await page.evaluate(() => {
    const button = document.querySelector('#scheduleView [data-schedule-range="week"]');
    if (!button) throw new Error('week range button not found');
    button.textContent = '週表示';
    button.title = 'broken';
  });
  await expect(week).toHaveText('週表示');
  await expect(week).toHaveAttribute('title', 'broken');

  await week.click();
  await expect(page.locator('#scheduleView [data-schedule-range="week"]')).toHaveText('7日間');
  await expect(page.locator('#scheduleView [data-schedule-range="week"]')).toHaveAttribute('title', '今日から7日間を表示します');

  // The old public URL is republished by the Pages packaging contract;
  // the root-only local test server deliberately does not serve archived files.
  // Assert the exact archived source rather than accepting a 404 response body.
  expect(frozenMobileSource).not.toContain('patchScheduleRangeButtons');
});
