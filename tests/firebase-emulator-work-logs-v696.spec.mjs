import { test, expect } from '@playwright/test';
import { login, putDb, readDb, resetBoard, serveFirebaseSdk, sharedPath, uidOf } from './helpers/board-login.mjs';

// 作業時間の記録と合計を、本番と同じ保存規則で複数の人から確認する。
const PROJECT = 'demo-task-kanri', ROOM = 'test-work-logs-v696';
const PRODUCTION = /https:\/\/[^/]*(?:firebaseio\.com|firebasedatabase\.app)\//i;

test.skip(process.env.WORK_BOARD_FIREBASE_E2E !== '1', 'requires the isolated Firebase emulators');
test.use({ storageState: { cookies: [], origins: [] } });

test.beforeEach(async () => {
  await resetBoard(ROOM, { 管理: 'admin', 編集: 'editor', 閲覧: 'viewer' });
  await putDb(sharedPath(ROOM), { meta: { roomName: '合成の部署', users: ['管理', '編集', '閲覧'] },
    tasks: { t1: { id: 't1', title: '合成タスク', status: '未着手', assignee: '', priority: '中', category: 'PC', dueDate: '', actual: 1, revision: 1, createdAt: 1, updatedAt: 1 } } });
});

async function openTask(page, name) {
  page.on('dialog', dialog => void dialog.accept());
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
  const root = page.locator('#modernOriginRoot');
  await root.locator('#desktopNav [data-route="tasks"]').click();
  await root.locator('#workspace .item-name[data-id="t1"]').click();
  return root.locator('#originWorkLog');
}
const newPage = async browser => (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
const total = () => readDb(`roomsV2/${ROOM}/workTotals/t1`);
async function record(section, time, note = '') {
  await section.locator('[data-action="worklog-new"]').click();
  await section.locator('[name="time"]').fill(time);
  await section.locator('[name="note"]').fill(note);
  await section.locator('.primary-button').click();
  await expect(section.locator('#workLogForm')).toHaveCount(0);
}

test('2人の記録が互いの画面に届いて合計に足され、直せるのは本人と管理者だけ', async ({ page, browser }) => {
  const editor = await openTask(page, '編集'), admin = await openTask(await newPage(browser), '管理'), viewer = await openTask(await newPage(browser), '閲覧');
  await Promise.all([record(editor, '1.5', '現地調査'), record(admin, '30分')]);
  for (const section of [editor, admin, viewer]) {
    await expect(section).toContainText('合計 3時間');
    await expect(section.locator('[data-work-log]')).toHaveCount(2);
  }
  expect(await total()).toBe(120);
  expect((await readDb(sharedPath(ROOM))).tasks.t1).toMatchObject({ actual: 1, revision: 1 });
  expect(Object.values(await readDb(`roomsV2/${ROOM}/worklogs`)).map(log => log.uid).sort()).toEqual([uidOf('編集'), uidOf('管理')].sort());
  await expect(editor.locator('[data-action="worklog-edit"]')).toHaveCount(1);
  await expect(admin.locator('[data-action="worklog-edit"]')).toHaveCount(2);
  await expect(viewer.locator('button')).toHaveCount(0);
  // 本人が直している間に管理者が先に直すと、古い内容では上書きしない
  const mine = section => section.locator('[data-work-log]').filter({ hasText: '現地調査' });
  await mine(editor).locator('[data-action="worklog-edit"]').click();
  await mine(admin).locator('[data-action="worklog-edit"]').click();
  await admin.locator('[name="time"]').fill('2');
  await admin.locator('.primary-button').click();
  await expect.poll(total).toBe(150);
  await expect(mine(editor)).toContainText('2時間');
  await editor.locator('[name="time"]').fill('3');
  await editor.locator('.primary-button').click();
  await expect(editor.getByRole('alert')).toContainText('ほかの端末で先に変わった');
  expect(await total()).toBe(150);
  await editor.locator('.primary-button').click();
  await expect.poll(total).toBe(210);
  await mine(editor).locator('[data-action="worklog-delete"]').click();
  await expect.poll(total).toBe(30);
  await expect(viewer).toContainText('合計 1時間30分');
  const month = await page.evaluate(async () => (await window.WorkBoardTaskWorkLogs.between('2000-01-01', '2099-12-31')).map(log => log.minutes));
  expect(month).toEqual([30]);
});
