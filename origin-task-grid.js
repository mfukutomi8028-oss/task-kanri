// 「取り込み・書き出し」の、表に入力してまとめて登録する部分。
// 値の読み替えは task-csv-core.js、保存は origin-work-tools.js の取り込み処理をそのまま使う。
(function installOriginTaskGrid(root) {
  'use strict';
  const csv = root.WorkBoardTaskCsv;
  if (!csv || root.WorkBoardOriginTaskGrid) return;

  const LIMIT = 200, START_ROWS = 5;
  const FIELDS = Object.freeze([['title', '件名'], ['assignee', '担当'], ['dueDate', '期限'], ['priority', '優先度'], ['category', '分類']]);
  const PICKS = Object.freeze(['assignee', 'priority', 'category']);
  const LABELS = Object.freeze(Object.fromEntries(FIELDS));
  const DAY = 86400000;

  const css = `
.work-steps>.work-segment{justify-self:start}
.task-grid{display:grid;gap:12px;min-width:0}
.task-grid-head,.task-grid-row{display:grid;grid-template-columns:28px minmax(180px,1fr) 130px 168px 92px 132px 44px;gap:6px;align-items:center}
.task-grid-head{font-size:12px;color:var(--muted)}
.task-grid-rows{display:grid;gap:6px}
.task-grid-number{font-size:12px;color:var(--muted);text-align:right;font-variant-numeric:tabular-nums}
.work-tool .task-grid-row input[type=text],.work-tool .task-grid-row select{width:100%;min-width:0;min-height:44px}
.task-grid-row [aria-invalid=true]{border-color:var(--red)!important;box-shadow:inset 0 0 0 1px var(--red)}
.task-grid-row label>span{display:none}
.task-grid-note{grid-column:2/-1;margin:0;font-size:12px;line-height:1.6;color:var(--warn)}
.task-grid-note.is-error{color:var(--red)}
.task-grid-note:empty{display:none}
.task-grid-remove{display:grid;place-items:center;width:44px;height:44px;border:0;border-radius:9px;background:transparent;color:var(--muted)}
.task-grid-remove:hover{background:var(--accent-bg);color:var(--ink)}
@container(max-width:820px){
.task-grid-head{display:none}
.task-grid-row{grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px;padding:12px 0;border-bottom:1px solid var(--line)}
.task-grid-row label>span{display:block;margin-bottom:4px;font-size:12px;color:var(--muted)}
.task-grid-number{text-align:left;font-size:13px}
.task-grid-number:after{content:'行目'}
.task-grid-remove{grid-column:2;grid-row:1;justify-self:end}
.task-grid-title,.task-grid-note{grid-column:1/-1}
}
`;

  const pad = value => String(value).padStart(2, '0');
  // 年のない「1/5」は今年とし、60日より前になるときだけ来年とみなす（年末に来年の予定を入れるため）。
  function readDue(value, now = Date.now()) {
    const text = String(value || '').normalize('NFKC').trim();
    if (!text) return { date: '', time: '', text: '' };
    const short = text.match(/^(\d{1,2})\s*[/.\-月]\s*(\d{1,2})(?![\d/.\-])\s*日?(.*)$/);
    let moment;
    if (short) {
      const year = new Date(now).getFullYear();
      const at = add => csv.parseMoment(`${year + add}/${short[1]}/${short[2]}${short[3]}`);
      moment = at(0);
      if (!moment || new Date(`${moment.date}T23:59`).getTime() < now - 60 * DAY) moment = at(1) || moment;
    } else moment = csv.parseMoment(text);
    if (!moment) return null;
    const day = new Date(`${moment.date}T00:00`);
    const time = moment.time === '00:00' ? '' : moment.time;
    return {
      date: moment.date, time,
      text: `${day.getFullYear()}/${day.getMonth() + 1}/${day.getDate()}(${'日月火水木金土'[day.getDay()]})${time ? ` ${time}` : ''}`
    };
  }

  const blankRow = () => ({ title: '', dueDate: '', assignee: '', priority: '', category: '' });
  const isBlank = row => !FIELDS.some(([field]) => row[field]);
  const cleanTitle = value => String(value || '').replace(/\s+/g, ' ').trim();

  // 表の1行を調べ、保存できる形・直す必要のある欄・確認したほうがよい点を返す。
  function readRow(row, board, now) {
    const errors = {}, title = cleanTitle(row.title), due = readDue(row.dueDate, now);
    if (!title) errors.title = '件名がありません。';
    else if (title.length > csv.LIMITS.title) errors.title = `件名は${csv.LIMITS.title}文字以内にしてください（いま${title.length}文字）。`;
    if (!due) errors.dueDate = '期限を読み取れません。「1/5」や「2027/1/5」のように入れてください。';
    const task = { title, dueDate: due?.date || '', dueTime: due?.time || '' };
    for (const field of PICKS) {
      task[field] = csv.matchValue(field, row[field], board) || (row[field] ? '' : csv.fallbackFor(field, board));
      if (!task[field]) errors[field] = row[field] ? `「${row[field]}」は${LABELS[field]}の選択肢にありません。` : `${LABELS[field]}を選んでください。`;
    }
    return { task, errors };
  }

  function check(rows, { board, existing, now = Date.now() }) {
    const known = new Set(existing.map(task => csv.duplicateKey(task.title, task.dueDate)));
    const seen = new Set();
    return rows.map(row => {
      if (isBlank(row)) return null;
      const result = readRow(row, board, now), key = csv.duplicateKey(result.task.title, result.task.dueDate);
      if (result.task.title) result.warning = known.has(key) ? '同じ件名と期限のタスクがすでにあります。このまま登録もできます。'
        : seen.has(key) ? '同じ件名と期限の行が上にあります。このまま登録もできます。' : '';
      seen.add(key);
      return result;
    });
  }

  // 貼り付けた文字を行に分ける。見出しの行があれば列の並びをそれに合わせる。
  function rowsFromText(text, startField = 'title') {
    const cells = csv.parse(text, '\t');
    if (!cells.length) return [];
    const mapping = csv.guessMapping(cells[0]), order = FIELDS.map(([field]) => field);
    const headed = mapping.title >= 0;
    const offset = order.indexOf(startField);
    return cells.slice(headed ? 1 : 0).map(line => {
      const row = {};
      if (headed) {
        for (const field of order) if (mapping[field] >= 0) row[field] = line[mapping[field]] || '';
        if (mapping.dueTime >= 0 && row.dueDate) row.dueDate += ` ${line[mapping.dueTime] || ''}`;
      } else line.forEach((value, index) => { const field = order[offset + index]; if (field) row[field] = value; });
      for (const field of Object.keys(row)) row[field] = cleanTitle(row[field]);
      return row;
    });
  }

  function create({ mount, esc, icon, notify, refresh, getSnapshot }) {
    let rows = Array.from({ length: START_ROWS }, blankRow);
    let asked = false;

    const board = () => {
      const snapshot = getSnapshot();
      return { statuses: snapshot.commonStatuses, categories: snapshot.categories, assignees: snapshot.assignees, currentUser: snapshot.currentUser };
    };
    const inspect = () => check(rows, { board: board(), existing: getSnapshot().tasks });
    const optionsFor = (field, info) => field === 'priority' ? csv.PRIORITIES : field === 'assignee' ? info.assignees : info.categories;

    function pick(field, row, index, info) {
      const matched = csv.matchValue(field, row[field], info);
      const unknown = row[field] && !matched ? `<option value="${esc(row[field])}" selected>${esc(row[field])}（選択肢なし）</option>` : '';
      const fallback = csv.fallbackFor(field, info);
      return `<select id="grid-${index}-${field}" data-grid-cell="${field}" aria-label="${index + 1}行目の${LABELS[field]}" aria-describedby="grid-${index}-note">${unknown}<option value="">${esc(fallback)}</option>${optionsFor(field, info)
        .filter(value => value !== fallback).map(value => `<option value="${esc(value)}"${value === matched ? ' selected' : ''}>${esc(value)}</option>`).join('')}</select>`;
    }
    const text = (field, row, index, hint) => `<input type="text" id="grid-${index}-${field}" data-grid-cell="${field}" value="${esc(row[field])}" autocomplete="off" placeholder="${hint}" aria-label="${index + 1}行目の${LABELS[field]}" aria-describedby="grid-${index}-note">`;
    const cell = (field, control) => `<label class="task-grid-${field}"><span>${LABELS[field]}</span>${control}</label>`;
    function rowMarkup(row, index, info) {
      return `<div class="task-grid-row" role="group" aria-label="${index + 1}行目" data-grid-row="${index}"><span class="task-grid-number">${index + 1}</span>
${cell('title', text('title', row, index, index ? '' : '例：機器の点検'))}${cell('assignee', pick('assignee', row, index, info))}${cell('dueDate', text('dueDate', row, index, index ? '' : '例：1/5'))}${cell('priority', pick('priority', row, index, info))}${cell('category', pick('category', row, index, info))}
<button type="button" class="task-grid-remove" data-action="work-tool" data-id="grid-remove" data-value="${index}" aria-label="${index + 1}行目を消す">${icon('close', 16)}</button><p class="task-grid-note" id="grid-${index}-note"></p></div>`;
    }
    function markup() {
      const info = board();
      return `<div class="task-grid"><p class="work-note">Excelの表をコピーして、件名の欄に貼り付けられます。列は「${FIELDS.map(([, label]) => label).join('・')}」の順です。見出しの行も一緒にコピーすると、列の順番が違っても合わせます。</p>
<div class="task-grid-head" aria-hidden="true"><span></span>${FIELDS.map(([, label]) => `<span>${label}</span>`).join('')}<span></span></div>
<div class="task-grid-rows">${rows.map((row, index) => rowMarkup(row, index, info)).join('')}</div>
<p class="work-message is-error" id="gridSummary" role="alert" hidden></p>
<div class="work-actions"><button type="button" class="primary-button" data-action="work-tool" data-id="import" id="gridSubmit">登録</button>
<button type="button" class="secondary-button" data-action="work-tool" data-id="grid-add">行を追加</button>
<button type="button" class="secondary-button" data-action="work-tool" data-id="grid-clear">すべて消す</button></div>
<p class="work-note">状態は「${esc(csv.fallbackFor('status', info))}」で登録します。一度に登録できるのは${LIMIT}件までです。</p></div>`;
    }

    // 打っている欄は作り直さず、案内と件数だけを新しくする。
    function paint() {
      const body = mount.querySelector('.task-grid-rows');
      if (!body) return;
      const results = inspect();
      results.forEach((result, index) => {
        const element = body.children[index], note = element?.querySelector('.task-grid-note');
        if (!note) return;
        const active = element.contains(mount.activeElement);
        for (const [field] of FIELDS) {
          const control = element.querySelector(`[data-grid-cell="${field}"]`);
          // 入力の途中では、まだ触れていない件名や打ちかけの期限を誤りにしない。
          const wrong = Boolean(result?.errors[field]) && (asked || !active);
          control.toggleAttribute('data-wrong', wrong);
          if (wrong) control.setAttribute('aria-invalid', 'true'); else control.removeAttribute('aria-invalid');
        }
        const messages = result ? FIELDS.filter(([field]) => element.querySelector(`[data-grid-cell="${field}"][data-wrong]`)).map(([field]) => result.errors[field]) : [];
        const content = messages.join(' ') || result?.warning || '';
        if (note.textContent !== content) note.textContent = content;
        note.classList.toggle('is-error', messages.length > 0);
      });
      const count = results.filter(Boolean).length, submit = mount.querySelector('#gridSubmit');
      submit.textContent = count ? `${count}件を登録` : '登録';
      submit.disabled = !count;
      const summary = mount.querySelector('#gridSummary'), wrong = results.filter(result => result && Object.keys(result.errors).length).length;
      summary.hidden = !(asked && wrong);
      summary.textContent = summary.hidden ? '' : `直す必要のある行が${wrong}件あります。直すと登録できます。まだ何も登録していません。`;
    }

    function addRow() {
      if (rows.length >= LIMIT) { notify(`一度に登録できるのは${LIMIT}件までです。`); return false; }
      rows.push(blankRow());
      mount.querySelector('.task-grid-rows')?.insertAdjacentHTML('beforeend', rowMarkup(rows.at(-1), rows.length - 1, board()));
      return true;
    }
    const focusCell = (index, field) => mount.querySelector(`#grid-${index}-${field}`)?.focus();
    const place = target => {
      const field = target?.dataset?.gridCell;
      return field ? { field, index: Number(target.closest('[data-grid-row]').dataset.gridRow) } : null;
    };

    // 直す所があれば最初の欄へ移って null を返す。
    function collect() {
      asked = true;
      const results = inspect(), at = results.findIndex(result => result && Object.keys(result.errors).length);
      paint();
      if (at >= 0) { focusCell(at, FIELDS.find(([field]) => results[at].errors[field])[0]); return null; }
      const now = Date.now(), status = csv.fallbackFor('status', board());
      return results.filter(Boolean).map(({ task }) => ({ ...task, status, description: '', requester: '', tags: [], checklist: [], createdAt: now, completedAt: 0 }));
    }
    function clear() { rows = Array.from({ length: START_ROWS }, blankRow); asked = false; }
    function action(id, value) {
      if (id === 'grid-add') { if (addRow()) { paint(); focusCell(rows.length - 1, 'title'); } return; }
      if (id === 'grid-clear') {
        if (rows.some(row => !isBlank(row)) && !root.confirm('入力した内容をすべて消しますか？')) return;
        clear(); refresh(); focusCell(0, 'title'); return;
      }
      rows.splice(Number(value), 1);
      while (rows.length < START_ROWS) rows.push(blankRow());
      refresh(); focusCell(Math.min(Number(value), rows.length - 1), 'title');
    }

    mount.addEventListener('input', event => {
      const at = place(event.target);
      if (!at) return;
      rows[at.index][at.field] = event.target.value;
      if (at.index === rows.length - 1 && event.target.value && rows.length < LIMIT) addRow();
      paint();
    });
    mount.addEventListener('change', event => {
      const at = place(event.target);
      if (!at || at.field !== 'dueDate') return;
      const due = readDue(event.target.value);
      if (due) rows[at.index].dueDate = event.target.value = due.text;
      paint();
    });
    mount.addEventListener('focusout', event => { if (place(event.target)) root.setTimeout(paint, 0); });
    mount.addEventListener('keydown', event => {
      const at = place(event.target);
      if (!at || event.isComposing || event.target.tagName !== 'INPUT' || !['Enter', 'ArrowDown', 'ArrowUp'].includes(event.key)) return;
      event.preventDefault();
      const next = at.index + (event.key === 'ArrowUp' ? -1 : 1);
      if (next === rows.length && (event.key !== 'Enter' || !addRow())) return;
      focusCell(next, at.field);
    });
    mount.addEventListener('paste', event => {
      const at = place(event.target), text = event.clipboardData?.getData('text/plain') || '';
      if (!at || !/[\t\r\n]/.test(text.replace(/[\r\n]+$/, ''))) return;
      event.preventDefault();
      let pasted;
      try { pasted = rowsFromText(text, at.field); }
      catch { notify('貼り付けた表を読み取れませんでした。Excelでもう一度コピーしてください。'); return; }
      const room = LIMIT - at.index, used = pasted.slice(0, room);
      used.forEach((row, index) => {
        const target = rows[at.index + index] ||= blankRow();
        Object.assign(target, row);
        const due = readDue(target.dueDate);
        if (due) target.dueDate = due.text;
      });
      if (rows.length < LIMIT && !isBlank(rows.at(-1))) rows.push(blankRow());
      refresh();
      focusCell(at.index, at.field);
      notify(pasted.length > room ? `${LIMIT}行を超えた${pasted.length - room}行は貼り付けていません。先に登録してから続けてください。` : `${used.length}行を貼り付けました。`);
    });

    return Object.freeze({ markup, paint, collect, clear, action, isEditing: () => Boolean(place(mount.activeElement)) });
  }

  root.WorkBoardOriginTaskGrid = Object.freeze({ css, LIMIT, readDue, rowsFromText, check, create });
})(globalThis);
