import { test, expect } from '@playwright/test';
import { openBoard, personalPath, sharedPath, resetBoard, readDb, putDb } from './helpers/board-login.mjs';

const PROJECT = 'demo-task-kanri';
const ROOM = 'test-firebase-emulator-reaction-reconnect-v254';
const HOST = '127.0.0.1';
const PORT = 9000;
const PROD_DATABASE_RE = /https:\/\/[^/]*(?:firebaseio\.com|firebasedatabase\.app)\//i;

test.skip(process.env.WORK_BOARD_FIREBASE_E2E !== '1', 'requires the isolated RTDB emulator');
test.describe.configure({ mode: 'serial' });

function seededMeta() {
  return {
    users: ['福冨', '森井'],
    userColors: { '福冨': '#3c92df', '森井': '#4ebd69' },
    usersUpdatedAt: Date.now() - 10_000,
    _revisions: { users: 20, userColors: 20, usersUpdatedAt: 20 }
  };
}

function taskRecord(id, overrides = {}) {
  const now = Date.now();
  return {
    id,
    title: 'Ver.254 reconnect task',
    description: '', requester: '', assignee: '福冨', status: '対応中', priority: '中', category: 'その他',
    tags: [], dueDate: '', dueTime: '', pinned: false, checklist: [], comments: [], history: [],
    recurrence: 'none', recurrenceRule: {}, createdAt: now - 10_000, createdBy: '森井',
    updatedAt: now, updatedBy: '森井', completedAt: 0, completedMemo: '', revision: 10,
    ...overrides
  };
}

async function installBoundary(page, user, initialTasks = []) {
  const productionRequests = [];
  await page.addInitScript(({ project, room, host, port, userName, tasks }) => {
    localStorage.clear();
    localStorage.setItem('workBoardFallbackDisplay', 'classic'); // この試験は予備の画面から始める
    localStorage.setItem('systemTaskUser', userName);
    localStorage.setItem('systemTaskRoomId', room);
    localStorage.setItem(`system-task-tasks:${room}`, JSON.stringify(tasks));
    const config = Object.freeze({
      apiKey: 'demo-api-key', authDomain: `${project}.firebaseapp.com`,
      databaseURL: `http://${host}:${port}/?ns=${project}`, projectId: project,
      appId: '1:000000000000:web:firebase-emulator-only'
    });
    window.WORK_BOARD_TEST = Object.freeze({ emulator: true, host, port });
    Object.defineProperty(window, 'firebaseConfig', { configurable: true, get() { return config; }, set() {} });
  }, { project: PROJECT, room: ROOM, host: HOST, port: PORT, userName: user, tasks: initialTasks });
  await page.route(PROD_DATABASE_RE, route => {
    productionRequests.push(route.request().url());
    return route.abort('blockedbyclient');
  });
  return productionRequests;
}

async function bootBoard(page, initialTasks = []) {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const productionRequests = await installBoundary(page, '福冨', initialTasks);
  await openBoard(page, ROOM);
  await page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true, undefined, { timeout: 30_000 });
  await page.waitForFunction(() => document.getElementById('connectionPill')?.textContent?.includes('共同編集ON'), undefined, { timeout: 30_000 });
  await page.waitForFunction(() => window.WorkBoardWorkflowV152?.v152State === 'ready', undefined, { timeout: 15_000 });
  expect(errors).toEqual([]);
  expect(productionRequests).toEqual([]);
  return { errors, productionRequests };
}

async function clickCurrent(page, selector) {
  const clicked = await page.evaluate(sel => {
    const node = document.querySelector(sel);
    if (!(node instanceof HTMLElement)) return false;
    node.click();
    return true;
  }, selector);
  expect(clicked, `expected clickable element: ${selector}`).toBeTruthy();
}

async function openTaskComments(page, taskId, commentId) {
  await clickCurrent(page, '.nav-item[data-layout="tasks"]');
  await page.waitForFunction(id => Boolean(document.querySelector(`[data-task-id="${CSS.escape(id)}"]`)), taskId, { timeout: 15_000 });
  await clickCurrent(page, `[data-task-id="${taskId}"]`);
  await expect(page.locator('.task-detail-tab-v149[data-tab="comments"]')).toBeVisible({ timeout: 15_000 });
  await clickCurrent(page, '.task-detail-tab-v149[data-tab="comments"]');
  await expect(page.locator(`[data-comment-reaction-picker="${commentId}"]`)).toBeVisible({ timeout: 15_000 });
  await clickCurrent(page, `[data-comment-reaction-picker="${commentId}"]`);
  await expect(page.locator(`[data-comment-reaction-id="${commentId}"][data-comment-reaction-emoji="👍"]`)).toBeVisible();
}

async function reactionUsers(taskId, commentId) {
  const task = await readDb(`${sharedPath(ROOM)}/tasks/${taskId}`);
  const comment = (task?.comments || []).find(item => String(item?.id || '') === commentId);
  const value = comment?.reactions?.['👍'];
  return Array.isArray(value) ? value : value && typeof value === 'object' ? Object.values(value) : [];
}

async function reactionNotificationCount(taskId, recipient = '森井') {
  const inbox = await readDb(`${personalPath(ROOM, recipient)}/inbox`);
  return Object.values(inbox || {}).filter(event => event?.type === 'reaction' && event?.taskId === taskId).length;
}

