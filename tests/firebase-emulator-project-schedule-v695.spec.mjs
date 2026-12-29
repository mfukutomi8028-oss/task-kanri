import { test, expect } from '@playwright/test';
import { login, putDb, readDb, resetBoard, serveFirebaseSdk, sharedPath } from './helpers/board-login.mjs';

// 前提の線、日程の連動、マイルストーンの締めを、2人が同時に使う場面で、本番と同じ保存規則で確認する。
const PROJECT = 'demo-task-kanri', ROOM = 'test-project-planning-v695';
const PRODUCTION = /https:\/\/[^/]*(?:firebaseio\.com|firebasedatabase\.app)\//i;

test.skip(process.env.WORK_BOARD_FIREBASE_E2E !== '1', 'requires the isolated Firebase emulators');
test.use({ storageState: { cookies: [], origins: [] } });

const base = { status: '対応中', assignee: '管理', priority: '中', category: 'PC', dueDate: '', revision: 1, createdAt: 1, updatedAt: 1, projectId: 'p1' };
const MILESTONES = { m1: { name: '第1期', startDate: '2026-01-05', dueDate: '2026-01-30', done: false }, m2: { name: '第2期', startDate: '2026-02-02', dueDate: '2026-02-27', done: false } };
test.beforeEach(async () => {
  await resetBoard(ROOM, { 管理: 'admin', 編集: 'editor', 閲覧: 'viewer' });
  await putDb(sharedPath(ROOM), { meta: { roomName: '合成の部署', users: ['管理', '編集', '閲覧'], categories: ['PC', 'その他'] },
    projects: { p1: { name: '合成の端末', color: 'teal', revision: 1, createdAt: 1, updatedAt: 1, milestones: MILESTONES } },
    tasks: Object.fromEntries([['t1', '2026-01-09'], ['t2', '2026-01-16'], ['t3', '2026-01-23']].map(([id, dueDate]) => [id, { ...base, id, title: `合成タスク${id}`, dueDate, milestoneId: 'm1' }])) });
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

const deps = () => readDb(`${sharedPath(ROOM)}/workflowV148/dependencies`);
async function openGantt(root) {
  await root.locator('.side-list [data-action="project-open"]').filter({ hasText: '合成の端末' }).click();
  await root.locator('[data-action="project-tab"][data-value="tasks"]').click();
  await root.locator('[data-action="project-layout"][data-value="gantt"]').click();
  await expect(root.locator('.gantt-task')).toHaveCount(3);
}

test('結んだ線は相手の画面にも届き、延ばした日程は後ろと一緒に1回で保存する', async ({ page, browser }) => {
  const root = await openBoard(page, '編集'), other = await newPage(browser), viewer = await openBoard(other, '閲覧');
  await openGantt(root); await openGantt(viewer);
  const at = async locator => { const box = await locator.boundingBox(); return [box.x + box.width / 2, box.y + box.height / 2]; };
  await root.locator('[data-bar="t1"]').scrollIntoViewIfNeeded();
  await root.locator('[data-bar="t1"]').hover();
  await page.mouse.move(...await at(root.locator('[data-bar="t1"] .gantt-link'))); await page.mouse.down();
  await page.mouse.move(...await at(root.locator('[data-row="t2"] .gantt-name')), { steps: 6 }); await page.mouse.up();
  await expect.poll(deps).toEqual({ t2: { t1: true } });
  await expect(viewer.locator('.gantt-links path')).toHaveCount(1);
  await expect(viewer.locator('.gantt-link')).toHaveCount(0);

  await root.locator('[data-bar="t1"]').focus();
  await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight'); await page.keyboard.press('Enter');
  await expect(root.locator('.shift-list li')).toHaveCount(1);
  // 一覧を見ている間に、ほかの人が後ろのタスクを変えた
  await putDb(`${sharedPath(ROOM)}/tasks/t2`, { ...(await tasks()).t2, title: '変えた題名', revision: 2 });
  await expect.poll(() => page.evaluate(() => window.WorkBoardPaletteBridge.readSnapshot().tasks.find(task => task.id === 't2').title)).toBe('変えた題名');
  await root.getByRole('button', { name: '後ろも一緒に動かす' }).click();
  await expect(root.locator('#originToast')).toContainText('他の端末の更新と重なった');
  expect((await tasks()).t1.dueDate, '片方だけが動くことはない').toBe('2026-01-09');
  await root.locator('[data-bar="t1"]').focus();
  await page.keyboard.press('ArrowRight'); await page.keyboard.press('Enter');
  await root.getByRole('button', { name: '後ろも一緒に動かす' }).click();
  await expect.poll(async () => Object.values(await tasks()).map(task => task.dueDate)).toEqual(['2026-01-10', '2026-01-17', '2026-01-23']);
});

test('マイルストーンの締めは残りの移動と1回で保存し、古い画面と閲覧者からは締められない', async ({ page, browser }) => {
  await openBoard(page, '編集');
  const other = await newPage(browser);
  await openBoard(other, '閲覧');
  const close = { type: 'milestone.close', id: 'p1', revision: 1, milestoneId: 'm1', to: 'm2', endedAt: '2026-01-30' };
  expect((await send(other, close)).ok).toBe(false);
  expect(await send(page, { ...close, to: 'm1' })).toMatchObject({ ok: false, error: 'invalid-input' });
  expect((await send(page, close)).ok).toBe(true);
  expect(Object.values(await tasks()).map(task => [task.milestoneId, task.revision])).toEqual([['m2', 2], ['m2', 2], ['m2', 2]]);
  const saved = await project();
  expect([saved.revision, saved.name, saved.milestones.m1.done, saved.milestones.m2.done]).toEqual([2, '合成の端末', true, false]);
  expect(saved.milestones.m1.result).toMatchObject({ endedAt: '2026-01-30', total: 3, done: 0, moved: 3, movedTo: '第2期', by: '編集' });
  expect(await send(page, close)).toMatchObject({ ok: false, error: 'revision-or-relation-mismatch' });
  await expect.poll(() => other.evaluate(() => window.WorkBoardPaletteBridge.readSnapshot().projects[0].milestones.m1.result?.moved)).toBe(3);
});
