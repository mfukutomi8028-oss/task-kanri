import { openSettings } from './helpers/origin-nav.mjs';
import { test, expect } from '@playwright/test';

// 受信箱のまとめ・あとで確認・期限のお知らせを、端末内だけの合成データで確認する。
const ROOM = 'test-notice-list';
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
const addTask = (page, title, dueDate) => page.evaluate(async ({ title, dueDate }) => {
  const bridge = window.WorkBoardPaletteBridge, { roomId, currentUser } = bridge.readSnapshot();
  const result = await bridge.dispatch({ type: 'task.create', ownerRoom: roomId, ownerUser: currentUser, revision: 0, title, status: '未着手', assignee: '田中', category: 'PC', priority: '中', description: '', requester: '', tags: '', dueDate, dueTime: '' });
  if (!result?.ok) throw new Error(result?.error);
}, { title, dueDate });
const badge = root => root.locator('#originInboxBadge');

for (const width of [1366, 390]) test(`${width}px：同じタスクの未読を1行にまとめ、まとめて既読にする`, async ({ page }) => {
  const root = await open(page, { width });
  for (const id of ['a', 'b', 'c']) await arrive(page, id, 'comment', 'コメントが付きました');
  await arrive(page, 'd', 'mention', '@メンションされました');
  await expect(badge(root)).toHaveText('4');
  await root.locator('#originInboxButton').click();
  const group = root.locator('[data-inbox-id^="group:"]');
  await expect(root.locator('.origin-inbox-item')).toHaveCount(2);
  await expect(group).toContainText('コメント3件');
  await expect(badge(root), 'まとめても未読の数は同じ').toHaveText('4');
  await group.getByRole('button', { name: '内訳を見る' }).click();
  await expect(group.locator('.origin-inbox-members li')).toHaveCount(3);
  await expect(group.getByRole('button', { name: '内訳を閉じる' })).toBeFocused();
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/group-${width}.png` });
  expect(await root.locator('#originInboxDialog').evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await group.getByRole('button', { name: 'まとめて既読にする' }).click();
  await expect(group).toHaveCount(0);
  await expect(badge(root)).toHaveText('1');
  await expect(root.locator('.origin-inbox-item')).toHaveCount(4);
});

for (const width of [1366, 390]) test(`${width}px：あとで確認にすると隠れ、選んだ時刻に未読で戻る`, async ({ page }) => {
  const root = await open(page, { width });
  await arrive(page, 'a', 'assign', '担当になりました');
  await arrive(page, 'b', 'mention', '@メンションされました');
  await root.locator('#originInboxButton').click();
  const assigned = root.locator('[data-inbox-id="a"]');
  await assigned.getByRole('button', { name: 'あとで確認' }).click();
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/later-${width}.png` });
  await assigned.getByRole('button', { name: '1時間後' }).click();
  await expect(assigned).toHaveCount(0);
  await expect(badge(root)).toHaveText('1');
  await root.locator('[data-action="origin-inbox-read-all"]').click();
  await expect(badge(root)).toBeHidden();
  const list = root.getByRole('button', { name: '見る', exact: true });
  await list.click();
  await expect(root.locator('.origin-inbox-later-list li')).toContainText('11:00');
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/later-list-${width}.png` });

  await page.reload();
  await page.waitForFunction(() => document.documentElement.dataset.modernOriginReady === 'true');
  await expect(badge(root), '読み込み直しても隠れたまま').toBeHidden();
  await page.clock.fastForward('01:01:00');
  await expect(badge(root)).toHaveText('1');
});

test('あとで確認にしたものを、すぐに戻せる', async ({ page }) => {
  const root = await open(page);
  await arrive(page, 'a', 'assign', '担当になりました');
  await root.locator('#originInboxButton').click();
  await root.locator('[data-inbox-id="a"]').getByRole('button', { name: 'あとで確認' }).click();
  await root.locator('[data-inbox-id="a"]').getByRole('button', { name: '来週の月曜' }).click();
  await root.getByRole('button', { name: '見る', exact: true }).click();
  await root.getByRole('button', { name: '今すぐ戻す' }).click();
  await expect(root.locator('[data-inbox-id="a"]')).toBeVisible();
  await expect(badge(root)).toHaveText('1');
});

test('期限のお知らせは夕方に1回だけ出て、期限を直すと内容が変わる', async ({ page }) => {
  const root = await open(page, { time: '2027-01-15T16:50:00' });
  const cards = page.locator('#workBoardReminderCenter article');
  await addTask(page, '点検', '2027-01-16');
  await addTask(page, '報告', '2027-01-16');
  await expect(cards).toHaveCount(0);
  await page.clock.fastForward('11:00');
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText('明日が期限のタスクが2件あります');
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/due.png` });
  await page.evaluate(async () => {
    const bridge = window.WorkBoardPaletteBridge, snapshot = bridge.readSnapshot(), task = snapshot.tasks.find(item => item.title === '点検');
    const result = await bridge.dispatch({ ...task, type: 'task.update', ownerRoom: snapshot.roomId, ownerUser: snapshot.currentUser, dueDate: '2027-01-20', tags: '' });
    if (!result?.ok) throw new Error(result?.error);
  });
  await expect(cards).toContainText('明日が期限のタスクが1件あります');
  await cards.getByRole('button', { name: /^開く/ }).click();
  await expect(root.locator('#originTasksHeading')).toBeVisible();
  await expect(root.locator('#workspace')).toContainText('報告');
  await expect(root.locator('#workspace')).not.toContainText('点検');
  await expect(cards).toHaveCount(0);
  await page.reload();
  await page.waitForFunction(() => document.documentElement.dataset.modernOriginReady === 'true');
  await page.clock.fastForward('30:00');
  await expect(cards, '同じ日に2回は出ない').toHaveCount(0);
});

