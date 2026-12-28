// プロジェクトの文書の保存。画面は origin-documents.js、書き方の解釈は document-text.js が受け持つ。
// 置き場所は roomsV2/{board}/documents の下で、一覧（index）と本文（body）を分ける。
// 一覧は文書の画面を開いたときに、本文は選んだときに読むので、件数が増えても起動時の通信は増えない。
//   history/{id}/{版}  版の日時と人        text/{id}/{版}  その版の本文        editing/{id}/{uid}  編集中の印
// 本文・一覧・版は必ず1回の更新で書く。版の番号が続いていない更新は Rules が全体を拒否するので、古い内容で上書きしない。
(function installProjectDocuments(root) {
  'use strict';
  const words = root.WorkBoardDocumentText;
  if (!words || root.WorkBoardProjectDocuments) return;

  const LIMITS = Object.freeze({ title: 100, text: 100000, documents: 500, versions: 50, depth: 5, tasks: 200 });
  const TOGETHER = 10 * 60000, RETRIES = 3, LOCAL_KEY = 'work-board-documents:';
  const clean = value => value && typeof value === 'object' ? value : {};
  const listeners = new Set();
  let session = null, index = {}, state = 'idle', body = null, local = null, marked = '';

  const emit = () => { for (const listener of listeners) listener(); };
  const localUser = () => { try { return root.localStorage.getItem('systemTaskUser') || 'default'; } catch { return 'default'; } };
  const me = () => session?.uid || localUser();
  const myName = () => session?.user || localUser();
  const board = () => session?.roomId || new URLSearchParams(root.location.search).get('room') || root.localStorage.getItem('systemTaskRoomId') || 'default';
  const canEdit = () => state === 'ready' && session?.canEdit !== false;
  const ready = Promise.resolve(root.WorkBoardSession?.ready).then(value => { session = value || { account: false }; });
  const path = child => `roomsV2/${session.roomId}/documents/${child}`;
  const at = (tree, child) => child.split('/').reduce((value, key) => value?.[key], tree) ?? null;

  function normalize(id, value) {
    const row = clean(value);
    return { id, project: String(row.project || ''), title: String(row.title || '').slice(0, LIMITS.title) || '（題名なし）', parent: String(row.parent || ''), order: Number(row.order) || 0,
      revision: Number(row.revision) || 1, size: Number(row.size) || 0, tasks: String(row.tasks || '').split(',').map(Number).filter(Boolean), by: String(row.by || ''), createdAt: Number(row.createdAt) || 0, updatedAt: Number(row.updatedAt) || 0 };
  }

  // ---- 読み書きの土台 ------------------------------------------------------
  function readLocal() { try { return clean(JSON.parse(root.localStorage?.getItem(LOCAL_KEY + board()) || '{}')); } catch { return {}; } }
  async function read(child) {
    await ready;
    if (!session.account) return at(local ||= readLocal(), child);
    const { ref, get } = session.sdk.database;
    return (await get(ref(session.db, path(child)))).val();
  }
  // changes は、documents の下の場所と値の組。1つでも書けなければ、全部を書かない。
  async function write(changes) {
    if (session.account) {
      const { ref, update } = session.sdk.database;
      await update(ref(session.db), Object.fromEntries(Object.entries(changes).map(([child, value]) => [path(child), value])));
      return;
    }
    const next = structuredClone(local ||= readLocal());
    for (const [child, value] of Object.entries(changes)) {
      const keys = child.split('/'), last = keys.pop();
      const place = keys.reduce((node, key) => (node[key] = clean(node[key])), next);
      if (value === null) delete place[last]; else place[last] = value;
    }
    root.localStorage.setItem(LOCAL_KEY + board(), JSON.stringify(next));
    local = next;
    setIndex(next.index);
    if (body) receive(at(next, `body/${body.id}`));
    emit();
  }
  const now = () => session.account ? session.sdk.database.serverTimestamp() : Date.now();
  const failure = error => {
    console.warn('文書を保存できませんでした', error);
    return { ok: false, error: /permission/i.test(String(error?.code || error?.message)) ? 'conflict' : session.account ? 'network' : 'storage' };
  };

  // ---- 一覧 ----------------------------------------------------------------
  function setIndex(value) { index = Object.fromEntries(Object.entries(clean(value)).map(([id, row]) => [id, normalize(id, row)])); }
  // 文書の画面か検索を開いたときに呼ぶ。2回目からは何もしない。
  function open() {
    if (state !== 'idle') return;
    state = 'loading';
    void ready.then(() => {
      if (!session.account) { local = readLocal(); setIndex(local.index); state = 'ready'; return emit(); }
      const { ref, onValue } = session.sdk.database;
      onValue(ref(session.db, path('index')), snapshot => { setIndex(snapshot.val()); state = 'ready'; emit(); },
        error => { console.warn('文書の一覧を読み込めませんでした', error); state = 'error'; emit(); });
    });
  }
  const all = () => Object.values(index);
  const find = id => index[id] || null;
  const inOrder = (a, b) => a.order - b.order || a.createdAt - b.createdAt || a.id.localeCompare(b.id);
  // プロジェクトの文書を、親のすぐ下に子が並ぶ順で返す。親が見つからない文書は、いちばん上に出す。
  function tree(project) {
    const own = all().filter(item => item.project === project), ids = new Set(own.map(item => item.id)), result = [], seen = new Set();
    const walk = (parent, depth) => {
      for (const item of own.filter(row => (ids.has(row.parent) ? row.parent : '') === parent).sort(inOrder)) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        result.push({ ...item, depth, children: own.filter(row => row.parent === item.id).length });
        walk(item.id, depth + 1);
      }
    };
    walk('', 0);
    // 2台で同時に入れ替えて輪になった文書も、見えなくしない。
    for (const item of own) if (!seen.has(item.id)) { seen.add(item.id); result.push({ ...item, depth: 0, children: 0 }); }
    return result;
  }
  function descendants(id) {
    const found = new Set([id]);
    for (let size = 0; size !== found.size;) { size = found.size; for (const item of all()) if (found.has(item.parent)) found.add(item.id); }
    found.delete(id);
    return [...found];
  }
  const depthOf = id => { let depth = 0; for (let item = find(id); item && depth <= LIMITS.depth; item = find(item.parent)) depth += 1; return depth; };
  const heightOf = id => 1 + Math.max(0, ...all().filter(item => item.parent === id && item.id !== id).map(item => heightOf(item.id)));
  function canPlace(id, parent) {
    if (!parent) return true;
    if (!find(parent) || parent === id || (id && descendants(id).includes(parent))) return false;
    return depthOf(parent) + (id ? heightOf(id) : 1) <= LIMITS.depth;
  }
  const nextOrder = (project, parent) => Math.max(0, ...all().filter(item => item.project === project && item.parent === parent).map(item => item.order)) + 1;

  // ---- 本文 ----------------------------------------------------------------
  const readBody = value => value && typeof value.text === 'string' ? { text: value.text, revision: Number(value.revision) || 1, by: String(value.by || ''), uid: String(value.uid || ''), at: Number(value.at) || 0, since: Number(value.since) || 0 } : null;
  function receive(value) { body.value = readBody(value); body.state = body.value ? 'ready' : 'missing'; }
  // 開いている文書の本文と、編集中の人だけを受け取り続ける。
  function watch(id) {
    if (body?.id === id) return;
    unwatch();
    if (!id) return;
    const current = body = { id, value: null, state: 'loading', editors: [], stops: [] };
    void ready.then(() => {
      if (body !== current) return;
      if (!session.account) { receive(at(local ||= readLocal(), `body/${id}`)); return emit(); }
      const { ref, onValue } = session.sdk.database;
      const listen = (child, take) => current.stops.push(onValue(ref(session.db, path(child)), snapshot => { if (body === current) { take(snapshot.val()); emit(); } },
        error => { console.warn('文書を読み込めませんでした', error); if (body === current && child.startsWith('body')) { current.state = 'error'; emit(); } }));
      listen(`body/${id}`, receive);
      listen(`editing/${id}`, value => { current.editors = Object.entries(clean(value)).filter(([uid]) => uid !== me()).map(([, row]) => String(row?.name || '')).filter(Boolean); });
    });
  }
  function unwatch() { for (const stop of body?.stops || []) stop(); body = null; }
  const current = () => body && { id: body.id, state: body.state, editors: body.editors, ...body.value };

  // ---- 版 ------------------------------------------------------------------
  // 番号の並びは配列で届くことがあり、その0番目は空になる。
  const listVersions = value => Object.entries(clean(value)).filter(([, row]) => row).map(([revision, row]) => ({ revision: Number(revision), by: String(row?.by || ''), at: Number(row?.at) || 0, size: Number(row?.size) || 0, from: Number(row?.from) || 0 })).sort((a, b) => b.revision - a.revision);
  const versions = async id => listVersions(await read(`history/${id}`));
  const versionText = async (id, revision) => { const value = await read(`text/${id}/${revision}`); return typeof value === 'string' ? value : null; };
  // 新しい版の書き込みに添える変更。同じ人が10分以内に続けて保存した分は、1つ前の版と置き換えてまとめる。
  function versionChanges(id, revision, text, before, known, from) {
    const together = before && !from && before.uid === me() && known[0]?.revision === before.revision && !known[0].from && Date.now() - before.since < TOGETHER && known.length > 1;
    const kept = together ? known.slice(1) : known;
    const gone = [...(together ? [known[0]] : []), ...kept.slice(LIMITS.versions - 1)];
    return { since: together ? before.since : now(), changes: {
      [`history/${id}/${revision}`]: { by: myName(), uid: me(), at: now(), size: text.length, ...(from ? { from } : {}) }, [`text/${id}/${revision}`]: text,
      ...Object.fromEntries(gone.flatMap(item => [[`history/${id}/${item.revision}`, null], [`text/${id}/${item.revision}`, null]])) } };
  }

  // ---- 保存 ----------------------------------------------------------------
  const problem = (title, text) => !String(title).trim() || String(title).trim().length > LIMITS.title ? 'invalid-title' : text.length > LIMITS.text ? 'too-long' : '';
  // 呼び出しているタスクの番号。タスクの側から文書を引けるよう、一覧に持つ。
  const cited = text => words.mentions(text).slice(0, LIMITS.tasks).join(',');
  async function create({ project, title, text = '', parent = '' }) {
    await ready;
    const name = String(title || '').trim(), error = problem(name, text);
    if (!canEdit()) return { ok: false, error: 'permission-denied' };
    if (error || !project) return { ok: false, error: error || 'invalid-title' };
    if (all().length >= LIMITS.documents) return { ok: false, error: 'limit' };
    if (!canPlace('', parent)) return { ok: false, error: 'too-deep' };
    const id = root.crypto.randomUUID();
    try {
      await write({ [`index/${id}`]: { project, title: name, ...(parent ? { parent } : {}), order: nextOrder(project, parent), revision: 1, size: text.length, ...(cited(text) ? { tasks: cited(text) } : {}), by: myName(), createdAt: now(), updatedAt: now() },
        [`body/${id}`]: { text, revision: 1, by: myName(), uid: me(), at: now(), since: now() }, ...versionChanges(id, 1, text, null, [], 0).changes });
      return { ok: true, id };
    } catch (reason) { return failure(reason); }
  }
  // base は、直し始めたときの本文と版。ほかの人が先に保存していたら、離れた所の変更は両方を残す。
  // 同じ段落が重なったときは保存せず、選ぶための材料（parts）を返す。
  async function save(id, { title, text, base, from = 0 }) {
    const name = String(title ?? find(id)?.title ?? '').trim(), error = problem(name, text);
    if (!canEdit()) return { ok: false, error: 'permission-denied' };
    if (error) return { ok: false, error };
    let next = text, merged = false;
    try {
      for (let round = 0; round < RETRIES; round += 1) {
        const [latest, known] = await Promise.all([read(`body/${id}`).then(readBody), versions(id)]);
        if (!latest || !find(id)) return { ok: false, error: 'gone' };
        if (!from && latest.revision !== base.revision) {
          const result = words.merge(base.text, text, latest.text);
          if (result.conflicts) return { ok: false, error: 'overlap', parts: result.parts, latest };
          merged ||= result.text !== text;
          next = result.text;
          if (next.length > LIMITS.text) return { ok: false, error: 'too-long' };
        }
        const renamed = name !== find(id).title;
        if (next === latest.text && !from) {
          if (renamed) await write({ [`index/${id}/title`]: name });
          return { ok: true, merged, text: next, revision: latest.revision };
        }
        const revision = latest.revision + 1, version = versionChanges(id, revision, next, latest, known, from);
        try {
          await write({ [`body/${id}`]: { text: next, revision, by: myName(), uid: me(), at: now(), since: version.since }, ...version.changes,
            [`index/${id}/revision`]: revision, [`index/${id}/size`]: next.length, [`index/${id}/tasks`]: cited(next) || null, [`index/${id}/by`]: myName(), [`index/${id}/updatedAt`]: now(), ...(renamed ? { [`index/${id}/title`]: name } : {}) });
          return { ok: true, merged, text: next, revision };
        } catch (reason) {
          // 読んでから書くまでの間に、ほかの人が保存したとき。新しい内容を読み直してやり直す。
          const result = failure(reason);
          if (result.error !== 'conflict' || round === RETRIES - 1) return result;
        }
      }
    } catch (reason) { return failure(reason); }
    return { ok: false, error: 'conflict' };
  }
  // 前の版の内容で、新しい版を作る。途中の版は残る。
  async function restore(id, revision) {
    try {
      const text = await versionText(id, revision);
      return text === null ? { ok: false, error: 'gone' } : save(id, { text, from: revision });
    } catch (reason) { return failure(reason); }
  }
  // 置き場所を変える。別のプロジェクトへ移すときは、下の文書も一緒に移す。
  async function place(id, { project, parent }) {
    const item = find(id);
    if (!canEdit()) return { ok: false, error: 'permission-denied' };
    if (!item) return { ok: false, error: 'gone' };
    if (parent && find(parent)?.project !== project) return { ok: false, error: 'invalid-parent' };
    if (!canPlace(id, parent)) return { ok: false, error: 'too-deep' };
    const changes = { [`index/${id}/parent`]: parent || null, [`index/${id}/order`]: nextOrder(project, parent) };
    if (project !== item.project) for (const each of [id, ...descendants(id)]) changes[`index/${each}/project`] = project;
    try { await write(changes); return { ok: true }; } catch (reason) { return failure(reason); }
  }
  // 同じ親の中で、1つ上か下と入れ替える。
  async function shift(id, step) {
    const item = find(id), row = tree(item?.project).filter(other => (find(other.parent) ? other.parent : '') === (find(item.parent) ? item.parent : '')), at = row.findIndex(other => other.id === id), to = at + step;
    if (!canEdit() || at < 0 || !row[to]) return { ok: false, error: 'invalid-parent' };
    [row[at], row[to]] = [row[to], row[at]];
    try { await write(Object.fromEntries(row.map((other, order) => [`index/${other.id}/order`, order + 1]))); return { ok: true }; } catch (reason) { return failure(reason); }
  }
  // 消した文書の下にあった文書は、1段上へ移す。
  async function remove(id) {
    const item = find(id);
    if (!canEdit()) return { ok: false, error: 'permission-denied' };
    if (!item) return { ok: true };
    const changes = Object.fromEntries(['index', 'body', 'history', 'text', 'editing'].map(kind => [`${kind}/${id}`, null]));
    for (const child of all().filter(other => other.parent === id)) changes[`index/${child.id}/parent`] = item.parent || null;
    return root.WorkBoardTrash.around('delete.document', id, [{ kind: 'document', id }], async () => { try { await write(changes); return { ok: true }; } catch (reason) { return failure(reason); } }, { refused: { ok: false, error: 'audit-failed' } });
  }

  // ---- 編集中の印 ----------------------------------------------------------
  // 通信が切れたり画面を閉じたりすると、サーバー側が消す。
  async function setEditing(id) {
    await ready;
    if (!session.account || marked === id) return;
    const { ref, set, onDisconnect } = session.sdk.database, spot = doc => ref(session.db, path(`editing/${doc}/${me()}`)), before = marked;
    marked = id;
    try {
      if (before) { await onDisconnect(spot(before)).cancel(); await set(spot(before), null); }
      if (id && marked === id) { await onDisconnect(spot(id)).remove(); await set(spot(id), { name: myName(), at: now() }); }
    } catch (error) { console.warn('編集中の印を付けられませんでした', error); }
  }

  root.WorkBoardProjectDocuments = Object.freeze({ LIMITS, open, state: () => state, canEdit, all, find, tree, descendants, canPlace, watch, unwatch, current, create, save, restore, place, shift, remove, versions, versionText, setEditing, ready,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); } });
})(globalThis);
