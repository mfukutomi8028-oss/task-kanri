import { test, expect } from '@playwright/test';
import {
  PASSWORD, createAccount, deleteDb, emailOf, login, personalPath, putDb, readDb, resetBoard, serveFirebaseSdk, sharedPath, uidOf
} from './helpers/board-login.mjs';
import { convertRooms } from '../security/convert-to-login.mjs';
import { newSticky } from '../personal-sticky-core-v659.js';
import { userKeyFromDisplayName } from '../personal-sticky-store-v659.js';

// ログイン、ボードの割り当て、利用申請、権限変更、利用停止、ログアウトを、
// 本番と同じ保存規則と合成アカウントで確認する。
const PROJECT = 'demo-task-kanri';
const ROOM = 'test-login-main', OTHER = 'test-login-other';
const PRODUCTION = /https:\/\/[^/]*(?:firebaseio\.com|firebasedatabase\.app)\//i;

test.skip(process.env.WORK_BOARD_FIREBASE_E2E !== '1', 'requires the isolated Firebase emulators');
test.describe.configure({ mode: 'serial' });

const task = { id: 't1', title: '共有の合成タスク', status: '未着手', assignee: '管理', priority: '中', revision: 1, createdAt: 1, updatedAt: 1 };
const todo = (id, text, owner) => ({ [id]: { id, text, memo: '', owner, completed: false, order: 1, revision: 1, createdAt: 1, updatedAt: 1, completedAt: 0 } });

test.beforeEach(async () => {
  // 別の検査で割り当てたボードが残っていると、行き先が変わってしまう。
  for (const name of ['管理', '編集', '閲覧', '申請']) await deleteDb(`userBoards/${uidOf(name)}`);
  await resetBoard(ROOM, { 管理: 'admin', 編集: 'editor', 閲覧: 'viewer' });
  await resetBoard(OTHER, { 管理: 'editor' });
  await createAccount(PROJECT, '申請');
  await putDb(sharedPath(ROOM), { tasks: { t1: task }, meta: { roomName: '合成の部署', users: ['管理', '編集', '閲覧'] } });
  await putDb(sharedPath(OTHER), { meta: { roomName: '別の部署', users: ['管理'] } });
  await putDb(personalPath(ROOM, '管理') + '/todos', todo('d1', '管理だけのToDo', '管理'));
  await putDb(personalPath(ROOM, '編集') + '/todos', todo('d2', '編集だけのToDo', '編集'));
});

// 端末の保存領域は消さない。ログイン前後で控えがどう扱われるかも確認するため。
async function visit(page, room = ROOM) {
  const production = [];
  await page.addInitScript(project => {
    const config = Object.freeze({ apiKey: 'demo', databaseURL: `http://127.0.0.1:9000/?ns=${project}`, projectId: project, appId: '1:0:web:e' });
    window.WORK_BOARD_TEST = Object.freeze({ emulator: true, host: '127.0.0.1', port: 9000 });
    Object.defineProperty(window, 'firebaseConfig', { configurable: true, get: () => config, set() {} });
  }, PROJECT);
  await serveFirebaseSdk(page);
  await page.route(PRODUCTION, route => { production.push(route.request().url()); return route.abort(); });
  await page.goto(`/?room=${room}`, { waitUntil: 'domcontentloaded' });
  return production;
}
async function ready(page) {
  await page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true, undefined, { timeout: 30_000 });
  await page.waitForFunction(() => window.WorkBoardPaletteBridge?.isOnline() === true, undefined, { timeout: 30_000 });
}
const heading = (page, name) => expect(page.getByRole('heading', { name, exact: true })).toBeVisible({ timeout: 20_000 });
const cachedBoardKeys = page => page.evaluate(() =>
  Object.keys(localStorage).filter(key => /^(system-task-(tasks|todos)|work-board-workflow)/.test(key)));
const openAccount = page => page.evaluate(() => window.WorkBoardAccount.open());