test('期限のお知らせは時刻を変えられ、受け取らない設定にもできる', async ({ page }) => {
  const root = await open(page, { width: 390, time: '2027-01-15T16:50:00' });
  await addTask(page, '点検', '2027-01-16');
  const settings = async () => { await openSettings(root); await root.locator('#originNoticeSettingsButton').click(); return root.locator('#noticeSettingsDialog'); };
  let dialog = await settings();
  await dialog.locator('[name="evening"]').fill('16:55');
  if (process.env.SHOT) { await dialog.locator('[name="evening"]').scrollIntoViewIfNeeded(); await page.screenshot({ path: `${process.env.SHOT}/due-settings.png` }); }
  expect(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await dialog.getByRole('button', { name: '保存' }).click();
  const cards = page.locator('#workBoardReminderCenter article');
  await page.clock.fastForward('06:00');
  await expect(cards).toHaveCount(1);
  dialog = await settings();
  await dialog.getByLabel('タスクの期限を受け取る', { exact: true }).uncheck();
  await expect(dialog.locator('[name="evening"]')).toBeDisabled();
  await dialog.getByRole('button', { name: '保存' }).click();
  await expect(cards).toHaveCount(0);
});

test('閉じている間に届いた期限のお知らせを押すと、その日が期限の自分のタスクが開く', async ({ page }) => {
  const root = await open(page, { time: '2027-01-15T09:00:00' });
  await addTask(page, '点検', '2027-01-16'); await addTask(page, '報告', '2027-01-20');
  const address = new URL(page.url());
  address.searchParams.set('open', 'due.2027-01-16');
  await page.goto(address.href);
  await expect(root.locator('#originTasksHeading')).toBeVisible();
  await expect(root.locator('#workspace')).toContainText('点検');
  await expect(root.locator('#workspace')).not.toContainText('報告');
  expect(new URL(page.url()).searchParams.has('open')).toBe(false);
});
