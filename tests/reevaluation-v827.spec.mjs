import { test, expect } from '@playwright/test';

// 公開後の見直しで見つかった不具合が、見本の企業で直っていることを確かめる。
test.use({ storageState: { cookies: [], origins: [] } });
const ready = page => page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true && window.WorkBoardPaletteBridge?.readSnapshot().connectionMode === 'remote-online' && document.documentElement.dataset.modernOriginReady === 'true');
const app = page => page.locator('#modernOriginRoot');
async function open(page, address = '/?demo=1', width = 1366) {
  page.on('dialog', dialog => void dialog.accept());
  await page.setViewportSize({ width, height: width < 600 ? 844 : 860 });
  await page.goto(address, { waitUntil: 'domcontentloaded' }); await ready(page);
}

test('検索から「操作の記録」「控えと復元」を直接開ける', async ({ page }) => {
  await open(page);
  for (const [word, part] of [['操作の記録', 'audit'], ['バックアップ', 'backup']]) {
    await app(page).locator('#originSearchInput').fill(word);
    await app(page).locator('.search-hit[data-kind="places"]').first().click();
    await expect(app(page).locator(`.origin-management[data-group="${part}"]`)).toBeInViewport();
    await expect(app(page).locator(`.origin-management[data-group="${part}"] h2`)).toBeFocused();
  }
});

test('完了をすぐ取り消すと、「完了しました」のお知らせは残らない', async ({ page }) => {
  await open(page);
  const notice = app(page).locator('#originDoneNotice');
  await app(page).locator('[data-route="tasks"]:visible').first().click();
  await app(page).locator('[data-action="task-filter"][data-value="all"]').click();
  const id = await page.evaluate(() => window.WorkBoardPaletteBridge.readSnapshot().tasks.find(task => !task.completed).id), button = app(page).locator(`#workspace [data-action="task-done"][data-id="${id}"]:visible`).first();
  const state = () => page.evaluate(id => window.WorkBoardPaletteBridge.readSnapshot().tasks.find(task => task.id === id).completed, id);
  await button.click(); await expect(notice).toBeVisible(); expect(await state()).toBe(true);
  await button.click();
  await expect.poll(state).toBe(false); await expect(notice).toBeHidden();
});

test('「今日」の件数に、数えた場所を書く。問い合わせは、見本では届かないと伝える', async ({ page }) => {
  await open(page);
  await expect(app(page).locator('.dept-scope')).toHaveText('「全社」に置いた仕事の件数です。ほかの部署の分は含みません。');
  await page.evaluate(() => window.WorkBoardInquiry.open());
  await page.locator('#inquiryText').fill('試し書き'); await page.locator('#inquiryDialog button[type="submit"]').click();
  await expect(page.locator('#inquiryDialog [role="status"]')).toContainText('見本のため、運営者には届きません');
});

test('週の予定表は、夕方に開いても朝の8時から見える', async ({ page }) => {
  const now = new Date(); now.setHours(18, 0, 0, 0);
  await page.clock.setFixedTime(now); await open(page);
  await app(page).locator('[data-route="calendar"]:visible').first().click();
  await app(page).locator('[data-action="calendar-view"][data-value="week"]').click();
  expect(await app(page).locator('[data-cal-scroll]').evaluate(box => box.scrollTop / 48)).toBeLessThanOrEqual(8.1);
});

test('一覧に出ない条件のまま作っても、関係のないタスクを選ばない', async ({ page }) => {
  await open(page);
  await app(page).locator('[data-route="tasks"]:visible').first().click();
  await app(page).locator('[data-action="task-filter"][data-value="done"]').click();
  await app(page).locator('#createBtn').click(); await app(page).locator('#createMenu [data-kind="tasks"]').first().click();
  await app(page).locator('#editForm [name="title"]').fill('条件に合わない件名');
  await app(page).locator('button[form="editForm"]').click();
  await expect(app(page).locator('#editForm')).toBeHidden();
  await expect(app(page).locator('#createBtn')).toBeFocused();
});

