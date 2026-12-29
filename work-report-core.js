// 業務レポートの計算。画面にも保存先にも触れず、渡されたタスクだけから結果を作る。
(function installWorkReportCore(root) {
  'use strict';

  const DAY = 86400000;
  const UNITS = Object.freeze({ week: '週', month: '月', quarter: '四半期' });
  const NO_VALUE = '未設定';

  const startOfDay = value => { const d = new Date(value); d.setHours(0, 0, 0, 0); return d; };
  const addDays = (value, count) => { const d = new Date(value); d.setDate(d.getDate() + count); return d; };
  const mondayOf = value => { const d = startOfDay(value); return addDays(d, -((d.getDay() + 6) % 7)); };
  const shortDate = value => { const d = new Date(value); return `${d.getMonth() + 1}/${d.getDate()}`; };

  // to は「この時刻より前」を表す。表示では1日戻す。
  function periodRange(unit, offset, now) {
    const today = startOfDay(now);
    let from, to, label;
    if (unit === 'week') {
      from = addDays(mondayOf(today), offset * 7);
      to = addDays(from, 7);
      label = `${from.getFullYear()}年${shortDate(from)}〜${shortDate(addDays(to, -1))}`;
    } else if (unit === 'quarter') {
      const first = Math.floor(today.getMonth() / 3) * 3;
      from = new Date(today.getFullYear(), first + offset * 3, 1);
      to = new Date(from.getFullYear(), from.getMonth() + 3, 1);
      label = `${from.getFullYear()}年${from.getMonth() + 1}〜${from.getMonth() + 3}月`;
    } else {
      from = new Date(today.getFullYear(), today.getMonth() + offset, 1);
      to = new Date(from.getFullYear(), from.getMonth() + 1, 1);
      label = `${from.getFullYear()}年${from.getMonth() + 1}月`;
    }
    return { unit, offset, from: from.getTime(), to: to.getTime(), label, current: offset === 0 };
  }

  // 途中の期間は、前の期間の同じ経過時点までと比べる。
  function comparisonRange(unit, offset, now) {
    const period = periodRange(unit, offset, now);
    const previous = periodRange(unit, offset - 1, now);
    if (!period.current) return previous;
    return { ...previous, to: Math.min(previous.to, previous.from + (new Date(now).getTime() - period.from)) };
  }

  function deadlineOf(task) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(task.dueDate || '')) return 0;
    const time = /^\d{2}:\d{2}$/.test(task.dueTime || '') ? `${task.dueTime}:59.999` : '23:59:59.999';
    const value = new Date(`${task.dueDate}T${time}`).getTime();
    return Number.isFinite(value) ? value : 0;
  }

  function median(values) {
    if (!values.length) return null;
    const sorted = [...values].sort((a, b) => a - b);
    const middle = sorted.length >> 1;
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  }

  const within = (value, range) => value >= range.from && value < range.to;

  function measure(tasks, range) {
    const created = tasks.filter(task => task.createdAt > 0 && within(task.createdAt, range));
    const completed = tasks.filter(task => task.completed && task.completedAt > 0 && within(task.completedAt, range));
    const withDeadline = completed.filter(task => deadlineOf(task) > 0);
    const onTime = withDeadline.filter(task => task.completedAt <= deadlineOf(task)).length;
    const days = completed.filter(task => task.createdAt > 0 && task.completedAt >= task.createdAt)
      .map(task => (task.completedAt - task.createdAt) / DAY);
    return {
      created, completed, onTime, withDeadline: withDeadline.length,
      onTimeRate: withDeadline.length ? onTime / withDeadline.length : null,
      medianDays: median(days)
    };
  }

  function buildBuckets(period, created, completed) {
    const buckets = [];
    const step = period.unit === 'week' ? 1 : 7;
    let cursor = period.unit === 'week' ? new Date(period.from) : mondayOf(period.from);
    while (cursor.getTime() < period.to) {
      const next = addDays(cursor, step);
      const range = { from: Math.max(cursor.getTime(), period.from), to: Math.min(next.getTime(), period.to) };
      buckets.push({
        ...range,
        label: shortDate(range.from),
        title: step === 1 ? shortDate(range.from) : `${shortDate(range.from)}〜${shortDate(addDays(range.to, -1))}`,
        created: created.filter(task => within(task.createdAt, range)).length,
        completed: completed.filter(task => within(task.completedAt, range)).length
      });
      cursor = next;
    }
    return buckets;
  }

  function breakdown(field, { created, completed, open, overdue }) {
    const rows = new Map();
    const count = (tasks, key) => tasks.forEach(task => {
      const name = String(task[field] || '').trim() || NO_VALUE;
      if (!rows.has(name)) rows.set(name, { name, created: 0, completed: 0, open: 0, overdue: 0 });
      rows.get(name)[key] += 1;
    });
    count(created, 'created'); count(completed, 'completed'); count(open, 'open'); count(overdue, 'overdue');
    return [...rows.values()].sort((a, b) => b.completed - a.completed || b.created - a.created
      || b.open - a.open || a.name.localeCompare(b.name, 'ja'));
  }

  function reasonCounts(tasks) {
    const counts = new Map();
    for (const task of tasks) if (task.completedReason && task.completedReason !== '対応済み')
      counts.set(task.completedReason, (counts.get(task.completedReason) || 0) + 1);
    return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
  }
  const reasonText = report => report.byReason.map(row => `${row.name} ${row.count}件`).join('、');

  // 受付に届いてから、はじめて返事をするまでの時間（時間単位の中央値）。まだ返事をしていないものは数だけ出す。
  function replies(items, range) {
    const received = items.filter(item => within(item.createdAt, range)), answered = received.filter(item => item.repliedAt >= item.createdAt);
    return { received: received.length, waiting: received.length - answered.length, hours: median(answered.map(item => (item.repliedAt - item.createdAt) / 3600000)) };
  }

  const PREVIOUS = Object.freeze({ week: '前の週', month: '前の月', quarter: '前の四半期' });
  const NOW_PREVIOUS = Object.freeze({ week: '先週', month: '先月', quarter: '前の四半期' });
  // 比べる相手の呼び方。途中の期間は、同じ経過時点までと比べることも書く。
  const comparedName = period => period.current ? `${NOW_PREVIOUS[period.unit]}の同じ時点` : PREVIOUS[period.unit];

  // items は受付に届いた依頼。受付を使っていなければ null。
  function build(allTasks, { unit = 'month', offset = 0, assignee = '', now = Date.now(), items = null, itemLimit = Infinity } = {}) {
    const tasks = assignee ? allTasks.filter(task => task.assignee === assignee) : allTasks;
    const period = periodRange(unit, offset, now);
    const comparison = comparisonRange(unit, offset, now);
    const current = measure(tasks, period);
    const previous = measure(tasks, comparison);
    const open = tasks.filter(task => !task.completed);
    const overdue = open.filter(task => deadlineOf(task) > 0 && deadlineOf(task) < now)
      .sort((a, b) => deadlineOf(a) - deadlineOf(b));
    // 新しい依頼だけを読んでいるため、比べる期間の始めまで届いていなければ出さない。
    const whole = items && (items.length < itemLimit || items.some(item => item.createdAt < comparison.from)) ? items : null;
    const groups = { created: current.created, completed: current.completed, open, overdue };
    return {
      period, comparison, comparedName: comparedName(period), assignee, intake: whole && { ...replies(whole, period), previous: replies(whole, comparison) }, ...current, previous, open, overdue,
      completed: [...current.completed].sort((a, b) => b.completedAt - a.completedAt),
      buckets: buildBuckets(period, current.created, current.completed),
      byCategory: breakdown('category', groups),
      byAssignee: breakdown('assignee', groups),
      byRequester: breakdown('requester', groups),
      // 「対応しない」などで終えた件数。完了の合計には、これまでどおり含める。
      byReason: reasonCounts(current.completed),
      undatedCompleted: tasks.filter(task => task.completed && !(task.completedAt > 0)).length
    };
  }

  const percent = rate => rate === null ? '—' : `${Math.round(rate * 100)}%`;
  function dayText(value) {
    if (value === null) return '—';
    if (value < 1) return '1日未満';
    return `${value < 10 ? Math.round(value * 10) / 10 : Math.round(value)}日`;
  }

  const hourText = value => value === null ? '—' : value < 1 ? '1時間未満' : value < 48 ? `${Math.round(value * 10) / 10}時間` : dayText(value / 24);

  /** 週報の下書き。week はその週の月曜日の0時。終わったこと、遅れていること、次の週の予定を並べる。 */
  function weeklyDraft(tasks, week, now, limit = 15) {
    const range = { from: week, to: addDays(week, 7).getTime() }, next = { from: range.to, to: addDays(week, 14).getTime() }, open = tasks.filter(task => !task.completed && !(task.createdAt >= range.to));
    const done = tasks.filter(task => task.completed && task.completedAt > 0 && within(task.completedAt, range)).sort((a, b) => a.completedAt - b.completedAt);
    const byDue = (a, b) => deadlineOf(a) - deadlineOf(b), late = open.filter(task => deadlineOf(task) > 0 && deadlineOf(task) < Math.min(now, range.to)).sort(byDue);
    const ahead = open.filter(task => deadlineOf(task) > 0 && within(deadlineOf(task), next)).sort(byDue), due = task => `期限 ${shortDate(`${task.dueDate}T00:00`)}`;
    const part = (title, list, detail) => [`■ ${title}（${list.length}件）`, ...(list.length ? list.slice(0, limit).map(task => { const note = detail(task).filter(Boolean).join('、'); return `・${task.title}${note ? `（${note}）` : ''}`; }) : ['・なし']), ...(list.length > limit ? [`・ほか${list.length - limit}件`] : [])];
    return [...part('終わったこと', done, task => [task.assignee]), '', ...part('遅れていること', late, task => [due(task), task.assignee]), '', ...part('次の週の予定', ahead, task => [due(task), task.assignee]), '', '■ 困っていること・相談したいこと', '・'].join('\n');
  }

  function toText(report, { limit = 10 } = {}) {
    const { period, previous, comparedName: compared, intake } = report;
    const lastDay = shortDate(addDays(period.to, -1));
    const range = period.unit === 'week' ? '' : `（${shortDate(period.from)}〜${lastDay}）`;
    const lines = [`【業務報告】${period.label}${range}`];
    if (report.assignee) lines.push(`担当：${report.assignee}`);
    lines.push('', '■ 実績',
      `・完了：${report.completed.length}件（${compared} ${previous.completed.length}件）`,
      ...(report.byReason.length ? [`　うち ${reasonText(report)}`] : []),
      `・新規：${report.created.length}件（${compared} ${previous.created.length}件）`,
      `・期限内完了率：${percent(report.onTimeRate)}${report.withDeadline ? `（${report.onTime}/${report.withDeadline}件）` : ''}`,
      `・完了までの日数：${dayText(report.medianDays)}${report.medianDays === null ? '' : '（中央値）'}`,
      ...(intake?.received ? [`・受付に届いた依頼：${intake.received}件（返事までの時間 ${hourText(intake.hours)}${intake.waiting ? `、まだ返事をしていない ${intake.waiting}件` : ''}）`] : []));
    const categories = report.byCategory.filter(row => row.completed);
    if (categories.length) lines.push('', '■ 分類別の完了件数', ...categories.map(row => `・${row.name}：${row.completed}件`));
    if (report.completed.length) {
      lines.push('', '■ 完了した業務', ...report.completed.slice(0, limit)
        .map(task => `・${task.title}（${[task.category, task.assignee].filter(Boolean).join('、')}）`));
      if (report.completed.length > limit) lines.push(`・ほか${report.completed.length - limit}件`);
    }
    lines.push('', '■ 現在の状況', `・未完了：${report.open.length}件（うち期限超過 ${report.overdue.length}件）`,
      ...report.overdue.slice(0, limit).map(task => `・${task.title}（期限 ${shortDate(`${task.dueDate}T00:00`)}、${task.assignee || NO_VALUE}）`));
    if (report.overdue.length > limit) lines.push(`・ほか${report.overdue.length - limit}件`);
    return lines.join('\n');
  }

  root.WorkBoardReportCore = Object.freeze({ UNITS, periodRange, comparisonRange, mondayOf, deadlineOf, build, reasonText, toText, weeklyDraft, percent, dayText, hourText });
})(globalThis);
