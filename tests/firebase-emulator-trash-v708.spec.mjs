import { openRoute } from './helpers/origin-nav.mjs';
import { test, expect } from '@playwright/test';
import { login, putDb, readDb, resetBoard, serveFirebaseSdk, sharedPath, uidOf } from './helpers/board-login.mjs';

// ごみ箱を、本番と同じ保存規則と合成アカウントで確認する。
const PROJECT = 'demo-task-kanri', ROOM = 'test-trash-v708', NOW = Date.UTC(2027, 0, 5), DAY = 86400000, S = sharedPath(ROOM), BOARD = `roomsV2/${ROOM}`, DOC = 'document-synthetic-1';
const PRODUCTION = /https:\/\/[^/]*(?:firebaseio\.com|firebasedatabase\.app)\//i;
test.skip(process.env.WORK_BOARD_FIREBASE_E2E !== '1', 'requires the isolated Firebase emulators');
test.use({ storageState: { cookies: [], origins: [] } });
const task = (title, change = {}) => ({ title, status: '未着手', assignee: '編集', category: 'PC', priority: '中', description: '', projectId: 'p', createdBy: '編集', createdAt: NOW, updatedAt: NOW, revision: 1, ...change });
test.beforeEach(async () => {
  await resetBoard(ROOM, { 管理: 'admin', 編集: 'editor', 閲覧: 'viewer' });
  await putDb(S, {
    meta: { roomName: '合成の部署', users: ['管理', '編集', '閲覧'], categories: ['PC'] },
    projects: { p: { name: '計画', color: 'teal', milestones: { m: { name: '節目', date: '2027-02-01' } }, createdAt: NOW, revision: 1 }, empty: { name: '空の計画', createdAt: NOW, revision: 1 } },
    tasks: { top: task('大きな仕事'), mid: task('消す仕事', { parentId: 'top', milestoneId: 'm', comments: [{ id: 'c1', author: '編集', text: '残したい話', type: '作業メモ', createdAt: NOW }] }), low: task('下の仕事', { parentId: 'mid' }), first: task('前提の仕事') },
    taskStarts: { mid: { date: '2026-12-01', revision: 1 } }, schedules: { s1: { title: '打ち合わせ', startAt: '2027-01-10T10:00', endAt: '2027-01-10T11:00', assignee: '編集', relatedTaskId: 'mid', revision: 1 } },
    workflowV148: { dependencies: { mid: { first: true } } }, numbering: { next: 5, ids: { top: 1, mid: 2, low: 3, first: 4 } },
    businessMemos: { m1: { title: '消すメモ', body: '中身', category: 'メモ', createdAt: NOW, updatedAt: NOW, revision: 1 } }
  });
  const by = { by: '編集', uid: uidOf('編集') };
  await putDb(`${BOARD}/documents`, { index: { [DOC]: { project: 'p', title: '手順書', order: 1, revision: 2, size: 3, by: '編集', createdAt: NOW, updatedAt: NOW } }, body: { [DOC]: { text: '新しい', revision: 2, ...by, at: NOW, since: NOW } }, history: { [DOC]: { 1: { ...by, at: NOW, size: 2 } } }, text: { [DOC]: { 1: '前の' } } });
});
async function visit(page, name) {
  await page.addInitScript(project => {
    const config = Object.freeze({ apiKey: 'demo', databaseURL: `http://127.0.0.1:9000/?ns=${project}`, projectId: project, appId: '1:0:web:e' });
    window.WORK_BOARD_TEST = Object.freeze({ emulator: true, host: '127.0.0.1', port: 9000 });
    Object.defineProperty(window, 'firebaseConfig', { configurable: true, get: () => config, set() {} });
  }, PROJECT);
  await serveFirebaseSdk(page);
  await page.route(PRODUCTION, route => route.abort());
  page.on('dialog', dialog => dialog.accept());
  await page.goto(`/?room=${ROOM}`, { waitUntil: 'domcontentloaded' });
  await login(page, name);
  await page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true && window.WorkBoardPaletteBridge?.readSnapshot().connectionMode === 'remote-online' && document.documentElement.dataset.modernOriginReady === 'true' && window.WorkBoardPaletteBridge.readSnapshot().tasks.length === 4, null, { timeout: 30_000 });
}
const shot = async (page, name) => { if (process.env.SHOT) { await page.waitForTimeout(250); await page.screenshot({ path: `${process.env.SHOT}/${name}.png` }); } };
const dispatch = (page, command) => page.evaluate(value => { const now = window.WorkBoardPaletteBridge.readSnapshot(); return window.WorkBoardPaletteBridge.dispatch({ ...value, ownerRoom: now.roomId, ownerUser: now.currentUser }); }, command);
async function openTrash(page) {
  await openRoute(page,null,'tools');
  await page.locator('[data-action="tool-tab"][data-value="trash"]').click();
}
async function deleteMid(page) {
  await page.locator('[data-route="tasks"]:visible').first().click();
  await page.locator('[data-action="open"][data-id="mid"]:visible').first().click();
  await page.locator('#sheet [data-action="edit"]:visible').first().click();
  await page.locator('#sheet [data-action="delete"]').click();
}

