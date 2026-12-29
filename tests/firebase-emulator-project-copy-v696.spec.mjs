import { test, expect } from '@playwright/test';
import { login, putDb, readDb, resetBoard, serveFirebaseSdk, sharedPath } from './helpers/board-login.mjs';

// 仕事量の目安、プロジェクトの複製、共有のテンプレートを、本番と同じ保存規則で2人から確認する。
const PROJECT = 'demo-task-kanri', ROOM = 'test-project-copy-v696';
const PRODUCTION = /https:\/\/[^/]*(?:firebaseio\.com|firebasedatabase\.app)\//i;

test.skip(process.env.WORK_BOARD_FIREBASE_E2E !== '1', 'requires the isolated Firebase emulators');
test.use({ storageState: { cookies: [], origins: [] } });

test.beforeEach(async () => {
  await resetBoard(ROOM, { 管理: 'admin', 編集: 'editor' });
  const task = (id, values) => ({ id, title: `合成${id}`, status: '完了', assignee: '管理', priority: '中', category: 'PC', projectId: 'p1', actual: 3, revision: 1, createdAt: 1, updatedAt: 1, ...values });
  await putDb(sharedPath(ROOM), { meta: { roomName: '合成の部署', users: ['管理', '編集'], categories: ['PC'] },
    projects: { p1: { name: '合成の計画', color: 'teal', revision: 1, createdAt: 1, milestones: { m1: { name: '準備', dueDate: '2027-01-15' } } } },
    tasks: { t1: task('t1', { milestoneId: 'm1', dueDate: '2027-01-12' }), t2: task('t2', { parentId: 't1', dueDate: '2027-01-13' }) },
    workflowV148: { dependencies: { t2: { t1: true } } } });
});

async function openBoard(page, name) {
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
  return page.locator('#modernOriginRoot');
}
const newPage = async browser => (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
const templates = child => readDb(`roomsV2/${ROOM}/projectTemplates/${child}`);
const shared = () => readDb(sharedPath(ROOM));

test('複製とテンプレートは1回の保存で関係ごと作られ、テンプレートはもう1人も使える', async ({ page, browser }) => {
  const editor = await openBoard(page, '編集'), otherPage = await newPage(browser), admin = await openBoard(otherPage, '管理');
  await editor.locator('.side-list [data-action="project-open"]').filter({ hasText: '合成の計画' }).click();
  await editor.locator('[data-action="project-tab"][data-value="settings"]').click();
  await editor.locator('[data-template-form] button').click();
  await expect.poll(async () => Object.keys(await templates('index') || {}).length).toBe(1);
  const template = JSON.parse(Object.values(await templates('body'))[0]);
  expect(template.tasks.map(task => 'assignee' in task)).toEqual([false, false]);
  await editor.locator('[data-action="start-copy"]').click();
  await editor.locator('#startName').fill('合成の複製');
  await editor.locator('[data-start-form] .primary-button').click();
  await expect(editor.locator('h1')).toHaveText('合成の複製');
  const check = async (name, by) => {
    const data = await shared(), [id, project] = Object.entries(data.projects).find(([, item]) => item.name === name), tasks = Object.values(data.tasks).filter(task => task.projectId === id);
    const first = tasks.find(task => task.title === '合成t1'), second = tasks.find(task => task.title === '合成t2');
    expect([tasks.length, first.status, first.assignee, second.parentId, Object.keys(project.milestones)]).toEqual([2, '未着手', by, first.id, [first.milestoneId]]);
    expect(first.actual || 0).toBe(0);
    expect(data.workflowV148.dependencies[second.id]).toEqual({ [first.id]: true });
  };
  await check('合成の複製', '編集');
  // もう1人が、共有のテンプレートから作る
  await admin.locator('#sideProjects [data-action="project-new"]').first().click();
  await admin.locator('#workspace [data-action="start-open"]').click();
  await expect(admin.locator('.start-own li')).toContainText('編集が保存');
  await admin.locator('[data-action="start-own"]').click();
  await admin.locator('#startName').fill('合成の3つ目');
  await admin.locator('[data-start-form] .primary-button').click();
  await expect(admin.locator('h1')).toHaveText('合成の3つ目');
  await check('合成の3つ目', '管理');
  expect((await shared()).workflowV148.dependencies.t2).toEqual({ t1: true });
});

test('1週間に使える時間は、もう1人の画面にも届く', async ({ page, browser }) => {
  const otherPage = await newPage(browser), open = async (target, name) => {
    const root = await openBoard(target, name);
    await root.locator('#desktopNav [data-route="tools"]').click();
    await root.locator('[data-action="tool-tab"][data-value="report"]').click();
    await root.locator('[data-action="load-page"][data-value="load"]').click();
    return root;
  };
  const editor = await open(page, '編集'), admin = await open(otherPage, '管理');
  await editor.locator('[data-load-hours] summary').click();
  await editor.locator('#loadHoursForm input[name="編集"]').fill('32');
  await editor.locator('#loadHoursForm .primary-button').click();
  await expect(admin.locator('.load-table')).toContainText('週32時間');
  expect((await shared()).meta.weekHours).toEqual([{ name: '編集', hours: 32 }]);
});
