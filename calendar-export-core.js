// 予定・タスクの期限・マイルストーンを、OutlookやGoogleカレンダーが読める形（iCalendar）の文字にする。
// 番号（UID）は毎回同じにする。もう一度取り込んだとき、二重にならず新しい内容へ置き換わるようにするため。
(function installCalendarExportCore(root) {
  'use strict';
  if (root.WorkBoardCalendarExport) return;

  const DAY = 86400000, MAX_DAYS = 800;
  const pad = value => String(value).padStart(2, '0');
  const isDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
  const addDays = (date, days) => new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
  const localDate = at => `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
  // 時刻は世界標準時で書く。取り込む側の時差の設定によらず、同じ瞬間を指す。
  const stamp = at => `${new Date(at).toISOString().slice(0, 19).replace(/[-:]/g, '')}Z`;
  const escape = value => String(value ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').replace(/([\\;,])/g, '\\$1').replace(/\n/g, '\\n').trim();

  // 1行は75バイトまで。文字の途中では折らない。
  const encoder = new TextEncoder();
  function fold(line) {
    const lines = [];
    let now = '', size = 0;
    for (const char of line) {
      const bytes = encoder.encode(char).length;
      if (size + bytes > 75) { lines.push(now); now = ' '; size = 1; }
      now += char; size += bytes;
    }
    return [...lines, now].join('\r\n');
  }

  // 期間に少しでも重なるものだけを選ぶ。mine は自分の分だけ、projectId は1つのプロジェクトだけ。
  function collect({ snapshot, from, to, kinds, mine = false, projectId = '', withMemo = false }) {
    if (!isDate(from) || !isDate(to) || from > to || (Date.parse(to) - Date.parse(from)) / DAY >= MAX_DAYS) return null;
    const own = ['', '全員', '共通', 'システム', snapshot.roomName || '', snapshot.currentUser], forMe = name => !mine || own.includes(String(name || ''));
    const inProject = id => !projectId || id === projectId, items = [];
    const nameOf = new Map(snapshot.projects.map(project => [project.id, project.name]));
    if (kinds.schedules && !projectId) for (const item of snapshot.schedules) {
      const start = new Date(item.startAt), end = new Date(item.endAt);
      if (Number.isNaN(start.getTime()) || !forMe(item.assignee)) continue;
      const until = end > start ? end : new Date(start.getTime() + 60 * 60000), first = localDate(start), last = localDate(new Date(until.getTime() - 1));
      if (last < from || first > to) continue;
      // 0時から翌0時（または23時59分）までのものは、終日の予定として渡す。
      const clock = at => at.getHours() * 60 + at.getMinutes(), whole = clock(start) === 0 && [0, 1439].includes(clock(until));
      const notes = [item.assignee && `担当：${item.assignee}`, withMemo && item.memo].filter(Boolean).join('\n');
      items.push({ kind: 'schedules', id: `schedule-${item.id}`, title: item.title, place: item.location, notes, revision: item.revision, busy: true, ...(whole ? { from: first, to: last } : { start: start.getTime(), end: until.getTime() }) });
    }
    if (kinds.tasks) for (const task of snapshot.tasks) {
      if (task.completed || !isDate(task.dueDate) || task.dueDate < from || task.dueDate > to || !inProject(task.projectId) || !forMe(task.assignee)) continue;
      const notes = [task.dueTime && `期限の時刻：${task.dueTime}`, task.assignee && `担当：${task.assignee}`, nameOf.get(task.projectId) && `プロジェクト：${nameOf.get(task.projectId)}`, withMemo && task.description].filter(Boolean).join('\n');
      items.push({ kind: 'tasks', id: `task-${task.id}`, title: `期限：${task.title}`, notes, revision: task.revision, from: task.dueDate, to: task.dueDate });
    }
    if (kinds.milestones) for (const project of snapshot.projects) {
      if (project.archived || !inProject(project.id)) continue;
      for (const [id, item] of Object.entries(project.milestones || {})) {
        if (item.done || !isDate(item.dueDate) || item.dueDate < from || item.dueDate > to) continue;
        items.push({ kind: 'milestones', id: `milestone-${project.id}-${id}`, title: `マイルストーン：${item.name}`, notes: `プロジェクト：${project.name}`, revision: project.revision, from: item.dueDate, to: item.dueDate });
      }
    }
    return items;
  }

  function write(items, { roomId, title, now = Date.now() }) {
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Work Board//Calendar Export//JA', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${escape(title)}`];
    for (const item of items) {
      const day = value => value.replaceAll('-', '');
      lines.push('BEGIN:VEVENT', `UID:${encodeURIComponent(item.id)}@${encodeURIComponent(roomId)}.work-board`, `DTSTAMP:${stamp(now)}`, `SEQUENCE:${Math.max(0, Math.trunc(Number(item.revision) || 0))}`,
        ...(item.from ? [`DTSTART;VALUE=DATE:${day(item.from)}`, `DTEND;VALUE=DATE:${day(addDays(item.to, 1))}`] : [`DTSTART:${stamp(item.start)}`, `DTEND:${stamp(item.end)}`]),
        `SUMMARY:${escape(item.title)}`, ...(item.place ? [`LOCATION:${escape(item.place)}`] : []), ...(item.notes ? [`DESCRIPTION:${escape(item.notes)}`] : []),
        // 期限とマイルストーンで、その日を「予定あり」にしない。
        `TRANSP:${item.busy ? 'OPAQUE' : 'TRANSPARENT'}`, `X-MICROSOFT-CDO-BUSYSTATUS:${item.busy ? 'BUSY' : 'FREE'}`, 'END:VEVENT');
    }
    return `${[...lines, 'END:VCALENDAR'].map(fold).join('\r\n')}\r\n`;
  }

  root.WorkBoardCalendarExport = Object.freeze({ collect, write, MAX_DAYS });
})(globalThis);
