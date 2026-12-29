// 受信箱の「あとで確認」と、期限のお知らせ。
// あとで確認は、お知らせ自体を変えず、本人だけの場所 roomsV2/{board}/personal/{uid}/noticeLater に戻す時刻だけを置く。
(function installNoticeLater(root) {
  'use strict';
  if (root.WorkBoardNoticeLater || !root.WorkBoardNoticeListCore) return;
  const core = root.WorkBoardNoticeListCore, LOCAL_KEY = 'work-board-notice-later:', KEEP_MS = 7 * 24 * 60 * 60 * 1000;
  let session = null, times = {}, timer = 0;
  const localKey = () => `${LOCAL_KEY}${session?.roomId || new URLSearchParams(root.location.search).get('room') || 'default'}:${root.localStorage.getItem('systemTaskUser') || 'default'}`;
  const isHidden = id => Number(times[id]) > Date.now();
  // 受信箱の件数と一覧は、この知らせで出し直す。
  const emit = () => root.dispatchEvent(new CustomEvent('workflow-v152-update'));
  function arm() {
    root.clearTimeout(timer);
    const now = Date.now(), next = Math.min(...Object.values(times).map(Number).filter(value => value > now));
    if (Number.isFinite(next)) timer = root.setTimeout(() => { emit(); arm(); announce(next); }, Math.min(next - now + 50, 2147483647));
  }
  // 戻った時刻に、その種類の「PCの通知」を選んでいれば知らせる。
  function announce(at) {
    const inbox = root.WorkBoardWorkflowV152?.inboxFor?.() || {};
    for (const [id, item] of Object.entries(inbox)) {
      if (item.readAt || Number(times[id]) !== at) continue;
      root.WorkBoardReminderCenter?.notifyOnce({ key: `later:${id}:${at}`, kind: 'task', notice: root.WorkBoardNoticeCore.kindOfType(item.type)?.id, id: item.taskId, title: item.title, note: item.body, at });
    }
  }
  function apply(value) {
    times = Object.fromEntries(Object.entries(value && typeof value === 'object' ? value : {}).filter(([, at]) => Number(at) > 0));
    arm(); emit();
  }
  // at が 0 なら、今すぐ戻す。戻って1週間たった記録は、書き込むときに一緒に消す。
  async function set(ids, at) {
    if (!session) return false;
    const old = Object.keys(times).filter(id => Number(times[id]) < Date.now() - KEEP_MS);
    const changes = { ...Object.fromEntries(old.map(id => [id, null])), ...Object.fromEntries(ids.map(id => [id, at || null])) };
    try {
      if (session.account) {
        const { ref, update } = session.sdk.database;
        await update(ref(session.db, `roomsV2/${session.roomId}/personal/${session.uid}/noticeLater`), changes);
      } else {
        const next = Object.fromEntries(Object.entries({ ...times, ...changes }).filter(([, value]) => value));
        root.localStorage.setItem(localKey(), JSON.stringify(next)); apply(next);
      }
      return true;
    } catch (error) { console.warn('「あとで確認」を保存できませんでした', error); return false; }
  }
  void Promise.resolve(root.WorkBoardSession?.ready).then(ready => {
    session = ready || {};
    if (!session.account) { try { apply(JSON.parse(root.localStorage.getItem(localKey()) || '{}')); } catch { apply({}); } return; }
    const { ref, onValue } = session.sdk.database;
    onValue(ref(session.db, `roomsV2/${session.roomId}/personal/${session.uid}/noticeLater`), snapshot => apply(snapshot.val()), error => console.warn('「あとで確認」を読めませんでした', error));
  });
  root.addEventListener('visibilitychange', () => { if (!document.hidden) { emit(); arm(); } }, true);
  root.WorkBoardNoticeLater = Object.freeze({ isHidden, until: id => Number(times[id]) || 0, set });

  // ---- 期限のお知らせ ----------------------------------------------------
  let dueTimer = 0, snapshot = null;
  function checkDue() {
    root.clearTimeout(dueTimer);
    const center = root.WorkBoardReminderCenter, settings = root.WorkBoardNoticeSettings;
    // 設定を読み終わる前に鳴らすと、止めている人にも届いてしまう。
    if (!center || !snapshot || settings?.state() !== 'ready') return;
    const now = Date.now(), dueTimes = settings.current().due;
    const items = core.dueNotices({ tasks: snapshot.tasks, me: snapshot.currentUser, now, times: dueTimes });
    center.sync('due', items);
    items.forEach(center.alertOnce);
    dueTimer = root.setTimeout(checkDue, Math.min(core.nextDueCheck(now, dueTimes) - now + 50, 2147483647));
  }
  root.WorkBoardNoticeSettings?.subscribe(checkDue);
  root.addEventListener('visibilitychange', () => { if (!document.hidden) checkDue(); }, true);
  // ボードの内容を読み終えてから始める。
  function connect() {
    const bridge = root.WorkBoardPaletteBridge;
    if (!bridge) return false;
    bridge.subscribe(value => { if (!['initializing', 'remote-loading'].includes(value.connectionMode)) { snapshot = value; checkDue(); } });
    return true;
  }
  if (!connect()) root.addEventListener('workboard:canonical-bridge-ready', connect, { once: true });
})(window);
