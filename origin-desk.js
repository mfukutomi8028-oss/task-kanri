// パソコンの幅（771px以上）の見た目と、左メニューの折りたたみ。画面の内容は origin-modern-v372.js が作る。
// 道具（上の帯・左メニュー）は背景に沈め、仕事の内容だけを1枚の白い紙に載せる。紙の中では、箱ではなく余白と線で分ける。
(function installOriginDesk(root) {
  'use strict';
  if (root.WorkBoardOriginDesk) return;
  const KEY = 'workBoardSideNav', WIDE = root.matchMedia('(min-width:1200px)');

  const css = `
.side-fold,.header-place{display:none}
@media(min-width:771px){
/* 枠：背景に沈む道具と、白い紙 */
#app{--side-width:236px;--desk-gap:clamp(24px,2.6vw,38px)}
#app .app-body{--side-width:inherit;background:var(--bg)}
#app{--soft-hover:color-mix(in srgb,var(--ink) 6%,transparent)}
#app .header{background:var(--bg);backdrop-filter:none;border-bottom:0}
#app .header::after{content:"";position:absolute;top:100%;left:var(--side-width);right:0;height:16px;border:1px solid var(--line);border-width:1px 0 0 1px;border-radius:16px 0 0;-webkit-mask:linear-gradient(#000 0 0) 0 0/100% 1px no-repeat,linear-gradient(#000 0 0) 0 0/16px 16px no-repeat;mask:linear-gradient(#000 0 0) 0 0/100% 1px no-repeat,linear-gradient(#000 0 0) 0 0/16px 16px no-repeat;background:radial-gradient(circle at 100% 100%,transparent 15.5px,var(--bg) 16px) 0 0/16px 16px no-repeat;pointer-events:none}
#app .searchbox{border-color:transparent;background:color-mix(in srgb,var(--ink) 6%,var(--bg))}
#app .searchbox:focus-within{background:var(--paper)}
#app .header-tools .origin-settings-toggle{border-color:transparent;background:none}
#app .header-tools .origin-settings-toggle:hover{background:var(--soft-hover)}
#app .side-nav{background:none;border-right:0;padding:10px 10px 8px}
#app .workspace{max-width:none;padding:26px max(var(--desk-gap),calc((100% - 1490px)/2 + var(--desk-gap))) 90px;border-left:1px solid var(--line);border-radius:16px 0 0;background:var(--paper)}

/* 高さだけは、ほかの指定で伸ばせるよう弱くしておく */
.workspace{min-height:calc(100dvh - 61px)}

/* 開いている部署の名前 */
#app .header-place:not([hidden]){display:block;flex:0 1 auto;max-width:220px;overflow:hidden;padding:6px 13px;border-radius:9px;background:var(--accent-bg);color:var(--accent-dark);font-size:14px;font-weight:700;text-overflow:ellipsis;white-space:nowrap}

/* 左メニュー */
#app .side-nav :is(.nav-button,.side-link){min-height:38px;padding-block:5px;border-radius:9px;font-weight:600}
#app .side-nav :is(.nav-button,.side-link):hover{background:var(--soft-hover)}
#app .side-nav :is(.nav-button.active,.side-link[aria-current]){background:var(--paper);box-shadow:0 1px 3px rgba(24,33,58,.1),0 0 0 1px color-mix(in srgb,var(--line) 70%,transparent);color:var(--accent-dark);font-weight:750}
#app .side-nav .side-projects{border-top-color:color-mix(in srgb,var(--ink) 8%,transparent)}
#app .side-fold{display:flex;flex:none;align-items:center;gap:11px;width:100%;min-height:36px;margin-top:auto;padding:5px 12px;border:0;border-radius:9px;background:none;color:var(--muted);font-size:12px;font-weight:600;text-align:left}
#app .side-fold:hover{background:var(--soft-hover);color:var(--ink)}
#app .side-fold svg{flex:none;transition:transform .2s ease}
}
@media(min-width:771px) and (pointer:coarse){#app .side-nav :is(.nav-button,.side-link,.side-fold){min-height:44px}}
@media(min-width:771px) and (max-width:1199px){#app{--side-width:76px}#app .side-nav{padding:10px 4px}#app .side-fold{display:none}#app .side-nav :is(.nav-button,.side-link){min-height:54px}}
/* 広い画面で折りたたんだとき。狭いパソコンの幅と同じ細い帯にする */
@media(min-width:1200px){
#app[data-side=narrow]{--side-width:76px}
#app[data-side=narrow] .side-nav{padding:10px 4px 8px}
#app[data-side=narrow] .side-nav :is(.nav-button,.side-link){flex-direction:column;justify-content:center;gap:3px;min-height:54px;padding:6px 2px;font-size:11px;text-align:center}
#app[data-side=narrow] .side-link>span{flex:none;max-width:100%}
#app[data-side=narrow] .side-nav :is(.side-heading,.side-list,.side-places){display:none}
#app[data-side=narrow] .side-rail{display:flex}
#app[data-side=narrow] .heading-meta .project-chooser{display:inline-flex}
#app[data-side=narrow] .side-fold{justify-content:center;padding-inline:0}
#app[data-side=narrow] .side-fold span{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
#app[data-side=narrow] .side-fold svg{transform:rotate(180deg)}
}
@media(min-width:771px){
/* 紙の中：箱をやめ、余白と線で分ける */
#app .workspace .surface{border:0;border-radius:0;box-shadow:none;background:none}
#app .workspace .surface>.surface-section{padding:0}
#app .workspace .surface>.surface-section+.surface-section{margin-top:20px;padding-top:20px}
#app .workspace :is(.left-stack,.right-stack)>.surface+.surface{margin-top:26px;padding-top:24px;border-top:1px solid var(--line)}
#app .page-heading{margin-bottom:14px}
#app .tab-pills{position:relative;border:0;padding:3px;background:color-mix(in srgb,var(--ink) 6%,var(--paper))}
#app .tab-pills::before{content:"";position:absolute;top:3px;bottom:3px;left:0;width:var(--pill-w,0);border-radius:8px;background:var(--desk-pill,var(--paper));box-shadow:0 1px 3px rgba(20,28,50,.16);transform:translateX(var(--pill-x,0));transition:transform .22s cubic-bezier(.2,.8,.2,1),width .22s cubic-bezier(.2,.8,.2,1)}
#app .tab-pills button{position:relative}
#app .tab-pills button:is(.active,[aria-pressed=true]){border-color:transparent;box-shadow:none;background:none;color:var(--accent-dark)}
#app .origin-schedule-view{border:0;background:color-mix(in srgb,var(--ink) 6%,var(--paper))}
#app .origin-schedule-view button[aria-pressed=true]{border-color:transparent;background:var(--desk-pill,var(--paper));box-shadow:0 1px 3px rgba(20,28,50,.16)}

/* 今日 */
#app .origin-today-bar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px 24px;margin:0 0 22px;padding-bottom:16px;border-bottom:1px solid var(--line)}
#app .origin-today-bar .strip{flex:0 1 auto;gap:4px;margin:0;padding:0;overflow:visible}
#app .origin-today-bar .strip-title{min-width:0;margin-right:8px}
#app .origin-today-bar .day-chip{flex:0 0 58px;grid-template-columns:auto auto;justify-content:center;align-content:center;align-items:baseline;gap:3px 5px;min-height:46px;padding:4px 6px;border:0;border-radius:11px;background:none}
#app .origin-today-bar .day-chip:hover{background:var(--hover)}
#app .origin-today-bar .day-chip.active{background:var(--accent);box-shadow:none}
#app .origin-today-bar .day-chip .number{font-size:17px}
#app .origin-today-bar .day-chip .dots{grid-column:1/-1;justify-self:center}
#app .origin-today-bar .day-chip .origin-wide-only{display:none}
#app .origin-today-bar .origin-today-shortcuts{margin:0;min-height:0}
#app .origin-today-shortcuts button{border-color:transparent;background:var(--soft-hover)}
#app .day-grid{gap:0;grid-template-columns:minmax(0,1.62fr) minmax(300px,1fr)}
#app .day-grid>.left-stack{padding-right:32px}
#app .day-grid>.right-stack{padding-left:32px;border-left:1px solid var(--line)}
#app .focus-item{grid-template-columns:40px minmax(0,1fr) auto;gap:6px;align-items:center;padding:7px 0}
#app .focus-item .focus-name{min-height:32px;padding-block:3px}
#app .focus-meta{margin-top:0}
#app .focus-actions{grid-column:auto}
#app .focus-item .phone-check{display:grid;place-items:center;width:40px;height:44px}
#app .focus-item .phone-check button{display:grid;place-items:center;width:40px;height:44px;padding:0;border:0;border-radius:10px;background:none}
#app .focus-item .phone-check svg{width:23px;height:23px;fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
#app .focus-item .phone-check circle{stroke:color-mix(in srgb,var(--muted) 62%,var(--paper))}
#app .focus-item .phone-check[data-tone=late] circle{stroke:var(--red)}
#app .focus-item .phone-check path{stroke:var(--paper);stroke-dasharray:16;stroke-dashoffset:16;transition:stroke-dashoffset .18s}
#app .focus-item .phone-check button:hover circle{stroke:var(--success);fill:var(--success-bg)}
#app .focus-item .phone-check button:hover path{stroke:var(--success);stroke-dashoffset:0}
#app .day-grid .empty{padding-block:22px}

/* タスク：上は2段。1段目が見せ方、2段目が絞り込み */
#app .origin-task-command{flex-wrap:wrap;gap:6px 10px;margin:0 0 8px;padding:0;border:0;border-radius:0;background:none}
#app .origin-task-command .origin-layout-controls{flex:none}
#app .origin-task-command .origin-task-tools{flex:1 1 340px;flex-wrap:nowrap}
#app .origin-task-command .origin-task-tools>input{flex:1 1 0;min-width:0;max-width:none;border-color:transparent;background:color-mix(in srgb,var(--ink) 5%,var(--paper))}
#app .origin-task-command .origin-task-tools>input:focus{border-color:var(--accent);background:var(--paper)}
#app .origin-task-command .origin-task-order-pair{flex:none;margin:0}
#app .origin-task-command :is(.origin-task-order-pair select,.origin-density-button,.origin-task-sort-more-toggle){border-color:transparent;background-color:transparent;font-weight:650}
#app .origin-task-command :is(.origin-task-order-pair select,.origin-density-button,.origin-task-sort-more-toggle):hover{background-color:var(--hover)}
#app .origin-task-command .origin-task-order-pair select{min-width:0}
#app .origin-task-command .origin-task-sort-more:not([hidden]){flex-basis:100%}
#app .origin-task-filterbar{gap:6px 14px;margin:0 0 6px;padding:0 0 8px;border-bottom:1px solid var(--line)}
#app .origin-task-filterbar .origin-task-toolbar{order:-1}
#app .origin-task-filterbar .status-rail{gap:2px}
#app .origin-task-filterbar .status-marker{gap:7px;padding:4px 9px;border-color:transparent;background:none}
#app .origin-task-filterbar .status-marker:hover{background:var(--hover)}
#app .origin-task-filterbar .status-marker.active{border-color:var(--accent);background:var(--accent-bg)}
#app .origin-task-filterbar .status-marker strong{font-size:14px}
#app .origin-task-filterbar>.origin-task-summary{flex-basis:100%}
#app .origin-task-summary .origin-task-select-shown{margin-block:-4px;border-color:transparent;background:none;color:var(--accent-dark);text-decoration:none}
#app .origin-task-summary .origin-task-select-shown:hover:not(:disabled){background:var(--accent-bg)}

@media(max-width:1439px){#app .origin-task-filterbar{column-gap:8px}#app .origin-task-filterbar .tab-pills button{padding-inline:8px}#app .origin-task-filterbar .status-marker{padding-inline:6px}}
@media(max-width:1365px){#app .origin-task-filterbar .tab-pills button{padding-inline:5px}}

/* タスクの1件：線だけで区切り、よく使わない操作は触れたときに出す */
#app .origin-task-layout-list .origin-task-group{margin-bottom:14px}
#app .origin-task-layout-list .group-title{margin:0;padding:0 4px}
#app .origin-task-layout-list .item-row{margin:0;padding:12px 10px 12px 4px;border:0;border-bottom:1px solid var(--line-soft);border-radius:0;background:none;box-shadow:none}
#app .origin-task-layout-list .item-row:is(:hover,:focus-within){background:var(--hover);box-shadow:none}
#app .origin-task-layout-list.origin-tasks-compact .item-row{min-height:54px;padding-block:4px}
#app .origin-task-layout-list .item-row .origin-task-detail-arrow{opacity:0}
#app .origin-task-layout-list .item-row:is(:hover,:focus-within) .origin-task-detail-arrow{opacity:1}
/* 押せる高さは44pxのまま、色は内側の36pxだけに塗る */
#app .origin-task-layout-list .origin-task-inline-status{border:4px solid transparent;background-clip:padding-box;background-color:color-mix(in srgb,var(--state,var(--accent)) 11%,var(--paper));color:color-mix(in srgb,var(--state,var(--accent)) 62%,var(--ink));padding-block:3px;border-radius:13px}
#app .origin-task-layout-list .origin-task-inline-status option{background:var(--paper);color:var(--ink)}
#app .origin-task-layout-list .item-row .row-last .primary-mini{background:none;border-color:var(--line);color:var(--ink-soft)}
#app .origin-task-layout-list .item-row .row-last .primary-mini:hover{border-color:var(--success);background:var(--success-bg);color:var(--success)}
#app .origin-task-layout-list .item-row.origin-task-selected{background:var(--accent-bg)}
#app .task-columns-head{margin-bottom:0}

}
@media(min-width:771px) and (hover:hover) and (pointer:fine){
#app .origin-task-layout-list .item-row:not(:hover,:focus-within) .origin-list-quick-edit{opacity:0}
}
@media(min-width:771px){
/* 複数選択：一覧を動かさず、画面の下に浮かせる */
#app .workspace .bulkbar{position:fixed;top:auto;bottom:22px;left:calc(var(--side-width) + (100vw - var(--side-width))/2);z-index:40;width:max-content;max-width:calc(100vw - var(--side-width) - 40px);margin:0;padding:9px 12px 9px 18px;border-radius:20px;background:var(--glass-fill);-webkit-backdrop-filter:var(--glass-blur);backdrop-filter:var(--glass-blur);box-shadow:var(--glass-rim);color:var(--ink);transform:translateX(-50%)}
#app .workspace .bulkbar .spacer{flex:0 0 6px}
#app .workspace:has(.bulkbar){padding-bottom:150px}

/* 予定 */
#app .origin-schedule-toolbar{align-items:flex-start;padding:0;border:0;border-radius:0;background:none;margin-bottom:14px}
#app .origin-schedule-toolbar :is(.calendar-tools button,.secondary-button,.origin-jump-result){border-color:transparent;background:var(--soft-hover)}

/* 詳細：後ろの一覧が読めるまま、右に浮かせる */
#app .overlay{background:rgba(17,24,38,.26);backdrop-filter:none;-webkit-backdrop-filter:none;padding:12px}
#app .sheet{height:calc(100dvh - 24px - var(--origin-shared-toast-room,0px));border-radius:18px;box-shadow:0 24px 70px rgba(11,16,32,.3)}
}
:host([data-theme=dark]){--desk-pill:color-mix(in srgb,var(--ink) 16%,var(--paper))}
@media(prefers-reduced-motion:reduce){#app .tab-pills::before,#app .side-fold svg{transition:none}}`;

  function create({ mount, icon }) {
    const app = mount.querySelector('#app'), fold = document.createElement('button');
    let narrow = false;
    try { narrow = root.localStorage.getItem(KEY) === 'narrow'; } catch { /* 保存できない端末では、いつも開いて始める。 */ }
    fold.type = 'button'; fold.className = 'side-fold'; fold.setAttribute('aria-controls', 'sideNav');
    const show = () => {
      const closed = narrow && WIDE.matches;
      app.toggleAttribute('data-side', closed); if (closed) app.dataset.side = 'narrow';
      fold.setAttribute('aria-expanded', String(!closed)); fold.title = closed ? 'メニューを広げる' : 'メニューを折りたたむ';
      fold.innerHTML = `${icon('left', 17)}<span>${fold.title}</span>`;
    };
    fold.addEventListener('click', () => {
      narrow = !narrow; show();
      try { root.localStorage.setItem(KEY, narrow ? 'narrow' : 'wide'); } catch { /* 保存できない端末では、開いている間だけ変わる。 */ }
    });
    WIDE.addEventListener('change', show);
    mount.querySelector('#sideNav').append(fold);
    show();
  }

  root.WorkBoardOriginDesk = Object.freeze({ css, create });
})(globalThis);
