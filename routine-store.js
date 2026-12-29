// 予約・当番表・会議の記録・台帳・受付の案内・自動のきまりの読み書き。計算は routine-core.js。
// 予約は企業のルームに置き、どの部署からも同じ空きを見る。ほかは、開いている場所（全社か部署）に置く。
(function installRoutineStore(root) {
  'use strict';
  const office = root.WorkBoardOffice, core = root.WorkBoardRoutineCore, officeCore = root.WorkBoardOfficeCore;
  if (!office || !core || root.WorkBoardRoutine) return;
  const { room, at, read, write, watch, follow, newId, author, sdk } = office.io;
  const clean = value => value && typeof value === 'object' ? value : {};
  const MEETINGS = 100;
  let resources = null, duties = null, meetings = null, near = null, any = false, ledger = null, reception = null, rules = [], openedLedger = false;
  const turns = {}, swaps = {}, slots = {};
  const here = child => room(office.here(), child), home = child => room(office.home(), child), stamp = () => sdk().serverTimestamp();
  const patch = (base, change) => Object.fromEntries(Object.entries(change).map(([key, value]) => [`${base}/${key}`, value]));

  function start() {
    if (!office.enabled()) return;
    const { query, orderByChild, limitToLast, limitToFirst, endAt, orderByKey } = sdk();
    watch(at(home('bookings/resources')), value => { resources = officeCore.rows(value).filter(item => item.title).sort((a, b) => a.title.localeCompare(b.title, 'ja')); });
    watch(at(here('duties/sheets')), value => { duties = officeCore.rows(value).filter(item => item.title).map(item => ({ ...item, people: officeCore.parse(item.people).filter(person => person.uid) })).sort((a, b) => a.at - b.at); followDuties(); });
    watch(query(at(here('meetings')), orderByChild('day'), limitToLast(MEETINGS)), value => { meetings = officeCore.rows(value).filter(item => item.title).sort((a, b) => b.day.localeCompare(a.day) || b.at - a.at); });
    // 台帳は、期限の近いものだけをはじめから読む。全部は、台帳の画面を開いたときに読む。
    watch(query(at(here('ledger')), orderByKey(), limitToFirst(1)), value => { any = Boolean(value); });
    watch(query(at(here('ledger')), orderByChild('alert'), sdk().startAt('2'), endAt(office.today())), value => { near = officeCore.rows(value); });
    watch(at(here('reception')), value => { reception = clean(value); });
    watch(at(here('automation')), value => { rules = core.rulesOf(value); });
  }
  function openLedger() {
    if (openedLedger || !office.enabled()) return;
    openedLedger = true;
    watch(at(here('ledger')), value => { ledger = officeCore.rows(value).filter(item => item.title); });
  }

  // ---- 予約 ----------------------------------------------------------------
  // 開いている日の分だけを見張る。
  const showDays = days => follow('booking', new Set((resources || []).flatMap(item => days.map(day => `${item.id}/${day}`))), key => watch(at(home(`bookings/slots/${key}`)), value => { slots[key] = clean(value); }));
  const dayOf = (id, day) => slots[`${id}/${day}`];
  const saveResource = (item, { title, note }) => write(item ? patch(home(`bookings/resources/${item.id}`), { title, note: note || null, updatedAt: stamp() }) : { [home(`bookings/resources/${newId()}`)]: { title, ...(note ? { note } : {}), at: stamp(), updatedAt: stamp() } });
  const stopResource = (item, stopped) => write(patch(home(`bookings/resources/${item.id}`), { stopped: stopped || null, updatedAt: stamp() }));
  const removeResource = item => write({ [home(`bookings/resources/${item.id}`)]: null });
  // 予約する前に、いまの空きを読み直す。同時に押されたときは、許可の設定があとの人を断る。
  async function book(id, days, from, to, title) {
    const taken = [];
    try { await Promise.all(days.map(async day => { const found = core.clash(await read(home(`bookings/slots/${id}/${day}`)), from, to); if (found.length) taken.push({ day, item: found[0] }); })); }
    catch (error) { console.warn('空きを確かめられませんでした', error); return { ok: false, error: 'network' }; }
    if (taken.length) return { ok: false, error: 'taken', taken: taken.sort((a, b) => a.day.localeCompare(b.day)) };
    const changes = {};
    for (const day of days) { const key = newId(); for (let n = from; n < to; n += 1) changes[home(`bookings/slots/${id}/${day}/${core.slotKey(n)}`)] = { id: key, title, by: office.user(), uid: office.uid(), at: stamp() }; }
    return write(changes);
  }
  const unbook = (id, day, item) => write(Object.fromEntries(Array.from({ length: item.to - item.from }, (_, n) => [home(`bookings/slots/${id}/${day}/${core.slotKey(item.from + n)}`), null])));

  // ---- 当番表 --------------------------------------------------------------
  let shown = { from: '', to: '' };
  // 今日の当番は、はじめから読む。表に出す期間は、画面を開いたときに足す。
  function followDuties() {
    const { query, orderByKey, startAt, endAt } = sdk(), today = office.today(), month = today.slice(0, 7);
    const from = [shown.from, officeCore.addDays(today, -7)].filter(Boolean).sort()[0], to = [shown.to, `${month}-31`].sort().at(-1), wanted = new Set((duties || []).filter(item => !item.stopped).map(item => `${item.id}/${from}/${to}`));
    follow('duty', wanted, key => { const [id] = key.split('/'); return watch(query(at(here(`duties/turns/${id}`)), orderByKey(), startAt(from.slice(0, 7)), endAt(to)), value => { turns[id] = clean(value); }); });
    follow('swap', new Set([...wanted].map(key => key.split('/')[0])), id => watch(at(here(`duties/swaps/${id}`)), value => { swaps[id] = clean(value); }));
  }
  function showDuties(from, to) { if (shown.from === from && shown.to === to) return; shown = { from, to }; followDuties(); }
  const person = value => ({ uid: value.uid, name: value.name });
  const saveDuty = (item, { title, cycle, people, note }) => {
    const id = item?.id || newId(), change = { title, people: JSON.stringify(people.map(person)), note: note || null, updatedAt: stamp() };
    return write(item ? patch(here(`duties/sheets/${id}`), change) : { [here(`duties/sheets/${id}`)]: { ...author(), ...change, cycle } }).then(result => ({ ...result, id }));
  };
  const stopDuty = (item, stopped) => write(patch(here(`duties/sheets/${item.id}`), { stopped: stopped || null, updatedAt: stamp() }));
  const removeDuty = item => write({ [here(`duties/sheets/${item.id}`)]: null, [here(`duties/turns/${item.id}`)]: null, [here(`duties/swaps/${item.id}`)]: null });
  // 割り当てを変えると、その回の交代の依頼は無くなる。
  const setTurns = (id, changes) => write(Object.fromEntries(Object.entries(changes).flatMap(([period, value]) => [[here(`duties/turns/${id}/${period}`), value && person(value)], ...(swaps[id]?.[period] ? [[here(`duties/swaps/${id}/${period}`), null]] : [])])));
  const askSwap = (id, period, to, note) => write({ [here(`duties/swaps/${id}/${period}`)]: { from: office.uid(), fromName: office.user(), to: to.uid, toName: to.name, at: stamp(), ...(note ? { note } : {}) } });
  const endSwap = (id, period) => write({ [here(`duties/swaps/${id}/${period}`)]: null });
  const takeSwap = (id, period) => write({ [here(`duties/turns/${id}/${period}`)]: { uid: office.uid(), name: office.user() }, [here(`duties/swaps/${id}/${period}`)]: null });
  const activeDuties = () => office.uses('duty') ? (duties || []).filter(item => !item.stopped) : [];
  // 自分に頼まれている交代。
  const asked = () => activeDuties().flatMap(sheet => Object.entries(clean(swaps[sheet.id])).filter(([, item]) => item.to === office.uid()).map(([period, item]) => ({ sheet, period, ...item })));
  const lastBefore = async (id, period) => { const { get, query, orderByKey, endBefore, limitToLast } = sdk(); return Object.values(clean((await get(query(at(here(`duties/turns/${id}`)), orderByKey(), endBefore(period), limitToLast(1)))).val()))[0]?.uid || ''; };

  // ---- 会議の記録・台帳 --------------------------------------------------------
  // 版の番号が続くときだけ保存できる。ほかの人が先に変えていたら断られ、入力は画面に残る。
  function saveRecord(kind, item, change) {
    const id = item?.id || newId(), base = here(`${kind}/${id}`), next = { ...change, revision: (item?.revision || 0) + 1, updatedAt: stamp() };
    return write(item ? patch(base, next) : { [base]: { ...author(), ...Object.fromEntries(Object.entries(next).filter(([, value]) => value !== null)) } }).then(result => ({ ...result, id }));
  }
  const removeRecord = (kind, item) => write({ [here(`${kind}/${item.id}`)]: null });
  const saveLedger = (item, change) => saveRecord('ledger', item, { ...change, alert: core.alertOf({ ...item, ...change }) });
  const nearLedger = () => office.uses('ledger') ? (near || []).filter(item => core.isNear(item, office.today())) : [];

  // ---- 受付の案内 ------------------------------------------------------------
  const promise = () => core.promise(reception?.promise), faq = () => core.faq(reception?.faq);
  const saveReception = change => write({ ...patch(here('reception'), { ...change, by: office.user(), at: stamp() }) });
  // 依頼する先の部署の案内。選んだときにだけ読む。
  const receptionOf = async board => { try { const value = clean(await read(room(board, 'reception'))); return { promise: core.promise(value.promise), faq: core.faq(value.faq) }; } catch { return { promise: null, faq: [] }; } };

  // ---- 自動のきまり ----------------------------------------------------------
  const saveRule = (item, { when, value, project, days, tell, assign }) => {
    const change = { when, value: value || null, project: project || null, days: when === 'overdue' ? days : null, tell: tell.length ? Object.fromEntries(tell.map((uid, n) => [n, uid])) : null, assign: assign || null, updatedAt: stamp() };
    return write(item ? patch(here(`automation/${item.id}`), change) : { [here(`automation/${newId()}`)]: { ...author(), ...change } });
  };
  const removeRule = item => write({ [here(`automation/${item.id}`)]: null });

  office.ready.then(start);
  root.WorkBoardRoutine = Object.freeze({
    loaded: name => ({ bookings: resources !== null, duty: duties !== null, meetings: meetings !== null, ledger: ledger !== null, reception: reception !== null })[name],
    resources: () => resources || [], showDays, dayOf, saveResource, stopResource, removeResource, book, unbook,
    duties: () => duties || [], activeDuties, turnsOf: id => turns[id] || {}, swapsOf: id => swaps[id] || {}, showDuties, saveDuty, stopDuty, removeDuty, setTurns, askSwap, endSwap, takeSwap, asked, lastBefore,
    meetings: () => meetings || [], saveMeeting: (item, change) => saveRecord('meetings', item, change), removeMeeting: item => removeRecord('meetings', item),
    openLedger, ledger: () => ledger || [], hasLedger: () => any, nearLedger, saveLedger, removeLedger: item => removeRecord('ledger', item),
    promise, faq, isPublic: () => reception?.public === true, saveReception, receptionOf,
    rules: () => rules, saveRule, removeRule, subscribe: office.subscribe
  });
})(window);
