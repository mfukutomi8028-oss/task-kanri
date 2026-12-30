import { openRoute, openSettings } from './helpers/origin-nav.mjs';
import { test, expect } from '@playwright/test';

// キーだけの操作と、画面ごとの使い方を、端末内だけの合成データで確認する。
const ROOM = 'test-keys';
async function open(page, width = 1366) {
  await page.setViewportSize({ width, height: 860 });
  await page.route('**/*', route => new URL(route.request().url()).origin === 'http://127.0.0.1:4173' ? route.continue() : route.abort('blockedbyclient'));
  await page.addInitScript(room => {
    Object.defineProperty(window, 'firebaseConfig', { configurable: true, get: () => null, set() {} });
    localStorage.setItem('systemTaskRoomId', room); localStorage.setItem('systemTaskUser', '田中');
    localStorage.setItem(`system-task-users:${room}`, JSON.stringify(['田中', '佐藤']));
  }, ROOM);
  page.on('dialog', dialog => dialog.accept());
  await page.goto(`/?room=${ROOM}`);
  await page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true && document.documentElement.dataset.modernOriginReady === 'true');
  await page.evaluate(async () => {
    // 前提タスクの情報は通信でしか届かない。ここでは、前提が無いものとして扱う。
    window.WorkBoardCompletionGuardV149 = { ...window.WorkBoardCompletionGuardV149, guardCompletion: () => false };
    const bridge = window.WorkBoardPaletteBridge, { roomId, currentUser } = bridge.readSnapshot();
    for (const title of ['一番目', '二番目', '三番目']) {
      const result = await bridge.dispatch({ type: 'task.create', ownerRoom: roomId, ownerUser: currentUser, revision: 0, title, status: '未着手', assignee: '田中', category: 'PC', priority: '中', dueDate: '', description: '' });
      if (!result?.ok) throw new Error(result?.error);
    }
  });
  return page.locator('#modernOriginRoot');
}
const go = (root, name) => openRoute(root, null, name);
const focused = page => page.evaluate(() => document.querySelector('#modernOriginRoot').shadowRoot.activeElement?.title || '');
const shot = async (page, name) => { if (process.env.SHOT) { await page.waitForTimeout(250); await page.screenshot({ path: `${process.env.SHOT}/${name}.png` }); } };