async function cachedTask(page, taskId) {
  return page.evaluate(({ room, id }) => {
    const tasks = JSON.parse(localStorage.getItem(`system-task-tasks:${room}`) || '[]');
    return tasks.find(item => String(item?.id || '') === id) || null;
  }, { room: ROOM, id: taskId });
}

test.beforeEach(async () => {
  await resetBoard(ROOM);
});

test('reconnect stale add intent converges to remote winner without duplicate revision or notification', async ({ page }) => {
  const taskId = 'task-v254-reconnect-add';
  const commentId = 'comment-v254-reconnect-add';
  const base = taskRecord(taskId, {
    comments: [{ id: commentId, author: '森井', text: 'reconnect winner', createdAt: Date.now() - 1000 }],
    revision: 10
  });
  await putDb(`${sharedPath(ROOM)}/meta`, seededMeta());
  await putDb(`${sharedPath(ROOM)}/tasks/${taskId}`, base);
  const safety = await bootBoard(page, [base]);
  await openTaskComments(page, taskId, commentId);

  const choice = page.locator(`[data-comment-reaction-id="${commentId}"][data-comment-reaction-emoji="👍"]`);
  await expect(choice).toHaveAttribute('data-comment-reaction-expected-pressed', 'false');

  await page.evaluate(() => {
    const pill = document.getElementById('connectionPill');
    if (pill) pill.textContent = '共同データ読込エラー（保存不可）';
  });
  await clickCurrent(page, `[data-comment-reaction-id="${commentId}"][data-comment-reaction-emoji="👍"]`);
  await expect(page.locator('#toast')).toContainText('共同データを保存できる状態ではありません');
  let stored = await readDb(`${sharedPath(ROOM)}/tasks/${taskId}`);
  expect(stored.revision).toBe(10);
  expect(await reactionUsers(taskId, commentId)).toEqual([]);

  const remoteWinner = taskRecord(taskId, {
    ...base,
    comments: [{ ...base.comments[0], reactions: { '👍': ['福冨'] } }],
    revision: 11
  });
  await putDb(`${sharedPath(ROOM)}/tasks/${taskId}`, remoteWinner);
  await expect.poll(() => reactionUsers(taskId, commentId), { timeout: 10_000 }).toEqual(['福冨']);
  // The normal inbox observer may legitimately create one event for the remote winner.
  // Freeze that count before the stale reconnect click; the conflict retry must not add another.
  await expect.poll(() => reactionNotificationCount(taskId), { timeout: 10_000 }).toBeGreaterThanOrEqual(1);
  const notificationBaseline = await reactionNotificationCount(taskId);

  // 他端末の変更でコメント欄が作り直される間、リアクションのボタンは一瞬消える。
  // 変更後の表示が出るのを待ってから操作する。
  await expect(page.locator(`.comment-reaction-chip-v165[data-comment-reaction-id="${commentId}"][data-comment-reaction-emoji="👍"]`))
    .toHaveAttribute('aria-pressed', 'true');

  // The realtime winner refresh may close the reaction picker while rebuilding
  // the comment row. Reopen it before injecting the stale click; otherwise this
  // test silently skips the click and observes the *previous* offline toast.
  const staleChoice = page.locator(`.comment-reaction-choice-v165[data-comment-reaction-id="${commentId}"][data-comment-reaction-emoji="👍"]`);
  if (!(await staleChoice.isVisible())) {
    await clickCurrent(page, `[data-comment-reaction-picker="${commentId}"]`);
  }
  await expect(staleChoice).toBeVisible();
  const staleClickPerformed = await page.evaluate(({ id }) => {
    const pill = document.getElementById('connectionPill');
    if (pill) pill.textContent = '共同編集ON';
    const node = document.querySelector(`.comment-reaction-choice-v165[data-comment-reaction-id="${CSS.escape(id)}"][data-comment-reaction-emoji="👍"]`);
    if (!(node instanceof HTMLButtonElement) || node.disabled) return false;
    node.dataset.commentReactionExpectedPressed = 'false';
    node.setAttribute('aria-pressed', 'false');
    node.click();
    return true;
  }, { id: commentId });
  expect(staleClickPerformed, 'the stale click must actually execute').toBe(true);

  await expect(page.locator('#toast')).toContainText('別の端末でリアクションが更新されています');
  await expect.poll(() => reactionUsers(taskId, commentId), { timeout: 10_000 }).toEqual(['福冨']);
  stored = await readDb(`${sharedPath(ROOM)}/tasks/${taskId}`);
  expect(stored.revision).toBe(11);
  await page.waitForTimeout(250);
  expect(await reactionNotificationCount(taskId)).toBe(notificationBaseline);
  await expect.poll(async () => Number((await cachedTask(page, taskId))?.revision || 0), { timeout: 10_000 }).toBe(11);
  const cached = await cachedTask(page, taskId);
  const cachedComment = cached.comments.find(item => item.id === commentId);
  expect(cachedComment.reactions['👍']).toEqual(['福冨']);
  expect(safety.errors).toEqual([]);
  expect(safety.productionRequests).toEqual([]);
});