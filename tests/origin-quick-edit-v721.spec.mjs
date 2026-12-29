// Ver.721: 詳細を開いたまま、期限・担当・状態・優先度を変える。期限の早選び。
import { test, expect } from '@playwright/test';

const ROOM = 'quick-edit-v721';
async function open(page, { width = 1366, height = 900 } = {}) {
  await page.setViewportSize({ width, height });
  await page.clock.setFixedTime(new Date('2029-12-31T09:00:00+09:00'));
  await page.route('**/*', route => new URL(route.request().url()).origin === 'http://127.0.0.1:4173'
    ? route.continue() : route.abort('blockedbyclient'));
  await page.addInitScript(room => {
    Object.defineProperty(window, 'firebaseConfig', { configurable: true, get() { return null; }, set() {} });
    if (localStorage.getItem('systemTaskUser')) return;
    localStorage.setItem('systemTaskUser', '福冨');
    localStorage.setItem('systemTaskRoomId', room);
    localStorage.removeItem('workBoardFallbackDisplay');
  }, ROOM);
  await page.goto(`/?room=${ROOM}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true
    && document.documentElement.dataset.modernOriginReady === 'true', undefined, { timeout: 30000 });
  return page.locator('#modernOriginRoot');
}
const send = (page, command) => page.evaluate(async command => {
  const bridge = window.WorkBoardPaletteBridge, s = bridge.readSnapshot();
  const result = await bridge.dispatch({ ownerRoom: s.roomId, ownerUser: s.currentUser, assignee: s.currentUser, category: s.categories[0], ...command });
  if (!result?.ok) throw new Error(`${command.type} ${result?.error}`);
}, command);
const addTask = (page, values) => send(page, { type: 'task.create', revision: 0, status: '未着手', description: '', requester: '', tags: '', checklist: '', checklistDone: [],
  priority: '中', dueDate: '', dueTime: '', pinned: false, ...values });
const task = page => page.evaluate(() => { const t = window.WorkBoardPaletteBridge.readSnapshot().tasks[0]; return { priority: t.priority, status: t.status, dueDate: t.dueDate, dueTime: t.dueTime || '' }; });
async function openDetail(page, root) {
  await root.locator('[data-route="tasks"]:visible').first().click();
  await root.locator('#workspace .item-row .item-name').first().click();
  await expect(root.locator('.origin-task-facts')).toBeVisible();
}

test('詳細のまま、優先度と状態を変えられ、直後なら戻せる', async ({ page }) => {
  const root = await open(page);
  await addTask(page, { title: '電話機の交換', dueDate: '2030-01-10' });
  await openDetail(page, root);
  await root.locator('[data-fact="priority"]').selectOption('高');
  await expect.poll(async () => (await task(page)).priority).toBe('高');
  await expect(root.locator('[data-fact="priority"]')).toBeFocused();
  await root.locator('#originDoneNotice').getByRole('button', { name: '元に戻す' }).click();
  await expect.poll(async () => (await task(page)).priority).toBe('中');
  await expect(root.locator('[data-fact="priority"]')).toHaveValue('中');
  await root.locator('[data-fact="status"]').selectOption('対応中');
  await expect.poll(async () => (await task(page)).status).toBe('対応中');
  await expect(root.locator('.origin-task-facts')).toBeVisible();
});

test('期限は早選びか、数字の入力で変えられる。Escでは変えない', async ({ page }) => {
  const root = await open(page);
  await addTask(page, { title: '電話機の交換', dueDate: '2030-01-10', dueTime: '15:00' });
  await openDetail(page, root);
  const openDue = () => root.locator('[data-fact-open]').click();
  for (const [name, date] of [['明日', '2030-01-01'], ['来週の月曜', '2030-01-07'], ['月末', '2029-12-31']]) {
    await openDue();
    await root.locator('[data-fact-due]').getByRole('button', { name, exact: true }).click();
    await expect.poll(async () => (await task(page)).dueDate).toBe(date);
    expect((await task(page)).dueTime).toBe('15:00');
    await expect(root.locator('[data-fact-open]')).toBeFocused();
  }
  await openDue();
  await page.keyboard.type('20300228');
  await page.keyboard.press('Escape');
  await expect(root.locator('[data-fact-due]')).toHaveCount(0);
  await expect(root.locator('.origin-task-facts')).toBeVisible();
  expect((await task(page)).dueDate).toBe('2029-12-31');
  await openDue();
  await page.keyboard.type('20300228');
  await root.getByRole('button', { name: '期限を保存' }).click();
  await expect.poll(async () => (await task(page)).dueDate).toBe('2030-02-28');
  await openDue();
  await root.locator('[data-fact-due]').getByRole('button', { name: 'なし', exact: true }).click();
  await expect.poll(async () => task(page)).toMatchObject({ dueDate: '', dueTime: '' });
  await root.locator('#originDoneNotice').getByRole('button', { name: '元に戻す' }).click();
  await expect.poll(async () => task(page)).toMatchObject({ dueDate: '2030-02-28', dueTime: '15:00' });
});

test('タスクの登録画面でも早選びが使える', async ({ page }) => {
  const root = await open(page, { width: 390, height: 844 });
  await addTask(page, { title: '電話機の交換' });
  await openDetail(page, root);
  await root.locator('.sheet [data-action="edit"]').first().click();
  await root.locator('#editForm .date-picks').getByRole('button', { name: '3日後' }).click();
  await expect(root.locator('#editForm [name="due"]')).toHaveValue('2030-01-03');
  await root.locator('button[form="editForm"]').click();
  await expect.poll(async () => (await task(page)).dueDate).toBe('2030-01-03');
});
