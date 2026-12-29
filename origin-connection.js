// 通信が切れている間、画面の上の帯で知らせる。一瞬の途切れでは出さない。
(function installOriginConnection(root) {
  'use strict';
  if (root.WorkBoardOriginConnection) return;
  const css = `
.app-notice.is-offline{border-color:var(--red);background:var(--red-bg)}
.app-notice.is-offline p{color:var(--ink);font-weight:700}`;
  const WAIT = 3000, STAY = 3000;

  function create({ mount }) {
    const bar = document.createElement('section');
    bar.className = 'app-notice'; bar.id = 'originConnection'; bar.hidden = true; bar.setAttribute('role', 'status');
    const text = document.createElement('p');
    bar.append(text);
    mount.querySelector('.app-body').before(bar);
    let since = 0, timer = 0;
    const clock = at => new Date(at).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' });

    function tell() {
      // 画面を離れている間に切れるのは普通のこと。戻ってから、つながり直す時間を待つ。
      if (!since || document.hidden) return;
      text.textContent = `通信が切れています（${clock(since)}から）。つながるまで変更は保存されません。この画面を閉じずにお待ちください。`;
      bar.classList.add('is-offline'); bar.hidden = false;
    }
    function wait() { clearTimeout(timer); timer = setTimeout(tell, WAIT); }
    function change(online) {
      if (!online) { if (!since) { since = Date.now(); wait(); } return; }
      since = 0; clearTimeout(timer);
      if (bar.hidden) return;
      text.textContent = 'つながりました。';
      bar.classList.remove('is-offline');
      timer = setTimeout(() => { bar.hidden = true; }, STAY);
    }
    root.addEventListener('workboard:connection', event => change(event.detail.online));
    document.addEventListener('visibilitychange', () => { if (since && bar.hidden && !document.hidden) wait(); });
  }

  root.WorkBoardOriginConnection = Object.freeze({ css, create });
})(globalThis);
