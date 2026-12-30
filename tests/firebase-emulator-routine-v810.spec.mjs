import { test, expect } from '@playwright/test';
import { createAccount, deleteDb, login, putDb, readDb, resetBoard, serveFirebaseSdk, sharedPath, uidOf } from './helpers/board-login.mjs';

// 予約、当番表、会議の記録、台帳、受付の案内、自動のきまり、使う機能を、本番と同じ保存規則と合成アカウントで確認する。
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
  for (const path of ['siteNotice', 'intakeForms']) await deleteDb(path); await deleteDb(`roomsV2/${DEPT}`); await deleteDb(`intakeStatus/${DEPT}`);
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

const more = async (page, name) => { await page.locator('#desktopNav').getByRole('button', { name: 'その他' }).click(); await page.locator('.origin-tool-nav').getByRole('button', { name }).click(); };
const fits = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
const task = (title, extra = {}) => ({ title, status: '未着手', assignee: '課長', category: 'PC', priority: '中', description: '', createdBy: '社長', createdAt: NOW, updatedAt: NOW, revision: 1, ...extra });

test('会議室を登録して予約し、重なる予約は断る', async ({ page, browser }) => {
  await visit(page); await login(page, '社長'); await ready(page);
  await more(page, /^予約/);
  await page.getByRole('button', { name: '会議室・備品を足す' }).click();
  await page.locator('#bookingResource').fill('会議室A'); await page.getByRole('button', { name: '保存', exact: true }).click();
  await page.getByRole('button', { name: '次の日' }).click();
  await page.getByRole('button', { name: '会議室Aを予約する' }).click();
  await page.locator('#bookingTitle').fill('課内会議'); await page.locator('#bookingFrom').selectOption({ label: '10:00' }); await page.locator('#bookingTo').selectOption({ label: '11:30' });
  await page.locator('[data-bookings-form] [name="times"]').selectOption({ label: '毎週、2回' });
  await shot(page, 'v810-booking-form');
  await page.getByRole('button', { name: '予約する', exact: true }).click();
  await expect(page.locator('.booking-items')).toContainText('10:00〜11:30');
  await shot(page, 'v810-booking');
  const id = Object.keys(await readDb(`roomsV2/${ROOM}/bookings/resources`))[0];
  expect(Object.keys(await readDb(`roomsV2/${ROOM}/bookings/slots/${id}`))).toEqual([day(1), day(8)]);

  // 部署から開いても、同じ空きを見る。
  const staff = await open(browser, '課員', `/?room=${DEPT}`, { width: 390, height: 844 });
  await staff.locator('#sideToggle').click(); await side(staff, '予約').click();
  await staff.getByRole('button', { name: '次の日' }).click();
  await expect(staff.locator('.booking-items')).toContainText('課内会議');
  await expect(staff.getByRole('button', { name: '10:00からの予約を取り消す' })).toHaveCount(0);
  await staff.getByRole('button', { name: '会議室Aを予約する' }).click();
  await staff.locator('#bookingTitle').fill('打ち合わせ'); await staff.locator('#bookingFrom').selectOption({ label: '11:00' }); await staff.locator('#bookingTo').selectOption({ label: '12:00' });
  await staff.getByRole('button', { name: '予約する', exact: true }).click();
  await expect(staff.getByRole('alert')).toContainText('ほかの予約と重なっています');
  await staff.locator('#bookingFrom').selectOption({ label: '11:30' });
  await staff.getByRole('button', { name: '予約する', exact: true }).click();
  await expect(staff.locator('.booking-items')).toContainText('打ち合わせ');
  expect(await fits(staff)).toBe(true); await shot(staff, 'v810-booking-390');
  await page.getByRole('button', { name: '10:00からの予約を取り消す' }).click();
  await expect(page.locator('.booking-items')).not.toContainText('課内会議');
});

