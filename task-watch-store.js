// 「見守る」の保存。見守る人を roomsV2/{board}/watchers/{taskId}/{uid} に、その人の名前で置く。
// 加える・外すのは本人だけ（Rules で判定）。登録やコメントをしても、自動では加えない。
(function installTaskWatch(root) {
  'use strict';
  if (root.WorkBoardTaskWatch) return;

  const LIMIT = 30, LOCAL_KEY = 'work-board-watchers:';
  const listeners = new Set();
  let session = null, watchers = {}, state = 'loading';

  const clean = value => value && typeof value === 'object' ? value : {};
  const localUser = () => { try { return root.localStorage.getItem('systemTaskUser') || 'default'; } catch { return 'default'; } };
  const me = () => session?.uid || localUser();
  const emit = () => { for (const listener of listeners) listener(); };
  const localKey = () => LOCAL_KEY + (new URLSearchParams(root.location.search).get('room') || root.localStorage.getItem('systemTaskRoomId') || 'default');
  const path = taskId => `roomsV2/${session.roomId}/watchers/${taskId}/${session.uid}`;

  const names = taskId => [...new Set(Object.values(clean(watchers[taskId])).map(String))];
  const isWatching = taskId => Object.hasOwn(clean(watchers[taskId]), me());
  // お知らせを送る相手。ボードを使わなくなった人には送らない。
  const recipients = taskId => names(taskId).filter(name => !session?.account || session.uidFor(name));

  async function set(taskId, watching) {
    if (state !== 'ready') return { ok: false, error: 'not-ready' };
    if (watching === isWatching(taskId)) return { ok: true };
    if (watching && names(taskId).length >= LIMIT) return { ok: false, error: 'limit' };
    if (!session.account) {
      const next = { ...clean(watchers[taskId]) };
      if (watching) next[me()] = localUser(); else delete next[me()];
      watchers = { ...watchers, [taskId]: next };
      try { root.localStorage.setItem(localKey(), JSON.stringify(watchers)); } catch { return { ok: false, error: 'storage' }; }
      emit();
      return { ok: true };
    }
    const { ref, set: write, remove } = session.sdk.database, target = ref(session.db, path(taskId));
    try { await (watching ? write(target, session.user) : remove(target)); return { ok: true }; }
    catch (error) { console.warn('見守りを保存できませんでした', error); return { ok: false, error: 'network' }; }
  }

  void root.WorkBoardSession?.ready.then(ready => {
    session = ready;
    if (!session.account) {
      try { watchers = clean(JSON.parse(root.localStorage.getItem(localKey()) || '{}')); } catch { watchers = {}; }
      state = 'ready';
      return emit();
    }
    const { ref, onValue } = session.sdk.database;
    onValue(ref(session.db, `roomsV2/${session.roomId}/watchers`), snapshot => { watchers = clean(snapshot.val()); state = 'ready'; emit(); },
      error => { state = 'error'; console.warn('見守りを読み込めませんでした', error); emit(); });
  });

  root.WorkBoardTaskWatch = Object.freeze({ LIMIT, names, recipients, isWatching, set, state: () => state,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); } });
})(window);