for (const width of [1366, 390]) test(`${width}px：消した直後に元へ戻すと、つながりがすべて戻る`, async ({ page }) => {
  await page.setViewportSize({ width, height: 860 });
  await visit(page, '編集');
  const before = await readDb(S);
  await deleteMid(page);
  const notice = page.locator('#originUndoNotice');
  await expect(notice).toContainText('削除しました');
  await expect.poll(() => readDb(`${S}/tasks/low/parentId`)).toBe('top');
  expect(await readDb(`${S}/tasks/mid`)).toBeNull();
  expect(await readDb(`${S}/schedules/s1/relatedTaskId`)).toBeFalsy();
  await shot(page, `trash-notice-${width}`);
  await notice.getByRole('button', { name: '元に戻す' }).click();
  await expect.poll(() => readDb(`${S}/tasks/mid/title`)).toBe('消す仕事');
  await expect(page.locator('#originToast')).toHaveText('元に戻しました。');
  const after = await readDb(S);
  expect(after.tasks.mid).toMatchObject({ parentId: 'top', milestoneId: 'm', comments: before.tasks.mid.comments });
  expect([after.tasks.low.parentId, after.schedules.s1.relatedTaskId, after.taskStarts.mid.date, after.numbering.ids.mid]).toEqual(['mid', 'mid', '2026-12-01', 2]);
  expect(after.workflowV148.dependencies.mid).toEqual({ first: true });
  expect(await readDb(`${BOARD}/trash`)).toBeNull();
});

test('文書・予定・メモ・プロジェクトもごみ箱から戻り、閲覧者には戻すボタンを出さない', async ({ page, browser }) => {
  await visit(page, '編集');
  expect(await page.evaluate(async id => { await window.WorkBoardProjectDocuments.open(); await window.WorkBoardProjectDocuments.ready; for (let at = 0; at < 50 && !window.WorkBoardProjectDocuments.find(id); at++) await new Promise(done => setTimeout(done, 100)); return window.WorkBoardProjectDocuments.remove(id); }, DOC)).toEqual({ ok: true });
  expect((await dispatch(page, { type: 'schedule.delete', id: 's1', revision: 1 })).ok).toBe(true);
  expect((await dispatch(page, { type: 'project.delete', id: 'empty', revision: 1 })).ok).toBe(true);
  await page.evaluate(() => { const now = window.WorkBoardPaletteBridge.readSnapshot(); return window.WorkBoardTrash.around('delete.memo', 'm1', [{ kind: 'memo', id: 'm1' }], () => window.WorkBoardPaletteBridge && true); });
  await openTrash(page);
  const rows = page.locator('.trash-list li');
  // メモは消していない（写しだけができた状態）ので、一覧に出ず、写しも片付く。
  await expect(rows).toHaveCount(3);
  await expect.poll(() => readDb(`${BOARD}/trash/index/memo-m1`)).toBeNull();
  await expect(page.locator('[data-action="trash-erase"]')).toHaveCount(0);
  await shot(page, 'trash-list-1366');
  const other = await (await browser.newContext()).newPage();
  await other.addInitScript(() => {});
  await visitReader(other);
  await expect(other.locator('.trash-list li')).toHaveCount(3);
  await expect(other.locator('.trash-list button')).toHaveCount(0);
  for (const name of ['手順書', '打ち合わせ', '空の計画']) { await rows.filter({ hasText: name }).getByRole('button', { name: /元に戻す/ }).click(); await expect(rows.filter({ hasText: name })).toHaveCount(0); }
  const papers = await readDb(`${BOARD}/documents`);
  expect([papers.index[DOC].by, papers.index[DOC].createdAt, papers.body[DOC].revision, Object.values(papers.text[DOC]).filter(Boolean)]).toEqual(['編集', NOW, 2, ['前の']]);
  expect([await readDb(`${S}/schedules/s1/relatedTaskId`), await readDb(`${S}/projects/empty/name`)]).toEqual(['mid', '空の計画']);
});
async function visitReader(page) {
  await page.addInitScript(project => {
    const config = Object.freeze({ apiKey: 'demo', databaseURL: `http://127.0.0.1:9000/?ns=${project}`, projectId: project, appId: '1:0:web:e' });
    window.WORK_BOARD_TEST = Object.freeze({ emulator: true, host: '127.0.0.1', port: 9000 });
    Object.defineProperty(window, 'firebaseConfig', { configurable: true, get: () => config, set() {} });
  }, PROJECT);
  await serveFirebaseSdk(page); await page.route(PRODUCTION, route => route.abort());
  await page.goto(`/?room=${ROOM}`, { waitUntil: 'domcontentloaded' }); await login(page, '閲覧');
  await page.waitForFunction(() => document.documentElement.dataset.modernOriginReady === 'true', null, { timeout: 30_000 });
  await openTrash(page);
}

