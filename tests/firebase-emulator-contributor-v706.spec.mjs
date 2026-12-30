import { test, expect } from '@playwright/test';
import { login, putDb, readDb, resetBoard, serveFirebaseSdk, sharedPath, uidOf } from './helpers/board-login.mjs';

// 「登録のみ」の人の画面と保存を、本番と同じ保存規則と合成アカウントで確認する。
const PROJECT = 'demo-task-kanri', ROOM = 'test-contributor-v706', NOW = Date.UTC(2027, 0, 5);
const PRODUCTION = /https:\/\/[^/]*(?:firebaseio\.com|firebasedatabase\.app)\//i;
test.skip(process.env.WORK_BOARD_FIREBASE_E2E !== '1', 'requires the isolated Firebase emulators');
test.use({ storageState: { cookies: [], origins: [] } });
test.beforeEach(async () => {
  await resetBoard(ROOM, { 管理: 'admin', 編集: 'editor', 他部署: 'contributor', 閲覧: 'viewer' });
  await putDb(sharedPath(ROOM), {
    meta: { roomName: '合成の部署', users: ['管理', '編集', '他部署', '閲覧'], categories: ['PC'] },
    projects: { p: { name: '計画', color: 'teal', createdAt: NOW, revision: 1 } },
    tasks: { t1: { title: '進行中の仕事', status: '未着手', assignee: '編集', category: 'PC', priority: '中', description: '', projectId: 'p', checklist: [{ text: '確認', done: false }], createdBy: '編集', createdAt: NOW, updatedAt: NOW, revision: 2 } },
    schedules: { s1: { title: '打ち合わせ', startAt: '2027-01-10T10:00', endAt: '2027-01-10T11:00', assignee: '編集', relatedTaskId: 't1', revision: 1 } }
  });
});
async function visit(page, name) {
  await page.addInitScript(project => {
    const config = Object.freeze({ apiKey: 'demo', databaseURL: `http://127.0.0.1:9000/?ns=${project}`, projectId: project, appId: '1:0:web:e' });
    window.WORK_BOARD_TEST = Object.freeze({ emulator: true, host: '127.0.0.1', port: 9000 });
    Object.defineProperty(window, 'firebaseConfig', { configurable: true, get: () => config, set() {} });
  }, PROJECT);
  await serveFirebaseSdk(page);
  await page.route(PRODUCTION, route => route.abort());
  await page.goto(`/?room=${ROOM}`, { waitUntil: 'domcontentloaded' });
  await login(page, name);
  await page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true && window.WorkBoardPaletteBridge?.readSnapshot().connectionMode === 'remote-online' && document.documentElement.dataset.modernOriginReady === 'true', null, { timeout: 30_000 });
}
const shot = async (page, name) => { if (process.env.SHOT) { await page.waitForTimeout(250); await page.screenshot({ path: `${process.env.SHOT}/${name}.png` }); } };
const tasks = () => readDb(`${sharedPath(ROOM)}/tasks`);
async function openTask(page) {
  await page.locator('[data-route="tasks"]:visible').first().click();
  await page.locator('[data-action="open"][data-id="t1"]:visible').first().click();
}

for (const width of [1366, 390]) test(`${width}px：登録のみの人は、登録とコメントができ、変える操作は出ない`, async ({ page }) => {
  await page.setViewportSize({ width, height: 860 });
  await visit(page, '他部署');
  await page.locator('#createBtn').click();
  await expect(page.locator('#createMenu [data-action="new"]:visible')).toHaveText(width > 770 ? [/タスク/, /ToDo/] : [/ToDo/, /タスク/]); // スマートフォンでは、よく使うものほど「＋」の近くに置く。
  await page.locator('#createMenu [data-kind="tasks"]').click();
  await expect(page.locator('.role-note')).toContainText('コメントで伝えて');
  await page.locator('#editForm [name="title"]').fill('プリンタの交換をお願いします');
  await shot(page, `role-new-${width}`);
  await page.locator('#sheet button[type="submit"]').click();
  await expect.poll(async () => Object.values(await tasks()).map(task => task.title)).toContain('プリンタの交換をお願いします');
  const made = Object.values(await tasks()).find(task => task.title.startsWith('プリンタ'));
  expect(made).toMatchObject({ createdBy: '他部署', revision: 1 });
  await expect(page.locator('#sheet [data-action="close"]:visible')).toHaveCount(0); // 登録を終えると自分で閉じる。

  await openTask(page);
  const sheet = page.locator('#sheet');
  for (const action of ['edit', 'task-done', 'task-check', 'task-copy', 'task-knowledge', 'task-schedule-new', 'related-event-menu', 'workflow-add'])
    await expect(sheet.locator(`[data-action="${action}"]:visible`), action).toHaveCount(0);
  await expect(sheet.locator('#originCommentForm [name="status"]')).toHaveCount(0);
  await sheet.locator('#originCommentText').fill('様子を確認しました');
  await sheet.getByRole('checkbox', { name: '管理' }).check();
  await shot(page, `role-comment-${width}`);
  await sheet.getByRole('button', { name: 'コメントを送信' }).click();
  await expect(sheet.locator('.origin-comment-list')).toContainText('様子を確認しました');
  const saved = (await tasks()).t1;
  expect(saved).toMatchObject({ title: '進行中の仕事', status: '未着手', revision: 3, lastComment: '0' });
  expect(Object.values(saved.comments)[0]).toMatchObject({ author: '他部署', text: '様子を確認しました', notify: ['管理'] });
  await expect.poll(async () => Object.values(await readDb(`roomsV2/${ROOM}/personal/${uidOf('管理')}/inbox`) || {}).length).toBeGreaterThan(0);
  await sheet.locator('#originCommentText').fill('続けて2件目');
  await sheet.getByRole('button', { name: 'コメントを送信' }).click();
  await expect(sheet.locator('.origin-comment-list')).toContainText('続けて2件目');
  expect((await tasks()).t1.revision).toBe(4);
});

test('閲覧者には登録とコメントも出ず、編集者にはすべて出る', async ({ page, browser }) => {
  await visit(page, '閲覧');
  await expect(page.locator('[data-action="new"][data-kind="tasks"]:visible')).toHaveCount(0);
  await openTask(page);
  await expect(page.locator('#originCommentForm')).toHaveCount(0);
  await expect(page.locator('#sheet [data-action="edit"]:visible')).toHaveCount(0);
  const other = await (await browser.newContext()).newPage();
  await visit(other, '編集');
  await openTask(other);
  await expect(other.locator('#sheet [data-action="edit"]:visible')).toHaveCount(1);
  await expect(other.locator('#originCommentForm [name="status"]')).toBeVisible();
});

test('管理者は、権限の違いを表で見て「登録のみ」を選べる', async ({ page }) => {
  await visit(page, '管理');
  await page.evaluate(() => window.WorkBoardAccount.openPeople());
  await page.getByText('権限の違いを見る').click();
  await expect(page.locator('.account-roles thead th')).toHaveText(['できること', '管理者', '編集者', '登録のみ', '閲覧者']);
  await shot(page, 'role-table');
  await page.getByLabel('閲覧の権限').selectOption('contributor');
  await expect.poll(() => readDb(`roomsV2/${ROOM}/access/members/${uidOf('閲覧')}/role`)).toBe('contributor');
});
