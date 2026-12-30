import { test, expect } from '@playwright/test';
import { openBoard, sharedPath, personalPath, resetBoard, readDb, putDb } from './helpers/board-login.mjs';

// 実際の Rules を適用した Emulator で、取り込みの一括保存・取り消し・権限を確認する。
const PROJECT = 'demo-task-kanri', ROOM = 'test-task-import-v686', HOST = '127.0.0.1', PORT = 9000;
const PRODUCTION = /https:\/\/[^/]*(?:firebaseio\.com|firebasedatabase\.app)\//i;

test.skip(process.env.WORK_BOARD_FIREBASE_E2E !== '1', 'requires the isolated RTDB emulator');
test.describe.configure({ mode: 'serial' });
test.beforeEach(async () => {
  await resetBoard(ROOM, { 福冨: 'admin', 森井: 'editor', 佐藤: 'viewer' });
  // 承認された人は、担当者の一覧にも入る。画面を通さずに用意するので、ここで入れておく。
  await putDb(`${sharedPath(ROOM)}/meta/users`, ['福冨', '森井', '佐藤']);
});

async function boot(page, user) {
  const productionRequests = [];
  await page.addInitScript(({ project, room, host, port, name }) => {
    localStorage.clear();
    localStorage.setItem('systemTaskUser', name);
    localStorage.setItem('systemTaskRoomId', room);
    window.WORK_BOARD_TEST = Object.freeze({ emulator: true, host, port });
    Object.defineProperty(window, 'firebaseConfig', { configurable: true, set() {}, get: () => ({
      apiKey: 'demo-api-key', authDomain: `${project}.firebaseapp.com`, databaseURL: `http://${host}:${port}/?ns=${project}`,
      projectId: project, appId: '1:000000000000:web:firebase-emulator-only'
    }) });
  }, { project: PROJECT, room: ROOM, host: HOST, port: PORT, name: user });
  await page.route(PRODUCTION, route => { productionRequests.push(route.request().url()); return route.abort('blockedbyclient'); });
  await openBoard(page, ROOM);
  await page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true
    && window.WorkBoardPaletteBridge?.isOnline()===true
    && window.WorkBoardPaletteBridge?.readSnapshot?.(), undefined, { timeout: 30_000 });
  return productionRequests;
}
const send = (page, command) => page.evaluate(item => {
  const { roomId, currentUser } = window.WorkBoardPaletteBridge.readSnapshot();
  return window.WorkBoardPaletteBridge.dispatch({ ...item, ownerRoom: roomId, ownerUser: currentUser });
}, command);
const items = (count, assignee) => Array.from({ length: count }, (_, index) => ({
  id: `import-v686-${index}`, title: `取り込み業務${index}`, description: '', requester: '総務', tags: ['移行'], checklist: [{ text: '確認', done: true }],
  assignee, status: '未着手', priority: '中', category: 'その他', dueDate: '', dueTime: '', createdAt: 1_700_000_000_000, completedAt: 0
}));

test('imports 100 tasks at once, stays quiet for the assignee, and undoes only untouched tasks', async ({ page, browser }) => {
  test.slow();
  const assigneeContext = await browser.newContext({ baseURL: 'http://127.0.0.1:4173' });
  const assigneePage = await assigneeContext.newPage();
  const productionRequests = [await boot(page, '福冨'), await boot(assigneePage, '森井')];
  const batch = items(100, '森井');

  expect(await send(page, { type: 'task.import', items: batch })).toMatchObject({ ok: true });
  const stored = await readDb(`${sharedPath(ROOM)}/tasks`);
  expect(Object.keys(stored)).toHaveLength(100);
  expect(stored['import-v686-0']).toMatchObject({ title: '取り込み業務0', assignee: '森井', revision: 1, importedAs: 'import-v686-0', createdAt: 1_700_000_000_000, createdBy: '福冨' });
  // 応答が届かなかったときの再送で、二重に登録しない。
  expect(await send(page, { type: 'task.import', items: batch })).toMatchObject({ ok: true, existed: true });

  await assigneePage.waitForFunction(() => window.WorkBoardPaletteBridge.readSnapshot().tasks.length === 100, undefined, { timeout: 30_000 });
  // 通常の登録では通知が届くことを確かめ、その時点でも取り込み分の通知がないことを見る。
  expect(await send(page, { type: 'task.create', revision: 0, title: '通常の依頼', description: '', status: '未着手', priority: '中', assignee: '森井',
    category: 'その他', requester: '', tags: '', checklist: '', checklistDone: [], dueDate: '', dueTime: '', pinned: false })).toMatchObject({ ok: true });
  await expect.poll(async () => JSON.stringify(await readDb(personalPath(ROOM, '森井'))), { timeout: 20_000 }).toContain('通常の依頼');
  expect(JSON.stringify(await readDb(personalPath(ROOM, '森井')))).not.toContain('取り込み業務');

  const edited = await assigneePage.evaluate(() => {
    const { roomId, currentUser } = window.WorkBoardPaletteBridge.readSnapshot();
    return window.WorkBoardPaletteBridge.dispatch({ type: 'task.status', id: 'import-v686-5', status: '対応中', revision: 1, ownerRoom: roomId, ownerUser: currentUser });
  });
  expect(edited).toMatchObject({ ok: true });
  await page.waitForFunction(() => window.WorkBoardPaletteBridge.readSnapshot().tasks.find(task => task.id === 'import-v686-5')?.revision === 2);
  expect(await send(page, { type: 'task.import-undo', ids: batch.map(item => item.id) })).toMatchObject({ ok: true, removed: 99, kept: 1 });
  const remaining = Object.values(await readDb(`${sharedPath(ROOM)}/tasks`)).map(task => task.title).sort();
  expect(remaining).toEqual(['取り込み業務5', '通常の依頼'].sort());
  expect(productionRequests.flat()).toEqual([]);
  await assigneeContext.close();
});

