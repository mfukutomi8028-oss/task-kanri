import { test, expect } from '@playwright/test';
import { createAccount, database, deleteDb, login, putDb, readDb, resetBoard, serveFirebaseSdk, sharedPath, uidOf, PASSWORD } from './helpers/board-login.mjs';

// 1つの企業＝1つのルーム。管理者ボードと、部署ごとに見える範囲を、本番と同じ保存規則と合成アカウントで確認する。
const PROJECT = 'demo-task-kanri', ROOM = 'test-company-v800', NOW = Date.UTC(2027, 0, 5), DAY = 86400000;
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
const role = async (room, name) => (await readDb(`roomsV2/${room}/access/members/${uidOf(name)}`))?.role;
const task = (title, extra = {}) => ({ title, status: '未着手', assignee: '社員', category: 'PC', priority: '中', description: '', createdBy: '社長', createdAt: NOW, updatedAt: NOW, updatedBy: '社長', revision: 1, ...extra });

test.beforeEach(async () => {
  for (const name of ['運営', '社長', '社員', '課員']) { await deleteDb(`userBoards/${uidOf(name)}`); await createAccount(PROJECT, name); }
  for (const id of Object.keys(await readDb('companies') || {})) await deleteDb(`companies/${id}`);
  await deleteDb('siteNotice');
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

test('運営が企業を作り、最初の管理者が登録して、部署つきで人を招待する', async ({ page, browser }) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await visit(page, '/admin.html'); await login(page, '運営');
  await expect(page.getByRole('heading', { name: '企業', exact: true })).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: '企業を作る' }).click();
  const form = page.locator('[data-form="create"]');
  await form.getByLabel('企業の名前').fill('株式会社サンプル');
  await form.getByLabel('人数の上限').fill('2');
  await form.getByLabel('部署数の上限').fill('1');
  await form.getByLabel('最初の管理者の名前').fill('代表');
  await shot(page, 'admin-new');
  await form.getByRole('button', { name: '作成して招待リンクを作る' }).click();
  await expect(page.getByRole('heading', { name: '「株式会社サンプル」を作りました' })).toBeVisible();
  const link = await page.getByLabel('招待リンク').inputValue();
  expect(link).toMatch(/^http:\/\/127\.0\.0\.1:4173\/\?room=b-[a-z0-9]{24}#invite=[A-Za-z0-9]{32}$/);
  const room = new URL(link).searchParams.get('room');
  await shot(page, 'admin-made');

  const boss = await open(browser, '', link);
  await expect(boss.locator('#boardSession')).toContainText('代表');
  await boss.locator('#boardSessionEmail').fill(`boss-${Date.now()}@example.com`);
  await boss.locator('#boardSessionPassword').fill(PASSWORD);
  await boss.getByRole('button', { name: '登録して参加する' }).click();
  await ready(boss);
  await expect(boss.locator('#sideProjects')).toContainText('全社');
  await boss.locator('.side-places [data-action="dept-manage"]').click();
  await boss.getByLabel('新しい部署の名前').fill('総務課');
  await boss.getByRole('button', { name: '部署を作る' }).click();
  await expect(boss.locator('.dept-list')).toContainText('総務課');
  await boss.getByLabel('新しい部署の名前').fill('経理課');
  await boss.getByRole('button', { name: '部署を作る' }).click();
  await expect(boss.locator('.dept-stack').getByRole('alert')).toContainText('部署数の上限（1）に達しています');

  await boss.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await boss.evaluate(() => window.WorkBoardAccount.openPeople());
  const dialog = boss.locator('#peopleDialog');
  await expect(dialog).not.toContainText('別の組織');
  await expect(dialog).toContainText('2人のうち1人');
  await dialog.getByLabel('招待する人の名前').fill('一般');
  await dialog.getByRole('checkbox', { name: '総務課' }).check();
  await dialog.getByRole('button', { name: '招待リンクを作る' }).click();
  await expect(dialog.getByRole('status')).toHaveText('リンクをコピーしました。');
  await expect(dialog).toContainText('2人のうち2人（招待中の1人を含む）');
  await shot(boss, 'account-invite');
  const second = await boss.evaluate(() => navigator.clipboard.readText());
  await dialog.getByLabel('招待する人の名前').fill('余分');
  await dialog.getByRole('button', { name: '招待リンクを作る' }).click();
  await expect(dialog.getByRole('status')).toContainText('人数の上限（2人）に達しています');

  const member = await open(browser, '', second);
  await member.locator('#boardSessionEmail').fill(`member-${Date.now()}@example.com`);
  await member.locator('#boardSessionPassword').fill(PASSWORD);
  await member.getByRole('button', { name: '登録して参加する' }).click();
  await ready(member);
  await expect(member.locator('#sideProjects .side-places')).toContainText('総務課');
  await expect(member.locator('.side-places [data-action="dept-manage"]')).toHaveCount(0);
  const saved = await readDb(`roomsV2/${room}/access`);
  expect(Object.values(saved.members).map(item => [item.name, item.seat]).sort()).toEqual([['一般', 2], ['代表', 1]].sort());

  await page.getByRole('button', { name: '企業の一覧へ' }).click();
  await expect(page.locator('table.list')).toContainText('株式会社サンプル');
  // 上限を使っている人数より少なくはできない。
  await page.reload();
  await page.getByRole('button', { name: '株式会社サンプル' }).click();
  await expect(page.locator('.facts')).toContainText('2人（上限2人）');
  await page.locator('[data-form="plan"]').getByLabel('人数の上限').fill('1');
  await page.locator('[data-form="plan"]').getByRole('button', { name: '保存' }).click();
  await expect(page.locator('[data-form="plan"] .error')).toContainText('いま2人が使っているため');
  await shot(page, 'admin-company');
  // 停止すると、開いている画面も開けなくなり、理由が出る。再開で戻る。
  await page.getByLabel('理由（企業の人に表示）').fill('お支払いの確認中');
  await page.getByRole('button', { name: '利用を停止する' }).click();
  await expect(page.getByRole('button', { name: '利用を再開する' })).toBeVisible();
  await expect(member.getByRole('heading', { name: 'いまは利用を停止しています' })).toBeVisible({ timeout: 20_000 });
  await expect(member.locator('#boardSession')).toContainText('お支払いの確認中');
  await shot(member, 'paused');
  await page.getByRole('button', { name: '利用を再開する' }).click();
  await expect(page.locator('.tag')).toHaveText('利用中');
  await member.getByRole('button', { name: 'もう一度確認する' }).click();
  await ready(member);
  await page.getByRole('button', { name: '操作の記録' }).click();
  await expect(page.locator('table.list')).toContainText('利用を停止');
  for (const other of [boss, member]) await other.context().close();
});

