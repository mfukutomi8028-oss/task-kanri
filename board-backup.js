// ボード全体の控えの読み書き。計算は backup-core.js、画面は origin-backup.js。
// 戻す先は必ず新しいボードで、使っているボードへは書かない。
(function installBoardBackup(root) {
  'use strict';
  const core = root.WorkBoardBackupCore;
  if (!core || root.WorkBoardBackup) return;
  const listeners = new Set();
  let session = null, last = null, loaded = false;
  const ready = Promise.resolve(root.WorkBoardSession?.ready).then(value => { session = value || {}; watch(); });
  const available = () => Boolean(session?.account) && session.role === 'admin';
  const read = async child => { const { ref, get } = session.sdk.database; return (await get(ref(session.db, child))).val(); };
  const write = async changes => { const { ref, update } = session.sdk.database; await update(ref(session.db), changes); };
  function watch() {
    if (!available()) return;
    const { ref, onValue } = session.sdk.database;
    onValue(ref(session.db, `roomsV2/${session.roomId}/shared/backup`), value => { last = value.val(); loaded = true; for (const listener of listeners) listener(); }, error => console.warn('前回の控えの日付を読めませんでした', error));
  }
  const contents = async id => Object.fromEntries(await Promise.all(core.PARTS.map(async part => [part, await read(`roomsV2/${id}/${part}`)])));

  // 控えのファイルの中身を作る。保存できてから、日付を残す。
  async function make(name) {
    const file = await core.make(await contents(session.roomId), { name, by: session.user, now: Date.now() });
    return { file, text: JSON.stringify(file) };
  }
  const markSaved = file => write({ [`roomsV2/${session.roomId}/shared/backup`]: { at: session.sdk.database.serverTimestamp(), by: session.user, tasks: file.counts.tasks } });

  async function restore(file, name, onProgress = () => {}) {
    if (!available()) return { ok: false, error: 'permission-denied' };
    const { serverTimestamp } = session.sdk.database, id = `b-${Array.from(crypto.getRandomValues(new Uint8Array(24)), value => (value % 36).toString(36)).join('')}`, base = `roomsV2/${id}`;
    let made = false;
    try {
      await write({ [`${base}/access/origin`]: { from: session.roomId, by: session.uid }, [`${base}/access/members/${session.uid}`]: { role: 'admin', name: session.user }, [`userBoards/${session.uid}/${id}`]: true });
      made = true;
      const packs = core.chunks(file.data, { uid: session.uid, stamp: serverTimestamp() }), stamp = `${base}/access/moving/${session.uid}`;
      for (const [at, pack] of packs.entries()) {
        onProgress(at, packs.length);
        // ほかの人が作った記録を日時や名前ごと戻すための、2分で切れる印。
        await write({ [stamp]: serverTimestamp() });
        await write(Object.fromEntries(Object.entries(pack).map(([child, value]) => [`${base}/${child}`, value])));
      }
      await write({ [stamp]: null });
      const result = core.compare(file.data, await contents(id));
      if (!result.ok) { console.warn('控えと一致しません', result.differ); throw new Error('mismatch'); }
      const users = Object.values(file.data.shared?.meta?.users || {}).filter(Boolean);
      await write({ [`${base}/shared/meta/roomName`]: name, [`${base}/shared/meta/users`]: [...new Set([...users, session.user])] });
      return { ok: true, id, counts: result.counts };
    } catch (error) {
      console.warn('控えから戻せませんでした', error);
      // 途中まで書いた新しいボードは、中身を消して一覧からも外す。
      if (made) { await write({ [`${base}/shared`]: null }).catch(() => {}); await write({ [`userBoards/${session.uid}/${id}`]: null }).catch(() => {}); }
      return { ok: false, error: error.message === 'mismatch' ? 'mismatch' : /permission/i.test(`${error?.code || ''} ${error?.message || ''}`) ? 'permission-denied' : 'network' };
    }
  }
  root.WorkBoardBackup = Object.freeze({ ready, available, make, markSaved, restore, last: () => last, loaded: () => loaded, link: id => `${root.location.pathname}?room=${encodeURIComponent(id)}`,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); } });
})(window);
