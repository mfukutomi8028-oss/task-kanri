import { test, expect } from '@playwright/test';

// アプリとしての追加と、新しい版の知らせを、端末内だけの合成データで確認する。
async function open(page, { width = 1366, days = 0, last = '2027-01-14' } = {}) {
  await page.setViewportSize({ width, height: 900 });
  await page.clock.install({ time: new Date('2027-01-15T10:00:00') });
  await page.addInitScript(({ days, last }) => {
    Object.defineProperty(window, 'firebaseConfig', { configurable: true, get: () => null, set() {} });
    localStorage.setItem('systemTaskRoomId', 'test-app');
    localStorage.setItem('systemTaskUser', '田中');
    localStorage.setItem('system-task-users:test-app', JSON.stringify(['田中']));
    localStorage.removeItem('workBoardFallbackDisplay');
    if (days && !localStorage.getItem('work-board-app-hint')) localStorage.setItem('work-board-app-hint', JSON.stringify({ days, last }));
  }, { days, last });
  await ready(page, () => page.goto('/?room=test-app'));
  return page.locator('#modernOriginRoot');
}
async function ready(page, go) {
  await go();
  await page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true && document.documentElement.dataset.modernOriginReady === 'true');
}
// ブラウザが「追加できる」と知らせる合図を再現する。
const offer = page => page.evaluate(() => {
  const event = new Event('beforeinstallprompt', { cancelable: true });
  event.prompt = async () => { window.__asked = (window.__asked || 0) + 1; };
  event.userChoice = Promise.resolve({ outcome: 'accepted' });
  window.dispatchEvent(event);
  return event.defaultPrevented;
});

test('追加に必要な部品がそろい、開くと専用の窓になる指定がある', async ({ page, request }) => {
  await open(page);
  const href = await page.locator('link[rel="manifest"]').getAttribute('href'), manifest = await (await request.get(`/${href}`)).json();
  expect([manifest.display, manifest.start_url, manifest.scope]).toEqual(['standalone', './', './']);
  for (const icon of manifest.icons) {
    const size = await page.evaluate(async src => { const image = new Image(); image.src = src; await image.decode(); return `${image.naturalWidth}x${image.naturalHeight}`; }, icon.src);
    expect(size).toBe(icon.sizes);
  }
  expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length), '古い画面を控える仕組みは持たない').toBe(0);
});

for (const width of [1366, 390]) test(`${width}px：設定から追加し、3日目の案内は1回だけ出る`, async ({ page }) => {
  const root = await open(page, { width, days: 2 }), bar = root.locator('#originAppNotice');
  await expect(bar).toBeHidden();
  expect(await offer(page)).toBe(true);
  await expect(bar).toContainText('専用の窓で開けます');
  await page.waitForFunction(() => !document.getElementById('wbBootScreen')?.checkVisibility());
  expect((await bar.boundingBox()).height, '作業の場所をふさがない').toBeLessThan(width > 770 ? 80 : 140);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/app-${width}.png` });
  await bar.getByRole('button', { name: '閉じる' }).click();
  await ready(page, () => page.reload());
  await offer(page);
  await expect(bar).toBeHidden();
  await root.locator('#originSettingsToggle').click();
  await expect(root.locator('#originAppStatus')).toContainText('専用の窓');
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/app-settings-${width}.png` });
  await root.locator('#originAppButton').click();
  await expect.poll(() => page.evaluate(() => window.__asked)).toBe(1);
  await expect(root.locator('#originAppButton')).toBeHidden();
});

test('使い始めの日は案内を出さない', async ({ page }) => {
  const root = await open(page);
  await offer(page);
  await expect(root.locator('#originAppNotice')).toBeHidden();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('work-board-app-hint')).days)).toBe(1);
});

test('開いたままの窓に戻ると、新しい版を一度だけ知らせる', async ({ page }) => {
  let latest = '0', checks = 0;
  await page.route('**/release-manifest.js?check=*', route => { checks += 1; return route.fulfill({ contentType: 'text/javascript', body: `window.WORK_BOARD_RELEASE = Object.freeze({\n  version: "${latest}",\n` }); });
  const root = await open(page), bar = root.locator('#originAppNotice'), back = () => page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await back();
  expect(checks, '戻るたびには確かめない').toBe(0);
  await page.clock.fastForward(31 * 60000);
  await back();
  await expect.poll(() => checks).toBe(1);
  await expect(bar, '同じか古い版なら知らせない').toBeHidden();
  latest = '99999';
  await page.clock.fastForward(31 * 60000);
  await back();
  await expect(bar).toContainText('新しい版が公開されています');
  await bar.getByRole('button', { name: '閉じる' }).click();
  await page.clock.fastForward(31 * 60000);
  await back();
  await expect.poll(() => checks).toBe(3);
  await expect(bar).toBeHidden();
});

test.describe('iPhone', () => {
  test.use({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' });
  test('共有ボタンからの追加を案内する', async ({ page }) => {
    const root = await open(page, { width: 390, days: 2 });
    await expect(root.locator('#originAppNotice')).toContainText('ホーム画面に追加');
    await expect(root.locator('#originAppNotice').getByRole('button')).toHaveText(['閉じる']);
  });
});
