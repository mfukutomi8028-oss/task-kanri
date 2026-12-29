import { test, expect } from '@playwright/test';

// プロジェクトごとの状態、分類の色とテンプレート、自由に足せる項目、孫タスクを、端末内だけの合成データで確認する。
async function open(page, { width = 1366, height = 900 } = {}) {
  await page.setViewportSize({ width, height });
  await page.addInitScript(() => {
    Object.defineProperty(window, 'firebaseConfig', { configurable: true, get: () => null, set() {} });
    localStorage.setItem('systemTaskRoomId', 'test-planning');
    localStorage.setItem('systemTaskUser', '田中');
    localStorage.setItem('system-task-users:test-planning', JSON.stringify(['田中', '佐藤']));
    localStorage.removeItem('workBoardFallbackDisplay');
  });
  await page.goto('/?room=test-planning');
  await page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true && document.documentElement.dataset.modernOriginReady === 'true');
  // 端末（A→B→C・Dの3段、別に「単独」）と、共通の状態を使う「庶務」。
  await page.evaluate(async () => {
    const send = values => { const bridge = window.WorkBoardPaletteBridge, { roomId, currentUser } = bridge.readSnapshot(); return bridge.dispatch({ ownerRoom: roomId, ownerUser: currentUser, ...values }); };
    const snapshot = () => window.WorkBoardPaletteBridge.readSnapshot();
    const ids = {};
    for (const name of ['端末', '庶務']) ids[name] = (await send({ type: 'project.save', values: { name, color: 'teal' } })).id;
    for (const [title, parent, status] of [['A 親', '', '未着手'], ['B 子', 'A 親', '対応中'], ['C 孫', 'B 子', '確認待ち'], ['D 孫', 'B 子', '未着手'], ['単独', '', '保留']]) {
      const result = await send({ type: 'task.create', revision: 0, title, status, assignee: '田中', category: 'PC', priority: '中', description: '', requester: '', tags: '', checklist: '', checklistDone: [],
        dueDate: snapshot().today, dueTime: '', pinned: false, projectId: ids['端末'], parentId: parent && snapshot().tasks.find(task => task.title === parent).id });
      if (!result.ok) throw new Error(`${title}: ${JSON.stringify(result)}`);
    }
  });
  return page.locator('#modernOriginRoot');
}
const task = (page, title) => page.evaluate(name => window.WorkBoardPaletteBridge.readSnapshot().tasks.find(item => item.title === name), title);
const projectOf = (page, name) => page.evaluate(value => window.WorkBoardPaletteBridge.readSnapshot().projects.find(item => item.name === value), name);
const send = (page, command) => page.evaluate(values => { const bridge = window.WorkBoardPaletteBridge, { roomId, currentUser } = bridge.readSnapshot(); return bridge.dispatch({ ownerRoom: roomId, ownerUser: currentUser, ...values }); }, command);
async function openProject(root, name, tab) {
  const narrow = await root.locator('#sideToggle').isVisible();
  if (narrow) await root.locator('#sideToggle').click();
  await root.locator('.side-list [data-action="project-open"]').filter({ hasText: name }).click();
  await root.locator(`[data-action="project-tab"][data-value="${tab}"]`).click();
}
const FIELDS = { f1: { name: '機器番号', type: 'text', required: true, order: 0 }, f2: { name: '設置場所', type: 'select', options: ['本館', '別館'], order: 1 },
  f3: { name: '確認項目', type: 'multi', options: ['電源', '配線'], order: 2 }, f4: { name: '費用', type: 'number', order: 3 }, f5: { name: '設置日', type: 'date', order: 4 },
  f6: { name: '立会い', type: 'check', order: 5 }, f7: { name: '経緯', type: 'long', order: 6 } };
async function withFields(page) {
  const project = await projectOf(page, '端末');
  expect((await send(page, { type: 'project.save', id: project.id, revision: project.revision, values: { fields: FIELDS } })).ok).toBe(true);
}
async function editTask(root, title) {
  await root.locator('#desktopNav [data-route="tasks"]').click();
  await root.locator('#workspace .item-name').filter({ hasText: title }).first().click();
  await root.locator('#sheet [data-action="edit"]').first().click();
  await expect(root.locator('#editForm')).toBeVisible();
}
const saveTask = root => root.locator('#sheet .primary-button').filter({ hasText: '保存' }).last().click();