test('当番を順番で割り当て、頼まれた人が引き受けると入れ替わる', async ({ page, browser }) => {
  await visit(page); await login(page, '社長'); await ready(page);
  await more(page, /^当番表/);
  await page.getByRole('button', { name: '当番表を作る' }).click();
  await page.locator('#dutyTitle').fill('電話当番'); await page.locator('[data-duty-form] [name="cycle"]').selectOption({ label: '毎日' });
  for (const name of ['社長', '課長']) await page.locator('#dutyPerson').selectOption({ label: name });
  await shot(page, 'v810-duty-form');
  await page.getByRole('button', { name: '作る', exact: true }).click();
  await page.getByRole('button', { name: /順番で埋める/ }).click();
  await expect(page.getByRole('button', { name: '空いている0回を順番で埋める' })).toBeDisabled();
  await shot(page, 'v810-duty');
  const id = Object.keys(await readDb(`roomsV2/${ROOM}/duties/sheets`))[0], turns = () => readDb(`roomsV2/${ROOM}/duties/turns/${id}`);
  await putDb(`roomsV2/${ROOM}/duties/turns/${id}/${day(0)}`, { uid: uidOf('社長'), name: '社長' });
  await page.locator('tr.is-now').getByRole('button', { name: /交代を頼む/ }).click();
  await page.locator('#dutySwap').selectOption({ label: '課長' }); await page.getByRole('button', { name: '頼む', exact: true }).click();
  await expect(page.locator('tr.is-now')).toContainText('課長さんへ交代を依頼中');
  const boss = await open(browser, '課長', undefined, { width: 390, height: 844 });
  await expect(boss.locator('.duty-now')).toContainText('社長さんから交代の依頼');
  await shot(boss, 'v810-duty-390'); expect(await fits(boss)).toBe(true);
  await boss.getByRole('button', { name: '引き受ける' }).click();
  await expect(boss.locator('.duty-now')).toContainText('課長（あなた）');
  expect((await turns())[day(0)].uid).toBe(uidOf('課長'));
});

test('会議の宿題をタスクにし、終わっていない分は次の会議に出る', async ({ page }) => {
  await visit(page); await login(page, '社長'); await ready(page);
  await more(page, /^会議の記録/);
  await page.getByRole('button', { name: '記録を書く' }).click();
  await page.locator('#meetingTitle').fill('月次の定例'); await page.locator('[name="decisions"]').fill('4月から新しい手順にする');
  await page.locator('[data-homework] [name="text"]').fill('見積もりを取る'); await page.locator('[data-homework] [name="who"]').selectOption('課長');
  await page.getByRole('button', { name: '宿題を足す' }).click();
  await page.locator('[data-homework]').nth(1).locator('[name="text"]').fill('資料を直す');
  await shot(page, 'v810-meeting-form');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await page.getByRole('button', { name: '「見積もりを取る」をタスクにする' }).click();
  await expect(page.getByRole('button', { name: '「見積もりを取る」のタスクを開く' })).toBeVisible();
  await shot(page, 'v810-meeting');
  const made = Object.values(await readDb(`${sharedPath(ROOM)}/tasks`)).find(item => item.title === '見積もりを取る');
  expect(made).toMatchObject({ assignee: '課長' }); expect(made.description).toContain('月次の定例');
  // 昨日の会議にすると、今日の会議で、残りの宿題が見える。
  const id = Object.keys(await readDb(`roomsV2/${ROOM}/meetings`))[0]; await putDb(`roomsV2/${ROOM}/meetings/${id}/day`, day(-1));
  await page.getByRole('button', { name: '次の会議を書く' }).click();
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await expect(page.getByRole('heading', { name: /前の会議.*終わっていない宿題/ })).toBeVisible();
  await expect(page.getByText('資料を直す')).toBeVisible();
});

test('台帳で貸し出しと契約の期限を管理する', async ({ page }) => {
  await visit(page); await login(page, '社長'); await ready(page);
  await more(page, /^台帳/);
  await page.getByRole('button', { name: '機器・備品を足す' }).click();
  await page.locator('#ledgerTitle').fill('ノートパソコン'); await page.locator('[name="number"]').fill('PC-012');
  await shot(page, 'v810-ledger-form');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await page.getByRole('button', { name: '貸し出す', exact: true }).click();
  await page.locator('#ledgerHolder').fill('総務課 佐藤'); await page.getByRole('button', { name: '貸し出す', exact: true }).click();
  await expect(page.locator('.ledger-facts')).toContainText('総務課 佐藤');
  await page.getByRole('button', { name: /^契約/ }).click();
  await page.getByRole('button', { name: '契約を足す' }).click();
  await page.locator('#ledgerTitle').fill('保守契約'); await page.locator('[name="end"]').fill(day(40)); await page.locator('[name="notice"]').fill('30');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await expect(side(page, /^台帳.*1/)).toBeVisible();
  await page.getByRole('button', { name: '閉じる', exact: true }).click();
  await expect(page.locator('.ledger-list .routine-near')).toContainText('申し出の期限');
  await shot(page, 'v810-ledger');
  await page.locator('#ledgerSearch').fill('ない名前'); await expect(page.locator('.ledger-list')).toContainText('当てはまるものはありません');
  await page.locator('#ledgerSearch').fill('');
  await page.getByRole('button', { name: '保守契約を開く' }).click(); await page.getByRole('button', { name: '更新の検討をタスクにする' }).click();
  await expect(page.locator('#editForm [name="title"]')).toHaveValue('保守契約の更新を検討する');
});

