// Ver.721: 詳細を開いたまま、期限・担当・状態・優先度を変える。期限の早選び。
import { test, expect } from '@playwright/test';

const ROOM = 'quick-edit-v721';
async function open(page, { width = 1366, height = 900 } = {}) {
  await page.setViewportSize({ width, height });
  await page.clock.setFixedTime(new Date('2029-12-31T09:00:00+09:00'));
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
  await page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true
    && document.documentElement.dataset.modernOriginReady === 'true', undefined, { timeout: 30000 });
  return page.locator('#modernOriginRoot');
}
const send = (page, command) => page.evaluate(async command => {
  const bridge = window.WorkBoardPaletteBridge, s = bridge.readSnapshot();
  const result = await bridge.dispatch({ ownerRoom: s.roomId, ownerUser: s.currentUser, assignee: s.currentUser, category: s.categories[0], ...command });
  if (!result?.ok) throw new Error(`${command.type} ${result?.error}`);
}, command);
const addTask = (page, values) => send(page, { type: 'task.create', revision: 0, status: '未着手', description: '', requester: '', tags: '', checklist: '', checklistDone: [],
  priority: '中', dueDate: '', dueTime: '', pinned: false, ...values });
const task = page => page.evaluate(() => { const t = window.WorkBoardPaletteBridge.readSnapshot().tasks[0]; return { priority: t.priority, status: t.status, dueDate: t.dueDate, dueTime: t.dueTime || '' }; });
async function openDetail(page, root) {
  await root.locator('[data-route="tasks"]:visible').first().click();
  await root.locator('#workspace .item-row .item-name').first().click();
  await expect(root.locator('.origin-task-facts')).toBeVisible();
}

test('詳細のまま、優先度と状態を変えられ、直後なら戻せる', async ({ page }) => {
  const root = await open(page);
  await addTask(page, { title: '電話機の交換', dueDate: '2030-01-10' });
  await openDetail(page, root);
  await root.locator('[data-fact="priority"]').selectOption('高');
  await expect.poll(async () => (await task(page)).priority).toBe('高');
  await expect(root.locator('[data-fact="priority"]')).toBeFocused();
  await root.locator('#originDoneNotice').getByRole('button', { name: '元に戻す' }).click();
  await expect.poll(async () => (await task(page)).priority).toBe('中');
  await expect(root.locator('[data-fact="priority"]')).toHaveValue('中');
  await root.locator('[data-fact="status"]').selectOption('対応中');
  await expect.poll(async () => (await task(page)).status).toBe('対応中');
  await expect(root.locator('.origin-task-facts')).toBeVisible();
});

test('期限は早選びか、数字の入力で変えられる。Escでは変えない', async ({ page }) => {
  const root = await open(page);
  await addTask(page, { title: '電話機の交換', dueDate: '2030-01-10', dueTime: '15:00' });
  await openDetail(page, root);
  const openDue = () => root.locator('[data-fact-open]').click();
  for (const [name, date] of [['明日', '2030-01-01'], ['来週の月曜', '2030-01-07'], ['月末', '2029-12-31']]) {
    await openDue();
    await root.locator('[data-fact-due]').getByRole('button', { name, exact: true }).click();
    await expect.poll(async () => (await task(page)).dueDate).toBe(date);
    expect((await task(page)).dueTime).toBe('15:00');
    await expect(root.locator('[data-fact-open]')).toBeFocused();
  }
  await openDue();
  await page.keyboard.type('20300228');
  await page.keyboard.press('Escape');
  await expect(root.locator('[data-fact-due]')).toHaveCount(0);
  await expect(root.locator('.origin-task-facts')).toBeVisible();
  expect((await task(page)).dueDate).toBe('2029-12-31');
  await openDue();
  await page.keyboard.type('20300228');
  await root.getByRole('button', { name: '期限を保存' }).click();
  await expect.poll(async () => (await task(page)).dueDate).toBe('2030-02-28');
  await openDue();
  await root.locator('[data-fact-due]').getByRole('button', { name: 'なし', exact: true }).click();
  await expect.poll(async () => task(page)).toMatchObject({ dueDate: '', dueTime: '' });
  await root.locator('#originDoneNotice').getByRole('button', { name: '元に戻す' }).click();
  await expect.poll(async () => task(page)).toMatchObject({ dueDate: '2030-02-28', dueTime: '15:00' });
});

test('タスクの登録画面でも早選びが使える', async ({ page }) => {
  const root = await open(page, { width: 390, height: 844 });
  await addTask(page, { title: '電話機の交換' });
  await openDetail(page, root);
  await root.locator('.sheet [data-action="edit"]').first().click();
  await root.locator('#editForm .date-picks').getByRole('button', { name: '3日後' }).click();
  await expect(root.locator('#editForm [name="due"]')).toHaveValue('2030-01-03');
  await root.locator('button[form="editForm"]').click();
  await expect.poll(async () => (await task(page)).dueDate).toBe('2030-01-03');
});

const paste = (locator, text) => locator.evaluate((node, text) => {
  const data = new DataTransfer(); data.setData('text/plain', text);
  node.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true, composed: true }));
}, text);
const newTask = root => root.locator('.origin-page-primary[data-action="new"][data-kind="tasks"]').click();
const full = page => page.evaluate(() => window.WorkBoardPaletteBridge.readSnapshot().tasks[0]);

