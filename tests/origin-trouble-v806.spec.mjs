import { test, expect } from '@playwright/test';

for (const width of [1366, 390]) test(`${width}px：起きた不具合が「困ったとき」に残り、個人の情報を含まずコピーできる`, async ({ page }) => {
  await page.setViewportSize({ width, height: 844 });
  await page.addInitScript(() => {
    Object.defineProperty(window, 'firebaseConfig', { configurable: true, get: () => null, set() {} });
    localStorage.setItem('systemTaskRoomId', 'test-trouble');
    localStorage.setItem('systemTaskUser', '田中');
    localStorage.setItem('system-task-users:test-trouble', JSON.stringify(['田中']));
    localStorage.removeItem('workBoardFallbackDisplay');
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async text => { window.__copied = text; } } });
  });
  await page.goto('/?room=test-trouble');
  await page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true && document.documentElement.dataset.modernOriginReady === 'true');
  const root = page.locator('#modernOriginRoot'), dialog = root.locator('#originTroubleDialog');
  const openDialog = async () => { await root.locator('#originSettingsToggle').click(); await root.locator('#originTroubleButton').click(); };
  await openDialog();
  await expect(dialog).toContainText('不具合の記録はありません');
  await dialog.getByRole('button', { name: '閉じる' }).click();
  await page.evaluate(() => setTimeout(() => { throw new TypeError('田中さんの「秘密の件名」'); }));
  await expect.poll(() => page.evaluate(() => window.WorkBoardTroubleLog.read().length)).toBe(1);
  await openDialog();
  await expect(dialog.locator('li')).toHaveCount(1);
  await expect(dialog.locator('li')).toContainText('TypeError');
  await expect(dialog.locator('li')).toContainText('今日');
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/trouble-${width}.png` });
  expect(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await dialog.getByRole('button', { name: 'コピー', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__copied || '')).toContain('TypeError');
  expect(await page.evaluate(() => window.__copied)).not.toMatch(/田中|秘密/);
  await dialog.getByRole('button', { name: '記録を消す' }).click();
  await expect(dialog).toContainText('不具合の記録はありません');
});