test('返事の目安とよくある質問が、受付フォームに出る', async ({ page, browser }) => {
  await visit(page); await login(page, '社長'); await ready(page);
  await page.locator('#sideProjects [data-action="intake-open"]').click();
  await page.locator('#intakeTitle').fill('合成の受付'); await page.locator('#intakeKinds').fill('PC\n至急'); await page.getByRole('button', { name: '受付フォームを作る' }).click();
  const link = await page.locator('#intakeLink').inputValue();
  await page.locator('[data-action="intake-guide"]').click();
  await page.locator('[data-intake-guide] [name="days"]').selectOption('2'); await page.locator('[data-intake-guide] [name="days:1"]').selectOption('0');
  await page.getByRole('button', { name: '質問を足す' }).click();
  await page.locator('[name="q:0"]').fill('印刷できないときは'); await page.locator('[name="a:0"]').fill('電源を入れ直してください。');
  await shot(page, 'v810-guide-form');
  await page.locator('[data-intake-guide]').getByRole('button', { name: '保存', exact: true }).click();
  await expect(page.getByText('返事の目安：2営業日以内')).toBeVisible();
  const guest = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await visit(guest, `${link}&t=${encodeURIComponent('PC-012 ノートパソコン')}`);
  await expect(guest.getByText('返事の目安：2営業日以内')).toBeVisible();
  await expect(guest.locator('[name="title"]')).toHaveValue('PC-012 ノートパソコン');
  await guest.locator('[name="kind"]').selectOption('至急'); await expect(guest.getByText('返事の目安：その日のうち')).toBeVisible();
  await guest.getByText('印刷できないときは').click(); await expect(guest.getByText('電源を入れ直してください。')).toBeVisible();
  await shot(guest, 'v810-request-390'); expect(await fits(guest)).toBe(true);
});

test('きまりの状態になると知らせ、使わない機能は全員の画面から消える', async ({ page, browser }) => {
  await putDb(`${sharedPath(ROOM)}/tasks/task-a`, task('合成の作業', { id: 'task-a', assignee: '社員' }));
  await visit(page); await login(page, '社長'); await ready(page);
  await more(page, /^管理/);
  await page.getByRole('button', { name: 'きまりを足す' }).click();
  await page.locator('[data-auto-form] [name="value"]').selectOption('対応中'); await page.locator('[data-auto-form]').getByLabel('課長').check();
  await shot(page, 'v810-rule-form');
  await page.locator('[data-auto-form]').getByRole('button', { name: '保存', exact: true }).click();
  await expect(page.locator('.auto-list')).toContainText('タスクが「対応中」になったら、課長さんに知らせる');
  const staff = await open(browser, '社員');
  await expect(side(staff, '掲示板')).toBeVisible();
  await page.locator('[data-feature="bulletin"]').uncheck();
  await expect(side(staff, '掲示板')).toHaveCount(0);
  expect(Object.values(await readDb(`roomsV2/${ROOM}/audit`)).map(({ action, detail }) => `${action} ${detail}`)).toContain('member.feature 掲示板を使わない');
  await shot(page, 'v810-features');
  await page.evaluate(() => { const snapshot = window.WorkBoardPaletteBridge.readSnapshot(); return window.WorkBoardPaletteBridge.dispatch({ type: 'task.status', id: 'task-a', status: '対応中', revision: 1, ownerRoom: snapshot.roomId, ownerUser: snapshot.currentUser }); });
  await expect.poll(async () => Object.values(await readDb(`roomsV2/${ROOM}/personal/${uidOf('課長')}/inbox`) || {}).filter(item => item.type === 'rule').length).toBe(1);
});
