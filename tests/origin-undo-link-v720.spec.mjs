// Ver.720: 直後の「元に戻す」、項目を直接開くリンク、通信が切れたときの帯。
import { test, expect } from '@playwright/test';

const ROOM = 'undo-link-v720';

async function open(page, { width = 1366, height = 900 } = {}) {
  await page.setViewportSize({ width, height });
  await page.route('**/*', route => new URL(route.request().url()).origin === 'http://127.0.0.1:4173'
    ? route.continue() : route.abort('blockedbyclient'));
  await page.addInitScript(room => {
    Object.defineProperty(window, 'firebaseConfig', { configurable: true, get() { return null; }, set() {} });
    // 書き込み先の権限に左右されないよう、コピーした文字は画面の中で受け取る。
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async text => { window.copied = text; } } });
    if (localStorage.getItem('systemTaskUser')) return;
    localStorage.setItem('systemTaskUser', '福冨');
    localStorage.setItem('systemTaskRoomId', room);
    localStorage.removeItem('workBoardFallbackDisplay');
  }, ROOM);
  await page.goto(`/?room=${ROOM}`, { waitUntil: 'domcontentloaded' });
  await ready(page);
  return page.locator('#modernOriginRoot');
}
const ready = page => page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true
  && document.documentElement.dataset.modernOriginReady === 'true', undefined, { timeout: 30000 });
const send = (page, command) => page.evaluate(async command => {
  const bridge = window.WorkBoardPaletteBridge, s = bridge.readSnapshot();
  const result = await bridge.dispatch({ ownerRoom: s.roomId, ownerUser: s.currentUser, ...command });
  if (!result?.ok) throw new Error(`${command.type} ${result?.error}`);
}, command);
async function addTask(page, values) {
  const defaults = await page.evaluate(() => { const s = window.WorkBoardPaletteBridge.readSnapshot(); return { assignee: s.currentUser, category: s.categories[0] }; });
  return send(page, { type: 'task.create', revision: 0, status: '未着手', description: '', requester: '', tags: '', checklist: '', checklistDone: [],
    priority: '中', dueDate: '', dueTime: '', pinned: false, ...defaults, ...values });
}
const list = (page, name) => page.evaluate(name => window.WorkBoardPaletteBridge.readSnapshot()[name], name);
const route = (root, name) => root.locator(`#desktopNav [data-route="${name}"]`).click();
const row = (root, name) => root.locator('#workspace .item-row .item-name', { hasText: name }).first();
const undo = root => root.locator('#originUndoNotice');

test('ToDoを削除しても、直後なら同じ内容と並びで戻せる', async ({ page }) => {
  const root = await open(page);
  page.on('dialog', dialog => dialog.accept());
  for (const text of ['一つ目', '二つ目', '三つ目']) await send(page, { type: 'todo.create', text, memo: `${text}のメモ` });
  await route(root, 'todos');
  const before = await list(page, 'todos');
  await root.locator('.todo-text', { hasText: '二つ目' }).click();
  await root.locator('[data-action="edit"]').first().click();
  await root.locator('[data-action="delete"]').click();
  await expect(undo(root)).toContainText('削除しました');
  expect(await list(page, 'todos')).toHaveLength(2);
  await undo(root).getByRole('button', { name: '元に戻す' }).click();
  await expect.poll(async () => (await list(page, 'todos')).map(todo => [todo.id, todo.text, todo.memo, todo.order]))
    .toEqual(before.map(todo => [todo.id, todo.text, todo.memo, todo.order]));
  await expect(undo(root)).toBeHidden();
});

test('タスクの期限だけを変えた後は元に戻せる。件名も変えたときは出さない', async ({ page }) => {
  const root = await open(page);
  await addTask(page, { title: '電話機の交換', dueDate: '2030-01-10' });
  await route(root, 'tasks');
  const edit = async change => {
    await row(root, '電話機').click();
    await root.locator('.sheet [data-action="edit"]').first().click();
    await change(root.locator('#editForm'));
    await root.locator('button[form="editForm"]').click();
  };
  await edit(form => form.locator('[name="priority"]').selectOption('高'));
  const notice = root.locator('#originDoneNotice');
  await expect(notice).toBeVisible();
  expect((await list(page, 'tasks'))[0].priority).toBe('高');
  await notice.getByRole('button', { name: '元に戻す' }).click();
  await expect.poll(async () => (await list(page, 'tasks'))[0].priority).toBe('中');
  if (await root.locator('.sheet-close').isVisible()) await root.locator('.sheet-close').click();
  await edit(async form => { await form.locator('[name="priority"]').selectOption('高'); await form.locator('[name="title"]').fill('電話機の入れ替え'); });
  await expect.poll(async () => (await list(page, 'tasks'))[0].title).toBe('電話機の入れ替え');
  await expect(notice).toBeHidden();
});

