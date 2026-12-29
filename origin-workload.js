// 担当者ごとの仕事量。これから行う分の予定時間と件数を、担当と週の表で見比べ、担当を替える。
// 1週間に使える時間は app.js の capacity.save が meta/weekHours へ保存する。
(function installOriginWorkload(root) {
  'use strict';
  const core = root.WorkBoardProjectCore;
  if (!core || root.WorkBoardOriginWorkload) return;

  const WEEKS = 4, MAX_HOURS = core.LIMITS.weekHours, FULL_WEEK = 5;
  const cents = value => Math.round(value * 100) / 100;
  const weekday = date => new Date(`${date}T00:00:00Z`).getUTCDay();
  const mondayOf = date => core.addDays(date, -((weekday(date) + 6) % 7));

  // 残り（予定－実績）を、今日から期限までの働く日に等分する。開始日が無いタスクは、期限の週にすべて置く。
  // 予定時間が無いか、実績が予定に達したタスクは、0時間とせず「時間不明」の件数にする。
  function build(tasks, { today, offset = 0, weekHours = [], people = [], isHoliday = () => false }) {
    const works = date => ![0, 6].includes(weekday(date)) && !isHoliday(date), first = core.addDays(mondayOf(today), offset * 7);
    const weeks = Array.from({ length: WEEKS }, (_, index) => {
      const from = core.addDays(first, index * 7), dates = Array.from({ length: 7 }, (_, day) => core.addDays(from, day));
      return { key: from, from, to: dates[6], days: dates.filter(date => date >= today && works(date)).length };
    });
    const capacity = new Map(weekHours.map(item => [item.name, item.hours])), rows = new Map();
    const cell = () => ({ hours: 0, count: 0, unknown: 0, tasks: [] });
    const rowOf = name => {
      if (!rows.has(name)) rows.set(name, { name, capacity: capacity.get(name) || 0, cells: Object.fromEntries(['late', ...weeks.map(week => week.key), 'none'].map(key => [key, cell()])) });
      return rows.get(name);
    };
    people.forEach(rowOf);
    const put = (target, task, hours) => {
      if (!target) return;
      target.count += 1; target.tasks.push({ id: task.id, hours });
      if (hours === null) target.unknown += 1; else target.hours = cents(target.hours + hours);
    };
    for (const task of tasks) {
      if (task.completed) continue;
      const { cells } = rowOf(task.assignee || ''), left = (Number(task.estimate) || 0) - (Number(task.actual) || 0), hours = left > 0 ? cents(left) : null;
      if (!task.due) { put(cells.none, task, hours); continue; }
      if (task.due < today) { put(cells.late, task, hours); continue; }
      const from = task.startDate && task.startDate <= task.due ? (task.startDate > today ? task.startDate : today) : task.due, days = new Map();
      let total = 0;
      // 期間が長すぎる入力でも計算が終わるよう、1年分までを数える。
      for (let date = from, guard = 0; date <= task.due && guard < 366; date = core.addDays(date, 1), guard += 1) if (works(date)) { const key = mondayOf(date); days.set(key, (days.get(key) || 0) + 1); total += 1; }
      if (!total) { days.set(mondayOf(task.due), 1); total = 1; }
      for (const [key, count] of days) put(cells[key], task, hours === null ? null : hours * count / total);
    }
    for (const row of rows.values()) for (const week of weeks) {
      const target = row.cells[week.key];
      // 祝日と過ぎた日を除いた日数に合わせて、使える時間を減らす。
      target.capacity = row.capacity ? cents(row.capacity * week.days / FULL_WEEK) : null;
      target.over = target.capacity === null ? 0 : Math.max(0, cents(target.hours - target.capacity));
    }
    return { weeks, rows: [...rows.values()].filter(row => row.name || Object.values(row.cells).some(item => item.count)).sort((a, b) => Number(!a.name) - Number(!b.name)) };
  }

  const css = `
.load-page{display:grid;grid-template-columns:minmax(0,1fr);gap:18px;container-type:inline-size}
.load-page h2,.load-page h3,.load-page p{margin:0}
.load-switch{margin-bottom:22px}
.load-scroll{overflow-x:auto;border:1px solid var(--line);border-radius:12px}
.load-table{width:100%;min-width:860px;table-layout:fixed;border-collapse:separate;border-spacing:0;font-size:13px}
.load-table th,.load-table td{border-bottom:1px solid var(--line);text-align:left;vertical-align:top;font-weight:400}
.load-table tbody tr:last-child>*{border-bottom:0}
.load-table thead th{padding:10px 12px;color:var(--ink-soft);font-size:12px;font-weight:650;white-space:nowrap;background:var(--paper)}
.load-table thead small{display:block;color:var(--muted);font-weight:500}
.load-table tbody th{position:sticky;left:0;z-index:1;width:150px;min-width:120px;padding:12px;background:var(--paper);font-weight:650;overflow-wrap:anywhere}
.load-table thead th:first-child{position:sticky;left:0;z-index:2}
.load-table tbody th small{display:block;margin-top:2px;color:var(--muted);font-weight:500}
.load-cell{display:grid;align-content:start;gap:3px;width:100%;min-height:68px;padding:11px 12px;border:0;background:none;color:var(--ink);text-align:left;font-size:13px;line-height:1.5;font-variant-numeric:tabular-nums}
.load-cell:hover{background:var(--hover)}
.load-cell[aria-pressed=true]{background:var(--accent-bg);box-shadow:inset 0 0 0 2px var(--accent)}
.load-cell small{color:var(--muted);font-size:12px}
.load-cell .load-over{color:var(--red);font-weight:700}
.load-meter{display:block;height:5px;border-radius:3px;background:var(--line);overflow:hidden}
.load-meter i{display:block;height:100%;background:var(--accent)}
.load-cell.is-over .load-meter i{background:var(--red)}
.load-empty{display:block;padding:11px 12px;color:var(--muted)}
.load-list{list-style:none;margin:0;padding:0}
.load-list li{display:grid;grid-template-columns:minmax(0,1fr) auto minmax(130px,190px);align-items:center;gap:6px 16px;padding:7px 0;border-bottom:1px solid var(--line);font-size:13px}
.load-list button{min-height:44px;padding:0;border:0;background:none;color:var(--ink);text-align:left;overflow-wrap:anywhere}
.load-list button:hover{text-decoration:underline}
.load-list span{color:var(--muted);font-size:12px;white-space:nowrap}
.load-page select,.load-hours input{min-height:44px;width:100%;padding:8px 10px;border:1px solid var(--line);border-radius:9px;background:var(--paper);color:var(--ink);font-size:13px}
.load-hours form{display:grid;gap:14px;padding:12px 0 4px}
.load-hours div{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:12px}
.load-hours label{display:grid;gap:5px;font-size:12px;color:var(--ink-soft);overflow-wrap:anywhere}
.load-hours summary{min-height:44px;display:flex;align-items:center;color:var(--accent-dark);font-size:13px;font-weight:650;cursor:pointer}
.load-hours button{justify-self:start}
@container(max-width:560px){.load-list li{grid-template-columns:minmax(0,1fr) auto}.load-list select{grid-column:1/-1}.load-table tbody th{width:104px;min-width:104px}}`;

  function create({ mount, esc, icon, notify, getData, getSnapshot, dispatch, refresh, today, holidayName, canEdit, weekly, overview }) {
    let page = 'report', offset = 0, chosen = null, editingHours = false, saving = false;
    const drafts = new Map(), amount = value => String(cents(value)), day = date => `${Number(date.slice(5, 7))}/${Number(date.slice(8))}`;
    const nameOf = task => task.assignee === '自分' ? getSnapshot().currentUser : task.assignee || '';
    const current = () => {
      const snapshot = getSnapshot();
      return build(getData().tasks.map(task => ({ ...task, assignee: nameOf(task) })), { today: today(), offset, weekHours: snapshot.weekHours || [], people: snapshot.users || [], isHoliday: date => Boolean(holidayName(date)) });
    };
    const switcher = () => `<div class="work-segment load-switch" role="group" aria-label="レポートの種類">${[['report', '実績'], ...(weekly.available() ? [['weekly', '週報']] : []), ['load', 'これからの仕事量'], ...(overview.available() ? [['departments', '部署ごとの状況']] : [])].map(([value, label]) => `<button type="button" data-action="load-page" data-value="${value}" aria-pressed="${page === value}">${label}</button>`).join('')}</div>`;

    function cellMarkup(row, key, label, item) {
      if (!item.count) return '<span class="load-empty">—</span>';
      const known = item.count - item.unknown, words = known ? `${amount(item.hours)}${item.capacity !== null && item.capacity !== undefined ? ` / ${amount(item.capacity)}` : ''}時間` : '時間不明';
      return `<button type="button" class="load-cell${item.over ? ' is-over' : ''}" data-action="load-cell" data-id="${esc(row.name)}" data-value="${key}" aria-pressed="${chosen?.name === row.name && chosen.key === key}" aria-label="${esc(`${row.name || '担当未設定'}、${label}、${words}、${item.count}件${item.over ? `、${amount(item.over)}時間の超過` : ''}`)}"><strong>${words}</strong>${item.capacity ? `<span class="load-meter"><i style="width:${Math.min(100, item.hours / item.capacity * 100)}%"></i></span>` : ''}${item.over ? `<span class="load-over">${amount(item.over)}時間の超過</span>` : ''}<small>${item.count}件${item.unknown && known ? `（時間不明 ${item.unknown}件）` : ''}</small></button>`;
    }
    function listMarkup(data) {
      const row = chosen && data.rows.find(item => item.name === chosen.name), item = row?.cells[chosen.key];
      if (!item) return '';
      const label = columnLabel(data, chosen.key), byId = new Map(getData().tasks.map(task => [task.id, task])), people = getSnapshot().assignees;
      return `<section id="loadTasks" tabindex="-1" aria-labelledby="loadTasksTitle"><h3 id="loadTasksTitle">${esc(row.name || '担当未設定')}・${label} <small class="work-note">${item.tasks.length}件</small></h3>${item.tasks.length ? `<ul class="load-list">${item.tasks.map(({ id, hours }) => {
        const task = byId.get(id), name = nameOf(task);
        return `<li><button type="button" data-action="open" data-kind="tasks" data-id="${esc(id)}">${esc(task.title)}</button><span>${hours === null ? '時間不明' : `${amount(hours)}時間`}・${task.due ? `期限 ${day(task.due)}` : '期限なし'}</span>${canEdit() ? `<select data-load-assignee="${esc(id)}" aria-label="${esc(task.title)}の担当者"${saving ? ' disabled' : ''}>${[...new Set([...(name ? [] : ['']), name, ...people])].map(value => `<option value="${esc(value)}"${value === name ? ' selected' : ''}>${esc(value || '担当未設定')}</option>`).join('')}</select>` : `<span>${esc(name || '担当未設定')}</span>`}</li>`;
      }).join('')}</ul>` : '<p class="work-note">この欄のタスクはなくなりました。</p>'}</section>`;
    }
    const columnLabel = (data, key) => key === 'late' ? '期限超過' : key === 'none' ? '期限なし' : `${day(data.weeks.find(week => week.key === key)?.from || key)}の週`;
    function hoursMarkup() {
      const { users = [], weekHours = [] } = getSnapshot(), saved = new Map(weekHours.map(item => [item.name, item.hours]));
      if (!canEdit()) return '';
      return `<details class="load-hours" data-load-hours${editingHours ? ' open' : ''}><summary>1週間に使える時間を決める</summary><form id="loadHoursForm"><p class="work-note">会議や問い合わせ対応を除いた、タスクに使える時間を入れます。空欄の人は、超過を判定しません。</p><div>${users.map(name => `<label>${esc(name)}<input type="number" name="${esc(name)}" min="0" max="${MAX_HOURS}" step="0.25" inputmode="decimal" placeholder="時間" value="${esc(drafts.get(name) ?? saved.get(name) ?? '')}"></label>`).join('')}</div><button class="primary-button"${saving ? ' disabled' : ''}>保存</button></form></details>`;
    }
    function markup() {
      const data = current();
      if (chosen && !['late', 'none'].includes(chosen.key) && !data.weeks.some(week => week.key === chosen.key)) chosen = null;
      const columns = [['late', '期限超過', ''], ...data.weeks.map((week, index) => [week.key, `${day(week.from)}〜${day(week.to)}`, offset + index === 0 ? '今週の残り' : week.days < FULL_WEEK ? `働く日 ${week.days}日` : '']), ['none', '期限なし', '']];
      return `<div class="load-page"><div class="work-bar"><h2>担当者ごとの仕事量</h2><div class="work-period"><button type="button" data-action="load-shift" data-value="-1" aria-label="前の週"${offset ? '' : ' disabled'}>${icon('left', 18)}</button><strong aria-live="polite">${day(data.weeks[0].from)}から${WEEKS}週間</strong><button type="button" data-action="load-shift" data-value="1" aria-label="次の週">${icon('right', 18)}</button></div></div>
<p class="work-note">未完了タスクの残り時間（予定－実績）を、期限までの働く日に分けています。仕事の偏りを直すための表で、人の評価に使うものではありません。</p>
<div class="load-scroll" tabindex="0" role="region" aria-label="担当者と週ごとの仕事量"><table class="load-table"><thead><tr><th scope="col">担当者</th>${columns.map(([, label, note]) => `<th scope="col">${label}${note ? `<small>${note}</small>` : ''}</th>`).join('')}</tr></thead><tbody>${data.rows.map(row => `<tr><th scope="row">${esc(row.name || '担当未設定')}${row.capacity ? `<small>週${amount(row.capacity)}時間</small>` : ''}</th>${columns.map(([key, label]) => `<td>${cellMarkup(row, key, label, row.cells[key])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
${listMarkup(data)}${hoursMarkup()}
<p class="work-note">「時間不明」は、予定時間が無いか、実績が予定に達したタスクです。親タスクと子タスクの両方に予定時間があると、両方を数えます。</p></div>`;
    }

    function action(element) {
      const { action: name, id, value } = element.dataset;
      if (name === 'load-page') page = value;
      else if (name === 'load-shift') { offset = Math.max(0, offset + Number(value)); chosen = null; }
      else if (name === 'load-cell') {
        chosen = chosen?.name === id && chosen.key === value ? null : { name: id, key: value };
        refresh();
        [...mount.querySelectorAll('.load-cell')].find(cell => cell.dataset.id === id && cell.dataset.value === value)?.focus({ preventScroll: true });
        return void mount.querySelector('#loadTasks')?.scrollIntoView({ block: 'nearest' });
      }
      refresh();
      mount.querySelector(`[data-action="${name}"][data-value="${value}"]:not(:disabled)`)?.focus({ preventScroll: true });
    }
    async function change(element) {
      const id = element.dataset?.loadAssignee;
      if (id === undefined || saving) return;
      const { tasks, roomId, currentUser } = getSnapshot(), task = tasks.find(item => item.id === id), next = element.value;
      if (!task || !next) return;
      saving = true; element.disabled = true;
      const result = await dispatch({ type: 'task.plan', items: [{ id, revision: task.revision, patch: { assignee: next } }], ownerRoom: roomId, ownerUser: currentUser });
      saving = false;
      notify(result?.ok ? `「${task.title}」の担当を${next}に替えました。` : result?.error === 'revision-or-relation-mismatch' ? 'ほかの端末で先に変わったため、替えられませんでした。もう一度お試しください。' : '担当を替えられませんでした。通信と権限を確認してください。');
      refresh();
      mount.querySelector('#loadTasks')?.focus({ preventScroll: true });
    }
    function input(element) {
      if (!element.closest?.('#loadHoursForm')) return false;
      drafts.set(element.name, element.value); editingHours = true;
      return true;
    }
    async function submit(form) {
      const snapshot = getSnapshot(), values = [...form.querySelectorAll('input')].map(field => ({ name: field.name, hours: Number(field.value) || 0 }));
      if (saving) return;
      saving = true;
      const known = new Set(values.map(item => item.name));
      const result = await dispatch({ type: 'capacity.save', values: [...(snapshot.weekHours || []).filter(item => !known.has(item.name)), ...values], revision: snapshot.weekHoursRevision, ownerRoom: snapshot.roomId, ownerUser: snapshot.currentUser });
      saving = false;
      if (result?.ok) { drafts.clear(); editingHours = false; }
      notify(result?.ok ? '1週間に使える時間を保存しました。' : result?.error === 'revision-or-relation-mismatch' ? 'ほかの端末で先に変わりました。内容を確かめて、もう一度保存してください。' : '保存できませんでした。通信と権限を確認してください。');
      refresh();
    }
    mount.addEventListener('toggle', event => { if (event.target.dataset?.loadHours !== undefined) editingHours = event.target.open; }, true);
    // 時間の入力中は、ほかの端末の更新で欄を作り直さない。
    const isHeld = () => page === 'load' && !saving && Boolean(mount.querySelector('#loadHoursForm')?.contains(mount.activeElement));
    return Object.freeze({ switcher, isOpen: () => page === 'load', isWeekly: () => page === 'weekly' && weekly.available(), isOverview: () => page === 'departments' && overview.available(), markup, action, change, input, submit, isHeld });
  }

  root.WorkBoardOriginWorkload = Object.freeze({ css, build, create });
})(globalThis);
