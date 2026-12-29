// ブラウザを閉じていても届くお知らせの、端末側。画面は origin-notice-settings.js、表示は push-worker.js が受け持つ。
// 受け取るかどうかは端末ごとに本人が決める。ブラウザ会社の配信サービスを通るため、件名や名前は送らない。
(function installBoardPush(root) {
  'use strict';
  if (root.WorkBoardPush) return;

  const SAVED = 'workBoardPush', SENT = 'workBoardPushSchedules', SENT_REMINDERS = 'workBoardPushReminders';
  const DAY = 86400000, BEFORE = 15 * 60000, WINDOW = 40 * DAY, MAX_ITEMS = 200, REFRESH = 7 * DAY, CALL_TIME = 20000, LEAVE_TIME = 3000, SCHEDULE_WAIT = 4000, REMINDER_WAIT = 500, JUST_NOW = 60000;
  const nav = root.navigator, listeners = new Set();
  let session = null, on = false, registration = null;

  const read = key => { try { const value = JSON.parse(root.localStorage.getItem(key) || 'null'); return value && typeof value === 'object' ? value : null; } catch { return null; } };
  const write = (key, value) => { try { value ? root.localStorage.setItem(key, JSON.stringify(value)) : root.localStorage.removeItem(key); return true; } catch { return false; } };
  const emit = () => { for (const listener of listeners) listener(); };
  const tzOffset = () => -new Date().getTimezoneOffset();

  const server = root.WorkBoardSession.service('WORK_BOARD_PUSH', 'push');
  const available = () => Boolean(session?.account && server.endpoint());
  const ask = (action, payload, time = CALL_TIME) => server.ask(action, { board: session.roomId, ...payload }, time);

  // ---- この端末で受け取れるか ----------------------------------------------
  const isApple = () => /iPhone|iPad|iPod/.test(nav.userAgent) || nav.platform === 'MacIntel' && nav.maxTouchPoints > 1;
  const isApp = () => root.matchMedia('(display-mode: standalone)').matches || nav.standalone === true;
  // 共用の端末へ届き続けないよう、「ログインしたままにする」を選んだ端末だけで使えるようにする。
  function keepsLogin() { try { return !Object.keys(root.sessionStorage).some(key => key.startsWith('firebase:authUser:')); } catch { return false; } }
  function state() {
    if (!available()) return 'off-server';
    if (isApple() && !isApp()) return 'needs-home';
    if (!('serviceWorker' in nav) || !('PushManager' in root) || !('Notification' in root)) return 'unsupported';
    if (!keepsLogin()) return 'needs-keep';
    if (root.Notification.permission === 'denied') return 'denied';
    return on ? 'on' : 'off';
  }

  // ---- 入れる・止める ------------------------------------------------------
  const bytesOf = text => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), char => char.charCodeAt(0));
  const sameKey = (subscription, key) => { const own = subscription.options?.applicationServerKey; return Boolean(own) && String(new Uint8Array(own)) === String(key); };
  async function worker() {
    registration = await nav.serviceWorker.register('push-worker.js', { scope: './', updateViaCache: 'none' });
    await nav.serviceWorker.ready;
    return registration;
  }
  async function send(subscription) {
    const { endpoint: address, keys = {} } = subscription.toJSON();
    const result = await ask('subscribe', { endpoint: address, p256dh: keys.p256dh, auth: keys.auth, tzOffset: tzOffset() });
    if (result.status !== 'ok') return result.status;
    const saved = read(SAVED);
    const boards = { ...(saved?.uid === session.uid ? saved.boards : {}), [session.roomId]: { at: Date.now(), tz: tzOffset() } };
    return write(SAVED, { uid: session.uid, endpoint: address, boards }) ? 'ok' : 'storage';
  }
  async function forget() {
    on = false;
    const subscription = await (registration || await nav.serviceWorker.getRegistration('./'))?.pushManager?.getSubscription();
    await subscription?.unsubscribe();
    write(SAVED, null);
  }
  // 配信サービスにつながらないときは AbortError になる。Braveは初めの設定でこれを止めているため、直し方を分けて案内する。
  const refusal = error => error?.name !== 'AbortError' ? 'browser' : nav.brave ? 'brave' : 'service';
  async function enable() {
    // 許可の確認は、ボタンを押した操作の中でしか出せない。
    if (await root.Notification.requestPermission() !== 'granted') { emit(); return { status: 'denied' }; }
    try {
      const key = await ask('key', {});
      if (key.status !== 'ok') return key;
      const { pushManager } = await worker(), applicationServerKey = bytesOf(key.publicKey);
      let subscription = await pushManager.getSubscription();
      if (subscription && !sameKey(subscription, applicationServerKey)) { await subscription.unsubscribe(); subscription = null; }
      subscription ||= await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
      const status = await send(subscription);
      if (status === 'ok') on = true; else if (!Object.keys(read(SAVED)?.boards || {}).length) await forget();
      return { status };
    } catch (error) { console.warn('この端末で受け取る準備ができませんでした', error); return { status: refusal(error) }; } finally { emit(); }
  }
  async function disable() {
    const saved = read(SAVED);
    if (saved) {
      const result = await ask('unsubscribe', { endpoint: saved.endpoint });
      if (result.status !== 'ok') return result;
      delete saved.boards[session.roomId];
      if (Object.keys(saved.boards).length) { on = false; write(SAVED, saved); } else await forget();
    }
    emit();
    return { status: 'ok' };
  }
  const test = () => ask('test', { endpoint: read(SAVED)?.endpoint || '' });
  // ログアウト。サーバーに届かなくても、端末の届け先を捨てれば、もう届かない。
  async function release() {
    const saved = read(SAVED);
    if (!saved) return;
    const work = Promise.allSettled([available() ? ask('unsubscribe', { endpoint: saved.endpoint }, LEAVE_TIME) : null, forget()]);
    await Promise.race([work, new Promise(resolve => setTimeout(resolve, LEAVE_TIME))]);
    write(SAVED, null);
  }

  // ---- 送ってもらう --------------------------------------------------------
  // 相手の受信箱に書けたお知らせだけを、相手の端末へも送ってもらう。送るかどうかは相手の設定でサーバーが決める。
  function announce(uid, eventId, type) {
    if (!available() || uid === session.uid || !['assign', 'mention'].includes(root.WorkBoardNoticeCore.kindOfType(type)?.id)) return;
    void ask('event', { uid, eventId });
  }
  // 知らせる時刻をサーバーへ預ける。前に預けたものと同じなら送らない。消えたものは、送る直前にサーバーが見分ける。
  // pick は [{ id, at, stamp, item }] を返す。at は知らせる時刻、stamp は変わったかを見分ける値、item は送る内容。
  function createSync({ action, key, wait, pick }) {
    let timer = 0, latest = null;
    async function run() {
      clearTimeout(timer); timer = 0;
      const rows = pick(latest, Date.now()).filter(row => row.at < Date.now() + WINDOW).sort((a, b) => a.at - b.at).slice(0, MAX_ITEMS), before = read(key) || {};
      if (rows.every(row => before[row.id] === row.stamp)) return;
      if ((await ask(action, { items: rows.map(row => row.item) })).status === 'ok') write(key, Object.fromEntries(rows.map(row => [row.id, row.stamp])));
    }
    // 登録してすぐ閉じても預け損ねないよう、画面が隠れたら待たずに送る。
    root.document.addEventListener('visibilitychange', () => { if (root.document.hidden && timer) void run(); });
    return value => { latest = value; clearTimeout(timer); timer = setTimeout(run, wait); };
  }
  // 始まる前の予定。15分前を過ぎてから登録したものは、サーバーがすぐに送る。
  const upcoming = (schedules, now) => Object.entries(schedules).map(([id, item]) => {
    const startAt = String(item?.startAt || ''), start = new Date(item?.startAt).getTime();
    return { id, start, at: start - BEFORE, stamp: startAt, item: { id, startAt, sendAt: start - BEFORE } };
  }).filter(row => row.start > now);
  const waiting = (reminders, now) => Object.entries(reminders).map(([id, item]) => ({ id, at: Number(item?.at), stamp: Number(item?.at), item: { id, at: Number(item?.at) } }))
    .filter(row => row.at > now - JUST_NOW);

  // ボード本体と同じ場所を同じ接続で受け取るため、通信は増えない。
  function watch(path, sync) {
    const { ref, onValue } = session.sdk.database;
    onValue(ref(session.db, path), snapshot => sync(snapshot.val() || {}), error => console.warn('お知らせの時刻を預けられませんでした', error));
  }
  function watchTimes() {
    const { roomId, uid } = session, { sharedPath, personalPath } = root.WorkBoardSession;
    if (session.canEdit !== false) watch(sharedPath(roomId, 'schedules'), createSync({ action: 'schedules', key: `${SENT}:${roomId}`, wait: SCHEDULE_WAIT, pick: upcoming }));
    watch(personalPath(roomId, uid, 'reminders'), createSync({ action: 'reminders', key: `${SENT_REMINDERS}:${roomId}:${uid}`, wait: REMINDER_WAIT, pick: waiting }));
  }

  // ---- 開いている画面との受け渡し ------------------------------------------
  // 画面が出す通知も同じ窓口から出し、閉じているときの通知と二重に並ばないようにする。
  function show(title, options, item) {
    if (!on || !registration) return false;
    void registration.getNotifications({ tag: options.tag }).then(shown => registration.showNotification(title, { ...options, icon: 'assets/matoria-app-192.png', renotify: !shown.length,
      data: { board: session.roomId, kind: item.kind, id: item.id, key: item.key } })).catch(error => console.warn('通知を出せませんでした', error));
    return true;
  }
  const openNotice = item => root.WorkBoardReminderCenter?.openKey(item);

  async function resume() {
    const saved = read(SAVED);
    if (!saved) return;
    // 前に別の人が使っていた端末や、許可・届け先が無くなった端末では、残さない。
    const subscription = await (await nav.serviceWorker?.getRegistration('./'))?.pushManager?.getSubscription();
    if (saved.uid !== session.uid || !subscription || subscription.endpoint !== saved.endpoint || root.Notification.permission !== 'granted' || !keepsLogin()) return forget();
    const own = saved.boards?.[session.roomId];
    if (!own) return;
    await worker();
    on = true;
    if (Date.now() - own.at > REFRESH || own.tz !== tzOffset()) await send(subscription);
  }
  const ready = Promise.resolve(root.WorkBoardSession?.ready).then(async value => {
    session = value || { account: false };
    if (!available()) return;
    watchTimes();
    nav.serviceWorker?.addEventListener('message', event => { if (event.data?.type === 'workboard:open-notice') openNotice(event.data); });
    try { await resume(); } catch (error) { console.warn('閉じていても届くお知らせを確かめられませんでした', error); }
    emit();
  });

  root.WorkBoardPush = Object.freeze({ ready, state, enable, disable, test, release, announce, show,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); } });
})(window);
