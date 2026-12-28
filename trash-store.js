// ごみ箱の保存。消す前に写しを roomsV2/{board}/trash へ置き、消せたら残し、消せなかったら写しを片付ける。
// 一覧（index）と中身（body）を分け、中身は1つの文字列にする。共有データ全体を読み書きする処理に含めないよう、shared の外に置く。
// 戻す計算は trash-core.js、画面は origin-trash.js。
(function installTrashStore(root) {
  'use strict';
  const core = root.WorkBoardTrashCore, audit = root.WorkBoardAudit;
  if (!core || !audit || root.WorkBoardTrash) return;
  const BODY_LIMIT = 2500000, SWEEP_KEY = 'work-board-trash-swept:', SWEEP_LIMIT = 40, TOGETHER = 20;
  const clean = value => value && typeof value === 'object' ? value : {};
  const listeners = new Set();
  let session = null, recent = null;
  const ready = Promise.resolve(root.WorkBoardSession?.ready).then(value => { session = value || {}; });
  const available = () => Boolean(session?.account);
  const base = child => `roomsV2/${session.roomId}/${child}`;
  const read = async child => { const { ref, get } = session.sdk.database; return (await get(ref(session.db, base(child)))).val(); };
  const write = async changes => { const { ref, update } = session.sdk.database; await update(ref(session.db), Object.fromEntries(Object.entries(changes).map(([child, value]) => [base(child), value]))); };
  const emit = () => { for (const listener of listeners) listener(); };
  const errorOf = error => /permission/i.test(`${error?.code || ''} ${error?.message || ''}`) ? 'changed' : 'network';

  // ---- 写しを取る ----
  async function capture(kind, id) {
    if (kind === 'document') {
      const [index, body, history, text, all] = await Promise.all([...['index', 'body', 'history', 'text'].map(part => read(`documents/${part}/${id}`)), read('documents/index')]);
      if (!index || !body) return null;
      const value = { index, body, history: clean(history), text: clean(text), children: Object.keys(clean(all)).filter(other => all[other].parent === id) };
      // 版が多く大きすぎる文書は、古い版から写しを外す。いまの本文は必ず残す。
      for (const revision of Object.keys(value.text).sort((a, b) => a - b)) { if (JSON.stringify(value).length <= BODY_LIMIT) break; delete value.text[revision]; delete value.history[revision]; }
      return { title: index.title, project: index.project, value };
    }
    const record = await read(core.placeOf(kind, id));
    if (!record) return null;
    if (kind !== 'task') return { title: record.title || record.name || '', project: '', value: { record } };
    const now = root.WorkBoardPaletteBridge.readSnapshot(), knowledge = now.knowledge.filter(item => item.taskId === id).map(item => item.id);
    const [start, number, ...rows] = await Promise.all([read(`shared/taskStarts/${id}`), read(`shared/numbering/ids/${id}`), ...knowledge.map(other => read(`shared/knowledge/${other}`))]);
    return { title: record.title, project: record.projectId || '', number, value: { record, start, knowledge: Object.fromEntries(knowledge.map((other, at) => [other, rows[at]]).filter(([, value]) => value)),
      schedules: now.schedules.filter(item => item.relatedTaskId === id).map(item => item.id), children: now.tasks.filter(item => item.parentId === id).map(item => item.id) } };
  }
  async function keep(items) {
    const { serverTimestamp } = session.sdk.database, group = root.crypto.randomUUID(), kept = [];
    for (let at = 0; at < items.length; at += TOGETHER) {
      const copies = (await Promise.all(items.slice(at, at + TOGETHER).map(async item => ({ ...item, copy: await capture(item.kind, item.id) })))).filter(item => item.copy), changes = {};
      for (const { kind, id, copy } of copies) {
        const key = core.keyOf(kind, id);
        changes[`trash/index/${key}`] = { at: serverTimestamp(), by: session.user, uid: session.uid, kind, ref: id, place: core.placeOf(kind, id), title: String(copy.title || '（題名なし）').slice(0, 120), group,
          ...(copy.project ? { project: copy.project } : {}), ...(Number(copy.number) ? { number: Number(copy.number) } : {}) };
        changes[`trash/body/${key}`] = JSON.stringify(copy.value); kept.push(key);
      }
      if (copies.length) await write(changes);
    }
    return kept;
  }
  const dropped = keys => Object.fromEntries(keys.flatMap(key => [[`trash/index/${key}`, null], [`trash/body/${key}`, null]]));
  const discard = keys => write(dropped(keys)).catch(error => console.warn('使わなかった写しを片付けられませんでした', error));

  // 記録 → 写し → 消す、の順に行う。前の段が失敗したら、後の段は行わない。
  function around(action, target, items, operation, options) {
    return audit.around(action, target, async () => {
      await ready;
      if (!available()) return operation();
      const keys = await keep(items);
      let result;
      try { result = await operation(); } catch (error) { await discard(keys); throw error; }
      if (result === false || result?.ok === false) { await discard(keys); return result; }
      recent = { keys, at: Date.now() }; emit();
      return result;
    }, options);
  }
  // 直前に消したもの。お知らせの「元に戻す」が、1回だけ受け取る。
  function claim() { const value = recent; recent = null; return value && value.keys.length && Date.now() - value.at < 15000 ? value.keys : null; }

  // ---- 見る・戻す・片付ける ----
  const state = async () => { const [shared, documents, trash] = await Promise.all([read('shared'), read('documents/index'), read('trash/index')]); return { shared: clean(shared), documents: clean(documents), trash: clean(trash) }; };
  async function list() {
    await ready;
    if (!available()) return [];
    const items = Object.entries(clean(await read('trash/index'))).map(([key, item]) => ({ key, ...item }));
    // 消す途中で画面が閉じると、元が残ったまま写しだけができる。元があるものは、ごみ箱に出さずに片付ける。
    const present = await Promise.all(items.map(item => read(item.place).then(value => value !== null, () => false)));
    const live = items.filter((_, at) => present[at]);
    if (live.length && session.canEdit) void discard(live.map(item => item.key));
    return items.filter((_, at) => !present[at]).sort((a, b) => b.at - a.at);
  }
  async function restore(keys) {
    const lost = [];
    let done = 0;
    for (const key of keys) {
      try {
        const [current, text] = await Promise.all([state(), read(`trash/body/${key}`)]), item = current.trash[key];
        if (!item || !text) return { ok: false, error: 'gone', done, lost };
        const { kind, ref: id } = item;
        const plan = core.planRestore({ kind, id, body: JSON.parse(text), current, by: session.user, now: Date.now(), historyId: root.crypto.randomUUID() });
        if (plan.error) return { ok: false, error: plan.error, done, lost };
        const log = await audit.entry(`restore.${kind}`, item.number ? `#${item.number}` : id), { ref, update } = session.sdk.database;
        await update(ref(session.db), { ...Object.fromEntries(Object.entries({ ...plan.changes, ...dropped([key]) }).map(([child, value]) => [base(child), value])), ...log,
          ...(Object.keys(plan.guard).length ? { [base(`personal/${session.uid}/writeGuard`)]: { tasks: plan.guard } } : {}) });
        lost.push(...plan.lost); done += 1;
      } catch (error) { console.warn('ごみ箱から戻せませんでした', error); return { ok: false, error: errorOf(error), done, lost }; }
    }
    emit();
    return { ok: true, done, lost: [...new Set(lost)] };
  }
  // 完全に消す。添付は、先にサーバーから消す。残ったら写しも残し、次の機会にやり直す。
  async function erase(items, action = 'delete.forever') {
    if (session.role !== 'admin') return { ok: false, error: 'permission-denied', done: 0 };
    let done = 0;
    for (const item of items) {
      try {
        if (['task', 'document'].includes(item.kind) && !await root.WorkBoardFiles.clear(item.kind, item.ref)) return { ok: false, error: 'files', done };
        const extra = {};
        if (item.kind === 'task') {
          for (const uid of Object.keys(clean(await read(`watchers/${item.ref}`)))) extra[`watchers/${item.ref}/${uid}`] = null;
          for (const type of ['dependencies', 'relations']) extra[`shared/workflowV148/${type}/${item.ref}`] = null;
        }
        const log = await audit.entry(action, item.number ? `#${item.number}` : item.ref), { ref, update } = session.sdk.database;
        await update(ref(session.db), { ...Object.fromEntries(Object.entries({ ...dropped([item.key]), ...extra }).map(([child, value]) => [base(child), value])), ...log });
        done += 1;
      } catch (error) { console.warn('完全に消せませんでした', error); return { ok: false, error: errorOf(error), done }; }
    }
    emit();
    return { ok: true, done };
  }
  // 30日を過ぎたもの。管理者がボードを開いたとき、1日1回だけ片付ける。
  async function sweep() {
    await ready;
    if (!available() || session.role !== 'admin') return;
    const mark = SWEEP_KEY + session.roomId, today = new Date().toDateString();
    try { if (root.localStorage.getItem(mark) === today) return; root.localStorage.setItem(mark, today); } catch { /* 印を残せない端末では、開くたびに確かめる */ }
    try {
      const { ref, get, query, orderByChild, endAt, limitToFirst } = session.sdk.database;
      const found = clean((await get(query(ref(session.db, base('trash/index')), orderByChild('at'), endAt(Date.now() - core.DAYS * core.DAY), limitToFirst(SWEEP_LIMIT)))).val());
      const items = Object.entries(found).map(([key, item]) => ({ key, ...item }));
      // 元があるものは写しだけを片付ける。添付や見守りには触れない。
      const present = await Promise.all(items.map(item => read(item.place)));
      const live = items.filter((_, at) => present[at] !== null), old = items.filter((_, at) => present[at] === null);
      if (live.length) await discard(live.map(item => item.key));
      if (old.length) await erase(old, 'delete.expired');
    } catch (error) { console.warn('期限を過ぎたごみ箱を片付けられませんでした', error); }
  }
  const advice = () => available() ? `${core.DAYS}日以内なら、「その他」の「ごみ箱」から戻せます。` : '削除は元に戻せません。';

  root.WorkBoardTrash = Object.freeze({ ready, available, around, claim, list, restore, erase, sweep, advice, canRestore: () => available() && session.canEdit !== false, canErase: () => available() && session.role === 'admin',
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); } });
})(typeof window === 'undefined' ? globalThis : window);
