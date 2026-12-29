import { test, expect } from '@playwright/test';

// プロジェクト、ボード、ガント、テンプレート、左メニューを、端末内だけの合成データで確認する。
async function open(page, { width = 1366, height = 900, seed = true } = {}) {
  await page.setViewportSize({ width, height });
  await page.addInitScript(() => {
    Object.defineProperty(window, 'firebaseConfig', { configurable: true, get: () => null, set() {} });
    localStorage.setItem('systemTaskRoomId', 'test-projects');
    localStorage.setItem('systemTaskUser', '田中');
    localStorage.setItem('system-task-users:test-projects', JSON.stringify(['田中', '佐藤']));
    localStorage.setItem('workBoardFallbackDisplay', 'modern');
  });
  await page.goto('/?room=test-projects');
  await page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true && document.documentElement.dataset.modernOriginReady === 'true');
  if (seed) {
    const result = await page.evaluate(async () => {
      const bridge = window.WorkBoardPaletteBridge, { roomId, currentUser, today } = bridge.readSnapshot(), day = count => window.WorkBoardProjectCore.addDays(today, count);
      return bridge.dispatch({ type: 'project.start', ownerRoom: roomId, ownerUser: currentUser, values: { name: '端末の更新', color: 'teal', milestones: { m1: { name: '準備', startDate: day(0), dueDate: day(9) } } },
        categories: ['合成'], tasks: [['台数を確認する', 0, 3], ['見積もりを比べる', 4, 6], ['手順書を作る', 5, 9]].map(([title, start, due]) => ({ title, category: '合成', milestoneId: 'm1', startDate: day(start), dueDate: day(due), estimate: 2 })) });
    });
    expect(result.ok).toBe(true);
  }
  return page.locator('#modernOriginRoot');
}
const read = (page, title) => page.evaluate(name => {
  const task = window.WorkBoardPaletteBridge.readSnapshot().tasks.find(item => item.title === name);
  return task && { ...task, start: window.WorkBoardOriginStartBridge.readSnapshot()[task.id]?.date || '' };
}, title);
const addDays = (page, date, count) => page.evaluate(([value, days]) => window.WorkBoardProjectCore.addDays(value, days), [date, count]);
const tab = (host, name) => host.locator(`[data-action="project-tab"][data-value="${name}"]`).click();
const layout = async (host, name) => { await tab(host, 'tasks'); await host.locator(`[data-action="project-layout"][data-value="${name}"]`).click(); };
const project = host => host.locator('.side-list [data-action="project-open"]').nth(1);

test('ガントの棒は、マウスとキーボードのどちらでも日程を変えられる', async ({ page }) => {
  const host = await open(page);
  await project(host).click();
  await layout(host, 'gantt');
  const before = await read(page, '台数を確認する'), bar = host.locator(`[data-bar="${before.id}"]`);
  const box = await bar.boundingBox();
  await page.mouse.move(box.x + 40, box.y + 10); await page.mouse.down();
  await page.mouse.move(box.x + 100, box.y + 10, { steps: 5 }); await page.mouse.up();
  await expect.poll(async () => (await read(page, '台数を確認する')).start).toBe(await addDays(page, before.start, 2));
  expect((await read(page, '台数を確認する')).dueDate).toBe(await addDays(page, before.dueDate, 2));
  await bar.press('ArrowRight'); await bar.press('Escape');
  await bar.press('Shift+ArrowRight'); await bar.press('Enter');
  await expect.poll(async () => (await read(page, '台数を確認する')).dueDate).toBe(await addDays(page, before.dueDate, 3));
  expect((await read(page, '台数を確認する')).start).toBe(await addDays(page, before.start, 2));
});

test('子タスクを追加すると、親と同じプロジェクトに入る', async ({ page }) => {
  const host = await open(page), parent = await read(page, '手順書を作る');
  await project(host).click();
  await tab(host, 'tasks');
  await host.locator(`[data-action="open"][data-id="${parent.id}"]`).first().click();
  await host.locator('#sheet [data-action="new"][data-parent]').click();
  await host.locator('#editForm [name=title]').fill('写真を撮る');
  await host.locator('#editForm [name=estimate]').fill('1.5');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await read(page, '写真を撮る'))?.parentId).toBe(parent.id);
  const child = await read(page, '写真を撮る');
  expect([child.projectId, child.milestoneId, child.estimate]).toEqual([parent.projectId, 'm1', 1.5]);
  await expect.poll(async () => (await read(page, '写真を撮る')).number).toBe(4);
});

test('ボードで状態を変え、資料には安全なURLだけを登録できる', async ({ page }) => {
  const host = await open(page), task = await read(page, '見積もりを比べる');
  await project(host).click();
  await layout(host, 'board');
  await host.locator(`[data-card="${task.id}"]`).dragTo(host.locator('[data-lane]').nth(1));
  await expect.poll(async () => (await read(page, '見積もりを比べる')).status).not.toBe(task.status);
  await tab(host, 'links');
  await host.locator('#projectLinkUrl').fill('javascript:alert(1)');
  await host.locator('[data-project-form] .primary-button').click();
  await expect(host.locator('.project-error')).toContainText('https://');
  await expect(host.locator('.project-links li')).toHaveCount(0);
});

test('何もないボードでは案内が出て、テンプレートからすぐに始められる', async ({ page }) => {
  const host = await open(page, { seed: false });
  await host.locator('.start-banner [data-action="start-open"]').click();
  await host.locator('[data-action="start-choose"][data-id="event"]').click();
  await host.locator('#startName').fill('合成セミナー');
  // 入力欄から出た直後の1回の操作で作成できる。
  await host.locator('[data-start-form] .primary-button').click();
  await expect(host.locator('h1')).toHaveText('合成セミナー');
  await expect(host.locator('[data-bar]')).toHaveCount(9);
  await expect(host.locator('.side-list')).toContainText('合成セミナー');
  // すべて終わると、案内は左メニューから消える。
  await expect(host.locator('#sideProjects [data-action="start-open"]')).toHaveCount(0);
  await expect(host.locator('#sideProjects [data-action="intake-open"]')).toHaveCount(0);
});

for (const width of [320, 390, 768, 1024, 1366]) {
  test(`${width}px: 左メニューからプロジェクトを開け、画面が横にはみ出さない`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const host = await open(page, { width, height: width < 771 ? 780 : 900 });
    if (width < 771) await host.locator('#sideToggle').click();
    if (width >= 1200 || width < 771) await project(host).click();
    else { await host.locator('.side-rail').click(); await host.locator('.project-chooser select').selectOption({ label: '端末の更新' }); }
    for (const name of ['home', 'list', 'board', 'gantt', 'milestones', 'links']) {
      await (['list', 'board', 'gantt'].includes(name) ? layout : tab)(host, name);
      expect(await page.evaluate(() => document.documentElement.scrollWidth), name).toBeLessThanOrEqual(width);
    }
    if (width < 771) { await host.locator('#sideToggle').click(); await page.keyboard.press('Escape'); await expect(host.locator('#sideNav')).not.toHaveClass(/is-open/); await expect(host.locator('#sideToggle')).toBeFocused(); }
    expect(errors).toEqual([]);
  });
}
