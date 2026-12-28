// 受け取るお知らせの設定。種類ごとの受け取りとPCの通知、音とPCの通知を止める時間を決める。
// 本人だけの場所 roomsV2/{board}/personal/{uid}/noticeSettings に置く。届いたお知らせ自体は消さず、受け取らない種類は受信箱で隠す。
(function installNoticeSettings(root) {
  'use strict';
  if (root.WorkBoardNoticeSettings || !root.WorkBoardNoticeCore) return;

  const { KINDS, kindOfType, normalize, isQuiet } = root.WorkBoardNoticeCore, LOCAL_KEY = 'work-board-notice-settings:';
  let session = null, state = 'loading', settings = normalize(null);
  const listeners = new Set();
  const roomId = () => session?.roomId || new URLSearchParams(root.location.search).get('room') || root.localStorage.getItem('systemTaskRoomId') || 'default';
  const localKey = () => `${LOCAL_KEY}${roomId()}:${session?.uid || root.localStorage.getItem('systemTaskUser') || 'default'}`;
  const readLocal = () => { try { return JSON.parse(root.localStorage.getItem(localKey()) || 'null'); } catch { return null; } };
  const writeLocal = value => { try { root.localStorage.setItem(localKey(), JSON.stringify(value)); return true; } catch { return false; } };
  function apply(value) {
    settings = normalize(value);
    for (const listener of listeners) listener();
    // 受信箱の件数と一覧、画面に残るお知らせを、新しい設定で出し直す。
    root.dispatchEvent(new CustomEvent('workflow-v152-update'));
    root.WorkBoardReminderCenter?.refresh();
  }

  const receives = type => { const kind = kindOfType(type); return !kind || settings.kinds[kind.id].on; };
  function policy(kindId, { now = Date.now(), holiday = false } = {}) {
    const kind = settings.kinds[kindId];
    if (!kind) return { show: true, desktop: true, sound: true };
    const quiet = isQuiet(settings.quiet, now, holiday);
    return { show: kind.on, desktop: kind.on && kind.pc && !quiet, sound: kind.on && !quiet };
  }

  async function save(value) {
    if (state !== 'ready') return { ok: false, error: 'not-ready' };
    const next = normalize(value);
    if (session.account) {
      const { ref, set } = session.sdk.database;
      try { await set(ref(session.db, `roomsV2/${session.roomId}/personal/${session.uid}/noticeSettings`), next); }
      catch (error) { console.warn('お知らせの設定を保存できませんでした', error); return { ok: false, error: 'network' }; }
      writeLocal(next);
    } else if (!writeLocal(next)) return { ok: false, error: 'storage' };
    apply(next);
    return { ok: true };
  }

  // 受信箱に届いてすぐのものを、選んだ種類だけPCの通知でも知らせる。開いたときに残っていた古いものは鳴らさない。
  const FRESH_MS = 10 * 60 * 1000;
  function announceArrivals() {
    const center = root.WorkBoardReminderCenter, inbox = root.WorkBoardWorkflowV152?.inboxFor?.() || {};
    if (state !== 'ready' || !center) return;
    for (const [id, item] of Object.entries(inbox)) {
      const kind = kindOfType(item.type);
      if (!kind || item.readAt || !settings.kinds[kind.id].pc || Date.now() - item.createdAt > FRESH_MS) continue;
      center.notifyOnce({ key: `inbox:${id}`, kind: 'task', notice: kind.id, id: item.taskId, title: item.title, note: item.body, at: item.createdAt });
    }
  }
  root.addEventListener('workflow-v152-update', announceArrivals);

  void root.WorkBoardSession?.ready.then(ready => {
    session = ready;
    // 前回の控えで始める。読み込みを待つ間に、止めたはずの通知が鳴らないようにするため。
    const cached = readLocal();
    if (!session.account) { state = 'ready'; return apply(cached); }
    if (cached) apply(cached);
    const { ref, onValue } = session.sdk.database;
    onValue(ref(session.db, `roomsV2/${session.roomId}/personal/${session.uid}/noticeSettings`), snapshot => {
      state = 'ready'; writeLocal(snapshot.val()); apply(snapshot.val());
    }, error => { state = 'error'; console.warn('お知らせの設定を読み込めませんでした', error); });
  });

  root.WorkBoardNoticeSettings = Object.freeze({ KINDS, receives, policy, save, current: () => settings, state: () => state,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); } });
})(window);
