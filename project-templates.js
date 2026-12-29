// プロジェクトの複製と、ボードで共有する自作のテンプレート。
// 元のプロジェクトから「写し」を作り、新しい開始日に合わせて並べ直す。保存は workspace-projects.js の project.start が1回で行う。
// テンプレートは、一覧に出す情報（projectTemplates/index）と中身（projectTemplates/body）を分け、中身は選んだときだけ読む。
// 共有データ全体を読み書きする処理（削除など）を重くしないよう、shared の外に置く。
(function installProjectTemplates(root) {
  'use strict';
  const core = root.WorkBoardProjectCore;
  if (!core || root.WorkBoardProjectTemplates) return;

  const LIMITS = Object.freeze({ tasks: 200, templates: 20, bytes: 400000 }), LOCAL_KEY = 'work-board-project-templates:';
  const COPIED = ['title', 'description', 'descriptionFormat', 'priority', 'category', 'requester', 'dueTime'];

  // tasks には、開始日 startDate を足したタスクを渡す。needs(id) は前提タスクの一覧。
  // 担当は写しに含めるが、テンプレートとして残すときは含めない。コメント、実績、履歴、繰り返しの設定、完了の記録は写さない。
  // 日付の早い順に、親のすぐ下へ子を並べる。
  function inOrder(tasks, tree) {
    const at = task => task.startDate || task.dueDate || '9999', sort = list => [...list].sort((a, b) => at(a).localeCompare(at(b)) || (a.createdAt || 0) - (b.createdAt || 0));
    const walk = list => sort(list).flatMap(task => [task, ...walk(tree.childrenOf(task.id))]);
    return walk(tree.roots);
  }
  function capture(project, tasks, { needs = () => [], withAssignee = true } = {}) {
    const ids = new Set(tasks.map(task => task.id)), tree = core.buildTree(tasks), milestones = {};
    for (const [id, item] of Object.entries(project.milestones || {})) milestones[id] = { name: item.name, startDate: item.startDate || '', dueDate: item.dueDate || '' };
    const fields = Object.fromEntries(core.fieldList(project).map(({ id, ...item }) => [id, item]));
    const list = inOrder(tasks, tree).map(task => ({
      key: task.id, ...Object.fromEntries(COPIED.filter(name => task[name]).map(name => [name, task[name]])),
      tags: [...(task.tags || [])], checklist: (task.checklist || []).map(item => item.text), estimate: core.hours(task.estimate),
      startDate: task.startDate || '', dueDate: task.dueDate || '', milestoneId: milestones[task.milestoneId] ? task.milestoneId : '',
      parentKey: tree.parentOf(task)?.id || '', needs: needs(task.id).filter(id => ids.has(id)),
      fields: Object.fromEntries(Object.entries(task.fields || {}).filter(([id]) => fields[id])), ...(withAssignee ? { assignee: task.assignee || '' } : {})
    }));
    const dates = [...list, ...Object.values(milestones)].flatMap(item => [item.startDate, item.dueDate]).filter(core.isDate).sort();
    return { base: dates[0] || '', project: { name: project.name, color: project.color, description: project.description || '', links: project.links || [], statuses: project.statuses || [], fields, milestones }, tasks: list };
  }

  // 写しを start から始まる日程に並べ直す。休みに当たる日は、次の働く日へ動かす（keepDays のときは動かさない）。
  function place(copy, { name, start, isHoliday = () => false, keepDays = false, assignee = '' }) {
    const delta = copy.base && core.isDate(start) ? core.daysBetween(copy.base, start) : 0;
    const off = date => [0, 6].includes(new Date(`${date}T00:00:00Z`).getUTCDay()) || isHoliday(date);
    const move = date => {
      if (!core.isDate(date)) return '';
      let next = core.addDays(date, delta);
      for (let guard = 0; !keepDays && off(next) && guard < 14; guard += 1) next = core.addDays(next, 1);
      return next;
    };
    const dateFields = Object.entries(copy.project.fields || {}).filter(([, field]) => field.type === 'date').map(([id]) => id);
    const milestones = Object.fromEntries(Object.entries(copy.project.milestones || {}).map(([id, item]) => [id, { name: item.name, startDate: move(item.startDate), dueDate: move(item.dueDate) }]));
    const tasks = copy.tasks.map(task => ({ ...task, startDate: move(task.startDate), dueDate: move(task.dueDate), checklist: (task.checklist || []).map(text => ({ text, done: false })),
      fields: Object.fromEntries(Object.entries(task.fields || {}).map(([id, value]) => [id, dateFields.includes(id) ? move(value) : value]).filter(([, value]) => value !== '')), assignee: assignee || task.assignee || '' }));
    return { values: { ...copy.project, name, milestones }, tasks, categories: [...new Set(tasks.map(task => task.category).filter(Boolean))] };
  }

  // ---- テンプレートの保存 ----------------------------------------------------------
  let session = null, local = { index: {}, body: {} };
  const board = () => session?.roomId || new URLSearchParams(root.location.search).get('room') || root.localStorage.getItem('systemTaskRoomId') || 'default';
  const ready = Promise.resolve(root.WorkBoardSession?.ready).then(value => {
    session = value || { account: false };
    if (!session.account) try { local = { index: {}, body: {}, ...JSON.parse(root.localStorage?.getItem(LOCAL_KEY + board()) || '{}') }; } catch { /* 壊れた控えは空として扱う。 */ }
  });
  const path = child => `roomsV2/${session.roomId}/projectTemplates/${child}`;
  async function read(child) {
    await ready;
    if (!session.account) return child.split('/').reduce((value, key) => value?.[key], local) ?? null;
    const { ref, get } = session.sdk.database;
    return (await get(ref(session.db, path(child)))).val();
  }
  async function write(id, index, body) {
    await ready;
    if (!session.account) {
      const next = { index: { ...local.index }, body: { ...local.body } };
      if (index) { next.index[id] = index; next.body[id] = body; } else { delete next.index[id]; delete next.body[id]; }
      root.localStorage.setItem(LOCAL_KEY + board(), JSON.stringify(next));
      local = next;
      return;
    }
    const { ref, update, serverTimestamp } = session.sdk.database;
    await update(ref(session.db), { [path(`index/${id}`)]: index && { ...index, savedAt: serverTimestamp() }, [path(`body/${id}`)]: body });
  }
  const list = async () => Object.entries(await read('index') || {}).map(([id, item]) => ({ id, name: String(item?.name || ''), count: Number(item?.count) || 0, color: item?.color || '', by: String(item?.by || ''), savedAt: Number(item?.savedAt) || 0 }))
    .filter(item => item.name).sort((a, b) => a.name.localeCompare(b.name, 'ja'));
  async function load(id) {
    const body = await read(`body/${id}`);
    if (!body) return null;
    const value = JSON.parse(body);
    return Array.isArray(value?.tasks) && value.project ? value : null;
  }
  // 同じ名前のテンプレートは、中身を入れ替える。
  async function save(copy, { name, by }) {
    const words = String(name || '').trim(), body = JSON.stringify(copy);
    if (!words || words.length > core.LIMITS.name) return { ok: false, error: 'invalid-input' };
    if (!copy.tasks.length || copy.tasks.length > LIMITS.tasks) return { ok: false, error: 'too-many' };
    if (body.length > LIMITS.bytes) return { ok: false, error: 'too-large' };
    try {
      const all = await list(), same = all.find(item => item.name === words);
      if (!same && all.length >= LIMITS.templates) return { ok: false, error: 'limit' };
      const id = same?.id || root.crypto.randomUUID();
      await write(id, { name: words, count: copy.tasks.length, color: copy.project.color, by, savedAt: Date.now() }, body);
      return { ok: true, id, replaced: Boolean(same) };
    } catch (error) { console.warn('テンプレートを保存できませんでした', error); return { ok: false, error: 'write-failed' }; }
  }
  async function remove(id) {
    return root.WorkBoardAudit.around('delete.template', id, async () => {
      try { await write(id, null, null); return { ok: true }; }
      catch (error) { console.warn('テンプレートを消せませんでした', error); return { ok: false, error: 'write-failed' }; }
    }, { refused: { ok: false, error: 'audit-failed' } });
  }

  root.WorkBoardProjectTemplates = Object.freeze({ LIMITS, capture, place, list, load, save, remove });
})(globalThis);
