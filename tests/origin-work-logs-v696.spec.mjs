import { test, expect } from '@playwright/test';

// 作業時間の記録・計測と、業務レポートでの集計を、端末内だけの合成データで確認する。
async function open(page, { width = 1366, height = 900 } = {}) {
  await page.setViewportSize({ width, height });
  page.on('dialog', dialog => void dialog.accept());
  await page.clock.install({ time: new Date('2027-01-15T10:00:00') });
  await page.addInitScript(() => {
    Object.defineProperty(window, 'firebaseConfig', { configurable: true, get: () => null, set() {} });
    localStorage.setItem('systemTaskRoomId', 'test-hours');
    localStorage.setItem('systemTaskUser', '田中');
    localStorage.setItem('system-task-users:test-hours', JSON.stringify(['田中']));
    localStorage.removeItem('workBoardFallbackDisplay');
  });
  await page.goto('/?room=test-hours');
  await page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true && document.documentElement.dataset.modernOriginReady === 'true');
  await page.evaluate(async () => {
    const bridge = window.WorkBoardPaletteBridge;
    const send = values => { const { roomId, currentUser } = bridge.readSnapshot(); return bridge.dispatch({ ownerRoom: roomId, ownerUser: currentUser, ...values }); };
    const make = values => send({ type: 'task.create', revision: 0, status: '未着手', assignee: '田中', category: 'PC', priority: '中', description: '', requester: '', tags: '', checklist: '', checklistDone: [], dueDate: '2027-01-20', dueTime: '', pinned: false, ...values });
    const parent = await make({ title: '端末の設定', estimate: 4, actual: 1 });
    await make({ title: '配線の確認', parentId: parent.id, actual: 2 });
  });
  const root = page.locator('#modernOriginRoot');
  await go(root, 'tasks');
  return root;
}
const go = async (root, route) => { await root.locator(`[data-route="${route}"]:visible`).first().click(); };
const detail = async (root, title) => { await root.locator('#workspace .item-name').filter({ hasText: title }).first().click(); await expect(root.locator('#originWorkLog')).toBeVisible(); };
const box = root => root.locator('#originWorkLog');
async function record(root, { date, time, note = '' }) {
  await box(root).locator('[data-action="worklog-new"]').click();
  const form = root.locator('#workLogForm');
  if (date) await form.locator('input[name="date"]').evaluate((input, value) => { input.value = value; input.dispatchEvent(new Event('change', { bubbles: true })); }, date);
  await form.locator('[name="time"]').fill(time);
  await form.locator('[name="note"]').fill(note);
  await form.locator('.primary-button').click();
}
const stored = page => page.evaluate(() => window.WorkBoardPaletteBridge.readSnapshot().tasks.find(task => task.title === '端末の設定').actual);

