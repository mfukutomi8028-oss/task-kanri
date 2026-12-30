import { test, expect } from '@playwright/test';
import { createAccount, database, deleteDb, login, putDb, readDb, resetBoard, serveFirebaseSdk, sharedPath, uidOf } from './helpers/board-login.mjs';

// 会話の保存期間を、本番と同じ保存規則と合成アカウントで確認する。
const PROJECT = 'demo-task-kanri', ROOM = 'test-keep-v810';
const PRODUCTION = /https:\/\/[^/]*(?:firebaseio\.com|firebasedatabase\.app)\//i;
const EDGE = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0';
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
async function open(browser, name) {
  const page = await (await browser.newContext({ userAgent: EDGE })).newPage();
  await prepare(page);
  await page.goto(`/?room=${ROOM}`, { waitUntil: 'domcontentloaded' });
  await login(page, name); await ready(page);
  return page;
}
const ready = page => page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true && window.WorkBoardPaletteBridge?.readSnapshot().connectionMode === 'remote-online' && document.documentElement.dataset.modernOriginReady === 'true', null, { timeout: 60_000 });
const shot = async (page, name) => { if (process.env.SHOT) { await page.waitForTimeout(250); await page.screenshot({ path: `${process.env.SHOT}/${name}.png` }); } };

test.beforeEach(async () => {
  for (const name of ['社長', '社員']) { await deleteDb(`userBoards/${uidOf(name)}`); await createAccount(PROJECT, name); }
  await resetBoard(ROOM, { 社長: 'admin', 社員: 'editor' });
  await putDb(sharedPath(ROOM), { meta: { roomName: '合成株式会社', users: ['社長', '社員'], categories: ['PC'] } });
});

test('企業の管理者が会話の保存期間を決めて、やめる。ほかの人には出ない', async ({ browser }) => {
  const boss = await open(browser, '社長');
  await boss.evaluate(() => window.WorkBoardAccount.openPeople('rules'));
  await boss.getByText('会話の保存期間', { exact: true }).click();
  const select = boss.getByLabel('メッセージを残す期間'), box = boss.locator('details').filter({ has: select });
  await expect(box).toContainText('いまは、メッセージを自動では消しません。');
  await select.selectOption('36');
  await expect(box).toContainText('3年を過ぎたメッセージと添付を、');
  const keep = await readDb(`roomsV2/${ROOM}/access/messageKeep`);
  expect(keep.months).toBe(36); expect(Math.abs(keep.at - Date.now())).toBeLessThan(60_000);
  await select.scrollIntoViewIfNeeded(); await shot(boss, 'v810-keep');
  await select.selectOption('0');
  await expect(box).toContainText('いまは、メッセージを自動では消しません。');
  expect(await readDb(`roomsV2/${ROOM}/access/messageKeep`)).toBeNull();
  const kept = Object.values(await readDb(`roomsV2/${ROOM}/audit`) || {}).filter(item => item.action === 'member.keep').map(item => item.detail);
  expect(kept.sort()).toEqual(['3年', '期間を決めない'].sort());
  const staff = await open(browser, '社員');
  await staff.evaluate(() => window.WorkBoardAccount.open());
  await expect(staff.locator('#accountDialog')).toBeVisible();
  await expect(staff.getByText('会話の保存期間', { exact: true })).toHaveCount(0);
});
