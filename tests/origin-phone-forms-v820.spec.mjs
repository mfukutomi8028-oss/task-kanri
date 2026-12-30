// スマホの作成・編集・詳細・予定。書く欄を先に、選ぶ項目は1行ずつ、めったに使わない項目は「くわしく入力」の中に置く。
import { test, expect } from '@playwright/test';
import { useLocalMode } from './helpers/local-mode.mjs';
import { openRoute } from './helpers/origin-nav.mjs';
import { outside, raise, useKeyboard } from './helpers/phone-keyboard.mjs';

test.use({ viewport: { width: 390, height: 664 }, hasTouch: true, isMobile: true });

async function open(page, size) {
  if (size) await page.setViewportSize(size);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/*', target => new URL(target.request().url()).origin === 'http://127.0.0.1:4173' ? target.continue() : target.abort('blockedbyclient'));
  await useLocalMode(page); await useKeyboard(page);
  await page.addInitScript(() => { localStorage.setItem('systemTaskUser', '田中'); localStorage.setItem('systemTaskRoomId', 'phone-forms'); localStorage.setItem('system-task-users:phone-forms', JSON.stringify(['田中', '佐藤'])); });
  await page.goto('/?room=phone-forms', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.documentElement.dataset.modernOriginReady === 'true', undefined, { timeout: 30_000 });
  return page.locator('#modernOriginRoot');
}
const create = async (root, kind) => { await root.locator('#createBtn').click(); await root.locator(`#createMenu [data-kind="${kind}"]`).click(); };
const tasks = page => page.evaluate(() => window.WorkBoardPaletteBridge.readSnapshot().tasks);
const save = root => root.locator('#sheet button[type="submit"]').click();

for (const width of [320, 390]) test(`${width}px：タスクは件名・期限・担当だけで登録でき、ほかの項目は「くわしく入力」で足せる`, async ({ page }) => {
  const root = await open(page, { width, height: 664 }), form = root.locator('#editForm');
  await create(root, 'tasks');
  const more = form.locator('.phone-extra');
  await expect(form.locator('[name="due"]')).toBeAttached();
  await expect(form.locator('[name="projectId"]')).toBeHidden();
  // 横にはみ出す項目がない。
  expect(await root.locator('#sheet .sheet-body').evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(0);
  await form.locator('[name="title"]').fill('端末の入れ替え');
  await form.locator('[data-date-pick="tomorrow"]').first().click();
  await form.locator('[name="dueTime"]').fill('15:30');
  await expect(form.locator('.date-touch-control').filter({ has: page.locator('[name="dueTime"]') }).locator('.date-touch-text')).toHaveText('15:30');
  await more.locator('summary').first().click();
  await form.locator('[name="estimate"]').fill('2');
  await form.locator('[name="startDate"]').fill('2026-01-05');
  await save(root);
  await expect.poll(async () => (await tasks(page)).find(item => item.title === '端末の入れ替え')).toMatchObject({ dueTime: '15:30', estimate: 2 });
  expect(await page.evaluate(() => Object.values(window.WorkBoardOriginStartBridge.readSnapshot()).map(item => item.date))).toEqual(['2026-01-05']);
});

test('編集では、使っている項目があれば「くわしく入力」が開いていて、変えていない内容は残る', async ({ page }) => {
  const root = await open(page), form = root.locator('#editForm');
  await page.evaluate(async () => {
    const bridge = window.WorkBoardPaletteBridge, state = bridge.readSnapshot();
    for (const [title, tags, checklist] of [['チェックあり', '定例', '手順を確認\n実施'], ['何もなし', '', '']]) await bridge.dispatch({ type: 'task.create', ownerRoom: state.roomId, ownerUser: state.currentUser, revision: 0, title, description: '説明の文', assignee: state.currentUser, status: state.statuses[0], category: state.categories[0], requester: '', tags, checklist, checklistDone: checklist ? [true, false] : [], priority: '高', dueDate: '2027-01-08', dueTime: '10:00', pinned: false });
  });
  await openRoute(root, 390, 'tasks');
  const edit = async title => { await root.locator('.phone-row .item-name').filter({ hasText: title }).click(); await root.locator('#sheet [data-action="edit"]').click(); };
  await edit('何もなし');
  await expect(form.locator('.phone-extra')).not.toHaveAttribute('open', '');
  await root.locator('#sheet .sheet-close').click();
  await edit('チェックあり');
  await expect(form.locator('.phone-extra')).toHaveAttribute('open', '');
  await form.locator('[name="title"]').fill('チェックあり（改）');
  await save(root);
  await expect.poll(async () => (await tasks(page)).find(item => item.title === 'チェックあり（改）')).toMatchObject({ dueDate: '2027-01-08', dueTime: '10:00', priority: '高', description: '説明の文' });
  const saved = (await tasks(page)).find(item => item.title === 'チェックあり（改）');
  expect(saved.checklist.map(item => [item.text, Boolean(item.done)])).toEqual([['手順を確認', true], ['実施', false]]);
});

test('書式の道具は、本文を書いている間だけ、キーボードの上に1列で出る', async ({ page }) => {
  const root = await open(page);
  await create(root, 'tasks');
  const tools = root.locator('#editForm .phone-write .origin-note-format-tools');
  await expect(tools).toBeHidden();
  await root.locator('#originTaskDescription').focus();
  await raise(page);
  await expect(tools).toBeVisible();
  await expect.poll(() => outside(tools)).toBeLessThanOrEqual(0);
  expect((await tools.boundingBox()).height).toBeLessThan(64);
  await root.locator('#editForm [name="title"]').focus();
  await expect(tools).toBeHidden();
});

test('予定とメモも、スマホの並びから登録できる', async ({ page }) => {
  const root = await open(page), form = root.locator('#editForm');
  await create(root, 'events');
  await form.locator('[name="title"]').fill('定例会議');
  await form.locator('[name="memo"]').fill('議題を確認');
  await form.locator('[name="allDay"]').check();
  await expect(form.locator('[name="startAt"]')).toBeHidden();
  await form.locator('[name="dayFrom"]').fill('2027-01-12');
  await save(root);
  await expect.poll(() => page.evaluate(() => window.WorkBoardPaletteBridge.readSnapshot().schedules.some(item => item.title === '定例会議' && item.memo === '議題を確認'))).toBe(true);
  await create(root, 'memos');
  await form.locator('[name="title"]').fill('手順のメモ');
  await root.locator('#originBusinessMemoBody').click();
  await page.keyboard.type('手順を書く');
  await form.locator('[name="paperColor"][value="mint"]').check();
  await save(root);
  await expect(root.locator('#sheet')).toBeHidden();
});

test('予定は、期間の文字を押すと日付を選べ、選んだ週へ移る', async ({ page }) => {
  const root = await open(page);
  await openRoute(root, 390, 'calendar');
  const period = root.locator('.calendar-tools .period'), before = await period.textContent();
  const hit = await period.evaluate(node => { const box = node.getBoundingClientRect(); return node.getRootNode().elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)?.id; });
  expect(hit).toBe('originDateJump');
  await root.locator('#originDateJump').fill('2027-03-10');
  await expect(period).toContainText('3月');
  expect(await period.textContent()).not.toBe(before);
  await root.locator('[data-action="pick-today"]').first().click();
  await expect(period).toHaveText(before);
});

test('詳細の「…」は、ほかの操作を面の中に出し、外を押すと閉じる。コメントは書き始めると道具が出る', async ({ page }) => {
  const root = await open(page);
  await create(root, 'tasks');
  await root.locator('#editForm [name="title"]').fill('端末の点検');
  await save(root);
  await expect(root.locator('#sheet')).toBeHidden();
  await openRoute(root, 390, 'tasks');
  await root.locator('.phone-row .item-name').click();
  const more = root.locator('.origin-task-more-actions'), copy = more.locator('[data-action="task-copy"]');
  await more.locator('summary').click();
  await expect(copy).toBeVisible();
  await root.locator('#panelHeading').click();
  await expect(copy).toBeHidden();
  const send = root.locator('#originCommentForm [type="submit"]');
  await expect(send).toBeHidden();
  await root.locator('#originCommentText').click();
  await page.keyboard.type('確認しました');
  await send.click();
  await expect(root.locator('.origin-comment-history')).toContainText('確認しました');
});
