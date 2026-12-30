// Ver.691: コメント（同時変更・返信・編集・削除）、宛先、完了の理由、一括変更、表からの登録、下書き。
import { pickTask } from './helpers/origin-phone.mjs';
import { test, expect } from '@playwright/test';

const ROOM = 'task-input-v691';

async function open(page, { width = 1440, height = 900, clock } = {}) {
  await page.setViewportSize({ width, height });
  if (clock) await page.clock.setFixedTime(new Date(clock));
  await page.route('**/*', route => new URL(route.request().url()).origin === 'http://127.0.0.1:4173'
    ? route.continue() : route.abort('blockedbyclient'));
  await page.addInitScript(room => {
    Object.defineProperty(window, 'firebaseConfig', { configurable: true, get() { return null; }, set() {} });
    if (localStorage.getItem('systemTaskUser')) return;
    localStorage.setItem('systemTaskUser', '福冨');
    localStorage.setItem('systemTaskRoomId', room);
  }, ROOM);
  await load(page);
  return page.locator('#modernOriginRoot');
}
async function load(page) {
  await page.goto(`/?room=${ROOM}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true
    && document.documentElement.dataset.modernOriginReady === 'true', undefined, { timeout: 30000 });
}
const addTask = (page, values) => page.evaluate(async values => {
  const bridge = window.WorkBoardPaletteBridge, s = bridge.readSnapshot();
  const result = await bridge.dispatch({ type: 'task.create', ownerRoom: s.roomId, ownerUser: s.currentUser, assignee: s.currentUser,
    revision: 0, status: '未着手', category: s.categories[0], title: '', description: '', requester: '', tags: '', checklist: '', checklistDone: [],
    priority: '中', dueDate: '', dueTime: '', pinned: false, ...values });
  if (!result?.ok) throw new Error('task.create ' + result?.error);
  return bridge.readSnapshot().tasks.find(task => task.title === values.title).id;
}, values);
const task = (page, id) => page.evaluate(id => window.WorkBoardPaletteBridge.readSnapshot().tasks.find(item => item.id === id), id);
const tasks = page => page.evaluate(() => window.WorkBoardPaletteBridge.readSnapshot().tasks);
const route = (root, name) => root.locator(`#desktopNav [data-route="${name}"]:visible, #mobileNav [data-route="${name}"]:visible`).first().click();
async function detail(root, id) {
  await route(root, 'tasks');
  await root.locator(`#workspace .item-name[data-id="${id}"]`).first().click();
  await expect(root.locator('#originCommentForm')).toBeVisible();
}
const fitsWidth = page => page.evaluate(() => {
  const mount = document.querySelector('#modernOriginRoot').shadowRoot, sheet = mount.querySelector('#sheet');
  return document.documentElement.scrollWidth <= innerWidth && sheet.scrollWidth <= sheet.clientWidth + 1;
});
const paste = (locator, text) => locator.evaluate((node, text) => {
  const data = new DataTransfer(); data.setData('text/plain', text);
  node.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true, composed: true }));
}, text);

test('コメントと状態・期限を1回で保存し、返信・編集・削除ができる', async ({ page }) => {
  const root = await open(page), id = await addTask(page, { title: '機器の点検' });
  await detail(root, id);
  const before = await task(page, id), form = root.locator('#originCommentForm');
  await form.locator('#originCommentText').fill('業者へ連絡しました https://example.com/a');
  await form.locator('[name="status"]').selectOption('対応中');
  await expect(form.locator('.comment-summary')).toContainText('状態：未着手 → 対応中');
  await form.locator('[type="submit"]').click();
  const list = root.locator('.origin-comment-list > li');
  await expect(list).toHaveCount(1);
  await expect(list.first()).toContainText('状態：未着手 → 対応中');
  await expect(list.first().locator('a')).toHaveAttribute('href', 'https://example.com/a');
  const after = await task(page, id);
  expect([after.status, after.revision]).toEqual(['対応中', before.revision + 1]);
  await expect(root.locator('.origin-record-reader, #sheet').first()).toContainText('対応中');

  await list.first().locator('[data-action="comment-reply"]').click();
  await form.locator('#originCommentText').fill('返信です');
  await form.locator('[type="submit"]').click();
  await expect(list).toHaveCount(2);
  const reply = list.filter({ hasText: '返信です' });
  await expect(reply.locator('blockquote').first()).toContainText('福冨への返信');

  await reply.locator('[data-action="comment-edit"]').click();
  await root.locator('.comment-edit [data-origin-note-editor], .comment-edit [contenteditable="true"]').first().fill('直した返信');
  await root.locator('.comment-edit [type="submit"]').click();
  await expect(list.filter({ hasText: '直した返信' })).toContainText('編集済み');

  page.once('dialog', dialog => dialog.accept());
  await list.filter({ hasText: 'example.com' }).last().locator('[data-action="comment-delete"]').click();
  await expect(list.filter({ hasText: '削除されました' }).first()).toBeVisible();
  await expect(root.locator('.origin-comment-list')).not.toContainText('業者へ連絡しました https');
});

