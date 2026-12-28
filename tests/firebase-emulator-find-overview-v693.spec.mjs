import { test, expect } from '@playwright/test';
import { login, putDb, readDb, resetBoard, serveFirebaseSdk, sharedPath, uidOf } from './helpers/board-login.mjs';

// 見守りのお知らせと、みんなで使う条件を、本番と同じ保存規則で2人から確認する。
const PROJECT = 'demo-task-kanri', ROOM = 'test-find-overview-v693';
const PRODUCTION = /https:\/\/[^/]*(?:firebaseio\.com|firebasedatabase\.app)\//i;

test.skip(process.env.WORK_BOARD_FIREBASE_E2E !== '1', 'requires the isolated Firebase emulators');
test.use({ storageState: { cookies: [], origins: [] } });

const base = { status: '未着手', assignee: '', priority: '中', category: 'PC', dueDate: '', revision: 1, createdAt: 1, updatedAt: 1 };
test.beforeEach(async () => {
  await resetBoard(ROOM, { 管理: 'admin', 編集: 'editor', 閲覧: 'viewer' });
  await putDb(sharedPath(ROOM), { meta: { roomName: '合成の部署', users: ['管理', '編集', '閲覧'] },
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
const inbox = async name => Object.values(await readDb(`roomsV2/${ROOM}/personal/${uidOf(name)}/inbox`) || {});
const watchers = id => readDb(`roomsV2/${ROOM}/watchers/${id}`);
const comment = (page, id, text, changes) => page.evaluate(({ id, text, changes }) => {
  const bridge = window.WorkBoardPaletteBridge, s = bridge.readSnapshot(), task = s.tasks.find(item => item.id === id);
  return bridge.dispatch({ type: 'task.comment', ownerRoom: s.roomId, ownerUser: s.currentUser, id, revision: task.revision, text, commentType: '作業メモ', replyTo: '', notify: [], ...(changes ? { changes } : {}) });
}, { id, text, changes });
async function detail(root, id) {
  await root.locator('#desktopNav [data-route="tasks"]').click();
  await root.locator(`#workspace .item-name[data-id="${id}"]`).click();
  await expect(root.locator('#originTaskWatch')).toBeVisible();
}

test('見守る人には1回の保存で1通だけ届き、自動では加わらず、外すと届かない', async ({ page, browser }) => {
  const root = await openBoard(page, '管理');
  const other = await newPage(browser), viewer = await openBoard(other, '閲覧');
  await detail(viewer, 't1');
  const watch = viewer.locator('#originTaskWatch');
  await watch.click();
  await expect.poll(() => watchers('t1')).toEqual({ [uidOf('閲覧')]: '閲覧' });
  await detail(root, 't1');
  await expect(root.locator('.origin-task-watch')).toContainText('閲覧');

  expect((await comment(page, 't1', '状態と一緒に書きます', { status: '対応中' })).ok).toBe(true);
  await expect.poll(async () => (await inbox('閲覧')).length).toBe(1);
  await page.waitForTimeout(1500);
  expect(await inbox('閲覧')).toHaveLength(1);
  expect(await inbox('管理')).toHaveLength(0);
  expect(Object.keys(await watchers('t1'))).toEqual([uidOf('閲覧')]);

  await watch.click();
  await expect.poll(() => watchers('t1')).toBeNull();
  await expect(root.locator('.origin-task-watch')).not.toContainText('閲覧');
  expect((await comment(page, 't1', 'もう1件')).ok).toBe(true);
  await page.waitForTimeout(1500);
  expect(await inbox('閲覧')).toHaveLength(1);
});

test('みんなで使う条件は全員に出て、無くなった分類は理由を示し、直せるのは作った人と管理者だけ', async ({ page, browser }) => {
  const editor = await openBoard(page, '編集');
  await editor.locator('#desktopNav [data-route="tasks"]').click();
  await editor.locator('#taskConditionAdd').click();
  await editor.locator('[data-action="condition-field"][data-value="category"]').click();
  await editor.getByLabel('PC', { exact: true }).check();
  await editor.locator('[data-action="condition-close"]').click();
  await editor.locator('#savedFilterButton').click();
  await editor.locator('#savedFilterDialog [name="name"]').fill('PCの仕事');
  await editor.locator('#savedFilterDialog [value="shared"]').check();
  await editor.locator('#savedFilterDialog [data-saved="save"]').click();
  await expect(editor.locator('#savedFilterDialog')).toBeHidden();
  const [id, saved] = Object.entries(await readDb(`roomsV2/${ROOM}/views`))[0];
  expect(saved).toMatchObject({ name: 'PCの仕事', by: uidOf('編集'), byName: '編集' });

  const viewer = await openBoard(await newPage(browser), '閲覧');
  await viewer.locator('[data-action="saved-filter-open"]').click();
  await expect(viewer.locator('#workspace .item-row')).toHaveCount(2);
  await viewer.locator('#savedFilterButton').click();
  await expect(viewer.locator('#savedFilterDialog')).toContainText('作った人と管理者だけ');
  await expect(viewer.locator('#savedFilterDialog [data-saved="delete"]')).toHaveCount(0);

  await putDb(`roomsV2/${ROOM}/views/${id}/query`, 'ca=昔の分類&ca=PC');
  const admin = await openBoard(await newPage(browser), '管理');
  await admin.locator('[data-action="saved-filter-open"]').click();
  await expect(admin.locator('#workspace')).toContainText('昔の分類');
  await expect(admin.locator('#workspace .item-row')).toHaveCount(2);
  await admin.locator('#savedFilterButton').click();
  await admin.page().once('dialog', message => message.accept());
  await admin.locator('#savedFilterDialog [data-saved="delete"]').click();
  await expect(editor.locator('[data-action="saved-filter-open"]')).toHaveCount(0);
  expect(await readDb(`roomsV2/${ROOM}/views`)).toBeNull();
});
