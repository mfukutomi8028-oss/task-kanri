import { test, expect } from '@playwright/test';
import { login, putDb, readDb, resetBoard, serveFirebaseSdk, sharedPath, uidOf } from './helpers/board-login.mjs';

// コメントと変更の同時保存、お知らせ、本人だけの編集、一括変更を、本番と同じ保存規則で2人から確認する。
const PROJECT = 'demo-task-kanri', ROOM = 'test-task-input-v691';
const PRODUCTION = /https:\/\/[^/]*(?:firebaseio\.com|firebasedatabase\.app)\//i;

test.skip(process.env.WORK_BOARD_FIREBASE_E2E !== '1', 'requires the isolated Firebase emulators');
test.use({ storageState: { cookies: [], origins: [] } });

const base = { status: '未着手', assignee: '編集', priority: '中', category: 'PC', dueDate: '', revision: 1, createdAt: 1, updatedAt: 1 };
test.beforeEach(async () => {
  await resetBoard(ROOM, { 管理: 'admin', 編集: 'editor', 閲覧: 'viewer' });
  await putDb(sharedPath(ROOM), { meta: { roomName: '合成の部署', users: ['管理', '編集', '閲覧'] },
    tasks: Object.fromEntries(['t1', 't2', 't3', 't4', 't5'].map(id => [id, { ...base, id, title: `合成タスク${id}` }])) });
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
const task = id => readDb(`${sharedPath(ROOM)}/tasks/${id}`);
const inbox = async name => Object.values(await readDb(`roomsV2/${ROOM}/personal/${uidOf(name)}/inbox`) || {});
const dispatch = (page, command) => page.evaluate(command => {
  const bridge = window.WorkBoardPaletteBridge, s = bridge.readSnapshot();
  return bridge.dispatch({ ownerRoom: s.roomId, ownerUser: s.currentUser, ...command });
}, command);
async function detail(root, id) {
  await root.locator('#desktopNav [data-route="tasks"]').click();
  await root.locator(`#workspace .item-name[data-id="${id}"]`).click();
  await expect(root.locator('.origin-comments')).toBeVisible();
}

test('コメントと状態を1回で保存し、相手には1通だけ届き、直せるのは本人だけ', async ({ page, browser }) => {
  const root = await openBoard(page, '管理');
  const other = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage(), second = await openBoard(other, '編集');
  await detail(second, 't1');
  await second.locator('#originCommentText').fill('書きかけ');
  await detail(root, 't1');
  await root.locator('#originCommentText').fill('対応を始めました');
  await root.locator('#originCommentForm [name="status"]').selectOption('対応中');
  await root.locator('#originCommentForm [name="notify"][value="編集"]').check();
  await root.locator('#originCommentForm [type="submit"]').click();
  await expect.poll(async () => (await task('t1')).status).toBe('対応中');
  const saved = await task('t1');
  expect(saved.revision).toBe(2);
  expect(Object.values(saved.comments)[0].changes[0]).toMatchObject({ from: '未着手', to: '対応中' });
  await expect.poll(async () => (await inbox('編集')).length).toBe(1);
  await page.waitForTimeout(1500);
  const events = await inbox('編集');
  expect(events).toHaveLength(1);
  expect(events[0].body).toContain('未着手 → 対応中');
  expect(await inbox('管理')).toHaveLength(0);

  // 書いている途中の人の欄は残り、状態の欄は新しい値になる。
  await expect(second.locator('.origin-comment-list')).toContainText('対応を始めました');
  await expect(second.locator('#originCommentText')).toHaveText('書きかけ');
  await expect(second.locator('#originCommentForm [name="status"]')).toHaveValue('対応中');
  await expect(second.locator('[data-action="comment-edit"]')).toHaveCount(0);
  const commentId = Object.values(saved.comments)[0].id;
  expect(await dispatch(other, { type: 'comment.delete', id: 't1', commentId })).toMatchObject({ ok: false, error: 'permission-denied' });

  // 本人の別端末で先に直されていたら、上書きしない。
  expect((await dispatch(page, { type: 'comment.edit', id: 't1', commentId, editedAt: 0, text: '対応中です' })).ok).toBe(true);
  expect((await dispatch(page, { type: 'comment.edit', id: 't1', commentId, editedAt: 0, text: '古い画面から' })).ok).toBe(false);
  expect(Object.values((await task('t1')).comments)[0].text).toBe('対応中です');
  await other.context().close();
});

test('まとめて担当を変えると全件が1回で変わり、お知らせは1通、途中で変わっていたら1件も変えない', async ({ page }) => {
  await openBoard(page, '編集');
  const ids = ['t1', 't2', 't3', 't4', 't5'];
  const stale = await dispatch(page, { type: 'task.plan', source: 'bulk', items: ids.map(id => ({ id, revision: id === 't5' ? 9 : 1, patch: { priority: '高' } })) });
  expect(stale.ok).toBe(false);
  expect((await task('t1')).priority).toBe('中');
  const done = await dispatch(page, { type: 'task.plan', source: 'bulk', items: ids.map(id => ({ id, revision: 1, patch: { assignee: '管理', dueDate: '2099-01-15' } })) });
  expect(done.ok).toBe(true);
  for (const id of ids) expect(await task(id)).toMatchObject({ assignee: '管理', dueDate: '2099-01-15', revision: 2 });
  await expect.poll(async () => (await inbox('管理')).length).toBe(1);
  await page.waitForTimeout(1500);
  const events = await inbox('管理');
  expect(events).toHaveLength(1);
  expect(events[0].body).toContain('ほか4件');
});

test('閲覧だけの人には、コメントの欄も一括変更の操作も出ない', async ({ page }) => {
  const root = await openBoard(page, '閲覧');
  await detail(root, 't1');
  await expect(root.locator('#originCommentForm')).toHaveCount(0);
  expect((await dispatch(page, { type: 'task.plan', source: 'bulk', items: [{ id: 't1', revision: 1, patch: { priority: '高' } }] })).ok).toBe(false);
});
