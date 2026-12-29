// キーだけの操作（新しく作る・検索・上下・開く・完了）と、使うかどうかの設定。
// 設定は本人だけの場所 roomsV2/{board}/personal/{uid}/keySettings に置き、端末にも控える。
(function installOriginKeys(root) {
  'use strict';
  if (root.WorkBoardOriginKeys) return;
  const LOCAL_KEY = 'work-board-key-settings:';
  // 画面に出す一覧。1文字のキーだけを、設定で止められる。
  const KEYS = Object.freeze([
    { keys: ['N'], text: '新しく作る（開いている画面の種類。ほかの画面ではタスク）', single: true },
    { keys: ['/'], text: '検索へ移る', single: true },
    { keys: ['J'], text: '次の項目へ', single: true },
    { keys: ['K'], text: '前の項目へ', single: true },
    { keys: ['C'], text: '選んでいるタスク・ToDoを完了にする、または未完了に戻す', single: true },
    { keys: ['?'], text: 'この画面を開く', single: true },
    { keys: ['Enter'], text: '選んでいる項目を開く' },
    { keys: ['←', '→'], text: '詳細を開いたまま、前後の項目へ' },
    { keys: ['Ctrl', 'Enter'], text: '入力した内容を保存・送信する', together: true },
    { keys: ['Ctrl', 'K'], text: '検索へ移る（入力中でも使えます）', together: true },
    { keys: ['Esc'], text: '閉じる・やめる' }
  ]);
  const ITEMS = '[data-action="open"][data-id],[data-action="doc-open"]';
  const ROWS = '.item-row,.todo-entry,.mini-todo,.focus-item,.gantt-row';
  const CREATE = { todos: 'todos', calendar: 'events', notes: 'memos' };

  let session = null, on = true;
  const listeners = new Set();
  const localKey = () => `${LOCAL_KEY}${session?.roomId || 'default'}:${session?.uid || root.localStorage.getItem('systemTaskUser') || 'default'}`;
  const remember = () => { try { root.localStorage.setItem(localKey(), on ? 'on' : 'off'); return true; } catch { return false; } };
  const apply = value => { on = value; remember(); for (const listener of listeners) listener(); };
  void Promise.resolve(root.WorkBoardSession?.ready).then(ready => {
    session = ready || {};
    try { on = root.localStorage.getItem(localKey()) !== 'off'; } catch { /* 読めない端末では、使う設定で始める */ }
    if (!session.account) return;
    const { ref, onValue } = session.sdk.database;
    onValue(ref(session.db, `roomsV2/${session.roomId}/personal/${session.uid}/keySettings`), snapshot => apply(snapshot.val()?.off !== true), error => console.warn('キー操作の設定を読めませんでした', error));
  });
  async function setOn(value) {
    if (session?.account) {
      const { ref, set } = session.sdk.database;
      try { await set(ref(session.db, `roomsV2/${session.roomId}/personal/${session.uid}/keySettings`), value ? null : { off: true }); }
      catch (error) { console.warn('キー操作の設定を保存できませんでした', error); return false; }
    }
    apply(value);
    return true;
  }

  // 文字を入れる場所と、選ぶ欄（文字で候補へ飛ぶ）では動かさない。チェック欄は文字を受け取らないので動かしてよい。
  const takesText = node => Boolean(node?.closest?.('textarea,select,[contenteditable]:not([contenteditable="false"]),input:not([type=checkbox]):not([type=radio]):not([type=button])'));

  function create({ mount, notify, getView, isBusy, canAdd, canEdit, complete, focusSearch, openHelp }) {
    const workspace = () => mount.querySelector('#workspace');
    const shown = node => node.getClientRects().length > 0;
    // 1つの項目に開くボタンが2つあるときは、先のほうだけを数える。
    function items() {
      const seen = new Set();
      return Array.from(workspace().querySelectorAll(ITEMS)).filter(node => {
        if (!shown(node)) return false;
        const row = node.closest(ROWS) || node;
        if (seen.has(row)) return false;
        seen.add(row);
        return true;
      });
    }
    const keyOf = node => `${node.dataset.kind || node.dataset.action}:${node.dataset.id}`;
    let last = '', lastAt = 0;
    function locate(list) {
      const active = mount.activeElement, row = active?.closest?.(ROWS);
      const at = list.findIndex(node => node === active || (row && row.contains(node)));
      if (at >= 0) return { at, exact: true };
      const same = list.findIndex(node => keyOf(node) === last);
      return { at: same, exact: false };
    }
    function select(node, at) {
      last = keyOf(node); lastAt = at;
      node.focus({ preventScroll: true });
      const box = node.getBoundingClientRect(), top = 130, bottom = root.innerHeight - 40;
      if (box.top < top || box.bottom > bottom) root.scrollBy({ top: box.top < top ? box.top - top : box.bottom - bottom, behavior: 'instant' });
    }
    function step(by) {
      const list = items();
      if (!list.length) return notify('この画面には、選べる項目がありません。');
      const { at, exact } = locate(list), next = at < 0 ? (by > 0 ? 0 : list.length - 1) : exact ? at + by : at;
      if (list[next]) select(list[next], next);
    }
    async function toggle() {
      const list = items(), { at, exact } = locate(list), node = exact ? list[at] : null;
      if (!node) return notify('先に J・K で、タスクかToDoを選んでください。');
      const check = node.closest(ROWS)?.querySelector('[data-action="todo-check"]');
      if (!check && node.dataset.kind !== 'tasks') return notify('完了にできるのは、タスクとToDoです。');
      if (!check && !canEdit()) return notify('完了にする権限がありません。');
      last = keyOf(node); lastAt = at;
      if (check) check.click(); else await complete(node.dataset.id);
      // 完了した行は一覧から消えることがある。続けて操作できるよう、同じ場所の項目へ移る。
      root.setTimeout(() => {
        const now = items(), found = now.findIndex(item => keyOf(item) === last), next = found >= 0 ? found : Math.min(lastAt, now.length - 1);
        if (now[next] && !takesText(mount.activeElement) && !isBusy()) select(now[next], next);
      }, check ? 400 : 0);
    }
    function add() {
      if (!canAdd()) return notify('新しく作る権限がありません。');
      const kind = CREATE[getView()] || 'tasks', here = workspace().querySelector(`.origin-page-primary[data-action="new"][data-kind="${kind}"]`);
      (here || mount.querySelector(`#createMenu [data-action="new"][data-kind="${kind}"]`))?.click();
    }
    const ACTIONS = { n: add, '/': focusSearch, j: () => step(1), k: () => step(-1), c: () => void toggle(), '?': openHelp };
    // 入力欄から見た「保存・送信」のボタン。フォームの外にあるもの（form="…"）と、確認画面の主なボタンも含む。
    function submitterOf(field) {
      const form = field.closest('form'), usable = button => button && !button.disabled && shown(button);
      const own = form ? [...form.querySelectorAll('.primary-button,button[type=submit]'), ...(form.id ? mount.querySelectorAll(`button[form="${form.id}"][type=submit]`) : [])] : [];
      return own.find(usable) || [...(field.closest('dialog,[role=dialog]')?.querySelectorAll('.primary-button') || [])].find(usable) || null;
    }
    const FIELDS = 'input:not([type=checkbox]):not([type=radio]),textarea,select,[contenteditable]';
    mount.addEventListener('keydown', event => {
      if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.repeat) return;
      // 日本語の変換を決めるEnterでは送らない。
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || !event.target.closest?.(FIELDS)) return;
      const button = submitterOf(event.target);
      if (!button) return;
      event.preventDefault(); event.stopPropagation();
      button.click();
    });
    // 保存・送信のボタンに指を重ねると、キーを示す。
    mount.addEventListener('pointerover', event => {
      const button = event.target.closest?.('.primary-button,button[type=submit]');
      if (!button || button.title) return;
      const form = button.form || button.closest('dialog,[role=dialog]'), field = form && [...form.querySelectorAll(FIELDS)].find(shown);
      if (field && submitterOf(field) === button) button.title = 'Ctrl＋Enter でも実行できます';
    });
    document.addEventListener('keydown', event => {
      const name = event.key.length === 1 ? event.key.toLowerCase() : '';
      if (!on || !Object.hasOwn(ACTIONS, name) || event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
      if (event.ctrlKey || event.metaKey || event.altKey || (event.shiftKey && name !== '?') || (event.repeat && name !== 'j' && name !== 'k')) return;
      if (document.documentElement.dataset.wbDisplay !== 'modern' || takesText(event.composedPath()[0]) || isBusy()) return;
      event.preventDefault();
      ACTIONS[name]();
    });
  }
  root.WorkBoardOriginKeys = Object.freeze({ KEYS, create, isOn: () => on, setOn, takesText, subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); } });
})(window);
