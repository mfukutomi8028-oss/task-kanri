// プロジェクトの計算（正規化、進み具合、バーンダウン、ガントの並び）。
// 画面にも保存先にも触れず、渡された値だけから結果を作る。
(function installProjectCore(root) {
  'use strict';
  if (root.WorkBoardProjectCore) return;

  const LIMITS = Object.freeze({ name: 40, description: 2000, milestoneName: 40, milestones: 50, links: 50, linkTitle: 60, linkUrl: 1000, hours: 9999 });
  const COLORS = Object.freeze(['indigo', 'teal', 'green', 'amber', 'orange', 'rose', 'purple', 'slate']);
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
  const isLink = value => /^https?:\/\/[^\s]+$/i.test(String(value || ''));

  function normalizeMilestone(id, value) {
    const startDate = dateOr(value?.startDate), dueDate = dateOr(value?.dueDate);
    return { id: String(id), name: text(value?.name, LIMITS.milestoneName) || '名称未設定',
      startDate: startDate && dueDate && startDate > dueDate ? '' : startDate, dueDate, done: Boolean(value?.done) };
  }
  function normalizeProject(value) {
    const milestones = Object.entries(value?.milestones && typeof value.milestones === 'object' ? value.milestones : {})
      .filter(([, item]) => item && typeof item === 'object').slice(0, LIMITS.milestones)
      .map(([id, item]) => normalizeMilestone(id, item)).sort(compareMilestones);
    const links = (Array.isArray(value?.links) ? value.links : Object.values(value?.links || {}))
      .filter(item => isLink(item?.url)).slice(0, LIMITS.links)
      .map(item => ({ title: text(item.title, LIMITS.linkTitle) || item.url.slice(0, LIMITS.linkTitle), url: item.url.slice(0, LIMITS.linkUrl) }));
    const time = key => Number.isFinite(Number(value?.[key])) ? Number(value[key]) : 0;
    return {
      id: String(value?.id || ''), name: text(value?.name, LIMITS.name) || '名称未設定',
      color: COLORS.includes(value?.color) ? value.color : COLORS[0],
      description: String(value?.description || '').slice(0, LIMITS.description), archived: Boolean(value?.archived),
      milestones: Object.fromEntries(milestones.map(({ id, ...item }) => [id, item])), links,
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

  // 親子は1段まで。親が消えていたり、親自身が誰かの子だったりする場合は、独立したタスクとして扱う。
  function buildTree(tasks) {
    const byId = new Map(tasks.map(task => [task.id, task]));
    const parentOf = task => {
      const parent = task.parentId && task.parentId !== task.id ? byId.get(task.parentId) : null;
      return parent && !byId.has(parent.parentId) ? parent : null;
    };
    const children = new Map(), roots = [];
    for (const task of tasks) {
      const parent = parentOf(task);
      if (!parent) { roots.push(task); continue; }
      if (!children.has(parent.id)) children.set(parent.id, []);
      children.get(parent.id).push(task);
    }
    return { roots, childrenOf: id => children.get(id) || [], parentOf };
  }
  // 自分に子があるタスク、別のタスクの子、別プロジェクトのタスクは親に選べない。
  function canBeParent(task, candidate, tasks) {
    return candidate.id !== task.id && !candidate.parentId && candidate.projectId === task.projectId
      && !tasks.some(item => item.parentId === task.id);
  }

  function progress(tasks, today) {
    const total = tasks.length, done = tasks.filter(task => task.completed).length;
    const open = tasks.filter(task => !task.completed);
    const estimate = tasks.reduce((sum, task) => sum + hours(task.estimate), 0);
    const actual = tasks.reduce((sum, task) => sum + hours(task.actual), 0);
    return { total, done, open: open.length, percent: total ? Math.floor(done / total * 100) : 0,
      overdue: open.filter(task => task.due && task.due < today).length,
      dueSoon: open.filter(task => task.due && task.due >= today && task.due <= addDays(today, 7)).length,
      unscheduled: open.filter(task => !task.due).length, estimate, actual };
  }

  // 全件に予定時間があるときだけ時間で数える。混ざっていると、残量を正しく比べられない。
  function burndown(milestone, tasks, today) {
    if (!isDate(milestone?.startDate) || !isDate(milestone?.dueDate) || !tasks.length) return null;
    const { startDate, dueDate } = milestone;
    const span = daysBetween(startDate, dueDate);
    if (span < 1 || span > 730) return null;
    const unit = tasks.every(task => hours(task.estimate) > 0) ? 'hours' : 'count';
    const weight = task => unit === 'hours' ? hours(task.estimate) : 1;
    const total = tasks.reduce((sum, task) => sum + weight(task), 0);
    const remaining = (day, finished) => total - tasks.reduce((sum, task) => {
      const at = finished(task);
      return sum + (at && at <= day ? weight(task) : 0);
    }, 0);
    // 完了日の分からない完了は、最初から終わっていたものとして数える。
    const doneOn = task => task.completed ? dayOf(task.completedAt) || startDate : '';
    const points = [];
    for (let index = 0; index <= span; index += 1) {
      const date = addDays(startDate, index);
      points.push({ date, ideal: total * (1 - index / span), plan: remaining(date, task => task.due),
        actual: date <= today ? remaining(date, doneOn) : null });
    }
    return { unit, total, points, late: Math.max(0, remaining(today < startDate ? startDate : today > dueDate ? dueDate : today, doneOn)
      - (points.find(point => point.date === today)?.plan ?? (today > dueDate ? 0 : total))) };
  }

  // 棒の範囲。開始日が無ければ期限の日だけを1日の棒で表し、期限が無ければ棒を出さない。
  function barRange(task) {
    if (!isDate(task.due)) return null;
    const start = isDate(task.startDate) && task.startDate <= task.due ? task.startDate : task.due;
    return { start, end: task.due, guessed: start !== task.startDate };
  }

  // グループの並び：マイルストーン・プロジェクト・状態は登録順、担当者は名前順。その中は親→子、開始の早い順。
  function ganttRows(tasks, { group = 'milestone', project = null, projects = [], statuses = [] } = {}) {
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
      if (group === 'assignee') return key || '担当者なし';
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
        rows: items.sort(compare).flatMap(task => [{ task, depth: 0, children: tree.childrenOf(task.id).length },
          ...tree.childrenOf(task.id).slice().sort(compare).map(child => ({ task: child, depth: 1, children: 0 }))]) }));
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

  root.WorkBoardProjectCore = Object.freeze({ LIMITS, COLORS, isDate, toDay, fromDay, addDays, daysBetween, dayOf, hours, isLink, normalizeProject, milestoneList,
    planFields, buildTree, canBeParent, progress, burndown, barRange, ganttRows, ganttRange, moveBar });
})(globalThis);
