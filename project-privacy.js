// 限定プロジェクト（選んだ人だけが見られるプロジェクト）の一覧・作成・移し替え。計算は project-privacy-core.js、画面は origin-project-privacy.js。
// 1つの限定プロジェクトは、ボードと同じ形の場所（roomsV2/p-…）を1つ使う。中の人と権限も、ボードと同じ決まりで守られる。
// 移し替えは、元の場所から消すことと新しい場所へ書くことを1回の更新で送る。途中で失敗しても、どちらか片方だけになることはない。
(function installProjectPrivacy(root) {
  'use strict';
  const core = root.WorkBoardProjectPrivacyCore;
  if (!core || root.WorkBoardProjectPrivacy) return;

  const listeners = new Set(), emit = () => { for (const listener of listeners) listener(); };
  const clean = value => value && typeof value === 'object' ? value : {};
  let session = null, boards = [], parent = null, state = 'loading';

  const base = id => `roomsV2/${id}`;
  const inside = () => core.isPrivateBoard(session?.roomId);
  const isAdmin = () => Boolean(session?.account) && session.role === 'admin';
  const read = async path => { const { ref, get } = session.sdk.database; return (await get(ref(session.db, path))).val(); };
  const write = async changes => { const { ref, update } = session.sdk.database; await update(ref(session.db), changes); };
  const audited = (action, target, detail) => root.WorkBoardAudit.entry(action, target, detail);
  const failure = error => {
    console.warn('限定プロジェクトを保存できませんでした', error);
    return { ok: false, error: /permission/i.test(`${error?.code || ''} ${error?.message || ''}`) ? 'conflict' : 'network' };
  };

  // 自分が見られる限定プロジェクトのうち、いま開いているボードのもの。中にいるときは、元のボードを覚える。
  async function load() {
    if (!session.account) { state = 'off'; return emit(); }
    try {
      if (inside()) parent = String(await read(`${base(session.roomId)}/access/origin/from`) || '');
      else {
        const ids = Object.keys(clean(await read(`userBoards/${session.uid}`))).filter(core.isPrivateBoard);
        const { ref, get, query, orderByChild, equalTo } = session.sdk.database, today = new Date();
        const date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
        const found = await Promise.all(ids.map(async id => {
          try {
            if (await read(`${base(id)}/access/origin/from`) !== session.roomId) return null;
            const [name, projects, members, mine] = await Promise.all([read(`${base(id)}/shared/meta/roomName`), read(`${base(id)}/shared/projects`), read(`${base(id)}/access/members`),
              get(query(ref(session.db, `${base(id)}/shared/tasks`), orderByChild('assignee'), equalTo(session.user))).then(value => value.val())]);
            const project = Object.values(clean(projects))[0];
            return { id, name: String(project?.name || name || '限定プロジェクト'), color: project?.color || '', archived: Boolean(project?.archived), members: clean(members),
              due: Object.values(clean(mine)).filter(task => !task.completedAt && task.dueDate && task.dueDate <= date).length };
          } catch (error) { console.warn('限定プロジェクトを読めませんでした', error); return null; }
        }));
        boards = found.filter(Boolean).sort((a, b) => a.name.localeCompare(b.name, 'ja'));
      }
      state = 'ready';
    } catch (error) { console.warn('限定プロジェクトの一覧を読めませんでした', error); state = 'error'; }
    emit();
  }
  const ready = Promise.resolve(root.WorkBoardSession?.ready).then(value => { session = value || { account: false }; return load(); });

  const newId = () => `p-${Array.from(crypto.getRandomValues(new Uint8Array(24)), value => (value % 36).toString(36)).join('')}`;
  const stamp = id => `${base(id)}/access/moving/${session.uid}`;
  // 選べる人。管理者は必ず入る（外せない）。
  // 社外の人は、使う場所を1つに決めて招いているため、ここでは選べない。
  const candidates = async () => Object.entries(clean(await read(`${base(session.roomId)}/access/members`))).filter(([, item]) => !item.guest)
    .map(([uid, item]) => ({ uid, name: item.name, role: item.role, fixed: item.role === 'admin' })).sort((a, b) => Number(b.fixed) - Number(a.fixed) || a.name.localeCompare(b.name, 'ja'));

  // プロジェクトに関係するものを読む。作業時間と見守る人は、移すときだけまとめて読む。
  async function bundleOf(id, projectId) {
    const at = child => read(`${base(id)}/${child}`);
    const [shared, worklogs, workTotals, watchers, files, index] = await Promise.all(['shared', 'worklogs', 'workTotals', 'watchers', 'files', 'documents/index'].map(at));
    const own = projectId ? Object.keys(clean(index)).filter(key => index[key].project === projectId) : [];
    const documents = { index: clean(index), body: {}, history: {}, text: {}, editing: {} };
    await Promise.all(own.flatMap(key => ['body', 'history', 'text', 'editing'].map(async part => { documents[part][key] = await at(`documents/${part}/${key}`); })));
    // 消して間もないタスクと文書の写しも一緒に移す。元のボードのごみ箱に、限定にした内容を残さないため。
    const thrown = Object.entries(clean(projectId ? await at('trash/index') : null)).filter(([, item]) => item.project === projectId), trash = { index: Object.fromEntries(thrown), body: {} };
    await Promise.all(thrown.map(async ([key]) => { trash.body[key] = await at(`trash/body/${key}`); }));
    const token = shared?.intakeForm?.token, form = token ? await read(`intakeForms/${token}`) : null;
    return { shared: clean(shared), worklogs, workTotals, watchers, files, documents, trash, forms: form ? [form] : [] };
  }
  // 限定の場所を用意する。まだ中身は無いので、この後で失敗しても元のプロジェクトは変わらない。
  async function open(people) {
    const id = newId(), own = people.find(person => person.uid === session.uid);
    await write({ [`${base(id)}/access/origin`]: { from: session.roomId, by: session.uid, company: session.companyId }, [`${base(id)}/access/members/${session.uid}`]: { role: 'admin', name: own.name }, [`userBoards/${session.uid}/${id}`]: true });
    return id;
  }
  const discard = id => write({ [`userBoards/${session.uid}/${id}`]: null }).catch(error => console.warn('使わなかった場所を外せませんでした', error));
  async function chosen(uids) {
    const people = (await candidates()).filter(person => person.fixed || uids.includes(person.uid));
    return { people, names: Object.fromEntries(people.map(person => [person.uid, person.name])) };
  }
  const invite = (id, people) => Object.fromEntries(people.filter(person => person.uid !== session.uid)
    .flatMap(person => [[`${base(id)}/access/members/${person.uid}`, { role: person.role, name: person.name }], [`userBoards/${person.uid}/${id}`, true]]));

  async function create({ values, uids, statuses }) {
    if (!isAdmin() || inside()) return { ok: false, error: 'permission-denied' };
    let id = '';
    try {
      const { people } = await chosen(uids), meta = await read(`${base(session.roomId)}/shared/meta`), now = Date.now();
      id = await open(people);
      const projectId = `project-${crypto.randomUUID()}`;
      await write({ ...invite(id, people), [`${base(id)}/shared/meta`]: core.firstMeta(meta, { name: values.name, users: people.map(person => person.name), statuses }),
        [`${base(id)}/shared/projects/${projectId}`]: { ...values, archived: false, createdAt: now, createdBy: session.user, updatedAt: now, updatedBy: session.user, revision: 1 }, ...await audited('privacy.create', projectId) });
      return { ok: true, id };
    } catch (error) { if (id) await discard(id); return failure(error); }
  }
  async function move(source, destination, projectId, bundle, target, names, extra) {
    const { serverTimestamp } = session.sdk.database;
    const plan = core.planMove({ from: base(source), to: base(destination), projectId, bundle, target, members: names });
    if (plan.error) return { ok: false, error: plan.error };
    await write({ [stamp(source)]: serverTimestamp(), [stamp(destination)]: serverTimestamp() });
    // 読んでから書くまでに誰かがタスクを直していたら、版が合わず、全体が書かれない。
    await write({ ...plan.changes, ...extra, [stamp(source)]: null, [stamp(destination)]: null,
      ...(Object.keys(plan.guard).length ? { [`${base(source)}/personal/${session.uid}/writeGuard`]: { tasks: plan.guard } } : {}) });
    return { ok: true, count: plan.count, renumbered: plan.renumbered };
  }
  // 全員に見えるプロジェクトを、限定へ移す。
  async function restrict({ projectId, uids, statuses }) {
    if (!isAdmin() || inside()) return { ok: false, error: 'permission-denied' };
    let id = '';
    try {
      const bundle = await bundleOf(session.roomId, projectId), block = core.blockOf(bundle, projectId);
      if (block) return { ok: false, ...block };
      const { people, names } = await chosen(uids);
      id = await open(people);
      // 権限は書き込む前の状態で判定されるため、見られる人を先に加える。中身はまだ無い。
      await write({ ...invite(id, people), [`${base(id)}/shared/meta`]: core.firstMeta(bundle.shared.meta, { name: bundle.shared.projects[projectId].name, users: people.map(person => person.name), statuses }),
        ...await audited('privacy.people', projectId, `${people.length}人`) });
      const result = await move(session.roomId, id, projectId, bundle, {}, names, await audited('privacy.restrict', projectId));
      if (!result.ok) await withdraw(id, people);
      return { ...result, id };
    } catch (error) { if (id) await withdraw(id); return failure(error); }
  }
  // 作りかけの限定の場所を、誰の一覧にも残さない。
  async function withdraw(id, people) {
    const uids = people?.map(person => person.uid) || Object.keys(clean(await read(`${base(id)}/access/members`).catch(() => null)));
    if (uids.length) await write(Object.fromEntries(uids.map(uid => [`userBoards/${uid}/${id}`, null]))).catch(error => console.warn('作りかけの場所を外せませんでした', error));
  }
  // 中身を別の場所へ加える分。移した先に無い分類は、一緒に足す。
  async function into(source, destination, projectId, bundle, action, extra = {}) {
    const [target, members] = await Promise.all([bundleOf(destination, ''), read(`${base(destination)}/access/members`)]);
    const known = Object.values(target.shared.meta?.categories || {}), used = Object.values(clean(bundle.shared.tasks)).filter(task => task.projectId === projectId).map(task => task.category).filter(Boolean);
    const missing = [...new Set(used)].filter(name => !known.includes(name));
    return move(source, destination, projectId, bundle, target, Object.fromEntries(Object.entries(clean(members)).map(([uid, item]) => [uid, item.name])),
      { ...(missing.length ? { [`${base(destination)}/shared/meta/categories`]: [...known, ...missing] } : {}), ...extra, ...await audited(action, projectId) });
  }
  // 限定をやめて、元の場所の全員に見えるようにする。
  async function release() {
    if (!isAdmin() || !inside() || !parent) return { ok: false, error: 'permission-denied' };
    const id = session.roomId;
    try {
      const members = clean(await read(`${base(parent)}/access/members`));
      if (members[session.uid]?.role !== 'admin') return { ok: false, error: 'parent-admin' };
      const own = Object.keys(clean(await read(`${base(id)}/shared/projects`)));
      if (own.length !== 1) return { ok: false, error: 'one-project' };
      const bundle = await bundleOf(id, own[0]), block = core.blockOf(bundle, own[0]);
      if (block) return { ok: false, ...block };
      const strays = Object.values(clean(bundle.shared.tasks)).filter(task => task.projectId !== own[0]).length;
      if (strays) return { ok: false, error: 'stray-tasks', count: strays };
      const here = clean(await read(`${base(id)}/access/members`));
      if (Object.values(here).some(item => item.guest)) return { ok: false, error: 'guests' };
      return { ...await into(id, parent, own[0], bundle, 'privacy.release', Object.fromEntries(Object.keys(here).map(uid => [`userBoards/${uid}/${id}`, null]))), id: parent };
    } catch (error) { return failure(error); }
  }
  // 全社と部署の間、または部署どうしで、プロジェクトをまるごと移す。両方の管理者だけが行える。
  async function relocate({ projectId, to }) {
    if (!isAdmin() || inside()) return { ok: false, error: 'permission-denied' };
    try {
      const bundle = await bundleOf(session.roomId, projectId), block = core.blockOf(bundle, projectId);
      if (block) return { ok: false, ...block };
      return { ...await into(session.roomId, to, projectId, bundle, 'privacy.relocate'), id: to };
    } catch (error) { return failure(error); }
  }
  // 見られる人を変える。元のボードの権限と名前をそのまま使う。
  async function savePeople(uids) {
    if (!isAdmin() || !inside() || !parent) return { ok: false, error: 'permission-denied' };
    try {
      const { people, members } = await peopleHere(), changes = {}, names = [];
      for (const person of people) {
        const wanted = person.fixed || uids.includes(person.uid);
        if (wanted) names.push(person.name);
        if (person.uid === session.uid || wanted === person.included) continue;
        changes[`${base(session.roomId)}/access/members/${person.uid}`] = wanted ? { role: person.role, name: person.name } : null;
        changes[`userBoards/${person.uid}/${session.roomId}`] = wanted ? true : null;
      }
      // 担当者の一覧には、いなくなった人も残す。その人が担当だったタスクを、読めなくしないため。
      const users = Object.values(clean(await read(`${base(session.roomId)}/shared/meta/users`)));
      if (Object.keys(changes).length) await write({ ...changes, [`${base(session.roomId)}/shared/meta/users`]: [...new Set([...users, ...names])], ...await audited('privacy.people', session.roomId, `${names.length}人`) });
      return { ok: true, changed: Object.keys(changes).length / 2, members };
    } catch (error) { return failure(error); }
  }
  async function peopleHere() {
    const [above, members] = await Promise.all([read(`${base(parent)}/access/members`), read(`${base(session.roomId)}/access/members`)]);
    const people = Object.entries(clean(above)).filter(([, item]) => !item.guest).map(([uid, item]) => ({ uid, name: item.name, role: item.role, fixed: item.role === 'admin' || uid === session.uid, included: Boolean(members?.[uid]) }));
    return { people: people.sort((a, b) => Number(b.fixed) - Number(a.fixed) || a.name.localeCompare(b.name, 'ja')), members: clean(members) };
  }

  root.WorkBoardProjectPrivacy = Object.freeze({
    ready, load, create, restrict, release, relocate, savePeople, candidates, peopleHere,
    list: () => boards.map(item => ({ ...item, count: Object.keys(item.members).length })), state: () => state,
    canManage: () => isAdmin() && (!inside() || Boolean(parent)), inside, parent: () => parent, link: id => `${root.location.pathname}?room=${encodeURIComponent(id)}`,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); }
  });
})(window);