test('書きかけの会議の記録は、別の画面へ行っても、読み込み直しても残る', async ({ page }) => {
  await open(page);
  await app(page).locator('[data-action="meetings-open"]:visible').first().click();
  await app(page).locator('[data-action="meetings-new"]').click();
  await app(page).locator('#meetingTitle').fill('長い会議'); await app(page).locator('[name="agenda"]').fill('失いたくない本文');
  await app(page).locator('[data-route="calendar"]:visible').first().click();
  await app(page).locator('[data-action="meetings-open"]:visible').first().click();
  await expect(app(page).locator('[name="agenda"]')).toHaveValue('失いたくない本文');
  await page.reload({ waitUntil: 'domcontentloaded' }); await ready(page);
  await app(page).locator('[data-action="meetings-open"]:visible').first().click();
  await app(page).locator('[data-action="meetings-new"]').click();
  await expect(app(page).locator('[name="agenda"]')).toHaveValue('失いたくない本文');
  await app(page).locator('[data-action="meetings-cancel"]').click(); await app(page).locator('[data-action="meetings-new"]').click();
  await expect(app(page).locator('[name="agenda"]')).toHaveValue('');
});

test('見本でも申請を出せる。書きかけの申請は、別の画面へ行っても残る', async ({ page }) => {
  await open(page);
  await app(page).locator('[data-action="apply-open"]:visible').first().click();
  await app(page).locator('[data-action="apply-new"]').click();
  await app(page).locator('[data-action="apply-write"]:not([data-kind="desk"])').first().click();
  const fields = app(page).locator('[data-apply-form="paper"] input');
  await fields.nth(1).fill('椅子'); await fields.nth(2).fill('20000');
  await app(page).locator('[data-route="calendar"]:visible').first().click();
  await app(page).locator('[data-action="apply-open"]:visible').first().click();
  await expect(fields.nth(1)).toHaveValue('椅子');
  await app(page).locator('[data-apply-form="paper"] .primary-button').click();
  await expect(app(page).locator('[data-apply-form="paper"]')).toHaveCount(0);
  await expect(app(page).locator('#workspace')).toContainText('備品の購入');
});

test('スマートフォン：続けて操作しても結果の知らせが見え、送ったコメントまで動く', async ({ page }) => {
  await open(page, '/?demo=1', 390);
  await page.evaluate(() => { const at = window.WorkBoardPaletteBridge.readSnapshot().tasks.find(task => !task.completed); location.href = `/?room=${window.WorkBoardPaletteBridge.readSnapshot().roomId}&open=task.${at.id}`; });
  await page.waitForLoadState('domcontentloaded'); await ready(page);
  await app(page).locator('#sheet [data-action="task-done"]').first().click();
  const undo = app(page).locator('#originDoneNotice'), toast = app(page).locator('#originToast');
  await expect(undo).toBeVisible();
  await app(page).locator('#sheet').getByRole('tab', { name: /コメント/ }).or(app(page).locator('#sheet').getByRole('button', { name: /^コメント/ })).first().click();
  await app(page).locator('#originCommentForm').getByRole('textbox', { name: 'コメント' }).fill('見えるはずのコメント');
  await app(page).locator('#originCommentForm [type="submit"]').click();
  await expect(toast).toHaveText('コメントを追加しました'); await expect(undo).toBeVisible();
  const [a, b] = [await toast.boundingBox(), await undo.boundingBox()];
  expect(a.y + a.height <= b.y || b.y + b.height <= a.y).toBe(true);
  await expect(app(page).locator('#originTaskComments li').filter({ hasText: '見えるはずのコメント' })).toBeInViewport();
});

test('ボードから一覧へ戻ると、前のまとめ方に戻る', async ({ page }) => {
  await open(page);
  await app(page).locator('[data-route="tasks"]:visible').first().click();
  const group = app(page).locator('#groupSelect');
  await expect(group).toHaveValue('deadline');
  await app(page).locator('[data-action="task-layout"][data-value="board"]').click(); await app(page).locator('[data-action="task-layout"][data-value="list"]').click();
  await expect(group).toHaveValue('deadline');
});