test('説明の文字の装飾と箇条書きが残る', async ({ page }) => {
  const root = await open(page);
  await root.locator('#createBtn').click();
  await root.locator('#createMenu [data-kind="tasks"]').click();
  await root.locator('#editForm [name="title"]').fill('装飾の確認');
  const surface = root.locator('#originTaskDescription');
  await surface.click();
  await page.keyboard.type('大事な点');
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+End');
  await root.locator('#editForm [aria-label="太字"]').click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('一つ目');
  await root.locator('#editForm [data-note-line]').first().click();
  await root.locator('[form="editForm"]').click();
  await expect.poll(async () => (await tasks(page)).length).toBe(1);
  const [saved] = await tasks(page);
  expect(saved.description).toBe('大事な点\n・一つ目');
  await detail(root, saved.id);
  await expect(root.locator('#sheet .record-description strong, #sheet .record-description [style*="bold"], #sheet .record-description b').first()).toHaveText('大事な点');
  await expect(root.locator('#sheet .record-description ul li')).toHaveText('一つ目');
});

test('選択位置を通常の方法で読めないブラウザーでも、文字が正しい位置へ入る', async ({ page }) => {
  // Safariには部品ごとの getSelection が無い。同じ状態を作って確かめる。
  await page.addInitScript(() => { delete ShadowRoot.prototype.getSelection; });
  const root = await open(page), id = await addTask(page, { title: '位置の確認' });
  await detail(root, id);
  const surface = root.locator('#originCommentText');
  await surface.click();
  await page.keyboard.type('あいう');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.type('X');
  await expect(surface).toHaveText('あいXう');
  await surface.fill('書き直し');
  await expect(surface).toHaveText('書き直し');
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Backspace');
  await page.keyboard.type('最後');
  await expect(surface).toHaveText('最後');
});

test('完了したあとに理由を選べ、元に戻せる', async ({ page }) => {
  const root = await open(page), id = await addTask(page, { title: '不要になった依頼' });
  await detail(root, id);
  await root.locator('#originCommentForm [name="status"]').selectOption('完了');
  await root.locator('#originCommentText').fill('不要と連絡あり');
  await root.locator('#originCommentForm [type="submit"]').click();
  const notice = root.locator('#originDoneNotice');
  await expect(notice).toBeVisible();
  await notice.locator('[data-done-reason]').selectOption('対応しない');
  await expect.poll(async () => (await task(page, id)).completedReason).toBe('対応しない');
  await expect(root.locator('.origin-done-reason')).toHaveValue('対応しない');
  await notice.locator('[data-done-undo]').click();
  await expect.poll(async () => (await task(page, id)).status).toBe('未着手');
});

test('一覧とプロジェクトで、担当・優先度・期限をまとめて変え、元に戻せる', async ({ page }) => {
  const root = await open(page);
  const ids = [await addTask(page, { title: '一件目', dueDate: '2027-01-29' }), await addTask(page, { title: '二件目', dueDate: '2027-02-10' })];
  await route(root, 'tasks');
  for (const id of ids) await root.locator(`[data-action="bulk-toggle"][data-id="${id}"]`).check();
  await root.locator('.bulkbar [data-action="bulk-edit"]').click();
  const dialog = root.locator('#originBulkReviewDialog');
  await expect(dialog).toBeVisible();
  await dialog.locator('[name="priority"]').selectOption('高');
  await dialog.locator('[name="dueMode"]').selectOption('shift');
  await dialog.locator('[name="days"]').fill('3');
  await expect(dialog.locator('.origin-bulk-review-items')).toContainText('2027-01-29 → 2027-02-01');
  await dialog.locator('#originBulkReviewConfirm').click();
  await expect.poll(async () => (await task(page, ids[0])).dueDate).toBe('2027-02-01');
  expect((await task(page, ids[1])).dueDate).toBe('2027-02-13');
  expect((await task(page, ids[1])).priority).toBe('高');
  await root.locator('#originDoneNotice [data-done-undo]').click();
  await expect.poll(async () => (await task(page, ids[0])).dueDate).toBe('2027-01-29');
  expect((await task(page, ids[1])).priority).toBe('中');
});

