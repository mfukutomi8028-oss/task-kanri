import { test, expect } from '@playwright/test';
import { createAccount, database, deleteDb, login, putDb, readDb, resetBoard, serveFirebaseSdk, sharedPath, uidOf, PASSWORD } from './helpers/board-login.mjs';

// お試し期間、上限を増やす申し込み、問い合わせ、共用パソコンの自動ログアウトを、本番と同じ保存規則と合成アカウントで確認する。
const PROJECT = 'demo-task-kanri', ROOM = 'test-company-v802', NOW = Date.UTC(2027, 0, 5), DAY = 86400000;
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
const ready = page => page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true && window.WorkBoardPaletteBridge?.readSnapshot().connectionMode === 'remote-online' && document.documentElement.dataset.modernOriginReady === 'true' && ['ready', 'error'].includes(window.WorkBoardCompany?.state()), null, { timeout: 30_000 });
const shot = async (page, name) => { if (process.env.SHOT) { await page.waitForTimeout(250); await page.screenshot({ path: `${process.env.SHOT}/${name}.png` }); } };
const open = async (browser, name, url, size) => { const page = await (await browser.newContext(size ? { viewport: size } : {})).newPage(); await visit(page, url); if (name) await login(page, name); return page; };
const task = (title, extra = {}) => ({ title, status: '未着手', assignee: '社員', category: 'PC', priority: '中', description: '', createdBy: '社長', createdAt: NOW, updatedAt: NOW, updatedBy: '社長', revision: 1, ...extra });

test.beforeEach(async () => {
  for (const name of ['運営', '社長', '社員', '課員']) { await deleteDb(`userBoards/${uidOf(name)}`); await createAccount(PROJECT, name); }
  for (const id of Object.keys(await readDb('companies') || {})) await deleteDb(`companies/${id}`);
  await deleteDb('siteNotice'); await deleteDb('siteInquiries');
  await resetBoard(ROOM, { 社長: 'admin', 社員: 'editor', 課員: 'viewer' });
  await database(PROJECT, 'siteAdmins', 'PUT', { [uidOf('運営')]: true });
  await putDb(sharedPath(ROOM), { meta: { roomName: '合成株式会社', users: ['社長', '社員', '課員'], categories: ['PC', '人事'] },
    projects: { 'project-move': { name: '総務の計画', color: 'teal', createdAt: NOW, revision: 1 } }, tasks: { t1: task('移す作業', { projectId: 'project-move', category: '人事' }), t2: task('全社の作業', { dueDate: '2026-12-01' }) }, numbering: { next: 3, ids: { t1: 1, t2: 2 } } });
});
// すでに登録済みの企業として用意する。
async function company(change = {}) {
  const names = ['社長', '社員', '課員'];
  await putDb(`companies/${ROOM}`, { createdAt: NOW, plan: { name: '合成株式会社', seats: 4, departments: 2, ...change } });
  await putDb(`roomsV2/${ROOM}/access/seats`, Object.fromEntries(names.map((name, at) => [`s${at + 1}`, uidOf(name)])));
  for (const [at, name] of names.entries()) await putDb(`roomsV2/${ROOM}/access/members/${uidOf(name)}/seat`, at + 1);
}


