import { test, expect } from '@playwright/test';
import { createAccount, deleteDb, login, putDb, readDb, resetBoard, serveFirebaseSdk, sharedPath, uidOf } from './helpers/board-login.mjs';

// 社外の人の招待から利用の終わりまでと、運営者による代理確認を、本番と同じ保存規則と合成アカウントで確認する。
const PROJECT = 'demo-task-kanri', ROOM = 'test-outside-v814', DEPT = `d-outside814${'x'.repeat(14)}`, NOW = Date.now(), NAMES = ['運営', '社長', '取引先'];
const PRODUCTION = /https:\/\/[^/]*(?:firebaseio\.com|firebasedatabase\.app)\//i;
test.skip(process.env.WORK_BOARD_FIREBASE_E2E !== '1', 'requires the isolated Firebase emulators');
test.use({ storageState: { cookies: [], origins: [] } });

const task = title => ({ title, status: '未着手', assignee: '社長', category: 'PC', priority: '中', description: '', createdBy: '社長', createdAt: NOW, updatedAt: NOW, revision: 1 });
const shot = async (page, name) => { if (process.env.SHOT) { await page.waitForTimeout(250); await page.screenshot({ path: `${process.env.SHOT}/${name}.png` }); } };
const fits = async page => expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
const settled = page => page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true && window.WorkBoardPaletteBridge?.readSnapshot().connectionMode === 'remote-online' && document.documentElement.dataset.modernOriginReady === 'true');
async function open(browser, name, { width = 1366, path = `/?room=${ROOM}`, board = !path.startsWith('/admin') } = {}) {
  const page = await (await browser.newContext({ viewport: { width, height: 860 } })).newPage();
  await page.addInitScript(project => {
    const config = Object.freeze({ apiKey: 'demo', databaseURL: `http://127.0.0.1:9000/?ns=${project}`, projectId: project, appId: '1:0:web:e' });
    window.WORK_BOARD_TEST = Object.freeze({ emulator: true, host: '127.0.0.1', port: 9000 });
    Object.defineProperty(window, 'firebaseConfig', { configurable: true, get: () => config, set() {} });
  }, PROJECT);
  await serveFirebaseSdk(page);
  await page.route(PRODUCTION, route => route.abort());
  page.on('dialog', dialog => dialog.accept());
  page.on('console', message => { if (process.env.LOG && /warn|error/.test(message.type())) console.log(name, message.text().slice(0, 400)); });
  await page.goto(path, { waitUntil: 'domcontentloaded' });
  if (path.includes('#guest=')) await page.getByRole('button', { name: 'すでに登録がある方は' }).click();
  await login(page, name);
  if (board) await settled(page);
  return page;
}
const titles = page => page.evaluate(() => window.WorkBoardPaletteBridge.readSnapshot().tasks.map(item => item.title));

test.beforeEach(async () => {
  for (const name of NAMES) { await deleteDb(`userBoards/${uidOf(name)}`); await createAccount(PROJECT, name); }
  for (const id of Object.keys(await readDb('companies') || {})) await deleteDb(`companies/${id}`);
  await deleteDb('siteSupport'); await putDb('siteAdmins', { [uidOf('運営')]: true });
  await resetBoard(ROOM, { 社長: 'admin' }); await resetBoard(DEPT, { 社長: 'admin' });
  await putDb(`roomsV2/${DEPT}/access/origin`, { from: ROOM, by: uidOf('社長'), company: ROOM });
  await putDb(`roomsV2/${ROOM}/access/departments/${DEPT}`, { name: '共同作業', createdAt: NOW, slot: 1 }); await putDb(`roomsV2/${ROOM}/access/departmentSlots`, { s1: DEPT });
  await putDb(`companies/${ROOM}`, { createdAt: NOW, plan: { name: '合成株式会社', seats: 5, departments: 2, guests: 1 } });
  await putDb(`roomsV2/${ROOM}/access/seats/s1`, uidOf('社長')); await putDb(`roomsV2/${ROOM}/personal/${uidOf('社長')}/newsSeen`, 99999);
  const meta = { roomName: '合成株式会社', users: ['社長'], categories: ['PC'] };
  await putDb(sharedPath(ROOM), { meta, tasks: { own: task('全社だけの仕事') } });
  await putDb(sharedPath(DEPT), { meta: { ...meta, roomName: '共同作業' }, tasks: { both: task('一緒に進める仕事') } });
});

