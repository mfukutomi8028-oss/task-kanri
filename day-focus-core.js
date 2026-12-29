// ToDoの期限と「あとで」、今日やることの並び、その日のまとめの計算。画面にも保存先にも触れない。
(function installDayFocusCore(root) {
  'use strict';
  const isDay = value => /^\d{4}-\d{2}-\d{2}$/.test(value || '');
  const DAY_NAMES = '日月火水木金土';
  const dayText = day => { const at = new Date(`${day}T00:00`); return `${at.getMonth() + 1}月${at.getDate()}日（${DAY_NAMES[at.getDay()]}）`; };
  const localDay = value => { const at = new Date(value); return Number.isNaN(at.getTime()) ? '' : `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`; };

  // 「あとで」に送られ、まだその日が来ていないもの。
  const isLater = (todo, today) => !todo.done && isDay(todo.later) && todo.later > today;
  // 期限が今日までのものを上へ。ほかは、もとの並びのまま。
  function orderTodos(todos, today) {
    const due = todo => isDay(todo.due) && todo.due <= today;
    return [...todos.filter(due).sort((a, b) => a.due.localeCompare(b.due)), ...todos.filter(todo => !due(todo))];
  }

  // ---- 今日やること --------------------------------------------------------
  // 番号・種類・順番・日付だけを持つ。件名は持たず、出すときにタスクやToDoから引く。
  const keyOf = ({ kind, room, id }) => [kind, kind === 'tasks' ? room : '', id].join('~').replace(/[.#$/[\]]/g, '_');
  function normalizePicks(value) {
    return Object.entries(value && typeof value === 'object' ? value : {}).flatMap(([key, item]) => {
      if (!item || !['tasks', 'todos'].includes(item.kind) || !item.id || !isDay(item.date)) return [];
      return [{ key, kind: item.kind, id: String(item.id), room: String(item.room || ''), order: Number(item.order) || 0, date: item.date }];
    }).sort((a, b) => a.order - b.order || a.key.localeCompare(b.key));
  }
  // find は、まだ終わっていないタスク・ToDoを返す。終えたもの、消えたもの、別のボードのものは出さない。
  function splitPicks(picks, { today, room, find }) {
    const live = picks.filter(item => item.kind === 'todos' || item.room === room).map(item => ({ ...item, record: find(item.kind, item.id) })).filter(item => item.record);
    return { today: live.filter(item => item.date >= today), left: live.filter(item => item.date < today) };
  }
  const nextOrder = (picks, today) => Math.max(0, ...picks.filter(item => item.date >= today).map(item => item.order)) + 1;
  const row = ({ kind, id, room, order, date }) => ({ kind, id, ...(room ? { room } : {}), order, date });
  function addChanges(picks, item, today) {
    return { [keyOf(item)]: row({ ...item, room: item.kind === 'tasks' ? item.room : '', order: nextOrder(picks, today), date: today }) };
  }
  // 画面に出ている並びの中で、1つ上か下と入れ替える。
  function moveChanges(shown, key, direction) {
    const index = shown.findIndex(item => item.key === key), target = index + direction;
    if (index < 0 || !shown[target]) return null;
    const list = [...shown]; [list[index], list[target]] = [list[target], list[index]];
    return Object.fromEntries(list.map((item, order) => [item.key, row({ ...item, order: order + 1 })]));
  }

  // ---- その日のまとめ ------------------------------------------------------
  const SECTIONS = Object.freeze([['tasks', '終えたタスク'], ['todos', '終えたToDo'], ['events', '出た予定'], ['hours', '作業した時間'], ['next', '次の日が期限のタスク']]);
  // 各区分は [{ text, minutes? }]。終えたタスクは業務レポートと同じく、完了した日時がその日のもの。
  function daySummary({ day, now, me, everyone = [], tasks, todos, schedules, logs = [], clock }) {
    const from = new Date(`${day}T00:00`).getTime(), next = new Date(`${day}T00:00`); next.setDate(next.getDate() + 1);
    const to = next.getTime(), tomorrow = localDay(next), within = at => at >= from && at < to, byTime = (a, b) => a.completedAt - b.completedAt;
    const minutes = new Map(), names = new Map(tasks.map(task => [task.id, task.title])), lines = list => list.map(text => ({ text }));
    for (const log of logs) if (log.date === day) minutes.set(log.task, (minutes.get(log.task) || 0) + log.minutes);
    return {
      tasks: lines(tasks.filter(task => task.completed && within(task.completedAt) && task.assignee === me).sort(byTime).map(task => task.title)),
      todos: lines(todos.filter(todo => todo.completed && within(todo.completedAt)).sort(byTime).map(todo => todo.text)),
      events: lines(schedules.filter(item => {
        const start = new Date(item.startAt).getTime(), end = new Date(item.endAt).getTime();
        return start < to && end > from && start <= now && (item.assignee === me || everyone.includes(item.assignee));
      }).sort((a, b) => String(a.startAt).localeCompare(String(b.startAt))).map(item => `${clock(item)} ${item.title}`)),
      hours: [...minutes].map(([id, value]) => ({ text: names.get(id) || '削除されたタスク', minutes: value })),
      next: lines(tasks.filter(task => !task.completed && task.dueDate === tomorrow && task.assignee === me).map(task => task.title))
    };
  }
  // summary には、残す区分と項目だけを入れて渡す。
  function summaryText(day, summary, hoursText) {
    const blocks = SECTIONS.filter(([key]) => summary[key]).map(([key, label]) => {
      const list = summary[key], count = key === 'hours' && list.length ? `合計 ${hoursText(list.reduce((sum, item) => sum + item.minutes, 0))}` : `${list.length}件`;
      return `■ ${label}（${count}）\n${list.length ? list.map(item => `・${item.text}${item.minutes ? `：${hoursText(item.minutes)}` : ''}`).join('\n') : 'なし'}`;
    });
    return [`${dayText(day)}の業務報告`, ...blocks].join('\n\n');
  }

  root.WorkBoardDayFocus = Object.freeze({ isDay, dayText, localDay, isLater, orderTodos, keyOf, normalizePicks, splitPicks, addChanges, moveChanges, SECTIONS, daySummary, summaryText });
})(globalThis);
