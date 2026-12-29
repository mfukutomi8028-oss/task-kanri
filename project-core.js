// プロジェクトの計算（正規化、進み具合、バーンダウン、ガントの並び）。
// 画面にも保存先にも触れず、渡された値だけから結果を作る。
(function installProjectCore(root) {
  'use strict';
  if (root.WorkBoardProjectCore) return;

  const LIMITS = Object.freeze({ name: 40, description: 2000, milestoneName: 40, milestones: 50, links: 50, linkTitle: 60, linkUrl: 1000, hours: 9999, weekHours: 100, groups: 30, groupName: 20, groupMembers: 100,
    statuses: 10, statusName: 20, fields: 20, fieldName: 30, fieldOptions: 30, optionName: 40, fieldText: 200, fieldLong: 2000, fieldRestoreDays: 30, categoryTemplate: 1000 });
  // 先頭と最後の状態は、どのプロジェクトでも同じ。間だけをプロジェクトごとに決める。
  const FIRST_STATUS = '未着手', DONE_STATUS = '完了';
  const FIELD_TYPES = Object.freeze({ text: '文字', long: '長い文', number: '数字', date: '日付', select: '選択（1つ）', multi: '選択（複数）', check: 'チェック' });
  const COLOR_NAMES = Object.freeze({ indigo: '藍', teal: '青緑', green: '緑', amber: '黄土', orange: '橙', rose: '紅', purple: '紫', slate: '灰' });
  const COLORS = Object.freeze(Object.keys(COLOR_NAMES));
  const DAY = 86400000;
  const DATE = /^\d{4}-\d{2}-\d{2}$/;

  // 日付は「YYYY-MM-DD」の文字列で扱い、日数の計算だけ世界時で行う（夏時間や時刻の影響を受けない）。
  const toDay = text => Date.parse(`${text}T00:00:00Z`) / DAY;
  const fromDay = day => new Date(day * DAY).toISOString().slice(0, 10);
  const isDate = text => DATE.test(String(text || '')) && Number.isFinite(toDay(text)) && fromDay(toDay(text)) === text;
  const dateOr = text => isDate(text) ? text : '';
  const addDays = (text, count) => fromDay(toDay(text) + count);
  const daysBetween = (from, to) => toDay(to) - toDay(from);
  function dayOf(timestamp) {
    const value = Number(timestamp);
    if (!(value > 0)) return '';
    const d = new Date(value);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  const text = (value, limit) => String(value ?? '').trim().slice(0, limit);
  // 0.25時間単位。未入力は 0 とし、画面では空欄で表す。
  const hours = value => {
    const number = Number(value);
    return Number.isFinite(number) && number > 0 ? Math.min(LIMITS.hours, Math.round(number * 4) / 4) : 0;
  };
  // 作業時間の記録を含む実績は、分の端数があるため丸めない。
  const spent = value => { const number = Number(value); return Number.isFinite(number) && number > 0 ? number : 0; };
  const cents = value => Math.round(value * 100) / 100;
  // 1週間に使える時間。値を決めていない人は載せない（初期値は決めない）。
  function normalizeWeekHours(value) {
    const rows = new Map();
    for (const item of Array.isArray(value) ? value : Object.values(value || {})) {
      const name = String(item?.name || '').trim().slice(0, 40), amount = Math.min(LIMITS.weekHours, hours(item?.hours));
      if (name && amount) rows.set(name, { name, hours: amount });
    }
    return [...rows.values()];
  }
  // お知らせの相手をまとめたグループ。人は名前で持ち、いなくなった人は使うときに除く。
  function normalizePeopleGroups(value) {
    const seen = new Set();
    return (Array.isArray(value) ? value : Object.values(value || {})).map(item => ({ id: String(item?.id || ''), name: String(item?.name || '').trim().slice(0, LIMITS.groupName),
      members: [...new Set(Object.values(item?.members || {}).map(name => String(name || '').trim().slice(0, 40)).filter(Boolean))].slice(0, LIMITS.groupMembers) }))
      .filter(item => /^[A-Za-z0-9-]{3,60}$/.test(item.id) && item.name && !seen.has(item.id) && seen.add(item.id)).slice(0, LIMITS.groups);
  }
  const isLink = value => /^https?:\/\/[^\s]+$/i.test(String(value || ''));

  function normalizeMilestone(id, value) {
    const startDate = dateOr(value?.startDate), dueDate = dateOr(value?.dueDate);
    return { id: String(id), name: text(value?.name, LIMITS.milestoneName) || '名称未設定',
      startDate: startDate && dueDate && startDate > dueDate ? '' : startDate, dueDate, done: Boolean(value?.done),
      ...(value?.done && normalizeResult(value.result) ? { result: normalizeResult(value.result) } : {}) };
  }
  const same = value => String(value || '').normalize('NFKC').trim().toLocaleLowerCase();
  function normalizeStatuses(list) {
    const seen = new Set([same(FIRST_STATUS), same(DONE_STATUS)]), result = [];
    for (const item of Array.isArray(list) ? list : Object.values(list || {})) {
      const name = text(String(item?.name || '').normalize('NFKC'), LIMITS.statusName);
      if (!name || seen.has(same(name)) || result.length >= LIMITS.statuses) continue;
      seen.add(same(name));
      result.push({ name, color: COLORS.includes(item.color) ? item.color : 'slate' });
    }
    return result;
  }
  // プロジェクトが自分の状態を持たないときは null。呼び出し側が共通の状態を使う。
  const statusNames = project => project?.statuses?.length ? [FIRST_STATUS, ...project.statuses.map(item => item.name), DONE_STATUS] : null;
  const statusColor = (project, name) => project?.statuses?.find(item => item.name === name)?.color || (name === DONE_STATUS ? 'green' : 'slate');

  // 画面で選べる状態。snapshot は app.js の読み取り結果。複数のタスクでは、どれにも使える状態だけを返す。
  const taskStatuses = (snapshot, projectId) => statusNames(projectId ? snapshot.projects?.find(project => project.id === projectId) : null) || snapshot.commonStatuses || snapshot.statuses;
  function sharedStatuses(snapshot, tasks) {
    const lists = [...new Set(tasks.map(task => task.projectId || ''))].map(id => taskStatuses(snapshot, id));
    return lists.length ? lists[0].filter(name => lists.every(list => list.includes(name))) : snapshot.commonStatuses || snapshot.statuses;
  }

  // ---- 自由に足せる項目 ----------------------------------------------------
  function normalizeField(id, value, index) {
    const type = FIELD_TYPES[value?.type] ? value.type : 'text', options = [];
    if (type === 'select' || type === 'multi') for (const item of Array.isArray(value?.options) ? value.options : Object.values(value?.options || {})) {
      const name = text(item, LIMITS.optionName);
      if (name && !options.includes(name) && options.length < LIMITS.fieldOptions) options.push(name);
    }
    return { id, name: text(value?.name, LIMITS.fieldName) || '名称未設定', type, options, required: Boolean(value?.required),
      order: Number.isFinite(Number(value?.order)) ? Number(value.order) : index, deletedAt: Number(value?.deletedAt) || 0 };
  }
  const compareFields = (a, b) => a.order - b.order || a.name.localeCompare(b.name, 'ja');
  const allFields = project => Object.entries(project?.fields || {}).map(([id, item]) => ({ id, ...item })).sort(compareFields);
  const fieldList = project => allFields(project).filter(field => !field.deletedAt);
  const canRestoreField = (field, now) => field.deletedAt > 0 && now - field.deletedAt < LIMITS.fieldRestoreDays * DAY;
  const removedFields = (project, now) => allFields(project).filter(field => canRestoreField(field, now));

  // 入力された値を、項目の種類に合う形へそろえる。合わないときは error、空のときは value なし。
  function fieldValue(field, raw) {
    if (field.type === 'check') return raw === true || raw === 'true' || raw === 'on' || raw === '1' ? { value: true } : {};
    if (field.type === 'multi') {
      const list = [...new Set((Array.isArray(raw) ? raw : Object.values(raw && typeof raw === 'object' ? raw : raw ? [raw] : [])).map(item => String(item).trim()).filter(Boolean))];
      if (list.some(item => !field.options.includes(item))) return { error: '選択肢にない値です' };
      return list.length ? { value: field.options.filter(item => list.includes(item)) } : {};
    }
    const value = String(raw ?? '').trim();
    if (!value) return {};
    if (field.type === 'number') {
      const number = Number(value.normalize('NFKC').replace(/,/g, ''));
      return Number.isFinite(number) && Math.abs(number) <= 1e12 ? { value: number } : { error: '数字で入力してください' };
    }
    if (field.type === 'date') return isDate(value) ? { value } : { error: '日付が正しくありません' };
    if (field.type === 'select') return field.options.includes(value) ? { value } : { error: '選択肢にない値です' };
    const limit = field.type === 'long' ? LIMITS.fieldLong : LIMITS.fieldText;
    return value.length <= limit ? { value } : { error: `${limit}文字以内で入力してください` };
  }
  // 保存されている値の表示。項目の種類を変えることはできないので、値は必ず項目の種類に合う。
  function fieldText(field, value) {
    if (value === undefined || value === null || value === '' || value === false) return '';
    if (field.type === 'check') return 'はい';
    if (field.type === 'multi') return (Array.isArray(value) ? value : Object.values(value)).join('、');
    if (field.type === 'number') return Number(value).toLocaleString('ja-JP', { maximumFractionDigits: 10 });
    if (field.type === 'date') return String(value).replaceAll('-', '/');
    return String(value);
  }
  // 検索の言葉と、条件（選択・複数選択・チェック）で比べる札。札は「項目のID:値」の形。
  const fieldWords = (project, values) => fieldList(project).map(field => fieldText(field, values?.[field.id])).filter(Boolean).join(' ');
  const isChoice = field => ['select', 'multi', 'check'].includes(field.type);
  const fieldTags = (project, values) => fieldList(project).filter(isChoice).flatMap(field => {
    const value = values?.[field.id];
    return value === undefined || value === false ? [] : (field.type === 'check' ? ['はい'] : [value].flat()).map(item => `${field.id}:${item}`);
  });
  // 選択肢から外した値は、変えない限り残す（過去の記録を消さない）。必須の空欄と、合わない値は errors に入る。
  function readFields(project, raw, before = {}, { checkRequired = true } = {}) {
    const values = {}, errors = [];
    for (const field of fieldList(project)) {
      const given = raw && Object.hasOwn(raw, field.id), kept = before?.[field.id];
      const choices = [...field.options, ...(['select', 'multi'].includes(field.type) && kept ? [kept].flat().filter(item => !field.options.includes(item)) : [])];
      const unchanged = !given || JSON.stringify(raw[field.id]) === JSON.stringify(kept);
      const result = unchanged ? (kept === undefined ? {} : { value: kept }) : fieldValue({ ...field, options: choices }, raw[field.id]);
      if (result.error) errors.push({ id: field.id, name: field.name, message: result.error });
      else if (result.value !== undefined) values[field.id] = result.value;
      else if (checkRequired && field.required && field.type !== 'check') errors.push({ id: field.id, name: field.name, message: '入力してください' });
      else if (checkRequired && field.required) errors.push({ id: field.id, name: field.name, message: 'チェックしてください' });
    }
    return { values, errors };
  }
  // 別のプロジェクトへ移すとき、同じ名前・同じ種類の項目へ値を引き継ぐ。
  function carryFields(from, to, values) {
    const carried = {};
    for (const field of fieldList(from)) {
      const target = values?.[field.id] === undefined ? null : fieldList(to).find(item => item.type === field.type && same(item.name) === same(field.name));
      if (!target) continue;
      const result = fieldValue(target, values[field.id]);
      if (result.value !== undefined) carried[target.id] = result.value;
    }
    return carried;
  }

  // 分類ごとの色と、説明の書き出し。分類の名前は保存先のキーに使えない文字を含むため、一覧で持つ。
  function normalizeCategoryStyles(list) {
    const styles = new Map();
    for (const item of Array.isArray(list) ? list : Object.values(list || {})) {
      const name = String(item?.name || '').trim(), color = COLORS.includes(item?.color) ? item.color : '';
      const template = String(item?.template || '').replace(/\r\n?/g, '\n').slice(0, LIMITS.categoryTemplate);
      if (name && (color || template.trim())) styles.set(name, { name, color, template: template.trim() ? template : '' });
    }
    return [...styles.values()];
  }
  const categoryStyle = (styles, name) => (styles || []).find(item => item.name === name) || { name, color: '', template: '' };

  function normalizeProject(value) {
    const milestones = Object.entries(value?.milestones && typeof value.milestones === 'object' ? value.milestones : {})
      .filter(([, item]) => item && typeof item === 'object').slice(0, LIMITS.milestones)
      .map(([id, item]) => normalizeMilestone(id, item)).sort(compareMilestones);
    const links = (Array.isArray(value?.links) ? value.links : Object.values(value?.links || {}))
      .filter(item => isLink(item?.url)).slice(0, LIMITS.links)
      .map(item => ({ title: text(item.title, LIMITS.linkTitle) || item.url.slice(0, LIMITS.linkTitle), url: item.url.slice(0, LIMITS.linkUrl) }));
    const fields = Object.entries(value?.fields && typeof value.fields === 'object' ? value.fields : {})
      .filter(([, item]) => item && typeof item === 'object').map(([id, item], index) => normalizeField(id, item, index)).sort(compareFields);
    const time = key => Number.isFinite(Number(value?.[key])) ? Number(value[key]) : 0;
    return {
      id: String(value?.id || ''), name: text(value?.name, LIMITS.name) || '名称未設定',
      color: COLORS.includes(value?.color) ? value.color : COLORS[0],
      description: String(value?.description || '').slice(0, LIMITS.description), archived: Boolean(value?.archived),
      milestones: Object.fromEntries(milestones.map(({ id, ...item }) => [id, item])), links,
      statuses: normalizeStatuses(value?.statuses), fields: Object.fromEntries(fields.map(({ id, ...item }) => [id, item])),
      revision: Number.isSafeInteger(value?.revision) && value.revision >= 0 ? value.revision : 0,
      createdAt: time('createdAt'), createdBy: String(value?.createdBy || ''), updatedAt: time('updatedAt'), updatedBy: String(value?.updatedBy || '')
    };
  }
  // 期限の近い順。期限の無いものは最後。
  function compareMilestones(a, b) {
    return (a.dueDate || '9999').localeCompare(b.dueDate || '9999') || a.name.localeCompare(b.name, 'ja');
  }
  const milestoneList = project => Object.entries(project?.milestones || {})
    .map(([id, item]) => ({ id, ...item })).sort(compareMilestones);

  // タスクに足した計画の項目。古いタスクには無いので、必ずここを通して読む。
  function planFields(task) {
    return { projectId: String(task?.projectId || ''), milestoneId: String(task?.milestoneId || ''), parentId: String(task?.parentId || ''),
      estimate: hours(task?.estimate), actual: hours(task?.actual) };
  }

  // 親子は、親・子・孫の3段まで。親が消えている、輪になっている、4段目になる場合は、独立したタスクとして扱う。
  const MAX_DEPTH = 2;
  function buildTree(tasks) {
    const byId = new Map(tasks.map(task => [task.id, task]));
    const above = task => task?.parentId && task.parentId !== task.id ? byId.get(task.parentId) : undefined;
    const parentOf = task => {
      const parent = above(task), grand = above(parent);
      return !parent || (grand && (grand.id === task.id || above(grand))) ? null : parent;
    };
    const children = new Map(), roots = [];
    for (const task of tasks) {
      const parent = parentOf(task);
      if (!parent) { roots.push(task); continue; }
      if (!children.has(parent.id)) children.set(parent.id, []);
      children.get(parent.id).push(task);
    }
    const childrenOf = id => children.get(id) || [];
    const depthOf = task => { const parent = parentOf(task); return parent ? 1 + depthOf(parent) : 0; };
    const descendantsOf = id => childrenOf(id).flatMap(child => [child, ...descendantsOf(child.id)]);
    const heightOf = id => childrenOf(id).reduce((max, child) => Math.max(max, 1 + heightOf(child.id)), 0);
    // 親→子→孫の順に並べた行。folded に入っている親の下は出さない。
    const rowsOf = (list, compare, folded = new Set(), depth = 0) => list.slice().sort(compare).flatMap(task => {
      const below = childrenOf(task.id);
      return [{ task, depth, children: below.length }, ...(folded.has(task.id) ? [] : rowsOf(below, compare, folded, depth + 1))];
    });
    return { roots, childrenOf, parentOf, depthOf, descendantsOf, heightOf, rowsOf };
  }
  // 自分より下のタスク、別プロジェクトのタスク、3段を超えるタスクは、親に選べない。
  function canBeParent(task, candidate, tasks, tree = buildTree(tasks)) {
    if (candidate.id === task.id || candidate.projectId !== task.projectId) return false;
    if (tree.descendantsOf(task.id).some(item => item.id === candidate.id)) return false;
    return tree.depthOf(candidate) + 1 + tree.heightOf(task.id) <= MAX_DEPTH;
  }

  function progress(tasks, today) {
    const total = tasks.length, done = tasks.filter(task => task.completed).length;
    const open = tasks.filter(task => !task.completed);
    const estimate = tasks.reduce((sum, task) => sum + hours(task.estimate), 0);
    const actual = cents(tasks.reduce((sum, task) => sum + spent(task.actual), 0));
    return { total, done, open: open.length, percent: total ? Math.floor(done / total * 100) : 0,
      overdue: open.filter(task => task.due && task.due < today).length,
      dueSoon: open.filter(task => task.due && task.due >= today && task.due <= addDays(today, 7)).length,
      unscheduled: open.filter(task => !task.due).length, estimate, actual };
  }

  // 残り作業のグラフのもと。日ごとの、期限を迎える量（plan）と終わった量（done）。
  // 終えたマイルストーンにはこれを残しておき、タスクを次へ移しても過去の線が変わらないようにする。
  // 全件に予定時間があるときだけ時間で数える。混ざっていると、残量を正しく比べられない。
  function workLog(milestone, tasks) {
    const unit = tasks.length && tasks.every(task => hours(task.estimate) > 0) ? 'hours' : 'count', plan = new Map(), done = new Map();
    const add = (map, date, value) => map.set(date, Math.round(((map.get(date) || 0) + value) * 100) / 100);
    let total = 0;
    for (const task of tasks) {
      const value = unit === 'hours' ? hours(task.estimate) : 1;
      total += value;
      if (isDate(task.due)) add(plan, task.due, value);
      // 完了日の分からない完了は、最初から終わっていたものとして数える。
      if (task.completed) add(done, dayOf(task.completedAt) || milestone.startDate || task.due || '2000-01-01', value);
    }
    const rows = map => [...map].sort(([x], [y]) => x.localeCompare(y));
    return { unit, total: Math.round(total * 100) / 100, plan: rows(plan), done: rows(done) };
  }
  function normalizeLog(value) {
    const rows = list => (Array.isArray(list) ? list : Object.values(list || {})).map(row => [dateOr(row?.[0]), Number(row?.[1]) || 0]).filter(([date, amount]) => date && amount > 0);
    return { unit: value?.unit === 'hours' ? 'hours' : 'count', total: Math.max(0, Number(value?.total) || 0), plan: rows(value?.plan), done: rows(value?.done) };
  }
  // マイルストーンを終えたときに残す結果。tasks は、残りを移す前の全件。
  function milestoneResult(milestone, tasks, { endedAt, movedTo = '', by = '' }) {
    const done = tasks.filter(task => task.completed).length, sum = (key, read) => cents(tasks.reduce((value, task) => value + read(task[key]), 0));
    return { endedAt, total: tasks.length, done, moved: tasks.length - done, movedTo, estimate: sum('estimate', hours), actual: sum('actual', spent), by, log: workLog(milestone, tasks) };
  }
  function normalizeResult(value) {
    if (!value || typeof value !== 'object' || !isDate(value.endedAt)) return null;
    const count = key => Number.isSafeInteger(value[key]) && value[key] >= 0 ? value[key] : 0, amount = key => Math.max(0, Number(value[key]) || 0);
    return { endedAt: value.endedAt, total: count('total'), done: count('done'), moved: count('moved'), movedTo: text(value.movedTo, LIMITS.milestoneName),
      estimate: amount('estimate'), actual: amount('actual'), by: text(value.by, 80), log: normalizeLog(value.log) };
  }

  function burndown(milestone, tasks, today) {
    const { unit, total, plan, done } = milestone?.result?.log || workLog(milestone || {}, tasks);
    if (!isDate(milestone?.startDate) || !isDate(milestone?.dueDate) || !total) return null;
    const { startDate, dueDate, result } = milestone, span = daysBetween(startDate, dueDate);
    if (span < 1 || span > 730) return null;
    const until = result && result.endedAt < today ? result.endedAt : today;
    const remaining = (day, rows) => total - rows.reduce((sum, [date, value]) => sum + (date <= day ? value : 0), 0);
    const points = [];
    for (let index = 0; index <= span; index += 1) {
      const date = addDays(startDate, index);
      points.push({ date, ideal: total * (1 - index / span), plan: remaining(date, plan), actual: date <= until ? remaining(date, done) : null });
    }
    return { unit, total, points, late: Math.max(0, remaining(until < startDate ? startDate : until > dueDate ? dueDate : until, done)
      - (points.find(point => point.date === until)?.plan ?? (until > dueDate ? 0 : total))) };
  }

  // 棒の範囲。開始日が無ければ期限の日だけを1日の棒で表し、期限が無ければ棒を出さない。
  function barRange(task) {
    if (!isDate(task.due)) return null;
    const start = isDate(task.startDate) && task.startDate <= task.due ? task.startDate : task.due;
    return { start, end: task.due, guessed: start !== task.startDate };
  }

  // グループの並び：マイルストーン・プロジェクト・状態は登録順、担当者は名前順。その中は親→子、開始の早い順。
  function ganttRows(tasks, { group = 'milestone', project = null, projects = [], statuses = [], folded = new Set() } = {}) {
    const tree = buildTree(tasks);
    const startOf = task => barRange(task)?.start || '9999';
    const compare = (a, b) => startOf(a).localeCompare(startOf(b)) || (a.due || '9999').localeCompare(b.due || '9999') || a.title.localeCompare(b.title, 'ja');
    const keyOf = task => group === 'assignee' ? task.assignee || '' : group === 'status' ? task.status || '' : group === 'project' ? task.projectId : group === 'none' ? '' : task.milestoneId;
    const buckets = new Map();
    for (const task of tree.roots) {
      const key = keyOf(task);
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(task);
    }
    const milestones = milestoneList(project);
    const labelOf = key => {
      if (group === 'none') return '';
      if (group === 'assignee') return key || '担当未設定';
      if (group === 'status') return key || '状態なし';
      if (group === 'project') return projects.find(item => item.id === key)?.name || 'プロジェクトなし';
      return milestones.find(item => item.id === key)?.name || 'マイルストーンなし';
    };
    const order = key => group === 'milestone' ? milestones.findIndex(item => item.id === key)
      : group === 'project' ? projects.findIndex(item => item.id === key) : group === 'status' ? statuses.indexOf(key) : 0;
    const rank = key => key === '' || order(key) < 0 ? Infinity : order(key);
    // 消えたマイルストーンを指すタスクも「なし」へまとめる。
    const merged = new Map();
    for (const [key, items] of buckets) {
      const known = rank(key) !== Infinity || group === 'assignee' || group === 'status' ? key : '';
      merged.set(known, [...(merged.get(known) || []), ...items]);
    }
    return [...merged].sort(([a], [b]) => (rank(a) === rank(b) ? 0 : rank(a) - rank(b)) || labelOf(a).localeCompare(labelOf(b), 'ja'))
      .map(([key, items]) => ({ key, label: labelOf(key), milestone: group === 'milestone' ? milestones.find(item => item.id === key) || null : null,
        rows: tree.rowsOf(items, compare, folded) }));
  }

  // 表示する期間。今日と全部の棒が入り、前後に余白を取る。長すぎる計画は今日の周りに絞る。
  function ganttRange(tasks, today, { minimum = 28, maximum = 400 } = {}) {
    const ranges = tasks.map(barRange).filter(Boolean);
    let from = ranges.reduce((min, item) => item.start < min ? item.start : min, today);
    let to = ranges.reduce((max, item) => item.end > max ? item.end : max, today);
    from = addDays(from, -3); to = addDays(to, 7);
    if (daysBetween(from, to) > maximum) {
      if (daysBetween(from, today) > maximum / 2) from = addDays(today, -Math.floor(maximum / 2));
      if (daysBetween(from, to) > maximum) to = addDays(from, maximum);
    }
    if (daysBetween(from, to) < minimum) to = addDays(from, minimum);
    return { from, to, days: daysBetween(from, to) + 1 };
  }

  // 棒の移動・伸び縮み。開始日を決めていないタスクは、動かしても期限だけを変える。
  function moveBar(task, mode, days) {
    const range = barRange(task);
    if (!range || !Number.isInteger(days) || !days) return null;
    if (mode === 'start') {
      const startDate = addDays(range.start, days);
      return startDate > range.end ? null : { startDate, dueDate: range.end };
    }
    if (mode === 'end') {
      const dueDate = addDays(range.end, days);
      return dueDate < range.start ? null : { startDate: range.guessed && days > 0 ? range.start : range.guessed ? '' : range.start, dueDate };
    }
    return { startDate: range.guessed ? '' : addDays(range.start, days), dueDate: addDays(range.end, days) };
  }
  // ガントチャートの注意。late＝期限超過、start＝始める日を過ぎても未着手、wait＝前提が終わらず始められない。
  // 始める日が休みのときは、次に来る仕事の日を過ぎてから未着手とみなす。
  const MARKS = Object.freeze({ late: '期限超過', start: '開始遅れ', wait: '前提が未完了' });
  function ganttMarks(task, { today, firstStatus = FIRST_STATUS, before = [], isRest = () => false }) {
    if (task.completed) return [];
    const marks = [], range = barRange(task), waiting = before.filter(item => !item.completed);
    if (isDate(task.due) && task.due < today) marks.push('late');
    if (isDate(task.startDate) && task.startDate < today && task.status === firstStatus) {
      let day = task.startDate;
      while (day < today && isRest(day)) day = addDays(day, 1);
      if (day < today) marks.push('start');
    }
    // 先の予定まで印だらけにしないよう、始める日が来たか、前提の期限と日程が重なるときだけ知らせる。
    if (range && waiting.some(item => range.start <= today || (isDate(item.due) && (item.due >= range.start || item.due < today)))) marks.push('wait');
    return marks;
  }
  // 前のタスクが延びたとき、後ろでずらすタスク。depIds は前提のIDを返す関数、delays は延びた日数（ID → 日数）。
  // 延びた前提が複数あるときは、長いほうに合わせる。完了したタスクと、期限の無いタスクの先へは広げない。
  function shiftFollowers(tasks, depIds, delays) {
    const byId = new Map(tasks.map(task => [task.id, task])), after = new Map(), found = new Map(), queue = [...delays];
    for (const task of tasks) for (const id of depIds(task.id)) after.set(id, [...(after.get(id) || []), task.id]);
    while (queue.length) {
      const [id, days] = queue.shift();
      for (const next of after.get(id) || []) {
        const task = byId.get(next);
        if (delays.has(next) || task.completed || !barRange(task) || (found.get(next) || 0) >= days) continue;
        found.set(next, days); queue.push([next, days]);
      }
    }
    return [...found].map(([id, days]) => ({ task: byId.get(id), days })).sort((a, b) => barRange(a.task).start.localeCompare(barRange(b.task).start) || a.task.title.localeCompare(b.task.title, 'ja'));
  }

  root.WorkBoardProjectCore = Object.freeze({ LIMITS, COLORS, COLOR_NAMES, FIRST_STATUS, DONE_STATUS, FIELD_TYPES, MAX_DEPTH, same, normalizeStatuses, statusNames, statusColor, taskStatuses, sharedStatuses,
    normalizeWeekHours, normalizePeopleGroups, normalizeCategoryStyles, categoryStyle, normalizeField, allFields, fieldList, removedFields, canRestoreField, fieldValue, fieldText, fieldWords, fieldTags, isChoice, readFields, carryFields, isDate, toDay, fromDay, addDays, daysBetween, dayOf, hours, isLink, normalizeProject, milestoneList,
    planFields, buildTree, canBeParent, progress, burndown, milestoneResult, barRange, ganttRows, ganttRange, moveBar, shiftFollowers, MARKS, ganttMarks });
})(globalThis);
