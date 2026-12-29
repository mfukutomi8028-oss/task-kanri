// 作業時間の記録の保存と計算。画面は origin-work-logs.js が受け持つ。
// 記録は roomsV2/{board}/worklogs/{id}、タスクごとの合計（分）は workTotals/{taskId} に置き、必ず1回の更新で一緒に書く。
// 一覧に要るのは合計だけなので、起動時は合計だけを読み、1件ごとの記録は、開いたタスクと集計する期間の分だけを読む。
// タスク本体の actual（手で入れた実績時間）は変えず、「記録する前までの合計」として足す。
(function installTaskWorkLogs(root) {
  'use strict';
  if (root.WorkBoardTaskWorkLogs) return;

  const LIMITS = Object.freeze({ minutes: 1440, note: 100 }), LOCAL_KEY = 'work-board-worklogs:', TIMER_KEY = 'work-board-worktimer:';
  const clean = value => value && typeof value === 'object' ? value : {};

  // ---- 時間の読み取りと表示 ------------------------------------------------
  // 「1.5」「1:30」「1時間30分」「1時間半」「90分」を分にする。読めない値と1日を超える値は 0。
  function parse(value) {
    const text = String(value ?? '').normalize('NFKC').replace(/\s/g, '').toLowerCase();
    let match, minutes = 0;
    if ((match = /^(\d{1,2}):([0-5]\d)$/.exec(text))) minutes = Number(match[1]) * 60 + Number(match[2]);
    else if ((match = /^(\d+(?:\.\d+)?|\.\d+)(?:時間|h)?$/.exec(text))) minutes = Number(match[1]) * 60;
    else if ((match = /^(\d+)(?:分|m|min)$/.exec(text))) minutes = Number(match[1]);
    else if ((match = /^(\d+)(?:時間|h)(?:(\d+)(?:分|m)?|(半))$/.exec(text))) minutes = Number(match[1]) * 60 + (match[3] ? 30 : Number(match[2]));
    minutes = Math.round(minutes);
    return minutes >= 1 && minutes <= LIMITS.minutes ? minutes : 0;
  }
  function text(minutes) {
    const hours = Math.floor(minutes / 60), rest = Math.round(minutes % 60);
    return hours ? `${hours.toLocaleString('ja-JP')}時間${rest ? `${rest}分` : ''}` : `${rest}分`;
  }
  const isDate = value => /^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(value);

  function normalize(id, value) {
    const row = clean(value), minutes = Number(row.minutes);
    if (!row.task || !isDate(row.date) || !Number.isInteger(minutes) || minutes < 1) return null;
    return { id, task: String(row.task), uid: String(row.uid || ''), by: String(row.by || ''), date: row.date, minutes,
      note: String(row.note || ''), createdAt: Number(row.createdAt) || 0, updatedAt: Number(row.updatedAt) || 0 };
  }
  const listOf = value => Object.entries(clean(value)).map(([id, row]) => normalize(id, row)).filter(Boolean)
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt || a.id.localeCompare(b.id));

  // 期間の記録を、日（または週）と人の表にする。
  function summarize(logs, { step = 'day' } = {}) {
    const people = new Map(), rows = new Map(), tasks = new Map();
    const add = (map, key, minutes) => map.set(key, (map.get(key) || 0) + minutes);
    let total = 0;
    for (const log of logs) {
      const key = step === 'week' ? mondayOf(log.date) : log.date;
      if (!rows.has(key)) rows.set(key, { key, total: 0, by: new Map() });
      const row = rows.get(key);
      row.total += log.minutes; total += log.minutes;
      add(row.by, log.by, log.minutes); add(people, log.by, log.minutes); add(tasks, log.task, log.minutes);
    }
    const ranked = map => [...map].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ja'));
    return { total, people: ranked(people), tasks: ranked(tasks), rows: [...rows.values()].sort((a, b) => a.key.localeCompare(b.key)) };
  }
  function mondayOf(date) {
    const day = new Date(`${date}T00:00:00Z`);
    day.setUTCDate(day.getUTCDate() - (day.getUTCDay() + 6) % 7);
    return day.toISOString().slice(0, 10);
  }

  // ---- 保存 ----------------------------------------------------------------
  const listeners = new Set();
  let session = null, totals = {}, local = {}, state = 'loading', watched = null;

  const emit = () => { for (const listener of listeners) listener(); };
  const localUser = () => { try { return root.localStorage.getItem('systemTaskUser') || 'default'; } catch { return 'default'; } };
  const me = () => session?.uid || localUser();
  const board = () => session?.roomId || new URLSearchParams(root.location.search).get('room') || root.localStorage.getItem('systemTaskRoomId') || 'default';
  const canRecord = () => state === 'ready' && session?.canEdit !== false && root.WorkBoardOffice?.uses('worklogs') !== false;
  const canChange = log => canRecord() && (log.uid === me() || !session.account || session.role === 'admin');
  const minutesOf = taskId => Math.max(0, Number(totals[taskId]) || 0);
  const failure = error => ({ ok: false, error: /permission/i.test(String(error?.code || error?.message)) ? 'conflict' : 'network' });

  function recount() {
    totals = {};
    for (const log of listOf(local)) totals[log.task] = (totals[log.task] || 0) + log.minutes;
  }
  function saveLocal(id, value) {
    const next = { ...local };
    if (value) next[id] = value; else delete next[id];
    try { root.localStorage.setItem(LOCAL_KEY + board(), JSON.stringify(next)); } catch { return { ok: false, error: 'storage' }; }
    local = next; recount(); watched?.push(); emit();
    return { ok: true, id };
  }
  // 記録と合計は、Rules が差し引きの一致を確かめる。古い内容からの変更は、更新全体が拒否される。
  async function write(id, taskId, value, delta) {
    if (!session.account) return saveLocal(id, value && { ...value, createdAt: value.createdAt ?? Date.now(), updatedAt: Date.now() });
    const { ref, update, increment, serverTimestamp } = session.sdk.database, base = `roomsV2/${session.roomId}`;
    const row = value && { ...value, createdAt: value.createdAt ?? serverTimestamp(), updatedAt: serverTimestamp() };
    try { await update(ref(session.db), { [`${base}/worklogs/${id}`]: row, [`${base}/workTotals/${taskId}`]: increment(delta) }); return { ok: true, id }; }
    catch (error) { console.warn('作業時間を保存できませんでした', error); return failure(error); }
  }
  // before は直す前の記録。新しく記録するときは渡さない。
  async function save({ taskId, date, minutes, note = '' }, before = null) {
    if (!canRecord() || (before && !canChange(before))) return { ok: false, error: 'permission-denied' };
    const words = String(note).trim();
    if (!isDate(date) || !Number.isInteger(minutes) || minutes < 1 || minutes > LIMITS.minutes || words.length > LIMITS.note) return { ok: false, error: 'invalid-input' };
    const row = { task: before?.task || taskId, uid: before?.uid || me(), by: before?.by || session.user || localUser(), date, minutes,
      ...(words ? { note: words } : {}), ...(before ? { createdAt: before.createdAt } : {}) };
    return write(before?.id || root.crypto.randomUUID(), row.task, row, minutes - (before?.minutes || 0));
  }
  const remove = async log => canChange(log) ? write(log.id, log.task, null, -log.minutes) : { ok: false, error: 'permission-denied' };

  // 開いているタスクの記録だけを受け取り続ける。別のタスクを開いたら、前の受け取りをやめる。
  function watch(taskId, listener) {
    if (watched?.taskId === taskId) { watched.listener = listener; if (watched.logs) listener(watched.logs); return; }
    unwatch();
    const current = watched = { taskId, listener, logs: null, stop: () => {}, push: () => {} };
    const receive = logs => { if (watched === current) { current.logs = logs; current.listener(logs); } };
    ready.then(() => {
      if (watched !== current) return;
      if (!session.account) { current.push = () => receive(listOf(local).filter(log => log.task === taskId)); return current.push(); }
      const { ref, query, orderByChild, equalTo, onValue } = session.sdk.database;
      current.stop = onValue(query(ref(session.db, `roomsV2/${session.roomId}/worklogs`), orderByChild('task'), equalTo(taskId)),
        snapshot => receive(listOf(snapshot.val())), error => { console.warn('作業時間を読み込めませんでした', error); receive(null); });
    });
  }
  function unwatch() { watched?.stop(); watched = null; }

  // from から to まで（両端を含む）の記録。
  async function between(from, to) {
    await ready;
    if (!session.account) return listOf(local).filter(log => log.date >= from && log.date <= to);
    const { ref, query, orderByChild, startAt, endAt, get } = session.sdk.database;
    return listOf((await get(query(ref(session.db, `roomsV2/${session.roomId}/worklogs`), orderByChild('date'), startAt(from), endAt(to)))).val());
  }

  // ---- 計測 ----------------------------------------------------------------
  // 計測中のタスクと始めた時刻だけを、この端末に覚える。画面を閉じても計測は続く。
  const timerKey = () => `${TIMER_KEY}${board()}:${me()}`;
  function timer() {
    if (state !== 'ready') return null;
    try { const value = JSON.parse(root.localStorage.getItem(timerKey()) || 'null'); return value?.task && value.from > 0 ? value : null; } catch { return null; }
  }
  function setTimer(value) {
    try { if (value) root.localStorage.setItem(timerKey(), JSON.stringify(value)); else root.localStorage.removeItem(timerKey()); } catch { return false; }
    emit();
    return true;
  }
  const start = (taskId, title) => canRecord() && !timer() && setTimer({ task: taskId, title: String(title).slice(0, 80), from: Date.now() });
  const stop = () => setTimer(null);
  root.addEventListener?.('storage', event => { if (state === 'ready' && event.key === timerKey()) emit(); });

  const ready = Promise.resolve(root.WorkBoardSession?.ready).then(value => {
    session = value || { account: false };
    if (!session.account) {
      try { local = clean(JSON.parse(root.localStorage?.getItem(LOCAL_KEY + board()) || '{}')); } catch { local = {}; }
      recount(); state = 'ready';
      return emit();
    }
    const { ref, onValue } = session.sdk.database;
    onValue(ref(session.db, `roomsV2/${session.roomId}/workTotals`), snapshot => { totals = clean(snapshot.val()); state = 'ready'; emit(); },
      error => { state = 'error'; console.warn('作業時間の合計を読み込めませんでした', error); emit(); });
  });

  root.WorkBoardTaskWorkLogs = Object.freeze({ LIMITS, parse, text, listOf, summarize, minutesOf, canRecord, canChange, isMine: log => log.uid === me(), save, remove, watch, unwatch, between, timer, start, stop,
    // 手で入れた実績時間に、記録した分を足した時間。
    hoursOf: task => Math.round(((Number(task.actual) || 0) + minutesOf(task.id) / 60) * 100) / 100,
    state: () => state, subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); } });
})(globalThis);
