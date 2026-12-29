// Ver.685: 状態名・明暗・日時入力・業務の選択・お知らせ・検索の完了区分。
import { test, expect } from '@playwright/test';

const ROOM = 'usability-v685';

async function open(page, { width = 1440, height = 900, clock } = {}) {
  await page.setViewportSize({ width, height });
  if (clock) await page.clock.install({ time: new Date(clock) });
  await page.route('**/*', route => new URL(route.request().url()).origin === 'http://127.0.0.1:4173'
    ? route.continue() : route.abort('blockedbyclient'));
  await page.addInitScript(room => {
    Object.defineProperty(window, 'firebaseConfig', { configurable: true, get() { return null; }, set() {} });
    window.__notifications = [];
    window.Notification = class {
      static permission = 'granted';
      static async requestPermission() { return 'granted'; }
      constructor(title, options) { window.__notifications.push({ title, ...options }); this.closed = false; window.__lastNotification = this; }
      close() { this.closed = true; }
    };
    if (localStorage.getItem('systemTaskUser')) return;
    localStorage.setItem('systemTaskUser', '福冨');
    localStorage.setItem('systemTaskRoomId', room);
    localStorage.removeItem('workBoardFallbackDisplay');
  }, ROOM);
  await load(page);
  return page.locator('#modernOriginRoot');
}
async function load(page) {
  await page.goto(`/?room=${ROOM}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true
    && document.documentElement.dataset.modernOriginReady === 'true', undefined, { timeout: 30000 });
}
const addTask = (page, values) => page.evaluate(async values => {
  const bridge = window.WorkBoardPaletteBridge, s = bridge.readSnapshot();
  const result = await bridge.dispatch({ type: 'task.create', ownerRoom: s.roomId, ownerUser: s.currentUser, assignee: s.currentUser,
    revision: 0, status: '未着手', category: s.categories[0], title: '', description: '', requester: '', tags: '', checklist: '', checklistDone: [],
    priority: '中', dueDate: '', dueTime: '', pinned: false, ...values });
  if (!result?.ok) throw new Error('task.create ' + result?.error);
  return bridge.readSnapshot().tasks.find(task => task.title === values.title).id;
}, values);
const addSchedule = (page, title, startAt, endAt) => page.evaluate(async ({ title, startAt, endAt }) => {
  const bridge = window.WorkBoardPaletteBridge, s = bridge.readSnapshot();
  const result = await bridge.dispatch({ type: 'schedule.create', id: '', revision: 0, ownerRoom: s.roomId, ownerUser: s.currentUser,
    values: { title, startAt, endAt, assignee: s.currentUser, category: s.categories[0], relatedTaskId: '', location: '会議室', memo: '' } });
  if (!result?.ok) throw new Error('schedule.create ' + result?.error);
}, { title, startAt, endAt });
const notices = page => page.locator('#workBoardReminderCenter');

for (const width of [1440, 1100, 390]) test(`状態名が途切れない（${width}px）`, async ({ page }) => {
  const root = await open(page, { width });
  await addTask(page, { title: '業者回答の確認', status: '確認待ち' });
  await root.locator(width < 771 ? '#mobileNav [data-route="tasks"]' : '#desktopNav [data-route="tasks"]').click();
  const status = root.locator('.origin-task-inline-status').first();
  await expect(status).toBeVisible();
  const fits = await status.evaluate(node => {
    const style = getComputedStyle(node), context = document.createElement('canvas').getContext('2d');
    context.font = style.font;
    // 右端の矢印ぶん（18px）も含めて収まること。
    return context.measureText('確認待ち').width + parseFloat(style.paddingLeft) + Math.max(18, parseFloat(style.paddingRight)) <= node.clientWidth;
  });
  expect(fits).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('ライト／ダークは再読込後も続き、カラーを選び直すとその明暗に従う', async ({ page }) => {
  const root = await open(page);
  await root.locator('#originSettingsToggle').click();
  await root.locator('#themeBtn').click();
  await expect(root).toHaveAttribute('data-theme', 'dark');
  await load(page);
  await expect(root).toHaveAttribute('data-theme', 'dark');
  await root.locator('#originSettingsToggle').click();
  await root.locator('#originColorSelect').selectOption('mint');
  await expect(root).toHaveAttribute('data-theme', 'light');
  await load(page);
  await expect(root).toHaveAttribute('data-theme', 'light');
});

test('予定の日時は数字を続けて打て、開始を変えると終了も同じ長さで動く', async ({ page }) => {
  const root = await open(page);
  await root.locator('#createBtn').click();
  await root.locator('#createMenu [data-kind="events"]').click();
  const form = root.locator('#editForm[data-kind="events"]'), start = form.locator('[name="startAt"]'), end = form.locator('[name="endAt"]');
  const length = async () => (Date.parse(await end.inputValue()) - Date.parse(await start.inputValue())) / 60000;
  const before = await length();
  await form.locator('.date-segment-datetime-v127').first().locator('input:not([name])').first().click();
  await page.keyboard.type('202612310930');
  await expect(start).toHaveValue('2026-12-31T09:30');
  expect(await length()).toBe(before);
  await form.locator('[name="title"]').fill('年末の点検');
  await root.locator('button[form="editForm"]').click();
  await expect(form).toHaveCount(0);
  expect(await page.evaluate(() => new Date(window.WorkBoardPaletteBridge.readSnapshot().schedules.at(-1).startAt).getTime()))
    .toBe(await page.evaluate(() => new Date('2026-12-31T09:30').getTime()));
});

test('検索は未完了だけを先に出し、完了のみ・全表示へ切り替えられる', async ({ page }) => {
  const root = await open(page);
  await addTask(page, { title: '点検 進行中' });
  await addTask(page, { title: '点検 終了分', status: '完了' });
  await root.locator('#originSearchInput').fill('点検');
  const results = root.locator('#searchResults');
  await expect(results).toContainText('点検 進行中');
  await expect(results).not.toContainText('点検 終了分');
  const choose = value => results.locator(`[data-action="search-completion"][data-value="${value}"]`).click();
  await choose('done');
  await expect(results).toContainText('点検 終了分');
  await expect(results).not.toContainText('点検 進行中');
  await choose('all');
  await expect(results).toContainText('点検 終了分');
  await expect(results).toContainText('点検 進行中');
});

test('業務の選択画面も未完了が先で、完了したものへ切り替えられる', async ({ page }) => {
  const root = await open(page);
  await addTask(page, { title: '更新作業 今回' });
  const done = await addTask(page, { title: '更新作業 前回', status: '完了' });
  await root.locator('#createBtn').click();
  await root.locator('#createMenu [data-kind="events"]').click();
  await root.locator('[data-action="related-task-pick"]').click();
  const picker = root.locator('.origin-task-picker'), choices = picker.locator('.origin-task-picker-choice');
  await picker.locator('input[type="search"]').fill('更新作業');
  await expect(choices).toHaveCount(1);
  await expect(choices).toContainText('今回');
  await picker.locator('[data-completion="finished"]').click();
  await picker.locator(`.origin-task-picker-choice[data-task-id="${done}"]`).click();
  await expect(root.locator('#editForm [name="relatedTaskId"]')).toHaveValue(done);
});

test('予定のお知らせは確認するまで残り、開く・再通知・再読込に対応する', async ({ page }) => {
  const root = await open(page, { clock: '2026-12-28T10:00:00' });
  await addSchedule(page, '医療安全委員会', '2026-12-28T10:20', '2026-12-28T11:00');
  const card = notices(page).locator('article');
  await expect(card).toHaveCount(0);
  await page.clock.fastForward(5 * 60 * 1000 + 1000);
  await expect(card).toHaveCount(1);
  await expect(card).toContainText('医療安全委員会');
  await expect(card).toContainText('あと15分で始まります');
  expect(await page.evaluate(() => window.__notifications)).toMatchObject([{ title: '予定：医療安全委員会', requireInteraction: true }]);

  // 時間がたっても消えず、残り時間が変わる。再読込しても残り、Windows通知は繰り返さない。
  await page.clock.fastForward(3 * 60 * 1000);
  await expect(card).toContainText('あと12分で始まります');
  await load(page);
  await page.clock.runFor(2000);
  await expect(card).toHaveCount(1);
  expect(await page.evaluate(() => window.__notifications.length)).toBe(0);

  await card.getByRole('button', { name: /5分後に再通知/ }).click();
  await expect(notices(page)).toBeHidden();
  await page.clock.fastForward(5 * 60 * 1000 + 1000);
  await expect(card).toBeVisible();
  expect(await page.evaluate(() => window.__notifications.length)).toBe(1);

  // 通知の本体を押しても、いまのOrigin画面で開く。
  await page.evaluate(() => window.__lastNotification.onclick());
  await expect(root.locator('#panelHeading')).toHaveText('医療安全委員会');
  await expect(notices(page)).toBeHidden();
  await load(page);
  await page.clock.runFor(2000);
  await expect(card).toHaveCount(0);
});

test('席を外して開始を過ぎた予定も、終了までは気づける', async ({ page }) => {
  await open(page, { clock: '2026-12-28T10:00:00' });
  await addSchedule(page, '定例会議', '2026-12-28T10:30', '2026-12-28T11:00');
  await page.clock.setFixedTime(new Date('2026-12-28T10:40:00'));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(notices(page).locator('article')).toContainText('始まっています');
  expect(await page.evaluate(() => window.__notifications.length)).toBe(0);
});

test('スマートフォンでは、お知らせが出ていても詳細を閉じられる', async ({ page }) => {
  const root = await open(page, { width: 390, height: 844, clock: '2026-06-15T10:10:00+09:00' });
  await addSchedule(page, '定例会議', '2026-06-15T10:00:00+09:00', '2026-06-15T10:45:00+09:00');
  await expect(notices(page).locator('article')).toHaveCount(1);
  await root.locator('#mobileNav [data-route="calendar"]').click();
  await root.locator('.agenda-entry').first().evaluate(node => node.click());
  await root.locator('#sheet .sheet-close').click();
  await expect(root.locator('#sheet')).toBeHidden();
  await expect(notices(page).locator('article')).toHaveCount(1);
});

test('確認リマインダーは「確認した」で保存先でも確認済みになる', async ({ page }) => {
  await open(page, { width: 390, height: 844 });
  const id = await addTask(page, { title: '業者へ電話' });
  await page.evaluate(id => window.WorkBoardWorkflowV152.writeReminder(id, { at: Date.now() - 1000, note: '回答を確認' }), id);
  const card = notices(page).locator('article');
  await expect(card).toContainText('業者へ電話');
  await expect(card).toContainText('回答を確認');
  const box = await notices(page).boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  await card.getByRole('button', { name: /確認した/ }).click();
  await expect(notices(page)).toBeHidden();
  expect(await page.evaluate(id => window.WorkBoardWorkflowV152.reminderFor(id), id)).toBeFalsy();
});

test('設定で通知の状態が分かり、試せる', async ({ page }) => {
  const root = await open(page);
  await root.locator('#originSettingsToggle').click();
  await expect(root.locator('#originNotificationStatus')).toContainText('通知はオン');
  await root.locator('#originNotificationButton').click();
  expect(await page.evaluate(() => window.__notifications.at(-1))).toMatchObject({ title: 'お知らせのテスト', requireInteraction: true });
});

test('予備の画面では、開いているダイアログの上でもお知らせを操作できる', async ({ page }) => {
  await open(page);
  await page.evaluate(() => localStorage.setItem('workBoardFallbackDisplay', 'classic'));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true, undefined, { timeout: 30000 });
  const id = await addTask(page, { title: '回答待ちの案件' });
  await page.evaluate(() => document.getElementById('scheduleDialog').showModal());
  await page.evaluate(id => window.WorkBoardWorkflowV152.writeReminder(id, { at: Date.now() - 1000, note: '' }), id);
  await notices(page).getByRole('button', { name: /5分後に再通知/ }).click();
  await expect(notices(page)).toBeHidden();
});
