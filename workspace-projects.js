// プロジェクト、計画の項目、タスク番号の保存を受け持つ。
// タスク本体の保存は app.js の書き込み経路（版の照合つき）をそのまま使い、ここでは別の経路を作らない。
import './project-core.js';

const core = globalThis.WorkBoardProjectCore;
const PLAN_LIMIT = 200, STARTER_TASKS = 40;
const NUMBERING_DELAY = 1200;
const VALUE_LABELS = { status: '状態', assignee: '担当', priority: '優先度', category: '分類' };
const CHANGE_NAMES = { bulk: '一括変更', undo: '変更の取り消し' };

export function createProjectStore({
  sharedPath, localKey, api, canEdit, mode, tasks, currentUser, revisionOf, newId,
  choices, isCompleted, executeWrite, commitTaskSet, normalizeTask, makeTaskChangeInfo, appendHistory, makeActivityChange,
  isValidTaskInput, defaultStatus, addCategories, starts, onChange
}) {
  let projects = [], numbering = { next: 1, ids: {} }, timer = 0;
  const { db, ref, onValue, runTransaction } = api;
  const localOnly = () => mode() === 'local-only';
  const find = id => projects.find(project => project.id === id);
  const taskById = id => tasks().find(task => task.id === id);

  function setProjects(value) {
    projects = Object.entries(value || {}).map(([id, project]) => core.normalizeProject({ ...project, id }))
      .sort((a, b) => a.createdAt - b.createdAt || a.name.localeCompare(b.name, 'ja'));
  }
  function setNumbering(value) {
    numbering = { next: Math.max(1, Number(value?.next) || 1), ids: value?.ids && typeof value.ids === 'object' ? value.ids : {} };
  }
  function saveLocal() {
    localStorage.setItem(localKey, JSON.stringify({ projects: Object.fromEntries(projects.map(({ id, ...project }) => [id, project])), numbering }));
  }

  function start() {
    if (localOnly()) {
      let saved = {};
      try { saved = JSON.parse(localStorage.getItem(localKey) || '{}') || {}; } catch { /* 壊れた控えは空として扱う。 */ }
      setProjects(saved.projects); setNumbering(saved.numbering);
      assignNumbers();
      return;
    }
    // 読めない場合も、これまでのタスク操作は止めない。プロジェクトの画面だけが空になる。
    const failed = error => console.warn('Project data is unavailable', error);
    onValue(ref(db, `${sharedPath}/projects`), snapshot => { setProjects(snapshot.val()); onChange(); }, failed);
    onValue(ref(db, `${sharedPath}/numbering`), snapshot => { setNumbering(snapshot.val()); onChange(); assignNumbers(); }, failed);
  }

  // ---- タスク番号 ----------------------------------------------------------
  // 登録の古い順に、まだ番号の無いタスクへ付ける。採番はトランザクションなので、同時に動いても重ならない。
  function numbered(current) {
    const ids = { ...(current?.ids || {}) };
    let next = Math.max(1, Number(current?.next) || 1);
    const missing = tasks().filter(task => !ids[task.id])
      .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
    if (!missing.length) return null;
    for (const task of missing) { ids[task.id] = next; next += 1; }
    return { next, ids };
  }
  function assignNumbers() {
    if (timer || !canEdit()) return;
    timer = setTimeout(async () => {
      timer = 0;
      if (!['local-only', 'remote-online'].includes(mode()) || !numbered(numbering)) return;
      if (localOnly()) { numbering = numbered(numbering); saveLocal(); onChange(); return; }
      try { await runTransaction(ref(db, `${sharedPath}/numbering`), current => numbered(current) || undefined); }
      catch (error) { console.warn('Task numbers were not assigned', error); }
    }, NUMBERING_DELAY);
  }

  // ---- 計画の項目 ----------------------------------------------------------
  // command に無い項目は、今の値のまま残す。
  function planOf(command, existing, list = tasks()) {
    const before = core.planFields(existing);
    const next = { ...before };
    for (const key of ['projectId', 'milestoneId', 'parentId']) if (command[key] !== undefined) next[key] = String(command[key] || '');
    for (const key of ['estimate', 'actual']) {
      if (command[key] === undefined) continue;
      const number = command[key] === '' ? 0 : Number(command[key]);
      if (!Number.isFinite(number) || number < 0 || number > core.LIMITS.hours) return { error: 'invalid-input' };
      next[key] = core.hours(number);
    }
    if (next.projectId !== before.projectId) {
      if (next.projectId && !find(next.projectId)) return { error: 'not-found' };
      // 別のプロジェクトへ移すと、元のマイルストーンや親は意味を失う。
      if (command.milestoneId === undefined) next.milestoneId = '';
      if (command.parentId === undefined) next.parentId = '';
    }
    if (next.milestoneId && next.milestoneId !== before.milestoneId && !find(next.projectId)?.milestones[next.milestoneId]) return { error: 'invalid-input' };
    if (next.parentId && (next.parentId !== before.parentId || next.projectId !== before.projectId)) {
      const parent = list.find(task => task.id === next.parentId);
      const self = { ...core.planFields(existing), ...next, id: existing?.id || '(new)' };
      if (!parent || !core.canBeParent(self, { ...core.planFields(parent), id: parent.id }, list)) return { error: 'invalid-input' };
    }
    return { fields: next };
  }
  function describe(before, after, start) {
    const names = [], projectName = id => find(id)?.name || 'なし';
    if (before.projectId !== after.projectId) names.push(`プロジェクト: ${projectName(before.projectId)} → ${projectName(after.projectId)}`);
    if (before.milestoneId !== after.milestoneId) names.push(`マイルストーン: ${find(after.projectId)?.milestones[after.milestoneId]?.name || 'なし'}`);
    if (before.parentId !== after.parentId) names.push(`親タスク: ${taskById(after.parentId)?.title || 'なし'}`);
    if (before.estimate !== after.estimate) names.push(`予定時間: ${after.estimate || 0}時間`);
    if (before.actual !== after.actual) names.push(`実績時間: ${after.actual || 0}時間`);
    if (start) names.push(`開始日: ${start.before || 'なし'} → ${start.after || 'なし'}`);
    const due = task => [task.dueDate, task.dueTime].filter(Boolean).join(' ') || 'なし';
    if (due(before) !== due(after)) names.push(`期限: ${due(before)} → ${due(after)}`);
    const reason = task => task.completedReason || choices().completedReason[0];
    if (isCompleted(before.status) && isCompleted(after.status) && reason(before) !== reason(after)) names.push(`完了の理由: ${reason(before)} → ${reason(after)}`);
    for (const [key, label] of Object.entries(VALUE_LABELS)) if (before[key] !== after[key]) names.push(`${label}: ${before[key]} → ${after[key]}`);
    return names;
  }

  // 状態・担当・優先度・分類・時刻。選べる値だけを受け付ける。
  // 完了にする操作は定期タスクの次回分も作るため、ここでは受け付けない。取り消しで完了へ戻すときだけ許す。
  function valuesOf(patch, existing) {
    const values = {}, options = choices();
    for (const key of Object.keys(VALUE_LABELS)) {
      if (patch[key] === undefined || patch[key] === existing[key]) continue;
      if (!options[key].includes(patch[key])) return null;
      values[key] = patch[key];
    }
    if (patch.completedReason !== undefined) {
      if (!isCompleted(existing.status) || !options.completedReason.includes(patch.completedReason)) return null;
      values.completedReason = patch.completedReason;
    }
    if (patch.dueTime !== undefined) {
      if (patch.dueTime && !/^\d{2}:\d{2}$/.test(patch.dueTime)) return null;
      values.dueTime = patch.dueTime;
    }
    if (values.status !== undefined) {
      const done = isCompleted(values.status);
      if (done && !patch.completion) return null;
      Object.assign(values, done
        ? { completedAt: Number(patch.completion.at) || 0, completedMemo: String(patch.completion.memo || ''), completedReason: String(patch.completion.reason || '') }
        : { completedAt: 0, completedMemo: '', completedReason: '' });
    }
    return values;
  }

  // 複数のタスクを、1回の更新でまとめて保存する。1件でも他の端末と重なれば、全体を保存しない。
  async function plan(items, source = '') {
    if (!Array.isArray(items) || !items.length || items.length > PLAN_LIMIT) return { ok: false, error: 'invalid-input' };
    const known = starts()?.readSnapshot?.() || {}, now = Date.now(), user = currentUser();
    const queue = items.map(item => ({ id: String(item?.id || ''), revision: item?.revision, patch: item?.patch || {} }));
    // 親を別のプロジェクトへ移すときは、子も一緒に移す。
    for (const item of [...queue]) {
      const existing = taskById(item.id);
      if (item.patch.projectId === undefined || !existing || item.patch.projectId === (existing.projectId || '')) continue;
      for (const child of tasks().filter(task => task.parentId === item.id && !queue.some(other => other.id === task.id))) {
        queue.push({ id: child.id, revision: child.revision, patch: { projectId: item.patch.projectId, milestoneId: item.patch.milestoneId ?? '' }, follow: true });
      }
    }
    if (new Set(queue.map(item => item.id)).size !== queue.length) return { ok: false, error: 'invalid-input' };
    const drafts = {}, guard = {}, startChanges = {};
    for (const { id, revision, patch, follow } of queue) {
      const existing = taskById(id);
      if (!existing) return { ok: false, error: 'not-found' };
      if (revisionOf(existing.revision) !== revision) return { ok: false, error: 'revision-or-relation-mismatch' };
      const planned = follow
        ? { fields: { ...core.planFields(existing), projectId: patch.projectId, milestoneId: patch.milestoneId } } : planOf(patch, existing);
      if (planned.error) return { ok: false, error: planned.error };
      const before = known[id] || {};
      const startDate = patch.startDate === undefined ? before.date || '' : String(patch.startDate || '');
      const dueDate = patch.dueDate === undefined ? existing.dueDate || '' : String(patch.dueDate || '');
      if ((startDate && !core.isDate(startDate)) || (dueDate && !core.isDate(dueDate)) || (startDate && dueDate && startDate > dueDate))
        return { ok: false, error: 'invalid-input' };
      const startChanged = startDate !== (before.date || '');
      const values = follow ? {} : valuesOf(patch, existing);
      if (!values) return { ok: false, error: 'invalid-input' };
      const draft = normalizeTask({ ...existing, ...planned.fields, dueTime: existing.dueTime, ...values, dueDate, updatedAt: now, updatedBy: user });
      if (!dueDate) draft.dueTime = '';
      const details = describe({ ...existing, ...core.planFields(existing) }, draft, startChanged ? { before: before.date, after: startDate } : null);
      if (!details.length) continue;
      const name = CHANGE_NAMES[source];
      draft.lastChange = makeActivityChange(name || '計画の変更', details);
      draft.history = appendHistory(draft.history, `${name || '計画を変更しました'}（${details.join('、')}）。`);
      drafts[id] = { ...draft, revision: revision + 1 };
      guard[id] = revision;
      if (startChanged) startChanges[id] = { date: startDate, updatedAt: now, updatedBy: user, revision: (Number(before.revision) || 0) + 1 };
    }
    if (!Object.keys(drafts).length) return { ok: true, changed: 0, ids: [] };
    return save('task-plan', drafts, guard, startChanges);
  }
  async function save(kind, drafts, guard, startChanges, project = null) {
    const extra = Object.fromEntries(Object.entries(startChanges).map(([id, value]) => [`${sharedPath}/taskStarts/${id}`, value]));
    if (project) {
      const { id, ...record } = project;
      extra[`${sharedPath}/projects/${id}`] = record;
    }
    const result = await commitTaskSet(kind, drafts, guard, extra);
    if (!result.ok) return result;
    if (localOnly()) {
      if (Object.keys(startChanges).length) starts()?.storeLocal?.(startChanges);
      if (project) { setProjects({ ...Object.fromEntries(projects.map(item => [item.id, item])), [project.id]: project }); saveLocal(); }
    }
    return { ok: true, changed: Object.keys(drafts).length, ids: Object.keys(drafts) };
  }

  // ---- プロジェクト --------------------------------------------------------
  function validProject(values) {
    const name = String(values?.name || '').trim();
    const milestones = Object.values(values?.milestones || {});
    return name && name.length <= core.LIMITS.name && String(values.description || '').length <= core.LIMITS.description
      && milestones.length <= core.LIMITS.milestones && (values.links || []).length <= core.LIMITS.links
      && milestones.every(item => String(item.name || '').trim() && String(item.name).trim().length <= core.LIMITS.milestoneName
        && (!item.startDate || core.isDate(item.startDate)) && (!item.dueDate || core.isDate(item.dueDate))
        && (!item.startDate || !item.dueDate || item.startDate <= item.dueDate))
      && (values.links || []).every(item => core.isLink(item.url) && String(item.url).length <= core.LIMITS.linkUrl);
  }
  // values には変える項目だけを渡す。null を返す変更は削除。
  async function writeProject(id, revision, change) {
    if (!canEdit()) return { ok: false, error: 'permission-denied' };
    return executeWrite('project', id, async () => {
      if (localOnly()) {
        const current = find(id) || null;
        if (revisionOf(current?.revision) !== revision) throw new Error('revision-or-relation-mismatch');
        const next = change(current);
        const rest = Object.fromEntries(projects.filter(item => item.id !== id).map(item => [item.id, item]));
        setProjects(next ? { ...rest, [id]: { ...next, revision: revision + 1 } } : rest);
        saveLocal();
        return { committed: true };
      }
      const result = await runTransaction(ref(db, `${sharedPath}/projects/${id}`), current => {
        if (revisionOf(current?.revision) !== revision) return undefined;
        const next = change(current ? core.normalizeProject({ ...current, id }) : null);
        if (!next) return null;
        const { id: _, ...record } = next;
        return { ...record, revision: revision + 1 };
      });
      if (!result.committed) throw new Error('revision-or-relation-mismatch');
      return { committed: true };
    });
  }
  async function saveProject(command) {
    const id = String(command.id || ''), existing = id ? find(id) : null;
    if (id && !existing) return { ok: false, error: 'not-found' };
    const revision = existing ? command.revision : 0;
    if (existing && existing.revision !== revision) return { ok: false, error: 'revision-or-relation-mismatch' };
    const now = Date.now(), user = currentUser(), target = id || newId();
    const merged = current => core.normalizeProject({ ...(current || { createdAt: now, createdBy: user }), ...command.values, id: target, updatedAt: now, updatedBy: user });
    if (!validProject({ ...(existing || {}), ...command.values })) return { ok: false, error: 'invalid-input' };
    const result = await writeProject(target, revision, merged);
    return result.ok ? { ok: true, id: target } : result;
  }
  async function deleteProject(command) {
    const existing = find(String(command.id || ''));
    if (!existing) return { ok: false, error: 'not-found' };
    if (tasks().some(task => task.projectId === existing.id)) return { ok: false, error: 'project-in-use' };
    if (existing.revision !== command.revision) return { ok: false, error: 'revision-or-relation-mismatch' };
    return writeProject(existing.id, existing.revision, () => null);
  }

  // ひな形から、プロジェクトと最初のタスクをまとめて作る。全部作るか、何も作らないかのどちらか。
  async function startProject(command) {
    if (!canEdit()) return { ok: false, error: 'permission-denied' };
    const now = Date.now(), user = currentUser(), items = Array.isArray(command.tasks) ? command.tasks : [];
    if (!validProject(command.values) || !items.length || items.length > STARTER_TASKS) return { ok: false, error: 'invalid-input' };
    const project = { ...core.normalizeProject({ ...command.values, id: newId(), createdAt: now, createdBy: user, updatedAt: now, updatedBy: user }), revision: 1 };
    if (command.categories?.length) {
      const added = await addCategories(command.categories);
      if (!added?.ok) return added || { ok: false, error: 'write-failed' };
    }
    const drafts = {}, startChanges = {};
    items.forEach((item, index) => {
      const task = normalizeTask({ title: item.title, description: item.description || '', requester: '', tags: [], checklist: item.checklist || [],
        assignee: user, status: defaultStatus(), priority: item.priority || '中', category: item.category, dueDate: item.dueDate || '', dueTime: '',
        projectId: project.id, milestoneId: item.milestoneId || '', estimate: core.hours(item.estimate), id: newId(),
        createdBy: user, createdAt: now + index, updatedBy: user, updatedAt: now + index });
      task.lastChange = makeTaskChangeInfo(null, task);
      task.history = appendHistory([], 'ひな形から作成しました。');
      drafts[task.id] = { ...task, revision: 1 };
      if (core.isDate(item.startDate)) startChanges[task.id] = { date: item.startDate, updatedAt: now, updatedBy: user, revision: 1 };
    });
    const valid = Object.values(drafts).every(task => isValidTaskInput({ ...task, tagsRaw: '', checklistText: task.checklist.map(entry => entry.text).join('\n') }));
    if (!valid) return { ok: false, error: 'invalid-input' };
    const result = await save('project-start', drafts, Object.fromEntries(Object.keys(drafts).map(id => [id, -1])), startChanges, project);
    return result.ok ? { ok: true, id: project.id, count: items.length } : result;
  }

  async function dispatch(command) {
    if (command.type === 'project.save') return saveProject(command);
    if (command.type === 'project.delete') return deleteProject(command);
    if (command.type === 'project.start') return startProject(command);
    if (command.type === 'task.plan') return plan(command.items, command.source);
    return { ok: false, error: 'unsupported-action' };
  }

  // 編集画面から親タスクのプロジェクトを変えたとき、子をあとから同じプロジェクトへそろえる。
  async function alignChildren(id) {
    const parent = taskById(id);
    const strays = parent ? tasks().filter(task => task.parentId === id && (task.projectId || '') !== (parent.projectId || '')) : [];
    if (!strays.length) return;
    await plan(strays.map(task => ({ id: task.id, revision: revisionOf(task.revision), patch: { projectId: parent.projectId || '', parentId: id } })));
  }

  return Object.freeze({
    start, dispatch, planOf, alignChildren, assignNumbers,
    snapshot: () => projects.map(project => ({ ...project, milestones: { ...project.milestones }, links: [...project.links] })),
    numberOf: id => Number(numbering.ids[id]) || 0
  });
}