test('相手が無いつながりは外して戻し、何を外したかを知らせる。管理者は完全に消せる', async ({ page }) => {
  await visit(page, '管理');
  expect((await dispatch(page, { type: 'task.delete', id: 'mid', revision: 1 })).ok).toBe(true);
  await putDb(`${S}/projects/p/milestones`, { n: { name: '別の節目' } }); await putDb(`${S}/tasks/first`, null);
  await openTrash(page);
  await page.getByRole('button', { name: '「消す仕事」を元に戻す' }).click();
  await expect(page.locator('#originToast')).toContainText('マイルストーン、前提・関連タスク1件');
  expect(await readDb(`${S}/tasks/mid`)).toMatchObject({ parentId: 'top', milestoneId: '' });
  await page.waitForFunction(() => window.WorkBoardPaletteBridge.readSnapshot().tasks.some(item => item.id === 'mid'));
  expect((await dispatch(page, { type: 'task.delete', id: 'mid', revision: await readDb(`${S}/tasks/mid/revision`) })).ok).toBe(true);
  await page.locator('[data-action="tool-tab"][data-value="settings"]').click(); await page.locator('[data-action="tool-tab"][data-value="trash"]').click();
  await page.getByRole('button', { name: '「消す仕事」を完全に消す' }).click();
  await expect.poll(() => readDb(`${BOARD}/trash`)).toBeNull();
  expect(Object.values(await readDb(`${BOARD}/audit`)).sort((a, b) => a.at - b.at).map(item => item.action)).toEqual(['delete.task', 'restore.task', 'delete.task', 'delete.forever']);
});

test('30日を過ぎたものは、管理者が開いたときに消える', async ({ page }) => {
  const item = (id, age, kind = 'task', place = 'shared/tasks/') => ({ at: Date.now() - age * DAY, by: '編集', uid: uidOf('編集'), kind, ref: id, place: place + id, title: '古い仕事', group: 'g' });
  await putDb(`${BOARD}/trash`, { index: { 'task-old': item('old', 31), 'task-new': item('new', 29), 'task-top': item('top', 31) }, body: { 'task-old': '{}', 'task-new': '{}', 'task-top': '{}' } });
  await visit(page, '管理');
  await expect.poll(async () => Object.keys(await readDb(`${BOARD}/trash/index`)), { timeout: 40_000 }).toEqual(['task-new']);
  expect(await readDb(`${S}/tasks/top/title`)).toBe('大きな仕事');
  expect(Object.values(await readDb(`${BOARD}/audit`)).map(entry => entry.action)).toEqual(['delete.expired']);
});
