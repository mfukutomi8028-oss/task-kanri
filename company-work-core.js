// 企業の中の、人と部署にまたがる計算。ほかの部署の自分の担当、引き継ぎ、名簿からの招待、権限の見直し、部署ごとの状況。通信はしない。
(function installCompanyWorkCore(root) {
  'use strict';
  if (root.WorkBoardCompanyWorkCore) return;
  const DAY = 86400000, REVIEW_MONTHS = 3, ROSTER_LIMIT = 100, WEEKS = 8, NAME_MAX = 12;
  const entries = value => Object.entries(value && typeof value === 'object' ? value : {}).filter(([, item]) => item && typeof item === 'object');
  const isOpen = task => !(Number(task.completedAt) > 0) && task.status !== '完了';
  const byDue = (a, b) => (a.due || '9999').localeCompare(b.due || '9999') || a.title.localeCompare(b.title, 'ja');

  // ---- ほかの部署の、自分の担当 ----
  const myTasks = value => entries(value).filter(([, task]) => isOpen(task))
    .map(([id, task]) => ({ id, title: String(task.title || ''), status: String(task.status || ''), due: String(task.dueDate || ''), time: String(task.dueTime || '') })).sort(byDue);

  // ---- 引き継ぎ ----
  // 完了したタスクと終わった予定は、記録として名前を残す。
  const openWork = (tasks, schedules, name, now = Date.now()) => ({
    tasks: entries(tasks).filter(([, task]) => task.assignee === name && isOpen(task)).map(([id, task]) => ({ id, title: String(task.title || ''), due: String(task.dueDate || '') })).sort(byDue),
    schedules: entries(schedules).filter(([, item]) => item.assignee === name && new Date(item.endAt || item.startAt).getTime() >= now)
      .map(([id, item]) => ({ id, title: String(item.title || ''), due: String(item.startAt || '').slice(0, 10) })).sort(byDue)
  });
  // 1件を後任へ渡した形。担当が先に変わっていたら null（その件は飛ばす）。
  function handed(item, { from, to, by, id, now }) {
    if (!item || item.assignee !== from) return null;
    const detail = `担当: ${from} → ${to}`, change = { label: '担当の引き継ぎ', summary: detail, details: [detail], historyText: `担当の引き継ぎ：${detail}` };
    const past = Array.isArray(item.history) ? item.history : item.history ? Object.values(item.history) : [];
    return { ...item, assignee: to, revision: (Number(item.revision) || 0) + 1, updatedAt: now, updatedBy: by, lastChange: change,
      ...(item.startAt ? {} : { history: [...past, { id, author: by, text: `担当を引き継ぎました（${detail}）。`, createdAt: now }].slice(-80) }) };
  }

  // ---- 名簿からの招待 ----
  const HEADS = Object.freeze({ name: ['名前', '氏名', '担当者名', 'name'], role: ['権限', '役割', 'role'], departments: ['部署', '所属', 'department'] });
  const plain = value => String(value ?? '').normalize('NFKC').trim();
  // rows は表（1行目は見出し）。招待できる行と、できない理由を返す。roles は { 編集者: 'editor', … }、free は空いている人数。
  function roster(rows, { clean = plain, roles, taken = [], departments = [], free = Infinity }) {
    const head = (rows[0] || []).map(value => plain(value).toLowerCase()), at = key => head.findIndex(value => HEADS[key].includes(value));
    const places = { name: at('name'), role: at('role'), departments: at('departments') };
    if (places.name < 0) return { error: 'no-name', items: [] };
    const seen = new Set(taken), byName = new Map(departments.map(item => [plain(item.name), item]));
    let left = Math.min(free, ROSTER_LIMIT), total = 0;
    const items = rows.slice(1).map((row, index) => ({ row, line: index + 2 })).filter(({ row }) => row.some(value => plain(value))).map(({ row, line }) => {
      const cell = key => places[key] < 0 ? '' : plain(row[places[key]]), raw = cell('name'), name = clean(raw), label = cell('role') || '編集者';
      const wanted = cell('departments').split(/[、,;；/／\n]+/).map(plain).filter(Boolean), unknown = wanted.filter(value => !byName.has(value));
      const problem = !name ? '名前がありません' : [...raw].length > NAME_MAX ? `名前は${NAME_MAX}文字までです` : seen.has(name) ? '同じ名前の人が、すでにいるか招待中です'
        : label === '管理者' ? '管理者にするのは、参加した後に行ってください' : !roles[label] ? `権限「${label}」はありません` : unknown.length ? `部署「${unknown.join('、')}」がありません` : '';
      if (!problem) { seen.add(name); total += 1; }
      const over = !problem && left <= 0;
      if (!problem && !over) left -= 1;
      return { line, name: name || raw, role: roles[label] || '', roleLabel: label, departments: [...new Set(wanted.filter(value => byName.has(value)))].map(value => byName.get(value)),
        problem: over ? (total > ROSTER_LIMIT ? `1回に招待できるのは${ROSTER_LIMIT}人までです` : '人数の上限を超えます') : problem };
    });
    return { items, ready: items.filter(item => !item.problem) };
  }

  // ---- 権限の見直し ----
  // 前に確かめた日（まだなら使い始めた日）から3か月で、次の見直しの時期にする。
  function review(last, since, now = Date.now()) {
    const from = Number(last?.at) || Number(since) || 0;
    if (!from) return { due: false, next: 0 };
    const next = new Date(from), day = next.getDate();
    next.setDate(1); next.setMonth(next.getMonth() + REVIEW_MONTHS);
    next.setDate(Math.min(day, new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate()));
    return { due: next.getTime() <= now, next: next.getTime() };
  }

  // ---- 部署ごとの状況 ----
  // 件名は返さず、数だけにする。weeks は古い順の週ごとの完了数で、最後が今週。
  const weekStart = now => { const d = new Date(now); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); };
  const overviewFrom = now => { const d = new Date(weekStart(now)); d.setDate(d.getDate() - 7 * (WEEKS - 1)); return d.getTime(); };
  function overview(open, done, today, now = Date.now()) {
    const tasks = entries(open).map(([, task]) => task).filter(isOpen), first = overviewFrom(now), weeks = Array(WEEKS).fill(0);
    for (const [, task] of entries(done)) {
      const at = Number(task.completedAt);
      // 夏時間のある地域でもずれないよう、日数を丸めてから週に分ける。
      if (at >= first && at <= now) weeks[Math.min(WEEKS - 1, Math.floor(Math.round((weekStart(at) - first) / DAY) / 7))] += 1;
    }
    return { open: tasks.length, late: tasks.filter(task => task.dueDate && task.dueDate < today).length, undated: tasks.filter(task => !task.dueDate).length, weeks };
  }
  const sum = rows => rows.reduce((all, row) => ({ open: all.open + row.open, late: all.late + row.late, undated: all.undated + row.undated, weeks: all.weeks.map((value, at) => value + row.weeks[at]) }), { open: 0, late: 0, undated: 0, weeks: Array(WEEKS).fill(0) });

  root.WorkBoardCompanyWorkCore = Object.freeze({ REVIEW_MONTHS, ROSTER_LIMIT, WEEKS, myTasks, openWork, handed, roster, review, overviewFrom, overview, sum });
})(globalThis);
