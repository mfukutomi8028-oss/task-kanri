// パソコンの画面の枠、左メニューの折りたたみ、タスクの上部と行、浮いた複数選択の帯、今日の「いま」。
import { test, expect } from '@playwright/test';
import { useLocalMode } from './helpers/local-mode.mjs';

async function open(page, { width = 1440, route = 'tasks', tasks = 6, now = '' } = {}) {
  await page.setViewportSize({ width, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  if (now) await page.clock.setFixedTime(new Date(now));
  await page.route('**/*', target => new URL(target.request().url()).origin === 'http://127.0.0.1:4173' ? target.continue() : target.abort('blockedbyclient'));
  await useLocalMode(page);
  await page.goto('/?room=desk', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.documentElement.dataset.modernOriginReady === 'true', undefined, { timeout: 30_000 });
  await page.evaluate(async count => {
    const bridge = window.WorkBoardPaletteBridge, state = bridge.readSnapshot();
    for (let index = 1; index <= count; index += 1) {
      const saved = await bridge.dispatch({ type: 'task.create', ownerRoom: state.roomId, ownerUser: state.currentUser, revision: 0, title: `点検 ${index}`, description: '', assignee: state.currentUser, status: state.statuses[index % 3], priority: '中', category: state.categories[0], requester: '', tags: '', checklist: '', checklistDone: [], dueDate: '', dueTime: '', pinned: false });
      if (!saved?.ok) throw new Error('task.create');
    }
  }, tasks);
  const root = page.locator('#modernOriginRoot');
  await root.locator(`#desktopNav [data-route="${route}"]`).click();
  return root;
}
const overflow = page => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);

test('左メニューを折りたたむと本文が広がり、次に開いたときも残る。画面の名前は読み上げに残る', async ({ page }) => {
  const root = await open(page), side = root.locator('#sideNav'), width = async () => Math.round((await side.boundingBox()).width);
  expect(await width()).toBe(236);
  await root.getByRole('button', { name: 'メニューを折りたたむ' }).click();
  expect(await width()).toBe(76);
  await expect(root.getByRole('button', { name: 'メニューを広げる' })).toHaveAttribute('aria-expanded', 'false');
  await expect(root.locator('#desktopNav').getByRole('button', { name: '予定' })).toBeVisible();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.documentElement.dataset.modernOriginReady === 'true');
  expect(await width()).toBe(76);
  await root.getByRole('button', { name: 'メニューを広げる' }).click();
  expect(await width()).toBe(236);
});

test('タスクの1件目が画面の上のほうに見え、上の操作は横にはみ出さない', async ({ page }) => {
  const root = await open(page);
  const row = root.locator('.origin-task-collection .item-row').first();
  expect((await row.boundingBox()).y).toBeLessThan(410);
  for (const width of [771, 1024, 1200, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await overflow(page), `幅${width}`).toBeLessThanOrEqual(0);
  }
});

test('行の状態は選択欄だけで示し、期限超過の札は残す。「結果へ」は検索中だけ出る', async ({ page }) => {
  const root = await open(page), row = root.locator('.origin-task-collection .item-row').first();
  await expect(row.locator('.tag')).toHaveCount(0);
  await expect(row.locator('.origin-task-inline-status')).toBeVisible();
  await expect(root.locator('.origin-jump-result')).toBeHidden();
  await root.locator('#originTaskQuery').fill('点検');
  await expect(root.locator('.origin-jump-result')).toBeVisible();
});

test('複数選択の帯は下に浮き、一覧を動かさず、最後の1件も隠さない', async ({ page }) => {
  const root = await open(page, { tasks: 20 }), rows = root.locator('.origin-task-collection .item-row');
  const top = (await rows.first().boundingBox()).y;
  await rows.first().locator('.task-select-check').check();
  const bar = root.locator('.bulkbar');
  await expect(bar).toBeVisible();
  expect(Math.abs((await rows.first().boundingBox()).y - top)).toBeLessThanOrEqual(1);
  const box = await bar.boundingBox();
  expect(box.y + box.height).toBeLessThanOrEqual(900);
  expect(box.x).toBeGreaterThan(236);
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  const last = await rows.last().boundingBox();
  expect(last.y + last.height).toBeLessThanOrEqual(box.y);
});

test('今日の画面は、左の丸で完了でき、予定に今の時刻の線が入る', async ({ page }) => {
  const root = await open(page, { route: 'today', now: '2026-12-30T13:00:00+09:00' });
  await page.evaluate(async () => {
    const bridge = window.WorkBoardPaletteBridge, state = bridge.readSnapshot(), hour = 3600000, now = Date.now();
    const local = time => { const day = new Date(time), pad = value => String(value).padStart(2, '0'); return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}T${pad(day.getHours())}:${pad(day.getMinutes())}`; };
    for (const [title, from, to] of [['朝の会議', -2, -1], ['午後の点検', 1, 2]]) {
      const saved = await bridge.dispatch({ type: 'schedule.create', ownerRoom: state.roomId, ownerUser: state.currentUser, revision: 0, clashShown: true, values: { title, startAt: local(now + from * hour), endAt: local(now + to * hour), assignee: state.currentUser, category: state.categories[0], relatedTaskId: '', location: '', memo: '' } });
      if (!saved?.ok) throw new Error('schedule.create');
    }
  });
  const line = root.locator('.agenda-now');
  await expect(line).toContainText('いま');
  expect(await root.locator('.agenda-line').evaluate(node => [...node.children].map(child => child.matches('.agenda-now') ? 'いま' : child.classList.contains('is-past') ? '済' : '次'))).toEqual(['済', 'いま', '次']);
  const item = root.locator('.focus-item').first(), name = await item.locator('.focus-name').innerText();
  // パソコンでは、完了のメモをたずねる。書かずに進む。
  page.once('dialog', dialog => dialog.accept(''));
  await item.locator('.phone-check button').click();
  await expect.poll(() => page.evaluate(title => window.WorkBoardPaletteBridge.readSnapshot().tasks.find(task => task.title === title).completed, name)).toBe(true);
});
