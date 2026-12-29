import { test, expect } from '@playwright/test';
import { createAccount, deleteDb, login, putDb, readDb, resetBoard, serveFirebaseSdk, sharedPath, uidOf } from './helpers/board-login.mjs';

// 名簿、不在と代理、部署の階層・ひな形・期限・異動の予約を、本番と同じ保存規則と合成アカウントで確認する。
const PROJECT = 'demo-task-kanri', ROOM = 'test-company-v808', DEPT = `d-${'v808'.padEnd(24, 'a')}`, NOW = Date.UTC(2027, 0, 5);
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
  await putDb(`companies/${ROOM}`, { createdAt: NOW, plan: { name: '合成株式会社', seats: 5, departments: 4 } });
  for (const [at, name] of NAMES.entries()) { await putDb(`roomsV2/${ROOM}/access/seats/s${at + 1}`, uidOf(name)); await putDb(`roomsV2/${ROOM}/access/members/${uidOf(name)}/seat`, at + 1); }
  await putDb(`roomsV2/${ROOM}/access/departments/${DEPT}`, { name: 'システム課', slot: 1, createdAt: NOW });
  await putDb(`roomsV2/${ROOM}/access/departmentSlots/s1`, DEPT);
  await putDb(`roomsV2/${DEPT}/access/origin`, { from: ROOM, by: uidOf('社長'), company: ROOM });
  await putDb(`${sharedPath(DEPT)}/meta`, { roomName: 'システム課', users: ['社長', '課長', '課員'], categories: ['PC'] });
  for (const [name, role] of [['社長', 'admin'], ['課長', 'admin'], ['課員', 'contributor']]) { await putDb(`roomsV2/${DEPT}/access/members/${uidOf(name)}`, { role, name }); await putDb(`userBoards/${uidOf(name)}/${DEPT}`, true); }
});

