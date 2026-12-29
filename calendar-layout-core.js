// 予定の並べ方の計算。画面には触れない。日付は端末の時刻で「2030-01-05」の形にそろえる。
(function installCalendarLayoutCore(root) {
  'use strict';
  if (root.WorkBoardCalendarLayout) return;
  const MINUTE = 60000, DAY_MINUTES = 1440;
  const pad = value => String(value).padStart(2, '0');
  const dayOf = at => `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
  const localInput = at => `${dayOf(at)}T${pad(at.getHours())}:${pad(at.getMinutes())}`;
  const parse = day => { const [y, m, d] = String(day).split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (day, count) => { const at = parse(day); return dayOf(new Date(at.getFullYear(), at.getMonth(), at.getDate() + count)); };
  const gap = (from, to) => Math.round((parse(to) - parse(from)) / 86400000);
  const minutes = at => at.getHours() * 60 + at.getMinutes();

  // 予定の期間。終わりが0時ちょうどのものは、前の日までとする。読めない日時や、終わりが先のものは1時間とみなす。
  function period(item) {
    const start = new Date(item.startAt), given = new Date(item.endAt);
    if (Number.isNaN(start.getTime())) return null;
    const end = given > start ? given : new Date(start.getTime() + 60 * MINUTE);
    const first = dayOf(start), last = dayOf(new Date(end.getTime() - 1));
    // 0時から23時59分（または翌0時）まで。以前に手で入れた終日の予定も、同じ扱いになる。
    const allDay = minutes(start) === 0 && [0, DAY_MINUTES - 1].includes(minutes(end));
    return { start, end, first, last, allDay };
  }
  // 24時間以上の予定と終日の予定は、時間の目盛りではなく上の段に置く。
  const isBar = span => span.allDay || span.end - span.start >= DAY_MINUTES * MINUTE;

  // 月曜から始まる週を、その月が全部入るだけ返す。
  function monthWeeks(day) {
    const at = parse(day), first = dayOf(new Date(at.getFullYear(), at.getMonth(), 1)), last = dayOf(new Date(at.getFullYear(), at.getMonth() + 1, 0));
    const start = addDays(first, -((parse(first).getDay() + 6) % 7)), weeks = [];
    for (let monday = start; monday <= last; monday = addDays(monday, 7)) weeks.push([0, 1, 2, 3, 4, 5, 6].map(index => addDays(monday, index)));
    return weeks;
  }
  // 月を移る。31日から2月へ移るときは、その月の最後の日にする。
  function shiftMonth(day, count) {
    const at = parse(day), last = new Date(at.getFullYear(), at.getMonth() + count + 1, 0);
    return dayOf(new Date(last.getFullYear(), last.getMonth(), Math.min(at.getDate(), last.getDate())));
  }

  // 並んだ日（1週間など）の中で、帯を置く段を決める。entries は { item, first, last, bar, order } の並び。
  function lanes(days, entries) {
    const from = days[0], to = days.at(-1), used = [];
    return entries.filter(entry => entry.first <= to && entry.last >= from)
      .map(entry => ({ ...entry, column: Math.max(0, gap(from, entry.first)), endColumn: Math.min(days.length - 1, gap(from, entry.last)), before: entry.first < from, after: entry.last > to }))
      .sort((a, b) => Number(b.bar) - Number(a.bar) || a.column - b.column || b.endColumn - a.endColumn || String(a.order).localeCompare(String(b.order)))
      .map(entry => {
        let lane = 0;
        while (days.some((_, index) => index >= entry.column && index <= entry.endColumn && used[lane]?.has(index))) lane += 1;
        used[lane] ||= new Set();
        for (let index = entry.column; index <= entry.endColumn; index += 1) used[lane].add(index);
        return { ...entry, lane };
      });
  }

  // 1日の中の置き場所。0時をまたぐ予定は、その日の分だけを切り出す。重なるものは横に並べる。
  function dayColumns(day, spans, shortest = 25) {
    const from = parse(day), to = parse(addDays(day, 1));
    const items = spans.filter(({ span }) => span.start < to && span.end > from).map(entry => {
      const top = entry.span.start <= from ? 0 : minutes(entry.span.start), bottom = entry.span.end >= to ? DAY_MINUTES : minutes(entry.span.end);
      return { ...entry, top, bottom, reach: Math.max(bottom, top + shortest), before: entry.span.start < from, after: entry.span.end > to };
    }).sort((a, b) => a.top - b.top || b.bottom - a.bottom || String(a.item.id).localeCompare(String(b.item.id)));
    const placed = [];
    let group = [], ends = [], limit = -1;
    const close = () => { for (const entry of group) entry.columns = ends.length; placed.push(...group); group = []; ends = []; };
    for (const entry of items) {
      if (entry.top >= limit) { close(); limit = -1; }
      let column = ends.findIndex(end => end <= entry.top);
      if (column < 0) column = ends.length;
      ends[column] = entry.reach; entry.column = column; limit = Math.max(limit, entry.reach);
      group.push(entry);
    }
    close();
    return placed;
  }

  // 同じ担当者で時間が重なる予定。終わりと始まりが同じ時刻なら、重なりとしない。
  function clashes({ id = '', startAt, endAt, assignee }, items) {
    const start = new Date(startAt), end = new Date(endAt);
    if (!(end > start)) return [];
    return items.filter(item => item.id !== id && item.assignee === assignee && new Date(item.startAt) < end && new Date(item.endAt) > start)
      .sort((a, b) => new Date(a.startAt) - new Date(b.startAt));
  }

  // 全員が空いている時間。1日に2つまで、合わせて limit 個を返す。
  const EVERYONE = Object.freeze(['', '全員', '共通']);
  function freeSlots({ people, length, from, to, open, close, items, now = 0, skip = () => false, limit = 5, step = 30 }) {
    const busy = items.filter(item => people.includes(item.assignee) || EVERYONE.includes(item.assignee || '')).map(period).filter(Boolean), found = [];
    for (let day = from; day <= to && found.length < limit; day = addDays(day, 1)) {
      if (skip(day)) continue;
      let count = 0;
      for (let at = open; at + length <= close && count < 2 && found.length < limit; ) {
        const start = parse(day); start.setMinutes(at);
        const end = new Date(start.getTime() + length * MINUTE);
        if (start.getTime() < now || busy.some(span => span.start < end && span.end > start)) { at += step; continue; }
        found.push({ startAt: localInput(start), endAt: localInput(end) });
        count += 1; at += Math.max(length, step);
      }
    }
    return found;
  }

  root.WorkBoardCalendarLayout = Object.freeze({ period, isBar, monthWeeks, shiftMonth, lanes, dayColumns, clashes, freeSlots, dayOf, addDays, gap, localInput, parse });
})(globalThis);
