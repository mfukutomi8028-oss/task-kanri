// 掲示板・点検表・申請・部署間の依頼の読み書き。計算は office-core.js、画面は origin-bulletin.js・origin-checks.js・origin-apply.js。
// 掲示板と申請の書式は「開いている場所」と「全社」の2か所を読む。申請そのものは、部署が違う人も確認できるよう企業のルームに置く。
(function installOfficeStore(root) {
  'use strict';
  const core = root.WorkBoardOfficeCore, company = root.WorkBoardCompany, staff = root.WorkBoardPeople;
  if (!core || !company || root.WorkBoardOffice) return;
  const listeners = new Set(), clean = value => value && typeof value === 'object' ? value : {};
  let session = null, failed = false, timer = 0;
  // 続けて届いた変更は、1回の描き直しにまとめる。
  const emit = () => { if (!timer) timer = setTimeout(() => { timer = 0; for (const listener of listeners) listener(); }, 30); };
  const here = () => session.roomId, home = () => session.companyId, room = (id, child) => `roomsV2/${id}/${child}`;
  const enabled = () => Boolean(session?.account && !session.site && !session.outside) && company.kind() !== 'project';
  const sdk = () => session.sdk.database, at = path => sdk().ref(session.db, path);
  const read = async path => (await sdk().get(at(path))).val();
  const newId = () => sdk().push(at('id')).key;
  const rights = () => root.WorkBoardSession.current();
  // 企業が使うと決めている機能か。使わない機能は画面に出さず、許可の設定でも新しい書き込みを断る。
  // 契約したプランで使えない機能（barred）は、企業の設定にかかわらず使えない。
  const inPlan = key => barred[key] !== true;
  // 限定プロジェクトや、ログインを使わない端末だけの利用でも確かめられるよう、画面を出せるかとは分けて判定する。
  const stopped = key => off[key] === true || !inPlan(key);
  const uses = key => enabled() && !stopped(key);
  async function setFeature(key, use) {
    const label = root.WorkBoardRoutineCore.FEATURES[key];
    return write({ [room(home(), `access/off/${key}`)]: use ? null : true, ...await root.WorkBoardAudit.entry('member.feature', '全員', `${label}を${use ? '使う' : '使わない'}`, home()) });
  }
  // 全社に書けるか。部署を開いているときも、企業のルームでの自分の権限で決まる。
  const roleIn = place => place === here() ? rights().role : place === home() ? company.company().role : '';
  const may = (place, ...roles) => !rights().readOnly && roles.includes(roleIn(place));
  const canWrite = place => may(place, 'editor', 'admin'), canManage = place => may(place, 'admin');
  const placeName = place => place === home() ? '全社' : company.departments().find(item => item.id === place)?.name || 'この部署';
  const places = () => here() === home() ? [home()] : [here(), home()];

  async function write(changes) {
    try { await sdk().update(sdk().ref(session.db), changes); return { ok: true }; }
    catch (error) {
      console.warn('保存できませんでした', error);
      return { ok: false, error: /permission/i.test(`${error?.code || ''} ${error?.message || ''}`) ? 'refused' : 'network' };
    }
  }
  const watch = (target, receive) => sdk().onValue(target, value => { receive(value.val()); emit(); }, error => { console.warn('一部の内容を読めませんでした', error); failed = true; emit(); });
  const author = () => ({ by: session.user, uid: session.uid, at: sdk().serverTimestamp(), updatedAt: sdk().serverTimestamp() });

  // ---- 読み込み ------------------------------------------------------------
  const boards = {}, forms = {}, records = {}, stops = new Map(), papers = new Map(), sentStatus = new Map();
  const lent = new Map();
  let sheets = null, index = null, desks = null, sent = null, period = '', off = {}, barred = {};
  const today = () => core.textOf(new Date());
  function start() {
    if (!session.account || session.site || session.outside === 'support') return;
    watch(at(room(home(), 'access/off')), value => { off = clean(value); });
    watch(at(`companies/${home()}/plan/off`), value => { barred = clean(value); });
    if (!enabled()) return;
    const { query, orderByKey, orderByValue, orderByChild, limitToLast } = sdk();
    for (const place of places()) {
      watch(query(at(room(place, 'bulletins/items')), orderByKey(), limitToLast(200)), value => { boards[place] = { ...boards[place], items: value }; });
      watch(query(at(room(place, 'bulletins/reads')), orderByKey(), limitToLast(200)), value => { boards[place] = { ...boards[place], reads: value }; });
      watch(at(room(place, 'approvalForms')), value => { forms[place] = value; });
    }
    watch(at(room(here(), 'checks/sheets')), value => { sheets = core.rows(value).filter(item => item.title).sort((a, b) => a.at - b.at); followSheets(); });
    watch(query(at(room(home(), `approvals/index/${session.uid}`)), orderByValue(), limitToLast(100)), value => { index = Object.keys(clean(value)); followPapers(); });
    watch(at(room(home(), 'desks')), value => { desks = core.rows(value).sort((a, b) => String(a.name).localeCompare(String(b.name), 'ja')); });
    watch(query(at(room(home(), `sent/${session.uid}`)), orderByChild('at'), limitToLast(50)), value => { sent = core.rows(value).sort(core.newest); followSent(); });
    staff.subscribe(followLent); followLent();
    // 日付が変わると、点検の回も変わる。
    setInterval(() => { if (sheets && period !== today()) followSheets(); followLent(); }, 60000);
  }
  // 番号ごとに1つだけ見張る。一覧から外れたものは、見張りをやめる。
  function follow(kind, wanted, begin) {
    for (const [key, stop] of stops) if (key.startsWith(`${kind}:`) && !wanted.has(key.slice(kind.length + 1))) { stop(); stops.delete(key); }
    for (const id of wanted) if (!stops.has(`${kind}:${id}`)) stops.set(`${kind}:${id}`, begin(id));
  }
  function followSheets() {
    period = today();
    const wanted = new Set(sheets.filter(item => !item.stopped || item.stopped >= period).map(item => `${item.id}/${core.periodOf(item.cycle, period)}`));
    follow('now', wanted, key => { const [id, now] = key.split('/'); return watch(at(room(here(), `checks/records/${key}`)), value => { records[id] = { ...records[id], [now]: clean(value) }; }); });
  }
  // 不在の人の代理をしている間は、その人が確認する申請も見張る。
  function followLent() {
    const { query, orderByValue, limitToLast } = sdk(), wanted = new Set(staff.standingFor());
    for (const uid of lent.keys()) if (!wanted.has(uid)) lent.delete(uid);
    follow('lent', wanted, uid => watch(query(at(room(home(), `approvals/index/${uid}`)), orderByValue(), limitToLast(100)), value => { lent.set(uid, Object.keys(clean(value))); if (index) followPapers(); }));
    if (index) followPapers();
  }
  const followPapers = () => { const wanted = new Set([...index, ...[...lent.values()].flat()]); for (const id of papers.keys()) if (!wanted.has(id)) papers.delete(id); follow('paper', wanted, id => watch(at(room(home(), `approvals/items/${id}`)), value => { if (value) papers.set(id, { ...value, id }); else papers.delete(id); })); };
  const followSent = () => { const names = new Map(sent.map(item => [item.id, item.place])); follow('sent', new Set(names.keys()), id => watch(at(`intakeStatus/${names.get(id)}/${id}`), value => { sentStatus.set(id, clean(value)); })); };
  // 表に出す期間の記録。開いている点検表の分だけを読む。
  function showRange(id, from, to) {
    const key = `${id}/${from}/${to}`, { query, orderByKey, startAt, endAt } = sdk();
    follow('range', new Set([key]), () => watch(query(at(room(here(), `checks/records/${id}`)), orderByKey(), startAt(from), endAt(to)), value => { records[id] = { ...Object.fromEntries(Object.entries(clean(records[id])).filter(([key]) => key < from || key > to)), ...clean(value) }; }));
  }

  // ---- 掲示板 --------------------------------------------------------------
  const bulletins = () => places().flatMap(place => core.bulletins(boards[place]?.items).map(item => ({ ...item, place, placeName: placeName(place), read: item.uid === session.uid || core.hasRead(item, boards[place]?.reads, session.uid) }))).sort(core.newest);
  const unread = () => bulletins().filter(item => core.posted(item, today()) && !item.read);
  const people = async place => core.rows(await read(room(place, 'access/members'))).map(item => ({ uid: item.id, name: String(item.name || ''), role: item.role })).sort((a, b) => a.name.localeCompare(b.name, 'ja'));
  const readers = (item, list) => core.readers(item, boards[item.place]?.reads, list);
  const canChange = item => canWrite(item.place) && (item.uid === session.uid || roleIn(item.place) === 'admin');
  const saveBulletin = (place, item, { title, body, until, confirm }) => {
    const base = room(place, `bulletins/items/${item?.id || newId()}`), change = { title, body, until: until || null, confirm: confirm || null, updatedAt: sdk().serverTimestamp() };
    return write(item ? Object.fromEntries(Object.entries(change).map(([key, value]) => [`${base}/${key}`, value])) : { [base]: { ...author(), ...change } });
  };
  const removeBulletin = item => write({ [room(item.place, `bulletins/items/${item.id}`)]: null, [room(item.place, `bulletins/reads/${item.id}`)]: null });
  const markRead = item => write({ [room(item.place, `bulletins/reads/${item.id}/${session.uid}`)]: sdk().serverTimestamp() });

  // ---- 点検表 --------------------------------------------------------------
  const activeSheets = () => (sheets || []).filter(item => !item.stopped || item.stopped >= today());
  const recordsOf = id => records[id] || {};
  // いまの回で、まだ確かめていない点検表の数。平日の点検は、休みの日には数えない。
  const checksLeft = isHoliday => activeSheets().filter(item => item.start <= today() && core.periods(item.cycle, today(), today(), isHoliday).length && core.progress(item, core.periodOf(item.cycle, today()), recordsOf(item.id)[core.periodOf(item.cycle, today())]).left > 0).length;
  const itemId = () => Math.random().toString(36).slice(2, 10);
  function saveSheet(sheet, { title, cycle, start, lines }) {
    const id = sheet?.id || newId(), next = JSON.stringify(core.revise(sheet ? core.itemsOf(sheet) : [], lines, core.periodOf(sheet?.cycle || cycle, today()), itemId));
    const base = room(here(), `checks/sheets/${id}`), change = { title, items: next, updatedAt: sdk().serverTimestamp() };
    return write(sheet ? Object.fromEntries(Object.entries(change).map(([key, value]) => [`${base}/${key}`, value])) : { [base]: { ...author(), ...change, cycle, start } }).then(result => ({ ...result, id }));
  }
  const stopSheet = (sheet, stopped) => write({ [room(here(), `checks/sheets/${sheet.id}/stopped`)]: stopped ? today() : null, ...(stopped ? {} : { [room(here(), `checks/sheets/${sheet.id}/items`)]: JSON.stringify(core.restart(sheet, today(), itemId)) }), [room(here(), `checks/sheets/${sheet.id}/updatedAt`)]: sdk().serverTimestamp() });
  const removeSheet = sheet => write({ [room(here(), `checks/sheets/${sheet.id}`)]: null });
  const mark = (sheet, now, items, value) => write(Object.fromEntries(items.map(id => [room(here(), `checks/records/${sheet.id}/${now}/${id}`), value && { result: value.result, ...(value.note ? { note: value.note } : {}), by: session.user, uid: session.uid, at: sdk().serverTimestamp() }])));

  // ---- 申請 ----------------------------------------------------------------
  const formList = () => places().flatMap(place => core.rows(forms[place]).filter(item => item.title).map(item => ({ ...item, place, placeName: placeName(place) }))).sort((a, b) => a.title.localeCompare(b.title, 'ja'));
  function saveForm(place, form, { title, description, fields, steps }) {
    const base = room(place, `approvalForms/${form?.id || newId()}`), change = { title, description: description || null, fields: JSON.stringify(fields), updatedAt: sdk().serverTimestamp(), steps: Object.fromEntries(steps.map((person, n) => [n + 1, { uid: person.uid, name: person.name }])) };
    return write(form ? Object.fromEntries(Object.entries(change).map(([key, value]) => [`${base}/${key}`, value])) : { [base]: { ...author(), ...change } });
  }
  const stopForm = (form, stopped) => write({ [room(form.place, `approvalForms/${form.id}/stopped`)]: stopped || null, [room(form.place, `approvalForms/${form.id}/updatedAt`)]: sdk().serverTimestamp() });
  const removeForm = form => write({ [room(form.place, `approvalForms/${form.id}`)]: null });
  const isTurn = item => core.isTurn(item, session.uid, [...lent.keys()]);
  // 代理で読めるもののうち、自分の番でないものは出さない。
  const paperList = () => [...papers.values()].filter(item => index?.includes(item.id) || isTurn(item)).sort((a, b) => b.sentAt - a.sentAt);
  const turns = () => paperList().filter(isTurn);
  const paperPath = (id, child = '') => room(home(), `approvals/items/${id}${child && `/${child}`}`), indexPath = (uid, id) => room(home(), `approvals/index/${uid}/${id}`);
  async function send(form, { title, content }) {
    // 確認する人の名前は、登録のあとに変わることがある。いまの名前で出す。
    const list = new Map((await people(home())).map(item => [item.uid, item.name])), stamp = sdk().serverTimestamp(), id = newId();
    const steps = Object.fromEntries(Object.entries(form.steps).map(([n, person]) => [n, { uid: person.uid, name: list.get(person.uid) }]));
    if (Object.values(steps).some(person => !person.name)) return { ok: false, error: 'left' };
    const status = core.nextStatus(steps, session.uid);
    if (status === 'done') return { ok: false, error: 'alone' };
    return write({ [paperPath(id)]: { form: form.id, place: form.place, title, content: JSON.stringify(content), by: session.user, uid: session.uid, at: stamp, sentAt: stamp, round: 1, status, steps },
      ...Object.fromEntries([session.uid, ...Object.values(steps).map(person => person.uid)].map(uid => [indexPath(uid, id), stamp])) });
  }
  const resend = (item, { title, content }) => write({ [paperPath(item.id, 'title')]: title, [paperPath(item.id, 'content')]: JSON.stringify(content), [paperPath(item.id, 'sentAt')]: sdk().serverTimestamp(), [paperPath(item.id, 'round')]: item.round + 1, [paperPath(item.id, 'status')]: core.nextStatus(item.steps, item.uid) });
  const withdraw = item => write({ [paperPath(item.id, 'status')]: 'withdrawn' });
  const decide = (item, result, comment) => { const owner = item.steps[core.stepNow(item)]; return write({ [paperPath(item.id, `decisions/${item.round}-${core.stepNow(item)}`)]: { result, by: session.user, uid: session.uid, at: sdk().serverTimestamp(), ...(owner.uid === session.uid ? {} : { for: owner.name }), ...(comment ? { comment } : {}) }, [paperPath(item.id, 'status')]: core.afterDecision(item, result) }); };
  // 企業の管理者が、これから確認する人を替える。前の人がほかの順番にも入っているときは、読めるままにする。
  async function replaceStep(item, step, person) {
    const before = item.steps[step].uid, stays = before === item.uid || core.STEPS.some(n => n !== step && item.steps[n]?.uid === before);
    return write({ [paperPath(item.id, `steps/${step}`)]: { uid: person.uid, name: person.name }, [indexPath(person.uid, item.id)]: item.at, ...(stays || before === person.uid ? {} : { [indexPath(before, item.id)]: null }) });
  }
  // 企業の管理者が見る、すべての申請。押したときにだけ読む。
  async function allPapers() {
    const { query, orderByChild, limitToLast, get } = sdk();
    return core.rows((await get(query(at(room(home(), 'approvals/items')), orderByChild('at'), limitToLast(300)))).val()).sort(core.newest);
  }

  // ---- 部署間の依頼 ----------------------------------------------------------
  const otherDesks = () => (desks || []).filter(item => item.id !== here());
  const myDesk = () => (desks || []).find(item => item.id === here()) || null;
  const saveDesk = note => write({ [room(home(), `desks/${here()}`)]: note === null ? null : { name: placeName(here()).slice(0, 30), ...(note ? { note } : {}), at: sdk().serverTimestamp() } });
  const intakeId = () => Array.from(crypto.getRandomValues(new Uint8Array(28)), value => 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789'[value % 53]).join('');
  function ask(desk, { title, body, due }) {
    const id = intakeId(), stamp = sdk().serverTimestamp(), from = here() === home() ? '' : placeName(here());
    return write({ [room(desk.id, `intake/${id}`)]: { form: 'internal', from: session.uid, company: home(), title, body, name: session.user, ...(from ? { dept: from.slice(0, 40) } : {}), ...(due ? { due } : {}), status: 'new', createdAt: stamp },
      [`intakeStatus/${desk.id}/${id}`]: { status: 'new', updatedAt: stamp }, [room(home(), `sent/${session.uid}/${id}`)]: { place: desk.id, name: desk.name, title, at: stamp } });
  }
  const sentList = () => (sent || []).map(item => ({ ...item, state: sentStatus.get(item.id) || {} }));
  const removeSent = item => write({ [room(home(), `sent/${session.uid}/${item.id}`)]: null });

  const ready = Promise.all([Promise.resolve(root.WorkBoardSession?.ready), company.ready, staff.ready]).then(([value]) => { session = value || { account: false }; start(); });
  root.WorkBoardOffice = Object.freeze({
    ready, enabled, failed: () => failed, loaded: name => ({ bulletins: boards[here()]?.items !== undefined, checks: sheets !== null, papers: index !== null && desks !== null })[name],
    uses, stopped, inPlan, setFeature, io: { room, at, read, write, watch, follow, newId, author, sdk },
    here, home, uid: () => session.uid, user: () => session.user, today, places, placeName, canWrite, canManage, canCheck: () => may(here(), 'contributor', 'editor', 'admin'), canSend: () => !rights().readOnly, people,
    bulletins, unread, readers, canChange, saveBulletin, removeBulletin, markRead,
    sheets: () => sheets || [], activeSheets, recordsOf, checksLeft, showRange, saveSheet, stopSheet, removeSheet, mark,
    forms: formList, saveForm, stopForm, removeForm, papers: paperList, isTurn, turns, send, resend, withdraw, decide, replaceStep, allPapers,
    desks: otherDesks, myDesk, saveDesk, ask, sent: sentList, removeSent,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); }
  });
})(window);
