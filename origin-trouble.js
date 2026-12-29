// 設定の「困ったとき」。端末の中に残した不具合の記録（trouble-log.js）を見て、コピーできる。
(function installOriginTrouble(root) {
  'use strict';
  const log = root.WorkBoardTroubleLog;
  if (!log || root.WorkBoardOriginTrouble) return;
  const css = `
.trouble-dialog{width:min(640px,calc(100% - 28px))}
.trouble-dialog form{display:grid;grid-template-columns:minmax(0,1fr);gap:14px}
.trouble-dialog p{margin:0;font-size:14px;line-height:1.7}
.trouble-dialog ol{max-height:46vh;margin:0;padding:0;overflow:auto;list-style:none;border-top:1px solid var(--line)}
.trouble-dialog li{padding:9px 2px;border-bottom:1px solid var(--line);font-size:13px;line-height:1.6;overflow-wrap:anywhere}
.trouble-dialog li small{display:block;color:var(--muted);font-size:12px}
.trouble-dialog .origin-bulk-review-footer .is-main{background:var(--accent);border-color:var(--accent);color:var(--on-accent)}`;

  function create({ mount, esc, notify, copyText, returnFocus }) {
    const dialog = document.createElement('dialog');
    dialog.id = 'originTroubleDialog';
    dialog.className = 'origin-bulk-review-dialog trouble-dialog';
    dialog.setAttribute('aria-labelledby', 'originTroubleTitle');
    mount.appendChild(dialog);
    function draw() {
      const items = log.read();
      dialog.innerHTML = `<header class="origin-bulk-review-head"><h2 id="originTroubleTitle">困ったとき</h2></header>
<div class="origin-bulk-review-body"><form>
<p>動きがおかしいときは、まず画面を読み込み直してください。直らなければ、下の記録をコピーして管理者へ伝えてください。</p>
<p>記録はこの端末の中だけに、新しいものから50件まで残ります。件名や氏名は含まず、自動で送ることもありません。</p>
${items.length ? `<ol tabindex="0" aria-label="不具合の記録">${items.map(item => `<li>${esc(item.kind)}${item.count > 1 ? `（${item.count}回）` : ''}<small>${esc([new Date(item.time).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }), item.view, `Ver.${item.version}`, item.at].filter(Boolean).join(' · '))}</small></li>`).join('')}</ol>` : '<p><strong>不具合の記録はありません。</strong></p>'}
</form></div>
<footer class="origin-bulk-review-footer"><button type="button" data-trouble="close">閉じる</button>${items.length ? '<button type="button" data-trouble="clear">記録を消す</button><button type="button" data-trouble="copy" class="is-main">コピー</button>' : ''}</footer>`;
    }
    function open() { draw(); if (!dialog.open) dialog.showModal(); dialog.querySelector('footer button:last-child').focus(); }
    function close() { if (dialog.open) dialog.close(); returnFocus(); }
    dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
    dialog.addEventListener('submit', event => event.preventDefault());
    dialog.addEventListener('click', async event => {
      event.stopPropagation();
      const command = event.target === dialog ? 'close' : event.target.closest('[data-trouble]')?.dataset.trouble;
      if (command === 'close') return close();
      if (command === 'clear') { log.clear(); draw(); dialog.querySelector('footer button').focus(); return; }
      if (command !== 'copy') return;
      const lines = [`Matomia Ver.${root.WORK_BOARD_RELEASE?.version || ''}`, root.navigator.userAgent, ...log.read().map(log.text)];
      notify(await copyText(lines.join('\n')) ? '記録をコピーしました。' : '記録をコピーできませんでした。');
    });
    return Object.freeze({ open });
  }
  root.WorkBoardOriginTrouble = Object.freeze({ css, create });
})(window);
