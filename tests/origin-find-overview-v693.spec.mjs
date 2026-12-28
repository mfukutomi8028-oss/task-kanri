// Ver.693: くわしい条件、条件の保存、検索の拡大、見守り、一覧の列、今日のまとまり。
import { test, expect } from '@playwright/test';
import fs from 'node:fs';

const ROOM = 'find-overview-v693';

async function load(page) {
  await page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true
    && document.documentElement.dataset.modernOriginReady === 'true', undefined, { timeout: 30000 });
}
async function open(page, { width = 1366, height = 900 } = {}) {
  await page.setViewportSize({ width, height });
  await page.route('**/*', route => new URL(route.request().url()).origin === 'http://127.0.0.1:4173'
    ? route.continue() : route.abort('blockedbyclient'));
  await page.addInitScript(room => {
    Object.defineProperty(window, 'firebaseConfig', { configurable: true, get() { return null; }, set() {} });
    if (localStorage.getItem('systemTaskUser')) return;
    localStorage.setItem('systemTaskUser', '福冨');
    localStorage.setItem('systemTaskRoomId', room);
    localStorage.removeItem('workBoardFallbackDisplay');
  }, ROOM);
  await page.goto(`/?room=${ROOM}`, { waitUntil: 'domcontentloaded' });
  await load(page);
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
  await send(page, { type: 'task.create', revision: 0, status: '未着手', description: '', requester: '', tags: '', checklist: '', checklistDone: [],
    priority: '中', dueDate: '', dueTime: '', pinned: false, ...defaults, ...values });
  return page.evaluate(title => window.WorkBoardPaletteBridge.readSnapshot().tasks.find(task => task.title === title), values.title);
}
const names = root => root.locator('#workspace .item-row .item-name').evaluateAll(items => items.map(item => item.textContent.trim()).sort());
const tasksRoute = root => root.locator('#desktopNav [data-route="tasks"]:visible, #mobileNav [data-route="tasks"]:visible').first().click();
async function choose(root, field, labels) {
  if (await root.locator('#taskConditionAdd').getAttribute('aria-expanded') !== 'true') await root.locator('#taskConditionAdd').click();
  await root.locator(`[data-action="condition-field"][data-value="${field}"]`).click();
  for (const label of labels) await root.getByLabel(label, { exact: true }).check();
}
const seed = async page => {
  await addTask(page, { title: '高い急ぎ', priority: '高', status: '対応中' });
  await addTask(page, { title: '緊急の修理', priority: '緊急', status: '未着手' });
  await addTask(page, { title: '低い整理', priority: '低', status: '対応中', requester: '総務' });
};

test('条件を組み合わせて絞り込み、戻る・進む・再読み込みでも残り、札で外せる', async ({ page }) => {
  const root = await open(page);
  await seed(page);
  await tasksRoute(root);
  await choose(root, 'priority', ['高', '緊急']);
  await expect.poll(() => names(root)).toEqual(['緊急の修理', '高い急ぎ']);
  await choose(root, 'status', ['対応中']);
  await expect.poll(() => names(root)).toEqual(['高い急ぎ']);
  await expect(root.locator('.condition-chip')).toHaveCount(2);
  await page.reload();
  await load(page);
  await expect.poll(() => names(root)).toEqual(['高い急ぎ']);
  await page.goBack();
  await expect.poll(() => names(root)).toEqual(['緊急の修理', '高い急ぎ']);
  await page.goForward();
  await expect.poll(() => names(root)).toEqual(['高い急ぎ']);
  await root.locator('[data-action="task-reset"]').first().click();
  await expect(root.locator('.condition-chip')).toHaveCount(0);
  await expect.poll(async () => (await names(root)).length).toBe(3);
});

test('条件に名前を付けて残し、左メニューから並び順ごと開き、解除すると普段の表示に戻る', async ({ page }) => {
  const root = await open(page);
  await seed(page);
  await tasksRoute(root);
  await choose(root, 'status', ['対応中']);
  await root.locator('[data-action="condition-close"]').click();
  await root.locator('[data-action="task-layout"][data-value="board"]').click();
  await root.locator('#savedFilterButton').click();
  const dialog = root.locator('#savedFilterDialog');
  await dialog.locator('[data-saved="save"]').click();
  await expect(dialog.locator('.saved-filter-error')).toHaveText('名前を入力してください。');
  await dialog.locator('[name="name"]').fill('対応中の仕事');
  await dialog.locator('[data-saved="save"]').click();
  await expect(dialog).toBeHidden();

  const link = root.locator('[data-action="saved-filter-open"]');
  await expect(link).toHaveText('対応中の仕事2');
  await expect(link).toHaveAttribute('aria-current', 'page');
  await root.locator('[data-action="task-layout"][data-value="list"]').click();
  await root.locator('[data-action="task-reset"]').first().click();
  await link.click();
  await expect(root.locator('[data-action="task-layout"][data-value="board"]')).toHaveAttribute('aria-pressed', 'true');
  await root.locator('[data-action="task-reset"]').first().click();
  await expect(root.locator('[data-action="task-layout"][data-value="list"]')).toHaveAttribute('aria-pressed', 'true');

  await page.reload();
  await load(page);
  await link.click();
  await root.locator('#savedFilterButton').click();
  page.once('dialog', message => message.accept());
  await dialog.locator('[data-saved="delete"]').click();
  await expect(link).toHaveCount(0);
  expect((await page.evaluate(() => window.WorkBoardPaletteBridge.readSnapshot().tasks.length))).toBe(3);
});

