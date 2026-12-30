import { openMenu } from './helpers/origin-phone.mjs';
import { test, expect } from '@playwright/test';

const ROOM = 'day-focus-v805';
async function boot(page, { width = 1366, height = 900, at = '' } = {}) {
  await page.setViewportSize({ width, height });
  await page.route('**/*', route => new URL(route.request().url()).origin === 'http://127.0.0.1:4173' ? route.continue() : route.abort());
  // 完了と削除の確認は、すべて「はい」で進める。
  page.on('dialog', dialog => dialog.accept());
  if (at) await page.clock.install({ time: new Date(at) });
  await page.addInitScript(room => {
    Object.defineProperty(window, 'firebaseConfig', { configurable: true, get() { return null; }, set() {} });
    localStorage.setItem('systemTaskUser', '福冨'); localStorage.setItem('systemTaskRoomId', room); 
  }, ROOM);
  await page.goto(`/?room=${ROOM}`);
  await page.waitForFunction(() => document.documentElement.dataset.modernOriginReady === 'true');
  return page.locator('#modernOriginRoot');
}
const send = (page, command) => page.evaluate(async command => {
  const bridge = window.WorkBoardPaletteBridge, snapshot = bridge.readSnapshot();
  const result = await bridge.dispatch({ ownerRoom: snapshot.roomId, ownerUser: snapshot.currentUser, ...command });
  if (!result?.ok) throw new Error(JSON.stringify(result));
}, command);
const addTodo = (page, text, extra = {}) => send(page, { type: 'todo.create', text, ...extra });
const addTask = (page, title, extra = {}) => send(page, { type: 'task.create', revision: 0, title, status: '未着手', description: '', requester: '', tags: '', checklist: '', checklistDone: [], priority: '中', dueDate: '', dueTime: '', pinned: false, assignee: '福冨', category: 'PC', ...extra });
const day = (page, offset) => page.evaluate(offset => window.WorkBoardCalendarLayout.addDays(window.WorkBoardCalendarLayout.dayOf(new Date()), offset), offset);

test('ToDoに期限を付けると、過ぎたものと今日のものが上に出る。期限のないものの並びは変わらない', async ({ page }) => {
  const root = await boot(page);
  for (const name of ['三', '二', '一']) await addTodo(page, name);
  await root.locator('#desktopNav [data-route="todos"]').click();
  const names = root.locator('.origin-todo-list .todo-text');
  await expect(names).toHaveText(['一', '二', '三']);
  await root.locator('.todo-entry', { hasText: '三' }).locator('[data-action="list-quick-edit"]').click();
  await root.locator('#editForm [data-date-pick="today"]').click();
  await root.locator('button[form="editForm"]').click();
  await expect(names).toHaveText(['三', '一', '二']);
  await expect(root.locator('.todo-entry', { hasText: '三' })).toContainText('今日まで');
  await addTodo(page, '遅れ', { dueDate: await day(page, -2) });
  await expect(names).toHaveText(['遅れ', '三', '一', '二']);
  await expect(root.locator('.todo-day.is-late')).toHaveCount(1);
  // 並べ替えは、見えている隣と入れ替わる。
  await names.nth(3).click();
  await root.locator('#sheet [data-action="todo-move"][data-value="up"]').click();
  await expect(names).toHaveText(['遅れ', '三', '二', '一']);
});

test('「あとで」に送ると一覧と件数から外れ、日付が変わると戻る。開いたままでもよい', async ({ page }) => {
  const root = await boot(page, { at: '2030-01-09T10:00:00' });
  await addTodo(page, '電話する'); await addTodo(page, '別件');
  await root.locator('#desktopNav [data-route="todos"]').click();
  await root.getByRole('button', { name: '電話するをあとでに送る' }).click();
  await root.locator('#originTodoLater [data-later-day]').first().click();
  await expect(root.locator('.origin-todo-list .todo-text')).toHaveText(['別件']);
  await expect(root.locator('.origin-todo-main .count').first()).toHaveText('1');
  await root.getByRole('button', { name: /あとで 1件/ }).click();
  await expect(root.locator('.todo-later')).toContainText('1月10日（木）に戻ります');
  await page.clock.setFixedTime(new Date('2030-01-10T00:01:00'));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(root.locator('.todo-later')).toHaveCount(0);
  await expect(root.locator('.origin-todo-list .todo-text')).toHaveCount(2);
});

