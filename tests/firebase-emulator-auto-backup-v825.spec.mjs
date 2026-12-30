import { openRoute } from './helpers/origin-nav.mjs';
import { test, expect } from '@playwright/test';
import { createAccount, database, deleteDb, login, putDb, readDb, resetBoard, serveFirebaseSdk, sharedPath, uidOf } from './helpers/board-login.mjs';
import { createSiteServer } from './helpers/board-site-server.mjs';

// 自動の控えを取り、画面から日付と場所を選んで戻し、管理者ボードで動いているかを見るまでを、本番と同じ保存規則・サーバーの処理と、合成アカウントで確認する。
const PROJECT = 'demo-task-kanri', ROOM = 'test-company-v825', DEPT = `d-${'v825'.padEnd(24, 'a')}`, OTHER = 'test-company-v825-other', NOW = Date.UTC(2027, 0, 5);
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

test.beforeEach(async () => {
  for (const name of ['運営', '社長', '社員', '他社']) { await deleteDb(`userBoards/${uidOf(name)}`); await createAccount(PROJECT, name); }
  for (const id of Object.keys(await readDb('companies') || {})) await deleteDb(`companies/${id}`);
  for (const [id, room] of Object.entries(await readDb('roomsV2') || {})) if (room.access?.origin?.company === ROOM) await deleteDb(`roomsV2/${id}`); // 前の回に戻した部署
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

const NIGHT = Date.parse('2027-01-11T00:10:00+09:00');
const openBackup = async page => {
  const root = page.locator('#modernOriginRoot');
  await openRoute(page, null, 'tools'); await root.locator('[data-action="tool-tab"][data-value="settings"]').click();
  return root.locator('.origin-management[data-group="backup"]');
};

test('自動の控えから、日付と場所を選んで新しい部署へ戻す。入っていない人には出ず、記録に残る', async ({ browser }) => {
  test.setTimeout(75_000);
  await putDb(`${sharedPath(DEPT)}/tasks/t1`, { title: '夜までにあった仕事', status: '未着手', assignee: '社長', category: 'PC', priority: '中', description: '', createdBy: '社長', createdAt: NOW, updatedAt: NOW, revision: 1 });
  const server = createSiteServer({ clock: () => NIGHT });
  expect((await server.tick()).status).toBe(204);
  expect(server.tables.workboard_jobs_v1.find(row => row.job === 'backup').ok_at).toBeTruthy();
  await deleteDb(`${sharedPath(DEPT)}/tasks/t1`); // 控えの後に消してしまった

  const boss = await open(browser, '社長', undefined, server); await ready(boss);
  const section = await openBackup(boss);
  await expect(section).toContainText('最新は1月11日（月）（1日分）');
  await section.scrollIntoViewIfNeeded(); await shot(boss, 'v825-section');
  await section.getByRole('button', { name: '控えから新しい部署を作る' }).click();
  const dialog = boss.locator('#originBackupDialog');
  await dialog.locator('[name="day"]').selectOption('2027-01-11');
  await expect(dialog.locator('.backup-places li')).toHaveCount(2); await expect(dialog.locator('input[type=file]')).toBeHidden();
  await expect(dialog.getByRole('button', { name: '新しい部署へ戻す' })).toBeDisabled();
  await dialog.getByLabel(/システム課/).check(); await shot(boss, 'v825-pick');
  await dialog.getByRole('button', { name: '新しい部署へ戻す' }).click();
  await expect(dialog).toContainText('控えと一致しました', { timeout: 30_000 }); await shot(boss, 'v825-done');
  const id = new URL(await dialog.locator('.backup-places a').getAttribute('href'), 'https://a.test').searchParams.get('room');
  expect((await readDb(`${sharedPath(id)}/tasks/t1`)).title).toBe('夜までにあった仕事');
  expect(await readDb(`${sharedPath(DEPT)}/tasks`)).toBeNull();
  const audit = Object.values(await readDb(`roomsV2/${ROOM}/audit`)).find(item => item.action === 'backup.open');
  expect([audit.name, audit.target, audit.detail]).toEqual(['社長', 'システム課', '2027-01-11の自動の控え']);
  // ほかの企業の管理者には、一覧も中身も渡さない。
  const other = await open(browser, '他社', `/?room=${OTHER}`, server); await ready(other);
  const ask = (action, payload) => other.evaluate(([name, value]) => window.WorkBoardSession.service('WORK_BOARD_SITE', 'site').ask(name, value, 20000), [action, payload]);
  expect((await ask('backups', { company: ROOM })).status).toBe('forbidden');
  expect((await ask('backup', { company: ROOM, day: '2027-01-11', place: DEPT })).status).toBe('forbidden');
  expect((await ask('backup', { company: OTHER, day: '2027-01-11', place: DEPT })).status).toBe('missing');
  for (const page of [boss, other]) await page.context().close();
});

test('管理者ボードで、定期の作業が動いているかと、止まったことが分かる', async ({ page }) => {
  let now = NIGHT;
  const server = createSiteServer({ clock: () => now }); await server.tick();
  await server.connect(page); await visit(page, '/admin.html'); await login(page, '運営');
  await page.getByRole('button', { name: '利用量', exact: true }).click();
  const box = page.locator('.panel').filter({ has: page.getByRole('heading', { name: '定期の作業' }) });
  await expect(box.getByText('動いています')).toHaveCount(2); await expect(box).toContainText('か所・0.0MB・1日分');
  await shot(page, 'v825-jobs');
  now += 40 * 3600000; await page.reload();
  await expect(page.getByRole('button', { name: '利用量（止まっている作業）' })).toBeVisible();
});
