// 企業（1つのルーム）と、その中の部署の読み書き。計算は company-core.js、画面は origin-departments.js と board-account.js。
// 部署は、ボードと同じ形の別の場所（roomsV2/d-…）を1つ使う。入っていない人に見せないことは、許可の設定が守る。
(function installCompanyStore(root) {
  'use strict';
  const core = root.WorkBoardCompanyCore;
  if (!core || root.WorkBoardCompany) return;
  const listeners = new Set(), emit = () => { for (const listener of listeners) listener(); };
  const clean = value => value && typeof value === 'object' ? value : {};
  const base = id => `roomsV2/${id}`, access = (id, child) => `${base(id)}/access/${child}`;
  const byName = (a, b) => a.name.localeCompare(b.name, 'ja');
  let session = null, state = 'loading', departments = [], company = { name: '', role: '', registered: false }, notices = [];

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

  // 左メニューに出す場所。自分の「今日までのタスク」の数も添える。
  async function summary(id) {
    const { ref, get, query, orderByChild, equalTo } = session.sdk.database;
    const [name, mine] = await Promise.all([read(`${base(id)}/shared/meta/roomName`), get(query(ref(session.db, `${base(id)}/shared/tasks`), orderByChild('assignee'), equalTo(session.user))).then(value => value.val())]);
    return { id, name: String(name || ''), due: Object.values(clean(mine)).filter(task => !task.completedAt && task.dueDate && task.dueDate <= today()).length };
  }
  async function load() {
    if (!session.account || session.site) { state = 'off'; return emit(); }
    try {
      const home = session.companyId, [boards, role] = await Promise.all([read(`userBoards/${session.uid}`), read(access(home, `members/${session.uid}/role`))]);
      company = { ...company, role: String(role || '') };
      const own = child => isCompanyAdmin() ? tried(read(`companies/${home}/${child}`)) : null;
      const [plan, request, answer, trialEnd, directory, here] = await Promise.all([own('plan'), own('request'), own('answer'), tried(read(`companies/${home}/trialEnd`)), isCompanyAdmin() ? tried(read(access(home, 'departments'))) : null, summary(home)]);
      company = { ...company, name: here.name, due: here.due, registered: Boolean(plan), plan, request, answer, trialEnd };
      const found = await Promise.all(Object.keys(clean(boards)).filter(id => core.kindOf(id) === 'department').map(async id => {
        try {
          const origin = await read(access(id, 'origin'));
          if (origin?.company !== home) return null;
          const [item, mine] = await Promise.all([summary(id), read(access(id, `members/${session.uid}/role`))]);
          return { ...item, name: directory?.[id]?.name || item.name || '部署', role: mine, archived: Boolean(directory?.[id]?.archivedAt) };
        } catch (error) { console.warn('部署を読めませんでした', error); return null; }
      }));
      departments = found.filter(Boolean).sort(byName);
      state = 'ready';
    } catch (error) { console.warn('部署の一覧を読めませんでした', error); state = 'error'; }
    emit();
  }
  // 全企業へのお知らせと、この企業へのお知らせ。1日に1回だけ、使われたことを残す（だれが使ったかは残さない）。
  async function watch() {
    if (!session.account || session.site) return;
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
  const ready = Promise.resolve(root.WorkBoardSession?.ready).then(value => { session = value || { account: false }; void watch(); return load(); });

  // ---- 企業の人数 ----
  async function capacity() {
    const [plan, seats] = await Promise.all([read(`companies/${session.companyId}/plan`), read(access(session.companyId, 'seats'))]);
    return { plan, seats: clean(seats), used: core.used(seats) };
  }
  const seatBase = () => access(session.companyId, 'seats');
  // 新しい人・招待に席を割り当てる分。登録前のルームでは席を使わない。
  async function takeSeat(id) {
    const { plan, seats, used } = await capacity();
    if (!plan) return { seat: 0, changes: {} };
    const seat = core.nextSeat(seats, plan.seats);
    return seat ? { seat, changes: { [`${seatBase()}/s${seat}`]: id } } : { full: true, limit: plan.seats, used };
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
    await write({ [`${base(id)}/shared`]: null, [access(session.companyId, `departments/${id}`)]: null, ...core.release(slots, [id], access(session.companyId, 'departmentSlots'), other => access(session.companyId, `departments/${other}/slot`)),
      ...Object.fromEntries(Object.keys(clean(members)).map(uid => [`userBoards/${uid}/${id}`, null])) });
  }
  // 企業の管理者を、部署にもそろえる。作成の途中で通信が切れたときも、次に開いたときに直る。
  const adminsFor = (members, place) => Object.entries(members).filter(([uid, item]) => item.role === 'admin' && place.members[uid]?.role !== 'admin');
  const withAdmins = (id, members) => Object.assign({}, ...Object.entries(members).filter(([uid, item]) => item.role === 'admin' && uid !== session.uid).map(([uid, item]) => core.assign([], id, uid, { role: 'admin', name: item.name })));
  async function create(name) {
    if (!isCompanyAdmin()) return { ok: false, error: 'permission-denied' };
    let started = '';
    try {
      const made = await open(name);
      if (!made.ok) return made;
      started = made.id;
      const { id, members } = made, admins = Object.entries(members).filter(([, item]) => item.role === 'admin');
      const meta = await read(`${base(session.companyId)}/shared/meta`);
      await write({ [`${base(id)}/shared/meta`]: root.WorkBoardProjectPrivacyCore.firstMeta(meta, { name, users: admins.map(([, item]) => item.name) }), ...withAdmins(id, members), ...await audited('department.create', name) });
      await load();
      return { ok: true, id };
    } catch (error) {
      if (started) await discard(started).catch(cause => console.warn('作りかけの部署を片付けられませんでした', cause));
      return failure(error);
    }
  }
  // 「部署と権限」の表。企業の管理者にはすべての部署、部署の管理者には自分が管理する部署だけを返す。
  async function board() {
    const home = session.companyId, [members, all, directory] = await Promise.all([read(access(home, 'members')), places(), isCompanyAdmin() ? read(access(home, 'departments')) : null]);
    if (isCompanyAdmin()) {
      const fixes = Object.assign({}, ...all.filter(place => place.members[session.uid]).flatMap(place => adminsFor(clean(members), place).map(([uid, item]) => core.assign([], place.id, uid, { role: 'admin', name: item.name }))));
      if (Object.keys(fixes).length) { await write(fixes); return board(); }
    }
    const names = new Map(departments.map(item => [item.id, item.name]));
    const columns = all.filter(place => place.kind === 'department' && (isCompanyAdmin() || place.members[session.uid]?.role === 'admin'))
      .map(place => ({ ...place, name: directory?.[place.id]?.name || names.get(place.id) || '部署', archived: Boolean(directory?.[place.id]?.archivedAt) })).sort(byName);
    return { people: Object.entries(clean(members)).map(([uid, item]) => ({ uid, name: item.name, role: item.role })).sort((a, b) => Number(b.role === 'admin') - Number(a.role === 'admin') || byName(a, b)), departments: columns };
  }
  // 部署での権限を決める。role が空なら「なし」。
  async function setRole(department, person, role) {
    try {
      const all = await places(), place = all.find(item => item.id === department.id), member = role ? { role, name: person.name } : null;
      const users = Object.values(clean(await read(`${base(department.id)}/shared/meta/users`)));
      await write({ ...core.assign(all, department.id, person.uid, member), ...(member && !users.includes(person.name) ? { [`${base(department.id)}/shared/meta/users`]: [...users, person.name] } : {}),
        ...await audited('department.role', person.name, `${department.name}：${label(place?.members[person.uid]?.role)}→${label(role)}`, department.id) });
      return { ok: true };
    } catch (error) { return failure(error); }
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
      const shown = Object.fromEntries(Object.keys(department.members).filter(uid => members[uid] && members[uid].role !== 'admin').map(uid => [`userBoards/${uid}/${department.id}`, away ? null : true]));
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

  root.WorkBoardCompany = Object.freeze({
    ready, load, state: () => state, kind, company: () => company, isCompanyAdmin, notices: () => notices,
    // 管理できる部署があるか。左メニューの「部署と権限」の入口を出す条件。
    canManage: () => (isCompanyAdmin() && company.registered) || departments.some(item => item.role === 'admin'),
    departments: () => departments.filter(item => !item.archived), companyId: () => session?.companyId || '', roomId: () => session?.roomId || '',
    link: id => `${root.location.pathname}?room=${encodeURIComponent(id)}`,
    peopleChanged, requestPlan, capacity, takeSeat, freeSeats, follow, open, discard, withAdmins, create, board, setRole, rename, archive,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); }
  });
})(window);
