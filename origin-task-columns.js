// タスク一覧に出す列の選択。選んだ列・幅・順番は、並び順と同じ個人の表示設定に残す。
// 保存の形は「number:s,assignee:m」。知らない列は読み飛ばす。スマートフォンでは件名・担当・期限に固定する。
(function installOriginTaskColumns(root) {
  'use strict';
  if (root.WorkBoardOriginTaskColumns) return;

  // 幅の名前・広がる割合・これより狭くしない幅(px)
  const LIMIT = 8, WIDTHS = Object.freeze({ s: ['狭い', 72, 46], m: ['標準', 116, 72], l: ['広い', 176, 104] }), DEFAULT = 'assignee:m,due:m';
  const stamp = value => value ? new Date(value).toLocaleDateString('sv') : '';
  const hours = value => value ? `${Math.round(value * 100) / 100}時間` : '';
  // of: CSVにも使う値。show: 画面だけの短い書き方
  const COLUMNS = Object.freeze([
    { id: 'number', label: '番号', width: 's', of: task => task.number || '', show: task => task.number ? `#${task.number}` : '' },
    { id: 'assignee', label: '担当', width: 'm', of: (task, { me }) => task.assignee === '自分' ? me : task.assignee || '', show: task => task.assignee || '未設定' },
    { id: 'due', label: '期限', width: 'm', of: task => [task.due, task.dueTime].filter(Boolean).join(' '), show: (task, { dueText }) => dueText(task) },
    { id: 'start', label: '開始日', width: 'm', of: task => task.startDate || '', date: true },
    { id: 'requester', label: '依頼者', width: 'm', of: task => task.requester || '' },
    { id: 'category', label: '分類', width: 'm', of: task => task.category || '' },
    { id: 'priority', label: '優先度', width: 's', of: task => task.priority || '' },
    { id: 'project', label: 'プロジェクト', width: 'l', of: (task, { projects }) => projects.get(task.projectId)?.name || '' },
    { id: 'milestone', label: 'マイルストーン', width: 'l', of: (task, { projects }) => projects.get(task.projectId)?.milestones?.[task.milestoneId]?.name || '' },
    { id: 'estimate', label: '予定時間', width: 's', of: task => task.estimate || '', show: task => hours(task.estimate) },
    { id: 'actual', label: '実績時間', width: 's', of: task => task.actual || '', show: task => hours(task.actual) },
    { id: 'tags', label: 'タグ', width: 'm', of: task => (task.tags || []).join(', ') },
    { id: 'created', label: '登録日', width: 'm', of: task => stamp(task.createdAt), date: true },
    { id: 'updated', label: '更新日', width: 'm', of: task => stamp(task.updatedAt), date: true }
  ].map(Object.freeze));
  const byId = new Map(COLUMNS.map(column => [column.id, column]));
  // プロジェクトに足した項目の列。プロジェクトを読み込む前や、項目を消している間も、選んだことは覚えておく。
  const FIELD = /^field-[A-Za-z0-9_-]{1,80}$/;

  function parse(value) {
    const chosen = [];
    for (const part of String(value ?? '').split(',')) {
      const [id, width] = part.split(':'), column = byId.get(id) || (FIELD.test(id) ? { id, width: 'm' } : null);
      if (column && chosen.length < LIMIT && !chosen.some(item => item.id === id)) chosen.push({ ...column, width: WIDTHS[width] ? width : column.width });
    }
    return chosen;
  }
  const format = columns => columns.map(({ id, width }) => `${id}:${width}`).join(',');

  const css = `
.task-columns-head{display:flex;justify-content:flex-end;margin:0 12px 6px}
.task-columns-head>span{display:none}
.task-columns-button{display:inline-flex;align-items:center;justify-self:end;gap:6px;min-height:36px;padding:4px 11px;border:1px solid var(--line);border-radius:8px;background:var(--paper);color:var(--ink-soft);font-size:12px;font-weight:650}
.task-columns-button:hover,.task-columns-button[aria-expanded=true]{border-color:var(--accent);color:var(--accent-dark)}
.task-columns-panel{display:grid;gap:12px;margin:0 12px 14px;padding:16px 18px;border:1px solid var(--line);border-radius:12px;background:var(--paper)}
.task-columns-panel h2{margin:0;font-size:14px}
.task-columns-panel p{margin:0;color:var(--muted);font-size:12px;line-height:1.65}
.task-columns-panel ol{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,330px),1fr));gap:0 24px;margin:0;padding:0;list-style:none}
.task-columns-panel li{display:flex;align-items:center;gap:7px;min-height:46px;border-bottom:1px solid var(--line-soft)}
.task-columns-panel li label{display:flex;align-items:center;flex:1;gap:9px;min-width:0;min-height:44px;font-size:13px;cursor:pointer}
.task-columns-panel input{flex:none;width:18px;height:18px;margin:0;accent-color:var(--accent)}
.task-columns-panel select{min-height:36px;padding:4px 8px;border:1px solid var(--line);border-radius:8px;background:var(--paper);color:var(--ink);font-size:12px}
.task-columns-panel li button{display:grid;place-items:center;width:36px;height:36px;border:1px solid var(--line);border-radius:8px;background:var(--paper);color:var(--ink-soft)}
.task-columns-panel li button:disabled{opacity:.35}
.task-columns-panel li button:last-child svg{transform:rotate(180deg)}
.task-columns-foot{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.task-columns-foot .spacer{flex:1}
@media(min-width:771px){
.origin-task-collection.origin-task-layout-list{container:task-list/inline-size}
.origin-task-collection.origin-task-layout-list.origin-tasks-compact :is(.item-row,.task-columns-head){display:grid;grid-template-columns:44px minmax(200px,400fr) var(--task-columns) 214px;gap:10px}
.origin-task-collection.origin-tasks-compact .task-columns-head{position:sticky;top:60px;z-index:4;align-items:center;margin:0;padding:2px 10px 2px 4px;border-bottom:1px solid var(--line);background:var(--paper);color:var(--muted);font-size:12px}
.origin-tasks-compact .task-columns-head>span{display:block;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.origin-tasks-compact .task-columns-head>.is-title{grid-column:2}
.origin-task-layout-list.origin-tasks-compact .item-row :is(.item-assignee,.item-date,.item-cell){display:block;min-width:0;overflow:hidden;color:var(--ink-soft);font-size:12px;line-height:1.5;text-overflow:ellipsis;white-space:nowrap}
.origin-task-layout-list.origin-tasks-compact .item-row .item-date.urgent{color:var(--red)}
.origin-task-layout-list.origin-tasks-compact .item-row .row-last .origin-task-inline-status{flex:1;min-width:0}
}
@media(max-width:770px){.task-columns-head,.task-columns-panel,.item-row .item-cell{display:none!important}}`;

  function create({ mount, esc, icon, getSnapshot, categoryMark, dueText, shortDate, onChange, exportCsv }) {
    const core = root.WorkBoardProjectCore;
    let columns = parse(DEFAULT), open = false, fieldColumns = [], fieldsFor = null;
    // 同じIDの項目は1つの列にまとめる。同じ名前の別の項目には、プロジェクト名を添える。
    function choices() {
      const projects = getSnapshot().projects || [];
      if (fieldsFor === projects) return fieldColumns;
      const found = new Map();
      for (const project of projects) for (const field of core.fieldList(project)) {
        if (!found.has(field.id)) found.set(field.id, { field, project, byProject: new Map() });
        found.get(field.id).byProject.set(project.id, field);
      }
      const names = [...found.values()].map(({ field }) => field.name);
      fieldsFor = projects;
      return fieldColumns = [...found.values()].map(({ field, project, byProject }) => {
        const raw = task => byProject.has(task.projectId) ? core.fieldText(field, task.fields?.[field.id]) : '';
        return { id: `field-${field.id}`, width: ['long', 'multi'].includes(field.type) ? 'l' : 'm', of: raw,
          label: names.filter(name => name === field.name).length > 1 ? `${field.name}（${project.name}）` : field.name };
      });
    }
    // 画面に出せる列。覚えているだけの列は含めない。
    const shown = () => columns.map(column => byId.has(column.id) ? column : { ...choices().find(({ id }) => id === column.id), width: column.width }).filter(column => column.of);
    const context = () => ({ me: getSnapshot().currentUser, dueText, projects: new Map((getSnapshot().projects || []).map(project => [project.id, project])) });
    let shared = null, sharedFor = null;
    // 1回の描画で行ごとに作り直さないよう、同じ読み込み内容の間は使い回す。
    const values = () => sharedFor === getSnapshot() ? shared : (sharedFor = getSnapshot(), shared = context());
    const text = (column, task) => column.show ? column.show(task, values()) : column.date ? shortDate(column.of(task)) : String(column.of(task, values()));

    const track = list => list.map(({ width }) => `minmax(0,${WIDTHS[width][1]}fr)`).join(' ') || '0px';
    const style = () => `--task-columns:${track(shown())}`;
    // 一覧の幅に入りきらない列は、読めないほど縮めずに後ろから隠す。500pxは件名・選択・操作と余白の分。
    function narrowCss() {
      let need = 500;
      const list = shown();
      return list.map((column, index) => {
        need += WIDTHS[column.width][2] + 10;
        return `@container task-list (max-width:${need}px){.origin-tasks-compact :is(.item-row,.task-columns-head){--task-columns:${track(list.slice(0, index))}}.origin-tasks-compact :is(.item-row,.task-columns-head) .task-column-${index}{display:none!important}}`;
      }).reverse().join('');
    }
    function cells(task, urgent) {
      return shown().map((column, index) => {
        const value = text(column, task), kind = column.id === 'assignee' ? 'item-assignee' : column.id === 'due' ? `item-date ${urgent ? 'urgent' : ''}` : 'item-cell';
        return `<span class="${kind} task-column-${index}" title="${esc(value)}"><span class="origin-task-fact-label">${esc(column.label)}</span><strong>${column.id === 'category' ? categoryMark(value) : ''}${esc(value)}</strong></span>`;
      }).join('');
    }
    // 詳細表示では、担当と期限のほかの列を説明の下に並べる。
    const facts = (task, skip) => shown().filter(({ id }) => !['assignee', 'due', ...skip].includes(id)).map(column => [column.label, text(column, task)]).filter(([, value]) => value)
      .map(([label, value]) => `<span>${esc(label)}：${esc(value)}</span>`);

    function headMarkup() {
      return `<style>${narrowCss()}</style><div class="task-columns-head"><span class="is-title">件名</span>${shown().map(({ label }, index) => `<span class="task-column-${index}" title="${esc(label)}">${esc(label)}</span>`).join('')}<button type="button" class="task-columns-button" id="taskColumnsButton" data-action="columns-open" aria-expanded="${open}" aria-controls="taskColumnsPanel">${icon('columns', 15)} 列</button></div>`;
    }
    function panelMarkup() {
      if (!open) return '';
      const chosen = shown();
      const rows = [...chosen, ...[...COLUMNS, ...choices()].filter(({ id }) => !chosen.some(column => column.id === id))].map(column => {
        const at = chosen.findIndex(({ id }) => id === column.id), on = at >= 0;
        return `<li><label><input type="checkbox" id="taskColumn-${column.id}" data-task-column="${column.id}" ${on ? 'checked' : chosen.length >= LIMIT ? 'disabled' : ''}/>${esc(column.label)}</label>${on ? `<select id="taskColumnWidth-${column.id}" data-task-column-width="${column.id}" aria-label="${esc(column.label)}の幅">${Object.entries(WIDTHS).map(([key, [label]]) => `<option value="${key}" ${column.width === key ? 'selected' : ''}>${label}</option>`).join('')}</select>
<button type="button" id="taskColumnUp-${column.id}" data-action="columns-up" data-id="${column.id}" aria-label="${esc(column.label)}を前へ" ${at ? '' : 'disabled'}>${icon('arrowUp', 15)}</button><button type="button" id="taskColumnDown-${column.id}" data-action="columns-down" data-id="${column.id}" aria-label="${esc(column.label)}を後ろへ" ${at < chosen.length - 1 ? '' : 'disabled'}>${icon('arrowUp', 15)}</button>` : ''}</li>`;
      }).join('');
      return `<section class="task-columns-panel" id="taskColumnsPanel" aria-label="一覧に出す列"><h2>一覧に出す列</h2><p>${LIMIT}列まで選べます。あなただけの設定です。幅が足りないときは後ろの列から隠れます。スマートフォンでは件名・担当・期限を表示します。</p><ol>${rows}</ol>
<div class="task-columns-foot"><button type="button" class="secondary-button" data-action="columns-reset">最初の列に戻す</button><span class="spacer"></span><button type="button" class="secondary-button" data-action="columns-csv" data-value="chosen">選んだ列をCSVで保存</button><button type="button" class="secondary-button" data-action="columns-csv" data-value="all">全部の列をCSVで保存</button><button type="button" class="secondary-button" data-action="columns-close">閉じる</button></div></section>`;
    }

    function apply(next) { columns = next; onChange(); }
    function action(element, refresh) {
      const { action: name, id, value } = element.dataset, focus = selector => mount.querySelector(selector)?.focus({ preventScroll: true });
      if (name === 'columns-open' || name === 'columns-close') { open = name === 'columns-open' && !open; refresh(); return focus(open ? '#taskColumnsPanel input' : '#taskColumnsButton'); }
      if (name === 'columns-reset') { apply(parse(DEFAULT)); return focus('[data-action="columns-reset"]'); }
      if (name === 'columns-csv') return exportCsv(value === 'chosen');
      const list = shown(), at = list.findIndex(column => column.id === id), to = at + (name === 'columns-up' ? -1 : 1), next = [...list];
      if (at < 0 || !next[to]) return;
      [next[at], next[to]] = [next[to], next[at]];
      apply(next);
      focus(`#${element.id}:not(:disabled)`);
      if (mount.activeElement?.id !== element.id) focus(`#taskColumnWidth-${id}`);
    }
    mount.addEventListener('change', event => {
      const { taskColumn, taskColumnWidth } = event.target.dataset || {};
      if (taskColumn) apply(event.target.checked ? parse(`${format(shown())},${taskColumn}`) : shown().filter(({ id }) => id !== taskColumn));
      else if (taskColumnWidth) apply(shown().map(column => column.id === taskColumnWidth ? { ...column, width: event.target.value } : column));
    });
    // 選んだ列だけの表。件名はいつも先頭に入れる。
    const table = tasks => [['件名', ...shown().map(({ label }) => label)], ...tasks.map(task => [task.title, ...shown().map(column => column.of(task, values()))])];
    return Object.freeze({ style, cells, facts, headMarkup, panelMarkup, action, table, get: () => format(columns), use(value) { columns = typeof value === 'string' ? parse(value) : parse(DEFAULT); }, close() { open = false; } });
  }

  root.WorkBoardOriginTaskColumns = Object.freeze({ css, LIMIT, DEFAULT, parse, format, create });
})(window);
