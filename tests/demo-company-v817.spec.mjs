import { test, expect } from '@playwright/test';

// 見本の企業。ログインも通信も要らず、この端末に残る本物の控えに触れないことを確かめる。
test.use({ storageState: { cookies: [], origins: [] } });
const ready = page => page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true && window.WorkBoardPaletteBridge?.readSnapshot().connectionMode === 'remote-online' && document.documentElement.dataset.modernOriginReady === 'true' && window.WorkBoardCompany?.state() === 'ready', null, { timeout: 30_000 });
const shot = async (page, name) => { if (process.env.SHOT) { await page.waitForTimeout(300); await page.screenshot({ path: `${process.env.SHOT}/${name}.png` }); } };
const fits = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

async function open(page, width = 1366) {
  const outside = [], problems = [];
  page.on('request', request => { const { hostname, protocol } = new URL(request.url()); if (/^https?:$/.test(protocol) && !['127.0.0.1', 'localhost'].includes(hostname) && !/^fonts\./.test(hostname)) outside.push(request.url()); });
  page.on('console', message => { if (/^(error|warning)$/.test(message.type())) problems.push(message.text().slice(0, 300)); });
  page.on('pageerror', error => problems.push(String(error)));
  page.on('dialog', dialog => void dialog.accept());
  await page.setViewportSize({ width, height: width < 600 ? 844 : 860 });
  await page.goto('/about.html'); await page.evaluate(() => localStorage.setItem('systemTaskUser', '本物の人'));
  await page.goto('/?demo=1', { waitUntil: 'domcontentloaded' }); await ready(page);
  return { outside, problems };
}
const app = page => page.locator('#modernOriginRoot');

for (const width of [1366, 390]) test(`${width}px：ログインせずに見本を開き、部署を切り替えて試せる`, async ({ page }) => {
  test.setTimeout(60_000);
  const { outside, problems } = await open(page, width);
  await expect(app(page)).toContainText('見本の企業です'); await shot(page, `v817-demo-today-${width}`); expect(await fits(page)).toBe(true);
  await expect(app(page)).toContainText('全社会議の資料をまとめる');
  await page.goto('/?room=d-demosales00000000000', { waitUntil: 'domcontentloaded' }); await ready(page);
  await expect(app(page)).toContainText('みどり小学校の見積もりを出す'); await shot(page, `v817-demo-sales-${width}`); expect(await fits(page)).toBe(true);
  expect(outside).toEqual([]); expect(problems).toEqual([]);
});

test('変えた内容は読み込み直しても残り、「最初に戻す」で元に戻る。本物の控えは変わらない', async ({ page }) => {
  test.setTimeout(60_000);
  await open(page);
  await page.evaluate(async () => { const { db, sdk, roomId } = window.WorkBoardSession.current(); await sdk.database.update(sdk.database.ref(db, `roomsV2/${roomId}/shared/tasks/task-2`), { title: '変えた件名' }); });
  await page.reload({ waitUntil: 'domcontentloaded' }); await ready(page);
  const title = () => page.evaluate(() => window.WorkBoardPaletteBridge.readSnapshot().tasks.find(task => task.id === 'task-2')?.title);
  await expect.poll(title).toBe('変えた件名');
  await app(page).getByRole('button', { name: '最初に戻す' }).click();
  await page.waitForFunction(() => /[?&]demo=1/.test(location.search)); await ready(page);
  await expect.poll(title).toBe('席の配置を決める');
  await app(page).getByRole('button', { name: '見本を終える' }).click();
  await expect(page).toHaveURL(/about\.html$/);
  expect(await page.evaluate(() => [Object.keys(localStorage), localStorage.getItem('systemTaskUser'), Object.keys(sessionStorage)])).toEqual([['systemTaskUser'], '本物の人', []]);
});

test('見本のタブで本物のボードのリンクを開くと、見本は終わる', async ({ page }) => {
  await open(page);
  await page.goto('/?room=another-board', { waitUntil: 'domcontentloaded' });
  expect(await page.evaluate(() => [Boolean(window.WorkBoardDemo), sessionStorage.getItem('matoria-demo'), localStorage.getItem('systemTaskUser')])).toEqual([false, null, '本物の人']);
});