test('部署は入っている人だけに見え、表で権限を決め、企業を抜けると部署からも外れる', async ({ page, browser }) => {
  await company();
  await visit(page); await login(page, '社長'); await ready(page);
  await page.locator('.side-places [data-action="dept-manage"]').click();
  await page.getByLabel('新しい部署の名前').fill('総務課');
  await page.getByRole('button', { name: '部署を作る' }).click();
  const select = page.getByLabel('社員の総務課での権限');
  await expect(select).toHaveValue('');
  await select.selectOption('admin');
  await expect.poll(async () => { const id = Object.keys(await readDb(`roomsV2/${ROOM}/access/departments`))[0]; return role(id, '社員'); }).toBe('admin');
  const id = Object.keys(await readDb(`roomsV2/${ROOM}/access/departments`))[0];
  await expect(page.locator('#originToast')).toContainText('管理者');
  await shot(page, 'departments');
  // 全社のプロジェクトを部署へ移す。分類も足され、全社には残らない。
  await page.locator('#sideProjects [data-action="project-open"][data-id="project-move"]').last().click();
  await page.locator('[data-action="project-tab"][data-value="settings"]').click();
  await page.locator('[data-action="privacy-relocate"]').scrollIntoViewIfNeeded();
  await shot(page, 'relocate');
  await page.locator('[data-action="privacy-relocate"]').click();
  await page.waitForURL(new RegExp(`room=${id}`)); await ready(page);
  const inside = await readDb(sharedPath(id));
  expect(inside.tasks.t1).toMatchObject({ title: '移す作業', category: '人事' });
  expect(inside.meta).toMatchObject({ roomName: '総務課' });
  expect(JSON.stringify(await readDb(sharedPath(ROOM)))).not.toContain('移す作業');
  await expect(page.locator('.side-places [aria-current="true"]')).toHaveText('総務課');
  await shot(page, 'department-inside');

  // 部署の管理者は、自分の部署の人だけを決められる。
  const staff = await open(browser, '社員', `/?room=${ROOM}`); await ready(staff);
  await expect(staff.locator('.side-places [data-action="dept-open"]').filter({ hasText: '総務課' })).toBeVisible();
  await staff.locator('.side-places [data-action="dept-manage"]').click();
  await expect(staff.getByRole('button', { name: '部署を作る' })).toHaveCount(0);
  await staff.getByLabel('課員の総務課での権限', { exact: true }).selectOption('viewer');
  await expect.poll(() => role(id, '課員')).toBe('viewer');
  await staff.getByLabel('課員の総務課での権限', { exact: true }).selectOption('');
  await expect.poll(() => role(id, '課員')).toBeUndefined();
  // 付箋とToDoは、部署でも全社と同じ場所を使う。
  await staff.locator('.side-places [data-action="dept-open"]').filter({ hasText: '総務課' }).click();
  await staff.waitForURL(new RegExp(`room=${id}`)); await ready(staff);
  expect(await staff.evaluate(() => window.WorkBoardSession.current().homeId)).toBe(ROOM);
  await staff.evaluate(async () => { const now = window.WorkBoardPaletteBridge.readSnapshot(); return window.WorkBoardPaletteBridge.dispatch({ type: 'todo.save', values: { title: '部署で書いたToDo' }, ownerRoom: now.roomId, ownerUser: now.currentUser }); });

  // 入っていない人には、名前も見えず、番号を知っていても開けない。
  const clerk = await open(browser, '課員', `/?room=${ROOM}`); await ready(clerk);
  await expect(clerk.locator('#sideProjects')).not.toContainText('総務課');
  await clerk.goto(`/?room=${id}`);
  await expect(clerk.getByRole('heading', { name: 'この部署は開けません' })).toBeVisible({ timeout: 20_000 });
  await shot(clerk, 'department-closed');

  // 企業の利用を止めると、部署からも外れて、後ろの人の席が詰まる。
  await page.goto(`/?room=${ROOM}`); await ready(page);
  await page.evaluate(() => window.WorkBoardAccount.openPeople());
  await page.locator('.account-members li').filter({ has: page.locator('strong', { hasText: '社員' }) }).getByRole('button', { name: '利用を停止' }).click();
  await expect.poll(() => role(id, '社員')).toBeUndefined();
  expect(await readDb(`roomsV2/${ROOM}/access/seats`)).toEqual({ s1: uidOf('社長'), s2: uidOf('課員') });
  expect((await readDb(`roomsV2/${ROOM}/access/members/${uidOf('課員')}`)).seat).toBe(2);
  // しまうと部署の一覧から消え、戻せる。
  await page.locator('#peopleDialog [aria-label="利用者の管理を閉じる"]').click();
  await page.locator('.side-places [data-action="dept-manage"]').click();
  await page.getByRole('button', { name: 'しまう' }).click();
  await expect(page.locator('.dept-stack')).toContainText('しまった部署');
  await page.getByRole('button', { name: '戻す', exact: true }).click();
  await expect(page.locator('.dept-stack')).not.toContainText('しまった部署');
  const log = Object.values(await readDb(`roomsV2/${ROOM}/audit`)).map(item => item.action);
  for (const action of ['department.create', 'department.role', 'privacy.relocate', 'member.stop', 'department.archive', 'department.restore']) expect(log).toContain(action);
  for (const other of [staff, clerk]) await other.context().close();
});

