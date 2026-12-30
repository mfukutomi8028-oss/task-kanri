import { test, expect } from '@playwright/test';
import { createAccount, database, deleteDb, login, putDb, readDb, resetBoard, serveFirebaseSdk, sharedPath, uidOf } from './helpers/board-login.mjs';

// ログインの記録と、端末を外すことを、本番と同じ保存規則と合成アカウントで確認する。
const PROJECT = 'demo-task-kanri', ROOM = 'test-logins-v812', DAY = 86400000;
const PRODUCTION = /https:\/\/[^/]*(?:firebaseio\.com|firebasedatabase\.app)\//i;
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1', EDGE = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0';
test.skip(process.env.WORK_BOARD_FIREBASE_E2E !== '1', 'requires the isolated Firebase emulators');
test.use({ storageState: { cookies: [], origins: [] } });

async function prepare(page) {
  await page.addInitScript(project => {
    const config = Object.freeze({ apiKey: 'demo', databaseURL: `http://127.0.0.1:9000/?ns=${project}`, projectId: project, appId: '1:0:web:e' });
    window.WORK_BOARD_TEST = Object.freeze({ emulator: true, host: '127.0.0.1', port: 9000 });
    Object.defineProperty(window, 'firebaseConfig', { configurable: true, get: () => config, set() {} });
  }, PROJECT);
  await serveFirebaseSdk(page);
  await page.route(PRODUCTION, route => route.abort());
  page.on('dialog', dialog => void dialog.accept());
  page.on('console', message => { if (process.env.LOG && /warn|error/.test(message.type())) console.log(message.text().slice(0, 400)); });
}
async function open(browser, name, options = {}) {
  const page = await (await browser.newContext({ userAgent: EDGE, ...options })).newPage();
  await prepare(page);
  await page.goto(`/?room=${ROOM}`, { waitUntil: 'domcontentloaded' });
  await login(page, name); await ready(page);
  return page;
}
const ready = page => page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true && window.WorkBoardPaletteBridge?.readSnapshot().connectionMode === 'remote-online' && document.documentElement.dataset.modernOriginReady === 'true', null, { timeout: 60_000 });
const shot = async (page, name) => { if (process.env.SHOT) { await page.waitForTimeout(250); await page.screenshot({ path: `${process.env.SHOT}/${name}.png` }); } };
const logins = name => readDb(`roomsV2/${ROOM}/access/logins/${uidOf(name)}`);
// ログインの番号は秒の単位なので、同じ人の2台目は1秒あける。
const nextSecond = page => page.waitForTimeout(1100);

test.beforeEach(async () => {
  for (const name of ['社長', '社員']) { await deleteDb(`userBoards/${uidOf(name)}`); await createAccount(PROJECT, name); }
  await resetBoard(ROOM, { 社長: 'admin', 社員: 'editor' });
  await putDb(sharedPath(ROOM), { meta: { roomName: '合成株式会社', users: ['社長', '社員'], categories: ['PC'] } });
});

test('本人が、覚えのない端末を見つけて外す。外された端末は、理由を示してログイン画面へ戻る', async ({ browser }) => {
  await putDb(`roomsV2/${ROOM}/access/logins/${uidOf('社員')}/s1700000000`, { seen: Date.now() - 91 * DAY, device: '古い端末' });
  const phone = await open(browser, '社員', { userAgent: IPHONE, viewport: { width: 390, height: 844 } });
  await nextSecond(phone);
  const desk = await open(browser, '社員');
  await expect.poll(async () => Object.values(await logins('社員')).map(item => item.device).sort()).toEqual(['Windows・Edge', 'iPhone・Safari']);
  await desk.evaluate(() => window.WorkBoardAccount.open());
  await desk.getByText('ログインしている端末', { exact: true }).click();
  const rows = desk.locator('.account-logins li');
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText('この端末'); await expect(rows.first().getByRole('button')).toHaveCount(0);
  await shot(desk, 'v812-logins');
  await rows.nth(1).getByRole('button', { name: /iPhone・Safari.*を外す/ }).click();
  await expect(desk.locator('#accountDialog')).toContainText('「iPhone・Safari」を外しました');
  await expect(rows.nth(1)).toContainText('に外しました');
  await expect(phone.getByRole('heading', { name: 'ログイン' })).toBeVisible({ timeout: 20_000 });
  await expect(phone.locator('#boardSession')).toContainText('この端末は、ログインしている端末の一覧から外されました');
  await shot(phone, 'v812-removed-390');
  // もう一度ログインすれば、新しい記録で使える。
  await login(phone, '社員'); await ready(phone);
  await expect.poll(async () => Object.keys(await logins('社員')).length).toBe(3);
  for (const page of [phone, desk]) await page.context().close();
});

test('企業の管理者が、メンバーの端末を見て外す。操作の記録に残り、ログアウトも区別できる', async ({ browser }) => {
  const staff = await open(browser, '社員'), boss = await open(browser, '社長');
  await boss.evaluate(() => window.WorkBoardAccount.openPeople());
  await boss.getByRole('button', { name: '社員の端末を見る' }).click();
  const dialog = boss.locator('#loginsDialog');
  await expect(dialog.locator('li')).toHaveCount(1);
  await expect(dialog.getByRole('button', { name: 'この端末以外をすべて外す' })).toHaveCount(0);
  await dialog.getByRole('button', { name: /を外す$/ }).click();
  await expect(dialog).toContainText('に外しました');
  await expect(staff.locator('#boardSession')).toContainText('一覧から外されました', { timeout: 20_000 });
  const audit = Object.values(await readDb(`roomsV2/${ROOM}/audit`)).find(item => item.action === 'member.device');
  expect([audit.name, audit.target, audit.detail]).toEqual(['社長', '社員', 'Windows・Edge']);
  await dialog.getByRole('button', { name: '端末の一覧を閉じる' }).click();
  await boss.evaluate(() => window.WorkBoardAccount.open());
  await boss.locator('#accountDialog').getByRole('button', { name: 'ログアウト', exact: true }).click();
  await expect(boss.getByRole('heading', { name: 'ログイン' })).toBeVisible({ timeout: 20_000 });
  expect(Object.values(await logins('社長'))[0].left).toBeGreaterThan(0);
  for (const page of [staff, boss]) await page.context().close();
});

test('復旧の訓練を記録すると、次の時期まで知らせない', async ({ browser }) => {
  await createAccount(PROJECT, '運営'); await database(PROJECT, 'siteAdmins', 'PUT', { [uidOf('運営')]: true }); await deleteDb('siteDrill'); await deleteDb('siteAudit');
  const page = await (await browser.newContext()).newPage();
  await prepare(page); await page.goto('/admin.html', { waitUntil: 'domcontentloaded' }); await login(page, '運営');
  await page.getByRole('button', { name: '復旧の訓練（時期）' }).click();
  await expect(page.locator('.head .tag')).toHaveText('訓練の時期です');
  await page.getByRole('button', { name: '記録する' }).click();
  await expect(page.locator('.error')).toHaveText('結果を選んでください。');
  await page.getByLabel('結果').selectOption('戻せた'); await page.getByLabel('かかった時間').fill('25'); await page.getByLabel('メモ').fill('合成の訓練');
  await page.getByRole('button', { name: '記録する' }).click();
  await expect(page.locator('.head .tag')).toContainText('次は');
  await shot(page, 'v812-drill');
  await expect(page.getByRole('button', { name: '復旧の訓練', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '操作の記録' }).click();
  await expect(page.locator('table.list')).toContainText('戻せた・25分・合成の訓練');
  await page.context().close();
});
