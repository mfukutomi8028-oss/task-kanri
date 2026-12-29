import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../comment-reactions-v191.js', import.meta.url), 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));

// 実物のリアクション保存を、合成データと差し替えた通信で動かす。
function boot({ online = true, transaction } = {}) {
  const store = new Map([['systemTaskUser', '利用者A']]);
  const notices = [], inbox = [], writes = [];
  const task = { id: 't1', revision: 4, comments: [{ id: 'c1', author: '利用者B', text: '確認お願いします' }] };
  const server = { value: structuredClone(task) };
  const defaultTransaction = async (_target, update, options) => {
    assert.equal(options.applyLocally, false);
    const next = update(structuredClone(server.value));
    if (next === undefined) return { committed: false, snapshot: { val: () => server.value } };
    server.value = next;
    writes.push(next);
    return { committed: true, snapshot: { val: () => next } };
  };
  const window = {
    firebaseConfig: {},
    WorkBoardSession: { ready: Promise.resolve({
      account: { uid: 'u' }, db: {},
      sdk: { database: { ref: (_db, path) => path, runTransaction: transaction || defaultTransaction } }
    }) },
    WorkBoardPaletteBridge: {
      isOnline: () => online,
      notify: (text, error) => notices.push({ text, error }),
      readCommentTask: () => task
    },
    WorkBoardWorkflowV152: { writeInboxEvent: async (recipient, id, event) => { inbox.push({ recipient, id, event }); return { ok: true }; } }
  };
  vm.runInNewContext(source, {
    window, URLSearchParams, location: { search: '?room=test' }, console: { warn() {} },
    localStorage: { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value) }
  });
  const press = (expectedPressed = false, extra = {}) => window.WorkBoardOriginCommentBridge.dispatch({
    type: 'comment.reaction', id: 't1', commentId: 'c1', emoji: '👍', expectedPressed,
    ownerRoom: 'test', ownerUser: '利用者A', ...extra
  });
  return { press, notices, inbox, writes, server, store };
}

test('リアクションは保存できたときだけ反映し、相手へ1回だけ知らせる', async () => {
  const app = boot();
  assert.deepEqual(plain(await app.press()), { ok: true });
  assert.deepEqual(plain(app.server.value.comments[0].reactions), { '👍': ['利用者A'] });
  assert.equal(app.server.value.revision, 5);
  assert.equal(app.inbox.length, 1);
  assert.equal(app.inbox[0].recipient, '利用者B');
  assert.equal(app.inbox[0].id, 'reaction_t1_c1_👍_利用者A_5');
  assert.equal(JSON.parse(app.store.get('system-task-tasks:test'))[0].revision, 5);
});

test('取り消したときは知らせない', async () => {
  const app = boot();
  await app.press();
  app.inbox.length = 0;
  assert.deepEqual(plain(await app.press(true)), { ok: true });
  assert.deepEqual(plain(app.server.value.comments[0].reactions), {});
  assert.equal(app.inbox.length, 0);
});

test('つながっていないときは何も書かず、理由を伝える', async () => {
  const app = boot({ online: false });
  assert.equal((await app.press()).ok, false);
  assert.equal(app.writes.length, 0);
  assert.match(app.notices[0].text, /リアクションは変更していません/);
  assert.equal(app.store.has('system-task-tasks:test'), false);
});

test('別の端末で先に変わっていたら上書きせず、最新の状態を取り込む', async () => {
  const app = boot();
  app.server.value.comments[0].reactions = { '👍': ['利用者A'] };
  assert.equal((await app.press(false)).ok, false);
  assert.equal(app.writes.length, 0);
  assert.equal(app.inbox.length, 0);
  assert.match(app.notices[0].text, /別の端末で/);
  assert.equal(JSON.parse(app.store.get('system-task-tasks:test'))[0].id, 't1');
});

test('保存に失敗しても画面の控えを変えず、もう一度押せる', async () => {
  let fail = true, calls = 0;
  const app = boot({ transaction: async (_target, update) => {
    calls += 1;
    if (fail) throw new Error('network');
    const next = update({ id: 't1', revision: 4, comments: [{ id: 'c1', author: '利用者B', text: '' }] });
    return { committed: true, snapshot: { val: () => next } };
  } });
  assert.equal((await app.press()).ok, false);
  assert.equal(app.store.has('system-task-tasks:test'), false);
  fail = false;
  assert.equal((await app.press()).ok, true);
  assert.equal(calls, 2);
});

test('同じ操作の二重押しは1回だけ保存し、別の利用者・ボード宛ての操作は受け付けない', async () => {
  const app = boot();
  await Promise.all([app.press(), app.press()]);
  assert.equal(app.writes.length, 1);
  assert.equal((await app.press(true, { ownerUser: '利用者B' })).error, 'owner-mismatch');
  assert.equal((await app.press(true, { ownerRoom: 'other' })).error, 'owner-mismatch');
  assert.equal(app.writes.length, 1);
});
