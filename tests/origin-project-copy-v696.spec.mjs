import { test, expect } from '@playwright/test';

// プロジェクトの複製と自作のテンプレートを、端末内だけの合成データで確認する。
async function open(page, { width = 1366, height = 900 } = {}) {
  await page.setViewportSize({ width, height });
  page.on('dialog', dialog => void dialog.accept());
  await page.clock.setFixedTime(new Date('2027-01-13T10:00:00'));
  await page.addInitScript(() => {
    Object.defineProperty(window, 'firebaseConfig', { configurable: true, get: () => null, set() {} });
    localStorage.setItem('systemTaskRoomId', 'test-copy');
    localStorage.setItem('systemTaskUser', '田中');
    localStorage.setItem('system-task-users:test-copy', JSON.stringify(['田中', '佐藤']));
    localStorage.removeItem('workBoardFallbackDisplay');
  });
  await page.goto('/?room=test-copy');
  const ready = () => page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true && document.documentElement.dataset.modernOriginReady === 'true');
  await ready();
  const made = await page.evaluate(() => {
    const bridge = window.WorkBoardPaletteBridge, { roomId, currentUser } = bridge.readSnapshot();
    return bridge.dispatch({ type: 'project.start', ownerRoom: roomId, ownerUser: currentUser, categories: ['合成'],
      values: { name: '端末の入れ替え', color: 'teal', statuses: [{ name: '見積中', color: 'amber' }], fields: { f1: { name: '台数', type: 'number', order: 1 } }, milestones: { m1: { name: '準備', startDate: '2027-01-11', dueDate: '2027-01-15' } } },
      tasks: [{ key: 'a', title: '台数を確認する', category: '合成', milestoneId: 'm1', startDate: '2027-01-11', dueDate: '2027-01-13', fields: { f1: 12 }, assignee: '佐藤', estimate: 3 },
        { key: 'b', title: '写真を撮る', category: '合成', milestoneId: 'm1', parentKey: 'a', dueDate: '2027-01-14', checklist: [{ text: '表', done: true }] },
        { key: 'c', title: '発注する', category: '合成', needs: ['a'], dueDate: '2027-01-22' }] });
  });
  expect(made.ok).toBe(true);
  return { root: page.locator('#modernOriginRoot'), ready };
}
// 関係を件名で表した、保存後の姿
const shape = (page, name) => page.evaluate(projectName => {
  const { projects, tasks } = window.WorkBoardPaletteBridge.readSnapshot(), project = projects.find(item => item.name === projectName), starts = window.WorkBoardOriginStartBridge.readSnapshot(), title = id => tasks.find(item => item.id === id)?.title || '';
  return project && { statuses: project.statuses.map(item => item.name), fields: Object.values(project.fields).map(item => item.name),
    tasks: tasks.filter(task => task.projectId === project.id).sort((a, b) => '台写発'.indexOf(a.title[0]) - '台写発'.indexOf(b.title[0])).map(task => [task.title, task.status, task.assignee, starts[task.id]?.date || '', task.dueDate, title(task.parentId), project.milestones[task.milestoneId]?.name || '',
      window.WorkBoardWorkflowV152.depIds(task.id).map(title).join(), Object.values(task.fields).join(), task.checklist.filter(item => item.done).length]) };
}, name);
async function settings(page, root, name) {
  if (page.viewportSize().width < 771) await root.locator('#sideToggle').click();
  await root.locator('.side-list [data-action="project-open"]').filter({ hasText: name }).first().click();
  await root.locator('[data-action="project-tab"][data-value="settings"]').click();
}
// 準備がすべて終わると左のメニューから消えるため、新しいプロジェクトの画面から開く。
async function guide(root) {
  await root.locator('#sideProjects [data-action="project-new"]').first().click();
  await root.locator('#workspace [data-action="start-open"]').click();
}
const setStart = (root, value) => root.locator('[data-start-form] input[name="startDate"]').evaluate((input, date) => { input.value = date; input.dispatchEvent(new Event('change', { bubbles: true })); }, value);

for (const width of [1366, 390]) test(`${width}px：日付をずらして複製し、関係を保つ`, async ({ page }) => {
  const { root } = await open(page, { width });
  await settings(page, root, '端末の入れ替え');
  if (process.env.SHOT) await root.locator('[data-template-form]').scrollIntoViewIfNeeded().then(() => page.screenshot({ path: `${process.env.SHOT}/copy-set-${width}.png` }));
  await root.locator('[data-action="start-copy"]').click();
  const form = root.locator('[data-start-form]');
  await expect(form.locator('#startName')).toHaveValue('端末の入れ替え（複製）');
  await setStart(root, '2027-04-01');
  // 1月13日→4月3日（土）→5日（月）、14日→4日（日）→5日
  await expect(form.locator('.start-preview')).toContainText('台数を確認する4月1日（木）〜4月5日（月）');
  await form.getByLabel(/元の担当者のままにする/).check();
  await form.getByLabel(/そのままにする（外すと、次の働く日へ/).check();
  await expect(form.locator('.start-preview')).toContainText('〜4月3日（土）');
  await form.getByLabel(/そのままにする（外すと、次の働く日へ/).uncheck();
  await form.locator('#startName').fill('来年度の入れ替え');
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/copy-${width}.png` });
  await form.locator('.primary-button').click();
  await expect(root.locator('h1')).toHaveText('来年度の入れ替え');
  expect(await shape(page, '来年度の入れ替え')).toEqual({ statuses: ['見積中'], fields: ['台数'], tasks: [
    ['台数を確認する', '未着手', '佐藤', '2027-04-01', '2027-04-05', '', '準備', '', '12', 0],
    ['写真を撮る', '未着手', '田中', '', '2027-04-05', '台数を確認する', '準備', '', '', 0],
    ['発注する', '未着手', '田中', '', '2027-04-12', '', '', '台数を確認する', '', 0]] });
  expect((await shape(page, '端末の入れ替え')).tasks[0][4], '元は変わらない').toBe('2027-01-13');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('テンプレートとして残し、読み込み直してから使い、消せる', async ({ page }) => {
  const { root, ready } = await open(page);
  await settings(page, root, '端末の入れ替え');
  await root.locator('[data-template-form] input').fill('端末更新の型');
  await root.locator('[data-template-form] button').click();
  await expect.poll(() => page.evaluate(() => window.WorkBoardProjectTemplates.list().then(list => list.map(item => [item.name, item.count])))).toEqual([['端末更新の型', 3]]);
  await page.reload(); await ready();
  await guide(root);
  await expect(root.locator('.start-own li')).toContainText('タスク3件・田中が保存');
  await root.locator('[data-action="start-own"]').click();
  await expect(root.locator('[data-start-form]')).not.toContainText('元の担当者');
  await setStart(root, '2027-02-01');
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/own.png`, fullPage: true });
  await root.locator('#startName').fill('2月の更新');
  await root.locator('[data-start-form] .primary-button').click();
  await expect(root.locator('h1')).toHaveText('2月の更新');
  expect((await shape(page, '2月の更新')).tasks.map(row => [row[0], row[2], row[4], row[5], row[7]])).toEqual([['台数を確認する', '田中', '2027-02-03', '', ''], ['写真を撮る', '田中', '2027-02-04', '台数を確認する', ''], ['発注する', '田中', '2027-02-12', '', '台数を確認する']]);
  await guide(root);
  await root.locator('[data-action="start-own-delete"]').click();
  await expect(root.locator('.start-own li')).toHaveCount(0);
});
