// タスクの詳細を開いたまま、期限・担当・状態・優先度を変える。件名や本文は、これまでどおり「編集する」で直す。
(function installOriginQuickEdit(root) {
  'use strict';
  if (root.WorkBoardOriginQuickEdit) return;
  const PRIORITIES = ['緊急', '高', '中', '低'];
  const LABELS = { assignee: '担当', priority: '優先度', status: '状態' };
  const css = `
.fact-control{box-sizing:border-box;width:calc(100% + 8px);min-height:40px;margin:-6px 0 0 -8px;padding:4px 7px;border:1px solid transparent;border-radius:8px;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer}
.fact-control:hover,.fact-control:focus-visible{border-color:var(--line);background:var(--paper)}
select.fact-control{padding-right:2px}
button.fact-control{display:flex;align-items:center;justify-content:space-between;gap:8px}
button.fact-control svg{flex:none;color:var(--muted)}
.fact-due{display:grid;gap:9px;margin-top:4px;font-size:14px;font-weight:500}
.fact-due-fields{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.fact-due-fields .date-segment-control-v127{flex:0 1 260px;width:auto;min-width:0}
.fact-due-fields input[type=time]{min-height:44px;padding:5px 9px;border:1px solid var(--line);border-radius:9px;background:var(--paper);color:var(--ink);font:inherit}
.fact-due-actions{display:flex;flex-wrap:wrap;gap:8px}
.fact-due .date-picks{margin:0}
@media(pointer:coarse){.fact-control{min-height:44px}}`;

  // showDone(label, before, items) は、直後の「元に戻す」を出す。refresh は詳細を描き直す。
  function create({ mount, esc, icon, notify, getSnapshot, getStart, today, dateControl, attachDates, statusesOf, setStatus, send, showDone, refresh }) {
    const picks = root.WorkBoardOriginDatePicks;
    let editing = '';
    const canEdit = () => getSnapshot().canEdit !== false;
    const taskById = id => getSnapshot().tasks.find(task => task.id === id);
    const row = (label, body, extra = '') => `<div${extra}><dt>${label}</dt><dd>${body}</dd></div>`;
    const select = (field, task, values) => `<select class="fact-control" data-fact="${field}" data-id="${esc(task.id)}" aria-label="${LABELS[field]}">${[...new Set([...values, task[field]])].filter(Boolean)
      .map(value => `<option${value === task[field] ? ' selected' : ''}>${esc(value)}</option>`).join('')}</select>`;

    function dueMarkup(task, text) {
      if (!canEdit()) return esc(text);
      if (editing !== task.id) return `<button type="button" class="fact-control" data-fact-open="${esc(task.id)}" aria-label="期限 ${esc(text)}。変更する"><span>${esc(text)}</span>${icon('edit', 14)}</button>`;
      return `<div class="fact-due" data-date-scope data-fact-due="${esc(task.id)}" role="group" aria-label="期限の変更"><div class="fact-due-fields">${dateControl('factDue', task.dueDate)}<input type="time" name="factTime" value="${esc(task.dueTime || '')}" aria-label="期限時刻"></div>
${picks.markup('factDue', today())}<div class="fact-due-actions"><button type="button" class="primary-button" data-fact-save>期限を保存</button><button type="button" class="secondary-button" data-fact-close>やめる</button></div></div>`;
    }
    // 要点の欄の、期限・担当・依頼者・状態・優先度。view は画面用の値（件名など）を持つタスク。
    function facts(view, { due, dueClass }) {
      const task = taskById(view.id) || view, editable = canEdit();
      return `${row('期限日・時刻', dueMarkup(task, due), ` class="origin-detail-main-fact ${dueClass}"`)}
${row('担当者', editable ? select('assignee', task, getSnapshot().assignees) : esc(view.assignee || '担当未設定'))}
${row('依頼者', esc(view.requester || '未設定'))}
${row('状態', editable ? select('status', task, statusesOf(view)) : esc(view.status || '未設定'))}
${row('優先度', editable ? select('priority', task, PRIORITIES) : esc(view.priority || '中'))}`;
    }

    async function save(task, patch, label) {
      const before = { ...task, startDate: getStart(task.id) }, snapshot = getSnapshot();
      const items = [{ id: task.id, revision: Number(task.revision), patch }];
      const saved = await send({ type: 'task.plan', source: 'detail', ownerRoom: snapshot.roomId, ownerUser: snapshot.currentUser, items }, label);
      if (saved) showDone(label, [before], items);
      return saved;
    }
    async function changeField(control) {
      const { fact: field, id } = control.dataset, task = taskById(id), value = control.value;
      if (!task || task[field] === value) return;
      control.disabled = true;
      const saved = field === 'status' ? await setStatus(id, value) : await save(task, { [field]: value }, `${LABELS[field]}を「${value}」に変更しました`);
      // 保存できなかったときも、いまの正しい値へ描き直す。
      refresh(id);
      if (saved) mount.querySelector(`[data-fact="${field}"]`)?.focus({ preventScroll: true });
    }
    async function saveDue(box) {
      const task = taskById(box.dataset.factDue);
      if (!task) return;
      if (root.WorkBoardDateSegments.findInvalid(box)) return notify('期限日を正しく入力してください。');
      const dueDate = box.querySelector('[name=factDue]').value, dueTime = dueDate ? box.querySelector('[name=factTime]').value : '';
      if (dueDate === (task.dueDate || '') && dueTime === (task.dueTime || '')) return close(task.id);
      if (await saveDueDate(task, dueDate, dueTime)) close(task.id);
    }
    function saveDueDate(task, dueDate, dueTime) {
      const start = getStart(task.id);
      if (start && dueDate && start > dueDate) { notify('期限は、開始日より前にはできません。'); return false; }
      const day = dueDate && new Date(`${dueDate}T00:00`);
      return save(task, { dueDate, dueTime }, day ? `期限を${day.getMonth() + 1}月${day.getDate()}日${dueTime ? ` ${dueTime}` : ''}に変更しました` : '期限をなくしました');
    }
    // 一覧から期限の日だけを変える。時刻は、期限がある限り残す。
    function changeDue(id, dueDate) {
      const task = taskById(id);
      if (!task || dueDate === (task.dueDate || '')) return false;
      return saveDueDate(task, dueDate, dueDate ? task.dueTime || '' : '');
    }
    function close(id) {
      editing = ''; refresh(id);
      mount.querySelector('[data-fact-open]')?.focus({ preventScroll: true });
    }

    mount.addEventListener('change', event => { if (event.target.dataset?.fact) { event.stopPropagation(); void changeField(event.target); } }, true);
    mount.addEventListener('click', event => {
      const target = event.target.closest?.('[data-fact-open],[data-fact-save],[data-fact-close],[data-date-pick]');
      if (!target) return;
      if (target.dataset.datePick) {
        const box = target.closest('[data-fact-due]');
        if (picks.apply(target, today()) && box) void saveDue(box);
        return;
      }
      event.stopPropagation();
      if (target.dataset.factOpen) {
        editing = target.dataset.factOpen; refresh(editing);
        const box = mount.querySelector('[data-fact-due]');
        attachDates(box); box.querySelector('.date-segment-input-v127')?.focus({ preventScroll: true });
      } else if (target.hasAttribute('data-fact-save')) void saveDue(target.closest('[data-fact-due]'));
      else close(editing);
    });
    mount.addEventListener('keydown', event => {
      const box = event.target.closest?.('[data-fact-due]');
      if (!box || event.isComposing) return;
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(editing); }
      else if (event.key === 'Enter' && event.target.matches('input')) { event.preventDefault(); event.stopPropagation(); void saveDue(box); }
    }, true);
    // 別のタスクを開いたら、開きかけの期限の欄は閉じておく。
    return Object.freeze({ facts, changeDue, leave: () => { editing = ''; } });
  }

  root.WorkBoardOriginQuickEdit = Object.freeze({ css, create });
})(globalThis);
