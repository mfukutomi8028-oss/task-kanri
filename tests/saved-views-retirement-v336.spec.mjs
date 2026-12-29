import { test, expect } from '@playwright/test';

const ROOM_PREFIX = 'test-saved-views-retirement-v336';

async function boot(page, suffix, { baseSort = 'priority', legacyFilters = null } = {}) {
  const room = `${ROOM_PREFIX}-${suffix}`;
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.addInitScript(({ room, baseSort, legacyFilters }) => {
    const seedMarker = `v336-seeded:${room}`;
    if (!sessionStorage.getItem(seedMarker)) {
      localStorage.clear();
      localStorage.setItem('workBoardFallbackDisplay', 'classic'); // この試験は予備の画面から始める
      localStorage.setItem('systemTaskUser', '福冨');
      localStorage.setItem('systemTaskRoomId', room);
      localStorage.setItem(`system-task-users:${room}`, JSON.stringify(['福冨', '土屋']));
      localStorage.setItem(`work-board-base-sort:${room}`, baseSort);
      if (legacyFilters) localStorage.setItem('system-task-saved-filters:' + room, JSON.stringify(legacyFilters));
      sessionStorage.setItem(seedMarker, '1');
    }

    window.__v336SavedViewsRuntime = {
      ownedIntervals: 0,
      ownedTimeouts: 0,
      ownedObservers: 0
    };

    const nativeSetInterval = window.setInterval.bind(window);
    window.setInterval = (callback, delay, ...args) => {
      const stack = String(new Error().stack || '');
      if (stack.includes('saved-views-v148.js')) window.__v336SavedViewsRuntime.ownedIntervals += 1;
      return nativeSetInterval(callback, delay, ...args);
    };

    const nativeSetTimeout = window.setTimeout.bind(window);
    window.setTimeout = (callback, delay, ...args) => {
      const stack = String(new Error().stack || '');
      if (stack.includes('saved-views-v148.js')) window.__v336SavedViewsRuntime.ownedTimeouts += 1;
      return nativeSetTimeout(callback, delay, ...args);
    };

    const NativeMutationObserver = window.MutationObserver;
    window.MutationObserver = class MutationObserver extends NativeMutationObserver {
      constructor(callback) {
        const stack = String(new Error().stack || '');
        if (stack.includes('saved-views-v148.js')) window.__v336SavedViewsRuntime.ownedObservers += 1;
        super(callback);
      }
    };

    Object.defineProperty(window, 'firebaseConfig', {
      configurable: true,
      get() { return null; },
      set() {}
    });
  }, { room, baseSort, legacyFilters });

  await page.route('https://www.gstatic.com/firebasejs/**', route => route.abort('blockedbyclient'));
  await page.route(/https:\/\/[^/]*(?:firebaseio\.com|firebasedatabase\.app)\//i,
    route => route.abort('blockedbyclient'));

  await page.goto(`/?room=${room}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true, undefined, { timeout: 30_000 });
  await page.waitForFunction(() => window.WorkBoardWorkflowV148?.dependencyState?.() === 'local-only', undefined, { timeout: 10_000 });
  return { room };
}

async function runtimeCounts(page) {
  return page.evaluate(() => ({ ...window.__v336SavedViewsRuntime }));
}

test('Ver.336 product: active saved views runtime has no dormant timer or observer registrations', async ({ page }) => {
  await boot(page, 'runtime');

  await expect(page.locator('#saveCurrentFilter, #savedFilterList, [data-apply-filter], [data-delete-filter]')).toHaveCount(0);
  expect(await runtimeCounts(page)).toEqual({ ownedIntervals: 0, ownedTimeouts: 0, ownedObservers: 0 });

  await page.locator('.nav-item[data-layout="tasks"]').click();
  await page.evaluate(() => document.querySelector('[data-task-layout="list"]')?.click());
  await expect(page.locator('#sortSelect')).toHaveValue('priority');
  await page.locator('#sortSelect').selectOption('due');
  expect(await runtimeCounts(page)).toEqual({ ownedIntervals: 0, ownedTimeouts: 0, ownedObservers: 0 });
});

test('Ver.336 product: primary sort persists and restores after reload', async ({ page }) => {
  const { room } = await boot(page, 'persist', { baseSort: 'updated' });

  await page.locator('.nav-item[data-layout="tasks"]').click();
  await page.evaluate(() => document.querySelector('[data-task-layout="list"]')?.click());
  await expect(page.locator('#sortSelect')).toHaveValue('updated');

  await page.locator('#sortSelect').selectOption('due');
  await expect.poll(() => page.evaluate(roomId => localStorage.getItem(`work-board-base-sort:${roomId}`), room)).toBe('due');

  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true, undefined, { timeout: 30_000 });
  await page.locator('.nav-item[data-layout="tasks"]').click();
  await page.evaluate(() => document.querySelector('[data-task-layout="list"]')?.click());
  await expect(page.locator('#sortSelect')).toHaveValue('due');
  expect(await runtimeCounts(page)).toEqual({ ownedIntervals: 0, ownedTimeouts: 0, ownedObservers: 0 });
});

test('Ver.454 legacy saved filters remain inert and retained while the active sort persists', async ({ page }) => {
  const legacyFilters = [{
    id: 'old-personal-filter', name: '以前の表示条件',
    filter: { scope: 'mine', q: 'must-not-apply', status: '完了', sort: 'smart' }
  }];
  const { room } = await boot(page, 'legacy-cache-preservation', { baseSort: 'priority', legacyFilters });
  const oldKey = 'system-task-saved-filters:' + room;
  const readOld = () => page.evaluate(key => localStorage.getItem(key), oldKey);
  await expect.poll(readOld).toBe(JSON.stringify(legacyFilters));

  // Neither the old saved-filter control nor its hidden search/scope state is restored.
  await expect(page.locator('#saveCurrentFilter, #savedFilterList, [data-apply-filter], [data-delete-filter]')).toHaveCount(0);
  await page.locator('.nav-item[data-layout="tasks"]').click();
  await page.evaluate(() => document.querySelector('[data-task-layout="list"]')?.click());
  await expect(page.locator('#searchInput')).toHaveValue('');
  await expect(page.locator('#sortSelect')).toHaveValue('priority');

  await page.locator('#sortSelect').selectOption('updated');
  await expect.poll(() => page.evaluate(id => localStorage.getItem('work-board-base-sort:' + id), room)).toBe('updated');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true, undefined, { timeout: 30_000 });
  await page.waitForFunction(() => window.WorkBoardWorkflowV148?.dependencyState?.() === 'local-only', undefined, { timeout: 10_000 });
  await page.locator('.nav-item[data-layout="tasks"]').click();
  await page.evaluate(() => document.querySelector('[data-task-layout="list"]')?.click());
  await expect(page.locator('#searchInput')).toHaveValue('');
  await expect(page.locator('#sortSelect')).toHaveValue('updated');
  await expect.poll(readOld).toBe(JSON.stringify(legacyFilters));
  await expect(page.locator('#saveCurrentFilter, #savedFilterList, [data-apply-filter], [data-delete-filter]')).toHaveCount(0);
  expect(await runtimeCounts(page)).toEqual({ ownedIntervals: 0, ownedTimeouts: 0, ownedObservers: 0 });
});

test('Ver.455 stale legacy saved-filter markup stays hidden while current sidebar and sort work', async ({ page }) => {
  const { room } = await boot(page, 'cached-html-css-guard', { baseSort: 'priority' });
  await page.locator('.nav-item[data-layout="tasks"]').click();
  await page.evaluate(() => document.querySelector('[data-task-layout="list"]')?.click());

  // Capture live-control visibility before simulating three types of stale markup.
  const controls = ['#assigneeFilter', '#sortSelect', '#resetFilters'];
  for (const selector of controls) await expect(page.locator(selector)).toBeVisible();
  const before = await page.evaluate(selectors => selectors.map(selector => {
    const item = document.querySelector(selector);
    const style = getComputedStyle(item);
    return [style.display, style.visibility];
  }), controls);

  await page.evaluate(() => {
    const sidebar = document.querySelector('.sidebar');
    for (const className of ['saved-filters-card', 'saved-filter-list', 'saved-filter-item']) {
      const node = document.createElement('section');
      node.className = className;
      node.setAttribute('data-v455-cached-element', className);
      node.textContent = 'obsolete saved filter markup';
      sidebar.appendChild(node);
    }
    const legacyButton = document.createElement('button');
    legacyButton.className = 'delete-saved-filter';
    legacyButton.textContent = 'retired control';
    document.querySelector('[data-v455-cached-element="saved-filter-item"]').appendChild(legacyButton);
  });
  const hidden = await page.locator('[data-v455-cached-element]').evaluateAll(nodes =>
    nodes.map(node => getComputedStyle(node).display));
  expect(hidden).toEqual(['none', 'none', 'none']);
  for (const selector of controls) await expect(page.locator(selector)).toBeVisible();
  const after = await page.evaluate(selectors => selectors.map(selector => {
    const item = document.querySelector(selector);
    const style = getComputedStyle(item);
    return [style.display, style.visibility];
  }), controls);
  expect(after).toEqual(before);

  await page.locator('#sortSelect').selectOption('updated');
  await expect.poll(() => page.evaluate(roomId =>
    localStorage.getItem('work-board-base-sort:' + roomId), room)).toBe('updated');
  await expect(page.locator('#saveCurrentFilter, #savedFilterList')).toHaveCount(0);
});

test('予備の画面：左メニューの項目を長めに押しても、離した後はメニューが開いたままになる', async ({ page }) => {
  await boot(page, 'slow-press', { baseSort: 'priority' });
  await page.locator('.nav-item[data-layout="tasks"]').hover();
  await page.mouse.down();
  await page.waitForTimeout(200);
  await page.mouse.up();
  await expect(page.locator('body')).toHaveAttribute('data-desktop-sidebar-state', 'expanded');
  await expect(page.locator('#assigneeFilter')).toBeVisible();
});