test('検索で番号・コメント・資料が見つかり、コメントはその場所を開く', async ({ page }) => {
  const root = await open(page);
  const project = await send(page, { type: 'project.save', values: { name: '端末の入れ替え', color: 'teal', description: '' } });
  await seed(page);
  const task = await addTask(page, { title: '棚の確認', projectId: project.id });
  await send(page, { type: 'task.comment', id: task.id, revision: task.revision, replyTo: '', notify: [], text: '予備の鍵は<b>青い箱</b>に入れました。', commentType: '作業メモ' });
  const search = root.locator('#originSearchInput');
  await search.fill('青い箱');
  const hit = root.locator('.search-hit[data-comment]');
  await expect(hit).toHaveCount(1);
  await expect(hit).toContainText('<b>青い箱</b>');
  await expect(hit.locator('mark')).toHaveText('青い箱');
  await hit.click();
  await expect(root.locator('.origin-comment-list .is-found')).toContainText('青い箱');
  await page.keyboard.press('Escape');
  const number = await page.waitForFunction(id => window.WorkBoardPaletteBridge.readSnapshot().tasks.find(item => item.id === id).number, task.id);
  await search.fill(`#${await number.jsonValue()}`);
  await expect(root.locator('.search-hit')).toHaveCount(1);
  await expect(root.locator('.search-hit')).toContainText('棚の確認');
});

test('見守ると見守り中と今日に出て、外すと消える', async ({ page }) => {
  const root = await open(page);
  await seed(page);
  await addTask(page, { title: '人に頼んだ仕事', assignee: '' });
  await tasksRoute(root);
  await root.locator('#workspace .item-name', { hasText: '人に頼んだ仕事' }).click();
  const watch = root.locator('#originTaskWatch');
  await expect(watch).toHaveAttribute('aria-pressed', 'false');
  await watch.click();
  await expect(watch).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await root.locator('[data-action="task-filter"][data-value="watching"]').click();
  await expect.poll(() => names(root)).toEqual(['人に頼んだ仕事']);
  await root.locator('#desktopNav [data-route="today"]').click();
  await root.locator('[data-action="today-group"][data-value="watching"]').click();
  await expect(root.locator('.focus-item')).toHaveCount(1);
  await root.locator('.focus-item .focus-name').click();
  await watch.click();
  await expect(watch).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Escape');
  await expect(root.locator('[data-action="today-group"][data-value="watching"]')).toHaveCount(0);
});

test('今日のまとまりの数字は、開いた一覧の件数と同じ', async ({ page }) => {
  const root = await open(page);
  await seed(page);
  await addTask(page, { title: '確認してもらう仕事', status: '確認待ち' });
  await addTask(page, { title: '来月の仕事', startDate: '2099-01-01' });
  for (const group of ['own', 'review']) {
    await root.locator('#desktopNav [data-route="today"]').click();
    const button = root.locator(`[data-action="today-group"][data-value="${group}"]`);
    const count = Number(await button.locator('small').textContent());
    await button.click();
    await root.locator('[data-action="today-group-open"]').click();
    await expect.poll(async () => (await names(root)).length).toBe(count);
  }
});

test('一覧の列を選ぶと再読み込み後も残り、選んだ列だけをCSVに書き出し、狭い幅では後ろから隠れる', async ({ page }) => {
  const root = await open(page);
  await seed(page);
  await tasksRoute(root);
  await root.locator('#taskColumnsButton').click();
  for (const label of ['番号', '依頼者', '開始日', '登録日', '更新日', 'タグ']) await root.locator('#taskColumnsPanel').getByLabel(label, { exact: true }).check();
  await expect(root.locator('#taskColumn-project')).toBeDisabled();
  await root.locator('#taskColumn-tags').uncheck();
  await expect(root.locator('#taskColumn-project')).toBeEnabled();
  const [download] = await Promise.all([page.waitForEvent('download'), root.locator('[data-action="columns-csv"][data-value="chosen"]').click()]);
  const csv = fs.readFileSync(await download.path(), 'utf8');
  expect(csv.replace(/^\ufeff/, '').split(/\r?\n/)[0]).toBe('件名,担当,期限,番号,依頼者,開始日,登録日,更新日');
  expect(csv).toContain('低い整理,福冨,');
  await root.locator('[data-action="columns-close"]').click();
  await page.waitForTimeout(600);
  await page.reload();
  await load(page);
  await tasksRoute(root);
  const heads = root.locator('.task-columns-head > span:visible');
  await expect(heads).toHaveCount(8);
  await page.setViewportSize({ width: 800, height: 900 });
  await expect(heads).toHaveText(['件名', '担当', '期限']);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(root.locator('.task-columns-head')).toBeHidden();
  expect(await page.evaluate(() => document.scrollingElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});
