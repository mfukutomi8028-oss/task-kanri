import { openRoute } from './helpers/origin-nav.mjs';
import fs from 'node:fs';
import { test, expect } from '@playwright/test';
import { deleteDb, login, putDb, readDb, resetBoard, serveFirebaseSdk, sharedPath, uidOf } from './helpers/board-login.mjs';

// 控えと復元を、本番と同じ保存規則と合成アカウントで確認する。
const PROJECT = 'demo-task-kanri', ROOM = 'test-backup-v709', NOW = Date.UTC(2027, 0, 5), DAY = 86400000, S = sharedPath(ROOM), BOARD = `roomsV2/${ROOM}`, DOC = 'document-synthetic-1';
const PRODUCTION = /https:\/\/[^/]*(?:firebaseio\.com|firebasedatabase\.app)\//i;
test.skip(process.env.WORK_BOARD_FIREBASE_E2E !== '1', 'requires the isolated Firebase emulators');
test.use({ storageState: { cookies: [], origins: [] } });
const task = (title, change = {}) => ({ title, status: '未着手', assignee: '編集', category: 'PC', priority: '中', description: '', projectId: 'p', createdBy: '編集', createdAt: NOW, updatedAt: NOW, revision: 1, ...change });
test.beforeEach(async () => {
  await deleteDb('userBoards'); // 前の検査で作った部署が残ると、会社全体の控えになる
  await resetBoard(ROOM, { 管理: 'admin', 編集: 'editor', 閲覧: 'viewer' });
  // 戻す先は企業の部署なので、企業として登録しておく。
  await putDb(`companies/${ROOM}`, { createdAt: NOW, plan: { name: '合成の企業', seats: 5, departments: 3 } });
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

async function openSettings(page) {
  await openRoute(page,null,'tools');
  await page.locator('[data-action="tool-tab"][data-value="settings"]').click();
}
const PRIVATE = '本人だけの付箋';
async function save(page) {
  const [file] = await Promise.all([page.waitForEvent('download'), page.locator('.origin-management[data-group="backup"] [data-action="backup-save"]').click()]);
  expect(file.suggestedFilename()).toMatch(/^Matoria_控え_.*\.json$/);
  return file.path();
}
for (const width of [1366, 390]) test(`${width}px：控えを保存し、新しい部署へ戻すと、件数と中身が一致する`, async ({ page }) => {
  await page.setViewportSize({ width, height: 860 });
  const by = { by: '編集', uid: uidOf('編集') };
  await putDb(`${BOARD}/meetings/meeting-synthetic-1`, { title: '定例', day: '2026-12-01', decisions: '合成の決定', homework: '[]', ...by, at: NOW, updatedAt: NOW, revision: 3 });
  await putDb(`${BOARD}/ledger/ledger-synthetic-1`, { kind: 'asset', title: '合成の機器', state: 'use', check: '2027-01-10', alert: '2026-12-27', ...by, at: NOW, updatedAt: NOW, revision: 2 });
  await putDb(`${BOARD}/worklogs/worklog-synthetic-1`, { task: 'mid', ...by, date: '2026-12-01', minutes: 45, note: '調べもの', createdAt: NOW - 9 * DAY, updatedAt: NOW - 8 * DAY });
  await putDb(`${BOARD}/workTotals/mid`, 45);
  await putDb(`${BOARD}/projectTemplates`, { index: { t1: { name: 'テンプレート', count: 1, by: '編集', savedAt: NOW } }, body: { t1: '{"tasks":[]}' } });
  await putDb(`${BOARD}/views/view-synthetic-1`, { name: '自分の確認待ち', query: '{}', by: uidOf('編集'), byName: '編集', updatedAt: NOW });
  await putDb(`${BOARD}/personal/${uidOf('管理')}/todos/x`, { title: PRIVATE });
  await visit(page, '管理');
  // 使い始めて30日を過ぎていれば、「今日」に知らせる。
  await openSettings(page);
  const section = page.locator('.origin-management[data-group="backup"]');
  await expect(section).toContainText('まだありません');
  await section.scrollIntoViewIfNeeded(); await shot(page, `backup-section-${width}`);
  const path = await save(page), text = fs.readFileSync(path, 'utf8');
  expect(text).not.toContain(PRIVATE);
  await expect(section).toContainText('（管理さん・タスク4件）');
  const before = await readDb(BOARD), rest = value => ({ ...value, access: { ...value.access, departments: null, departmentSlots: null }, audit: null, auditLast: null });
  await section.getByRole('button', { name: '控えから新しい部署を作る' }).click();
  const dialog = page.locator('#originBackupDialog');
  await dialog.locator('input[type=file]').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from(text.replace('大きな仕事', '別の仕事')) });
  await expect(dialog.getByRole('alert')).toContainText('保存したときと変わっています');
  await expect(dialog.locator('[type=submit]')).toBeDisabled();
  await dialog.locator('input[type=file]').setInputFiles(path);
  await expect(dialog.locator('.backup-counts')).toContainText('4件');
  await expect(dialog.locator('[name=name]')).toHaveValue('合成の部署（復元）');
  await shot(page, `backup-preview-${width}`);
  await dialog.locator('[type=submit]').click();
  await expect(dialog).toContainText('控えと一致しました', { timeout: 20_000 });
  await shot(page, `backup-done-${width}`);
  const href = await dialog.locator('a.primary-button').getAttribute('href'), id = new URLSearchParams(href.split('?')[1]).get('room'), made = await readDb(`roomsV2/${id}`);
  expect(id).toMatch(/^d-/);
  expect(rest(await readDb(BOARD))).toEqual(rest(before));
  expect([made.shared.tasks, made.shared.projects, made.shared.numbering, made.shared.workflowV148, made.shared.taskStarts]).toEqual([before.shared.tasks, before.shared.projects, before.shared.numbering, before.shared.workflowV148, before.shared.taskStarts]);
  expect([made.worklogs, made.workTotals, made.documents, made.meetings, made.ledger]).toEqual([before.worklogs, before.workTotals, before.documents, before.meetings, before.ledger]);
  expect([made.projectTemplates.body, made.views['view-synthetic-1'].name, made.shared.meta.roomName]).toEqual([before.projectTemplates.body, '自分の確認待ち', '合成の部署（復元）']);
  expect(Object.keys(made.access.members)).toEqual([uidOf('管理')]);
  expect([made.access.moving, made.shared.backup, made.personal, made.audit, made.auditLast]).toEqual([undefined, undefined, undefined, undefined, undefined]);
  await dialog.locator('a.primary-button').click();
  await page.waitForFunction(room => window.WorkBoardPaletteBridge?.readSnapshot().roomId === room && window.WorkBoardPaletteBridge.readSnapshot().tasks.length === 4, id, { timeout: 30_000 });
});
test('30日を過ぎると管理者の「今日」に知らせ、後にすると消える。編集者には出ない', async ({ page, browser }) => {
  await putDb(`${S}/backup`, { at: Date.now() - 40 * DAY, by: '管理', tasks: 4 });
  await visit(page, '管理');
  const notice = page.locator('.backup-notice');
  await expect(notice).toContainText('40日間保存していません');
  await shot(page, 'backup-notice-1366');
  await notice.getByRole('button', { name: '7日後に知らせる' }).click();
  await expect(notice).toHaveCount(0);
  const other = await (await browser.newContext()).newPage();
  await visit(other, '編集');
  await expect(other.locator('.backup-notice')).toHaveCount(0);
  await openSettings(other).catch(() => {});
  await expect(other.locator('[data-action="backup-save"]')).toHaveCount(0);
});
test('途中で通信が切れたら、作りかけの部署を一覧に残さない', async ({ page }) => {
  await visit(page, '管理');
  await openSettings(page);
  const path = await save(page);
  const boards = Object.keys(await readDb(`userBoards/${uidOf('管理')}`));
  const broken = JSON.parse(fs.readFileSync(path, 'utf8'));
  // 保存の決まりに合わない中身（合計がマイナス）を、正しい控えの形で渡す。
  broken.data.workTotals = { mid: -1 };
  const result = await page.evaluate(async data => window.WorkBoardBackup.restore({ data, counts: {} }, '失敗する'), broken.data);
  expect(result.ok).toBe(false);
  expect(Object.keys(await readDb(`userBoards/${uidOf('管理')}`))).toEqual(boards);
  expect([await readDb(`${BOARD}/access/departments`), await readDb(`${BOARD}/access/departmentSlots`)]).toEqual([null, null]);
});
