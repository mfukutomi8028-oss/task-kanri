// iPhoneでは、キーボードが出ても画面の大きさは変わらず、見えている範囲だけが縮む。その間も、書いている面と欄が見えることを確かめる。
import { test, expect } from '@playwright/test';
import { useLocalMode } from './helpers/local-mode.mjs';
import { openRoute } from './helpers/origin-nav.mjs';
import { lower, outside, raise, useKeyboard } from './helpers/phone-keyboard.mjs';

test.use({ viewport: { width: 390, height: 664 }, hasTouch: true, isMobile: true });

async function open(page) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/*', target => new URL(target.request().url()).origin === 'http://127.0.0.1:4173' ? target.continue() : target.abort('blockedbyclient'));
  await useLocalMode(page); await useKeyboard(page);
  await page.goto('/?room=phone-keyboard', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.documentElement.dataset.modernOriginReady === 'true', undefined, { timeout: 30_000 });
  await page.evaluate(async () => {
    const bridge = window.WorkBoardPaletteBridge, state = bridge.readSnapshot();
    const saved = await bridge.dispatch({ type: 'task.create', ownerRoom: state.roomId, ownerUser: state.currentUser, revision: 0, title: '端末の点検', description: '', assignee: state.currentUser, status: state.statuses[0], category: state.categories[0], requester: '', tags: '', checklist: '', checklistDone: [], priority: '中', dueDate: '', dueTime: '', pinned: false });
    if (!saved?.ok) throw new Error('task.create');
  });
  return page.locator('#modernOriginRoot');
}
const create = async (root, kind) => { await root.locator('#createBtn').click(); await root.locator(`#createMenu [data-kind="${kind}"]`).click(); };

for (const kind of ['tasks', 'events', 'todos', 'memos']) test(`${kind}：入力中も、書いている欄とボタンがキーボードの上に見える`, async ({ page }) => {
  const root = await open(page), sheet = root.locator('#sheet');
  await create(root, kind);
  const title = sheet.locator('#editForm [name="title"]');
  await title.focus();
  // 画面が送られなかったときと、欄を見せるために送られたときの両方。
  for (const pan of [0, 180, 336]) {
    await raise(page, 336, pan);
    await expect(sheet).toHaveAttribute('data-origin-keyboard', 'true');
    await expect.poll(() => outside(title, '#sheet')).toBeLessThanOrEqual(0);
    await expect.poll(() => outside(title)).toBeLessThanOrEqual(0);
    await expect.poll(() => outside(sheet.locator('button[type="submit"]'))).toBeLessThanOrEqual(0);
  }
  await title.pressSequentially('打ち合わせの準備');
  await expect(title).toHaveValue('打ち合わせの準備');
  await lower(page);
  await expect(sheet).toHaveAttribute('data-origin-keyboard', 'false');
  expect((await sheet.boundingBox()).y + (await sheet.boundingBox()).height).toBeCloseTo(664, 0);
});

test('詳細のコメントも、入力中に欄が見える', async ({ page }) => {
  const root = await open(page);
  await openRoute(root, 390, 'tasks');
  await root.locator('.phone-row .item-name').click();
  const comment = root.locator('#originCommentText');
  await comment.focus();
  await raise(page);
  await expect.poll(() => outside(comment)).toBeLessThanOrEqual(0);
  await comment.pressSequentially('確認しました');
  await expect(comment).toContainText('確認しました');
});

test('日付は、欄のどこを押しても端末の選択が開き、選んだ日が文字で出る', async ({ page }) => {
  const root = await open(page);
  await create(root, 'events');
  const start = root.locator('#editForm [name="startAt"]'), control = root.locator('.date-touch-control').filter({ has: page.locator('[name="startAt"]') });
  await expect(root.locator('#editForm .date-segment-control-v127')).toHaveCount(0);
  // 印や文字の上でも、指が当たるのは本物の日付の欄。命令で開く方法は、iPhoneでは働かない。
  const hits = await control.evaluate(node => { const box = node.getBoundingClientRect(); return [0.05, 0.4, 0.95].map(at => node.getRootNode().elementFromPoint(box.left + box.width * at, box.top + box.height / 2)?.name); });
  expect(hits).toEqual(['startAt', 'startAt', 'startAt']);
  await start.fill('2027-01-08T13:30');
  await expect(control.locator('.date-touch-text')).toHaveText(/1月8日（金） 13:30$/);
  // 開始を動かすと、終了も同じ長さだけ動く。
  await expect(root.locator('#editForm [name="endAt"]')).toHaveValue(/^2027-01-08T/);
});