test('いまのルームを、中身を変えずに企業として登録する。お知らせと契約の目印を出す', async ({ page, browser }) => {
  await putDb(`roomsV2/${ROOM}/access/members/${uidOf('運営')}`, { role: 'admin', name: '運営' });
  await putDb(`userBoards/${uidOf('運営')}/${ROOM}`, true);
  const before = await readDb(sharedPath(ROOM));
  await visit(page, '/admin.html'); await login(page, '運営');
  const form = page.locator('[data-form="register"]');
  await expect(form).toBeVisible({ timeout: 20_000 });
  await shot(page, 'admin-register');
  await form.getByLabel('契約の終了日').fill(new Date(Date.now() + 10 * DAY).toISOString().slice(0, 10));
  await form.getByRole('button', { name: '企業として登録する' }).click();
  await expect(page.locator('table.list')).toContainText('4／10');
  await expect(page.locator('.tag')).toContainText('契約はあと');
  expect(await readDb(sharedPath(ROOM))).toEqual(before);
  await page.getByRole('button', { name: 'お知らせ', exact: true }).click();
  await page.getByLabel('内容').fill('12月30日の夜に点検します。');
  await page.getByRole('button', { name: 'お知らせを出す' }).click();
  await expect(page.getByRole('button', { name: '取り下げる' })).toBeVisible();
  const clerk = await open(browser, '課員', `/?room=${ROOM}`, { width: 390, height: 844 }); await ready(clerk);
  await expect(clerk.locator('.company-notice')).toContainText('点検します');
  await expect(clerk.locator('.company-notice')).not.toContainText('契約');
  await shot(clerk, 'notice-390');
  await clerk.getByRole('button', { name: 'お知らせを閉じる' }).click();
  await expect(clerk.locator('.company-notice')).toHaveCount(0);
  const boss = await open(browser, '社長', `/?room=${ROOM}`); await ready(boss);
  await expect(boss.locator('.company-notice')).toContainText('契約の期間は、あと');
  // 管理者ボードは、運営でない人には開けない。
  await boss.goto('/admin.html');
  await expect(boss.getByRole('heading', { name: 'この画面は開けません' })).toBeVisible({ timeout: 20_000 });
  for (const other of [clerk, boss]) await other.context().close();
});