test('名簿を直して探し、不在を入れると、担当を選ぶときに知らせる', async ({ page, browser }) => {
  await visit(page); await login(page, '社長'); await ready(page);
  await side(page, '名簿').click();
  await page.getByRole('button', { name: '課長の名簿を直す' }).click();
  await page.locator('#staffTitle').fill('主任');
  await page.locator('[name="phone"]').fill('210');
  await page.locator('[name="work"]').fill('ネットワーク');
  await page.locator('[name="note"]').fill('4月に異動の予定');
  await shot(page, 'v808-people-edit');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await expect(page.locator('#staffRows')).toContainText('内線 210');
  await page.getByRole('button', { name: '課長の不在を入れる' }).click();
  await page.locator('[data-staff-form] [name="from"]').fill(day(0)); await page.locator('[data-staff-form] [name="to"]').fill(day(2));
  await page.locator('#staffDeputy').selectOption({ label: '課員' });
  await shot(page, 'v808-absence');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await expect(page.locator('#staffRows')).toContainText('代理：課員');
  await page.locator('#staffSearch').fill('ねっとわーく');
  await expect(page.locator('#staffRows > li')).toHaveCount(1);
  await page.locator('#staffSearch').fill('');
  await shot(page, 'v808-people');

  const staff = await open(browser, '社員', undefined, { width: 390, height: 844 });
  await staff.locator('#sideToggle').click(); await side(staff, '名簿').click();
  await expect(staff.locator('#staffRows')).toContainText('主任');
  await expect(staff.locator('#staffRows')).not.toContainText('異動の予定');
  await expect(staff.getByRole('button', { name: '課長の名簿を直す' })).toHaveCount(0);
  await expect(staff.getByRole('button', { name: '社員の名簿を直す' })).toBeVisible();
  expect(await staff.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await shot(staff, 'v808-people-390');

  await page.locator('#createBtn').click(); await page.locator('#createMenu [data-kind="tasks"]').click();
  await expect(page.locator('.people-list')).toContainText('不在');
  await page.locator('#editForm [name="assignee"]').selectOption('課長');
  await expect(page.locator('#editForm .people-away')).toContainText('課長さんは');
  await expect(page.locator('#editForm .people-away')).toContainText('代理：課員');
  await shot(page, 'v808-assignee');
});

test('不在の間は、代理の人が申請を確認し、だれが代わったかが残る', async ({ page, browser }) => {
  const base = `roomsV2/${ROOM}`, at = Date.now() - 60000, person = name => ({ uid: uidOf(name), name });
  await putDb(`${base}/approvalForms/form-purchase-1`, { title: '購入の申請', fields: '[]', steps: { 1: person('課長') }, by: '社長', uid: uidOf('社長'), at, updatedAt: at });
  await putDb(`${base}/approvals/items/paper-purchase-1`, { form: 'form-purchase-1', place: ROOM, title: 'モニターの購入', content: '[]', by: '社員', uid: uidOf('社員'), at, sentAt: at, round: 1, status: 'step1', steps: { 1: person('課長') } });
  for (const name of ['社員', '課長']) await putDb(`${base}/approvals/index/${uidOf(name)}/paper-purchase-1`, at);
  await visit(page); await login(page, '課員'); await ready(page);
  await expect(page.locator('#sideProjects').getByRole('button', { name: /^申請・依頼.*1/ })).toHaveCount(0);
  await putDb(`${base}/absences/${uidOf('課長')}`, { name: '課長', from: at, to: Date.now() + 86400000, deputy: uidOf('課員'), deputyName: '課員' });
  // 代理になると、確認を待っている申請がその場で知らされる。
  await page.locator('#workBoardReminderCenter article').getByRole('button', { name: /開く/ }).click();
  await expect(page.locator('.office-item')).toContainText('モニターの購入');
  await page.getByRole('button', { name: '承認', exact: true }).click();
  await shot(page, 'v808-deputy');
  await page.getByRole('button', { name: '承認する' }).click();
  await expect.poll(() => readDb(`${base}/approvals/items/paper-purchase-1/status`)).toBe('done');
  expect(await readDb(`${base}/approvals/items/paper-purchase-1/decisions/1-1`)).toMatchObject({ by: '課員', for: '課長', result: 'ok' });
  const staff = await open(browser, '社員');
  await side(staff, /^申請・依頼/).click();
  await expect(staff.locator('.apply-route')).toContainText('承認（代理：課員）');
});

test('部署をひな形から作って上下に並べ、期限と異動の予約を決める', async ({ page, browser }) => {
  await putDb(`roomsV2/${DEPT}/checks/sheets/sheet-morning-1`, { title: '朝の点検', cycle: 'day', items: '[{"id":"a","text":"鍵"},{"id":"b","text":"古い","ended":"2026-01-01"}]', start: '2026-01-01', by: '課長', uid: uidOf('課長'), at: NOW, updatedAt: NOW });
  await putDb(`${sharedPath(DEPT)}/meta/categories`, ['PC', '複合機']);
  await visit(page); await login(page, '社長'); await ready(page);
  await side(page, '部署と権限').click();
  await page.locator('#deptName').fill('総務課');
  await page.locator('#deptSource').selectOption({ label: 'システム課' });
  await page.locator('#deptCopies').check();
  await page.getByRole('button', { name: '部署を作る' }).click();
  await expect(page.locator('.dept-table')).toContainText('総務課');
  const made = Object.entries(await readDb(`roomsV2/${ROOM}/access/departments`)).find(([, item]) => item.name === '総務課')[0];
  expect(await readDb(`${sharedPath(made)}/meta/categories`)).toEqual(['PC', '複合機']);
  expect(JSON.parse(Object.values(await readDb(`roomsV2/${made}/checks/sheets`))[0].items)).toEqual([{ id: 'a', text: '鍵' }]);
  await page.locator(`#parent-${DEPT}`).selectOption({ label: '総務課の下' });
  await expect.poll(() => readDb(`roomsV2/${ROOM}/access/departments/${DEPT}/parent`)).toBe(made);
  await expect(page.locator('.dept-table thead th').nth(1)).toHaveText('総務課');

  await page.getByRole('button', { name: '課員のシステム課での権限の期限' }).click();
  await page.locator('.dept-until [name="until"]').fill(day(3));
  await shot(page, 'v808-departments');
  await page.locator('.dept-until').getByRole('button', { name: '保存' }).click();
  await expect.poll(async () => (await readDb(`roomsV2/${DEPT}/access/members/${uidOf('課員')}`)).until).toBeGreaterThan(Date.now() + 2 * 86400000);

  await page.getByRole('button', { name: '異動を予約する' }).click();
  await page.locator('#moveUid').selectOption({ label: '課員' });
  await page.locator('[data-dept-form="move"] [name="date"]').fill(day(5));
  await page.locator(`[name="role:${DEPT}"]`).selectOption('none');
  await page.locator(`[name="role:${made}"]`).selectOption('editor');
  await shot(page, 'v808-move');
  await page.getByRole('button', { name: '予約する', exact: true }).click();
  await expect(page.locator('.dept-list', { hasText: '課員' })).toContainText('総務課：編集者');
  expect(Object.values(await readDb(`roomsV2/${ROOM}/access/moves`))[0]).toMatchObject({ name: '課員', date: day(5), roles: { [DEPT]: 'none', [made]: 'editor' } });
  await shot(page, 'v808-side');

  await putDb(`roomsV2/${DEPT}/access/members/${uidOf('課員')}/until`, Date.now() - 1000);
  const clerk = await open(browser, '課員');
  await expect(side(clerk, 'システム課')).toHaveCount(0);
  await clerk.goto(`/?room=${DEPT}`, { waitUntil: 'domcontentloaded' });
  await clerk.waitForTimeout(2500);
  await shot(clerk, 'v808-expired');
  await expect(clerk.locator('body')).not.toContainText('読み込んでいます');
});

test('全社の限定プロジェクトでは、部署の人をまとめて選べる', async ({ page }) => {
  await visit(page); await login(page, '社長'); await ready(page);
  await page.locator('[data-action="project-new"]').click();
  await page.getByRole('radio', { name: /選んだ人だけ/ }).check();
  await page.getByRole('button', { name: 'システム課の人を選ぶ' }).click();
  await expect(page.locator('.privacy-people').getByLabel('課長')).toBeChecked();
  await expect(page.locator('.privacy-people').getByLabel('課員')).toBeChecked();
  await expect(page.locator('.privacy-people').getByLabel('社員')).not.toBeChecked();
  await shot(page, 'v808-private');
});
