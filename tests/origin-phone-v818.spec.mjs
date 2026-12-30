// スマホの指の操作。指で押す・なぞる・長く押す動きを、実際のタッチとして送って確かめる。
import { test, expect } from '@playwright/test';
import { useLocalMode } from './helpers/local-mode.mjs';
import { openMenu } from './helpers/origin-phone.mjs';
import { openRoute } from './helpers/origin-nav.mjs';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

const TITLES = ['端末の点検', '資料の更新', '備品の発注'];

async function open(page, { motion = 'reduce', route = 'tasks' } = {}) {
  await page.emulateMedia({ reducedMotion: motion });
  await page.route('**/*', target => new URL(target.request().url()).origin === 'http://127.0.0.1:4173' ? target.continue() : target.abort('blockedbyclient'));
  await useLocalMode(page);
  await page.goto('/?room=phone-gestures', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.documentElement.dataset.modernOriginReady === 'true', undefined, { timeout: 30_000 });
  await page.evaluate(async titles => {
    const bridge = window.WorkBoardPaletteBridge, state = bridge.readSnapshot();
    const now = new Date(), today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    for (const title of titles) {
      const saved = await bridge.dispatch({ type: 'task.create', ownerRoom: state.roomId, ownerUser: state.currentUser, revision: 0, title, description: '', assignee: state.currentUser, status: state.statuses[0], priority: '中', category: state.categories[0], requester: '', tags: '', checklist: '', checklistDone: [], dueDate: today, dueTime: '', pinned: false });
      if (!saved?.ok) throw new Error('task.create');
    }
    for (const text of ['返信する', '連絡する']) await bridge.dispatch({ type: 'todo.create', text, memo: '' });
  }, TITLES);
  const root = page.locator('#modernOriginRoot');
  await openRoute(root, 390, route);
  const session = await page.context().newCDPSession(page);
  const send = (type, x, y) => session.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
  // from から to へ指を動かす。hold は動かす前に押し続ける時間、during は指を離す前の確認。
  const drag = async (from, to, { hold = 0, during } = {}) => {
    await send('touchStart', ...from);
    if (hold) await page.waitForTimeout(hold);
    for (let step = 1; step <= 10; step += 1) { await send('touchMove', from[0] + (to[0] - from[0]) * step / 10, from[1] + (to[1] - from[1]) * step / 10); await page.waitForTimeout(16); }
    if (during) await during();
    await send('touchEnd');
  };
  const swipe = async (row, distance, options) => {
    const box = await row.boundingBox(), y = box.y + box.height / 2, x = distance > 0 ? box.x + 90 : box.x + box.width - 60;
    await drag([x, y], [x + distance, y + 3], options);
  };
  const task = title => page.evaluate(name => window.WorkBoardPaletteBridge.readSnapshot().tasks.find(item => item.title === name), title);
  const row = title => root.locator('.origin-task-collection .phone-row').filter({ hasText: title });
  return { root, drag, swipe, task, row };
}

test('右へなぞると完了し、「元に戻す」で戻せる。途中で戻すと何も起きない', async ({ page }) => {
  const { root, swipe, task, row } = await open(page);
  await swipe(row('端末の点検'), 40);
  await page.waitForTimeout(300);
  expect((await task('端末の点検')).completed).toBe(false);
  await swipe(row('端末の点検'), 150);
  await expect(row('端末の点検')).toHaveCount(0);
  expect((await task('端末の点検')).completed).toBe(true);
  await root.locator('.done-notice:visible').getByRole('button', { name: '元に戻す' }).click();
  await expect(row('端末の点検')).toHaveCount(1);
  expect((await task('端末の点検')).completed).toBe(false);
});

test('スマホの完了は何もたずねず、「…」にも完了の操作は1つだけ', async ({ page }) => {
  const { root, task, row } = await open(page), asked = [];
  page.on('dialog', dialog => { asked.push(dialog.message()); void dialog.accept(); });
  await root.locator('.phone-row').filter({ hasText: '端末の点検' }).locator('[data-action="task-done"]').tap();
  await expect(row('端末の点検')).toHaveCount(0);
  expect(asked).toEqual([]);
  await openMenu(root, '資料の更新');
  const done = root.locator('#phoneSheet').getByRole('button', { name: /完了/ });
  await expect(done).toHaveCount(1);
  await done.click();
  await expect.poll(async () => (await task('資料の更新')).completed).toBe(true);
  expect(asked).toEqual([]);
});

test('指の操作の案内は、使うか「わかりました」を押すと、次からは出ない', async ({ page }) => {
  const { root, swipe, row } = await open(page), hint = root.locator('.phone-hint');
  await expect(hint).toContainText('右へなぞると完了');
  await swipe(row('端末の点検'), 40);
  await expect(hint).toBeVisible();
  await openRoute(root, 390, 'todos');
  await expect(hint).toContainText('「あとで」');
  await hint.getByRole('button', { name: 'わかりました' }).tap();
  await expect(hint).toHaveCount(0);
  await openRoute(root, 390, 'tasks');
  await expect(row('端末の点検')).toBeVisible();
  await expect(hint).toHaveCount(0);
});

