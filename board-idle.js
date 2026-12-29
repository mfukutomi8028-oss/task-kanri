// 共用のパソコンで、しばらく操作がないときに自動でログアウトする。設定はこの端末にだけ残り、使う人が変わっても同じ。
// 書きかけ（origin-drafts.js）は消さず、同じ人がログインし直したときに続けられるようにする。
(function installBoardIdle(root) {
  'use strict';
  const board = root.WorkBoardSession, session = board?.current();
  if (root.WorkBoardIdle || !session?.account) return;
  const WARN_MS = 60000, CHOICES = Object.freeze([5, 10, 15, 30, 60]);
  const read = key => { try { return Number(localStorage.getItem(key)) || 0; } catch { return 0; } };
  const write = (key, value) => { try { if (value) localStorage.setItem(key, String(value)); else localStorage.removeItem(key); return true; } catch { return false; } };
  const minutes = () => { const value = read(board.IDLE_KEY); return CHOICES.includes(value) ? value : 0; };
  let warning = null, leaving = false, marked = 0;

  // 別のタブで操作していれば、このタブも使っているものとして扱う。
  function touch() {
    const now = Date.now();
    if (warning || !minutes() || now - marked < 2000) return;
    marked = now; write(board.ACTIVE_KEY, now);
  }
  function stay() {
    const box = warning;
    warning = null; marked = 0;
    box?.close(); box?.remove();
    touch();
  }
  function warn() {
    const left = board.element('strong', {}, '');
    warning = board.element('dialog', { id: 'idleDialog', class: 'dialog small-dialog account-dialog', 'aria-labelledby': 'idleTitle' },
      board.element('h2', { id: 'idleTitle' }, 'まもなくログアウトします'),
      board.element('p', { class: 'account-note', role: 'alert' }, 'しばらく操作がありませんでした。あと', left, '秒で自動的にログアウトします。'),
      board.element('div', { class: 'dialog-actions' }, board.element('button', { type: 'button', class: 'ghost-button', onclick: stay }, '続けて使う')));
    warning.countdown = left;
    warning.dataset.theme = document.getElementById('modernOriginRoot')?.dataset.theme || 'light';
    warning.addEventListener('cancel', event => { event.preventDefault(); stay(); });
    document.body.append(warning);
    warning.showModal();
  }
  function check() {
    const limit = minutes() * 60000;
    if (!limit || leaving) { if (warning && !leaving) stay(); return; }
    const left = read(board.ACTIVE_KEY) + limit - Date.now();
    if (left <= 0) { leaving = true; return void board.signOut({ keepDrafts: true }); }
    if (left > WARN_MS) { if (warning) stay(); return; }
    if (!warning) warn();
    warning.countdown.textContent = String(Math.ceil(left / 1000));
  }
  function choose(value) {
    if (!write(board.IDLE_KEY, value)) return false;
    marked = 0; touch();
    return true;
  }
  for (const type of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart']) document.addEventListener(type, touch, { capture: true, passive: true });
  // 閉じている間に時間が過ぎていたときの確認と、ログインした時刻の記録は、board-session.js が受け持つ。
  setInterval(check, 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
  root.WorkBoardIdle = Object.freeze({ CHOICES, minutes, choose });
})(window);