test('プロジェクトの一覧からも、まとめて完了と項目の変更ができる', async ({ page }) => {
  const root = await open(page), id = await addTask(page, { title: '棚卸しの準備' });
  await page.evaluate(async taskId => {
    const bridge = window.WorkBoardPaletteBridge, { roomId, currentUser } = bridge.readSnapshot(), send = command => bridge.dispatch({ ownerRoom: roomId, ownerUser: currentUser, ...command });
    await send({ type: 'project.save', values: { name: '合成の計画', color: 'teal' } });
    const { tasks, projects } = bridge.readSnapshot();
    await send({ type: 'task.plan', items: [{ id: taskId, revision: tasks.find(item => item.id === taskId).revision, patch: { projectId: projects[0].id } }] });
  }, id);
  await root.locator('#sideProjects .side-list [data-action="project-open"]').filter({ hasText: '合成の計画' }).click();
  await root.locator('#workspace [data-action="project-tab"][data-value="tasks"]').click();
  await root.locator(`#workspace [data-action="bulk-toggle"][data-id="${id}"]`).check();
  await root.locator('#workspace [data-action="bulk-edit"]').click();
  await root.locator('#originBulkReviewDialog [name="priority"]').selectOption('緊急');
  await root.locator('#originBulkReviewConfirm').click();
  await expect.poll(async () => (await task(page, id)).priority).toBe('緊急');
  await expect(root.locator('#workspace [data-action="bulk-edit"]')).toHaveCount(0);
});

test('Excelの表を貼り付けて登録し、取り消せる', async ({ page }) => {
  const root = await open(page, { clock: '2026-12-28T10:00:00+09:00' });
  await addTask(page, { title: '既にある件', dueDate: '2027-01-08' });
  await root.locator('#createBtn').click();
  await root.locator('#createMenu [data-action="tasks-grid"]').click();
  const first = root.locator('#grid-0-title');
  await expect(first).toBeFocused();
  await paste(first, '件名\t期限\t担当\t優先度\r\n会議室の予約\t1/5\t福冨\t高\r\n\r\n既にある件\t2027/1/8\t\t\r\n長い件\t2月30日\t営業部\t\r\n');
  await expect(root.locator('#grid-0-dueDate')).toHaveValue('2027/1/5(火)');
  await expect(root.locator('#grid-1-note')).toContainText('すでにあります');
  await expect(root.locator('#grid-2-note')).toContainText('期限を読み取れません');
  await expect(root.locator('#grid-2-note')).toContainText('「営業部」は担当の選択肢にありません');
  await expect(root.locator('#gridSubmit')).toHaveText('3件を登録');
  await root.locator('#gridSubmit').click();
  await expect(root.locator('#gridSummary')).toContainText('1件あります');
  expect((await tasks(page)).length).toBe(1);
  await expect(root.locator('#grid-2-assignee')).toBeFocused();
  await root.locator('#grid-2-assignee').selectOption('');
  await root.locator('#grid-2-dueDate').fill('３/１');
  await root.locator('#grid-2-dueDate').press('Tab');
  await expect(root.locator('#grid-2-dueDate')).toHaveValue('2027/3/1(月)');
  await root.locator('#gridSubmit').click();
  await expect(root.locator('#workImportResult')).toContainText('3件を登録しました');
  const saved = (await tasks(page)).find(item => item.title === '会議室の予約');
  expect([saved.dueDate, saved.priority, saved.assignee, saved.status]).toEqual(['2027-01-05', '高', '福冨', '未着手']);
  page.once('dialog', dialog => dialog.accept());
  await root.locator('#workImportResult [data-id="undo"]').click();
  await expect.poll(async () => (await tasks(page)).length).toBe(1);
});

test('200行を超える貼り付けは200行で止め、Enterで次の行へ進む', async ({ page }) => {
  const root = await open(page);
  await root.locator('#createBtn').click();
  await root.locator('#createMenu [data-action="tasks-grid"]').click();
  await page.keyboard.type('一');
  await page.keyboard.press('Enter');
  await expect(root.locator('#grid-1-title')).toBeFocused();
  await paste(root.locator('#grid-0-title'), Array.from({ length: 205 }, (_, index) => `件${index}\t`).join('\n'));
  await expect(root.locator('.task-grid-row')).toHaveCount(200);
  await expect(root.locator('#gridSubmit')).toHaveText('200件を登録');
  await root.locator('#gridSubmit').click();
  await expect(root.locator('#workImportResult')).toContainText('200件を登録しました', { timeout: 20000 });
  expect((await tasks(page)).length).toBe(200);
});

