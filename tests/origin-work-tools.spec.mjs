import fs from 'node:fs';
import { test, expect } from '@playwright/test';

// 通信を使わない合成ボードで、業務レポートとデータの取り込み・書き出しを確認する。
async function launch(page, width, slug, theme = 'light') {
  await page.setViewportSize({ width, height: width < 800 ? 844 : 900 });
  await page.route('**/*', route => new URL(route.request().url()).origin === 'http://127.0.0.1:4173'
    ? route.continue() : route.abort('blockedbyclient'));
  const room = `origin-work-tools-${slug}-${width}`;
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(id => {
    Object.defineProperty(window, 'firebaseConfig', { configurable: true, get() { return null; }, set() {} });
    localStorage.setItem('systemTaskRoomId', id);
    localStorage.setItem('systemTaskUser', 'OriginReportQA');
  }, room);
  await page.goto(`/?room=${room}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true, undefined, { timeout: 30000 });
  await page.locator('[data-wb-display-choice="modern"]').evaluate(element => element.click());
  const root = page.locator('#modernOriginRoot');
  await expect(root).toBeVisible();
  if (theme === 'dark') await root.evaluate(element => { element.dataset.theme = 'dark'; });
  return { root, errors };
}
async function openTool(root, tool) {
  await root.evaluate(element => (element.shadowRoot || element).querySelector('[data-route="tools"]').click());
  await root.locator(`[data-action="tool-tab"][data-value="${tool}"]`).click();
}
const command = (root, id, value) => root.locator(`[data-action="work-tool"][data-id="${id}"]${value === undefined ? '' : `[data-value="${value}"]`}`);
const taskTitles = page => page.evaluate(() => window.WorkBoardPaletteBridge.readSnapshot().tasks.map(task => task.title));
const pick = (root, name, text) => root.locator('#workImportFile').setInputFiles({ name, mimeType: 'text/csv', buffer: Buffer.from(text) });
const localDate = offset => { const d = new Date(); d.setDate(d.getDate() + offset); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

const FILE = `件名,状態,担当者,分類,期限日,作成日,完了日,依頼元
端末の入れ替え,処理中,外部の人,機器,${localDate(-2)},${localDate(-9)},,総務
プリンター点検,完了,外部の人,機器,${localDate(0)},${localDate(-3)},${localDate(0)},受付
端末の入れ替え,処理中,外部の人,機器,${localDate(-2)},${localDate(-9)},,総務`;

for (const [width, theme] of [[320, 'light'], [390, 'dark'], [1366, 'light']]) {
  test(`imports, reports, exports and undoes at ${width}px (${theme})`, async ({ page }, testInfo) => {
    test.setTimeout(90000);
    const { root, errors } = await launch(page, width, 'flow', theme);
    const before = await taskTitles(page);
    await openTool(root, 'transfer');
    await pick(root, 'tasks.csv', FILE);

    await expect(command(root, 'import')).toHaveText('2件を取り込む');
    await expect(root.locator('.work-tool')).toContainText('飛ばす行（1件）');
    await expect(root.locator('[data-work-panel="import-assignee"]')).toHaveAttribute('open', '');
    expect(await taskTitles(page)).toEqual(before);
    const assignee = root.locator('#workValue-assignee-0');
    await assignee.focus();
    await assignee.selectOption({ index: 0 });
    await expect(assignee).toBeFocused();
    await testInfo.attach('import', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });

    await command(root, 'import').click();
    await expect(root.locator('#workImportResult')).toContainText('2件を取り込みました');
    await expect(root.locator('#workImportResult')).toBeFocused();
    const imported = await page.evaluate(() => window.WorkBoardPaletteBridge.readSnapshot().tasks
      .filter(task => ['端末の入れ替え', 'プリンター点検'].includes(task.title)).map(task => [task.title, task.status, task.completed, task.requester]));
    expect(imported.sort()).toEqual([['プリンター点検', '完了', true, '受付'], ['端末の入れ替え', '対応中', false, '総務']]);

    await openTool(root, 'report');
    await command(root, 'unit', 'week').click();
    await expect(command(root, 'unit', 'week')).toBeFocused();
    await expect(command(root, 'unit', 'week')).toHaveAttribute('aria-pressed', 'true');
    await expect(root.locator('.work-figures > div').first()).toContainText('1件');
    await expect(root.locator('.work-lists')).toContainText('端末の入れ替え');
    await expect(command(root, 'shift', '1')).toBeDisabled();
    await command(root, 'shift', '-1').click();
    await expect(command(root, 'shift', '1')).toBeEnabled();
    await command(root, 'shift', '1').click();
    await command(root, 'dimension', 'byRequester').click();
    await expect(root.locator('.work-tool')).toContainText('受付');
    const undersized = await root.locator('.work-tool button, .work-tool select, .work-tool summary').evaluateAll(nodes => nodes
      .filter(node => node.getBoundingClientRect().height && node.getBoundingClientRect().height < 43.5).map(node => node.textContent));
    expect(undersized).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    const wide = await root.locator('.work-tool').evaluate(node => {
      const right = node.getBoundingClientRect().right;
      return [...node.querySelectorAll('*')].filter(item => !item.closest('.work-scroll,.work-tip') && item.getBoundingClientRect().right > right + 1).map(item => item.className || item.textContent);
    });
    expect(wide).toEqual([]);
    await testInfo.attach('report', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });

    await openTool(root, 'transfer');
    const [download] = await Promise.all([page.waitForEvent('download'), command(root, 'export', 'tasks').click()]);
    expect(download.suggestedFilename()).toMatch(/^Matoria_タスク_\d{4}-\d{2}-\d{2}\.csv$/);
    const text = fs.readFileSync(await download.path(), 'utf8');
    expect(text.startsWith('\ufeff件名,')).toBe(true);
    expect(text).toContain('プリンター点検');

    page.once('dialog', dialog => dialog.accept());
    await command(root, 'undo').click();
    await expect(root.locator('.work-message')).toContainText('2件の取り込みを取り消しました');
    expect((await taskTitles(page)).sort()).toEqual([...before].sort());
    expect(errors).toEqual([]);
  });
}

test('undo keeps a task that was edited after the import', async ({ page }) => {
  const { root } = await launch(page, 1366, 'undo-edited');
  await openTool(root, 'transfer');
  await pick(root, 'tasks.csv', '件名\n変更する業務\n変更しない業務');
  await command(root, 'import').click();
  await expect(root.locator('#workImportResult')).toContainText('2件を取り込みました');
  const result = await page.evaluate(() => {
    const bridge = window.WorkBoardPaletteBridge, snapshot = bridge.readSnapshot();
    const task = snapshot.tasks.find(item => item.title === '変更する業務');
    return bridge.dispatch({ type: 'task.status', id: task.id, status: '対応中', revision: task.revision, ownerRoom: snapshot.roomId, ownerUser: snapshot.currentUser });
  });
  expect(result.ok).toBe(true);
  page.once('dialog', dialog => dialog.accept());
  await command(root, 'undo').click();
  await expect(root.locator('.work-message')).toContainText('1件は残しました');
  const titles = await taskTitles(page);
  expect(titles).toContain('変更する業務');
  expect(titles).not.toContain('変更しない業務');
});

test('explains unreadable files, asks for a missing title column and rejects too many rows', async ({ page }) => {
  const { root } = await launch(page, 390, 'errors');
  await openTool(root, 'transfer');
  await pick(root, 'broken.csv', '件名\n"閉じていない');
  await expect(root.getByRole('alert')).toContainText('引用符が閉じていない');
  await pick(root, 'many.csv', `件名\n${Array.from({ length: 1001 }, (_, index) => `業務${index}`).join('\n')}`);
  await expect(root.getByRole('alert')).toContainText('1000行まで');
  await pick(root, 'headers.csv', '項目,担当\n<img src=x onerror=window.injected=1>,山田');
  await expect(root.getByRole('alert')).toContainText('件名にあたる列');
  await root.locator('#workMap-title').selectOption('0');
  await expect(command(root, 'import')).toHaveText('1件を取り込む');
  await expect(root.locator('.work-tool')).toContainText('<img src=x');
  expect(await page.evaluate(() => window.injected)).toBeUndefined();
});

test('stops at a failed chunk and resumes without duplicating saved rows', async ({ page }) => {
  // 2回目の保存だけを失敗させる。
  await page.addInitScript(() => {
    let bridge, calls = 0;
    Object.defineProperty(window, 'WorkBoardPaletteBridge', { configurable: true, get: () => bridge, set: value => {
      bridge = { ...value, dispatch: item => item.type === 'task.import' && ++calls === 2
        ? Promise.resolve({ ok: false, error: 'network-or-read-failure' }) : value.dispatch(item) };
    } });
  });
  const { root } = await launch(page, 1366, 'resume');
  await openTool(root, 'transfer');
  await pick(root, 'many.csv', `件名\n${Array.from({ length: 150 }, (_, index) => `業務${index}`).join('\n')}`);
  await command(root, 'import').click();
  await expect(root.getByRole('alert')).toContainText('150件のうち100件は保存済み');
  await command(root, 'import').click();
  await expect(root.locator('#workImportResult')).toContainText('150件を取り込みました');
  const titles = await taskTitles(page);
  expect(titles.filter(title => /^業務\d+$/.test(title)).length).toBe(150);
});

test('viewers can export but not import', async ({ page }) => {
  const { root } = await launch(page, 390, 'viewer');
  await page.evaluate(() => { window.WorkBoardSession = { current: () => ({ role: 'viewer', canEdit: false, canAdd: false }) }; });
  await openTool(root, 'transfer');
  await expect(root.locator('.work-tool')).toContainText('編集の権限がある人だけ');
  await expect(root.locator('#workImportFile')).toHaveCount(0);
  await expect(command(root, 'export', 'tasks')).toBeVisible();
});

test('copies the report text and builds a print document', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'http://127.0.0.1:4173' });
  // 印刷画面を開かず、印刷に渡された紙面を記録する。印刷後に紙面が片付くため、画面からは確実に読めない。
  await page.addInitScript(() => { window.print = () => { window.top.__printedReport = document.body.textContent; }; });
  const { root } = await launch(page, 1366, 'output');
  await openTool(root, 'report');
  await command(root, 'copy').click();
  await expect(root.locator('#originToast')).toContainText('報告文をコピーしました');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('【業務報告】');
  await command(root, 'print').click();
  expect(await page.evaluate(() => window.__printedReport)).toMatch(/業務レポート[\s\S]*完了した業務/);
});

// ---- 引っ越し ----
const MOVE = `ID,プロジェクト名,キー,種別,カテゴリー名,マイルストーン,件名,詳細,状態,優先度,登録者,登録日,担当者,期限日,開始日,予定時間,実績時間,親課題キー,お客さま
1,引っ越し,MOVE-1,タスク,機器,1期,全体の計画,"1行目
2行目, ""引用""",処理中,中,外部,2026/11/01,外部,,2026/11/05,10,2.5,,A社
2,引っ越し,MOVE-2,タスク,機器,1期,設計の仕事,,未対応,高,外部,2026/11/01,外部,,,,,MOVE-1,A社
3,引っ越し,MOVE-3,課題,機器,2期,画面の仕事,,検収待ち,中,外部,2026/11/01,外部,,,,,MOVE-2,B社
4,引っ越し,MOVE-4,課題,機器,,細部の仕事,,完了,中,外部,2026/11/01,外部,,,,,MOVE-3,B社`;
const snapshotOf = page => page.evaluate(() => { const now = window.WorkBoardPaletteBridge.readSnapshot(); return { tasks: now.tasks, projects: now.projects }; });
for (const [width, theme] of [[390, 'dark'], [1366, 'light']]) test(`moves a Backlog-style file into a new project at ${width}px (${theme})`, async ({ page }) => {
  test.setTimeout(90000);
  const { root, errors } = await launch(page, width, 'move', theme), shot = async name => { if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/${name}-${width}.png`, fullPage: true }); };
  await openTool(root, 'transfer');
  await pick(root, 'backlog.csv', MOVE);
  await expect(root.locator('.work-tool')).toContainText('取り込む先のプロジェクトを選んでください');
  await root.locator('#workImportProject').selectOption('new');
  await expect(root.locator('#workImportName')).toHaveValue('引っ越し');
  await expect(root.locator('.work-tool')).toContainText('親子のつながり 3件、マイルストーン 2個（新しく作る 2個）、状態 処理中・検収待ち、足す項目 2個');
  await root.locator('#workColumn-3').uncheck();
  await expect(root.locator('.work-tool')).toContainText('足す項目 1個');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await shot('move-plan');
  await command(root, 'import').click();
  await expect(root.locator('#workImportResult')).toContainText('4件を取り込みました');
  const { tasks, projects } = await snapshotOf(page), by = Object.fromEntries(tasks.map(task => [task.title, task])), project = projects.find(item => item.name === '引っ越し');
  expect(project.statuses.map(item => item.name)).toEqual(['処理中', '検収待ち']);
  expect(Object.values(project.milestones).map(item => item.name).sort()).toEqual(['1期', '2期']);
  const field = Object.entries(project.fields).find(([, item]) => item.name === 'お客さま');
  expect(Object.keys(project.fields)).toHaveLength(1);
  expect([by.設計の仕事.parentId, by.画面の仕事.parentId, by.細部の仕事.parentId]).toEqual([by.全体の計画.id, by.設計の仕事.id, by.設計の仕事.id]);
  expect([by.全体の計画.status, by.設計の仕事.status, by.画面の仕事.status, by.細部の仕事.completed]).toEqual(['処理中', '未着手', '検収待ち', true]);
  expect([project.milestones[by.画面の仕事.milestoneId].name, by.画面の仕事.fields[field[0]], by.全体の計画.estimate, by.全体の計画.actual, by.全体の計画.description.split('\n\n―')[0]]).toEqual(['2期', 'B社', 10, 2.5, '1行目\n2行目, "引用"']);
  expect(await page.evaluate(id => window.WorkBoardOriginStartBridge.readSnapshot()[id]?.date, by.全体の計画.id)).toBe('2026-11-05');

  // 読み込み直した後でも、前回の対応付けが使われ、まとめて取り消せる。
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true && window.WorkBoardPaletteBridge?.readSnapshot().tasks.length >= 4);
  if (!await root.isVisible()) await page.locator('[data-wb-display-choice="modern"]').evaluate(element => element.click());
  await openTool(root, 'transfer');
  await pick(root, 'backlog.csv', MOVE);
  await expect(root.locator('.work-tool')).toContainText('前回の対応付けを使っています');
  await command(root, 'reset').click();
  await root.locator('[data-work-panel="import-batches"] summary').click();
  await expect(root.locator('.work-batches li')).toHaveCount(1);
  await expect(root.locator('.work-batches')).toContainText('4件・引っ越し');
  await shot('move-batches');
  const edited = await page.evaluate(id => { const bridge = window.WorkBoardPaletteBridge, now = bridge.readSnapshot(), task = now.tasks.find(item => item.id === id);
    return bridge.dispatch({ type: 'task.status', id, status: '処理中', revision: task.revision, ownerRoom: now.roomId, ownerUser: now.currentUser }); }, by.画面の仕事.id);
  expect(edited.ok).toBe(true);
  page.once('dialog', dialog => dialog.accept());
  await command(root, 'undo-batch').click();
  await expect(root.locator('.work-message')).toContainText('1件の取り込みを取り消しました。その後に変更された3件は残しました。');
  expect((await snapshotOf(page)).tasks.map(task => task.title).sort()).toEqual(['全体の計画', '画面の仕事', '設計の仕事'].sort());
  expect(errors).toEqual([]);
});
