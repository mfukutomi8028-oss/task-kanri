import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { createAccount, database, deleteDb, login, putDb, readDb, resetBoard, serveFirebaseSdk, sharedPath, uidOf } from './helpers/board-login.mjs';
import { createSiteServer } from './helpers/board-site-server.mjs';

// 解約の手続き、利用量、月末の人数を、本番と同じ保存規則・サーバーの処理と、合成アカウントで確認する。
const PROJECT = 'demo-task-kanri', ROOM = 'test-company-v811', DEPT = `d-${'v811'.padEnd(24, 'a')}`, OTHER = 'test-company-v811-other', NOW = Date.UTC(2027, 0, 5), DAY = 86400000, HOUR = 3600000;
const PRODUCTION = /https:\/\/[^/]*(?:firebaseio\.com|firebasedatabase\.app)\//i;
test.skip(process.env.WORK_BOARD_FIREBASE_E2E !== '1', 'requires the isolated Firebase emulators');
test.use({ storageState: { cookies: [], origins: [] } });

async function visit(page, url = `/?room=${ROOM}`) {
  await page.addInitScript(project => {
    const config = Object.freeze({ apiKey: 'demo', databaseURL: `http://127.0.0.1:9000/?ns=${project}`, projectId: project, appId: '1:0:web:e' });
    window.WORK_BOARD_TEST = Object.freeze({ emulator: true, host: '127.0.0.1', port: 9000 });
    Object.defineProperty(window, 'firebaseConfig', { configurable: true, get: () => config, set() {} });
  }, PROJECT);
  await serveFirebaseSdk(page);
  await page.route(PRODUCTION, route => route.abort());
  page.on('dialog', dialog => void dialog.accept());
  page.on('console', message => { if (process.env.LOG && /warn|error/.test(message.type())) console.log(message.text().slice(0, 400)); });
  await page.goto(url, { waitUntil: 'domcontentloaded' });
}
const ready = page => page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true && window.WorkBoardPaletteBridge?.readSnapshot().connectionMode === 'remote-online' && document.documentElement.dataset.modernOriginReady === 'true' && window.WorkBoardCompany?.state() === 'ready', null, { timeout: 60_000 });
const shot = async (page, name) => { if (process.env.SHOT) { await page.waitForTimeout(250); await page.screenshot({ path: `${process.env.SHOT}/${name}.png`, fullPage: true }); } };
const open = async (browser, name, url, server) => { const page = await (await browser.newContext()).newPage(); if (server) await server.connect(page); await visit(page, url); await login(page, name); return page; };
const dateOf = at => { const d = new Date(at); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

test.beforeEach(async () => {
  for (const name of ['運営', '社長', '社員', '他社']) { await deleteDb(`userBoards/${uidOf(name)}`); await createAccount(PROJECT, name); }
  for (const id of Object.keys(await readDb('companies') || {})) await deleteDb(`companies/${id}`);
  await deleteDb('siteNotice'); await deleteDb('siteInquiries'); await deleteDb('siteAudit');
  await resetBoard(ROOM, { 社長: 'admin', 社員: 'editor' }); await resetBoard(DEPT, { 社長: 'admin' }); await resetBoard(OTHER, { 他社: 'admin', 社員: 'viewer' });
  await database(PROJECT, 'siteAdmins', 'PUT', { [uidOf('運営')]: true });
  await putDb(sharedPath(ROOM), { meta: { roomName: '合成株式会社', users: ['社長', '社員'], categories: ['PC'] } });
  await putDb(sharedPath(DEPT), { meta: { roomName: 'システム課', users: ['社長'], categories: ['PC'] } });
  await putDb(`roomsV2/${DEPT}/access/origin`, { from: ROOM, by: uidOf('社長'), company: ROOM });
  await putDb(`roomsV2/${ROOM}/access/departments/${DEPT}`, { name: 'システム課', slot: 1, createdAt: NOW }); await putDb(`roomsV2/${ROOM}/access/departmentSlots/s1`, DEPT);
  await putDb(`companies/${ROOM}`, { createdAt: NOW, plan: { name: '合成株式会社', seats: 5, departments: 2 } });
  await putDb(`companies/${OTHER}`, { createdAt: NOW, plan: { name: '=別の会社', seats: 3, departments: 0 } });
  for (const [room, names] of [[ROOM, ['社長', '社員']], [OTHER, ['他社']]]) for (const [at, name] of names.entries()) { await putDb(`roomsV2/${room}/access/seats/s${at + 1}`, uidOf(name)); await putDb(`roomsV2/${room}/access/members/${uidOf(name)}/seat`, at + 1); }
});

test('解約を始め、控えを受け取ってもらい、停止と予約を経て、その企業だけを消す', async ({ page, browser }) => {
  test.setTimeout(75_000);
  const server = createSiteServer();
  await server.connect(page); await visit(page, '/admin.html'); await login(page, '運営');
  await page.getByRole('button', { name: '合成株式会社' }).click();
  await page.getByLabel('利用の最終日').fill(dateOf(Date.now() + 3 * DAY));
  await page.getByRole('button', { name: '解約の手続きを始める' }).click();
  await expect(page.locator('.head .tag')).toHaveText('解約の手続き中');
  await expect(page.locator('.steps .is-now')).toContainText('控えを受け取ってもらう');
  await expect(page.locator('form[data-form="plan"]')).toHaveCount(0);

  const boss = await open(browser, '社長'), staff = await open(browser, '社員');
  await ready(boss); await ready(staff);
  await expect(boss.locator('.company-notice.is-closed')).toContainText('解約の手続き中です');
  await expect(staff.locator('.company-notice.is-closed')).toHaveCount(0);
  await shot(boss, 'v811-boss');
  // 最終日を過ぎても、読むことと控えの保存はできる。
  await putDb(`companies/${ROOM}/closing/lastDay`, dateOf(Date.now() - DAY)); await putDb(`companies/${ROOM}/trialEnd`, Date.now() - HOUR);
  await expect(boss.locator('.company-notice.is-closed')).toContainText('控えの保存だけできます', { timeout: 20_000 });
  await ready(boss);
  await expect(staff.locator('.company-notice.is-closed')).toContainText('利用できる期間が終わりました');
  const waiting = boss.waitForEvent('download');
  await boss.locator('.company-notice').getByRole('button', { name: '控えを保存' }).click();
  expect(JSON.parse(readFileSync(await (await waiting).path(), 'utf8')).company).toBe('合成株式会社');
  await expect(boss.locator('#modernOriginRoot')).toContainText('控えを保存しました');
  await boss.getByRole('button', { name: '控えを受け取った' }).click();
  await expect(boss.locator('.company-notice.is-closed')).toContainText('受け取り済み');

  await page.reload(); await page.getByRole('button', { name: '合成株式会社' }).click();
  await expect(page.locator('.steps .is-now')).toContainText('停止する');
  await page.getByRole('button', { name: '利用を停止する' }).click();
  await expect(page.locator('.steps .is-now')).toContainText('30日待つ');
  await expect(page.locator('form[data-form="arm"]')).toHaveCount(0);
  await shot(page, 'v811-closing');
  // 日数がたったことにする。
  await putDb(`companies/${ROOM}/paused/at`, Date.now() - 31 * DAY);
  await page.reload(); await page.getByRole('button', { name: '合成株式会社' }).click();
  await page.getByLabel('確認のため').fill('似た会社'); await page.getByRole('button', { name: '削除を予約する' }).click();
  await expect(page.locator('form[data-form="arm"] .error')).toHaveText('企業の名前が違います。');
  await page.getByLabel('確認のため').fill('合成株式会社'); await page.getByRole('button', { name: '削除を予約する' }).click();
  await expect(page.locator('.steps .is-now')).toContainText('24時間たったら');
  await expect(page.locator('form[data-form="remove"]')).toHaveCount(0);
  await putDb(`companies/${ROOM}/closing/armedAt`, Date.now() - 25 * HOUR);
  await page.reload(); await page.getByRole('button', { name: '合成株式会社' }).click();
  await shot(page, 'v811-remove');
  await page.getByLabel('確認のため').fill('合成株式会社'); await page.getByRole('button', { name: '完全に削除する' }).click();
  await expect(page.locator('#siteStatus')).toContainText('削除しました');
  await expect(page.locator('table.list')).not.toContainText('合成株式会社');
  await expect(page.locator('table.list')).toContainText('別の会社');
  expect([await readDb(`roomsV2/${ROOM}`), await readDb(`roomsV2/${DEPT}`), await readDb(`companies/${ROOM}`), await readDb(`userBoards/${uidOf('社長')}`)]).toEqual([null, null, null, null]);
  expect(Object.keys(await readDb(`userBoards/${uidOf('社員')}`))).toEqual([OTHER]);
  expect(server.accounts).toEqual([uidOf('社長')]);
  await page.getByRole('button', { name: '操作の記録' }).click();
  await expect(page.locator('table.list')).toContainText('企業を削除');
  await expect(page.locator('table.list')).toContainText('合成株式会社：2か所・1人・添付0件を削除');
  for (const other of [boss, staff]) await other.context().close();
});

test('手続きをやめると、もとの使い方に戻る', async ({ page }) => {
  const end = Date.now() + 20 * DAY;
  await putDb(`companies/${ROOM}/trialEnd`, end);
  await visit(page, '/admin.html'); await login(page, '運営');
  await page.getByRole('button', { name: '合成株式会社' }).click();
  await page.getByLabel('利用の最終日').fill(dateOf(Date.now()));
  await page.getByRole('button', { name: '解約の手続きを始める' }).click();
  await expect(page.locator('.head .tag')).toHaveText('解約の手続き中');
  await page.getByRole('button', { name: '解約の手続きをやめる' }).click();
  await expect(page.locator('.head .tag')).toContainText('お試し中');
  expect([await readDb(`companies/${ROOM}/closing`), await readDb(`companies/${ROOM}/trialEnd`)]).toEqual([null, end]);
});

test('無料枠の残りと、月末の人数のCSVを確かめる', async ({ page }) => {
  const server = createSiteServer({ metrics: { total_bytes: 25_000_000, monthly_sent: 7_500_000_000 } });
  await server.tick(); await server.connect(page);
  await visit(page, '/admin.html'); await login(page, '運営');
  await page.getByRole('button', { name: '利用量' }).click();
  const meters = page.locator('.panel', { hasText: 'ボードの保存量' }).first().locator('.meter');
  await expect(meters.nth(0)).toContainText('25.0MB／1.00GB（3%）');
  await expect(meters.nth(1).locator('.meter-bar.warn')).toHaveCount(1);
  await expect(meters.nth(2)).toContainText('測れていません');
  await shot(page, 'v811-usage');
  const waiting = page.waitForEvent('download');
  await page.getByRole('button', { name: 'CSVで保存' }).click();
  const text = readFileSync(await (await waiting).path(), 'utf8');
  expect(text.startsWith('\ufeff月,企業,')).toBe(true);
  expect(text).toContain(`合成株式会社,${ROOM},,2,5,1,2,0,利用中`); expect(text).toContain("'=別の会社");
  await page.setViewportSize({ width: 390, height: 844 });
  await shot(page, 'v811-usage-390');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('稼働状況のお知らせを載せて、解決済みまで進める', async ({ page }) => {
  const server = createSiteServer(); await server.connect(page);
  await visit(page, '/admin.html'); await login(page, '運営');
  await page.getByRole('button', { name: '稼働状況' }).click();
  const form = page.locator('form[data-form="incident"]').last(), panel = page.locator('.panel', { has: page.getByRole('heading', { name: '添付が開けません' }) });
  await form.getByLabel('件名').fill('添付が開けません'); await form.getByLabel(/^内容/).fill('原因を調べています。'); await form.getByRole('button', { name: '載せる' }).click();
  await expect(panel).toBeVisible(); await shot(page, 'v817-admin-status');
  await panel.getByLabel('状態').selectOption('done'); await panel.getByRole('button', { name: '更新する' }).click();
  await expect(page.locator('.facts')).toContainText('添付が開けません'); await expect(page.locator('form[data-form="incident"]')).toHaveCount(1);
  expect(server.tables.workboard_site_incidents_v1.map(row => [row.title, row.state])).toEqual([['添付が開けません', 'done']]);
  await page.getByRole('button', { name: '操作の記録' }).click(); await expect(page.locator('table.list')).toContainText('稼働状況のお知らせ');
  await page.setViewportSize({ width: 390, height: 844 }); expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