test('お試し期間が終わると読むことだけでき、正式な契約に変えると続きから使える', async ({ page, browser }) => {
  await company();
  await visit(page, '/admin.html'); await login(page, '運営');
  await page.getByRole('button', { name: '合成株式会社' }).click();
  const form = page.locator('[data-form="plan"]');
  await form.getByRole('checkbox', { name: /お試しとして/ }).check();
  await form.getByRole('button', { name: '保存' }).click();
  await expect(form.locator('.error')).toContainText('終了日を入力');
  await form.getByLabel('契約の終了日').fill(new Date(Date.now() + 5 * DAY).toISOString().slice(0, 10));
  await form.getByRole('button', { name: '保存' }).click();
  await expect(page.locator('.tag').first()).toContainText('お試し中');
  await shot(page, 'v802-admin-trial');

  const boss = await open(browser, '社長'); await ready(boss);
  await expect(boss.locator('.company-notice')).toContainText('お試し期間は、あと');
  const staff = await open(browser, '社員', undefined, { width: 390, height: 844 }); await ready(staff);
  await expect(staff.locator('.company-notice')).toHaveCount(0);
  // 終わりの時刻を過ぎると、開いている画面も読むだけに変わる。
  await putDb(`companies/${ROOM}/trialEnd`, Date.now() - 1000);
  await expect(staff.locator('.company-notice.is-closed')).toContainText('読むことだけできます', { timeout: 20_000 });
  await ready(staff);
  expect(await staff.evaluate(() => { const { canEdit, canAdd, readOnly } = window.WorkBoardSession.current(); return { canEdit, canAdd, readOnly }; })).toEqual({ canEdit: false, canAdd: false, readOnly: true });
  await expect(staff.locator('#workspace')).toContainText('全社の作業');
  await expect(staff.locator('#modernOriginRoot')).toHaveAttribute('data-rights', 'view');
  await shot(staff, 'v802-readonly-390');
  await page.reload();
  await expect(page.locator('table.list')).toContainText('お試し終了（読むだけ）', { timeout: 20_000 });
  await page.getByRole('button', { name: '合成株式会社' }).click();
  await form.getByRole('checkbox', { name: /お試しとして/ }).uncheck();
  await form.getByRole('button', { name: '保存' }).click();
  await expect(staff.locator('.company-notice.is-closed')).toHaveCount(0, { timeout: 20_000 });
  await ready(staff);
  expect(await staff.evaluate(() => window.WorkBoardSession.current().canEdit)).toBe(true);
  for (const other of [boss, staff]) await other.context().close();
});

test('企業の管理者が上限を増やす申し込みを送り、運営が承認すると上限が変わる', async ({ page, browser }) => {
  await company({ seats: 3 });
  const boss = await open(browser, '社長'); await ready(boss);
  await boss.evaluate(() => window.WorkBoardAccount.open());
  const dialog = boss.locator('#accountDialog');
  await dialog.getByText('上限を増やす申し込み', { exact: true }).click();
  await dialog.getByRole('button', { name: '申し込む' }).click();
  await expect(dialog.locator('.account-status')).toContainText('いまの上限と同じです');
  await dialog.getByLabel('人数の上限（いま3人）').fill('8');
  await dialog.getByLabel('理由（任意）').fill('4月に5人入るため');
  await shot(boss, 'v802-request');
  await dialog.getByRole('button', { name: '申し込む' }).click();
  await expect(dialog).toContainText('返事を待っています（8人・2部署）');

  await visit(page, '/admin.html'); await login(page, '運営');
  await expect(page.locator('table.list')).toContainText('増枠の申し込み');
  await page.getByRole('button', { name: '合成株式会社' }).click();
  await expect(page.locator('.page')).toContainText('4月に5人入るため');
  await shot(page, 'v802-admin-request');
  await page.getByRole('button', { name: '承認して上限を変える' }).click();
  await expect(page.locator('.facts').last()).toContainText('上限8人');
  expect((await readDb(`companies/${ROOM}`)).request).toBeUndefined();
  await boss.reload(); await ready(boss);
  await boss.evaluate(() => window.WorkBoardAccount.open());
  await expect(dialog).toContainText('8人のうち3人');
  await expect(dialog).toContainText('前回の申し込み：承認されました');
  await boss.context().close();
});