test('状態をプロジェクトごとに変えても、使っているタスクは移し先を選んでから移る', async ({ page }) => {
  const root = await open(page);
  await openProject(root, '端末', 'settings');
  await root.locator('[data-action="setup-states-open"]').click();
  // 対応中を「業者対応中」に改名し、保留を外す
  await root.locator('#setupState-0').fill('業者対応中');
  await root.locator('[data-action="setup-state-remove"]').last().click();
  await expect(root.locator('.setup-moves')).toContainText('「保留」の1件');
  await root.locator('[data-action="setup-states-save"]').click();
  await expect(root.locator('#projectStatuses .project-error')).toContainText('移す先を選んで');
  await root.locator('[data-setup-move]').selectOption('業者対応中');
  await root.locator('[data-action="setup-states-save"]').click();
  await expect.poll(async () => (await task(page, '単独')).status).toBe('業者対応中');
  expect((await task(page, 'B 子')).status).toBe('業者対応中');
  expect((await task(page, 'C 孫')).status).toBe('確認待ち');
  await root.locator('[data-action="project-tab"][data-value="tasks"]').click();
  await root.locator('[data-action="project-layout"][data-value="board"]').click();
  await expect(root.locator('[data-lane]')).toHaveCount(4);
  await expect(root.locator('[data-lane]').nth(1)).toContainText('業者対応中');
  // 全体のボードでも件数は減らない
  await root.locator('#desktopNav [data-route="tasks"]').click();
  await root.locator('[data-action="task-layout"][data-value="board"]').click();
  await expect(root.locator('#workspace .origin-board-card')).toHaveCount(5);
});

test('その状態が無いプロジェクトへ移すときは、移し先を尋ね、やめると何も変わらない', async ({ page }) => {
  const root = await open(page), project = await projectOf(page, '庶務');
  expect((await send(page, { type: 'project.statuses', id: project.id, revision: project.revision, moves: {}, statuses: [{ name: '回覧中', color: 'amber' }] })).ok).toBe(true);
  await editTask(root, 'A 親');
  await root.locator('#editForm [name="projectId"]').selectOption({ label: '庶務' });
  await saveTask(root);
  const ask = root.locator('#originStatusAsk');
  await expect(ask).toContainText('対応中');
  await ask.locator('[data-cancel]').click();
  await expect(ask).toHaveCount(0);
  expect((await task(page, 'A 親')).projectId).not.toBe(project.id);
  await saveTask(root);
  for (const select of await ask.locator('select').all()) await select.selectOption('回覧中');
  await ask.locator('.primary-button').click();
  await expect.poll(async () => (await task(page, 'A 親')).projectId).toBe(project.id);
  // 子と孫も一緒に移り、親子のつながりは残る
  await expect.poll(async () => (await Promise.all(['B 子', 'C 孫', 'D 孫'].map(name => task(page, name)))).map(item => [item.projectId === project.id, item.status])).toEqual([[true, '回覧中'], [true, '回覧中'], [true, '未着手']]);
  expect((await task(page, 'C 孫')).parentId).toBe((await task(page, 'B 子')).id);
});

test('分類の色とテンプレートを決められ、書いた説明は上書きしない', async ({ page }) => {
  const root = await open(page);
  await root.locator('#desktopNav [data-route="tools"]').click();
  await root.locator('[data-action="tool-tab"][data-value="settings"]').click();
  const box = root.locator('[data-category-style]').nth(1), name = await box.getAttribute('data-category-style');
  await box.locator('summary').click();
  await box.locator('input[value="rose"]').check();
  await box.locator('textarea').fill('現象：\n場所：');
  await box.locator('[data-action="category-style-save"]').click();
  await expect(box.locator('summary .category-dot')).toBeVisible();
  expect(await page.evaluate(() => window.WorkBoardPaletteBridge.readSnapshot().categoryStyles)).toEqual([{ name, color: 'rose', template: '現象：\n場所：' }]);

  await editTask(root, '単独');
  const form = root.locator('#editForm'), desc = () => form.evaluate(node => node.elements.desc.value), category = form.locator('[name="category"]');
  await category.selectOption(name);
  await expect.poll(desc).toBe('現象：\n場所：');
  await category.selectOption('PC');
  await expect.poll(desc).toBe('');
  await category.selectOption(name);
  await form.locator('.origin-task-description-input:visible, [contenteditable="true"]').first().click();
  await page.keyboard.press('Control+End'); await page.keyboard.type('2階');
  await category.selectOption('PC');
  expect(await desc()).toBe('現象：\n場所：2階');
  await category.selectOption(name);
  await saveTask(root);
  await expect.poll(async () => (await task(page, '単独')).description).toBe('現象：\n場所：2階');
  await expect(root.locator('#workspace .item-row').filter({ hasText: '単独' }).locator('.category-dot')).toBeVisible();
  // 分類の名前を変えても、色とテンプレートが付いてくる
  const values = await page.evaluate(() => JSON.stringify(window.WorkBoardPaletteBridge.readSnapshot().categories));
  await send(page, { type: 'management.write', group: 'categories', action: 'rename', base: values, name, next: '新しい分類' });
  expect((await page.evaluate(() => window.WorkBoardPaletteBridge.readSnapshot().categoryStyles))[0].name).toBe('新しい分類');
});

