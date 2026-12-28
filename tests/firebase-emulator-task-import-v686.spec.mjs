import { test, expect } from '@playwright/test';
import { openBoard, sharedPath, personalPath, resetBoard, readDb } from './helpers/board-login.mjs';

// 実際の Rules を適用した Emulator で、取り込みの一括保存・取り消し・権限を確認する。
const PROJECT = 'demo-task-kanri', ROOM = 'test-task-import-v686', HOST = '127.0.0.1', PORT = 9000;
const PRODUCTION = /https:\/\/[^/]*(?:firebaseio\.com|firebasedatabase\.app)\//i;

test.skip(process.env.WORK_BOARD_FIREBASE_E2E !== '1', 'requires the isolated RTDB emulator');
test.describe.configure({ mode: 'serial' });
test.beforeEach(() => resetBoard(ROOM, { 福冨: 'admin', 森井: 'editor', 佐藤: 'viewer' }));

async function boot(page, user) {
  const productionRequests = [];
  await page.addInitScript(({ project, room, host, port, name }) => {
    localStorage.clear();
    localStorage.setItem('workBoardFallbackDisplay', 'classic'); // この試験は予備の画面から始める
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
    && document.getElementById('connectionPill')?.classList.contains('remote-online')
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
