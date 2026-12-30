// Ver.720: ブラウザの「戻る」「進む」、検索の表記ゆれ。
import { test, expect } from '@playwright/test';
import { openTaskSearch } from './helpers/origin-phone.mjs';

const ROOM = 'find-back-v720';

async function open(page, { width = 1366, height = 900 } = {}) {
  await page.setViewportSize({ width, height });
  await page.route('**/*', route => new URL(route.request().url()).origin === 'http://127.0.0.1:4173'
    ? route.continue() : route.abort('blockedbyclient'));
  await page.addInitScript(room => {
    Object.defineProperty(window, 'firebaseConfig', { configurable: true, get() { return null; }, set() {} });
    if (localStorage.getItem('systemTaskUser')) return;
    localStorage.setItem('systemTaskUser', '福冨');
    localStorage.setItem('systemTaskRoomId', room);
  }, ROOM);
  await page.goto(`/?room=${ROOM}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true
    && document.documentElement.dataset.modernOriginReady === 'true', undefined, { timeout: 30000 });
  return page.locator('#modernOriginRoot');
}
const send = (page, command) => page.evaluate(async command => {
  const bridge = window.WorkBoardPaletteBridge, s = bridge.readSnapshot();
  const result = await bridge.dispatch({ ownerRoom: s.roomId, ownerUser: s.currentUser, ...command });
  if (!result?.ok) throw new Error(`${command.type} ${result?.error}`);
  return result;
}, command);
async function addTask(page, values) {
  const defaults = await page.evaluate(() => { const s = window.WorkBoardPaletteBridge.readSnapshot(); return { assignee: s.currentUser, category: s.categories[0] }; });
  return send(page, { type: 'task.create', revision: 0, status: '未着手', description: '', requester: '', tags: '', checklist: '', checklistDone: [],
    priority: '中', dueDate: '', dueTime: '', pinned: false, ...defaults, ...values });
}
const route = (root, name) => root.locator(`#desktopNav [data-route="${name}"]`).click();
const current = root => root.locator('#desktopNav [aria-current="page"]');
const row = (root, name) => root.locator('#workspace .item-row .item-name', { hasText: name }).first();
const panel = root => root.locator('#overlay');

test('「戻る」で詳細が閉じ、もう一度で前の画面へ戻り、「進む」でまた開く', async ({ page }) => {
  const root = await open(page);
  await addTask(page, { title: '電話機の交換' });
  await addTask(page, { title: '配線の確認' });
  await route(root, 'todos');
  await route(root, 'tasks');
  // 開け閉めを繰り返しても、「戻る」の回数は増えない。
  for (const name of ['電話機の交換', '配線の確認']) {
    await row(root, name).click();
    await expect(root.locator('#panelHeading')).toHaveText(name);
    await root.locator('.sheet-close').click();
    await expect(panel(root)).toBeHidden();
  }
  await row(root, '電話機の交換').click();
  await expect(panel(root)).toBeVisible();
  await page.goBack();
  await expect(panel(root)).toBeHidden();
  await expect(current(root)).toHaveText('タスク');
  await page.goBack();
  await expect(current(root)).toHaveText('ToDo');
  await page.goBack();
  await expect(current(root)).toHaveText('今日');
  await page.goForward(); await page.goForward(); await page.goForward();
  await expect(root.locator('#panelHeading')).toHaveText('電話機の交換');
});

test('書きかけがあるときは確認し、取り消すと入力したまま残る', async ({ page }) => {
  const root = await open(page);
  await addTask(page, { title: '電話機の交換' });
  await route(root, 'tasks');
  await row(root, '電話機の交換').click();
  await root.locator('.origin-sheet-primary [data-action="edit"]').click();
  await root.locator('#editForm [name="title"]').fill('電話機の交換と設定');
  page.once('dialog', dialog => dialog.dismiss());
  await page.goBack();
  await expect(root.locator('#editForm [name="title"]')).toHaveValue('電話機の交換と設定');
  page.once('dialog', dialog => dialog.accept());
  await page.goBack();
  await expect(root.locator('#editForm')).toHaveCount(0);
  await expect(root.locator('#panelHeading')).toHaveText('電話機の交換');
  await page.goBack();
  await expect(panel(root)).toBeHidden();
});

test('受信箱などの窓は「戻る」で閉じ、下の画面は変わらない', async ({ page }) => {
  const root = await open(page);
  await route(root, 'calendar');
  await root.locator('#originInboxButton').click();
  await expect(root.locator('#originInboxDialog')).toBeVisible();
  await page.goBack();
  await expect(root.locator('#originInboxDialog')).toBeHidden();
  await expect(current(root)).toHaveText('予定');
  await page.goBack();
  await expect(current(root)).toHaveText('今日');
});

test('絞り込みの条件は、ほかの画面へ移っても「戻る」で戻る', async ({ page }) => {
  const root = await open(page);
  await addTask(page, { title: '電話機の交換' });
  await addTask(page, { title: '配線の確認' });
  await route(root, 'tasks');
  await openTaskSearch(root);await root.locator('#originTaskQuery').fill('配線');
  await expect(row(root, '電話機の交換')).toHaveCount(0);
  await route(root, 'notes');
  expect(new URL(page.url()).hash).toBe('');
  await page.goBack();
  await expect(current(root)).toHaveText('タスク');
  await expect(root.locator('#originTaskQuery')).toHaveValue('配線');
  await expect(row(root, '電話機の交換')).toHaveCount(0);
  await expect(row(root, '配線の確認')).toBeVisible();
});

test('全角・半角、ひらがな・カタカナの違いがあっても見つかり、見つけた言葉に印が付く', async ({ page }) => {
  const root = await open(page);
  await addTask(page, { title: '定期ﾊﾞｯｸｱｯﾌﾟの確認' });
  await addTask(page, { title: 'ＶＰＮの更新' });
  const search = root.locator('#originSearchInput');
  await search.fill('ばっくあっぷ');
  await expect(root.locator('#searchResults .search-hit')).toHaveCount(1);
  await expect(root.locator('#searchResults mark')).toHaveText('ﾊﾞｯｸｱｯﾌﾟ');
  await search.fill('vpn 更新');
  await expect(root.locator('#searchResults mark')).toHaveText(['ＶＰＮ', '更新']);
  await search.fill('');
  await route(root, 'tasks');
  await openTaskSearch(root);await root.locator('#originTaskQuery').fill('バックアップ');
  await expect(row(root, 'の確認')).toBeVisible();
  await expect(row(root, 'ＶＰＮの更新')).toHaveCount(0);
});
