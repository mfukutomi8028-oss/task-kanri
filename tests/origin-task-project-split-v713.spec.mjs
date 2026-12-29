import { test, expect } from '@playwright/test';

// 「タスク」「プロジェクト一覧」「1つのプロジェクト」の役割と、同じ部品のボード・まとめて変更を、端末内だけの合成データで確認する。
async function open(page, width = 1366) {
  await page.setViewportSize({ width, height: width < 771 ? 800 : 900 });
  await page.addInitScript(() => {
    Object.defineProperty(window, 'firebaseConfig', { configurable: true, get: () => null, set() {} });
    localStorage.setItem('systemTaskRoomId', 'split-synthetic');
    localStorage.setItem('systemTaskUser', '田中');
    localStorage.setItem('system-task-users:split-synthetic', JSON.stringify(['田中', '佐藤']));
    localStorage.setItem('workBoardFallbackDisplay', 'modern');
  });
  await page.goto('/?room=split-synthetic');
  await page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true && document.documentElement.dataset.modernOriginReady === 'true');
  await page.evaluate(async () => {
    const bridge = window.WorkBoardPaletteBridge, { roomId, currentUser, today } = bridge.readSnapshot(), day = count => window.WorkBoardProjectCore.addDays(today, count);
    const send = command => bridge.dispatch({ ownerRoom: roomId, ownerUser: currentUser, ...command });
    for (const [name, titles] of [['端末の更新', ['台数を確認する', '見積もりを比べる']], ['研修の準備', ['会場を決める', '資料を作る']]]) {
      await send({ type: 'project.start', categories: ['合成'], values: { name, color: 'teal', milestones: { m1: { name: `${name}の準備`, startDate: day(0), dueDate: day(9) } } },
        tasks: titles.map((title, index) => ({ title, category: '合成', milestoneId: 'm1', startDate: day(0), dueDate: day(index + 2), assignee: '田中' })) });
    }
    const made = await bridge.dispatch({ type: 'task.create', ownerRoom: roomId, ownerUser: currentUser, assignee: currentUser, revision: 0, status: '未着手', category: bridge.readSnapshot().categories[0], title: '所属のないタスク',
      description: '', requester: '', tags: '', checklist: '', checklistDone: [], priority: '中', dueDate: day(1), dueTime: '', pinned: false });
    if (!made?.ok) throw new Error(`task.create ${made?.error}`);
  });
  return page.locator('#modernOriginRoot');
}
const read = (page, title) => page.evaluate(name => {
  const { tasks, projects } = window.WorkBoardPaletteBridge.readSnapshot(), task = tasks.find(item => item.title === name), project = projects.find(item => item.id === task.projectId);
  return { id: task.id, status: task.status, completed: task.completed, project: project?.name || '', milestone: project?.milestones[task.milestoneId]?.name || '' };
}, title);
const side = async (root, name) => { if (await root.locator('#sideToggle').isVisible()) await root.locator('#sideToggle').click(); await root.locator('.side-list [data-action="project-open"]').filter({ hasText: name }).click(); };
const layout = (root, name) => root.locator(`[data-action="project-layout"][data-value="${name}"]`).click();
const inProject = async (root, name) => { await side(root, name); await root.locator('[data-action="project-tab"][data-value="tasks"]').click(); };

test('プロジェクト一覧は計画を比べるだけの画面で、タスクの一覧・ボード・ガントチャートを持たない', async ({ page }) => {
  const root = await open(page);
  await side(root, 'プロジェクト一覧');
  await expect(root.locator('h1')).toHaveText('プロジェクト一覧');
  await expect(root.locator('[data-action="project-tab"],[data-action="project-layout"]')).toHaveCount(0);
  await expect(root.locator('#workspace')).toContainText('端末の更新');
  await expect(root.locator('#workspace')).toContainText('研修の準備');
  await root.locator('#workspace .page-help').click();
  await expect(root.locator('#originGuideDialog')).toContainText('「プロジェクト一覧」の使い方');
  await page.keyboard.press('Escape');
  await root.locator('#workspace [data-action="project-open"]').filter({ hasText: '研修の準備' }).first().click();
  await expect(root.locator('h1')).toHaveText('研修の準備');
  await expect(root.locator('.project-tabs [data-action="project-tab"]')).toHaveText(['ホーム', 'タスク', 'マイルストーン', '資料', '設定']);
});