test('ログインするまで画面もデータも出ず、違うパスワードでは入れない', async ({ page }) => {
  const production = await visit(page);
  await heading(page, 'ログイン');
  await expect(page.locator('#modernOriginRoot').first()).toBeHidden();
  expect(await page.evaluate(() => Boolean(window.WORK_BOARD_CORE_READY))).toBe(false);
  await page.locator('#boardSessionEmail').fill(emailOf('編集'));
  await page.locator('#boardSessionPassword').fill(`${PASSWORD}-違う`);
  await page.getByRole('button', { name: 'ログイン', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText('メールアドレスまたはパスワードが違います。');
  await expect(page.locator('#boardSessionPassword')).toHaveValue('');
  await page.locator('#boardSessionPassword').fill(PASSWORD);
  await page.keyboard.press('Enter');
  await ready(page);
  await expect(page.locator('#boardSession')).toHaveCount(0);
  expect(production).toEqual([]);
});

test('自分のToDoだけが見え、ログアウトすると端末の控えも消える', async ({ page }) => {
  page.on('dialog', dialog => dialog.accept());
  await visit(page);
  await login(page, '編集');
  await ready(page);
  await page.locator('#modernOriginRoot #desktopNav [data-route="todos"]').click();
  await expect(page.locator('#modernOriginRoot #workspace')).toContainText('編集だけのToDo');
  await expect(page.locator('#modernOriginRoot #workspace')).not.toContainText('管理だけのToDo');
  expect(await page.evaluate(() => JSON.stringify(Object.entries(localStorage)))).not.toContain('管理だけのToDo');

  await openAccount(page);
  await expect(page.locator('#accountDialog')).toContainText('編集者');
  await expect(page.locator('#accountDialog .account-admin')).toHaveCount(0);
  await page.locator('#accountDialog').getByRole('button', { name: 'ログアウト' }).click();
  await heading(page, 'ログイン');
  expect(await cachedBoardKeys(page)).toEqual([]);

  await login(page, '管理');
  await ready(page);
  await page.locator('#modernOriginRoot #desktopNav [data-route="todos"]').click();
  await expect(page.locator('#modernOriginRoot #workspace')).toContainText('管理だけのToDo');
  await expect(page.locator('#modernOriginRoot #workspace')).not.toContainText('編集だけのToDo');
});

test('通常はブラウザを閉じるとログアウトし、選んだときだけ保持する', async ({ page, context }) => {
  await visit(page);
  await login(page, '編集');
  await ready(page);
  const second = await context.newPage();
  await visit(second);
  await heading(second, 'ログイン');
  await second.locator('#boardSessionKeep').check();
  await login(second, '編集');
  await ready(second);
  const third = await context.newPage();
  await visit(third);
  await ready(third);
});

test('申請した人は、管理者が承認するまでボードを開けない', async ({ page, browser }) => {
  await visit(page);
  await login(page, '申請');
  await heading(page, 'このボードの利用を申請する');
  await page.locator('#boardSessionName').fill('申請');
  await page.getByRole('button', { name: '利用を申請する' }).click();
  await heading(page, '承認を待っています');

  const context = await browser.newContext();
  const admin = await context.newPage();
  await visit(admin);
  await login(admin, '管理');
  // 管理者は2つのボードを持つが、リンクで指定したボードがそのまま開く。
  await ready(admin);
  await admin.evaluate(() => window.WorkBoardAccount.openPeople());
  const row = admin.locator('.account-request');
  await expect(row).toContainText(emailOf('申請'));
  await expect(row.getByLabel(/担当者名/).first()).toHaveValue('申請');
  await row.getByRole('button', { name: '承認' }).click();
  await expect(admin.locator('.account-status')).toHaveText('申請が使えるようになりました。');
  expect(await readDb(`roomsV2/${ROOM}/access/members/${uidOf('申請')}`)).toEqual({ role: 'editor', name: '申請' });
  expect(await readDb(`roomsV2/${ROOM}/access/requests`)).toBeNull();
  expect((await readDb(sharedPath(ROOM) + '/meta/users'))).toContain('申請');

  await page.getByRole('button', { name: 'もう一度確認する' }).click();
  await ready(page);
  await context.close();
});

test('権限の変更と利用停止は、開いている画面にもすぐ反映される', async ({ page, browser }) => {
  await visit(page);
  await login(page, '編集');
  await ready(page);
  const context = await browser.newContext();
  const admin = await context.newPage();
  admin.on('dialog', dialog => dialog.accept());
  await visit(admin);
  await login(admin, '管理');
  await ready(admin);
  await admin.evaluate(() => window.WorkBoardAccount.openPeople());
  const own = admin.locator('.account-members li', { hasText: '自分' });
  await expect(own.locator('select')).toBeDisabled();
  await expect(own.getByRole('button', { name: '利用を停止' })).toHaveCount(0);

  await admin.getByLabel('編集の権限').selectOption('viewer');
  await expect(admin.locator('.account-status')).toContainText('「閲覧者」に変更しました');
  await expect(page.locator('#modernOriginRoot')).toHaveAttribute('data-rights', 'view', { timeout: 30_000 });
  await ready(page);

  await admin.locator('.account-members li', { hasText: '編集' }).filter({ has: admin.getByLabel('編集の権限') })
    .getByRole('button', { name: '利用を停止' }).click();
  await expect(admin.locator('.account-status')).toHaveText('編集の利用を停止しました。');
  await heading(page, 'このボードの利用を申請する');
  expect(await cachedBoardKeys(page)).toEqual([]);
  // 停止しても本人の個人データは残し、再び承認したときに戻せるようにする。
  expect(await readDb(personalPath(ROOM, '編集') + '/todos/d2/text')).toBe('編集だけのToDo');
  await context.close();
});

test('複数のボードを使う人は選んで開き、割り当ての無いボードは開けない', async ({ page }) => {
  page.on('dialog', dialog => dialog.accept());
  await visit(page, 'test-login-unassigned');
  await login(page, '管理');
  await heading(page, '使用するボードを選ぶ');
  await expect(page.getByRole('alert')).toContainText('権限がありません');
  await page.getByRole('button', { name: /別の部署/ }).click();
  await ready(page);
  expect(new URL(page.url()).searchParams.get('room')).toBe(OTHER);
  await expect(page.locator('body')).not.toContainText('共有の合成タスク');
  await openAccount(page);
  await page.getByRole('button', { name: 'ボードを切り替える' }).click();
  await heading(page, '使用するボードを選ぶ');
  await page.getByRole('button', { name: /合成の部署/ }).click();
  await ready(page);
  expect(new URL(page.url()).searchParams.get('room')).toBe(ROOM);
});

test('閲覧者は共有データを見られるが、変更は保存されない', async ({ page }) => {
  await visit(page);
  await login(page, '閲覧');
  await ready(page);
  await expect(page.locator('#modernOriginRoot')).toHaveAttribute('data-rights', 'view');
  await openAccount(page);
  await expect(page.locator('#accountDialog')).toContainText('閲覧者');
  const result = await page.evaluate(async path => {
    const { db, sdk } = window.WorkBoardSession.current();
    return sdk.database.set(sdk.database.ref(db, path), '閲覧者の変更').then(() => 'saved', error => String(error.message));
  }, `${sharedPath(ROOM)}/tasks/t1/title`);
  expect(result).toMatch(/permission/i);
  expect(await readDb(sharedPath(ROOM) + '/tasks/t1/title')).toBe('共有の合成タスク');
});

test('通信できないときはボードを開かず、再試行を案内する', async ({ page }) => {
  await visit(page);
  await login(page, '編集');
  await ready(page);
  await page.route('https://www.gstatic.com/firebasejs/**', route => route.abort());
  await page.reload({ waitUntil: 'domcontentloaded' });
  await heading(page, 'ボードを開けませんでした');
  await expect(page.getByRole('button', { name: 'もう一度試す' })).toBeVisible();
  expect(await page.evaluate(() => Boolean(window.WORK_BOARD_CORE_READY))).toBe(false);
});

test('変換した旧データは本人にだけ表示され、そのまま編集を続けられる', async ({ page }) => {
  // 旧方式の古い記録には、版番号などの項目が無いものもある。
  const key = userKeyFromDisplayName('編集');
  const note = newSticky({ id: 'n1', ownerUid: key, roomId: ROOM, now: 1 }).note;
  const room = {
    tasks: { t1: { id: 't1', title: '旧データのタスク', status: '確認中', assignee: '編集', createdAt: 1, updatedAt: 1 } },
    todos: {
      old: { id: 'old', text: '旧データのToDo', owner: '編集', completed: false, createdAt: 1 },
      other: { id: 'other', text: '他の人の旧ToDo', owner: '管理', completed: false, createdAt: 1 }
    },
    personalStickyNotes: { [key]: { n1: note } },
    meta: { roomName: '合成の部署', users: ['管理', '編集'], statuses: ['未着手', '完了'], statusesByUser: { 編集: ['確認中', '完了'] } }
  };
  const { roomsV2, userBoards } = convertRooms({ rooms: { [ROOM]: room } },
    { [ROOM]: { members: { [uidOf('管理')]: { name: '管理', role: 'admin' }, [uidOf('編集')]: { name: '編集', role: 'editor' } } } });
  await putDb(`roomsV2/${ROOM}`, roomsV2[ROOM]);
  for (const [uid, boards] of Object.entries(userBoards)) await putDb(`userBoards/${uid}`, boards);

  await visit(page);
  await login(page, '編集');
  await ready(page);
  const snapshot = () => page.evaluate(() => {
    const { tasks, todos, statuses } = window.WorkBoardPaletteBridge.readSnapshot();
    return { tasks: tasks.map(item => item.title), todos: todos.map(item => item.text), statuses };
  });
  await expect.poll(snapshot).toEqual({ tasks: ['旧データのタスク'], todos: ['旧データのToDo'], statuses: ['確認中', '完了'] });

  await page.locator('#modernOriginRoot #desktopNav [data-route="todos"]').click();
  const root = page.locator('#modernOriginRoot');
  await root.locator('#workspace [data-action="list-quick-edit"][data-kind="todos"][data-id="old"]').click();
  await root.locator('#editForm [name="title"]').fill('書き直したToDo');
  await root.getByRole('button', { name: '変更を保存' }).click();
  await expect.poll(async () => (await readDb(personalPath(ROOM, '編集') + '/todos/old'))?.text).toBe('書き直したToDo');
  const saved = await page.evaluate(async () => {
    const store = window.WorkBoardPersonalStickyStoreV659, { ownerUid, ownerRoom, notes } = store.readSnapshot();
    return store.dispatch({ type: 'sticky.content', ownerUid, ownerRoom, id: 'n1', expectedRevision: notes[0].content.revision, values: { text: '書き直した付箋' } });
  });
  expect(saved.ok).toBe(true);
  expect((await readDb(personalPath(ROOM, '編集') + '/stickyNotes/n1')).content.text).toBe('書き直した付箋');
});
