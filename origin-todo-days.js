// ToDoの期限の表示と、「あとで」に送る・戻す操作。並べ方の決まりは day-focus-core.js にある。
(function installOriginTodoDays(root) {
  'use strict';
  if (root.WorkBoardOriginTodoDays) return;
  const core = root.WorkBoardDayFocus;
  const css = `
.todo-day{justify-self:start;color:var(--ink-soft);font-size:12px;font-variant-numeric:tabular-nums}
.todo-day.is-today{color:var(--accent-dark);font-weight:700}
.todo-day.is-late{color:var(--red);font-weight:700}
.mini-todo .todo-day{flex:none;margin-left:auto;white-space:nowrap}
.origin-sheet-secondary>button{white-space:nowrap}
.row-choice{flex:none;min-height:36px;padding:4px 10px;border:1px solid var(--line);border-radius:18px;background:var(--paper);color:var(--ink-soft);font:inherit;font-size:12px;font-weight:650;white-space:nowrap;cursor:pointer}
.row-choice:hover,.row-choice:focus-visible{border-color:var(--accent);background:var(--accent-bg);color:var(--accent-dark)}
.row-choice[aria-pressed=true]{border-color:var(--accent);background:var(--accent-bg);color:var(--accent-dark)}
.todo-later{margin-top:10px;border-top:1px solid var(--line-soft)}
.todo-later-toggle{display:flex;align-items:center;justify-content:space-between;width:100%;min-height:44px;padding:8px 2px;border:0;background:transparent;color:var(--ink-soft);font:inherit;font-size:13px;text-align:left;cursor:pointer}
.todo-later-toggle span{display:inline-flex;align-items:center;gap:5px;white-space:nowrap}
.todo-later-toggle:hover{color:var(--accent-dark)}
.todo-later .todo-entry>.row-choice{display:inline-flex;align-items:center}
.todo-later-days{display:grid;gap:8px;margin:14px 0}
.todo-later-days button{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:46px;padding:8px 14px;border:1px solid var(--line);border-radius:10px;background:var(--paper);color:var(--ink);font:inherit;font-size:14px;font-weight:650;cursor:pointer}
.todo-later-days button:hover{border-color:var(--accent);background:var(--accent-bg)}
.todo-later-days small{color:var(--muted);font-size:12px;font-weight:400}
@media(pointer:coarse){.row-choice{min-height:44px}}`;

  // save(todo, hiddenUntil, label, more) は保存できたら true を返す。saved(id) は、そのあとの画面の戻し方。
  function create({ mount, esc, icon, notify, today, getTodo, dateControl, attachDates, save, saved, toggleList }) {
    let dialog = null, target = '';
    const day = value => core.dayText(value);

    function dueTag(todo) {
      if (!core.isDay(todo.due)) return '';
      const late = todo.due < today(), now = todo.due === today();
      const label = todo.done ? `期限 ${day(todo.due)}` : late ? `期限超過 ${day(todo.due)}` : now ? '今日まで' : `期限 ${day(todo.due)}`;
      return `<span class="todo-day${todo.done ? '' : late ? ' is-late' : now ? ' is-today' : ''}">${label}</span>`;
    }
    const tag = todo => core.isLater(todo, today()) ? `<span class="todo-day">${day(todo.later)}に戻ります</span>${dueTag(todo)}` : dueTag(todo);
    function rowAction(todo, className = 'row-choice') {
      if (todo.done) return '';
      return core.isLater(todo, today())
        ? `<button type="button" class="${className}" data-todo-back="${esc(todo.id)}" aria-label="${esc(todo.title)}を今すぐ戻す">今すぐ戻す</button>`
        : `<button type="button" class="${className}" data-todo-later="${esc(todo.id)}" aria-label="${esc(todo.title)}をあとでに送る" title="選んだ日まで、一覧から外します">あとで</button>`;
    }
    const laterList = (todos, open, row) => todos.length ? `<div class="todo-later"><button type="button" class="todo-later-toggle" data-todo-later-list aria-expanded="${open}"><span>あとで <strong>${todos.length}件</strong></span><span>${open ? '閉じる' : '見る'} ${icon('chevron', 15)}</span></button>${open ? todos.map(row).join('') : ''}</div>` : '';
    const detail = todo => `<section class="origin-detail-section"><h3 class="detail-subheading">期限</h3>${tag(todo) ? `<p class="record-description">${tag(todo)}</p>` : '<p class="origin-detail-empty">期限はありません。</p>'}</section>`;

    function open(id) {
      const todo = getTodo(id);
      if (!todo) return notify('このToDoは見つかりません。');
      target = id;
      if (!dialog) {
        dialog = document.createElement('dialog');
        dialog.className = 'status-ask'; dialog.id = 'originTodoLater'; dialog.setAttribute('aria-labelledby', 'originTodoLaterTitle');
        mount.append(dialog);
        dialog.addEventListener('click', event => {
          if (event.target === dialog || event.target.closest('[data-later-close]')) return dialog.close();
          const choice = event.target.closest('[data-later-day]');
          if (choice) void send(choice.dataset.laterDay);
        });
        dialog.addEventListener('submit', event => {
          event.preventDefault();
          const input = dialog.querySelector('[name=laterDay]'), out = dialog.querySelector('[role=alert]');
          out.hidden = !root.WorkBoardDateSegments.findInvalid(dialog) && input.value > today();
          if (out.hidden) void send(input.value);
        });
      }
      const pick = name => root.WorkBoardOriginDatePicks.dateFor(name, today());
      dialog.innerHTML = `<form novalidate><h2 id="originTodoLaterTitle">「あとで」に送る</h2><p>「${esc(todo.title)}」を選んだ日まで一覧から外し、その日になったら戻します。</p>
<div class="todo-later-days">${[['明日', pick('tomorrow')], ['来週の月曜', pick('monday')]].map(([label, value]) => `<button type="button" data-later-day="${value}">${label}<small>${day(value)}</small></button>`).join('')}</div>
<label class="form-field">日を選ぶ${dateControl('laterDay', '')}</label><p class="origin-editor-error" role="alert" hidden>明日より後の日付を入力してください。</p>
<div class="status-ask-actions"><button type="submit" class="primary-button">この日まで送る</button><button type="button" class="secondary-button" data-later-close>やめる</button></div></form>`;
      attachDates(dialog); dialog.showModal();
    }
    async function send(value) {
      const todo = getTodo(target);
      dialog.close();
      if (!todo) return notify('このToDoは見つかりません。');
      if (await save(todo, value, `${day(value)}まで「あとで」に送りました`)) saved(todo.id);
    }
    mount.addEventListener('click', event => {
      const button = event.target.closest?.('[data-todo-later],[data-todo-back],[data-todo-later-list]');
      if (!button) return;
      event.stopPropagation();
      if (button.dataset.todoLater) return open(button.dataset.todoLater);
      if (button.dataset.todoLaterList !== undefined) return toggleList();
      const todo = getTodo(button.dataset.todoBack);
      if (todo) void save(todo, '', '一覧に戻しました').then(ok => { if (ok) saved(todo.id); });
    }, true);
    async function changeDue(id, due) {
      const todo = getTodo(id);
      if (todo && due !== (todo.due || '')) await save(todo, todo.later || '', due ? `期限を${day(due)}に変更しました` : '期限をなくしました', { dueDate: due });
    }
    return Object.freeze({ tag, dueTag, rowAction, laterList, detail, open, changeDue });
  }
  root.WorkBoardOriginTodoDays = Object.freeze({ css, create });
})(globalThis);