test('タスクとプロジェクトは、同じ名前の表示を同じ順に並べ、ボードも同じ操作ができる', async ({ page }) => {
  const root = await open(page), names = ['一覧', 'ボード', 'ガントチャート'];
  await root.locator('#desktopNav [data-route="tasks"]').click();
  await expect(root.locator('[data-action="task-layout"]')).toHaveText(names);
  await root.locator('[data-action="task-layout"][data-value="board"]').click();
  const lanes = await root.locator('[data-lane]').evaluateAll(list => list.map(item => item.dataset.lane));
  const first = await read(page, '台数を確認する'), parts = card => card.locator('button,select,input').evaluateAll(list => list.map(item => item.dataset.action));
  const shared = await parts(root.locator(`[data-card="${first.id}"]`));
  await root.locator(`[data-card="${first.id}"]`).dragTo(root.locator('[data-lane="対応中"]'));
  await expect.poll(async () => (await read(page, '台数を確認する')).status).toBe('対応中');

  await inProject(root, '端末の更新');
  await expect(root.locator('[data-action="project-layout"]')).toHaveText(names);
  await layout(root, 'board');
  expect(await root.locator('[data-lane]').evaluateAll(list => list.map(item => item.dataset.lane))).toEqual(lanes);
  expect(await parts(root.locator(`[data-card="${first.id}"]`))).toEqual(shared);
  await expect(root.locator('[data-card]')).toHaveCount(2);
  // 列の「＋」は、その状態と、開いているプロジェクトで始まる
  await root.locator('[data-lane="対応中"] .origin-lane-add').click();
  await expect(root.locator('#editForm [name=status]')).toHaveValue('対応中');
  await root.locator('#editForm [name=title]').fill('列から足す');
  await root.locator('#sheet .sheet-foot .primary-button').click();
  await expect.poll(() => page.evaluate(() => window.WorkBoardPaletteBridge.readSnapshot().tasks.some(item => item.title === '列から足す'))).toBe(true);
  expect(await read(page, '列から足す')).toMatchObject({ status: '対応中', project: '端末の更新' });
});

test('まとめて変更で、プロジェクトとマイルストーンを移し、元に戻せる', async ({ page }) => {
  const root = await open(page), loose = await read(page, '所属のないタスク');
  await root.locator('#desktopNav [data-route="tasks"]').click();
  await root.locator(`[data-action="bulk-toggle"][data-id="${loose.id}"]`).check();
  await root.locator('#workspace [data-action="bulk-edit"]').click();
  const dialog = root.locator('#originBulkReviewDialog');
  await dialog.locator('[name="projectId"]').selectOption({ label: '研修の準備' });
  await dialog.locator('[name="milestoneId"]').selectOption({ label: '研修の準備の準備' });
  await dialog.locator('#originBulkReviewConfirm').click();
  await expect.poll(async () => (await read(page, '所属のないタスク')).project).toBe('研修の準備');
  expect((await read(page, '所属のないタスク')).milestone).toBe('研修の準備の準備');
  await root.locator('#originDoneNotice [data-done-undo]').click();
  await expect.poll(async () => (await read(page, '所属のないタスク')).project).toBe('');
});

test('プロジェクトの一覧から状態の変更と完了ができ、「タスク」へ同じプロジェクトの条件で移れる', async ({ page }) => {
  const root = await open(page), task = await read(page, '会場を決める');
  await inProject(root, '研修の準備');
  await root.locator(`#projectTaskList [data-action="task-inline-status"][data-id="${task.id}"]`).selectOption('確認待ち');
  await expect.poll(async () => (await read(page, '会場を決める')).status).toBe('確認待ち');
  page.on('dialog', dialog => dialog.accept(''));
  await root.locator(`#projectTaskList [data-action="task-done"][data-id="${task.id}"]`).click();
  await expect.poll(async () => (await read(page, '会場を決める')).completed).toBe(true);
  await root.locator('#workspace [data-action="project-search"]').click();
  await expect(root.locator('h1')).toHaveText('タスク');
  await expect(root.locator('.condition-bar')).toContainText('研修の準備');
  await expect(root.locator('.origin-task-collection .item-row')).toHaveCount(1);
  // 一覧はプロジェクトごとにもまとめられる
  await root.locator('[data-action="task-reset"]').click();
  await root.locator('#groupSelect').selectOption('project');
  await expect(root.locator('.origin-task-group-toggle strong')).toHaveText(['端末の更新', '研修の準備', 'プロジェクトなし']);
});

for (const width of [320, 390]) test(`${width}px：タスク一覧の1件は低く、どの表示も横にはみ出さない`, async ({ page }) => {
  const root = await open(page, width), fits = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await root.locator('#mobileNav [data-route="tasks"]').click();
  const box = await root.locator('.origin-task-layout-list .item-row').first().boundingBox();
  if (width === 390) { expect(box.height).toBeLessThan(120); expect(box.y).toBeLessThan(520); }
  await fits();
  await inProject(root, '端末の更新');
  for (const name of ['list', 'board', 'gantt']) { await layout(root, name); await fits(); }
  await side(root, 'プロジェクト一覧');
  await fits();
});
