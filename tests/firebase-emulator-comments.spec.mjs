// コメント・返信・リアクションと、そのお知らせを、本番と同じ保存規則で確認する。
import { test, expect } from '@playwright/test';
import { personalPath, putDb, readDb, resetBoard, sharedPath } from './helpers/board-login.mjs';
import { bootRemoteBoard, react, reply, taskRecord, waitForBoard, waitForTask } from './helpers/remote-board.mjs';

const ROOM = 'test-firebase-emulator-comments', TASK = 'task-comments', PARENT = 'parent-comment';
const taskPath = `${sharedPath(ROOM)}/tasks/${TASK}`;

test.skip(process.env.WORK_BOARD_FIREBASE_E2E !== '1', 'requires the isolated RTDB emulator');
test.describe.configure({ mode: 'serial' });

const parent = (overrides = {}) => ({ id: PARENT, author: '森井', type: '作業メモ', text: '親コメントです', createdAt: Date.now() - 2000, ...overrides });
const seeded = (overrides = {}) => taskRecord(TASK, { assignee: '佐藤', createdBy: '森井', updatedBy: '森井', comments: [parent()], revision: 10, ...overrides });
const storedTask = () => readDb(taskPath);
const inbox = async (name = '森井') => await readDb(`${personalPath(ROOM, name)}/inbox`) || {};
const inboxKeys = async (prefix, name) => Object.keys(await inbox(name)).filter(key => key.startsWith(prefix)).sort();
const thumbs = async () => (await storedTask())?.comments?.[0]?.reactions?.['👍'] || [];

async function open(page, user, record) {
  if (record) await putDb(taskPath, record);
  const problems = await bootRemoteBoard(page, ROOM, user);
  await waitForTask(page, TASK, record?.revision || 1);
  await page.waitForTimeout(500); // お知らせの監視が、最初の内容を「変更前」として覚えるのを待つ。
  return problems;
}

test.beforeEach(async () => {
  await resetBoard(ROOM);
  await putDb(`${sharedPath(ROOM)}/meta`, { users: ['福冨', '森井', '佐藤'], userColors: { 福冨: '#3c92df', 森井: '#4ebd69', 佐藤: '#8b6ccf' }, _revisions: { users: 1, userColors: 1 } });
});

test('画面からの返信は、履歴と版を1つずつ進め、返信した相手だけに知らせる', async ({ page }) => {
  const record = seeded({ comments: [parent({ reactions: { '✅': ['佐藤'] } })] }), problems = await open(page, '福冨', record);
  const root = page.locator('#modernOriginRoot');
  await root.locator('#desktopNav [data-route="tasks"]').click();
  await root.locator('.item-name', { hasText: record.title }).click();
  await root.locator('[data-action="comment-reply"]').click();
  await root.locator('#originCommentText').fill('返信内容です');
  await root.locator('#originCommentText').press('Control+Enter');

  await expect.poll(async () => (await storedTask()).comments.length, { timeout: 20_000 }).toBe(2);
  const saved = await storedTask(), answer = saved.comments[1];
  expect(answer).toMatchObject({ author: '福冨', text: '返信内容です', replyTo: PARENT });
  // 返信だけなら、ボード全体の更新としては扱わない。
  expect(saved).toMatchObject({ revision: 11, updatedAt: record.updatedAt, updatedBy: '森井' });
  expect(saved.comments[0].reactions).toEqual({ '✅': ['佐藤'] });
  expect(saved.history).toHaveLength(1);
  await expect(root.locator(`[data-comment-id="${answer.id}"]`)).toContainText('返信内容です');

  await expect.poll(() => inboxKeys(''), { timeout: 15_000 }).toEqual([`reply_${TASK}_${answer.id}_森井`]);
  expect((await inbox())[`reply_${TASK}_${answer.id}_森井`]).toMatchObject({ taskId: TASK, title: 'コメントに返信がありました', actor: '福冨', readAt: 0 });
  expect(await inboxKeys('', '佐藤')).toEqual([]);
  expect(problems).toEqual([]);
});

test('番号の飛んだコメント（オブジェクト形）でも、親コメントとリアクションを失わず返信できる', async ({ page }) => {
  await open(page, '福冨', seeded({ comments: { 2: parent({ reactions: { '👍': ['森井'] } }) } }));
  expect((await reply(page, TASK, 10, PARENT, '疎なコメントから返信')).ok).toBe(true);
  const comments = Object.values((await storedTask()).comments);
  expect(comments.find(comment => comment.id === PARENT).reactions).toEqual({ '👍': ['森井'] });
  expect(comments.find(comment => comment.replyTo === PARENT).text).toBe('疎なコメントから返信');
});

test('リアクションの追加と取り消しは、ほかの人の分を残し、版を1つずつ進める', async ({ page }) => {
  const problems = await open(page, '福冨', seeded({ comments: [parent({ reactions: { '👍': ['佐藤'] } })] }));
  expect((await react(page, TASK, PARENT, false)).ok).toBe(true);
  expect(await thumbs()).toEqual(['佐藤', '福冨']);
  expect((await storedTask()).revision).toBe(11);
  await expect.poll(() => inboxKeys('reaction_'), { timeout: 15_000 }).toEqual([`reaction_${TASK}_${PARENT}_👍_福冨_11`]);
  await waitForTask(page, TASK, 11);
  expect((await react(page, TASK, PARENT, true)).ok).toBe(true);
  expect(await thumbs()).toEqual(['佐藤']);
  expect((await storedTask()).revision).toBe(12);
  expect(await inboxKeys('reaction_')).toHaveLength(1);
  expect(problems).toEqual([]);
});

