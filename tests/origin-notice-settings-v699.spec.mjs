import { test, expect } from '@playwright/test';

// 受け取るお知らせの設定を、端末内だけの合成データで確認する。
const ROOM = 'test-notices';
async function open(page, { width = 1366, height = 900, time = '2027-01-15T10:00:00' } = {}) {
  await page.setViewportSize({ width, height });
  await page.clock.install({ time: new Date(time) });
  await page.route('**/*', route => new URL(route.request().url()).origin === 'http://127.0.0.1:4173' ? route.continue() : route.abort('blockedbyclient'));
  await page.addInitScript(room => {
    Object.defineProperty(window, 'firebaseConfig', { configurable: true, get: () => null, set() {} });
    window.__notifications = [];
    window.Notification = class { static permission = 'granted'; static async requestPermission() { return 'granted'; } constructor(title, options) { window.__notifications.push({ title, ...options }); } close() {} };
    localStorage.setItem('systemTaskRoomId', room);
    localStorage.setItem('systemTaskUser', '田中');
    localStorage.setItem(`system-task-users:${room}`, JSON.stringify(['田中', '佐藤']));
    localStorage.removeItem('workBoardFallbackDisplay');
  }, ROOM);
  await page.goto(`/?room=${ROOM}`);
  await page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true && document.documentElement.dataset.modernOriginReady === 'true');
  await page.evaluate(async () => {
    const bridge = window.WorkBoardPaletteBridge, { roomId, currentUser } = bridge.readSnapshot();
    const result = await bridge.dispatch({ type: 'task.create', ownerRoom: roomId, ownerUser: currentUser, revision: 0, title: '配線の確認', status: '未着手', assignee: '田中', category: 'PC', priority: '中', description: '', requester: '', tags: '', checklist: '', checklistDone: [], dueDate: '', dueTime: '', pinned: false });
    if (!result?.ok) throw new Error(result?.error);
  });
  return page.locator('#modernOriginRoot');
}
const arrive = (page, id, type, title) => page.evaluate(({ id, type, title }) => {
  const flow = window.WorkBoardWorkflowV152, taskId = window.WorkBoardPaletteBridge.readSnapshot().tasks[0].id;
  return flow.writeInboxEvent('田中', id, { taskId, type, title, body: '配線の確認', actor: '佐藤', createdAt: Date.now() });
}, { id, type, title });
const notified = page => page.evaluate(() => window.__notifications.map(item => item.title));
async function settings(root) {
  await root.locator('#originSettingsToggle').click();
  await root.locator('#originNoticeSettingsButton').click();
  await expect(root.locator('#noticeSettingsDialog')).toBeVisible();
  return root.locator('#noticeSettingsDialog');
}

for (const width of [1366, 390]) test(`${width}px：受け取らない種類は隠れ、戻すとまた出る`, async ({ page }) => {
  const root = await open(page, { width });
  await arrive(page, 'a', 'status', '状態が変更されました');
  await arrive(page, 'b', 'mention', '@メンションされました');
  const badge = root.locator('#originInboxBadge');
  await expect(badge).toHaveText('2');
  expect(await notified(page), '設定を変えるまで、PCの通知は増えない').toEqual([]);

  const dialog = await settings(root);
  await expect(dialog.getByLabel('メンション・返信を受け取る')).toBeDisabled();
  await dialog.getByLabel('状態の変更を受け取る').uncheck();
  await expect(dialog.getByLabel('状態の変更をPCの通知でも知らせる')).toBeDisabled();
  await dialog.getByLabel('担当になったときをPCの通知でも知らせる').check();
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/notice-${width}.png` });
  expect(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await dialog.getByRole('button', { name: '保存' }).click();
  await expect(dialog).toBeHidden();
  await expect(badge).toHaveText('1');

  await arrive(page, 'c', 'assign', '担当になりました');
  await arrive(page, 'd', 'status', '状態が変更されました');
  await expect.poll(() => notified(page)).toEqual(['担当になりました']);
  await page.reload();
  await page.waitForFunction(() => document.documentElement.dataset.modernOriginReady === 'true');
  await expect(badge).toHaveText('2');
  expect(await notified(page), '読み込み直しても、もう一度は鳴らさない').toEqual([]);

  await root.locator('#originInboxButton').click();
  await expect(root.locator('.origin-inbox-muted')).toContainText('未読が2件');
  await expect(root.locator('.origin-inbox-item')).toHaveCount(2);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/notice-inbox-${width}.png` });
  await root.locator('[data-action="origin-inbox-read-all"]').click();
  await expect(root.locator('.origin-inbox-muted'), '隠しているものは、まとめて既読にしない').toContainText('未読が2件');
  await root.locator('.origin-inbox-muted button').click();
  await dialog.getByLabel('状態の変更を受け取る').check();
  await dialog.getByRole('button', { name: '保存' }).click();
  await expect(root.locator('.origin-inbox-muted')).toHaveCount(0);
  await expect(badge).toHaveText('2');
});

test('止める時間は、PCの通知を出さず受信箱に残す', async ({ page }) => {
  const root = await open(page, { time: '2027-01-15T21:50:00' });
  const dialog = await settings(root);
  await dialog.getByLabel('担当になったときをPCの通知でも知らせる').check();
  await dialog.getByLabel('毎日、決めた時間は止める').check();
  await dialog.getByLabel('終わる時刻').fill('22:00');
  await dialog.getByRole('button', { name: '保存' }).click();
  await expect(dialog.getByRole('alert')).toContainText('違う時刻');
  await dialog.getByLabel('終わる時刻').fill('07:00');
  await dialog.getByRole('button', { name: '保存' }).click();
  await expect(dialog).toBeHidden();
  await arrive(page, 'a', 'assign', '担当になりました');
  await expect.poll(() => notified(page)).toEqual(['担当になりました']);
  await page.clock.setFixedTime(new Date('2027-01-15T22:05:00'));
  await arrive(page, 'b', 'assign', '担当が増えました');
  await expect(root.locator('#originInboxBadge')).toHaveText('2');
  expect(await notified(page)).toEqual(['担当になりました']);
});
