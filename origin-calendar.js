// 予定の月表示と、時間の目盛り付きの週・日表示。つまんで動かす操作と、空き時間の検索も持つ。
// 並べ方の計算は calendar-layout-core.js、予定の保存は呼び出し元（origin-modern）が行う。
(function installOriginCalendar(root) {
  'use strict';
  const core = root.WorkBoardCalendarLayout;
  if (!core || root.WorkBoardOriginCalendar) return;
  const HOUR = 48, STEP = 15, MONTH_LANES = 3, TASK_KEY = 'workBoardCalendarTasks', DAYS = '日月火水木金土';

  const css = `
.agenda-now{position:relative;display:flex;align-items:center;gap:8px;margin:0 0 6px;color:var(--red);font-size:11px;font-weight:750;font-variant-numeric:tabular-nums}
.agenda-now::after{content:"";flex:1;height:1px;background:var(--red)}
.agenda-now::before{content:"";position:absolute;left:-20px;width:7px;height:7px;border-radius:50%;background:var(--red)}
.agenda-entry.is-past :is(.agenda-name,.agenda-location){color:var(--muted);font-weight:500}
.agenda-entry.is-past::before{background:var(--line)}
.cal-item{box-sizing:border-box;min-width:0;border:0;border-left:3px solid var(--cal,var(--accent));border-radius:5px;background:color-mix(in srgb,var(--cal,var(--accent)) 14%,var(--paper));color:var(--ink);font:inherit;font-size:12px;line-height:1.35;text-align:left;cursor:pointer;transition:background-color .15s}
@media(prefers-reduced-motion:reduce){.cal-item{transition:none}}
.cal-item:hover{background:color-mix(in srgb,var(--cal,var(--accent)) 24%,var(--paper))}
.cal-item:focus-visible{outline:2px solid var(--origin-focus-ring,var(--accent));outline-offset:1px;z-index:5}
.cal-item b{font-weight:650}.cal-item time{font-size:11px;font-weight:600;font-variant-numeric:tabular-nums}
.cal-item.is-task{border:1px dashed var(--line);border-left:3px solid var(--warn,var(--accent));background:var(--paper)}
.cal-line{display:block;width:100%;min-height:24px;padding:2px 6px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cal-line.is-before{border-left-style:dotted;border-top-left-radius:0;border-bottom-left-radius:0}
.cal-line.is-after{border-top-right-radius:0;border-bottom-right-radius:0}
.cal-sat{--day:var(--origin-note-blue,#214b95)}.cal-sun{--day:var(--red)}
.cal-month{border:1px solid var(--line);border-radius:10px;overflow:hidden;background:var(--paper)}
.cal-names,.cal-week{display:grid;grid-template-columns:repeat(7,minmax(0,1fr))}
.cal-names span{padding:7px 8px;font-size:12px;font-weight:650;color:var(--day,var(--ink-soft))}
.cal-week{position:relative;grid-template-rows:32px repeat(3,26px) minmax(26px,1fr);min-height:142px;padding-bottom:4px;border-top:1px solid var(--line);row-gap:2px}
.cal-cell{grid-row:1/-1;margin:0 0 -4px;border:0;border-left:1px solid var(--line);background:transparent;cursor:cell}
.cal-cell:first-child{border-left:0}
.cal-cell.is-off{background:color-mix(in srgb,var(--day) 5%,transparent)}
.cal-cell.is-out{background:var(--bg)}
.cal-cell:hover{background:var(--accent-bg)}
.cal-week>.cal-date,.cal-week>.cal-item,.cal-week>.cal-more{position:relative;z-index:1}
.cal-date{grid-row:1;justify-self:start;align-self:center;display:flex;align-items:center;gap:6px;max-width:100%;min-height:28px;margin-left:4px;padding:2px 6px;border:0;border-radius:14px;background:transparent;color:var(--day,var(--ink));font:inherit;font-size:13px;font-weight:650;cursor:pointer}
.cal-date small{overflow:hidden;font-size:11px;font-weight:550;text-overflow:ellipsis;white-space:nowrap}
.cal-date:hover{background:var(--accent-bg)}
.cal-date.is-out{opacity:.75;font-weight:500}
.cal-date.is-today strong{display:grid;place-items:center;min-width:26px;height:26px;border-radius:13px;background:var(--accent);color:var(--on-accent,#fff)}
.cal-week>.cal-item{align-self:center;width:auto;margin:0 4px}
.cal-week>.cal-item.is-before{margin-left:0}.cal-week>.cal-item.is-after{margin-right:0}
.cal-more{align-self:start;justify-self:start;min-height:24px;margin-left:4px;padding:2px 7px;border:0;border-radius:6px;background:transparent;color:var(--accent-dark);font:inherit;font-size:12px;font-weight:650;cursor:pointer}
.cal-more:hover{background:var(--accent-bg)}
.cal-grid{--hour:${HOUR}px;border:1px solid var(--line);border-radius:10px;background:var(--paper);overflow:hidden}
.cal-head,.cal-top,.cal-body{display:grid;grid-template-columns:52px repeat(var(--days),minmax(0,1fr))}
.cal-head,.cal-top{border-bottom:1px solid var(--line);padding-right:var(--bar,0px)}
.cal-head .cal-date{grid-row:auto;justify-self:center;margin:4px 0;min-height:36px;font-size:14px}
.cal-top{grid-auto-rows:minmax(28px,auto);row-gap:2px;padding-block:3px;max-height:150px;overflow:auto}
.cal-top>span{grid-column:1;grid-row:1;align-self:center;padding-left:8px;font-size:11px;color:var(--muted)}
.cal-top>.cal-item{width:auto;margin:0 3px}
.cal-scroll{max-height:max(380px,calc(100vh - 330px));overflow-y:auto;overscroll-behavior:contain;scrollbar-gutter:stable}
.cal-body{position:relative;height:calc(var(--hour)*24)}
.cal-hours{position:relative;font-size:11px;color:var(--muted);font-variant-numeric:tabular-nums}
.cal-hours span{position:absolute;right:8px;transform:translateY(-50%)}
.cal-day{position:relative;min-width:0;border-left:1px solid var(--line);background-image:linear-gradient(var(--line) 1px,transparent 1px);background-size:100% var(--hour);cursor:cell}
.cal-day.is-off{background-color:color-mix(in srgb,var(--day) 4%,transparent)}
.cal-day>.cal-item{position:absolute;padding:2px 6px;overflow:hidden;touch-action:manipulation}
.cal-day>.cal-item time{white-space:nowrap}
.cal-day>.cal-item b{display:block;overflow:hidden;overflow-wrap:anywhere}
.cal-day>.cal-item.is-short{white-space:nowrap;text-overflow:ellipsis}.cal-day>.cal-item.is-short b{display:inline}
.cal-day>.cal-item small{display:block;overflow:hidden;font-size:11px;color:var(--ink-soft);text-overflow:ellipsis;white-space:nowrap}
.cal-resize{position:absolute;inset:auto 0 0;height:8px;cursor:ns-resize}
.cal-now{position:absolute;left:0;right:0;z-index:4;height:0;border-top:2px solid var(--red);pointer-events:none}
.cal-now::before{content:"";position:absolute;left:-4px;top:-5px;width:8px;height:8px;border-radius:50%;background:var(--red)}
.cal-item.is-dragging{z-index:6;opacity:.85;box-shadow:0 6px 18px rgb(0 0 0/.24);cursor:grabbing}
.cal-target{box-shadow:inset 0 0 0 2px var(--accent)}
.cal-drag-note{position:fixed;z-index:80;padding:6px 11px;border-radius:8px;background:var(--ink);color:var(--paper);font-size:13px;font-weight:650;pointer-events:none}
.surface>:is(.cal-month,.cal-grid){border:0;border-radius:inherit;border-bottom-left-radius:0;border-bottom-right-radius:0}
.cal-options{order:9;display:flex;flex-wrap:wrap;align-items:center;gap:4px 14px;margin:0;font-size:13px}
.cal-options label{display:flex;align-items:center;gap:8px;min-height:44px;cursor:pointer}
.cal-options input{width:19px;height:19px;accent-color:var(--accent)}
.cal-selected{padding:14px 12px 12px;border-top:1px solid var(--line)}.cal-selected h2{display:flex;align-items:baseline;gap:8px;margin:0 0 8px;font-size:16px}.cal-selected h2 span{font-size:12px;color:var(--muted)}
.cal-list{display:grid;gap:6px}.cal-list>.cal-item{display:grid;gap:2px;min-height:48px;padding:8px 11px;font-size:14px}.cal-list time{font-size:12px}
.cal-selected>button{width:100%;margin-top:8px}
.cal-dots{display:flex;flex-wrap:wrap;justify-content:center;gap:3px;min-height:7px}
.cal-dots i{width:6px;height:6px;border-radius:50%;background:var(--cal,var(--accent))}
.cal-small .cal-names span{padding:6px 0;text-align:center}
.cal-small .cal-week{grid-template-rows:none;min-height:0;padding:0}
.cal-small .cal-pick{display:grid;gap:3px;align-content:center;justify-items:center;min-width:0;min-height:52px;padding:4px 0;border:0;background:transparent;color:var(--day,var(--ink));font:inherit;font-size:14px;font-weight:600}
.cal-small .cal-pick.is-out{color:var(--muted);font-weight:450}
.cal-small .cal-pick strong{display:grid;place-items:center;width:28px;height:28px;border-radius:50%;font-weight:inherit}
.cal-small .cal-pick.is-today strong{box-shadow:inset 0 0 0 2px var(--accent)}
.cal-small .cal-pick[aria-pressed=true] strong{background:var(--accent);color:var(--on-accent,#fff)}
.origin-schedule-clash{margin:0 0 10px;padding:11px 14px;border:1px solid var(--warn,var(--line));border-radius:10px;background:var(--paper);color:var(--ink);font-size:13px;line-height:1.6}
.origin-schedule-clash[hidden]{display:none}.origin-schedule-clash strong{display:block;color:var(--warn,var(--ink))}
.form-field.schedule-all-day{display:flex!important;flex-direction:row;justify-content:flex-start;align-items:center;gap:9px;min-height:44px;cursor:pointer}
.schedule-all-day input{width:20px!important;height:20px;min-height:0!important;margin:0;accent-color:var(--accent)}
.schedule-days{grid-column:1/-1;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin:0;padding:0;border:0;min-width:0}
.schedule-days[hidden]{display:none}
#originFreeTime form{display:grid;gap:14px}
#originFreeTime fieldset{margin:0;padding:0;border:0;min-width:0}#originFreeTime legend{padding:0;font-size:13px;font-weight:650}
.free-people{display:flex;flex-wrap:wrap;gap:4px 16px}#originFreeTime :is(.free-people label,.free-skip){display:flex;flex-direction:row;align-items:center;gap:8px;min-height:44px;cursor:pointer}
.free-people input,.free-skip input{width:19px;height:19px;accent-color:var(--accent)}
.free-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px}
.free-fields label{display:grid;gap:5px;font-size:13px;font-weight:600}
.free-fields :is(select,input[type=time]){box-sizing:border-box;width:100%;min-height:44px;padding:7px 10px;border:1px solid var(--line);border-radius:9px;background:var(--bg);color:var(--ink);font:inherit}
.free-results{display:grid;gap:7px}.free-results button{justify-content:flex-start;min-height:46px;text-align:left}
@media(max-width:480px){.schedule-days{grid-template-columns:1fr}}`;

  // save(id, startAt, endAt, label) は保存できたら true。createAt(startAt, endAt, assignee) は登録画面を開く。
  function create({ mount, esc, icon, notify, getSnapshot, getTasks, today, holidayOf, colorOf, render, save, createAt, dateControl, attachDates }) {
    let scrollTop = null, scrollKey = '', showTasks = false, drag = null, dragged = 0, dialog = null;
    try { showTasks = localStorage.getItem(TASK_KEY) === 'on'; } catch { /* 読めない端末では、表示しない設定で始める */ }

    const dayText = day => { const at = core.parse(day); return `${at.getMonth() + 1}月${at.getDate()}日（${DAYS[at.getDay()]}）`; };
    const clock = at => core.localInput(at).slice(11);
    const tone = day => { const week = core.parse(day).getDay(); return holidayOf(day) || week === 0 ? 'cal-sun' : week === 6 ? 'cal-sat' : ''; };
    const color = item => { const name = colorOf(item.category); return name ? ` style="--cal:var(--p-${name})"` : ''; };
    const timeText = (item, span = core.period(item)) => !span ? '' : span.allDay ? span.first === span.last ? '終日' : `終日（${dayText(span.first)}〜${dayText(span.last)}）`
      : span.first === span.last ? `${clock(span.start)}–${clock(span.end)}` : `${dayText(span.first)}${clock(span.start)}〜${dayText(core.dayOf(span.end))}${clock(span.end)}`;

    // 日ごとの一覧で使う時刻。日をまたぐ予定は、その日の始まりか終わりだけを出す。
    const dayTime = (item, day) => {
      const span = core.period(item);
      if (!span) return '';
      if (span.allDay || (day > span.first && day < span.last)) return '終日';
      return span.first === span.last ? `${clock(span.start)}–${clock(span.end)}` : day === span.first ? `${clock(span.start)}〜` : `〜${clock(span.end)}`;
    };

    // 予定と、選んだときはタスクの期限を、同じ並べ方で扱う。
    function entriesOf(events, days) {
      const list = events.map(item => ({ item, span: core.period(item), kind: 'events' })).filter(({ span }) => span && span.first <= days.at(-1) && span.last >= days[0])
        .map(entry => ({ ...entry, first: entry.span.first, last: entry.span.last, bar: core.isBar(entry.span) || false, order: `1${core.localInput(entry.span.start)}${entry.item.id}` }));
      return showTasks ? [...list, ...getTasks().filter(task => task.due >= days[0] && task.due <= days.at(-1)).map(item => ({ item, kind: 'tasks', first: item.due, last: item.due, bar: false, order: `2${item.id}` }))] : list;
    }
    const lineMarkup = (entry, { row, column, span = 1, extra = '' }) => {
      const { item, kind } = entry, task = kind === 'tasks', time = task || entry.span.allDay ? '' : `<time>${clock(entry.span.start)}</time> `;
      return `<button type="button" class="cal-item cal-line ${task ? 'is-task' : ''} ${entry.before ? 'is-before' : ''} ${entry.after ? 'is-after' : ''}" data-action="open" data-kind="${kind}" data-id="${esc(item.id)}" ${task ? '' : 'data-cal-move="day"'} title="${esc(`${task ? '期限' : timeText(item, entry.span)} ${item.title}`)}" ${extra}
style="grid-row:${row};grid-column:${column}/span ${span}${colorOf(item.category) && !task ? `;--cal:var(--p-${colorOf(item.category)})` : ''}">${task ? '<time>期限</time> ' : time}<b>${esc(item.title)}</b></button>`;
    };
    const dateButton = (day, { out = false, count = 0, style = '' }) => `<button type="button" class="cal-date ${tone(day)} ${out ? 'is-out' : ''} ${day === today() ? 'is-today' : ''}" data-action="calendar-day" data-date="${day}" ${style} aria-label="${esc(dayText(day))}${holidayOf(day) ? ` ${esc(holidayOf(day))}` : ''}${day === today() ? ' 今日' : ''} ${count}件。日の表示を開く">`;

    // ---- 月 ----------------------------------------------------------------
    function month(events, selected, small) {
      const weeks = core.monthWeeks(selected), inMonth = day => day.slice(0, 7) === selected.slice(0, 7), names = [1, 2, 3, 4, 5, 6, 0];
      const head = `<div class="cal-names" aria-hidden="true">${names.map(index => `<span class="${index === 0 ? 'cal-sun' : index === 6 ? 'cal-sat' : ''}">${DAYS[index]}</span>`).join('')}</div>`;
      if (small) {
        const entries = entriesOf(events, [weeks[0][0], weeks.at(-1)[6]]), on = day => entries.filter(entry => entry.first <= day && entry.last >= day);
        const cells = day => { const list = on(day);
          return `<button type="button" class="cal-pick ${tone(day)} ${inMonth(day) ? '' : 'is-out'} ${day === today() ? 'is-today' : ''}" data-action="pick-day" data-date="${day}" aria-pressed="${day === selected}" aria-label="${esc(dayText(day))}${holidayOf(day) ? ` ${esc(holidayOf(day))}` : ''} ${list.length}件"><strong>${Number(day.slice(8))}</strong><span class="cal-dots">${list.slice(0, 4).map(entry => `<i${entry.kind === 'events' ? color(entry.item) : ' style="--cal:var(--warn)"'}></i>`).join('')}</span></button>`; };
        const list = on(selected).sort((a, b) => Number(b.bar) - Number(a.bar) || a.order.localeCompare(b.order));
        return `<div class="cal-month cal-small">${head}${weeks.map(week => `<div class="cal-week">${week.map(cells).join('')}</div>`).join('')}</div>
<section class="cal-selected" aria-label="選んだ日の予定"><h2>${dayText(selected)}${holidayOf(selected) ? `<small>${esc(holidayOf(selected))}</small>` : ''}<span>${list.length}件</span></h2><div class="cal-list">${list.map(({ item, kind, span }) => `<button type="button" class="cal-item ${kind === 'tasks' ? 'is-task' : ''}" data-action="open" data-kind="${kind}" data-id="${esc(item.id)}"${kind === 'events' ? color(item) : ''}><time>${kind === 'tasks' ? 'タスクの期限' : esc(timeText(item, span))}</time><b>${esc(item.title)}</b></button>`).join('') || '<p class="quiet-small">この日の予定はありません。</p>'}</div>
<button type="button" class="secondary-button" data-action="new" data-kind="events" data-date="${selected}">${icon('plus', 15)} この日に予定を追加</button></section>`;
      }
      return `<div class="cal-month" data-cal-month>${head}${weeks.map(week => {
        const placed = core.lanes(week, entriesOf(events, week)), count = index => placed.filter(entry => entry.column <= index && entry.endColumn >= index);
        return `<div class="cal-week">${week.map((day, index) => `<button type="button" class="cal-cell ${tone(day)} ${tone(day) ? 'is-off' : ''} ${inMonth(day) ? '' : 'is-out'}" style="grid-column:${index + 1}" data-action="new" data-kind="events" data-date="${day}" data-cal-day="${day}" tabindex="-1" aria-label="${esc(dayText(day))}に予定を追加"></button>`).join('')}
${week.map((day, index) => `${dateButton(day, { out: !inMonth(day), count: count(index).length, style: `style="grid-column:${index + 1}"` })}<strong>${day.slice(8) === '01' ? `${Number(day.slice(5, 7))}/1` : Number(day.slice(8))}</strong>${holidayOf(day) ? `<small>${esc(holidayOf(day))}</small>` : ''}</button>`).join('')}
${placed.filter(entry => entry.lane < MONTH_LANES).map(entry => lineMarkup(entry, { row: entry.lane + 2, column: entry.column + 1, span: entry.endColumn - entry.column + 1 })).join('')}
${week.map((day, index) => { const hidden = count(index).filter(entry => entry.lane >= MONTH_LANES).length;
          return hidden ? `<button type="button" class="cal-more" style="grid-row:${MONTH_LANES + 2};grid-column:${index + 1}" data-action="calendar-day" data-date="${day}" aria-label="${esc(dayText(day))}のほかの予定${hidden}件を見る">ほか${hidden}件</button>` : ''; }).join('')}</div>`;
      }).join('')}</div>`;
    }

    // ---- 週・日（時間の目盛り付き）------------------------------------------
    function grid(events, days) {
      const entries = entriesOf(events, days), bars = core.lanes(days, entries.filter(entry => entry.bar || entry.kind === 'tasks')), timed = entries.filter(entry => !entry.bar && entry.kind === 'events');
      const count = day => entries.filter(entry => entry.first <= day && entry.last >= day).length;
      scrollKey = days.join();
      const eventMarkup = entry => {
        const { item, top, bottom, column, columns, before, after } = entry, height = Math.max(24, (bottom - top) * HOUR / 60 - 2), short = height < 40;
        const tint = colorOf(item.category);
        return `<button type="button" class="cal-item ${short ? 'is-short' : ''}" data-action="open" data-kind="events" data-id="${esc(item.id)}" data-cal-move="time" title="${esc(`${timeText(item, entry.span)} ${item.title}`)}" style="top:${top * HOUR / 60}px;height:${height}px;left:calc(${column / columns * 100}% + 2px);width:calc(${100 / columns}% - 4px)${tint ? `;--cal:var(--p-${tint})` : ''}"><time>${before ? '前日から' : clock(entry.span.start)}${short || (columns > 1 && days.length > 1) ? '' : after ? '〜翌日' : `–${clock(entry.span.end)}`}</time> <b>${esc(item.title)}</b>${height >= 62 ? `<small>${esc([item.location, item.assignee].filter(Boolean).join(' · '))}</small>` : ''}${after || !getSnapshot().canEdit ? '' : '<span class="cal-resize" data-cal-resize></span>'}</button>`;
      };
      return `<div class="cal-grid" style="--days:${days.length}" data-cal-grid>
${days.length > 1 ? `<div class="cal-head"><span></span>${days.map(day => `${dateButton(day, { count: count(day) })}<strong>${Number(day.slice(8))}</strong><span>${DAYS[core.parse(day).getDay()]}</span>${holidayOf(day) ? `<small>${esc(holidayOf(day))}</small>` : ''}</button>`).join('')}</div>` : ''}
${bars.length ? `<div class="cal-top"><span>終日</span>${bars.map(entry => lineMarkup(entry, { row: entry.lane + 1, column: entry.column + 2, span: entry.endColumn - entry.column + 1 })).join('')}</div>` : ''}
<div class="cal-scroll" data-cal-scroll role="group" aria-label="時間ごとの予定" tabindex="0"><div class="cal-body"><div class="cal-hours" aria-hidden="true">${Array.from({ length: 23 }, (_, index) => `<span style="top:${(index + 1) * HOUR}px">${index + 1}:00</span>`).join('')}</div>
${days.map(day => `<div class="cal-day ${tone(day)} ${tone(day) ? 'is-off' : ''}" data-cal-day="${day}">${day === today() ? `<i class="cal-now" style="top:${nowTop()}px"></i>` : ''}${core.dayColumns(day, timed).map(eventMarkup).join('')}</div>`).join('')}</div></div></div>`;
    }
    const nowTop = () => { const at = new Date(); return (at.getHours() * 60 + at.getMinutes()) * HOUR / 60; };
    // 描き直しても、見ていた時刻を保つ。初めて開いたときは、今日ならいまの時刻の少し前、ほかの日は8時に合わせる。週の表示では、夕方に開いても日中の予定が隠れないよう、8時より後ろにはしない。
    function afterRender() {
      const box = mount.querySelector('[data-cal-scroll]');
      if (!box) return;
      if (scrollTop === null) scrollTop = !scrollKey.includes(today()) ? 8 * HOUR : scrollKey.includes(',') ? Math.min(8 * HOUR, Math.max(0, nowTop() - HOUR * 2)) : Math.max(0, nowTop() - HOUR * 2);
      box.scrollTop = scrollTop;
      box.closest('.cal-grid').style.setProperty('--bar', `${box.offsetWidth - box.clientWidth}px`);
      box.addEventListener('scroll', () => { scrollTop = box.scrollTop; }, { passive: true });
    }
    const timer = setInterval(() => { const line = mount.querySelector('.cal-now'); if (line) line.style.top = `${nowTop()}px`; }, 60000);
    timer.unref?.();

    const options = () => `<div class="cal-options"><label><input type="checkbox" data-cal-tasks ${showTasks ? 'checked' : ''}>タスクの期限も表示</label><button type="button" class="secondary-button" data-cal-free>${icon('search', 15)} 空き時間を探す</button></div>`;

    // ---- つまんで動かす -----------------------------------------------------
    const dayAt = (x, y) => {
      const boxes = [...mount.querySelectorAll('#workspace [data-cal-day]')], area = box => box.getBoundingClientRect();
      return boxes.find(box => { const at = area(box); return x >= at.left && x < at.right && y >= at.top && y < at.bottom; })
        || (drag.mode !== 'day' || mount.querySelector('[data-cal-grid]') ? boxes.find(box => { const at = area(box); return x >= at.left && x < at.right; }) : null);
    };
    function plan(event) {
      const { span, mode, resize, grabDay, startY } = drag, box = dayAt(event.clientX, event.clientY), scroll = mount.querySelector('[data-cal-scroll]');
      const moved = Math.round((event.clientY - startY + (scroll?.scrollTop || 0) - drag.startScroll) * 60 / HOUR / STEP) * STEP;
      const days = box ? core.gap(grabDay, box.dataset.calDay) : drag.days;
      drag.days = days;
      const shift = (at, minute, day) => new Date(at.getFullYear(), at.getMonth(), at.getDate() + day, at.getHours(), at.getMinutes() + minute);
      if (resize) return { start: span.start, end: new Date(Math.max(shift(span.end, moved, 0), +span.start + STEP * 60000)) };
      const start = shift(span.start, mode === 'time' ? moved : 0, days);
      // 日をまたいで動かしても、終わりの時刻がずれないように、終わりも同じだけ動かす。
      return { start, end: shift(span.end, mode === 'time' ? moved : 0, days) };
    }
    function begin(event) {
      const { target, mode, resize } = drag;
      drag.active = true; target.classList.add('is-dragging');
      drag.note = document.createElement('div'); drag.note.className = 'cal-drag-note'; mount.append(drag.note);
      try { target.setPointerCapture(event.pointerId); } catch { /* 指が離れた直後は捕まえられない */ }
      if (mode === 'day' || resize) target.style.cursor = resize ? 'ns-resize' : 'grabbing';
    }
    function follow(event) {
      const { target, startX, startY, resize, mode, height } = drag, next = plan(event), scroll = mount.querySelector('[data-cal-scroll]');
      drag.next = next;
      const down = event.clientY - startY + (mode === 'time' ? (scroll?.scrollTop || 0) - drag.startScroll : 0);
      if (resize) target.style.height = `${Math.max(12, height + down)}px`;
      else target.style.transform = `translate(${event.clientX - startX}px,${down}px)`;
      for (const box of mount.querySelectorAll('.cal-target')) box.classList.remove('cal-target');
      if (!resize) dayAt(event.clientX, event.clientY)?.classList.add('cal-target');
      const day = dayText(core.dayOf(next.start));
      drag.note.textContent = core.period({ startAt: next.start, endAt: next.end }).allDay ? day : `${day} ${clock(next.start)}–${clock(next.end)}`;
      drag.note.style.left = `${Math.min(root.innerWidth - 220, event.clientX + 14)}px`; drag.note.style.top = `${Math.max(8, event.clientY - 40)}px`;
      const area = mode === 'time' && scroll?.getBoundingClientRect();
      if (area) scroll.scrollTop += event.clientY < area.top + 30 ? -10 : event.clientY > area.bottom - 30 ? 10 : 0;
    }
    function finish(cancel) {
      const { target, active, next, item, span, note, hold, style } = drag;
      clearTimeout(hold); drag = null;
      if (!active) return;
      dragged = Date.now(); note.remove(); target.classList.remove('is-dragging'); target.setAttribute('style', style);
      for (const box of mount.querySelectorAll('.cal-target')) box.classList.remove('cal-target');
      if (cancel || !next || (+next.start === +span.start && +next.end === +span.end)) return;
      if (!target.isConnected) return notify('ほかの変更が届いたため、動かすのを取りやめました。もう一度お試しください。');
      const startAt = core.localInput(next.start), endAt = core.localInput(next.end), clash = core.clashes({ id: item.id, startAt, endAt, assignee: item.assignee }, getSnapshot().schedules);
      void save(item, startAt, endAt, `${note.textContent}に変更しました${clash.length ? `。「${clash[0].title}」と時間が重なっています` : ''}`);
    }
    mount.addEventListener('pointerdown', event => {
      const target = event.target.closest?.('[data-cal-move]');
      if (!target || drag || event.button !== 0 || !event.isPrimary || getSnapshot().canEdit === false) return;
      const item = getSnapshot().schedules.find(entry => entry.id === target.dataset.id), span = item && core.period(item);
      if (!span) return;
      const mode = target.dataset.calMove;
      drag = { target, item, span, mode, id: event.pointerId, touch: event.pointerType !== 'mouse', resize: Boolean(event.target.closest('[data-cal-resize]')), startX: event.clientX, startY: event.clientY, days: 0,
        startScroll: mount.querySelector('[data-cal-scroll]')?.scrollTop || 0, height: target.offsetHeight, style: target.getAttribute('style') };
      drag.grabDay = dayAt(event.clientX, event.clientY)?.dataset.calDay || span.first;
      // 指では、長押ししてから動かす。それより早く動いたときは、画面のスクロールとみなす。
      if (drag.touch) drag.hold = setTimeout(() => { if (drag) { begin(event); navigator.vibrate?.(15); } }, 400);
    });
    mount.addEventListener('pointermove', event => {
      if (event.pointerId !== drag?.id) return;
      if (!drag.active) {
        if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 6) return;
        if (drag.touch) return finish(true);
        begin(event);
      }
      follow(event);
    });
    mount.addEventListener('touchmove', event => { if (drag?.active) event.preventDefault(); }, { passive: false });
    mount.addEventListener('contextmenu', event => { if (drag?.touch && event.target.closest?.('[data-cal-move]')) event.preventDefault(); });
    for (const type of ['pointerup', 'pointercancel']) mount.addEventListener(type, event => { if (event.pointerId === drag?.id) finish(type === 'pointercancel'); });
    root.addEventListener('keydown', event => { if (drag?.active && event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); finish(true); } }, true);

    mount.addEventListener('click', event => {
      // 動かして離したときのクリックで、詳細を開かない。
      if (Date.now() - dragged < 300 && event.target.closest?.('[data-cal-day],[data-cal-move]')) { event.preventDefault(); event.stopImmediatePropagation(); return; }
      if (event.target.closest?.('[data-cal-free]')) return openFree();
      const column = event.target.closest?.('.cal-day');
      if (!column || event.target.closest('button') || getSnapshot().canEdit === false) return;
      const minute = Math.min(1410, Math.max(0, Math.floor((event.clientY - column.getBoundingClientRect().top) * 60 / HOUR / 30) * 30)), start = core.parse(column.dataset.calDay);
      start.setMinutes(minute);
      createAt(core.localInput(start), core.localInput(new Date(+start + 3600000 > +core.parse(core.addDays(column.dataset.calDay, 1)) ? +start + 29 * 60000 : +start + 3600000)));
    }, true);
    mount.addEventListener('change', event => {
      if (!event.target.matches?.('[data-cal-tasks]')) return;
      showTasks = event.target.checked;
      try { localStorage.setItem(TASK_KEY, showTasks ? 'on' : 'off'); } catch { notify('この端末には表示の設定を保存できませんでした。'); }
      render(); mount.querySelector('[data-cal-tasks]')?.focus({ preventScroll: true });
    });

    // ---- 登録画面：終日と、時間の重なり --------------------------------------
    const editorMarkup = (startAt, endAt) => {
      const span = core.period({ startAt, endAt }), on = Boolean(span?.allDay);
      return `<label class="form-field full schedule-all-day"><input type="checkbox" name="allDay" ${on ? 'checked' : ''}><span>終日</span></label>
<fieldset class="schedule-days full" aria-label="終日の期間" ${on ? '' : 'hidden disabled'}><label class="form-field">開始日${dateControl('dayFrom', on ? span.first : startAt.slice(0, 10))}</label><label class="form-field">終了日${dateControl('dayTo', on ? span.last : endAt.slice(0, 10))}</label></fieldset>`;
    };
    const field = (form, name) => form.elements.namedItem(name), setDate = (form, name, value) => root.WorkBoardDateSegments.setValue(field(form, name), value);
    const formOf = target => { const form = target.closest?.('#editForm[data-kind="events"]'); return form && field(form, 'allDay') ? form : null; };
    function syncDays(form) {
      const on = field(form, 'allDay').checked, box = form.querySelector('.schedule-days');
      box.hidden = !on; box.disabled = !on;
      for (const part of form.querySelectorAll('[data-schedule-times]')) part.hidden = on;
      if (!on) return;
      const from = field(form, 'dayFrom').value;
      if (!from) return;
      if (field(form, 'dayTo').value < from) setDate(form, 'dayTo', from);
      setDate(form, 'startAt', `${from}T00:00`); setDate(form, 'endAt', `${field(form, 'dayTo').value}T23:59`);
    }
    function syncEditor(form) {
      const on = field(form, 'allDay').checked;
      for (const part of form.querySelectorAll('[data-schedule-times]')) part.hidden = on;
      paintClash(form);
    }
    function paintClash(form) {
      const box = form.querySelector('#originScheduleClash');
      if (!box) return;
      const found = core.clashes({ id: form.dataset.id, startAt: field(form, 'startAt').value, endAt: field(form, 'endAt').value, assignee: field(form, 'assignee').value }, getSnapshot().schedules);
      const html = found.length ? `<strong>${esc(field(form, 'assignee').value)}さんの予定と時間が重なっています</strong>${found.slice(0, 3).map(item => `${esc(timeText(item))} ${esc(item.title)}`).join('<br>')}${found.length > 3 ? `<br>ほか${found.length - 3}件` : ''}<br>このまま保存もできます。` : '';
      if (box.dataset.html !== html) { box.dataset.html = html; box.innerHTML = html; }
      box.hidden = !html;
    }
    // 画面に重なりを出してあれば、保存のときにもう一度は尋ねない。
    const clashShown = form => form.querySelector('#originScheduleClash')?.hidden === false;
    mount.addEventListener('change', event => {
      const form = formOf(event.target);
      if (!form) return;
      const { name } = event.target;
      if (name === 'allDay' && !event.target.checked) { const day = field(form, 'dayFrom').value || today(); syncDays(form); setDate(form, 'startAt', `${day}T09:00`); setDate(form, 'endAt', `${day}T10:00`); }
      else if (name === 'allDay') { setDate(form, 'dayFrom', field(form, 'startAt').value.slice(0, 10) || today()); setDate(form, 'dayTo', field(form, 'endAt').value.slice(0, 10) || today()); syncDays(form); }
      else if (['dayFrom', 'dayTo'].includes(name)) syncDays(form);
      queueMicrotask(() => { if (form.isConnected) paintClash(form); });
    });

    // ---- 空き時間 -----------------------------------------------------------
    function openFree() {
      if (!dialog) {
        dialog = document.createElement('dialog'); dialog.id = 'originFreeTime'; dialog.className = 'status-ask'; dialog.setAttribute('aria-labelledby', 'originFreeTimeTitle');
        mount.append(dialog);
        dialog.addEventListener('submit', event => { event.preventDefault(); search(); });
        dialog.addEventListener('click', event => {
          const slot = event.target.closest('[data-free-start]');
          if (event.target.closest('[data-free-close]')) dialog.close();
          else if (slot) { const people = picked(); dialog.close(); createAt(slot.dataset.freeStart, slot.dataset.freeEnd, people.length === 1 ? people[0] : people.includes(getSnapshot().currentUser) ? getSnapshot().currentUser : people[0]); }
        });
      }
      const { currentUser, assignees } = getSnapshot(), people = [...new Set([currentUser, ...assignees.filter(name => !['自分', '全員', '共通', 'システム', getSnapshot().roomName].includes(name))])];
      dialog.innerHTML = `<form><h2 id="originFreeTimeTitle">空き時間を探す</h2><p>選んだ人が全員空いている時間を、5つまで出します。このボードに入っている予定だけで判断します。</p>
<fieldset><legend>参加する人</legend><div class="free-people">${people.map(name => `<label><input type="checkbox" name="person" value="${esc(name)}" ${name === currentUser ? 'checked' : ''}>${esc(name)}</label>`).join('')}</div></fieldset>
<div class="free-fields"><label>長さ<select name="length">${[[30, '30分'], [60, '1時間'], [90, '1時間30分'], [120, '2時間'], [180, '3時間']].map(([value, label]) => `<option value="${value}" ${value === 60 ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
<label>この日から${dateControl('from', today())}</label><label>この日まで${dateControl('to', core.addDays(today(), 14))}</label><label>始まりの時刻<input type="time" name="open" value="09:00" required></label><label>終わりの時刻<input type="time" name="close" value="17:00" required></label></div>
<label class="free-skip"><input type="checkbox" name="holiday">土日と祝日も含める</label><div class="free-results" role="status"></div>
<div class="project-actions"><button type="submit" class="primary-button">探す</button><button type="button" class="secondary-button" data-free-close>閉じる</button></div></form>`;
      attachDates(dialog); dialog.showModal();
    }
    const picked = () => [...dialog.querySelectorAll('[name=person]:checked')].map(input => input.value);
    function search() {
      const form = dialog.querySelector('form'), out = dialog.querySelector('.free-results'), value = name => form.elements.namedItem(name).value, people = picked();
      const at = text => { const [hour, minute] = text.split(':').map(Number); return hour * 60 + minute; }, open = at(value('open')), close = at(value('close')), length = Number(value('length'));
      const from = value('from'), to = value('to'), say = text => { out.innerHTML = `<p>${text}</p>`; };
      if (!people.length) return say('参加する人を選んでください。');
      if (root.WorkBoardDateSegments.findInvalid(form) || !from || !to || from > to) return say('期間を正しく入力してください。');
      if (core.gap(from, to) > 92) return say('期間は3か月以内にしてください。');
      if (!(close - open >= length)) return say('時間帯を、長さより広くしてください。');
      const skip = form.elements.namedItem('holiday').checked ? undefined : day => Boolean(tone(day));
      const slots = core.freeSlots({ people, length, from, to, open, close, items: getSnapshot().schedules, now: Date.now(), ...(skip ? { skip } : {}) });
      if (!slots.length) return say('全員が空いている時間は見つかりませんでした。期間や時間帯を広げてください。');
      out.innerHTML = `<p>押すと、その時間で登録画面が開きます。</p>${slots.map(slot => `<button type="button" class="secondary-button" data-free-start="${slot.startAt}" data-free-end="${slot.endAt}">${dayText(slot.startAt.slice(0, 10))} ${esc(timeText(slot))}</button>`).join('')}`;
    }

    return Object.freeze({ month, grid, options, afterRender, editorMarkup, syncEditor, clashShown, timeText, dayTime, resetScroll: () => { scrollTop = null; } });
  }

  root.WorkBoardOriginCalendar = Object.freeze({ css, create });
})(globalThis);