for (const [name, before, after, pressed] of [['追加', undefined, { '👍': ['福冨'] }, false], ['取り消し', { '👍': ['福冨'] }, undefined, true]])
  test(`通信が切れた間に別の端末で済んだ${name}は、二重に行わず、最新の状態へ合わせる`, async ({ page, context }) => {
    const base = seeded({ comments: [parent(before ? { reactions: before } : {})] }), problems = await open(page, '福冨', base);
    await context.setOffline(true);
    const pending = react(page, TASK, PARENT, pressed);
    await page.waitForTimeout(400);
    await putDb(taskPath, { ...base, revision: 11, comments: [parent(after ? { reactions: after } : {})] });
    await context.setOffline(false);
    await pending;
    await waitForTask(page, TASK, 11);
    await page.waitForTimeout(500);
    expect(await thumbs()).toEqual(after ? ['福冨'] : []);
    expect((await storedTask()).revision).toBe(11);
    expect((await inboxKeys('reaction_')).length).toBeLessThanOrEqual(after ? 1 : 0);
    expect(problems).toEqual([]);
  });

test('同じコメントへの同時の返信は、片方が保存され、もう片方も読み直せば保存できる', async ({ browser }) => {
  const contexts = [await browser.newContext(), await browser.newContext()], pages = await Promise.all(contexts.map(context => context.newPage()));
  const problems = [await open(pages[0], '福冨', seeded()), await open(pages[1], '佐藤')];
  const texts = ['福冨から同時返信', '佐藤から同時返信'];
  const results = await Promise.all(pages.map((page, index) => reply(page, TASK, 10, PARENT, texts[index])));
  expect(results.filter(result => result.ok)).toHaveLength(1);
  const late = results.findIndex(result => !result.ok);
  await waitForTask(pages[late], TASK, 11);
  expect((await reply(pages[late], TASK, 11, PARENT, texts[late])).ok).toBe(true);
  const saved = await storedTask();
  expect(saved.comments.slice(1).map(comment => comment.text).sort()).toEqual([...texts].sort());
  expect(saved).toMatchObject({ revision: 12 });
  expect(saved.history).toHaveLength(2);
  await expect.poll(async () => (await inboxKeys('reply_')).length, { timeout: 15_000 }).toBe(2);
  expect(problems).toEqual([[], []]);
  for (const context of contexts) await context.close();
});

test('お知らせは、見ている端末が何台あっても1通で、付け直したリアクションだけ新しく届く', async ({ browser }) => {
  const contexts = [await browser.newContext(), await browser.newContext()], pages = await Promise.all(contexts.map(context => context.newPage()));
  const record = seeded(), problems = [await open(pages[0], '福冨', record), await open(pages[1], '佐藤')];
  const step = (revision, reactions) => putDb(taskPath, { ...record, revision, comments: [parent(reactions ? { reactions } : {})] });
  const event = revision => `reaction_${TASK}_${PARENT}_👍_福冨_${revision}`;
  await step(11, { '👍': ['福冨'] });
  await expect.poll(() => inboxKeys('reaction_'), { timeout: 15_000 }).toEqual([event(11)]);
  await step(12);
  await pages[0].waitForTimeout(700);
  expect(await inboxKeys('reaction_')).toEqual([event(11)]);
  await step(13, { '👍': ['福冨'] });
  await expect.poll(() => inboxKeys('reaction_'), { timeout: 15_000 }).toEqual([event(11), event(13)]);

  // 読んだあとに同じお知らせがもう一度送られても、未読へ戻さず、内容も変えない。
  const read = { ...(await inbox())[event(13)], readAt: 5432100 };
  await putDb(`${personalPath(ROOM, '森井')}/inbox/${event(13)}`, read);
  const replay = await pages[1].evaluate(({ id, task }) => window.WorkBoardWorkflowV152.writeInboxEvent('森井', id, { taskId: task, type: 'reaction', title: '重複', body: '重複', actor: '佐藤', createdAt: Date.now() }), { id: event(13), task: TASK });
  expect(replay.ok).toBe(true);
  expect((await inbox())[event(13)]).toEqual(read);
  await pages[0].reload({ waitUntil: 'domcontentloaded' });
  await waitForBoard(pages[0]);
  await pages[0].waitForTimeout(700);
  expect(await inboxKeys('reaction_')).toEqual([event(11), event(13)]);
  expect(problems).toEqual([[], []]);
  for (const context of contexts) await context.close();
});

test('お知らせを送れなかったときは端末に控え、開き直したときに1回だけ届ける', async ({ page }) => {
  const problems = await open(page, '福冨', seeded());
  await page.evaluate(() => { window.WorkBoardWorkflowV152.writeInboxEvent = async () => ({ ok: false }); });
  expect((await reply(page, TASK, 10, PARENT, '届かなかった返信')).ok).toBe(true);
  const event = `reply_${TASK}_${(await storedTask()).comments[1].id}_森井`;
  const waiting = () => page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('work-board-inbox-pending-v254:')).map(key => JSON.parse(localStorage.getItem(key)).id));
  await expect.poll(waiting, { timeout: 10_000 }).toEqual([event]);
  expect(await inboxKeys('')).toEqual([]);
  for (let count = 0; count < 2; count += 1) {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitForBoard(page);
    await expect.poll(() => inboxKeys(''), { timeout: 20_000 }).toEqual([event]);
    await expect.poll(waiting, { timeout: 10_000 }).toEqual([]);
  }
  expect(problems).toEqual([]);
});
