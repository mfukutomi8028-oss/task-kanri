// 企業（1つのルーム）と、その中の部署の読み書き。計算は company-core.js、画面は origin-departments.js と board-account.js。
// 部署は、ボードと同じ形の別の場所（roomsV2/d-…）を1つ使う。入っていない人に見せないことは、許可の設定が守る。
(function installCompanyStore(root) {
  'use strict';
  const core = root.WorkBoardCompanyCore, work = root.WorkBoardCompanyWorkCore;
  if (!core || !work || root.WorkBoardCompany) return;
  const listeners = new Set(), emit = () => { for (const listener of listeners) listener(); };
  const clean = value => value && typeof value === 'object' ? value : {};
  const base = id => `roomsV2/${id}`, access = (id, child) => `${base(id)}/access/${child}`;
  const byName = (a, b) => a.name.localeCompare(b.name, 'ja');
  let session = null, state = 'loading', loadedAt = 0, departments = [], company = { name: '', role: '', registered: false }, notices = [];

  const read = async path => { const { ref, get } = session.sdk.database; return (await get(ref(session.db, path))).val(); };
  // メンバーか部署が変わったことを、会話の参加者をそろえる側（origin-modern-v372.js）へ知らせる。
  const peopleChanged = () => root.dispatchEvent(new CustomEvent('workboard-people-changed'));
  const write = async changes => { const { ref, update } = session.sdk.database; await update(ref(session.db), changes); peopleChanged(); };
  const tried = (work, fallback = null) => work.catch(() => fallback);
  const failure = error => {
    console.warn('部署の変更を保存できませんでした', error);
    return { ok: false, error: /permission/i.test(`${error?.code || ''} ${error?.message || ''}`) ? 'conflict' : 'network' };
  };
  const isCompanyAdmin = () => company.role === 'admin';
  const kind = () => core.kindOf(session?.roomId);
  const today = () => core.dateOf(Date.now());

  // 左メニューに出す場所と、そこでの自分の担当。担当の件名は、自分が入っている場所の分だけを読む。
  const TASKS_SHOWN = 50;
  async function summary(id) {
    const { ref, get, query, orderByChild, equalTo } = session.sdk.database, shared = `${base(id)}/shared`;
    const [name, mine] = await Promise.all([read(`${shared}/meta/roomName`), get(query(ref(session.db, `${shared}/tasks`), orderByChild('assignee'), equalTo(session.user))).then(value => work.myTasks(value.val()))]);
    // 開始日がまだ来ていない「予約」のタスクは、その場所の画面と同じく、進行中に数えない。
    const starts = id === session.roomId ? [] : await Promise.all(mine.slice(0, TASKS_SHOWN).map(task => tried(read(`${shared}/taskStarts/${task.id}/date`))));
    return { id, name: String(name || ''), due: mine.filter(task => task.due && task.due <= today()).length, tasks: mine.filter((task, at) => !(starts[at] > today())) };
  }
  async function load() {
    if (!session.account || session.site) { state = 'off'; return emit(); }
    // 社外の人と代理確認は、企業のほかの場所や名簿を読めない。
    if (session.outside) { company = { ...company, trialEnd: await tried(read(`companies/${session.companyId}/trialEnd`)) }; state = 'off'; return emit(); }
    try {
      const home = session.companyId, [boards, role] = await Promise.all([read(`userBoards/${session.uid}`), read(access(home, `members/${session.uid}/role`))]);
      company = { ...company, role: String(role || '') };
      const own = child => isCompanyAdmin() ? tried(read(`companies/${home}/${child}`)) : null;
      const [plan, request, answer, trialEnd, directory, here, reviewed, closing] = await Promise.all([own('plan'), own('request'), own('answer'), tried(read(`companies/${home}/trialEnd`)), isCompanyAdmin() ? tried(read(access(home, 'departments'))) : null, summary(home), own('review'), own('closing')]);
      const started = Object.values(clean(directory)).map(item => Number(item.createdAt)).filter(Boolean);
      company = { ...company, name: here.name, due: here.due, tasks: here.tasks, registered: Boolean(plan), plan, request, answer, trialEnd, closing, reviewed, review: work.review(reviewed, started.length ? Math.min(...started) : 0) };
      const found = await Promise.all(Object.keys(clean(boards)).filter(id => core.kindOf(id) === 'department').map(async id => {
        try {
          const origin = await read(access(id, 'origin'));
          if (origin?.company !== home) return null;
          const [item, mine, parent] = await Promise.all([summary(id), read(access(id, `members/${session.uid}/role`)), tried(read(access(home, `departments/${id}/parent`)))]);
          return { ...item, parent: parent || '', name: directory?.[id]?.name || item.name || '部署', role: mine, archived: Boolean(directory?.[id]?.archivedAt) };
        } catch (error) { console.warn('部署を読めませんでした', error); return null; }
      }));
      departments = core.tree(found.filter(Boolean).sort(byName));
      state = 'ready'; loadedAt = Date.now();
    } catch (error) { console.warn('部署の一覧を読めませんでした', error); state = 'error'; }
    emit();
  }
  // 全企業へのお知らせと、この企業へのお知らせ。1日に1回だけ、使われたことを残す（だれが使ったかは残さない）。
  async function watch() {
    if (!session.account || session.site || session.outside) return;
    const { ref, onValue, set, serverTimestamp } = session.sdk.database, latest = {};
    const receive = key => value => { latest[key] = value.val(); notices = ['site', 'company'].map(name => latest[name]).filter(item => core.noticeOpen(item)); emit(); };
    onValue(ref(session.db, 'siteNotice'), receive('site'), () => {});
    onValue(ref(session.db, `companies/${session.companyId}/notice`), receive('company'), () => {});
    const key = `work-board-company-used:${session.companyId}`;
    try {
      if (root.localStorage.getItem(key) === today()) return;
      root.localStorage.setItem(key, today());
    } catch { return; }
    // ほかの人がすでに残していれば断られる。それで足りる。
    await set(ref(session.db, `companies/${session.companyId}/lastUsed`), serverTimestamp()).catch(() => {});
  }
  // 開いたままの画面に戻ったとき、ほかの場所の件数が古ければ読み直す。
  root.document?.addEventListener('visibilitychange', () => { if (!root.document.hidden && state === 'ready' && Date.now() - loadedAt > 5 * 60000) void load(); });
  const ready = Promise.resolve(root.WorkBoardSession?.ready).then(value => { session = value || { account: false }; void watch(); return load(); });

  // ---- 企業の人数 ----
  async function capacity() {
    const [plan, seats] = await Promise.all([read(`companies/${session.companyId}/plan`), read(access(session.companyId, 'seats'))]);
    return { plan, seats: clean(seats), used: core.used(seats) };
  }
  const seatBase = () => access(session.companyId, 'seats');
  // 新しい人・招待に席を割り当てる分。1人でも足りなければ、だれにも割り当てない。登録前のルームでは席を使わない。
  async function takeSeats(ids) {
    const { plan, seats, used } = await capacity();
    if (!plan) return { seats: ids.map(() => 0), changes: {} };
    const next = { ...seats }, taken = [];
    for (const id of ids) {
      const seat = core.nextSeat(next, plan.seats);
      if (!seat) return { full: true, limit: plan.seats, used };
      next[`s${seat}`] = id; taken.push(seat);
    }
    return { seats: taken, changes: Object.fromEntries(ids.map((id, at) => [`${seatBase()}/s${taken[at]}`, id])) };
  }
  async function freeSeats(ids) {
    const { plan, seats } = await capacity();
    if (!plan) return {};
    const invites = clean(await read(access(session.companyId, 'invites')));
    return core.release(seats, ids, seatBase(), id => access(session.companyId, `${invites[id] ? 'invites' : 'members'}/${id}/seat`));
  }

  // 人数や部署数を増やす申し込み。承認するまで上限は変わらない。wanted が空なら取り下げる。
  async function requestPlan(wanted) {
    const { serverTimestamp } = session.sdk.database, at = `companies/${session.companyId}/request`;
    try {
      await write({ [at]: wanted ? { seats: wanted.seats, departments: wanted.departments, by: session.user, at: serverTimestamp(), ...(wanted.note ? { note: wanted.note } : {}) } : null,
        ...await audited(wanted ? 'company.request' : 'company.withdraw', wanted ? `${wanted.seats}人・${wanted.departments}部署` : '取り下げ') });
      await load();
      return { ok: true };
    } catch (error) { return failure(error); }
  }

  // 権限を見直した記録。次の見直しの時期は、ここから数える。
  async function reviewed(detail) {
    try {
      await write({ [`companies/${session.companyId}/review`]: { at: session.sdk.database.serverTimestamp(), by: session.user }, ...await audited('member.review', '権限と部署', detail) });
      await load();
      return { ok: true };
    } catch (error) { return failure(error); }
  }

  // 解約の手続き中に、企業の管理者が控えを受け取ったことを残す。
  async function copied() {
    try { await write({ [`companies/${session.companyId}/closing/copiedAt`]: session.sdk.database.serverTimestamp() }); await load(); return { ok: true }; } catch (error) { return failure(error); }
  }

  // 企業のすべての場所と名前。全社が先頭。
  async function everywhere() {
    const names = new Map(departments.map(item => [item.id, item.name]));
    const all = [{ id: session.companyId, kind: 'company', members: clean(await read(access(session.companyId, 'members'))) }, ...await places()];
    return Promise.all(all.map(async place => ({ ...place, archived: departments.some(item => item.id === place.id && item.archived), name: String((place.kind === 'company' ? '全社' : names.get(place.id) || await tried(read(`${base(place.id)}/shared/meta/roomName`))) || (place.kind === 'project' ? '限定プロジェクト' : '部署')) })));
  }
  // ---- 引き継ぎ ----
  // 企業のすべての場所から、その人が担当している、まだ終わっていない仕事を集める。
  async function openWork(person) {
    const { ref, get, query, orderByChild, equalTo } = session.sdk.database;
    const own = async (id, child) => (await get(query(ref(session.db, `${base(id)}/shared/${child}`), orderByChild('assignee'), equalTo(person)))).val();
    const found = await Promise.all((await everywhere()).map(async place => {
      const [tasks, schedules] = await Promise.all([own(place.id, 'tasks'), own(place.id, 'schedules')]);
      return { ...place, ...work.openWork(tasks, schedules, person) };
    }));
    return found.filter(place => place.tasks.length || place.schedules.length);
  }
  // 1件ずつ、いまの担当を確かめてから渡す。途中で止まっても、もう一度行えば残りから続く。
  async function handOver(items, from, to) {
    const { ref, push, runTransaction } = session.sdk.database, count = kind => items.filter(item => item.kind === kind).length;
    try { await write(await audited('member.handover', `${from}→${to}`, `タスク${count('tasks')}件・予定${count('schedules')}件`)); } catch (error) { return { ...failure(error), done: 0 }; }
    let done = 0, skipped = 0, failed = 0;
    const move = async item => {
      const target = ref(session.db, `${base(item.place)}/shared/${item.kind}/${item.id}`);
      try {
        const id = push(target).key;
        const result = await runTransaction(target, now => now === null ? null : work.handed(now, { from, to, by: session.user, id, now: Date.now() }) || undefined);
        if (result.committed && result.snapshot.val()?.assignee === to) done += 1; else skipped += 1;
      } catch (error) { console.warn('引き継げない項目がありました', error); failed += 1; }
    };
    for (let at = 0; at < items.length; at += 10) await Promise.all(items.slice(at, at + 10).map(move));
    void load();
    return { ok: !failed, done, skipped, failed };
  }

  // 利用を停止した人。新しい順。
  async function stoppedPeople() {
    const home = session.companyId, [audit, logins, members] = await Promise.all([read(`${base(home)}/audit`), read(access(home, 'logins')), read(access(home, 'members'))]);
    return root.WorkBoardPersonDataCore.stopped(audit, logins, members);
  }

  // ---- 部署ごとの状況 ----
  // 企業の管理者だけが使う。必要な分だけを読むため、終わっていないタスクと、最近終わったタスクに分けて取り出す。
  async function overview() {
    const { ref, get, query, orderByChild, startAt, endAt } = session.sdk.database, now = Date.now();
    const tasks = async (id, range) => (await get(query(ref(session.db, `${base(id)}/shared/tasks`), orderByChild('completedAt'), range))).val();
    const rows = await Promise.all([{ id: session.companyId, name: '全社' }, ...departments.filter(item => !item.archived)].map(async ({ id, name }) => {
      const [open, done] = await Promise.all([tasks(id, endAt(0)), tasks(id, startAt(work.overviewFrom(now)))]);
      return { id, name, ...work.overview(open, done, today(), now) };
    }));
    return { rows, total: work.sum(rows), at: now };
  }

  // ---- 部署 ----
  // 企業の管理者が見られる、部署と限定プロジェクトのすべて。部署の管理者のときは、自分が入っている分。
  async function places() {
    const ids = Object.keys(clean(await read(`userBoards/${session.uid}`))).filter(id => core.kindOf(id) !== 'company');
    const directory = isCompanyAdmin() ? Object.keys(clean(await read(access(session.companyId, 'departments')))) : [];
    const found = await Promise.all([...new Set([...ids, ...directory])].map(async id => {
      const [origin, members] = await Promise.all([tried(read(access(id, 'origin'))), tried(read(access(id, 'members')))]);
      return origin && (origin.company || origin.from) === session.companyId ? { id, kind: core.kindOf(id), from: origin.from, members: clean(members) } : null;
    }));
    return found.filter(Boolean);
  }
  const membersOf = async id => Object.keys(clean(await read(access(id, 'members'))));
  const follow = async (uid, member, was) => core.follow(await places(), uid, member, was);

  // 部署の場所を用意する。まだ中身は無い。作った人だけが入った状態で返す。
  async function open(name) {
    const home = session.companyId, { serverTimestamp } = session.sdk.database;
    const [plan, slots, members] = await Promise.all([read(`companies/${home}/plan`), read(access(home, 'departmentSlots')), read(access(home, 'members'))]);
    if (!plan) return { ok: false, error: 'unregistered' };
    const slot = core.nextSeat(slots, plan.departments), id = core.departmentId();
    if (!slot) return { ok: false, error: 'department-limit', limit: plan.departments };
    await write({
      [access(home, `departments/${id}`)]: { name, slot, createdAt: serverTimestamp() }, [access(home, `departmentSlots/s${slot}`)]: id,
      [access(id, 'origin')]: { from: home, by: session.uid, company: home }, [access(id, `members/${session.uid}`)]: { role: 'admin', name: members[session.uid].name }, [`userBoards/${session.uid}/${id}`]: true
    });
    return { ok: true, id, members: clean(members) };
  }
  // 企業の管理者の操作は企業の記録へ、部署の管理者の操作はその部署の記録へ残す。
  const audited = (action, target, detail, department) => root.WorkBoardAudit.entry(action, target, detail, isCompanyAdmin() ? session.companyId : department);
  // 作りかけの部署を片付ける。中身が無いときだけ、一覧から消せる。
  async function discard(id) {
    const [slots, members] = await Promise.all([read(access(session.companyId, 'departmentSlots')), read(access(id, 'members'))]);
    // 場所を丸ごと消せるのは、管理者がこの印を付けてから2分の間だけ。
    await write({ [access(id, `moving/${session.uid}`)]: session.sdk.database.serverTimestamp() });
    await write({ [`${base(id)}/shared`]: null, [access(session.companyId, `departments/${id}`)]: null, ...core.release(slots, [id], access(session.companyId, 'departmentSlots'), other => access(session.companyId, `departments/${other}/slot`)),
      ...Object.fromEntries(Object.keys(clean(members)).map(uid => [`userBoards/${uid}/${id}`, null])) });
  }
  // 企業の管理者を、部署にもそろえる。作成の途中で通信が切れたときも、次に開いたときに直る。
  const adminsFor = (members, place) => Object.entries(members).filter(([uid, item]) => item.role === 'admin' && place.members[uid]?.role !== 'admin');
  const withAdmins = (id, members) => Object.assign({}, ...Object.entries(members).filter(([uid, item]) => item.role === 'admin' && uid !== session.uid).map(([uid, item]) => core.assign([], id, uid, { role: 'admin', name: item.name })));
  // source は、分類や状態を写す元の場所。copies が真なら、プロジェクトのひな形・点検表・申請の書式も写す。
  async function create(name, { source = session.companyId, copies = false } = {}) {
    if (!isCompanyAdmin()) return { ok: false, error: 'permission-denied' };
    let started = '';
    try {
      const made = await open(name);
      if (!made.ok) return made;
      started = made.id;
      const { id, members } = made, admins = Object.entries(members).filter(([, item]) => item.role === 'admin');
      const meta = await read(`${base(source)}/shared/meta`);
      await write({ [`${base(id)}/shared/meta`]: root.WorkBoardProjectPrivacyCore.firstMeta(meta, { name, users: admins.map(([, item]) => item.name) }), ...(copies ? await setup(source, id, clean(members)) : {}), ...withAdmins(id, members), ...await audited('department.create', name) });
      await load();
      return { ok: true, id };
    } catch (error) {
      if (started) await discard(started).catch(cause => console.warn('作りかけの部署を片付けられませんでした', cause));
      return failure(error);
    }
  }
  // ひな形にする部署から写すもの。中の記録（タスク、点検の結果、出された申請）は写さない。
  async function setup(source, id, members) {
    const [templates, sheets, forms] = await Promise.all(['projectTemplates', 'checks/sheets', 'approvalForms'].map(child => read(`${base(source)}/${child}`)));
    const stamp = session.sdk.database.serverTimestamp(), author = { by: session.user, uid: session.uid, at: stamp, updatedAt: stamp }, changes = {};
    for (const [key, item] of Object.entries(clean(templates?.index))) if (templates.body?.[key]) {
      changes[`${base(id)}/projectTemplates/index/${key}`] = { ...item, savedAt: stamp }; changes[`${base(id)}/projectTemplates/body/${key}`] = templates.body[key];
    }
    for (const [key, { title, cycle, items, stopped }] of Object.entries(clean(sheets))) if (!stopped) {
      const live = root.WorkBoardOfficeCore.itemsOf({ items }).filter(item => !item.ended).map(({ id: item, text }) => ({ id: item, text }));
      changes[`${base(id)}/checks/sheets/${key}`] = { ...author, title, cycle, items: JSON.stringify(live), start: today() };
    }
    // 確認する人の名前は、書式を作った後に変わることがある。いない人が入った書式は写さない。
    for (const [key, { title, description, fields, steps, stopped }] of Object.entries(clean(forms))) {
      const route = Object.entries(clean(steps)).map(([n, person]) => [n, { uid: person.uid, name: members[person.uid]?.name }]);
      if (!stopped && route.every(([, person]) => person.name)) changes[`${base(id)}/approvalForms/${key}`] = { ...author, title, ...(description ? { description } : {}), fields, steps: Object.fromEntries(route) };
    }
    return changes;
  }
  // 「部署と権限」の表。企業の管理者にはすべての部署、部署の管理者には自分が管理する部署だけを返す。
  async function board() {
    const home = session.companyId, [members, all, directory, moves] = await Promise.all([read(access(home, 'members')), places(), isCompanyAdmin() ? read(access(home, 'departments')) : null, isCompanyAdmin() ? read(access(home, 'moves')) : null]);
    if (isCompanyAdmin()) {
      const fixes = Object.assign({}, ...all.filter(place => place.members[session.uid]).flatMap(place => adminsFor(clean(members), place).map(([uid, item]) => core.assign([], place.id, uid, { role: 'admin', name: item.name }))));
      if (Object.keys(fixes).length) { await write(fixes); return board(); }
    }
    const names = new Map(departments.map(item => [item.id, item.name]));
    const columns = all.filter(place => place.kind === 'department' && (isCompanyAdmin() || place.members[session.uid]?.role === 'admin'))
      .map(place => ({ ...place, name: directory?.[place.id]?.name || names.get(place.id) || '部署', parent: directory?.[place.id]?.parent || '', archived: Boolean(directory?.[place.id]?.archivedAt) })).sort(byName);
    return { people: Object.entries(clean(members)).map(([uid, item]) => ({ uid, name: item.name, role: item.role })).sort((a, b) => Number(b.role === 'admin') - Number(a.role === 'admin') || byName(a, b)), departments: core.tree(columns), moves: Object.entries(clean(moves)).map(([id, item]) => ({ ...item, id })).sort((a, b) => a.date.localeCompare(b.date)) };
  }
  // 部署での権限を決める。role が空なら「なし」。until は、その日の終わりまでにするときの日付。
  async function setRole(department, person, role, until = '') {
    try {
      const all = await places(), place = all.find(item => item.id === department.id), member = role ? { role, name: person.name, ...(until ? { until: core.trialEndOf(until) } : {}) } : null;
      const users = Object.values(clean(await read(`${base(department.id)}/shared/meta/users`)));
      await write({ ...core.assign(all, department.id, person.uid, member), ...(member && !users.includes(person.name) ? { [`${base(department.id)}/shared/meta/users`]: [...users, person.name] } : {}),
        ...await audited('department.role', person.name, `${department.name}：${label(place?.members[person.uid]?.role)}→${label(role)}${until ? `（${until}まで）` : ''}`, department.id) });
      return { ok: true };
    } catch (error) { return failure(error); }
  }
  // 並べ方だけの階層。parent が空なら一番上。
  async function setParent(id, name, parent) {
    try {
      await write({ [access(session.companyId, `departments/${id}/parent`)]: parent || null, ...await audited('department.parent', name) });
      await load();
      return { ok: true };
    } catch (error) { return failure(error); }
  }
  // 異動の予約。roles は、変える部署の番号と、その日からの権限（none は「なし」）。当日の0時までにサーバーが入れ替える。
  async function reserveMove(person, date, roles) {
    const { ref, push, serverTimestamp } = session.sdk.database, at = access(session.companyId, 'moves');
    try {
      await write({ [`${at}/${push(ref(session.db, at)).key}`]: { uid: person.uid, name: person.name, date, roles, by: session.user, byUid: session.uid, at: serverTimestamp() }, ...await audited('member.reserve', person.name, `${date}から`) });
      return { ok: true };
    } catch (error) { return failure(error); }
  }
  async function cancelMove(item) {
    try { await write({ [access(session.companyId, `moves/${item.id}`)]: null, ...await audited('member.unreserve', item.name, `${item.date}から`) }); return { ok: true }; } catch (error) { return failure(error); }
  }
  const label = role => root.WorkBoardSession.ROLES[role] || 'なし';
  async function rename(id, name) {
    try {
      await write({ [access(session.companyId, `departments/${id}/name`)]: name, [`${base(id)}/shared/meta/roomName`]: name, ...await audited('department.rename', name) });
      await load();
      return { ok: true };
    } catch (error) { return failure(error); }
  }
  // しまう・戻す。中身と権限は残し、企業の管理者のほかの人の一覧から外す。
  async function archive(department, away) {
    const home = session.companyId, { serverTimestamp } = session.sdk.database, at = access(home, `departments/${department.id}`);
    try {
      const [plan, slots, members] = await Promise.all([read(`companies/${home}/plan`), read(access(home, 'departmentSlots')), read(access(home, 'members'))]);
      const shown = Object.fromEntries(Object.keys(department.members).filter(uid => members[uid]?.role !== 'admin').map(uid => [`userBoards/${uid}/${department.id}`, away ? null : true]));
      let changes = {};
      if (away) changes = { [`${at}/slot`]: null, [`${at}/archivedAt`]: serverTimestamp(), ...core.release(slots, [department.id], access(home, 'departmentSlots'), id => access(home, `departments/${id}/slot`)) };
      else {
        const slot = core.nextSeat(slots, plan.departments);
        if (!slot) return { ok: false, error: 'department-limit', limit: plan.departments };
        changes = { [`${at}/slot`]: slot, [`${at}/archivedAt`]: null, [access(home, `departmentSlots/s${slot}`)]: department.id };
      }
      await write({ ...changes, ...shown, ...await audited(away ? 'department.archive' : 'department.restore', department.name) });
      await load();
      return { ok: true };
    } catch (error) { return failure(error); }
  }

  // ---- 社外の人 ----
  // 企業のメンバーに加えずに、1つの部署か限定プロジェクトだけを、決めた日まで使ってもらう。人数は、企業の人とは別の席で数える。
  const guestSeats = () => access(session.companyId, 'guestSeats');
  async function guests() {
    const home = session.companyId, [plan, seats, people, invites, members] = await Promise.all([read(`companies/${home}/plan`), ...['guestSeats', 'guests', 'guestInvites', 'members'].map(child => read(access(home, child)))]);
    const rows = value => Object.entries(clean(value)).map(([id, item]) => ({ id, ...item })).sort(byName), waiting = rows(invites).filter(item => !item.usedBy);
    return { limit: Number(plan?.guests) || 0, seats: clean(seats), used: core.used(seats), people: rows(people), invites: waiting, names: [...rows(members), ...rows(people), ...waiting].map(item => item.name) };
  }
  async function inviteGuest({ place, placeName, name, role, day }) {
    const home = session.companyId, { serverTimestamp } = session.sdk.database, token = core.inviteToken();
    try {
      const { limit, seats, names } = await guests(), seat = core.nextSeat(seats, limit);
      if (names.includes(name)) return { ok: false, error: 'guest-name' };
      if (!seat) return { ok: false, error: 'guest-limit', limit };
      const users = Object.values(clean(await read(`${base(place)}/shared/meta/users`)));
      await write({
        [access(home, `guestInvites/${token}`)]: { board: `${company.name || 'Matoria'}：${placeName}`.slice(0, 40), place, name, role, until: core.trialEndOf(day), seat, by: session.user, createdAt: serverTimestamp(), expiresAt: Date.now() + core.INVITE_DAYS * 86400000 - 3600000 },
        [`${guestSeats()}/s${seat}`]: token, ...(users.includes(name) ? {} : { [`${base(place)}/shared/meta/users`]: [...users, name] }), ...await audited('guest.invite', name, `${placeName}：${label(role)}（${day}まで）`)
      });
      return { ok: true, link: root.WorkBoardSession.inviteLink(home, token, true) };
    } catch (error) { return failure(error); }
  }
  // 席を空ける分。残った人と招待は、番号を続きにするため席を移す。
  async function freeGuest(id) {
    const { seats, people } = await guests(), joined = new Set(people.map(item => item.id));
    return core.release(seats, [id], guestSeats(), other => access(session.companyId, `${joined.has(other) ? 'guests' : 'guestInvites'}/${other}/seat`));
  }
  async function cancelGuest(item) {
    try { await write({ ...await freeGuest(item.id), [access(session.companyId, `guestInvites/${item.id}`)]: null, ...await audited('guest.uninvite', item.name) }); return { ok: true }; } catch (error) { return failure(error); }
  }
  async function endGuest(item) {
    const home = session.companyId;
    try {
      await write({ ...await freeGuest(item.id), [access(home, `guests/${item.id}`)]: null, [access(home, `guestInvites/${item.invite}`)]: null, [access(item.place, `members/${item.id}`)]: null, [`userBoards/${item.id}/${item.place}`]: null, ...await audited('guest.end', item.name) });
      return { ok: true };
    } catch (error) { return failure(error); }
  }
  async function extendGuest(item, day) {
    try { await write({ [access(session.companyId, `${item.invite ? 'guests' : 'guestInvites'}/${item.id}/until`)]: core.trialEndOf(day), ...await audited('guest.until', item.name, `${day}まで`) }); return { ok: true }; } catch (error) { return failure(error); }
  }

  // ---- 運営者に見てもらう（代理確認）----
  // 企業の管理者が、場所と時間を決めて許す。運営者は読むことだけでき、開いたことはその場所の「操作の記録」に残る。
  async function supports() {
    const all = [{ id: session.companyId, name: '全社' }, ...departments.filter(item => !item.archived)];
    return Promise.all(all.map(async ({ id, name }) => { const item = await read(`siteSupport/${id}`); return { id, name, support: item?.until > Date.now() ? item : null }; }));
  }
  async function setSupport(place, hours) {
    const { serverTimestamp } = session.sdk.database;
    try {
      await write({ [`siteSupport/${place.id}`]: hours ? { company: session.companyId, name: place.name, until: Date.now() + hours * 3600000 - 60000, by: session.user, uid: session.uid, at: serverTimestamp() } : null, ...await audited(hours ? 'support.allow' : 'support.end', place.name, hours ? `${hours}時間` : '') });
      return { ok: true };
    } catch (error) { return failure(error); }
  }

  root.WorkBoardCompany = Object.freeze({
    ready, load, state: () => state, kind, company: () => company, isCompanyAdmin, notices: () => notices,
    // 管理できる部署があるか。左メニューの「部署と権限」の入口を出す条件。
    canManage: () => (isCompanyAdmin() && company.registered) || departments.some(item => item.role === 'admin'),
    departments: () => departments.filter(item => !item.archived), companyId: () => session?.companyId || '', roomId: () => session?.roomId || '',
    link: id => `${root.location.pathname}?room=${encodeURIComponent(id)}`,
    peopleChanged, requestPlan, capacity, takeSeats, freeSeats, reviewed, copied, everywhere, openWork, handOver, stoppedPeople, overview, follow, membersOf, open, discard, withAdmins, create, board, setRole, setParent, reserveMove, cancelMove, rename, archive, guests, inviteGuest, cancelGuest, endGuest, extendGuest, supports, setSupport,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); }
  });
})(window);