test('件名に書いた期限・優先度・分類を欄へ入れ、外した語は件名に残す', async ({ page }) => {
  const root = await open(page);
  await root.locator('[data-route="tasks"]:visible').first().click();
  await newTask(root);
  const form = root.locator('#editForm'), title = form.locator('[name="title"]');
  await title.fill('電話機の交換 明日 !高');
  await expect(form.locator('[name="due"]')).toHaveValue('2030-01-01');
  await expect(form.locator('[name="priority"]')).toHaveValue('高');
  await form.getByRole('button', { name: /^優先度 高/ }).click();
  await expect(form.locator('[name="priority"]')).toHaveValue('中');
  // 打った直後にCtrl+Enterで保存しても、読み取りが間に合う。
  await title.fill('電話機の交換 明日 15:00 !高');
  await title.press('Control+Enter');
  await expect.poll(async () => (await full(page))?.title).toBe('電話機の交換 !高');
  expect(await full(page)).toMatchObject({ dueDate: '2030-01-01', dueTime: '15:00', priority: '中' });
});

test('チェックリストへ複数行を貼り、キーとつまむ操作で並べ替える', async ({ page }) => {
  const root = await open(page);
  await root.locator('[data-route="tasks"]:visible').first().click();
  await newTask(root);
  const form = root.locator('#editForm');
  await form.locator('[name="title"]').fill('手順');
  await form.locator('.origin-task-optional > summary').first().click();
  await form.locator('[data-action="task-check-add"]').click();
  const texts = () => form.locator('[name="checkText"]').evaluateAll(nodes => nodes.map(node => node.value));
  await paste(form.locator('[name="checkText"]'), '・配線を外す\r\n\r\n1. 本体を替える\r\n1.5倍の長さの線\r\n□ 動作を確認');
  await form.getByRole('button', { name: '4件の項目にする' }).click();
  expect(await texts()).toEqual(['配線を外す', '本体を替える', '1.5倍の長さの線', '動作を確認']);
  await form.locator('[name="checkText"]').nth(3).press('Alt+ArrowUp');
  expect(await texts()).toEqual(['配線を外す', '本体を替える', '動作を確認', '1.5倍の長さの線']);
  const drag = async (from, to, end) => {
    const a = await form.locator('[data-check-grip]').nth(from).boundingBox(), b = await form.locator('[data-check-grip]').nth(to).boundingBox();
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height - 4, { steps: 8 }); await end();
  };
  await form.locator('[data-check-grip]').nth(3).scrollIntoViewIfNeeded();
  await drag(0, 2, () => page.mouse.up());
  expect(await texts()).toEqual(['本体を替える', '動作を確認', '配線を外す', '1.5倍の長さの線']);
  await drag(0, 3, async () => { await page.keyboard.press('Escape'); await page.mouse.up(); });
  expect(await texts()).toEqual(['本体を替える', '動作を確認', '配線を外す', '1.5倍の長さの線']);
  await expect(form).toBeVisible();
  await form.locator('[name="title"]').press('Control+Enter');
  await expect.poll(async () => (await full(page))?.checklist.map(item => item.text)).toEqual(['本体を替える', '動作を確認', '配線を外す', '1.5倍の長さの線']);
});

test('ToDoへ複数行を貼ると、貼った順に登録できる。1件のままも選べる', async ({ page }) => {
  const root = await open(page);
  await root.locator('[data-route="todos"]:visible').first().click();
  const input = root.locator('#workspace [data-form="quick-todo"] [name="title"]');
  await paste(input, '- 牛乳\n- 電池');
  await root.getByRole('button', { name: '1件のまま入れる' }).click();
  await expect(input).toHaveValue('牛乳 電池');
  await input.fill('');
  await paste(input, '一つ目\n二つ目\n三つ目');
  await root.getByRole('button', { name: '3件の項目にする' }).click();
  await expect(root.locator('.todo-entry .todo-text')).toHaveText(['一つ目', '二つ目', '三つ目']);
  await expect(root.locator('.list-paste')).toHaveCount(0);
});

test('選んだ文字にURLを貼るとリンクになり、定型文を書きかけの途中へ入れられる', async ({ page }) => {
  const root = await open(page);
  await addTask(page, { title: '電話機の交換' });
  await openDetail(page, root);
  const box = root.locator('#originCommentText');
  await box.click();
  await page.keyboard.type('手順書を見る');
  for (let i = 0; i < 3; i += 1) await page.keyboard.press('ArrowLeft');
  for (let i = 0; i < 3; i += 1) await page.keyboard.press('Shift+ArrowLeft');
  await paste(box, 'https://example.com/a_(1)?x=1');
  await expect(box).toHaveText('[手順書](https://example.com/a_%281%29?x=1)を見る');
  await page.keyboard.press('Control+z');
  await expect(box).toHaveText('手順書を見る');
  await page.keyboard.press('Control+y');
  await page.keyboard.press('Control+End');
  await root.locator('.phrase-menu > summary').click();
  await root.locator('[data-phrase-text]').fill('折り返します。');
  await root.locator('[data-phrase-text]').press('Enter');
  await root.getByRole('button', { name: '折り返します。', exact: true }).click();
  await expect(box).toHaveText('[手順書](https://example.com/a_%281%29?x=1)を見る折り返します。');
  await box.press('Control+Enter');
  const link = root.locator('.origin-comment-history a', { hasText: '手順書' });
  await expect(link).toHaveAttribute('href', 'https://example.com/a_%281%29?x=1');
  await expect(root.locator('.origin-comment-history .rich-text').first()).toHaveText('手順書を見る折り返します。');
});