test('追加の項目を入力でき、必須を確かめ、検索・条件・列・CSVで使える', async ({ page }) => {
  const root = await open(page);
  await withFields(page);
  await editTask(root, '単独');
  const form = root.locator('#editForm');
  await form.locator('[name="title"]').fill('単独の作業');
  await saveTask(root);
  await expect(root.locator('#originFieldError')).toBeVisible();
  await expect(form.locator('[name="field:f1"]')).toBeFocused();
  await form.locator('[name="field:f1"]').fill('PC-001');
  await form.locator('[name="field:f2"]').selectOption('別館');
  await form.locator('[name="field:f3"][value="配線"]').check();
  await form.locator('[name="field:f4"]').fill('12000');
  await form.locator('[name="field:f6"]').check();
  await saveTask(root);
  await expect.poll(async () => (await task(page, '単独の作業'))?.fields).toEqual({ f1: 'PC-001', f2: '別館', f3: ['配線'], f4: 12000, f6: true });
  await root.locator('#workspace .item-name').filter({ hasText: '単独の作業' }).click();
  await expect(root.locator('#originTaskFields')).toContainText('12,000');
  await page.keyboard.press('Escape');

  const rows = root.locator('#workspace .item-row');
  await root.locator('#taskConditionAdd').click();
  await root.locator('[data-action="condition-field"][data-value="field"]').click();
  await root.getByLabel('設置場所：別館').check();
  await expect(rows).toHaveCount(1);
  await root.getByLabel('立会い：はい').check();
  await expect(rows).toHaveCount(1);
  await root.getByLabel('立会い：はい').uncheck();
  await root.getByLabel('設置場所：別館').uncheck();
  await root.getByLabel('設置場所：本館').check();
  await expect(rows).toHaveCount(0);
  await root.locator('.condition-foot [data-action="condition-remove"]').click();
  await root.locator('[data-action="condition-close"]').click();

  await root.locator('#originTaskDensity').click();
  await root.locator('#taskColumnsButton').click();
  await root.locator('#taskColumn-field-f1').check();
  await expect(root.locator('.task-columns-head')).toContainText('機器番号');
  await expect(rows.filter({ hasText: '単独の作業' })).toContainText('PC-001');
  const saved = page.waitForEvent('download');
  await root.locator('[data-action="columns-csv"][data-value="all"]').click();
  const csv = (await (await import('node:fs/promises')).readFile(await (await saved).path())).toString('utf8');
  expect(csv).toContain('プロジェクト,機器番号,設置場所,確認項目,費用,設置日,立会い,経緯');
  expect(csv).toContain('端末,PC-001,別館,配線,12000,,はい,');

  await root.locator('#originSearchInput').fill('pc-001');
  await expect(root.locator('.search-results, #originSearchResults').first()).toContainText('単独の作業');
});

test('追加の項目を消しても値は残り、戻すと元どおりになる', async ({ page }) => {
  const root = await open(page);
  await withFields(page);
  const before = await task(page, '単独');
  expect((await send(page, { type: 'task.plan', items: [{ id: before.id, revision: before.revision, patch: { fields: { f1: 'PC-009' } } }] })).ok).toBe(true);
  await openProject(root, '端末', 'settings');
  page.on('dialog', dialog => dialog.accept());
  await root.locator('#projectFields [data-action="setup-field-remove"]').first().click();
  await expect(root.locator('#projectFields')).toContainText('消した項目（1件）');
  await editTask(root, '単独');
  await expect(root.locator('#editForm [name="field:f1"]')).toHaveCount(0);
  await root.locator('#editForm [name="title"]').fill('単独の作業');
  await saveTask(root);
  await expect.poll(async () => (await task(page, '単独の作業'))?.fields.f1).toBe('PC-009');
  await page.keyboard.press('Escape');
  await openProject(root, '端末', 'settings');
  await root.locator('.project-stored summary').filter({ hasText: '消した項目' }).click();
  await root.locator('[data-action="setup-field-restore"]').click();
  await expect(root.locator('#projectFields .setup-list').first()).toContainText('機器番号');
});