// 欄が描き直されている途中なら、新しい欄でやり直す。
const show = panel => expect(() => panel.scrollIntoViewIfNeeded({ timeout: 1000 })).toPass();
for (const width of [1366, 390]) test(`${width}px：社外の人は招かれた部署だけを使え、利用を終えると開けなくなる`, async ({ browser }) => {
  test.setTimeout(75_000);
  const boss = await open(browser, '社長', { width });
  if (width < 771) await boss.locator('#sideToggle').click();
  await boss.locator('[data-action="dept-manage"]:visible').first().click();
  const panel = boss.locator('.project-panel', { has: boss.getByRole('heading', { name: '社外の人' }) });
  await expect(panel).toContainText('使える人数：1人のうち0人');
  await panel.getByRole('button', { name: '社外の人を招待する' }).click();
  await panel.getByLabel('名前（12文字まで）').fill('社長'); await panel.getByLabel('使う場所').selectOption({ label: '共同作業' }); await panel.getByLabel('権限').selectOption('editor');
  await panel.getByRole('button', { name: '招待リンクを作る' }).click();
  await expect(panel.getByRole('alert')).toContainText('同じ名前の人');
  await panel.getByLabel('名前（12文字まで）').fill('取引先'); await show(panel); await shot(boss, `v814-guest-form-${width}`); await fits(boss);
  await panel.getByRole('button', { name: '招待リンクを作る' }).click();
  await expect(panel).toContainText('招待中'); await expect(panel).toContainText('上限に達しています'); await show(panel); await shot(boss, `v814-guest-waiting-${width}`);
  const [token] = Object.keys(await readDb(`roomsV2/${ROOM}/access/guestInvites`));

  const guest = await open(browser, '取引先', { width, path: `/?room=${ROOM}#guest=${token}`, board: false });
  await expect(guest.getByText('使える期間')).toBeVisible(); await expect(guest.getByText('合成株式会社：共同作業')).toBeVisible(); await shot(guest, `v814-guest-join-${width}`);
  await guest.getByRole('button', { name: '参加する' }).click(); await settled(guest);
  expect(await titles(guest)).toEqual(['一緒に進める仕事']); await shot(guest, `v814-guest-today-${width}`); await fits(guest);
  await expect(guest.locator('[data-action="dept-manage"]')).toHaveCount(0); await expect(guest.locator('[data-action="dept-open"]')).toHaveCount(0);
  await expect(guest.locator('#originMessagesButton')).toHaveCount(0);
  await expect.poll(async () => (await readDb(`roomsV2/${DEPT}/access/members/${uidOf('取引先')}`))).toEqual({ role: 'editor', name: '取引先', guest: true });
  expect((await readDb(`roomsV2/${ROOM}/access/seats`))).toEqual([null, uidOf('社長')].slice(1).reduce((all, uid) => ({ ...all, s1: uid }), {}));
  // アドレスに場所が無くても、使える場所がそのまま開く。
  await guest.goto('/', { waitUntil: 'domcontentloaded' }); await settled(guest); expect(await titles(guest)).toEqual(['一緒に進める仕事']);
  await guest.evaluate(() => window.WorkBoardAccount.open()); await expect(guest.locator('#accountDialog')).toContainText('社外の人として、この場所だけを'); await expect(guest.locator('#accountDialog')).not.toContainText('問い合わせ');
  await shot(guest, `v814-guest-account-${width}`); await guest.keyboard.press('Escape');

  await boss.reload(); await settled(boss);
  if (width < 771) await boss.locator('#sideToggle').click();
  await boss.locator('[data-action="dept-manage"]:visible').first().click();
  await panel.getByRole('button', { name: '取引先の使える期間を変える' }).click();
  await panel.locator('[data-guest-form="until"] input[name="until"]').evaluate((input, value) => { input.value = value; input.dispatchEvent(new Event('change', { bubbles: true })); }, new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10));
  await panel.getByRole('button', { name: '保存' }).click();
  await expect.poll(async () => (await readDb(`roomsV2/${ROOM}/access/guests/${uidOf('取引先')}/until`)) - Date.now()).toBeLessThan(12 * 86400000);
  await settled(guest); await expect(guest.getByText('この場所を使えるのは')).toBeVisible();
  await show(panel); await shot(boss, `v814-guest-list-${width}`); await fits(boss);
  // 期間が過ぎた人には、理由を見せる。
  const until = await readDb(`roomsV2/${ROOM}/access/guests/${uidOf('取引先')}/until`);
  await putDb(`roomsV2/${ROOM}/access/guests/${uidOf('取引先')}/until`, Date.now() - 1000);
  await expect(guest.getByRole('heading', { name: '利用できる期間が終わりました' })).toBeVisible({ timeout: 15000 }); await shot(guest, `v814-guest-over-${width}`);
  await putDb(`roomsV2/${ROOM}/access/guests/${uidOf('取引先')}/until`, until);
  await panel.getByRole('button', { name: '取引先の利用を終える' }).click();
  await expect(panel).toContainText('1人のうち0人');
  expect(await readDb(`roomsV2/${DEPT}/access/members/${uidOf('取引先')}`)).toBeNull(); expect(await readDb(`userBoards/${uidOf('取引先')}`)).toBeNull();
  const actions = Object.values(await readDb(`roomsV2/${ROOM}/audit`)).map(item => item.action);
  for (const action of ['guest.invite', 'guest.until', 'guest.end']) expect(actions).toContain(action);
});