test('左へなぞると期限を選べ、日を1回押すだけで変わる', async ({ page }) => {
  const { root, swipe, task, row } = await open(page);
  const before = (await task('資料の更新')).dueDate;
  await swipe(row('資料の更新'), -160);
  const sheet = root.locator('#phoneSheet');
  await expect(sheet).toBeVisible();
  await expect(sheet.locator('h2')).toHaveText('資料の更新');
  await sheet.getByRole('button', { name: /^明日/ }).click();
  await expect(sheet).toBeHidden();
  await expect.poll(async () => (await task('資料の更新')).dueDate).not.toBe(before);
});

test('長く押すと操作の一覧が開き、下へ引くと閉じる。同じことが「…」でもできる', async ({ page }) => {
  const { root, drag, task, row } = await open(page);
  const box = await row('備品の発注').boundingBox(), at = [box.x + 120, box.y + box.height / 2];
  await drag(at, at, { hold: 620 });
  const sheet = root.locator('#phoneSheet');
  await expect(sheet).toBeVisible();
  await expect(root.locator('#overlay')).toBeHidden();
  const top = (await sheet.boundingBox()).y;
  await drag([195, top + 14], [195, top + 200]);
  await expect(sheet).toBeHidden();
  await openMenu(root, '備品の発注');
  await sheet.getByRole('button', { name: '対応中', exact: true }).click();
  await expect.poll(async () => (await task('備品の発注')).status).toBe('対応中');
});

test('縦に動かしたときは、行の操作ではなく画面が送られる', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 420 });
  const { drag, task, row } = await open(page);
  const box = await row('端末の点検').boundingBox();
  await drag([box.x + 120, box.y + 20], [box.x + 150, box.y - 180]);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(60);
  expect((await task('端末の点検')).completed).toBe(false);
});

test('ボードでは、長く押したカードを隣の列へ動かせる', async ({ page }) => {
  const { root, drag, task, row } = await open(page);
  await root.locator('[data-action="task-layout"][data-value="board"]').click();
  await page.waitForTimeout(1500); // 列の並びと位置合わせが落ち着いてから持ち上げる。
  const box = await row('端末の点検').boundingBox(), before = (await task('端末の点検')).status;
  await drag([box.x + 120, box.y + 25], [372, box.y + 60], { hold: 700, during: async () => {
    await expect(root.locator('.phone-ghost')).toHaveCount(1);
    await page.waitForTimeout(500);
  } });
  await expect.poll(async () => (await task('端末の点検')).status).not.toBe(before);
  await expect(root.locator('.phone-ghost')).toHaveCount(0);
});

test('ToDoは、押すと完了の動きのあとに一覧から外れ、左へなぞると「あとで」に送れる', async ({ page }) => {
  const { root, swipe } = await open(page, { motion: 'no-preference', route: 'todos' });
  const rows = root.locator('.origin-todo-list .phone-row');
  await expect(rows).toHaveCount(2);
  await rows.filter({ hasText: '返信する' }).locator('[data-action="todo-check"]').tap();
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('連絡する');
  await swipe(rows.first(), -160);
  await expect(root.locator('#originTodoLater')).toBeVisible();
});

test('予定は左右になぞると次の週・前の週へ移る', async ({ page }) => {
  const { root, drag } = await open(page, { route: 'calendar' });
  const period = root.locator('.period'), first = await period.textContent();
  await drag([330, 430], [80, 434]);
  await expect(period).not.toHaveText(first);
  await drag([80, 430], [330, 434]);
  await expect(period).toHaveText(first);
});

test('詳細は下へ引いて閉じられ、もとの一覧に戻る', async ({ page }) => {
  const { root, drag, row } = await open(page);
  await row('資料の更新').locator('.item-name').click();
  await expect(root.locator('#overlay')).toBeVisible();
  await page.waitForTimeout(350);
  const top = (await root.locator('#sheet').boundingBox()).y;
  await drag([150, top + 14], [150, top + 230]);
  await expect(root.locator('#overlay')).toBeHidden();
  await expect(row('資料の更新')).toBeVisible();
});

test('お知らせは、メニューを開いている間だけ退き、閉じるとまた見える', async ({ page }) => {
  const { root } = await open(page);
  await page.evaluate(() => window.WorkBoardReminderCenter.sync('intake', Array.from({ length: 4 }, (_, index) => ({ key: `見本${index}`, kind: 'intake', id: `n${index}`, title: `届いた相談 ${index}`, at: Date.now() }))));
  const notice = page.locator('#workBoardReminderCenter');
  await expect(notice).toBeVisible();
  await root.locator('#sideToggle').click();
  await expect(notice).toBeHidden();
  await root.locator('.phone-menu [data-route="tools"]').click();
  await expect(notice).toBeVisible();
});

test('幅を広げるとパソコンの画面に、狭めるとスマホの画面に切り替わる', async ({ page }) => {
  const { root } = await open(page);
  await expect(root.locator('.origin-task-collection .phone-row')).toHaveCount(3);
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(root.locator('.phone-row')).toHaveCount(0);
  await expect(root.locator('#desktopNav')).toBeVisible();
  await expect(root.locator('.phone-title, .phone-menu').first()).toBeHidden();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(root.locator('.origin-task-collection .phone-row')).toHaveCount(3);
});