test('書きかけのタスクとコメントは、開き直すと続きから書ける', async ({ page }) => {
  const root = await open(page), id = await addTask(page, { title: '元の件名', description: '元の説明' });
  await root.locator('#createBtn').click();
  await root.locator('#createMenu [data-kind="tasks"]').click();
  await root.locator('#editForm [name="title"]').fill('書きかけの件');
  await root.locator('#originTaskDescription').fill('途中の説明');
  await page.waitForTimeout(700);
  page.once('dialog', dialog => dialog.accept());
  await load(page);
  await root.locator('#createBtn').click();
  await root.locator('#createMenu [data-kind="tasks"]').click();
  await expect(root.locator('.draft-banner')).toContainText('前回の入力が残っています');
  await root.locator('[data-action="draft-restore"]').click();
  await expect(root.locator('#editForm [name="title"]')).toHaveValue('書きかけの件');
  await expect(root.locator('#originTaskDescription')).toHaveText('途中の説明');
  await root.locator('[form="editForm"]').click();
  await expect.poll(async () => (await tasks(page)).length).toBe(2);
  await root.locator('#createBtn').click();
  await root.locator('#createMenu [data-kind="tasks"]').click();
  await expect(root.locator('#editForm')).toBeVisible();
  await expect(root.locator('.draft-banner')).toHaveCount(0);
  await load(page);

  await detail(root, id);
  await root.locator('#originCommentText').fill('途中のコメント');
  await page.waitForTimeout(700);
  page.once('dialog', dialog => dialog.accept());
  await load(page);
  await detail(root, id);
  await root.locator('[data-action="draft-restore"]').click();
  await expect(root.locator('#originCommentText')).toHaveText('途中のコメント');
  await root.locator('#originCommentForm [type="submit"]').click();
  await expect(root.locator('.origin-comment-list > li')).toHaveCount(1);
  expect(await page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('work-board-draft:')))).toEqual([]);
});

test('ほかの利用者には、別の人の書きかけを出さない', async ({ page }) => {
  const root = await open(page);
  await root.locator('#createBtn').click();
  await root.locator('#createMenu [data-kind="tasks"]').click();
  await root.locator('#editForm [name="title"]').fill('福冨の書きかけ');
  await page.waitForTimeout(700);
  page.once('dialog', dialog => dialog.accept());
  await page.evaluate(() => { localStorage.setItem('systemTaskUser', '森井'); });
  await load(page);
  await root.locator('#createBtn').click();
  await root.locator('#createMenu [data-kind="tasks"]').click();
  await expect(root.locator('#editForm')).toBeVisible();
  await expect(root.locator('.draft-banner')).toHaveCount(0);
});

for (const [width, theme] of [[320, 'light'], [390, 'dark'], [768, 'light'], [1366, 'dark']]) test(`幅${width}px（${theme}）で横にはみ出さない`, async ({ page }, info) => {
  const root = await open(page, { width, height: 800 }), id = await addTask(page, { title: '長い件名のタスクを表示したときの折り返しを確認する' });
  if (theme === 'dark') await page.evaluate(() => { document.querySelector('#modernOriginRoot').dataset.theme = 'dark'; });
  await detail(root, id);
  await root.locator('#originCommentText').scrollIntoViewIfNeeded();
  expect(await fitsWidth(page)).toBe(true);
  await page.screenshot({ path: info.outputPath(`comment-${width}.png`) });
  await page.keyboard.press('Escape');
  await page.evaluate(() => { document.querySelector('#modernOriginRoot').shadowRoot.querySelector('#createBtn').click(); });
  await root.locator('#createMenu [data-action="tasks-grid"]').click();
  expect(await fitsWidth(page)).toBe(true);
  await page.screenshot({ path: info.outputPath(`grid-${width}.png`) });
  await route(root, 'tasks');
  if (width < 771) await pickTask(root, id);
  else await root.locator(`[data-action="bulk-toggle"][data-id="${id}"]`).check();
  await root.locator('.bulkbar [data-action="bulk-edit"]').click();
  expect(await fitsWidth(page)).toBe(true);
  await page.screenshot({ path: info.outputPath(`bulk-${width}.png`) });
});
