// 変更や削除の直後に出す「元に戻す」。戻す操作は呼び出した側から受け取り、ここは表示と時間だけを受け持つ。
(function installOriginUndo(root) {
  'use strict';
  if (root.WorkBoardOriginUndo) return;
  const NOTICE_TIME = 10000;
  const css = '.done-notice#originUndoNotice{flex-wrap:nowrap}#originUndoNotice p{flex:1 1 auto}#originUndoNotice button{flex:none}';

  function create({ mount, notify, getSnapshot, dispatch }) {
    const box = document.createElement('div');
    box.className = 'done-notice'; box.id = 'originUndoNotice'; box.hidden = true; box.setAttribute('role', 'status');
    box.innerHTML = '<p></p><button type="button" data-undo>元に戻す</button><button type="button" class="done-close" data-undo-close aria-label="閉じる">×</button>';
    mount.querySelector('#app').appendChild(box);
    let timer = 0, run = null;
    const hide = () => { clearTimeout(timer); box.hidden = true; run = null; };
    const wait = () => { clearTimeout(timer); timer = setTimeout(() => { if (box.matches(':hover') || box.contains(mount.activeElement)) wait(); else hide(); }, NOTICE_TIME); };
    function show(message, action, name = '元に戻す') {
      // 同じ場所に出る、ほかのお知らせと重ねない。
      for (const other of mount.querySelectorAll('#originDoneNotice,#originToast')) other.hidden = true;
      box.querySelector('p').textContent = message;
      box.querySelector('[data-undo]').textContent = name;
      run = action; box.hidden = false; wait();
    }
    box.addEventListener('click', event => {
      event.stopPropagation();
      if (event.target.closest('[data-undo-close]')) return hide();
      const action = run;
      if (!event.target.closest('[data-undo]') || !action) return;
      hide(); void action();
    });

    // 予定とToDoの変更を元に戻す命令。変える前の内容で作り、保存の後に、版が進んでいないことを確かめてから使う。
    function planFor(command) {
      const { schedules, todos } = getSnapshot(), owner = { ownerRoom: getSnapshot().roomId, ownerUser: getSnapshot().currentUser };
      const event = command.type === 'schedule.update' && schedules.find(item => item.id === command.id), todo = /^todo\.(update|toggle|delete)$/.test(command.type) && todos.find(item => item.id === command.id);
      if (event) return { find: () => getSnapshot().schedules.find(item => item.id === event.id), revision: Number(event.revision) + 1,
        command: { ...owner, type: 'schedule.update', id: event.id, clashShown: true, values: { title: event.title, startAt: event.startAt, endAt: event.endAt, assignee: event.assignee, category: event.category, relatedTaskId: event.relatedTaskId, location: event.location, memo: event.memo } } };
      if (todo && command.type === 'todo.delete') return { command: { ...owner, type: 'todo.restore', id: todo.id } };
      if (todo) return { find: () => getSnapshot().todos.find(item => item.id === todo.id), revision: Number(todo.revision) + 1,
        command: { ...owner, type: 'todo.update', id: todo.id, text: todo.text, memo: todo.memo, completed: todo.completed, dueDate: todo.dueDate, hiddenUntil: todo.hiddenUntil } };
      return null;
    }
    function offer(message, plan) {
      show(message, async () => {
        const now = plan.find?.();
        if (plan.find && Number(now?.revision) !== plan.revision) return notify('その後に変更されたため、元に戻せません。開いて直してください。');
        const result = await dispatch({ ...plan.command, ...(plan.find ? { revision: plan.revision } : {}) });
        if (result?.error !== 'cancelled') notify(result?.ok ? '元に戻しました' : '元に戻せませんでした。最新の内容を確認してください。');
      });
    }
    return Object.freeze({ show, hide, planFor, offer });
  }

  root.WorkBoardOriginUndo = Object.freeze({ css, create });
})(globalThis);