for (const width of [1366, 390]) test(`${width}px：日ごとに記録し、合計に足し、子の時間は足さない`, async ({ page }) => {
  const root = await open(page, { width });
  await detail(root, '端末の設定');
  await expect(box(root)).toContainText('合計 1時間・予定 4時間');
  await expect(box(root)).toContainText('子タスクの作業時間（2時間）は、この合計に含めていません');
  await record(root, { time: '1.5', note: '現地調査' });
  await expect(box(root)).toContainText('合計 2時間30分');
  await expect(box(root).locator('[data-work-log]')).toContainText('現地調査');
  await expect(box(root).locator('[data-action="worklog-new"]')).toBeFocused();
  await record(root, { date: '2027-01-14', time: '45分' });
  await expect(box(root).locator('[data-work-log] b')).toHaveText(['1時間30分', '45分']);
  expect(await stored(page), '手で入れた実績時間は変えない').toBe(1);
  // 読めない時間と先の日付は記録しない
  await box(root).locator('[data-action="worklog-new"]').click();
  const form = root.locator('#workLogForm');
  await form.locator('[name="time"]').fill('90');
  await form.locator('.primary-button').click();
  await expect(form.getByRole('alert')).toContainText('24時間まで');
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/hours-form-${width}.png` });
  await form.locator('[name="time"]').fill('1:15');
  await expect(form).toContainText('1時間15分として記録します');
  await form.locator('input[name="date"]').evaluate(input => { input.value = '2027-01-16'; input.dispatchEvent(new Event('change', { bubbles: true })); });
  await form.locator('.primary-button').click();
  await expect(form.getByRole('alert')).toContainText('先の日付');
  await form.locator('[data-action="worklog-cancel"]').click();
  // 直す・消す
  await box(root).locator('[data-work-log] [data-action="worklog-edit"]').first().click();
  await expect(form.locator('[name="time"]')).toHaveValue('1:30');
  await form.locator('[name="time"]').fill('2');
  await form.locator('.primary-button').click();
  await expect(box(root)).toContainText('合計 3時間45分');
  await box(root).locator('[data-work-log] [data-action="worklog-delete"]').last().click();
  await expect(box(root)).toContainText('合計 3時間');
  await expect(box(root).locator('[data-work-log]')).toHaveCount(1);
  if (process.env.SHOT) await box(root).scrollIntoViewIfNeeded().then(() => page.screenshot({ path: `${process.env.SHOT}/hours-${width}.png` }));
  expect(await root.locator('#sheet').evaluate(sheet => sheet.scrollWidth <= sheet.clientWidth)).toBe(true);
});

for (const width of [1366, 390]) test(`${width}px：計測は画面を閉じても続き、終えると時間が入る`, async ({ page }) => {
  const root = await open(page, { width });
  await detail(root, '端末の設定');
  await box(root).locator('[data-action="worklog-start"]').click();
  await expect(box(root)).toContainText('計測中 0:00');
  await root.locator('#sheet .sheet-close').click();
  await page.clock.fastForward(25 * 60000 + 30000);
  const chip = root.locator('#workTimer');
  await expect(chip).toContainText('0:25');
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/timer-${width}.png` });
  await page.reload();
  await page.waitForFunction(() => document.documentElement.dataset.modernOriginReady === 'true');
  await go(root, 'tasks');
  await detail(root, '配線の確認');
  await expect(box(root)).toContainText('「端末の設定」を計測中です');
  await expect(box(root).locator('[data-action="worklog-start"]')).toHaveCount(0);
  await root.locator('#sheet .sheet-close').click();
  await chip.click();
  await box(root).locator('[data-action="worklog-stop"]').click();
  await expect(root.locator('#workLogForm [name="time"]')).toHaveValue(/^2[5-9]分$/);
  await root.locator('#workLogForm [name="time"]').fill('30分');
  await root.locator('#workLogForm .primary-button').click();
  await expect(chip).toHaveCount(0);
  await expect(box(root)).toContainText('合計 1時間30分');
});

for (const width of [1366, 390]) test(`${width}px：業務レポートに日別・人別の時間が出る`, async ({ page }) => {
  const root = await open(page, { width });
  await detail(root, '端末の設定');
  await record(root, { time: '1.5', note: '=現地調査' });
  await record(root, { date: '2027-01-14', time: '45分' });
  await root.locator('#sheet .sheet-close').click();
  // ほかの人の記録
  await page.evaluate(async () => {
    const key = 'work-board-worklogs:test-hours', all = JSON.parse(localStorage.getItem(key)), task = Object.values(all)[0].task;
    all['other-0001'] = { task, uid: '佐藤', by: '佐藤', date: '2027-01-14', minutes: 60, createdAt: 1, updatedAt: 1 };
    localStorage.setItem(key, JSON.stringify(all));
  });
  await page.reload();
  await page.waitForFunction(() => document.documentElement.dataset.modernOriginReady === 'true');
  await go(root, 'tools');
  await root.locator('[data-action="origin-tool"][data-value="report"], [data-value="report"]').first().click();
  const section = root.locator('section[aria-labelledby="workHoursTitle"]');
  await expect(section).toContainText('合計 3時間15分');
  await expect(section.locator('thead th')).toHaveText(['日', '田中', '佐藤', '合計']);
  await expect(section.locator('tbody tr').first().locator('th,td')).toHaveText(['1/14（木）', '45分', '1時間', '1時間45分']);
  await expect(section.locator('li')).toContainText('端末の設定');
  if (process.env.SHOT) await section.scrollIntoViewIfNeeded().then(() => page.screenshot({ path: `${process.env.SHOT}/hours-report-${width}.png` }));
  const [file] = await Promise.all([page.waitForEvent('download'), section.getByRole('button', { name: '作業時間をCSVで保存' }).click()]);
  const text = (await (await import('node:fs/promises')).readFile(await file.path(), 'utf8'));
  expect(text.split('\r\n')[1]).toContain('2027-01-14,佐藤,60,1,');
  expect(text).toContain("'=現地調査");
  await root.locator('#workReportAssignee').selectOption('田中');
  await expect(section).toContainText('合計 2時間15分');
  await root.locator('[data-action="work-tool"][data-id="shift"][data-value="-1"]').click();
  await expect(section).toContainText('この期間の記録はありません');
});
