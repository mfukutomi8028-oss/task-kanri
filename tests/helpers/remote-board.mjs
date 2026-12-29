// Firebase Emulator につないだボードを開き、画面と同じ窓口（ブリッジ）へ操作を送る。
import { expect } from '@playwright/test';
import { openBoard } from './board-login.mjs';

const PROJECT = 'demo-task-kanri', HOST = '127.0.0.1', PORT = 9000;
const PRODUCTION = /https:\/\/[^/]*(?:firebaseio\.com|firebasedatabase\.app)\//i;

export function taskRecord(id, overrides = {}) {
  const now = Date.now();
  return {
    id, title: `合成タスク ${id}`, description: '', requester: '', assignee: '福冨', status: '対応中', priority: '中', category: 'その他',
    tags: [], dueDate: '', dueTime: '', pinned: false, checklist: [], comments: [], history: [], recurrence: 'none', recurrenceRule: {},
    createdAt: now - 10_000, createdBy: '福冨', updatedAt: now - 5_000, updatedBy: '福冨', completedAt: 0, completedMemo: '', revision: 1,
    ...overrides
  };
}

export async function waitForBoard(page) {
  await page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true
    && document.documentElement.dataset.modernOriginReady === 'true'
    && window.WorkBoardPaletteBridge?.isOnline() === true
    && window.WorkBoardWorkflowV152?.v152State === 'ready', undefined, { timeout: 30_000 });
}

// 戻り値の problems は、画面のエラーと、本番データベースへの通信。どちらも空でなければならない。
export async function bootRemoteBoard(page, room, user = '福冨') {
  const problems = [];
  page.on('pageerror', error => problems.push(`error: ${error.message}`));
  page.on('request', request => { if (PRODUCTION.test(request.url())) problems.push(`production: ${request.url()}`); });
  await page.addInitScript(({ project, room, host, port, user }) => {
    localStorage.setItem('systemTaskUser', user);
    localStorage.setItem('systemTaskRoomId', room);
    const config = Object.freeze({ apiKey: 'demo-api-key', authDomain: `${project}.firebaseapp.com`,
      databaseURL: `http://${host}:${port}/?ns=${project}`, projectId: project, appId: '1:000000000000:web:firebase-emulator-only' });
    window.WORK_BOARD_TEST = Object.freeze({ emulator: true, host, port });
    Object.defineProperty(window, 'firebaseConfig', { configurable: true, get: () => config, set() {} });
  }, { project: PROJECT, room, host: HOST, port: PORT, user });
  await page.route(PRODUCTION, route => route.abort('blockedbyclient'));
  await openBoard(page, room);
  await waitForBoard(page);
  expect(problems).toEqual([]);
  return problems;
}

export const waitForTask = (page, id, revision = 1) => page.waitForFunction(({ id, revision }) =>
  Number(window.WorkBoardPaletteBridge.readSnapshot().tasks.find(task => task.id === id)?.revision || 0) >= revision
    && window.WorkBoardWorkflowV152.taskMap().has(id), { id, revision }, { timeout: 30_000 });

// target: 'board' はタスク・ToDoなど、'memo' は業務メモ、'comment' はリアクション、'start' は開始日。
export const send = (page, command, target = 'board') => page.evaluate(async ({ command, target }) => {
  const { roomId, currentUser } = window.WorkBoardPaletteBridge.readSnapshot(), value = { ownerRoom: roomId, ownerUser: currentUser, ...command };
  if (target === 'memo') return window.WorkBoardPaletteMemoBridgeV369.dispatch(value);
  if (target === 'comment') return window.WorkBoardOriginCommentBridge.dispatch(value);
  if (target === 'start') return window.WorkBoardOriginStartBridge.save(value);
  return window.WorkBoardPaletteBridge.dispatch(value);
}, { command, target });

export const react = (page, taskId, commentId, expectedPressed = false, emoji = '👍') =>
  send(page, { type: 'comment.reaction', id: taskId, commentId, emoji, expectedPressed }, 'comment');

export const reply = (page, taskId, revision, replyTo, text, commentType = '作業メモ') =>
  send(page, { type: 'task.comment', id: taskId, revision, replyTo, text, commentType });
