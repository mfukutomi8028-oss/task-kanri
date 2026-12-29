// プロジェクトごとの「状態」と「追加の項目」。設定の画面、タスクの編集と詳細に出す入力欄、状態の移し先を尋ねる確認を受け持つ。
// 決まりは project-core.js、保存は workspace-projects.js（project.statuses / project.save）にある。
(function installOriginProjectSetup(root) {
  'use strict';
  const core = root.WorkBoardProjectCore;
  if (!core || root.WorkBoardOriginProjectSetup) return;

  const DAY = 86400000;
  const css = `
.project-panel .setup-list{margin-top:14px}
.setup-list{list-style:none;margin:14px 0 0;padding:0;border-top:1px solid var(--line-soft)}
.setup-list>li{display:flex;flex-wrap:wrap;align-items:center;gap:8px;min-height:56px;padding:6px 0;border-bottom:1px solid var(--line-soft)}
.setup-list .is-fixed{color:var(--muted);font-size:13px}
.setup-list .setup-name{flex:1 1 200px;min-width:0;display:flex;align-items:center;gap:9px;font-size:14px;overflow-wrap:anywhere}
.setup-list .setup-name input{flex:1;min-width:0}
.setup-list :is(input,select),.setup-moves select,.setup-form :is(input,select,textarea){min-height:44px;padding:8px 11px;border:1px solid var(--line);border-radius:9px;background:var(--paper);color:var(--ink);font:inherit;font-size:14px}
.setup-buttons{display:flex;gap:4px}
.setup-buttons button{min-width:44px;min-height:44px;padding:4px 10px;border:1px solid var(--line);border-radius:9px;background:transparent;color:var(--ink-soft);font-size:12px;font-weight:650}
.setup-buttons button:hover{border-color:var(--accent);color:var(--accent-dark)}
.setup-buttons button:disabled{opacity:.4;cursor:default}
.setup-buttons .is-danger{color:var(--red)}
.setup-moves{display:grid;gap:10px;margin-top:14px;padding:14px 16px;border-radius:10px;background:var(--warn-bg);color:var(--warn)}
.setup-moves label{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;font-size:13px;font-weight:650}
.setup-moves select{color:var(--ink)}
.setup-form{display:grid;gap:14px;max-width:640px;margin-top:14px;padding:16px;border:1px solid var(--line);border-radius:10px}
.setup-form label{display:grid;gap:6px;font-size:13px;font-weight:650;color:var(--ink-soft)}
.setup-form textarea{min-height:120px;line-height:1.7;resize:vertical}
.setup-form .setup-check{display:flex;align-items:center;gap:9px;min-height:44px}
.setup-form .setup-check input{width:20px;height:20px;min-height:0;accent-color:var(--accent)}
.setup-note{color:var(--muted);font-size:12px;font-weight:400}
.extra-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr));gap:14px;grid-column:1/-1;margin-top:4px;padding-top:16px;border-top:1px solid var(--line-soft)}
.extra-fields>h4{grid-column:1/-1;margin:0;font-size:14px}
.extra-fields .is-wide{grid-column:1/-1}
.extra-fields .extra-choices{display:flex;flex-wrap:wrap;gap:0 18px;margin:0;padding:0;border:0;min-width:0}
.extra-fields .extra-choices legend{padding:0;font-size:13px;font-weight:650;color:var(--ink-soft)}
.extra-fields .extra-choices label{display:flex;align-items:center;gap:9px;min-height:44px;font-size:14px}
.extra-fields .extra-choices input{width:20px;height:20px;min-height:0;margin:0;accent-color:var(--accent)}
.extra-required{color:var(--red);font-size:12px}
.extra-values{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,140px),1fr));gap:12px 20px;margin:0}
.extra-values dt{font-size:12px;color:var(--muted)}
.extra-values dd{margin:3px 0 0;font-size:14px;line-height:1.7;overflow-wrap:anywhere}
.extra-values .is-wide{grid-column:1/-1}.extra-values .is-wide dd{white-space:pre-wrap}
.extra-values .is-empty{color:var(--muted)}
.status-ask{width:min(520px,calc(100vw - 28px));max-height:calc(100dvh - 40px);padding:0;border:1px solid var(--line);border-radius:14px;background:var(--paper);color:var(--ink);overflow:auto}
.status-ask::backdrop{background:rgba(20,28,48,.45)}
.status-ask form{display:grid;gap:14px;padding:22px}
.status-ask h2{margin:0;font-size:18px}.status-ask p{margin:0;font-size:14px;line-height:1.75;color:var(--ink-soft)}
.status-ask label{display:grid;gap:6px;font-size:13px;font-weight:650}
.status-ask select{min-height:44px;padding:8px 11px;border:1px solid var(--line);border-radius:9px;background:var(--paper);color:var(--ink);font:inherit}
.status-ask footer{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px}`;

  function create({ mount, esc, icon, dateControl, getData, getSnapshot, write, refresh }) {
    // rows の from は、いま保存されている名前。空なら新しく足した状態。
    let states = null, error = '', fieldForm = null, fieldError = '';
    const option = (value, label, chosen) => `<option value="${esc(value)}" ${value === chosen ? 'selected' : ''}>${esc(label)}</option>`;
    const dot = color => `<i class="project-dot" style="--p:var(--p-${color})"></i>`;
    const usage = project => getData().tasks.filter(task => task.projectId === project.id).reduce((map, task) => map.set(task.status, (map.get(task.status) || 0) + 1), new Map());
    const inner = names => names.filter(name => name !== core.FIRST_STATUS && name !== core.DONE_STATUS);

    // ---- 状態 --------------------------------------------------------------
    function openStates(project, reset = false) {
      const common = inner(getSnapshot().management?.statuses || getSnapshot().commonStatuses || []).slice(0, core.LIMITS.statuses);
      const colors = ['indigo', 'amber', 'slate', 'teal', 'purple', 'orange', 'rose', 'green'];
      states = { projectId: project.id, moves: {}, reset, rows: reset ? [] : project.statuses.length
        ? project.statuses.map(item => ({ from: item.name, ...item })) : common.map((name, index) => ({ from: name, name, color: colors[index % colors.length] })) };
      error = '';
    }
    const nextNames = () => states.reset ? getSnapshot().management?.statuses || getSnapshot().commonStatuses
      : [core.FIRST_STATUS, ...states.rows.map(row => row.name.trim()).filter(Boolean), core.DONE_STATUS];
    const moveOptions = name => option('', '選んでください', states.moves[name] || '')
      + nextNames().filter(target => target !== core.DONE_STATUS).map(target => option(target, target, states.moves[name])).join('');
    // 使われているのに、一覧から無くなる状態。名前を変えただけのものは、自動で新しい名前へ移す。
    function leaving(project) {
      const names = nextNames(), renamed = new Set(states.rows.map(row => row.from));
      return [...usage(project)].filter(([name]) => !names.includes(name) && !(renamed.has(name) && !states.reset));
    }
    function statusMarkup(project) {
      if (states?.projectId !== project.id) states = null;
      const custom = project.statuses.length > 0;
      if (!states) {
        const names = core.statusNames(project);
        return `<section class="project-panel" id="projectStatuses"><h2>状態</h2><p class="project-note" style="margin:6px 0 12px">${custom ? 'このプロジェクトだけの状態を使っています。' : '共通の状態を使っています。「見積中」「業者対応中」など、このプロジェクトだけの状態も決められます。'}</p>
${custom ? `<ol class="setup-list" style="margin-bottom:14px">${names.map(name => `<li><span class="setup-name">${dot(core.statusColor(project, name))}${esc(name)}</span></li>`).join('')}</ol>` : ''}<div class="project-actions"><button type="button" class="secondary-button" data-action="setup-states-open">${custom ? '状態を変更' : 'このプロジェクトの状態を決める'}</button>${custom ? '<button type="button" class="text-button" data-action="setup-states-reset">共通の状態に戻す</button>' : ''}</div></section>`;
      }
      const lost = leaving(project);
      const fixed = (name, note) => `<li><span class="setup-name">${dot(name === core.DONE_STATUS ? 'green' : 'slate')}${name}</span><span class="is-fixed">${note}</span></li>`;
      const rows = states.reset ? '' : `<ol class="setup-list">${fixed(core.FIRST_STATUS, '最初の状態（固定）')}${states.rows.map((row, index) => `<li><span class="setup-name">${dot(row.color)}<input id="setupState-${index}" data-setup-state="${index}" maxlength="${core.LIMITS.statusName}" value="${esc(row.name)}" aria-label="${index + 1}番目の状態の名前" placeholder="状態の名前"></span>
<select id="setupStateColor-${index}" data-setup-color="${index}" aria-label="${esc(row.name || '新しい状態')}の色">${core.COLORS.map(color => option(color, core.COLOR_NAMES[color], row.color)).join('')}</select>
<span class="setup-buttons"><button type="button" id="setupStateUp-${index}" data-action="setup-state-up" data-value="${index}" ${index ? '' : 'disabled'} aria-label="${esc(row.name)}を上へ">上へ</button><button type="button" id="setupStateDown-${index}" data-action="setup-state-down" data-value="${index}" ${index < states.rows.length - 1 ? '' : 'disabled'} aria-label="${esc(row.name)}を下へ">下へ</button><button type="button" class="is-danger" data-action="setup-state-remove" data-value="${index}" aria-label="${esc(row.name)}を外す">外す</button></span></li>`).join('')}${fixed(core.DONE_STATUS, '最後の状態（固定）')}</ol>
<div class="project-actions" style="margin-top:12px"><button type="button" class="secondary-button" data-action="setup-state-add" ${states.rows.length >= core.LIMITS.statuses ? 'disabled' : ''}>${icon('plus', 16)} 状態を足す</button><span class="project-note">間に${core.LIMITS.statuses}個まで</span></div>`;
      return `<section class="project-panel" id="projectStatuses"><h2>${states.reset ? '共通の状態に戻す' : '状態'}</h2>${states.reset ? '<p class="project-note" style="margin-top:6px">このプロジェクトだけの状態をやめて、共通の状態を使います。</p>' : ''}${rows}
${lost.length ? `<div class="setup-moves" role="group" aria-label="タスクの移し先"><strong>無くなる状態を使っているタスクがあります。移す先を選んでください。</strong>${lost.map(([name, count], index) => `<label>「${esc(name)}」の${count}件を<select id="setupMove-${index}" data-setup-move="${esc(name)}">${moveOptions(name)}</select>へ</label>`).join('')}</div>` : ''}
${error ? `<p class="project-error" role="alert" style="margin-top:12px">${esc(error)}</p>` : ''}<div class="project-actions" style="margin-top:16px"><button type="button" class="primary-button" data-action="setup-states-save">${states.reset ? '共通の状態に戻す' : '状態を保存'}</button><button type="button" class="secondary-button" data-action="setup-states-cancel">やめる</button>${!states.reset && usage(project).size ? '<span class="project-note">名前を変えると、使っているタスクの状態も一緒に変わります。</span>' : ''}</div></section>`;
    }
    async function saveStates(project) {
      const rows = states.rows.map(row => ({ ...row, name: row.name.normalize('NFKC').trim() })), names = rows.map(row => core.same(row.name));
      const lost = leaving(project), moves = {};
      if (!states.reset && !rows.length) error = '状態を1つ以上足してください。共通の状態を使うときは「やめる」を押し、「共通の状態に戻す」を選びます。';
      else if (names.some(name => !name)) error = '名前が空の状態があります。';
      else if (new Set([...names, core.same(core.FIRST_STATUS), core.same(core.DONE_STATUS)]).size !== names.length + 2) error = '同じ名前の状態があります。';
      else if (lost.some(([name]) => !nextNames().includes(states.moves[name]))) error = '移す先を選んでください。';
      else {
        for (const row of states.reset ? [] : rows) if (row.from && row.from !== row.name) moves[row.from] = row.name;
        for (const [name] of lost) moves[name] = states.moves[name];
        const result = await write({ type: 'project.statuses', id: project.id, revision: project.revision, moves,
          statuses: states.reset ? [] : rows.map(({ name, color }) => ({ name, color })) }, states.reset ? '共通の状態に戻しました' : '状態を保存しました');
        if (result) states = null;
      }
      refresh();
    }

    // ---- 追加の項目の定義 ---------------------------------------------------
    function fieldMarkup(project) {
      const list = core.fieldList(project), removed = core.removedFields(project, Date.now());
      if (fieldForm && fieldForm.projectId !== project.id) fieldForm = null;
      const rows = list.map((field, index) => fieldForm?.id === field.id ? `<li style="display:block">${formMarkup()}</li>`
        : `<li><span class="setup-name"><span>${esc(field.name)}${field.required ? ' <span class="extra-required">必須</span>' : ''}<br><small class="setup-note">${core.FIELD_TYPES[field.type]}${field.options.length ? `：${esc(field.options.join('、'))}` : ''}</small></span></span>
<span class="setup-buttons"><button type="button" id="setupFieldUp-${index}" data-action="setup-field-up" data-id="${esc(field.id)}" ${index ? '' : 'disabled'} aria-label="${esc(field.name)}を上へ">上へ</button><button type="button" id="setupFieldDown-${index}" data-action="setup-field-down" data-id="${esc(field.id)}" ${index < list.length - 1 ? '' : 'disabled'} aria-label="${esc(field.name)}を下へ">下へ</button><button type="button" data-action="setup-field-edit" data-id="${esc(field.id)}" aria-label="${esc(field.name)}を編集">編集</button><button type="button" class="is-danger" data-action="setup-field-remove" data-id="${esc(field.id)}" aria-label="${esc(field.name)}を消す">消す</button></span></li>`).join('');
      return `<section class="project-panel" id="projectFields"><h2>追加の項目</h2><p class="project-note" style="margin-top:6px">「機器番号」「設置場所」「費用」など、このプロジェクトのタスクに必要な欄を${core.LIMITS.fields}個まで足せます。</p>
${rows ? `<ul class="setup-list">${rows}</ul>` : ''}${fieldForm && !fieldForm.id ? formMarkup() : fieldForm ? '' : `<div class="project-actions" style="margin-top:14px"><button type="button" class="secondary-button" data-action="setup-field-edit" data-id="" ${list.length >= core.LIMITS.fields ? 'disabled' : ''}>${icon('plus', 16)} 項目を足す</button></div>`}
${!fieldForm && fieldError ? `<p class="project-error" role="alert" style="margin-top:12px">${esc(fieldError)}</p>` : ''}
${removed.length ? `<details class="project-stored"><summary>消した項目（${removed.length}件）</summary><ul class="setup-list" style="margin-top:0">${removed.map(field => `<li><span class="setup-name">${esc(field.name)}</span><span class="is-fixed">あと${Math.max(1, Math.ceil(core.LIMITS.fieldRestoreDays - (Date.now() - field.deletedAt) / DAY))}日戻せます</span><span class="setup-buttons"><button type="button" data-action="setup-field-restore" data-id="${esc(field.id)}">戻す</button></span></li>`).join('')}</ul></details>` : ''}</section>`;
    }
    function formMarkup() {
      const { id, name, type, options, required } = fieldForm, choices = ['select', 'multi'].includes(type);
      return `<form class="setup-form" data-setup-form><label>項目の名前<input id="setupFieldName" name="name" maxlength="${core.LIMITS.fieldName}" value="${esc(name)}" required></label>
<label>種類<select id="setupFieldType" name="type" ${id ? 'disabled' : ''}>${Object.entries(core.FIELD_TYPES).map(([value, label]) => option(value, label, type)).join('')}</select>${id ? '<span class="setup-note">入力した値を守るため、あとから種類は変えられません。</span>' : ''}</label>
${choices ? `<label>選択肢（1行に1つ、${core.LIMITS.fieldOptions}個まで）<textarea id="setupFieldOptions" name="options">${esc(options)}</textarea></label>` : ''}
<label class="setup-check"><input type="checkbox" id="setupFieldRequired" name="required" ${required ? 'checked' : ''}>必須にする（タスクを保存するときに確かめます）</label>
${fieldError ? `<p class="project-error" role="alert">${esc(fieldError)}</p>` : ''}<div class="project-actions"><button class="primary-button">${id ? '保存' : '足す'}</button><button type="button" class="secondary-button" data-action="setup-field-cancel">やめる</button></div></form>`;
    }
    const saveFields = (project, fields, label) => write({ type: 'project.save', id: project.id, revision: project.revision, values: { fields } }, label);
    async function submitField(project) {
      const { id, name, type, options, required } = fieldForm, active = core.fieldList(project);
      const list = [...new Set(options.split(/\r?\n/).map(line => line.trim()).filter(Boolean))];
      if (!name.trim()) fieldError = '項目の名前を入力してください。';
      else if (active.some(field => field.id !== id && core.same(field.name) === core.same(name))) fieldError = '同じ名前の項目があります。';
      else if (['select', 'multi'].includes(type) && !list.length) fieldError = '選択肢を1つ以上入力してください。';
      else if (list.length > core.LIMITS.fieldOptions || list.some(item => item.length > core.LIMITS.optionName)) fieldError = `選択肢は${core.LIMITS.fieldOptions}個まで、1つ${core.LIMITS.optionName}文字以内にしてください。`;
      else {
        const target = id || `f-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, before = project.fields[target];
        const order = before?.order ?? Math.max(-1, ...active.map(field => field.order)) + 1;
        if (await saveFields(project, { ...project.fields, [target]: { name: name.trim(), type, options: list, required, order, deletedAt: 0 } }, '項目を保存しました')) { fieldForm = null; fieldError = ''; }
      }
      refresh();
    }

    // ---- 操作 --------------------------------------------------------------
    const swap = (list, index, step) => { const next = [...list]; [next[index], next[index + step]] = [next[index + step], next[index]]; return next; };
    const focus = selector => mount.querySelector(selector)?.focus({ preventScroll: true });
    async function action(element, project) {
      const { action: name, id, value } = element.dataset, index = Number(value);
      if (name === 'setup-states-open') { openStates(project); refresh(); return focus('#setupState-0'); }
      if (name === 'setup-states-reset') { openStates(project, true); return refresh(); }
      if (name === 'setup-states-cancel') { states = null; error = ''; return refresh(); }
      if (name === 'setup-states-save') return saveStates(project);
      if (name === 'setup-state-add') { states.rows.push({ from: '', name: '', color: core.COLORS[states.rows.length % core.COLORS.length] }); refresh(); return focus(`#setupState-${states.rows.length - 1}`); }
      if (name === 'setup-state-remove') { states.rows.splice(index, 1); refresh(); return focus('[data-action="setup-state-add"]'); }
      if (name === 'setup-state-up' || name === 'setup-state-down') { states.rows = swap(states.rows, index, name.endsWith('up') ? -1 : 1); return refresh(); }
      if (name === 'setup-field-cancel') { fieldForm = null; fieldError = ''; return refresh(); }
      if (name === 'setup-field-edit') {
        const field = project.fields[id];
        fieldForm = { projectId: project.id, id, name: field?.name || '', type: field?.type || 'text', options: (field?.options || []).join('\n'), required: Boolean(field?.required) };
        fieldError = ''; refresh(); return focus('#setupFieldName');
      }
      const list = core.fieldList(project), at = list.findIndex(field => field.id === id);
      if (name === 'setup-field-up' || name === 'setup-field-down') {
        const next = swap(list, at, name.endsWith('up') ? -1 : 1), fields = { ...project.fields };
        next.forEach((field, order) => { fields[field.id] = { ...fields[field.id], order }; });
        await saveFields(project, fields, '順番を変えました');
        return refresh();
      }
      if (name === 'setup-field-remove') {
        if (!root.confirm(`項目「${list[at].name}」を消しますか？\nタスクに入力した値は見えなくなります。${core.LIMITS.fieldRestoreDays}日以内なら、値ごと戻せます。`)) return;
        await saveFields(project, { ...project.fields, [id]: { ...project.fields[id], deletedAt: Date.now() } }, '項目を消しました');
        return refresh();
      }
      if (name === 'setup-field-restore') {
        const field = project.fields[id];
        fieldError = list.length >= core.LIMITS.fields ? `項目は${core.LIMITS.fields}個までです。ほかの項目を消してから戻してください。`
          : list.some(item => core.same(item.name) === core.same(field.name)) ? `「${field.name}」という項目がすでにあります。名前を変えてから戻してください。` : '';
        if (!fieldError) await saveFields(project, { ...project.fields, [id]: { ...field, deletedAt: 0, order: Math.max(-1, ...list.map(item => item.order)) + 1 } }, '項目を戻しました');
        refresh();
      }
    }
    mount.addEventListener('input', event => {
      const target = event.target;
      if (target.dataset?.setupState !== undefined && states) {
        const row = states.rows[Number(target.dataset.setupState)], before = row.name;
        row.name = target.value;
        for (const [from, to] of Object.entries(states.moves)) if (to === before && before) states.moves[from] = row.name;
        // 描き直すと、入力のすぐ後に押したボタンが効かなくなる。移し先の候補だけをその場で直す。
        for (const select of mount.querySelectorAll('[data-setup-move]')) select.innerHTML = moveOptions(select.dataset.setupMove);
      }
      if (fieldForm && target.closest?.('[data-setup-form]')) fieldForm[target.name] = target.type === 'checkbox' ? target.checked : target.value;
    });
    mount.addEventListener('change', event => {
      const { setupColor, setupMove } = event.target.dataset || {};
      if (states && setupColor !== undefined) states.rows[Number(setupColor)].color = event.target.value;
      if (states && setupMove !== undefined) states.moves[setupMove] = event.target.value;
      if (states && [setupColor, setupMove].some(value => value !== undefined)) refresh();
      if (fieldForm && event.target.id === 'setupFieldType') refresh();
    });

    // ---- タスクの編集と詳細 -------------------------------------------------
    const nameOf = field => `field:${field.id}`;
    function inputs(project, values = {}, heading = '追加の項目') {
      const list = core.fieldList(project);
      if (!list.length) return '';
      const label = field => `${esc(field.name)}${field.required ? ' <span class="extra-required">必須</span>' : ''}`;
      return `<div class="extra-fields" data-extra-fields>${heading ? `<h4>${heading}</h4>` : ''}${list.map(field => {
        const value = values[field.id], name = esc(nameOf(field)), need = field.required ? 'required' : '';
        if (field.type === 'multi' || field.type === 'check') {
          const chosen = field.type === 'multi' ? value || [] : [], options = field.type === 'multi' ? [...new Set([...field.options, ...chosen])] : ['はい'];
          return `<fieldset class="extra-choices ${field.type === 'multi' ? 'is-wide' : ''}"><legend>${label(field)}</legend>${options.map(item => `<label><input type="checkbox" name="${name}" value="${esc(field.type === 'check' ? 'true' : item)}" ${field.type === 'check' ? value ? 'checked' : '' : chosen.includes(item) ? 'checked' : ''}>${esc(item)}</label>`).join('')}</fieldset>`;
        }
        const control = field.type === 'long' ? `<textarea name="${name}" maxlength="${core.LIMITS.fieldLong}" ${need}>${esc(value ?? '')}</textarea>`
          : field.type === 'select' ? `<select name="${name}" ${need}>${option('', '選んでいない', value || '')}${[...new Set([...field.options, value].filter(Boolean))].map(item => option(item, item, value)).join('')}</select>`
            : field.type === 'date' ? dateControl(nameOf(field), value || '', 'date', field.required)
              : field.type === 'number' ? `<input type="number" step="any" inputmode="decimal" name="${name}" value="${esc(value ?? '')}" ${need}>`
                : `<input name="${name}" maxlength="${core.LIMITS.fieldText}" value="${esc(value ?? '')}" ${need}>`;
        return `<label class="form-field ${field.type === 'long' ? 'is-wide' : ''}"><span>${label(field)}</span>${control}</label>`;
      }).join('')}</div>`;
    }
    // 画面に出ている項目の値。項目の無いプロジェクトでは、保存の内容に含めない。
    function read(data, project) {
      const list = core.fieldList(project);
      if (!list.length) return undefined;
      return Object.fromEntries(list.map(field => [field.id, field.type === 'multi' ? data.getAll(nameOf(field)).map(String) : field.type === 'check' ? data.get(nameOf(field)) === 'true' : String(data.get(nameOf(field)) ?? '')]));
    }
    // 保存の前に確かめる。合わない項目があれば、その入力欄の名前と理由を返す。
    function problem(data, project, before) {
      const values = read(data, project), found = values && core.readFields(project, values, before).errors[0];
      return found ? { name: `field:${found.id}`, message: `「${found.name}」：${found.message}。` } : null;
    }
    function detail(project, task) {
      const list = core.fieldList(project);
      if (!list.length) return '';
      return `<section class="origin-task-section" id="originTaskFields"><h3>追加の項目</h3><dl class="extra-values">${list.map(field => {
        const text = core.fieldText(field, task.fields[field.id]);
        return `<div class="${field.type === 'long' && text ? 'is-wide' : ''}"><dt>${esc(field.name)}</dt><dd class="${text ? '' : 'is-empty'}">${/^https?:\/\/\S+$/.test(text) ? `<a href="${esc(text)}" target="_blank" rel="noopener noreferrer">${esc(text)}</a>` : esc(text || (field.type === 'check' ? 'いいえ' : '未入力'))}</dd></div>`;
      }).join('')}</dl></section>`;
    }

    // ---- 状態の移し先を尋ねる ------------------------------------------------
    // 移す先のプロジェクトに無い状態があるとき、保存を止めて選んでもらう。やめたときは null を返す。
    function askStatus({ missing, choices, projectName }) {
      return new Promise(resolve => {
        const dialog = document.createElement('dialog'), before = mount.activeElement;
        dialog.className = 'status-ask'; dialog.id = 'originStatusAsk'; dialog.setAttribute('aria-labelledby', 'originStatusAskTitle');
        dialog.innerHTML = `<form method="dialog"><h2 id="originStatusAskTitle">状態の移し先を選んでください</h2><p>${projectName ? `「${esc(projectName)}」` : '移す先'}には、次の状態がありません。移したあとの状態を選ぶと、まとめて保存します。</p>
${missing.map((name, index) => `<label>「${esc(name)}」のタスク<select name="to-${index}" data-from="${esc(name)}">${choices.map((choice, at) => option(choice, choice, at ? '' : choice)).join('')}</select></label>`).join('')}
<footer><button type="button" class="secondary-button" data-cancel>やめる</button><button type="submit" class="primary-button">この状態で移す</button></footer></form>`;
        mount.appendChild(dialog);
        let answer = null;
        const stop = event => event.stopPropagation();
        for (const type of ['input', 'change', 'click', 'keydown']) dialog.addEventListener(type, stop);
        dialog.querySelector('[data-cancel]').addEventListener('click', () => dialog.close());
        dialog.addEventListener('submit', event => {
          event.stopPropagation(); event.preventDefault();
          answer = Object.fromEntries([...dialog.querySelectorAll('select')].map(select => [select.dataset.from, select.value]));
          dialog.close();
        });
        dialog.addEventListener('close', () => { dialog.remove(); before?.focus?.({ preventScroll: true }); resolve(answer); });
        dialog.showModal();
        dialog.querySelector('select').focus();
      });
    }

    return Object.freeze({ settings: project => statusMarkup(project) + fieldMarkup(project), action, inputs, read, problem, detail, askStatus,
      submit: submitField });
  }

  root.WorkBoardOriginProjectSetup = Object.freeze({ css, create });
})(globalThis);
