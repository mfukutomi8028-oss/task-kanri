// スマホの幅（770px以下）で使う操作と見た目。画面の内容は origin-modern-v372.js が作り、ここは
// 指の操作（スワイプ・長押し・引き下げ）、下から出る操作の一覧、完了の動きだけを受け持つ。
(function installOriginPhone(root) {
  'use strict';
  if (root.WorkBoardOriginPhone) return;
  const PHONE = root.matchMedia('(max-width:770px)'), CALM = root.matchMedia('(prefers-reduced-motion:reduce)');
  const isPhone = () => PHONE.matches, calm = () => CALM.matches;
  const FINISH_TIME = 520, PRESS_TIME = 420, SLOP = 9, ARM = 76, PULL = 110;
  // iPhoneは、本物の切り替えスイッチを指で押したときだけ軽く振動する。完了の丸の上に見えないスイッチを重ねる。
  const TAP_SWITCH = 'switch' in root.HTMLInputElement.prototype && root.navigator.maxTouchPoints > 0;
  const buzz = (length = 12) => { try { root.navigator.vibrate?.(length); } catch { /* 振動のない端末 */ } };
  const wait = time => new Promise(done => root.setTimeout(done, time));
  const CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M7.4 12.4l3.1 3.1 6.2-6.6"/></svg>';
  const DOTS = '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="19" cy="12" r="1.9"/></svg>';

  // 文字は、px で書かれた書式をまとめて読みやすい大きさへ直す（origin-text-size.js）。ここの大きさは、そのまま使う。
  const css = `
.phone-title,.phone-menu,.phone-check,.phone-more,.phone-search-close{display:none}
@media(max-width:770px){
:host{--phone-bar:62px;--phone-side:12px;--phone-foot:max(12px,calc(env(safe-area-inset-bottom,0px) - 12px));--phone-nav:calc(var(--phone-bar) + var(--phone-foot));--phone-ease:cubic-bezier(.2,.8,.2,1);--phone-spring:cubic-bezier(.3,1.45,.5,1)}
#app button,#app label,#app [data-action]{touch-action:manipulation}
#app :is(button,.phone-chip):active{transition:transform .08s;transform:scale(.97)}

/* 上の帯 */
/* ぼかしは帯の後ろに敷く。帯そのものをぼかすと、中の「追加」ボタンが画面ではなく帯を基準に置かれてしまう。 */
#app .header{padding-top:env(safe-area-inset-top,0px);background:none;backdrop-filter:none;-webkit-backdrop-filter:none;border-bottom:0}
#app .header::before{content:"";position:absolute;inset:0;z-index:-1;background:var(--bg);transition:background .2s,box-shadow .2s}
#app[data-scrolled] .header::before{background:var(--glass-bar);-webkit-backdrop-filter:var(--glass-blur);backdrop-filter:var(--glass-blur);box-shadow:0 1px 0 color-mix(in srgb,var(--line) 70%,transparent)}
#app .header-inner{min-height:56px;padding:0 6px 0 16px;gap:8px}
#app :is(.brand,#originSettingsToggle,.kbd){display:none}
.phone-title{display:block;flex:1 1 auto;min-width:0;line-height:1.25}
.phone-title strong{display:block;overflow:hidden;font-size:22px;font-weight:800;letter-spacing:-.02em;text-overflow:ellipsis;white-space:nowrap;transform-origin:0 50%;transition:transform .2s var(--phone-ease)}
.phone-title small{display:block;overflow:hidden;color:var(--muted);font-size:13px;font-weight:600;text-overflow:ellipsis;white-space:nowrap}
#app[data-scrolled] .phone-title strong{transform:scale(.86)}
#app .header-tools{flex:0 0 auto;gap:0;padding:0 2px;border-radius:24px;background:var(--paper);box-shadow:0 1px 3px rgba(24,33,58,.08)}
#app[data-scrolled] .header-tools{background:color-mix(in srgb,var(--paper) 62%,transparent)}
#app .header-tools .icon-button{border-radius:22px}
#app .header-inner:focus-within:has(.searchbox:focus-within) .phone-title{visibility:hidden}
#app .searchbox:focus-within{position:fixed;left:10px;right:10px;top:calc(6px + env(safe-area-inset-top,0px));width:auto}
#app .searchbox:focus-within .phone-search-close{display:grid;flex:none;place-items:center;width:44px;height:44px;margin-right:-12px;border:0;background:none;color:var(--ink-soft)}
#app .searchbox input::-webkit-search-cancel-button{display:none}
#app .search-results{position:fixed;left:10px;right:10px;top:calc(58px + env(safe-area-inset-top,0px));width:auto;max-width:none;max-height:calc(var(--phone-visible,100dvh) - 76px);overflow:auto;border-radius:16px}

/* 本文 */
#app .workspace{padding:4px 12px calc(var(--phone-nav) + 36px)}
#app .workspace:has(.bulkbar){padding-bottom:calc(var(--phone-nav) + 240px)}
#app .page-heading{min-height:0;margin:0 0 10px;gap:8px}
/* 題名は上の帯に出す。一覧へ戻るボタンを持つ見出しと、作るボタンはそのまま残す */
#app .page-heading>div:first-child:not(:has(>[data-action$="-back"])){position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
#app .page-heading:not(:has(>:is(button,a),[data-action$="-back"],.heading-meta :is(button,select,a):not(.origin-page-primary)),:has(.origin-memo-header-switch)){margin:0;height:0;overflow:hidden}
#app .heading-meta{margin:0;width:100%;overflow-x:auto;scrollbar-width:none}
#app .heading-meta>:is(span:not(.project-chooser)),#app .origin-page-primary{display:none}
#app .surface{border:0;border-radius:18px;box-shadow:0 1px 2px rgba(24,33,58,.05)}
#app .surface-section{padding:14px 14px 10px}
#app .section-head{align-items:center;flex-wrap:nowrap;margin-bottom:6px}
#app .section-head h2{font-size:18px}
#app .section-head .text-button{margin-right:0;padding-inline:0}
#app :is(input,select,textarea){font-size:16px}
#app.phone-entering-next .workspace{animation:phone-next .2s var(--phone-ease)}
#app.phone-entering-back .workspace{animation:phone-back .2s var(--phone-ease)}

/* 下の帯：浮いたガラスに5つの行き先、右に「追加」。押した所や、なぞった所へ印が滑る */
#app .mobile-nav{position:fixed;inset:auto calc(var(--phone-side) + var(--phone-bar) + 4px) var(--phone-foot) var(--phone-side);z-index:40;display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:0;min-height:0;height:var(--phone-bar);margin:0;padding:4px;border:0;border-radius:31px;background:var(--glass-fill);-webkit-backdrop-filter:var(--glass-blur);backdrop-filter:var(--glass-blur);box-shadow:var(--glass-rim);touch-action:none;-webkit-touch-callout:none;-webkit-user-select:none;user-select:none;transition:transform .28s var(--phone-ease),height .28s var(--phone-ease)}
#app .mobile-nav::before{content:"";position:absolute;inset:4px auto 4px 4px;width:calc((100% - 8px)/5);border-radius:27px;background:color-mix(in srgb,var(--accent) 13%,transparent);box-shadow:inset 0 1px 0 color-mix(in srgb,#fff 40%,transparent);transform:translateX(calc(var(--tab,0)*100%));transition:transform .35s var(--phone-spring)}
#app .mobile-nav[data-tracing]::before{transform:translateX(calc(var(--tab,0)*100%)) scale(1.1,1.14);transition-duration:.09s}
#app .mobile-nav button{position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;width:auto;min-width:0;height:100%;min-height:0;margin:0;padding:0;border:0;border-radius:27px;background:none;color:color-mix(in srgb,var(--ink) 60%,var(--ink-soft));font-size:12px;font-weight:650;line-height:1.2;white-space:nowrap}
#app .mobile-nav button.active{background:none;color:color-mix(in srgb,var(--accent-dark) 60%,var(--ink));font-weight:800}
#app .mobile-nav button svg{flex:none;width:23px;height:23px;transition:transform .3s var(--phone-spring)}
#app .mobile-nav button.active svg,#app .mobile-nav button.is-under svg{transform:scale(1.1)}
#app .mobile-nav button span{max-height:16px;overflow:hidden;transition:max-height .24s var(--phone-ease),opacity .16s,margin .24s var(--phone-ease)}
#app #createBtn{position:fixed;right:var(--phone-side);bottom:calc(var(--phone-foot) + 2px);z-index:1;width:58px;height:58px;min-height:0;padding:0;border:0;border-radius:50%;box-shadow:0 8px 22px color-mix(in srgb,var(--accent) 34%,transparent),inset 0 1px 0 rgba(255,255,255,.32);gap:0;font-size:0;transition:transform .25s var(--phone-spring),width .28s var(--phone-ease),height .28s var(--phone-ease),opacity .15s}
/* 下へ読み進めている間は低くして、一覧を広く見せる。5つとも押せる。 */
#app[data-compact] .mobile-nav:not(:has(:focus-visible)){height:48px}
#app[data-compact] .mobile-nav:not(:has(:focus-visible)) button span{max-height:0;margin-top:-3px;opacity:0}
#app[data-compact] #createBtn{width:48px;height:48px;bottom:var(--phone-foot)}
#app::after{content:"";position:fixed;inset:auto 0 0;z-index:28;height:calc(var(--phone-nav) + 6px);background:linear-gradient(transparent,var(--bg) 88%);pointer-events:none}
@media(max-width:359px){:host{--phone-side:8px}#app #createBtn{width:52px;height:52px;bottom:calc(var(--phone-foot) + 5px)}#app .mobile-nav{right:66px;padding-inline:2px}#app .mobile-nav::before{left:2px;width:calc((100% - 4px)/5)}}
#app #createBtn svg{width:26px;height:26px;transition:transform .25s var(--phone-spring)}
#app #createBtn[aria-expanded=true] svg{transform:rotate(135deg)}
#app:has(.bulkbar) #createBtn,#app.phone-typing #createBtn{opacity:0;pointer-events:none;transform:scale(.6)}
#app.phone-typing .workspace{padding-bottom:calc(var(--phone-gap,0px) + 92px)}
#app.phone-typing .mobile-nav{transform:translateY(calc(100% + 60px))}
#app #createMenu:not([hidden]){inset:auto var(--phone-side) calc(var(--phone-nav) + 14px) auto;display:flex;flex-direction:column;align-items:flex-end;gap:10px;min-width:0;padding:0;border:0;background:none;box-shadow:none}
#app #createMenu::before{content:"";position:fixed;inset:0;z-index:-1;background:var(--glass-veil);-webkit-backdrop-filter:var(--glass-blur);backdrop-filter:var(--glass-blur);animation:phone-fade .16s}
#app #createMenu .pop-row{width:auto;min-height:50px;padding:10px 20px 10px 16px;border-radius:25px;background:var(--paper);box-shadow:0 4px 16px rgba(20,28,50,.14);font-size:16px;animation:phone-rise .26s var(--phone-spring) both}
#app #createMenu .pop-row:nth-last-child(2){animation-delay:.03s}#app #createMenu .pop-row:nth-last-child(3){animation-delay:.06s}#app #createMenu .pop-row:nth-last-child(4){animation-delay:.09s}#app #createMenu .pop-row:nth-last-child(5){animation-delay:.12s}
#app:has(#createMenu:not([hidden])) .header{z-index:56}

/* 下から出る面。つまみを引き下げて閉じられる */
#app .side-nav{inset:auto 8px 8px;z-index:90;width:auto;height:auto;max-height:86dvh;padding:26px 14px max(14px,calc(env(safe-area-inset-bottom,0px) - 8px));overflow-y:auto;overscroll-behavior:contain;border:0;border-radius:28px;box-shadow:0 -10px 40px rgba(17,24,38,.2);transform:translateY(calc(100% + 24px));transition:transform .3s var(--phone-ease),visibility .3s}
#app .side-nav.is-open{transform:none}
#app .side-nav.is-open~.side-backdrop{animation:phone-fade .2s}
#app .side-nav .side-list{max-height:none;overflow:visible}
#app .side-link{min-height:48px;font-size:16px;border-radius:12px}
#app .side-heading{padding-left:4px;font-size:13px}
.phone-menu{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-bottom:6px}
.phone-menu button{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;min-height:76px;padding:8px 4px;border:0;border-radius:16px;background:var(--bg);color:var(--ink);font:inherit;font-size:14px;font-weight:700}
.phone-menu button svg{color:var(--accent-dark)}
.phone-menu button[aria-current=page]{background:var(--accent-bg);color:var(--accent-dark)}
#app:has(#originSettingsPanel:not([hidden])) .header{z-index:95}
#app #originSettingsPanel{position:fixed;inset:auto 0 var(--phone-gap,0px);z-index:2;width:auto;max-width:none;max-height:calc(var(--phone-visible,100dvh) - 34px);padding:26px 18px calc(18px + env(safe-area-inset-bottom,0px));overflow-y:auto;border:0;border-radius:22px 22px 0 0;box-shadow:0 0 0 100vmax rgba(17,24,38,.42);animation:phone-up .3s var(--phone-ease)}
:is(#app .side-nav,#app #originSettingsPanel,#app .sheet-head,.phone-sheet-body)::before{content:"";position:absolute;top:9px;left:50%;width:38px;height:5px;margin-left:-19px;border-radius:3px;background:var(--line)}
#app .overlay{inset:0 0 var(--phone-gap,0px);align-items:flex-end;background:rgba(17,24,38,.42);transition:opacity .2s,display .2s allow-discrete}
#app .overlay[hidden]{opacity:0;pointer-events:none}
#app .sheet{width:100%;max-width:none;border:0;border-radius:22px 22px 0 0;transition:transform .3s var(--phone-ease)}
#app .overlay[hidden] .sheet{transform:translateY(60%)}
@starting-style{#app .overlay:not([hidden]){opacity:0}#app .overlay:not([hidden]) .sheet{transform:translateY(100%)}}
#app .sheet:not([data-origin-keyboard=true]){height:auto;max-height:calc(var(--phone-visible,100dvh) - 34px - var(--origin-shared-toast-room,0px))}
#app .sheet[data-origin-keyboard=true]{height:auto;max-height:calc(var(--phone-visible,100dvh) - 6px - var(--origin-shared-toast-room,0px))}
#app .sheet-head{position:relative;padding:24px 16px 10px;touch-action:none}
#app .sheet-head h2{font-size:20px;line-height:1.45}
#app .sheet-body{padding:12px 16px 20px}
#app .sheet-foot{padding:10px 16px max(12px,env(safe-area-inset-bottom,0px))}
/* 入力中は見える範囲が半分ほどになる。題名とボタンを低くして、書いている文字の場所を広く取る。 */
#app .sheet[data-origin-keyboard=true] .sheet-head{padding:8px 12px 6px 16px}
#app .sheet[data-origin-keyboard=true] .sheet-head::before,#app .sheet[data-origin-keyboard=true] :is(.origin-draft-state,.sheet-kicker){display:none}
#app .sheet[data-origin-keyboard=true] .sheet-head h2{overflow:hidden;font-size:16px;text-overflow:ellipsis;white-space:nowrap}
#app .sheet[data-origin-keyboard=true] .sheet-foot{padding:6px 12px}
#app .sheet[data-origin-keyboard=true]:has(.origin-detail-reading) .sheet-foot{display:none}
#app .sheet[data-origin-keyboard=true] :is(.origin-reader-nav,.origin-detail-pager){position:static}
/* 作成と編集：書く欄、1行ずつの項目、「くわしく入力」 */
#app .sheet:has(#editForm:is([data-kind=tasks],[data-kind=events],[data-kind=todos],[data-kind=memos])) :is(.sheet-head,.sheet-body){background:var(--bg)}
#app .sheet:has(#editForm) .sheet-head{border-bottom-color:transparent}
#app #editForm :is(.origin-task-editor,.origin-todo-edit-fields,.origin-memo-edit-fields,.form-grid:has(>.phone-write)){display:flex;flex-direction:column;gap:12px}
#app .sheet .origin-draft-state:not([data-unsaved=true],[data-saving=true]){display:none}
#app .sheet:has(#editForm[data-id=""]) .origin-sheet-primary{grid-template-columns:minmax(0,1fr)}
#app .sheet:has(#editForm[data-id=""]) .origin-sheet-primary [data-action=close]{display:none}
#app .origin-sheet-primary button{min-height:48px;padding-inline:8px;border-radius:14px;font-size:16px;white-space:nowrap}
.phone-label{font-size:15px;font-weight:600;line-height:1.4}
#app .phone-write{padding:12px 16px 8px;border-radius:16px;background:var(--paper)}
#app .phone-write .form-field{display:block;margin:0;padding:0}
#app .phone-write :is(.phone-label,.help,.form-field>label:not(.form-field)){display:inline;margin:0;color:var(--muted);font-size:13px;font-weight:600;line-height:1.5}
#app .phone-write .help{margin-left:8px;color:var(--red)}
#app .phone-write .form-field+.form-field{margin-top:8px;padding-top:10px;border-top:1px solid var(--line-soft)}
#app .phone-write :is(input[name=title],textarea,.origin-note-editable){box-sizing:border-box;width:100%;margin:0;padding:6px 0 10px;border:0;border-radius:0;background:none;box-shadow:none;color:var(--ink);outline:0;resize:none}
#app .phone-write input[name=title]{min-height:46px;font-size:20px;font-weight:700}
#app .phone-write :is(textarea,.origin-note-editable){min-height:92px;font-size:16px;line-height:1.7}
#app .phone-write .origin-memo-body-input{min-height:180px}
#app .phone-write:focus-within{box-shadow:inset 0 0 0 2px var(--accent)}
#app .phone-write [aria-invalid=true]{box-shadow:inset 0 -2px 0 var(--red)}
/* 書式の道具は、本文を書いている間だけ、キーボードのすぐ上に1列で出す */
#app .phone-write .form-field:has(>.origin-note-format-tools){display:flex;flex-direction:column}
#app .phone-write .origin-note-format-tools{position:sticky;bottom:-20px;z-index:2;order:3;display:none;flex-flow:row nowrap;align-items:center;gap:4px;margin:0 -16px -8px;padding:4px 10px;overflow-x:auto;scrollbar-width:none;border:0;border-top:1px solid var(--line-soft);border-radius:0 0 16px 16px;background:var(--paper)}
#app .phone-write .form-field:focus-within>.origin-note-format-tools{display:flex}
#app :is(.phone-write,.comment-body) .origin-note-format-tools :is(*){flex-shrink:0;white-space:nowrap}
#app .phone-write .origin-note-format-tools>*{flex-wrap:nowrap;margin:0}
#app .phone-write :is(.origin-note-format-hint,.origin-note-format-label){display:none}
#app .phone-fields{padding:0 16px;border-radius:16px;background:var(--paper)}
#app .phone-fields>*{margin:0;padding:0;border:0}
#app .phone-fields>*+*{border-top:1px solid var(--line-soft)}
#app .phone-fields :is(label.form-field,.date-pick-field>label,.origin-schedule-duration,.origin-related-picker,fieldset:has(.origin-memo-palette)){position:relative;display:grid;grid-template-columns:92px minmax(0,1fr);align-items:center;gap:0 8px;min-height:54px;margin:0;padding:0;color:var(--ink-soft)}
#app .phone-fields .schedule-days label.form-field+label.form-field{border-top:1px solid var(--line-soft)}
#app .phone-fields :is(input:not([type=checkbox],[type=radio]),select){box-sizing:border-box;width:100%;min-width:0;min-height:52px;margin:0;padding:0 4px;border:0;border-radius:8px;background-color:transparent;box-shadow:none;color:var(--ink);font-size:16px;font-weight:600}
/* 日付は、行のどこを押しても端末の選択が開く */
#app .phone-fields .date-touch-control{position:static;min-height:52px;padding:0 4px;border:0;background:none;box-shadow:none}
#app .phone-fields .date-touch-mark{order:2;margin-left:auto}
/* 幅の狭い端末では、日付と時刻がすべて読めるように、項目名の幅を詰めて印を省く。 */
@media(max-width:359px){#app .phone-fields :is(label.form-field,.date-pick-field>label){grid-template-columns:74px minmax(0,1fr)}#app .phone-fields .date-touch-control:has([type=datetime-local]) .date-touch-mark{display:none}#app .phone-fields .date-touch-text{font-size:15px}}
#app .phone-fields label:has(.date-touch-control:focus-within){border-radius:8px;box-shadow:0 0 0 2px var(--accent)}
#app :is(.phone-fields,.phone-extra) .date-picks{flex-wrap:nowrap;gap:8px;margin:0 -16px;padding:2px 16px 12px;overflow-x:auto;scrollbar-width:none}
#app :is(.phone-fields,.phone-extra) .date-picks button{flex:none;font-size:14px}
#app .phone-fields .schedule-all-day{display:flex;justify-content:space-between;flex-direction:row-reverse}
#app .phone-fields .schedule-all-day span{font-size:15px;font-weight:600}
#app .phone-fields :is(.schedule-all-day input,[name=pinned]){appearance:none;-webkit-appearance:none;position:relative;flex:none;justify-self:end;width:52px!important;height:32px;min-height:32px!important;margin:0;border:0;border-radius:16px;background:color-mix(in srgb,var(--muted) 48%,var(--paper));transition:background .2s}
#app .phone-fields :is(.schedule-all-day input,[name=pinned])::before{content:"";position:absolute;top:3px;left:3px;width:26px;height:26px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(20,28,50,.3);transition:transform .22s var(--phone-spring)}
#app .phone-fields :is(.schedule-all-day input,[name=pinned]):checked{background:var(--accent)}
#app .phone-fields :is(.schedule-all-day input,[name=pinned]):checked::before{transform:translateX(20px)}
#app .phone-fields label:has(>[name=pinned]){display:flex;flex-direction:row-reverse!important;justify-content:space-between}
#app .phone-fields :is(.schedule-all-day,.schedule-days,[data-schedule-times])[hidden],#app .phone-fields[hidden]{display:none!important}
#app .phone-fields .origin-schedule-duration:not(#_){grid-template-columns:84px repeat(3,minmax(0,1fr))}
#app .phone-fields :is(.origin-schedule-duration,.origin-related-picker)>span:first-child{font-size:15px;font-weight:600}
#app .phone-fields .origin-schedule-duration button{min-height:44px;padding:0 4px;border:0;border-radius:12px;background:var(--bg);font-size:14px}
#app .phone-fields .origin-task-pick{min-width:0}
#app .phone-fields .origin-task-pick-open{min-height:50px;padding:0 4px;border:0;background:none;font-size:16px}
#app .phone-fields .origin-related-picker-hint{grid-column:1/-1}
#app .phone-fields .origin-related-picker-hint:empty{display:none}
#app .phone-fields fieldset legend{float:left;grid-column:1;padding:0;font-size:15px;font-weight:600}
#app .phone-fields .origin-memo-palette{display:flex;justify-content:space-between;grid-column:2;gap:0;padding:0}
#app .phone-fields .origin-memo-palette label{position:relative;display:grid;flex:0 1 44px;place-items:center;width:44px;min-width:0;min-height:52px;padding:0;border:0;background:none;font-size:0}
#app .phone-fields .origin-memo-palette input{position:absolute;inset:0;width:100%;height:100%;min-height:0;margin:0;opacity:0}
#app .phone-fields .origin-memo-swatch{width:30px;height:30px;margin:0;border-radius:50%}
#app .phone-fields .origin-memo-palette label:has(:checked) .origin-memo-swatch{outline:2.5px solid var(--accent);outline-offset:3px}
#app .phone-fields .origin-memo-palette label:has(:focus-visible){border-radius:12px;box-shadow:0 0 0 2px var(--accent)}
#app .phone-extra{border-radius:16px;background:var(--paper)}
#app .phone-extra>summary{display:flex;align-items:center;justify-content:space-between;gap:10px;min-height:60px;padding:8px 16px;font-size:16px;font-weight:700;list-style:none}
#app .phone-extra>summary::-webkit-details-marker{display:none}
#app .phone-extra>summary small{display:block;color:var(--muted);font-size:13px;font-weight:500;line-height:1.5}
#app .phone-extra>summary svg{flex:none;transition:transform .22s var(--phone-ease)}
#app .phone-extra[open]>summary svg{transform:rotate(180deg)}
#app .phone-extra .origin-editor-block{margin:0;padding:14px 16px;border:0;border-top:1px solid var(--line-soft);border-radius:0;background:none}
#app #editForm>.origin-sheet-danger{display:grid;margin:20px 0 0;padding:0;border:0}
#app #editForm>.origin-sheet-danger .danger-button{width:100%;min-height:50px;border:0;border-radius:16px;background:var(--paper)}
#app #editForm>.origin-batch-options{margin:12px 0 0;padding:0 16px;border:0;border-radius:16px;background:var(--paper)}
#app #editForm>.origin-batch-options>summary{min-height:56px;align-content:center;font-size:16px}

/* 詳細：内容を先に、「前へ・次へ」と「見守る」は読み終わった所に置く */
#app .origin-detail-reading{display:flex;flex-direction:column}
#app .origin-detail-reading .origin-detail-pager{position:static;order:9;margin:18px 0 0;padding:12px 0 0;border:0;border-top:1px solid var(--line-soft)}
#app .origin-task-detail-canvas{display:flex;flex-direction:column;gap:12px}
#app :is(.origin-task-detail-aside,.origin-task-detail-main){display:contents}
#app .origin-task-detail-canvas .origin-task-watch{order:9}
#app .sheet-foot:has(.origin-task-more-actions){position:relative;overflow:visible}
#app .origin-sheet-actions:has(>.origin-task-more-actions) .origin-sheet-dismiss{display:none}
#app .origin-sheet-primary:has(>.origin-sheet-dismiss){grid-template-columns:minmax(0,1fr)}
#app .origin-sheet-actions:has(>.origin-task-more-actions){display:grid;grid-template-columns:minmax(0,1fr) 48px;gap:8px}
#app .origin-task-more-actions{margin:0;padding:0;border:0}
#app .origin-task-more-actions>summary{position:relative;display:grid;place-items:center;width:48px;height:48px;min-height:0;padding:0;border:1px solid var(--line);border-radius:14px;font-size:0;list-style:none}
#app .origin-task-more-actions>summary::-webkit-details-marker{display:none}
#app .origin-task-more-actions>summary::after{content:"";position:absolute;inset:50% auto auto 50%;width:22px;height:5px;margin:-2.5px 0 0 -11px;border:0;background:radial-gradient(circle,var(--ink-soft) 2px,transparent 2.4px) 0 0/7.4px 5px;transform:none}
#app .origin-task-more-actions[open]>summary{background:var(--accent-bg)}
#app .origin-task-more-actions[open]>.origin-sheet-secondary{position:absolute;inset:auto 12px calc(100% + 8px);z-index:5;display:grid;grid-template-columns:1fr;gap:0;max-height:52dvh;margin:0;padding:6px 16px;overflow-y:auto;border:1px solid var(--line-soft);border-radius:18px;background:var(--paper);box-shadow:0 8px 40px rgba(17,24,38,.3);animation:phone-rise .2s var(--phone-ease)}
#app .origin-task-more-actions .secondary-button{justify-content:flex-start;width:100%;min-height:52px;padding:0 4px;border:0;border-radius:0;background:none;font-size:16px;text-align:left}
#app .origin-task-more-actions .secondary-button+.secondary-button{border-top:1px solid var(--line-soft)}
#app .comment-form:not(.is-writing,:has(.origin-note-editable:not(:empty))) :is(.origin-note-format-tools,.comment-changes,.people-picker,.phrase-menu,.comment-send,.comment-body>label){display:none}
#app .origin-task-more-actions [data-action=close]{display:none}
#app .comment-form :is(.comment-send,.comment-changes,.people-picker,.phrase-menu){order:2}
#app .comment-form .comment-send{order:1}
#app .comment-form .comment-send button{width:100%;min-height:48px;border-radius:14px}
#app .comment-form:not(.is-writing) .comment-body .origin-note-editable{min-height:50px}
#app .comment-body .origin-note-format-tools{display:flex;flex-flow:row nowrap;overflow-x:auto;scrollbar-width:none}
#app .comment-body .origin-note-format-tools>*{flex-wrap:nowrap}
dialog:not(.origin-inbox-dialog,.origin-message-host *){transition:transform .28s cubic-bezier(.2,.8,.2,1),opacity .2s,display .28s allow-discrete,overlay .28s allow-discrete}
dialog.status-ask:not(#_){box-sizing:border-box;width:100%;max-width:100%;max-height:calc(var(--phone-visible,100dvh) - 34px);margin:auto 0 0;padding:22px 18px calc(18px + env(safe-area-inset-bottom,0px));overflow-y:auto;overscroll-behavior:contain;border:0;border-radius:22px 22px 0 0;transform:translateY(100%)}
dialog.status-ask[open]:not(#_){transform:none}
@starting-style{dialog.status-ask[open]:not(#_){transform:translateY(100%)}}
dialog.status-ask:not(#_)>form{width:auto;padding:0}
dialog.status-ask::before{content:"";display:block;width:38px;height:5px;margin:-12px auto 14px;border-radius:3px;background:var(--line)}
#app .origin-inbox-dialog{width:100%;max-width:100%;height:calc(var(--phone-visible,100dvh) - 34px);max-height:none;margin:auto 0 0;border:0;border-radius:22px 22px 0 0}
:host([data-keyboard]) dialog:modal{top:auto;bottom:var(--phone-gap,0px);margin-bottom:0;max-height:calc(var(--phone-visible,100dvh) - 6px)}
dialog:not(#_) :is(input,select,textarea){font-size:16px}
dialog::backdrop{background:rgba(17,24,38,.42)}
.phone-pulling{transition:none!important}

/* 見えている範囲を測るためだけの、見えない枠 */
.phone-ruler{position:fixed;inset:0;visibility:hidden;pointer-events:none}

/* 件数や「すべて見る」は、入らないとき次の行へ送る */
#app .day-grid .section-head{flex-wrap:wrap}

/* 指の操作の案内 */
.phone-hint{display:flex;flex-wrap:wrap;align-items:center;gap:0 10px;margin:0 0 12px;padding:6px 6px 6px 16px;border-radius:14px;background:var(--accent-bg);color:var(--ink)}
.phone-hint p{flex:1 1 180px;margin:0;font-size:14px;line-height:1.6}
.phone-hint button{flex:none;margin-left:auto;min-height:44px;padding:0 12px;border:0;border-radius:10px;background:none;color:var(--accent-dark);font:inherit;font-size:14px;font-weight:700}

/* 項目の操作の一覧。画面の端から少し離した、丸い面 */
#phoneSheet{color:var(--ink);background:var(--paper)}
dialog#phoneSheet.status-ask:not(#_){width:calc(100% - 16px);max-width:none;margin:auto 8px 8px;padding-bottom:max(18px,calc(env(safe-area-inset-bottom,0px) - 6px));border-radius:28px;transform:translateY(calc(100% + 24px))}
dialog#phoneSheet.status-ask[open]:not(#_){transform:none}
@starting-style{dialog#phoneSheet.status-ask[open]:not(#_){transform:translateY(calc(100% + 24px))}}
#phoneSheet h2{display:-webkit-box;margin:0;overflow:hidden;font-size:18px;line-height:1.5;overflow-wrap:anywhere;-webkit-box-orient:vertical;-webkit-line-clamp:3}
dialog#phoneSheet .phone-chip{display:inline-flex;flex-direction:row;width:auto;margin:0}
#phoneSheet h3{margin:16px 0 8px;color:var(--muted);font-size:14px;font-weight:700}
.phone-chips{display:flex;flex-wrap:wrap;gap:8px}
.phone-chip{display:inline-flex;align-items:center;gap:6px;min-height:46px;padding:8px 16px;border:1.5px solid var(--line);border-radius:23px;background:var(--paper);color:var(--ink);font:inherit;font-size:15px;font-weight:650}
.phone-chip small{color:var(--muted);font-size:13px;font-weight:500}
.phone-chip[aria-pressed=true]{border-color:var(--accent);background:var(--accent-bg);color:var(--accent-dark)}
.phone-date{position:relative}
.phone-date input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;font-size:16px}
.phone-date input::-webkit-calendar-picker-indicator{position:absolute;inset:0;width:100%;height:100%}
.phone-date:focus-within{outline:3px solid var(--origin-focus-ring);outline-offset:2px}
.phone-rows{display:grid;margin-top:12px;border-top:1px solid var(--line-soft)}
.phone-rows button{display:flex;align-items:center;gap:14px;width:100%;min-height:54px;padding:8px 4px;border:0;border-bottom:1px solid var(--line-soft);background:none;color:var(--ink);font:inherit;font-size:16px;font-weight:600;text-align:left}
.phone-rows button:last-child{border-bottom:0}
.phone-rows button:disabled{display:none}
.phone-rows svg{flex:none;color:var(--accent-dark)}

/* 1件の行。左の丸で完了、件名で詳細、右の「…」で操作の一覧 */
.phone-check{position:relative;display:grid;flex:none;place-items:center;width:48px;height:48px}
.phone-check button{display:grid;place-items:center;width:48px;height:48px;padding:0;border:0;border-radius:50%;background:none}
.phone-check svg{width:27px;height:27px;fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;overflow:visible}
.phone-check circle{stroke:color-mix(in srgb,var(--muted) 62%,var(--paper));transition:fill .16s,stroke .16s}
.phone-check path{stroke:var(--paper);stroke-width:2.4;stroke-dasharray:16;stroke-dashoffset:16;transition:stroke-dashoffset .24s .08s var(--phone-ease,ease)}
.phone-check[data-tone=late] circle{stroke:var(--red)}
.phone-check[data-done] circle,.is-finishing .phone-check circle{fill:var(--success);stroke:var(--success)}
.phone-check[data-done] path,.is-finishing .phone-check path{stroke-dashoffset:0}
.phone-check input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0}
.phone-check input[data-action]{cursor:pointer}
.phone-check:has(input:focus-visible){border-radius:50%;outline:3px solid var(--origin-focus-ring);outline-offset:-4px}
.is-finishing .phone-check svg{animation:phone-pop .36s var(--phone-spring,ease)}
.phone-more{display:grid;flex:none;place-items:center;width:44px;height:48px;padding:0;border:0;border-radius:12px;background:none;color:var(--muted)}
#app .phone-row{position:relative;display:block;min-height:0;margin:0;padding:0;overflow:hidden;border:0;border-radius:0;background:none;box-shadow:none;touch-action:pan-y;-webkit-touch-callout:none;-webkit-user-select:none;user-select:none}
#app .phone-row+.phone-row::before{content:"";position:absolute;z-index:1;top:0;left:50px;right:0;height:1px;background:var(--line-soft)}
.phone-face{position:relative;display:flex;align-items:flex-start;min-height:60px;padding:4px 0;background:var(--paper)}
.phone-row.is-swiping .phone-face{transition:none}
/* 件名の下の行を押しても開く */
.phone-row .phone-main{position:relative}
.phone-row .phone-main>:is(.item-name,.todo-text)::after{content:"";position:absolute;inset:0}
.phone-face{transition:transform .28s var(--phone-ease,ease)}
.phone-row:has(.item-name:active,.todo-text:active) .phone-face{background:var(--hover)}
.phone-main{flex:1 1 auto;align-self:center;min-width:0;padding:9px 0 9px}
#app .phone-main :is(.item-name,.todo-text){display:block;width:100%;min-height:0;margin:0;padding:0;border:0;background:none;color:var(--ink);font-size:16px;font-weight:650;line-height:1.5;text-align:left;white-space:normal}
#app .phone-main .phone-name{display:-webkit-box;overflow:hidden;overflow-wrap:anywhere;-webkit-box-orient:vertical;-webkit-line-clamp:2}
.phone-main :is(.item-name,.todo-text)::after{content:"";position:absolute;inset:0 44px 0 48px}
.phone-meta{display:flex;flex-wrap:wrap;gap:1px 10px;max-height:1.5em;margin:2px 0 0;overflow:hidden;color:var(--muted);font-size:14px;line-height:1.5}
.phone-meta:empty{display:none}
.phone-meta>*{min-width:0;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.phone-meta .is-late{color:var(--red);font-weight:700}.phone-meta .is-today{color:var(--accent-dark);font-weight:700}
.phone-meta .is-high{color:var(--warn);font-weight:700}
.phone-note{display:-webkit-box;margin:4px 0 0;overflow:hidden;color:var(--ink-soft);font-size:14px;line-height:1.55;overflow-wrap:anywhere;-webkit-box-orient:vertical;-webkit-line-clamp:2}
.phone-back{position:absolute;inset:0;display:flex;align-items:center;justify-content:space-between;padding:0 20px;color:#fff;font-size:15px;font-weight:750;opacity:.72;transition:opacity .12s}
.phone-back[data-side=right]{background:#23786e}.phone-back[data-side=left]{justify-content:flex-end;background:#a35a2c}
.phone-back span{display:inline-flex;align-items:center;gap:8px;transform:scale(.9);transition:transform .2s var(--phone-spring,ease)}
.phone-back.is-armed{opacity:1}.phone-back.is-armed span{transform:scale(1.08)}
.phone-row.is-finishing{pointer-events:none}
.phone-row.is-finishing .phone-name{color:var(--muted);text-decoration:line-through;text-decoration-color:var(--success)}
.phone-row.is-away .phone-face{transform:translateX(105%)!important}
.phone-row.is-leaving{opacity:0;transition:height .22s var(--phone-ease,ease),opacity .18s}
.phone-spark{position:absolute;left:24px;top:24px;width:6px;height:6px;margin:-3px;border-radius:50%;pointer-events:none}
#app .phone-row .origin-task-select-hit{position:static;display:grid;flex:none;place-items:center;width:48px;height:48px;margin:0;padding:0}
#app .phone-row .origin-task-select-hit::after{content:"";position:absolute;inset:0;z-index:2}
#app .phone-row .origin-task-select-hit{background:none;box-shadow:none;outline:0}
#app .phone-row .task-select-check{position:relative;z-index:3;width:25px;height:25px;margin:0;border-radius:8px}
#app .phone-row.origin-task-selected .phone-face{background:var(--accent-bg)}

/* まとまりの見出しと一覧 */
#app .work-collection:not(.origin-task-layout-board){padding:0;overflow:visible;background:none;box-shadow:none}
#app .origin-task-layout-list .origin-task-group{margin:0 0 14px;padding:0;border:0;background:none}
#app .origin-task-layout-list .group-title{position:sticky;top:calc(56px + env(safe-area-inset-top,0px));z-index:3;margin:0;padding:0;border:0;background:var(--bg)}
#app .origin-task-group-toggle{min-height:44px;padding:6px 6px;font-size:15px}
#app .origin-task-layout-list .origin-task-group-rows{overflow:hidden;border-radius:18px;background:var(--paper);box-shadow:0 1px 2px rgba(24,33,58,.05)}

/* ボード：1列ずつ横へめくり、長押しでカードを動かす */
#app .origin-board-lane-nav{position:sticky;top:calc(56px + env(safe-area-inset-top,0px));z-index:4;display:flex;gap:8px;margin:0 -12px 8px;padding:6px 12px;overflow-x:auto;scrollbar-width:none;background:var(--bg)}
#app .origin-board-lane-nav button{display:inline-flex;flex-direction:row;align-items:center;flex:none;min-height:44px;padding:6px 14px;border:1.5px solid var(--line);border-radius:22px;background:var(--paper);color:var(--ink-soft);font-size:15px;font-weight:700;white-space:nowrap;transition:background .2s,color .2s,border-color .2s}
#app .origin-board-lane-nav button[aria-current=true]{border-color:var(--accent);background:var(--accent);color:var(--on-accent)}
#app .origin-board-lane-nav small{display:inline;margin-left:4px;color:inherit;opacity:.82}
#app .origin-task-layout-board{display:flex;align-items:flex-start;gap:10px;margin:0 -12px;padding:0 12px 14px;overflow-x:auto;overscroll-behavior-x:contain;scroll-padding-inline:12px;scroll-snap-type:x mandatory;scrollbar-width:none;border:0;border-radius:0;background:none;box-shadow:none}
#app .origin-task-layout-board>.origin-task-group{flex:0 0 min(86%,360px);width:auto;min-height:46dvh;margin:0;padding:4px 8px 12px;scroll-snap-align:start;border:0;border-top:3px solid var(--lane,var(--line));border-radius:16px;background:color-mix(in srgb,var(--line-soft) 70%,var(--paper));transition:background .18s,box-shadow .18s}
#app .origin-task-layout-board.is-dragging{scroll-snap-type:none}
#app .origin-task-layout-board>.origin-task-group.is-over{background:var(--accent-bg);box-shadow:inset 0 0 0 2px var(--accent)}
#app .origin-task-layout-board .origin-task-group-rows:not([hidden]){display:grid;gap:8px;max-height:none;overflow:visible}
#app .origin-task-layout-board .phone-row{border-radius:14px;box-shadow:0 1px 3px rgba(24,33,58,.09);touch-action:pan-x pan-y}
#app .origin-task-layout-board .phone-row::before{display:none}
#app .origin-task-layout-board .phone-row.is-lifted{box-shadow:inset 0 0 0 2px var(--accent)}
#app .origin-task-layout-board .phone-row.is-lifted .phone-face{opacity:.25}
.phone-ghost{position:fixed;z-index:70;left:0;top:0;border-radius:14px;overflow:hidden;background:var(--paper);box-shadow:0 18px 44px rgba(17,24,38,.3);pointer-events:none;will-change:transform}

/* 切り替え（なぞるように動く背景）と、絞り込み */
#app .tab-pills{position:relative;gap:0;padding:3px;border:0;border-radius:14px;background:color-mix(in srgb,var(--line) 62%,var(--bg))}
#app .tab-pills::before{content:"";position:absolute;top:3px;bottom:3px;left:0;width:var(--pill-w,0);border-radius:11px;background:var(--phone-pill,var(--paper));box-shadow:0 1px 4px rgba(20,28,50,.16);transform:translateX(var(--pill-x,0));transition:transform .28s var(--phone-ease),width .28s var(--phone-ease)}
#app .tab-pills button{position:relative;flex:1 0 auto;min-height:44px;background:none;font-size:15px}
#app .tab-pills button:is(.active,[aria-pressed=true]){border-color:transparent;box-shadow:none;background:none;color:var(--accent-dark)}
#app :is(.origin-task-toolbar,.origin-today-groups).tab-pills,#app .origin-task-toolbar .tab-pills{gap:8px;padding:2px 0;border-radius:0;background:none;scrollbar-width:none}
#app :is(.origin-today-groups.tab-pills,.origin-task-toolbar .tab-pills)::before{display:none}
#app :is(.origin-today-groups.tab-pills,.origin-task-toolbar .tab-pills) button{flex:none;min-height:44px;padding:6px 15px;border:1.5px solid var(--line);border-radius:22px;background:var(--paper)}
#app :is(.origin-today-groups.tab-pills,.origin-task-toolbar .tab-pills) button:is(.active,[aria-pressed=true]){border-color:var(--accent);background:var(--accent-bg);color:var(--accent-dark)}

/* 今日 */
#app .strip{gap:4px;margin:0 0 12px;padding:2px 0}
#app .day-chip{flex:1 1 0;min-width:0;min-height:62px;padding:6px 0;border:0;border-radius:16px;background:none;box-shadow:none}
#app .day-chip.active{background:var(--accent)}
#app .day-chip .number{font-size:18px}
#app .status-summary{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:0;margin:0 0 12px;padding:3px;border:0;border-radius:16px;background:var(--bg)}
#app .status-summary>.origin-summary-filter{display:flex;align-items:center;justify-content:center;gap:5px;min-height:44px;margin:0;padding:0 2px;border:0;border-radius:13px;background:none;color:var(--ink-soft);font-size:13px;white-space:nowrap}
#app .status-summary>.origin-summary-filter[aria-pressed=true]{background:var(--accent-bg);color:var(--accent-dark)}
#app .origin-summary-filter strong{font-size:16px;line-height:1.2}
#app .surface-section>.phone-row,#app .day-picks ol{margin-inline:-14px}
#app .surface-section>.phone-row .phone-face{padding-inline:4px}
#app .origin-today-groups{margin:0 0 4px}
#app .status-summary .origin-wide-only{display:none}
#app .origin-today-more{justify-content:center;width:100%;margin:0;font-size:14px}
#app .day-pick:not(.phone-row){flex-wrap:wrap}
.phone-end{display:flex;justify-content:center;margin:14px 0 0}

/* タスク */
#app .origin-task-command{display:flex;flex-direction:column;gap:8px;margin:0 0 8px;padding:0;border:0;background:none}
#app .origin-task-command .origin-layout-controls{order:-1;display:flex;align-items:center;gap:6px;width:100%;margin:0}
#app .origin-layout-controls .tab-pills{flex:1 1 0;min-width:0;display:flex}
#app .origin-layout-controls .tab-pills button{flex:1 1 0;min-width:0;padding-inline:4px;white-space:nowrap}
#app .origin-layout-controls .origin-label-rest{display:none}
#app .origin-layout-controls .origin-task-view-state{display:none}
#app :is(.origin-task-search-toggle,.origin-mobile-advanced-switch button){position:relative;display:flex;flex:none;align-items:center;justify-content:center;gap:0;width:48px;height:50px;min-height:0;margin:0;padding:0;border:0;border-radius:14px;background:var(--paper);box-shadow:0 1px 2px rgba(24,33,58,.05);color:var(--ink-soft);font-size:0}
#app .origin-task-command .origin-mobile-advanced-switch{position:static;flex:none;width:auto;margin:0}
#app :is(.origin-task-search-toggle,.origin-mobile-advanced-switch button) svg{width:21px;height:21px}
#app :is(.origin-task-search-toggle,.origin-mobile-advanced-switch button):is([aria-expanded=true],:has(.origin-advanced-count)){background:var(--accent-bg);color:var(--accent-dark)}
#app .origin-task-command .origin-advanced-count{position:absolute;top:5px;right:5px;display:grid;place-items:center;min-width:17px;height:17px;margin:0;padding:0 4px;border-radius:9px;background:var(--accent);color:var(--on-accent);font-size:12px;line-height:1}
#app .origin-task-command .origin-advanced-count-label{display:none}
#app .origin-task-command .origin-task-tools{display:flex;flex:none;flex-wrap:wrap;gap:8px;width:100%;padding:0}
#app .origin-task-tools:not([data-search-open=true],[data-mobile-advanced=true]){display:none}
#app .origin-task-tools:not([data-search-open=true]) #originTaskQuery{display:none}
#app .origin-task-tools :is(#originTaskQuery,.origin-density-button){flex:1 1 100%}
#app :is(#originTaskQuery,#originMemoQuery){max-width:none;min-height:48px;padding:0 16px;border:0;border-radius:15px;background:var(--paper);box-shadow:0 1px 2px rgba(24,33,58,.05)}
#app .origin-jump-result{display:none}
#app .origin-task-toolbar{margin:0 -12px 4px;padding:0 12px;overflow-x:auto;scrollbar-width:none}
#app .origin-task-toolbar .tab-pills{display:inline-flex;overflow:visible;max-width:none}
#app .origin-task-filterbar:not(:has([data-mobile-advanced=true],.condition-chip)) .condition-bar{display:none}
#app .origin-task-summary{min-height:32px;padding:0 6px!important;font-size:14px}
#app .origin-task-summary:not([data-narrowed=true]){display:none}
#app:not(:has(.bulkbar)) :is(.origin-task-select-shown,.origin-task-select-hint){display:none}

/* ToDo */
#app .origin-todo-summary{margin:0 0 12px;padding:10px 14px 12px;border:0;border-radius:18px}
#app .origin-todo-main :is([data-action=todo-history-jump],.origin-todo-section-actions>.text-button){display:none}
#app .small-add input{min-height:48px;border-radius:14px}
#app .small-add button{width:48px;min-height:48px;border-radius:14px}
#app :is(.origin-todo-list,.todo-later,#originCompletedTodos){margin-inline:-14px}
#app .origin-todo-main .phone-face{padding-inline:4px}
#app .todo-later-toggle{padding-inline:14px}
.phone-meta .todo-day{font-size:14px}

:host([data-theme=dark]) #app{--phone-pill:color-mix(in srgb,var(--ink) 18%,var(--paper))}

/* 予定 */
#app .origin-schedule-toolbar{gap:10px;margin:0 0 10px;padding:0;border:0;background:none}
#app .origin-schedule-toolbar .calendar-tools{order:0;flex:1 1 0;flex-wrap:nowrap;width:auto;min-width:0;padding:2px;border-radius:15px;background:var(--paper)}
#app .origin-schedule-toolbar .calendar-tools button{border:0;background:none}
#app .origin-schedule-toolbar .calendar-tools .period{flex:1 1 0;min-width:0;padding:0;font-size:16px;font-weight:750;line-height:1.25;text-align:center;text-wrap:balance;white-space:normal;word-break:keep-all}
#app .origin-schedule-toolbar>[data-action=pick-today]{order:1;flex:none;min-height:48px;border:0;border-radius:15px}
#app .origin-schedule-toolbar{flex-wrap:wrap}
@media(max-width:359px){#app .origin-schedule-toolbar{gap:8px 6px}#app .origin-schedule-toolbar .calendar-tools .period{font-size:14px}#app .calendar-tools .period svg{display:none}#app .origin-schedule-toolbar>[data-action=pick-today]{padding-inline:8px;font-size:12px}}
#app .origin-schedule-toolbar .origin-calendar-controls{order:2;flex:1 1 100%}
#app .origin-calendar-controls .origin-schedule-view{order:0;display:flex;flex:1 1 0;padding:3px;border:0;border-radius:14px;background:color-mix(in srgb,var(--line) 62%,var(--bg))}
#app :is(.tab-pills,.origin-schedule-view) button:not(.active,[aria-pressed=true]){color:color-mix(in srgb,var(--ink) 30%,var(--ink-soft))}
#app .origin-schedule-view button{flex:1;min-height:44px;border:0;border-radius:11px;background:none;font-size:15px}
#app .origin-schedule-view button.active{background:var(--phone-pill,var(--paper));box-shadow:0 1px 4px rgba(20,28,50,.16);color:var(--accent-dark)}
#app .calendar-tools .period{position:relative;display:flex;align-items:center;justify-content:center;gap:6px;min-height:44px;border-radius:11px}
#app .calendar-tools .period svg{flex:none;color:var(--accent-dark)}
#app .calendar-tools #originDateJump{position:absolute;inset:0;width:100%;height:100%;min-height:0;margin:0;padding:0;border:0;opacity:0}
#app .calendar-tools #originDateJump::-webkit-calendar-picker-indicator{position:absolute;inset:0;width:100%;height:100%}
#app .calendar-tools .period:focus-within{outline:3px solid var(--origin-focus-ring)}
#app .origin-schedule-filter-toggle{order:1;flex:0 0 50px;justify-content:center;min-height:50px;padding:0;border:0;border-radius:14px;background:var(--paper)}
#app .origin-schedule-filter-toggle:is([aria-expanded=true],:has(.origin-schedule-filter-count)){background:var(--accent-bg);color:var(--accent-dark)}
#app .calendar-footer{display:none}
#app .mobile-agenda .agenda-day:not(:has(.agenda-entry)){padding:2px 0}
#app .origin-schedule-filter-summary{display:none}
#app [data-phone-page]{touch-action:pan-y;padding:4px 0 0;overflow:hidden}
#app .origin-week-jump{gap:0;padding:8px 8px 4px}
#app .origin-week-jump button{flex:1 1 0;min-width:0;min-height:68px;border:0;border-radius:16px;background:none;box-shadow:none}
#app .origin-week-jump button strong{font-size:18px}
#app .origin-week-jump button small{min-height:18px;font-size:13px}
#app .origin-week-jump button.origin-week-today strong{color:var(--accent-dark)}
#app .origin-week-jump button[aria-pressed=true]{background:var(--accent);box-shadow:none;color:var(--on-accent)}
#app .origin-week-jump button[aria-pressed=true] :is(strong,small){color:inherit}
#app .mobile-agenda{padding:4px 14px 8px}
#app .mobile-agenda .agenda-day,#app .mobile-agenda .agenda-day.origin-selected{padding:10px 0;border:0;border-bottom:1px solid var(--line-soft);border-radius:0;outline:0;background:none;box-shadow:none}
#app .mobile-agenda .agenda-day-head button{border:0;background:none}
#app .mobile-agenda .agenda-day-head{margin-bottom:4px}
#app .mobile-agenda .agenda-entry{border:0;border-left:4px solid var(--accent);border-radius:4px 14px 14px 4px;background:var(--bg)}
#app .agenda-name{font-size:16px}
#app .origin-mobile-week-actions button{border:0;background:none;font-size:14px}

/* メモ */
#app .origin-memo-header-switch{width:100%;margin:0;padding:3px;border:0;border-radius:14px;background:color-mix(in srgb,var(--line) 62%,var(--bg))}
#app .origin-memo-header-switch button{flex:1;border-radius:11px;font-size:15px}
#app .origin-memo-header-switch button[aria-pressed=true]{background:var(--paper);box-shadow:0 1px 4px rgba(20,28,50,.16)}
#app .origin-memo-utility{gap:8px}
#app .origin-memo-utility .origin-mobile-advanced-switch{width:auto}
#app .memo-toolbar .tab-pills{padding:2px 0;gap:8px;border-radius:0;background:none;scrollbar-width:none}
#app .memo-toolbar .tab-pills::before{display:none}
#app .memo-toolbar .tab-pills button{border:1.5px solid var(--line);border-radius:22px;background:var(--paper)}
#app .memo-toolbar .tab-pills button.active{border-color:var(--accent);background:var(--accent-bg)}
#app .origin-memo-action-row{display:none}
#app .origin-memo-shell{border-radius:18px}
#app .origin-memo-layout button{text-decoration:none}
#app .memo-card h3{font-size:16px}

#app .sticky-origin-toolbar{gap:8px}
#app .sticky-origin-toolbar :is(select,.sticky-origin-index-toggle,.sticky-add){flex:1 1 30%;min-width:max-content;min-height:48px;padding:0 8px;border-radius:14px;font-size:15px;white-space:nowrap}
#app .sticky-origin-toolbar input{min-height:48px;padding:0 16px;border:0;border-radius:15px}
#app .sticky-origin-pages{flex:1 1 auto;justify-content:flex-start;margin:0}

/* お知らせは、下の帯のすぐ上に出す */
#app .toast,.done-notice{left:var(--phone-side);right:var(--phone-side);bottom:calc(var(--phone-nav) + 10px);width:auto;max-width:none;margin:0;transform:none;border-radius:16px;font-size:15px;animation:phone-toast .3s cubic-bezier(.3,1.45,.5,1)}
.done-notice{flex-wrap:nowrap;gap:6px;padding:7px 6px 7px 16px}
.done-notice p{flex:1 1 auto}.done-notice label{display:none}
/* メニューや「追加」を開いている間は、押す場所を隠さない */
#app:has(#createMenu:not([hidden]),#sideNav.is-open) .toast,#app:has(#createMenu:not([hidden]),#sideNav.is-open)~.done-notice{visibility:hidden}
/* 記録を開いている間は、下の保存ボタンを隠さないよう上へ出す */
#app:has(#overlay:not([hidden])) .toast,#app:has(#overlay:not([hidden]))~.done-notice{top:calc(8px + env(safe-area-inset-top,0px));bottom:auto}
#app .origin-task-tip{display:none}
.done-notice button{white-space:nowrap;border-color:transparent;padding:6px 10px;color:#c9d0ff}.done-notice .done-close{width:40px;color:#fff}
#app .bulkbar{position:fixed;inset:auto var(--phone-side) calc(var(--phone-nav) + 8px);z-index:39;display:flex;flex-wrap:wrap;gap:8px;margin:0;padding:12px;border:0;border-radius:24px;background:var(--paper);color:var(--ink);box-shadow:0 10px 34px rgba(17,24,38,.22);animation:phone-up .26s var(--phone-ease)}
}
@keyframes phone-fade{from{opacity:0}}
@keyframes phone-up{from{transform:translateY(calc(100% + 24px))}}
@keyframes phone-rise{from{opacity:0;transform:translateY(18px) scale(.92)}}
@keyframes phone-toast{from{opacity:0;transform:translateY(24px)}}
@keyframes phone-next{from{opacity:.2;transform:translateX(22px)}}
@keyframes phone-back{from{opacity:.2;transform:translateX(-22px)}}
@keyframes phone-pop{40%{transform:scale(1.28)}}
@media(max-width:770px) and (prefers-reduced-motion:reduce){*,*::before,*::after,dialog::backdrop{animation-duration:.01ms!important;animation-delay:0s!important;transition-duration:.01ms!important;transition-delay:0s!important}}`;

  // 完了の丸。control は、もともとのチェック欄を使うとき（ToDo）に渡す。
  function check({ esc, id = '', title, done = false, late = false, locked = false, action = 'task-done', control = '' }) {
    const button = locked ? CHECK : control || `<button type="button" data-action="${action}" data-id="${esc(id)}" aria-label="${esc(title)}を${done ? '未完了に戻す' : '完了にする'}">${CHECK}</button>`;
    return `<span class="phone-check"${done ? ' data-done' : ''}${late ? ' data-tone="late"' : ''}>${control ? CHECK : ''}${button}${TAP_SWITCH && !locked ? '<input type="checkbox" switch data-phone-tap tabindex="-1" aria-hidden="true">' : ''}</span>`;
  }
  const more = (esc, kind, id, title) => `<button type="button" class="phone-more" data-phone-menu="${kind}" data-id="${esc(id)}" aria-haspopup="dialog" aria-label="${esc(title)}の操作">${DOTS}</button>`;

  // menuFor(kind, id) は、その項目でできる操作 { title, due, days, statuses, rows } を返す。
  function create({ mount, esc, icon, today, menuFor, changeDue, setStatus, putOff, select, closePanel, closeMenu, closeSearch, closeSideNav, turnPage, render, getView, getPlace }) {
    const $ = selector => mount.querySelector(selector), app = $('#app');
    let held = '', running = null, gesture = null, quietUntil = 0, pressed = false;
    const waiting = [];

    // 指の操作の直後に届く「押した」は、行を開く操作として扱わない。
    const quiet = () => { quietUntil = Date.now() + 400; };
    // 長押しで開いた一覧は、押したままの指の下に出る。指を離しただけで、下にある項目を押した扱いにしない。
    mount.addEventListener('click', event => { if (pressed && event.isTrusted) { pressed = false; event.stopImmediatePropagation(); event.preventDefault(); } }, true);
    mount.addEventListener('click', event => { if (Date.now() < quietUntil && event.isTrusted && !event.target.closest?.('dialog')) { event.stopImmediatePropagation(); event.preventDefault(); quietUntil = 0; } }, true);

    // ---- 上の帯の題名、下の帯のメニュー --------------------------------------
    const title = document.createElement('div');
    title.className = 'phone-title'; title.setAttribute('aria-hidden', 'true');
    $('.header-inner').prepend(title);
    const menu = document.createElement('div');
    menu.className = 'phone-menu'; menu.setAttribute('role', 'group'); menu.setAttribute('aria-label', 'そのほかの画面と設定');
    menu.innerHTML = [['data-memo-nav-mode="business"', 'notes', '業務メモ'], ['data-memo-nav-mode="personal"', 'edit', '個人付箋'], ['data-route="tools"', 'more', 'その他'], ['data-action="settings-toggle"', 'settings', '設定'], ['data-action="guide"', 'info', '使い方']]
      .map(([attribute, glyph, label]) => `<button type="button" ${attribute}>${icon(glyph, 23)}<span>${label}</span></button>`).join('');
    $('#sideNav').prepend(menu);
    const makeWay = () => root.WorkBoardReminderCenter?.stepAside(isPhone() && ($('#sideNav').classList.contains('is-open') || !$('#createMenu').hidden));
    const opened = new root.MutationObserver(makeWay);
    opened.observe($('#sideNav'), { attributeFilter: ['class'] }); opened.observe($('#createMenu'), { attributeFilter: ['hidden'] });
    const leave = document.createElement('button');
    leave.type = 'button'; leave.className = 'phone-search-close'; leave.setAttribute('aria-label', '検索を閉じる'); leave.innerHTML = icon('close', 18);
    leave.addEventListener('click', event => { event.stopPropagation(); closeSearch(); leave.blur(); });
    $('#originSearchInput').after(leave);
    // 下へ読み進めたら下の帯を低くし、戻り始めたら元の高さにする。端で弾んだ分は数えない。
    let turned = root.scrollY, lastTop = root.scrollY;
    const showBar = () => { app.removeAttribute('data-compact'); turned = lastTop = root.scrollY; };
    const onScroll = () => {
      if (!isPhone()) return;
      const end = document.documentElement.scrollHeight - root.innerHeight, top = Math.max(0, Math.min(root.scrollY, end));
      app.toggleAttribute('data-scrolled', top > 14);
      if (Math.sign(top - lastTop) !== Math.sign(lastTop - turned)) turned = lastTop;
      lastTop = top;
      if (top <= 14 || turned - top > 24) app.removeAttribute('data-compact');
      else if (top - turned > 24 && top > 80) app.setAttribute('data-compact', '');
    };
    root.addEventListener('scroll', onScroll, { passive: true });

    // ---- 描き直しのあと ------------------------------------------------------
    const pills = new Map();
    let shownView = '';
    function showTitle() {
      const heading = $('#workspace h1');
      const sub = heading ? [getPlace(), heading.dataset.phoneSub].filter(Boolean).join('・') : '';
      if (heading) title.innerHTML = `<strong>${esc(heading.dataset.phoneTitle || heading.textContent)}</strong>${sub ? `<small>${esc(sub)}</small>` : ''}`;
    }
    function afterRender() {
      showTitle();
      const view = getView(), memo = view === 'notes' ? $('.origin-memo-header-switch [aria-pressed=true]')?.dataset.memoHeaderMode : '';
      for (const button of menu.children) button.toggleAttribute('aria-current', false);
      const current = memo ? menu.querySelector(`[data-memo-nav-mode="${memo}"]`) : view === 'tools' ? menu.querySelector('[data-route=tools]') : null;
      current?.setAttribute('aria-current', 'page');
      if (shownView !== view) { shownView = view; showBar(); }
      slidePills();
      if (!isPhone()) return;
      // 時計や電波の並ぶ帯を、画面の上の色とつなげる。
      document.querySelector('meta[name=theme-color]')?.setAttribute('content', root.getComputedStyle(app).backgroundColor);
      onScroll(); syncLaneTabs(); showHint();
    }
    // 選んだ所へ印が滑るよう、切り替えの印の位置と幅を渡す。パソコンの幅でも使う。
    function slidePills() {
      for (const box of mount.querySelectorAll('#workspace .tab-pills')) {
        const active = box.querySelector('.active,[aria-pressed=true]'), key = box.getAttribute('aria-label') || '';
        if (!active) continue;
        const next = [`${active.offsetLeft}px`, `${active.offsetWidth}px`], last = pills.get(key) || next;
        const put = ([x, width]) => { box.style.setProperty('--pill-x', x); box.style.setProperty('--pill-w', width); };
        put(last); if (last[0] !== next[0]) box.getBoundingClientRect();
        put(next); pills.set(key, next);
      }
    }
    // なぞる操作は見ただけでは分からないので、使うか「わかりました」を押すまで、一覧の上で知らせる。
    const HINT = 'work-board-phone-hint', known = () => { try { return root.localStorage.getItem(HINT) === 'done'; } catch { return true; } };
    function showHint() {
      if (!['tasks', 'todos'].includes(getView()) || known()) return;
      const list = $('#workspace :is(.origin-task-layout-list .origin-task-group,.origin-todo-list):has([data-swipe])');
      if (!list || $('#workspace .phone-hint')) return;
      const hint = document.createElement('div');
      hint.className = 'phone-hint';
      hint.innerHTML = `<p><b>右へなぞる</b>と完了、<b>左へなぞる</b>と${getView() === 'tasks' ? '期限の変更' : '「あとで」'}</p><button type="button" data-phone-hint>わかりました</button>`;
      list.before(hint);
    }
    function learned() {
      if (!known()) { try { root.localStorage.setItem(HINT, 'done'); } catch { /* 保存できない端末では、開くたびに知らせる。 */ } }
      $('#workspace .phone-hint')?.remove();
    }
    function entered(direction) {
      if (!isPhone() || !direction || calm()) return;
      const name = direction > 0 ? 'phone-entering-next' : 'phone-entering-back';
      app.classList.remove('phone-entering-next', 'phone-entering-back'); void app.offsetWidth; app.classList.add(name);
    }
    app.addEventListener('animationend', event => { if (event.target.id === 'workspace') app.classList.remove('phone-entering-next', 'phone-entering-back'); });

    // ---- 下の帯をなぞる ------------------------------------------------------
    // 帯の上で指を横へ動かすと印がついてきて、離した所を開く。帯の外で離したときは何もしない。
    const bar = $('#mobileNav');
    let trace = null;
    const settle = () => {
      if (!trace) return;
      bar.style.setProperty('--tab', trace.home); bar.removeAttribute('data-tracing');
      bar.querySelector('.is-under')?.classList.remove('is-under'); trace = null;
    };
    bar.addEventListener('pointerdown', event => {
      if (!isPhone() || event.pointerType === 'mouse' && event.button) return;
      if (trace) return settle();
      trace = { id: event.pointerId, x: event.clientX, home: bar.style.getPropertyValue('--tab'), under: -1, moved: false };
    });
    bar.addEventListener('pointermove', event => {
      if (trace?.id !== event.pointerId) return;
      if (!trace.moved) {
        if (Math.abs(event.clientX - trace.x) < SLOP) return;
        trace.moved = true; bar.setPointerCapture(event.pointerId); bar.setAttribute('data-tracing', ''); showBar();
      }
      const box = bar.getBoundingClientRect(), count = bar.children.length, place = (event.clientX - box.left - 4) / (box.width - 8) * count;
      bar.style.setProperty('--tab', Math.max(0, Math.min(count - 1, place - .5)));
      const inside = event.clientY > box.top - 28 && event.clientX > box.left - 12 && event.clientX < box.right + 12;
      const under = inside ? Math.max(0, Math.min(count - 1, Math.floor(place))) : -1;
      if (under === trace.under) return;
      trace.under = under; if (under >= 0) buzz(6);
      [...bar.children].forEach((button, index) => button.classList.toggle('is-under', index === under));
    });
    bar.addEventListener('pointerup', event => {
      if (trace?.id !== event.pointerId) return;
      const { moved, under } = trace, target = moved && bar.children[under];
      settle(); if (!moved) return;
      quiet(); if (target) { bar.style.setProperty('--tab', under); target.click(); }
    });
    bar.addEventListener('pointercancel', settle);

    // ---- 完了の動き ----------------------------------------------------------
    // 動きの間は一覧を描き直さず、保存と動きの両方が終わってから最新の内容にする。
    // 完了の動きで描き直しを待たせている間は、カーソルを戻す処理も描き直しの後へ回す。
    const settled = action => { if (isHeld()) waiting.push(action); else action(); };
    const show = () => { held = ''; render(); for (const action of waiting.splice(0)) action(); };
    const isHeld = () => Boolean(held) && held === getView();
    function sparks(row) {
      const place = row.querySelector('.phone-check'); if (!place) return;
      ['--success', '--accent', '--warn', '--success', '--accent', '--blue'].forEach((color, index) => {
        const dot = document.createElement('i'), angle = index * Math.PI / 3 + .4;
        dot.className = 'phone-spark'; dot.style.background = `var(${color})`; place.append(dot);
        dot.animate([{ transform: 'scale(0)', opacity: 1 }, { transform: `translate(${Math.cos(angle) * 24}px,${Math.sin(angle) * 24}px) scale(1)`, opacity: 1, offset: .6 }, { transform: `translate(${Math.cos(angle) * 30}px,${Math.sin(angle) * 30}px) scale(0)`, opacity: 0 }], { duration: 460, delay: 60, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'both' });
      });
    }
    async function finish(control, run, away = false) {
      const row = control?.closest?.('.phone-row');
      if (!row || !isPhone() || row.querySelector('.phone-check')?.hasAttribute('data-done')) return run();
      if (calm()) { buzz(14); return run(); }
      // 続けて押したときは、前の保存が終わってから次を保存する。
      if (running) { await running; return run(); }
      return running = leaveRow(row, run, away).finally(() => { running = null; });
    }
    async function leaveRow(row, run, away) {
      held = getView();
      const saving = Promise.resolve().then(run).catch(error => { console.warn('完了を保存できませんでした', error); return false; });
      // 確認の画面で「やめる」を選んだときや、すぐに断られたときは動かさない。
      if (await Promise.race([saving, wait(20)]) === false) { show(); return false; }
      buzz(14);
      row.classList.add('is-finishing'); row.classList.toggle('is-away', away);
      if (!away) sparks(row);
      await wait(away ? 180 : FINISH_TIME - 220);
      row.style.height = `${row.offsetHeight}px`; void row.offsetHeight;
      row.classList.add('is-leaving'); row.style.height = '0';
      await Promise.all([saving, wait(220)]);
      show();
      return saving;
    }

    // ---- 項目の操作の一覧 ----------------------------------------------------
    let sheet = null, target = null;
    const dayText = value => { const day = new Date(`${value}T00:00`); return `${day.getMonth() + 1}/${day.getDate()}（${'日月火水木金土'[day.getDay()]}）`; };
    function openSheet(kind, id, { onlyDue = false, from = null } = {}) {
      const item = menuFor(kind, id); if (!item) return;
      target = { kind, id };
      if (!sheet) {
        sheet = document.createElement('dialog');
        sheet.className = 'status-ask'; sheet.id = 'phoneSheet'; sheet.setAttribute('aria-labelledby', 'phoneSheetTitle');
        mount.append(sheet);
        sheet.addEventListener('click', event => { if (event.target === sheet) sheet.close(); });
        sheet.addEventListener('change', event => { event.stopPropagation(); if (event.target.name === 'phoneDue' && event.target.value) act(() => changeDue(target.kind, target.id, event.target.value)); });
      }
      const picks = root.WorkBoardOriginDatePicks, chosen = item.due || '';
      const days = item.canEdit ? `<h3 id="phoneSheetDue">期限${chosen ? `：${esc(dayText(chosen))}` : '：なし'}</h3><div class="phone-chips" role="group" aria-labelledby="phoneSheetDue">${[['today', '今日'], ['tomorrow', '明日'], ['three', '3日後'], ['monday', '来週の月曜'], ['month-end', '月末'], ['none', '期限なし']].map(([key, label]) => {
        const value = picks.dateFor(key, today());
        return `<button type="button" class="phone-chip" data-phone-due="${value}" aria-pressed="${value === chosen}">${label}${value ? `<small>${esc(dayText(value))}</small>` : ''}</button>`;
      }).join('')}<label class="phone-chip phone-date">${icon('calendar', 18)}日付を選ぶ<input type="date" name="phoneDue" value="${esc(chosen)}" aria-label="期限の日付を選ぶ"></label></div>` : '';
      const states = !onlyDue && item.canEdit && item.statuses?.length ? `<h3 id="phoneSheetStatus">状態</h3><div class="phone-chips" role="group" aria-labelledby="phoneSheetStatus">${item.statuses.map(name => `<button type="button" class="phone-chip" data-phone-status="${esc(name)}" aria-pressed="${name === item.status}">${esc(name)}</button>`).join('')}</div>` : '';
      const extra = [...from?.querySelectorAll('[data-phone-actions] button:not(:disabled)') || []].map(button => { const copy = button.cloneNode(true); copy.removeAttribute('class'); return copy.outerHTML; }).join('');
      sheet.innerHTML = `<h2 id="phoneSheetTitle" tabindex="-1" autofocus>${esc(item.title)}</h2>${days}${states}${onlyDue ? '' : `<div class="phone-rows">${item.rows}${extra}</div>`}`;
      sheet.showModal(); buzz(8);
    }
    const act = run => { sheet?.close(); void run(); };
    mount.addEventListener('click', event => {
      const hit = event.target;
      if (!(hit instanceof root.Element)) return;
      if (hit.id === 'createMenu') return closeMenu();
      if (hit.closest('[data-phone-hint]')) { event.stopPropagation(); return learned(); }
      if (sheet?.open && sheet.contains(hit) && hit.closest('button')) sheet.close();
      if (hit.closest('.phone-menu')) closeSideNav();
      // 詳細の「…」は、外を押すと閉じる。
      const more = isPhone() && $('#sheet .origin-task-more-actions[open]');
      if (more && !hit.closest('.origin-task-more-actions')) more.open = false;
      const tap = hit.closest('[data-phone-tap]');
      if (tap) { event.stopPropagation(); return tap.parentElement.querySelector('[data-action]').click(); }
      const button = hit.closest('[data-phone-menu],[data-phone-due],[data-phone-status],[data-phone-select]');
      if (!button) return;
      event.stopPropagation();
      const { phoneMenu, phoneDue, phoneStatus, phoneSelect, id } = button.dataset;
      if (phoneMenu) openSheet(phoneMenu, id, { from: button.closest('li,.phone-row') });
      else if (phoneDue !== undefined) act(() => changeDue(target.kind, target.id, phoneDue));
      else if (phoneStatus) act(() => setStatus(target.id, phoneStatus));
      else if (phoneSelect) act(() => select(phoneSelect));
    }, true);
    mount.addEventListener('change', event => { if (event.target.matches?.('[data-phone-tap]')) event.stopImmediatePropagation(); }, true);

    // ---- 作成と編集の画面 ----------------------------------------------------
    // 書く欄を先に、選ぶ項目は1行ずつ、めったに使わない項目は「くわしく入力」の中に置く。欄そのものはパソコンと同じものを並べ替える。
    const FORMS = Object.freeze({
      tasks: { write: ['title', 'desc'], groups: [['due', 'dueTime'], ['assignee', 'status', 'priority', 'category']], more: '開始日・プロジェクト・チェックリストなど', first: 'startDate', filled: ['startDate', 'projectId', 'parentId', 'estimate', 'actual', 'requester', 'tags', 'checkText'] },
      events: { write: ['title', 'memo'], groups: [['allDay', 'dayFrom', 'startAt', 'endAt', '.origin-schedule-duration'], ['location', 'assignee', 'category', '.origin-related-picker']] },
      todos: { write: ['title', 'memo'], groups: [['dueDate'], ['done']] },
      memos: { write: ['title', 'body'], groups: [['.origin-memo-palette', 'category', 'tags', 'pinned']] }
    });
    function arrangeForm(form, { isNew }) {
      const plan = isPhone() && FORMS[form.dataset.kind]; if (!plan) return;
      const holder = form.querySelector('.origin-task-editor,.origin-todo-edit-fields,.origin-memo-edit-fields') || form.querySelector('.form-grid');
      const fieldOf = name => {
        const node = name.startsWith('.') ? form.querySelector(name) : form.querySelector(`[name="${name}"]`);
        return node && (node.closest('.schedule-days,fieldset,.date-pick-field,.origin-related-picker,.origin-schedule-duration') || [...holder.querySelectorAll('.form-field')].find(box => box.contains(node)));
      };
      const group = (className, names) => {
        const box = document.createElement('div'); box.className = className;
        box.append(...names.map(fieldOf).filter(Boolean)); return box;
      };
      for (const label of form.querySelectorAll('label.form-field,.date-pick-field>label,.origin-related-picker>span:first-child')) {
        const text = [...label.childNodes].find(node => node.nodeType === 3 && node.textContent.trim());
        if (!text) continue;
        if (label.matches('span')) { text.textContent = text.textContent.replace('（任意）', ''); continue; }
        const name = document.createElement('span'); name.className = 'phone-label'; name.textContent = text.textContent.replace('（任意）', '').trim(); text.replaceWith(name);
      }
      const write = group('phone-write', plan.write), groups = plan.groups.map(names => group('phone-fields', names));
      if (plan.more) {
        const more = document.createElement('details'), start = fieldOf(plan.first);
        more.className = 'phone-extra';
        more.innerHTML = `<summary><span>くわしく入力<small>${plan.more}</small></span>${icon('chevron', 18)}</summary>`;
        // 項目を先に出したあとの空の枠は残さない。
        holder.querySelector('.origin-editor-block [data-plan-fields]').prepend(start);
        for (const block of [...holder.children]) if (block.querySelector('input,select,textarea')) more.append(block); else block.remove();
        more.open = plan.filled.some(name => [...more.querySelectorAll(`[name=${name}]`)].some(field => field.value));
        groups.push(more);
      }
      holder.prepend(write, ...groups);
      if (isNew) form.querySelector('.phone-fields:has([name=done])')?.setAttribute('hidden', '');
      // 削除は、押し間違えないよう、いちばん下まで送った所に置く。
      const danger = $('#sheet .origin-sheet-danger'); if (danger) form.append(danger);
    }

    // コメントの欄は1行で待ち、書き始めたら、書式と「一緒に変える」項目を出す。
    mount.addEventListener('focusin', event => event.target.closest?.('#originCommentForm')?.classList.add('is-writing'));

    // ---- 画面のキーボード ----------------------------------------------------
    // iPhoneもAndroidも、キーボードを出しても画面の大きさは変わらず、下の部分がその裏に隠れる。
    // 見えている範囲を測り、下から出る面をすべてキーボードのすぐ上に置く（--phone-gap、--phone-visible）。
    const typing = node => node?.matches?.('#workspace :is(input:not([type=checkbox],[type=radio],[type=date],[type=button]),textarea,[contenteditable]:not([contenteditable=false]))');
    const writing = node => node?.isContentEditable || node?.matches?.('input:not([type=checkbox],[type=radio],[type=button],[type=submit]),textarea,select') || Boolean(node?.shadowRoot && writing(node.shadowRoot.activeElement));
    const ruler = document.createElement('div'), frame = document.documentElement.style;
    ruler.className = 'phone-ruler'; ruler.setAttribute('aria-hidden', 'true'); app.append(ruler);
    let tallest = 0, widest = 0, keyboard = false;
    const syncKeyboard = () => {
      const shown = root.visualViewport;
      if (!shown) return;
      const width = Math.round(shown.width * shown.scale), height = shown.height * shown.scale, whole = ruler.getBoundingClientRect();
      // 文字の欄を選んでいない間の高さを、キーボードのない高さとして覚える。
      if (width !== widest || !writing(document.activeElement)) { widest = width; tallest = 0; }
      tallest = Math.max(tallest, height);
      keyboard = isPhone() && tallest - height > 110;
      mount.host.toggleAttribute('data-keyboard', keyboard);
      app.classList.toggle('phone-typing', keyboard && Boolean(typing(mount.activeElement)));
      if (!keyboard) { frame.removeProperty('--phone-gap'); frame.removeProperty('--phone-visible'); return; }
      const gap = shown.scale > 1.05 ? whole.height - height : whole.bottom - shown.offsetTop - shown.height;
      frame.setProperty('--phone-gap', `${Math.max(0, Math.round(gap))}px`); frame.setProperty('--phone-visible', `${Math.round(height)}px`);
      showField(shown);
    };
    // 一覧や付箋の中の欄は、キーボードの裏に入ったときだけ、見える所まで画面を送る。面の中は origin-modern-v372.js が送る。
    function showField(shown) {
      const field = mount.activeElement;
      if (!typing(field) || !keyboard) return;
      const box = field.getBoundingClientRect(), end = shown.offsetTop + shown.height - 12, over = Math.min(box.bottom - end, box.top - shown.offsetTop - 70);
      if (over > 0) root.scrollBy(0, over);
    }
    root.visualViewport?.addEventListener('resize', syncKeyboard);
    root.visualViewport?.addEventListener('scroll', syncKeyboard);
    root.addEventListener('resize', syncKeyboard);
    mount.addEventListener('focusin', syncKeyboard);
    mount.addEventListener('focusout', () => app.classList.remove('phone-typing'));
    syncKeyboard();

    // ---- ボードの列 ----------------------------------------------------------
    const boardOf = () => $('#workspace .origin-task-layout-board');
    const lanesOf = board => [...board.querySelectorAll(':scope > .origin-task-group')];
    function syncLaneTabs() {
      const board = boardOf(), nav = $('#workspace .origin-board-lane-nav');
      if (!board || !nav) return;
      const lanes = lanesOf(board), near = board.scrollLeft + board.clientWidth >= board.scrollWidth - 4 ? lanes.length - 1
        : lanes.reduce((best, lane, index) => Math.abs(lane.offsetLeft - lanes[0].offsetLeft - board.scrollLeft) < Math.abs(lanes[best].offsetLeft - lanes[0].offsetLeft - board.scrollLeft) ? index : best, 0);
      [...nav.children].forEach((button, index) => {
        if ((button.getAttribute('aria-current') === 'true') === (index === near)) return;
        button.setAttribute('aria-current', String(index === near));
        if (index === near) nav.scrollTo({ left: button.offsetLeft - (nav.clientWidth - button.offsetWidth) / 2, behavior: calm() ? 'instant' : 'smooth' });
      });
    }
    let endJump = null;
    function showLane(index) {
      const board = boardOf(), key = board && lanesOf(board)[index]?.dataset.lane;
      if (key === undefined) return;
      endJump?.();
      // 着く位置は、その時の画面から求める。送っている間に、ほかの変更で描き直されることがある。
      const send = behavior => {
        const now = boardOf(), lanes = now ? lanesOf(now) : [], lane = lanes.find(item => item.dataset.lane === key);
        const left = lane && Math.min(lane.offsetLeft - lanes[0].offsetLeft, now.scrollWidth - now.clientWidth);
        if (lane && Math.abs(now.scrollLeft - left) >= 2) now.scrollTo({ left, behavior }); else endJump?.();
      };
      // 送っている途中で近くの列に吸い付いて止まらないよう、着くまで位置合わせを止める。途中で止まったら、残りは一度で送る。
      const end = () => { endJump = null; root.clearTimeout(late); mount.removeEventListener('pointerdown', end); board.style.scrollSnapType = ''; };
      const late = root.setTimeout(() => { send('instant'); end(); }, 600);
      endJump = end; board.style.scrollSnapType = 'none'; mount.addEventListener('pointerdown', end);
      send(calm() ? 'instant' : 'smooth');
    }
    mount.addEventListener('scroll', event => { if (isPhone() && event.target === boardOf()) root.requestAnimationFrame(syncLaneTabs); }, true);

    // ---- 指の操作 ------------------------------------------------------------
    // 横に動かしたら行のスワイプ、動かさずに押し続けたら長押し、つまみの部分を下へ引いたら閉じる。縦の動きは画面に任せる。
    mount.addEventListener('contextmenu', event => { if (gesture && event.target.closest?.('.phone-row')) event.preventDefault(); });
    function pullable(node, y) {
      if (node.closest('button,a,input,select,textarea,summary')) return null;
      const head = node.closest('#sheet .sheet-head');
      if (head) return { box: $('#sheet'), close: () => closePanel() };
      const dialog = node.closest('dialog.status-ask'), near = box => y - box.getBoundingClientRect().top < 72 && box.scrollTop <= 0;
      if (dialog) return near(dialog) ? { box: dialog, close: () => { if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close(); return !dialog.open; } } : null;
      const side = node.closest('.side-nav.is-open');
      if (side) return near(side) ? { box: side, close: () => { closeSideNav(true); return true; } } : null;
      const settings = node.closest('#originSettingsPanel');
      return settings && near(settings) ? { box: settings, close: () => { $('.origin-settings-close').click(); return true; } } : null;
    }
    function drop() {
      if (!gesture) return;
      root.clearTimeout(gesture.timer); root.cancelAnimationFrame(gesture.frame);
      gesture.ghost?.remove(); gesture.row?.classList.remove('is-swiping', 'is-lifted');
      boardOf()?.classList.remove('is-dragging');
      for (const lane of mount.querySelectorAll('.origin-task-group.is-over')) lane.classList.remove('is-over');
      gesture = null;
    }
    mount.addEventListener('pointerdown', event => {
      pressed = false; quietUntil = 0;
      if (!isPhone() || event.pointerType === 'mouse' || !(event.target instanceof root.Element)) return;
      if (gesture) return drop();
      const { clientX: x, clientY: y, pointerId, target: node } = event, base = { pointerId, x, y, at: event.timeStamp, mode: '' };
      const pull = pullable(node, y);
      if (pull) { gesture = { ...base, ...pull, mode: 'pull' }; return; }
      const row = node.closest('.phone-row[data-swipe]');
      if (row) {
        gesture = { ...base, row, face: row.querySelector('.phone-face'), kind: row.dataset.swipe, id: row.dataset.id, card: row.hasAttribute('data-card') };
        gesture.timer = root.setTimeout(() => press(), PRESS_TIME);
        return;
      }
      const page = node.closest('[data-phone-page]');
      if (page && !node.closest('input,select,textarea')) gesture = { ...base, mode: 'page' };
    });
    function press() {
      if (!gesture || gesture.mode) return;
      buzz(18); quiet(); pressed = true;
      if (!gesture.card) { const { kind, id, row } = gesture; gesture = null; return openSheet(kind, id, { from: row }); }
      const { row } = gesture, box = row.getBoundingClientRect(), ghost = document.createElement('div');
      ghost.className = 'phone-ghost'; ghost.inert = true; ghost.append(row.querySelector('.phone-face').cloneNode(true)); ghost.style.width = `${box.width}px`;
      app.append(ghost); row.classList.add('is-lifted'); boardOf()?.classList.add('is-dragging');
      Object.assign(gesture, { mode: 'drag', ghost, left: box.left, top: box.top, px: gesture.x, py: gesture.y, lane: row.closest('[data-lane]') });
      follow();
    }
    // カードを端まで運ぶと、となりの列や上下へ送る。
    function follow() {
      if (gesture?.mode !== 'drag') return;
      const { px, py, x, y, left, top, ghost } = gesture, board = boardOf(), edge = 46;
      ghost.style.transform = `translate(${left + px - x}px,${top + py - y}px) rotate(1.6deg) scale(1.03)`;
      if (board) board.scrollLeft += px < edge ? -8 : px > root.innerWidth - edge ? 8 : 0;
      root.scrollBy(0, py < 130 ? -8 : py > root.innerHeight - 120 ? 8 : 0);
      const lane = mount.elementFromPoint(px, py)?.closest?.('[data-lane]') || null;
      if (lane !== gesture.over) { gesture.over?.classList.remove('is-over'); lane?.classList.add('is-over'); if (lane) buzz(6); gesture.over = lane; }
      gesture.frame = root.requestAnimationFrame(follow);
    }
    mount.addEventListener('pointermove', event => {
      if (!gesture || event.pointerId !== gesture.pointerId) return;
      const dx = event.clientX - gesture.x, dy = event.clientY - gesture.y;
      if (gesture.mode === 'drag') { gesture.px = event.clientX; gesture.py = event.clientY; return; }
      if (gesture.mode === 'page') return;
      if (gesture.mode === 'pull') {
        if (!gesture.pulling && Math.abs(dy) < SLOP) return;
        gesture.pulling = true; gesture.box.classList.add('phone-pulling');
        gesture.box.style.transform = `translateY(${Math.max(0, dy)}px)`; return;
      }
      if (!gesture.mode) {
        if (Math.abs(dx) < SLOP && Math.abs(dy) < SLOP) return;
        root.clearTimeout(gesture.timer);
        if (gesture.card || Math.abs(dx) < Math.abs(dy) * 1.3) return drop();
        gesture.mode = 'swipe'; gesture.row.classList.add('is-swiping'); gesture.row.setPointerCapture?.(event.pointerId);
        gesture.back = document.createElement('div'); gesture.back.className = 'phone-back'; gesture.row.prepend(gesture.back);
      }
      const side = dx > 0 ? 'right' : 'left', { back, face, kind } = gesture;
      if (back.dataset.side !== side) { back.dataset.side = side; back.innerHTML = side === 'right' ? `<span>${icon('check', 21)}完了</span>` : `<span>${kind === 'tasks' ? '期限' : 'あとで'}${icon('calendar', 21)}</span>`; }
      const armed = Math.abs(dx) > ARM;
      if (armed !== gesture.armed) { gesture.armed = armed; back.classList.toggle('is-armed', armed); if (armed) buzz(9); }
      // 決まる位置を越えたら、引く重さで止まりを伝える。
      const shown = armed ? Math.sign(dx) * (ARM + (Math.abs(dx) - ARM) * (side === 'right' ? .9 : .35)) : dx;
      face.style.transform = `translateX(${shown}px)`;
    });
    async function release(event) {
      if (!gesture || event.pointerId !== gesture.pointerId) return;
      const done = gesture, dx = event.clientX - done.x, dy = event.clientY - done.y, speed = time => Math.abs(time) / Math.max(1, event.timeStamp - done.at), cancelled = event.type === 'pointercancel';
      const lane = done.over; drop();
      if (done.mode === 'drag') { quiet(); if (!cancelled && lane && lane !== done.lane) await setStatus(done.id, lane.dataset.lane); return; }
      if (done.mode === 'page') { if (!cancelled && Math.abs(dx) > 64 && Math.abs(dx) > Math.abs(dy) * 1.8) { quiet(); turnPage(dx < 0 ? 1 : -1); entered(dx < 0 ? 1 : -1); } return; }
      if (done.mode === 'pull') {
        if (!done.pulling) return;
        quiet(); done.box.classList.remove('phone-pulling');
        const leave = !cancelled && (dy > PULL || dy > 36 && speed(dy) > .7);
        if (!leave || done.close() === false) { done.box.style.transform = ''; return; }
        root.setTimeout(() => { done.box.style.transform = ''; }, 300);
        return;
      }
      if (done.mode !== 'swipe') return;
      quiet();
      const go = !cancelled && (done.armed || Math.abs(dx) > 38 && speed(dx) > .55);
      const back = () => { done.face.style.transform = ''; root.setTimeout(() => done.back.remove(), 280); };
      if (!go) return back();
      learned();
      if (dx > 0) { return void finish(done.row, menuFor(done.kind, done.id).finish, true); }
      back();
      if (done.kind === 'tasks') openSheet('tasks', done.id, { onlyDue: true }); else putOff(done.id);
    }
    mount.addEventListener('pointerup', event => void release(event));
    mount.addEventListener('pointercancel', event => void release(event));
    // カードを持ち上げている間と、面を引き下げている間だけ、画面の縦の動きを止める。受け口は、最初の動きから確実に届く画面全体に置く。
    root.addEventListener('touchmove', event => { if (event.cancelable && (['drag', 'swipe'].includes(gesture?.mode) || gesture?.pulling)) event.preventDefault(); }, { passive: false });
    PHONE.addEventListener('change', () => { drop(); settle(); showBar(); closeSideNav(); makeWay(); app.classList.remove('phone-typing'); render(); });

    return Object.freeze({ keyboardOpen: () => keyboard, arrangeForm, showTitle, afterRender, entered, finish, isHeld, settled, showLane });
  }

  // 「使い方」に、キー操作の代わりに出す指の操作。
  const GESTURES = Object.freeze([['下の帯をなぞる', '離した所の画面を開く'], ['右へなぞる', '完了にする'], ['左へなぞる', 'タスクは期限を変える。ToDoは「あとで」に送る'], ['長く押す', '操作の一覧を出す。ボードでは、カードを持ち上げて別の列へ動かす'],
    ['「…」を押す', '操作の一覧を出す（なぞる操作と同じことができる）'], ['予定を左右になぞる', '前後の日・週・月へ移る'], ['面の上の方を下へ引く', '開いた面を閉じる']]);
  root.WorkBoardOriginPhone = Object.freeze({ css, GESTURES, create, isPhone, check, more });
})(globalThis);