test('予定を変えた後は、変える前の日時へ戻せる', async ({ page }) => {
  const root = await open(page);
  const { currentUser, category } = await page.evaluate(() => { const s = window.WorkBoardPaletteBridge.readSnapshot(); return { currentUser: s.currentUser, category: s.categories[0] }; });
  const values = { title: '打ち合わせ', startAt: '2030-01-10T10:00', endAt: '2030-01-10T11:00', assignee: currentUser, category, relatedTaskId: '', location: '', memo: '' };
  await send(page, { type: 'schedule.create', id: '', revision: 0, values });
  const [event] = await list(page, 'schedules');
  await page.goto(`/?room=${ROOM}&open=schedule.${event.id}`); await ready(page);
  await expect(root.locator('.sheet')).toContainText('打ち合わせ');
  await root.locator('.sheet [data-action="edit"]').first().click();
  await root.locator('#editForm [name="location"]').fill('第2会議室');
  await root.locator('button[form="editForm"]').click();
  await expect(undo(root)).toBeVisible();
  expect((await list(page, 'schedules'))[0].location).toBe('第2会議室');
  await undo(root).getByRole('button', { name: '元に戻す' }).click();
  await expect.poll(async () => { const [now] = await list(page, 'schedules'); return [now.location, now.startAt, now.endAt]; }).toEqual(['', event.startAt, event.endAt]);
});

test('コピーしたリンクでその項目が開き、アドレスには残らない。無い項目は理由を示す', async ({ page }) => {
  const root = await open(page);
  await addTask(page, { title: '配線の確認' });
  await route(root, 'tasks');
  await row(root, '配線').click();
  await root.locator('.origin-task-more-actions summary').click();
  await root.locator('[data-action="copy-link"]').click();
  await expect(root.locator('#originToast')).toContainText('リンクをコピーしました');
  const link = await page.evaluate(() => window.copied);
  expect(link).toMatch(/\?room=undo-link-v720&open=task\./);
  expect(decodeURIComponent(link)).not.toContain('配線');
  await page.goto(link); await ready(page);
  await expect(root.locator('#panelHeading')).toHaveText('配線の確認');
  expect(new URL(page.url()).searchParams.has('open')).toBe(false);
  await page.goto(`/?room=${ROOM}&open=task.gone`); await ready(page);
  await expect(root.locator('#originToast')).toContainText('見つかりません', { timeout: 9000 });
});

test('通信が3秒を超えて切れたときだけ帯を出し、つながると知らせて消える', async ({ page }) => {
  const root = await open(page), bar = root.locator('#originConnection');
  const connection = online => page.evaluate(online => window.dispatchEvent(new CustomEvent('workboard:connection', { detail: { online } })), online);
  await connection(false); await page.waitForTimeout(1000); await connection(true); await page.waitForTimeout(2600);
  await expect(bar).toBeHidden();
  await connection(false);
  await expect(bar).toContainText('通信が切れています', { timeout: 5000 });
  await connection(true);
  await expect(bar).toHaveText('つながりました。');
  await expect(bar).toBeHidden({ timeout: 5000 });
});

test('文字の大きさはこの端末に残り、標準へ戻すと元の大きさになる', async ({ page }) => {
  const root = await open(page);
  await addTask(page, { title: '電話機の交換' });
  await route(root, 'tasks');
  const size = () => row(root, '電話機').evaluate(node => parseFloat(getComputedStyle(node).fontSize)), choose = value => root.locator('#originSettingsToggle').click().then(() => root.locator('#originTextSize').selectOption(value));
  const standard = await size();
  await choose('xlarge');
  await expect.poll(size).toBeCloseTo(standard * 1.25, 0);
  await page.reload(); await ready(page);
  await route(root, 'tasks');
  await expect.poll(size).toBeCloseTo(standard * 1.25, 0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await choose('standard');
  await expect.poll(size).toBe(standard);
});

test('11px未満の文字を使わない', async ({ page }) => {
  const root = await open(page);
  await addTask(page, { title: '電話機の交換', dueDate: '2030-01-10' });
  for (const name of ['today', 'tasks', 'todos', 'calendar', 'notes', 'tools']) {
    await route(root, name);
    const small = await root.evaluate(host => [...host.shadowRoot.querySelectorAll('*')].filter(node => node.checkVisibility() && !['STYLE', 'SCRIPT'].includes(node.tagName)
      && [...node.childNodes].some(child => child.nodeType === 3 && child.data.trim()) && parseFloat(getComputedStyle(node).fontSize) < 11).map(node => `${node.className} ${node.textContent.trim().slice(0, 20)}`));
    expect(small, name).toEqual([]);
  }
});
