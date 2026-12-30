// タスク・予定・業務メモ・担当者・お知らせの保存を、本番と同じ保存規則で確認する。
import { test, expect } from '@playwright/test';
import { personalPath, putDb, readDb, resetBoard, sharedPath } from './helpers/board-login.mjs';
import { bootRemoteBoard, send, taskRecord, waitForTask } from './helpers/remote-board.mjs';

const ROOM = 'test-firebase-emulator-e2e', shared = sharedPath(ROOM);
const task = id => readDb(`${shared}/tasks/${id}`);
const inbox = id => readDb(`${personalPath(ROOM, '福冨')}/inbox/${id}`);
const day = offset => { const date = new Date(); date.setDate(date.getDate() + offset); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`; };

test.skip(process.env.WORK_BOARD_FIREBASE_E2E !== '1', 'requires the isolated RTDB emulator');
test.describe.configure({ mode: 'serial' });
test.beforeEach(async () => { await resetBoard(ROOM); });

test('検査用の保存先だけにつながり、開いただけでは何も書かない', async ({ page }) => {
  const problems = await bootRemoteBoard(page, ROOM);
  expect(await page.evaluate(async () => Boolean(await window.WorkBoardWorkflowV152.ensureV152Remote()))).toBe(true);
  expect(await readDb(shared)).toBeNull();
  expect(problems).toEqual([]);
});

test('完了したタスクをアーカイブし、元へ戻せる', async ({ page }) => {
  await putDb(`${shared}/tasks/t1`, taskRecord('t1', { status: '完了', completedAt: Date.now() }));
  const problems = await bootRemoteBoard(page, ROOM), path = `${shared}/workflowV152/archives/t1`;
  await waitForTask(page, 't1');
  expect((await page.evaluate(() => window.WorkBoardWorkflowV152.archiveTask('t1', 'manual'))).ok).toBe(true);
  expect(await readDb(path)).toMatchObject({ archivedBy: '福冨', reason: 'manual' });
  await page.waitForFunction(() => window.WorkBoardWorkflowV152.isArchived('t1'));
  expect((await page.evaluate(() => window.WorkBoardWorkflowV152.unarchiveTask('t1', window.WorkBoardWorkflowV152.archiveInfo('t1')))).ok).toBe(true);
  expect(await readDb(path)).toBeNull();
  expect(problems).toEqual([]);
});

test('重複したタスクを1つにまとめ、元のタスクはアーカイブへ移る', async ({ page }) => {
  await putDb(`${shared}/tasks`, {
    source: taskRecord('source', { title: '重複元', description: '重複元の説明', tags: ['source-tag'], pinned: true, comments: [{ id: 'c1', author: '森井', text: '重複元コメント', createdAt: 1 }], checklist: [{ id: 'k1', text: '重複元チェック', done: true }] }),
    target: taskRecord('target', { title: '統合先', description: '統合先の説明', tags: ['target-tag'], comments: [{ id: 'c2', author: '福冨', text: '統合先コメント', createdAt: 2 }], checklist: [{ id: 'k2', text: '統合先チェック', done: false }] })
  });
  const problems = await bootRemoteBoard(page, ROOM);
  await waitForTask(page, 'source'); await waitForTask(page, 'target');
  page.once('dialog', dialog => dialog.accept());
  expect(await page.evaluate(() => window.WorkBoardDuplicateV182.mergeDuplicate('source', 'target'))).toMatchObject({ ok: true });
  const source = await task('source'), target = await task('target');
  expect(source).toMatchObject({ status: '完了', pinned: false, duplicateOf: 'target', revision: 2 });
  expect(source.completedMemo).toContain('統合先');
  expect(target.revision).toBe(2);
  expect(target.description).toContain('統合先の説明'); expect(target.description).toContain('重複元の説明');
  expect(target.tags).toEqual(expect.arrayContaining(['target-tag', 'source-tag']));
  expect(target.comments.map(item => item.id).sort()).toEqual(['c1', 'c2']);
  expect(target.checklist.map(item => item.text)).toEqual(expect.arrayContaining(['統合先チェック', '重複元チェック']));
  expect(await readDb(`${shared}/workflowV152/duplicates/source`)).toMatchObject({ targetId: 'target' });
  expect(await readDb(`${shared}/workflowV152/archives/source`)).toMatchObject({ reason: 'duplicate' });
  expect(problems).toEqual([]);
});

test('お知らせは本人の受信箱に入り、既読が保存される。同じ番号の同時書き込みは1件になる', async ({ browser }) => {
  const contexts = [await browser.newContext(), await browser.newContext()], pages = await Promise.all(contexts.map(context => context.newPage()));
  const problems = [await bootRemoteBoard(pages[0], ROOM), await bootRemoteBoard(pages[1], ROOM)];
  const results = await Promise.all(pages.map((page, index) => page.evaluate(body => window.WorkBoardWorkflowV152.writeInboxEvent('福冨', 'shared-event',
    { taskId: 't1', type: 'mention', title: '@メンションされました', body, actor: '森井', createdAt: 1001 }), `client-${index}`)));
  expect(results.every(result => result.ok)).toBe(true);
  expect(await inbox('shared-event')).toMatchObject({ readAt: 0, body: expect.stringMatching(/^client-[01]$/) });
  for (const page of pages) await page.waitForFunction(() => window.WorkBoardWorkflowV152.unreadCount() === 1);
  await pages[0].evaluate(() => window.WorkBoardWorkflowV152.markInboxRead('shared-event'));
  await expect.poll(async () => (await inbox('shared-event')).readAt).toBeGreaterThan(0);
  await pages[1].waitForFunction(() => window.WorkBoardWorkflowV152.unreadCount() === 0);
  expect(problems).toEqual([[], []]);
  for (const context of contexts) await context.close();
});

test('ほかの人が自分を担当にすると、お知らせが届く', async ({ page }) => {
  const record = taskRecord('t1', { assignee: '森井', createdBy: '森井', updatedBy: '森井' });
  await putDb(`${shared}/tasks/t1`, record);
  const problems = await bootRemoteBoard(page, ROOM);
  await waitForTask(page, 't1');
  await page.waitForTimeout(500);
  await putDb(`${shared}/tasks/t1`, { ...record, assignee: '福冨', updatedAt: Date.now(), revision: 2 });
  await expect.poll(() => inbox('assign_t1_2'), { timeout: 10_000 }).toMatchObject({ taskId: 't1', type: 'assign', title: '担当になりました', actor: '森井', readAt: 0 });
  await page.waitForFunction(() => window.WorkBoardWorkflowV152.unreadCount() === 1);
  expect(problems).toEqual([]);
});

test('まとめて変更・まとめて完了は一度に保存され、選んでいないタスクは変わらない', async ({ page }) => {
  await putDb(`${shared}/tasks`, { a: taskRecord('a', { revision: 3 }), b: taskRecord('b', { revision: 4 }),
    daily: taskRecord('daily', { revision: 2, dueDate: '2099-09-20', recurrence: 'daily', recurrenceRule: { interval: 1, anchorDate: '2099-09-20', occurrenceDate: '2099-09-20' } }), other: taskRecord('other', { revision: 7, customField: 'keep-me' }) });
  const problems = await bootRemoteBoard(page, ROOM), other = await task('other');
  for (const id of ['a', 'b', 'daily', 'other']) await waitForTask(page, id);
  const items = [{ id: 'a', revision: 3, patch: { priority: '高' } }, { id: 'b', revision: 4, patch: { priority: '高' } }];
  expect((await send(page, { type: 'task.plan', source: 'bulk', items: [items[0], { ...items[1], revision: 3 }] })).ok).toBe(false);
  expect(await task('a')).toMatchObject({ priority: '中', revision: 3 });
  expect((await send(page, { type: 'task.plan', source: 'bulk', items })).ok).toBe(true);
  expect(await task('a')).toMatchObject({ priority: '高', revision: 4, updatedBy: '福冨' });
  expect(await task('b')).toMatchObject({ priority: '高', revision: 5, updatedBy: '福冨' });
  expect((await send(page, { type: 'task.bulk.complete', items: [{ id: 'daily', revision: 2 }] })).ok).toBe(true);
  expect(await task('daily')).toMatchObject({ status: '完了', revision: 3, nextRecurringTaskId: 'rec-daily-2099-09-21' });
  expect(await task('rec-daily-2099-09-21')).toMatchObject({ status: '未着手', dueDate: '2099-09-21', recurringParentId: 'daily', revision: 1 });
  expect(await task('other')).toEqual(other);
  expect(problems).toEqual([]);
});

test('タスクの削除は予定との関連を外し、持ち主の変わったナレッジがあるときは削除しない', async ({ page }) => {
  const knowledge = (id, taskId, revision) => ({ id, taskId, title: '関連ナレッジ', content: '確認用', tags: [], createdAt: 1, createdBy: '福冨', updatedAt: 1, updatedBy: '福冨', revision });
  await putDb(shared, {
    tasks: { gone: taskRecord('gone', { knowledgeId: 'k1', revision: 2 }), kept: taskRecord('kept', { knowledgeId: 'k2', revision: 2 }), owner: taskRecord('owner', { knowledgeId: 'k2', revision: 9 }) },
    schedules: { s1: { id: 's1', title: '関連予定', startAt: `${day(1)}T01:00:00.000Z`, endAt: `${day(1)}T02:00:00.000Z`, assignee: '福冨', category: 'その他', relatedTaskId: 'gone', createdAt: 1, updatedAt: 1, createdBy: '福冨', updatedBy: '福冨', revision: 4 } },
    knowledge: { k1: knowledge('k1', 'gone', 6), k2: knowledge('k2', 'owner', 9) }
  });
  const problems = await bootRemoteBoard(page, ROOM);
  page.on('dialog', dialog => dialog.accept());
  for (const id of ['gone', 'kept', 'owner']) await waitForTask(page, id);
  expect((await send(page, { type: 'task.delete', id: 'gone', revision: 2 })).ok).toBe(true);
  expect(await task('gone')).toBeNull();
  expect(await readDb(`${shared}/schedules/s1`)).toMatchObject({ relatedTaskId: '', revision: 5, updatedBy: '福冨' });
  expect(await readDb(`${shared}/knowledge/k1`)).toBeNull();
  expect((await send(page, { type: 'task.delete', id: 'kept', revision: 2 })).ok).toBe(false);
  expect(await task('kept')).toMatchObject({ knowledgeId: 'k2', revision: 2 });
  expect(await readDb(`${shared}/knowledge/k2`)).toMatchObject({ taskId: 'owner', revision: 9 });
  expect(problems).toEqual([]);
});

test('自分が作ってすぐ完了・取り消ししたタスクも、1回で削除できる', async ({ page }) => {
  // 保存先は空の並び（tags など）を残さない。手元の控えとの違いを、ほかの人の変更と取り違えて断っていた。
  const problems = await bootRemoteBoard(page, ROOM);
  const made = await send(page, { type: 'task.create', revision: 0, title: '作ってすぐ消す' });
  expect(made.ok).toBe(true);
  expect((await send(page, { type: 'task.complete', id: made.id })).ok).toBe(true);
  expect((await send(page, { type: 'task.plan', source: 'undo', items: [{ id: made.id, revision: 2, patch: { status: '未着手' } }] })).ok).toBe(true);
  const saved = await task(made.id);
  expect(saved.tags).toBeUndefined();
  page.on('dialog', dialog => dialog.accept());
  expect(await send(page, { type: 'task.delete', id: made.id, revision: saved.revision })).toMatchObject({ ok: true });
  expect(await task(made.id)).toBeNull();
  expect(problems).toEqual([]);
});

test('開始日は、期限より後や古い版では保存せず、正しいものだけを保存する', async ({ page }) => {
  await putDb(`${shared}/tasks/t1`, taskRecord('t1', { dueDate: day(9) }));
  const problems = await bootRemoteBoard(page, ROOM), path = `${shared}/taskStarts/t1`;
  await waitForTask(page, 't1');
  expect((await send(page, { id: 't1', date: day(10), revision: 0 }, 'start')).ok).toBe(false);
  expect((await send(page, { id: 't1', date: day(5), revision: 0 }, 'start')).ok).toBe(true);
  expect(await readDb(path)).toMatchObject({ date: day(5), revision: 1, updatedBy: '福冨' });
  expect((await send(page, { id: 't1', date: day(6), revision: 0 }, 'start')).ok).toBe(false);
  expect(await readDb(path)).toMatchObject({ date: day(5), revision: 1 });
  expect(problems).toEqual([]);
});

test('タスクが無くなった開始日だけを片付け、タスクがある開始日は残す', async ({ page }) => {
  const start = { date: '2099-12-30', revision: 9, updatedAt: Date.now(), updatedBy: '別端末' };
  await putDb(`${shared}/tasks/t1`, taskRecord('t1'));
  await putDb(`${shared}/taskStarts/t1`, start);
  const problems = await bootRemoteBoard(page, ROOM);
  await waitForTask(page, 't1');
  await putDb(`${shared}/taskStarts/orphan`, start);
  await expect.poll(() => readDb(`${shared}/taskStarts/orphan`), { timeout: 20_000 }).toBeNull();
  expect(await readDb(`${shared}/taskStarts/t1`)).toMatchObject({ date: start.date, revision: 9 });
  expect(problems).toEqual([]);
});

test('複数日の予定を、一度にまとめて登録する', async ({ page }) => {
  const problems = await bootRemoteBoard(page, ROOM), dates = [day(2), day(5), day(9)];
  const values = { title: '合成の定例会', startAt: `${dates[0]}T10:00`, endAt: `${dates[0]}T11:15`, assignee: '福冨', category: 'その他', location: '会議室', memo: '資料を用意', relatedTaskId: '' };
  const result = await send(page, { type: 'schedule.batch', revision: 0, values, copyConfig: { method: 'dates', selectedDates: dates.join('\n') } });
  expect(result).toMatchObject({ ok: true, count: 3 });
  const saved = Object.values(await readDb(`${shared}/schedules`)).sort((a, b) => a.startAt.localeCompare(b.startAt));
  expect(saved.map(item => item.id).sort()).toEqual([...result.ids].sort());
  expect(new Set(saved.map(item => item.startAt)).size).toBe(3);
  for (const item of saved) {
    expect(item).toMatchObject({ title: '合成の定例会', location: '会議室', memo: '資料を用意', assignee: '福冨', revision: 1 });
    expect(new Date(item.endAt) - new Date(item.startAt)).toBe(75 * 60 * 1000);
  }
  expect(problems).toEqual([]);
});

test('ナレッジの作成と解除、分類の名前の変更が、開いた直後でも保存される', async ({ page }) => {
  await putDb(`${shared}/tasks`, { a: taskRecord('a', { category: 'PC', completedMemo: '入れ替えた' }), other: taskRecord('other', { category: 'その他' }) });
  await putDb(`${shared}/meta`, { users: ['福冨'], categories: ['PC', 'その他'], _revisions: { users: 1, categories: 4, categoriesUpdatedAt: 4 } });
  const problems = await bootRemoteBoard(page, ROOM);
  page.on('dialog', dialog => dialog.accept());
  await waitForTask(page, 'a');
  expect(await send(page, { type: 'management.write', group: 'categories', action: 'rename', name: 'PC', next: '端末', base: JSON.stringify(['PC', 'その他']) })).toMatchObject({ ok: true });
  expect(await task('a')).toMatchObject({ category: '端末', revision: 2 });
  expect(await task('other')).toMatchObject({ category: 'その他', revision: 1 });
  expect((await readDb(`${shared}/meta`)).categories).toEqual(['端末', 'その他']);
  await waitForTask(page, 'a', 2);
  expect(await send(page, { type: 'knowledge.save', taskId: 'a', taskRevision: 2, values: { title: '端末の入れ替え', summary: '', symptom: '', action: '入れ替えた', checkpoint: '' } })).toMatchObject({ ok: true });
  const { knowledgeId } = await task('a');
  expect(await readDb(`${shared}/knowledge/${knowledgeId}`)).toMatchObject({ taskId: 'a', title: '端末の入れ替え', revision: 1 });
  await waitForTask(page, 'a', 3);
  await page.waitForFunction(id => window.WorkBoardPaletteBridge.readSnapshot().knowledge.some(item => item.id === id), knowledgeId);
  expect(await send(page, { type: 'knowledge.delete', id: knowledgeId, revision: 1 })).toMatchObject({ ok: true });
  expect(await readDb(`${shared}/knowledge/${knowledgeId}`)).toBeNull();
  expect((await task('a')).knowledgeId || '').toBe('');
  expect(problems).toEqual([]);
});

test('業務メモの追加・編集・削除が版を進めて保存され、古い版からの編集は断る', async ({ page }) => {
  const problems = await bootRemoteBoard(page, ROOM);
  page.on('dialog', dialog => dialog.accept());
  const values = { title: '合成の手順', body: '手順の本文', category: '手順', tags: '院内, 手順', pinned: true };
  expect((await send(page, { type: 'memo.create', ...values }, 'memo')).ok).toBe(true);
  const [[id, created]] = Object.entries(await readDb(`${shared}/businessMemos`));
  expect(created).toMatchObject({ id, title: '合成の手順', body: '手順の本文', category: '手順', tags: ['院内', '手順'], pinned: true, revision: 1, createdBy: '福冨' });
  const reached = revision => page.waitForFunction(({ id, revision }) => window.WorkBoardPaletteMemoBridgeV369.readSnapshot().find(memo => memo.id === id)?.revision === revision, { id, revision });
  await reached(1);
  expect((await send(page, { type: 'memo.update', id, revision: 1, ...values, title: '編集後の手順' }, 'memo')).ok).toBe(true);
  expect(await readDb(`${shared}/businessMemos/${id}`)).toMatchObject({ title: '編集後の手順', revision: 2, updatedBy: '福冨' });
  await reached(2);
  expect((await send(page, { type: 'memo.update', id, revision: 1, ...values }, 'memo')).ok).toBe(false);
  expect((await send(page, { type: 'memo.delete', id, revision: 2 }, 'memo')).ok).toBe(true);
  expect(await readDb(`${shared}/businessMemos/${id}`)).toBeNull();
  expect(problems).toEqual([]);
});

test('2人が同時に担当者を追加しても両方残り、同じ名前は1人になる', async ({ browser }) => {
  await putDb(`${shared}/meta`, { users: ['福冨', '森井'], userColors: { 福冨: '#3c92df', 森井: '#4ebd69' }, _revisions: { users: 20, userColors: 20, usersUpdatedAt: 20 } });
  const contexts = [await browser.newContext(), await browser.newContext()], pages = await Promise.all(contexts.map(context => context.newPage()));
  const problems = [await bootRemoteBoard(pages[0], ROOM), await bootRemoteBoard(pages[1], ROOM, '森井')];
  const add = names => Promise.all(pages.map((page, index) => page.evaluate(name => window.WorkBoardUserRegistration.add(name, '#336699'), names[index])));
  expect((await add(['合成A', '合成B'])).every(result => result.ok)).toBe(true);
  expect((await add(['合成C', '合成C'])).filter(result => result.ok)).toHaveLength(1);
  const meta = await readDb(`${shared}/meta`);
  expect([...meta.users].sort()).toEqual(['合成A', '合成B', '合成C', '森井', '福冨'].sort());
  expect(meta.userColors).toMatchObject({ 合成A: '#336699', 合成B: '#336699', 合成C: '#336699', 福冨: '#3c92df' });
  expect(meta._revisions).toMatchObject({ users: 23, userColors: 23, usersUpdatedAt: 23 });
  expect(problems).toEqual([[], []]);
  for (const context of contexts) await context.close();
});