test('使う人が問い合わせを送り、運営の返信を本人だけが読める', async ({ page, browser }) => {
  await company();
  const clerk = await open(browser, '課員', undefined, { width: 390, height: 844 }); await ready(clerk);
  await clerk.evaluate(() => window.WorkBoardAccount.open());
  await clerk.locator('#accountDialog').getByRole('button', { name: '問い合わせ' }).click();
  const dialog = clerk.locator('#inquiryDialog');
  await expect(dialog).toContainText('画面の名前「今日」');
  await dialog.getByRole('button', { name: '送る' }).click();
  await expect(dialog.getByRole('status')).toHaveText('内容を入力してください。');
  await dialog.getByLabel('内容').fill('印刷すると右端が切れます。');
  await shot(clerk, 'v802-inquiry-390');
  await dialog.getByRole('button', { name: '送る' }).click();
  await expect(dialog).toContainText('（確認中）');

  await visit(page, '/admin.html'); await login(page, '運営');
  await page.getByRole('button', { name: '問い合わせ 1' }).click();
  await expect(page.locator('.page')).toContainText('困っている：合成株式会社 課員さん');
  await page.getByLabel('返信').fill('用紙の向きを横にしてお試しください。');
  await shot(page, 'v802-admin-inquiry');
  await page.getByRole('button', { name: '返信して対応済みにする' }).click();
  await expect(page.locator('.page')).toContainText('未対応の問い合わせはありません');
  await page.getByRole('button', { name: '対応済み 1' }).click();
  await expect(page.locator('.page')).toContainText('印刷すると右端が切れます。');

  await clerk.reload(); await ready(clerk);
  await expect(clerk.locator('.company-notice')).toContainText('返信が届いています');
  await clerk.evaluate(() => window.WorkBoardInquiry.open());
  await expect(dialog).toContainText('用紙の向きを横にしてお試しください。');
  await shot(clerk, 'v802-inquiry-reply-390');
  const staff = await open(browser, '社員'); await ready(staff);
  await staff.evaluate(() => window.WorkBoardInquiry.open());
  await expect(staff.locator('#inquiryDialog')).toBeVisible();
  await expect(staff.getByRole('heading', { name: 'これまでの問い合わせ' })).toBeHidden();
  for (const other of [clerk, staff]) await other.context().close();
});

test('共用のパソコンでは、操作がないと知らせてからログアウトし、書きかけは本人にだけ戻る', async ({ page }) => {
  await visit(page, `/?room=${ROOM}`); await login(page, '社員'); await ready(page);
  await page.evaluate(() => window.WorkBoardAccount.open());
  await page.getByText('共用のパソコンの設定').click();
  await page.getByLabel('自動ログアウトまでの時間').selectOption('5');
  await expect(page.locator('#accountDialog')).toContainText('5分操作がないと');
  await shot(page, 'v802-idle-setting');
  await page.getByLabel('アカウントを閉じる').click();
  await page.evaluate(() => {
    const now = window.WorkBoardPaletteBridge.readSnapshot();
    localStorage.setItem(`work-board-draft:${encodeURIComponent(now.roomId)}:${encodeURIComponent(now.currentUser)}:tasks:new`, JSON.stringify({ at: Date.now(), title: '書きかけ' }));
  });
  const idle = ms => page.evaluate(value => localStorage.setItem('work-board-last-active', String(Date.now() - value)), ms);
  await idle(4.5 * 60000);
  await expect(page.locator('#idleDialog')).toContainText('まもなくログアウトします');
  await shot(page, 'v802-idle-warning');
  await page.getByRole('button', { name: '続けて使う' }).click();
  await expect(page.locator('#idleDialog')).toHaveCount(0);
  await idle(6 * 60000);
  await expect(page.getByRole('heading', { name: 'ログイン' })).toBeVisible({ timeout: 20_000 });
  const drafts = () => page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('work-board-draft:')).length);
  expect(await drafts()).toBe(1);
  // 別の人が使っても、前の人の書きかけは出ないが、消えもしない。
  await login(page, '課員'); await ready(page);
  expect(await drafts()).toBe(1);
  // 画面を閉じている間に時間が過ぎていれば、開いたときにログアウトする。
  await page.goto('about:blank'); await page.goto('/request.html'); await idle(6 * 60000);
  await page.goto(`/?room=${ROOM}`);
  await expect(page.locator('#boardSession')).toContainText('しばらく操作がなかったため', { timeout: 20_000 });
});