test('refuses a whole batch with one invalid item and any import by a viewer', async ({ page, browser }) => {
  await boot(page, '福冨');
  const invalid = items(3, '福冨');
  invalid[2].status = '存在しない状態';
  expect(await send(page, { type: 'task.import', items: invalid })).toMatchObject({ ok: false, error: 'invalid-input' });
  expect(await send(page, { type: 'task.import', items: items(101, '福冨') })).toMatchObject({ ok: false, error: 'invalid-input' });

  const viewerContext = await browser.newContext({ baseURL: 'http://127.0.0.1:4173' });
  const viewerPage = await viewerContext.newPage();
  await boot(viewerPage, '佐藤');
  expect(await send(viewerPage, { type: 'task.import', items: items(1, '福冨') })).toMatchObject({ ok: false });
  expect(await readDb(`${sharedPath(ROOM)}/tasks`)).toBeNull();
  await viewerContext.close();
});

test('引っ越し：プロジェクトごと1,000件を取り込み、親子と開始日をつなぎ、別の人が後からまとめて取り消せる', async ({ page, browser }) => {
  test.slow();
  const production = [await boot(page, '福冨')], at = Date.now(), batch = `imp-${at}-abcd1234`;
  const made = await send(page, { type: 'project.save', values: { name: '引っ越し', description: '', color: 'teal', links: [], milestones: { 'ms-1': { name: '1期', startDate: '', dueDate: '', done: false } },
    statuses: [{ name: '検収待ち', color: 'rose' }], fields: { 'field-1': { name: 'お客さま', type: 'text', options: [], required: false, order: 0 } } } });
  expect(made).toMatchObject({ ok: true });
  await page.waitForFunction(id => window.WorkBoardPaletteBridge.readSnapshot().projects.some(item => item.id === id), made.id);
  const all = items(1000, '福冨').map((item, index) => ({ ...item, id: `move-v711-${index}`, status: index % 2 ? '検収待ち' : '未着手', projectId: made.id, milestoneId: 'ms-1', importBatch: batch, importKey: `MOVE-${index}`,
    parentId: index >= 100 ? `move-v711-${index % 100}` : '', estimate: 2, actual: 1, fields: { 'field-1': `A${index}` }, ...(index < 100 ? { startDate: '2026-11-05' } : {}) }));
  for (let index = 0; index < all.length; index += 100) expect(await send(page, { type: 'task.import', items: all.slice(index, index + 100) })).toMatchObject({ ok: true });
  const shared = await readDb(sharedPath(ROOM)), stored = shared.tasks['move-v711-507'];
  expect(Object.keys(shared.tasks)).toHaveLength(1000);
  expect(stored).toMatchObject({ parentId: 'move-v711-7', milestoneId: 'ms-1', status: '検収待ち', importBatch: batch, importKey: 'MOVE-507', estimate: 2, actual: 1, fields: { 'field-1': 'A507' } });
  expect([Object.keys(shared.taskStarts).length, shared.taskStarts['move-v711-7'].date]).toEqual([100, '2026-11-05']);
  // 別のプロジェクトのタスクを親にする取り込みと、無いマイルストーンは断る。
  for (const wrong of [{ projectId: '', status: '未着手', milestoneId: '', fields: {}, parentId: 'move-v711-1' }, { milestoneId: 'none', parentId: '' }, { parentId: 'nobody-here' }])
    expect(await send(page, { type: 'task.import', items: [{ ...all[0], id: 'move-v711-wrong', startDate: '', ...wrong }] })).toMatchObject({ ok: false, error: 'invalid-input' });

  const context = await browser.newContext({ baseURL: 'http://127.0.0.1:4173' }), other = await context.newPage();
  production.push(await boot(other, '森井'));
  await other.waitForFunction(() => window.WorkBoardPaletteBridge.readSnapshot().tasks.length === 1000, undefined, { timeout: 30_000 });
  const edited = await other.evaluate(() => { const now = window.WorkBoardPaletteBridge.readSnapshot(), task = now.tasks.find(item => item.id === 'move-v711-507');
    return window.WorkBoardPaletteBridge.dispatch({ type: 'task.status', id: task.id, status: '未着手', revision: task.revision, ownerRoom: now.roomId, ownerUser: now.currentUser }); });
  expect(edited).toMatchObject({ ok: true });
  const list = await other.evaluate(() => window.WorkBoardImportLinks.batches(window.WorkBoardPaletteBridge.readSnapshot().tasks));
  expect([list.length, list[0].count, list[0].by]).toEqual([1, 1000, '福冨']);
  let removed = 0, kept = 0;
  for (let index = 0; index < 1000; index += 100) { const result = await send(other, { type: 'task.import-undo', ids: list[0].ids.slice(index, index + 100) }); expect(result.ok).toBe(true); removed += result.removed; kept += result.kept; }
  expect([removed, kept]).toEqual([998, 2]);
  const after = await readDb(sharedPath(ROOM));
  expect(Object.keys(after.tasks).sort()).toEqual(['move-v711-507', 'move-v711-7']);
  expect(Object.keys(after.taskStarts)).toEqual(['move-v711-7']);
  expect(production.flat()).toEqual([]);
  await context.close();
});
