import { test, expect } from '@playwright/test';

// 担当者ごとの仕事量を、端末内だけの合成データで確認する。今日は2027年1月13日（水）。
async function open(page, { width = 1366, height = 900 } = {}) {
  await page.setViewportSize({ width, height });
  await page.clock.setFixedTime(new Date('2027-01-13T10:00:00'));
  await page.addInitScript(() => {
    Object.defineProperty(window, 'firebaseConfig', { configurable: true, get: () => null, set() {} });
    localStorage.setItem('systemTaskRoomId', 'test-load');
    localStorage.setItem('systemTaskUser', '田中');
    localStorage.setItem('system-task-users:test-load', JSON.stringify(['田中', '佐藤']));
    localStorage.removeItem('workBoardFallbackDisplay');
  });
  await page.goto('/?room=test-load');
  await page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true && document.documentElement.dataset.modernOriginReady === 'true');
  await page.evaluate(async () => {
    const bridge = window.WorkBoardPaletteBridge;
    const send = values => { const { roomId, currentUser } = bridge.readSnapshot(); return bridge.dispatch({ ownerRoom: roomId, ownerUser: currentUser, ...values }); };
    const make = async values => { const made = await send({ type: 'task.create', revision: 0, status: '未着手', assignee: '田中', category: 'PC', priority: '中', description: '', requester: '', tags: '', checklist: '', checklistDone: [], dueDate: '', dueTime: '', pinned: false, ...values }); if (!made.ok) throw new Error(JSON.stringify(made)); };
    await make({ title: '端末の設定', dueDate: '2027-01-15', estimate: 14 });
    await make({ title: '配線の確認', dueDate: '2027-01-14', estimate: 8, actual: 2 });
    await make({ title: '見積もり依頼', dueDate: '2027-01-15' });
    await make({ title: '台帳の更新', dueDate: '2027-01-08', estimate: 3 });
    await make({ title: '資料の整理', assignee: '佐藤', estimate: 5 });
  });
  const root = page.locator('#modernOriginRoot');
  await root.locator('[data-route="tools"]:visible').first().click();
  await root.locator('[data-action="tool-tab"][data-value="report"]').click();
  await root.locator('[data-action="load-page"][data-value="load"]').click();
  return root;
}
const cell = (root, name, index) => root.locator('.load-table tbody tr').filter({ has: root.page().locator('th', { hasText: name }) }).locator('td').nth(index);

for (const width of [1366, 390]) test(`${width}px：週ごとの偏りを見つけ、担当を替える`, async ({ page }) => {
  const root = await open(page, { width });
  await expect(cell(root, '田中', 0)).toContainText('3時間');
  await expect(cell(root, '田中', 1)).toContainText('20時間');
  await expect(cell(root, '田中', 1)).toContainText('3件（時間不明 1件）');
  await expect(cell(root, '佐藤', 5)).toContainText('5時間');
  await expect(root.locator('.load-over')).toHaveCount(0);
  // 使える時間を決めた人だけ、超えた週が分かる
  await root.locator('[data-load-hours] summary').click();
  await root.locator('#loadHoursForm input[name="田中"]').fill('30');
  await root.locator('#loadHoursForm .primary-button').click();
  await expect(cell(root, '田中', 1)).toContainText('20 / 18時間');
  await expect(cell(root, '田中', 1)).toContainText('2時間の超過');
  await cell(root, '田中', 1).locator('button').click();
  await expect(root.locator('#loadTasks li')).toHaveCount(3);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/load-${width}.png`, fullPage: true });
  await root.locator('#loadTasks').getByLabel('配線の確認の担当者').selectOption('佐藤');
  await expect(root.locator('#loadTasks li')).toHaveCount(2);
  await expect(cell(root, '佐藤', 1)).toContainText('6時間');
  await expect(root.locator('.load-over')).toHaveCount(0);
  // 週を送ると、これから先だけを見られる
  await expect(root.locator('[data-action="load-shift"][data-value="-1"]')).toBeDisabled();
  await root.locator('[data-action="load-shift"][data-value="1"]').click();
  await expect(root.locator('.load-table thead')).toContainText('1/18〜1/24');
  await expect(cell(root, '田中', 1)).toHaveText('—');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.reload();
  await page.waitForFunction(() => document.documentElement.dataset.modernOriginReady === 'true');
  expect(await page.evaluate(() => window.WorkBoardPaletteBridge.readSnapshot().weekHours)).toEqual([{ name: '田中', hours: 30 }]);
});
