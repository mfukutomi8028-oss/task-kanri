// 受け取るお知らせの設定。種類ごとの受け取りとPCの通知、音とPCの通知を止める時間を決める。
// 本人だけの場所 roomsV2/{board}/personal/{uid}/noticeSettings に置く。届いたお知らせ自体は消さず、受け取らない種類は受信箱で隠す。
(function installNoticeSettings(root) {
  'use strict';
  if (root.WorkBoardNoticeSettings) return;

  // types は受信箱に届くお知らせの種類。place が screen のものは、受信箱ではなく画面に出る。
  const KINDS = Object.freeze([
    { id: 'mention', label: 'メンション・返信', note: '見落としを防ぐため、受け取りは止められません。', types: ['mention', 'reply'], fixed: true, pc: false },
    { id: 'assign', label: '担当になったとき', note: '', types: ['assign'], pc: false },
    { id: 'comment', label: 'コメント・リアクション', note: '担当しているタスクや、自分のコメントに付いたもの', types: ['comment', 'reaction'], pc: false },
    { id: 'status', label: '状態の変更', note: '担当しているタスク', types: ['status'], pc: false },
    { id: 'watch', label: '見守っているタスク', note: '', types: ['watch'], pc: false },
    { id: 'intake', label: '受付に届いた依頼', note: '確認するまで画面に残ります。', types: [], place: 'screen', pc: true },
    { id: 'schedule', label: '予定・確認リマインダー', note: '確認するまで画面に残ります。', types: [], place: 'screen', pc: true }
  ]);
  const QUIET = Object.freeze({ on: false, from: '22:00', to: '07:00', holidays: false });
  const LOCAL_KEY = 'work-board-notice-settings:';
  const kindOfType = type => KINDS.find(kind => kind.types.includes(type)) || null;
  const time = (value, fallback) => /^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : fallback;

  function normalize(value) {
    const saved = value && typeof value === 'object' ? value : {}, kinds = {};
    for (const kind of KINDS) {
      const item = saved.kinds?.[kind.id] || {};
      kinds[kind.id] = { on: kind.fixed || item.on !== false, pc: typeof item.pc === 'boolean' ? item.pc : kind.pc };
    }
    const quiet = saved.quiet || {};
    return { kinds, quiet: { on: quiet.on === true, from: time(quiet.from, QUIET.from), to: time(quiet.to, QUIET.to), holidays: quiet.holidays === true } };
  }

  // 夜をまたぐ時間帯（22:00〜07:00）も扱う。始まりと終わりが同じなら、1日中とはみなさない。
  function isQuiet(quiet, now, holiday = false) {
    const date = new Date(now), minutes = date.getHours() * 60 + date.getMinutes();
    if (quiet.holidays && (holiday || date.getDay() === 0 || date.getDay() === 6)) return true;
    if (!quiet.on) return false;
    const [from, to] = [quiet.from, quiet.to].map(value => { const [hour, minute] = value.split(':').map(Number); return hour * 60 + minute; });
    return from < to ? minutes >= from && minutes < to : from > to && (minutes >= from || minutes < to);
  }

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

  root.WorkBoardNoticeSettings = Object.freeze({ KINDS, normalize, isQuiet, receives, policy, save, current: () => settings, state: () => state,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); } });
})(window);
