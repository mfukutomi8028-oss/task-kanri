// スマホの下のタブ（なぞる・低くなる）、透けない設定、タスクの検索の開け閉め。
import { test, expect } from '@playwright/test';
import { useLocalMode } from './helpers/local-mode.mjs';
import { openRoute, openSettings } from './helpers/origin-nav.mjs';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

async function open(page, { route = 'today', tasks = 0, width = 390 } = {}) {
  await page.setViewportSize({ width, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/*', target => new URL(target.request().url()).origin === 'http://127.0.0.1:4173' ? target.continue() : target.abort('blockedbyclient'));
  await useLocalMode(page);
  await page.goto('/?room=phone-glass', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.documentElement.dataset.modernOriginReady === 'true', undefined, { timeout: 30_000 });
  await page.evaluate(async count => {
    const bridge = window.WorkBoardPaletteBridge, state = bridge.readSnapshot();
    for (let index = 1; index <= count; index += 1) {
      const saved = await bridge.dispatch({ type: 'task.create', ownerRoom: state.roomId, ownerUser: state.currentUser, revision: 0, title: `点検 ${index}`, description: '', assignee: state.currentUser, status: state.statuses[0], priority: '中', category: state.categories[0], requester: '', tags: '', checklist: '', checklistDone: [], dueDate: '', dueTime: '', pinned: false });
      if (!saved?.ok) throw new Error('task.create');
    }
  }, tasks);
  const root = page.locator('#modernOriginRoot'), bar = root.locator('#mobileNav');
  await openRoute(root, width, route);
  const session = await page.context().newCDPSession(page);
  const touch = (type, x, y) => session.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
  const trace = async (from, to, lift = 0) => {
    const box = await bar.boundingBox(), at = index => box.x + 4 + (box.width - 8) / 5 * (index + .5), y = box.y + box.height / 2;
    await touch('touchStart', at(from), y);
    for (let step = 1; step <= 10; step += 1) await touch('touchMove', at(from) + (at(to) - at(from)) * step / 10, y - lift * step / 10);
    await expect(bar).toHaveAttribute('data-tracing', '');
    await touch('touchEnd');
    await expect(bar).not.toHaveAttribute('data-tracing', '');
  };
  return { root, bar, trace };
}

test('下のタブをなぞり、離した所の画面を開く。帯の外で離すと何も変わらない', async ({ page }) => {
  const { root, bar, trace } = await open(page);
  await trace(0, 3);
  await expect(bar.locator('[data-route="calendar"]')).toHaveAttribute('aria-current', 'page');
  await trace(3, 1, 160);
  await expect(bar.locator('[data-route="calendar"]')).toHaveAttribute('aria-current', 'page');
  expect(await bar.evaluate(node => node.style.getPropertyValue('--tab'))).toBe('3');
  await trace(3, 4);
  await expect(root.locator('#sideNav')).toHaveClass(/is-open/);
});

test('下へ送ると下のタブが低くなり、戻す・画面を替えると元の高さになる。低くしても押せる', async ({ page }) => {
  const { root, bar } = await open(page, { route: 'tasks', tasks: 24 });
  const height = () => bar.evaluate(node => Math.round(node.getBoundingClientRect().height));
  expect(await height()).toBe(62);
  await page.evaluate(() => scrollTo(0, 300));
  await expect.poll(height).toBe(48);
  await expect(bar.getByRole('button', { name: '予定' })).toBeVisible();
  await page.evaluate(() => scrollTo(0, 230));
  await expect.poll(height).toBe(62);
  await page.evaluate(() => scrollTo(0, 500));
  await expect.poll(height).toBe(48);
  await bar.locator('[data-route="todos"]').click();
  await expect(bar.locator('[data-route="todos"]')).toHaveAttribute('aria-current', 'page');
  await expect.poll(height).toBe(62);
  await expect(root.locator('#createBtn')).toBeVisible();
});

for (const width of [320, 390]) test(`「追加」は下のタブの右に並び、一覧の「…」に重ならない（幅${width}）`, async ({ page }) => {
  const { root, bar } = await open(page, { route: 'tasks', tasks: 24, width });
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  await expect.poll(() => root.locator('.phone-more').last().evaluate(node => node.getBoundingClientRect().bottom)).toBeLessThan(await bar.evaluate(node => node.getBoundingClientRect().top));
  const [tabs, add] = [await bar.boundingBox(), await root.locator('#createBtn').boundingBox()];
  expect(add.x).toBeGreaterThanOrEqual(tabs.x + tabs.width);
  expect(add.x + add.width).toBeLessThanOrEqual(width);
  for (const button of await bar.locator('button').all()) { const box = await button.boundingBox(); expect(box.width).toBeGreaterThanOrEqual(44); expect(box.height).toBeGreaterThanOrEqual(40); }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
});

test('「重なる部分」で透けない見た目に変えられ、次に開いたときも残る', async ({ page }) => {
  const { root, bar } = await open(page);
  const look = () => bar.evaluate(node => { const style = getComputedStyle(node); return { blur: style.backdropFilter, fill: style.backgroundColor }; });
  expect((await look()).blur).toContain('blur');
  await openSettings(root);
  await root.locator('#originGlass').selectOption('solid');
  expect(await look()).toEqual({ blur: 'none', fill: 'rgb(255, 255, 255)' });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.documentElement.dataset.modernOriginReady === 'true');
  expect((await look()).blur).toBe('none');
  await expect(root.locator('#originGlass')).toHaveValue('solid');
});

test('端末でコントラストを上げていると、設定を変えなくても透けない', async ({ page }) => {
  await page.emulateMedia({ contrast: 'more' });
  const { bar } = await open(page);
  await page.emulateMedia({ contrast: 'more', reducedMotion: 'reduce' });
  expect(await bar.evaluate(node => getComputedStyle(node).backdropFilter)).toBe('none');
});

test('タスクの検索は虫めがねで開き、閉じると検索語も消えて一覧が戻る', async ({ page }) => {
  const { root } = await open(page, { route: 'tasks', tasks: 3 });
  const toggle = root.locator('.origin-task-search-toggle'), field = root.locator('#originTaskQuery'), rows = root.locator('.origin-task-collection .phone-row');
  await expect(field).toBeHidden();
  await expect(root.locator('.origin-task-summary')).toBeHidden();
  await toggle.click();
  await expect(field).toBeFocused();
  await field.fill('点検 2');
  await expect(rows).toHaveCount(1);
  await expect(root.locator('.origin-task-summary')).toContainText('表示 1件');
  await field.fill('');
  await expect(rows).toHaveCount(3);
  await expect(field).toBeVisible();
  await field.fill('点検 2');
  await toggle.click();
  await expect(field).toBeHidden();
  await expect(rows).toHaveCount(3);
  await expect(toggle).toBeFocused();
});
