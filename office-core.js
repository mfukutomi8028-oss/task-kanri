// 掲示板・点検表・申請・部署間の依頼の計算。通信も画面も持たない。
// 許可の正本は security/account-rules.mjs。ここの判定は、画面に出すものを決めるために使う。
(function installOfficeCore(root) {
  'use strict';
  if (root.WorkBoardOfficeCore) return;
  const DAY = 86400000, STEPS = Object.freeze([1, 2, 3]);
  const LIMITS = Object.freeze({ items: 40, itemText: 80, fields: 15, noteText: 200 });
  const clean = value => value && typeof value === 'object' ? value : {};
  const pad = value => String(value).padStart(2, '0');
  const textOf = date => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  const dateOf = day => new Date(`${day}T00:00:00`);
  const addDays = (day, count) => { const date = dateOf(day); date.setDate(date.getDate() + count); return textOf(date); };
  const parse = value => { try { const list = JSON.parse(value || '[]'); return Array.isArray(list) ? list.filter(item => item && typeof item === 'object') : []; } catch { return []; } };
  const newest = (a, b) => b.at - a.at;
  const rows = value => Object.entries(clean(value)).map(([id, item]) => ({ ...clean(item), id }));

  // ---- 掲示板 --------------------------------------------------------------
  const bulletins = value => rows(value).filter(item => item.title && item.body).sort(newest);
  // 掲載の終わりの日までは載せる。
  const posted = (item, today) => !item.until || item.until >= today;
  // 読んだあとに内容が変わったものは、もう一度読んでもらう。
  const hasRead = (item, reads, uid) => Number(clean(reads)[item.id]?.[uid]) >= Number(item.updatedAt);
  function readers(item, reads, people) {
    const read = [], left = [];
    for (const person of people) if (person.uid !== item.uid) (hasRead(item, reads, person.uid) ? read : left).push(person);
    return { read, left };
  }

  // ---- 点検表 --------------------------------------------------------------
  const CYCLES = Object.freeze({ day: '毎日', weekday: '平日（土日と祝日を除く）', week: '毎週', month: '毎月' });
  // 点検の番号。日ごとは日付、週ごとは月曜の日付、月ごとは年と月。
  function periodOf(cycle, day) {
    if (cycle === 'month') return day.slice(0, 7);
    if (cycle !== 'week') return day;
    return addDays(day, -((dateOf(day).getDay() + 6) % 7));
  }
  const lastDay = (cycle, period) => cycle === 'month' ? textOf(new Date(Number(period.slice(0, 4)), Number(period.slice(5)), 0)) : cycle === 'week' ? addDays(period, 6) : period;
  // from から to までの点検の番号。平日の点検では、土日と祝日を除く。
  function periods(cycle, from, to, isHoliday = () => false) {
    const list = [];
    for (let day = from; day <= to; day = addDays(day, 1)) {
      if (cycle === 'weekday' && ([0, 6].includes(dateOf(day).getDay()) || isHoliday(day))) continue;
      const period = periodOf(cycle, day);
      if (list.at(-1) !== period) list.push(period);
    }
    return list;
  }
  const itemsOf = sheet => parse(sheet?.items).filter(item => item.id && item.text);
  // その回に確かめる項目。項目を変えても、前の記録は前の項目のまま残る。
  const itemsIn = (sheet, period) => itemsOf(sheet).filter(item => (!item.from || item.from <= period) && (!item.ended || period < item.ended));
  // 書き直した項目の一覧（1行に1つ）を、いまの回から使う形にする。同じ文の項目は引き継ぐ。
  function revise(items, lines, period, newId) {
    const wanted = [...new Set(lines.map(line => line.normalize('NFKC').trim()).filter(Boolean))], now = items.filter(item => !item.ended);
    const kept = wanted.map(text => now.find(item => item.text === text) || { id: newId(), text, ...(items.length ? { from: period } : {}) }), ids = new Set(kept.map(item => item.id));
    return [...items.filter(item => !ids.has(item.id)).map(item => item.ended ? item : { ...item, ended: period }).filter(item => (item.from || '') < item.ended), ...kept];
  }
  // 終えた点検表を再開する。休んでいた間を抜けに数えないよう、前の項目を終わらせて、同じ文の項目を今の回から始める。
  function restart(sheet, today, newId) {
    const now = periodOf(sheet.cycle, today), stop = periodOf(sheet.cycle, addDays(sheet.stopped, 1)), items = itemsOf(sheet), live = items.filter(item => !item.ended);
    return stop >= now ? items : [...items.map(item => item.ended ? item : { ...item, ended: stop }), ...live.map(item => ({ id: newId(), text: item.text, from: now }))];
  }
  // 終わった点検表は、終えた日までを数える。
  const lastOf = (sheet, today) => sheet.stopped && sheet.stopped < today ? sheet.stopped : today;
  // その回の済み・残り。記録は { 項目の番号: 記録 } の形。
  function progress(sheet, period, records) {
    const items = itemsIn(sheet, period), done = items.filter(item => clean(records)[item.id]);
    return { total: items.length, done: done.length, left: items.length - done.length, bad: done.filter(item => records[item.id].result === 'ng').length };
  }
  // 期間の表。抜けは、もう過ぎた回にだけ付ける。
  function table(sheet, records, from, to, today, isHoliday) {
    const start = sheet.start > from ? sheet.start : from, last = lastOf(sheet, to < today ? to : today), current = periodOf(sheet.cycle, today);
    const columns = start > last ? [] : periods(sheet.cycle, start, last, isHoliday).map(period => ({ period, items: new Set(itemsIn(sheet, period).map(item => item.id)), records: clean(clean(records)[period]), past: period < current }));
    const used = itemsOf(sheet).filter(item => columns.some(column => column.items.has(item.id)));
    const cell = (item, column) => {
      const record = column.records[item.id];
      if (record) return { state: record.result === 'ng' ? 'ng' : 'ok', record, late: textOf(new Date(record.at)) > lastDay(sheet.cycle, column.period) };
      return { state: !column.items.has(item.id) ? 'none' : column.past ? 'missed' : 'open' };
    };
    const lines = used.map(item => ({ item, cells: columns.map(column => cell(item, column)) }));
    return { columns: columns.map(column => column.period), lines, missed: columns.filter((column, at) => lines.some(line => line.cells[at].state === 'missed')).map(column => column.period) };
  }

  // ---- 申請 ----------------------------------------------------------------
  const STATUS = Object.freeze({ step1: '確認待ち', step2: '確認待ち', step3: '確認待ち', returned: '差し戻し', done: '承認済み', rejected: '却下', withdrawn: '取り下げ' });
  const RESULTS = Object.freeze({ ok: '承認', return: '差し戻し', reject: '却下' });
  const stepNow = item => Number(/^step([1-3])$/.exec(item?.status || '')?.[1]) || 0;
  // 出した人自身の順番は飛ばす。許可の設定の nextStep と同じ決まり。
  const waits = (steps, uid) => STEPS.filter(n => clean(steps)[n]?.uid && steps[n].uid !== uid);
  const nextStatus = (steps, uid, from = 0) => { const n = waits(steps, uid).find(step => step > from); return n ? `step${n}` : 'done'; };
  // standing は、いま代理をしている人の番号。自分が出した申請は、代理でも確認できない。
  const isTurn = (item, uid, standing = []) => { const owner = item.steps?.[stepNow(item)]?.uid; return Boolean(stepNow(item)) && (owner === uid || (item.uid !== uid && standing.includes(owner))); };
  const afterDecision = (item, result) => result === 'ok' ? nextStatus(item.steps, item.uid, stepNow(item)) : result === 'return' ? 'returned' : 'rejected';
  const decisions = item => Object.entries(clean(item?.decisions)).map(([key, value]) => ({ ...value, round: Number(key.split('-')[0]), step: Number(key.split('-')[1]) })).sort((a, b) => a.at - b.at);
  // いまの回での、確認する人それぞれの状態。
  function route(item) {
    const past = decisions(item).filter(entry => entry.round === item.round), now = stepNow(item);
    return waits(item.steps, item.uid).map(n => ({ step: n, name: item.steps[n].name, uid: item.steps[n].uid, decision: past.find(entry => entry.step === n) || null, now: n === now }));
  }
  const fieldsOf = form => ({ fields: Object.fromEntries(parse(form?.fields).map((field, order) => [field.id, { ...field, options: Array.isArray(field.options) ? field.options : [], order, deletedAt: 0 }])) });

  root.WorkBoardOfficeCore = Object.freeze({ STEPS, LIMITS, CYCLES, STATUS, RESULTS, DAY, textOf, addDays, parse, rows, newest, bulletins, posted, hasRead, readers, periodOf, lastDay, periods, itemsOf, itemsIn, revise, restart, lastOf, progress, table, stepNow, waits, nextStatus, isTurn, afterDecision, decisions, route, fieldsOf });
})(globalThis);
