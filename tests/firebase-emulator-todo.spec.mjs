// ToDoの保存を、本番と同じ保存規則で確認する。
import { test, expect } from '@playwright/test';
import { deleteDb, personalPath, putDb, readDb, resetBoard } from './helpers/board-login.mjs';
import { bootRemoteBoard, send } from './helpers/remote-board.mjs';

const ROOM = 'test-firebase-emulator-todo', path = `${personalPath(ROOM, '福冨')}/todos`;

test.skip(process.env.WORK_BOARD_FIREBASE_E2E !== '1', 'requires the isolated RTDB emulator');
test.describe.configure({ mode: 'serial' });

const record = (id, overrides = {}) => ({ id, text: '合成のToDo', memo: '', completed: false, completedAt: 0, order: 10, owner: '福冨', createdAt: Date.now() - 9000, updatedAt: Date.now() - 9000, revision: 1, ...overrides });
const visible = (page, id, revision = 1) => page.waitForFunction(({ id, revision }) =>
  Number(window.WorkBoardPaletteBridge.readSnapshot().todos.find(todo => todo.id === id)?.revision || 0) >= revision, { id, revision }, { timeout: 30_000 });
const openTodos = async page => { const root = page.locator('#modernOriginRoot'); await root.locator('#desktopNav [data-route="todos"]').click(); return root; };

test.beforeEach(async () => { await resetBoard(ROOM); });

test('追加・編集・完了・削除が、版を1つずつ進めて保存される', async ({ page }) => {
  const problems = await bootRemoteBoard(page, ROOM);
  expect((await send(page, { type: 'todo.create', text: '追加の確認', memo: '追加時のメモ' })).ok).toBe(true);
  const [[id, created]] = Object.entries(await readDb(path));
  expect(created).toMatchObject({ id, text: '追加の確認', memo: '追加時のメモ', owner: '福冨', completed: false, revision: 1 });
  await visible(page, id);
  expect((await send(page, { type: 'todo.update', id, text: '編集の確認', memo: '編集後のメモ', revision: 1 })).ok).toBe(true);
  expect(await readDb(`${path}/${id}`)).toMatchObject({ text: '編集の確認', memo: '編集後のメモ', revision: 2 });
  await visible(page, id, 2);
  expect((await send(page, { type: 'todo.toggle', id })).ok).toBe(true);
  const done = await readDb(`${path}/${id}`);
  expect(done).toMatchObject({ completed: true, revision: 3 });
  expect(done.completedAt).toBeGreaterThan(0);
  await visible(page, id, 3);
  page.once('dialog', dialog => dialog.accept());
  expect((await send(page, { type: 'todo.delete', id, revision: 3 })).ok).toBe(true);
  expect(await readDb(`${path}/${id}`)).toBeNull();
  expect(problems).toEqual([]);
});

test('別の端末で先に変わったToDoは、古い内容で上書きも削除もしない', async ({ page }) => {
  const id = 'todo-conflict', first = record(id);
  await putDb(`${path}/${id}`, first);
  const problems = await bootRemoteBoard(page, ROOM);
  await visible(page, id);
  const remote = { ...first, text: '別端末の件名', memo: '別端末のメモ', revision: 2 };
  await putDb(`${path}/${id}`, remote);
  await visible(page, id, 2);
  expect((await send(page, { type: 'todo.update', id, text: '手元の件名', memo: '', revision: 1 })).ok).toBe(false);
  expect((await send(page, { type: 'todo.delete', id, revision: 1 })).ok).toBe(false);
  expect(await readDb(`${path}/${id}`)).toMatchObject(remote);
  expect(problems).toEqual([]);
});

test('入力中に別の端末でToDoが変わっても、入力した文章は消えない', async ({ page }) => {
  const id = 'todo-draft', other = 'todo-other';
  await putDb(path, { [id]: record(id), [other]: record(other, { text: '別のToDo', order: 20 }) });
  const problems = await bootRemoteBoard(page, ROOM), root = await openTodos(page);
  const input = root.locator('[data-form="quick-todo"] [name="title"]');
  await input.fill('新しいToDoを入力途中');
  await putDb(`${path}/${other}`, record(other, { text: '別のToDoの更新', order: 20, revision: 2 }));
  await expect(root.getByText('別のToDoの更新')).toBeVisible({ timeout: 30_000 });
  await expect(input).toHaveValue('新しいToDoを入力途中');
  await deleteDb(`${path}/${id}`);
  await expect(root.getByText('合成のToDo')).toHaveCount(0, { timeout: 30_000 });
  await expect(input).toHaveValue('新しいToDoを入力途中');
  expect(problems).toEqual([]);
});

test('前日に完了したToDoは、完了の履歴で見られる', async ({ page }) => {
  const id = 'todo-history', yesterday = Date.now() - 24 * 60 * 60 * 1000;
  await putDb(`${path}/${id}`, record(id, { text: '前日に完了したToDo', completed: true, completedAt: yesterday, updatedAt: yesterday, revision: 4 }));
  const problems = await bootRemoteBoard(page, ROOM);
  const root = await openTodos(page);
  await root.locator('[data-action="todo-completed-toggle"]').click();
  await expect(root.getByText('前日に完了したToDo')).toBeVisible();
  expect(problems).toEqual([]);
});
