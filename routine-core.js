// 予約・当番表・会議の記録・台帳・返事の目安・よくある質問・自動のきまりの計算。通信も画面も持たない。
// 許可の正本は security/account-rules.mjs。ここの判定は、画面に出すものを決めるために使う。
(function installRoutineCore(root) {
  'use strict';
  const office = root.WorkBoardOfficeCore;
  if (!office || root.WorkBoardRoutineCore) return;
  const { textOf, addDays, periods, periodOf, parse, rows } = office;
  const clean = value => value && typeof value === 'object' ? value : {};
  const pad = value => String(value).padStart(2, '0');
  const never = () => false;
  // 企業ごとに使う・使わないを決められる機能。番号は許可の設定の FEATURES と同じ。
  const FEATURES = Object.freeze({ bulletin: '掲示板', apply: '申請・依頼', checks: '点検表', intake: '受付', bookings: '予約', duty: '当番表', meetings: '会議の記録', ledger: '台帳', worklogs: '作業時間' });

  // ---- 予約。1日を30分ごとの枠に分け、枠の番号（s00〜s47）に予約を1つずつ置く ----
  const SLOTS = 48, SLOT_MINUTES = 30;
  const slotKey = n => `s${pad(n)}`, timeOf = n => `${pad(Math.floor(n / 2))}:${n % 2 ? '30' : '00'}`;
  const slotAt = time => { const [hour, minute] = String(time).split(':').map(Number); return hour * 2 + minute / SLOT_MINUTES; };
  // 続いている同じ番号の枠を、1つの予約として並べる。
  function bookings(value) {
    const list = [];
    for (let n = 0; n < SLOTS; n += 1) {
      const slot = clean(value)[slotKey(n)], last = list.at(-1);
      if (!slot) continue;
      if (last?.id === slot.id && last.to === n) last.to = n + 1; else list.push({ ...slot, from: n, to: n + 1 });
    }
    return list;
  }
  const clash = (value, from, to) => bookings(value).filter(item => item.from < to && from < item.to);
  // くり返しの予約の日付。毎週・同じ曜日。
  const weekly = (day, times) => Array.from({ length: times }, (_, n) => addDays(day, n * 7));

  // ---- 当番表 --------------------------------------------------------------
  const DUTY_CYCLES = Object.freeze({ day: '毎日', weekday: '平日（土日と祝日を除く）', sat: '土曜日', holiday: '日曜日と祝日', week: '1週間ごと', month: '1か月ごと' });
  const dayNumber = day => new Date(`${day}T00:00:00`).getDay();
  function dutyPeriods(cycle, from, to, isHoliday = never) {
    if (cycle === 'sat') return periods('day', from, to).filter(day => dayNumber(day) === 6);
    if (cycle === 'holiday') return periods('day', from, to).filter(day => dayNumber(day) === 0 || isHoliday(day));
    return periods(cycle, from, to, isHoliday);
  }
  const dutyPeriod = (cycle, day) => periodOf(['week', 'month'].includes(cycle) ? cycle : 'day', day);
  // 空いている回を、順番の続きから埋める。before は、この期間より前で最後に当番だった人。
  function fill(list, people, turns, before) {
    const next = {};
    let at = people.findIndex(person => person.uid === before);
    for (const period of list) {
      const now = clean(turns)[period];
      if (now) { const found = people.findIndex(person => person.uid === now.uid); if (found >= 0) at = found; continue; }
      at = (at + 1) % people.length;
      next[period] = { uid: people[at].uid, name: people[at].name };
    }
    return next;
  }

  // ---- 会議の記録 ------------------------------------------------------------
  const homework = meeting => parse(meeting?.homework).filter(item => item.id && item.text);
  // 同じ名前の前の会議で、まだタスクになっていないか、終わっていない宿題。
  function carried(meeting, list, isDone) {
    const past = list.filter(item => item.id !== meeting.id && item.title === meeting.title && item.day < meeting.day).sort((a, b) => b.day.localeCompare(a.day))[0];
    return past ? { meeting: past, items: homework(past).filter(item => !isDone(item)) } : null;
  }

  // ---- 台帳 ----------------------------------------------------------------
  const STATES = Object.freeze({ use: '使用中', lent: '貸出中', repair: '修理中', done: '使用終了' });
  const CHECK_AHEAD = 14, CONTRACT_AHEAD = 30;
  // 近い期限から順に並べる。契約は、解約を申し出る期限（終わりの日から notice 日前）を数える。
  function deadlines(item) {
    if (item.kind === 'asset' && item.state === 'done') return [];
    const list = item.kind === 'contract'
      ? [item.end && item.notice ? { label: '申し出の期限', day: addDays(item.end, -item.notice), ahead: CONTRACT_AHEAD } : null, item.end ? { label: item.auto ? '自動で更新' : '契約の終わり', day: item.end, ahead: CONTRACT_AHEAD } : null]
      : [item.state === 'lent' && item.back ? { label: '返却の予定', day: item.back, ahead: 0 } : null, item.check ? { label: '保守の期限', day: item.check, ahead: CHECK_AHEAD } : null];
    return list.filter(Boolean).sort((a, b) => a.day.localeCompare(b.day));
  }
  // 次に気にする期限。契約は、申し出の期限が過ぎたら終わりの日へ移る。物は、過ぎた期限を残して知らせ続ける。
  const nextDeadline = (item, today) => { const list = deadlines(item); return item.kind === 'contract' ? list.find(entry => entry.day >= today) || list.at(-1) || null : list[0] || null; };
  // 知らせ始める日。保存のときに一緒に書き、期限の近いものだけを読めるようにする。
  const alertOf = item => deadlines(item).map(entry => addDays(entry.day, -entry.ahead)).sort()[0] || null;
  const isNear = (item, today) => { const next = nextDeadline(item, today); return Boolean(next) && addDays(next.day, -next.ahead) <= today; };

  // ---- 返事の目安 ------------------------------------------------------------
  // { from, to, days: { '': 1, 種類の名前: 2 } }。days は営業日の数で、0 はその日のうち。
  function promise(value) {
    let saved; try { saved = typeof value === 'string' ? JSON.parse(value) : value; } catch { saved = null; }
    const days = Object.fromEntries(Object.entries(clean(saved?.days)).filter(([, count]) => Number.isInteger(count) && count >= 0 && count <= 20));
    const time = (text, other) => /^([01]\d|2[0-3]):[0-5]\d$/.test(text) ? text : other;
    return Object.keys(days).length ? { from: time(saved.from, '08:30'), to: time(saved.to, '17:30'), days } : null;
  }
  const daysFor = (rule, kind) => rule ? rule.days[kind] ?? rule.days[''] ?? null : null;
  const isWorkday = (day, isHoliday) => ![0, 6].includes(dayNumber(day)) && !isHoliday(day);
  const atTime = (day, time) => new Date(`${day}T${time}:00`).getTime();
  function nextWorkday(day, isHoliday) { let next = addDays(day, 1); while (!isWorkday(next, isHoliday)) next = addDays(next, 1); return next; }
  // 受付時間の外や休みの日に届いたものは、次の営業日の始まりに届いたと数える。
  function replyBy(createdAt, rule, kind, isHoliday = never) {
    const count = daysFor(rule, kind);
    if (count === null) return 0;
    let day = textOf(new Date(createdAt)), at = createdAt;
    if (!isWorkday(day, isHoliday) || at >= atTime(day, rule.to)) { day = nextWorkday(day, isHoliday); at = atTime(day, rule.from); }
    else if (at < atTime(day, rule.from)) at = atTime(day, rule.from);
    if (!count) return atTime(day, rule.to);
    const clock = at - atTime(day, '00:00');
    for (let n = 0; n < count; n += 1) day = nextWorkday(day, isHoliday);
    return atTime(day, '00:00') + clock;
  }
  // いまから目安までに残っている、受付時間の中の分。
  function minutesLeft(now, due, rule, isHoliday = never) {
    let total = 0;
    for (let day = textOf(new Date(now)); atTime(day, rule.from) < due; day = addDays(day, 1)) {
      if (!isWorkday(day, isHoliday)) continue;
      total += Math.max(0, Math.min(due, atTime(day, rule.to)) - Math.max(now, atTime(day, rule.from)));
    }
    return Math.ceil(total / 60000);
  }
  const promiseText = days => days === 0 ? 'その日のうち' : `${days}営業日以内`;

  // ---- よくある質問 ----------------------------------------------------------
  const FAQ = Object.freeze({ count: 20, question: 100, answer: 1000 });
  const faq = value => parse(value).filter(item => item.q && item.a).map(item => ({ q: String(item.q), a: String(item.a) }));

  // ---- 自動のきまり ----------------------------------------------------------
  const WHEN = Object.freeze({ created: '新しいタスクが登録されたら', status: 'タスクの状態が変わったら', overdue: 'タスクの期限を過ぎたら', intake: '受付からタスクにするとき' });
  const rulesOf = value => rows(value).filter(item => WHEN[item.when]).map(item => ({ ...item, tell: Object.values(clean(item.tell)).map(String) })).sort((a, b) => a.at - b.at);
  const inProject = (rule, task) => !rule.project || rule.project === String(task.projectId || '');
  // 保存で起きたことに当てはまるきまり。まとめて取り込んだタスクでは知らせない。
  function triggered(rules, before, next) {
    return rules.filter(rule => inProject(rule, next) && (before
      ? rule.when === 'status' && String(before.status || '') !== String(next.status || '') && next.status === rule.value
      : rule.when === 'created' && !next.importedAs));
  }
  // days 日過ぎても終わっていないタスク。
  const overdue = (rules, tasks, today, isOpen) => rules.filter(rule => rule.when === 'overdue').flatMap(rule => tasks.filter(task => task.due && inProject(rule, task) && isOpen(task) && addDays(task.due, (rule.days || 0) + 1) <= today).map(task => ({ rule, task })));

  root.WorkBoardRoutineCore = Object.freeze({ FEATURES, SLOTS, slotKey, slotAt, timeOf, bookings, clash, weekly, DUTY_CYCLES, dutyPeriods, dutyPeriod, fill, homework, carried, STATES, deadlines, nextDeadline, alertOf, isNear, promise, daysFor, replyBy, minutesLeft, promiseText, FAQ, faq, WHEN, rulesOf, triggered, overdue });
})(globalThis);