for (const width of [1366, 390]) test(`${width}px：許した場所だけを、許した間だけ、運営者が読める`, async ({ browser }) => {
  test.setTimeout(75_000);
  const site = await open(browser, '運営', { width, path: '/admin.html' });
  await site.getByRole('button', { name: '合成株式会社' }).click();
  await expect(site.getByRole('heading', { name: '代理確認' })).toHaveCount(0);
  const boss = await open(browser, '社長', { width });
  await boss.evaluate(() => window.WorkBoardAccount.openPeople('rules'));
  await boss.getByText('運営者に見てもらう').click();
  await boss.getByLabel('見せる場所').selectOption({ label: '共同作業' }); await boss.getByLabel('見せる時間').selectOption({ label: '3時間' });
  await boss.getByRole('button', { name: '見せる', exact: true }).scrollIntoViewIfNeeded(); await shot(boss, `v814-support-allow-${width}`); await fits(boss);
  await boss.getByRole('button', { name: '見せる', exact: true }).click();
  await expect(boss.locator('#peopleDialog')).toContainText('まだ開いていません');

  await site.reload(); await site.getByRole('button', { name: '合成株式会社' }).click();
  await expect(site.getByRole('heading', { name: '代理確認' })).toBeVisible(); await shot(site, `v814-support-site-${width}`); await fits(site);
  await site.getByRole('button', { name: '「共同作業」を開く' }).click(); await settled(site);
  expect(await titles(site)).toEqual(['一緒に進める仕事']);
  await expect(site.locator('.company-notice')).toContainText('代理確認で開いています'); await shot(site, `v814-support-view-${width}`); await fits(site);
  expect(await site.evaluate(() => { const now = window.WorkBoardSession.current(); return [now.canEdit, now.canAdd, now.readOnly]; })).toEqual([false, false, true]);
  await expect.poll(async () => Object.values(await readDb(`roomsV2/${DEPT}/audit`) || {}).map(item => `${item.name}/${item.action}`)).toContain('運営者/support.open');
  const other = await open(browser, '運営', { width, path: `/?room=${ROOM}`, board: false });
  await expect(other.getByRole('heading', { name: 'この場所は開けません' })).toBeVisible();

  await boss.locator('#peopleDialog summary', { hasText: '運営者に見てもらう' }).click(); await boss.locator('#peopleDialog summary', { hasText: '運営者に見てもらう' }).click();
  await expect(boss.locator('#peopleDialog')).toContainText('運営者が開きました');
  await boss.getByRole('button', { name: '共同作業を見せるのをやめる' }).click();
  await expect(site.getByRole('heading', { name: 'この場所は開けません' })).toBeVisible({ timeout: 15000 });
  expect(await readDb('siteSupport')).toBeNull();
});
