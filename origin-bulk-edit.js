// 選んだタスクの一括変更（確認画面つき）と、完了・一括変更の直後に出す「元に戻す」「完了の理由」。
// タスク画面とプロジェクト画面の両方が、同じ確認画面とお知らせを使う。保存は app.js の task.plan と task.bulk.complete が受け持つ。
(function installOriginBulkEdit(root) {
  'use strict';
  if (root.WorkBoardOriginBulkEdit) return;

  const LIMIT = 200, NO_PROJECT = '-', SHIFT_LIMIT = 365, NOTICE_TIME = 12000, DONE = '完了';
  const REASONS = Object.freeze(['対応済み', '対応しない', '重複', '再現しない', 'その他']);
  const FIELDS = Object.freeze({ status: '状態', assignee: '担当', priority: '優先度', category: '分類' });

  const css = `
.bulk-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,170px),1fr));gap:12px;margin:0 0 16px}
.bulk-fields .form-field{margin:0}
.bulk-fields [hidden]{display:none!important}
.bulk-fields .bulk-shift{display:flex;align-items:center;gap:8px}
.bulk-fields .bulk-shift input{width:100px}
.origin-bulk-review-items li .bulk-error{color:var(--red);font-weight:700}
.origin-bulk-review-items li b{color:var(--ink)}
.origin-bulk-review-dialog>*{min-width:0}
.origin-bulk-review-message{margin:0 0 12px;padding:10px 12px;border-radius:9px;background:var(--red-bg);color:var(--red);font-size:13px;line-height:1.7}
.origin-bulk-review-message[hidden]{display:none}
.origin-bulk-review-footer button:disabled{opacity:.5;cursor:not-allowed}
.done-notice{position:fixed;left:50%;bottom:26px;transform:translateX(-50%);z-index:201;display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px;width:max-content;max-width:min(620px,calc(100vw - 28px));padding:10px 12px 10px 18px;border-radius:12px;background:#2c3445;color:#fff;box-shadow:0 16px 38px #14213836;font-size:13px}
.done-notice[hidden]{display:none}
.done-notice p{margin:0;flex:1 1 180px;line-height:1.6;overflow-wrap:anywhere}
.done-notice label{display:inline-flex;align-items:center;gap:8px;white-space:nowrap}
.done-notice select,.done-notice button{min-height:44px;padding:6px 12px;border:1px solid #7d879c;border-radius:9px;background:transparent;color:#fff;font:inherit;font-weight:700;cursor:pointer}
.done-notice select option{color:#1c2230;background:#fff}
.done-notice button:hover,.done-notice select:hover{background:#3b455a}
.done-notice :is(select,button):focus-visible{outline:2px solid #fff;outline-offset:2px}
.done-notice .done-close{width:44px;padding:0;border-color:transparent;font-size:18px}
/* 記録や入力の窓を開いている間は、下の保存ボタンを隠さないよう上へ出す */
#app.has-sheet .done-notice{top:14px;bottom:auto}
@media(max-width:770px){.done-notice{bottom:calc(80px + env(safe-area-inset-bottom,0px));width:calc(100vw - 28px)}}`;

  function shiftDate(value, days) {
    const [year, month, day] = value.split('-').map(Number), date = new Date(year, month - 1, day + days);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }
  const idOf = value => value === NO_PROJECT ? '' : value;
  const nameOf = (projects, id) => projects.find(project => project.id === id)?.name || 'なし';
  const dueText = task => [task.dueDate, task.dueTime].filter(Boolean).join(' ') || 'なし';

  // 1件ずつの変更内容を決める。画面の一覧と保存で、同じ結果を使う。
  // プロジェクトを移すと元のマイルストーンは使えないため、選んでいなければ外す。
  function planFor(task, choice, startDate = '', projects = []) {
    const patch = {}, lines = [];
    for (const [key, label] of Object.entries(FIELDS)) if (choice[key] && choice[key] !== task[key]) {
      patch[key] = choice[key];
      lines.push(`${label}：${task[key] || 'なし'} → ${choice[key]}`);
    }
    const from = task.projectId || '', to = choice.projectId ? idOf(choice.projectId) : from;
    if (to !== from) { patch.projectId = to; lines.push(`プロジェクト：${nameOf(projects, from)} → ${nameOf(projects, to)}`); }
    const step = choice.milestoneId ? idOf(choice.milestoneId) : to !== from ? '' : task.milestoneId || '';
    if (step !== (task.milestoneId || '')) {
      const milestone = (project, id) => projects.find(item => item.id === project)?.milestones?.[id]?.name || 'なし';
      patch.milestoneId = step;
      lines.push(`マイルストーン：${milestone(from, task.milestoneId)} → ${milestone(to, step)}`);
    }
    let dueDate = task.dueDate || '', error = '';
    if (choice.dueMode === 'set' && choice.dueDate) dueDate = choice.dueDate;
    if (choice.dueMode === 'clear') dueDate = '';
    if (choice.dueMode === 'shift' && dueDate && choice.days) dueDate = shiftDate(dueDate, choice.days);
    if (dueDate !== (task.dueDate || '')) {
      patch.dueDate = dueDate;
      lines.push(`期限：${dueText(task)} → ${dueText({ dueDate, dueTime: dueDate ? task.dueTime : '' })}`);
      if (startDate && dueDate && startDate > dueDate) error = `期限が開始日（${startDate}）より前になります`;
    }
    return { patch, lines, error };
  }

  function create({ mount, esc, notify, getSnapshot, getStart, send, isBusy, dateControl, attachDates, today, onChanged }) {
    let review = null, notice = null, timer = 0;

    // ---- 確認画面 ----------------------------------------------------------
    const dialog = document.createElement('dialog');
    dialog.id = 'originBulkReviewDialog';
    dialog.className = 'origin-bulk-review-dialog';
    dialog.setAttribute('aria-labelledby', 'originBulkReviewTitle');
    dialog.setAttribute('aria-describedby', 'originBulkReviewDescription');
    dialog.innerHTML = `<header class="origin-bulk-review-head"><h2 id="originBulkReviewTitle"></h2>
<p id="originBulkReviewDescription">対象と変更の内容を確認してください。戻っても、選択はそのまま残ります。</p></header>
<div class="origin-bulk-review-body"><p class="origin-bulk-review-message" role="alert" hidden></p><form class="bulk-fields" id="originBulkFields"></form>
<dl class="origin-bulk-review-summary"><div><dt>対象</dt><dd id="originBulkReviewCount"></dd></div><div><dt>実行する操作</dt><dd id="originBulkReviewTarget"></dd></div></dl>
<p class="origin-bulk-review-caption">対象タスク（すべて表示）</p><ol class="origin-bulk-review-items" aria-label="今回更新するタスク"></ol></div>
<footer class="origin-bulk-review-footer"><button type="button" id="originBulkReviewCancel">一覧に戻る</button><button type="button" id="originBulkReviewConfirm">確認して実行</button></footer>`;
    mount.appendChild(dialog);
    const part = id => dialog.querySelector(id);
    const taskById = id => getSnapshot().tasks.find(task => task.id === id);

    function fieldsMarkup() {
      const snapshot = getSnapshot();
      const select = (name, label, values) => `<label class="form-field">${label}<select name="${name}"><option value="">変えない</option>${values.map(value => `<option value="${esc(value)}">${esc(value)}</option>`).join('')}</select></label>`;
      return `${select('status', '状態', root.WorkBoardProjectCore.sharedStatuses(snapshot, review.items.map(item => taskById(item.id))).filter(value => value !== DONE))}${select('assignee', '担当', snapshot.assignees)}${select('priority', '優先度', ['緊急', '高', '中', '低'])}${select('category', '分類', snapshot.categories)}
${planMarkup()}
<label class="form-field">期限<select name="dueMode"><option value="">変えない</option><option value="set">この日にする</option><option value="shift">日数でずらす</option><option value="clear">期限をなくす</option></select></label>
<div class="date-pick-field" data-due="set" hidden><label class="form-field">新しい期限日${dateControl('dueDate', '')}</label>${root.WorkBoardOriginDatePicks.markup('dueDate', today(), { none: false })}</div>
<label class="form-field" data-due="shift" hidden>ずらす日数（前にずらすときは −）<span class="bulk-shift"><input type="number" name="days" step="1" min="-${SHIFT_LIMIT}" max="${SHIFT_LIMIT}" value="1"/>日</span></label>`;
    }
    // マイルストーンは、移す先（選んでいなければ、全部に共通するいまの所属）のものを選べる。
    const allProjects = () => getSnapshot().projects || [];
    function planMarkup(chosen = '') {
      const list = allProjects().filter(project => !project.archived);
      if (!list.length) return '';
      const owners = new Set(review.items.map(item => taskById(item.id)?.projectId || '')), target = allProjects().find(project => project.id === (chosen || (owners.size === 1 ? [...owners][0] : '')));
      const options = items => items.map(item => `<option value="${esc(item.id)}" ${item.id === chosen ? 'selected' : ''}>${esc(item.name)}</option>`).join('');
      return `<label class="form-field" data-plan>プロジェクト<select name="projectId"><option value="">変えない</option>${options(list)}<option value="${NO_PROJECT}" ${chosen === NO_PROJECT ? 'selected' : ''}>プロジェクトから外す</option></select></label>
<label class="form-field" data-plan ${target ? '' : 'hidden'}>マイルストーン<select name="milestoneId"><option value="">変えない</option>${target ? options(root.WorkBoardProjectCore.milestoneList(target).filter(item => !item.done)) : ''}<option value="${NO_PROJECT}">マイルストーンから外す</option></select></label>`;
    }
    function choice() {
      if (review.action !== 'edit') return review.preset;
      const form = part('#originBulkFields'), value = name => form.elements[name].value, days = Number(value('days'));
      return { status: value('status'), assignee: value('assignee'), priority: value('priority'), category: value('category'), projectId: form.elements.projectId?.value || '', milestoneId: form.elements.milestoneId?.value || '', dueMode: value('dueMode'), dueDate: value('dueDate'),
        days: Number.isInteger(days) && Math.abs(days) <= SHIFT_LIMIT ? days : 0 };
    }
    function operationText(chosen) {
      if (review.action === 'complete') return 'タスクを完了にする';
      const names = Object.entries(FIELDS).filter(([key]) => chosen[key]).map(([key, label]) => `${label}を「${chosen[key]}」へ変更`);
      if (chosen.projectId) names.push(chosen.projectId === NO_PROJECT ? 'プロジェクトから外す' : `プロジェクトを「${nameOf(allProjects(), chosen.projectId)}」へ変更`);
      if (chosen.milestoneId) names.push(chosen.milestoneId === NO_PROJECT ? 'マイルストーンから外す' : 'マイルストーンを変更');
      if (chosen.dueMode === 'set' && chosen.dueDate) names.push(`期限を${chosen.dueDate}に変更`);
      if (chosen.dueMode === 'shift' && chosen.days) names.push(`期限を${Math.abs(chosen.days)}日${chosen.days > 0 ? '後' : '前'}へずらす`);
      if (chosen.dueMode === 'clear') names.push('期限をなくす');
      return names.join('、') || '変更する項目を選んでください';
    }
    function drawPreview() {
      const chosen = choice(), complete = review.action === 'complete';
      for (const box of dialog.querySelectorAll('[data-due]')) box.hidden = box.dataset.due !== chosen.dueMode;
      review.plans = review.items.map(item => ({ ...item, ...(complete ? { patch: {}, lines: [], error: '' } : planFor(taskById(item.id), chosen, getStart(item.id), allProjects())) }));
      const changed = review.plans.filter(plan => plan.lines.length), errors = review.plans.filter(plan => plan.error);
      part('#originBulkReviewCount').textContent = `${review.items.length}件${complete || changed.length === review.items.length || !changed.length ? '' : `（変わるのは${changed.length}件）`}`;
      part('#originBulkReviewTarget').textContent = operationText(chosen);
      part('.origin-bulk-review-items').innerHTML = review.plans.map(plan => {
        const task = taskById(plan.id);
        const detail = complete ? `現在：${esc(task.status || '未設定')}${task.dueDate ? ` ／ 期限：${esc(dueText(task))}` : ''}`
          : plan.lines.length ? plan.lines.map(line => `<b>${esc(line)}</b>`).join('　') : '変わりません';
        return `<li><strong>${esc(task.title)}</strong><span>${detail}</span>${plan.error ? `<span class="bulk-error">${esc(plan.error)}</span>` : ''}</li>`;
      }).join('');
      message(errors.length ? `${errors.length}件は、期限が開始日より前になるため変更できません。日付を直すか、選択から外してください。` : '');
      part('#originBulkReviewConfirm').disabled = !complete && (!changed.length || errors.length > 0);
    }
    function message(text) { const box = part('.origin-bulk-review-message'); box.textContent = text; box.hidden = !text; }

    // beforeSave の戻り値は、保存後の onSaved に渡す（一覧の位置を戻すため）。
    // action は status（一覧の状態だけを変える）、edit（項目を選んで変える）、complete（まとめて完了）。
    function open({ action, target = '', ids, beforeSave, onSaved, onClosed }) {
      if (isBusy() || dialog.open) return;
      if (!ids.length) return notify('タスクを選択してください。');
      if (ids.length > LIMIT) return notify(`一括操作は${LIMIT}件までです。表示条件を絞ってください。`);
      const chosen = ids.map(taskById), snapshot = getSnapshot();
      if (chosen.some(task => !task)) return notify('選択したタスクが更新されています。選び直してください。');
      if (action === 'status' && chosen.every(task => task.status === target)) return notify(`選択したタスクはすべて「${target}」です。`);
      review = { action, preset: { status: target }, ownerRoom: snapshot.roomId, ownerUser: snapshot.currentUser, beforeSave, onSaved, onClosed, items: chosen.map(task => ({ id: task.id, revision: task.revision })) };
      part('#originBulkReviewTitle').textContent = action === 'edit' ? '選んだタスクをまとめて変更' : '一括操作の確認';
      part('#originBulkFields').innerHTML = action === 'edit' ? fieldsMarkup() : '';
      part('#originBulkFields').hidden = action !== 'edit';
      attachDates(part('#originBulkFields'));
      drawPreview();
      dialog.showModal();
      (action === 'edit' ? part('[name="status"]') : part('#originBulkReviewCancel')).focus({ preventScroll: true });
    }
    function close(reason = 'cancel') {
      const closing = review;
      review = null;
      if (dialog.open) dialog.close();
      if (reason) closing?.onClosed?.(closing.action, reason);
    }
    async function confirm() {
      if (!review || isBusy()) return;
      const current = review, snapshot = getSnapshot();
      const same = snapshot.roomId === current.ownerRoom && snapshot.currentUser === current.ownerUser && current.items.every(item => taskById(item.id)?.revision === item.revision);
      if (!same) {
        notify('対象のタスクが更新されています。内容を確認して、もう一度操作してください。');
        return close('changed');
      }
      if (current.action === 'edit' && root.WorkBoardDateSegments?.findInvalid(part('#originBulkFields'))) return message('期限日を正しく入力してください。');
      const complete = current.action === 'complete';
      const plans = complete ? current.items : current.plans.filter(plan => plan.lines.length);
      const command = { type: complete ? 'task.bulk.complete' : 'task.plan', ownerRoom: current.ownerRoom, ownerUser: current.ownerUser,
        items: plans.map(plan => complete ? plan : { id: plan.id, revision: plan.revision, patch: plan.patch }), ...(complete ? {} : { source: 'bulk' }) };
      const label = complete ? `${plans.length}件のタスクを完了しました` : current.action === 'status'
        ? `${plans.length}件のタスクの状態を「${current.preset.status}」に変更しました` : `${plans.length}件のタスクを変更しました`;
      const before = plans.map(plan => taskById(plan.id));
      const kept = current.beforeSave?.(current.items);
      close('');
      const saved = await send(command, label);
      if (!saved) return current.onClosed?.(current.action, 'failed');
      if (!complete) show(label, before, command.items);
      current.onSaved?.(kept);
    }
    dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
    dialog.addEventListener('submit', event => event.preventDefault());
    for (const type of ['input', 'change']) dialog.addEventListener(type, event => { event.stopPropagation();
      if (!review) return;
      if (type === 'change' && event.target.name === 'projectId') {
        const chosen = event.target.value, labels = [...dialog.querySelectorAll('[data-plan]')];
        labels[1].remove(); labels[0].outerHTML = planMarkup(chosen);
        part('[name="projectId"]').focus({ preventScroll: true });
      }
      drawPreview();
    });
    dialog.addEventListener('click', event => {
      event.stopPropagation();
      if (event.target === dialog || event.target.closest('#originBulkReviewCancel')) close();
      else if (event.target.closest('#originBulkReviewConfirm')) void confirm();
    });

    // ---- 直後のお知らせ ----------------------------------------------------
    const box = document.createElement('div');
    box.className = 'done-notice'; box.id = 'originDoneNotice'; box.hidden = true;
    box.setAttribute('role', 'status');
    mount.querySelector('#app').appendChild(box);
    const wait = () => { clearTimeout(timer); timer = setTimeout(() => { if (box.matches(':hover') || box.contains(mount.activeElement)) wait(); else hide(); }, NOTICE_TIME); };
    function hide() { clearTimeout(timer); box.hidden = true; box.replaceChildren(); notice = null; }

    // before は変更前のタスク。変えた項目だけを、変更前の値へ戻す計画を作る。
    function show(label, before, items = null) {
      const completed = !items;
      // 定期タスクは完了と同時に次回分ができているため、取り消しではなく「再開」で扱う。
      const repeating = completed && before.some(task => task.recurrence && task.recurrence !== 'none');
      const undo = repeating ? null : before.map(task => {
        const patch = items?.find(item => item.id === task.id)?.patch || { status: '' }, back = {};
        for (const key of Object.keys(patch)) back[key] = task[key] || '';
        if (back.dueDate !== undefined) back.dueTime = task.dueTime || '';
        if (back.status === DONE) back.completion = { at: task.completedAt, memo: task.completedMemo, reason: task.completedReason };
        return { id: task.id, revision: Number(task.revision) + 1, patch: back };
      });
      notice = { undo, ids: before.map(task => task.id), reason: REASONS[0] };
      box.innerHTML = `<p>${esc(label)}</p>${completed ? `<label>理由<select data-done-reason aria-label="完了の理由">${REASONS.map(reason => `<option>${reason}</option>`).join('')}</select></label>` : ''}${undo ? '<button type="button" data-done-undo>元に戻す</button>' : ''}<button type="button" class="done-close" data-done-close aria-label="お知らせを閉じる">×</button>`;
      box.hidden = false;
      for (const other of mount.querySelectorAll('#originUndoNotice,#originToast')) other.hidden = true;
      wait();
    }
    const ownership = () => ({ ownerRoom: getSnapshot().roomId, ownerUser: getSnapshot().currentUser });
    // 完了したあとで付ける、理由とメモ。
    async function saveDone(ids, patch, label) {
      const tasks = ids.map(taskById);
      if (tasks.some(task => !task?.completed)) { notify('完了ではなくなったタスクがあるため、変えられません。'); return false; }
      const saved = await send({ type: 'task.plan', items: tasks.map(task => ({ id: task.id, revision: Number(task.revision), patch })), ...ownership() }, label);
      if (saved) onChanged(ids);
      return saved;
    }
    const saveReason = (ids, reason) => saveDone(ids, { completedReason: reason }, `完了の理由を「${reason}」にしました`);
    const saveMemo = (id, memo) => saveDone([id], { completedMemo: memo }, '完了メモを保存しました');
    box.addEventListener('click', async event => {
      event.stopPropagation();
      if (event.target.closest('[data-done-close]')) return hide();
      if (!event.target.closest('[data-done-undo]') || isBusy()) return;
      const items = notice.undo;
      if (items.some(item => Number(taskById(item.id)?.revision) !== item.revision)) {
        hide();
        return notify('その後に変更されたタスクがあるため、元に戻せません。タスクを開いて直してください。');
      }
      hide();
      if (await send({ type: 'task.plan', source: 'undo', items, ...ownership() }, `${items.length}件を元に戻しました`)) onChanged(items.map(item => item.id));
    });
    box.addEventListener('change', async event => {
      event.stopPropagation();
      if (!event.target.matches('[data-done-reason]') || !notice) return;
      const reason = event.target.value, current = notice;
      const before = current.ids.map(taskById), previous = current.reason;
      event.target.disabled = true;
      if (await saveReason(current.ids, reason)) {
        current.reason = reason;
        // 理由を変えたあとでも「元に戻す」が使えるよう、版を合わせる。
        for (const item of current.undo || []) if ((before.find(task => task?.id === item.id)?.completedReason || REASONS[0]) !== reason) item.revision += 1;
      } else event.target.value = previous;
      if (!event.target.isConnected) return;
      event.target.disabled = false;
      event.target.focus({ preventScroll: true });
      wait();
    });

    return Object.freeze({ open, show, hide, saveReason, saveMemo, isOpen: () => dialog.open,
      completed: (before) => show(before.length > 1 ? `${before.length}件のタスクを完了しました` : `「${before[0].title}」を完了しました`, before) });
  }
  root.WorkBoardOriginBulkEdit = Object.freeze({ css, LIMIT, REASONS, DONE, planFor, shiftDate, create });
})(window);