test('CSVを、追加の項目があるプロジェクトへ取り込める', async ({ page }) => {
  const root = await open(page);
  await withFields(page);
  await root.locator('#desktopNav [data-route="tools"]').click();
  await root.locator('[data-action="tool-tab"][data-value="transfer"]').click();
  await root.locator('#workImportFile').setInputFiles({ name: '合成.csv', mimeType: 'text/csv', buffer: Buffer.from('件名,機器番号,設置場所,確認項目,費用,設置日,立会い\n台帳から1,PC-100,本館,"電源、配線","1,500",2027/2/3,はい\n台帳から2,PC-101,屋上,,abc,,\n') });
  await root.locator('#workImportProject').selectOption({ label: '端末' });
  await expect(root.locator('.work-steps').first()).toContainText('追加の項目に合わない値が2か所');
  await root.locator('.work-actions .primary-button').click();
  await expect.poll(async () => (await task(page, '台帳から1'))?.fields).toEqual({ f1: 'PC-100', f2: '本館', f3: ['電源', '配線'], f4: 1500, f5: '2027-02-03', f6: true });
  const second = await task(page, '台帳から2');
  expect(second.fields).toEqual({ f1: 'PC-101' });
  expect(second.description).toContain('元の設置場所：屋上');
  expect(second.projectId).toBe((await projectOf(page, '端末')).id);
});

test('孫までの一覧とガントは親ごとにたため、親を消すと下は1つ上へつながる', async ({ page }) => {
  const root = await open(page);
  await openProject(root, '端末', 'tasks');
  const rows = root.locator('#workspace [data-action="open"][data-kind="tasks"]');
  await expect(rows).toHaveCount(5);
  await root.locator('[data-action="project-fold"]').nth(1).click();
  await expect(rows).toHaveCount(3);
  await root.locator('[data-action="project-tab"][data-value="tasks"]').click();
  await root.locator('[data-action="project-layout"][data-value="gantt"]').click();
  await expect(root.locator('[data-bar]')).toHaveCount(3);
  await root.locator('[data-action="project-tab"][data-value="tasks"]').click();
  await root.locator('[data-action="project-layout"][data-value="board"]').click();
  await expect(root.locator('[data-card]').filter({ hasText: 'C 孫' })).toContainText('B 子');

  const [a, b] = [await task(page, 'A 親'), await task(page, 'B 子')];
  // 4段目と輪になる親子は断る
  const c = await task(page, 'C 孫'), alone = await task(page, '単独');
  expect((await send(page, { type: 'task.plan', items: [{ id: alone.id, revision: alone.revision, patch: { parentId: c.id } }] })).ok).toBe(false);
  expect((await send(page, { type: 'task.plan', items: [{ id: a.id, revision: a.revision, patch: { parentId: c.id } }] })).ok).toBe(false);
  page.on('dialog', dialog => dialog.accept());
  expect((await send(page, { type: 'task.delete', id: b.id, revision: b.revision })).ok).toBe(true);
  await expect.poll(async () => (await Promise.all(['C 孫', 'D 孫'].map(name => task(page, name)))).map(item => item.parentId)).toEqual([a.id, a.id]);
});

for (const width of [320, 390, 768, 1366]) {
  test(`${width}px: 設定・編集・詳細が横にはみ出さない`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const root = await open(page, { width, height: width < 771 ? 780 : 900 });
    await withFields(page);
    const fits = async label => expect(await page.evaluate(() => document.documentElement.scrollWidth), label).toBeLessThanOrEqual(width);
    await openProject(root, '端末', 'settings');
    await root.locator('[data-action="setup-states-open"]').click();
    await fits('状態');
    await root.locator('[data-action="setup-field-edit"]').first().click();
    await fits('項目');
    await root.locator('[data-action="project-tab"][data-value="tasks"]').click();
    for (const name of ['board', 'gantt', 'list']) { await root.locator(`[data-action="project-layout"][data-value="${name}"]`).click(); await fits(name); }
    await root.locator('#workspace [data-action="open"][data-kind="tasks"]').first().click();
    await expect(root.locator('#originTaskFields')).toBeVisible();
    const inside = () => root.locator('#sheet').evaluate(node => node.scrollWidth <= node.clientWidth + 1);
    expect(await inside()).toBe(true);
    await root.locator('#sheet [data-action="edit"]').first().click();
    await expect(root.locator('[data-extra-fields]')).toBeVisible();
    expect(await inside()).toBe(true);
    expect(errors).toEqual([]);
  });
}
