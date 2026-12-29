import { expect, test } from '@playwright/test';

const ROOM = 'calendar-v804', USER = '福冨';

async function open(page, { width = 1366, height = 900 } = {}) {
  await page.setViewportSize({ width, height });
  await page.route('**/*', route => new URL(route.request().url()).origin === 'http://127.0.0.1:4173' ? route.continue() : route.abort());
  // 2030年1月9日は水曜日。14日が成人の日。
  await page.clock.setFixedTime(new Date('2030-01-09T10:00:00+09:00'));
  await page.addInitScript(({ room, user }) => {
    Object.defineProperty(window, 'firebaseConfig', { configurable: true, get() { return null; }, set() {} });
    localStorage.setItem('systemTaskUser', user); localStorage.setItem('systemTaskRoomId', room); localStorage.removeItem('workBoardFallbackDisplay');
  }, { room: ROOM, user: USER });
  await page.goto(`/?room=${ROOM}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.documentElement.dataset.modernOriginReady === 'true');
  return page.locator('#modernOriginRoot');
}
const add = (page, title, startAt, endAt, extra = {}) => page.evaluate(async values => {
  const bridge = window.WorkBoardPaletteBridge, now = bridge.readSnapshot();
  const result = await bridge.dispatch({ ownerRoom: now.roomId, ownerUser: now.currentUser, type: 'schedule.create', revision: 0, clashShown: true, values: { assignee: now.currentUser, category: now.categories[0], relatedTaskId: '', location: '', memo: '', ...values } });
  if (!result?.ok) throw new Error(JSON.stringify(result));
}, { title, startAt, endAt, ...extra });
const read = (page, title) => page.evaluate(title => window.WorkBoardPaletteBridge.readSnapshot().schedules.filter(item => item.title === title).map(item => [item.startAt, item.endAt].map(at => window.WorkBoardCalendarLayout.localInput(new Date(at)))), title);
async function calendar(root, mode) {
  await root.locator('[data-route="calendar"]:visible').first().click();
  await root.locator(`[data-action="calendar-view"][data-value="${mode}"]`).click();
}
async function drag(page, from, x, y) {
  // 上下の端に近いと自動で流れるので、真ん中に置いてから動かす。
  await from.evaluate(item => item.scrollIntoView({ block: 'center' }));
  const box = await from.boundingBox(), at = { x: box.x + Math.min(20, box.width / 2), y: box.y + box.height / 2 };
  await page.mouse.move(at.x, at.y); await page.mouse.down();
  await page.mouse.move(at.x + x / 2, at.y + y / 2, { steps: 4 }); await page.mouse.move(at.x + x, at.y + y, { steps: 4 });
}

test('月の表示では、日をまたぐ予定が帯になり、入りきらない分は件数で示す', async ({ page }) => {
  const root = await open(page);
  await add(page, '出張', '2030-01-08T00:00', '2030-01-10T23:59');
  for (const hour of ['09', '11', '13']) await add(page, `予定${hour}`, `2030-01-09T${hour}:00`, `2030-01-09T${hour}:30`);
  await calendar(root, 'month');
  await expect(root.locator('.period')).toHaveText('2030年1月');
  await expect(root.locator('.cal-item', { hasText: '出張' })).toHaveAttribute('style', /grid-column:2\/span 3/);
  await expect(root.locator('.cal-more')).toHaveText('ほか1件');
  await expect(root.locator('.cal-date[data-date="2030-01-14"]')).toContainText('成人の日');
  await root.locator('[data-action="week-next"]').click();
  await expect(root.locator('.period')).toHaveText('2030年2月');
  await root.locator('[data-action="pick-today"]').click();
  await root.locator('.cal-more').click();
  await expect(root.locator('.cal-day .cal-item')).toHaveCount(3);
  await expect(root.locator('.cal-top .cal-item')).toContainText('出張');
});

test('週の表示では、重なる予定が横に並び、つまんで日時を変えて取り消せる', async ({ page }) => {
  const root = await open(page);
  await add(page, '会議', '2030-01-09T10:00', '2030-01-09T11:00');
  await add(page, '来客', '2030-01-09T10:30', '2030-01-09T11:30');
  await calendar(root, 'week');
  const meeting = root.locator('.cal-day .cal-item', { hasText: '会議' }), guest = root.locator('.cal-day .cal-item', { hasText: '来客' });
  const [left, right] = [await meeting.boundingBox(), await guest.boundingBox()];
  expect(left.x + left.width).toBeLessThanOrEqual(right.x + 1);
  const column = await root.locator('.cal-day').first().boundingBox();
  await drag(page, meeting, column.width, 48); await page.mouse.up();
  await expect.poll(() => read(page, '会議')).toEqual([['2030-01-10T11:00', '2030-01-10T12:00']]);
  await expect(root.locator('.sheet')).toBeHidden();
  await root.getByRole('button', { name: '元に戻す' }).click();
  await expect.poll(() => read(page, '会議')).toEqual([['2030-01-09T10:00', '2030-01-09T11:00']]);
  // 下の端では、終わりの時刻だけが変わる。
  await drag(page, guest.locator('.cal-resize'), 0, 24); await page.mouse.up();
  await expect.poll(() => read(page, '来客')).toEqual([['2030-01-09T10:30', '2030-01-09T12:00']]);
  // 途中で Esc を押すと、元のまま。
  await drag(page, meeting, 0, 96); await page.keyboard.press('Escape'); await page.mouse.up();
  await expect(meeting).toHaveAttribute('style', /top:480px/);
  expect(await read(page, '会議')).toEqual([['2030-01-09T10:00', '2030-01-09T11:00']]);
});

test('月の表示で別の日へ動かすと、時刻はそのまま日付だけが変わる', async ({ page }) => {
  const root = await open(page);
  await add(page, '点検', '2030-01-09T10:00', '2030-01-09T11:00');
  await calendar(root, 'month');
  const cell = await root.locator('.cal-cell[data-date="2030-01-09"]').boundingBox();
  await drag(page, root.locator('.cal-item', { hasText: '点検' }), cell.width * 2, 0); await page.mouse.up();
  await expect.poll(() => read(page, '点検')).toEqual([['2030-01-11T10:00', '2030-01-11T11:00']]);
});

test('空いた時間を押すと、その時刻で登録画面が開き、重なる予定を保存の前に知らせる', async ({ page }) => {
  const root = await open(page);
  let asked = 0; page.on('dialog', dialog => { asked += 1; void dialog.dismiss(); });
  await add(page, '会議', '2030-01-09T13:00', '2030-01-09T14:00');
  await calendar(root, 'week');
  const day = root.locator('.cal-day[data-cal-day="2030-01-09"]');
  await day.click({ position: { x: 30, y: 48 * 12 + 30 } });
  const form = root.locator('#editForm');
  await expect(form.locator('[name=startAt]')).toHaveValue('2030-01-09T12:30');
  await expect(root.locator('#originScheduleClash')).toContainText('会議');
  await form.locator('[name=title]').fill('打ち合わせ');
  await root.locator('.sheet button[type=submit]').click();
  await expect.poll(() => read(page, '打ち合わせ')).toEqual([['2030-01-09T12:30', '2030-01-09T13:30']]);
  expect(asked).toBe(0);
});

test('終日にすると日付だけを選び、一覧でも「終日」と出る', async ({ page }) => {
  const root = await open(page);
  await calendar(root, 'agenda');
  await root.locator('.origin-page-primary').click();
  const form = root.locator('#editForm');
  await form.locator('[name=title]').fill('研修');
  await form.locator('[name=allDay]').check();
  await expect(form.locator('.schedule-days')).toBeVisible();
  await expect(form.locator('.origin-schedule-duration')).toBeHidden();
  await root.locator('.sheet button[type=submit]').click();
  await expect.poll(() => read(page, '研修')).toEqual([['2030-01-09T00:00', '2030-01-09T23:59']]);
  await expect(root.locator('.origin-agenda-entry time')).toHaveText('終日');
  await root.locator('.origin-agenda-entry').click();
  await expect(root.locator('.origin-event-times')).toContainText('2030/01/09 終日');
});

test('空き時間は、予定と土日・祝日を避けて5つまで出る', async ({ page }) => {
  const root = await open(page);
  await add(page, '終日研修', '2030-01-10T00:00', '2030-01-11T23:59');
  await calendar(root, 'week');
  await root.locator('[data-cal-free]').click();
  const dialog = root.locator('#originFreeTime');
  await dialog.locator('[name=length]').selectOption('180');
  await dialog.locator('[type=submit]').click();
  const slots = dialog.locator('[data-free-start]');
  await expect(slots).toHaveCount(5);
  expect(await slots.evaluateAll(list => list.map(item => item.dataset.freeStart.slice(0, 10)).filter(day => ['2030-01-10', '2030-01-11', '2030-01-12', '2030-01-13', '2030-01-14'].includes(day)))).toEqual([]);
  const start = await slots.first().getAttribute('data-free-start');
  await slots.first().click();
  await expect(root.locator('#editForm [name=startAt]')).toHaveValue(start);
});

test('タスクの期限を予定に重ねて出し、設定を覚える', async ({ page }) => {
  const root = await open(page);
  await page.evaluate(async () => {
    const bridge = window.WorkBoardPaletteBridge, now = bridge.readSnapshot();
    await bridge.dispatch({ ownerRoom: now.roomId, ownerUser: now.currentUser, type: 'task.create', revision: 0, title: '見積の提出', status: '未着手', description: '', requester: '', tags: '', checklist: '', checklistDone: [], priority: '中', dueDate: '2030-01-10', dueTime: '', pinned: false, assignee: now.currentUser, category: now.categories[0] });
  });
  await calendar(root, 'month');
  await expect(root.locator('.cal-item.is-task')).toHaveCount(0);
  await root.locator('[data-cal-tasks]').check();
  await expect(root.locator('.cal-item.is-task')).toContainText('見積の提出');
  await root.locator('[data-action="calendar-view"][data-value="week"]').click();
  await root.locator('.cal-top .is-task').click();
  await expect(root.locator('.sheet')).toContainText('見積の提出');
});

test('スマートフォンの月の表示は、日を選ぶと下にその日の予定が並ぶ', async ({ page }) => {
  const root = await open(page, { width: 390, height: 844 });
  await add(page, '来客', '2030-01-15T10:00', '2030-01-15T11:00');
  await calendar(root, 'month');
  await root.locator('.cal-pick[data-date="2030-01-15"]').click();
  await expect(root.locator('.cal-selected h2')).toContainText('1月15日（火）');
  await expect(root.locator('.cal-list .cal-item')).toContainText('来客');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('30分の予定は、件名が長くても時刻と同じ行に出る', async ({ page }) => {
  const root = await open(page);
  await add(page, '新しい電話機の操作説明と質問の受付', '2030-01-09T09:00', '2030-01-09T09:30');
  await calendar(root, 'week');
  const item = root.locator('.cal-day > .cal-item');
  const [box, time, title] = await item.evaluate(node => [node, node.querySelector('time'), node.querySelector('b')].map(element => { const { top, bottom } = element.getBoundingClientRect(); return { top, bottom }; }));
  expect(Math.abs(time.top - title.top)).toBeLessThan(6);
  expect(title.bottom).toBeLessThanOrEqual(box.bottom);
  if (process.env.SHOT) await item.screenshot({ path: `${process.env.SHOT}/short.png` });
});
