// タスク詳細の「作業時間」と、計測中の表示。保存と計算は task-work-logs.js が受け持つ。
(function installOriginWorkLogs(root) {
  'use strict';
  const store = root.WorkBoardTaskWorkLogs, core = root.WorkBoardProjectCore;
  if (!store || !core || root.WorkBoardOriginWorkLogs) return;

  const RECENT = 5, LONG = 12 * 60;
  const ERRORS = Object.freeze({
    'permission-denied': 'この記録を変える権限がありません。',
    conflict: '保存できませんでした。ほかの端末で先に変わった可能性があります。内容を確かめて、もう一度お試しください。',
    gone: 'この記録は、ほかの端末で消されました。残すときは、新しく記録してください。',
    network: '保存できませんでした。通信を確認して、もう一度お試しください。',
    storage: 'この端末に保存できませんでした。空き容量を確認してください。',
    'invalid-input': '日付と時間を確認してください。'
  });

  const css = `
.work-log-actions{display:flex;flex-wrap:wrap;gap:8px}
.work-log-actions button,.work-log-form button{display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:44px}
.work-log-running{display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px;margin:0 0 12px;padding:10px 14px;border-radius:10px;background:var(--accent-bg);color:var(--accent-dark);font-size:13px;line-height:1.7}
.work-log-running strong{font-size:16px;font-variant-numeric:tabular-nums}
.work-log-running .work-log-actions{margin-left:auto}
.work-log-form{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,190px),1fr));gap:12px;margin:0 0 16px;padding:14px;border:1px solid var(--line);border-radius:12px;background:var(--paper)}
.work-log-form .form-field{margin:0;min-width:0}
.work-log-form .is-wide{grid-column:1/-1}
.work-log-form p{margin:0;font-size:12px;line-height:1.7;color:var(--muted)}
.work-log-form p[role=alert]{color:var(--danger,#b42318);font-weight:650}
.work-log-list{list-style:none;margin:0;padding:0}
.work-log-list li{display:grid;grid-template-columns:116px 96px minmax(0,1fr) auto;align-items:center;gap:2px 12px;min-height:44px;padding:5px 0;border-bottom:1px solid var(--line);font-size:13px;line-height:1.6}
.work-log-list b{font-variant-numeric:tabular-nums}
.work-log-list span{min-width:0;overflow-wrap:anywhere}
.work-log-list small{color:var(--muted);font-size:12px}
.work-log-list div{display:flex}
.work-log-list div button{min-width:44px;min-height:44px;padding:0 8px;border:0;background:none;color:var(--accent-dark);font-size:12px}
.work-log-list div button:hover{text-decoration:underline}
.work-log-note{margin:10px 0 0;font-size:12px;line-height:1.7;color:var(--muted)}
.work-timer{display:inline-flex;align-items:center;gap:8px;max-width:210px;min-height:40px;padding:0 13px;border:1px solid var(--accent);border-radius:20px;background:var(--accent-bg);color:var(--accent-dark);font-size:13px;white-space:nowrap}
.work-timer i{flex:none;width:8px;height:8px;border-radius:50%;background:currentColor}
.work-timer b{font-variant-numeric:tabular-nums}
.work-timer span{overflow:hidden;text-overflow:ellipsis}
@media(max-width:1100px){.work-timer span{display:none}}
@media(max-width:770px){.work-timer{position:fixed;left:12px;bottom:calc(76px + env(safe-area-inset-bottom));z-index:29;min-height:44px;box-shadow:0 8px 22px rgba(20,31,60,.18)}
.work-log-list li{grid-template-columns:auto auto minmax(0,1fr) auto}.work-log-list li>span:first-child{grid-column:1}.work-log-list li>b{grid-column:2}.work-log-list li>b+span{grid-column:1/4;grid-row:2}.work-log-list li>div{grid-column:4;grid-row:1/3}.work-log-running .work-log-actions{margin-left:0}}`;

  function create({ mount, esc, icon, notify, confirm, dateControl, attachDates, dateLabel, today, findTask, getTasks, isOpen, openTask, onTotals }) {
    const $ = selector => mount.querySelector(selector);
    // form は、開いている入力欄。描き直しても入力が残るよう、値はここに持つ。
    let logs = null, shown = '', form = null, all = false, saving = false;

    const elapsed = timer => Math.max(0, Math.floor((Date.now() - timer.from) / 60000));
    const clock = minutes => `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
    const at = value => { const d = new Date(value); return `${dateLabel(core.dayOf(value))} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };
    const button = (action, label, { id = '', kind = 'secondary-button', glyph = '', name = '' } = {}) =>
      `<button type="button" class="${kind}" data-action="${action}" data-id="${esc(id)}"${name ? ` aria-label="${esc(name)}"` : ''}${saving ? ' disabled' : ''}>${glyph ? icon(glyph, 14) : ''}${label}</button>`;

    // ---- タスク詳細の部分 --------------------------------------------------
    function formMarkup() {
      const minutes = store.parse(form.time);
      return `<form class="work-log-form" id="workLogForm" novalidate><label class="form-field">作業した日${dateControl('date', form.date, 'date', true)}</label>
<label class="form-field">時間<input type="text" name="time" value="${esc(form.time)}" placeholder="例：1.5、1:30、45分" autocomplete="off" aria-describedby="workLogHint" required></label>
<label class="form-field is-wide">内容（任意）<input type="text" name="note" value="${esc(form.note)}" maxlength="${store.LIMITS.note}" placeholder="例：現地調査"></label>
<p class="is-wide" id="workLogHint"${form.error ? ' role="alert"' : ' aria-live="polite"'}>${hint(minutes)}</p>
<div class="work-log-actions is-wide"><button class="primary-button"${saving ? ' disabled' : ''}>${saving ? '保存しています…' : form.before ? '記録を直す' : '記録する'}</button>${button('worklog-cancel', 'やめる')}</div></form>`;
    }
    const hint = minutes => esc(form.error || (minutes ? `${store.text(minutes)}として記録します。` : form.time ? '「1.5」「1:30」「45分」のように入力してください（24時間まで）。' : '数字だけのときは時間です（1.5 → 1時間30分）。'));

    function runningMarkup(task, timer) {
      if (!timer) return '';
      if (timer.task !== task.id) return `<p class="work-log-running">「${esc(timer.title)}」を計測中です。${button('worklog-open', '開く', { id: timer.task, kind: 'text-button' })}</p>`;
      const minutes = elapsed(timer);
      return `<div class="work-log-running"><span>計測中 <strong data-work-elapsed>${clock(minutes)}</strong><br><small>${esc(at(timer.from))} 開始${minutes >= LONG ? '。12時間を超えています。記録するときに時間を確かめてください' : ''}</small></span><div class="work-log-actions">${button('worklog-stop', '終えて記録', { kind: 'primary-button' })}${button('worklog-discard', '記録せずにやめる')}</div></div>`;
    }
    function listMarkup(task) {
      const rows = logs?.taskId === task.id ? logs.rows : undefined, base = task.actualBase || 0, minutes = store.minutesOf(task.id);
      if (rows === undefined && minutes) return '<p class="work-log-note" role="status">記録を読み込んでいます…</p>';
      if (rows === null) return '<p class="work-log-note" role="alert">記録を読み込めませんでした。通信を確認して、タスクを開き直してください。</p>';
      const list = rows || [], visible = all ? list : list.slice(0, RECENT);
      return `${list.length || base ? `<ul class="work-log-list">${visible.map(log => `<li data-work-log="${esc(log.id)}"><span>${esc(dateLabel(log.date))}</span><b>${store.text(log.minutes)}</b><span>${esc(log.note)} <small>${esc(log.by)}</small></span>${store.canChange(log)
        ? `<div>${button('worklog-edit', '直す', { id: log.id, kind: '', name: `${dateLabel(log.date)}の記録を直す` })}${button('worklog-delete', '消す', { id: log.id, kind: '', name: `${dateLabel(log.date)}の記録を消す` })}</div>` : ''}</li>`).join('')}${base ? `<li><span>これまでの合計</span><b>${store.text(base * 60)}</b><span><small>日ごとの記録とは別に、編集画面で入力した時間</small></span></li>` : ''}</ul>` : ''}
${list.length > RECENT ? button('worklog-all', all ? '新しい記録だけを表示' : `残り${list.length - RECENT}件を表示`, { kind: 'text-button' }) : ''}${childrenNote(task)}`;
    }
    // 子タスクの時間は、親の合計に足さない。別に示して、二重に数えたと誤解されないようにする。
    function childrenNote(task) {
      const tree = core.buildTree(getTasks()), sum = list => list.reduce((value, item) => value + (item.actual || 0) + sum(tree.childrenOf(item.id)), 0);
      const hours = sum(tree.childrenOf(task.id));
      return hours ? `<p class="work-log-note">子タスクの作業時間（${store.text(hours * 60)}）は、この合計に含めていません。</p>` : '';
    }
    function markup(task) {
      const timer = store.timer(), total = (task.actualBase || 0) * 60 + store.minutesOf(task.id), can = store.canRecord(), editing = form?.taskId === task.id;
      if (!can && !total) return '<section class="work-log" id="originWorkLog" hidden></section>';
      return `<section class="origin-task-section work-log" id="originWorkLog" data-task="${esc(task.id)}"><div class="origin-task-related-head"><h3>作業時間 <small>${total ? `合計 ${store.text(total)}${task.estimate ? `・予定 ${store.text(task.estimate * 60)}` : ''}` : '記録なし'}</small></h3>
${can && !editing ? `<div class="work-log-actions">${timer ? '' : button('worklog-start', '計測を始める', { id: task.id, glyph: 'clock' })}${button('worklog-new', '時間を記録', { id: task.id, glyph: 'plus' })}</div>` : ''}</div>
${can ? runningMarkup(task, timer) : ''}${editing ? formMarkup() : ''}<div data-work-list>${listMarkup(task)}</div></section>`;
    }

    // 詳細を描いたあとに呼ぶ。別のタスクを開いたときは、前の入力と一覧を片付ける。
    function mounted(taskId) {
      if (shown !== taskId) { shown = taskId; all = false; if (form?.taskId !== taskId) form = null; }
      store.watch(taskId, rows => { logs = { taskId, rows }; paintList(); });
    }
    const openedTask = () => shown && isOpen(shown) ? findTask(shown) : null;
    function paintList() {
      const task = openedTask(), box = $('#originWorkLog [data-work-list]');
      if (box && task) box.innerHTML = listMarkup(task);
    }
    // 入力中のカーソルを失わないよう、入力欄を開いている間は一覧と計測中の時間だけを直す。
    function paint(focus = '') {
      const task = openedTask(), box = $('#originWorkLog');
      if (!task || !box) return;
      const held = box.contains(mount.activeElement) && mount.activeElement.dataset.action;
      box.outerHTML = markup(task);
      attachDates($('#originWorkLog'));
      if (focus || held) $(focus || `#originWorkLog [data-action="${held}"]`)?.focus({ preventScroll: true });
    }

    // ---- 計測中の表示 ------------------------------------------------------
    function paintTimer() {
      const timer = store.timer(), minutes = timer && elapsed(timer), anchor = $('#originInboxButton');
      let chip = $('#workTimer');
      if (!timer) return void chip?.remove();
      if (!chip) {
        mount.querySelector('.app').insertAdjacentHTML('beforeend', `<button type="button" class="work-timer" id="workTimer" data-action="worklog-open"><i aria-hidden="true"></i><b></b><span></span></button>`);
        chip = $('#workTimer');
      }
      if (!chip) return;
      // 小さい画面では上の帯に余裕がないため、下のメニューのすぐ上に浮かせる。
      if (root.innerWidth > 770) { if (chip.nextElementSibling !== anchor) anchor.before(chip); } else if (chip.parentElement !== mount.querySelector('.app')) mount.querySelector('.app').append(chip);
      chip.dataset.id = timer.task;
      chip.setAttribute('aria-label', `計測中 ${store.text(minutes)}。「${timer.title}」を開く`);
      chip.title = `「${timer.title}」の作業時間を計測中`;
      chip.querySelector('b').textContent = clock(minutes);
      chip.querySelector('span').textContent = timer.title;
      const inside = $('#originWorkLog [data-work-elapsed]');
      if (inside) inside.textContent = clock(minutes);
    }
    root.setInterval(paintTimer, 15000);
    root.addEventListener('resize', paintTimer);
    store.subscribe(() => { onTotals(); paintTimer(); if ($('#workLogForm')?.contains(mount.activeElement)) paintList(); else paint(); });

    // ---- 操作 --------------------------------------------------------------
    function openForm(taskId, values = {}) {
      form = { taskId, date: today(), time: '', note: '', before: null, fromTimer: false, error: '', ...values };
      paint('#workLogForm [name="time"]');
      $('#workLogForm')?.scrollIntoView({ block: 'nearest' });
    }
    function read(target) {
      const data = new FormData(target);
      Object.assign(form, { date: String(data.get('date') || ''), time: String(data.get('time') || ''), note: String(data.get('note') || '') });
    }
    function input(target) {
      const box = target.closest?.('#workLogForm');
      if (!box || !form) return false;
      read(box); form.error = '';
      const words = box.querySelector('#workLogHint');
      words.textContent = ''; words.insertAdjacentHTML('beforeend', hint(store.parse(form.time)));
      words.removeAttribute('role');
      return true;
    }
    async function submit(target) {
      if (saving || !form) return;
      read(target);
      const minutes = store.parse(form.time), current = form;
      const problem = !minutes ? '時間は「1.5」「1:30」「45分」のように入力してください（24時間まで）。' : !form.date ? '作業した日を入力してください。' : form.date > today() ? '先の日付には記録できません。' : '';
      if (problem) { form.error = problem; return paint(minutes ? '#workLogForm [name="date"]' : '#workLogForm [name="time"]'); }
      saving = true; paint();
      const result = await store.save({ taskId: form.taskId, date: form.date, minutes, note: form.note }, form.before);
      saving = false;
      if (result.error === 'conflict' && current.before) {
        // 内容を見たうえでもう一度押したときは、最新の記録をもとに直せるようにする。
        const latest = logs?.rows?.find(item => item.id === current.before.id);
        if (latest) current.before = latest; else result.error = 'gone';
      }
      if (!result.ok) { if (form === current) { form.error = ERRORS[result.error] || ERRORS.network; paint('#workLogForm .primary-button'); } else notify(ERRORS[result.error] || ERRORS.network); return; }
      if (current.fromTimer) store.stop();
      if (form === current) form = null;
      paint('#originWorkLog [data-action="worklog-new"]');
      notify(`${store.text(minutes)}を${current.before ? '直しました' : '記録しました'}。`);
    }
    async function action(element) {
      const { action: name, id } = element.dataset, timer = store.timer(), log = logs?.rows?.find(item => item.id === id);
      if (saving) return;
      if (name === 'worklog-open') { if (findTask(id)) openTask(id); else if (confirm('計測中のタスクが見つかりません。計測をやめますか？')) store.stop(); return; }
      if (name === 'worklog-new') return openForm(id);
      if (name === 'worklog-cancel') { form = null; return paint('#originWorkLog [data-action="worklog-new"]'); }
      if (name === 'worklog-all') { all = !all; return paintList(); }
      if (name === 'worklog-start') {
        if (store.start(id, findTask(id)?.title || '')) notify('計測を始めました。画面を閉じても続きます。');
        else notify(store.timer() ? 'ほかのタスクを計測中です。先に終えてください。' : 'この端末では計測を始められませんでした。');
        return;
      }
      // 保存できるまで計測は止めない。入力をやめても、続きから測れる。
      if (name === 'worklog-stop' && timer) return openForm(timer.task, { date: core.dayOf(timer.from), time: elapsed(timer) ? `${Math.min(store.LIMITS.minutes, elapsed(timer))}分` : '1分', fromTimer: true });
      if (name === 'worklog-discard') { if (confirm('計測した時間を記録せずにやめますか？')) { if (form?.fromTimer) form = null; store.stop(); } return; }
      if (name === 'worklog-edit' && log) return openForm(log.task, { date: log.date, time: clock(log.minutes), note: log.note, before: log });
      if (name === 'worklog-delete' && log) {
        if (!confirm(`${dateLabel(log.date)}の${store.text(log.minutes)}の記録を消しますか？`)) return;
        const result = await store.remove(log);
        notify(result.ok ? '記録を消しました。' : ERRORS[result.error] || ERRORS.network);
      }
    }
    const hasDraft = () => Boolean(form && ((form.time && !form.fromTimer) || form.note));
    function closed() { shown = ''; form = null; store.unwatch(); }

    return Object.freeze({ markup, mounted, closed, hasDraft, action, input, submit, paintTimer });
  }

  root.WorkBoardOriginWorkLogs = Object.freeze({ css, create });
})(window);
