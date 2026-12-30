// Origin「その他」の業務レポートと、データの取り込み・書き出しの画面。
// 計算は work-report-core.js と task-csv-core.js、保存は app.js の task.import が受け持つ。
(function installOriginWorkTools(root) {
  'use strict';
  const report = root.WorkBoardReportCore, workLogs = root.WorkBoardTaskWorkLogs, csv = root.WorkBoardTaskCsv, links = root.WorkBoardImportLinks, core = root.WorkBoardProjectCore;
  if (!report || !csv || root.WorkBoardOriginWorkTools) return;

  const CHUNK = 100, LIST_LIMIT = 10, PREVIEW_ROWS = 5;
  const DIMENSIONS = Object.freeze({ byCategory: '分類', byAssignee: '担当者', byRequester: '依頼元' });
  const VALUE_FIELDS = Object.freeze({ status: '状態', assignee: '担当者', category: '分類', priority: '優先度' });
  const MAPS_KEY = 'work-board-import-maps:', NEW = 'new';
  const ERRORS = Object.freeze({
    'permission-denied': '編集する権限がないため、取り込めませんでした。',
    'network-or-read-failure': '通信を確認できないため、中断しました。',
    'write-not-available': '共同データに接続していないため、中断しました。',
    'owner-mismatch': 'ボードまたは利用者が変わったため、中断しました。',
    'invalid-input': '保存できない値があったため、中断しました。状態や担当者の設定が途中で変わった可能性があります。',
    'revision-or-relation-mismatch': '他の端末の更新と重なったため、中断しました。'
  });

  const css = `
.work-tool{display:grid;grid-template-columns:minmax(0,1fr);gap:28px;container-type:inline-size}
.work-tool h2,.work-tool h3,.work-tool p,.work-tool dl,.work-tool dd,.work-tool ol{margin:0}
.work-tool h3{font-size:15px}
.work-tool select,.work-tool input[type=text]{min-height:44px;max-width:100%;padding:8px 10px;border:1px solid var(--line);border-radius:9px;background:var(--paper);font-size:13px}
.work-bar{display:flex;flex-wrap:wrap;align-items:center;gap:10px 14px}
.work-bar>.work-actions{margin-left:auto}
.work-actions{display:flex;flex-wrap:wrap;gap:8px}
.work-tool .primary-button,.work-tool .secondary-button{min-height:44px}
.work-segment{display:inline-flex;border:1px solid var(--line);border-radius:10px;overflow:hidden}
.work-segment button{min-height:44px;padding:8px 15px;border:0;background:var(--paper);color:var(--ink-soft);font-size:13px}
.work-segment button+button{border-left:1px solid var(--line)}
.work-segment button[aria-pressed=true]{background:var(--accent-bg);color:var(--accent-dark);font-weight:760}
.work-segment button:focus-visible{outline-offset:-3px}
.work-period{display:flex;align-items:center;gap:2px}
.work-period strong{min-width:132px;text-align:center;font-size:15px;font-variant-numeric:tabular-nums}
.work-period button{display:grid;place-items:center;width:44px;height:44px;border:0;border-radius:9px;background:transparent;color:var(--ink-soft)}
.work-period button:hover:not(:disabled){background:var(--hover)}
.work-figures{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));border-block:1px solid var(--line)}
.work-figures>div{padding:16px 18px;min-width:0}
.work-figures>div+div{border-left:1px solid var(--line)}
.work-figures dt{font-size:12px;color:var(--muted)}
.work-figures dd{margin-top:5px;font-size:27px;line-height:1.2;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.work-figures dd small{font-size:13px}
.work-figures .work-compare{margin-top:5px;font-size:12px;color:var(--muted)}
.work-chart{--created:#c0702f;--completed:#535fd0}
:host([data-theme="dark"]) .work-chart{--created:#c9803f;--completed:#7f89ee}
.work-chart-head{display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px 18px;margin-bottom:14px}
.work-legend{display:flex;gap:16px;font-size:12px;color:var(--ink-soft)}
.work-legend span{display:flex;align-items:center;gap:6px}
.work-legend i{width:10px;height:10px;border-radius:3px}
.work-plot{display:grid;grid-template-columns:auto minmax(0,1fr);gap:0 8px}
.work-scale{display:flex;flex-direction:column;justify-content:space-between;height:150px;font-size:11px;line-height:1;color:var(--muted);text-align:right;font-variant-numeric:tabular-nums}
.work-columns{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);height:150px;border-bottom:1px solid var(--muted);background:linear-gradient(var(--line),var(--line)) top/100% 1px no-repeat,linear-gradient(var(--line),var(--line)) center/100% 1px no-repeat}
.work-column{position:relative;display:flex;align-items:flex-end;justify-content:center;gap:2px;min-width:0}
.work-column:hover{background:color-mix(in srgb,var(--ink) 5%,transparent)}
.work-column i{width:min(18px,36%);border-radius:4px 4px 0 0}
.work-tip{display:none;position:absolute;bottom:calc(100% + 4px);left:50%;transform:translateX(-50%);z-index:5;padding:8px 11px;border:1px solid var(--line);border-radius:9px;background:var(--paper);box-shadow:0 8px 22px rgba(20,31,60,.16);font-size:12px;line-height:1.6;white-space:nowrap;pointer-events:none}
.work-column:hover .work-tip{display:block}
.work-column:first-child .work-tip{left:0;transform:none}
.work-column:last-child .work-tip{left:auto;right:0;transform:none}
.work-axis{grid-column:2;display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);margin-top:6px;font-size:11px;color:var(--muted);text-align:center;font-variant-numeric:tabular-nums}
.work-axis span{white-space:nowrap}
.work-tool details>summary{display:inline-flex;align-items:center;gap:8px;min-height:44px;cursor:pointer;font-size:13px;color:var(--accent-dark);list-style:none}
.work-tool details>summary::-webkit-details-marker{display:none}
.work-tool details>summary:before{content:'';width:7px;height:7px;border-right:2px solid currentColor;border-bottom:2px solid currentColor;transform:rotate(-45deg)}
.work-tool details[open]>summary:before{transform:rotate(45deg)}
.work-tool details>summary:focus-visible{outline:3px solid var(--origin-focus-ring);outline-offset:2px;border-radius:6px}
.work-scroll{overflow-x:auto}
.work-table{width:100%;border-collapse:collapse;font-size:13px}
.work-table th,.work-table td{padding:10px 12px 10px 0;border-bottom:1px solid var(--line);text-align:left;font-weight:400;overflow-wrap:anywhere}
.work-table thead th{color:var(--muted);font-size:12px;white-space:nowrap}
.work-table .number,.work-table .fixed{white-space:nowrap}
.work-table .number:last-child{padding-right:0}
.work-table .number{text-align:right;font-variant-numeric:tabular-nums}
.work-table .number.late{color:var(--red);font-weight:700}
.work-lists{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:26px 34px}
:is(.work-lists,.work-hours) ol{padding:0;list-style:none}
:is(.work-lists,.work-hours) li{border-bottom:1px solid var(--line)}
:is(.work-lists,.work-hours) li button{display:grid;gap:3px;width:100%;min-height:52px;padding:10px 0;border:0;background:transparent;color:var(--ink);text-align:left;font-size:13px;overflow-wrap:anywhere}
:is(.work-lists,.work-hours) li button:hover strong{text-decoration:underline;text-underline-offset:3px}
:is(.work-lists,.work-hours) li strong{font-weight:640}
:is(.work-lists,.work-hours) li small,.work-note{font-size:12px;line-height:1.7;color:var(--muted)}
.work-lists h3{margin-bottom:6px}
.work-steps{display:grid;grid-template-columns:minmax(0,1fr);gap:14px}
.work-steps+.work-steps{margin-top:14px;padding-top:26px;border-top:1px solid var(--line)}
.work-file{display:inline-flex;align-items:center;gap:10px;position:relative}
.work-file input{position:absolute;inset:0;opacity:0;cursor:pointer;width:100%}
.work-file:focus-within .primary-button,.work-file:focus-within .secondary-button{outline:3px solid var(--origin-focus-ring);outline-offset:3px}
.work-file span{display:inline-flex;align-items:center}
.work-message{padding:12px 14px;border-radius:10px;font-size:13px;line-height:1.7;background:var(--accent-bg);color:var(--ink)}
.work-message.is-error{background:var(--red-bg);color:var(--red)}
.work-message.is-warn{background:var(--warn-bg);color:var(--warn)}
.work-mapping{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:12px 16px;padding:8px 0 4px}
.work-mapping label,.work-values label{display:grid;gap:5px;min-width:0;font-size:12px;color:var(--ink-soft)}
.work-mapping select{width:100%}
.work-target{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;font-size:13px;color:var(--ink-soft)}
.work-target input{flex:1 1 220px;min-height:44px;padding:8px 11px;border:1px solid var(--line);border-radius:9px;background:var(--paper);color:var(--ink);font:inherit}
.work-spare{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:0 16px;padding:4px 0}
.work-spare small{color:var(--muted)}
.work-batches{display:grid;margin:0;padding:0;list-style:none}
.work-batches li{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 14px;padding:10px 0;border-bottom:1px solid var(--line);font-size:13px}
.work-values{display:grid;gap:8px;max-width:680px;padding:8px 0 4px}
.work-value{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);align-items:center;gap:12px;font-size:13px}
.work-value span{overflow-wrap:anywhere}
.work-value em{margin-left:6px;font-style:normal;font-size:12px;color:var(--warn)}
.work-value select{width:100%}
.work-hours{display:grid;grid-template-columns:minmax(0,1.6fr) minmax(0,1fr);gap:18px 28px;align-items:start}
.work-tool h4{margin:0 0 6px;font-size:13px}
.work-table .is-total>*{border-top:2px solid var(--line);font-weight:700}
.work-check{display:flex;align-items:center;gap:9px;min-height:44px;font-size:13px}
.work-check input{width:19px;height:19px;accent-color:var(--accent)}
.work-tool progress{width:100%;height:10px;accent-color:var(--accent)}
.work-exports>div{display:flex;align-items:center;justify-content:space-between;gap:14px;padding:10px 0;border-bottom:1px solid var(--line);font-size:13px}
@container(max-width:720px){.work-figures{grid-template-columns:repeat(2,minmax(0,1fr))}.work-figures>div{padding:14px 12px}.work-figures>div:nth-child(3){border-left:0}.work-figures>div:nth-child(n+3){border-top:1px solid var(--line)}.work-figures dd{font-size:23px}.work-lists,.work-hours{grid-template-columns:minmax(0,1fr)}.work-bar>.work-actions{margin-left:0}}
@container(max-width:460px){.work-axis span:nth-child(even):not(:only-child){visibility:hidden}.work-period{width:100%;justify-content:space-between}.work-actions,.work-actions>*{flex:1 1 auto}.work-actions .primary-button,.work-actions .secondary-button{justify-content:center}.work-file span{width:100%}}
`;

  function create({ mount, esc, icon, notify, refresh, dispatch, getSnapshot, getMemos, newId }) {
    const view = { unit: 'month', offset: 0, assignee: '', dimension: 'byCategory', allRows: false, allCompleted: false, allOverdue: false, allHours: false };
    const panels = {};
    let source = null, job = null, message = null, byGrid = false, refreshing = false;
    const redraw = refresh;
    refresh = () => { refreshing = true; try { redraw(); } finally { refreshing = false; } };
    const grid = root.WorkBoardOriginTaskGrid.create({ mount, esc, icon, notify, getSnapshot, refresh: () => refresh() });

    const button = (command, label, { value = '', kind = 'secondary-button', disabled = false, glyph = '' } = {}) =>
      `<button type="button" class="${kind}" data-action="work-tool" data-id="${command}" data-value="${esc(value)}"${disabled ? ' disabled' : ''}>${glyph ? icon(glyph, 16) : ''}${esc(label)}</button>`;
    const segment = (command, label, options, current) => `<div class="work-segment" role="group" aria-label="${label}">${Object.entries(options)
      .map(([value, text]) => `<button type="button" data-action="work-tool" data-id="${command}" data-value="${value}" aria-pressed="${value === current}">${text}</button>`).join('')}</div>`;
    const panel = (id, title, body, open = false) =>
      `<details data-work-panel="${id}"${(panels[id] ?? open) ? ' open' : ''}><summary>${title}</summary>${body}</details>`;
    const notice = (text, tone = '') => `<p class="work-message ${tone}" role="${tone === 'is-error' ? 'alert' : 'status'}">${esc(text)}</p>`;

    mount.addEventListener('toggle', event => {
      const id = event.target.dataset?.workPanel;
      if (id) panels[id] = event.target.open;
    }, true);

    // ---- 業務レポート ----
    // 受付の返事の速さは人ごとに分けない。担当者で絞っている間は出さない。
    const intakeItems = () => { const intake = getSnapshot().intake; return !view.assignee && intake?.state === 'ready' && root.WorkBoardOffice?.uses('intake') && intake.items.length ? intake.items : null; };
    const currentReport = () => report.build(getSnapshot().tasks, { ...view, now: Date.now(), items: intakeItems(), itemLimit: 300 });

    function comparison(previous, format, name) {
      if (previous === null) return '比較できる実績なし';
      return `${name} ${format(previous)}`;
    }

    function chart(data) {
      const peak = Math.max(...data.buckets.flatMap(bucket => [bucket.created, bucket.completed]));
      const top = Math.max(2, Math.ceil(peak / 2) * 2);
      const height = count => `height:${count / top * 100}%`;
      return `<section class="work-chart" aria-labelledby="workChartTitle"><div class="work-chart-head"><h3 id="workChartTitle">新規と完了の推移</h3>
<div class="work-legend"><span><i style="background:var(--created)"></i>新規</span><span><i style="background:var(--completed)"></i>完了</span></div></div>
<div class="work-plot" aria-hidden="true"><div class="work-scale"><span>${top}</span><span>${top / 2}</span><span>0</span></div>
<div class="work-columns">${data.buckets.map(bucket => `<div class="work-column"><i style="background:var(--created);${height(bucket.created)}"></i><i style="background:var(--completed);${height(bucket.completed)}"></i><div class="work-tip"><strong>${bucket.title}</strong><br>新規 ${bucket.created}件<br>完了 ${bucket.completed}件</div></div>`).join('')}</div>
<div class="work-axis">${data.buckets.map(bucket => `<span>${bucket.label}</span>`).join('')}</div></div>
${panel('chart', '数値を表で見る', `<div class="work-scroll"><table class="work-table"><thead><tr><th scope="col">期間</th><th scope="col" class="number">新規</th><th scope="col" class="number">完了</th></tr></thead><tbody>${data.buckets.map(bucket => `<tr><th scope="row">${bucket.title}</th><td class="number">${bucket.created}</td><td class="number">${bucket.completed}</td></tr>`).join('')}</tbody></table></div>`)}</section>`;
    }

    function breakdownTable(data) {
      const all = data[view.dimension], rows = view.allRows ? all : all.slice(0, LIST_LIMIT);
      return `<section aria-labelledby="workBreakdownTitle"><div class="work-chart-head"><h3 id="workBreakdownTitle">内訳</h3>${segment('dimension', '内訳の分け方', DIMENSIONS, view.dimension)}</div>
${rows.length ? `<div class="work-scroll"><table class="work-table"><thead><tr><th scope="col">${DIMENSIONS[view.dimension]}</th><th scope="col" class="number">新規</th><th scope="col" class="number">完了</th><th scope="col" class="number">現在の未完了</th><th scope="col" class="number">うち期限超過</th></tr></thead><tbody>${rows.map(row => `<tr><th scope="row">${esc(row.name)}</th><td class="number">${row.created}</td><td class="number">${row.completed}</td><td class="number">${row.open}</td><td class="number${row.overdue ? ' late' : ''}">${row.overdue}</td></tr>`).join('')}</tbody></table></div>` : '<p class="work-note">この期間に該当するタスクはありません。</p>'}
${all.length > LIST_LIMIT ? button('more', view.allRows ? '一部だけ表示' : `残り${all.length - LIST_LIMIT}件を表示`, { value: 'allRows' }) : ''}</section>`;
    }

    function taskList(title, tasks, flag, detail, emptyText) {
      const rows = view[flag] ? tasks : tasks.slice(0, LIST_LIMIT);
      return `<section><h3>${title} <small class="work-note">${tasks.length}件</small></h3>${rows.length
        ? `<ol>${rows.map(task => `<li><button type="button" data-action="open" data-kind="tasks" data-id="${esc(task.id)}"><strong>${esc(task.title)}</strong><small>${esc(detail(task))}</small></button></li>`).join('')}</ol>`
        : `<p class="work-note">${emptyText}</p>`}${tasks.length > LIST_LIMIT ? button('more', view[flag] ? '一部だけ表示' : `残り${tasks.length - LIST_LIMIT}件を表示`, { value: flag }) : ''}</section>`;
    }
    const day = value => { const d = new Date(value); return `${d.getMonth() + 1}/${d.getDate()}`; };

    function reportMarkup() {
      const snapshot = getSnapshot(), data = currentReport(), { period, previous, comparedName, intake } = data;
      const people = [...new Set([...snapshot.assignees, ...snapshot.tasks.map(task => task.assignee)])].filter(Boolean);
      const count = value => `${value}件`;
      const figure = (label, value, note) => `<div><dt>${label}</dt><dd>${value}</dd><dd class="work-compare">${note}</dd></div>`;
      return `<div class="work-tool"><h2>業務レポート</h2>
<div class="work-bar">${segment('unit', '集計する期間', report.UNITS, view.unit)}
<div class="work-period"><button type="button" data-action="work-tool" data-id="shift" data-value="-1" aria-label="前の期間">${icon('left', 18)}</button><strong aria-live="polite">${period.label}</strong><button type="button" data-action="work-tool" data-id="shift" data-value="1" aria-label="次の期間"${period.current ? ' disabled' : ''}>${icon('right', 18)}</button></div>
<select id="workReportAssignee" data-work-change="assignee" aria-label="担当者"><option value="">担当者：全員</option>${people.map(name => `<option value="${esc(name)}"${name === view.assignee ? ' selected' : ''}>${esc(name)}</option>`).join('')}</select>
<div class="work-actions">${button('copy', '報告文をコピー', { kind: 'primary-button' })}${button('print', '印刷・PDF')}${button('report-csv', '明細をCSVで保存')}</div></div>
<dl class="work-figures">
${figure('完了', `${data.completed.length}<small>件</small>`, `${comparison(previous.completed.length, count, comparedName)}${data.byReason.length ? `<br>うち ${esc(report.reasonText(data))}` : ''}`)}
${figure('新規', `${data.created.length}<small>件</small>`, comparison(previous.created.length, count, comparedName))}
${figure('期限内完了率', report.percent(data.onTimeRate), data.withDeadline ? `${data.onTime}/${data.withDeadline}件・${comparison(previous.onTimeRate, report.percent, comparedName)}` : '期限のある完了なし')}
${figure('完了までの日数（中央値）', report.dayText(data.medianDays), data.medianDays === null ? '計算できる完了なし' : comparison(previous.medianDays, report.dayText, comparedName))}
</dl>${intake?.received || intake?.previous.received ? `
<dl class="work-figures">${figure('受付に届いた依頼', `${intake.received}<small>件</small>`, `${comparison(intake.previous.received, count, comparedName)}${intake.waiting ? `<br>まだ返事をしていない ${count(intake.waiting)}` : ''}`)}${figure('受付の返事までの時間（中央値）', report.hourText(intake.hours), intake.hours === null ? 'まだ返事をしていません' : comparison(intake.previous.hours, report.hourText, comparedName))}</dl>` : ''}
${chart(data)}${breakdownTable(data)}${hoursMarkup(period)}
<div class="work-lists">${taskList('現在の期限超過', data.overdue, 'allOverdue', task => `期限 ${day(`${task.dueDate}T00:00`)}・${task.assignee || '担当未設定'}・${task.status}`, '期限を過ぎた未完了タスクはありません。')}
${taskList('この期間に完了', data.completed, 'allCompleted', task => `${day(task.completedAt)} 完了・${task.assignee || '担当未設定'}・${task.category}`, 'この期間に完了したタスクはありません。')}</div>
<p class="work-note">予約・アーカイブを含む登録済みタスクを集計しています。削除したタスクは含みません。${data.undatedCompleted ? `完了日の記録がない${data.undatedCompleted}件は、期間の実績に含めていません。` : ''}</p></div>`;
    }

    // ---- 作業時間 ----
    // 記録は、表示する期間の分だけを読む。記録が増減したら読み直す。
    let hours = { key: '', logs: null, failed: false }, hoursChanged = 0;
    workLogs.subscribe(() => { hoursChanged += 1; });
    const dateKey = value => { const d = new Date(value), pad = part => String(part).padStart(2, '0'); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
    function loadHours(period) {
      const key = `${period.from}:${period.to}:${hoursChanged}`;
      if (hours.key === key) return;
      const current = hours = { key, logs: hours.key.startsWith(`${period.from}:${period.to}:`) ? hours.logs : null, failed: false };
      workLogs.between(dateKey(period.from), dateKey(period.to - 1)).then(logs => { current.logs = logs; }, error => { current.failed = true; console.warn('作業時間を読み込めませんでした', error); })
        .finally(() => { if (hours === current) refresh(); });
    }
    const hoursLogs = () => (hours.logs || []).filter(log => !view.assignee || log.by === view.assignee);
    const hoursOf = period => workLogs.summarize(hoursLogs(), { step: period.unit === 'quarter' ? 'week' : 'day' });
    const rowDay = (key, period) => period.unit === 'quarter' ? `${day(`${key}T00:00`)}の週` : `${day(`${key}T00:00`)}（${'日月火水木金土'[new Date(`${key}T00:00`).getDay()]}）`;
    const taskOf = id => getSnapshot().tasks.find(task => task.id === id);
    function hoursTable(data, period) {
      return { headers: ['日', ...(data.people.length > 1 ? data.people.map(([name]) => name) : []), data.people.length > 1 ? '合計' : data.people[0]?.[0] || '合計'],
        rows: [...data.rows.map(row => [rowDay(row.key, period), ...(data.people.length > 1 ? data.people.map(([name]) => row.by.has(name) ? workLogs.text(row.by.get(name)) : '') : []), workLogs.text(row.total)]),
          ['合計', ...(data.people.length > 1 ? data.people.map(([, minutes]) => workLogs.text(minutes)) : []), workLogs.text(data.total)]] };
    }
    function hoursMarkup(period) {
      loadHours(period);
      const data = hoursOf(period), wrap = body => `<section aria-labelledby="workHoursTitle"><div class="work-chart-head"><h3 id="workHoursTitle">作業時間${hours.logs ? ` <small class="work-note">合計 ${workLogs.text(data.total)}</small>` : ''}</h3>${data.total ? button('hours-csv', '作業時間をCSVで保存') : ''}</div>${body}</section>`;
      if (hours.failed) return wrap(notice('作業時間を読み込めませんでした。通信を確認して、期間を選び直してください。', 'is-error'));
      if (!hours.logs) return wrap('<p class="work-note" role="status">作業時間を読み込んでいます…</p>');
      if (!data.total) return wrap('<p class="work-note">この期間の記録はありません。タスクの詳細にある「作業時間」から、日ごとに記録できます。</p>');
      const table = hoursTable(data, period), tasks = view.allHours ? data.tasks : data.tasks.slice(0, LIST_LIMIT), last = table.rows.length - 1;
      return wrap(`<div class="work-hours"><div class="work-scroll" tabindex="0" role="region" aria-label="日ごと・人ごとの作業時間"><table class="work-table"><thead><tr>${table.headers.map((name, index) => `<th scope="col"${index ? ' class="number"' : ''}>${esc(name)}</th>`).join('')}</tr></thead><tbody>${table.rows.map((row, line) => `<tr${line === last ? ' class="is-total"' : ''}>${row.map((cell, index) => index ? `<td class="number">${cell}</td>` : `<th scope="row">${cell}</th>`).join('')}</tr>`).join('')}</tbody></table></div>
<div><h4>時間の多いタスク</h4><ol>${tasks.map(([id, minutes]) => { const task = taskOf(id); return `<li>${task ? `<button type="button" data-action="open" data-kind="tasks" data-id="${esc(id)}"><strong>${esc(task.title)}</strong><small>${workLogs.text(minutes)}</small></button>` : `<p class="work-note">削除したタスク ${workLogs.text(minutes)}</p>`}</li>`; }).join('')}</ol>${data.tasks.length > LIST_LIMIT ? button('more', view.allHours ? '一部だけ表示' : `残り${data.tasks.length - LIST_LIMIT}件を表示`, { value: 'allHours' }) : ''}</div></div>
<p class="work-note">日ごとに記録した時間だけを集計しています。編集画面で入力した「記録とは別の実績時間」は、日付が無いため含みません。</p>`);
    }
    function hoursText(period) {
      const data = hoursOf(period);
      return data.total ? `\n\n■ 作業時間\n・合計：${workLogs.text(data.total)}${data.people.length > 1 ? `\n${data.people.map(([name, minutes]) => `・${name}：${workLogs.text(minutes)}`).join('\n')}` : ''}` : '';
    }
    function hoursCsv() {
      const projects = new Map((getSnapshot().projects || []).map(project => [project.id, project.name]));
      return csv.stringify([['日付', '記録した人', '時間（分）', '時間', 'タスク番号', 'タスク', 'プロジェクト', '内容'],
        ...hoursLogs().slice().reverse().map(log => { const task = taskOf(log.task); return [log.date, log.by, log.minutes, Math.round(log.minutes / 60 * 100) / 100, task?.number || '', task?.title || '（削除したタスク）', projects.get(task?.projectId) || '', log.note]; })]);
    }

    // 会議で配る1枚。白黒で刷っても、完了は塗り、新規は斜線で見分けられる。
    function printChart(data) {
      const width = 660, height = 150, base = height - 20, left = 26, top = Math.max(2, Math.ceil(Math.max(...data.buckets.flatMap(bucket => [bucket.created, bucket.completed])) / 2) * 2), step = (width - left) / data.buckets.length, bar = Math.min(18, step * 0.34);
      const rise = count => (base - 14) * count / top, one = (x, count, fill) => count ? `<rect x="${x}" y="${base - rise(count)}" width="${bar}" height="${rise(count)}" fill="${fill}" stroke="#111" stroke-width=".8"/>${bar >= 9 ? `<text x="${x + bar / 2}" y="${base - rise(count) - 3}" text-anchor="middle">${count}</text>` : ''}` : '';
      return `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="新規と完了の推移"><defs><pattern id="hatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="5" height="5" fill="#fff"/><path d="M0 0v5" stroke="#111" stroke-width="1.6"/></pattern></defs><path d="M${left} ${base}H${width}" stroke="#111"/><text x="${left - 5}" y="${base}" text-anchor="end">0</text><text x="${left - 5}" y="18" text-anchor="end">${top}</text>
${data.buckets.map((bucket, n) => { const middle = left + step * (n + 0.5); return `${one(middle - bar - 1, bucket.created, 'url(#hatch)')}${one(middle + 1, bucket.completed, '#444')}<text x="${middle}" y="${height - 6}" text-anchor="middle">${bucket.label}</text>`; }).join('')}</svg><p class="key"><svg viewBox="0 0 12 12"><rect x=".5" y=".5" width="11" height="11" fill="url(#hatch)" stroke="#111"/></svg>新規　<svg viewBox="0 0 12 12"><rect x=".5" y=".5" width="11" height="11" fill="#444" stroke="#111"/></svg>完了</p>`;
    }
    function printReport() {
      const data = currentReport(), { previous, intake } = data, worked = hoursOf(data.period), sheet = hoursTable(worked, data.period), date = new Date(), month = data.period.unit === 'month';
      const table = (headers, rows, wide = 0) => rows.length ? `<table><tr>${headers.map((header, n) => `<th${n === wide ? ' class="wide"' : ''}>${header}</th>`).join('')}</tr>${rows.map(row => `<tr>${row.map(cell => `<td>${esc(cell)}</td>`).join('')}</tr>`).join('')}</table>` : '<p>ありません。</p>';
      const change = (now, before) => now === before ? '同じ' : `${now > before ? '＋' : '−'}${Math.abs(now - before)}件`, late = data.overdue.map(task => [day(`${task.dueDate}T00:00`), task.title, task.status, task.assignee]);
      root.WorkBoardPrintSheet.print({ label: '印刷用の業務レポート', title: `${month ? '月次報告' : '業務レポート'} ${esc(data.period.label)}`,
        style: `@page{size:A4 portrait;margin:15mm}header{display:flex;justify-content:space-between;align-items:flex-end;gap:10mm;border-bottom:1.2pt solid #111;padding-bottom:2mm}h1{font-size:17pt;line-height:1.3;margin:0}header p{text-align:right;font-size:9.5pt}h2{font-size:12pt;margin:6mm 0 1.5mm;break-after:avoid}p{margin:0}table{width:100%;border-collapse:collapse;font-size:9.5pt}tr{break-inside:avoid}th,td{border:.6pt solid #777;padding:1.2mm 2mm;text-align:left;overflow-wrap:anywhere}th{white-space:nowrap}th.wide{width:45%}svg{display:block;width:100%}svg text{font-size:9px;font-family:inherit}.key{font-size:9pt}.key svg{display:inline-block;width:9pt;height:9pt;margin-right:3pt;vertical-align:-1pt}section{break-inside:avoid}`,
        body: `<header><h1>${month ? '月次報告' : '業務レポート'}　${esc(data.period.label)}</h1><p>${esc(getSnapshot().roomName || 'Matoria')}${data.assignee ? `<br>担当：${esc(data.assignee)}` : ''}<br>作成日 ${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日</p></header>
<h2>実績</h2>${table(['', '今回', data.comparedName, '増減'], [
          ['完了', `${data.completed.length}件`, `${previous.completed.length}件`, change(data.completed.length, previous.completed.length)], ['新規', `${data.created.length}件`, `${previous.created.length}件`, change(data.created.length, previous.created.length)],
          ['期限内完了率', report.percent(data.onTimeRate), report.percent(previous.onTimeRate), ''], ['完了までの日数（中央値）', report.dayText(data.medianDays), report.dayText(previous.medianDays), ''],
          ...(intake?.received || intake?.previous.received ? [['受付に届いた依頼', `${intake.received}件`, `${intake.previous.received}件`, change(intake.received, intake.previous.received)], ['受付の返事までの時間（中央値）', report.hourText(intake.hours), report.hourText(intake.previous.hours), '']] : [])])}
<section><h2>新規と完了の推移</h2>${printChart(data)}</section>
<h2>${DIMENSIONS[view.dimension]}別</h2>${table([DIMENSIONS[view.dimension], '新規', '完了', '現在の未完了', 'うち期限超過'], data[view.dimension].map(row => [row.name, row.created, row.completed, row.open, row.overdue]))}
<h2>現在の期限超過（${late.length}件）</h2>${table(['期限', '件名', '状態', '担当者'], late, 1)}
<h2>完了した業務（${data.completed.length}件）</h2>${table(['完了日', '件名', '分類', '担当者'], data.completed.map(task => [day(task.completedAt), task.title, task.category, task.assignee]), 1)}
${worked.total ? `<h2>作業時間（合計 ${workLogs.text(worked.total)}）</h2>${table(sheet.headers.map(esc), sheet.rows)}` : ''}` });
    }

    // ---- 書き出し ----
    const FILES = Object.freeze({ csv: { type: 'text/csv', label: 'CSV' }, json: { type: 'application/json', label: 'ファイル' }, ics: { type: 'text/calendar', label: '取り込み用のファイル' } });
    // 書き出しも「操作の記録」に残す。残せなければ書き出さない。
    async function download(name, text, extension = 'csv') {
      if (root.WorkBoardPolicy?.refuseExport()) return false;
      if (await root.WorkBoardAudit.around('export.file', name, async () => true, { refused: false }) === false) { notify('操作を記録できなかったため、書き出しませんでした。通信を確認して、もう一度お試しください。'); return false; }
      const d = new Date(), pad = value => String(value).padStart(2, '0');
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([text], { type: `${FILES[extension].type};charset=utf-8` }));
      link.download = `Matoria_${name}_${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.${extension}`;
      document.body.append(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      notify(`${name}を${FILES[extension].label}で保存しました。`);
      return true;
    }
    const EXPORTS = Object.freeze({
      tasks: { label: 'タスク', items: () => getSnapshot().tasks, write: tasks => csv.exportTasks(tasks, getSnapshot().projects, root.WorkBoardOriginStartBridge?.readSnapshot()) },
      schedules: { label: '予定', items: () => getSnapshot().schedules, write: csv.exportSchedules },
      memos: { label: '業務メモ', items: getMemos, write: csv.exportMemos },
      knowledge: { label: 'ナレッジ', items: () => getSnapshot().knowledge, write: csv.exportKnowledge }
    });

    // ---- 取り込み ----
    const canImport = () => root.WorkBoardSession?.current?.()?.canEdit !== false;
    // 取り込み先のプロジェクト。途中でアーカイブや削除をされたときは、プロジェクトなしとして扱う。
    const importProjects = () => (getSnapshot().projects || []).filter(project => !project.archived);
    // 取り込み先。これから作るプロジェクトと、これから足す項目も、保存する前の形で組み立てる。
    // 項目のIDは列ごとに決めておき、読み直しても変えない。
    const addedFields = () => spare().filter(column => source.columns[column.at] ?? source.projectId === NEW);
    const fieldId = column => `field-${source.seed}-${column.at}`;
    function spare() {
      const order = csv.dayMonthOrder(source.rows.slice(1).flat()), base = importProjects().find(project => project.id === source.projectId);
      const names = new Set(core.fieldList(base).map(field => core.same(field.name)));
      return links.spareColumns(source.rows, source.mapping, value => csv.parseMoment(value, order)).filter(column => !names.has(core.same(column.name)));
    }
    function target() {
      const existing = importProjects().find(project => project.id === source.projectId);
      if (!existing && source.projectId !== NEW) return undefined;
      const snapshot = getSnapshot(), column = source.mapping.status, before = Object.keys(existing?.fields || {}).length;
      const fields = Object.fromEntries(addedFields().map((item, at) => [fieldId(item), { name: item.name, type: item.type, options: item.options, required: false, order: before + at }]));
      const statuses = existing ? existing.statuses : links.statusesFor(column >= 0 ? source.rows.slice(1).map(row => String(row[column] ?? '').trim()) : [], value => csv.matchStatus(value, { statuses: snapshot.commonStatuses || snapshot.statuses }));
      return { ...(existing || core.normalizeProject({ id: NEW, name: source.newName, statuses })), fields: { ...existing?.fields, ...fields } };
    }
    const targetFields = () => core.fieldList(target());
    const targetStatuses = () => { const project = target(); return project && core.statusNames(project) || core.taskStatuses(getSnapshot(), ''); };
    const withAdded = () => ({ ...source.mapping, ...Object.fromEntries(source.projectId ? addedFields().map(item => [`field:${fieldId(item)}`, item.at]) : []) });
    function currentPlan() {
      const snapshot = getSnapshot();
      return csv.plan({
        ...source, mapping: withAdded(), project: target() || null, fields: targetFields(), existing: snapshot.tasks,
        board: { statuses: targetStatuses(), categories: snapshot.categories, assignees: snapshot.assignees, currentUser: snapshot.currentUser }
      });
    }

    // 対応付けの控え。担当者の名前などを含むため、この端末のこのボードにだけ置く。
    const mapsKey = () => MAPS_KEY + getSnapshot().roomId;
    const readMaps = () => { try { return JSON.parse(root.localStorage.getItem(mapsKey()) || '[]'); } catch { return []; } };
    function rememberMap() {
      const known = new Set(importProjects().find(project => project.id === source.projectId) ? core.fieldList(target()).map(field => `field:${field.id}`) : []);
      const mapping = Object.fromEntries(Object.entries(source.mapping).filter(([key]) => !key.startsWith('field:') || known.has(key)));
      try { root.localStorage.setItem(mapsKey(), JSON.stringify(links.keepMap(readMaps(), source.rows[0], { mapping, choices: source.choices, columns: source.columns, projectId: source.projectId === NEW ? '' : source.projectId }, Date.now()))); }
      catch { /* 残せない端末では、毎回選ぶ */ }
    }
    // 新しいプロジェクトの名前の案。ファイルの中で1つだけのプロジェクト名か、ファイル名。
    function nameFor(rows, fileName) {
      const at = rows[0].findIndex(header => /^(プロジェクト名?|project)$/i.test(String(header).trim())), names = at < 0 ? [] : [...new Set(rows.slice(1).map(row => String(row[at] ?? '').trim()).filter(Boolean))];
      return (names.length === 1 ? names[0] : fileName.replace(/\.[^.]+$/, '')).slice(0, core.LIMITS.name);
    }

    async function readFile(file) {
      source = null; job = null; message = null;
      Object.keys(panels).filter(id => id.startsWith('import-')).forEach(id => { delete panels[id]; });
      try {
        if (file.size > csv.LIMITS.bytes) throw new Error('too-large');
        const buffer = await file.arrayBuffer();
        if (csv.isWorkbook(buffer)) throw new Error('workbook');
        const rows = csv.parse(csv.decode(buffer));
        if (rows.length < 2) throw new Error('empty');
        if (rows.length - 1 > csv.LIMITS.rows) throw new Error('too-many');
        source = { name: file.name, rows, mapping: csv.guessMapping(rows[0]), choices: {}, projectId: '', includeCompleted: true, skipDuplicates: true,
          columns: {}, seed: newId().replace(/[^A-Za-z0-9]/g, '').slice(-10), newName: nameFor(rows, file.name) };
        const kept = links.findMap(readMaps(), rows[0]);
        if (kept) Object.assign(source, { mapping: { ...source.mapping, ...kept.mapping }, choices: kept.choices || {}, columns: kept.columns || {}, remembered: true,
          projectId: importProjects().some(project => project.id === kept.projectId) ? kept.projectId : '' });
      } catch (error) {
        const reasons = {
          'too-large': 'ファイルが5MBを超えています。分けて保存し直してください。',
          'too-many': `1回に取り込めるのは${csv.LIMITS.rows}行までです。分けて保存し直してください。`,
          workbook: 'Excelの形式（xlsx・xls）のままでは取り込めません。Excelで「名前を付けて保存」を選び、種類を「CSV UTF-8（コンマ区切り）」にして保存し直してください。',
          empty: '見出しの行と、1行以上のデータが必要です。',
          'unclosed-quote': 'CSVの引用符が閉じていないため、読み込めませんでした。書き出し元で保存し直してください。'
        };
        message = { text: reasons[error.message] || 'ファイルを読み込めませんでした。CSV形式で保存されているか確認してください。', tone: 'is-error' };
      }
      refresh();
    }

    // 取り込み先に足すもの（プロジェクト、項目、マイルストーン）。タスクより先に、1回で保存する。
    function setupFor(project, plan) {
      const existing = project.id !== NEW, milestones = new Map(core.milestoneList(project).map(item => [core.same(item.name), item.id])), made = {};
      for (const name of plan.newMilestones) { const id = newId(); made[id] = { name, startDate: '', dueDate: '', done: false }; milestones.set(core.same(name), id); }
      if (Object.keys(project.milestones).length + plan.newMilestones.length > core.LIMITS.milestones) return { error: `マイルストーンは1つのプロジェクトに${core.LIMITS.milestones}個までです。「列の対応」でマイルストーンを「取り込まない」にするか、ファイルを分けてください。` };
      if (core.fieldList(project).length > core.LIMITS.fields) return { error: `項目は1つのプロジェクトに${core.LIMITS.fields}個までです。「項目として残す列」を減らしてください。` };
      const values = { ...(plan.newMilestones.length ? { milestones: { ...project.milestones, ...made } } : {}), ...(addedFields().length ? { fields: project.fields } : {}) };
      if (existing) return { milestones, command: Object.keys(values).length ? { type: 'project.save', id: project.id, revision: project.revision, values } : null };
      return { milestones, command: { type: 'project.save', values: { name: source.newName.trim(), description: '', color: core.COLORS[importProjects().length % core.COLORS.length], links: [], milestones: {}, statuses: project.statuses, ...values } } };
    }
    async function prepareProject() {
      let result;
      try { result = await dispatch({ ...job.setup, ...job.owner }); } catch { result = { ok: false }; }
      if (!result?.ok) { job.error = ERRORS[result?.error] || '取り込み先のプロジェクトを保存できなかったため、中断しました。'; return; }
      // 保存したプロジェクトが、この画面にも届くまで待つ。届く前にタスクを送ると、確かめられずに断られる。
      const wanted = [...Object.keys(job.setup.values.milestones || {}), ...Object.keys(job.setup.values.fields || {})];
      for (let turn = 0; turn < 50; turn += 1) {
        const project = getSnapshot().projects.find(item => item.id === result.id);
        if (project && wanted.every(id => project.milestones[id] || project.fields[id])) break;
        await new Promise(done => root.setTimeout(done, 100));
      }
      job.items = job.items.map(item => ({ ...item, projectId: result.id }));
      job.setup = null;
    }

    async function runImport() {
      if (job?.running) return;
      if (!job) {
        const plan = byGrid ? null : currentPlan(), tasks = byGrid ? grid.collect() : plan.tasks;
        if (!tasks?.length) return;
        if (!byGrid && source.projectId === NEW && !source.newName.trim()) { message = { text: '新しいプロジェクトの名前を入力してください。', tone: 'is-error' }; return refresh(); }
        const snapshot = getSnapshot(), importBatch = links.batchId(Date.now(), Math.random().toString(36).slice(2, 10).padEnd(4, '0'));
        const project = byGrid ? null : target(), added = project && setupFor(project, plan);
        if (added?.error) { message = { text: added.error, tone: 'is-error' }; return refresh(); }
        // 親が先に保存されるよう、上の段から順に送る。
        const ordered = byGrid ? tasks : plan.tasks.slice().sort((a, b) => a.depth - b.depth), ids = new Map(ordered.map(task => [task.line, newId()]));
        const items = ordered.map(({ line, completed, parentLine, depth, milestoneName, ...task }) => ({ ...task, id: byGrid ? newId() : ids.get(line), importBatch,
          ...(byGrid ? {} : { parentId: ids.get(parentLine) || task.parentId || '', milestoneId: added?.milestones.get(core.same(milestoneName)) || '', projectId: project?.id || '' }) }));
        if (!byGrid) rememberMap();
        job = { items, setup: added?.command || null, done: 0, byGrid, owner: { ownerRoom: snapshot.roomId, ownerUser: snapshot.currentUser }, error: '' };
      }
      job.running = true; job.error = ''; refresh();
      if (job.setup) await prepareProject();
      while (!job.error && job.done < job.items.length) {
        const items = job.items.slice(job.done, job.done + CHUNK);
        let result;
        try { result = await dispatch({ type: 'task.import', items, source: job.byGrid ? 'grid' : 'file', ...job.owner }); }
        catch { result = { ok: false }; }
        if (!result?.ok) { job.error = ERRORS[result?.error] || '保存できなかったため、中断しました。'; break; }
        job.done += items.length;
        refresh();
      }
      job.running = false;
      if (!job.error) { source = null; if (job.byGrid) grid.clear(); }
      refresh();
      mount.querySelector('#workImportResult')?.focus({ preventScroll: true });
    }

    const verb = () => job?.byGrid ? '登録' : '取り込み';
    async function undoImport() {
      if (!job || job.running || !root.confirm(`${verb()}した${job.done}件を取り消しますか？\n${verb()}した後に変更されたタスクは残します。`)) return;
      job.running = true; refresh();
      // 子から先に取り消す。親を先に消すと、子のつながりが宙に浮く。
      const ids = job.items.slice(0, job.done).map(item => item.id).reverse();
      let removed = 0, kept = 0, failed = '';
      for (let index = 0; index < ids.length; index += CHUNK) {
        let result;
        try { result = await dispatch({ type: 'task.import-undo', ids: ids.slice(index, index + CHUNK), ...job.owner }); }
        catch { result = { ok: false }; }
        if (!result?.ok) { failed = ERRORS[result?.error] || '取り消しを完了できませんでした。'; break; }
        removed += result.removed; kept += result.kept;
      }
      if (failed) { job.running = false; job.error = `${failed} ${removed}件は取り消し済みです。もう一度お試しください。`; }
      else { job = null; source = null; message = { text: `${removed}件の${verb()}を取り消しました。${kept ? `その後に変更された${kept}件は残しました。` : ''}`, tone: '' }; }
      refresh();
    }

    // 前の取り込みを、後からまとめて取り消す。
    async function undoBatch(id) {
      const batch = links.batches(getSnapshot().tasks).find(item => item.id === id), snapshot = getSnapshot();
      if (!batch || job) return;
      job = { items: batch.ids.slice().reverse().map(taskId => ({ id: taskId })), done: batch.count, byGrid: false, owner: { ownerRoom: snapshot.roomId, ownerUser: snapshot.currentUser }, error: '' };
      const mine = job;
      await undoImport();
      if (job === mine && !mine.error) { job = null; refresh(); }
    }
    function batchesMarkup() {
      const list = links.batches(getSnapshot().tasks), projects = getSnapshot().projects || [], pad = value => String(value).padStart(2, '0');
      if (!list.length) return '';
      return panel('import-batches', `これまでの取り込み（${list.length}回）`, `<p class="work-note">まとめて取り消せます。取り込んだ後に変更されたタスクと、その親は残します。</p><ul class="work-batches">${list.slice(0, 10).map(item => {
        const at = new Date(item.at), time = `${at.getFullYear()}/${at.getMonth() + 1}/${at.getDate()} ${at.getHours()}:${pad(at.getMinutes())}`, place = item.projectIds.map(id => projects.find(project => project.id === id)?.name).filter(Boolean).join('、');
        return `<li><span><strong>${time}</strong>　${item.count}件${place ? `・${esc(place)}` : ''}・${esc(item.by)}</span><button type="button" class="secondary-button" data-action="work-tool" data-id="undo-batch" data-value="${esc(item.id)}" aria-label="${time}の取り込み${item.count}件を取り消す">取り消す</button></li>`;
      }).join('')}</ul>`);
    }

    function columnsMarkup() {
      const list = spare();
      if (!source.projectId || !list.length) return '';
      const count = addedFields().length;
      return panel('import-columns', `項目として残す列（${count}／${list.length}列）`, `<p class="work-note">当てはまる先の無い列です。選んだ列は、プロジェクトの項目として足します。</p><div class="work-spare">${list.map(item => `<label class="work-check"><input type="checkbox" id="workColumn-${item.at}" data-work-change="column" data-column="${item.at}"${source.columns[item.at] ?? source.projectId === NEW ? ' checked' : ''}><span>${esc(item.name)} <small>${core.FIELD_TYPES[item.type]}</small></span></label>`).join('')}</div>`, source.projectId === NEW);
    }
    function linksNotice(plan) {
      const project = target(), parts = [];
      if (plan.linked) parts.push(`親子のつながり ${plan.linked}件`);
      if (plan.milestones.length) parts.push(`マイルストーン ${plan.milestones.length}個${plan.newMilestones.length ? `（新しく作る ${plan.newMilestones.length}個）` : ''}`);
      if (project?.id === NEW && project.statuses.length) parts.push(`状態 ${project.statuses.map(item => item.name).join('・')}`);
      if (project && addedFields().length) parts.push(`足す項目 ${addedFields().length}個`);
      return parts.length ? notice(`つなげて取り込むもの：${parts.join('、')}`) : '';
    }

    function mappingMarkup() {
      const headers = source.rows[0];
      return `<div class="work-mapping">${[...csv.FIELDS, ...core.fieldList(importProjects().find(project => project.id === source.projectId)).map(field => ({ key: `field:${field.id}`, label: esc(field.name) }))].map(field => `<label>${field.label}${field.key === 'title' ? '（必須）' : ''}<select id="workMap-${field.key}" data-work-change="mapping" data-field="${field.key}"><option value="-1">取り込まない</option>${headers.map((header, index) => `<option value="${index}"${source.mapping[field.key] === index ? ' selected' : ''}>${esc(header || `${index + 1}列目`)}</option>`).join('')}</select></label>`).join('')}</div>`;
    }
    function valuesMarkup(plan) {
      const snapshot = getSnapshot();
      const options = { status: targetStatuses(), assignee: snapshot.assignees, category: snapshot.categories, priority: csv.PRIORITIES };
      return Object.entries(VALUE_FIELDS).filter(([field]) => plan.values[field]?.length).map(([field, label]) => {
        const list = plan.values[field], unmatched = list.filter(item => !item.matched).length;
        return panel(`import-${field}`, `${label}の割り当て${unmatched ? `（要確認 ${unmatched}件）` : '（確認済み）'}`, `<div class="work-values">${list.map((item, index) => `<div class="work-value"><span>${esc(item.value)} <small class="work-note">${item.count}件</small>${item.matched ? '' : '<em>要確認</em>'}</span><select id="workValue-${field}-${index}" aria-label="${esc(`${label}「${item.value}」の割り当て先`)}" data-work-change="value" data-field="${field}" data-source="${esc(item.value)}">${options[field].map(option => `<option${option === item.target ? ' selected' : ''}>${esc(option)}</option>`).join('')}</select></div>`).join('')}</div>`, unmatched > 0);
      }).join('');
    }

    function previewMarkup() {
      const plan = currentPlan(), mapped = Object.values(withAdded()).filter(at => at >= 0).length;
      const warnings = [];
      if (plan.unreadableDates) warnings.push(`読み取れない日付が${plan.unreadableDates}か所あります。空欄にし、元の値を説明へ残します。`);
      if (plan.unreadableFields) warnings.push(`追加の項目に合わない値が${plan.unreadableFields}か所あります。空欄にし、元の値を説明へ残します。`);
      if (plan.lostParents) warnings.push(`親をそのままつなげないタスクが${plan.lostParents}件あります。親がファイルに無いか、3段を超えています。元の親は説明へ残します。`);
      if (!source.projectId && source.mapping.milestone >= 0) warnings.push('マイルストーンと元の項目をつなげるには、取り込む先のプロジェクトを選んでください。');
      // 使わない列を、黙って捨てない。
      const used = new Set(Object.values(withAdded())), unused = source.rows[0].filter((header, at) => !used.has(at) && source.rows.slice(1).some(row => String(row[at] ?? '').trim())).map(header => String(header).trim() || '見出しのない列');
      if (unused.length && !plan.error) warnings.push(`「${unused.join('」「')}」の列は取り込みません。残すときは、「列の対応」で入れる先を選ぶか、${source.projectId ? '「項目として残す列」で選んで' : '取り込む先のプロジェクトを選んで、その項目として残して'}ください。`);
      if (plan.shortened) warnings.push(`${csv.LIMITS.title}文字を超える件名が${plan.shortened}件あります。全文を説明へ残します。`);
      return `<div class="work-steps"><div class="work-bar"><strong>${esc(source.name)}</strong><span class="work-note">${source.rows.length - 1}行</span>${button('reset', '別のファイルを選ぶ')}</div>
${source.remembered ? `<div class="work-bar"><span class="work-note">前回と同じ形のファイルなので、前回の対応付けを使っています。</span>${button('map-reset', '初めの状態に戻す')}</div>` : ''}
<label class="work-target">取り込む先のプロジェクト<select id="workImportProject" data-work-change="project"><option value="">プロジェクトなし</option><option value="new"${source.projectId === NEW ? ' selected' : ''}>＋ 新しいプロジェクトを作る</option>${importProjects().map(project => `<option value="${esc(project.id)}"${source.projectId === project.id ? ' selected' : ''}>${esc(project.name)}</option>`).join('')}</select></label>${source.projectId === NEW ? `<label class="work-target">新しいプロジェクトの名前<input type="text" id="workImportName" data-work-change="newName" maxlength="${core.LIMITS.name}" value="${esc(source.newName)}"></label>` : ''}
${plan.error ? notice('件名にあたる列が分かりませんでした。下の「列の対応」で選んでください。', 'is-error') : ''}
${panel('import-mapping', `列の対応（${mapped}列を使用）`, mappingMarkup(), Boolean(plan.error))}
${plan.error ? '' : `${columnsMarkup()}${valuesMarkup(plan)}
<div><label class="work-check"><input type="checkbox" id="workIncludeCompleted" data-work-change="includeCompleted"${source.includeCompleted ? ' checked' : ''}>完了済みのタスクも取り込む</label>
<label class="work-check"><input type="checkbox" id="workSkipDuplicates" data-work-change="skipDuplicates"${source.skipDuplicates ? ' checked' : ''}>同じ件名と期限のタスクがある行は飛ばす</label></div>
${linksNotice(plan)}${warnings.map(text => notice(text, 'is-warn')).join('')}
${plan.tasks.length ? `<section><h3>取り込む内容の先頭${Math.min(PREVIEW_ROWS, plan.tasks.length)}件</h3><div class="work-scroll"><table class="work-table"><thead><tr><th scope="col">件名</th><th scope="col">状態</th><th scope="col">担当者</th><th scope="col">分類</th><th scope="col">期限</th></tr></thead><tbody>${plan.tasks.slice(0, PREVIEW_ROWS).map(task => `<tr><th scope="row">${esc(task.title)}</th><td class="fixed">${esc(task.status)}</td><td>${esc(task.assignee)}</td><td>${esc(task.category)}</td><td class="fixed">${task.dueDate || 'なし'}</td></tr>`).join('')}</tbody></table></div></section>` : notice('取り込めるタスクがありません。', 'is-warn')}
${plan.skipped.length ? panel('import-skipped', `飛ばす行（${plan.skipped.length}件）`, `<div class="work-scroll"><table class="work-table"><thead><tr><th scope="col">行</th><th scope="col">件名</th><th scope="col">理由</th></tr></thead><tbody>${plan.skipped.map(item => `<tr><td>${item.line}</td><th scope="row">${esc(item.title)}</th><td>${esc(item.reason)}</td></tr>`).join('')}</tbody></table></div>`) : ''}
<div class="work-actions">${button('import', `${plan.tasks.length}件を取り込む`, { kind: 'primary-button', disabled: !plan.tasks.length })}</div>`}</div>`;
    }

    function jobMarkup() {
      const total = job.items.length;
      if (job.running) return `<div class="work-steps"><p role="status">${job.done} / ${total}件を保存しました。この画面を開いたままお待ちください。</p><progress max="${total}" value="${job.done}" aria-label="${verb()}の進み具合"></progress></div>`;
      const failed = Boolean(job.error);
      return `<div class="work-steps" id="workImportResult" tabindex="-1">${failed ? notice(`${job.error} ${total}件のうち${job.done}件は保存済みです。`, 'is-error') : notice(`${job.done}件を${job.byGrid ? '登録しました' : '取り込みました'}。`)}
<div class="work-actions">${job.done < total ? button('import', `残り${total - job.done}件を続ける`, { kind: 'primary-button' }) : ''}${job.done ? button('undo', `${verb()}を取り消す`) : ''}${button('reset', job.byGrid ? '続けて登録する' : '別のファイルを取り込む')}</div>
<p class="work-note">取り消しは、後からでも「これまでの取り込み」から行えます。</p></div>`;
    }

    function transferMarkup() {
      const picker = `<div><label class="work-file"><span class="primary-button">CSVファイルを選ぶ</span><input type="file" id="workImportFile" data-work-change="file" accept=".csv,.tsv,.txt,text/csv" aria-label="取り込むCSVファイルを選ぶ"></label></div>`;
      const importer = !canImport() ? '<p class="work-note">取り込みは、編集の権限がある人だけが使えます。</p>'
        : `${message ? notice(message.text, message.tone) : ''}${job ? jobMarkup() : source ? previewMarkup() : `${segment('way', '取り込み方', { file: 'CSVファイル', grid: '表に入力・貼り付け' }, byGrid ? 'grid' : 'file')}${byGrid ? grid.markup() : `${picker}${batchesMarkup()}`}`}`;
      return `<div class="work-tool"><section class="work-steps"><div><h2>タスクの取り込み・まとめて登録</h2><p class="work-note">Backlog、Jooto、Trello、Asana、Excelなどで保存したCSVを読み込むか、表に入力してまとめて登録します。</p></div>${importer}</section>
<section class="work-steps"><div><h2>データの書き出し</h2><p class="work-note">Excelで開けるCSVで保存します。コメント、変更履歴、個人のToDoと付箋は含みません。</p></div>
<div class="work-exports">${Object.entries(EXPORTS).map(([key, item]) => { const count = item.items().length; return `<div><span>${item.label} <small class="work-note">${count}件</small></span>${button('export', 'CSVで保存', { value: key, disabled: !count })}</div>`; }).join('')}</div></section></div>`;
    }

    async function action(element) {
      const { id, value } = element.dataset;
      if (id.startsWith('grid-')) { grid.action(id, value); return; }
      if (id === 'way') { byGrid = value === 'grid'; message = null; }
      else if (id === 'unit') Object.assign(view, { unit: value, offset: 0 });
      else if (id === 'shift') view.offset = Math.min(0, view.offset + Number(value));
      else if (id === 'dimension') Object.assign(view, { dimension: value, allRows: false });
      else if (id === 'more') view[value] = !view[value];
      else if (id === 'copy') { notify(await root.WorkBoardOriginLinks.copyText(report.toText(currentReport()) + hoursText(currentReport().period)) ? '報告文をコピーしました。貼り付けて編集できます。' : 'コピーできませんでした。ブラウザの設定を確認してください。'); return; }
      else if (id === 'print') { printReport(); return; }
      else if (id === 'hours-csv') { download(`作業時間_${currentReport().period.label}`.replace(/[\\/:*?"<>|]/g, '-'), hoursCsv()); return; }
      else if (id === 'report-csv') {
        const data = currentReport();
        const tasks = [...new Set([...data.created, ...data.completed])];
        if (tasks.length) download(`業務レポート_${data.period.label}`.replace(/[\\/:*?"<>|]/g, '-'), csv.exportTasks(tasks, getSnapshot().projects, root.WorkBoardOriginStartBridge?.readSnapshot())); else notify('この期間に該当するタスクはありません。');
        return;
      }
      else if (id === 'export') { const item = EXPORTS[value]; download(item.label, item.write(item.items())); return; }
      else if (id === 'import') { await runImport(); return; }
      else if (id === 'undo') { await undoImport(); return; }
      else if (id === 'undo-batch') { await undoBatch(value); return; }
      else if (id === 'map-reset') { Object.assign(source, { mapping: csv.guessMapping(source.rows[0], []), choices: {}, columns: {}, projectId: '', remembered: false }); }
      else if (id === 'reset') { source = null; job = null; message = null; }
      refresh();
    }

    // 選択欄とファイル選択の変更。自分の部品でなければ false を返す。
    function change(element) {
      const kind = element.dataset?.workChange;
      if (!kind) return false;
      if (kind === 'file') { if (element.files?.[0]) void readFile(element.files[0]); return true; }
      if (kind === 'assignee') view.assignee = element.value;
      else if (kind === 'mapping') { source.mapping = { ...source.mapping, [element.dataset.field]: Number(element.value) }; source.choices = {}; }
      // 項目は取り込み先ごとに違うため、列の対応と値の割り当てを決め直す。
      else if (kind === 'project') { source.projectId = element.value; source.mapping = { ...csv.guessMapping(source.rows[0], core.fieldList(importProjects().find(project => project.id === element.value))) }; source.choices = {}; source.columns = {}; }
      else if (kind === 'column') source.columns = { ...source.columns, [element.dataset.column]: element.checked };
      else if (kind === 'newName') { source.newName = element.value; if (message) message = null; }
      else if (kind === 'value') source.choices = { ...source.choices, [element.dataset.field]: { ...source.choices[element.dataset.field], [element.dataset.source]: element.value } };
      else source[kind] = element.checked;
      refresh();
      return true;
    }

    // 表の入力中は、ほかの端末の更新で欄を作り直さない。
    const isHeld = () => !refreshing && byGrid && grid.isEditing();
    function openGrid() { if (!job?.running) { byGrid = true; source = null; if (!job?.error) job = null; } }
    return Object.freeze({ reportMarkup, transferMarkup, action, change, download, afterRender: grid.paint, isHeld, openGrid });
  }

  root.WorkBoardOriginWorkTools = Object.freeze({ css: css + root.WorkBoardOriginTaskGrid.css, create });
})(window);
