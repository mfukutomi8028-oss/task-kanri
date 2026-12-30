import { test, expect } from '@playwright/test';

// 入れたものが消えたように見えないこと、迷わず終えられること（Ver.823）。見本の企業で確かめる。
test.use({ storageState: { cookies: [], origins: [] } });
const ready = page => page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true && window.WorkBoardPaletteBridge?.readSnapshot().connectionMode === 'remote-online' && document.documentElement.dataset.modernOriginReady === 'true' && window.WorkBoardCompany?.state() === 'ready', null, { timeout: 30_000 });
const root = page => page.locator('#modernOriginRoot');
const task = (page, title) => page.evaluate(name => window.WorkBoardPaletteBridge.readSnapshot().tasks.find(item => item.title === name), title);
async function open(page, width = 1366, room = '') {
  const asked = [];
  page.on('dialog', dialog => { asked.push(dialog.message()); void dialog.dismiss(); });
  await page.setViewportSize({ width, height: width < 600 ? 844 : 860 });
  await page.goto('/?demo=1', { waitUntil: 'domcontentloaded' }); await ready(page);
  if (room) { await page.goto(`/?room=${room}`, { waitUntil: 'domcontentloaded' }); await ready(page); }
  return asked;
}
const SALES = 'd-demosales00000000000';

test('開いている部署の名前が上の帯に出て、左メニューの印にも色が付く', async ({ page }) => {
  await open(page, 1366, SALES);
  await expect(root(page).locator('#originPlace')).toHaveText('営業部');
  const current = root(page).locator('.side-places [aria-current="true"]');
  await expect(current).toHaveText(/営業部/);
  expect(await current.evaluate(node => getComputedStyle(node).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)');
  await root(page).locator('#originSearchInput').fill('どこにもない言葉');
  await expect(root(page).locator('#searchResults')).toContainText('探したのは「営業部」だけです');
});

test('完了は1回押すだけで終わり、未完了に戻すと前の状態になる。理由とメモは詳細で付ける', async ({ page }) => {
  const asked = await open(page), title = '全社会議の資料をまとめる', before = (await task(page, title)).status;
  expect(before).toBe('対応中');
  await root(page).getByRole('button', { name: `${title}を完了にする` }).first().click();
  await expect.poll(async () => (await task(page, title)).completed).toBe(true);
  expect(asked).toEqual([]);
  const send = command => page.evaluate(async value => {
    const bridge = window.WorkBoardPaletteBridge, snapshot = bridge.readSnapshot(), now = snapshot.tasks.find(item => item.title === value.title);
    return bridge.dispatch({ ...value.command, ...(value.command.items ? { items: [{ ...value.command.items[0], id: now.id, revision: now.revision }] } : { id: now.id }), ownerRoom: snapshot.roomId, ownerUser: snapshot.currentUser });
  }, { title, command });
  expect((await send({ type: 'task.plan', items: [{ patch: { completedMemo: '配布まで終えた' } }] })).ok).toBe(true);
  expect((await task(page, title)).completedMemo).toBe('配布まで終えた');
  expect((await send({ type: 'task.reopen' })).ok).toBe(true);
  expect(await task(page, title)).toMatchObject({ status: '対応中', completed: false, completedMemo: '' });
});

test('業務のデータを端末に控えず、1件の変更はその1件だけを書く', async ({ page }) => {
  await open(page);
  const written = await page.evaluate(async () => {
    const bridge = window.WorkBoardPaletteBridge, target = bridge.readSnapshot().tasks.find(item => !item.completed);
    const before = Object.fromEntries(bridge.readSnapshot().tasks.map(item => [item.id, item.revision]));
    await bridge.dispatch({ type: 'task.status', id: target.id, status: '保留' });
    const after = bridge.readSnapshot().tasks;
    return { id: target.id, changed: after.filter(item => item.revision !== before[item.id]).map(item => item.id), kept: Object.keys(localStorage).filter(key => /system-task-(tasks|schedules|knowledge|todos|start-dates)|system-business-memos/.test(key)) };
  });
  expect(written.changed).toEqual([written.id]); expect(written.kept).toEqual([]);
});

test('コメントに「@名前」と書くと、お知らせする人に入る。自分で外した印は付け直さない', async ({ page }) => {
  await open(page);
  await root(page).locator('[data-action="open"][data-kind="tasks"]').filter({ hasText: '全社会議の資料をまとめる' }).first().click();
  const form = root(page).locator('#originCommentForm'), box = form.locator('[name="notify"][value="鈴木"]');
  await form.locator('.origin-note-editable').click();
  await page.keyboard.type('@鈴木 確認をお願いします');
  await expect(box).toBeChecked();
  await expect(form.locator('[name="notify"]:checked')).toHaveCount(1);
  await box.uncheck();
  await form.locator('.origin-note-editable').click(); await page.keyboard.press('End'); await page.keyboard.type('。');
  await expect(box).not.toBeChecked();
});

test('登録したタスクが今の条件で一覧に出ないときも、「開く」で開ける', async ({ page }) => {
  await open(page);
  await root(page).locator('#workspace [data-action="today-task-filter"][data-value="late"]').click();
  await root(page).locator('#createBtn').click();
  await root(page).locator('#createMenu [data-kind="tasks"]').first().click();
  await root(page).locator('#editForm [name="title"]').fill('備品の棚を片付ける');
  await root(page).locator('#editForm [type="submit"], button[form="editForm"]').first().click();
  const notice = root(page).locator('#originUndoNotice');
  await expect(notice).toContainText('いまの表示条件では一覧に出ません');
  await notice.getByRole('button', { name: '開く' }).click();
  await expect(root(page).locator('#sheet')).toContainText('備品の棚を片付ける');
});

test('390px：点検表・申請・掲示板・会議の記録で、作るボタンが見えて押せる', async ({ page }) => {
  await open(page, 390);
  for (const [name, button] of [['点検表', '点検表を作る'], ['申請・依頼', '申請・依頼を出す'], ['掲示板', 'お知らせを載せる'], ['会議の記録', '記録を書く']]) {
    await root(page).locator('#sideToggle, [data-action="side-toggle"]').first().click();
    await expect(root(page).locator('#sideNav').getByRole('button', { name: 'その他' }).first()).toBeVisible();
    const link = root(page).locator('#sideNav').getByRole('button', { name: new RegExp(`^${name}`) });
    if (await link.count()) await link.first().click();
    else { await root(page).locator('#sideNav').getByRole('button', { name: 'その他' }).first().click(); await root(page).locator('#workspace').getByRole('button', { name: new RegExp(name) }).first().click(); }
    const make = root(page).locator('.page-heading').getByRole('button', { name: button });
    await expect(make).toBeVisible();
    await expect.poll(async () => (await make.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(40);
    await expect(root(page).locator('.phone-title small')).toContainText('全社');
  }
});

test('390px：完了の直後に「追加」を開いても、お知らせが重ならない', async ({ page }) => {
  await open(page, 390);
  await root(page).locator('#mobileNav [data-route="tasks"]').click();
  await root(page).locator('.phone-row [data-action="task-done"]').first().click({ force: true });
  await expect(root(page).locator('#originDoneNotice')).toBeVisible();
  await root(page).locator('#createBtn').click();
  await expect(root(page).locator('#originDoneNotice')).toBeHidden();
  await root(page).locator('#createMenu').getByRole('button', { name: 'タスクを作成' }).click();
  await expect(root(page).locator('#editForm [name="title"]')).toBeVisible();
});
