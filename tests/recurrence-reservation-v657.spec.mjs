import { test, expect } from '@playwright/test';

// The existing single-successor recurrence transaction remains unchanged.
// Its future occurrence must use the same reservation rules as a normal task.
test('Origin: a newly generated future recurring task is reserved until its start date', async ({ page }) => {
  test.setTimeout(100000);
  const room='origin-recurring-reservation-v657';
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.addInitScript(roomId => {
    localStorage.setItem('systemTaskUser', 'CycleQA');
    localStorage.setItem('systemTaskRoomId', roomId);
    localStorage.setItem('system-task-users:' + roomId, JSON.stringify(['CycleQA']));
    Object.defineProperty(window, 'firebaseConfig', {
      configurable: true, get() { return null; }, set() {}
    });
  }, room);
  await page.route('https://www.gstatic.com/firebasejs/**', route => route.abort('blockedbyclient'));
  await page.route(/https:\/\/[^/]*(?:firebaseio\.com|firebasedatabase\.app)\//i, route => route.abort('blockedbyclient'));
  await page.goto('/?room=' + room, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true, undefined, { timeout: 30000 });

  await page.waitForFunction(()=>document.documentElement.dataset.modernOriginReady==='true');
  const origin=page.locator('#modernOriginRoot');
  const year=new Date().getFullYear()+1, anchor=year+'-01-01', first=year+'-01-25';
  await origin.locator('#createBtn').click();
  await origin.locator('#createMenu [data-kind="tasks"]').click();
  const form=origin.locator('#editForm');
  await form.locator('[name="title"]').fill('未来に始まる月次点検');
  await form.locator('.origin-recurrence summary').click();
  await form.locator('[name="recurrence"]').selectOption('monthlyDay');
  await form.locator('[name="repeatAnchor"]').fill(anchor);
  await form.locator('[name="repeatMonthDay"]').fill('25');
  await origin.locator('[form="editForm"]').click();
  await expect(form).toHaveCount(0);

  const tasks=async()=>page.evaluate(roomId =>
    JSON.parse(localStorage.getItem('system-task-tasks:' + roomId) || '[]'), room);
  await expect.poll(async () => (await tasks()).length).toBe(1);
  const parent=(await tasks())[0];
  await origin.locator('#desktopNav [data-route="tasks"]').click();
  await origin.locator('.origin-task-collection .item-name[data-id="' + parent.id + '"]').click();
  page.once('dialog', dialog => dialog.accept(''));
  await origin.locator('#sheet [data-action="task-done"]').click();
  await expect.poll(async () => (await tasks()).length).toBe(2);
  const child=(await tasks()).find(t => t.id !== parent.id);
  expect(child.recurringParentId).toBe(parent.id);
  expect(child.recurrenceRule.occurrenceDate).toBe(first);
  expect(child.dueDate).toBe('');

  // Inferred reservation dates do not create a second persisted source of truth.
  expect(await page.evaluate(id => window.WorkBoardOriginStartBridge.readSnapshot()[id]?.date, child.id)).toBe(first);
  await origin.locator('.sheet-close').click();
  await expect(origin.locator('.origin-task-collection .item-name[data-id="' + child.id + '"]')).toHaveCount(0);
  await origin.locator('[data-action="task-filter"][data-value="reserved"]').click();
  await expect(origin.locator('.origin-task-collection .item-name[data-id="' + child.id + '"]')).toBeVisible();

  const result=await page.evaluate(async id => {
    const s=window.WorkBoardPaletteBridge.readSnapshot();
    const d=new Date(), date=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
    return window.WorkBoardOriginStartBridge.save({
      ownerRoom:s.roomId, ownerUser:s.currentUser, id, date, revision:0
    });
  }, child.id);
  expect(result.ok).toBe(true);
  await expect(origin.locator('.origin-task-collection .item-name[data-id="' + child.id + '"]')).toHaveCount(0);
  await origin.locator('[data-action="task-filter"][data-value="active"]').click();
  await expect(origin.locator('.origin-task-collection .item-name[data-id="' + child.id + '"]')).toBeVisible();
  const still=(await tasks()).find(t => t.id === child.id);
  expect(still.recurrenceRule.occurrenceDate).toBe(first);
  expect(still.revision).toBe(child.revision);
});

test('繰り返し日の確認は、回数・終了日・無期限・日付指定の決まりどおりに出る', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('systemTaskUser', 'CycleQA');
    localStorage.setItem('systemTaskRoomId', 'origin-recurrence-preview');
    Object.defineProperty(window, 'firebaseConfig', { configurable: true, get() { return null; }, set() {} });
  });
  await page.route('https://www.gstatic.com/firebasejs/**', route => route.abort('blockedbyclient'));
  await page.goto('/?room=origin-recurrence-preview', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.documentElement.dataset.modernOriginReady === 'true');
  const year = new Date().getFullYear() + 1, day = (month, date) => `${year}-${String(month).padStart(2, '0')}-${date}`;
  const preview = (recurrence, rule) => page.evaluate(command => {
    const bridge = window.WorkBoardPaletteBridge, now = bridge.readSnapshot();
    return bridge.dispatch({ type: 'task.preview-recurrence', ownerRoom: now.roomId, ownerUser: now.currentUser, ...command });
  }, { recurrence, recurrenceRule: { anchorDate: day(1, '04'), interval: 1, monthDay: 4, endMode: 'count', count: 4, ...rule } });

  const bounded = await preview('monthlyDay', {});
  expect(bounded.ok).toBe(true);
  expect(bounded.dates).toHaveLength(4);
  expect(new Set(bounded.dates.map(date => date.slice(-2)))).toEqual(new Set(['04']));
  expect((await preview('monthlyDay', { count: 1 })).dates).toEqual(bounded.dates.slice(0, 1));
  expect((await preview('monthlyDay', { endMode: 'unlimited' })).dates).toHaveLength(12);
  // 終了日と同じ日は含み、その後は含めない。
  expect((await preview('monthlyDay', { endMode: 'date', endDate: bounded.dates[1] })).dates).toEqual(bounded.dates.slice(0, 2));
  expect((await preview('monthlyDay', { endMode: 'date', endDate: `${year - 1}-01-01` })).ok).toBe(false);
  expect((await preview('dates', { endMode: 'dates', selectedDates: [day(3, '10'), day(4, '12')] })).dates).toEqual([day(3, '10'), day(4, '12')]);
  expect((await preview('monthlyDay', { interval: 0 })).ok).toBe(false);
});
