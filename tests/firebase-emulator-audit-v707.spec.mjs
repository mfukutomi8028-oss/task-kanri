import { openRoute } from './helpers/origin-nav.mjs';
import fs from 'node:fs';
import { test, expect } from '@playwright/test';
import { login, putDb, readDb, resetBoard, serveFirebaseSdk, sharedPath, uidOf } from './helpers/board-login.mjs';

// 「操作の記録」を、本番と同じ保存規則と合成アカウントで確認する。
const PROJECT = 'demo-task-kanri', ROOM = 'test-audit-v707', NOW = Date.UTC(2027, 0, 5), DAY = 86400000;
const PRODUCTION = /https:\/\/[^/]*(?:firebaseio\.com|firebasedatabase\.app)\//i;
test.skip(process.env.WORK_BOARD_FIREBASE_E2E !== '1', 'requires the isolated Firebase emulators');
test.use({ storageState: { cookies: [], origins: [] } });
const RULES = JSON.parse(fs.readFileSync(new URL('../firebase-rules.json', import.meta.url), 'utf8'));
const useRules = rules => fetch(`http://127.0.0.1:9000/.settings/rules.json?ns=${PROJECT}`, { method: 'PUT', headers: { Authorization: 'Bearer owner' }, body: JSON.stringify(rules) }).then(response => expect(response.ok).toBe(true));
const audit = async () => Object.values(await readDb(`roomsV2/${ROOM}/audit`) || {}).sort((a, b) => a.at - b.at).map(({ name, action, target, detail }) => [name, action, target, ...(detail ? [detail] : [])]);
const task = title => ({ title, status: '未着手', assignee: '編集', category: 'PC', priority: '中', description: '', createdBy: '編集', createdAt: NOW, updatedAt: NOW, revision: 1 });
test.beforeEach(async () => {
  await resetBoard(ROOM, { 管理: 'admin', 編集: 'editor', 閲覧: 'viewer' });
  await putDb(sharedPath(ROOM), {
    meta: { roomName: '合成の部署', users: ['管理', '編集', '閲覧'], categories: ['PC'] }, tasks: { t1: task('消す仕事'), t2: task('残す仕事') },
    businessMemos: { m1: { title: '消すメモ', body: 'x', category: 'メモ', createdAt: NOW, updatedAt: NOW, revision: 1 } }
  });
});
test.afterEach(() => useRules(RULES));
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
  await page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true && window.WorkBoardPaletteBridge?.readSnapshot().connectionMode === 'remote-online' && document.documentElement.dataset.modernOriginReady === 'true', null, { timeout: 30_000 });
}
const shot = async (page, name) => { if (process.env.SHOT) { await page.waitForTimeout(250); await page.screenshot({ path: `${process.env.SHOT}/${name}.png` }); } };
const dispatch = (page, command) => page.evaluate(value => { const now = window.WorkBoardPaletteBridge.readSnapshot(); return window.WorkBoardPaletteBridge.dispatch({ ...value, ownerRoom: now.roomId, ownerUser: now.currentUser }); }, command);

test('消す前に記録し、記録できなければ消さない', async ({ page }) => {
  await visit(page, '編集');
  await expect.poll(async () => Object.keys(await readDb(`${sharedPath(ROOM)}/numbering/ids`) || {}).length).toBe(2);
  await page.waitForFunction(() => window.WorkBoardPaletteBridge.readSnapshot().tasks.every(item => item.number));
  const blocked = structuredClone(RULES);
  blocked.rules.roomsV2.$board.audit.$id['.write'] = false;
  await useRules(blocked);
  expect((await dispatch(page, { type: 'task.delete', id: 't1', revision: 1 })).ok).toBe(false);
  expect(await readDb(`${sharedPath(ROOM)}/tasks/t1/title`)).toBe('消す仕事');
  await useRules(RULES);
  expect((await dispatch(page, { type: 'task.delete', id: 't1', revision: 1 })).ok).toBe(true);
  expect(await readDb(`${sharedPath(ROOM)}/tasks/t1`)).toBeNull();
  const [[name, action, target], ...rest] = await audit();
  expect([name, action, rest.length]).toEqual(['編集', 'delete.task', 0]);
  expect(target).toMatch(/^#\d+$/);
});

test('消せなかったときは、行われなかったことも残る', async ({ page }) => {
  await visit(page, '編集');
  const blocked = structuredClone(RULES);
  await page.waitForFunction(() => window.WorkBoardPaletteBridge.readSnapshot().tasks.every(item => item.number));
  blocked.rules.roomsV2.$board.shared['.write'] = false;
  await useRules(blocked);
  expect((await dispatch(page, { type: 'task.delete', id: 't1', revision: 1 })).ok).toBe(false);
  await expect.poll(audit).toHaveLength(2);
  expect((await audit())[1].slice(1)).toEqual(['delete.task', expect.stringMatching(/^#/), 'failed']);
});

for (const width of [1366, 390]) test(`${width}px：権限の変更と書き出しが残り、管理者が絞って確かめ、古い分を整理できる`, async ({ page }) => {
  await page.setViewportSize({ width, height: 860 });
  await putDb(`roomsV2/${ROOM}/audit/old`, { at: Date.now() - 400 * DAY, uid: uidOf('編集'), name: '編集', action: 'delete.memo', target: 'm0' });
  await visit(page, '管理');
  await page.evaluate(() => window.WorkBoardAccount.openPeople());
  await page.getByLabel('閲覧の権限').selectOption('editor');
  await expect.poll(audit).toHaveLength(2);
  expect((await audit())[1]).toEqual(['管理', 'member.role', '閲覧', '閲覧者→編集者']);
  await page.keyboard.press('Escape');

  await page.evaluate(() => { const mount = document.querySelector('#modernOriginRoot').shadowRoot || document; mount.querySelector('[data-route="tools"]').click(); });
  await page.locator('[data-action="tool-tab"][data-value="settings"]').click();
  await page.locator('[data-action="audit-open"]').click();
  const dialog = page.locator('#originAuditDialog');
  await expect(dialog.locator('tbody tr')).toHaveCount(1);
  await expect(dialog.locator('tbody tr')).toContainText('権限を変更');
  let saved = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'CSVで書き出す' }).click();
  await saved;
  await expect(dialog.locator('tbody tr')).toHaveCount(2);
  await dialog.getByLabel('種類').selectOption('export');
  await expect(dialog.locator('tbody tr')).toHaveCount(1);
  await dialog.getByLabel('種類').selectOption('');
  await shot(page, `audit-${width}`);
  await dialog.getByLabel('期間').selectOption('0');
  await expect(dialog.locator('tbody tr')).toHaveCount(3);
  saved = page.waitForEvent('download');
  await dialog.getByRole('button', { name: '1年より古い1件を整理' }).click();
  await saved;
  await expect.poll(() => readDb(`roomsV2/${ROOM}/audit/old`)).toBeNull();
  await expect(dialog.getByRole('button', { name: /より古い/ })).toBeHidden();
  expect((await audit()).at(-1).slice(1)).toEqual(['audit.purge', '1件']);
  expect(JSON.stringify(await readDb(`roomsV2/${ROOM}/audit`))).not.toMatch(/仕事|消すメモ/);
});

test('管理者でない人には、記録の画面を出さない', async ({ page }) => {
  await visit(page, '編集');
  await openRoute(page,null,'tools');
  await page.locator('[data-action="tool-tab"][data-value="settings"]').click();
  await expect(page.locator('[data-group="groups"]')).toBeVisible();
  await expect(page.locator('[data-group="audit"]')).toHaveCount(0);
});
