import { test, expect } from '@playwright/test';

// マイルストーンの締めと繰り越しを、端末内だけの合成データで確認する。
async function open(page, { width = 1366, height = 900 } = {}) {
  await page.setViewportSize({ width, height });
  page.on('dialog', dialog => void dialog.accept());
  await page.addInitScript(() => {
    Object.defineProperty(window, 'firebaseConfig', { configurable: true, get: () => null, set() {} });
    localStorage.setItem('systemTaskRoomId', 'test-close');
    localStorage.setItem('systemTaskUser', '田中');
    localStorage.setItem('system-task-users:test-close', JSON.stringify(['田中']));
  });
  await page.goto('/?room=test-close');
  await page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true && document.documentElement.dataset.modernOriginReady === 'true');
  await page.evaluate(async () => {
    const bridge = window.WorkBoardPaletteBridge;
    const send = values => { const { roomId, currentUser } = bridge.readSnapshot(); return bridge.dispatch({ ownerRoom: roomId, ownerUser: currentUser, ...values }); };
    const at = days => new Date(Date.parse(bridge.readSnapshot().today) + days * 864e5).toISOString().slice(0, 10);
    const project = await send({ type: 'project.save', values: { name: '端末の入れ替え', color: 'teal', milestones: { m1: { name: '第1期', startDate: at(-10), dueDate: at(-1), done: false }, m2: { name: '第2期', startDate: at(1), dueDate: at(20), done: false } } } });
    for (const [title, due, status] of [['納品', -6, '完了'], ['設定', -3, '未着手'], ['立会い', -1, '対応中']]) {
      const made = await send({ type: 'task.create', revision: 0, title, status: '未着手', assignee: '田中', category: 'PC', priority: '中', description: '', requester: '', tags: '', checklist: '', checklistDone: [],
        dueDate: at(due), dueTime: '', pinned: false, projectId: project.id, milestoneId: 'm1', estimate: 2 });
      if (!made.ok) throw new Error(JSON.stringify(made));
      if (status === '完了') await send({ type: 'task.complete', id: made.id });
      else if (status !== '未着手') await send({ type: 'task.plan', items: [{ id: made.id, revision: bridge.readSnapshot().tasks.find(task => task.id === made.id).revision, patch: { status } }] });
    }
  });
  const root = page.locator('#modernOriginRoot');
  if (await root.locator('#sideToggle').isVisible()) await root.locator('#sideToggle').click();
  await root.locator('.side-list [data-action="project-open"]').filter({ hasText: '端末の入れ替え' }).click();
  await root.locator('[data-action="project-tab"][data-value="milestones"]').first().click();
  return root;
}
const milestoneOf = page => page.evaluate(() => Object.fromEntries(window.WorkBoardPaletteBridge.readSnapshot().tasks.map(task => [task.title, task.milestoneId])));
const step = (root, name) => root.locator('.project-step').filter({ hasText: name });

for (const width of [1366, 390]) test(`${width}px：残りを次へ移して終え、結果とグラフが残る`, async ({ page }) => {
  const root = await open(page, { width });
  await root.locator('#projectChart').selectOption('m1');
  const line = () => root.locator('.burndown').getAttribute('data-burndown').then(JSON.parse).then(points => points.map(({ date, plan, actual }) => [date, plan, actual]));
  const before = await line();
  await step(root, '第1期').locator('[data-action="milestone-done"]').click();
  const form = root.locator('[data-project-form="close"]');
  await expect(form).toContainText('完了 1件・残り 2件');
  await expect(form.locator('.step-left li')).toHaveCount(2);
  await expect(form.locator('select[name="to"]')).toHaveValue('m2');
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/close-${width}.png` });
  await form.getByRole('button', { name: '終了にする' }).click();
  await expect(step(root, '第1期').locator('.step-result')).toContainText('1/3件');
  await expect(step(root, '第1期').locator('.step-result')).toContainText('予定より1日遅れ');
  await expect(step(root, '第1期').locator('.step-result')).toContainText('2件を「第2期」へ移動');
  expect(await milestoneOf(page)).toEqual({ 納品: 'm1', 設定: 'm2', 立会い: 'm2' });
  expect(await line(), '過去の線は繰り越しで変わらない').toEqual(before);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/closed-${width}.png`, fullPage: true });
  // 再開すると結果は消え、移したタスクはそのまま残る
  await step(root, '第1期').locator('[data-action="milestone-done"]').click();
  await expect(root.locator('.step-result')).toHaveCount(0);
  expect((await milestoneOf(page)).設定).toBe('m2');
});

test('残りをマイルストーンから外して終えられ、先の日付は受け付けない', async ({ page }) => {
  const root = await open(page);
  await step(root, '第1期').locator('[data-action="milestone-done"]').click();
  const form = root.locator('[data-project-form="close"]');
  await form.locator('select[name="to"]').selectOption('');
  await form.evaluate(box => { box.elements.endedAt.value = '2099-01-01'; box.elements.endedAt.dispatchEvent(new Event('input', { bubbles: true })); });
  await form.getByRole('button', { name: '終了にする' }).click();
  await expect(form.locator('[role=alert]')).toContainText('今日までの日付');
  await expect(form.locator('select[name="to"]')).toHaveValue('');
  await form.getByRole('button', { name: 'やめる' }).click();
  await step(root, '第1期').locator('[data-action="milestone-done"]').click();
  await form.locator('select[name="to"]').selectOption('');
  await form.getByRole('button', { name: '終了にする' }).click();
  await expect(root.locator('.step-result')).toContainText('マイルストーンから外しました');
  expect(await milestoneOf(page)).toEqual({ 納品: 'm1', 設定: '', 立会い: '' });
});
