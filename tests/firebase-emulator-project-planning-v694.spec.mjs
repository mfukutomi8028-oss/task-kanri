import { test, expect } from '@playwright/test';
import { deleteDb, login, putDb, readDb, resetBoard, serveFirebaseSdk, sharedPath } from './helpers/board-login.mjs';

// プロジェクトごとの状態、追加の項目、分類の色、受付フォームからの引き継ぎを、本番と同じ保存規則で確認する。
const PROJECT = 'demo-task-kanri', ROOM = 'test-project-planning-v694';
const PRODUCTION = /https:\/\/[^/]*(?:firebaseio\.com|firebasedatabase\.app)\//i;

test.skip(process.env.WORK_BOARD_FIREBASE_E2E !== '1', 'requires the isolated Firebase emulators');
test.use({ storageState: { cookies: [], origins: [] } });

const base = { status: '対応中', assignee: '管理', priority: '中', category: 'PC', dueDate: '', revision: 1, createdAt: 1, updatedAt: 1, projectId: 'p1' };
const FIELDS = { f1: { name: '機器番号', type: 'text', required: true, order: 0 }, f2: { name: '確認項目', type: 'multi', options: ['電源', '配線'], order: 1 }, f3: { name: '台数', type: 'number', order: 2 } };
test.beforeEach(async () => {
  for (const path of ['intakeForms', 'intakeStatus', `roomsV2/${ROOM}/intake`]) await deleteDb(path);
  await resetBoard(ROOM, { 管理: 'admin', 編集: 'editor', 閲覧: 'viewer' });
  await putDb(sharedPath(ROOM), { meta: { roomName: '合成の部署', users: ['管理', '編集', '閲覧'], categories: ['PC', 'その他'] },
    projects: { p1: { name: '合成の端末', color: 'teal', revision: 1, createdAt: 1, updatedAt: 1, fields: FIELDS } },
    tasks: Object.fromEntries(['t1', 't2'].map(id => [id, { ...base, id, title: `合成タスク${id}` }])) });
});

