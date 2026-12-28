import { test, expect } from '@playwright/test';

// プロジェクトの文書を、端末内だけの合成データで確認する。
async function open(page, { width = 1366, height = 900 } = {}) {
  await page.setViewportSize({ width, height });
  page.on('dialog', dialog => void dialog.accept());
  await page.clock.install({ time: new Date('2027-01-13T10:00:00') });
  await page.addInitScript(() => {
    Object.defineProperty(window, 'firebaseConfig', { configurable: true, get: () => null, set() {} });
    localStorage.setItem('systemTaskRoomId', 'test-doc');
    localStorage.setItem('systemTaskUser', '田中');
    localStorage.setItem('system-task-users:test-doc', JSON.stringify(['田中', '佐藤']));
    localStorage.removeItem('workBoardFallbackDisplay');
  });
  await page.goto('/?room=test-doc');
  await ready(page);
  const made = await page.evaluate(() => {
    const bridge = window.WorkBoardPaletteBridge, { roomId, currentUser } = bridge.readSnapshot();
    return bridge.dispatch({ type: 'project.start', ownerRoom: roomId, ownerUser: currentUser, categories: ['合成'], values: { name: '端末の入れ替え', color: 'teal' },
      tasks: [{ key: 'a', title: '台数を確認する', category: '合成', assignee: '佐藤' }, { key: 'b', title: '発注する', category: '合成' }] });
  });
  expect(made.ok).toBe(true);
  await expect.poll(async () => { await page.clock.runFor(1500); return page.evaluate(() => window.WorkBoardPaletteBridge.readSnapshot().tasks.every(task => task.number > 0)); }).toBe(true);
  return page.locator('#modernOriginRoot');
}
const ready = page => page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true && document.documentElement.dataset.modernOriginReady === 'true');
async function papers(page, root) {
  if (page.viewportSize().width < 771) await root.locator('#sideToggle').click();
  await root.locator('.side-list [data-action="project-open"]').filter({ hasText: '端末の入れ替え' }).first().click();
  await root.locator('[data-action="project-tab"][data-value="links"]').click();
}
const shot = async (page, name) => { if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/${name}.png` }); };
const TEXT = '# 目的\n院内の端末を入れ替える。\n\n# 手順\n1. 台数を調べる\n2. **見積**を取る\n　・2社以上\n\n[ ] 部署へ連絡\n[x] 予算の確認\n\n# 連絡先\n| 会社 | 電話 |\n| --- | --- |\n| 合成商会 | 000-0000 |\n';

for (const width of [1366, 390]) test(`${width}px：文書を書き、読み、チェックを付ける`, async ({ page }) => {
  const root = await open(page, { width });
  await papers(page, root);
  await shot(page, `doc-empty-${width}`);
  await root.locator('.doc-main [data-action="doc-new"]').click();
  await root.locator('#documentName').fill('入れ替えの手順');
  const area = root.locator('#documentText');
  await area.fill(TEXT);
  await area.press('Control+End');
  await area.pressSequentially('詳しくは #台数');
  await expect(root.locator('#documentPick li')).toHaveCount(1);
  await area.press('Enter');
  await expect(area).toHaveValue(/詳しくは #1 $/);
  await page.clock.runFor(600);
  if (width > 1180) await expect(root.locator('#documentPreview .doc-task')).toContainText('台数を確認する');
  await shot(page, `doc-edit-${width}`);
  await root.locator('[data-action="doc-save"]').click();
  await expect(root.locator('#documentTitle')).toHaveText('入れ替えの手順');
  const body = root.locator('#documentBody');
  await expect(body.locator('h3')).toHaveText(['目的', '手順', '連絡先']);
  await expect(body.locator('ol > li').nth(1).locator('ul li')).toHaveText('2社以上');
  await expect(body.locator('td').first()).toHaveText('合成商会');
  await expect(body.locator('.doc-task')).toContainText('未着手');
  await body.locator('[data-doc-check]').first().click();
  await expect(body.locator('.doc-checks .is-done')).toHaveCount(2);
  await shot(page, `doc-read-${width}`);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  // 読み込み直しても残り、タスクから文書へ戻れる
  await page.reload(); await ready(page);
  await papers(page, root);
  await root.locator('.doc-tree [data-action="doc-open"]').click();
  await expect(body.locator('[data-doc-check]').first()).toBeChecked();
  await body.locator('.doc-task').click();
  await expect(root.locator('[data-doc-citing]')).toContainText('入れ替えの手順');
  await root.locator('[data-action="document-show"]').click();
  await expect(root.locator('#documentTitle')).toBeVisible();
});

test('書きかけは残り、改行と貼り付けを手伝い、選んだ行に書式を付ける', async ({ page }) => {
  const root = await open(page);
  await papers(page, root);
  await root.locator('.doc-side [data-action="doc-new"]').click();
  await root.locator('#documentName').fill('議事録');
  const area = root.locator('#documentText');
  await area.pressSequentially('・議題');
  await area.press('Enter'); await area.pressSequentially('決定');
  await area.press('Enter'); await area.press('Enter');
  await expect(area).toHaveValue('・議題\n・決定\n');
  await area.evaluate(box => { const data = new DataTransfer(); data.setData('text/plain', '品名\t数\nPC\t3\n'); box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true, composed: true })); });
  await expect(area).toHaveValue('・議題\n・決定\n| 品名 | 数 |\n| --- | --- |\n| PC | 3 |\n');
  await area.evaluate(box => box.setSelectionRange(0, 7));
  await root.locator('[data-action="doc-tool"][data-value="check"]').click();
  await expect(area).toHaveValue(/^\[ \] 議題\n\[ \] 決定\n\|/);
  await area.press('Control+z');
  await expect(area).toHaveValue(/^・議題\n・決定/);
  await page.clock.runFor(600);
  // 別の画面へ移っても、続きから書ける
  await root.locator('[data-action="project-tab"][data-value="tasks"]').click();
  await expect(area).toHaveCount(0);
  await root.locator('[data-action="project-tab"][data-value="links"]').click();
  await root.locator('.doc-side [data-action="doc-new"]').click();
  await expect(area).toHaveValue(/^・議題\n・決定/);
  await expect(root.locator('.draft-banner')).toContainText('前回の書きかけ');
  await area.press('Control+s');
  await expect(root.locator('#documentTitle')).toHaveText('議事録');
});

test('階層、置き場所、変更履歴、復元、削除', async ({ page }) => {
  const root = await open(page);
  await papers(page, root);
  const write = async (title, text) => { await root.locator('#documentName').fill(title); await root.locator('#documentText').fill(text); await root.locator('[data-action="doc-save"]').click(); await expect(root.locator('#documentTitle')).toHaveText(title); };
  const menu = async action => { await root.locator('.doc-menu summary').click(); await root.locator(`.doc-menu [data-action="${action}"]`).first().click(); };
  await root.locator('.doc-side [data-action="doc-new"]').click(); await write('手順書', '1行目\n2行目');
  await menu('doc-new'); await write('付録', '付録の本文');
  await expect(root.locator('.doc-tree button').nth(1)).toHaveAttribute('style', '--depth:1');
  await menu('doc-move'); await root.locator('#documentParent').selectOption(''); await root.locator('[data-action="doc-place"]').click();
  await expect(root.locator('.doc-tree button').nth(1)).toHaveAttribute('style', '--depth:0');
  await menu('doc-shift');
  await expect(root.locator('.doc-tree button').first()).toHaveText('付録');
  // 11分後の変更は別の版になる
  await root.locator('.doc-tree button').filter({ hasText: '手順書' }).click();
  for (const text of ['1行目\n2行目を直した', '1行目\n2行目を直した\n3行目']) {
    await page.clock.fastForward(11 * 60000);
    await root.locator('[data-action="doc-edit"]').click(); await write('手順書', text);
  }
  // 続けて保存した分は、1つの版にまとまる
  await root.locator('[data-action="doc-edit"]').click(); await write('手順書', '1行目\n2行目を直した\n3行目を続けて直した');
  await menu('doc-log');
  await expect(root.locator('.doc-versions li')).toHaveCount(3);
  await expect(root.locator('.doc-diff .is-add')).toHaveText('＋3行目を続けて直した');
  await shot(page, 'doc-log');
  await root.locator('.doc-versions li button').nth(1).click();
  await expect(root.locator('.doc-diff .is-cut')).toHaveText('－2行目');
  await root.locator('[data-action="doc-restore"]').click();
  await expect(root.locator('.doc-versions li')).toHaveCount(4);
  await expect(root.locator('.doc-versions li').first()).toContainText('前の版に戻した');
  await root.locator('[data-action="doc-read"]').click();
  await expect(root.locator('#documentBody')).toHaveText('1行目2行目を直した');
  // 文書が残っているプロジェクトは消せない
  await root.locator('[data-action="project-tab"][data-value="links"]').click();
  await menu('doc-delete');
  await expect(root.locator('.doc-tree button')).toHaveText(['付録']);
});

test('選んだ文をタスクにすると、番号が文書に入る。メモからも文書を作れる', async ({ page }) => {
  const root = await open(page);
  await papers(page, root);
  await root.locator('.doc-side [data-action="doc-new"]').click();
  await root.locator('#documentName').fill('打ち合わせ');
  await root.locator('#documentText').fill('・**見積**を2社に頼む\n・次回は金曜');
  await root.locator('[data-action="doc-save"]').click();
  await root.locator('#documentBody li').first().selectText();
  await page.clock.runFor(300);
  await shot(page, 'doc-select');
  await root.locator('.doc-make').click();
  await expect(root.locator('#editForm [name="title"]')).toHaveValue('見積を2社に頼む');
  await root.locator('#editForm [type="submit"], [form="editForm"][type="submit"]').first().click();
  await page.clock.runFor(2500);
  await expect(root.locator('#documentBody li').first().locator('.doc-task')).toContainText('#3 見積を2社に頼む');
  // 業務メモから書き始める。保存するまでは文書にならず、メモは残る
  expect((await page.evaluate(() => { const bridge = window.WorkBoardPaletteBridge.readSnapshot(); return window.WorkBoardPaletteMemoBridgeV369.dispatch({ type: 'memo.create', title: '合成メモ', body: '大事な覚え書き', category: '合成', tags: [], paperColor: 'ivory', pinned: false, ownerRoom: bridge.roomId, ownerUser: bridge.currentUser }); })).ok).toBe(true);
  await root.locator('#desktopNav [data-route="notes"]').click();
  await root.locator('.memo-card').filter({ hasText: '合成メモ' }).click();
  await root.locator('[data-memo-document]').selectOption({ label: '端末の入れ替え' });
  await expect(root.locator('#documentText')).toHaveValue(/大事な覚え書き/);
  await root.locator('#documentName').fill('覚え書き');
  await root.locator('[data-action="doc-save"]').click();
  await expect(root.locator('.doc-tree button')).toHaveCount(2);
});

test('文書が500件あっても、起動時には読まない', async ({ page }) => {
  await page.addInitScript(() => {
    const index = {}, body = {};
    for (let i = 0; i < 500; i += 1) { index[`doc-${i}`] = { project: 'p1', title: `文書${i}`, order: i, revision: 1, size: 3, by: '田中', createdAt: 1, updatedAt: 1, ...(i % 5 ? { parent: `doc-${i - i % 5}` } : {}) }; body[`doc-${i}`] = { text: `本文${i}`, revision: 1, by: '田中', uid: '田中', at: 1, since: 1 }; }
    localStorage.setItem('work-board-documents:test-doc', JSON.stringify({ index, body }));
    localStorage.setItem('system-task-projects:test-doc', '{}');
  });
  const root = await open(page);
  expect(await page.evaluate(() => window.WorkBoardProjectDocuments.state())).toBe('idle');
  const id = await page.evaluate(() => window.WorkBoardPaletteBridge.readSnapshot().projects[0].id);
  await page.evaluate(project => { const key = 'work-board-documents:test-doc', value = JSON.parse(localStorage.getItem(key)); for (const row of Object.values(value.index)) row.project = project; localStorage.setItem(key, JSON.stringify(value)); }, id);
  await papers(page, root);
  await expect(root.locator('.doc-tree button')).toHaveCount(500);
  await root.locator('#documentQuery').fill('文書49');
  await expect(root.locator('.doc-tree button')).toHaveCount(11);
  await root.locator('.doc-tree button').filter({ hasText: /^文書499$/ }).click();
  await expect(root.locator('#documentBody')).toHaveText('本文499');
});
