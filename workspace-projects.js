// プロジェクト、計画の項目、タスク番号の保存を受け持つ。
// タスク本体の保存は app.js の書き込み経路（版の照合つき）をそのまま使い、ここでは別の経路を作らない。
import './project-core.js';

const core = globalThis.WorkBoardProjectCore;
const PLAN_LIMIT = 200, STARTER_TASKS = 200;
const NUMBERING_DELAY = 1200;
const VALUE_LABELS = { status: '状態', assignee: '担当', priority: '優先度', category: '分類' };
const CHANGE_NAMES = { bulk: '一括変更', undo: '変更の取り消し', detail: '詳細画面からの変更' };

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
  // 追加の項目の値。項目を消しても、戻せる間は値を残す。どのプロジェクトにも無くなった項目の値だけを落とす。
  function fieldsOf(before, next, existing, raw) {
    const stored = existing?.fields || {}, project = find(next.projectId), moved = next.projectId !== before.projectId;
    if (raw === undefined && !moved) return { values: existing?.fields };
    const base = moved ? { ...stored, ...core.carryFields(find(before.projectId), project, stored) } : stored;
    const { values, errors } = core.readFields(project, raw, base, { checkRequired: raw !== undefined });
    if (errors.length) return { errors };
    const active = new Set(core.fieldList(project).map(field => field.id));
    const known = new Set(projects.flatMap(item => Object.keys(item.fields)));
    return { values: { ...Object.fromEntries(Object.entries(stored).filter(([id]) => known.has(id) && !active.has(id))), ...values } };
  }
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
    const extra = fieldsOf(before, next, existing, command.fields);
    if (extra.errors) return { error: 'invalid-fields', invalid: extra.errors };
    return { fields: { ...next, fields: extra.values } };
  }
  // 追加の項目で変わったもの。履歴に残す文章にする。
  function describeFields(before, after) {
    return core.fieldList(find(after.projectId)).map(field => ({ field, from: core.fieldText(field, before.fields?.[field.id]), to: core.fieldText(field, after.fields?.[field.id]) }))
      .filter(({ from, to }) => from !== to).map(({ field, from, to }) => `${field.name}: ${(from || 'なし').slice(0, 40)} → ${(to || 'なし').slice(0, 40)}`);
  }
  function describe(before, after, start) {
    const names = [], projectName = id => find(id)?.name || 'なし';
    if (before.projectId !== after.projectId) names.push(`プロジェクト: ${projectName(before.projectId)} → ${projectName(after.projectId)}`);
    if (before.milestoneId !== after.milestoneId) names.push(`マイルストーン: ${find(after.projectId)?.milestones[after.milestoneId]?.name || 'なし'}`);
    if (before.parentId !== after.parentId) names.push(`親タスク: ${taskById(after.parentId)?.title || 'なし'}`);
    if (before.estimate !== after.estimate) names.push(`予定時間: ${after.estimate || 0}時間`);
    if (before.actual !== after.actual) names.push(`記録とは別の実績時間: ${after.actual || 0}時間`);
    if (start) names.push(`開始日: ${start.before || 'なし'} → ${start.after || 'なし'}`);
    const due = task => [task.dueDate, task.dueTime].filter(Boolean).join(' ') || 'なし';
    if (due(before) !== due(after)) names.push(`期限: ${due(before)} → ${due(after)}`);
    const reason = task => task.completedReason || choices().completedReason[0];
    if (isCompleted(before.status) && isCompleted(after.status) && reason(before) !== reason(after)) names.push(`完了の理由: ${reason(before)} → ${reason(after)}`);
    if (isCompleted(before.status) && isCompleted(after.status) && (before.completedMemo || '') !== (after.completedMemo || '')) names.push(`完了メモ: ${(after.completedMemo || 'なし').slice(0, 40)}`);
    for (const [key, label] of Object.entries(VALUE_LABELS)) if (before[key] !== after[key]) names.push(`${label}: ${before[key]} → ${after[key]}`);
    return [...names, ...describeFields(before, after)];
  }

  // 状態・担当・優先度・分類・時刻。選べる値だけを受け付ける。
  // 完了にする操作は定期タスクの次回分も作るため、ここでは受け付けない。取り消しで完了へ戻すときだけ許す。
  function valuesOf(patch, existing, projectId) {
    const values = {}, options = choices(projectId);
    for (const key of Object.keys(VALUE_LABELS)) {
      if (patch[key] === undefined || patch[key] === existing[key]) continue;
      if (!options[key].includes(patch[key])) return null;
      values[key] = patch[key];
    }
    if (patch.completedReason !== undefined) {
      if (!isCompleted(existing.status) || !options.completedReason.includes(patch.completedReason)) return null;
      values.completedReason = patch.completedReason;
    }
    if (patch.completedMemo !== undefined) {
      if (!isCompleted(existing.status) || String(patch.completedMemo).length > 1000) return null;
      values.completedMemo = String(patch.completedMemo).trim();
    }
    if (patch.dueTime !== undefined) {
      if (patch.dueTime && !/^\d{2}:\d{2}$/.test(patch.dueTime)) return null;
      values.dueTime = patch.dueTime;
    }
    if (values.status !== undefined) {
      const done = isCompleted(values.status);
      if (done && !patch.completion) return null;
      Object.assign(values, done
        ? { completedAt: Number(patch.completion.at) || 0, completedMemo: String(patch.completion.memo || ''), completedReason: String(patch.completion.reason || ''), completedFrom: isCompleted(existing.status) ? '' : existing.status }
        : { completedAt: 0, completedMemo: '', completedReason: '', completedFrom: '' });
    }
    return values;
  }

  // プロジェクトを移すと使えなくなる状態の、移し先。選ばれていないときは、呼び出し側が利用者へ尋ねる。
  function statusFor(status, projectId, statusMap) {
    const allowed = choices(projectId).status;
    if (allowed.includes(status)) return { status };
    const mapped = statusMap?.[status];
    return mapped && allowed.includes(mapped) && !isCompleted(mapped) ? { status: mapped } : { missing: status };
  }
  const statusRequired = (missing, projectId) => ({ ok: false, error: 'status-required', missing: [...new Set(missing)],
    choices: choices(projectId).status.filter(status => !isCompleted(status)), projectName: find(projectId)?.name || '' });
  const descendantsOf = id => core.buildTree(tasks()).descendantsOf(id);
  // 編集画面でプロジェクトを変えるとき、下のタスクに移し先の要る状態が無いかを、保存する前に確かめる。
  function childrenBlock(id, projectId, statusMap) {
    const missing = descendantsOf(id).filter(task => (task.projectId || '') !== projectId).map(task => statusFor(task.status, projectId, statusMap).missing).filter(Boolean);
    return missing.length ? statusRequired(missing, projectId) : null;
  }

  // 複数のタスクを、1回の更新でまとめて保存する。1件でも他の端末と重なれば、全体を保存しない。
  // follow の付いたものは、親と一緒に移すタスク。親子の関係は変えない。
  async function plan(items, { source = '', statusMap = null } = {}) {
    if (!Array.isArray(items) || !items.length || items.length > PLAN_LIMIT) return { ok: false, error: 'invalid-input' };
    const known = starts()?.readSnapshot?.() || {}, now = Date.now(), user = currentUser();
    const queue = items.map(item => ({ id: String(item?.id || ''), revision: item?.revision, patch: item?.patch || {}, follow: Boolean(item?.follow) }));
    // 親を別のプロジェクトへ移すときは、子と孫も一緒に移す。
    for (const item of [...queue]) {
      const existing = taskById(item.id);
      if (item.patch.projectId === undefined || !existing || item.patch.projectId === (existing.projectId || '')) continue;
      for (const child of descendantsOf(item.id).filter(task => !queue.some(other => other.id === task.id))) {
        queue.push({ id: child.id, revision: child.revision, patch: { projectId: item.patch.projectId, milestoneId: item.patch.milestoneId ?? '' }, follow: true });
      }
    }
    if (new Set(queue.map(item => item.id)).size !== queue.length) return { ok: false, error: 'invalid-input' };
    const drafts = {}, guard = {}, startChanges = {}, missing = [];
    let blockedProject = '';
    for (const { id, revision, patch, follow } of queue) {
      const existing = taskById(id);
      if (!existing) return { ok: false, error: 'not-found' };
      if (revisionOf(existing.revision) !== revision) return { ok: false, error: 'revision-or-relation-mismatch' };
      // 親も同じプロジェクトへ一緒に移すときは、親子のまま移す。
      const parentMoves = patch.parentId === undefined && queue.some(item => item.id === existing.parentId && item.patch.projectId === patch.projectId);
      const planned = planOf(follow ? { projectId: patch.projectId, milestoneId: patch.milestoneId } : patch, existing);
      if (planned.error) return { ok: false, error: planned.error };
      if (follow || (parentMoves && existing.parentId)) planned.fields.parentId = existing.parentId || '';
      const before = known[id] || {};
      const startDate = patch.startDate === undefined ? before.date || '' : String(patch.startDate || '');
      const dueDate = patch.dueDate === undefined ? existing.dueDate || '' : String(patch.dueDate || '');
      if ((startDate && !core.isDate(startDate)) || (dueDate && !core.isDate(dueDate)) || (startDate && dueDate && startDate > dueDate))
        return { ok: false, error: 'invalid-input' };
      const startChanged = startDate !== (before.date || '');
      const projectId = planned.fields.projectId, values = follow ? {} : valuesOf(patch, existing, projectId);
      if (!values) return { ok: false, error: 'invalid-input' };
      if (projectId !== (existing.projectId || '')) {
        const next = statusFor(values.status ?? existing.status, projectId, statusMap);
        if (next.missing) { missing.push(next.missing); blockedProject = projectId; continue; }
        if (next.status !== (values.status ?? existing.status)) values.status = next.status;
      }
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
    if (missing.length) return statusRequired(missing, blockedProject);
    if (!Object.keys(drafts).length) return { ok: true, changed: 0, ids: [] };
    return save('task-plan', drafts, guard, startChanges);
  }
  // paths を渡すと、プロジェクトのうち変えた所だけを書く。ほかの人が同時に直した所を上書きしない。
  async function save(kind, drafts, guard, startChanges, project = null, paths = null, more = {}) {
    const extra = { ...more, ...Object.fromEntries(Object.entries(startChanges).map(([id, value]) => [`${sharedPath}/taskStarts/${id}`, value])) };
    if (project) {
      const { id, ...record } = project;
      if (paths) for (const [path, value] of Object.entries(paths)) extra[`${sharedPath}/projects/${id}/${path}`] = value;
      else extra[`${sharedPath}/projects/${id}`] = record;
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
  // 項目の定義。使っている名前の重なり、選択肢の無い選択、種類の変更は受け付けない。
  function validFields(fields, before = {}) {
    const list = Object.entries(fields || {}), active = list.filter(([, item]) => !item.deletedAt), names = active.map(([, item]) => core.same(item.name));
    return active.length <= core.LIMITS.fields && names.every(Boolean) && new Set(names).size === names.length
      && active.every(([, item]) => String(item.name).trim().length <= core.LIMITS.fieldName && core.FIELD_TYPES[item.type]
        && (!['select', 'multi'].includes(item.type) || (item.options?.length > 0 && item.options.length <= core.LIMITS.fieldOptions)))
      && list.every(([id, item]) => /^[A-Za-z0-9_-]{1,80}$/.test(id) && (!before[id] || before[id].type === item.type));
  }
  // 戻せる期間を過ぎた項目は、次に保存するときに消す。
  const keepFields = (fields, now) => Object.fromEntries(Object.entries(fields || {}).filter(([, item]) => !item.deletedAt || core.canRestoreField(item, now)));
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
  async function writeProject(id, revision, change, kind = 'project') {
    if (!canEdit()) return { ok: false, error: 'permission-denied' };
    return executeWrite(kind, id, async () => {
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
    // 状態は、使っているタスクの移し先と一緒に saveStatuses で変える。
    // 作るときだけは、使っているタスクがまだ無いので一緒に決められる。
    const statuses = command.values?.statuses;
    if ((statuses !== undefined && (existing || core.normalizeStatuses(statuses).length !== statuses.length)) || !validProject({ ...(existing || {}), ...command.values })
      || (command.values?.fields && !validFields(command.values.fields, existing?.fields))) return { ok: false, error: 'invalid-input' };
    if (command.values?.fields) command = { ...command, values: { ...command.values, fields: keepFields(command.values.fields, now) } };
    const result = await writeProject(target, revision, merged);
    return result.ok ? { ok: true, id: target } : result;
  }
  // プロジェクトの状態の一覧を変える。空にすると、共通の状態へ戻る。
  // 名前を変えた状態と、無くなる状態を使っているタスクは、moves の移し先へ同じ保存で移す。
  async function saveStatuses(command) {
    if (!canEdit()) return { ok: false, error: 'permission-denied' };
    const existing = find(String(command.id || ''));
    if (!existing) return { ok: false, error: 'not-found' };
    if (existing.revision !== command.revision) return { ok: false, error: 'revision-or-relation-mismatch' };
    const given = Array.isArray(command.statuses) ? command.statuses : [], statuses = core.normalizeStatuses(given);
    if (statuses.length !== given.length) return { ok: false, error: 'invalid-input' };
    const now = Date.now(), user = currentUser(), next = { ...existing, statuses, updatedAt: now, updatedBy: user };
    const allowed = core.statusNames(next) || choices('').status, drafts = {}, guard = {}, missing = [];
    for (const task of tasks().filter(item => item.projectId === existing.id)) {
      const target = command.moves?.[task.status] || task.status;
      if (target === task.status && allowed.includes(target)) continue;
      if (!allowed.includes(target) || isCompleted(target) || isCompleted(task.status)) { missing.push(task.status); continue; }
      const details = [`状態: ${task.status} → ${target}`];
      drafts[task.id] = { ...task, status: target, updatedAt: now, updatedBy: user, lastChange: makeActivityChange('状態変更', details),
        history: appendHistory(task.history, `プロジェクトの状態の一覧が変わりました（${details[0]}）。`), revision: revisionOf(task.revision) + 1 };
      guard[task.id] = revisionOf(task.revision);
    }
    if (missing.length) return { ok: false, error: 'status-required', missing: [...new Set(missing)] };
    const count = Object.keys(drafts).length;
    if (count > PLAN_LIMIT) return { ok: false, error: 'too-many' };
    if (!count) return writeProject(existing.id, existing.revision, current => ({ ...current, statuses, updatedAt: now, updatedBy: user }));
    return save('project-statuses', drafts, guard, {}, { ...next, revision: existing.revision + 1 });
  }
  async function deleteProject(command) {
    const existing = find(String(command.id || ''));
    if (!existing) return { ok: false, error: 'not-found' };
    if (tasks().some(task => task.projectId === existing.id)) return { ok: false, error: 'project-in-use' };
    if (existing.revision !== command.revision) return { ok: false, error: 'revision-or-relation-mismatch' };
    return writeProject(existing.id, existing.revision, () => null, 'project-delete');
  }

  // テンプレートから、プロジェクトと最初のタスクをまとめて作る。全部作るか、何も作らないかのどちらか。
  // 自作のテンプレートと複製では、項目（key）どうしの親子（parentKey）と前提（needs）も、新しいタスクどうしの関係として作る。
  async function startProject(command) {
    if (!canEdit()) return { ok: false, error: 'permission-denied' };
    const now = Date.now(), user = currentUser(), items = Array.isArray(command.tasks) ? command.tasks : [];
    if (!validProject(command.values) || !items.length || items.length > STARTER_TASKS
      || !validFields(command.values.fields)) return { ok: false, error: 'invalid-input' };
    const project = { ...core.normalizeProject({ ...command.values, archived: false, id: newId(), createdAt: now, createdBy: user, updatedAt: now, updatedBy: user }), revision: 1 };
    if (command.categories?.length) {
      const added = await addCategories(command.categories);
      if (!added?.ok) return added || { ok: false, error: 'write-failed' };
    }
    const drafts = {}, startChanges = {}, needs = {}, ids = new Map(items.map((item, index) => [item.key ?? index, newId()]));
    const status = core.statusNames(project)?.find(name => !isCompleted(name)) || defaultStatus(''), fieldErrors = [];
    items.forEach((item, index) => {
      const id = ids.get(item.key ?? index), extra = core.readFields(project, item.fields || {}, {}, { checkRequired: false });
      fieldErrors.push(...extra.errors);
      const task = normalizeTask({ title: item.title, description: item.description || '', descriptionFormat: item.descriptionFormat, requester: item.requester || '', tags: item.tags || [], checklist: item.checklist || [],
        assignee: item.assignee || user, status, priority: item.priority || '中', category: item.category, dueDate: item.dueDate || '', dueTime: item.dueDate ? item.dueTime || '' : '',
        projectId: project.id, milestoneId: project.milestones[item.milestoneId] ? item.milestoneId : '', parentId: ids.get(item.parentKey) || '', estimate: core.hours(item.estimate), fields: extra.values, id,
        createdBy: user, createdAt: now + index, updatedBy: user, updatedAt: now + index });
      task.lastChange = makeTaskChangeInfo(null, task);
      task.history = appendHistory([], command.source === 'copy' ? 'プロジェクトの複製で作成しました。' : 'テンプレートから作成しました。');
      drafts[task.id] = { ...task, revision: 1 };
      if (core.isDate(item.startDate)) startChanges[task.id] = { date: item.startDate, updatedAt: now, updatedBy: user, revision: 1 };
      const before = (item.needs || []).map(key => ids.get(key)).filter(other => other && other !== id);
      if (before.length) needs[id] = before;
    });
    if (fieldErrors.length) return { ok: false, error: 'invalid-fields', invalid: fieldErrors };
    // 新しいプロジェクトの状態は、まだ一覧に無いため、共通の状態として確かめる。
    const valid = Object.values(drafts).every(task => isValidTaskInput({ ...task, projectId: '', status: defaultStatus(''), tagsRaw: task.tags.join(','), checklistText: task.checklist.map(entry => entry.text).join('\n') }));
    if (!valid) return { ok: false, error: 'invalid-input' };
    const result = await save('project-start', drafts, Object.fromEntries(Object.keys(drafts).map(id => [id, -1])), startChanges, project, null,
      Object.fromEntries(Object.entries(needs).map(([id, list]) => [`${sharedPath}/workflowV148/dependencies/${id}`, Object.fromEntries(list.map(other => [other, true]))])));
    if (result.ok && localOnly()) for (const [id, list] of Object.entries(needs)) await window.WorkBoardWorkflowV152?.writeDependencies(id, list);
    return result.ok ? { ok: true, id: project.id, count: items.length } : result;
  }

  // マイルストーンを終える。残ったタスクの移動と、終えた日の結果を1回で保存する。
  // to は移す先のマイルストーン。空にすると、どのマイルストーンにも入れない。
  async function closeMilestone(command) {
    if (!canEdit()) return { ok: false, error: 'permission-denied' };
    const project = find(String(command.id || '')), id = String(command.milestoneId || ''), milestone = project?.milestones[id], to = String(command.to || '');
    if (!project || !milestone) return { ok: false, error: 'not-found' };
    if (project.revision !== command.revision || milestone.done) return { ok: false, error: 'revision-or-relation-mismatch' };
    const target = project.milestones[to];
    if ((to && (!target || target.done || to === id)) || !core.isDate(command.endedAt)) return { ok: false, error: 'invalid-input' };
    const now = Date.now(), user = currentUser(), drafts = {}, guard = {};
    const mine = tasks().filter(task => task.projectId === project.id && task.milestoneId === id);
    for (const task of mine.filter(item => !isCompleted(item.status))) {
      const details = [`マイルストーン: ${milestone.name} → ${target?.name || 'なし'}`];
      drafts[task.id] = { ...task, milestoneId: to, updatedAt: now, updatedBy: user, lastChange: makeActivityChange('計画の変更', details),
        history: appendHistory(task.history, `「${milestone.name}」を終え、残りを移しました（${details[0]}）。`), revision: revisionOf(task.revision) + 1 };
      guard[task.id] = revisionOf(task.revision);
    }
    if (Object.keys(drafts).length > PLAN_LIMIT) return { ok: false, error: 'too-many' };
    const view = mine.map(task => ({ due: task.dueDate, completed: isCompleted(task.status), completedAt: task.completedAt, estimate: task.estimate, actual: window.WorkBoardTaskWorkLogs.hoursOf(task) }));
    const ended = { ...milestone, done: true, result: core.milestoneResult(milestone, view, { endedAt: command.endedAt, movedTo: Object.keys(drafts).length ? target?.name || '' : '', by: user }) };
    const stamp = { updatedAt: now, updatedBy: user, revision: project.revision + 1 };
    if (!Object.keys(drafts).length) return writeProject(project.id, project.revision, current => ({ ...current, milestones: { ...current.milestones, [id]: ended }, updatedAt: now, updatedBy: user }));
    return save('milestone-close', drafts, guard, {}, { ...project, milestones: { ...project.milestones, [id]: ended }, ...stamp }, { [`milestones/${id}`]: ended, ...stamp });
  }
  async function dispatch(command) {
    if (command.type === 'milestone.close') return closeMilestone(command);
    if (command.type === 'project.save') return saveProject(command);
    if (command.type === 'project.statuses') return saveStatuses(command);
    if (command.type === 'project.delete') return deleteProject(command);
    if (command.type === 'project.start') return startProject(command);
    if (command.type === 'task.plan') return plan(command.items, command);
    return { ok: false, error: 'unsupported-action' };
  }

  // 編集画面から親タスクのプロジェクトを変えたとき、子と孫をあとから同じプロジェクトへそろえる。
  async function alignChildren(id, statusMap) {
    const projectId = taskById(id)?.projectId || '', strays = descendantsOf(id).filter(task => (task.projectId || '') !== projectId);
    if (strays.length) await plan(strays.map(task => ({ id: task.id, revision: revisionOf(task.revision), patch: { projectId, milestoneId: '' }, follow: true })), { statusMap });
  }
  // 途中の段のタスクを消したとき、その下のタスクを1つ上の親へつなぎ直す。
  async function liftChildren(children, parentId) {
    const items = children.map(taskById).filter(Boolean).map(task => ({ id: task.id, revision: revisionOf(task.revision), patch: { parentId } }));
    if (items.length) await plan(items);
  }

  return Object.freeze({
    start, dispatch, find, planOf, describeFields, childrenBlock, alignChildren, liftChildren, descendantsOf, assignNumbers,
    snapshot: () => projects.map(project => ({ ...project, milestones: { ...project.milestones }, links: [...project.links], statuses: project.statuses.map(item => ({ ...item })), fields: { ...project.fields } })),
    numberOf: id => Number(numbering.ids[id]) || 0
  });
}