async function openBoard(page, name) {
  await page.addInitScript(project => {
    const config = Object.freeze({ apiKey: 'demo', databaseURL: `http://127.0.0.1:9000/?ns=${project}`, projectId: project, appId: '1:0:web:e' });
    window.WORK_BOARD_TEST = Object.freeze({ emulator: true, host: '127.0.0.1', port: 9000 });
    Object.defineProperty(window, 'firebaseConfig', { configurable: true, get: () => config, set() {} });
  }, PROJECT);
  await serveFirebaseSdk(page);
  await page.route(PRODUCTION, route => route.abort());
  await page.goto(`/?room=${ROOM}`, { waitUntil: 'domcontentloaded' });
  await login(page, name);
  await page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true && window.WorkBoardPaletteBridge?.readSnapshot().connectionMode === 'remote-online'
    && document.documentElement.dataset.modernOriginReady === 'true', undefined, { timeout: 30_000 });
  return page.locator('#modernOriginRoot');
}
const newPage = async browser => (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
const send = (page, command) => page.evaluate(values => { const bridge = window.WorkBoardPaletteBridge, { roomId, currentUser } = bridge.readSnapshot(); return bridge.dispatch({ ownerRoom: roomId, ownerUser: currentUser, ...values }); }, command);
const project = () => readDb(`${sharedPath(ROOM)}/projects/p1`);
const tasks = () => readDb(`${sharedPath(ROOM)}/tasks`);

test('状態の一覧とタスクの移し替えは1回で保存し、古い画面と閲覧者からは変えられない', async ({ page, browser }) => {
  await openBoard(page, '編集');
  const other = await newPage(browser);
  await openBoard(other, '閲覧');
  const change = { type: 'project.statuses', id: 'p1', revision: 1, statuses: [{ name: '業者対応中', color: 'amber' }] };
  expect((await send(other, { ...change, moves: { 対応中: '業者対応中' } })).ok).toBe(false);
  expect(await send(page, { ...change, moves: {} })).toMatchObject({ ok: false, error: 'status-required', missing: ['対応中'] });
  expect((await tasks()).t1.status).toBe('対応中');
  expect((await send(page, { ...change, moves: { 対応中: '業者対応中' } })).ok).toBe(true);
  expect(Object.values(await tasks()).map(task => [task.status, task.revision])).toEqual([['業者対応中', 2], ['業者対応中', 2]]);
  expect((await project()).statuses).toEqual([{ name: '業者対応中', color: 'amber' }]);
  expect(await send(page, { ...change, moves: {} })).toMatchObject({ ok: false, error: 'revision-or-relation-mismatch' });
  // 閲覧者の画面にも届き、プロジェクトの無いタスクの状態は変わらない
  await expect.poll(() => other.evaluate(() => window.WorkBoardPaletteBridge.readSnapshot().projects[0].statuses.length)).toBe(1);
  expect(await other.evaluate(() => window.WorkBoardPaletteBridge.readSnapshot().commonStatuses.includes('業者対応中'))).toBe(false);
});

test('分類の色とテンプレートは、全員に届き、同時の変更を上書きしない', async ({ page, browser }) => {
  await openBoard(page, '管理');
  const other = await newPage(browser);
  await openBoard(other, '編集');
  const styles = target => target.evaluate(() => window.WorkBoardPaletteBridge.readSnapshot().categoryStyles);
  expect((await send(page, { type: 'category.style', name: 'PC', color: 'rose', template: '現象：', revision: 0 })).ok).toBe(true);
  await expect.poll(() => styles(other)).toEqual([{ name: 'PC', color: 'rose', template: '現象：' }]);
  expect(await send(other, { type: 'category.style', name: 'その他', color: 'teal', template: '', revision: 0 })).toMatchObject({ ok: false });
  expect((await send(other, { type: 'category.style', name: 'PC', color: '', template: '', revision: 1 })).ok).toBe(true);
  await expect.poll(() => styles(page)).toEqual([]);
});

test('受付フォームで追加の項目を尋ね、答えがタスクの同じ項目へ入る', async ({ page, browser }) => {
  const root = await openBoard(page, '管理');
  await root.locator('#sideProjects [data-action="intake-open"]').click();
  await root.locator('#intakeTitle').fill('合成の受付');
  await root.locator('#intakeProject').selectOption({ label: '合成の端末' });
  await root.locator('[name="ask:f1"]').check();
  await root.locator('[name="ask:f2"]').check();
  await root.locator('[name="ask:f3"]').check();
  await expect(root.locator('#intakeTitle')).toHaveValue('合成の受付');
  await root.getByRole('button', { name: '受付フォームを作る' }).click();
  const link = await root.locator('#intakeLink').inputValue();

  const sender = await newPage(browser);
  await sender.setViewportSize({ width: 320, height: 780 });
  await sender.addInitScript(id => {
    const config = Object.freeze({ apiKey: 'demo', databaseURL: `http://127.0.0.1:9000/?ns=${id}`, projectId: id, appId: '1:0:web:e' });
    window.WORK_BOARD_TEST = Object.freeze({ emulator: true, host: '127.0.0.1', port: 9000 });
    Object.defineProperty(window, 'firebaseConfig', { configurable: true, get: () => config, set() {} });
  }, PROJECT);
  await sender.route(PRODUCTION, route => route.abort());
  await sender.goto(link);
  await sender.getByLabel(/件名/).fill('起動しない端末');
  await sender.getByLabel(/^内容/).fill('合成の内容');
  await sender.getByLabel('所属・部署').fill('合成の病棟');
  await sender.getByLabel(/お名前/).fill('合成 三階');
  await sender.getByRole('button', { name: '送信する' }).click();
  await expect(sender.getByRole('alert')).toHaveText('「機器番号」を入力してください。');
  await sender.getByLabel('機器番号').fill('PC-<b>7</b>');
  await sender.getByLabel('配線').check();
  await sender.getByLabel(/台数/).fill('三台');
  await sender.getByRole('button', { name: '送信する' }).click();
  await expect(sender.getByRole('alert')).toHaveText('「台数」は数字で入力してください。');
  await sender.getByLabel(/台数/).fill('３');
  expect(await sender.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  if (process.env.SHOT) await sender.screenshot({ path: `${process.env.SHOT}form.png`, fullPage: true });
  await sender.getByRole('button', { name: '送信する' }).click();
  await expect(sender.locator('.status strong')).toHaveText('受け付けました');

  const item = root.locator('.intake-item').filter({ hasText: '起動しない端末' });
  await expect(item.locator('.intake-extra')).toContainText('PC-<b>7</b>');
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}intake.png` });
  await item.getByRole('button', { name: 'タスクにする' }).click();
  await expect(root.locator('#editForm [name="projectId"]')).toHaveValue('p1');
  await expect(root.locator('#editForm [name="field:f1"]')).toHaveValue('PC-<b>7</b>');
  await root.locator('#editForm').evaluate(form => form.requestSubmit());
  await expect.poll(async () => Object.values(await tasks()).find(task => task.title === '起動しない端末')?.fields).toEqual({ f1: 'PC-<b>7</b>', f2: ['配線'], f3: 3 });
});