test('上下・開く・完了・検索・新規をキーだけで行える', async ({ page }) => {
  const root = await open(page);
  await go(root, 'tasks');
  const order = await root.locator('#workspace .item-name').evaluateAll(list => list.map(node => node.title));
  await page.keyboard.press('j'); expect(await focused(page)).toBe(order[0]);
  await page.keyboard.press('j'); expect(await focused(page)).toBe(order[1]);
  await shot(page, 'keys-focus');
  await page.keyboard.press('k'); expect(await focused(page)).toBe(order[0]);
  await page.keyboard.press('k'); expect(await focused(page)).toBe(order[0]);
  await page.keyboard.press('Enter');
  await expect(root.locator('#sheet')).toBeVisible();
  // 詳細を開いている間は、後ろの一覧を動かさない。
  await page.keyboard.press('c'); await page.keyboard.press('n'); await page.keyboard.press('/');
  await expect(root.locator('#sheet')).toContainText(order[0]);
  await page.keyboard.press('Escape'); await expect(root.locator('#sheet')).toBeHidden();
  await expect.poll(() => focused(page)).toBe(order[0]);
  await page.keyboard.press('c');
  await expect.poll(() => page.evaluate(title => window.WorkBoardPaletteBridge.readSnapshot().tasks.find(task => task.title === title).status, order[0])).toBe('完了');
  // 完了した行が消えても、続けて次を選べる。
  await expect.poll(() => focused(page)).toBe(order[1]);
  expect(await page.evaluate(() => window.WorkBoardPaletteBridge.readSnapshot().tasks.filter(task => task.status === '完了').length)).toBe(1);
  await page.keyboard.press('/');
  await expect(root.locator('#originSearchInput')).toBeFocused();
  await page.keyboard.type('jknc?/');
  await expect(root.locator('#originSearchInput')).toHaveValue('jknc?/');
  await page.keyboard.press('Escape'); await page.evaluate(() => document.querySelector('#modernOriginRoot').shadowRoot.activeElement?.blur());
  await page.keyboard.press('n');
  await expect(root.locator('#sheet form')).toBeVisible();
});
test('入力欄・変換中・Ctrlと一緒のときは動かず、設定で止められる', async ({ page }) => {
  const root = await open(page);
  await go(root, 'todos');
  await root.locator('[data-form="quick-todo"] [name="title"]').fill('');
  await page.keyboard.type('Nn?');
  await expect(root.locator('[data-form="quick-todo"] [name="title"]')).toHaveValue('Nn?');
  await expect(root.locator('#sheet')).toBeHidden();
  await go(root, 'tasks');
  const send = init => page.evaluate(options => document.body.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, composed: true, ...options })), init);
  for (const init of [{ key: 'n', isComposing: true }, { key: 'n', keyCode: 229 }, { key: 'n', ctrlKey: true }, { key: 'n', altKey: true }, { key: 'N', shiftKey: true }, { key: 'n', repeat: true }]) expect(await send(init)).toBe(true);
  await expect(root.locator('#sheet')).toBeHidden();
  await page.keyboard.press('?');
  const dialog = root.locator('#originGuideDialog');
  await expect(dialog).toBeVisible();
  await dialog.getByText('1文字のキー操作を使う').click();
  await expect(dialog.locator('.guide-keys')).toHaveClass(/is-off/);
  await dialog.getByRole('button', { name: '閉じる' }).click();
  await page.keyboard.press('n'); await page.keyboard.press('?');
  await expect(root.locator('#sheet')).toBeHidden(); await expect(dialog).toHaveCount(0);
  await page.keyboard.press('Control+k'); await expect(root.locator('#originSearchInput')).toBeFocused();
  // 止めた後も、設定から開いて戻せる。読み込み直しても設定は残る。
  await page.reload(); await page.waitForFunction(() => document.documentElement.dataset.modernOriginReady === 'true');
  await openSettings(root); await root.locator('#originGuideButton').click();
  await expect(dialog.getByRole('checkbox')).not.toBeChecked();
  await dialog.getByText('1文字のキー操作を使う').click(); await dialog.getByRole('button', { name: '閉じる' }).click(); await expect(dialog).toHaveCount(0);
  await page.keyboard.press('?'); await expect(dialog).toBeVisible();
});
for (const width of [1366, 390]) test(`${width}px：どの画面にも使い方の印があり、図と説明の番号が合う`, async ({ page }) => {
  const root = await open(page, width);
  for (const [name, title] of [['today', '今日'], ['tasks', 'タスク'], ['todos', 'ToDo'], ['calendar', '予定'], ['notes', 'メモ'], ['tools', 'その他']]) {
    await go(root, name);
    const mark = root.locator('#workspace').getByRole('button', { name: 'この画面の使い方' });
    await expect(mark).toHaveCount(1);
    if (['today', 'tasks', 'notes'].includes(name)) await shot(page, `guide-head-${name}-${width}`);
    // スマホでは「メニュー」の「使い方」から、いま見ている画面の説明を出す。
    const open=async()=>{if(width>770)return mark.click();await root.locator('#sideToggle').click();await root.locator('.phone-menu [data-action=guide]').click();};
    await open();
    const dialog = root.locator('#originGuideDialog');
    await expect(dialog.getByRole('heading', { level: 2 })).toHaveText(`「${title}」の使い方`);
    expect(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
    if (name === 'tasks') await shot(page, `guide-${width}`);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0); if (width > 770) await expect(mark).toBeFocused();
  }
  const wrong = await page.evaluate(() => Object.entries(window.WorkBoardOriginGuide.GUIDES).filter(([, guide]) => guide.boxes.map(box => box[4]).filter(Boolean).sort().join() !== guide.points.map((_, at) => at + 1).join()).map(([id]) => id));
  expect(wrong).toEqual([]);
});
