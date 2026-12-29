// タスク画面の「条件を追加」。選んだ条件を札で並べ、画面のURL（#tasks?…）にも残す。
// 絞り込みの決まりは task-filter-core.js にあり、ここは選ぶ画面とURLだけを受け持つ。
(function installOriginTaskConditions(root) {
  'use strict';
  const core = root.WorkBoardTaskFilterCore;
  if (!core || root.WorkBoardOriginTaskConditions) return;

  const plan = root.WorkBoardProjectCore;
  const { ME, NONE, LISTS, DATES, PRESETS } = core, SEARCH_FROM = 12, HASH = '#tasks';
  const css = `
.condition-bar{display:flex;flex:0 1 auto;flex-wrap:wrap;align-items:center;gap:7px;min-width:0}
.condition-below{flex:1 1 100%;min-width:0}
.condition-add,.condition-tool{display:inline-flex;align-items:center;gap:6px;min-height:44px;padding:6px 12px;border:1px solid var(--line);border-radius:9px;background:var(--paper);color:var(--ink-soft);font-size:12px;font-weight:650}
.condition-add:hover,.condition-tool:hover{border-color:var(--accent);color:var(--accent-dark)}
.condition-add[aria-expanded=true]{border-color:var(--accent);background:var(--accent-bg);color:var(--accent-dark)}
.condition-chip{display:inline-flex;align-items:stretch;max-width:100%;min-height:44px;border:1px solid var(--accent);border-radius:9px;background:var(--accent-bg);color:var(--accent-dark);font-size:12px;overflow:hidden}
.condition-chip button{border:0;background:transparent;color:inherit}
.condition-chip button:first-child{min-width:0;padding:5px 2px 5px 12px;text-align:left;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.condition-chip b{font-weight:700}
.condition-chip button:last-child{display:grid;place-items:center;flex:none;width:44px}
.condition-chip button:hover{background:color-mix(in srgb,var(--accent) 12%,transparent)}
.condition-chip button:focus-visible{outline-offset:-3px}
.condition-panel{display:grid;grid-template-columns:172px minmax(0,1fr);margin:0 0 12px;border:1px solid var(--line);border-radius:12px;background:var(--paper);overflow:hidden}
.condition-fields{display:grid;align-content:start;padding:7px;border-right:1px solid var(--line);background:var(--bg)}
.condition-fields button{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:44px;padding:5px 11px;border:0;border-radius:7px;background:transparent;color:var(--ink-soft);font-size:13px;text-align:left;white-space:nowrap}
.condition-fields button:hover{background:var(--hover)}
.condition-fields button[aria-pressed=true]{background:var(--accent-bg);color:var(--accent-dark);font-weight:700}
.condition-fields small{font-variant-numeric:tabular-nums}
.condition-body{display:grid;grid-template-rows:auto minmax(0,1fr) auto;min-width:0;padding:14px 16px;gap:10px}
.condition-head{display:flex;flex-wrap:wrap;align-items:center;gap:6px 14px}
.condition-head h2{margin:0;font-size:14px}
.condition-head p{margin:0;font-size:12px;color:var(--muted)}
.condition-options{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));align-content:start;gap:0 12px;max-height:352px;margin:0;padding:0;border:0;overflow-y:auto}
.condition-options label{display:flex;align-items:center;gap:9px;min-height:44px;min-width:0;padding:4px 6px;border-radius:7px;color:var(--ink);font-size:13px;line-height:1.4;cursor:pointer}
.condition-options label:hover{background:var(--hover)}
.condition-options label span{min-width:0;overflow-wrap:anywhere}
.condition-options input{flex:none;width:18px;height:18px;margin:0;accent-color:var(--accent)}
.condition-options label:has(input:focus-visible){outline:2px solid var(--origin-focus-ring);outline-offset:-2px}
.condition-range{display:flex;flex-wrap:wrap;align-items:end;gap:10px;padding-top:10px;border-top:1px solid var(--line-soft)}
.condition-range label{display:grid;gap:5px;font-size:12px;color:var(--ink-soft)}
.condition-foot{display:flex;justify-content:flex-end;gap:8px}
.condition-missing{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;margin:0 0 10px;padding:9px 13px;border-radius:9px;background:var(--warn-bg);color:var(--warn);font-size:13px;line-height:1.6}
.condition-missing button{min-height:44px;padding:4px 0;border:0;background:none;color:inherit;font-weight:700;text-decoration:underline;text-underline-offset:3px}
@media(min-width:771px) and (pointer:fine){.condition-fields button,.condition-options label{min-height:36px}}
@media(max-width:770px){
.condition-panel{grid-template-columns:minmax(0,1fr)}
.condition-fields{display:flex;overflow-x:auto;border-right:0;border-bottom:1px solid var(--line)}
.condition-fields button{flex:none}
.condition-body{padding:12px}
.condition-options{grid-template-columns:repeat(2,minmax(0,1fr));max-height:308px}
.condition-options[data-field=milestone],.condition-options[data-field=project],.condition-options[data-field=requester],.condition-options[data-field=field]{grid-template-columns:minmax(0,1fr)}
}`;

  function create({ mount, esc, icon, dateControl, getData, getSnapshot, today, onChange }) {
    let filter = core.normalize(null), open = '', scroll = 0, cache = null, rangeDraft = null;
    const me = () => getSnapshot().currentUser;
    const isDate = key => DATES.some(field => field.key === key);
    const projects = () => getSnapshot().projects || [];
    const milestones = () => projects().flatMap(project => Object.entries(project.milestones || {})
      .map(([id, item]) => ({ id, name: `${project.name} / ${item.name}`, project: project.id })));

    // 選択・複数選択・チェックの項目だけを条件にできる。文字や数字は、検索の言葉で探す。
    function fieldChoices(every = false) {
      const seen = new Map();
      for (const project of projects()) for (const field of plan.fieldList(project).filter(plan.isChoice)) for (const item of field.type === 'check' ? ['はい'] : field.options)
        if (every || !filter.project || filter.project.includes(project.id) || filter.field?.includes(`${field.id}:${item}`)) seen.set(`${field.id}:${item}`, { value: `${field.id}:${item}`, label: `${field.name}：${item}` });
      return [...seen.values()];
    }

    function name(key, value) {
      if (key === 'project') return projects().find(item => item.id === value)?.name || '削除されたプロジェクト';
      if (key === 'milestone') return milestones().find(item => item.id === value)?.name || '削除されたマイルストーン';
      if (key === 'field') return fieldChoices().find(item => item.value === value)?.label || fieldChoices(true).find(item => item.value === value)?.label || '消した項目';
      return key === 'assignee' && value === me() ? '自分' : value;
    }
    // 選べる値。いまの設定に無くても、タスクで使われている値は残す。
    function options(key) {
      const { statuses, assignees, categories } = getSnapshot(), tasks = getData().tasks;
      const used = of => [...new Set(tasks.map(of).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ja'));
      const plain = list => [...new Set(list)].map(value => ({ value, label: value })), none = { value: NONE, label: LISTS.find(field => field.key === key)?.empty };
      switch (key) {
        case 'status': return plain([...statuses, ...used(task => task.status)]);
        case 'priority': return plain(['緊急', '高', '中', '低']);
        case 'assignee': return [{ value: ME, label: '自分' }, ...plain([...assignees, ...used(task => task.assignee)]).filter(item => item.value !== me() && item.value !== '自分'), none];
        case 'category': return [...plain([...categories, ...used(task => task.category)]), none];
        case 'requester': return [...plain(used(task => task.requester)), none];
        case 'field': return fieldChoices();
        case 'project': return [...projects().map(item => ({ value: item.id, label: item.name + (item.archived ? '（アーカイブ）' : '') })), none];
        default: return [...milestones().filter(item => !filter.project || filter.project.includes(item.project)).map(item => ({ value: item.id, label: item.name })), none];
      }
    }
    // 読み込みが済むまでは「無くなった条件」と決めつけない。
    function current() {
      const data = getData();
      if (cache?.filter === filter && cache.data === data.tasks) return cache;
      return cache = { filter, data: data.tasks, ...check(filter) };
    }
    // 今のボードに無い分類や担当者を外した条件（active）と、外したもの（missing）。
    let known = null, knownFor = null;
    function check(value) {
      const data = getData();
      if (knownFor !== data.tasks) { knownFor = data.tasks; known = knownValues(data); }
      const { filter: active, missing } = core.prune(value, known);
      return { active, missing };
    }
    function knownValues(data) {
      const result = data.tasks.length ? Object.fromEntries(['status', 'assignee', 'category', 'project', 'milestone', 'field'].map(key =>
        [key, new Set(key === 'milestone' ? milestones().map(item => item.id) : (key === 'field' ? fieldChoices(true) : options(key)).map(item => item.value))])) : {};
      result.assignee?.add(me());
      return result;
    }
    // 画面・件数・保存した条件で同じ判定を使う。無くなった条件は外して数える。
    const tester = (value, unstarted = false) => core.tester(check(value).active, { today: today(), me: me(), unstarted });
    const status = () => filter.status?.length === 1 ? filter.status[0] : '';

    function assign(next, { silent = false } = {}) {
      const { words, scope, ...rest } = next, value = core.normalize(rest);
      if (core.same(value, filter)) return false;
      const change = () => { filter = value; rangeDraft = null; };
      if (silent) change(); else onChange(change);
      return true;
    }
    const without = key => { const { [key]: _, ...rest } = filter; return rest; };

    // ---- 表示 ----
    function chips() {
      return core.describe(current().active, name).map(({ key, label, text }) => `<span class="condition-chip"><button type="button" data-action="condition-open" data-value="${key}" title="${esc(`${label}：${text}`)}"><b>${label}</b> ${esc(text)}</button><button type="button" data-action="condition-remove" data-value="${key}" aria-label="条件「${esc(label)}」を外す">${icon('close', 14)}</button></span>`).join('');
    }
    function missingMarkup() {
      const { missing } = current();
      if (!missing.length) return '';
      const labels = [...new Set(missing.map(item => `${item.label}${['project', 'milestone', 'field'].includes(item.key) ? '' : `「${item.value}」`}`))];
      return `<p class="condition-missing" role="status"><span>${esc(labels.join('、'))}は、今のボードに無いため条件から外して表示しています。</span><button type="button" data-action="condition-missing-clear">この条件を消す</button></p>`;
    }
    function panel() {
      if (!open) return '';
      const field = [...LISTS, ...DATES].find(item => item.key === open), chosen = filter[open];
      const fields = [...LISTS, ...DATES].filter(({ key }) => key !== 'field' || filter.field || fieldChoices().length).map(({ key, label }) => `<button type="button" data-action="condition-field" data-value="${key}" aria-pressed="${key === open}">${label}${filter[key] ? `<small aria-label="選択中">${Array.isArray(filter[key]) ? filter[key].length : '●'}</small>` : ''}</button>`).join('');
      let body = '';
      if (isDate(open)) {
        body = `<fieldset class="condition-options" data-field="${open}" aria-label="${field.label}の期間">${field.presets.map(value => `<label><input type="radio" name="conditionPreset" id="condition-${open}-${value}" data-condition-preset="${value}" ${chosen?.preset === value ? 'checked' : ''}><span>${PRESETS[value]}</span></label>`).join('')}</fieldset>
<form class="condition-range" data-condition-range><label>開始日${dateControl('from', rangeDraft?.from ?? chosen?.from ?? '')}</label><label>終了日${dateControl('to', rangeDraft?.to ?? chosen?.to ?? '')}</label><button class="secondary-button">この期間で絞る</button></form>`;
      } else {
        const list = options(open), picked = new Set((chosen || []).map(value => open === 'assignee' && value === me() ? ME : value));
        body = `<fieldset class="condition-options" data-field="${open}" aria-label="${field.label}">${list.map(({ value, label }, index) => `<label data-label="${esc(label)}"><input type="checkbox" id="condition-${open}-${index}" data-condition-value="${esc(value)}" ${picked.has(value) ? 'checked' : ''}><span>${esc(label)}</span></label>`).join('')}</fieldset>`;
        if (list.length > SEARCH_FROM) body = `<input type="search" id="conditionSearch" placeholder="${field.label}の候補を絞る" aria-label="${field.label}の候補を絞る" autocomplete="off">${body}`;
      }
      return `<section class="condition-panel" id="taskConditionPanel" aria-label="くわしい条件"><div class="condition-fields" role="group" aria-label="条件の種類" data-origin-scroll-key="condition-fields">${fields}</div>
<div class="condition-body"><div class="condition-head"><h2>${field.label}</h2><p>${isDate(open) ? '期間を1つ選びます。' : open === 'field' ? '同じ項目の中はどれか、別の項目どうしは両方に当てはまるタスクを表示します。' : '複数選ぶと、どれかに当てはまるタスクを表示します。'}</p></div><div>${body}</div>
<div class="condition-foot">${chosen ? `<button type="button" class="secondary-button" data-action="condition-remove" data-value="${open}">${field.label}の条件を外す</button>` : ''}<button type="button" class="secondary-button" data-action="condition-close">閉じる</button></div></div></section>`;
    }
    const markup = (extra = '') => `<div class="condition-bar" role="group" aria-label="くわしい条件">${chips()}<button type="button" class="condition-add" id="taskConditionAdd" data-action="condition-open" data-value="" aria-expanded="${Boolean(open)}" aria-controls="taskConditionPanel">${icon('plus', 15)} 条件を追加</button>${extra}</div>`;
    const panelMarkup = () => { const body = missingMarkup() + panel(); return body ? `<div class="condition-below">${body}</div>` : ''; };

    // ---- 操作 ----
    const focus = selector => mount.querySelector(selector)?.focus({ preventScroll: true });
    function action(element, refresh) {
      const { action: command, value } = element.dataset;
      if (command === 'condition-open') {
        open = value ? value : open ? '' : 'status';
        refresh();
        focus(open ? `#taskConditionPanel [data-action="condition-field"][data-value="${open}"]` : '#taskConditionAdd');
      } else if (command === 'condition-field') { open = value; scroll = 0; rangeDraft = null; refresh(); }
      else if (command === 'condition-close') { open = ''; refresh(); focus('#taskConditionAdd'); }
      else if (command === 'condition-remove') { assign(without(value)); focus('#taskConditionAdd'); }
      else if (command === 'condition-missing-clear') { assign(current().active); focus('#taskConditionAdd'); }
    }
    function change(target) {
      if (target.dataset?.conditionPreset) return assign({ ...filter, [open]: { preset: target.dataset.conditionPreset } });
      if (target.dataset?.conditionValue === undefined) return false;
      const value = target.dataset.conditionValue, list = (filter[open] || []).filter(item => item !== value && !(value === ME && item === me()));
      return assign({ ...filter, [open]: target.checked ? [...list, value] : list });
    }
    mount.addEventListener('change', event => { keepRange(event.target); change(event.target); });
    mount.addEventListener('submit', event => {
      const form = event.target.closest?.('[data-condition-range]');
      if (!form) return;
      event.preventDefault(); event.stopImmediatePropagation();
      const values = new FormData(form);
      assign({ ...filter, [open]: { from: String(values.get('from') || ''), to: String(values.get('to') || '') } });
    }, true);
    // 他の端末の更新で描き直しても、入力途中の期間を失わないように控える。
    const keepRange = target => { const form = target.closest?.('[data-condition-range]'); if (form) rangeDraft = Object.fromEntries(new FormData(form)); };
    mount.addEventListener('input', event => {
      keepRange(event.target);
      if (event.target.id !== 'conditionSearch') return;
      const matches = root.WorkBoardSearchText.matcher(event.target.value);
      for (const label of mount.querySelectorAll('.condition-options [data-label]')) label.hidden = !matches(label.dataset.label);
    });
    mount.addEventListener('scroll', event => { if (event.target.matches?.('.condition-options')) scroll = event.target.scrollTop; }, true);
    mount.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || event.isComposing || !event.target.closest?.('#taskConditionPanel')) return;
      event.preventDefault(); event.stopPropagation();
      mount.querySelector('#taskConditionPanel [data-action="condition-close"]')?.click();
    });
    function afterRender() { const box = mount.querySelector('.condition-options'); if (box) box.scrollTop = scroll; }

    // ---- 画面のURL ----
    // 名前などを含むため、サーバーへ送られない「#」の後ろに置く。
    const readUrl = () => root.location.hash === HASH || root.location.hash.startsWith(`${HASH}?`) ? core.decode(root.location.hash.slice(HASH.length + 1)) : null;
    // 条件を変えたときは「戻る」で前の条件へ戻れるようにする。文字の入力は1文字ごとに履歴を増やさない。
    function writeUrl(value, { steps = false } = {}) {
      const encoded = value ? core.encode(value) : '', hash = encoded ? `${HASH}?${encoded}` : '';
      if (root.location.hash === hash) return;
      const url = `${root.location.pathname}${root.location.search}${hash}`;
      const push = steps && !core.same({ ...readUrl(), words: '' }, { ...value, words: '' });
      const state = root.history.state;
      root.history[push ? 'pushState' : 'replaceState'](push && state?.board ? { ...state, board: { ...state.board, doubled: false } } : state, '', url);
    }

    return Object.freeze({
      get: () => filter, active: () => current().active, count: () => core.count(filter), status, tester, check, set: assign, markup, panelMarkup, action, afterRender, readUrl, writeUrl, name,
      isOpen: () => Boolean(open), close() { open = ''; }, clear() { filter = core.normalize(null); open = ''; }
    });
  }

  root.WorkBoardOriginTaskConditions = Object.freeze({ css, create });
})(window);
