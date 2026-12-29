// 受信箱の並べ方（同じタスクのお知らせを1つにまとめる）、「あとで確認」の時刻、期限のお知らせの内容を決める計算。
(function installNoticeListCore(root) {
  'use strict';
  if (root.WorkBoardNoticeListCore) return;
  const pad = value => String(value).padStart(2, '0');
  const dayOf = date => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  const at = (now, days, time) => { const date = new Date(now), [hour, minute] = time.split(':').map(Number); date.setDate(date.getDate() + days); date.setHours(hour, minute, 0, 0); return date; };

  // ---- まとめ ------------------------------------------------------------
  // 自分あてのメンションと返信は、埋もれないようにまとめない。
  const DIRECT = Object.freeze(['mention', 'reply']);
  const canGroup = row => row.notification && !row.readAt && row.targetId && !DIRECT.includes(row.type);
  // 同じタスクの未読が2件以上あれば1つにする。位置は、その中でいちばん新しいものの場所。
  function groupRows(rows) {
    const byTarget = new Map();
    for (const row of rows) if (canGroup(row)) byTarget.set(row.targetId, [...(byTarget.get(row.targetId) || []), row]);
    const done = new Set();
    return rows.flatMap(row => {
      const members = canGroup(row) ? byTarget.get(row.targetId) : [];
      if (members.length < 2) return [row];
      if (done.has(row.targetId)) return [];
      done.add(row.targetId);
      return [{ ...row, id: `group:${row.targetId}`, members, createdAt: Math.max(...members.map(item => item.createdAt)), actor: [...new Set(members.map(item => item.actor).filter(Boolean))].join('、') }];
    });
  }
  // 「コメント5件、担当依頼1件」
  function groupText(members) {
    const counts = new Map();
    for (const { label } of members) counts.set(label, (counts.get(label) || 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1]).map(([label, count]) => `${label}${count}件`).join('、');
  }

  // ---- あとで確認 --------------------------------------------------------
  const MORNING = '09:00';
  const laterTimes = now => [
    { id: 'hour', label: '1時間後', at: now + 3600000 },
    { id: 'tomorrow', label: '明日の朝', at: at(now, 1, MORNING).getTime() },
    // 今日が月曜でも、7日後の月曜を指す。
    { id: 'monday', label: '来週の月曜', at: at(now, (8 - new Date(now).getDay()) % 7 || 7, MORNING).getTime() }
  ];
  const timeText = value => { const date = new Date(value); return `${date.getMonth() + 1}月${date.getDate()}日（${'日月火水木金土'[date.getDay()]}）${pad(date.getHours())}:${pad(date.getMinutes())}`; };

  // ---- 期限のお知らせ ----------------------------------------------------
  // 夕方の時刻を過ぎたら翌日が期限のもの、朝の時刻を過ぎたら今日が期限のものを、それぞれ1件にまとめる。
  function dueNotices({ tasks, me, now, times }) {
    const today = dayOf(new Date(now)), tomorrow = dayOf(at(now, 1, '00:00')), midnight = at(now, 1, '00:00').getTime();
    return [['morning', times.morning, today, '今日'], ['evening', times.evening, tomorrow, '明日']].flatMap(([slot, time, day, word]) => {
      const start = at(now, 0, time).getTime();
      if (now < start) return [];
      // 知らせる時刻より後に作ったタスクは、作った直後に鳴らないように除く。
      const due = tasks.filter(task => !task.completed && task.assignee === me && task.dueDate === day && !(Number(task.createdAt) > start))
        .sort((a, b) => String(a.dueTime || '99').localeCompare(String(b.dueTime || '99')));
      if (!due.length) return [];
      const names = due.slice(0, 3).map(task => `${task.dueTime ? `${task.dueTime} ` : ''}${task.title}`).join('、');
      return [{ key: `due:${slot}:${today}`, kind: 'due', notice: 'due', id: slot === 'morning' ? 'today' : 'tomorrow', title: `${word}が期限のタスクが${due.length}件あります`, note: `${names}${due.length > 3 ? `、ほか${due.length - 3}件` : ''}`, at: start, until: midnight }];
    });
  }
  // 次に内容が変わりうる時刻。
  const nextDueCheck = (now, times) => Math.min(...[at(now, 0, times.morning), at(now, 0, times.evening), at(now, 1, '00:00')].map(Number).filter(value => value > now));

  root.WorkBoardNoticeListCore = Object.freeze({ groupRows, groupText, laterTimes, timeText, dueNotices, nextDueCheck });
})(globalThis);