test('「あとで」は、今すぐ戻せる。検索では見つかる。過ぎた日は選べない', async ({ page }) => {
  const root = await boot(page);
  await addTodo(page, '見積もり');
  await root.locator('#desktopNav [data-route="todos"]').click();
  await root.getByRole('button', { name: '見積もりをあとでに送る' }).click();
  await root.locator('#originTodoLater [type=submit]').click();
  await expect(root.locator('#originTodoLater [role=alert]')).toBeVisible();
  await root.locator('#originTodoLater [data-later-day]').nth(1).click();
  await expect(root.locator('.origin-todo-list .todo-text')).toHaveCount(0);
  await root.locator('[data-action="todo-search-toggle"]').click();
  await root.locator('#originTodoQuery').fill('見積');
  await expect(root.locator('.origin-todo-list .todo-text')).toHaveText(['見積もり']);
  await root.getByRole('button', { name: '見積もりを今すぐ戻す' }).click();
  await root.locator('[data-action="todo-search-toggle"]').click();
  await expect(root.locator('.origin-todo-list .todo-text')).toHaveText(['見積もり']);
});

for (const width of [1366, 390]) test(`今日やることに入れて並べ替え、終えたものは外れる（${width}px）`, async ({ page }) => {
  const root = await boot(page, { width, height: 844 });
  await addTask(page, '電話機の交換', { dueDate: await day(page, 0) }); await addTodo(page, '見積もり');
  if (width < 771) { await openMenu(root, '電話機の交換'); await root.locator('#phoneSheet').getByRole('button', { name: '今日やることに入れる' }).click(); }
  else await root.getByRole('button', { name: '電話機の交換を今日やることに入れる' }).click();
  await root.locator('.mini-todo .todo-title, .phone-row .todo-text').first().click();
  if (width < 771) await root.locator('#sheet .origin-task-more-actions > summary').click();
  await root.locator('#sheet').getByRole('button', { name: '見積もりを今日やることに入れる' }).click();
  await expect(root.locator('#sheet [data-day-pick]')).toHaveAttribute('aria-pressed', 'true');
  await root.locator('#sheet [data-action="close"]').first().click();
  const names = root.locator('.day-picks').locator(width < 771 ? '.phone-main :is(.item-name,.todo-text)' : '.day-pick-name');
  await expect(names).toHaveText(width < 771 ? [/電話機の交換/, '見積もり'] : ['電話機の交換', '見積もり']);
  if (width < 771) { await openMenu(root, '見積もり'); await root.locator('#phoneSheet').getByRole('button', { name: '上へ動かす' }).click(); }
  else await root.getByRole('button', { name: '見積もりを上へ' }).click();
  await expect(names).toHaveText(['見積もり', '電話機の交換']);
  await page.reload(); await page.waitForFunction(() => document.documentElement.dataset.modernOriginReady === 'true');
  await expect(names).toHaveText(['見積もり', '電話機の交換']);
  await root.locator('.day-picks').getByRole('button', { name: '見積もりを完了にする' }).click();
  await expect(names).toHaveText(['電話機の交換']);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test('翌日に残ったものは「昨日の残り」に出て、続けるか外すかを選べる', async ({ page }) => {
  const root = await boot(page, { at: '2030-01-09T10:00:00' });
  await addTask(page, '残る仕事', { dueDate: '2030-01-09' }); await addTask(page, 'やめる仕事', { dueDate: '2030-01-09' });
  for (const name of ['残る仕事', 'やめる仕事']) await root.getByRole('button', { name: `${name}を今日やることに入れる` }).click();
  await page.clock.setFixedTime(new Date('2030-01-10T08:00:00'));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(root.locator('.day-picks-left')).toContainText('昨日の残り 2件');
  await root.getByRole('button', { name: '残る仕事を今日も続ける' }).click();
  await root.locator('.day-picks-left').getByRole('button', { name: 'やめる仕事を外す' }).click();
  await expect(root.locator('.day-picks-left')).toHaveCount(0);
  await expect(root.locator('.day-pick-name')).toHaveText(['残る仕事']);
});

test('今日のまとめ：ToDoは初めは外れ、選んだものだけを文章にする', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const root = await boot(page);
  await addTask(page, '終えた仕事'); await addTask(page, '明日までの仕事', { dueDate: await day(page, 1) }); await addTodo(page, '個人の用事');
  await page.evaluate(async () => {
    const bridge = window.WorkBoardPaletteBridge, find = title => bridge.readSnapshot().tasks.find(task => task.title === title);
    await window.WorkBoardTaskWorkLogs.save({ taskId: find('終えた仕事').id, date: window.WorkBoardCalendarLayout.dayOf(new Date()), minutes: 90 });
    await bridge.dispatch({ type: 'task.complete', id: find('終えた仕事').id });
    await bridge.dispatch({ type: 'todo.toggle', id: bridge.readSnapshot().todos[0].id });
  });
  await root.getByRole('button', { name: '今日のまとめ' }).click();
  const dialog = root.locator('#originDaySummary');
  await expect(dialog.locator('[data-section=tasks]')).toContainText('終えた仕事');
  await expect(dialog.locator('[data-section=hours]')).toContainText('1時間30分');
  await expect(dialog.locator('[data-section=todos] [name=section]')).not.toBeChecked();
  await dialog.locator('[data-section=events] [name=section]').uncheck();
  await dialog.locator('[data-summary-copy]').click();
  await expect(dialog).toBeHidden();
  const text = (await page.evaluate(() => navigator.clipboard.readText())).replace(/\r/g, '');
  expect(text).toContain('■ 終えたタスク（1件）\n・終えた仕事');
  expect(text).toContain('■ 作業した時間（合計 1時間30分）');
  expect(text).toContain('・明日までの仕事');
  expect(text).not.toMatch(/個人の用事|出た予定/);
});

test('検索欄を空で開くと、最近開いたものが新しい順に出る。消したものは出ない', async ({ page }) => {
  const root = await boot(page), input = root.locator('#originSearchInput');
  await addTodo(page, '消すToDo'); await addTodo(page, '残すToDo');
  await input.focus();
  await expect(root.locator('#searchResults')).toBeHidden();
  for (const name of ['消すToDo', '残すToDo']) { await root.locator('.mini-todo .todo-title', { hasText: name }).click(); await root.locator('#sheet [data-action="close"]').first().click(); }
  await input.click();
  await expect(root.locator('#searchResults .search-hit strong')).toHaveText(['残すToDo', '消すToDo']);
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('Escape');
  await expect(root.locator('#searchResults')).toBeHidden(); await expect(input).toBeFocused();
  await page.evaluate(async () => { const bridge = window.WorkBoardPaletteBridge, snapshot = bridge.readSnapshot(), todo = snapshot.todos.find(item => item.text === '消すToDo'); await bridge.dispatch({ type: 'todo.delete', id: todo.id, revision: todo.revision, ownerRoom: snapshot.roomId, ownerUser: snapshot.currentUser }); });
  await root.locator('h1').first().click(); await input.click();
  await expect(root.locator('#searchResults .search-hit strong')).toHaveText(['残すToDo']);
  await page.keyboard.press('Enter'); await expect(root.locator('#sheet')).toBeHidden();
  await root.locator('#searchResults .search-hit').click();
  await expect(root.locator('#sheet')).toContainText('残すToDo');
});
