import { test, expect } from '@playwright/test';
import { createAccount, deleteDb, login, putDb, readDb, resetBoard, serveFirebaseSdk, sharedPath, uidOf } from './helpers/board-login.mjs';

// 掲示板、申請・依頼、点検表を、本番と同じ保存規則と合成アカウントで確認する。
const PROJECT = 'demo-task-kanri', ROOM = 'test-company-v810', DEPT = `d-${'v810'.padEnd(24, 'a')}`, NOW = Date.UTC(2027, 0, 5);
const PRODUCTION = /https:\/\/[^/]*(?:firebaseio\.com|firebasedatabase\.app)\//i, NAMES = ['社長', '課長', '社員', '課員'];
test.skip(process.env.WORK_BOARD_FIREBASE_E2E !== '1', 'requires the isolated Firebase emulators');
test.use({ storageState: { cookies: [], origins: [] } });

async function visit(page, url = `/?room=${ROOM}`) {
  await page.addInitScript(project => {
    const config = Object.freeze({ apiKey: 'demo', databaseURL: `http://127.0.0.1:9000/?ns=${project}`, projectId: project, appId: '1:0:web:e' });
    window.WORK_BOARD_TEST = Object.freeze({ emulator: true, host: '127.0.0.1', port: 9000 });
    window.print = () => {};
    Object.defineProperty(window, 'firebaseConfig', { configurable: true, get: () => config, set() {} });
  }, PROJECT);
  await serveFirebaseSdk(page);
  await page.route(PRODUCTION, route => route.abort());
  page.on('dialog', dialog => void dialog.accept());
  page.on('console', message => { if (process.env.LOG && /warn|error/.test(message.type())) console.log(message.text().slice(0, 400)); });
  await page.goto(url, { waitUntil: 'domcontentloaded' });
}
const ready = page => page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true && window.WorkBoardPaletteBridge?.readSnapshot().connectionMode === 'remote-online' && document.documentElement.dataset.modernOriginReady === 'true' && window.WorkBoardCompany?.state() === 'ready', null, { timeout: 60_000 });
const shot = async (page, name) => { if (process.env.SHOT) { await page.waitForTimeout(300); await page.screenshot({ path: `${process.env.SHOT}/${name}.png` }); } };
const open = async (browser, name, url, size) => { const page = await (await browser.newContext(size ? { viewport: size } : {})).newPage(); await visit(page, url); await login(page, name); await ready(page); return page; };
const side = (page, name) => page.locator('#sideProjects').getByRole('button', { name }).first();
const day = shift => { const at = new Date(Date.now() + shift * 86400000); return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`; };

test.beforeEach(async () => {
  for (const name of NAMES) { await deleteDb(`userBoards/${uidOf(name)}`); await createAccount(PROJECT, name); }
  for (const id of Object.keys(await readDb('companies') || {})) await deleteDb(`companies/${id}`);
  await deleteDb('siteNotice'); await deleteDb(`roomsV2/${DEPT}`); await deleteDb(`intakeStatus/${DEPT}`);
  await resetBoard(ROOM, { 社長: 'admin', 課長: 'editor', 社員: 'viewer', 課員: 'viewer' });
  await putDb(sharedPath(ROOM), { meta: { roomName: '合成株式会社', users: NAMES, categories: ['PC'] } });
  await putDb(`companies/${ROOM}`, { createdAt: NOW, plan: { name: '合成株式会社', seats: 5, departments: 2 } });
  for (const [at, name] of NAMES.entries()) { await putDb(`roomsV2/${ROOM}/access/seats/s${at + 1}`, uidOf(name)); await putDb(`roomsV2/${ROOM}/access/members/${uidOf(name)}/seat`, at + 1); }
  await putDb(`roomsV2/${ROOM}/access/departments/${DEPT}`, { name: 'システム課', slot: 1, createdAt: NOW });
  await putDb(`roomsV2/${ROOM}/access/departmentSlots/s1`, DEPT);
  await putDb(`roomsV2/${DEPT}/access/origin`, { from: ROOM, by: uidOf('社長'), company: ROOM });
  await putDb(`${sharedPath(DEPT)}/meta`, { roomName: 'システム課', users: ['社長', '課長', '課員'], categories: ['PC'] });
  for (const [name, role] of [['社長', 'admin'], ['課長', 'admin'], ['課員', 'contributor']]) { await putDb(`roomsV2/${DEPT}/access/members/${uidOf(name)}`, { role, name }); await putDb(`userBoards/${uidOf(name)}/${DEPT}`, true); }
});

test('掲示板に載せたお知らせを読んでもらい、読んだ人を確かめられる', async ({ page, browser }) => {
  await visit(page, `/?room=${DEPT}`); await login(page, '課長'); await ready(page);
  await side(page, /^掲示板/).click();
  await page.getByRole('button', { name: 'お知らせを載せる' }).click();
  await page.getByLabel('載せる場所').selectOption({ label: '全社' });
  await page.getByLabel('題名').fill('年末年始の休み');
  await page.getByLabel('内容').fill('12月29日から1月3日まで休みます。');
  await page.getByLabel('「読みました」を押してもらう').check();
  await shot(page, 'v810-bulletin-form');
  await page.getByRole('button', { name: '載せる', exact: true }).click();
  await expect(page.locator('.office-item')).toContainText('年末年始の休み');
  await expect(page.locator('.office-item .tag').first()).toHaveText('全社');

  const staff = await open(browser, '社員', undefined, { width: 390, height: 844 });
  await staff.getByRole('button', { name: /メニュー/ }).first().click();
  await expect(side(staff, /^掲示板/)).toContainText('1');
  await side(staff, /^掲示板/).click();
  await expect(staff.getByRole('button', { name: 'お知らせを載せる' })).toHaveCount(0);
  await shot(staff, 'v810-bulletin-390');
  await staff.getByRole('button', { name: '読みました' }).click();
  await expect(staff.getByRole('button', { name: '読みました' })).toHaveCount(0);
  await page.getByRole('button', { name: '読んだ人を確かめる' }).click();
  await expect(page.locator('.office-item summary')).toContainText('読んだ人 1／3人');
  await page.locator('.office-item summary').click();
  await expect(page.locator('.office-names').first()).toContainText('社長');
  await shot(page, 'v810-bulletin-readers');
  // 内容を直すと、読んだ人も未読へ戻る。
  await page.getByRole('button', { name: '直す' }).click();
  await page.getByLabel('内容').fill('12月30日から1月3日まで休みます。');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await expect(staff.getByRole('button', { name: '読みました' })).toBeVisible();
  await expect(staff.locator('.office-item')).toContainText('12月30日から');
  await staff.context().close();
});

test('書式を作り、申請が順番に回り、差し戻しと決裁の記録が残る', async ({ page, browser }) => {
  await visit(page); await login(page, '社長'); await ready(page);
  await side(page, /^申請・依頼/).click();
  await page.getByRole('button', { name: '書式', exact: true }).click();
  await page.getByRole('button', { name: '書式を作る' }).click();
  await page.getByLabel('書式の名前').fill('物品の購入');
  await page.getByRole('button', { name: '項目を足す' }).click();
  await page.locator('#applyField-1').fill('金額');
  await page.locator('#applyType-1').selectOption('number');
  await page.getByRole('button', { name: '項目を足す' }).click();
  await page.locator('#applyField-2').fill('急ぎ');
  await page.locator('#applyType-2').selectOption('select');
  await page.locator('#applyOptions-2').fill('はい\nいいえ');
  await page.locator('#applyStep-1').selectOption({ label: '課長' });
  await page.locator('#applyStep-2').selectOption({ label: '社長' });
  await shot(page, 'v810-form-edit');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await expect(page.locator('.checks-list')).toContainText('課長→社長');

  const staff = await open(browser, '社員');
  await side(staff, /^申請・依頼/).click();
  await staff.getByRole('button', { name: '申請・依頼を出す' }).click();
  await shot(staff, 'v810-apply-choose');
  await staff.getByRole('button', { name: /物品の購入/ }).click();
  await staff.getByLabel('件名').fill('モニターの購入');
  await staff.locator('.extra-fields textarea').fill('24インチを2台');
  await staff.locator('.extra-fields input[type=number]').fill('48000');
  await staff.locator('.extra-fields select').selectOption('いいえ');
  await shot(staff, 'v810-apply-write');
  await staff.getByRole('button', { name: '申請する', exact: true }).click();
  await expect(staff.locator('.office-item')).toContainText('確認待ち');

  const chief = await open(browser, '課長', undefined, { width: 390, height: 844 });
  await expect(chief.locator('wb-reminders, [data-reminder-host], body')).toContainText(/./);
  await chief.getByRole('button', { name: /メニュー/ }).first().click();
  await side(chief, /^申請・依頼/).click();
  await expect(chief.locator('.office-item')).toContainText('48,000');
  await shot(chief, 'v810-apply-turn-390');
  await chief.getByRole('button', { name: '差し戻す' }).click();
  await chief.locator('#applyNote').fill('見積もりの番号を書いてください');
  await chief.getByRole('button', { name: '差し戻す' }).click();
  await expect(chief.locator('.office-stack')).toContainText('あなたの確認を待っている申請はありません');

  await expect(staff.locator('.office-item')).toContainText('見積もりの番号を書いてください');
  await staff.getByRole('button', { name: '直して出し直す' }).click();
  await staff.locator('.extra-fields textarea').fill('24インチを2台（見積もり12番）');
  await staff.getByRole('button', { name: '出し直す', exact: true }).click();
  await expect(staff.locator('.office-item')).toContainText('2回目');
  await chief.getByRole('button', { name: '承認' }).click();
  await chief.getByRole('button', { name: '承認する' }).click();
  await side(page, /^申請・依頼/).click();
  await expect(page.locator('.office-item')).toContainText('見積もり12番');
  await page.getByRole('button', { name: '承認' }).click();
  await page.getByRole('button', { name: '承認する' }).click();
  await expect(staff.locator('.office-item .tag')).toHaveText('承認済み');
  await expect(staff.getByRole('button', { name: '取り下げる' })).toHaveCount(0);
  await staff.locator('.office-item summary').click();
  await shot(staff, 'v810-apply-done');
  await page.getByRole('button', { name: '企業のすべての申請' }).click();
  await expect(page.locator('.office-item')).toContainText('モニターの購入');
  for (const other of [staff, chief]) await other.context().close();
});

test('ほかの部署へ依頼し、状況と返信だけを確かめられる', async ({ page, browser }) => {
  await visit(page, `/?room=${DEPT}`); await login(page, '課長'); await ready(page);
  await side(page, /^受付/).click();
  await page.getByLabel('依頼する人への案内（任意）').fill('パソコンと印刷の相談を受け付けます。');
  await page.getByRole('button', { name: '受け付ける' }).click();
  await expect(page.locator('[data-intake-desk]')).toContainText('案内を保存');
  await shot(page, 'v810-desk');
  const staff = await open(browser, '社員');
  await side(staff, /^申請・依頼/).click();
  await staff.getByRole('button', { name: '申請・依頼を出す' }).click();
  await staff.getByRole('button', { name: /システム課/ }).click();
  await staff.getByLabel('件名').fill('印刷できない');
  await staff.getByLabel('内容').fill('2階の複合機です');
  await staff.getByRole('button', { name: '依頼する', exact: true }).click();
  await expect(staff.locator('.office-item')).toContainText('受付を待っています');
  const item = page.locator('.intake-item');
  await expect(item).toContainText('印刷できない');
  await expect(item).toContainText('社内');
  await item.getByRole('button', { name: '返信を書く' }).click();
  await page.locator('#intakeReply').fill('明日の午前にうかがいます');
  await page.getByRole('button', { name: '返信を保存' }).click();
  await item.getByRole('button', { name: '対応済みにする' }).click();
  await expect(staff.locator('.office-item')).toContainText('明日の午前にうかがいます');
  await expect(staff.locator('.office-item')).toContainText('完了');
  await shot(staff, 'v810-ask-done');
  await staff.getByRole('button', { name: '一覧から外す' }).click();
  await expect(staff.locator('.office-stack')).toContainText('まだ何も出していません');
  await staff.context().close();
});

test('点検表を作り、記録と抜けた日を確かめられる', async ({ page, browser }) => {
  await visit(page, `/?room=${DEPT}`); await login(page, '課長'); await ready(page);
  await side(page, /^点検表/).click();
  await page.getByRole('button', { name: '点検表を作る' }).click();
  await page.locator('#checksTitle').fill('サーバー室の点検');
  await page.locator('#checksCycle').selectOption('day');
  await page.locator('#checksLines').fill('室温は25度以下か\n警告のランプは消えているか');
  await page.getByRole('button', { name: '作る', exact: true }).click();
  await expect(page.locator('.checks-list')).toContainText('残り2／2項目');
  const id = Object.keys(await readDb(`roomsV2/${DEPT}/checks/sheets`))[0];
  await putDb(`roomsV2/${DEPT}/checks/sheets/${id}/start`, day(-2));

  const clerk = await open(browser, '課員', `/?room=${DEPT}`, { width: 390, height: 844 });
  await clerk.getByRole('button', { name: /メニュー/ }).first().click();
  await expect(side(clerk, /^点検表/)).toContainText('1');
  await side(clerk, /^点検表/).click();
  await expect(clerk.getByRole('button', { name: '点検表を作る' })).toHaveCount(0);
  await clerk.getByRole('button', { name: '開く', exact: true }).click();
  await clerk.getByRole('button', { name: '問題なし' }).first().click();
  await expect(clerk.locator('.checks-list')).toContainText('課員');
  await clerk.getByRole('button', { name: '問題あり' }).click();
  await clerk.locator('#checksNote').fill('赤いランプが点灯');
  await clerk.getByRole('button', { name: '記録', exact: true }).click();
  await expect(clerk.locator('.checks-list')).toContainText('赤いランプが点灯');
  await shot(clerk, 'v810-checks-390');

  await page.getByRole('button', { name: '開く', exact: true }).click();
  await expect(page.locator('.checks-list')).toContainText('赤いランプが点灯');
  await expect(page.getByRole('button', { name: '取り消す' })).toHaveCount(0);
  await expect(page.locator('.checks-table')).toBeVisible();
  await shot(page, 'v810-checks-table');
  // 抜けた回を後から付けると「後」の印が残る。月をまたぐ日は、前の月の表に出る。
  if (day(-1).slice(0, 7) !== day(0).slice(0, 7)) await page.getByRole('button', { name: '前へ' }).click();
  await expect(page.locator('.checks-table .is-missed').first()).toHaveText('抜け');
  await page.locator('.checks-table thead button').nth(-(day(-1).slice(0, 7) === day(0).slice(0, 7) ? 2 : 1)).click();
  await page.getByRole('button', { name: '問題なし' }).first().click();
  await expect(page.locator('.checks-table small', { hasText: '後' })).toHaveCount(1);
  await clerk.context().close();
});
