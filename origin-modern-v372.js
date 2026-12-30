/* origin. Modern workspace: separate Shadow DOM presentation over canonical data. */
(function(){
  'use strict';
  const bridgeReady=()=>Boolean(window.WorkBoardPaletteBridge?.readSnapshot && window.WorkBoardPaletteMemoBridgeV369?.readSnapshot);
  const activate=()=>{
    if(document.getElementById('modernOriginRoot')||!bridgeReady())return;
    const host=document.createElement('div');host.id='modernOriginRoot';
    const mount=host.attachShadow({mode:'open'});
    // 番号の確認は、どの保存の処理よりも先に受け取る。
    window.WorkBoardPolicy?.guardForms(mount);
    mount.innerHTML='<style>'+"\n:host{--origin-font-sans:Inter,\"Noto Sans JP\",\"Yu Gothic\",Meiryo,system-ui,-apple-system,sans-serif;--origin-memo-ivory:#ffffff;--origin-memo-lemon:#fff4d5;--origin-memo-peach:#ffebe4;--origin-memo-mint:#e2f5ea;--origin-memo-sky:#e5f0ff;--origin-memo-lavender:#efe8ff;--origin-memo-dark-ivory:#29313d;--origin-memo-dark-lemon:#433b2b;--origin-memo-dark-peach:#43312f;--origin-memo-dark-mint:#293e36;--origin-memo-dark-sky:#29394b;--origin-memo-dark-lavender:#383047;font-family:var(--origin-font-sans);font-size:15px;font-synthesis:none;text-rendering:optimizeLegibility;-webkit-font-smoothing:antialiased;--bg:#f5f5f3;--paper:#fff;--sidebar:#fff;--ink:#252b37;--ink-soft:#526071;--muted:#626e80;--line:#e6e9ed;--line-soft:#eff1f4;--origin-focus-ring:#535fd0;--accent:var(--origin-focus-ring);--accent-dark:#3948b8;--accent-bg:#eff0fc;--on-accent:#fff;--hover:#f7f8fc;--shadow:0 12px 42px rgba(33,43,70,.035);--success:#23786e;--success-bg:#eaf5f1;--warn:#98502b;--warn-bg:#fff3eb;--red:#a53c4c;--red-bg:#fff0f1;--blue:#326aab;--blue-bg:#eaf2fa}\n:host([data-theme=\"dark\"]){color-scheme:dark;--bg:#151920;--paper:#1d222b;--sidebar:#1b2028;--ink:#ebedf4;--ink-soft:#bdc4d2;--muted:#8f99ac;--line:#333b48;--line-soft:#29313d;--origin-focus-ring:#a3abff;--accent:var(--origin-focus-ring);--accent-dark:#bac0ff;--accent-bg:#2e3559;--on-accent:#151920;--hover:#272e3a;--shadow:0 16px 46px rgba(0,0,0,.12);--success:#79bfae;--success-bg:#223d39;--warn:#e8a578;--warn-bg:#423125;--red:#e695a0;--red-bg:#402a31;--blue:#93b6ee;--blue-bg:#25364e}\n*{box-sizing:border-box}:host,.app{margin:0;min-height:100%;background:var(--bg);color:var(--ink)}:host{overflow-x:clip}button,input,select,textarea{font:inherit}button{cursor:pointer}button:disabled{cursor:not-allowed;opacity:.5}input,select,textarea{color:var(--ink)}button:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible,a:focus-visible{outline:3px solid var(--origin-focus-ring);outline-offset:3px}\nbutton{ -webkit-tap-highlight-color:transparent}a{color:inherit;text-decoration:none}svg{display:block;flex:none}.app{min-height:100vh}.header{position:sticky;top:0;background:color-mix(in srgb,var(--paper) 96%,transparent);backdrop-filter:blur(18px);border-bottom:1px solid var(--line);z-index:30}.header-inner{min-height:60px;padding:0 24px 0 20px;display:flex;align-items:center;gap:16px}.brand{display:flex;align-items:center;gap:9px;flex:none}\n@media(min-width:1200px){.brand{min-width:192px}}.brand-emblem{width:34px;height:34px;border-radius:8px;overflow:hidden}.brand-name{font-size:21px;letter-spacing:-.5px;font-weight:850;line-height:1}.brand-small{margin-left:8px;font-size:11px;letter-spacing:.1em;color:var(--muted);font-weight:850}.app-body{display:grid;grid-template-columns:var(--side-width) minmax(0,1fr);--side-width:228px}\n.side-nav{position:sticky;top:61px;z-index:25;height:calc(100vh - 61px);height:calc(100dvh - 61px);display:flex;flex-direction:column;gap:6px;padding:14px 12px;background:var(--sidebar);border-right:1px solid var(--line)}\n.side-main{display:grid;gap:2px;flex:none}\n.side-nav .nav-button,.side-link{position:relative;display:flex;align-items:center;gap:11px;width:100%;min-width:0;min-height:44px;padding:8px 12px;border:0;border-radius:9px;background:transparent;color:var(--ink-soft);font-size:14px;font-weight:700;text-align:left}\n.side-nav .nav-button svg{flex:none;width:19px;height:19px}\n.side-nav .nav-button:hover,.side-link:hover{background:var(--hover);color:var(--ink)}\n.side-nav .nav-button.active,.side-link[aria-current=page]{background:var(--accent-bg);color:var(--accent-dark)}\n.side-projects{flex:1 1 auto;min-height:0;display:flex;flex-direction:column;gap:2px;margin-top:6px;padding-top:12px;border-top:1px solid var(--line)}\n.side-heading{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 0 2px 12px;font-size:12px;font-weight:700;color:var(--muted)}\n.side-heading button{display:grid;place-items:center;width:44px;height:36px;border:0;border-radius:8px;background:transparent;color:var(--ink-soft)}\n.side-heading button:hover{background:var(--hover);color:var(--accent-dark)}\n.side-list{min-height:0;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;display:grid;align-content:start;gap:1px}\n.side-link>span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}\n.side-link{font-size:13px}\n.side-link small{flex:none;font-size:12px;font-weight:600;color:var(--muted);font-variant-numeric:tabular-nums}\n.side-link small.is-new{min-width:21px;padding:1px 6px;border-radius:11px;background:var(--accent);color:var(--on-accent);text-align:center;font-weight:750}\n.side-backdrop{display:none}\n.header-tools{display:flex;align-items:center;gap:8px;flex:1;min-width:0;position:relative}.searchbox{height:41px;display:flex;align-items:center;gap:8px;border:1px solid var(--line);background:var(--bg);border-radius:11px;padding:0 11px;flex:0 1 420px;min-width:0;margin-right:auto;color:var(--muted);position:relative}.searchbox input{border:0;outline:0;background:transparent;width:100%;min-width:0;font-size:13px;color:var(--ink)}.searchbox:focus-within{border-color:var(--accent);outline:2px solid var(--accent);outline-offset:2px}.searchbox input::placeholder{color:var(--muted)}.kbd{font-size:11px;padding:2px 5px;border:1px solid var(--line);border-radius:4px;white-space:nowrap}.icon-button{width:44px;height:44px;display:grid;place-items:center;color:var(--ink-soft);border:1px solid transparent;border-radius:11px;background:transparent}.icon-button:hover{background:var(--hover);color:var(--ink)}.primary-button{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:44px;border:1px solid var(--accent);background:var(--accent);border-radius:10px;color:var(--on-accent);padding:9px 17px;font-weight:820;font-size:13px;white-space:nowrap}.primary-button:hover{background:var(--accent-dark)}.primary-button svg{width:17px;height:17px}.header-avatar{width:34px;height:34px;border-radius:50%;background:var(--accent-bg);color:var(--accent-dark);display:grid;place-items:center;font-weight:850;font-size:11px;border:2px solid var(--paper);margin-left:5px}.workspace{width:100%;box-sizing:border-box;max-width:1490px;margin:0 auto;padding:29px 38px 80px}.page-heading{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:16px}.page-heading>div:first-child{min-width:0;flex:1 1 auto}.page-heading h1{font-size:clamp(25px,2.15vw,30px);letter-spacing:-.025em;line-height:1.35;margin:0;font-weight:780;min-width:0;overflow-wrap:break-word}.page-heading p.page-desc{font-size:13px;color:var(--muted);margin:4px 0 0;line-height:1.65}.heading-meta{display:flex;align-items:center;gap:8px;color:var(--muted);font-size:12px;min-width:0}.heading-meta>span{display:inline-flex;align-items:center;min-height:32px;padding:4px 0;color:var(--ink-soft);font-size:13px;font-weight:650;white-space:nowrap;font-variant-numeric:tabular-nums}.secondary-button{display:inline-flex;align-items:center;justify-content:center;gap:7px;border:1px solid var(--line);border-radius:10px;min-height:44px;background:var(--paper);color:var(--ink-soft);padding:8px 12px;font-weight:720;font-size:12px}.secondary-button:hover{background:var(--hover);border-color:var(--accent)}.secondary-button svg{width:15px;height:15px}.text-button{display:inline-flex;align-items:center;gap:4px;border:0;background:transparent;color:var(--accent-dark);min-height:44px;font-size:12px;font-weight:820;padding:8px 9px;border-radius:9px}.text-button:hover{text-decoration:underline}.quiet-small{color:var(--muted);font-size:11px}.strip{display:flex;align-items:center;gap:10px;overflow-x:auto;scrollbar-width:thin;padding:4px 1px 12px;margin-bottom:17px}.origin-today-shortcuts{display:flex;align-items:center;flex-wrap:wrap;gap:7px;margin:0 0 15px;min-height:38px}.origin-today-shortcuts>span{color:var(--muted);font-size:11px;font-weight:760;margin-right:3px}.origin-today-shortcuts button{display:inline-flex;align-items:center;gap:5px;min-height:44px;padding:7px 11px;border:1px solid var(--line);border-radius:9px;background:var(--paper);color:var(--ink);font-size:12px;font-weight:730}.origin-today-shortcuts button:hover{border-color:var(--accent);background:var(--accent-bg)}.origin-today-more{display:inline-flex;align-items:center;gap:5px;margin-top:10px;min-height:44px;padding:10px 9px;border-radius:9px;border:0;background:transparent;color:var(--accent-dark);font-size:12px;font-weight:730}.origin-today-due{font-size:11px;font-weight:760;color:var(--ink-soft);white-space:nowrap}.origin-today-due.urgent{color:var(--red)}.mini-todo button.todo-title{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;text-align:left;min-width:0;flex:1;padding:0;border:0;background:transparent;color:var(--ink);font-size:13px;font-weight:670;line-height:1.55;overflow-wrap:anywhere}.mini-todo button.todo-title:hover{color:var(--accent-dark)}.origin-today-todo-add{border-top:0;margin:0 0 10px;padding:0}.strip-title{min-width:82px;color:var(--muted);font-size:12px;font-weight:820}.day-chip{flex:1 0 78px;min-width:0;min-height:73px;border-radius:12px;border:1px solid var(--line);background:var(--paper);color:var(--ink);padding:10px 8px;text-align:center;display:grid;justify-items:center;gap:3px;position:relative}.day-chip:hover{border-color:var(--accent)}.day-chip.active{background:var(--accent);border-color:var(--accent);color:var(--on-accent);box-shadow:var(--shadow)}.day-chip .dow{font-size:11px;color:var(--muted);font-weight:800}.day-chip.active .dow{color:var(--on-accent)}.day-chip .number{font-size:19px;font-weight:820;line-height:1}.day-chip .dots{display:flex;gap:3px;height:4px;align-items:center}.tiny-dot{width:4px;height:4px;border-radius:50%;background:#8e98d8}.day-chip.active .tiny-dot{background:#d4d9ff}.day-chip.weekend{color:var(--ink-soft)}.day-chip.weekend.active{color:white}\n.day-grid{display:grid;grid-template-columns:minmax(0,1.48fr) minmax(320px,.82fr);gap:19px;align-items:start}.surface{background:var(--paper);border:1px solid var(--line);border-radius:18px;box-shadow:var(--shadow);min-width:0}.surface-section{padding:24px 26px}.surface-section+.surface-section{border-top:1px solid var(--line)}.section-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:0 0 16px}.section-head h2{display:flex;align-items:center;gap:10px;font-size:16px;letter-spacing:-.35px;margin:0;font-weight:830}.section-head h2 .count{font-size:11px;color:var(--muted);background:var(--bg);border-radius:7px;padding:4px 7px;letter-spacing:0}.section-meta{font-size:12px;color:var(--muted)}.soft-icon{width:24px;height:24px;display:grid;place-items:center;border-radius:8px;background:var(--accent-bg);color:var(--accent-dark)}.soft-icon svg{width:14px;height:14px}.status-summary{display:flex;gap:17px;margin-bottom:16px;padding:10px 0;border-bottom:1px solid var(--line-soft);flex-wrap:wrap}.status-summary span{font-size:12px;color:var(--muted);display:inline-flex;align-items:center;gap:6px}.status-summary strong{font-size:14px;color:var(--ink)}.status-summary .bullet{width:6px;height:6px;border-radius:50%;background:var(--accent)}.focus-item{display:grid;grid-template-columns:36px minmax(0,1fr) auto;gap:13px;align-items:start;padding:17px 0;border-bottom:1px solid var(--line-soft)}.focus-item:last-child{border-bottom:0}.focus-main{min-width:0}.focus-name>span{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}.focus-name{display:block;background:none;border:none;color:var(--ink);text-align:left;font-weight:780;font-size:15px;line-height:1.5;overflow-wrap:anywhere;padding:0}.focus-name:hover{color:var(--accent-dark)}.focus-meta{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:8px;min-width:0;font-size:11px;color:var(--muted)}\n.focus-meta>span{min-width:0;overflow-wrap:anywhere}.focus-actions{display:flex;align-items:center;gap:7px}.row-action{font-size:11px;font-weight:820;color:var(--accent-dark);background:var(--accent-bg);border:0;border-radius:8px;padding:9px 10px;white-space:nowrap}.row-action:hover{filter:brightness(.97)}.tag{display:inline-flex;align-items:center;gap:4px;border-radius:5px;background:var(--bg);padding:3px 7px;font-size:11px;color:var(--ink-soft);font-weight:720}.tag.overdue{background:var(--red-bg);color:var(--red)}.tag.today{background:var(--warn-bg);color:var(--warn)}.tag.done{background:var(--success-bg);color:var(--success)}.tag.high{background:var(--red-bg);color:var(--red)}.tag.med{background:var(--accent-bg);color:var(--accent-dark)}.tag.low{background:var(--success-bg);color:var(--success)}.left-stack,.right-stack{display:grid;gap:18px}.agenda-line{position:relative;margin:0 0 0 3px;border-left:1px solid var(--line);padding:4px 0 1px 16px}.agenda-entry{position:relative;display:grid;grid-template-columns:49px minmax(0,1fr);gap:8px;align-items:start;width:100%;padding:9px 0 16px;background:transparent;border:0;text-align:left;color:var(--ink)}.agenda-entry:before{content:'';position:absolute;left:-20px;top:15px;width:7px;height:7px;border-radius:50%;background:var(--accent);box-shadow:0 0 0 4px var(--paper)}.agenda-entry:hover .agenda-name{color:var(--accent-dark)}.agenda-time{color:var(--muted);font-size:11px;font-weight:820;margin-top:3px;font-variant-numeric:tabular-nums}.agenda-name{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;overflow-wrap:anywhere;font-weight:780;font-size:13px;line-height:1.5}.agenda-location{display:block;min-width:0;color:var(--muted);font-size:11px;line-height:1.5;margin-top:4px;overflow-wrap:anywhere}.mini-todo{display:flex;align-items:start;gap:9px;padding:9px 0;border-bottom:1px solid var(--line-soft)}.mini-todo:last-of-type{border:0}.todo-check{appearance:none;display:grid;place-items:center;width:20px;height:20px;flex:0 0 20px;border-radius:6px;border:1.8px solid var(--muted);background:var(--paper);cursor:pointer;position:relative;margin:0;vertical-align:middle}.todo-check:checked{background:var(--success);border-color:var(--success)}.todo-check:checked:after{content:'';display:block;width:5px;height:9px;border-right:2px solid #fff;border-bottom:2px solid #fff;transform:translateY(-2px) rotate(45deg)}.todo-check:focus-visible{outline:3px solid var(--accent);outline-offset:3px}.todo-check.task-select-check:checked{background:var(--accent);border-color:var(--accent)}.mini-todo .todo-title{font-size:13px;font-weight:670;line-height:1.55;flex:1;min-width:0}.mini-todo .todo-title.done{text-decoration:line-through;color:var(--muted)}.small-add{display:flex;align-items:center;gap:9px;border-top:1px solid var(--line-soft);padding-top:14px;margin-top:9px}.small-add input{min-width:0;flex:1;padding:9px 10px;background:var(--bg);border:1px solid var(--line);border-radius:8px;font-size:13px}.small-add button{height:38px;min-width:42px;border:0;border-radius:8px;background:var(--accent-bg);color:var(--accent-dark);font-weight:900;font-size:18px}\n/* Work area list */\n.work-toolbar{display:flex;flex-wrap:wrap;align-items:center;gap:9px;margin-bottom:15px}.tab-pills{display:inline-flex;gap:3px;padding:4px;background:var(--paper);border:1px solid var(--line);border-radius:11px}.tab-pills button{font-size:12px;font-weight:760;min-height:44px;padding:8px 12px;border:0;background:transparent;color:var(--muted);border-radius:8px;white-space:nowrap}.tab-pills button.active{background:var(--accent-bg);color:var(--accent-dark)}.work-toolbar .spacer{flex:1}.select-small{min-height:44px;padding:8px 11px;background:var(--paper);border:1px solid var(--line);border-radius:9px;font-size:12px;font-weight:720;max-width:210px}.work-collection{overflow:hidden}.group-title{display:flex;align-items:center;justify-content:space-between;gap:10px;background:var(--hover);border-top:1px solid var(--line);border-bottom:1px solid var(--line);padding:13px 22px}.group-title:first-child{border-top:0}.group-title strong{font-size:12px;letter-spacing:.01em}.group-title span{font-size:11px;color:var(--muted)}.item-row{display:grid;grid-template-columns:24px minmax(0,1.6fr) minmax(100px,.65fr) minmax(90px,.6fr) 104px;align-items:center;gap:14px;padding:13px 21px;border-bottom:1px solid var(--line-soft);min-height:68px}.item-row:last-child{border-bottom:0}.item-row:hover{background:var(--hover)}.item-row .item-name{display:block;font-weight:780;line-height:1.4;font-size:14px;text-align:left;border:0;background:none;color:var(--ink);padding:0;overflow-wrap:anywhere}.item-row .item-name:hover{color:var(--accent-dark)}.row-under{font-size:11px;margin-top:5px;color:var(--muted)}.item-row .item-assignee,.item-row .item-date{font-size:12px;color:var(--ink-soft)}.item-row .item-date.urgent{color:var(--red);font-weight:830}.row-last{display:flex;align-items:center;justify-content:end;gap:6px}.row-last button{border:1px solid var(--line);background:var(--paper);color:var(--ink-soft);border-radius:7px;padding:8px;font-size:11px;font-weight:770;white-space:nowrap}.row-last button:hover{border-color:var(--accent);color:var(--accent-dark)}.row-last button.primary-mini{background:var(--accent-bg);color:var(--accent-dark);border-color:transparent}.bulkbar{position:sticky;top:120px;z-index:15;display:flex;align-items:center;flex-wrap:wrap;gap:10px;background:var(--accent-bg);color:var(--accent-dark);padding:11px 15px;border-radius:11px;margin-bottom:11px;font-size:12px;font-weight:780;box-shadow:0 6px 22px rgba(30,42,80,.09)}.bulkbar button{background:var(--paper);border:1px solid var(--line);min-height:44px;padding:9px 12px;border-radius:8px;color:var(--ink);font-size:12px;font-weight:760}.bulkbar button:hover{border-color:var(--accent);background:var(--hover)}.bulkbar .spacer{flex:1 1 0}@media(max-width:770px){.bulkbar{top:108px;gap:8px;padding:9px 10px}.bulkbar .spacer{flex-basis:12px}.bulkbar button{flex:1 1 auto}}.status-rail{display:flex;flex-wrap:wrap;gap:6px}.status-marker{display:flex;align-items:center;justify-content:space-between;gap:9px;border:1px solid var(--line);background:var(--paper);border-radius:10px;text-align:left;padding:6px 11px;min-width:0;min-height:44px}.status-marker.active{border-color:var(--accent);box-shadow:inset 0 0 0 1px var(--accent)}.status-marker .label{font-size:12px;color:var(--muted);display:flex;align-items:center;gap:7px;min-width:0;overflow-wrap:anywhere}.status-marker .label:before{content:'';width:7px;height:7px;border-radius:50%;background:var(--accent)}.status-marker:nth-child(2) .label:before{background:var(--blue)}.status-marker:nth-child(3) .label:before{background:var(--warn)}.status-marker:nth-child(4) .label:before{background:var(--muted)}.status-marker:nth-child(5) .label:before{background:var(--success)}.status-marker strong{font-size:16px;display:block;margin-top:0;font-variant-numeric:tabular-nums;flex:none}\n/* ToDo */\n.todo-columns{display:grid;grid-template-columns:minmax(0,1.32fr) minmax(280px,.68fr);gap:18px}.todo-entry{display:flex;gap:11px;align-items:center;padding:15px 0;border-bottom:1px solid var(--line-soft)}.todo-entry:last-child{border:0}.todo-entry .todo-text{border:0;background:none;text-align:left;font-size:15px;line-height:1.4;font-weight:720;color:var(--ink);flex:1;min-width:0;overflow-wrap:anywhere}.todo-entry .todo-text.done{color:var(--muted);text-decoration:line-through}.todo-entry .todo-date{color:var(--muted);font-size:11px}.todo-entry .todo-edit{width:32px;height:32px;border:0;background:none;color:var(--muted);border-radius:8px}.todo-entry .todo-edit:hover{background:var(--hover);color:var(--ink)}.progress-track{height:6px;border-radius:20px;background:var(--line);overflow:hidden;margin:14px 0 6px}.progress-fill{width:100%;height:100%;background:var(--success);transform:scaleX(var(--origin-progress));transform-origin:left;transition:transform .2s}@media(prefers-reduced-motion:reduce){.progress-fill{transition:none!important}}.note-preview{background:var(--bg);border:1px solid var(--line);border-radius:12px;padding:16px;margin-top:13px;font-size:12px;color:var(--ink-soft);line-height:1.8}\n/* Schedule */\n.calendar-tools{display:flex;align-items:center;gap:10px;flex-wrap:wrap}.calendar-tools button{width:44px;height:44px;border-radius:9px;border:1px solid var(--line);background:var(--paper);display:grid;place-items:center;color:var(--ink)}.calendar-tools .period{font-weight:780;min-width:140px;text-align:center}.weekday-add{width:100%;border:1px dashed var(--line);border-radius:7px;color:var(--muted);background:transparent;padding:9px 2px;font-size:12px;margin-top:3px}.weekday-add:hover{color:var(--accent-dark);border-color:var(--accent)}.mobile-agenda{display:none}.calendar-footer{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:12px 22px;border-top:1px solid var(--line);font-size:12px;color:var(--muted)}\n/* Memo library */\n.memo-toolbar{display:flex;align-items:center;gap:9px;margin-bottom:17px;flex-wrap:wrap}.memo-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:15px}.memo-card{text-align:left;border:1px solid var(--line);background:var(--paper);border-radius:14px;padding:22px;min-height:210px;display:flex;flex-direction:column;align-items:start;transition:transform .12s,border-color .12s;min-width:0;color:var(--ink)}.memo-card:hover{transform:translateY(-2px);border-color:var(--accent)}.memo-icon{display:grid;place-items:center;background:var(--accent-bg);color:var(--accent-dark);border-radius:11px;width:38px;height:38px;margin-bottom:20px}.memo-card h3{font-size:16px;line-height:1.45;margin:0 0 9px;letter-spacing:-.25px;overflow-wrap:anywhere}.memo-card p{margin:0;color:var(--ink-soft);font-size:12px;line-height:1.7;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden;overflow-wrap:anywhere}.memo-card .memo-bottom{display:flex;justify-content:space-between;align-items:center;gap:8px;width:100%;margin-top:auto;padding-top:18px;font-size:11px;color:var(--muted)}\n/* Popovers, drawer, toast */\n.popover{position:fixed;z-index:55;background:var(--paper);border:1px solid var(--line);border-radius:13px;box-shadow:0 24px 64px #131b3030;padding:8px;min-width:225px}.create-popover{top:65px;right:max(32px,calc((100vw - 1550px)/2 + 36px))}.pop-row{width:100%;display:flex;align-items:center;gap:12px;border:0;border-radius:9px;background:none;color:var(--ink);text-align:left;padding:12px 11px;font-weight:760;font-size:13px}.pop-row:hover{background:var(--hover)}.pop-row svg{color:var(--accent-dark)}.search-results{position:absolute;right:0;left:auto;top:49px;width:450px;max-width:calc(100vw - 20px);padding:10px;background:var(--paper);box-shadow:0 20px 45px #14223b25;border:1px solid var(--line);border-radius:12px;z-index:80}.search-hit{display:block;text-align:left;width:100%;padding:11px 9px;border:0;border-radius:8px;color:var(--ink);background:transparent}.search-hit:hover{background:var(--hover)}.search-hit strong{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;overflow-wrap:anywhere;font-size:13px;line-height:1.5}.search-hit span{display:block;min-width:0;overflow-wrap:anywhere;font-size:11px;line-height:1.5;color:var(--muted);margin-top:4px}.search-results{max-height:min(68dvh,560px);overflow-y:auto;overscroll-behavior:contain}\n.origin-search-filters{display:flex;gap:5px;overflow-x:hidden;flex-wrap:nowrap;padding:2px 1px 9px;margin-bottom:9px;border-bottom:1px solid var(--line)}\n.origin-search-filters button{flex:1 1 0;min-width:0;display:inline-flex;justify-content:center;align-items:center;gap:4px;white-space:nowrap;min-height:40px;border:1px solid var(--line);border-radius:8px;padding:7px 5px;background:var(--paper);color:var(--ink-soft);font-size:12px;font-weight:730}\n.origin-search-filters button[aria-pressed=\"true\"]{background:var(--accent-bg);border-color:var(--accent);color:var(--accent-dark)}\n.origin-search-count{font-size:11px;font-variant-numeric:tabular-nums;opacity:.8}\n.origin-search-summary{color:var(--muted);font-size:11px;margin:0 7px 6px}\n.origin-search-all{display:flex;align-items:center;justify-content:center;width:100%;min-height:44px;margin-top:8px;padding:9px;border:1px solid var(--line);border-radius:9px;background:var(--accent-bg);color:var(--accent-dark);font-size:12px;font-weight:800;cursor:pointer}\n.origin-search-all:hover{border-color:var(--accent)}\n.origin-full-search{max-width:1120px;margin:0 auto}\n.origin-full-search-back{display:inline-flex;align-items:center;gap:7px;min-height:44px;margin:0 0 12px;padding:8px 12px;border:1px solid var(--line);border-radius:9px;background:var(--paper);color:var(--accent-dark);font-size:12px;font-weight:770}\n.origin-full-search-shell{padding:22px;min-width:0}\n.origin-full-search-controls{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:12px}\n.origin-full-search-field{display:flex;align-items:center;gap:10px;min-width:0;min-height:48px;padding:0 13px;border:1px solid var(--line);border-radius:11px;background:var(--paper);color:var(--muted)}\n.origin-full-search-field:focus-within{border-color:var(--accent);outline:2px solid var(--accent);outline-offset:2px}\n.origin-full-search-field input{flex:1;min-width:0;width:100%;border:0;outline:none;background:transparent;color:var(--ink);font-size:15px}\n.origin-full-search-order{display:flex;align-items:center;gap:8px;color:var(--ink-soft);font-size:12px}\n.origin-full-search-order select{min-height:46px;padding:8px 10px;border:1px solid var(--line);border-radius:9px;color:var(--ink);background:var(--paper);font-size:12px}\n.origin-full-search-facets{display:flex;gap:7px;margin:15px 0 9px;padding-bottom:8px;overflow-x:auto;scrollbar-width:thin}\n.origin-full-search-facets button{flex:none;display:flex;align-items:center;gap:8px;min-height:42px;padding:8px 12px;border:1px solid var(--line);border-radius:9px;background:var(--paper);color:var(--ink-soft);font-size:12px;font-weight:750}\n.origin-full-search-facets button[aria-pressed=true]{background:var(--accent-bg);border-color:var(--accent);color:var(--accent-dark)}\n.origin-full-search-facets small{font-size:11px;font-variant-numeric:tabular-nums}\n.origin-full-search-summary{margin:7px 0 13px;color:var(--muted);font-size:12px}\n.origin-full-search-list{border-top:1px solid var(--line-soft)}\n.origin-full-search-hit{display:grid;grid-template-columns:80px minmax(0,1fr) 24px;align-items:center;gap:14px;width:100%;min-height:72px;padding:14px 10px;text-align:left;background:transparent;border:0;border-bottom:1px solid var(--line-soft);color:var(--ink)}\n.origin-full-search-hit:hover,.origin-full-search-hit:focus-visible{background:var(--hover)}\n.origin-full-search-kind{font-size:11px;font-weight:780;color:var(--accent-dark);align-self:start;margin-top:5px}\n.origin-full-search-hit-body{display:grid;min-width:0;gap:5px}\n.origin-full-search-hit-body strong{font-size:14px;font-weight:780;line-height:1.5;overflow-wrap:anywhere}\n.origin-full-search-hit-body small{font-size:12px;color:var(--muted);line-height:1.55;overflow-wrap:anywhere}\n.origin-full-search-chevron{color:var(--muted);display:grid;place-items:center}\n.origin-full-search-more{display:flex;align-items:center;justify-content:flex-end;gap:9px;flex-wrap:wrap;padding:16px 0;color:var(--muted);font-size:12px}\n.origin-full-search-more button{min-height:40px;padding:8px 12px;border:1px solid var(--line);border-radius:8px;background:var(--paper);color:var(--accent-dark);font-size:12px;font-weight:750}\n.origin-full-search-empty{color:var(--muted);font-size:13px;line-height:1.7;padding:30px 12px}\n.origin-full-search-back:focus-visible,.origin-full-search-facets button:focus-visible,.origin-search-all:focus-visible,.origin-full-search-more button:focus-visible{outline:2px solid var(--accent);outline-offset:2px}\n@media(max-width:620px){.origin-full-search-shell{padding:14px}.origin-full-search-controls{grid-template-columns:1fr}.origin-full-search-order{justify-content:space-between}.origin-full-search-hit{grid-template-columns:53px minmax(0,1fr) 18px;gap:9px;padding:12px 3px}.origin-full-search-hit-body strong{font-size:13px}.origin-full-search-kind{font-size:11px}.origin-full-search-more{justify-content:flex-start}}\n.origin-search-empty{font-size:12px;line-height:1.8;color:var(--muted);margin:0;padding:12px 8px}\n.search-results .search-hit{min-height:48px}\n.search-results .search-hit:focus-visible{outline:2px solid var(--accent);outline-offset:-2px;background:var(--accent-bg)}\n@media(max-width:770px){.search-results{width:100%;max-width:100%;max-height:min(66dvh,520px)}.origin-search-filters{overflow-x:auto;scrollbar-width:thin;overscroll-behavior-x:contain}.origin-search-filters button{flex:none;min-width:auto;padding:7px 9px;min-height:44px}.origin-full-search-field input{font-size:16px}}.overlay{position:fixed;inset:0;z-index:100;background:rgba(17,24,38,.49);display:flex;justify-content:flex-end;align-items:stretch;backdrop-filter:blur(3px)}[hidden]{display:none!important}.sheet{width:min(520px,100%);height:calc(100dvh - var(--origin-shared-toast-room,0px));background:var(--paper);box-shadow:-20px 0 60px #0b102034;display:flex;flex-direction:column;animation:sheetin .17s ease-out;overflow:hidden}@keyframes sheetin{from{transform:translateX(12px);opacity:.7}to{transform:translateX(0);opacity:1}}.sheet-head{display:flex;align-items:start;justify-content:space-between;gap:12px;border-bottom:1px solid var(--line);padding:24px 26px 19px}.sheet-head>div{min-width:0;flex:1 1 auto}.sheet-head small{font-size:11px;color:var(--accent-dark);font-weight:850;}.sheet-head h2{margin:7px 0 0;font-size:22px;letter-spacing:-.5px;line-height:1.4;overflow-wrap:anywhere}.sheet-body{padding:24px 26px;overflow:auto;flex:1;min-height:0}.sheet-foot{border-top:1px solid var(--line);padding:15px 26px;display:block}.origin-sheet-actions{display:grid;gap:10px}.origin-sheet-primary{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(105px,.8fr);gap:9px}.origin-sheet-primary button{width:100%;min-width:0;min-height:44px}.origin-sheet-secondary{display:flex;align-items:center;gap:9px;flex-wrap:wrap}.origin-sheet-secondary button{min-height:44px}.origin-sheet-danger{border-top:1px solid var(--line);padding-top:10px;display:flex;justify-content:flex-end}.origin-sheet-danger button{min-height:44px}.sheet-close{display:grid;place-items:center;flex:0 0 44px;width:44px;height:44px;padding:0;line-height:1;border:1px solid var(--line);background:var(--paper);border-radius:10px;color:var(--ink)}.form-grid{display:grid;grid-template-columns:1fr 1fr;gap:15px}.form-field{min-width:0;display:flex;flex-direction:column;gap:7px;font-size:12px;font-weight:800;color:var(--ink-soft);margin-bottom:17px}.form-field.full{grid-column:1/-1}.form-field input,.form-field select,.form-field textarea{width:100%;min-height:43px;background:var(--bg);color:var(--ink);border:1px solid var(--line);border-radius:9px;padding:11px;font-weight:580;font-size:14px}.form-field textarea{resize:vertical;min-height:125px;line-height:1.7}.origin-schedule-intro{padding:15px 17px;border-radius:12px;border:1px solid var(--line-soft);background:var(--accent-bg);margin-bottom:22px}.origin-schedule-intro strong{display:block;font-size:14px;color:var(--ink)}.origin-schedule-intro p{margin:5px 0 0;color:var(--ink-soft);font-size:12px;line-height:1.6}.origin-schedule-duration{display:flex;flex-direction:row;align-items:center;flex-wrap:wrap;gap:6px;margin-top:-7px}.origin-schedule-duration span{color:var(--muted);font-size:12px;margin-right:5px}.origin-schedule-duration button{padding:7px 11px;border-radius:8px;border:1px solid var(--line);background:var(--paper);color:var(--ink-soft);font-size:12px;font-weight:750}.origin-schedule-duration button:hover{background:var(--accent-bg);border-color:var(--accent);color:var(--accent-dark)}.origin-schedule-note{color:var(--muted);font-size:12px;line-height:1.8;margin:9px 0 15px}.origin-schedule-note button{color:var(--accent-dark);font-size:12px;font-weight:800;text-decoration:underline;background:none;border:0;padding:0}.origin-schedule-error{font-size:12px;color:var(--red);background:var(--red-bg);border-radius:8px;padding:12px;font-weight:750}.form-field .help{color:var(--muted);font-size:11px;font-weight:450}.danger-button{color:var(--red);background:var(--red-bg);border:1px solid transparent;border-radius:9px;padding:10px 12px;font-size:12px;font-weight:800;margin-right:auto}.toast{position:fixed;left:50%;bottom:26px;transform:translateX(-50%);z-index:200;display:flex;align-items:center;gap:12px;padding:12px 18px;background:#2c3445;color:white;border-radius:11px;font-size:12px;box-shadow:0 16px 38px #14213836;max-width:calc(100vw - 28px)}.toast button{border:0;background:none;color:#cbd6ff;font-weight:850;font-size:12px}.empty{display:flex;align-items:center;justify-content:center;text-align:center;flex-direction:column;padding:43px 16px;color:var(--muted);gap:9px}.empty svg{color:var(--accent)}.empty strong{color:var(--ink);font-size:14px}.empty p{margin:0;max-width:300px;font-size:12px;line-height:1.8}.mobile-nav{display:none}.touch-only{display:none}\n@media(max-width:1280px){.workspace{padding:30px 25px 70px}.day-grid{grid-template-columns:minmax(0,1.3fr) minmax(285px,.8fr)}.surface-section{padding:21px 22px}.memo-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}\n@media(max-width:1050px){.brand-small{display:none}.kbd{display:none}.day-grid{grid-template-columns:minmax(0,1fr) minmax(250px,.8fr)}.focus-item{grid-template-columns:31px minmax(0,1fr);gap:9px}.focus-actions{grid-column:2}.item-row{grid-template-columns:22px minmax(0,1.5fr) minmax(60px,.5fr) 102px}.item-row .item-assignee{display:none}}\n@media(max-width:770px){.status-rail{flex-wrap:nowrap;gap:8px;overflow-x:auto;overscroll-behavior-x:contain;scroll-snap-type:x proximity;scrollbar-width:thin;padding-bottom:5px;margin-bottom:14px}.status-marker{flex:0 0 116px;scroll-snap-align:start;flex-direction:column;align-items:flex-start;justify-content:center;min-height:61px}.header{top:0}.searchbox{flex:0 0 44px;width:44px;height:44px;margin-left:auto;margin-right:0;padding:0;justify-content:center;background:none;border-color:transparent}.searchbox input{position:absolute;left:0;top:0;opacity:0;width:44px;height:44px;z-index:2;font-size:16px}.searchbox:focus-within{position:absolute;left:0;right:0;top:0;width:auto;z-index:40;justify-content:flex-start;padding:0 12px;background:var(--paper);border-color:var(--accent)}.searchbox:focus-within input{position:static;opacity:1;width:100%;height:100%;background:none}.search-results{top:48px;left:0;width:100%}.header-avatar{display:none}.header-tools>.primary-button{width:44px;height:44px;padding:0;font-size:0;min-height:44px}.header-tools>.primary-button svg{width:21px;height:21px}.workspace{padding:20px 15px calc(100px + env(safe-area-inset-bottom,0px))}.page-heading{align-items:center;flex-wrap:wrap;row-gap:8px;margin-bottom:13px}.page-heading>div:first-child{flex:1 1 165px;min-width:0}.page-heading h1{font-size:25px}.page-heading p.page-desc{display:none}.heading-meta{display:flex;max-width:100%;margin-left:auto;flex:0 0 auto}.heading-meta .secondary-button{min-height:44px}.todo-check{width:28px;height:28px;flex-basis:28px;border-radius:8px}.tab-pills button{min-height:44px}.strip-title{display:none}.strip{margin-left:-3px;margin-right:-3px;gap:7px}.day-chip{flex:0 0 61px;min-height:70px}.day-grid{grid-template-columns:1fr;gap:13px}.left-stack,.right-stack{grid-template-columns:1fr}.surface-section{padding:19px}.status-summary{gap:12px}.todo-columns{grid-template-columns:1fr}.status-rail{grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}.status-marker{padding:10px}.status-marker strong{font-size:18px}.status-marker .label{font-size:11px}.item-row{grid-template-columns:28px minmax(0,1fr) auto;gap:9px;padding:13px 12px}.item-row .item-name{font-size:13px}.tab-pills{max-width:100%;overflow-x:auto}.tab-pills button{padding:8px 10px}.work-toolbar{gap:7px}.work-toolbar .spacer{display:none}.select-small{margin-left:auto}.memo-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.memo-card{padding:15px;min-height:200px}.memo-icon{margin-bottom:15px}.memo-card h3{font-size:14px}.mobile-agenda{display:block;padding:14px}.mobile-agenda .agenda-day{padding:12px 3px;border-bottom:1px solid var(--line)}.mobile-agenda .agenda-day:last-child{border-bottom:0}.mobile-agenda .agenda-day-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:10px}.mobile-agenda .agenda-day-head strong{font-size:13px}.mobile-agenda .agenda-day-head button{border:1px solid var(--line);background:var(--paper);border-radius:8px;font-size:12px;padding:8px 10px;color:var(--accent-dark)}.mobile-agenda .agenda-entry{border:1px solid var(--line);border-left:3px solid var(--accent);border-radius:10px;padding:12px;margin-bottom:7px;grid-template-columns:50px 1fr}.mobile-agenda .agenda-entry:before{display:none}.calendar-footer{padding:13px}.mobile-nav{position:fixed;bottom:0;left:0;right:0;z-index:29;display:grid;grid-template-columns:repeat(6,minmax(0,1fr));column-gap:8px;background:color-mix(in srgb,var(--paper) 98%,transparent);backdrop-filter:blur(15px);border-top:1px solid var(--line);padding:9px 6px calc(8px + env(safe-area-inset-bottom,0px))}.mobile-nav button{display:grid;justify-items:center;gap:4px;align-content:center;min-width:0;min-height:56px;border:0;background:none;color:var(--muted);font-size:11px;font-weight:760;padding:4px 2px}.mobile-nav button.active{color:var(--accent-dark);background:var(--accent-bg);border-radius:10px}.mobile-nav button svg{width:21px;height:21px}.create-popover{right:9px;top:60px}.sheet-head{padding:18px 19px 15px}.sheet-body{padding:19px}.sheet-foot{padding:12px 19px}.toast{bottom:calc(80px + env(safe-area-inset-bottom,0px))}.touch-only{display:inline}}\n@media(max-width:420px){.workspace{padding:22px 12px calc(100px + env(safe-area-inset-bottom,0px))}.page-heading h1{font-size:23px}.surface-section{padding:16px}.section-head h2{font-size:16px}.strip{gap:5px}.day-chip{flex-basis:56px}.memo-grid{grid-template-columns:1fr}.memo-card{min-height:165px}.form-grid{grid-template-columns:1fr}.form-field.full{grid-column:auto}.heading-meta{display:flex}.section-head{align-items:start}.primary-button{padding-inline:11px}.status-marker{padding:9px 6px}.status-marker .label{font-size:11px}.work-toolbar .select-small{max-width:138px}}\n@media(prefers-reduced-motion:reduce){*,*::before,*::after{animation-duration:.01ms!important;transition-duration:.01ms!important}}\n\n\n.record-meta{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:0 0 20px}.detail-list{display:grid;grid-template-columns:1fr 1fr;gap:18px;padding:19px 0;margin:0;border-top:1px solid var(--line);border-bottom:1px solid var(--line)}.origin-schedule-facts .origin-event-times{grid-column:1/-1}.origin-event-times dd{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.origin-event-times time{font-variant-numeric:tabular-nums}.origin-schedule-facts{gap:12px;padding:14px 0}.detail-list>div{min-width:0}.detail-list dt{font-size:11px;font-weight:800;color:var(--muted);margin-bottom:7px}.detail-list dd{font-size:14px;font-weight:750;color:var(--ink);margin:0;overflow-wrap:anywhere}.detail-subheading{font-size:13px;margin:22px 0 10px;color:var(--ink);font-weight:840}.record-description{white-space:pre-wrap;color:var(--ink-soft);font-size:14px;line-height:1.85;margin:0;overflow-wrap:anywhere}.memo-document{padding:19px 4px 12px;font-size:14px;color:var(--ink);line-height:2.05;white-space:pre-wrap;overflow-wrap:anywhere}.origin-memo-paper{padding:16px 18px;border-radius:12px;border:1px solid var(--line);background:var(--memo-paper,var(--paper));min-height:96px}.origin-memo-updated{margin:12px 0 0;color:var(--muted)}.origin-memo-paper[data-paper-color='ivory']{--memo-paper:var(--origin-memo-ivory)}.origin-memo-paper[data-paper-color='lemon']{--memo-paper:var(--origin-memo-lemon)}.origin-memo-paper[data-paper-color='peach']{--memo-paper:var(--origin-memo-peach)}.origin-memo-paper[data-paper-color='mint']{--memo-paper:var(--origin-memo-mint)}.origin-memo-paper[data-paper-color='sky']{--memo-paper:var(--origin-memo-sky)}.origin-memo-paper[data-paper-color='lavender']{--memo-paper:var(--origin-memo-lavender)}:host([data-theme='dark']) .origin-memo-paper[data-paper-color='ivory']{--memo-paper:var(--origin-memo-dark-ivory)}:host([data-theme='dark']) .origin-memo-paper[data-paper-color='lemon']{--memo-paper:var(--origin-memo-dark-lemon)}:host([data-theme='dark']) .origin-memo-paper[data-paper-color='peach']{--memo-paper:var(--origin-memo-dark-peach)}:host([data-theme='dark']) .origin-memo-paper[data-paper-color='mint']{--memo-paper:var(--origin-memo-dark-mint)}:host([data-theme='dark']) .origin-memo-paper[data-paper-color='sky']{--memo-paper:var(--origin-memo-dark-sky)}:host([data-theme='dark']) .origin-memo-paper[data-paper-color='lavender']{--memo-paper:var(--origin-memo-dark-lavender)}\n@media(max-width:480px){.detail-list{grid-template-columns:1fr;gap:14px}.origin-sheet-primary{grid-template-columns:minmax(0,1fr) minmax(92px,.68fr)}.origin-sheet-secondary button{flex:1}.origin-sheet-danger button{width:100%}}\n\n:host {display:block;isolation:isolate;min-height:100vh;font-family:var(--origin-font-sans)}\n\n"+"\n.origin-task-overview{border:1px solid var(--line);border-radius:12px;padding:17px;background:var(--bg)}\n.origin-progress-head{display:flex;justify-content:space-between;align-items:center;color:var(--ink);font-size:13px}\n.origin-progress{height:8px;border-radius:10px;background:var(--line);overflow:hidden;margin:12px 0 7px}.origin-progress i{display:block;height:100%;background:var(--success)}\n.origin-task-overview>small{color:var(--muted);font-size:11px}.origin-task-overview .detail-list{margin-top:0}.origin-task-facts{border:0!important;padding:0!important;margin:0!important}.origin-task-check-progress{padding-top:12px;margin-top:12px;border-top:1px solid var(--line)}.origin-task-check-progress>small{font-size:11px;color:var(--muted)}.origin-task-last-updated{margin:12px 0 0;font-size:11px;color:var(--muted)}.origin-task-section h3 small{font-size:11px;color:var(--muted);font-weight:600;margin-left:5px}.origin-task-related{display:flex;gap:8px;flex-wrap:wrap}.origin-task-related button{max-width:100%;overflow-wrap:anywhere}.origin-task-history-more{margin:9px 0}.origin-task-history-more summary{cursor:pointer;padding:10px 0;color:var(--accent-dark);font-size:12px;font-weight:740}.origin-task-history-more[open] summary{margin-bottom:8px}\n.origin-task-section{border-top:1px solid var(--line);padding:19px 0}.origin-task-section h3{font-size:14px;margin:0 0 13px}.origin-task-section>p{font-size:13px;color:var(--ink-soft)}\n.origin-task-check{display:flex;align-items:center;gap:10px;min-height:44px;font-size:13px;cursor:pointer;padding:8px 3px}\n.origin-task-check input{width:19px;height:19px;accent-color:var(--success)}.origin-task-check .is-done{text-decoration:line-through;color:var(--muted)}\n.origin-task-history{padding-left:19px;font-size:12px;line-height:1.8}.origin-task-history li{margin-bottom:10px}.origin-task-history small{display:block;color:var(--muted);font-size:11px}\n.origin-checkrow{display:flex;align-items:center;gap:9px;margin:8px 0}.origin-checkrow input[type=checkbox]{width:19px;height:19px;accent-color:var(--success)}\n.origin-checkrow input[type=text]{flex:1;min-width:0;background:var(--bg);color:var(--ink);border:1px solid var(--line);border-radius:8px;min-height:42px;padding:9px}\n"+"\n/* Origin task mobile editor touch and readability */\n.origin-checkrow{display:grid;grid-template-columns:22px minmax(0,1fr) 42px;align-items:center;gap:9px;margin:9px 0}\n.origin-checkrow input[name=\"checkDone\"]{width:21px;height:21px;accent-color:var(--success);cursor:pointer}\n.origin-checkrow input[name=\"checkText\"]{min-width:0;min-height:44px;background:var(--bg);color:var(--ink);border:1px solid var(--line);border-radius:9px;padding:10px;font-size:14px}\n.origin-checkrow button{border:1px solid var(--line);border-radius:9px;background:var(--paper);color:var(--ink-soft);width:42px;height:44px;display:grid;place-items:center}\n.origin-checkrow button:hover{border-color:var(--red);color:var(--red)}\n.origin-task-error{font-size:12px;color:var(--red);background:var(--red-bg);border-radius:9px;padding:11px 13px;line-height:1.6;font-weight:760}\n.origin-task-error[hidden]{display:none}\n.origin-task-check{min-height:46px;padding:10px 7px;border-radius:9px}\n.origin-task-check:hover{background:var(--hover)}\n.origin-task-check input{width:22px;height:22px;accent-color:var(--success)}\n.origin-task-section .secondary-button{margin:4px 5px 6px 0;max-width:100%;min-height:44px;white-space:normal}\n.origin-task-overview .detail-list{gap:12px}\n.origin-task-history{margin-top:10px}\n.sheet-foot{padding-bottom:max(15px,env(safe-area-inset-bottom,0px))}\n@media(max-width:520px){.sheet-head{padding:16px 18px 12px}.sheet-head h2{font-size:20px;max-height:min(26dvh,144px);overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin}.sheet-body{padding:16px 18px;scroll-padding-bottom:16px}.sheet-foot{padding:12px 18px max(15px,env(safe-area-inset-bottom,0px));max-height:min(38dvh,300px);overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;flex:0 1 auto}.sheet-foot button{min-height:44px}.origin-task-overview{padding:14px}}\n"+""+".origin-memo-palette{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px}.origin-memo-palette input[type='radio']{width:18px!important;min-height:18px!important;height:18px!important;flex:0 0 18px;margin:0;accent-color:var(--accent)}@media(max-width:480px){.origin-memo-palette{grid-template-columns:repeat(2,minmax(0,1fr))}}.origin-memo-palette label{display:flex;flex:1 1 125px;align-items:center;gap:7px;min-height:44px;border:1px solid var(--line);padding:7px 10px;border-radius:9px;cursor:pointer;color:var(--ink)}.origin-memo-palette label:has(:checked){background:var(--accent-bg);border-color:var(--accent)}.origin-memo-swatch{display:inline-block;flex:0 0 19px;width:19px;height:19px;border:1px solid #52617955;border-radius:50%;background:var(--swatch)}.origin-memo-palette label[data-paper-color='ivory']{--swatch:var(--origin-memo-ivory)}.origin-memo-palette label[data-paper-color='lemon']{--swatch:var(--origin-memo-lemon)}.origin-memo-palette label[data-paper-color='peach']{--swatch:var(--origin-memo-peach)}.origin-memo-palette label[data-paper-color='mint']{--swatch:var(--origin-memo-mint)}.origin-memo-palette label[data-paper-color='sky']{--swatch:var(--origin-memo-sky)}.origin-memo-palette label[data-paper-color='lavender']{--swatch:var(--origin-memo-lavender)}"+".origin-memo-filters{display:flex;gap:7px;overflow-x:auto;margin-bottom:14px}.origin-memo-filters button{min-height:44px;padding:8px 12px;border:1px solid var(--line);border-radius:99px;background:var(--paper);color:var(--ink);white-space:nowrap;font-size:12px}.origin-memo-filters button.active{background:var(--accent-bg);border-color:var(--accent)}.origin-memo-shell{border:1px solid var(--line);border-radius:14px;background:var(--memo-paper,var(--paper));overflow:hidden}.origin-memo-shell .memo-card{border:0;border-radius:0;background:transparent;width:100%;min-height:155px;color:#283347}.origin-memo-shell .memo-card p,.origin-memo-shell .memo-bottom{color:#546378}.origin-memo-shell[data-paper-color=\"lemon\"]{--memo-paper:var(--origin-memo-lemon)}.origin-memo-shell[data-paper-color=\"peach\"]{--memo-paper:var(--origin-memo-peach)}.origin-memo-shell[data-paper-color=\"mint\"]{--memo-paper:var(--origin-memo-mint)}.origin-memo-shell[data-paper-color=\"sky\"]{--memo-paper:var(--origin-memo-sky)}.origin-memo-shell[data-paper-color=\"lavender\"]{--memo-paper:var(--origin-memo-lavender)}.origin-memo-colors{display:flex;align-items:center;flex-wrap:wrap;gap:7px;padding:5px 12px 13px}.origin-memo-colors span{font-size:11px;color:var(--ink-soft);margin-right:auto}.origin-color-dot{width:27px;height:27px;border-radius:50%;border:2px solid #fff9;box-shadow:0 0 0 1px #52617950;cursor:pointer}.origin-color-dot[data-paper-color=\"ivory\"]{background:#fff}.origin-color-dot[data-paper-color=\"lemon\"]{background:#ffe29e}.origin-color-dot[data-paper-color=\"peach\"]{background:#ffc6b5}.origin-color-dot[data-paper-color=\"mint\"]{background:#bce6ca}.origin-color-dot[data-paper-color=\"sky\"]{background:#bedfff}.origin-color-dot[data-paper-color=\"lavender\"]{background:#d5c6ff}.origin-color-dot[aria-pressed=\"true\"]{outline:2px solid #40567c;outline-offset:2px}:host([data-theme=\"dark\"]) .origin-memo-shell[data-paper-color=\"ivory\"]{--memo-paper:var(--origin-memo-dark-ivory)}:host([data-theme=\"dark\"]) .origin-memo-shell[data-paper-color=\"lemon\"]{--memo-paper:var(--origin-memo-dark-lemon)}:host([data-theme=\"dark\"]) .origin-memo-shell[data-paper-color=\"peach\"]{--memo-paper:var(--origin-memo-dark-peach)}:host([data-theme=\"dark\"]) .origin-memo-shell[data-paper-color=\"mint\"]{--memo-paper:var(--origin-memo-dark-mint)}:host([data-theme=\"dark\"]) .origin-memo-shell[data-paper-color=\"sky\"]{--memo-paper:var(--origin-memo-dark-sky)}:host([data-theme=\"dark\"]) .origin-memo-shell[data-paper-color=\"lavender\"]{--memo-paper:var(--origin-memo-dark-lavender)}:host([data-theme=\"dark\"]) .origin-memo-shell .memo-card{color:var(--ink)}:host([data-theme=\"dark\"]) .origin-memo-shell .memo-card p,:host([data-theme=\"dark\"]) .origin-memo-shell .memo-bottom{color:var(--ink-soft)}"+".origin-calendar-controls{display:flex;gap:7px;align-items:center;flex-wrap:wrap}.origin-calendar-search{min-width:135px;max-width:200px;flex:1;height:39px;border:1px solid var(--line);border-radius:9px;padding:8px 10px;background:var(--paper);color:var(--ink);font-size:12px}.agenda-day.origin-selected{outline:2px solid var(--accent);outline-offset:-2px}.origin-calendar-controls input{height:39px;border:1px solid var(--line);border-radius:8px;background:var(--paper);color:var(--ink);padding:5px}.origin-agenda-group{padding:15px;border-bottom:1px solid var(--line)}.origin-agenda-group>strong{display:block;font-size:14px;margin-bottom:10px}.origin-agenda-entry{width:100%;display:grid;grid-template-columns:110px minmax(0,1fr) auto;gap:10px;align-items:center;text-align:left;background:var(--paper);border:1px solid var(--line);border-radius:10px;color:var(--ink);padding:13px;margin:7px 0}.origin-agenda-entry:hover{background:var(--hover);border-color:var(--accent)}.origin-agenda-entry time{font-size:12px;font-weight:800;color:var(--accent-dark)}.origin-agenda-entry strong{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;font-size:14px;overflow-wrap:anywhere}.origin-agenda-entry small{min-width:0;font-size:11px;line-height:1.5;color:var(--muted);overflow-wrap:anywhere}@media(max-width:770px){.origin-calendar-controls{width:100%;justify-content:flex-start}.origin-calendar-search{max-width:none;flex-basis:100%}.origin-agenda-entry{grid-template-columns:90px minmax(0,1fr)}.origin-agenda-entry small{grid-column:2}}/* 幅が狭いときは左メニューを細くし、電話の幅では引き出しにする。 */\n@media (min-width:771px) and (max-width:1199px) {\n .app-body{--side-width:76px}\n .side-nav{padding:12px 4px}\n .side-rail{padding:6px 0;font-size:11px}\n .side-nav .nav-button,.side-link{flex-direction:column;justify-content:center;gap:3px;min-height:54px;padding:6px 2px;font-size:11px;text-align:center}\n .side-link>span{flex:none;max-width:100%}\n .side-heading,.side-list{display:none}\n}\n@media (min-width:1200px) { .side-rail{display:none} }\n@media(max-width:770px){\n .header-inner{min-height:60px;padding:0 10px;gap:6px}\n .brand-emblem{display:none}.brand-name{font-size:19px}\n .header-tools{gap:3px}\n .create-popover{top:62px;right:10px}\n .app-body{display:block}\n .side-nav{position:fixed;inset:0 auto 0 0;z-index:90;height:auto;width:min(300px,84vw);padding:14px 12px calc(14px + env(safe-area-inset-bottom,0px));box-shadow:0 0 50px rgba(17,24,38,.25);visibility:hidden;transform:translateX(-102%);transition:transform .18s ease,visibility .18s}\n .side-nav.is-open{visibility:visible;transform:none}\n .side-nav .side-main,.side-rail{display:none}\n .side-projects{margin:0;padding:0;border:0}\n .side-nav.is-open~.side-backdrop{display:block;position:fixed;inset:0;z-index:89;border:0;background:rgba(17,24,38,.45)}\n}\n@media(max-width:429px){.brand{display:none}}\n\n/* Search and sorting are view-only and never update memo timestamps. */\n.origin-memo-utility{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin:2px 0 12px}\n.origin-memo-utility>input{flex:1 1 240px;min-width:0;max-width:380px;min-height:42px;border:1px solid var(--line);border-radius:10px;background:var(--paper);color:var(--ink);padding:9px 13px;font-size:13px}\n.origin-memo-utility>label{display:inline-flex;align-items:center;gap:8px;color:var(--muted);font-size:12px;font-weight:700;white-space:nowrap}\n.origin-memo-utility select{height:42px;min-width:145px;border:1px solid var(--line);border-radius:9px;background:var(--paper);color:var(--ink);padding:0 10px;font-size:12px}\n.origin-memo-result{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:-4px 0 13px;color:var(--muted);font-size:12px}\n.origin-memo-result button{border:0;background:transparent;color:var(--accent-dark);font-size:12px;font-weight:760;text-decoration:underline;padding:8px}\n@media(max-width:770px){.memo-toolbar .tab-pills{overflow-x:auto;min-width:0}}\n"+"\n.origin-detail-pager{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:7px 0 15px;margin:-5px 0 18px;border-bottom:1px solid var(--line)}\n.origin-detail-position{display:inline-flex;align-items:center;font-size:12px;font-weight:780;color:var(--muted);font-variant-numeric:tabular-nums}\n.origin-detail-controls{display:flex;align-items:center;gap:8px}\n.origin-detail-controls button{display:inline-flex;align-items:center;justify-content:center;gap:7px;min-width:86px;min-height:44px;border:1px solid var(--line);border-radius:9px;background:var(--paper);color:var(--ink);font-size:12px;font-weight:750}\n.origin-detail-controls button:not([disabled]):hover{background:var(--accent-bg);border-color:var(--accent)}\n.origin-detail-controls button[disabled]{opacity:.55;border-style:dashed;cursor:not-allowed}\n@media(max-width:770px){.sheet-body{overscroll-behavior:contain;-webkit-overflow-scrolling:touch}.origin-detail-pager{position:sticky;top:-1px;z-index:2;background:var(--paper);padding:10px 0 12px;margin:0 0 13px}}@media(max-width:420px){.origin-detail-pager{gap:6px}.origin-detail-controls{gap:5px}.origin-detail-controls button{min-width:66px;padding:6px 8px}}\n"+"\n/* ToDo is an undated personal checklist; do not imply a deadline. */\n.origin-todo-summary{display:flex;align-items:center;gap:17px;flex-wrap:wrap;border:1px solid var(--line);background:var(--paper);padding:12px 17px;border-radius:13px;margin-bottom:13px}\n.origin-todo-metrics{display:flex;align-items:center;gap:20px;flex-wrap:wrap;color:var(--muted);font-size:13px}\n.origin-todo-metrics strong{font-size:17px;color:var(--ink);font-variant-numeric:tabular-nums}\n.origin-todo-summary .progress-track{flex:1 1 130px;min-width:80px;max-width:290px;margin:0;height:7px}\n.origin-todo-main .surface-section{padding:17px 21px}\n.origin-todo-add{display:flex;align-items:stretch;gap:9px;margin:8px 0 8px!important;padding:0!important;border:0!important}\n.origin-todo-add input{min-width:0;min-height:44px;flex:1;border-radius:10px;font-size:15px}\n.origin-todo-add button{min-width:44px;min-height:44px;flex:0 0 44px;display:grid;place-items:center;padding:0;line-height:0}\n.small-add button[type=submit]{display:grid;place-items:center;padding:0;line-height:0}\n.small-add button[type=submit] svg{display:block;margin:0;flex:none}\n.origin-todo-main .todo-entry{padding:8px 0;min-height:56px;gap:10px}\n.origin-todo-main .todo-entry .todo-text{font-size:15px;line-height:1.5;font-weight:690;padding:5px 0;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;overflow-wrap:anywhere}\n.origin-todo-main .todo-entry .todo-edit{flex:0 0 44px;width:44px;height:44px;min-width:44px;min-height:44px}\n.origin-todo-archive{margin-top:11px;padding-top:10px;border-top:1px solid var(--line)}\n.origin-todo-archive-toggle{width:100%;border:1px solid var(--line);border-radius:10px;background:var(--bg);color:var(--ink);min-height:44px;padding:9px 12px;display:flex;justify-content:space-between;align-items:center;gap:12px;font-size:13px;font-weight:740}\n.origin-todo-archive-toggle>span{display:inline-flex;align-items:center;gap:8px}\n.origin-todo-archive-toggle>span:last-child{color:var(--muted);font-weight:600}\n.origin-todo-archive-toggle:hover{border-color:var(--accent)}\n#originCompletedTodos{padding-top:7px}\n#originCompletedTodos[hidden]{display:none}\n.origin-todo-completed-date{display:block;margin-top:4px;font-size:11px;line-height:1.5;color:var(--muted);font-variant-numeric:tabular-nums}\n@media(max-width:770px){.origin-todo-main .surface-section{padding:13px 14px}.origin-todo-summary{padding:12px 14px;gap:11px}.origin-todo-metrics{gap:13px}.origin-todo-summary .progress-track{max-width:none}.origin-todo-add input{font-size:16px}}\n"+"\n/* Compact, consistent task list: useful metadata stays visible on mobile. */\n.origin-task-tools{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:0 0 9px}\n.origin-task-tools>input{min-height:40px;min-width:190px;flex:1 1 220px;max-width:400px;border:1px solid var(--line);border-radius:10px;background:var(--paper);color:var(--ink);padding:9px 12px;font-size:13px}\n\n\n.origin-density-button{min-height:40px;border:1px solid var(--line);border-radius:9px;background:var(--paper);color:var(--ink-soft);font-size:12px;font-weight:720;padding:8px 12px}\n.origin-density-button:hover{border-color:var(--accent);color:var(--accent-dark)}\n.origin-task-summary{display:flex;align-items:center;justify-content:space-between;gap:12px;color:var(--muted);font-size:12px;padding:0 2px 9px}\n.origin-task-summary button{border:0;background:transparent;color:var(--accent-dark);text-decoration:underline;font-size:12px;font-weight:740;padding:7px}\n.origin-task-tip{margin:10px 0 0}\n.origin-task-main{min-width:0}\n.origin-task-insight{display:grid;gap:7px;margin-top:12px;max-width:720px;padding:11px 13px;border:1px solid var(--line-soft);border-radius:10px;background:var(--bg)}\n.origin-task-insight-description{font-size:13px;line-height:1.7;color:var(--ink-soft);white-space:pre-wrap;overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;margin:0}\n.origin-task-insight-meta{display:flex;gap:6px;flex-wrap:wrap;align-items:center}\n.origin-task-insight-meta span{display:inline-flex;min-height:24px;align-items:center;padding:3px 8px;border-radius:7px;background:var(--paper);border:1px solid var(--line);font-size:11px;color:var(--ink-soft);overflow-wrap:anywhere}\n.origin-task-collection.origin-tasks-compact .origin-task-insight{display:none}\n\n.origin-task-collection.origin-tasks-compact .item-row{min-height:53px;padding:9px 16px;gap:11px}\n.origin-task-collection.origin-tasks-compact .group-title{padding:9px 16px}\n.origin-task-collection.origin-tasks-compact .row-under{margin-top:3px;display:flex;align-items:center;gap:7px;flex-wrap:wrap}\n.origin-task-collection .item-assignee,.origin-task-collection .item-date{min-width:0}\n.origin-task-collection .row-last button{min-height:36px;min-width:48px}\n@media(max-width:770px){\n .origin-task-tools>input{flex-basis:100%;min-width:0;max-width:none;min-height:44px;font-size:16px}\n .origin-task-tools{gap:8px}.origin-task-tools select,.origin-density-button{min-height:44px}\n .origin-task-collection.origin-tasks-compact .item-row{padding:10px 12px;gap:9px;min-height:52px}\n .origin-task-collection.origin-tasks-compact .item-name{font-size:13px}\n}\n"+"\n/* Calendar modes share a single filtered event set. */\n.origin-schedule-view{display:inline-flex;gap:3px;padding:3px;border:1px solid var(--line);border-radius:10px;background:var(--paper)}\n.origin-schedule-view button{min-height:44px;padding:7px 11px;border:0;border-radius:8px;font-size:13px;font-weight:760;color:var(--muted);background:transparent}\n.origin-schedule-view button.active{background:var(--accent-bg);color:var(--accent-dark)}\n\n\n\n\n\n.origin-agenda-day-label{border:0;background:transparent;text-align:left;color:var(--ink);font-size:13px;font-weight:760;padding:5px 0}\n.origin-agenda-day-label span{font-size:11px;color:var(--muted)}\n.origin-day-focus{padding:18px 20px}\n.origin-day-heading{display:flex;align-items:center;justify-content:space-between;gap:14px;margin-bottom:16px;border-bottom:1px solid var(--line);padding-bottom:13px}\n.origin-day-heading small{font-size:11px;font-weight:800;color:var(--muted)}\n.origin-day-heading h2{margin:5px 0 0;font-size:19px;color:var(--ink)}\n.origin-day-heading h2 span{font-size:12px;font-weight:650;color:var(--muted);margin-left:8px}\n.origin-day-controls{display:flex;align-items:center;gap:7px}\n.origin-day-controls button{display:grid;place-items:center;width:44px;height:44px;border:1px solid var(--line);border-radius:9px;background:var(--paper);color:var(--ink)}\n\n\n\n\n\n\n\n.origin-day-add{margin-top:13px}\n.origin-schedule-toolbar{align-items:center}\n.origin-todo-archive-toggle svg{transition:transform .15s}\n.origin-todo-archive-toggle[aria-expanded=\"true\"]>span:last-child svg{transform:rotate(180deg)}\n@media(max-width:770px){.origin-schedule-view{flex:1 1 100%;justify-content:space-between}.origin-schedule-view button{flex:1;min-height:44px}.origin-calendar-controls input,.origin-calendar-search,.calendar-tools button{min-height:44px}.origin-calendar-search{font-size:16px}.mobile-agenda .agenda-day-head button{min-height:44px}.origin-day-focus{padding:13px 12px}.origin-day-heading h2{font-size:18px}}\n"+".origin-todo-main .todo-text{word-break:break-word}.origin-todo-main .todo-check{width:28px;height:28px;flex:0 0 28px}.origin-todo-archive-toggle[aria-expanded=\"false\"]{margin-bottom:0}"+"/* Origin list polish: readable type, compact rows, theme-aware surfaces. */\n.origin-task-collection .group-title{padding:0 10px}\n.origin-task-collection.origin-tasks-compact .group-title{padding:0 8px}\n.origin-task-group-toggle{display:flex;align-items:center;gap:9px;width:100%;min-height:44px;padding:8px 10px;border:0;background:transparent;color:var(--ink);text-align:left;font-size:13px;font-weight:760}\n.origin-task-group-toggle:hover{color:var(--accent-dark)}\n.origin-task-group-toggle:focus-visible{outline:2px solid var(--accent);outline-offset:-2px;border-radius:8px}\n.origin-task-group-toggle .origin-group-count{margin-left:auto;font-size:12px;color:var(--ink-soft);white-space:nowrap}\n.origin-task-group-toggle svg{transition:transform .15s}\n.origin-task-group-toggle[aria-expanded=\"false\"] svg{transform:rotate(-90deg)}\n.origin-task-group-rows[hidden]{display:none!important}\n.origin-task-collection .item-name{font-size:14px;line-height:1.45;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;overflow-wrap:anywhere;text-align:left}\n.origin-task-collection .row-under{min-width:0;font-size:11.5px;line-height:1.45;overflow-wrap:anywhere}\n.origin-task-collection .origin-task-meta{min-width:0;overflow-wrap:anywhere}\n.origin-task-collection .item-row:focus-within{background:var(--hover)}\n.origin-task-collection.origin-tasks-compact .item-row{min-height:56px;padding:9px 15px;gap:12px}\n.origin-task-collection.origin-tasks-compact .item-name{font-size:14px;line-height:1.45}\n.origin-task-collection.origin-tasks-compact .row-under{margin-top:4px;display:flex;align-items:center;gap:7px;flex-wrap:wrap}\n.origin-task-collection .row-last button{min-height:40px;min-width:48px}\n.origin-filter-current{color:var(--ink-soft);margin-left:7px}\n.origin-memo-result{flex-wrap:wrap;row-gap:7px}\n.origin-memo-result-actions{display:flex;align-items:center;flex-wrap:wrap;gap:7px;margin-left:auto}\n.origin-memo-layout{display:inline-flex;gap:3px;flex:0 0 auto;padding:3px;border:1px solid var(--line);background:var(--paper);border-radius:10px}\n.origin-memo-layout button{min-height:44px;padding:8px 12px;border:0;border-radius:8px;background:transparent;color:var(--ink-soft);font-size:12px;font-weight:750}\n.origin-memo-layout button[aria-pressed=\"true\"]{background:var(--accent-bg);color:var(--accent-dark)}\n.origin-memo-shell:focus-within{outline:2px solid var(--accent);outline-offset:2px}\n.origin-memo-shell .memo-card{min-height:148px;padding:16px 17px 12px}\n.origin-memo-shell .memo-icon{width:34px;height:34px;margin-bottom:11px}\n.origin-memo-shell .memo-card h3{font-size:15px;line-height:1.45;margin-bottom:7px;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;overflow-wrap:anywhere}\n.origin-memo-shell .memo-card p{font-size:13px;line-height:1.55}\n.origin-memo-shell .memo-bottom{font-size:11.5px;padding-top:10px}\n.origin-memo-colors{flex-wrap:nowrap;gap:6px;padding:7px 12px 10px;overflow-x:auto;overscroll-behavior-x:contain;scrollbar-width:thin}\n.origin-memo-colors>span{flex:none;font-size:11px}\n.origin-memo-colors .origin-color-dot{flex:0 0 44px;width:44px;height:44px}\n.origin-memo-colors .origin-color-dot:focus-visible{outline:2px solid var(--accent);outline-offset:2px}\n.origin-memo-list{grid-template-columns:minmax(0,1fr);gap:8px}\n.origin-memo-list .origin-memo-shell{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center}\n.origin-memo-list .memo-card{display:grid;grid-template-columns:32px minmax(0,1fr);grid-template-rows:auto auto auto;column-gap:10px;row-gap:2px;min-height:0;padding:11px 15px;align-content:center}\n.origin-memo-list .memo-icon{grid-column:1;grid-row:1/4;align-self:start;width:32px;height:32px;margin:0}\n.origin-memo-list .memo-icon svg{width:16px;height:16px}\n.origin-memo-list .memo-card h3{grid-column:2;min-width:0;margin:0;font-size:15px;line-height:1.45}\n.origin-memo-list .memo-card p{grid-column:2;min-width:0;max-width:100%;margin:0;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:12.5px}\n.origin-memo-list .memo-bottom{grid-column:2;min-width:0;margin:0;padding:0;line-height:1.45}\n.origin-memo-list .origin-memo-colors{width:auto;min-width:0;max-width:340px;justify-content:flex-end;flex-wrap:nowrap;gap:6px;padding:7px 11px;overflow-x:auto;overscroll-behavior-x:contain;scrollbar-width:thin}\n.origin-memo-list .origin-memo-colors>span{display:none}\n.origin-memo-list .origin-color-dot{flex:0 0 44px;width:44px;height:44px}\n@media(max-width:950px){\n .origin-memo-list .origin-memo-shell{grid-template-columns:minmax(0,1fr)}\n .origin-memo-list .origin-memo-colors{width:100%;max-width:100%;justify-content:flex-start;gap:6px;padding:7px 11px}\n}\n@media(max-width:770px){\n .origin-task-collection .item-name{font-size:14px;line-height:1.5}\n .origin-task-collection.origin-tasks-compact .item-row{min-height:58px;padding:10px 12px;gap:9px}\n .origin-memo-shell .memo-card{min-height:142px;padding:14px 15px 10px}\n .origin-memo-shell .memo-card h3{font-size:15px}\n .origin-memo-shell .memo-card p{font-size:13px}\n .origin-memo-list .memo-card{min-height:0;padding:11px 12px}\n .origin-memo-layout button{min-height:44px}\n}\n@media(max-width:420px){\n .origin-filter-current{display:block;margin-left:0;margin-top:4px}\n .origin-memo-colors>span{display:none}\n .origin-memo-shell .memo-card{min-height:130px}\n .origin-memo-list .memo-card{min-height:0}\n}"+"@media(max-width:390px){\n .origin-task-summary{align-items:flex-start;gap:7px}\n .origin-memo-result{gap:8px}\n .origin-task-summary>span,.origin-memo-result>span{min-width:0;overflow-wrap:anywhere}\n .origin-memo-result[data-filtered=\"true\"] .origin-memo-result-actions{margin-left:0;width:100%;justify-content:space-between}\n .memo-toolbar .tab-pills{flex:1 1 auto;max-width:100%}\n .origin-schedule-toolbar .calendar-tools{width:100%;justify-content:space-between;gap:6px}\n .origin-schedule-toolbar .calendar-tools .period{min-width:0;flex:1 1 auto;font-size:13px}\n .origin-calendar-controls select,.origin-calendar-controls input[type=\"date\"]{max-width:100%;min-width:0}\n .origin-agenda-entry{grid-template-columns:78px minmax(0,1fr);gap:7px}\n \n}"+'</style>'+"<div class=\"app\" id=\"app\">\n  <header class=\"header\">\n    <div class=\"header-inner\">\n      \n      <div class=\"brand\" aria-label=\"Matoria\">\n        <div class=\"brand-emblem\" aria-hidden=\"true\"><svg viewBox=\"0 0 128 128\" fill=\"none\" width=\"34\" height=\"34\"><rect width=\"128\" height=\"128\" rx=\"29\" fill=\"#2a3bb7\"/><path d=\"M32 96V52a16 16 0 0 1 32 0V84M64 52a16 16 0 0 1 32 0V65\" stroke=\"#fff\" stroke-width=\"15\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><circle cx=\"96\" cy=\"92\" r=\"9.5\" fill=\"#ffc53d\"/></svg></div>\n        <div class=\"brand-name\">Matoria</div><div class=\"brand-small\"></div>\n      </div>\n      <div class=\"header-place\" id=\"originPlace\" hidden></div>\n      <div class=\"header-tools\">\n        <div class=\"searchbox\" id=\"searchbox\"><span data-icon=\"search\" aria-hidden=\"true\"></span><input id=\"originSearchInput\" type=\"search\" aria-label=\"タスク・ToDo・予定・メモを横断検索\" aria-controls=\"searchResults\" placeholder=\"検索\" autocomplete=\"off\"/><span class=\"kbd\">Ctrl K</span><div class=\"search-results\" id=\"searchResults\" role=\"region\" aria-label=\"横断検索の結果\" hidden></div></div>\n        <button type=\"button\" id=\"originInboxButton\" class=\"icon-button origin-inbox-shortcut\" data-action=\"inbox-shortcut\" title=\"受信箱を開く\" aria-label=\"受信箱を開く\" aria-haspopup=\"dialog\"><span data-icon=\"mail\"></span><span id=\"originInboxBadge\" class=\"origin-inbox-badge\" hidden></span></button>\n        <button type=\"button\" id=\"createBtn\" aria-expanded=\"false\" aria-controls=\"createMenu\" data-action=\"create-menu\" class=\"primary-button\"><span data-icon=\"plus\"></span><span>新規作成</span></button>\n        <div class=\"origin-header-settings\">\n          <button type=\"button\" id=\"originSettingsToggle\" data-action=\"settings-toggle\" class=\"origin-settings-toggle\" aria-haspopup=\"true\" aria-controls=\"originSettingsPanel\" aria-expanded=\"false\" title=\"表示と利用者の設定\"><span data-icon=\"settings\"></span><span>設定</span></button>\n          <section id=\"originSettingsPanel\" class=\"origin-settings-panel\" role=\"region\" aria-labelledby=\"originSettingsTitle\" hidden>\n            <div class=\"origin-settings-heading\">\n              <strong id=\"originSettingsTitle\">表示・利用者設定</strong>\n              <button type=\"button\" class=\"origin-settings-close\" data-action=\"settings-close\" aria-label=\"設定を閉じる\"><span data-icon=\"close\"></span></button>\n            </div>\n            <div class=\"origin-settings-fields\">\n              <div class=\"origin-settings-field\">\n                <span class=\"origin-settings-label\">ライト／ダーク</span>\n                <button type=\"button\" id=\"themeBtn\" data-action=\"theme\" class=\"origin-settings-mode-button\" title=\"ライト／ダーク切替\" aria-label=\"ライト／ダーク切替\"><span data-icon=\"moon\"></span></button>\n              </div>\n              <label class=\"origin-settings-field\">\n                <span class=\"origin-settings-label\">画面のカラー</span>\n                <select id=\"originColorSelect\" aria-label=\"画面の色を変更\"><option value=\"default\">オリジナル</option><option value=\"sky\">スカイブルー</option><option value=\"lavender\">ラベンダー</option><option value=\"mint\">ミントグリーン</option><option value=\"rose\">ローズピンク</option><option value=\"peach\">ピーチ</option><option value=\"amber\">アンバー</option><option value=\"slate\">スレート</option><option value=\"pure-blue\">ピュアブルー</option><option value=\"pure-red\">ピュアレッド</option><option value=\"pure-green\">ピュアグリーン</option><option value=\"pure-yellow\">ピュアイエロー</option><option value=\"pure-orange\">ピュアオレンジ</option><option value=\"pure-purple\">ピュアパープル</option><option value=\"pure-cyan\">ピュアシアン</option><option value=\"pure-pink\">ピュアピンク</option><option value=\"pastel-blue\">パステルブルー</option><option value=\"pastel-lilac\">パステルライラック</option><option value=\"pastel-mint\">パステルミント</option><option value=\"pastel-rose\">パステルローズ</option><option value=\"pastel-peach\">パステルピーチ</option><option value=\"pastel-lemon\">パステルレモン</option><option value=\"night-navy\">ミッドナイト</option><option value=\"night-charcoal\">チャコール</option><option value=\"night-forest\">ディープフォレスト</option><option value=\"night-plum\">ナイトプラム</option><option value=\"night-mocha\">モカブラウン</option></select>\n              </label>\n              <label class=\"origin-settings-field\">\n                <span class=\"origin-settings-label\">文字の大きさ</span>\n                <select id=\"originTextSize\"><option value=\"standard\">標準</option><option value=\"large\">大きめ</option><option value=\"xlarge\">特大</option></select>\n              </label>\n              <label class=\"origin-settings-field\">\n                <span class=\"origin-settings-label\">重なる部分</span>\n                <select id=\"originGlass\"><option value=\"glass\">透ける</option><option value=\"solid\">透けない</option></select>\n              </label>\n              <div class=\"origin-settings-field\">\n                <span class=\"origin-settings-label\">アカウント</span>\n                <button type=\"button\" id=\"originAccount\" data-action=\"account\" class=\"origin-settings-mode-button\"></button>\n              </div>\n            </div>\n            <div class=\"origin-settings-notification\">\n              <span class=\"origin-settings-label\">お知らせ</span>\n              <p id=\"originNotificationStatus\" class=\"origin-settings-note\" role=\"status\"></p>\n              <button type=\"button\" id=\"originNotificationButton\" data-action=\"notification\" class=\"origin-settings-mode-button\"></button>\n              <button type=\"button\" id=\"originNoticeSettingsButton\" data-action=\"notice-settings\" class=\"origin-settings-mode-button\">受け取るお知らせを選ぶ</button>\n            </div>\n            <div class=\"origin-settings-notification\">\n              <span class=\"origin-settings-label\">アプリとして使う</span>\n              <p id=\"originAppStatus\" class=\"origin-settings-note\"></p>\n              <button type=\"button\" id=\"originAppButton\" data-action=\"app-install\" class=\"origin-settings-mode-button\">アプリとして追加</button>\n            </div>\n            <div class=\"origin-settings-notification\">\n              <span class=\"origin-settings-label\">使い方</span>\n              <button type=\"button\" id=\"originGuideButton\" data-action=\"guide\" class=\"origin-settings-mode-button\">使い方とキー操作を見る</button>\n            </div>\n            <div class=\"origin-settings-notification\">\n              <span class=\"origin-settings-label\">困ったとき</span>\n              <button type=\"button\" id=\"originTroubleButton\" data-action=\"trouble\" class=\"origin-settings-mode-button\">不具合の記録を見る</button>\n            </div>\n            <p class=\"origin-settings-note\">ライト／ダークとカラーの選択は、この端末の利用者・ボードごとに、文字の大きさと重なる部分はこの端末に保存されます。</p>\n          </section>\n        </div>\n      </div>\n    </div>\n  </header>\n  <div class=\"app-body\">\n    <aside class=\"side-nav\" id=\"sideNav\" aria-label=\"メニュー\"><nav class=\"side-main\" aria-label=\"メインナビゲーション\" id=\"desktopNav\"></nav><nav class=\"side-projects\" aria-label=\"プロジェクト\" id=\"sideProjects\"></nav></aside>\n    <button type=\"button\" class=\"side-backdrop\" data-action=\"side-close\" tabindex=\"-1\" aria-label=\"メニューを閉じる\"></button>\n    <main class=\"workspace\" id=\"workspace\" aria-live=\"polite\"></main>\n  </div>\n  <nav class=\"mobile-nav\" id=\"mobileNav\" aria-label=\"モバイルナビゲーション\"></nav>\n  <div class=\"popover create-popover\" id=\"createMenu\" role=\"group\" aria-label=\"新規作成の種類\" hidden></div>\n  <div class=\"overlay\" id=\"overlay\" hidden><section class=\"sheet\" role=\"dialog\" aria-modal=\"true\" aria-labelledby=\"panelHeading\" id=\"sheet\" tabindex=\"-1\"></section></div>\n\n<dialog id=\"originInboxDialog\" class=\"origin-inbox-dialog\" aria-labelledby=\"originInboxTitle\" aria-describedby=\"originInboxDescription\">\n  <header class=\"origin-inbox-head\"><div><h2 id=\"originInboxTitle\">受信箱</h2><p id=\"originInboxDescription\">大切な連絡と、日々の更新を分けて確認できます。</p></div><button type=\"button\" data-action=\"origin-inbox-close\" class=\"origin-inbox-close\" aria-label=\"受信箱を閉じる\" autofocus><span data-icon=\"close\"></span></button></header>\n  <section class=\"origin-inbox-filterbar\" aria-label=\"受信内容の絞り込み\">\n    <div class=\"origin-inbox-main-tabs\" role=\"tablist\" aria-label=\"重要度別の受信内容\"><button type=\"button\" role=\"tab\" data-action=\"origin-inbox-section\" data-value=\"important\" aria-selected=\"true\" aria-controls=\"originInboxList\">重要 <small id=\"originInboxImportantCount\"></small></button><button type=\"button\" role=\"tab\" data-action=\"origin-inbox-section\" data-value=\"activity\" aria-selected=\"false\" aria-controls=\"originInboxList\">アクティビティ <small id=\"originInboxActivityCount\"></small></button></div>\n    <div class=\"origin-inbox-filters\"><label class=\"origin-inbox-search\"><span data-icon=\"search\"></span><input id=\"originInboxSearch\" type=\"search\" placeholder=\"受信内容を検索\" aria-label=\"受信内容を検索\" autocomplete=\"off\"></label><label id=\"originInboxReadLabel\" class=\"origin-inbox-read-filter\">表示 <select id=\"originInboxReadFilter\"><option value=\"all\">すべて</option><option value=\"unread\">未読のみ</option><option value=\"read\">既読のみ</option></select></label></div>\n    <nav id=\"originInboxGenres\" class=\"origin-inbox-genres\" aria-label=\"受信内容のジャンル\"></nav><div class=\"origin-inbox-summary-row\"><p id=\"originInboxSummary\" class=\"origin-inbox-summary\" aria-live=\"polite\"></p><button type=\"button\" id=\"originInboxUnreadQuick\" class=\"origin-inbox-unread-quick\" data-action=\"origin-inbox-unread-quick\" hidden>未読のみ表示</button></div>\n  </section>\n  <div id=\"originInboxList\" class=\"origin-inbox-list\" role=\"region\" aria-label=\"受信内容の一覧\" tabindex=\"-1\"></div>\n  <footer class=\"origin-inbox-footer\"><p id=\"originInboxFootNote\">既読状態は自分だけに保存されます。</p><button type=\"button\" data-action=\"origin-inbox-read-all\" class=\"origin-inbox-all-read\">通知をすべて既読にする</button></footer>\n</dialog>\n  <div class=\"toast\" id=\"originToast\" role=\"status\" aria-live=\"polite\" hidden></div>\n</div>";
    mount.querySelector('style').appendChild(document.createTextNode("@media(max-width:770px){\n.sheet-body{scroll-padding-block:16px 26px;overscroll-behavior:contain}\n.sheet-foot{flex-shrink:0}\n}\n.origin-draft-state{font-size:11px;line-height:1.4;margin:0 0 7px;color:var(--muted)}\n.origin-draft-state[data-unsaved=\"true\"],.origin-draft-state[data-saving=\"true\"]{color:var(--accent-dark);font-weight:750}\n.origin-editor-error{margin:0 0 14px;padding:10px 12px;border-radius:9px;background:var(--red-bg);color:var(--red);font-size:12px;line-height:1.6}\n.origin-editor-error[hidden]{display:none}\n#editForm[aria-busy=\"true\"]{opacity:.78}\n"));
    mount.querySelector('style').appendChild(document.createTextNode(".status-summary>.origin-summary-filter{display:inline-flex;align-items:center;justify-content:flex-start;gap:6px;border:1px solid transparent;border-radius:10px;background:transparent;padding:6px 9px;min-height:40px;margin:-4px 0;color:var(--muted);font-size:12px;cursor:pointer;text-align:left}.status-summary>.origin-summary-filter:hover{color:var(--ink);background:var(--accent-bg);border-color:var(--line)}.status-summary>.origin-summary-filter:focus-visible{outline:2px solid var(--accent);outline-offset:2px}.status-summary>.origin-summary-filter strong{font-size:14px;color:var(--ink)}.status-summary>.origin-summary-filter .bullet{flex:none}@media(max-width:420px){.status-summary{gap:6px}.status-summary>.origin-summary-filter{min-height:44px;padding:6px 9px}}.origin-schedule-empty{padding:14px}\n/* Origin search-first controls are owned by this view only. */\n.origin-jump-result{display:inline-flex;align-items:center;justify-content:center;gap:5px;flex:none;min-height:44px;min-width:44px;padding:7px 12px;border:1px solid var(--line);background:var(--paper);border-radius:10px;color:var(--ink-soft);font-size:12px;font-weight:760;white-space:nowrap;cursor:pointer}\n.origin-jump-result:hover:not(:disabled){background:var(--accent-bg);border-color:var(--accent);color:var(--accent-dark)}\n.origin-jump-result:disabled{opacity:.6;border-style:dashed;cursor:not-allowed}\n.origin-jump-result:focus-visible,.origin-todo-search-toggle:focus-visible{outline:2px solid var(--accent);outline-offset:2px}\n.origin-todo-section-actions{display:flex;align-items:center;gap:6px;flex-wrap:wrap;justify-content:flex-end}\n.origin-todo-search-toggle{display:inline-flex;gap:5px;align-items:center;justify-content:center;color:var(--ink-soft);background:transparent;border:1px solid var(--line);padding:6px 10px;border-radius:9px;min-height:44px;white-space:nowrap;font-size:12px;font-weight:740}\n.origin-todo-search-toggle[aria-expanded=\"true\"]{background:var(--accent-bg);color:var(--accent-dark);border-color:var(--accent)}\n.origin-todo-search-row{display:flex;align-items:center;gap:8px;margin:0 0 10px;min-width:0}\n.origin-todo-search-row input{min-height:44px;min-width:0;flex:1 1 auto;width:100%;padding:8px 12px;color:var(--ink);background:var(--paper);border:1px solid var(--line);border-radius:10px;font-size:14px}\n.origin-todo-search-result{font-size:12px;color:var(--muted);margin:0 0 9px}\n.origin-todo-search-history-wrap{display:flex;justify-content:flex-start;flex-wrap:wrap;gap:8px;margin:-2px 0 9px}\n.origin-todo-search-history-wrap[hidden]{display:none}\n.origin-todo-search-history{display:inline-flex;align-items:center;gap:7px;min-height:44px;padding:7px 12px;color:var(--ink-soft);background:var(--paper);border:1px solid var(--line);border-radius:10px;font-weight:740;font-size:12px;white-space:nowrap}\n.origin-todo-search-history[aria-pressed=\"true\"]{background:var(--accent-bg);border-color:var(--accent);color:var(--accent-dark)}\n.origin-todo-search-history:hover{border-color:var(--accent)}\n@media(max-width:770px){\n.origin-task-tools>input{flex:1 1 155px;min-width:0;max-width:none}\n.origin-calendar-search{flex:1 1 145px;min-width:0;max-width:none}\n.origin-todo-main .section-head{align-items:flex-start;gap:8px}\n.origin-todo-main .section-head h2{min-width:0}\n.origin-todo-section-actions{flex:0 1 auto}\n}\n@media(max-width:390px){\n.origin-jump-result{padding:7px 9px}\n.origin-jump-result span{display:none}\n\n.origin-todo-main .section-head{flex-wrap:nowrap;align-items:center}\n.origin-todo-main .section-head h2{flex-shrink:0}\n.origin-todo-section-actions{width:auto;flex-wrap:nowrap;justify-content:flex-end;margin-left:auto}\n.origin-todo-search-toggle{width:44px;min-width:44px;font-size:0;padding:0}\n.origin-todo-search-toggle svg{width:18px;height:18px}\n.origin-todo-section-actions .text-button{min-width:0;white-space:nowrap;padding-inline:2px;font-size:11px}\n}\n\n/* Origin: secondary controls collapse only on mobile. Search, tabs and new record remain accessible. */\n.origin-mobile-advanced-switch{display:none}\n@media(max-width:770px){\n .origin-mobile-advanced-switch{display:flex;align-items:center;justify-content:flex-end;margin:0 0 7px}\n .origin-mobile-advanced-switch button{display:inline-flex;align-items:center;gap:6px;min-height:44px;padding:7px 12px;\n    border:1px solid var(--line);border-radius:10px;background:var(--paper);color:var(--ink-soft);font-size:12px;font-weight:750}\n .origin-mobile-advanced-switch button[aria-expanded=\"true\"]{background:var(--accent-bg);border-color:var(--accent);color:var(--accent-dark)}\n .origin-mobile-advanced-switch button:focus-visible{outline:3px solid var(--accent);outline-offset:2px}\n .origin-mobile-advanced-switch .origin-advanced-count{font-size:11px;border-radius:7px;padding:3px 6px;\n   background:var(--accent-bg);color:var(--accent-dark);font-variant-numeric:tabular-nums}\n .origin-task-command .origin-mobile-advanced-switch{margin:0 0 0 auto;flex:none}\n .origin-task-command .origin-mobile-advanced-switch button{justify-content:center;gap:4px;min-width:44px;padding:7px;white-space:nowrap}\n .origin-task-command .origin-advanced-count{min-width:1.35em;text-align:center;padding:2px 3px}\n .origin-task-command .origin-advanced-count-label{position:absolute;inline-size:1px;block-size:1px;overflow:clip;clip-path:inset(50%);white-space:nowrap}\n .origin-task-tools[data-mobile-advanced=\"false\"]>.origin-density-button,\n .status-rail[data-mobile-advanced=\"false\"],\n .origin-task-toolbar[data-mobile-advanced=\"false\"]>.origin-advanced-only,\n .origin-memo-utility[data-mobile-advanced=\"false\"]>label,\n .origin-memo-filters[data-mobile-advanced=\"false\"]{display:none}\n .origin-task-tools{margin-bottom:0}\n .origin-task-toolbar{margin-bottom:8px}\n .origin-memo-utility{gap:8px;margin-bottom:8px}\n .origin-memo-utility>input{flex:1 1 0%;max-width:none;padding-inline:8px;font-size:16px}\n .origin-memo-utility>label{flex:0 0 100%;justify-content:space-between}\n .origin-memo-utility select{min-width:0;max-width:100%;flex:0 1 180px}\n .origin-memo-utility>.origin-mobile-advanced-switch{flex:none;margin:0}\n .origin-memo-utility>.origin-mobile-advanced-switch button{gap:4px;padding-inline:8px;white-space:nowrap}\n .origin-memo-utility .origin-advanced-count-label{position:absolute;width:1px;height:1px;clip-path:inset(50%);overflow:hidden}\n}\n"));
    mount.querySelector('style').appendChild(document.createTextNode("/* Origin: only mount initial task rows in each group; touch-sized deliberate paging. */\n.origin-task-more{display:flex;align-items:center;flex-wrap:wrap;justify-content:center;gap:8px;padding:13px 15px;border-top:1px solid var(--line-soft);background:var(--paper)}\n.origin-task-more>span{color:var(--muted);font-size:12px;flex:1 1 125px}\n.origin-task-more button{min-height:44px;display:inline-flex;align-items:center;justify-content:center;gap:5px;padding:8px 12px;border-radius:10px;background:var(--paper);color:var(--accent-dark);font-weight:760;font-size:12px;border:1px solid var(--line)}\n.origin-task-more button:hover{background:var(--accent-bg);border-color:var(--accent)}\n.origin-task-more button:focus-visible{outline:3px solid var(--accent);outline-offset:2px}\n\n@media(max-width:420px){.origin-task-more{gap:6px;padding:10px 11px}.origin-task-more>span{flex-basis:100%;text-align:center}.origin-task-more button{flex:1 1 118px}}\n/* Origin memo library: progressive rendering without shrinking color controls. */\n.origin-memo-more{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin:13px 0 0;padding:12px 14px;border:1px solid var(--line);border-radius:12px;background:var(--paper)}\n.origin-memo-more>span{color:var(--muted);font-size:12px;font-variant-numeric:tabular-nums}\n.origin-memo-more-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}\n.origin-memo-more-actions button{min-height:44px;display:inline-flex;align-items:center;justify-content:center;gap:5px;padding:8px 12px;border:1px solid var(--line);border-radius:10px;background:var(--paper);color:var(--accent-dark);font-size:12px;font-weight:760;cursor:pointer}\n.origin-memo-more-actions button:hover{border-color:var(--accent);background:var(--accent-bg)}\n.origin-memo-more-actions button:focus-visible{outline:3px solid var(--accent);outline-offset:2px}\n@media(max-width:420px){.origin-memo-more{padding:10px 12px;gap:8px}.origin-memo-more>span{width:100%;text-align:center}.origin-memo-more-actions{width:100%}.origin-memo-more-actions button{flex:1 1 100px}}\n\n/* Memo card hierarchy: title and excerpt first, category/date secondary, pin explicit. */\n.origin-memo-shell .memo-card:focus-visible{outline:3px solid var(--accent);outline-offset:-2px}\n.origin-memo-metadata{display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap;min-width:0}\n.origin-memo-category{display:inline-flex;align-items:center;min-height:20px;max-width:100%;\n padding:1px 7px;border:1px solid var(--line);border-radius:999px;font-size:11px;font-weight:740;\n color:inherit;overflow-wrap:anywhere}\n.origin-memo-date{white-space:nowrap;font-variant-numeric:tabular-nums}\n.origin-memo-pinned,.origin-memo-next{display:inline-flex;align-items:center;gap:4px;flex:none}\n.origin-memo-pinned{font-weight:760;color:var(--accent-dark)}\n@media(max-width:420px){.origin-memo-list .memo-card h3{display:-webkit-box;-webkit-box-orient:vertical;\n -webkit-line-clamp:2;overflow:hidden;overflow-wrap:anywhere}\n .origin-memo-list .memo-bottom{gap:6px}.origin-memo-list .origin-memo-metadata{gap:5px}\n .origin-memo-list .origin-memo-category{font-size:11px}}\n\n/* Origin detail reader: shared reading hierarchy, editor controls untouched. */\n.origin-detail-reading{min-width:0;overflow-wrap:anywhere}\n.origin-detail-reading .origin-detail-summary,.origin-detail-reading .origin-task-overview{\n padding:20px;margin:0 0 20px;border:1px solid var(--line);border-radius:14px;\n background:color-mix(in srgb,var(--paper) 88%,var(--accent-bg))}\n.origin-detail-reading .record-meta{display:flex;align-items:center;gap:7px;flex-wrap:wrap;margin:0 0 13px}\n.origin-detail-reading .origin-task-detail>.record-meta{margin-bottom:12px}\n.origin-detail-reading .origin-detail-main-fact{grid-column:1/-1;background:var(--accent-bg);\n padding:12px 14px;border-radius:10px;border:1px solid var(--line-soft)}\n.origin-detail-reading .origin-detail-main-fact dt{font-size:11px;margin-bottom:5px}\n.origin-detail-reading .origin-detail-main-fact dd{font-size:17px;font-weight:820;line-height:1.55}\n.origin-detail-reading .origin-detail-main-fact.is-overdue{background:var(--red-bg)}\n.origin-detail-reading .origin-detail-main-fact.is-overdue dt{color:var(--red)}\n.origin-detail-reading .origin-detail-main-fact.is-undated{background:var(--paper)}\n.origin-detail-reading .origin-task-facts{gap:12px}\n.origin-detail-reading .origin-schedule-facts{gap:13px;border:0;padding:0}\n.origin-detail-reading .origin-event-times dd{font-variant-numeric:tabular-nums;gap:7px}\n.origin-detail-reading .origin-detail-section{margin:16px 0 0;padding:15px 0 0;border-top:1px solid var(--line)}\n.origin-detail-reading .origin-detail-section .detail-subheading{margin:0 0 10px;font-size:13px;font-weight:800}\n.origin-detail-reading .record-description{white-space:pre-wrap;line-height:1.9;font-size:15px;overflow-wrap:anywhere;word-break:normal}\n.origin-detail-reading .origin-detail-empty{font-size:13px;color:var(--muted);line-height:1.6;margin:0}\n.origin-detail-reading .origin-task-section .record-description{font-size:15px;line-height:1.9}\n.origin-detail-reading .origin-memo-document-section{border:0;margin-top:0;padding-top:0}\n.origin-detail-reading .origin-memo-paper{padding:20px 22px;line-height:2.05;font-size:15px;white-space:pre-wrap;overflow-wrap:anywhere;min-width:0}\n.origin-detail-reading .origin-memo-updated{padding-top:4px;font-variant-numeric:tabular-nums}\n@media(max-width:520px){\n.origin-detail-reading .origin-detail-summary,.origin-detail-reading .origin-task-overview{padding:13px 14px;margin-bottom:13px}\n.origin-detail-reading .origin-detail-main-fact{padding:11px 12px}\n.origin-detail-reading .origin-detail-main-fact dd{font-size:16px}\n.origin-detail-reading .origin-detail-section{margin-top:13px;padding-top:13px}\n.origin-detail-reading .origin-memo-paper{padding:15px 16px;font-size:14px}\n}\n.origin-detail-reading .origin-todo-overview .record-meta,.origin-detail-reading .origin-memo-summary .record-meta{margin-bottom:0}\n\n/* Origin linked records: clear in-panel navigation, no route or storage changes. */\n.origin-related-link{width:100%;min-height:48px;display:flex;align-items:center;gap:10px;\n padding:10px 12px;border:1px solid var(--line);border-radius:11px;background:var(--paper);\n color:var(--ink);text-align:left;font-size:13px;cursor:pointer}\n.origin-related-link:hover{border-color:var(--accent);background:var(--accent-bg)}\n.origin-related-link:focus-visible,.origin-related-back button:focus-visible{outline:3px solid var(--accent);outline-offset:2px}\n.origin-related-link>span{display:grid;gap:4px;flex:1;min-width:0}\n.origin-related-link strong{font-size:13px;font-weight:780;line-height:1.4;overflow-wrap:anywhere}\n.origin-related-link small{font-size:11px;color:var(--muted);line-height:1.4}\n.origin-related-missing{font-size:12px;color:var(--muted);line-height:1.6}\n.origin-detail-reading .origin-task-related{display:grid;gap:8px}\n.origin-related-more{margin-top:10px}\n.origin-related-more summary{cursor:pointer;padding:9px 4px;color:var(--accent-dark);font-size:12px;font-weight:750}\n.origin-related-more .origin-task-related{margin-top:6px}\n.origin-related-back{display:flex;align-items:center;gap:8px;padding:0 0 12px;margin:0 0 14px;border-bottom:1px solid var(--line)}\n.origin-related-back button{display:inline-flex;align-items:center;gap:8px;min-height:44px;\n min-width:0;max-width:100%;padding:7px 10px;border:1px solid var(--line);border-radius:10px;\n color:var(--accent-dark);background:var(--paper);font-size:12px;font-weight:740}\n.origin-related-back button:hover{background:var(--accent-bg);border-color:var(--accent)}\n.origin-related-back button span{max-width:22rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}\n@media(max-width:420px){.origin-related-back button span{max-width:210px}.origin-related-link{padding:10px 9px}}\n"));
    mount.querySelector('style').appendChild(document.createTextNode(".origin-related-picker{display:grid;gap:6px}.origin-related-picker-hint{color:var(--muted);font-size:12px;line-height:1.5}.origin-related-picker-hint:empty{display:none}.origin-task-pick{display:flex;align-items:center;gap:8px;min-width:0;margin-bottom:8px}.origin-task-pick-open{flex:1;min-width:0;min-height:46px;display:flex;align-items:center;gap:9px;padding:8px 12px;border:1px solid var(--line);border-radius:10px;background:var(--paper);color:var(--muted);text-align:left;font-size:14px;font-weight:650}.origin-task-pick-open span{min-width:0;overflow-wrap:anywhere}.origin-task-pick-open svg{flex:none}.origin-task-pick-open[data-picked=true]{color:var(--ink)}.origin-task-pick-open:hover{border-color:var(--accent)}.origin-task-pick-open:focus-visible{outline:3px solid var(--accent);outline-offset:2px}.origin-workflow-pick{display:inline-flex;align-items:center;gap:7px;min-height:44px}"));
    mount.querySelector('style').appendChild(document.createTextNode(".origin-task-related-head{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:10px}.origin-task-related-head h3{margin:0}.origin-task-schedule-add{min-height:40px;display:inline-flex;gap:6px;align-items:center;white-space:nowrap;font-size:13px}.origin-task-schedule-add:focus-visible{outline:3px solid var(--accent);outline-offset:2px}"));
    mount.querySelector('style').appendChild(document.createTextNode(`
/* Origin-only grouped timeline for schedules related to a task. */
.origin-related-group-label{display:flex;align-items:center;gap:9px;margin:12px 0 8px;color:var(--ink-soft)}
.origin-related-group-label strong{font-size:13px;font-weight:800}
.origin-related-group-label small{color:var(--muted);font-size:12px}
.origin-related-past{margin-top:10px;border:1px solid var(--line);border-radius:11px;overflow:hidden;background:var(--paper)}
.origin-related-past summary{display:flex;align-items:center;min-height:44px;cursor:pointer;padding:10px 12px;color:var(--ink-soft);font-size:13px;font-weight:760}
.origin-related-past summary:before{content:'+';display:inline-flex;justify-content:center;align-items:center;width:19px;height:19px;border-radius:6px;background:var(--accent-bg);color:var(--accent-dark);margin-right:9px}
.origin-related-past[open] summary:before{content:'−'}
.origin-related-past summary:focus-visible{outline:3px solid var(--accent);outline-offset:-3px}
.origin-related-past .origin-task-related{padding:0 9px 9px}
`));
    mount.querySelector('style').appendChild(document.createTextNode(`
/* Origin related appointment rows: detail and edit are independent actions. */
.origin-related-entry{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;align-items:stretch}
.origin-related-entry>.origin-related-link{min-width:0}
.origin-related-entry>.origin-related-edit{display:inline-flex;align-items:center;justify-content:center;gap:5px;min-width:68px;min-height:48px;padding:9px;border:1px solid var(--line);border-radius:11px;background:var(--paper);color:var(--ink-soft);font-size:12px;font-weight:760;cursor:pointer}
.origin-related-entry>.origin-related-edit:hover{background:var(--accent-bg);border-color:var(--accent);color:var(--accent-dark)}
.origin-related-entry>.origin-related-edit:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
.origin-linked-task-due.is-late{color:var(--red);font-weight:790}
`));
    mount.querySelector('style').appendChild(document.createTextNode(`
/* Origin task inspector: context actions expand beneath a linked appointment row. */
.origin-related-entry-actions{grid-column:1/-1;display:flex;gap:7px;flex-wrap:wrap;padding:9px;border:1px solid var(--line-soft);border-radius:10px;background:var(--accent-bg)}
.origin-related-entry-actions[hidden]{display:none}
.origin-related-entry-actions button{flex:1 1 124px;min-height:42px;padding:9px 11px;border:1px solid var(--line);border-radius:9px;background:var(--paper);color:var(--ink-soft);font-size:12px;font-weight:750;line-height:1.4;text-align:center;cursor:pointer}
.origin-related-entry-actions button:hover{border-color:var(--accent);color:var(--accent-dark)}
.origin-related-entry-actions button:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
.origin-related-entry>[data-action="related-event-menu"][aria-expanded="true"]{background:var(--accent-bg);border-color:var(--accent);color:var(--accent-dark)}
`));
    mount.querySelector('style').appendChild(document.createTextNode(`
/* Origin calendar: accessible mobile week navigation and compact schedule metadata. */
.origin-event-meta{display:flex;align-items:center;flex-wrap:wrap;gap:4px;min-width:0;margin-top:5px}
.origin-event-meta>span{display:inline-block;max-width:100%;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;border-radius:6px;padding:2px 6px;border:1px solid var(--line-soft);background:var(--bg);color:var(--ink-soft);font-size:11px;font-weight:670;line-height:1.35}


.origin-agenda-entry>.origin-event-meta{grid-column:2/-1;margin-top:0}
.origin-week-jump,.origin-mobile-week-actions{display:none}
@media(max-width:770px){
 .origin-week-jump{display:flex;gap:6px;overflow-x:auto;scrollbar-width:thin;scroll-snap-type:x proximity;padding:12px 13px 6px;overscroll-behavior-x:contain}
 .origin-week-jump button{flex:1 0 47px;min-width:47px;min-height:62px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;border:1px solid var(--line);border-radius:11px;background:var(--paper);color:var(--ink-soft);font-size:11px;scroll-snap-align:start;cursor:pointer}
 .origin-week-jump button strong{font-size:14px;color:var(--ink);line-height:1.2}
 .origin-week-jump button small{font-size:11px;color:var(--muted)}
 .origin-week-jump button.origin-week-today{border-color:var(--accent);color:var(--accent-dark)}
 .origin-week-jump button[aria-pressed="true"]{background:var(--accent-bg);border-color:var(--accent);box-shadow:inset 0 0 0 1px var(--accent)}
 .origin-week-jump button[aria-pressed="true"] small{color:var(--ink-soft)}
 .origin-week-jump button:focus-visible,.origin-mobile-week-actions button:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
 .mobile-agenda .agenda-day{scroll-margin-top:118px}
 .origin-mobile-week-actions{display:flex;justify-content:space-between;gap:10px;padding:0 14px 14px}
 .origin-mobile-week-actions button{flex:1;min-height:44px;display:inline-flex;justify-content:center;align-items:center;gap:6px;border:1px solid var(--line);border-radius:10px;background:var(--paper);color:var(--ink);font-size:13px;font-weight:750;cursor:pointer}
 .mobile-agenda .agenda-entry>.origin-event-meta{grid-column:2}
}
`));
    mount.querySelector('style').appendChild(document.createTextNode(`
/* Origin calendar: desktop fields stay visible; mobile disclosure reduces toolbar height. */
.origin-schedule-filter-panel{display:contents}
.origin-schedule-filter-toggle,.origin-schedule-filter-summary{display:none}
.origin-schedule-filter-reset{min-height:40px;padding:7px 11px;border:1px solid var(--line);border-radius:9px;background:var(--paper);color:var(--ink-soft);font-size:12px;font-weight:750;white-space:nowrap;cursor:pointer}
.origin-schedule-filter-reset:hover{border-color:var(--accent);color:var(--accent-dark)}
.origin-schedule-filter-reset:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
@media(max-width:770px){
 .origin-schedule-toolbar .origin-calendar-controls{width:100%;display:flex;flex-wrap:wrap;gap:8px;align-items:center}
 .origin-calendar-controls #originDateJump{order:0;flex:1 1 130px;min-width:0;min-height:44px}
 .origin-calendar-controls .origin-schedule-view{order:1;flex:1 1 100%;min-width:0}
 .origin-schedule-filter-toggle{order:2;display:inline-flex;align-items:center;justify-content:center;gap:6px;flex:0 1 auto;min-height:44px;padding:8px 12px;border:1px solid var(--line);border-radius:10px;background:var(--paper);color:var(--ink);font-size:12px;font-weight:780;cursor:pointer}
 .origin-schedule-filter-toggle[aria-expanded="true"]{border-color:var(--accent);background:var(--accent-bg)}
 .origin-schedule-filter-toggle:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
 .origin-schedule-filter-count{font-size:11px;color:var(--accent-dark)}
 .origin-schedule-filter-summary{order:3;display:inline-flex;align-items:center;flex:1 1 85px;color:var(--muted);font-size:12px;font-variant-numeric:tabular-nums}
 .origin-schedule-filter-reset{order:4;min-height:44px;padding:8px 10px;flex:none}
 .origin-schedule-filter-panel{order:5;display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:8px;flex:1 1 100%;width:100%;min-width:0;padding:11px;border:1px solid var(--line);border-radius:11px;background:var(--bg)}
 .origin-schedule-filter-panel[data-open="false"]{display:none}
 .origin-schedule-filter-panel #originScheduleSearch{grid-column:1/-1;min-width:0;max-width:none;width:100%;min-height:44px;margin:0}
 .origin-schedule-filter-panel #originScheduleAssignee{grid-column:1;min-width:0;max-width:none;width:100%;min-height:44px;margin:0}
 .origin-schedule-filter-panel .origin-jump-result{grid-column:2;min-height:44px}
}
`));
    mount.querySelector('style').appendChild(document.createTextNode(`
/* Origin calendar: separate cross-week results from the current week board. */
.origin-schedule-scope{display:inline-flex;align-items:center;gap:3px;padding:3px;border:1px solid var(--line);border-radius:9px;background:var(--paper)}
.origin-schedule-scope button{min-height:36px;padding:6px 11px;border:0;border-radius:7px;background:transparent;color:var(--ink-soft);font-size:12px;font-weight:740;white-space:nowrap;cursor:pointer}
.origin-schedule-scope button[aria-pressed="true"]{background:var(--accent-bg);color:var(--accent-dark)}
.origin-schedule-scope button:focus-visible,.origin-schedule-global-results button:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
.origin-schedule-global-results{margin:0 0 14px;padding:15px;border:1px solid var(--line);border-radius:13px;background:var(--paper)}
.origin-schedule-global-head{display:flex;align-items:baseline;justify-content:space-between;flex-wrap:wrap;gap:7px;margin-bottom:10px}
.origin-schedule-global-head strong{font-size:15px;color:var(--ink)}
.origin-schedule-global-head small,.origin-schedule-global-empty{font-size:12px;color:var(--muted);line-height:1.65}
.origin-schedule-global-list{display:grid;gap:6px}
.origin-schedule-global-item{display:grid;grid-template-columns:112px minmax(0,1fr) auto;align-items:center;gap:9px;border:1px solid var(--line-soft);border-radius:10px;padding:8px 10px;background:var(--bg)}
.origin-schedule-global-when{display:flex;flex-direction:column;gap:4px;min-width:0}
.origin-schedule-global-when time{display:grid;gap:4px}
.origin-schedule-global-when strong{font-size:13px;font-weight:780;color:var(--ink);font-variant-numeric:tabular-nums;white-space:nowrap}
.origin-schedule-global-when strong span{font-size:11px;font-weight:620;color:var(--muted)}
.origin-schedule-global-when small{color:var(--muted);font-size:11px;font-variant-numeric:tabular-nums}
.origin-schedule-global-info{display:grid;gap:3px;min-width:0}
.origin-schedule-global-info>strong{color:var(--ink);font-size:13px;font-weight:750;overflow-wrap:anywhere}
.origin-schedule-global-info>small{color:var(--muted);font-size:11px;overflow-wrap:anywhere}
.origin-schedule-global-info .origin-event-meta{margin-top:3px}
.origin-schedule-global-actions{display:flex;gap:6px}
.origin-schedule-global-actions button,.origin-schedule-global-more{min-height:40px;padding:8px 11px;border:1px solid var(--line);border-radius:9px;background:var(--paper);color:var(--ink);font-size:12px;font-weight:750;white-space:nowrap;cursor:pointer}
.origin-schedule-global-actions button:hover,.origin-schedule-global-more:hover{border-color:var(--accent);color:var(--accent-dark)}
.origin-schedule-global-more{display:block;margin:12px auto 0;min-width:145px}
@media(max-width:770px){
 .origin-schedule-filter-panel .origin-schedule-scope{grid-column:1/-1;justify-content:flex-start;min-width:0}
 .origin-schedule-filter-panel .origin-schedule-scope button{flex:1;min-width:0;min-height:42px}
 .origin-schedule-global-results{margin:0 0 12px;padding:11px}
 .origin-schedule-global-item{grid-template-columns:88px minmax(0,1fr);gap:8px;align-items:start;padding:9px}
 .origin-schedule-global-actions{grid-column:1/-1;justify-content:flex-end}
 .origin-schedule-global-actions button{min-height:44px;flex:1}
}
`));
    mount.querySelector('style').appendChild(document.createTextNode(`
/* Origin global search: filters stay inside the expandable controls, including at 320px. */
.origin-schedule-advanced{display:flex;gap:8px;flex:1 1 100%;min-width:0;flex-wrap:wrap;align-items:end;padding:9px;border:1px solid var(--line-soft);border-radius:10px;background:var(--bg)}
.origin-schedule-advanced label{display:flex;flex:1 1 130px;min-width:0;flex-direction:column;gap:4px;color:var(--muted);font-size:11px;font-weight:700}
.origin-schedule-advanced select,.origin-schedule-advanced input{display:block;width:100%;max-width:100%;min-width:0;min-height:39px;border:1px solid var(--line);border-radius:8px;padding:6px 8px;background:var(--paper);color:var(--ink);font-size:13px;font-weight:570}
.origin-schedule-advanced :is(select,input):focus-visible{outline:3px solid var(--accent);outline-offset:2px}
@media(max-width:770px){
 .origin-schedule-filter-panel .origin-schedule-advanced{grid-column:1/-1;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));width:100%;padding:9px;gap:9px}
 .origin-schedule-advanced label{min-width:0;min-height:0}
 .origin-schedule-advanced label:first-child,.origin-schedule-advanced label:last-child{grid-column:1/-1}
 .origin-schedule-advanced select,.origin-schedule-advanced input{min-height:44px}
}
`));
    mount.querySelector('style').appendChild(document.createTextNode(`
/* Origin schedule command and mobile day focus: one theme-aware visual rhythm. */
@media(min-width:771px){
 .origin-schedule-toolbar{padding:12px 14px;border:1px solid var(--line);border-radius:14px;background:var(--paper);column-gap:10px;row-gap:9px;margin-bottom:15px}
 .origin-schedule-toolbar .calendar-tools{gap:6px;flex:none}
 .origin-schedule-toolbar .origin-calendar-controls{flex:1 1 560px;min-width:0;gap:8px}
 .origin-schedule-toolbar .origin-schedule-view{background:var(--bg)}
 .origin-schedule-toolbar>.spacer{display:none}
}


/* Returning from a moved schedule keeps search state until the user chooses its destination. */
.origin-schedule-move-notice{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;min-width:0;margin:0 0 12px;padding:12px 14px;border:1px solid var(--line);border-left:3px solid var(--accent);border-radius:12px;background:var(--paper)}
.origin-schedule-move-copy{display:grid;gap:3px;flex:1 1 230px;min-width:0}
.origin-schedule-move-copy strong{font-size:12px;color:var(--accent-dark);font-weight:800}
.origin-schedule-move-copy span{font-size:13px;color:var(--ink);line-height:1.55;overflow-wrap:anywhere}
.origin-schedule-move-actions{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
.origin-schedule-move-actions button{display:inline-flex;align-items:center;justify-content:center;min-height:44px;gap:5px;padding:8px 12px;border:1px solid var(--line);border-radius:9px;background:var(--bg);font-size:12px;font-weight:780;color:var(--ink);cursor:pointer}
.origin-schedule-move-actions [data-action="schedule-move-open"]{background:var(--accent-bg);color:var(--accent-dark);border-color:var(--accent)}
.origin-schedule-move-actions button:hover{background:var(--hover);border-color:var(--accent)}
.origin-schedule-move-actions button:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
@media(max-width:420px){.origin-schedule-move-actions{width:100%}.origin-schedule-move-actions button:first-child{flex:1 1 190px}}
/* Mobile calendar: week index defaults to compact; all-day view is explicit and reversible. */
.origin-schedule-active-criteria{display:none}
@media(max-width:770px){
 .origin-week-density-toggle{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:7px 10px;border:1px solid var(--accent);border-radius:9px;background:var(--paper);color:var(--accent-dark);font-size:12px;font-weight:770;white-space:nowrap;cursor:pointer}
 .origin-week-density-toggle[aria-pressed="true"]{background:var(--accent-bg)}
 .origin-week-density-toggle:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
 .origin-schedule-active-criteria{display:flex;align-items:center;justify-content:space-between;gap:8px;max-width:100%;min-width:0;margin:0 0 10px;padding:8px 10px;border:1px solid var(--line);border-radius:10px;background:var(--paper);font-size:12px;color:var(--ink-soft)}
 .origin-schedule-criteria-text{display:flex;flex:1;gap:5px;min-width:0;overflow-x:auto;scrollbar-width:thin}
 .origin-schedule-criteria-pill{display:inline-block;max-width:220px;min-width:0;padding:5px 8px;border-radius:7px;background:var(--accent-bg);color:var(--accent-dark);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
 .origin-schedule-active-criteria strong{flex:none;font-size:11px;font-weight:780;color:var(--ink);white-space:nowrap;font-variant-numeric:tabular-nums}
 .mobile-agenda[data-density="compact"]{padding:6px 13px 13px}
 .mobile-agenda[data-density="compact"] .agenda-day{scroll-margin-top:105px}
 .mobile-agenda .agenda-day.origin-agenda-compact-row{padding:6px 0;border-bottom:1px solid var(--line);opacity:1;outline:0}
 .mobile-agenda .agenda-day.origin-agenda-compact-row .agenda-day-head{flex-wrap:nowrap;gap:5px;margin:0}
 .mobile-agenda .agenda-day.origin-agenda-compact-row .origin-agenda-day-label{display:flex;flex-direction:column;align-items:stretch;justify-content:center;flex:1;gap:2px;min-width:0;min-height:48px;padding:5px 7px;border:1px solid transparent;background:transparent;border-radius:9px;color:var(--ink);text-align:left}
 .mobile-agenda .agenda-day.origin-agenda-compact-row .origin-agenda-day-label:hover{border-color:var(--line);background:var(--hover)}
 .mobile-agenda .agenda-day.origin-agenda-compact-row .origin-agenda-day-label:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
 .origin-agenda-day-line{display:flex;align-items:center;gap:8px;min-width:0}
 .origin-agenda-day-line strong{font-size:13px;font-weight:790}
 .origin-agenda-day-count{font-size:11px;color:var(--muted);white-space:nowrap}
 .origin-agenda-day-preview{display:block;max-width:100%;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;color:var(--ink-soft);font-size:11px;line-height:1.35}
 .origin-agenda-day-preview time{color:var(--accent-dark);font-weight:780;font-variant-numeric:tabular-nums}
 .mobile-agenda .agenda-day.origin-agenda-compact-row .agenda-day-head button[data-action="new"]{flex:none;min-height:44px;min-width:64px;padding:7px 8px}
}
/* Origin weekly agenda: busy dates show a compact preview with a reversible reveal. */
.mobile-agenda .agenda-day.origin-agenda-empty{padding-top:8px;padding-bottom:8px;}
.mobile-agenda .agenda-day.origin-agenda-busy .agenda-day-head{margin-bottom:8px}
.mobile-agenda .origin-agenda-more{display:flex;align-items:center;justify-content:center;gap:6px;width:100%;min-height:44px;padding:8px 12px;margin:5px 0 3px;border:1px solid var(--line);border-radius:9px;background:var(--paper);color:var(--accent-dark);font-size:12px;font-weight:750;cursor:pointer}
.mobile-agenda .origin-agenda-more:hover{border-color:var(--accent);background:var(--accent-bg)}
.mobile-agenda .origin-agenda-more:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
@media(max-width:390px){
 .mobile-agenda .agenda-day-head{flex-wrap:wrap;gap:6px}
 .mobile-agenda .agenda-day-head .origin-agenda-day-label{min-width:0;white-space:normal;text-align:left}
 .mobile-agenda .agenda-entry{min-width:0}
 .mobile-agenda .agenda-entry .agenda-name{overflow-wrap:anywhere}
}
`));
    mount.querySelector('style').appendChild(document.createTextNode(`
/* ToDo large lists: reuse Origin's progressive list treatment and theme tokens. */
.origin-todo-more{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;padding:12px 10px;border-top:1px solid var(--line-soft);background:var(--paper)}
.origin-todo-more>span{color:var(--muted);font-size:12px;font-variant-numeric:tabular-nums}
.origin-todo-more-actions{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.origin-todo-more-actions button{min-height:44px;display:inline-flex;align-items:center;justify-content:center;gap:5px;padding:8px 12px;border:1px solid var(--line);border-radius:10px;background:var(--paper);color:var(--accent-dark);font-size:12px;font-weight:760;cursor:pointer}
.origin-todo-more-actions button:hover{background:var(--accent-bg);border-color:var(--accent)}
.origin-todo-more-actions button:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
@media(max-width:420px){.origin-todo-more>span{width:100%;text-align:center}.origin-todo-more-actions{width:100%}.origin-todo-more-actions button{flex:1 1 112px}}
`));
    mount.querySelector('style').appendChild(document.createTextNode(`
/* Origin list edit shortcuts: keep each title/card as the original detail target. */
.origin-list-quick-edit{display:inline-flex;align-items:center;justify-content:center;flex:none;width:36px;height:36px;min-width:36px;padding:0!important;border:1px solid var(--line)!important;border-radius:9px;background:var(--paper)!important;color:var(--ink-soft)!important;cursor:pointer}
.origin-list-quick-edit:hover{border-color:var(--accent)!important;color:var(--accent-dark)!important;background:var(--accent-bg)!important}
.origin-list-quick-edit:focus-visible{outline:3px solid var(--accent);outline-offset:2px}

.origin-task-collection .row-last{min-width:0}

`));
    mount.querySelector('style').appendChild(document.createTextNode(`
/* Origin lists: visible, predictable detail/edit/completion actions on every viewport. */
.origin-task-collection .item-row .item-name{display:flex;align-items:center;justify-content:flex-start;gap:5px;max-width:100%;min-width:0;text-align:left;max-height:3.1em;overflow:hidden}
.origin-task-collection .item-row .origin-task-title-text{min-width:0;overflow-wrap:anywhere;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
.origin-task-collection .item-row .origin-task-detail-arrow{display:inline-flex;align-items:center;flex:none;color:var(--muted)}
.origin-task-collection .item-row .row-last{display:flex;align-items:center;gap:6px;min-width:0}
.origin-task-collection .item-row .row-last .origin-list-quick-edit{display:inline-flex;min-width:44px;min-height:44px;width:44px;height:44px;flex:0 0 44px}
.origin-task-collection .item-row .row-last .origin-task-edit-label{display:none}

.origin-task-collection .item-row .row-last .primary-mini{display:inline-flex;align-items:center;justify-content:center;min-width:44px;min-height:44px}
.origin-todo-main .todo-entry{gap:6px;min-width:0}
.origin-todo-main .todo-entry>.origin-list-quick-edit{display:inline-flex;width:44px;min-width:44px;height:44px;min-height:44px;flex:0 0 44px}
.origin-todo-main .todo-entry .todo-text{min-width:0}
.origin-memo-shell .origin-memo-action-row{display:flex;align-items:center;gap:6px;width:100%;min-width:0;max-width:100%;padding:0 8px 5px;overflow:hidden}
.origin-memo-shell .origin-memo-action-row .origin-memo-colors{display:flex;flex:1 1 auto;min-width:0;width:auto;max-width:none;margin:0;padding:7px 4px;overflow-x:auto;overscroll-behavior-x:contain;scrollbar-width:thin;flex-wrap:nowrap}
.origin-memo-shell .origin-memo-action-row>.origin-list-quick-edit{display:inline-flex;align-items:center;justify-content:center;gap:5px;flex:0 0 auto;width:auto;min-width:54px;min-height:44px;height:44px;padding:0 8px!important;white-space:nowrap}
.origin-memo-list .origin-memo-action-row{width:min(100%,408px);max-width:100%;justify-self:end}
@media(max-width:950px){
 .origin-memo-list .origin-memo-action-row{width:100%;justify-self:stretch}
}
@media(max-width:390px){
 .origin-memo-action-row>.origin-list-quick-edit .origin-edit-label{display:none}
 .origin-memo-shell .origin-memo-action-row>.origin-list-quick-edit{width:44px;min-width:44px;padding:0!important}
}
`));
    mount.querySelector('style').appendChild(document.createTextNode(`
/* Origin edit form: essential details first; nonessential data stays in the same form. */
#editForm[data-kind="tasks"] .origin-task-optional{grid-column:1/-1;border:1px solid var(--line);border-radius:11px;background:var(--bg);min-width:0;overflow:hidden}
#editForm[data-kind="tasks"] .origin-task-optional summary{display:flex;align-items:center;flex-wrap:wrap;gap:6px;padding:12px 13px;min-height:44px;cursor:pointer;font-size:13px;font-weight:770;color:var(--ink)}
#editForm[data-kind="tasks"] .origin-task-optional summary small{color:var(--muted);font-size:11px;font-weight:580}
#editForm[data-kind="tasks"] .origin-task-optional summary:focus-visible{outline:3px solid var(--accent);outline-offset:-3px}
#editForm[data-kind="tasks"] .origin-task-optional summary .origin-task-expand-cue{display:inline-flex;align-items:center;margin-left:auto;transition:transform .15s ease}
#editForm[data-kind="tasks"] .origin-task-optional[open] summary .origin-task-expand-cue{transform:rotate(180deg)}
#editForm[data-kind="tasks"] .origin-task-extra-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:11px;padding:10px 13px 4px;border-top:1px solid var(--line-soft)}
#editForm[data-kind="tasks"] .origin-task-extra-grid>.full{grid-column:1/-1}
#editForm[data-kind="tasks"] .origin-task-extra-grid>.form-field{min-width:0}
#editForm[data-kind="todos"] .origin-todo-edit-fields,#editForm[data-kind="memos"] .origin-memo-edit-fields{display:grid;gap:11px;min-width:0}
#editForm[data-kind="todos"] .origin-todo-edit-fields>.form-field,#editForm[data-kind="memos"] .origin-memo-edit-fields>.form-field{margin:0}
#editForm[data-kind="todos"] .origin-todo-status-field{display:grid;grid-template-columns:55px minmax(0,1fr);align-items:center;gap:8px}
#editForm[data-kind="todos"] .origin-todo-status-field select{min-width:0;max-width:220px}
#editForm[data-kind="memos"] .origin-memo-body-input{resize:vertical;min-height:260px;height:clamp(260px,48dvh,480px)}
#editForm[data-kind="memos"] .origin-memo-edit-fields>fieldset{margin:0;min-width:0}
@media(max-width:770px){
 #editForm[data-kind="tasks"] .form-grid{grid-template-columns:repeat(2,minmax(0,1fr));column-gap:9px;row-gap:3px}
 #editForm[data-kind="tasks"] .form-grid>.full,#editForm[data-kind="tasks"] .form-grid>.origin-task-optional{grid-column:1/-1}
 #editForm[data-kind="tasks"] .form-grid>.form-field{min-width:0;margin-bottom:11px}
 #editForm[data-kind="tasks"] .form-grid>.form-field input,#editForm[data-kind="tasks"] .form-grid>.form-field select{min-width:0;max-width:100%;padding:8px 6px;font-size:13px;min-height:44px}
 #editForm[data-kind="tasks"] .origin-task-extra-grid{grid-template-columns:minmax(0,1fr);gap:1px}
 #editForm[data-kind="tasks"] .origin-task-extra-grid>.form-field{margin-bottom:12px}
 #editForm[data-kind="todos"] .origin-todo-edit-fields{gap:11px}
 #editForm[data-kind="todos"] [name="memo"]{min-height:108px}
 #editForm[data-kind="memos"] .origin-memo-palette{grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}
 #editForm[data-kind="memos"] .origin-memo-palette label{min-width:0;min-height:44px;padding:6px 4px;justify-content:center;gap:5px;font-size:11px}
 #editForm[data-kind="memos"] .origin-memo-palette input[type="radio"]{width:16px!important;min-width:16px;min-height:16px!important;height:16px!important}
 #editForm[data-kind="memos"] .origin-memo-swatch{width:17px;height:17px;flex-basis:17px}
 #editForm[data-kind="memos"] .origin-memo-body-input{min-height:180px;height:clamp(180px,38dvh,320px)}
}
`));
    mount.querySelector('style').appendChild(document.createTextNode(`
/* Origin mobile editor: keep save and cancel reachable while a keyboard is open. */
.sheet[data-origin-keyboard="true"] .sheet-foot{flex:0 0 auto;max-height:none;overflow:visible;padding:6px 12px max(7px,env(safe-area-inset-bottom,0px))}
.sheet[data-origin-keyboard="true"] .origin-draft-state{margin:0 0 5px;font-size:11px}
.sheet[data-origin-keyboard="true"] .origin-sheet-actions{gap:0}
.sheet[data-origin-keyboard="true"] .origin-sheet-primary{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(95px,.85fr);gap:6px}
.sheet[data-origin-keyboard="true"] .origin-sheet-primary button{min-height:44px;padding-inline:8px}
.sheet[data-origin-keyboard="true"] .origin-sheet-danger{display:none}
#editForm[data-kind="tasks"] .origin-task-description-input{min-height:180px}\n@media(max-width:770px){#editForm[data-kind="tasks"] .origin-task-description-input{min-height:150px}}\n#editForm .origin-field-error{margin:5px 0 0;padding:7px 9px;border:1px solid var(--red);border-radius:8px;color:var(--red);font-size:12px;font-weight:650;line-height:1.5;background:var(--red-bg);overflow-wrap:anywhere}
#editForm [data-origin-field-invalid="true"]{border-color:var(--red)!important;outline:2px solid var(--red);outline-offset:1px}
#editForm .origin-checkrow>.origin-field-error{grid-column:1/-1}
#editForm .origin-save-recovery{margin:0 0 14px;padding:11px 12px;border-radius:11px;border:1px solid color-mix(in srgb,var(--warn) 34%,var(--line));background:var(--warn-bg);color:var(--ink);font-size:12px;line-height:1.6}
#editForm .origin-save-recovery[hidden],#editForm #originDraftCopyFallback[hidden]{display:none}
#editForm .origin-save-recovery p{margin:0 0 8px;overflow-wrap:anywhere}
#editForm .origin-save-recovery-actions{display:flex;gap:7px;flex-wrap:wrap}
#editForm .origin-save-recovery-actions button{min-height:44px;color:var(--ink);border-color:var(--line);background:var(--paper)}
#editForm .origin-save-recovery-actions button[hidden]{display:none}
#editForm #originDraftCopyFallback{display:block;width:100%;min-height:104px;margin-top:8px;padding:8px;border:1px solid var(--line);border-radius:8px;background:var(--paper);color:var(--ink);resize:vertical;white-space:pre-wrap}
`));
    mount.querySelector('style').appendChild(document.createTextNode(`
.origin-batch-options{margin-top:18px}
#originBatchFields{grid-column:1/-1;min-width:0}
#originBatchFields[hidden],#originBatchFields [hidden]{display:none!important}
#originRecurrenceFields{grid-column:1/-1;min-width:0}
#originRecurrenceFields[hidden],#originRecurrenceFields [hidden]{display:none!important}
.origin-recurrence{grid-column:1/-1}
.origin-recurrence input[type="checkbox"]{width:18px;min-height:18px}
.origin-template-picker{display:flex;align-items:end;gap:8px;flex-direction:row}
.origin-template-picker>label{flex:1;min-width:0;display:grid;gap:6px}
.origin-tool-list{display:grid;gap:8px}
.origin-tool-row{display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;padding:14px;border:1px solid var(--line);border-radius:10px;background:var(--paper);color:var(--ink);text-align:left}
.origin-tool-row span{min-width:0;overflow-wrap:anywhere}.origin-tool-row small{display:block;color:var(--muted);margin-top:6px}
.origin-tool-search{margin-bottom:16px}.origin-layout-controls{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin-bottom:0}\n.page-heading:has(+.origin-task-command){margin-bottom:10px}\n.origin-task-command{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;margin:0 0 8px;padding:8px 10px;border:1px solid var(--line);border-radius:14px;background:var(--paper)}\n.origin-task-filterbar{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;margin:0 0 8px}\n.origin-task-filterbar>.origin-task-toolbar{margin:0}\n.origin-task-command~.origin-task-filterbar>.origin-task-summary{flex:1 1 auto;padding:0}\n.origin-task-filterbar>.origin-task-summary>span{flex:1 1 auto}\n.origin-task-command .origin-task-tools{flex:1 1 400px;margin:0;min-width:0;gap:8px}\n.origin-task-command .origin-task-tools>input{min-width:0;max-width:420px;min-height:44px;background:var(--bg);font-size:14px}\n.origin-task-command .origin-task-order-pair select,.origin-task-command .origin-density-button{min-height:44px}\n.origin-task-command .origin-layout-controls{margin:0;gap:8px;min-width:0}\n.origin-task-command .origin-layout-controls .tab-pills{padding:0;background:var(--bg)}\n.origin-task-view-state{display:inline-flex;align-items:center;gap:7px;min-height:28px;padding:5px 9px;border:1px solid var(--line);border-radius:999px;background:var(--bg);color:var(--muted);font-size:12px;font-weight:700;line-height:1.4;white-space:nowrap}\n.origin-task-view-state::before{content:'';width:7px;height:7px;flex:none;border-radius:50%;background:var(--muted)}\n.origin-task-view-state[data-state='saved']{color:var(--ink)}\n.origin-task-view-state[data-state='saved']::before{background:var(--accent)}\n.origin-task-view-state[data-state='changed']{background:var(--warn-bg);border-color:var(--warn);color:var(--ink)}\n.origin-task-view-state[data-state='changed']::before{background:var(--warn)}\n.origin-task-view-state[data-state='saving']::before{background:var(--accent)}\n.origin-task-view-state[data-state='failed']{background:var(--warn-bg);border-color:var(--warn);color:var(--ink)}\n.origin-task-view-state[data-state='failed']::before{background:var(--warn)}\n@media(max-width:770px){.origin-task-filterbar{gap:0 8px}\n .origin-task-filterbar>:not(.condition-bar,.origin-task-summary){flex:1 1 100%;min-width:0}\n .origin-task-command~.origin-task-filterbar>.origin-task-summary{flex:1 1 235px}\n .origin-task-command~.origin-task-filterbar>.origin-task-summary>span{flex:1 1 84px}.origin-task-filterbar>.origin-task-toolbar{margin-bottom:8px}.origin-task-command~.origin-task-filterbar>.origin-task-summary{padding:0 2px 9px}.origin-task-command{display:grid;grid-template-columns:minmax(0,1fr);padding:10px 11px;gap:8px}.origin-task-command .origin-task-tools>input{flex:1 1 175px;min-width:0;max-width:none;font-size:16px}.origin-task-command .origin-layout-controls{justify-content:space-between;gap:6px}\n .origin-task-command .origin-layout-controls .tab-pills{flex:none;padding:3px}\n .origin-task-command .origin-layout-controls .tab-pills button{padding-inline:7px}\n .origin-task-command .origin-task-view-state{margin-inline-start:auto}\n}\n@media(max-width:360px){.origin-label-rest{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}}
.origin-management{margin-bottom:28px}.origin-management input{max-width:100%;min-width:0;min-height:42px;padding:8px;border:1px solid var(--line);border-radius:8px;background:var(--paper);color:var(--ink)}
.origin-series-delete{margin-top:20px;border-color:var(--red)}.origin-series-delete input[type="radio"]{width:18px;min-height:18px}.origin-series-delete label{display:flex;align-items:center;gap:8px;min-height:44px}
.origin-batch-weekdays{display:flex;flex-wrap:wrap;gap:8px}
.origin-batch-weekdays label{display:flex;align-items:center;gap:5px;min-height:44px;padding:5px}
.origin-batch-options input[type="checkbox"]{width:18px;min-height:18px}
.origin-batch-dates{display:flex;flex-wrap:wrap;gap:6px;max-height:220px;overflow:auto;margin-top:10px}
.origin-batch-review{padding:12px;border:1px solid var(--line);border-radius:10px;background:var(--hover);overflow-wrap:anywhere}
.origin-batch-review p{line-height:1.7;margin-bottom:0}
.sheet[data-reader-kind="tasks"],.sheet[data-reader-kind="events"],.sheet[data-reader-kind="knowledge"]{width:min(680px,100%)}
.sheet[data-reader-kind="tasks"] .origin-detail-pager{position:static}
.origin-task-detail{color:var(--ink);min-width:0}
.origin-task-detail-main>.origin-task-section{margin:14px 0 0;padding:20px 4px 23px;border:0;border-bottom:1px solid var(--line);border-radius:0;background:transparent;min-width:0;scroll-margin-top:76px}
.origin-task-detail-main>.origin-task-section h3{font-size:15px;line-height:1.5;margin:0 0 16px;display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.origin-task-detail h3 small{font-size:11px;font-weight:650;color:var(--ink-soft);padding:2px 7px;border-radius:6px;background:var(--bg)}
.origin-task-detail-main>.origin-task-section>p{font-size:15px;color:var(--ink);line-height:1.9}
.origin-task-detail .origin-task-facts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:18px}
.origin-task-facts .origin-recurrence-fact{grid-column:1/-1;padding-top:12px;border-top:1px solid var(--line-soft)}
.origin-task-facts dt{font-size:12px;color:var(--ink-soft);margin-bottom:5px;font-weight:650}
.origin-task-facts dd{font-size:15px;font-weight:740;line-height:1.65;overflow-wrap:anywhere}
.origin-task-facts :is(.origin-done-reason,.origin-done-memo){width:100%;min-height:44px;padding:9px 11px;border:1px solid var(--line);border-radius:9px;background:var(--bg);color:var(--ink);font:inherit;font-size:14px;font-weight:580}.origin-task-facts .origin-done-memo{resize:vertical}
.origin-tool-nav+*{scroll-margin-top:76px}
.origin-task-facts .origin-detail-main-fact{border-left:3px solid var(--accent);background:var(--accent-bg)}
.origin-task-facts .origin-detail-main-fact.is-overdue{border-color:var(--red);background:var(--red-bg)}
.origin-reader-nav{position:sticky;top:-1px;z-index:3;display:flex;gap:5px;padding:10px 0;margin:0 0 16px;background:var(--paper);border-bottom:1px solid var(--line);overflow-x:auto;scrollbar-width:thin}
.origin-reader-nav button{min-height:44px;flex:1 0 auto;padding:8px 11px;border:0;border-radius:9px;background:var(--bg);color:var(--ink-soft);font-size:12px;font-weight:750;white-space:nowrap}
.origin-reader-nav button:hover,.origin-reader-nav button[aria-current="location"]{background:var(--accent-bg);color:var(--accent-dark)}
.origin-reader-nav button small{margin-left:5px;font-variant-numeric:tabular-nums}
.origin-reader-nav~.origin-task-overview{scroll-margin-top:76px}
.origin-comment-list{list-style:none;margin:0;padding:0;display:grid;gap:12px}
.origin-comment-list li{padding:16px;border:1px solid var(--line-soft);border-radius:12px;background:var(--bg);min-width:0}
.origin-comment-list .record-meta{gap:7px;margin-bottom:12px}
.origin-comment-avatar{display:grid;place-items:center;width:30px;height:30px;flex:none;border-radius:10px;background:var(--accent-bg);color:var(--accent-dark);font-size:12px;font-weight:800}
.origin-comment-list strong{font-size:13px;color:var(--ink)}
.origin-comment-list time{font-size:11px;color:var(--ink-soft);margin-left:auto;font-variant-numeric:tabular-nums}
.origin-comment-list .record-description{margin:0;font-size:15px;line-height:1.9;color:var(--ink)}
.origin-comment-actions{display:flex;flex-wrap:wrap;gap:6px;margin-top:12px}
.origin-comment-actions .secondary-button{padding:6px 10px;min-height:44px}
.origin-comment-actions [data-action="comment-reaction"]{min-width:44px;gap:5px;border-radius:99px;background:var(--paper);font-size:17px}
.origin-comment-actions [data-action="comment-reaction"] small{font-size:12px;font-weight:750}
.origin-comment-actions [aria-pressed="true"]{color:var(--accent-dark);background:var(--accent-bg);border-color:var(--accent)}
.origin-comment-list blockquote{margin:0 0 12px;padding:9px 11px;border-left:3px solid var(--accent);background:var(--paper);border-radius:0 7px 7px 0;font-size:12px;color:var(--ink-soft);line-height:1.7}
.origin-comment-connect{margin:0 0 14px;padding:10px 12px;border-radius:9px;background:var(--hover);font-size:12px;color:var(--ink-soft);line-height:1.7}
.origin-workflow>summary{cursor:pointer;font-size:15px;font-weight:780;min-height:44px;padding:0;line-height:1.6}.origin-workflow>summary:focus-visible{outline:3px solid var(--accent);outline-offset:3px;border-radius:6px}
.origin-workflow>summary small{display:block;font-weight:600;font-size:12px;color:var(--ink-soft);margin:5px 0 0;line-height:1.6}
.origin-workflow section{padding:18px 0;border-top:1px solid var(--line-soft);margin-top:16px}
.origin-workflow h4{margin:0 0 12px;font-size:14px}
.origin-workflow-list{padding:0;list-style:none}
.origin-workflow-list li,.origin-workflow-add{display:flex;align-items:center;gap:10px;margin-bottom:10px}
.origin-workflow-list li>.text-button,.origin-workflow-add>label{flex:1;min-width:0;overflow-wrap:anywhere}
.origin-workflow-list li>.text-button{text-align:left}
#originCommentForm{margin-top:18px;padding:16px;background:var(--paper);border:1px solid var(--line);border-radius:12px}
#originReplyContext{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0;padding:9px 11px;background:var(--accent-bg);border-radius:8px;color:var(--accent-dark);font-size:12px}
#originReplyContext[hidden]{display:none}
.origin-comment-more{margin:14px 0 0}.origin-comment-more>summary{padding:12px 0;font-size:12px;color:var(--accent-dark);cursor:pointer}
.origin-tool-nav{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin:0 0 24px}
.origin-tool-nav button{display:flex;align-items:center;gap:11px;text-align:left;min-width:0;min-height:76px;padding:14px;border:1px solid var(--line);border-radius:12px;background:var(--paper);color:var(--ink-soft)}
.origin-tool-nav button span{display:grid;gap:5px;min-width:0}.origin-tool-nav button strong{font-size:13px;color:var(--ink)}
.origin-tool-nav button small{font-size:11px;line-height:1.5;overflow-wrap:anywhere}.origin-tool-nav button.active,.origin-tool-nav button:hover{background:var(--accent-bg);border-color:var(--accent);color:var(--accent-dark)}
/* Task detail footer: two frequent actions stay visible, infrequent ones are disclosed. */
.sheet[data-reader-kind="tasks"] .origin-sheet-primary{grid-template-columns:minmax(0,1.3fr) minmax(0,1fr)}
.sheet[data-reader-kind="tasks"] .origin-task-primary-done{font-weight:780}
.sheet[data-reader-kind="tasks"] .origin-task-more-actions{min-width:0;border-top:1px solid var(--line-soft);padding-top:5px}
.sheet[data-reader-kind="tasks"] .origin-task-more-actions>summary{list-style:none;display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:44px;padding:8px 12px;border-radius:9px;cursor:pointer;color:var(--ink-soft);font-size:12px;font-weight:760}
.sheet[data-reader-kind="tasks"] .origin-task-more-actions>summary::-webkit-details-marker{display:none}
.sheet[data-reader-kind="tasks"] .origin-task-more-actions>summary:hover{background:var(--hover);color:var(--ink)}
.sheet[data-reader-kind="tasks"] .origin-task-more-actions>summary:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
.sheet[data-reader-kind="tasks"] .origin-task-more-actions>summary:after{content:'';width:8px;height:8px;flex:none;border-right:2px solid currentColor;border-bottom:2px solid currentColor;transform:rotate(45deg);transition:transform .15s ease;margin-right:4px}
.sheet[data-reader-kind="tasks"] .origin-task-more-actions[open]>summary:after{transform:rotate(225deg)}
.sheet[data-reader-kind="tasks"] .origin-task-more-actions:not([open])>.origin-sheet-secondary{display:none}
.sheet[data-reader-kind="tasks"] .origin-task-more-actions[open] .origin-sheet-secondary{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:6px;padding:0;overflow:visible}
.sheet[data-reader-kind="tasks"] .origin-task-more-actions .origin-sheet-secondary button{width:100%;min-width:0;min-height:44px;padding:9px 10px;white-space:normal;line-height:1.4;overflow-wrap:anywhere;justify-content:center;text-align:center}
@media(prefers-reduced-motion:reduce){.sheet[data-reader-kind="tasks"] .origin-task-more-actions>summary:after{transition:none}}
@media(max-width:520px){.origin-task-detail-main>.origin-task-section{padding:15px 13px;margin-top:14px}.origin-comment-list li{padding:13px 11px}.origin-comment-list time{margin-left:0;width:100%;padding-left:37px}.origin-reader-nav{gap:4px}.origin-reader-nav button{padding:8px;font-size:11px}#originCommentForm{padding:12px;gap:10px}.origin-tool-nav{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.origin-tool-nav button{padding:11px;gap:8px;min-height:74px}.origin-tool-nav button small{font-size:11px}}
@media(max-width:420px){.origin-workflow-add{flex-wrap:wrap}.origin-workflow-add>label{flex-basis:100%}.origin-batch-options .origin-task-extra-grid{padding:12px}.origin-task-facts dd{font-size:14px}}

`));
    mount.querySelector('style').appendChild(document.createTextNode("\n/* Origin UI refinements: preserve canonical task data and existing actions. */\n.origin-schedule-toolbar{align-items:flex-start}\n.origin-schedule-advanced{flex:0 1 100%;padding:8px;gap:7px}\n.origin-schedule-advanced label{flex:1 1 130px}\n.origin-schedule-global-results{margin-bottom:12px}\n.origin-task-collection.origin-tasks-compact .item-row{min-height:42px;padding:6px 12px;gap:7px}\n.origin-task-collection.origin-tasks-compact .row-under{display:none}\n.origin-task-collection.origin-task-layout-list.origin-tasks-compact .row-under{display:flex;align-items:center;flex-wrap:wrap;gap:5px 7px;margin-top:4px}\n.origin-task-collection.origin-tasks-compact .item-name{font-size:12px}\n.origin-task-collection:not(.origin-tasks-compact) .item-row{min-height:94px;padding:17px 18px;gap:14px}\n.origin-task-collection:not(.origin-tasks-compact) .item-name{font-size:15px}\n/* Origin task workbench: distinguish scannable compact rows from full briefs. */\n.origin-task-select-hit{display:grid;place-items:center;align-self:center;width:44px;min-width:44px;height:44px;border-radius:10px;cursor:pointer;touch-action:manipulation}\n.origin-task-select-hit>.task-select-check{position:static;top:auto;right:auto;width:23px;height:23px;flex:0 0 23px}\n.origin-task-select-hit:focus-within{outline:2px solid var(--accent);outline-offset:-1px}\n.origin-task-collection .item-row{grid-template-columns:44px minmax(0,1.6fr) minmax(100px,.65fr) minmax(90px,.6fr) max-content}\n@media(max-width:1050px){.origin-task-collection .item-row{grid-template-columns:44px minmax(0,1.5fr) minmax(60px,.5fr) max-content}}\n@media(max-width:770px){.origin-task-collection .item-row{grid-template-columns:44px minmax(0,1fr) auto}}\n.origin-task-collection.origin-task-layout-board .item-row{grid-template-columns:44px minmax(0,1fr)}\n.origin-task-collection .origin-task-group-rows>.item-row.origin-task-selected,.origin-task-collection .origin-task-group-rows>.item-row.origin-task-selected:hover,.origin-task-collection .origin-task-group-rows>.item-row.origin-task-selected:focus-within{background:color-mix(in srgb,var(--accent-bg) 74%,var(--paper));border-color:color-mix(in srgb,var(--accent) 48%,var(--line));box-shadow:inset 4px 0 var(--accent),0 6px 20px rgba(33,43,70,.07)}\n.origin-task-collection .item-row.origin-task-selected .origin-task-select-hit{background:color-mix(in srgb,var(--accent) 10%,transparent)}\n.origin-bulk-count{display:inline-flex;align-items:center;gap:7px;white-space:nowrap;font-size:13px;font-weight:820;font-variant-numeric:tabular-nums}\n.origin-bulk-status-controls{display:flex;align-items:center;flex-wrap:wrap;gap:7px;min-width:0}\n.origin-bulk-status-controls label{display:inline-flex;align-items:center;gap:6px;min-width:0;white-space:nowrap;color:var(--ink-soft);font-size:12px;font-weight:770}\n.origin-bulk-status-controls select{height:44px;min-height:44px;min-width:116px;max-width:205px;padding:7px 9px;border:1px solid var(--line);border-radius:9px;background:var(--paper);color:var(--ink);font-size:13px;font-weight:700}\n.origin-bulk-status-controls button{min-height:44px}\n@media(max-width:770px){.bulkbar .spacer{display:none}.origin-bulk-status-controls{flex:1 1 100%;order:2}.origin-bulk-status-controls label{flex:1 1 auto}.origin-bulk-status-controls select{flex:1 1 auto;max-width:100%;min-width:104px}}\n@media(prefers-reduced-motion:reduce){.origin-task-collection .item-row.origin-task-selected{transition:none}}\n.origin-task-layout-list{overflow:visible;border:0;background:transparent;box-shadow:none}\n.origin-task-layout-list .origin-task-group{border:0;border-radius:0;overflow:visible;background:transparent}\n.origin-task-layout-list .group-title{margin:0 0 10px;padding:12px 15px;background:transparent;border-top:0;border-bottom:1px solid var(--line);font-size:13px}\n.origin-task-layout-list .item-row{margin:0 12px 10px;padding:14px 18px;border:1px solid var(--line);border-radius:14px;background:var(--paper);box-shadow:0 5px 18px rgba(33,43,70,.045);align-items:center;transition:border-color .16s ease,box-shadow .16s ease}\n.origin-task-layout-list .item-row:last-child{border-bottom:1px solid var(--line)}\n.origin-task-layout-list .item-row:hover,.origin-task-layout-list .item-row:focus-within{border-color:var(--accent);box-shadow:0 8px 24px rgba(33,43,70,.08)}\n.origin-task-layout-list .item-name{line-height:1.5}\n.origin-task-layout-list.origin-tasks-compact .item-row{min-height:66px;padding:10px 16px;gap:10px}\n.origin-task-collection.origin-task-layout-list.origin-tasks-compact .item-name{font-size:15px;line-height:1.5}\n.origin-task-collection .origin-task-fact-label{display:none}\n.origin-task-layout-list .item-assignee strong,.origin-task-layout-list .item-date strong{font:inherit;color:inherit}\n.origin-task-layout-list:not(.origin-tasks-compact) .item-row{min-height:154px;grid-template-columns:44px minmax(0,1.5fr) minmax(100px,.48fr) minmax(112px,.56fr);grid-template-areas:'check main assignee date' 'check main actions actions';align-items:start;column-gap:18px;row-gap:12px;padding:22px}\n.origin-task-layout-list:not(.origin-tasks-compact) .item-row>.origin-task-select-hit{grid-area:check;margin-top:7px}\n.origin-task-layout-list:not(.origin-tasks-compact) .item-row>.origin-task-main{grid-area:main;align-self:stretch}\n.origin-task-layout-list:not(.origin-tasks-compact) .item-row>.item-assignee{grid-area:assignee}\n.origin-task-layout-list:not(.origin-tasks-compact) .item-row>.item-date{grid-area:date}\n.origin-task-layout-list:not(.origin-tasks-compact) .item-row>.row-last{grid-area:actions;justify-content:flex-end;align-self:end}\n.origin-task-layout-list:not(.origin-tasks-compact) .item-name{font-size:17px;letter-spacing:-.018em;font-weight:820;line-height:1.45}\n.origin-task-layout-list:not(.origin-tasks-compact) .item-assignee,.origin-task-layout-list:not(.origin-tasks-compact) .item-date{display:grid;gap:4px;min-width:0;line-height:1.45;font-size:12px}\n.origin-task-layout-list:not(.origin-tasks-compact) .origin-task-fact-label{display:block;font-size:11px;font-weight:720;color:var(--muted)}\n.origin-task-layout-list:not(.origin-tasks-compact) .item-assignee strong,.origin-task-layout-list:not(.origin-tasks-compact) .item-date strong{font-size:13px;font-weight:780;color:var(--ink);overflow-wrap:anywhere}\n.origin-task-layout-list:not(.origin-tasks-compact) .item-date.urgent strong{color:var(--red)}\n.origin-task-layout-list:not(.origin-tasks-compact) .origin-task-insight{margin-top:12px;padding:12px 0 0;max-width:none;border:0;border-top:1px solid var(--line-soft);border-radius:0;background:transparent}\n.origin-task-layout-list:not(.origin-tasks-compact) .origin-task-insight-description{font-size:14px;line-height:1.75}\n.origin-task-layout-list:not(.origin-tasks-compact) .origin-task-insight-meta span{border:0;background:var(--bg);border-radius:6px;color:var(--ink-soft);font-size:11px}\n.origin-task-detail .origin-task-overview{background:var(--bg);border-radius:14px;padding:22px}\n.origin-task-detail .origin-detail-main-fact dd{font-size:19px;line-height:1.5;letter-spacing:-.025em}\n.origin-task-detail-main>.origin-task-section h3{font-size:16px;margin:0 0 14px}\n@media(max-width:770px){\n .origin-task-layout-list .item-row{margin:0 6px 9px;padding:13px 11px}\n .origin-task-layout-list.origin-tasks-compact .item-row{display:grid;grid-template-columns:44px minmax(0,1fr);grid-template-areas:'check main' '. actions';column-gap:8px;row-gap:2px;min-height:0;padding:9px 11px 8px 6px}\n.origin-task-layout-list.origin-tasks-compact .item-row>.origin-task-select-hit{grid-area:check;margin-top:5px}\n .origin-task-layout-list:not(.origin-tasks-compact) .item-row{display:grid;grid-template-columns:44px minmax(0,1fr);grid-template-areas:'check main' '. actions';column-gap:10px;row-gap:11px;min-height:160px;padding:17px 13px}\n .origin-task-layout-list:not(.origin-tasks-compact) .item-row>.origin-task-select-hit{grid-area:check;margin-top:4px}\n .origin-task-layout-list:not(.origin-tasks-compact) .item-name{font-size:16px}\n .origin-task-detail .origin-task-overview{padding:17px 14px}\n .origin-task-detail-main>.origin-task-section{padding:18px 3px 22px}\n}\n@media(prefers-reduced-motion:reduce){.origin-task-layout-list .item-row{transition:none}}\n.origin-task-detail>.origin-reader-nav{top:0;padding-top:0;margin-top:0}\n.sheet[data-reader-kind=\"tasks\"] .sheet-body{padding-top:0}\n#editForm[data-kind=\"tasks\"] input[type=\"checkbox\"]{appearance:auto!important;width:18px!important;height:18px!important;min-width:18px!important;min-height:18px!important;max-width:18px!important;max-height:18px!important;flex:0 0 18px!important;padding:0!important}\n.origin-sheet-danger .danger-button{display:inline-flex!important;flex-direction:row!important;flex-wrap:nowrap!important;align-items:center!important;justify-content:center!important;gap:7px!important;white-space:nowrap!important;width:auto!important}\n.origin-sheet-danger .danger-button svg{flex:0 0 15px}\n"));
    mount.querySelector('style').appendChild(document.createTextNode("\n.origin-schedule-advanced-trigger{display:inline-flex;align-items:center;gap:6px;min-height:38px;padding:8px 12px;background:var(--paper);border:1px solid var(--line);border-radius:9px;color:var(--ink-soft);font-size:12px;font-weight:740}\n.origin-schedule-advanced-trigger[aria-expanded=\"true\"]{color:var(--accent-dark);background:var(--accent-bg)}\n.origin-schedule-advanced[hidden]{display:none!important}\n\n.origin-task-order-pair label{font-size:11px;color:var(--muted)}\n.origin-task-order-pair select{min-height:44px;min-width:105px;border:1px solid var(--line);border-radius:9px;padding:6px 9px;background:var(--paper);color:var(--ink);font-size:13px}\n.origin-task-inline-status{flex:0 0 auto;width:auto;min-width:108px;max-width:180px;min-height:44px;border:1px solid var(--line);border-radius:8px;padding:7px 8px;background:var(--paper);color:var(--ink);font-size:12px;font-weight:740}\n.origin-task-inline-status:focus-visible{outline:3px solid var(--accent);outline-offset:2px}\n@media(max-width:770px){.origin-task-order-pair label{flex:1 1 130px}}\n.origin-task-command>.origin-task-order-pair{display:grid;gap:8px;min-width:0}\n.origin-task-command>.origin-task-order-pair:has(>.origin-task-sort-more:not([hidden])){flex:1 1 100%}\n.origin-task-sort-primary{display:flex;align-items:center;flex-wrap:wrap;gap:8px}\n.origin-task-sort-primary>label{display:flex;align-items:center;gap:6px;white-space:nowrap}\n.origin-task-sort-primary select{min-width:96px}\n.origin-task-sort-more-toggle{display:inline-flex;align-items:center;gap:6px;justify-content:center;min-height:44px;padding:8px 12px;border:1px solid var(--line);border-radius:9px;background:var(--paper);color:var(--ink-soft);font-size:12px;font-weight:740}\n.origin-task-sort-more-toggle:hover{background:var(--accent-bg);border-color:var(--accent);color:var(--accent-dark)}\n.origin-task-sort-more-toggle:focus-visible{outline:3px solid var(--accent);outline-offset:2px}\n.origin-task-sort-more-toggle[aria-expanded=\"true\"] svg{transform:rotate(180deg)}\n.origin-task-sort-more{display:flex;flex-wrap:wrap;align-items:end;gap:10px;padding:12px;border-radius:10px;background:var(--bg);border:1px solid var(--line-soft)}\n.origin-task-sort-more[hidden]{display:none!important}\n.origin-task-sort-more>label{display:grid;gap:5px;flex:1 1 145px;min-width:0}\n.origin-task-sort-more select{width:100%;min-height:44px}\n.origin-task-sort-help{margin:0;flex:1 1 100%;color:var(--muted);font-size:11px;line-height:1.6}\n@media(max-width:770px){.origin-task-command>.origin-task-order-pair{padding-top:8px;border-top:1px solid var(--line-soft)}.origin-task-sort-primary{align-items:end}.origin-task-sort-primary>label{display:grid;gap:4px;flex:1 1 128px;min-width:0}.origin-task-sort-primary>label select{width:100%;min-width:0}.origin-task-sort-more-toggle{flex:1 1 100%}}\n"));
    mount.querySelector('style').appendChild(document.createTextNode(".origin-inbox-shortcut{display:inline-flex;align-items:center;justify-content:center}.origin-inbox-shortcut:hover{background:var(--accent-bg);color:var(--accent-dark)}"));
    mount.querySelector('style').appendChild(document.createTextNode("\n/* Origin header: primary navigation is for pages, while preferences live in one menu. */\n.origin-header-settings{position:relative;flex:0 0 auto}\n.origin-settings-toggle{display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:44px;min-width:85px;padding:8px 11px;border:1px solid var(--line);border-radius:10px;color:var(--ink-soft);background:var(--paper);font-size:12px;font-weight:760;white-space:nowrap}\n.origin-settings-toggle:hover,.origin-settings-toggle[aria-expanded=\"true\"]{color:var(--accent-dark);background:var(--accent-bg);border-color:var(--accent)}\n.origin-settings-toggle svg{width:17px;height:17px}\n.origin-settings-panel{position:absolute;z-index:50;right:0;top:calc(100% + 10px);width:min(322px,calc(100vw - 22px));max-height:calc(100dvh - 90px);overflow-y:auto;overscroll-behavior:contain;padding:18px;background:var(--paper);border:1px solid var(--line);border-radius:16px;box-shadow:0 16px 45px rgba(22,32,55,.18);color:var(--ink)}\n.origin-settings-panel[hidden]{display:none!important}\n.origin-settings-heading{display:flex;align-items:center;justify-content:space-between;gap:10px;padding-bottom:12px;margin-bottom:11px;border-bottom:1px solid var(--line)}\n.origin-settings-heading strong{font-size:15px;font-weight:800}\n.origin-settings-close{display:grid;place-items:center;width:34px;height:34px;border:1px solid var(--line);border-radius:9px;background:var(--paper);color:var(--ink-soft)}\n.origin-settings-close svg{width:16px;height:16px}\n.origin-settings-fields{display:grid;gap:13px}\n.origin-settings-field{display:flex;flex-direction:column;gap:6px;min-width:0}\n.origin-settings-label{font-size:12px;font-weight:740;color:var(--ink-soft)}\n.origin-settings-field>select,#originSettingsPanel #originColorSelect{display:block;box-sizing:border-box;width:100%;max-width:100%;height:44px;min-height:44px;margin:0;padding:8px 11px;border:1px solid var(--line);border-radius:10px;background:var(--paper);color:var(--ink);font-size:13px;font-weight:650;cursor:pointer}\n.origin-settings-mode-button{display:inline-flex;align-items:center;justify-content:center;gap:8px;width:100%;min-height:44px;padding:8px 12px;border:1px solid var(--line);border-radius:10px;background:var(--bg);color:var(--ink);font-size:13px;font-weight:740}\n.origin-settings-mode-button:hover{border-color:var(--accent);background:var(--accent-bg)}\n.origin-settings-mode-button svg{width:17px;height:17px}\n.origin-settings-notification{margin-top:14px;padding-top:13px;border-top:1px solid var(--line)}.origin-settings-notification .origin-settings-note{margin:5px 0 9px}.origin-settings-notification button+button{margin-top:8px}.origin-settings-note{font-size:11px;line-height:1.6;color:var(--muted);margin:13px 0 0}\n@media(max-width:770px){\n .origin-settings-toggle{min-width:44px;width:44px;min-height:44px;padding:0;border-color:transparent}\n .origin-settings-toggle span+span{display:none}\n .origin-settings-panel{right:0;max-height:calc(100dvh - 125px)}\n}\n\n"));
    mount.querySelector('style').appendChild(document.createTextNode("\n/* Retain critical task dates and assignees in compact mobile layouts. */\n.origin-task-collection.origin-tasks-compact .item-name{font-size:14px;line-height:1.5}\n.origin-task-collection.origin-tasks-compact .origin-task-group-toggle{min-height:44px}\n@media(max-width:770px){\n .origin-task-tools[data-mobile-advanced=\"false\"] ~ .origin-task-order-pair{display:none}\n .origin-task-tools[data-mobile-advanced=\"true\"] ~ .origin-task-order-pair{display:grid}\n}\n"));
    mount.querySelector('style').appendChild(document.createTextNode("\n/* Origin inbox: accessible centered native modal, independent from the \"Other\" tools. */\n.origin-inbox-shortcut{position:relative;display:inline-flex;align-items:center;justify-content:center}\n.origin-inbox-shortcut:hover{background:var(--accent-bg);color:var(--accent-dark)}\n.origin-inbox-badge{position:absolute;right:-3px;top:-4px;min-width:17px;height:17px;padding:0 4px;display:flex;align-items:center;justify-content:center;border-radius:999px;border:2px solid var(--paper);background:#b94056;color:#fff;font-size:11px;font-weight:850;font-variant-numeric:tabular-nums}\n.origin-inbox-badge[hidden]{display:none!important}\n.origin-inbox-dialog{box-sizing:border-box;position:fixed;inset:0;margin:auto;width:min(870px,calc(100% - 32px));max-width:none;height:min(740px,calc(100dvh - 40px));max-height:none;min-height:0;border:1px solid var(--line);border-radius:18px;padding:0;overflow:hidden;background:var(--paper);color:var(--ink);box-shadow:0 25px 85px #101a3350}\n.origin-inbox-dialog:not([open]){display:none!important}\n.origin-inbox-dialog[open]{display:flex;flex-direction:column}\n.origin-inbox-dialog::backdrop{background:rgba(14,22,39,.56);backdrop-filter:blur(3px)}\n.origin-inbox-head{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;flex:0 0 auto;padding:22px 26px 17px;border-bottom:1px solid var(--line);background:linear-gradient(130deg,var(--paper),var(--accent-bg))}\n\n.origin-inbox-head h2{font-size:26px;line-height:1.3;letter-spacing:-.04em;margin:0;color:var(--ink)}\n.origin-inbox-head p:last-child{font-size:12px;line-height:1.6;color:var(--ink-soft);margin:6px 0 0}\n.origin-inbox-close{display:grid;place-items:center;flex:0 0 40px;width:40px;height:40px;border:1px solid var(--line);border-radius:11px;background:var(--paper);color:var(--ink)}\n.origin-inbox-close:hover{border-color:var(--accent);color:var(--accent-dark)}\n.origin-inbox-filterbar{padding:13px 26px 11px;flex:0 0 auto;border-bottom:1px solid var(--line-soft)}\n.origin-inbox-main-tabs{display:flex;gap:5px;padding:4px;border-radius:12px;background:var(--bg)}\n.origin-inbox-main-tabs button{display:inline-flex;align-items:center;justify-content:center;gap:8px;flex:1;min-height:44px;border:0;border-radius:9px;background:transparent;color:var(--muted);font-size:14px;font-weight:780}\n.origin-inbox-main-tabs button[aria-selected=\"true\"]{background:var(--paper);box-shadow:0 2px 7px #11111118;color:var(--accent-dark)}\n.origin-inbox-main-tabs small{font-size:11px;font-weight:650}\n.origin-inbox-filters{display:flex;align-items:center;gap:10px;margin:12px 0 0}\n.origin-inbox-search{display:flex;align-items:center;gap:8px;flex:1;min-width:0;min-height:43px;padding:0 11px;border:1px solid var(--line);border-radius:10px;background:var(--paper);color:var(--muted)}\n.origin-inbox-search svg{width:16px;height:16px;flex:none}\n.origin-inbox-search input{min-width:0;width:100%;background:transparent;color:var(--ink);border:0;outline:0;font-size:13px}\n.origin-inbox-read-filter{display:flex;align-items:center;gap:8px;white-space:nowrap;color:var(--muted);font-size:12px}\n.origin-inbox-read-filter select{min-height:43px;max-width:120px;padding:7px 9px;border:1px solid var(--line);border-radius:10px;background:var(--paper);color:var(--ink);font-size:12px}\n.origin-inbox-genres{display:flex;gap:6px;overflow-x:auto;scrollbar-width:thin;padding:10px 0 5px}\n.origin-inbox-genres button{display:inline-flex;align-items:center;gap:6px;flex:none;min-height:35px;padding:6px 10px;border:1px solid var(--line);border-radius:999px;background:var(--paper);color:var(--ink-soft);font-size:11px;font-weight:750;white-space:nowrap}\n.origin-inbox-genres button[aria-pressed=\"true\"]{background:var(--accent-bg);border-color:var(--accent);color:var(--accent-dark)}\n.origin-inbox-genres small{font-size:11px;opacity:.75}\n.origin-inbox-genres .origin-inbox-unread-count{display:inline-flex;align-items:center;justify-content:center;min-height:19px;padding:2px 6px;border-radius:999px;background:#ad3851;color:#fff;font-size:11px;font-weight:850;line-height:1.15;font-variant-numeric:tabular-nums}\n.origin-inbox-summary{margin:0;color:var(--muted);font-size:11px;font-variant-numeric:tabular-nums}\n.origin-inbox-summary-row{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:6px 0 0;min-height:28px}\n.origin-inbox-unread-quick{flex:none;min-height:28px;padding:3px 10px;border:1px solid var(--accent);border-radius:999px;background:var(--accent-bg);color:var(--accent-dark);font-size:11px;font-weight:800}\n.origin-inbox-unread-quick[hidden]{display:none!important}\n.origin-inbox-list{flex:1 1 auto;min-height:0;overflow-y:auto;overscroll-behavior:contain;padding:6px 26px 17px;scrollbar-width:thin}\n.origin-inbox-item{display:flex;align-items:flex-start;gap:13px;padding:16px 2px;border-bottom:1px solid var(--line-soft)}\n.origin-inbox-item.is-read{opacity:.78}\n.origin-inbox-item.is-unread{border-left:3px solid #ad3851;border-radius:10px;background:var(--accent-bg);padding-left:12px;padding-right:10px;margin:6px 0}\n.origin-inbox-item.is-unread .origin-inbox-item-body>strong{font-weight:850}\n.origin-inbox-item.is-unread .origin-inbox-avatar{background:var(--paper)}\n.origin-inbox-avatar{display:grid;place-items:center;flex:0 0 38px;width:38px;height:38px;border-radius:12px;background:var(--accent-bg);color:var(--accent-dark)}\n.origin-inbox-item-body{flex:1;min-width:0}\n.origin-inbox-item-meta{display:flex;gap:7px;flex-wrap:wrap;align-items:center;margin-bottom:6px}\n.origin-inbox-label{font-size:11px;font-weight:800;color:var(--accent-dark)}\n.origin-inbox-unread{font-size:11px;font-weight:850;padding:2px 7px;border-radius:5px;background:#ad3851;color:#fff}\n.origin-inbox-item-meta time{font-size:11px;color:var(--muted);margin-left:auto}\n.origin-inbox-item-body>strong{display:block;font-size:16px;line-height:1.45;font-weight:800;overflow-wrap:anywhere;margin:0 0 7px}\n.origin-inbox-item-body>p{white-space:pre-wrap;font-size:12.5px;line-height:1.65;overflow-wrap:anywhere;color:var(--ink-soft);margin:0 0 9px}\n.origin-inbox-actions{display:flex;gap:8px;align-items:center;flex-wrap:wrap}\n.origin-inbox-actions button{display:inline-flex;align-items:center;gap:5px;min-height:34px;padding:6px 10px;border:1px solid var(--line);border-radius:8px;background:var(--paper);color:var(--ink-soft);font-size:11px;font-weight:760}\n.origin-inbox-actions .origin-inbox-open{background:var(--accent-bg);border-color:var(--accent);color:var(--accent-dark)}\n.origin-inbox-actions button:disabled{opacity:.6;border-style:dashed;cursor:wait}\n.origin-inbox-more{display:block;width:100%;min-height:43px;margin:13px 0;border:1px solid var(--line);border-radius:9px;background:var(--paper);color:var(--accent-dark);font-size:12px;font-weight:750}\n.origin-inbox-empty{display:grid;justify-items:center;gap:10px;padding:55px 15px;text-align:center;color:var(--muted)}\n.origin-inbox-empty strong{font-size:14px;color:var(--ink)}\n.origin-inbox-empty p{font-size:12px;line-height:1.6;margin:0}\n.origin-inbox-footer{display:flex;align-items:center;justify-content:space-between;gap:15px;flex:0 0 auto;padding:12px 26px;border-top:1px solid var(--line);background:var(--bg)}\n.origin-inbox-footer p{font-size:11px;line-height:1.5;color:var(--muted);margin:0}\n.origin-inbox-all-read{flex:none;min-height:38px;padding:8px 12px;border:1px solid var(--line);border-radius:9px;background:var(--paper);color:var(--accent-dark);font-size:11px;font-weight:770}\n.origin-inbox-all-read:disabled{color:var(--muted);opacity:.7;cursor:not-allowed;text-decoration:none}\n@media(max-width:620px){\n .origin-inbox-dialog{width:calc(100% - 14px);height:calc(100dvh - 14px);border-radius:14px}\n .origin-inbox-head{padding:16px 14px 13px;gap:9px}.origin-inbox-head h2{font-size:22px}\n .origin-inbox-head p:last-child{font-size:11px}\n .origin-inbox-filterbar{padding:10px 13px 8px}.origin-inbox-main-tabs button{font-size:12px;gap:5px}.origin-inbox-main-tabs small{font-size:11px}\n .origin-inbox-filters{gap:5px}.origin-inbox-read-filter{gap:4px}.origin-inbox-read-filter select{max-width:98px;padding:5px;font-size:11px}\n .origin-inbox-list{padding:5px 13px 10px}.origin-inbox-item{padding:13px 0;gap:10px}.origin-inbox-item.is-unread{padding-left:9px;padding-right:7px}\n .origin-inbox-avatar{flex-basis:31px;width:31px;height:31px}.origin-inbox-item-meta time{width:100%;margin-left:0}\n .origin-inbox-item-body>strong{font-size:15px}\n .origin-inbox-footer{flex-direction:column;align-items:stretch;gap:6px;padding:10px 13px}\n .origin-inbox-all-read{width:100%}\n}\n@media(prefers-reduced-motion:reduce){.origin-inbox-dialog *{transition:none!important;scroll-behavior:auto!important}}\n"));
    mount.querySelector('style').appendChild(document.createTextNode("\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n"));
    mount.querySelector('style').appendChild(document.createTextNode("\n\n/* Origin cross-screen command placement: one page action, matching touch affordances. */\n.heading-meta .origin-page-primary{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:118px;min-height:44px;padding:8px 16px;border:1px solid var(--accent);border-radius:10px;background:var(--accent);color:var(--on-accent);font-size:13px;font-weight:760;white-space:nowrap;cursor:pointer;transition:transform var(--origin-motion-press) ease-out}\n.heading-meta .origin-page-primary svg{width:16px;height:16px;color:currentColor}\n:where(.origin-task-summary button[data-action='task-reset'],.origin-memo-result-actions>button[data-action='memo-reset']){display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:8px 12px;border:1px solid var(--line);border-radius:10px;background:var(--paper);color:var(--accent-dark);font-size:12px;font-weight:780;text-decoration:none;cursor:pointer;white-space:nowrap;transition:background-color var(--origin-motion-fast) var(--origin-motion-ease),border-color var(--origin-motion-fast) var(--origin-motion-ease)}\n.origin-task-summary button[data-action='task-reset'],.origin-memo-result .origin-memo-result-actions>button[data-action='memo-reset']{border:1px solid var(--line);min-height:44px;padding:8px 12px;border-radius:10px;background:var(--paper);text-decoration:none}\n.focus-item .focus-name{min-height:44px;width:100%;padding:8px 6px;margin-left:-6px;border-radius:9px;transition:color var(--origin-motion-fast) var(--origin-motion-ease),background-color var(--origin-motion-fast) var(--origin-motion-ease)}\n:where(.heading-meta .origin-page-primary,.origin-task-summary button[data-action='task-reset'],.origin-memo-result-actions>button[data-action='memo-reset'],.focus-item .focus-name):focus-visible{outline:3px solid var(--accent);outline-offset:2px}\n.focus-item .focus-name:focus{outline:3px solid var(--accent);outline-offset:2px}\n@media(hover:hover) and (pointer:fine){\n .heading-meta .origin-page-primary:hover{background:var(--accent-dark);border-color:var(--accent-dark);color:var(--on-accent)}\n :where(.origin-task-summary button[data-action='task-reset'],.origin-memo-result-actions>button[data-action='memo-reset']):hover{background:var(--accent-bg);border-color:var(--accent)}\n .focus-item .focus-name:hover{color:var(--accent-dark);background:var(--hover)}\n}\n@media(max-width:770px){\n .page-heading .heading-meta:has(.origin-page-primary){flex:1 1 auto;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}\n .heading-meta .origin-page-primary{min-height:44px;max-width:100%;margin-left:auto}\n .page-heading:has(.origin-task-total)>div:first-child{flex-basis:96px}\n .page-heading:has(.origin-task-total) .heading-meta{gap:6px;flex-wrap:nowrap;white-space:nowrap}\n .heading-meta:has(.origin-task-total) .origin-page-primary{min-width:0;padding-inline:12px}\n .origin-task-summary button[data-action='task-reset'],.origin-memo-result .origin-memo-result-actions>button[data-action='memo-reset']{min-height:44px}\n}\n@media(prefers-reduced-motion:reduce){\n .heading-meta .origin-page-primary,.origin-task-summary button[data-action='task-reset'],.origin-memo-result-actions>button[data-action='memo-reset'],.focus-item .focus-name{transition-duration:0s!important;transform:none!important}\n}\n/* Cross-view action language: one consistent focus, hover and selection vocabulary. */\n:where(.text-button,.icon-button,.origin-today-shortcuts button,.origin-today-more,.tab-pills button,.origin-memo-layout button){\n transition:background-color var(--origin-motion-fast) var(--origin-motion-ease),border-color var(--origin-motion-fast) var(--origin-motion-ease),color var(--origin-motion-fast) var(--origin-motion-ease),box-shadow var(--origin-motion-fast) var(--origin-motion-ease),transform var(--origin-motion-press) ease-out;\n}\n:where(.tab-pills button,.origin-memo-layout button)[aria-pressed='true']{\n background:var(--accent-bg);color:var(--accent-dark);\n box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--accent) 33%,transparent);\n}\n@media(hover:hover) and (pointer:fine){\n :where(.text-button,.icon-button,.origin-today-shortcuts button,.origin-today-more,.tab-pills button,.origin-memo-layout button):hover:not(:disabled):not([aria-pressed='true']){\n  background:var(--hover);color:var(--ink);\n }\n :where(.origin-today-shortcuts button,.origin-today-more,.tab-pills button,.origin-memo-layout button):active:not(:disabled){transform:translateY(1px)}\n}\n@media(prefers-reduced-motion:reduce){\n :where(.text-button,.icon-button,.origin-today-shortcuts button,.origin-today-more,.tab-pills button,.origin-memo-layout button){transition-duration:0s!important;transform:none!important}\n}\n/* Origin interaction finish: restrained tactile feedback for task/schedule controls. */\n:host{--origin-motion-fast:150ms;--origin-motion-press:90ms;--origin-motion-ease:cubic-bezier(.2,.75,.3,1);--origin-motion-shadow:0 7px 18px rgba(32,46,83,.09)}\n:where(.nav-button,.primary-button,.secondary-button,.sheet-close,.origin-settings-toggle,.origin-schedule-view button,.origin-schedule-scope button,.origin-week-jump button,.origin-schedule-filter-toggle,.origin-schedule-advanced-trigger,.origin-schedule-filter-reset,.origin-jump-result,.origin-reader-nav button,.origin-schedule-global-actions button,.origin-schedule-global-more,.calendar-tools button,.origin-task-group-toggle,.weekday-add){\n cursor:pointer;\n transition:background-color var(--origin-motion-fast) var(--origin-motion-ease),border-color var(--origin-motion-fast) var(--origin-motion-ease),color var(--origin-motion-fast) var(--origin-motion-ease),box-shadow var(--origin-motion-fast) var(--origin-motion-ease),transform var(--origin-motion-press) ease-out;\n}\n/* Theme changes must never animate text against the previous background:\n   retain tactile shadow/press motion without color/background crossfades. */\n:where(.primary-button){\n transition:box-shadow var(--origin-motion-fast) var(--origin-motion-ease),transform var(--origin-motion-press) ease-out;\n}\n:where(.origin-agenda-entry,.origin-task-layout-list .item-row){\n transition:background-color var(--origin-motion-fast) var(--origin-motion-ease),border-color var(--origin-motion-fast) var(--origin-motion-ease),box-shadow var(--origin-motion-fast) var(--origin-motion-ease),transform var(--origin-motion-press) ease-out;\n}\n:where(#originScheduleSearch,#originScheduleAssignee,#originScheduleCategory,#originScheduleSort,#originScheduleFrom,#originScheduleTo,#originDateJump,.origin-settings-panel select,#editForm input,#editForm select,#editForm textarea){\n transition:background-color var(--origin-motion-fast) var(--origin-motion-ease);\n}\n.origin-schedule-scope button,.origin-schedule-global-actions button,.origin-schedule-global-more,.calendar-tools button,.origin-settings-toggle{min-height:44px}\n@media(max-width:770px){.sheet-foot button[form=\"editForm\"]{min-height:45px}}\n:where(.origin-schedule-view button,.origin-schedule-scope button)[aria-pressed=\"true\"]{\n box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--accent) 32%,transparent);\n}\n:where(.nav-button,.primary-button,.secondary-button,.sheet-close,.origin-settings-toggle,.origin-schedule-view button,.origin-schedule-scope button,.origin-week-jump button,.origin-schedule-filter-toggle,.origin-schedule-advanced-trigger,.origin-schedule-filter-reset,.origin-jump-result,.origin-reader-nav button,.origin-schedule-global-actions button,.origin-schedule-global-more,.calendar-tools button,.origin-task-group-toggle,.weekday-add,.origin-agenda-entry,.origin-schedule-global-more):active:not(:disabled){\n transform:translateY(1px) scale(.987);\n box-shadow:none;\n transition-duration:var(--origin-motion-press);\n}\n:where(button,input,select,textarea):focus-visible{\n outline:2px solid var(--accent);\n outline-offset:2px;\n}\n:where(#originScheduleSearch,#originScheduleAssignee,#originScheduleCategory,#originScheduleSort,#originScheduleFrom,#originScheduleTo,#originDateJump,.origin-settings-panel select,#editForm input,#editForm select,#editForm textarea):focus-visible{\n border-color:var(--accent);\n box-shadow:0 0 0 3px color-mix(in srgb,var(--accent) 16%,transparent);\n}\n:where(.origin-agenda-entry){cursor:pointer}\n@media(hover:hover) and (pointer:fine){\n :where(.nav-button,.origin-schedule-view button,.origin-schedule-scope button,.origin-week-jump button,.origin-reader-nav button):not([aria-pressed=\"true\"]):not(.active):hover:not(:disabled){\n  background:var(--hover);\n  color:var(--ink);\n }\n :where(.primary-button,.secondary-button,.origin-schedule-global-actions button,.origin-schedule-global-more,.calendar-tools button,.origin-schedule-filter-toggle,.origin-schedule-advanced-trigger,.origin-settings-toggle,.weekday-add):hover:not(:disabled):not(:active){\n  transform:translateY(-1px);\n  box-shadow:var(--origin-motion-shadow);\n }\n :where(.origin-agenda-entry):hover:not(:active){\n  transform:translateY(-1px);\n  box-shadow:var(--origin-motion-shadow);\n }\n .origin-task-layout-list .item-row:hover{box-shadow:0 4px 14px rgba(32,46,83,.06)}\n \n :where(.origin-schedule-filter-toggle,.origin-schedule-advanced-trigger):hover:not(:disabled){\n  border-color:var(--accent);\n  color:var(--accent-dark);\n }\n}\n@media(prefers-reduced-motion:reduce){\n :where(button,input,select,textarea,.origin-task-layout-list .item-row,.origin-schedule-global-item){\n  transition-duration:0s!important;\n  animation-duration:0.01ms!important;\n  transform:none!important;\n }\n}\n\n/* Origin memo library: context counts, visible recovery and restrained feedback. */\n.origin-memo-utility>input,.origin-memo-utility select{min-height:44px}\n.origin-memo-utility>input:focus-visible,.origin-memo-utility select:focus-visible{border-color:var(--accent);outline:2px solid var(--accent);outline-offset:2px}\n.memo-toolbar .tab-pills button,.origin-memo-filters button,.origin-memo-layout button{display:inline-flex;align-items:center;justify-content:center;gap:3px;transition:background-color var(--origin-motion-fast) var(--origin-motion-ease),border-color var(--origin-motion-fast) var(--origin-motion-ease),color var(--origin-motion-fast) var(--origin-motion-ease),box-shadow var(--origin-motion-fast) var(--origin-motion-ease),transform var(--origin-motion-press) ease-out}\n.origin-memo-count{display:inline-flex;align-items:center;justify-content:center;min-width:21px;min-height:20px;padding:1px 5px;margin-left:4px;border-radius:7px;background:var(--bg);color:var(--ink-soft);font-size:11px;font-weight:770;font-variant-numeric:tabular-nums;line-height:1.3}\n:where(.memo-toolbar .tab-pills button,.origin-memo-filters button,.origin-memo-layout button)[aria-pressed=\"true\"] .origin-memo-count{background:var(--paper);color:var(--accent-dark)}\n.origin-memo-filters button[aria-pressed=\"true\"],.memo-toolbar .tab-pills button[aria-pressed=\"true\"],.origin-memo-layout button[aria-pressed=\"true\"]{box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--accent) 38%,transparent)}\n.origin-memo-shell{transition:box-shadow var(--origin-motion-fast) var(--origin-motion-ease),border-color var(--origin-motion-fast) var(--origin-motion-ease)}\n.origin-memo-shell:focus-within{box-shadow:0 5px 17px rgba(25,43,77,.08)}\n.origin-memo-shell .memo-card p{font-size:13px;line-height:1.72}\n.origin-memo-shell .memo-card h3{line-height:1.5}\n.origin-memo-shell .origin-memo-date{font-size:11px}\n.origin-memo-shell .origin-color-dot[aria-pressed=\"true\"]{display:inline-grid;place-items:center}\n.origin-memo-shell .origin-color-dot[aria-pressed=\"true\"]::after{content:'✓';font-size:14px;line-height:1;font-weight:900;color:#233651;text-shadow:0 1px 0 #fff9}\n.memo-grid>.origin-memo-empty{grid-column:1/-1}\n.origin-memo-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;min-height:240px;padding:30px 20px;text-align:center;border:1px dashed var(--line);border-radius:15px;background:var(--paper)}\n.origin-memo-empty-icon{display:grid;place-items:center;width:50px;height:50px;border-radius:15px;background:var(--accent-bg);color:var(--accent-dark)}\n.origin-memo-empty strong{font-size:17px;line-height:1.5;color:var(--ink)}\n.origin-memo-empty p{max-width:37em;margin:0;color:var(--ink-soft);font-size:13px;line-height:1.75}\n.origin-memo-empty-actions{display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:10px;margin-top:7px}\n.origin-memo-empty-actions button{min-height:44px}\n@media(hover:hover) and (pointer:fine){.memo-toolbar .tab-pills button:not([aria-pressed=\"true\"]):hover,.origin-memo-filters button:not([aria-pressed=\"true\"]):hover,.origin-memo-layout button:not([aria-pressed=\"true\"]):hover{background:var(--hover);color:var(--ink)}.origin-memo-shell:hover{box-shadow:0 9px 26px rgba(31,50,86,.095);border-color:color-mix(in srgb,var(--accent) 39%,var(--line))}}\n@media(prefers-reduced-motion:reduce){.origin-memo-shell,.origin-memo-shell .memo-card{transition:none!important}}\n\n/* Origin ToDo: memo context, clear recovery, touch-friendly compact rows. */\n.origin-todo-main .todo-entry{gap:7px;min-width:0;padding:8px 6px;border-radius:10px;transition:background-color var(--origin-motion-fast) var(--origin-motion-ease),box-shadow var(--origin-motion-fast) var(--origin-motion-ease)}\n.origin-todo-check-hit{display:grid;place-items:center;flex:0 0 44px;width:44px;min-width:44px;min-height:44px;cursor:pointer}\n.origin-todo-check-hit>.todo-check{width:28px;height:28px;flex:0 0 28px;margin:0}\n.origin-todo-row-content{display:flex;flex:1 1 auto;flex-direction:column;align-items:stretch;gap:2px;min-width:0}\n.origin-todo-main .origin-todo-row-content>.todo-text{width:100%;flex:0 0 auto;min-height:44px;padding:8px 0;line-height:1.5;text-align:left;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;overflow-wrap:anywhere}\n.origin-todo-preview{margin:0 0 5px;color:var(--ink-soft);font-size:12.5px;line-height:1.6;min-width:0;overflow-wrap:anywhere;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}\n.origin-todo-main .todo-entry.is-complete .origin-todo-preview{color:var(--muted)}\n.origin-todo-main .todo-entry:focus-within{box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--accent) 45%,transparent)}\n.origin-todo-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;min-height:215px;padding:25px 19px;border:1px dashed var(--line);border-radius:13px;text-align:center;background:var(--paper)}\n.origin-todo-empty-icon{display:grid;place-items:center;width:46px;height:46px;flex:0 0 46px;border-radius:13px;background:var(--accent-bg);color:var(--accent-dark)}\n.origin-todo-empty strong{font-size:16px;line-height:1.5;color:var(--ink)}\n.origin-todo-empty p{font-size:13px;line-height:1.7;color:var(--ink-soft);max-width:37em;margin:0}\n.origin-todo-empty-actions{display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:9px;margin-top:6px}\n.origin-todo-empty-actions button{min-height:44px}\n@media(hover:hover) and (pointer:fine){.origin-todo-main .todo-entry:hover{background:var(--hover)}.origin-todo-main .todo-entry:hover .todo-text{color:var(--accent-dark)}}\n@media(max-width:520px){.origin-todo-main .todo-entry{gap:5px;padding:8px 0}.origin-todo-preview{font-size:12px}.origin-todo-empty{padding:23px 12px;min-height:195px}}\n@media(prefers-reduced-motion:reduce){.origin-todo-main .todo-entry{transition:none!important}}\n\n/* Existing Today priority labels and ToDo controls. */\n.origin-today-reason{display:inline-flex;align-items:center;min-height:21px;padding:2px 7px;border-radius:6px;background:var(--accent-bg);color:var(--accent-dark);font-size:11px;font-weight:780}\n.origin-today-reason[data-tone=\"late\"]{background:var(--red-bg);color:var(--red)}\n.origin-today-reason[data-tone=\"due\"]{background:var(--warn-bg);color:var(--warn)}\n.mini-todo .origin-today-todo-hit{display:grid;place-items:center;flex:0 0 44px;min-width:44px;min-height:44px;cursor:pointer}\n.mini-todo .origin-today-todo-hit .todo-check{width:22px;height:22px;flex:0 0 22px;margin:0}\n"));
    mount.querySelector('style').appendChild(document.createTextNode("\n/* Task checklist context, shared by compact and detailed rows. */\n.origin-task-progress-pill{display:inline-flex;align-items:center;flex:none;min-height:23px;padding:2px 8px;border:1px solid var(--line);border-radius:7px;background:var(--bg);color:var(--ink-soft);font-size:11px;font-weight:760;line-height:1.4;white-space:nowrap;font-variant-numeric:tabular-nums}\n.origin-task-progress-pill[data-complete=true]{background:var(--accent-bg);border-color:var(--accent);color:var(--accent-dark)}\n.origin-task-stale-badge{display:inline-flex;align-items:center;min-height:23px;flex:none;padding:2px 8px;border:1px solid color-mix(in srgb,var(--accent) 28%,var(--line));border-radius:7px;background:color-mix(in srgb,var(--accent) 7%,var(--paper));color:var(--ink-soft);font-size:11px;font-weight:760;line-height:1.4;white-space:nowrap;font-variant-numeric:tabular-nums}\n.origin-task-insight-next{display:flex;align-items:baseline;gap:9px;min-width:0;margin:0;color:var(--ink);font-size:13px;line-height:1.6;overflow-wrap:anywhere}\n.origin-task-insight-next strong{flex:none;color:var(--accent-dark);font-size:11px;font-weight:850;white-space:nowrap}\n.origin-task-insight-next span{min-width:0;overflow-wrap:anywhere}\n"));
    mount.querySelector('style').appendChild(document.createTextNode("\n/* Origin task-list write status: persist failure context, lock only writes. */\n.origin-task-write-feedback{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:0 0 10px;padding:12px 14px;border:1px solid var(--line);border-radius:11px;background:var(--accent-bg);color:var(--accent-dark);font-size:13px;line-height:1.6;font-weight:740}\n.origin-task-write-feedback[hidden]{display:none!important}\n.origin-task-write-feedback[data-state=\"error\"]{background:var(--warn-bg);border-color:var(--warn);color:var(--ink)}\n.origin-task-write-message{flex:1 1 170px;min-width:0;overflow-wrap:anywhere}\n.origin-task-write-feedback button{min-height:44px;padding:7px 12px;border:1px solid var(--line);border-radius:8px;background:var(--paper);color:var(--ink);font-size:12px;font-weight:750;cursor:pointer}\n.origin-task-write-feedback button[hidden]{display:none!important}\n.origin-task-collection[aria-busy=\"true\"] .origin-task-select-hit{cursor:wait}\n"));
    mount.querySelector('style').appendChild(document.createTextNode("\n/* Origin mounted-row selection: clear scope, stable focus, 44px touch control. */\n.origin-task-summary{flex-wrap:wrap;align-items:center;row-gap:7px}\n.origin-task-summary>span{flex:1 1 240px;min-width:0;line-height:1.6;overflow-wrap:anywhere}\n.origin-task-summary-actions{display:flex;align-items:center;justify-content:flex-end;flex-wrap:wrap;gap:7px;min-width:0}\n.origin-task-select-hint{color:var(--muted);font-size:11px;font-weight:650;line-height:1.5}\n.origin-task-summary .origin-task-select-shown{display:inline-flex;justify-content:center;align-items:center;min-height:44px;padding:9px 12px;gap:6px;border:1px solid var(--line);border-radius:9px;background:var(--paper);color:var(--ink);text-decoration:none;font-size:12px;font-weight:780;white-space:normal;touch-action:manipulation}\n.origin-task-summary .origin-task-select-shown:hover:not(:disabled){border-color:var(--accent);background:var(--accent-bg);text-decoration:none}\n.origin-task-summary .origin-task-select-shown[aria-pressed=\"true\"]{border-color:var(--accent);background:var(--accent-bg);color:var(--accent-dark)}\n.origin-task-summary .origin-task-select-shown:focus-visible{outline:2px solid var(--accent);outline-offset:2px}\n.origin-task-summary .origin-task-select-shown:disabled{opacity:.55;cursor:not-allowed}\n@media(max-width:770px){.origin-task-summary>span{flex-basis:auto}.origin-task-summary-actions{flex:0 1 auto;justify-content:flex-end;margin-inline-start:auto}.origin-task-summary .origin-task-select-shown{flex:0 1 auto}}\n"));
    mount.querySelector('style').appendChild(document.createTextNode("\n/* Origin bulk action preflight — native modal with full, scrollable task inventory. */\n.origin-bulk-review-dialog{box-sizing:border-box;position:fixed;inset:0;margin:auto;width:min(650px,calc(100% - 28px));max-width:none;max-height:min(770px,calc(100dvh - 32px));min-height:0;padding:0;border:1px solid var(--line);border-radius:17px;background:var(--paper);color:var(--ink);box-shadow:0 26px 80px rgba(14,22,39,.26);overflow:hidden}\n.origin-bulk-review-dialog:not([open]){display:none!important}\n.origin-bulk-review-dialog[open]{display:flex;flex-direction:column}\n.origin-bulk-review-dialog::backdrop{background:rgba(14,22,39,.55);backdrop-filter:blur(2px)}\n.origin-bulk-review-head{flex:0 0 auto;padding:22px 24px 17px;border-bottom:1px solid var(--line);background:linear-gradient(130deg,var(--paper),var(--accent-bg))}\n\n.origin-bulk-review-head h2{margin:0 0 8px;color:var(--ink);font-size:22px;line-height:1.35;letter-spacing:-.025em}\n.origin-bulk-review-head p:last-child{margin:0;color:var(--ink-soft);font-size:13px;line-height:1.65}\n.origin-bulk-review-body{flex:1 1 auto;min-height:0;overflow-y:auto;padding:17px 24px 18px}\n.origin-bulk-review-summary{margin:0;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}\n.origin-bulk-review-summary div{padding:12px;border:1px solid var(--line);border-radius:10px;background:var(--bg)}\n.origin-bulk-review-summary dt{margin-bottom:4px;color:var(--muted);font-size:11px;font-weight:650}\n.origin-bulk-review-summary dd{margin:0;color:var(--ink);font-weight:800;font-size:15px;overflow-wrap:anywhere}\n.origin-bulk-review-caption{margin:18px 0 9px;color:var(--ink);font-size:13px;font-weight:780}\n.origin-bulk-review-items{list-style:decimal;margin:0;padding:0 0 0 23px}\n.origin-bulk-review-items li{padding:10px 5px 10px 3px;border-bottom:1px solid var(--line-soft);color:var(--ink-soft);font-size:12px;line-height:1.5;overflow-wrap:anywhere}\n.origin-bulk-review-items li strong{display:block;font-size:13px;font-weight:740;color:var(--ink)}\n.origin-bulk-review-items li span{display:block;margin-top:3px}\n.origin-bulk-review-footer{display:flex;flex:0 0 auto;justify-content:flex-end;gap:10px;padding:14px 24px;border-top:1px solid var(--line);background:var(--paper)}\n.origin-bulk-review-footer button{min-height:44px;padding:10px 17px;border:1px solid var(--line);border-radius:9px;font-size:13px;font-weight:800;background:var(--paper);color:var(--ink);cursor:pointer}\n.origin-bulk-review-footer #originBulkReviewConfirm{background:var(--accent);border-color:var(--accent);color:var(--on-accent)}\n.origin-bulk-review-footer button:hover{filter:brightness(.97)}\n.origin-bulk-review-footer button:focus-visible{outline:2px solid var(--accent);outline-offset:3px}\n@media(max-width:620px){.origin-bulk-review-dialog{width:calc(100% - 16px);max-height:calc(100dvh - 20px);border-radius:13px}.origin-bulk-review-head{padding:17px 15px 13px}.origin-bulk-review-body{padding:13px 15px}.origin-bulk-review-summary{grid-template-columns:1fr}.origin-bulk-review-footer{padding:12px 15px}.origin-bulk-review-footer button{flex:1 1 0}}\n@media(prefers-reduced-motion:reduce){.origin-bulk-review-dialog::backdrop{backdrop-filter:none}}\n"));
    mount.querySelector('style').appendChild(document.createTextNode("\n.sheet:has(#editForm[data-kind=\"tasks\"]),.sheet:has(#editForm[data-kind=\"events\"]){width:min(780px,100%)}\n.sheet-head{align-items:center}\n.sheet-close svg{display:block;width:20px;height:20px}\n.origin-task-editor{display:grid;gap:18px}\n.origin-editor-block{min-width:0;padding:20px 21px 7px;border:1px solid var(--line);border-radius:16px;background:var(--paper)}\n.origin-editor-primary{background:color-mix(in srgb,var(--accent-bg) 24%,var(--paper))}\n.origin-editor-block-head{margin:0 0 18px;padding-bottom:12px;border-bottom:1px solid var(--line-soft)}\n.origin-editor-block-head h3{margin:0;color:var(--ink);font-size:17px;font-weight:840;letter-spacing:-.03em}\n.origin-editor-block-head p{margin:6px 0 0;font-size:12px;line-height:1.65;color:var(--ink-soft)}\n.origin-task-editor .form-field.full:first-child input{font-size:17px;font-weight:730;min-height:50px}\n.origin-task-editor .origin-task-description-input{min-height:140px}\n.origin-editor-extras .origin-template-picker{padding:12px 0 6px;border-bottom:1px solid var(--line-soft);margin-bottom:16px}\n.origin-completion-filter{display:flex;gap:4px;margin:0 0 9px;padding:3px;border:1px solid var(--line);border-radius:10px;background:var(--bg)}\n.origin-completion-filter button{flex:1 1 0;min-width:0;min-height:40px;padding:6px 8px;border:1px solid transparent;border-radius:8px;background:transparent;color:var(--ink-soft);font-size:12px;font-weight:740;white-space:nowrap}\n.origin-completion-filter button:hover{background:var(--hover)}\n.origin-completion-filter button[aria-pressed=\"true\"]{background:var(--paper);border-color:var(--accent);color:var(--accent-dark)}\n.origin-completion-filter button:focus-visible{outline:2px solid var(--accent);outline-offset:1px}\n.origin-completion-filter small{font-size:11px;font-variant-numeric:tabular-nums}\n.origin-full-search-shell .origin-completion-filter,.origin-schedule-global-results .origin-completion-filter{max-width:440px}\n.origin-full-search-shell .origin-completion-filter{margin-top:12px}\n.origin-schedule-global-results .origin-completion-filter{margin:10px 16px}\n.origin-completion-hint{margin:0;padding:18px 14px;color:var(--ink-soft);font-size:13px;line-height:1.7}\n@media(max-width:770px){.origin-completion-filter button{min-height:44px}}\n.date-segment-control-v127{--wb-ui-line:var(--line);--wb-ui-control:var(--paper);--wb-ui-ink:var(--ink-soft);--wb-ui-muted:var(--muted);--wb-ui-selected:var(--accent-bg);--wb-ui-shadow:0 0 0 3px color-mix(in srgb,var(--accent) 22%,transparent);color:var(--ink)}\n.form-field .date-segment-control-v127.date-segment-control-v127{border-radius:10px!important;min-height:46px!important;padding-block:2px!important}\n.date-segment-control-v127>input.date-segment-input-v127.date-segment-input-v127{font-weight:700!important;font-variant-numeric:tabular-nums}\n.date-segment-control-v127:focus-within{--wb-ui-line:var(--accent)}\n.date-segment-control-v127>input.date-segment-input-v127:focus{background:var(--accent-bg)!important}\n@media(max-width:770px){.origin-editor-block{padding:16px 14px 5px;border-radius:12px}}\n@media(max-width:390px){.origin-task-editor .form-grid{gap:10px}}\n@media(prefers-reduced-motion:reduce){.date-segment-control-v127{transition:none!important}}\n"));
    mount.querySelector('style').appendChild(document.createTextNode("\n/* Origin mobile board: always-visible section shortcuts for vertically stacked lanes. */\n.origin-board-lane-nav{display:none}\n@media(max-width:770px){\n .origin-board-lane-nav{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,52px),1fr));align-items:stretch;gap:5px;width:100%;min-width:0;max-width:100%;box-sizing:border-box;margin:0 0 9px;padding:3px 0}\n .origin-board-lane-nav button{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;min-width:0;min-height:44px;max-width:100%;padding:4px 1px;border:1px solid var(--line);border-radius:10px;background:var(--paper);color:var(--ink);font-size:12px;font-weight:750;line-height:1.35;cursor:pointer;overflow-wrap:anywhere}\n .origin-board-lane-nav button small{font-size:11px;font-weight:690;color:var(--muted)}\n .origin-board-lane-nav button:hover{border-color:var(--accent);background:var(--accent-bg)}\n .origin-board-lane-nav button:focus-visible{outline:2px solid var(--accent);outline-offset:2px}\n}\n"));
    mount.querySelector('style').appendChild(document.createTextNode("\n.origin-board-parent{display:block;overflow:hidden;padding-right:26px;color:var(--muted);font-size:11px;line-height:1.4;text-overflow:ellipsis;white-space:nowrap}\n/* Origin task view status: keep failures visible without a permanent badge. */\n.origin-task-view-state[hidden]{display:none!important}\n\n/* Origin work board: balanced status lanes and readable cards in both densities. */\n.origin-task-collection.origin-task-layout-board{\n display:flex;align-items:stretch;gap:12px;padding:0 0 14px;\n overflow-x:auto;overflow-y:visible;background:transparent;border:0;box-shadow:none;\n scrollbar-width:thin;scroll-snap-type:x proximity;\n}\n.origin-task-layout-board>.origin-task-group{\n flex:1 0 200px;max-width:380px;min-width:0;scroll-snap-align:start;\n border:1px solid var(--line);border-radius:16px;overflow:hidden;background:var(--bg);\n}\n.origin-task-layout-board .group-title{\n position:relative;display:flex;align-items:center;margin:0;padding:0 10px;\n min-height:44px;border:0;border-bottom:1px solid var(--line);background:var(--bg);\n}\n.origin-task-layout-board .origin-task-group-toggle{\n display:flex;align-items:center;gap:8px;width:100%;min-height:44px;\n border:0;padding:6px 2px;background:transparent;text-align:left;color:var(--ink);\n}\n.origin-task-layout-board .origin-task-group-toggle:before{\n content:\"\";flex:0 0 8px;width:8px;height:8px;border-radius:50%;background:var(--lane,var(--accent));\n}\n.origin-task-layout-board>.origin-task-group:nth-child(4n+2) .origin-task-group-toggle:before{background:var(--lane,var(--blue))}\n.origin-task-layout-board>.origin-task-group:nth-child(4n+3) .origin-task-group-toggle:before{background:var(--lane,var(--warn))}\n.origin-task-layout-board>.origin-task-group:nth-child(4n+4) .origin-task-group-toggle:before{background:var(--lane,var(--muted))}\n.origin-task-layout-board .origin-task-group-toggle strong{\n flex:1;min-width:0;font-size:14px;font-weight:820;line-height:1.45;overflow-wrap:anywhere;\n}\n.origin-task-layout-board .origin-group-count{\n min-width:27px;padding:4px 8px;border:1px solid var(--line);border-radius:100px;\n background:var(--paper);color:var(--ink-soft);font-variant-numeric:tabular-nums;text-align:center;\n}\n.origin-task-layout-board .origin-board-lane-empty{margin:0;padding:24px 10px;border:1px dashed var(--line);border-radius:10px;text-align:center;font-size:12px;line-height:1.7;color:var(--muted);background:var(--paper)}\n.origin-task-layout-board .origin-task-group-rows{display:grid;gap:8px;padding:8px}\n.origin-task-layout-board .origin-task-group-rows[hidden]{display:none!important}\n.origin-task-group.is-over{outline:2px solid var(--accent);outline-offset:-2px}\n@media(min-width:771px){.origin-task-layout-board>.origin-task-group[data-done]{flex:.7 0 164px}\n .origin-task-layout-board>[data-lane] .origin-board-card .origin-task-inline-status{width:24px;padding:3px 0;color:transparent;background:var(--paper) url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' fill='none' stroke='%2375809a' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m4 6 4 4 4-4'/%3E%3C/svg%3E\") center/14px no-repeat;appearance:none;field-sizing:fixed}\n .origin-task-layout-board .origin-task-inline-status option{color:var(--ink);background:var(--paper)}}\n.origin-lane-add{flex:none;display:grid;place-items:center;width:36px;height:40px;margin-right:-6px;padding:0;border:0;border-radius:8px;background:transparent;color:var(--ink-soft)}\n.origin-lane-add:hover{background:var(--paper);color:var(--accent-dark)}\n.origin-board-card[draggable=true]{cursor:grab}\n.origin-board-card.is-dragging{opacity:.45}\n.origin-task-select-hit[hidden]{display:none!important}\n.origin-board-card .origin-task-select-hit[hidden]+.origin-task-main{grid-column:1/-1;padding-left:6px}\n.origin-task-collection.origin-task-layout-board .origin-board-card{\n position:relative;display:grid;grid-template-columns:28px minmax(0,1fr);align-items:start;gap:2px 4px;\n min-height:0;margin:0;padding:7px 10px 6px 6px;border:1px solid var(--line);\n border-radius:10px;background:var(--paper);\n transition:border-color .15s ease,box-shadow .15s ease;\n}\n.origin-task-layout-board .origin-board-card .origin-task-select-hit{\n grid-column:1;grid-row:1;align-self:start;width:28px;min-width:28px;height:28px;margin:0;\n}\n.origin-task-layout-board .origin-board-card .task-select-check{width:18px;height:18px;flex-basis:18px}\n.origin-task-layout-board .origin-board-card .origin-task-main{grid-column:2;grid-row:1;min-width:0}\n.origin-task-layout-board .origin-board-card .item-name{\n display:flex;align-items:flex-start;width:100%;min-height:28px;max-height:none;\n padding:3px 26px 3px 0;font-size:14px;font-weight:780;line-height:1.5;color:var(--ink);\n}\n.origin-task-layout-board .origin-board-card .origin-task-title-text{\n display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;\n overflow:hidden;overflow-wrap:anywhere;min-width:0;flex:1;\n}\n.origin-task-layout-board .origin-board-card .origin-board-card-number{margin-right:6px;color:var(--muted);font-size:12px;font-weight:650;font-variant-numeric:tabular-nums}\n.origin-task-layout-board .origin-board-card .origin-task-detail-arrow{display:none}\n.origin-task-layout-board .origin-board-card .row-under{display:flex;flex-wrap:wrap;align-items:center;gap:5px 7px;margin-top:4px}\n.origin-task-layout-board .origin-board-card .row-under>.tag{display:none}\n.origin-task-layout-board .origin-board-card .origin-task-meta{font-size:11px;line-height:1.6;color:var(--muted)}\n.origin-task-layout-board .origin-board-card-foot{\n grid-column:1/-1;grid-row:2;display:flex;flex-wrap:wrap;align-items:center;gap:0 8px;min-width:0;padding-left:6px;\n}\n.origin-task-layout-board .origin-board-card-meta{\n display:flex;flex:1 1 auto;flex-wrap:wrap;align-items:center;gap:0 9px;min-width:0;\n font-size:12px;line-height:1.6;color:var(--ink-soft);\n}\n.origin-task-layout-board .origin-board-card-meta>span{max-width:100%;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}\n.origin-task-layout-board .origin-board-card-meta .origin-board-label{position:absolute;inline-size:1px;block-size:1px;overflow:clip;clip-path:inset(50%)}\n.origin-task-layout-board .origin-board-card-meta strong{font-weight:inherit}\n.origin-task-layout-board .origin-board-card-due{white-space:nowrap}\n@media(min-width:771px){.origin-task-collection.origin-task-layout-board>[data-lane] .origin-board-card-foot{column-gap:4px}.origin-task-collection.origin-task-layout-board>[data-lane] .origin-board-card-meta{column-gap:6px}.origin-task-collection.origin-task-layout-board>[data-lane] .origin-board-card-due.urgent{margin-right:-8px}.origin-task-collection.origin-task-layout-board>[data-lane] .origin-board-card .row-last{gap:1px}.origin-task-collection.origin-task-layout-board>[data-lane] .origin-board-card .row-last .primary-mini{min-width:36px;padding-inline:5px}}\n.origin-board-card-due.urgent,\n.origin-task-layout-board .origin-board-card-priority{color:var(--red);font-weight:720}\n.origin-task-layout-board .origin-board-card-meta .origin-task-stale-badge{min-height:0;padding:0;border:0;background:transparent;color:var(--muted);font-size:11px;font-weight:600}\n.origin-task-layout-board:not(.origin-tasks-compact) .origin-board-card-priority,\n.origin-task-layout-board:not(.origin-tasks-compact) .origin-board-card-checks{display:none}\n.origin-task-layout-board .origin-board-card-brief{\n display:grid;gap:8px;margin:6px 0;padding-top:8px;border-top:1px solid var(--line-soft);\n}\n.origin-task-layout-board .origin-board-card-description{\n display:-webkit-box;-webkit-line-clamp:4;-webkit-box-orient:vertical;overflow:hidden;\n margin:0;font-size:12px;line-height:1.75;color:var(--ink-soft);overflow-wrap:anywhere;\n}\n.origin-task-layout-board .origin-board-card-next{\n display:grid;gap:3px;margin:0;padding:8px 10px;border-radius:8px;\n background:var(--accent-bg);font-size:11px;line-height:1.6;color:var(--ink);\n}\n.origin-task-layout-board .origin-board-card-next strong{\n color:var(--accent-dark);font-size:11px;font-weight:820;\n}\n.origin-task-collection.origin-task-layout-board .origin-board-card .row-last{\n display:flex;flex:0 0 auto;align-items:center;gap:4px;margin-left:auto;\n}\n.origin-task-layout-board .origin-board-card .origin-task-inline-status{\n width:auto;max-width:128px;min-width:0;min-height:30px;padding:3px 4px;\n border-color:transparent;background:transparent;color:var(--ink-soft);font-size:12px;font-weight:650;\n field-sizing:content;\n}\n.origin-task-layout-board .origin-board-card .origin-task-inline-status:hover{border-color:var(--line);background:var(--bg)}\n.origin-task-collection.origin-task-layout-board .origin-board-card .row-last .origin-list-quick-edit{\n position:absolute;top:6px;right:6px;display:flex;align-items:center;justify-content:center;\n width:28px;min-width:28px;height:28px;min-height:28px;border-color:transparent!important;background:transparent!important;color:var(--muted)!important;\n}\n.origin-task-collection.origin-task-layout-board .origin-board-card .row-last .origin-list-quick-edit:hover{background:var(--accent-bg)!important;color:var(--accent-dark)!important}\n.origin-task-layout-board .origin-board-card .row-last .origin-task-edit-label{display:none}\n.origin-task-layout-board .origin-board-card .row-last .primary-mini{\n display:inline-flex;align-items:center;justify-content:center;\n min-height:30px;min-width:42px;padding:3px 8px;\n border-color:transparent;background:var(--accent-bg);color:var(--accent-dark);\n}\n/* 指で操作する端末では、押せる範囲を44px以上に保つ。 */\n@media(max-width:770px),(pointer:coarse){\n .origin-task-collection.origin-task-layout-board .origin-board-card{grid-template-columns:44px minmax(0,1fr);gap:0 2px;padding:4px 6px 4px 2px}\n .origin-task-layout-board .origin-board-card .origin-task-select-hit{width:44px;min-width:44px;height:44px}\n .origin-task-layout-board .origin-board-card .task-select-check{width:22px;height:22px;flex-basis:22px}\n .origin-task-layout-board .origin-board-card .item-name{min-height:44px;padding:11px 44px 4px 0}\n .origin-task-layout-board .origin-board-card-foot{padding-left:12px}\n .origin-task-layout-board .origin-board-card .origin-task-inline-status{min-height:44px}\n .origin-task-collection.origin-task-layout-board .origin-board-card .row-last .origin-list-quick-edit{top:2px;right:2px;width:44px;min-width:44px;height:44px;min-height:44px}\n .origin-task-layout-board .origin-board-card .row-last .primary-mini{min-height:44px;min-width:48px}\n}\n.origin-task-layout-board .origin-task-more{\n display:flex;flex-direction:column;gap:7px;align-items:stretch;padding:9px;\n}\n.origin-task-layout-board .origin-task-more button{min-height:44px}\n.origin-task-layout-board.origin-tasks-compact .origin-board-card .row-under{display:none}\n@media(hover:hover) and (pointer:fine){\n .origin-task-layout-board .origin-board-card:hover{\n  border-color:color-mix(in srgb,var(--accent) 40%,var(--line));\n  box-shadow:0 3px 10px rgba(30,40,65,.07);\n }\n .origin-task-layout-board .origin-board-card:hover .item-name{color:var(--accent-dark)}\n}\n@media(max-width:770px){\n .origin-task-collection.origin-task-layout-board{\n  display:grid;grid-template-columns:minmax(0,1fr);gap:12px;overflow:visible;\n  padding:4px 0 16px;\n }\n .origin-task-layout-board>.origin-task-group{width:100%;max-width:none;min-width:0}\n}\n@media(prefers-reduced-motion:reduce){\n .origin-task-layout-board .origin-board-card{transition:none!important}\n}\n\n/* Origin reader: move the important properties above, let content breathe. */\n.sheet[data-reader-kind=\"tasks\"]{width:min(955px,100%)}\n.origin-task-detail-canvas{\n display:flex;flex-direction:column;gap:15px;align-items:stretch;min-width:0;\n}\n.origin-task-detail-aside,.origin-task-detail-main{\n display:block;position:static;grid-column:auto;grid-row:auto;width:100%;min-width:0;\n}\n.origin-task-detail-aside .origin-task-overview{\n margin:0;padding:15px 17px;border:1px solid var(--line);\n border-radius:14px;background:var(--bg);\n}\n.origin-task-detail-aside .origin-task-facts{\n display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:0;min-width:0;margin:0;\n}\n.origin-task-detail-aside .origin-task-facts>div{\n margin:0;min-width:0;padding:7px 12px;border-right:1px solid var(--line-soft);\n}\n.origin-task-detail-aside .origin-task-facts>div:nth-child(4n){border-right:0}\n.origin-task-detail-aside .origin-task-facts dt{\n font-size:11px;line-height:1.5;color:var(--ink-soft);\n}\n.origin-task-detail-aside .origin-task-facts dd{\n font-size:13px;line-height:1.58;font-weight:780;overflow-wrap:anywhere;\n}\n.origin-task-detail-aside .origin-detail-main-fact dd{font-size:16px;letter-spacing:-.015em}\n.origin-task-detail-aside .origin-task-check-progress{\n margin:12px 12px 0;padding-top:12px;border-top:1px solid var(--line);max-width:440px;\n}\n.origin-task-detail-main>.origin-task-section{\n margin:0 0 14px;padding:21px 24px;border:1px solid var(--line);\n border-radius:13px;background:var(--paper);scroll-margin-top:76px;\n}\n.origin-task-detail-main>.origin-task-section h3{font-size:16px;margin:0 0 12px}\n.origin-task-detail-main>.origin-task-section .record-description{\n font-size:15px;line-height:1.86;\n}\n.origin-task-detail-main>.origin-task-section.origin-comments{\n border-color:color-mix(in srgb,var(--accent) 25%,var(--line));\n}\n.origin-task-detail-main .origin-workflow{margin:10px 0}\n.origin-task-detail .origin-task-last-updated{margin:14px 0 8px}\n#originCommentForm{\n margin:0 0 18px;padding:17px;\n background:color-mix(in srgb,var(--accent-bg) 17%,var(--paper));\n border-color:color-mix(in srgb,var(--accent) 25%,var(--line));\n}\n.origin-comment-history{padding-top:17px;border-top:1px solid var(--line-soft)}\n.origin-comment-history>h4{\n display:flex;gap:7px;align-items:center;margin:0 0 13px;\n font-size:13px;color:var(--ink-soft);font-weight:790;\n}\n.origin-comment-history>h4 small{font-size:11px;font-weight:660;color:var(--muted)}\n@media(max-width:770px){\n .origin-task-detail-aside .origin-task-facts{grid-template-columns:repeat(2,minmax(0,1fr))}\n .origin-task-detail-aside .origin-task-facts>div:nth-child(4n){border-right:1px solid var(--line-soft)}\n .origin-task-detail-aside .origin-task-facts>div:nth-child(2n){border-right:0}\n .origin-task-detail-main>.origin-task-section{padding:17px 15px}\n .origin-task-detail-aside .origin-task-overview{padding:12px 9px}\n}\n@media(max-width:390px){\n .origin-task-detail-main>.origin-task-section{padding:15px 12px;margin-bottom:12px}\n #originCommentForm{padding:12px;gap:10px}\n}\n"));
    document.body.appendChild(host);
    const originNoteEditor=window.WorkBoardOriginNoteEditorV671;
    const originMemoEditors=new WeakMap();
    originNoteEditor?.installStyles(mount);
    // Show the published release inside origin itself. The label is derived
    // from the shared manifest, never from a hardcoded Modern-only version.
    const release=String(window.WORK_BOARD_RELEASE_VERSION || window.WORK_BOARD_RELEASE?.version || '');
    // Date fields share one controller and stylesheet with the other displays.
    const dateStyles=document.createElement('link');
    dateStyles.rel='stylesheet';dateStyles.href='ui-date-segment-controls-v230.css?v='+release;
    mount.prepend(dateStyles);
    if (/^\d+$/.test(release)) {
      host.dataset.releaseVersion=release;
      const label=mount.querySelector('.brand-small');
      if(label) {
        label.textContent='Ver.'+release;
        label.title='現在の公開バージョン Ver.'+release;
      }
    }
    // Both the display observer and the Origin workspace own one entry handle.
    let originMessagingEntry=null;
    
'use strict';
(function(){
if(!window.WorkBoardPaletteBridge?.readSnapshot)return;

const SVG={
 file:'<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h6"/>',
 bell:'<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>',
  mail:'<rect x="3" y="5" width="18" height="14" rx="3"/><path d="m4 7 8 6 8-6"/>',
 settings:'<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l-1.8 1.8a1.7 1.7 0 0 0-1.9-.3l-.9.5V21h-2.6v-2.1l-.9-.5a1.7 1.7 0 0 0-1.9.3l-1.8-1.8a1.7 1.7 0 0 0 .3-1.9l-.5-.9H5v-2.6h2.1l.5-.9a1.7 1.7 0 0 0-.3-1.9l1.8-1.8a1.7 1.7 0 0 0 1.9.3l.9-.5V4h2.6v2.1l.9.5a1.7 1.7 0 0 0 1.9-.3l1.8 1.8a1.7 1.7 0 0 0-.3 1.9l.5.9H21v2.6h-2.1z"/>',
 home:'<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V10z"/><path d="M9 21v-8h6v8"/>',
 tasks:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M8 9h9M8 14h7"/><circle cx="6" cy="9" r=".5" fill="currentColor"/>',
 todo:'<rect x="3.5" y="4" width="17" height="17" rx="3"/><path d="m8 12 2.5 2.5L16 9"/>',
 calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18"/>',
 notes:'<path d="M5 3h11l4 4v14H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM16 3v5h4M7 12h9M7 16h9"/>',
 search:'<circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/>',
 menu:'<path d="M4 7h16M4 12h16M4 17h16"/>',
 folder:'<path d="M3 6a2 2 0 0 1 2-2h4l2 3h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
 board:'<rect x="3" y="4" width="5" height="16" rx="1.5"/><rect x="10" y="4" width="5" height="11" rx="1.5"/><rect x="17" y="4" width="4" height="7" rx="1.5"/>',
 gantt:'<path d="M4 6h8M8 12h9M12 18h8"/><path d="M3 3v18"/>',
 alert:'<path d="M12 3.5 2.5 20h19L12 3.5zM12 10v4.5M12 17.3v.2"/>',
 printer:'<path d="M7 8V3h10v5M7 17H5a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M7 14h10v7H7z"/>',
 flag:'<path d="M5 21V4h12l-2 4 2 4H5"/>',
 link:'<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
 tray:'<path d="M3 13h5l1.5 3h5L16 13h5M5 5h14l2 8v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-5z"/>',
 plus:'<path d="M12 5v14M5 12h14"/>',
 sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/>',
 moon:'<path d="M20.3 14.8A8.6 8.6 0 0 1 9.2 3.7 8.6 8.6 0 1 0 20.3 14.8z"/>',
 clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
 arrow:'<path d="M4 12h16m-6-6 6 6-6 6"/>',
 left:'<path d="m14.5 6-6 6 6 6"/>',
 right:'<path d="m9.5 6 6 6-6 6"/>',
 chevron:'<path d="m7 10 5 5 5-5"/>',
 check:'<path d="m5 12 4 4L19 6"/>',
 filter:'<path d="M4 7h16M7 12h10m-7 5h4"/>',
 columns:'<path d="M4 5h16v14H4zM10 5v14M15 5v14"/>',
 bookmark:'<path d="M6 4h12v16l-6-4.5L6 20z"/>',
 eye:'<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>',
 edit:'<path d="m5 19 4-.7 10-10.2-3.3-3.3L5.5 15zM14.5 6l3.3 3.3"/>',
 trash:'<path d="M4 7h16M9 7V4h6v3M7 7l1 14h8l1-14M10 11v6m4-6v6"/>',
 close:'<path d="M5 5l14 14M19 5 5 19"/>',
 pin:'<path d="m8 3 8 8m-1-7 5 5-4 1-4 4-1 5-2-5-5-2 4-4 1-4z"/>',
 info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v1"/>',
 more:'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
 arrowUp:'<path d="m5 15 7-7 7 7"/>',
 spark:'<path d="m12 2 2.3 7.7L22 12l-7.7 2.3L12 22l-2.3-7.7L2 12l7.7-2.3z"/>',
 layers:'<path d="m12 2 9 5-9 5-9-5 9-5zm-9 10 9 5 9-5M3 17l9 5 9-5"/>',
 external:'<path d="M14 4h6v6M20 4l-9 9M20 14v6H4V4h6"/>',
 download:'<path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/>'
};
function icon(name,size=18){return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SVG[name]||SVG.more}</svg>`}
function setIconPlaceholders(root){root.querySelectorAll('[data-icon]').forEach(el=>{el.innerHTML=icon(el.dataset.icon)})}
const $=s=>mount.querySelector(s);const esc=s=>String(s??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const dayMillis=86400000;function dayStart(d){const a=new Date(d);a.setHours(0,0,0,0);return a}function addDay(d,n){const a=dayStart(d);a.setDate(a.getDate()+n);return a}function key(d){const a=dayStart(d);return `${a.getFullYear()}-${String(a.getMonth()+1).padStart(2,'0')}-${String(a.getDate()).padStart(2,'0')}`}
function parseDay(s){const [y,m,d]=String(s||'').split('-').map(Number);return new Date(y||2026,(m||1)-1,d||1)}function shift(s,n){return key(addDay(parseDay(s),n))}
// 今日の日付。開いたまま日付が変わったときは rollOriginDay が進める。
let base=key(new Date());
const days=['日','月','火','水','木','金','土'];function dateLabel(k){if(!k)return '未設定';const d=parseDay(k);return `${d.getMonth()+1}月${d.getDate()}日（${days[d.getDay()]}）`}function rangeLabel(d){const a=monday(parseDay(d)),b=addDay(a,6);return `${a.getMonth()+1}月${a.getDate()}日 〜 ${b.getMonth()+1}月${b.getDate()}日`}
function monday(d){const x=dayStart(d);x.setDate(x.getDate()-((x.getDay()+6)%7));return x}
function originDisplayedWeekLabel(start){
 return key(start)===key(monday(new Date()))?'今週':'表示中の週';
}
function newId(){return (crypto?.randomUUID?.()||`${Date.now()}${Math.random()}`)}
mount.querySelector('style').appendChild(document.createTextNode(".origin-memo-nav{position:relative;display:flex;align-items:center}\n.origin-memo-nav-menu{display:none;position:absolute;left:100%;top:0;z-index:60;min-width:170px;padding:6px;border:1px solid var(--line);border-radius:12px;background:var(--paper);box-shadow:0 14px 34px rgba(20,31,60,.14)}\n.origin-memo-nav:not([data-memo-dismissed]):hover .origin-memo-nav-menu,.origin-memo-nav:not([data-memo-dismissed]):focus-within:not([data-pointer-focus]) .origin-memo-nav-menu{display:grid;gap:3px}\n.origin-memo-nav-menu button{min-height:44px;width:100%;text-align:left;padding:9px 12px;border:0;border-radius:8px;background:transparent;color:var(--ink);font-size:13px;font-weight:730}\n.origin-memo-nav-menu button:hover,.origin-memo-nav-menu button:focus-visible,.origin-memo-nav-menu button[aria-current=\"true\"]{background:var(--accent-bg);color:var(--accent-dark)}\n.origin-memo-header-switch{display:none}\n@media(max-width:770px){.origin-memo-header-switch{display:flex;align-items:center;gap:4px;margin-left:auto;padding:3px;border:1px solid var(--line);border-radius:10px;background:var(--paper)}\n.origin-memo-header-switch button{min-height:44px;padding:7px 9px;border:0;border-radius:8px;background:transparent;color:var(--ink-soft);font-size:11px;font-weight:760;white-space:nowrap}\n.origin-memo-header-switch button[aria-pressed=\"true\"]{background:var(--accent-bg);color:var(--accent-dark)}}"));
 const bridge=window.WorkBoardPaletteBridge;
const memoBridge=window.WorkBoardPaletteMemoBridgeV369;
let snapshot=bridge.readSnapshot();
let memoItems=memoBridge?.readSnapshot?.()||[];
let data={tasks:[],todos:[],events:[],memos:[],templates:[],knowledge:[]};
const clock=(v)=>{const d=new Date(v||0);return Number.isNaN(d.getTime())?'':String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0')};
function scheduleLocalInput(v){const d=new Date(v);return Number.isFinite(d.getTime())?key(d)+'T'+clock(d):''}
function syncSnapshot(){
 snapshot=bridge.readSnapshot();
 window.WorkBoardOriginRoleView.apply(mount.host,snapshot);
 data.templates=snapshot.templates||[];data.knowledge=snapshot.knowledge||[];
 restoreOriginTaskView();
 const user=snapshot.currentUser;
 const starts=window.WorkBoardOriginStartBridge?.readSnapshot()||{};
 const account=$('#originAccount');if(account){account.textContent=user||'未選択';account.disabled=!window.WorkBoardAccount;}
 const projectCore=window.WorkBoardProjectCore,projectById=new Map((snapshot.projects||[]).map(project=>[project.id,project]));
 data.tasks=snapshot.tasks.map(t=>({id:t.id,title:t.title,status:t.status,priority:t.priority,
   due:t.dueDate||'',dueTime:t.dueTime||'',startDate:starts[t.id]?.date||'',startRevision:starts[t.id]?.revision||0,completed:Boolean(t.completed),assignee:t.assignee===user?'自分':t.assignee,
   projectId:t.projectId||'',milestoneId:t.milestoneId||'',parentId:t.parentId||'',estimate:t.estimate||0,actual:window.WorkBoardTaskWorkLogs.hoursOf(t),actualBase:t.actual||0,number:t.number||0,fields:t.fields||{},fieldWords:projectCore.fieldWords(projectById.get(t.projectId),t.fields),fieldTags:projectCore.fieldTags(projectById.get(t.projectId),t.fields),
   completedAt:Number(t.completedAt||0),updatedBy:t.updatedBy||'',changeSummary:t.changeSummary||'',changeLabel:t.changeLabel||'',
   category:t.category,desc:t.description||'',descFormat:t.descriptionFormat||null,completedReason:t.completedReason||'',completedMemo:t.completedMemo||'',revision:t.revision,updatedAt:Number(t.updatedAt||0),createdAt:Number(t.createdAt||0),createdByMe:t.createdBy===user,watching:Boolean(window.WorkBoardTaskWatch?.isWatching(t.id)),
   pinned:t.pinned,favorite:Boolean(t.favorite),recurrence:t.recurrence||'none',recurrenceRule:t.recurrenceRule||{},hasSeries:t.hasSeries,knowledgeId:t.knowledgeId||'',requester:t.requester||'',tags:t.tags||[],checklist:t.checklist||[],history:t.history||[]}));
 data.todos=snapshot.todos.map(t=>({id:t.id,title:t.text,due:t.dueDate,later:t.hiddenUntil,done:t.completed,
   memo:t.memo||'',revision:t.revision,completedAt:Number(t.completedAt||0),updatedAt:Number(t.updatedAt||0)}));
 data.events=snapshot.schedules.map(t=>({id:t.id,title:t.title,date:key(new Date(t.startAt)),endDate:window.WorkBoardCalendarLayout.period(t)?.last||key(new Date(t.startAt)),
   time:clock(t.startAt),end:clock(t.endAt),startAt:t.startAt,endAt:t.endAt,
   assignee:t.assignee||'',category:t.category||'',relatedTaskId:t.relatedTaskId||'',
   recurrenceSeriesId:t.recurrenceSeriesId||'',location:t.location||'',desc:t.memo||'',revision:t.revision}));
 data.memos=memoItems.map(t=>({id:t.id,title:t.title,category:t.category,body:t.body||'',bodyFormat:t.bodyFormat,
   pinned:t.pinned,updated:t.updatedAt,revision:t.revision,tags:t.tags||[],paperColor:t.paperColor||'ivory'}));
}
let busy=false;

// 一度に選べる件数は、保存側の上限と同じにする。
const ORIGIN_BULK_MAX_ITEMS=window.WorkBoardOriginBulkEdit.LIMIT;
const originBulkEdit=window.WorkBoardOriginBulkEdit.create({
 mount,esc,notify,getSnapshot:()=>snapshot,getStart:id=>data.tasks.find(task=>task.id===id)?.startDate||'',
 send:(command,label)=>send(command,label),isBusy:()=>busy,dateControl:originDateControl,attachDates:attachOriginDateControls,today:()=>base,
 onChanged(ids){if(panelOpen&&panelMode==='detail'&&panelKind==='tasks'&&ids.includes(panelId))refreshDetailAfterStatusWrite('tasks',panelId,'');}
});
function openOriginBulkReview(action,target=''){
 if(busy||originBulkEdit.isOpen())return;
 if(!['tasks','project'].includes(view))return;
 if(action==='status'&&(target==='完了'||!target)){
  notify('変更先の状態を選択してください。');return;
 }
 const button={complete:'bulk-done',status:'bulk-status-apply',edit:'bulk-edit'}[action];
 if(view==='project')return originBulkEdit.open({action,target,ids:[...selectedBulk],
  onSaved(){selectedBulk.clear();bulkStatusTarget='';render()},
  onClosed(_,reason){if(reason==='changed'){syncSnapshot();render()}$('#workspace [data-action="'+button+'"]')?.focus({preventScroll:true})}});
 // Enforce mounted, expanded rows so search results that have not been
 // rendered can never be included by a stale selection.
 const visibleIds=Array.from($('#workspace .origin-task-collection')?.querySelectorAll(
  '.origin-task-group-rows:not([hidden]) [data-action="bulk-toggle"]')||[])
  .filter(box=>box.getClientRects().length).map(box=>box.dataset.id);
 const ids=visibleIds.filter(id=>selectedBulk.has(id));
 if(ids.length!==selectedBulk.size){
  notify('選択内容が変わりました。画面のタスクを確認して選び直してください。');return;
 }
 originBulkEdit.open({action,target,ids,beforeSave:captureOriginTaskBulkReturn,
  onSaved(returnAnchor){
   selectedBulk.clear();
   if(action==='status')bulkStatusTarget='';
   render();
   if(returnAnchor&&!originReturnCard('tasks',returnAnchor.id))
    revealOriginReturnCard('tasks',returnAnchor.id);
   restoreOriginTaskRowAction(returnAnchor);
  },
  onClosed(_,reason){
   if(reason==='changed'){syncSnapshot();render()}
   ($('#workspace [data-action="'+button+'"]')||$('#originTaskSelectShown'))?.focus({preventScroll:true});
  }
 });
}

// Task-list writes use the canonical bridge; this state is presentation-only.
// Keep failed selections/targets available so users can decide whether to retry.
let originTaskListWriteState='idle',originTaskListWriteMessage='';
const originTaskListWriteControls=[
 '.origin-task-collection [data-action="bulk-toggle"]',
 '.origin-task-summary [data-action="task-select-shown"]',
 '.origin-task-collection [data-action="task-inline-status"]',
 '.origin-task-collection [data-action="task-done"]',
 '.origin-task-collection [data-action="list-quick-edit"]',
 '.bulkbar [data-action="bulk-done"]',
 '.bulkbar [data-action="bulk-clear"]',
 '.bulkbar [data-action="bulk-status-apply"]',
 '.bulkbar [data-action="bulk-edit"]',
 '.bulkbar #originBulkStatus'
].join(',');
function syncOriginTaskListWriteFeedback(){
 const workspace=$('#workspace');
 if(!workspace||view!=='tasks')return;
 const region=workspace.querySelector('#originTaskWriteFeedback');
 if(region){
  const active=originTaskListWriteState!=='idle';
  region.hidden=!active;
  region.dataset.state=originTaskListWriteState;
  region.setAttribute('role',originTaskListWriteState==='error'?'alert':'status');
  region.setAttribute('aria-live',originTaskListWriteState==='error'?'assertive':'polite');
  const message=region.querySelector('.origin-task-write-message');
  if(message)message.textContent=originTaskListWriteMessage;
  const dismiss=region.querySelector('[data-action="task-write-dismiss"]');
  if(dismiss)dismiss.hidden=originTaskListWriteState!=='error';
 }
 const saving=originTaskListWriteState==='saving';
 workspace.querySelector('.origin-task-collection')?.setAttribute('aria-busy',String(saving));
 for(const control of workspace.querySelectorAll(originTaskListWriteControls)){
  if(saving){
   if(!control.disabled){control.disabled=true;control.dataset.originWriteLock='true';}
  }else if(control.dataset.originWriteLock==='true'){
   control.disabled=false;delete control.dataset.originWriteLock;
  }
 }
}
function setOriginTaskListWriteFeedback(state,message=''){
 originTaskListWriteState=state;
 originTaskListWriteMessage=message;
 syncOriginTaskListWriteFeedback();
}
function originTaskListWriteError(command,conflict=false){
 if(conflict)return 'ほかの端末でタスクが更新されています。内容を確認してから再操作してください。';
 if(command.type==='task.plan')
  return '保存できませんでした。どのタスクも変わっていません。接続状況を確認して、もう一度操作してください。';
 if(command.type==='task.bulk.complete')
  return '完了を保存できませんでした。選択は保持されています。接続状況を確認して、もう一度「まとめて完了」を押してください。';
 return '保存できませんでした。タスクは変更前の状態です。接続状況を確認してもう一度操作してください。';
}
function showEditorSaveError(message,reason='retry'){
  // Only the canonical bridge writes data; keep the draft intact.
  if(panelMode!=='edit')return;
  const region=panelKind==='events' ? $('#originScheduleError') :
    panelKind==='tasks' ? $('#originTaskError') : null;
  if(region){region.hidden=false;region.textContent=message}
  else{const error=$('#originEditorError');if(error){error.hidden=false;error.textContent=message}}
  if(reason!=='validation')showOriginSaveRecovery(reason);
}
function showOriginSaveRecovery(reason){
 const form=$('#editForm'),panel=form?.querySelector('#originSaveRecovery');
 if(!panel)return;
 panel.hidden=false;panel.dataset.reason=reason;
 const retry=panel.querySelector('[data-action="origin-save-again"]');
 // Only updates with edit-start revision checks can be retried; creates may duplicate.
 const canRetry=reason==='retry'&&Boolean(form.dataset.id)
   &&['tasks','events','memos','todos'].includes(form.dataset.kind);
 if(retry)retry.hidden=!canRetry;
 const hint=panel.querySelector('#originSaveRecoveryText');
 if(hint)hint.textContent=reason==='conflict'
   ? '別の端末の変更を自動で上書きしません。編集中の内容をコピーし、閉じてから新しい内容を確認してください。'
   : form.dataset.id
     ? '入力内容はこの画面に残っています。接続状況を確認し、再保存するか内容をコピーしてください。'
     : '登録結果が不明な場合は二重登録を防ぐため、一覧を確認してから再登録してください。編集中の内容はコピーできます。';
 requestAnimationFrame(()=>{if(panel.isConnected&&!panel.hidden)panel.scrollIntoView({block:'nearest',behavior:'instant'})});
}
function hideOriginSaveRecovery(){
 const panel=$('#editForm #originSaveRecovery');if(!panel)return;
 panel.hidden=true;delete panel.dataset.reason;
 const backup=panel.querySelector('#originDraftCopyFallback');
 if(backup){backup.hidden=true;backup.value=''}
}
function originDraftCopyText(form){
 const kindNames={tasks:'タスク',todos:'ToDo',events:'予定',memos:'業務メモ'};
 const fields={title:'件名・タイトル',status:'状態',priority:'優先度',due:'期限日',dueTime:'期限時刻',
  assignee:'担当者',category:'分類',desc:'説明',requester:'依頼者',tags:'タグ',
  done:'完了状態',memo:'補足・メモ',startAt:'開始日時',endAt:'終了日時',
  location:'場所・方法',relatedTaskId:'関連タスクID',body:'本文',paperColor:'カードの色'};
 const fd=new FormData(form);
 const lines=['Origin '+(kindNames[form.dataset.kind]||'項目')+'（編集中・未保存）'];
 for(const [name,label] of Object.entries(fields)){
   const value=fd.get(name);
   if(value!==null&&String(value).trim())lines.push(label+'：'+String(value));
 }
 if(form.dataset.kind==='tasks'){
   const checks=[...form.querySelectorAll('.origin-checkrow')].map(row=>{
     const value=row.querySelector('[name="checkText"]')?.value||'';
     if(!value.trim())return '';
     return (row.querySelector('[name="checkDone"]')?.checked?'[済] ':'[未] ')+value;
   }).filter(Boolean);
   if(checks.length)lines.push('チェックリスト：\n'+checks.join('\n'));
 }
 if(form.querySelector('[name="pinned"]'))lines.push('固定：'+(fd.has('pinned')?'はい':'いいえ'));
 return lines.join('\n');
}
async function copyOriginDraft(form){
 const backup=form.querySelector('#originDraftCopyFallback'),draft=originDraftCopyText(form);
 try{
   if(!navigator.clipboard?.writeText)throw new Error('clipboard unavailable');
   await navigator.clipboard.writeText(draft);
   notify('編集中の内容をコピーしました。貼り付け先にご注意ください。');
 }catch(error){
   // Keep the text selectable if clipboard permission is denied.
   if(!backup||!form.isConnected)return;
   backup.hidden=false;backup.value=draft;backup.focus({preventScroll:true});backup.select();
   notify('自動コピーできませんでした。表示した内容を選択してコピーしてください。');
 }
}
// 移す先のプロジェクトに無い状態があるときは、移し先を選んでもらってから同じ操作をやり直す。
async function dispatchWithStatusChoice(command){
 const result=await bridge.dispatch(command);
 if(result?.error!=='status-required'||!result.choices)return result;
 const statusMap=await originProjects.askStatus(result);
 return statusMap?bridge.dispatch({...command,statusMap}):{ok:false,error:'cancelled'};
}
// 一覧から変えられる項目だけの変更なら、変える前へ戻せる。件名や本文も直したときは、消えると困るため出さない。
const ORIGIN_PLAN_KEYS=['status','priority','category','assignee','dueDate','dueTime','startDate','projectId','milestoneId','parentId'];
function originTaskPlanView(id){
 const task=snapshot.tasks.find(item=>item.id===id);
 return task&&!task.completed?{...task,startDate:findItem('tasks',id)?.startDate||''}:null;
}
function offerOriginTaskUndo(label,before){
 const after=originTaskPlanView(before.id),changed=(key)=>JSON.stringify(before[key]??'')!==JSON.stringify(after[key]??'');
 if(!after||['title','description','descriptionFormat','requester','tags','checklist','recurrence','recurrenceRule','pinned','estimate','fields'].some(changed))return;
 const keys=ORIGIN_PLAN_KEYS.filter(changed);
 if(keys.length)originBulkEdit.show(label,[before],[{id:before.id,patch:Object.fromEntries(keys.map(key=>[key,after[key]]))}]);
}
// 登録したタスクは、条件や画面によっては見えない。どこからでもすぐ開けるようにする。
function offerOriginOpen(label,id){
 const task=findItem('tasks',id);if(!task)return;
 const hidden=view==='tasks'&&!taskVisible().some(item=>item.id===id);
 originUndo.show(hidden?`${label}。いまの表示条件では一覧に出ません`:label,()=>{detailTrail=[];panelReturnSearch=null;panelReturnAnchor=null;scheduleGlobalReturn=null;panelShow('tasks',id,false)},'開く');
}
async function send(command,label,{close=false,returnToTask=false}={}){
 if(busy)return false;
 const completing=command.type==='task.complete'||command.type==='task.bulk.complete'
   ||(command.type==='task.update'&&command.status==='完了')
   ||(command.type==='task.status'&&command.status==='完了')
   ||command.changes?.status==='完了';
 // 完了のお知らせで「元に戻す」を使えるよう、変える前の内容を控える。
 const beforeDone=completing?(command.items?.map(item=>item.id)||[command.id]).map(id=>snapshot.tasks.find(task=>task.id===id)).filter(task=>task&&!task.completed):[];
 if(completing){
   const ids=command.items?.map(item=>item.id)||[command.id];
   const guard=window.WorkBoardCompletionGuardV149;
   if(!guard||ids.some(id=>guard.guardCompletion(id,{silent:true}))){
     notify('未完了の前提タスク、または前提情報の通信状態を確認してください。');return false;
   }
 }
 // 期限を延ばしたら、このタスクを待つタスクもずらすかを保存のあとに尋ねる。
 const beforeDue=command.type==='task.update'||(command.type==='task.plan'&&command.source!=='undo')?(command.items?.map(item=>item.id)||[command.id]).map(id=>findItem('tasks',id)).filter(Boolean).map(({id,due})=>({id,due})):[];
 // 1件だけの変更も、直後に「元に戻す」を出す。
 const beforeEdit=['task.update','task.status'].includes(command.type)&&!completing?originTaskPlanView(command.id):null;
 const undoPlan=originUndo.planFor(command);
 const taskListWrite=view==='tasks'&&!panelOpen
  &&['task.status','task.complete','task.reopen','task.plan','task.bulk.complete'].includes(command.type);
 busy=true;
 if(taskListWrite){
  const count=command.items?.length||1;
  const text=command.type==='task.bulk.complete'?count+'件の完了を保存中…':
    command.type==='task.plan'?count+'件の変更を保存中…':'タスクを保存中…';
  setOriginTaskListWriteFeedback('saving',text+' ほかの更新操作は完了後に行えます。');
 }
 const savingPanel=Boolean((close||returnToTask)&&panelOpen&&panelMode==='edit');
 const returnToMessaging=savingPanel&&$('#editForm')?.dataset.messagingSource==='true';
 const todoReturn=close&&savingPanel&&['todo.update','todo.delete'].includes(command.type)&&!panelReturnSearch
   ?captureOriginTodoListReturn(command.id):null;
 const beforeTodo=todoReturn?data.todos.find(item=>item.id===command.id):null;
 const previousScheduleDate=command.type==='schedule.update'&&view==='calendar'
   ?data.events.find(event=>event.id===command.id)?.date||'':'';
 if(savingPanel)markOriginEditorSaving(true,command);
 // Create from a message: the board asks the messaging server for record ids
 // that already carry the source link, after its own checks and confirmations.
 // A retried save reuses the same request, so it receives the same ids.
 // Record links are deferred (first release): unless explicitly enabled, a create
 // from a message is an ordinary create, with no reservation, prompt or notice.
 const createFromMessage=returnToMessaging&&['task.create','schedule.create','schedule.batch'].includes(command.type);
 const linkType=createFromMessage&&originRecordLinksEnabled()?{'task.create':'task','schedule.create':'schedule','schedule.batch':'schedule'}[command.type]:null;
 const dispatched=linkType&&typeof originMessagingEntry?.reserveRecordIds==='function'
   ?{...command,reserveRecordIds:count=>originMessagingEntry.reserveRecordIds({roomId:snapshot.roomId,type:linkType,count})}:command;
 try{
   const result=command.type==='comment.reaction'
     ?await window.WorkBoardOriginCommentBridge?.dispatch(command):command.type.startsWith('memo.')
     ? await memoBridge?.dispatch?.(command) : await dispatchWithStatusChoice(dispatched);
   if(result?.ok){
     let linkNotice='';
     if(command.documentId)originProjects.documents.taskCreated(command.documentId,result.id);
     if(createFromMessage)originMessagingEntry?.finishRecordDraft?.();
     if(linkType){
       if(result.linkStatus!=='linked')linkNotice=label+'。元メッセージへのリンクは付けずに保存しました。';
     }
     if(command.type.startsWith('task.')&&command.startDate!==undefined){
       const latest=bridge.readSnapshot().tasks.find(x=>x.id===result.id);
       const starts=window.WorkBoardOriginStartBridge;
       const previous=starts?.readSnapshot()?.[result.id];
       if((previous?.date||'')!==command.startDate){
         const saved=await starts?.save({id:result.id,date:command.startDate,revision:command.startRevision,ownerRoom:command.ownerRoom,ownerUser:command.ownerUser});
         if(!saved?.ok){
           const form=$('#editForm');if(form){form.dataset.id=result.id;form.dataset.revision=String(latest?.revision||0);panelId=result.id;}
           showEditorSaveError('タスク本体は保存しましたが、開始日を保存できませんでした。入力内容を保持しています。開始日を確認して再保存してください。','retry');
           notify('タスク本体は保存済みです。開始日の保存を確認してください。');return false;
         }
       }
     }
     if(returnToTask&&originTaskScheduleSource){
       syncSnapshot();render();
       const returned=restoreOriginTaskFromSchedule(true);
       notify(label+(returned?'。元のタスク詳細に戻りました。':'。元のタスクは参照できません。'));
       return true;
     }
     // Restore focus after the canonical repaint: rendering replaces the old row.
     const returning=close&&panelOpen?{kind:panelKind,id:panelId||result.id||'',created:!panelId}:null;
     if(close)closePanel(true,false);
     // Carry the successful editor's local day into the canonical repaint.
     // The same snapshot repaint still precedes every focus restoration.
     if(command.type.startsWith('schedule.')){
       const movedDate=String(command.values?.startAt||'').slice(0,10);
       originScheduleMoveNotice=command.type==='schedule.update'&&!command.dragged
         &&previousScheduleDate&&/^\d{4}-\d{2}-\d{2}$/.test(movedDate)
         &&movedDate!==previousScheduleDate
         ?{id:command.id,date:movedDate,title:command.values.title}:null;
     }
     if(taskListWrite)setOriginTaskListWriteFeedback('idle');
     syncSnapshot();render();
     if(returning){
       // Search matches and history position may change even when the status
       // stays the same (for example, changing a title removes a query result).
       const sameBucket=beforeTodo&&beforeTodo.done===command.completed;
       const restoredTodo=todoReturn&&(command.type==='todo.delete'
         ?restoreOriginTodoListReturn(todoReturn,{action:'list-quick-edit'})
         :restoreOriginTodoListReturn(todoReturn,{
           sameItem:Boolean(sameBucket),action:sameBucket?'list-quick-edit':'todo-check'
         }));
       if(restoredTodo){
         panelReturnAnchor=null;panelReturnSearch=null;scheduleGlobalReturn=null;
       }else restorePanelReturnPosition(returning.kind,returning.id,returning.created);
     }
     if(returnToMessaging)void originMessagingEntry?.resume();
     notify(linkNotice||label);
     if(beforeDone.length)originBulkEdit.completed(beforeDone);
     else if(command.type==='task.create'&&close&&!linkNotice)offerOriginOpen(label,result.id);
     else if(beforeEdit)offerOriginTaskUndo(label,beforeEdit);
     else if(undoPlan&&!linkNotice)originUndo.offer(label,undoPlan);
     if(beforeDue.length)setTimeout(()=>void originProjects.offerShift(beforeDue));
     return true;
   }
   if(result?.error==='cancelled'||result?.pending){
     if(taskListWrite&&result?.pending)
       setOriginTaskListWriteFeedback('error','処理結果が確定していません。再送信する前に最新のタスクを確認してください。');
     else if(taskListWrite)setOriginTaskListWriteFeedback('idle');
     return false;
   }
   const conflict=['revision-or-state-mismatch','revision-or-relation-mismatch','conflict','owner-mismatch','not-found','remote-content-changed'].includes(result?.error);
   const todoInvalid=command.type.startsWith('todo.')&&result?.error==='invalid-input';
   const scheduleInvalid=command.type.startsWith('schedule.')&&result?.error==='invalid-input';
   const msg=result?.error==='origin-link-unavailable'
     ? '元メッセージへのリンクを付けられないため、保存を中止しました。入力内容は保持されています。接続を確認して、もう一度保存してください。'
     : conflict
     ? '他端末で変更されました。入力内容を保持しています。最新の内容を確認してください。'
     : todoInvalid
       ? result.field==='memo'
         ? `ToDoの補足メモは${snapshot.todoMemoMaxLength}文字以内で入力してください。`
         : result.reason==='required'
           ? 'ToDoの内容を入力してください。'
           : `ToDoは${snapshot.todoTitleMaxLength}文字以内で入力してください。`
       : scheduleInvalid
         ? '予定を保存できませんでした。担当者・分類・関連タスクなどの入力を確認してください。入力内容は保持されています。'
         : '保存できませんでした。入力内容は保持されています。';
   const validation=todoInvalid||scheduleInvalid||['invalid-input','invalid-category','invalid-tags'].includes(result?.error);
   const editableWrite=/\.(create|update)$/.test(command.type);
   showEditorSaveError(msg,conflict?'conflict':!editableWrite||validation?'validation':'retry');
   if(taskListWrite)setOriginTaskListWriteFeedback('error',originTaskListWriteError(command,conflict));
   if(todoInvalid&&panelMode==='edit'){
     const form=$('#editForm'),field=result.field==='memo'?'memo':'title';
     requestAnimationFrame(()=>{if(form?.isConnected&&panelMode==='edit')markOriginInvalidField(form,field,msg)});
   }
   notify(msg);
   return false;
 }catch(error){
   console.error('origin command failed',error);
   const message='通信・保存に失敗しました。入力内容を保持しています。接続状態を確認してください。';
   showEditorSaveError(message);notify(message);
   if(taskListWrite)setOriginTaskListWriteFeedback('error',originTaskListWriteError(command));
   return false;
 }
 finally{busy=false;if(savingPanel)markOriginEditorSaving(false)}
}
let originStickyMemoModeV659='business', originStickyControllerV659=null;
function originMemoReadV660(){return window.WorkBoardPersonalStickyStoreV659?.readMemoChoice?.(snapshot.currentUser)||'business';}
function originMemoSaveV660(){window.WorkBoardPersonalStickyStoreV659?.saveMemoChoice?.(snapshot.currentUser,originStickyMemoModeV659);}
originStickyMemoModeV659=originMemoReadV660();
let originMemoIdentityV660=String(snapshot.roomId||'')+'\u0000'+String(snapshot.currentUser||'');
let taskSearchOpen=false,memoColorFilter='all',memoQuery='',memoSort='updated',memoLayout=window.innerWidth<=420?'list':'cards',memoVisibleLimit=24,memoComposing=false,scheduleView='week',scheduleAssignee='all',scheduleQuery='',scheduleComposing=false,scheduleFiltersOpen=false,scheduleSearchScope='week',scheduleAdvancedOpen=false,scheduleSearchLimit=30,scheduleCategory='all',scheduleDateFrom='',scheduleDateTo='',scheduleSearchSort='upcoming',quickTodoDraft='',todoCompletedOpen=false,todoSearchOpen=false,todoSearchHistory=false,todoQuery='',todoComposing=false,taskQuery='',taskSortMode='due',taskSortDirection='asc',taskSortSecondary='priority',taskSecondaryDirection='asc',taskSortAdvancedOpen=false,taskDensity='compact',taskComposing=false,taskAdvancedOpen=false,memoAdvancedOpen=false;
let view='today',selectedDay=base,taskFilter='active',taskGrouping='deadline',taskCollapsedGroups=new Set(),taskVisibleLimits=new Map(),memoFilter='all',selectedBulk=new Set(),bulkStatusTarget='',toastTimer=0,previousSnapshot=null,panelOpen=false,panelDirty=false,searchQuery='',searchKind='all',searchComposing=false;
// Detailed search is an Origin-only route that preserves the six main tabs.
let originFullSearchQuery='',originFullSearchReturn='today',originFullSearchLimit=30,originFullSearchSort='relevance',originFullSearchComposing=false;
// 完了区分. Every search starts with unfinished work; finished records appear only on request.
let searchCompletion='open',scheduleCompletion='open';
const COMPLETION_CHOICES=['open','done','all'];
let theme='light';
const phone=()=>window.WorkBoardOriginPhone.isPhone();
const viewDefs=[['today','今日','home'],['tasks','タスク','tasks'],['todos','ToDo','todo'],['calendar','予定','calendar'],['notes','メモ','notes'],['tools','その他','more']];
function nav(){
 const desktop=$('#desktopNav'),mobile=$('#mobileNav');
 // Navigation depends on view only, not every synced task/memo record.
 // Avoid replacing focused menu buttons on every canonical snapshot refresh.
 if(desktop?.dataset.activeRoute===view&&mobile?.dataset.activeRoute===view&&desktop?.dataset.memoMode===originStickyMemoModeV659)return;
 const button=([id,label,ic],name,size)=>`<button type="button" data-route="${id}" class="${name}${view===id?'active':''}" ${view===id?'aria-current="page"':''}>${icon(ic,size)}<span>${label}</span></button>`;
 if(desktop){
   desktop.innerHTML=viewDefs.map(item=>button(item,'nav-button ',17)).join('');desktop.dataset.activeRoute=view;desktop.dataset.memoMode=originStickyMemoModeV659;
   const noteButton=desktop.querySelector('[data-route="notes"]');
   if(noteButton){
     const group=document.createElement('div');group.className='origin-memo-nav';
     noteButton.replaceWith(group);group.append(noteButton);
     const menu=document.createElement('div');menu.className='origin-memo-nav-menu';
     menu.setAttribute('role','group');menu.setAttribute('aria-label','メモの種類');
     for(const [mode,label] of [['business','業務メモ'],['personal','個人付箋']]){
       const choice=document.createElement('button');choice.type='button';
       choice.dataset.memoNavMode=mode;choice.textContent=label;
       choice.setAttribute('aria-current',String(originStickyMemoModeV659===mode));menu.append(choice);
     }
     group.append(menu);
     // Pointer focus must not pin a hovered submenu after the pointer leaves.
     // Preserve focus-within for keyboard traversal, without blurring the tab.
     group.addEventListener('pointerdown',()=>{group.dataset.pointerFocus='true'});
     group.addEventListener('pointerenter',()=>{delete group.dataset.memoDismissed});
     group.addEventListener('keydown',event=>{
       if(event.key==='Escape'||event.isComposing)return;
       delete group.dataset.pointerFocus;
       delete group.dataset.memoDismissed;
     });
     group.addEventListener('focusin',event=>{
       if(event.relatedTarget&&!group.contains(event.relatedTarget))delete group.dataset.memoDismissed;
     });
     group.addEventListener('focusout',event=>{
       if(!group.contains(event.relatedTarget))delete group.dataset.pointerFocus;
     });
   }
 }
 // スマホの下の帯は、毎日使う4つと「メニュー」。ほかの画面はメニューの中から開く。
 if(mobile){
  const shown=viewDefs.slice(0,4),index=shown.findIndex(([id])=>id===view);
  mobile.innerHTML=shown.map(item=>button(item,'',22)).join('')+`<button type="button" id="sideToggle" class="${index<0?'active':''}" ${index<0?'aria-current="page"':''} data-action="side-toggle" aria-expanded="false" aria-controls="sideNav">${icon('menu',22)}<span>メニュー</span></button>`;
  mobile.style.setProperty('--tab',index<0?4:index);mobile.dataset.activeRoute=view;
 }
}
function dismissOriginMemoNav(){
 const group=$('#desktopNav .origin-memo-nav'),menu=group?.querySelector('.origin-memo-nav-menu');
 if(!menu?.getClientRects().length)return false;
 const moveFocus=group.contains(mount.activeElement);
 group.dataset.memoDismissed='true';
 if(moveFocus)group.querySelector('[data-route="notes"]')?.focus({preventScroll:true});
 return true;
}
// 選んだ画面の色（color-themes-v329.css）を、Originの色へ反映する。
function syncOriginColorTheme(){
 const root=document.documentElement;
 const selected=root.dataset.wbColorTheme||'default';
 const mode=root.dataset.wbColorMode||'light';
 const field=$('#originColorSelect');
 if(field&&Array.from(field.options).some(option=>option.value===selected))field.value=selected;
 const surfaceVars=[['--bg','--wb-theme-page'],['--paper','--wb-theme-surface'],
  ['--sidebar','--wb-theme-surface'],['--ink','--wb-theme-ink'],
  ['--muted','--wb-theme-muted'],['--line','--wb-theme-line']];
 const names=['--accent','--accent-dark','--accent-bg','--on-accent',...surfaceVars.map(pair=>pair[0])];
 if(selected==='default'){for(const name of names)host.style.removeProperty(name);return}
 const css=getComputedStyle(root),shade=css.getPropertyValue('--wb-theme-accent').trim();
 if(!/^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(shade))return;
 host.style.setProperty('--accent',shade);
 host.style.setProperty('--accent-dark',shade);
 host.style.setProperty('--accent-bg','color-mix(in srgb, '+shade+' 10%, var(--paper))');
 const hex=shade.slice(1);
 const parts=hex.length===3?hex.split('').map(ch=>ch+ch):[hex.slice(0,2),hex.slice(2,4),hex.slice(4,6)];
 const channels=parts.map(ch=>parseInt(ch,16)/255)
   .map(value=>value<=0.04045?value/12.92:((value+0.055)/1.055)**2.4);
 const luminance=.2126*channels[0]+.7152*channels[1]+.0722*channels[2];
 host.style.setProperty('--on-accent',luminance>=.179?'#000000':'#ffffff');
 for(const [local,shared] of surfaceVars){
  const value=css.getPropertyValue(shared).trim();
  if(mode===theme&&/^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(value))host.style.setProperty(local,value);
  else host.style.removeProperty(local);
 }
}
// color-themes-v329 owns the saved light/dark choice; Origin only presents it.
function selectOriginColorMode(){
 const mode=window.WorkBoardColorThemes?.readMode()||document.documentElement.dataset.wbColorMode;
 if(mode==='dark'||mode==='light'){theme=mode;initTheme()}
 syncOriginColorTheme();
}
function initTheme(){host.dataset.theme=theme;const toggle=$('#themeBtn');toggle.innerHTML=icon(theme==='dark'?'sun':'moon',17)+'<span>'+(theme==='dark'?'ライトに切り替え':'ダークに切り替え')+'</span>';toggle.title=theme==='dark'?'ライトテーマへ':'ダークテーマへ';toggle.setAttribute('aria-pressed',String(theme==='dark'))}
function empty(text,desc='新規作成から登録できます。'){return `<div class="empty">${icon('layers',28)}<strong>${esc(text)}</strong><p>${esc(desc)}</p></div>`}
const activeTasks=()=>data.tasks.filter(x=>!x.completed&&(!x.startDate||x.startDate<=base));function dueState(d){return !d?'':d<base?'overdue':d===base?'today':''}
// Seven full days without updates. Presentation only; never writes task data.
function originTaskStaleDays(task){
 if(task.completed)return 0;
 const updated=Number(task.updatedAt||task.createdAt||0);
 if(!Number.isFinite(updated)||updated<=0)return 0;
 const days=Math.floor((Date.now()-updated)/86400000);
 return days>=7?days:0;
}
function taskSort(a,b){const rank={'緊急':-1,'高':0,'中':1,'低':2};return (a.due||'9999').localeCompare(b.due||'9999')||(rank[a.priority]??9)-(rank[b.priority]??9)}
function humanDue(k){if(!k)return '期限なし';if(k===base)return '今日';if(k===shift(base,1))return '明日';if(k===shift(base,-1))return '昨日';return dateLabel(k).replace(/（.*）/,'')}
// 状態そのものは行の選択欄で分かるので、ここでは期限と予約の注意だけを札にする。
function taskTag(t){if(!t.completed&&t.startDate>base)return `<span class="tag med">予約 · ${esc(t.startDate)}</span>`;if(t.completed)return `<span class="tag done">完了</span>`;if(t.due&&t.due<base)return `<span class="tag overdue">期限超過</span>`;if(t.due===base)return `<span class="tag today">今日まで</span>`;return ''}
// short は、スマホの上の帯に出す短い題名と、その下の1行。
function head(title,desc='',right='',short=null){return `<div class="page-heading"><div><h1${short?` data-phone-title="${esc(short[0])}" data-phone-sub="${esc(short[1])}"`:''}>${title}</h1>${desc?`<p class="page-desc">${desc}</p>`:''}</div>${right?`<div class="heading-meta">${right}</div>`:''}</div>`}
// Keep transient UI positions in memory only; never use localStorage or
// encode Origin presentation state into shared records.
const viewScrollPositions=Object.create(null);
function captureOriginFocus(){
 const active=mount.activeElement;
 if(!active)return null;
 const scope=active.closest('#workspace')?'workspace':
   active.closest('#desktopNav')?'desktopNav':
   active.closest('#sideProjects')?'sideProjects':
   active.closest('#mobileNav')?'mobileNav':'';
 if(!scope||active.matches('[data-form="quick-todo"] [name="title"]'))return null;
 const metadata={scope,id:active.id||'',name:active.getAttribute('name')||'',
   action:active.dataset.action||'',itemId:active.dataset.id||'',memoMode:active.dataset.memoHeaderMode||'',
   kind:active.dataset.kind||'',value:active.dataset.value||'',
   status:active.dataset.status||'',route:active.dataset.route||'',date:active.dataset.date||''};
 if(typeof active.selectionStart==='number')metadata.selection=[active.selectionStart,active.selectionEnd];
 return metadata;
}
function restoreOriginFocus(metadata){
 if(!metadata)return;
 const container=$('#'+metadata.scope);
 if(!container)return;
 const all=Array.from(container.querySelectorAll('button,input,select,textarea,#originTasksHeading,#workImportResult'));
 let target=null;
 if(metadata.id)target=all.find(el=>el.id===metadata.id);
 if(!target&&metadata.route)target=all.find(el=>el.dataset.route===metadata.route);
 if(!target&&metadata.memoMode)target=all.find(el=>el.dataset.memoHeaderMode===metadata.memoMode);
 if(!target&&metadata.action)target=all.find(el=>
   el.dataset.action===metadata.action
   &&(el.dataset.id||'')===metadata.itemId
   &&(el.dataset.kind||'')===metadata.kind
   &&(el.dataset.value||'')===metadata.value
   &&(el.dataset.status||'')===metadata.status
   &&(el.dataset.date||'')===metadata.date);
 if(!target&&metadata.scope==='workspace'&&metadata.action==='todo-check'){
   target=container.querySelector('.origin-todo-list [data-action="todo-check"]')
     ||container.querySelector('.origin-todo-archive-toggle');
 }
 if(!target&&metadata.scope==='workspace'&&(metadata.action==='bulk-toggle'||phone()&&metadata.action==='open'&&metadata.kind==='tasks')){
   // A changed task may leave the active filter after a remote completion.
   target=container.querySelector('.origin-task-collection [data-action="bulk-toggle"]')
     ||container.querySelector(phone()?'.origin-task-collection .item-name':'#originTaskQuery');
 }
 if(!target&&metadata.scope==='workspace'&&metadata.action==='memo-color'){
   // Keep keyboard operation possible when a memo leaves the color filter.
   target=container.querySelector('.origin-memo-shell .memo-card[data-id]')
     ||container.querySelector('.origin-memo-filters [aria-pressed="true"]');
 }
 if(!target||target.disabled||!target.getClientRects().length)return;
 target.focus({preventScroll:true});
 if(metadata.selection&&typeof target.setSelectionRange==='function'){
   try{target.setSelectionRange(...metadata.selection)}catch{}
 }
}
// Preserve the actual task being read during task presentation changes.
function captureOriginTaskViewAnchor(){
 if(view!=='tasks'||panelOpen)return null;
 const collection=$('#workspace .origin-task-collection');
 if(!collection)return null;
 const headerBottom=Math.max(0,$('.header')?.getBoundingClientRect().bottom||0);
 const guide=Math.max(headerBottom+52,Math.min(210,window.innerHeight*.24));
 const cards=Array.from(collection.querySelectorAll('.item-name[data-action="open"][data-kind="tasks"]'))
  .filter(card=>card.getClientRects().length)
  .map(card=>({card,row:card.closest('.item-row')}))
  .filter(item=>item.row&&item.row.getBoundingClientRect().bottom>headerBottom
    &&item.row.getBoundingClientRect().top<window.innerHeight);
 const current=cards.sort((a,b)=>Math.abs(a.row.getBoundingClientRect().top-guide)
   -Math.abs(b.row.getBoundingClientRect().top-guide))[0];
 return current?{id:current.card.dataset.id,top:current.row.getBoundingClientRect().top,
   user:snapshot.currentUser,room:snapshot.roomId}:null;
}
function restoreOriginTaskViewAnchor(anchor){
 if(!anchor||view!=='tasks'||panelOpen
   ||anchor.user!==snapshot.currentUser||anchor.room!==snapshot.roomId)return;
 // Reuse the existing detail-return revealer for collapsed and paginated groups.
 const card=revealOriginReturnCard('tasks',anchor.id);
 const row=originReturnRow('tasks',card);
 if(!row)return;
 const max=Math.max(0,document.documentElement.scrollHeight-window.innerHeight);
 const target=window.scrollY+row.getBoundingClientRect().top-anchor.top;
 window.scrollTo({top:Math.max(0,Math.min(max,target)),behavior:'instant'});
 // A desktop board can place the same card outside its horizontal viewport.
 const board=row.closest('.origin-task-layout-board');
 if(board){
  const frame=board.getBoundingClientRect(),bounds=row.getBoundingClientRect();
  if(bounds.left<frame.left||bounds.right>frame.right)
   row.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
 }
}
// A filter can remove the current task from the result set. Prefer the nearest
// surviving item from the previous ordering, then the first new result.
function originTaskFilterReturnAnchor(anchor,previousIds){
 const ids=taskVisible().map(task=>task.id);
 if(!ids.length)return {...anchor,empty:true};
 if(ids.includes(anchor.id))return anchor;
 const remaining=new Set(ids),index=previousIds.indexOf(anchor.id);
 let candidate='';
 if(index>=0)for(let step=1;step<previousIds.length;step++){
  const following=previousIds[index+step],preceding=previousIds[index-step];
  if(following&&remaining.has(following)){candidate=following;break;}
  if(preceding&&remaining.has(preceding)){candidate=preceding;break;}
 }
 return {...anchor,id:candidate||ids[0],replaced:true};
}
function originTaskFocusIsVisible(target){
 if(!target||!target.getClientRects().length)return false;
 const bounds=target.getBoundingClientRect();
 const headerBottom=Math.max(0,$('.header')?.getBoundingClientRect().bottom||0);
 return bounds.bottom>headerBottom+4&&bounds.top<window.innerHeight-4;
}
// Explain scope changes without preserving invisible selections or changing task data.
function notifyOriginTaskSelectionReleased(count,reason='表示条件が変わったため'){
 if(!count)return;
 if(!selectedBulk.size)bulkStatusTarget='';
 notify(reason+'、選択中の'+count+'件を解除しました。タスクは変更していません。');
}
// Reuse the task-ID anchor for layout, sort, grouping, density and filters.
// The optional filter mode handles no-longer-visible records without changing data.
function renderOriginTaskViewKeepingAnchor(change,{filterChange=false}={}){
 const resetToTop=arguments[1]?.resetToTop===true;
 const anchor=captureOriginTaskViewAnchor();
 const previousTasks=filterChange&&anchor?taskVisible():[];
 const previousIds=previousTasks.map(task=>task.id);
 const previousTask=previousTasks.find(task=>task.id===anchor?.id);
 const previousKey=previousTask?taskGrouping+'|'+originTaskGroupName(previousTask):'';
 const previousLimit=previousKey&&taskVisibleLimits.has(previousKey)
  ?taskVisibleLimits.get(previousKey):null;
 const selectedBefore=selectedBulk.size;
 const beforePreference=JSON.stringify(originCurrentTaskView());
 change();
 if(beforePreference!==JSON.stringify(originCurrentTaskView()))queueOriginTaskViewSave();
 notifyOriginTaskSelectionReleased(Math.max(0,selectedBefore-selectedBulk.size));
 // The filter may still include the same record. Preserve its explicit
 // "show more/all" expansion so shrinking to 24 rows cannot clamp scrollY.
 if(previousLimit!==null&&filterChange&&anchor){
  const currentTask=taskVisible().find(task=>task.id===anchor.id);
  const currentKey=currentTask?taskGrouping+'|'+originTaskGroupName(currentTask):'';
  if(currentKey===previousKey)taskVisibleLimits.set(currentKey,previousLimit);
 }
 const next=filterChange&&anchor?originTaskFilterReturnAnchor(anchor,previousIds):anchor;
 render();
 if(resetToTop){viewScrollPositions.tasks=0;window.scrollTo({top:0,behavior:'instant'});return;}
 if(!next)return;
 if(next.empty){
  // Never steal the caret while a user is typing in the live search field.
  if(mount.activeElement?.id==='originTaskQuery')return;
  const action=$('#workspace .origin-task-empty [data-action="task-reset"]')
   ||$('#workspace .origin-task-empty [data-action="task-empty-all"]');
  if(action){
   action.scrollIntoView({block:'center',behavior:'instant'});
   action.focus({preventScroll:true});
  }
  return;
 }
 restoreOriginTaskViewAnchor(next);
 if(filterChange&&mount.activeElement?.id!=='originTaskQuery'
   &&(next.replaced||!originTaskFocusIsVisible(mount.activeElement))){
  // The old filter button may now be above the viewport. Keep keyboard
  // navigation in the result area rather than on an off-screen control.
  originReturnCard('tasks',next.id)?.focus({preventScroll:true});
 }
}
function render(){
 // 棒やカードを動かしている間は描き直さない。終わった時点で最新の内容にする。
 if(['project','tasks'].includes(view)&&originProjects.isHeld()||originPhone.isHeld())return;
 if(view==='tools'&&((originTool==='transfer'&&originWorkTools.isHeld())||(originTool==='report'&&(originWorkload.isHeld()||originWorkload.isWeekly()&&originWeekly.isHeld()))))return;
 // The personal sticky editor owns its own selected-user snapshots. Do not
 // recreate its live input when tasks, schedules or shared memos synchronize.
 if(view==='notes'&&originStickyMemoModeV659==='personal'&&originStickyControllerV659&&$('#originStickyMountV659')){
   nav();renderSideProjects();return;
 }
 if(originStickyControllerV659){originStickyControllerV659.destroy();originStickyControllerV659=null;}
 const focus= captureOriginFocus();
 // Preserve a typed quick ToDo across canonical subscription updates.
 const previous=$('#workspace [data-form="quick-todo"] [name="title"]');
 const active=previous&&mount.activeElement===previous;
 const selection=active?[previous.selectionStart,previous.selectionEnd]:null;
 if(previous)quickTodoDraft=previous.value;
 const previousScroll=window.scrollY;
 // Keep horizontal filter rails in place after a data refresh or view-only action.
 const horizontalScroll=new Map(Array.from($('#workspace').querySelectorAll('[data-origin-scroll-key]'))
   .map(el=>[el.dataset.originScrollKey,el.scrollLeft]));
 nav();renderSideProjects();
 originInboxUpdateBadge();
 if($('#originInboxDialog')?.open)renderOriginInbox();
 const m={today:()=>originDepartments.banner()+originNews.banner()+originStart.banner()+originDuty.banner()+renderToday(),tasks:renderTasks,todos:renderTodos,calendar:renderCalendar,notes:renderNotes,tools:renderOriginTools,search:renderOriginFullSearch,project:originProjects.render,intake:originIntake.render,bookings:originBookings.render,duty:originDuty.render,meetings:originMeetings.render,ledger:originLedger.render,start:originStart.render,departments:originDepartments.render,people:originStaff.render,bulletin:originBulletin.render,checks:originChecks.render,apply:originApply.render};
 $('#workspace').innerHTML=m[view]();
 originGuide.mark();
 for(const kind of ['intake','bulletin','apply'])window.WorkBoardReminderCenter?.hold(kind,view===kind);
 if(['project','start','departments','people','bulletin','checks','apply','bookings','duty','meetings','ledger'].includes(view)||view==='tasks'&&originConditions.isOpen())attachOriginDateControls($('#workspace'));
 if(view==='project'||originTaskGanttOpen())originProjects.afterRender();
 if(view==='tools')originWorkTools.afterRender();
 if(view==='calendar')originCalendar.afterRender();
 if(view==='notes'){
   // Desktop selection is in the header. Touch selection shares the heading.
   const heading=$('#workspace .page-heading');
   if(heading){
     const choices=document.createElement('div');choices.className='origin-memo-header-switch';
     choices.setAttribute('role','group');choices.setAttribute('aria-label','メモの種類');
     for(const [mode,label] of [['business','業務メモ'],['personal','個人付箋']]){
       const choice=document.createElement('button');choice.type='button';
       choice.dataset.memoHeaderMode=mode;choice.textContent=label;
       choice.setAttribute('aria-pressed',String(originStickyMemoModeV659===mode));
       choices.append(choice);
     }
     heading.append(choices);
   }
   if(originStickyMemoModeV659==='personal'){
     const api=window.WorkBoardOriginStickyPanelV659;
     const target=$('#originStickyMountV659');
     if(api?.createPanel&&target){
       originStickyControllerV659=api.createPanel({
         container:target,shadowRoot:mount,
         service:window.WorkBoardPersonalStickyStoreV659,
         onStatus:message=>{if(message&&message.includes('できません'))notify(message);}
       });
     }else if(target)target.textContent='付箋画面を読み込めませんでした。';
   }
 }
 if(view==='tasks'){
   const heading=$('#workspace .page-heading h1');
   if(heading){heading.id='originTasksHeading';heading.tabIndex=-1;}
   syncOriginTaskListWriteFeedback();
   originConditions.afterRender();
 }
 originPhone.afterRender();
 originHistory.record();
 originConditions.writeUrl(view==='tasks'?taskUrlValue():null,{steps:originTaskUrlShown});
 originTaskUrlShown=view==='tasks';
 for(const el of $('#workspace').querySelectorAll('[data-origin-scroll-key]')){
   if(horizontalScroll.has(el.dataset.originScrollKey))
     el.scrollLeft=horizontalScroll.get(el.dataset.originScrollKey);
 }
 const next=$('#workspace [data-form="quick-todo"] [name="title"]');
 if(next){next.value=quickTodoDraft;if(active){next.focus({preventScroll:true});if(selection[0]!==null)next.setSelectionRange(...selection)}}
 restoreOriginFocus(focus);
 mount.querySelectorAll('#workspace [data-autofocus]')?.forEach(x=>x.focus());
 // Content may change height; browser safely clamps when the old position is gone.
 if(window.scrollY!==previousScroll)window.scrollTo({top:previousScroll,behavior:'instant'});
}
function originTodayReminders(){
 const workflow=window.WorkBoardWorkflowV152;
 if(!workflow)return '';
 const end=addDay(parseDay(selectedDay),1).getTime();
 const rows=Object.entries(workflow.remindersFor()).map(([id,item])=>({task:findItem('tasks',id),item})).filter(x=>x.task&&!x.task.completed&&x.item.at<end).sort((a,b)=>a.item.at-b.item.at);
 if(!rows.length)return '';
 return `<section class="surface"><div class="surface-section"><div class="section-head"><h2>確認リマインダー <span class="count">${rows.length}</span></h2></div>${rows.map(({task,item})=>`<button type="button" class="agenda-entry" data-action="open" data-kind="tasks" data-id="${esc(task.id)}"><span class="agenda-time">${esc(clock(item.at))}</span><span><span class="agenda-name">${esc(task.title)}</span><span class="agenda-location">${esc(dateLabel(key(item.at)))}${item.note?' · '+esc(item.note):''}</span></span></button>`).join('')}</div></section>`;
}
// 期限が選んだ日か翌日までのもの、対応中のもの、優先度の高いもの。自分の担当を先に並べる。
function originUrgent(t){return ['緊急','高'].includes(t.priority)}
function originTodayPriority(tasks){
 const soon=key(addDay(parseDay(selectedDay),1)),mine=t=>t.assignee===snapshot.currentUser?0:1;
 return tasks.filter(t=>(t.due&&t.due<=soon)||t.status==='対応中'||originUrgent(t)).sort(taskSort).sort((a,b)=>mine(a)-mine(b));
}
// Today's first action comes from canonical tasks, the selected date's events or personal ToDo.
function originTodayReason(t){
 if(t.due&&t.due<base)return {label:'期限超過',tone:'late'};
 if(t.due&&t.due===selectedDay)return {label:selectedDay===base?'今日まで':'この日まで',tone:'due'};
 if(t.due&&t.due<selectedDay)return {label:'選択日までの期限',tone:'due'};
 if(t.due===key(addDay(parseDay(selectedDay),1)))return {label:selectedDay===base?'明日まで':'翌日まで',tone:'soon'};
 if(originUrgent(t))return {label:'優先度 '+t.priority,tone:'soon'};
 return {label:'対応中',tone:'active'};
}
// 今日の画面で切り替える「自分が関わるタスク」。filter は、一覧で開くときの条件そのもの。
const TODAY_GROUPS=[
 {id:'own',label:'自分の担当',filter:{scope:'active',assignee:['@me']}},
 {id:'delegated',label:'依頼したタスク',filter:{scope:'delegated'}},
 {id:'watching',label:'見守り中',filter:{scope:'watching'}},
 {id:'review',label:'自分の確認待ち',filter:{scope:'review'}}
];
let originTodayGroup='';
function originTasksMatching(filter){
 const matches=originConditions.tester(filter),workflow=window.WorkBoardWorkflowV152;
 return data.tasks.filter(task=>matches(task)&&!workflow?.isArchived(task.id));
}
function originTodayGroups(){return TODAY_GROUPS.map(item=>({...item,tasks:originTasksMatching(item.filter).sort(taskSort)})).filter(item=>item.tasks.length)}
function originTodayItem(t,grouped){
 if(phone())return taskRow(t,{select:false});
 const reason=originTodayReason(t),named=reason.tone!=='active';
 return `<div class="focus-item">${window.WorkBoardOriginPhone.check({esc,id:t.id,title:t.title,late:reason.tone==='late'})}<div class="focus-main"><button type="button" class="focus-name" data-action="open" data-kind="tasks" data-id="${esc(t.id)}" title="${esc(t.title)}"><span>${esc(t.title)}</span></button><div class="focus-meta">${named?`<span class="origin-today-reason" data-tone="${reason.tone}">${reason.label}</span>`:''}<span>${esc(t.status)}</span><span>${esc(t.assignee||'担当未設定')}</span><span>${esc(t.category||'分類なし')}</span>${t.due?`<span class="origin-today-due ${t.due<base?'urgent':''}">${esc(humanDue(t.due))}${t.dueTime?' '+esc(t.dueTime):''}</span>`:''} </div></div><div class="focus-actions">${originDayFocus.toggle('tasks',t)}</div></div>`;
}
function renderToday(){
 const d=parseDay(selectedDay), start=monday(d);const weekdays=[0,1,2,3,4,5,6].map(i=>{const x=addDay(start,i),k=key(x),evt=data.events.filter(e=>e.date<=k&&e.endDate>=k).length;
 return `<button type="button" class="day-chip ${k===selectedDay?'active':''} ${(i===5||i===6)?'weekend':''}" data-action="pick-day" data-date="${k}" aria-pressed="${k===selectedDay}"><span class="dow">${days[x.getDay()]}<span class="origin-wide-only">曜日</span></span><span class="number">${x.getDate()}</span><span class="dots">${evt?'<i class="tiny-dot"></i>'.repeat(Math.min(evt,3)):''}</span></button>`}).join('');
 const priorityPool=originTodayPriority(activeTasks());
 // 件数が0の区分は出さない。件数は、押したときに開く一覧と同じ判定で数える。
 const groups=originTodayGroups(),group=groups.find(item=>item.id===originTodayGroup)||null;
 const pool=group?group.tasks:priorityPool,shown=pool.slice(0,5);
 const groupTabs=groups.length?`<div class="tab-pills origin-today-groups" role="group" aria-label="表示するタスク" data-origin-scroll-key="today-groups">${[{id:'',label:'優先'},...groups].map(item=>`<button type="button" data-action="today-group" data-value="${item.id}" aria-pressed="${(group?.id||'')===item.id}">${item.label}${item.tasks?` <small>${item.tasks.length}</small>`:''}</button>`).join('')}</div>`:'';
 const summaryCounts=Object.fromEntries([['active',{scope:'active'}],['late',{scope:'late'}],['waiting',{scope:'active',status:['確認待ち']}]].map(([id,filter])=>[id,originTasksMatching(filter).length]));
 const todayEvents=data.events.filter(e=>e.date<=selectedDay&&e.endDate>=selectedDay).sort((a,b)=>a.time.localeCompare(b.time));
 // 今日を見ているときは、これから始まる予定の前に今の時刻を入れ、終わった予定は薄くする。
 const nowText=selectedDay===base?clock(Date.now()):'',nowAt=todayEvents.findIndex(e=>Date.parse(e.startAt)>Date.now());
 const pendingTodos=originPendingTodos();
 const todos=pendingTodos.slice(0,4);
 const chosenToday=selectedDay===base;
 return `${head(`${dateLabel(selectedDay)}の仕事`,'予定と次の行動を、ひとつの視線で確認できます。',(phone()?'':originDayFocus.summaryButton(selectedDay))+(chosenToday?'':`<button class="secondary-button" data-action="pick-today">${icon('clock')} 今日に戻る</button>`),chosenToday?['今日',dateLabel(base)]:null)}
 ${originBackup.banner()}${phone()?'':'<div class="origin-today-bar">'}<div class="strip"><span class="strip-title">${originDisplayedWeekLabel(start)}</span>${weekdays}</div>
 ${phone()?'':`<div class="origin-today-shortcuts" role="group" aria-label="新しい業務を追加"><span>すぐ追加</span><button type="button" data-action="new" data-kind="tasks">${icon('plus',15)} タスク</button><button type="button" data-action="new" data-kind="todos">${icon('plus',15)} ToDo</button><button type="button" data-action="new" data-kind="events" data-date="${selectedDay}">${icon('plus',15)} この日の予定</button></div></div>`}
 ${chosenToday?originDayFocus.markup():''}<div class="day-grid">
 <div class="left-stack"><section class="surface"><div class="surface-section"><div class="section-head"><h2>${icon('spark',18)} 先に進めたいこと <span class="count">${pool.length}</span></h2><button type="button" class="text-button" data-action="today-task-filter" data-value="all" aria-label="タスクをすべて見る"><span><span class="origin-wide-only">タスクを</span>すべて見る</span> ${icon('right',13)}</button></div>
 <div class="status-summary" role="group" aria-label="タスクの状態別一覧へ移動">
<button type="button" class="origin-summary-filter" data-action="today-task-filter" data-value="active" aria-label="進行中 ${summaryCounts.active}件のタスクを表示"><i class="bullet" aria-hidden="true"></i>進行中 <strong>${summaryCounts.active}</strong><span class="origin-wide-only">件</span></button>
<button type="button" class="origin-summary-filter" data-action="today-task-filter" data-value="late" aria-label="期限超過 ${summaryCounts.late}件のタスクを表示"><i class="bullet" style="background:var(--red)" aria-hidden="true"></i>期限超過 <strong>${summaryCounts.late}</strong><span class="origin-wide-only">件</span></button>
<button type="button" class="origin-summary-filter" data-action="today-task-filter" data-value="waiting" aria-label="確認待ち ${summaryCounts.waiting}件のタスクを表示"><i class="bullet" style="background:var(--blue)" aria-hidden="true"></i>確認待ち <strong>${summaryCounts.waiting}</strong><span class="origin-wide-only">件</span></button>
</div>${originDepartments.scopeNote()}
 ${groupTabs}
 ${shown.length?shown.map(t=>originTodayItem(t,Boolean(group))).join(''):empty('対応待ちのタスクはありません','優先確認が必要なタスクはありません。')}
 ${group?`<button type="button" class="origin-today-more" data-action="today-group-open">${group.label} ${pool.length}件をタスク一覧で開く ${icon('right',13)}</button>`
  :pool.length>shown.length?`<button type="button" class="origin-today-more" data-route="tasks">残り${pool.length-shown.length}件をタスク一覧で確認 ${icon('right',13)}</button>`:''}
 </div></section>${originDepartments.todayMarkup({due:originDueText,base})}</div>
 <div class="right-stack">${originTodayReminders()}<section class="surface"><div class="surface-section"><div class="section-head"><h2>${chosenToday?'今日':'選択日'}の予定 <span class="count">${todayEvents.length}</span></h2><button type="button" class="text-button" data-action="today-calendar-day" aria-label="${esc(dateLabel(selectedDay))}の予定を日の表示で開く">この日の予定を開く ${icon('right',13)}</button></div>
 ${todayEvents.length?`<div class="agenda-line">${todayEvents.map((e,index)=>`${nowText&&index===nowAt?`<div class="agenda-now"><span>いま ${nowText}</span></div>`:''}<button class="agenda-entry${nowText&&Date.parse(e.endAt)<Date.now()?' is-past':''}" data-action="open" data-kind="events" data-id="${esc(e.id)}" title="${esc(e.title)}"><span class="agenda-time">${esc(originCalendar.dayTime(e,selectedDay))}</span><span><span class="agenda-name">${esc(e.title)}</span><span class="agenda-location">${esc([e.location||e.assignee].filter(Boolean).join(''))}</span></span></button>`).join('')}${nowText&&nowAt<0?`<div class="agenda-now"><span>いま ${nowText}</span></div>`:''}</div>`:empty('予定はありません','追加から今日の予定を登録できます。')}
 <button class="text-button" data-action="new" data-kind="events" data-date="${selectedDay}">${icon('plus',14)} 予定を追加</button></div></section>
 <section class="surface"><div class="surface-section"><div class="section-head"><h2>ToDo <span class="count">${pendingTodos.length}</span></h2><button class="text-button" data-route="todos">一覧へ ${icon('right',13)}</button></div>
 <form class="small-add origin-today-todo-add" data-form="quick-todo"><input name="title" placeholder="${phone()?'やることを入力':'やることを入力してEnter'}" aria-label="ToDoの追加" required maxlength="${snapshot.todoTitleMaxLength}" autocomplete="off"/><button type="submit" aria-label="ToDoを登録">${icon('plus',16)}</button></form>${originListEntry.slot('todo')}
 ${todos.length?todos.map(t=>phone()?todoRow(t):`<div class="mini-todo"><label class="origin-today-todo-hit"><input class="todo-check" type="checkbox" data-action="todo-check" data-id="${esc(t.id)}" aria-label="${esc(t.title)}を完了にする"/></label><button type="button" class="todo-title" data-action="open" data-kind="todos" data-id="${esc(t.id)}" title="${esc(t.title)}">${esc(t.title)}</button>${originTodoDays.dueTag(t)}</div>`).join(''):empty('未完了のToDoはありません','上の欄から追加できます。')}
 ${pendingTodos.length>todos.length?`<button class="origin-today-more" data-route="todos">残り${pendingTodos.length-todos.length}件をToDo一覧で確認 ${icon('right',13)}</button>`:''}</div></section></div></div>${phone()?`<div class="phone-end">${originDayFocus.summaryButton(selectedDay)}</div>`:''}`;
}
const TASK_SCOPES={active:'進行中',all:'すべて',mine:'自分の担当',late:'期限超過',done:'完了',starred:'お気に入り',watching:'見守り中',reserved:'予約',delegated:'依頼したタスク',review:'自分の確認待ち'};
const ORIGIN_SORT_FIELDS=[['due','期限'],['priority','優先度'],['updated','更新日時'],['assignee','担当者'],['title','件名']];
function originSortOptions(current,secondary=false){
 const choices=secondary?[['none','指定しない'],...ORIGIN_SORT_FIELDS.filter(([key])=>key!==taskSortMode)]:ORIGIN_SORT_FIELDS;
 return choices.map(([key,label])=>`<option value="${key}" ${current===key?'selected':''}>${label}</option>`).join('');
}
function originSortDirectionOptions(field,current){
 const labels={due:['近い順','遠い順'],priority:['高い順','低い順'],updated:['新しい順','古い順'],assignee:['五十音順','逆順'],title:['五十音順','逆順']};
 return (labels[field]||['通常','逆順']).map((label,index)=>`<option value="${index?'desc':'asc'}" ${current===(index?'desc':'asc')?'selected':''}>${label}</option>`).join('');
}
function originCompareTaskField(a,b,field,direction){
 const flip=direction==='desc'?-1:1;
 if(field==='due'){
  if(!a.due||!b.due)return !a.due&&!b.due?0:!a.due?1:-1;
  return a.due.localeCompare(b.due)*flip;
 }
 if(field==='priority'){const ranks={'緊急':0,'高':1,'中':2,'低':3};return ((ranks[a.priority]??9)-(ranks[b.priority]??9))*flip;}
 if(field==='updated')return (Number(b.updatedAt||0)-Number(a.updatedAt||0))*flip;
 if(field==='assignee')return String(a.assignee||'').localeCompare(String(b.assignee||''),'ja')*flip;
 if(field==='title')return String(a.title||'').localeCompare(String(b.title||''),'ja')*flip;
 return 0;
}
function taskDisplaySort(a,b){
 const primary=originCompareTaskField(a,b,taskSortMode,taskSortDirection);
 const secondary=taskSortSecondary!=='none'&&taskSortSecondary!==taskSortMode
  ?originCompareTaskField(a,b,taskSortSecondary,taskSecondaryDirection):0;
 return primary||secondary||taskSort(a,b)||String(a.id).localeCompare(String(b.id));
}
// タスク画面の「ガントチャート」。保存済みの表示設定と互換を保つため、値は以前の'timeline'のまま使う。
function originTaskGanttOpen(){return view==='tasks'&&taskLayoutMode==='timeline'}
function taskVisible(){
 const matches=originConditions.tester(taskUrlValue(),taskLayoutMode==='timeline'),workflow=window.WorkBoardWorkflowV152;
 return data.tasks.filter(t=>matches(t)&&!workflow?.isArchived(t.id)).sort(taskDisplaySort);
}
function originTaskGroupName(task){
 if(taskGrouping==='status')return task.status||'状態未設定';
 if(taskGrouping==='assignee')return task.assignee||'担当未設定';
 if(taskGrouping==='project')return snapshot.projects?.find(project=>project.id===task.projectId)?.name||'プロジェクトなし';
 if(task.completed)return '完了したタスク';
 if(task.due&&task.due<base)return '期限超過';
 if(task.due===base)return '今日まで';
 if(task.due&&task.due<=shift(base,7))return '今週・近日';
 if(!task.due)return '期限なし';
 return '今後の予定';
}
// Read-only checklist context for task summaries. Never mutate canonical task records.
function originTaskChecklistSummary(task){
 const items=Array.isArray(task.checklist)
  ?task.checklist.filter(item=>item&&String(item.text||'').trim()):[];
 if(!items.length)return null;
 const done=items.filter(item=>Boolean(item.done)).length;
 return {items,done,total:items.length,remaining:items.length-done,
  next:items.find(item=>!item.done)?.text||''};
}
// Origin has no independent storage writer. The canonical saved-view bridge
// owns local persistence and optional shared synchronization for each room/user.
// まとめ方の名前は、ガントチャート（origin-projects.js の GROUPS）とそろえる。
const ORIGIN_TASK_GROUPS=[['deadline','期限'],['status','状態'],['assignee','担当者'],['project','プロジェクト']];
// ボードは状態ごとに並べる。一覧へ戻ったときは、ボードを開く前のまとめ方に戻す。
let groupingBeforeBoard='';
let taskLayoutMode='list',originPrefsUser='';
const TASK_RENDER_BATCH=24;
let originTaskViewSaving=false,originTaskViewSaveFailed=false,originTaskViewSyncPending=false,originTaskViewSaveTimer=0;
function originSavedTaskViewValues(prefs){
 const layout=['list','board','timeline'].includes(prefs?.taskLayout)?prefs.taskLayout:'list';
 const sort=ORIGIN_SORT_FIELDS.some(([key])=>key===prefs?.columnSort?.key)?prefs.columnSort.key:'due';
 const direction=prefs?.columnSort?.direction==='desc'?'desc':'asc';
 const grouping=ORIGIN_TASK_GROUPS.some(([id])=>id===prefs?.taskGrouping)?prefs.taskGrouping:(layout==='board'?'status':'deadline');
 const savedSecondary=prefs?.columnSort?.secondaryKey;
  const secondary=(savedSecondary==='none'||ORIGIN_SORT_FIELDS.some(([key])=>key===savedSecondary))
   ?(savedSecondary===sort?'none':savedSecondary):(sort==='due'?'priority':'due');
  const secondaryDirection=prefs?.columnSort?.secondaryDirection==='desc'?'desc':'asc';
  return {layout,sort,grouping,direction,secondary,secondaryDirection};
}
function originCurrentTaskView(){
 return {columns:originColumns.get(),taskLayout:taskLayoutMode,taskGrouping,columnSort:{key:taskSortMode,direction:taskSortDirection,secondaryKey:taskSortSecondary,secondaryDirection:taskSecondaryDirection}};
}
// Both sort levels use the existing canonical saved-view writer (no extra storage owner).
function originTaskViewSaveState(){
 if(originTaskViewSaving||originTaskViewSyncPending)return {key:'saving',label:'表示設定を自動保存中…'};
 if(originTaskViewSaveFailed)return {key:'failed',label:'表示設定を共有保存できませんでした'};
 return {key:'saved',label:''};
}
function updateOriginTaskViewSaveState(){
 const node=$('#originTaskViewState');if(!node)return;
 const state=originTaskViewSaveState();node.dataset.state=state.key;node.textContent=state.label;node.hidden=!state.label;
}
function restoreOriginTaskView(){
 const w=window.WorkBoardWorkflowV152;if(!w?.dependencyStateReady()||originPrefsUser===snapshot.currentUser)return;
 originPrefsUser=snapshot.currentUser;originTaskViewSaveFailed=false;
 const prefs=w.workflow.savedViews?.['origin-'+w.userKey()];
 useOriginTaskView(prefs);
}
function restoreOriginUsualTaskView(){
 if(!originUsualTaskView)return;
 useOriginTaskView(originUsualTaskView);originUsualTaskView=null;
}
function useOriginTaskView(value){
 const saved=originSavedTaskViewValues(value);
 originColumns.use(value?.columns);
 taskLayoutMode=saved.layout;taskSortMode=saved.sort;taskSortDirection=saved.direction;taskGrouping=saved.grouping;
 taskSortSecondary=saved.secondary;taskSecondaryDirection=saved.secondaryDirection;
}
// Send through the sole owner as soon as the current render is complete.
// That owner also writes the current view to its own local cache.
function queueOriginTaskViewSave(){
 originUsualTaskView=null;
 originTaskViewSyncPending=true;originTaskViewSaveFailed=false;
 // Immediately cache the latest user-specific choice before any reload or
 // account switch; the canonical workflow owner alone persists preferences.
 const w=window.WorkBoardWorkflowV152;
 if(w?.stageSavedView){
  w.stageSavedView('origin-'+w.userKey(),{...originCurrentTaskView(),updatedAt:Date.now()});
 }
 updateOriginTaskViewSaveState();
 clearTimeout(originTaskViewSaveTimer);
 // Start synchronization now; in-flight writes serialize subsequent choices.
 void saveOriginTaskView();
}
async function saveOriginTaskView(){
 if(originTaskViewSaving)return;
 const w=window.WorkBoardWorkflowV152;
 if(!w?.dependencyStateReady()||busy){
  clearTimeout(originTaskViewSaveTimer);
  originTaskViewSaveTimer=setTimeout(()=>{if(originTaskViewSyncPending)void saveOriginTaskView()},500);
  return;
 }
 const room=snapshot.roomId,user=snapshot.currentUser,id='origin-'+w.userKey();
 const values={...originCurrentTaskView(),updatedAt:Date.now()};
 originTaskViewSyncPending=false;
 originTaskViewSaving=true;updateOriginTaskViewSaveState();
 try{
  let result=await w.writeSavedView(id,values,w.workflow.savedViews?.[id]||null,{silentConflict:true});
  // Rebase only the current, explicit Origin preference once on a stale CAS base.
  if(result?.conflict&&!originTaskViewSyncPending&&snapshot.roomId===room&&snapshot.currentUser===user){
   result=await w.writeSavedView(id,values,w.workflow.savedViews?.[id]||null,{silentConflict:true});
  }
  if(snapshot.roomId===room&&snapshot.currentUser===user&&!originTaskViewSyncPending){
   originTaskViewSaveFailed=!result?.ok;
   if(result?.conflict)notify('別の端末でも表示設定が変更されています。もう一度設定を選ぶと保存できます。');
   // The canonical writer reports network errors; avoid an additional toast.
  }
 }catch(error){
  console.warn('Origin view preference auto-save failed',error);
  if(snapshot.roomId===room&&snapshot.currentUser===user&&!originTaskViewSyncPending){
   originTaskViewSaveFailed=true;notify('表示設定を保存できませんでした。接続状況を確認してください。');
  }
 }finally{
  originTaskViewSaving=false;updateOriginTaskViewSaveState();
  if(originTaskViewSyncPending)void saveOriginTaskView();
 }
}
// ---- 一覧とボードの共通部品（「タスク」とプロジェクトの両方で使う）----
const ORIGIN_DONE_CARDS=10;
function originDoneTasks(){
 const matches=originConditions.tester({...taskUrlValue(),scope:'done'}),workflow=window.WorkBoardWorkflowV152;
 return data.tasks.filter(task=>matches(task)&&!workflow?.isArchived(task.id)).sort((a,b)=>(b.completedAt||b.updatedAt)-(a.completedAt||a.updatedAt));
}
// 1つのまとまり（一覧の見出しと行、ボードの1列）。lane のときは、カードを動かして入れられる。
// more があれば「残りすべて」の行き先に使い、無ければ少しずつ表示する。
function originTaskGroupMarkup({status:name,tasks,key,limit=TASK_RENDER_BATCH,done=false,recent=false,color='',more=''},index,{board=false,lane=false}={}){
 const collapsed=taskCollapsedGroups.has(key),shown=tasks.slice(0,recent?ORIGIN_DONE_CARDS:limit),remaining=tasks.length-shown.length,step=Math.min(TASK_RENDER_BATCH,remaining);
 const editable=lane&&snapshot.canEdit!==false;
 return `<section class="origin-task-group" ${lane?`data-lane="${esc(name)}"${done?' data-done':''} aria-label="${esc(name)} ${tasks.length}件"`:''} ${done||color?`style="--lane:${done?'var(--p-green)':color}"`:''}><div class="group-title"><button type="button" class="origin-task-group-toggle"
   data-action="task-group-toggle" data-value="${esc(key)}" aria-expanded="${!collapsed}"
   aria-controls="originTaskGroup${index}"><span aria-hidden="true">${icon('chevron',16)}</span>
   <strong>${esc(name)}</strong><span class="origin-group-count">${tasks.length}件</span></button>${lane&&!done?`<button type="button" class="origin-lane-add" data-action="new" data-kind="tasks" data-status="${esc(name)}" aria-label="「${esc(name)}」にタスクを追加" title="タスクを追加">${icon('plus',16)}</button>`:''}</div>
   <div class="origin-task-group-rows" id="originTaskGroup${index}"
     data-group-key="${esc(key)}" ${collapsed?'hidden':''}>
   ${shown.map(task=>taskRow(task,{board,select:!recent,drag:editable})).join('')}
   ${lane&&!tasks.length?`<p class="origin-board-lane-empty">${done?'完了したタスクはありません':'この状態のタスクはありません'}</p>`:''}
   ${!collapsed&&remaining>0?`<div class="origin-task-more"><span>${shown.length} / ${tasks.length}件を表示</span>
    ${more?'':`<button type="button" data-action="task-load-more" data-value="${esc(key)}"
      aria-label="${esc(name)}をさらに${step}件表示">${icon('plus',15)} あと${step}件</button>`}
    <button type="button" ${more||`data-action="task-show-all" data-value="${esc(key)}"`}
      aria-label="${esc(name)}の残り${remaining}件をすべて表示">残りすべて</button>
    </div>`:''}</div></section>`;
}
// 状態ごとの列を並べたボード。shown は、画面に出ていて選択できるタスク。
function originBoardMarkup(lanes){
 const shown=lanes.flatMap(lane=>lane.recent||taskCollapsedGroups.has(lane.key)?[]:lane.tasks.slice(0,lane.limit));
 return {shown,markup:`${lanes.length>1?`<nav class="origin-board-lane-nav" aria-label="ボードの状態列へ移動">${lanes.map((lane,index)=>`<button type="button" data-action="board-lane-jump" data-value="${index}" aria-controls="originTaskGroup${index}">${esc(lane.status)} <small>${lane.tasks.length}件</small></button>`).join('')}</nav>`:''}
 <section class="surface work-collection origin-task-collection origin-task-layout-board ${taskDensity==='compact'?'origin-tasks-compact':''}" data-origin-scroll-key="task-board">${lanes.map((lane,index)=>originTaskGroupMarkup(lane,index,{board:true,lane:true})).join('')}</section>`};
}
function originBulkBar(){
 return selectedBulk.size?`<div class="bulkbar" role="group" aria-label="タスクの一括操作"><span class="origin-bulk-count" role="status" aria-live="polite" aria-atomic="true">${icon('check',16)} ${selectedBulk.size}件選択中</span> <div class="spacer"></div><div class="origin-bulk-status-controls"><label for="originBulkStatus">状態 <select id="originBulkStatus" aria-label="選択タスクの変更先の状態"><option value="">変更先を選択</option>${window.WorkBoardProjectCore.sharedStatuses(snapshot,data.tasks.filter(t=>selectedBulk.has(t.id))).filter(status=>status!=='完了').map(status=>`<option value="${esc(status)}" ${bulkStatusTarget===status?'selected':''}>${esc(status)}</option>`).join('')}</select></label><button type="button" data-action="bulk-status-apply" ${bulkStatusTarget?'':'disabled'}>状態を変更</button></div><button type="button" data-action="bulk-edit">担当・期限・プロジェクトなどを変更</button><button data-action="bulk-done">まとめて完了</button><button data-action="bulk-clear">選択解除</button></div>`:'';
}
// プロジェクトの画面から、同じ条件で「タスク」を開く。
function openOriginTaskSearch(conditions,layout){
 viewScrollPositions.tasks=0;handleRoute('tasks');
 if(view!=='tasks')return;
 originSavedFilters.forget();restoreOriginUsualTaskView();applyOriginTaskFilter(window.WorkBoardTaskFilterCore.normalize(conditions));
 if(layout){taskLayoutMode=layout==='gantt'?'timeline':layout;if(layout==='board')taskGrouping='status';}
 render();$('#originTasksHeading')?.focus({preventScroll:true});
}
function renderTasks(){
 const viewState=originTaskViewSaveState();
 // 「依頼中」と「確認待ち」は今日の画面から開く区分なので、選んでいる間だけ並べる。
 const filterOptions=Object.entries(TASK_SCOPES).filter(([id])=>!['delegated','review'].includes(id)||id===taskFilter);
 const chosenStatus=originConditions.status();
 const statusMarkers=snapshot.statuses.map(name=>`<button type="button" class="status-marker ${chosenStatus===name?'active':''}" data-action="filter-status" data-status="${esc(name)}" aria-pressed="${chosenStatus===name}"><span class="label">${esc(name)}</span><strong>${data.tasks.filter(t=>t.status===name).length}</strong></button>`).join('');
 const visible=taskVisible(),groups={},gantt=originTaskGanttOpen();
 if(!gantt)for(const task of visible){
  const name=originTaskGroupName(task);
  (groups[name]??=[]).push(task);
 }
 const board=taskLayoutMode==='board',statusBoard=board&&taskGrouping==='status';
 // Keep empty status lanes stable on the unfiltered active board so the
 // remaining columns do not jump when the last card changes status.
 if(statusBoard&&taskFilter==='active'&&!originConditions.count()&&!taskQuery.trim()&&visible.length>0){
  for(const status of snapshot.statuses){
   if(status!=='完了'&&!Object.prototype.hasOwnProperty.call(groups,status))groups[status]=[];
  }
 }
 // Keep status columns stable, and due-date groups chronological regardless of row sort.
 const orderedGroups=Object.entries(groups);
 if(statusBoard||taskGrouping==='project'){
  const order=statusBoard?snapshot.statuses:(snapshot.projects||[]).map(project=>project.name);
  const rank=name=>{const index=order.indexOf(name);return index<0?Infinity:index;};
  orderedGroups.sort(([a],[b])=>(rank(a)===rank(b)?0:rank(a)-rank(b))||a.localeCompare(b,'ja'));
 }
 // Group counts refer to all filtered tasks; only mounted rows are selectable.
 const groupEntries=orderedGroups.map(([name,tasks])=>{
  const key=taskGrouping+'|'+name,savedLimit=taskVisibleLimits.get(key);
  return {status:name,tasks,key,done:statusBoard&&name==='完了',
   limit:Math.max(TASK_RENDER_BATCH,savedLimit===Infinity||Number.isFinite(savedLimit)?savedLimit:TASK_RENDER_BATCH)};
 });
 const mounted=groupEntries.flatMap(group=>taskCollapsedGroups.has(group.key)?[]:group.tasks.slice(0,group.limit));
 const selectable=new Set(mounted.map(task=>task.id));
 for(const id of selectedBulk)if(!selectable.has(id))selectedBulk.delete(id);
 if(!selectedBulk.size)bulkStatusTarget='';
 const renderedCount=gantt?visible.length:mounted.length;
 // Only mounted rows in expanded groups are selectable; hidden result pages are not.
 const allShownSelected=renderedCount>0&&selectedBulk.size===renderedCount;
 const tooManyShown=renderedCount>ORIGIN_BULK_MAX_ITEMS;
 const hiddenCount=Math.max(0,visible.length-renderedCount);
 // 進行中のボードにも、プロジェクトのボードと同じ「完了」の列を置く。新しい順の数件だけで、選択や件数には含めない。
 const recentDone=statusBoard&&taskFilter==='active'&&!originConditions.status()&&visible.length>0
  ?[{status:'完了',done:true,recent:true,key:'status|完了',more:'data-action="task-filter" data-value="done"',tasks:originDoneTasks()}]:[];
 const lanes=statusBoard?originBoardMarkup([...groupEntries,...recentDone]):null;
 const groupList=lanes?'':groupEntries.map((group,index)=>originTaskGroupMarkup(group,index,{board})).join('');
 const filtered=taskQuery.trim()||originConditions.count()||taskFilter!=='active';
 const taskConditionCount=Number(taskFilter!=='active'&&taskFilter!=='all')+originConditions.count()+Number(Boolean(taskQuery.trim()));
 const taskFilterSummary=[
   taskFilter!=='active'?filterOptions.find(([id])=>id===taskFilter)?.[1]||'':'',
   taskQuery.trim()?'検索：'+taskQuery.trim():''
 ].filter(Boolean).map(value=>esc(value)).join(' / ');
 return `${head('タスク','',`<span class="origin-task-total">登録 ${data.tasks.length}件</span><button type="button" class="secondary-button origin-page-primary" data-action="new" data-kind="tasks">${icon('plus',16)} タスクを追加</button>`)}
 <div class="origin-task-command" role="group" aria-label="タスクの検索と表示操作">
<div class="origin-task-tools" id="originTaskTools" data-mobile-advanced="${taskAdvancedOpen}" data-search-open="${taskSearchOpen||Boolean(taskQuery)}"><input id="originTaskQuery" type="search" placeholder="件名・担当・分類・説明を検索" aria-label="タスクを検索" autocomplete="off" value="${esc(taskQuery)}"/><button type="button" class="origin-jump-result" ${taskQuery.trim()?'':'hidden'} data-action="jump-result" data-kind="tasks" aria-label="表示中のタスクの先頭へ移動" ${visible.length?'':'disabled'}>${icon('arrow',16)} <span>結果へ</span></button>
 ${gantt?'':`<button type="button" class="origin-density-button" id="originTaskDensity" data-action="task-density" aria-pressed="${taskDensity!=='compact'}" aria-label="${taskDensity==='compact'?'現在はコンパクト表示です。詳細表示に切り替える':'現在は詳細表示です。コンパクト表示に切り替える'}" title="${taskDensity==='compact'?'説明や次のチェック項目を含む詳細表示に切り替えます':'必要な情報だけのコンパクト表示に切り替えます'}">表示：${taskDensity==='compact'?'コンパクト':'詳細'}</button>`}
 </div>

 <div class="origin-layout-controls"><div class="tab-pills" role="group" aria-label="タスクの表示方法">${[['list','一覧'],['board','ボード'],['timeline','ガント<span class="origin-label-rest">チャート</span>']].map(([id,label])=>`<button type="button" data-action="task-layout" data-value="${id}" class="${taskLayoutMode===id?'active':''}" aria-pressed="${taskLayoutMode===id}">${label}</button>`).join('')}</div>
  ${phone()?`<button type="button" class="origin-task-search-toggle" data-action="task-search-toggle" aria-controls="originTaskTools" aria-expanded="${taskSearchOpen||Boolean(taskQuery)}" aria-label="タスクの検索を${taskSearchOpen||taskQuery?'閉じる':'開く'}">${icon('search',20)}</button>`:''}
  <div class="origin-mobile-advanced-switch"><button type="button" data-action="task-advanced-toggle"
   aria-label="詳細条件${taskConditionCount?'、適用中 '+taskConditionCount+'件':''}"
   aria-controls="originTaskDensity originTaskOrderControls originTaskStatusRail" aria-expanded="${taskAdvancedOpen}">
    ${icon('filter',15)} 条件${taskConditionCount?'<span class="origin-advanced-count" aria-hidden="true"><span class="origin-advanced-count-label">適用中 </span>'+taskConditionCount+'</span>':''}
  </button></div>
  <span id="originTaskViewState" class="origin-task-view-state" role="status" aria-atomic="true" data-state="${viewState.key}" ${viewState.label?"":"hidden"}>${viewState.label}</span></div>
 <div class="origin-task-order-pair" id="originTaskOrderControls" role="group" aria-label="${gantt?'ガントチャートの表示':'タスクの並び替えとまとめ方'}">
  ${gantt?`<div class="project-bar">${originProjects.taskGantt.tools()}</div>`:`<div class="origin-task-sort-primary">
   <label for="originTaskSort">第1条件 <select id="originTaskSort" aria-label="タスクの並び替え第1条件">${originSortOptions(taskSortMode)}</select></label>
   <label for="groupSelect">まとめ方 <select id="groupSelect" aria-label="タスクをまとめる方法">${ORIGIN_TASK_GROUPS.map(([id,label])=>`<option value="${id}" ${taskGrouping===id?'selected':''}>${label}</option>`).join('')}</select></label>
   <button type="button" class="origin-task-sort-more-toggle" data-action="task-sort-advanced" aria-controls="originTaskSortAdvanced" aria-expanded="${taskSortAdvancedOpen}">${taskSortAdvancedOpen?'詳細設定を閉じる':'第2条件：'+(ORIGIN_SORT_FIELDS.find(([key])=>key===taskSortSecondary)?.[1]||'なし')} ${icon('chevron',14)}</button>
  </div>
  <div id="originTaskSortAdvanced" class="origin-task-sort-more" ${taskSortAdvancedOpen?'':'hidden'}>
   <label for="originTaskSortDirection">第1条件の順序 <select id="originTaskSortDirection">${originSortDirectionOptions(taskSortMode,taskSortDirection)}</select></label>
   <label for="originTaskSortSecondary">第2条件 <select id="originTaskSortSecondary">${originSortOptions(taskSortSecondary,true)}</select></label>
   <label for="originTaskSecondaryDirection">第2条件の順序 <select id="originTaskSecondaryDirection" ${taskSortSecondary==='none'?'disabled':''}>${originSortDirectionOptions(taskSortSecondary,taskSecondaryDirection)}</select></label>
   <p class="origin-task-sort-help">第1条件が同じタスクを第2条件で並べ替えます。まとめ方はグループ分けです。</p>
  </div>`}
 </div>
 </div>
 <div class="origin-task-filterbar">
 <div class="status-rail" id="originTaskStatusRail" data-mobile-advanced="${taskAdvancedOpen}" data-origin-scroll-key="task-status" aria-label="タスクの状態別件数">${statusMarkers}</div>
 <div class="work-toolbar origin-task-toolbar" data-mobile-advanced="${taskAdvancedOpen}"><div class="tab-pills" data-origin-scroll-key="task-tabs" role="group" aria-label="タスクの表示条件">${filterOptions.map(([id,label])=>`<button type="button" class="${taskFilter===id?'active':''}" data-action="task-filter" data-value="${id}" aria-pressed="${taskFilter===id}">${label}</button>`).join('')}</div></div>
 ${originConditions.markup(originSavedFilters.barMarkup())}
 <div class="origin-task-summary" data-narrowed="${Boolean(filtered||selectedBulk.size||hiddenCount)}"><span>表示 ${visible.length}件 ／ 全体 ${data.tasks.length}件${renderedCount<visible.length?' · 画面に'+renderedCount+'件':''}${selectedBulk.size?' · '+selectedBulk.size+'件選択中':''}${taskFilterSummary?`<span class="origin-filter-current">${taskFilterSummary}</span>`:''}</span><div class="origin-task-summary-actions">
 ${gantt?'':`<span class="origin-task-select-hint">${tooManyShown?'一括選択は200件まで。表示条件を絞ってください。':hiddenCount?'残り'+hiddenCount+'件は対象外':''}</span>
 <button type="button" class="origin-task-select-shown" id="originTaskSelectShown" data-action="task-select-shown"
  aria-pressed="${allShownSelected}" title="現在展開しているタスクだけを対象にします。未展開や折りたたみ中のタスクは対象外です。"
  ${renderedCount&&!tooManyShown?'':'disabled'}>${allShownSelected?'表示中'+renderedCount+'件の選択解除':'表示中'+renderedCount+'件を選択'}</button>`}
 ${filtered?'<button type="button" data-action="task-reset">絞り込みを解除</button>':''}
 </div></div>
 ${originConditions.panelMarkup()}
 </div>
 <div id="originTaskWriteFeedback" class="origin-task-write-feedback" role="status" aria-live="polite" hidden><span class="origin-task-write-message"></span><button type="button" data-action="task-write-dismiss" hidden>閉じる</button></div>
 ${originBulkBar()}
 ${gantt&&visible.length?`<section class="origin-task-collection origin-task-layout-timeline">${originProjects.taskGantt.markup(visible)}</section>`
 :lanes&&groupEntries.length?lanes.markup
 :`<section class="surface work-collection origin-task-collection origin-task-layout-${taskLayoutMode} ${taskDensity==='compact'?'origin-tasks-compact':''}" ${board?'data-origin-scroll-key="task-board"':`style="${originColumns.style()}"`}>${board?'':originColumns.headMarkup()+originColumns.panelMarkup()}${groupList||originTaskEmptyState()}</section>`}
 ${gantt?'':'<p class="quiet-small origin-task-tip">件名から詳細を確認できます。チェックして選ぶと、状態・担当・期限の変更や完了をまとめて操作できます。</p>'}`;
}
// 状態を1つだけ選んでいるときは、表示の切り替えと同じ扱いで外す。複数選んだ条件は残す。
function clearOriginTaskStatus(){
 if(originConditions.status())originConditions.set({...originConditions.get(),status:[]},{silent:true});
}
// いまのタスク画面の絞り込みを、URLと保存した条件で使う1つの形にまとめる。
function taskUrlValue(){return {...originConditions.get(),words:taskQuery.trim(),scope:taskFilter}}
function applyOriginTaskFilter(value){
 taskQuery=value.words||'';taskFilter=value.scope;
 originConditions.set(value,{silent:true});
 taskCollapsedGroups.clear();taskVisibleLimits.clear();selectedBulk.clear();
}
// Clear Origin-only view state; keep canonical tasks and the user's active view intact.
function resetOriginTaskFilters(mode='active'){
 const anchor=captureOriginTaskViewAnchor();
 renderOriginTaskViewKeepingAnchor(()=>{
  taskQuery='';taskFilter=mode;originConditions.clear();originSavedFilters.forget();restoreOriginUsualTaskView();
  taskCollapsedGroups.clear();taskVisibleLimits.clear();selectedBulk.clear();
 },{filterChange:true});
 if(!anchor){
  // No visible row to return to (for example, after a zero-result search).
  // Keep keyboard focus on an editable search field instead of a removed button.
  const search=$('#originTaskQuery');
  if(search?.getClientRects().length){
   search.focus({preventScroll:true});
   search.scrollIntoView({block:'nearest',behavior:'instant'});
  }
 }
}
function originTaskEmptyState(){
 const hasTasks=data.tasks.length>0;
 const searching=Boolean(taskQuery.trim()||originConditions.count()||taskFilter!=='active');
 const label=!hasTasks?'タスクはまだ登録されていません'
   :searching?'条件に一致するタスクはありません':'進行中のタスクはありません';
 const detail=!hasTasks?'最初のタスクを登録すると、期限や担当者をここで管理できます。'
   :searching?'検索語や表示条件を変更するか、すべてのタスクを確認してください。'
   :'すべて完了、または開始前のタスクのみです。すべてのタスクから確認できます。';
 const action=!hasTasks
   ?'<button type="button" class="secondary-button" data-action="new" data-kind="tasks">タスクを追加</button>'
   :searching
     ?'<button type="button" class="secondary-button" data-action="task-reset">条件を解除</button>'
     :'<button type="button" class="secondary-button" data-action="task-empty-all">すべてのタスクを表示</button>';
 return '<div class="empty origin-task-empty" role="status">'+icon('layers',28)
  +'<strong>'+label+'</strong><p>'+detail+'</p>'+action+'</div>';
}
function originDueText(t){return t.due?humanDue(t.due)+(t.dueTime?' '+t.dueTime:''):'期限なし'}
// そのタスクで選べる状態。一覧から外れた状態のままのタスクでは、今の状態も残す。
function originStatusChoices(t){
 const list=window.WorkBoardProjectCore.taskStatuses(snapshot,t.projectId);
 return t.status&&!list.includes(t.status)?[t.status,...list]:list;
}
// スマホの1件。左の丸で完了、件名で詳細、右の「…」や長押し・左へのスワイプで、そのほかの操作を出す。
function originPhoneTaskRow(t,{board,select,drag,urgent,notes,checklistProgress,staleDays}){
 const ui=window.WorkBoardOriginPhone,editable=snapshot.canEdit!==false,choosing=select&&selectedBulk.size>0,chosen=selectedBulk.has(t.id);
 const reserved=!t.completed&&t.startDate>base,parent=board&&originProjects.parentOf(t);
 const meta=[`<span class="${urgent?'is-late':!t.completed&&t.due===base?'is-today':''}">${t.completed?'完了':reserved?'予約 '+esc(humanDue(t.startDate)):(urgent?'期限超過 ':'')+esc(originDueText(t))}</span>`,
  !t.completed&&['緊急','高'].includes(t.priority)?`<span class="is-high">優先度 ${esc(t.priority)}</span>`:'',
  board||t.completed||reserved?'':`<span>${esc(t.status)}</span>`,t.assignee==='自分'?'':`<span>${esc(t.assignee||'担当未設定')}</span>`,
  checklistProgress?`<span aria-label="チェックリスト ${checklistProgress.done} / ${checklistProgress.total}">☑ ${checklistProgress.done}/${checklistProgress.total}</span>`:'',
  staleDays?`<span>更新なし ${staleDays}日</span>`:''].filter(Boolean).join('');
 const lead=choosing?`<label class="origin-task-select-hit"><input type="checkbox" class="todo-check task-select-check" data-action="bulk-toggle" data-id="${esc(t.id)}" aria-label="一括選択：${esc(t.title)}" ${chosen?'checked':''}/></label>`
  :ui.check({esc,id:t.id,title:t.title,done:t.completed,late:urgent,locked:!editable});
 return `<div class="item-row phone-row ${chosen?'origin-task-selected':''}" data-id="${esc(t.id)}" ${editable&&!choosing&&!t.completed?'data-swipe="tasks"':''} ${drag&&!choosing?`data-card="${esc(t.id)}"`:''}><div class="phone-face">${lead}<div class="phone-main"><button type="button" class="item-name" data-action="open" data-kind="tasks" data-id="${esc(t.id)}" aria-label="${esc(t.title)}の詳細を開く"><span class="phone-name">${esc(t.title)}</span></button><div class="phone-meta">${meta}</div>${parent?`<p class="phone-note">${esc(parent.title)}</p>`:''}${taskDensity!=='compact'&&notes?`<p class="phone-note">${esc(notes)}</p>`:''}</div>${choosing?'':ui.more(esc,'tasks',t.id,t.title)}</div></div>`;
}
const originStatusTone=name=>({'未着手':'--accent','対応中':'--blue','確認待ち':'--warn','保留':'--muted','完了':'--success'})[name]||'--accent';
// drag は、ボードの列の間を動かせるカード。select を外すと、一括選択の印を出さない。
function taskRow(t,{board=false,select=true,drag=false}={}){
 const urgent=!t.completed&&t.due&&t.due<base;
 const staleDays=originTaskStaleDays(t);
 const staleBadge=staleDays?`<span class="origin-task-stale-badge" title="最終更新から${staleDays}日経過">更新なし ${staleDays}日</span>`:'';
 const dateText=originDueText(t);
  const statusSelect=`<select class="origin-task-inline-status" style="--state:var(${originStatusTone(t.status)})" data-action="task-inline-status" data-id="${esc(t.id)}" aria-label="${esc(t.title)}の状態を変更">${originStatusChoices(t).map(name=>`<option value="${esc(name)}" ${t.status===name?'selected':''}>${esc(name)}</option>`).join('')}</select>`;
 const notes=String(t.desc||'').trim();
 const checklistProgress=originTaskChecklistSummary(t);
 const checklist=checklistProgress?.items||[];
 const doneChecks=checklistProgress?.done||0;
 const tags=Array.isArray(t.tags)?t.tags.filter(Boolean).slice(0,4):[];
 const facts=[
  t.requester?`<span>依頼者：${esc(t.requester)}</span>`:'',
  checklist.length?`<span>チェックリスト ${doneChecks} / ${checklist.length}</span>`:'',
  ...tags.map(tag=>`<span>#${esc(tag)}</span>`),
  ...(board?[]:originColumns.facts(t,['requester','tags']))
 ].filter(Boolean);
 const progressPill=checklistProgress
  ?'<span class="origin-task-progress-pill" data-complete="'+(checklistProgress.remaining===0)+'" aria-label="チェックリスト '+checklistProgress.done+' / '+checklistProgress.total+' 完了">'+(checklistProgress.remaining?'残り'+checklistProgress.remaining+'件':checklistProgress.done+' / '+checklistProgress.total+' 完了')+'</span>'
  :'';
 const nextLine=!board&&checklistProgress
  ?'<p class="origin-task-insight-next"><strong>'+(checklistProgress.next?'次に確認':'確認状況')+'</strong><span>'+esc(checklistProgress.next||'チェック項目はすべて完了')+'</span></p>'
  :'';
 const insight=notes||facts.length
  ?`<div class="origin-task-insight">${nextLine}${notes?`<p class="origin-task-insight-description">${esc(notes)}</p>`:''}${facts.length?`<div class="origin-task-insight-meta">${facts.join('')}</div>`:''}</div>`:'';
 // ボードのカードは、件名の下の1行に担当・期限・操作をまとめる。ラベルは読み上げ用に残す。
 const boardDate=t.due?Number(t.due.slice(5,7))+'/'+Number(t.due.slice(8,10))+(t.dueTime?' '+t.dueTime:'')+(urgent?'（超過）':''):'期限なし';
 const boardFacts=board
  ?`<div class="origin-board-card-meta"><span class="origin-board-card-person"><span class="origin-board-label">担当</span><strong>${esc(t.assignee||'担当未設定')}</strong></span><span class="origin-board-card-due ${urgent?'urgent':''}"><span class="origin-board-label">期限</span><strong>${esc(boardDate)}</strong></span>${['緊急','高'].includes(t.priority)?`<span class="origin-board-card-priority"><span class="origin-board-label">優先度</span>${esc(t.priority)}</span>`:''}${checklist.length?`<span class="origin-board-card-checks"><span class="origin-board-label">チェックリスト</span>${doneChecks}/${checklist.length}</span>`:''}${staleBadge}</div>`
  :'';
 // Detailed cards expose a short description and the next unchecked item;
 // compact cards keep those details in the task reader.
 const boardBrief=board&&taskDensity!=='compact'
  ?`<div class="origin-board-card-brief">${notes?`<p class="origin-board-card-description">${esc(notes)}</p>`:''}${checklistProgress?.next?`<p class="origin-board-card-next"><strong>次に確認</strong><span>${esc(checklistProgress.next)}</span></p>`:''}</div>`
  :'';
 if(phone())return originPhoneTaskRow(t,{board,select,drag,urgent,notes,checklistProgress,staleDays});
 const actions=`<div class="row-last">${statusSelect}<button type="button" class="origin-list-quick-edit" data-action="list-quick-edit" data-kind="tasks" data-id="${esc(t.id)}" aria-label="${esc(t.title)}を編集" title="タスクを編集">${icon('edit',15)}<span class="origin-task-edit-label">編集</span></button><button type="button" class="primary-mini" data-action="task-done" data-id="${esc(t.id)}" aria-label="${esc(t.title)}を${t.completed?'未完了に戻す':'完了にする'}">${t.completed?'戻す':'完了'}</button></div>`;
 const side=taskDensity==='compact'?originColumns.cells(t,urgent)
  :`<span class="item-assignee"><span class="origin-task-fact-label">担当</span><strong>${esc(t.assignee||'未設定')}</strong></span><span class="item-date ${urgent?'urgent':''}"><span class="origin-task-fact-label">期限</span><strong>${esc(dateText)}</strong></span>`;
 return `<div class="item-row ${board?'origin-board-card':''} ${selectedBulk.has(t.id)?'origin-task-selected':''}" ${drag?`data-card="${esc(t.id)}" draggable="true"`:''}><label class="origin-task-select-hit" ${select?'':'hidden'}><input type="checkbox" class="todo-check task-select-check" data-action="bulk-toggle" data-id="${esc(t.id)}" aria-label="一括選択：${esc(t.title)}" ${selectedBulk.has(t.id)?'checked':''}/></label><div class="origin-task-main">${board&&originProjects.parentOf(t)?`<span class="origin-board-parent">${esc(originProjects.parentOf(t).title)}</span>`:''}<button type="button" class="item-name" data-action="open" data-kind="tasks" data-id="${esc(t.id)}" title="${esc(t.title)}" aria-label="${esc(t.title)}の詳細を開く"><span class="origin-task-title-text">${board?originCategoryStyle.dot(t.category):''}${board&&t.number?`<span class="origin-board-card-number">#${t.number}</span>`:''}${esc(t.title)}</span><span class="origin-task-detail-arrow" aria-hidden="true">${icon('right',14)}</span></button><div class="row-under">${taskTag(t)} <span class="origin-task-meta">${originCategoryStyle.dot(t.category)}${esc(t.category||'分類なし')} · ${esc(t.priority||'中')}優先</span>${progressPill}${board?'':staleBadge}</div>${board?boardBrief:insight}</div>${board?`<div class="origin-board-card-foot">${boardFacts}${actions}</div>`:side+actions}</div>`;
}
// Pending and completed ToDos use bounded initial rendering, like tasks and notes.
const TODO_RENDER_BATCH=24;
let todoPendingLimit=TODO_RENDER_BATCH,todoCompletedLimit=TODO_RENDER_BATCH,todoLaterOpen=false;
// 「あとで」に送ったものは、その日になるまで未完了の一覧と件数に入れない。
function originLaterTodos(){return data.todos.filter(t=>window.WorkBoardDayFocus.isLater(t,base)).sort((a,b)=>a.later.localeCompare(b.later))}
function originPendingTodos(){return window.WorkBoardDayFocus.orderTodos(data.todos.filter(t=>!t.done&&!window.WorkBoardDayFocus.isLater(t,base)),base)}
// 検索しているときは、「あとで」に送ったものからも探す。
function originVisiblePendingTodos(){
 const matches=window.WorkBoardSearchText.matcher(todoQuery);
 return [...originPendingTodos(),...(todoQuery.trim()?originLaterTodos():[])].filter(t=>matches(t.title,t.memo));
}
const originDoneToday=t=>t.done&&key(new Date(t.completedAt))===base;
function originVisibleCompletedTodos(){
 const matches=window.WorkBoardSearchText.matcher(todoSearchHistory?todoQuery:'');
 return data.todos.filter(t=>t.done&&matches(t.title,t.memo))
   .slice().sort((a,b)=>(b.completedAt||b.updatedAt||0)-(a.completedAt||a.updatedAt||0));
}
function originTodoMore(bucket,mounted,total){
 if(mounted>=total)return '';
 const name=bucket==='pending'?'未完了':'完了履歴',remaining=total-mounted;
 return `<div class="origin-todo-more" role="group" aria-label="${name}の追加表示"><span>${mounted} / ${total}件を表示</span>
 <div class="origin-todo-more-actions"><button type="button" data-action="todo-load-more" data-value="${bucket}" aria-label="${name}のToDoをさらに${Math.min(TODO_RENDER_BATCH,remaining)}件表示">${icon('plus',15)} あと${Math.min(TODO_RENDER_BATCH,remaining)}件</button>
 <button type="button" data-action="todo-show-all" data-value="${bucket}" aria-label="${name}の残り${remaining}件をすべて表示">残りすべて</button></div></div>`;
}
function originTodoEmpty(query,completedCount){
 const searched=Boolean(query),hasDone=searched&&todoSearchHistory&&completedCount>0;
 const title=searched?'一致する未完了ToDoはありません':'未完了のToDoはありません';
 const guidance=searched?(hasDone?'完了履歴に'+completedCount+'件の一致があります。履歴を確認するか、検索を解除してください。':'検索語を変えるか、検索を解除してください。'):completedCount?'すべて完了しています。次のToDoは上の入力欄から追加できます。':'上の入力欄から新しいToDoを追加できます。';
 const action=searched?`<button type="button" class="primary-button" data-action="todo-clear-query">${icon('search',15)} 検索を解除</button>`:`<button type="button" class="primary-button" data-action="todo-new-focus">${icon('plus',15)} 新しいToDoを入力</button>`;
 return `<section class="origin-todo-empty" aria-label="ToDoの検索・登録案内"><span class="origin-todo-empty-icon" aria-hidden="true">${icon('todo',24)}</span><strong>${title}</strong><p>${esc(guidance)}</p><div class="origin-todo-empty-actions">${action}</div></section>`;
}
function renderTodos(){
 const done=originVisibleCompletedTodos(),pending=originPendingTodos(),later=originLaterTodos();
 // 進み具合は今日の分で数える。履歴には、前の日までに終えたものも並べる。
 const allDone=data.todos.filter(t=>t.done).length,totalDone=data.todos.filter(originDoneToday).length;
 const q=todoQuery.trim();
 const shown=originVisiblePendingTodos();
 const mountedPending=shown.slice(0,todoPendingLimit),mountedDone=done.slice(0,todoCompletedLimit);
 const pct=totalDone+pending.length?Math.round(totalDone/(totalDone+pending.length)*100):0;
 return `${head('ToDo','今すぐ取りかかることを、すばやく追加・確認できます。',`<span>未完了 ${pending.length}件</span>`)}
 <div class="origin-todo-summary" aria-label="ToDoの進捗">
   <div class="origin-todo-metrics"><span>未完了 <strong>${pending.length}</strong>件</span><span>今日の完了 <strong>${totalDone}</strong>件</span><span>進捗 <strong>${pct}%</strong></span></div>
   <div class="progress-track" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" aria-label="今日のToDoの完了率"><div class="progress-fill" style="--origin-progress:${pct/100}"></div></div>
 </div>
 <section class="surface origin-todo-main"><div class="surface-section">
   <div class="section-head"><h2>${icon('todo',18)} やること <span class="count">${pending.length}</span></h2><div class="origin-todo-section-actions"><button type="button" class="origin-todo-search-toggle" data-action="todo-history-jump" aria-label="完了履歴 ${allDone}件を確認" aria-controls="originCompletedTodos" aria-expanded="${todoCompletedOpen}" title="完了履歴へ移動">${icon('check',15)} 履歴 ${totalDone}件</button><button type="button" class="origin-todo-search-toggle" data-action="todo-search-toggle" aria-label="${todoSearchOpen?'ToDo検索を閉じる':'ToDoを検索'}" aria-expanded="${todoSearchOpen}" aria-controls="originTodoSearchPanel">${icon('search',15)} ${todoSearchOpen?'検索を閉じる':'検索'}</button><button type="button" class="text-button" data-action="new" data-kind="todos">詳しく追加 ${icon('plus',13)}</button></div></div>
   <form class="small-add origin-todo-add" data-form="quick-todo"><input name="title" placeholder="${phone()?'やることを入力':'やることを入力してEnter'}" maxlength="${snapshot.todoTitleMaxLength}" required autocomplete="off" aria-label="新しいToDo"/><button type="submit" aria-label="ToDoを追加">${icon('plus',16)}</button></form>${originListEntry.slot('todo')}
   <div class="origin-todo-search-row" id="originTodoSearchPanel" ${todoSearchOpen?'':'hidden'}><input id="originTodoQuery" type="search" aria-label="ToDoの件名・補足メモを検索" placeholder="ToDoの件名・メモを検索" autocomplete="off" value="${esc(todoQuery)}"/><button type="button" class="origin-jump-result" data-action="jump-result" data-kind="todos" aria-label="表示中のToDoの先頭へ移動" ${shown.length||(todoSearchHistory&&done.length)?'':'disabled'}>${icon('arrow',16)} <span>結果へ</span></button></div>
  <div class="origin-todo-search-history-wrap" ${todoSearchOpen?'':'hidden'}><button type="button" class="origin-todo-search-history" data-action="todo-search-history" aria-pressed="${todoSearchHistory}" aria-controls="originCompletedTodos">${icon('check',14)} 完了履歴も検索</button>${q&&shown.length?'<button type="button" class="origin-todo-search-history" data-action="todo-clear-query">検索語を解除</button>':''}</div>
 ${q?'<div class="origin-todo-search-result" role="status">表示 '+shown.length+'件 ／ 未完了 '+pending.length+'件'+(todoSearchHistory?' ・ 完了履歴 '+done.length+'件':'')+'</div>':''}
 <div class="origin-todo-list">${shown.length?mountedPending.map(todoRow).join('')+originTodoMore('pending',mountedPending.length,shown.length):originTodoEmpty(q,done.length)}</div>
 ${q?'':originTodoDays.laterList(later,todoLaterOpen,todoRow)}
   <div class="origin-todo-archive">
     <button type="button" class="origin-todo-archive-toggle" data-action="todo-completed-toggle" aria-expanded="${todoCompletedOpen}" aria-controls="originCompletedTodos"><span>${icon('check',16)} 完了したToDo <strong>${allDone}件</strong></span><span>${todoCompletedOpen?'閉じる':'履歴を見る'} ${icon('chevron',15)}</span></button>
     <div id="originCompletedTodos" ${todoCompletedOpen?'':'hidden'}>${todoCompletedOpen?(done.length?mountedDone.map(todoRow).join('')+originTodoMore('completed',mountedDone.length,done.length):(todoSearchHistory&&q?'<p class="quiet-small">一致する完了ToDoはありません。</p>':'<p class="quiet-small">まだ完了履歴はありません。</p>')):''}</div>
   </div>
 </div></section>`;
}
// 並べ替えの相手になる、1つ上と1つ下のToDo。期限で上に出ているものと「あとで」のものは、順番を変えられない。
function originTodoNeighbors(item){
 const fixed=t=>!t.done&&(window.WorkBoardDayFocus.isLater(t,base)||Boolean(t.due&&t.due<=base));
 const rows=data.todos.filter(t=>t.done===item.done&&(!t.done||originDoneToday(t))&&!fixed(t)),index=rows.findIndex(t=>t.id===item.id);
 return index<0?[]:[rows[index-1],rows[index+1]];
}
function todoRow(t){
 const memoText=String(t.memo||'').replace(/\s+/g,' ').trim();
 const memoChars=Array.from(memoText);
 const preview=memoChars.slice(0,160).join('')+(memoChars.length>160?'…':'');
  const completedStamp=Number(t.completedAt||0);
  const completedDateHtml=t.done?(completedStamp>0&&Number.isFinite(completedStamp)
    ?`<time class="origin-todo-completed-date" datetime="${new Date(completedStamp).toISOString()}">完了：${esc(new Date(completedStamp).toLocaleString('ja-JP',{year:'numeric',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}))}</time>`
    :'<span class="origin-todo-completed-date">完了日時未記録</span>'):'';
 if(phone()){
  const ui=window.WorkBoardOriginPhone,later=window.WorkBoardDayFocus.isLater(t,base);
  const box=`<input type="checkbox" class="todo-check" data-action="todo-check" data-id="${esc(t.id)}" ${t.done?'checked':''} aria-label="${esc(t.title)}を${t.done?'未完了へ戻す':'完了にする'}"/>`;
  return `<div class="todo-entry phone-row ${t.done?'is-complete':''}" data-id="${esc(t.id)}" ${t.done||later?'':'data-swipe="todos"'}><div class="phone-face">${ui.check({esc,title:t.title,done:t.done,late:!t.done&&Boolean(t.due&&t.due<base),control:box})}<div class="phone-main"><button type="button" class="todo-text ${t.done?'done':''}" data-action="open" data-kind="todos" data-id="${esc(t.id)}"><span class="phone-name">${esc(t.title)}</span></button><div class="phone-meta">${originTodoDays.tag(t)}${completedDateHtml}</div>${preview?`<p class="phone-note origin-todo-preview">${esc(preview)}</p>`:''}</div>${ui.more(esc,'todos',t.id,t.title)}</div></div>`;
 }
 return `<div class="todo-entry ${t.done?'is-complete':''}"><label class="origin-todo-check-hit"><input type="checkbox" class="todo-check" data-action="todo-check" data-id="${esc(t.id)}" ${t.done?'checked':''} aria-label="${esc(t.title)}を${t.done?'未完了へ戻す':'完了にする'}"/></label><div class="origin-todo-row-content"><button type="button" class="todo-text ${t.done?'done':''}" data-action="open" data-kind="todos" data-id="${esc(t.id)}" title="${esc(t.title)}">${esc(t.title)}</button>${originTodoDays.tag(t)}${preview?`<p class="origin-todo-preview">${esc(preview)}</p>`:''}${completedDateHtml}</div>${window.WorkBoardDayFocus.isLater(t,base)?'':originDayFocus.toggle('todos',t)}${originTodoDays.rowAction(t)}<button type="button" class="origin-list-quick-edit" data-action="list-quick-edit" data-kind="todos" data-id="${esc(t.id)}" aria-label="${esc(t.title)}を編集" title="ToDoを編集">${icon('edit',15)}</button><button type="button" class="todo-edit" data-action="open" data-kind="todos" data-id="${esc(t.id)}" aria-label="${esc(t.title)}の詳細を開く">${icon('right',15)}</button></div>`;
}
// A canonical write may remove a ToDo from its list. Keep the next available
// action at the same reading position, including when the next row was paged out.
function captureOriginTodoListReturn(id){
 if(view!=='todos'&&view!=='today')return null;
 const root=$('#workspace');
 const selector=view==='todos'?'.origin-todo-main .todo-entry':':is(.mini-todo,.right-stack .todo-entry)';
 const rows=[...root.querySelectorAll(selector)].filter(row=>row.getClientRects().length);
 const source=rows.find(row=>row.querySelector('[data-action="todo-check"]')?.dataset.id===id);
 if(!source)return null;
 const bucket=view==='today'?'today':source.closest('#originCompletedTodos')?'completed':'pending';
 const inBucket=rows.filter(row=>(view==='today'?'today':row.closest('#originCompletedTodos')?'completed':'pending')===bucket);
 const sourceIndex=inBucket.indexOf(source);
 const visibleOrder=bucket==='pending'?originVisiblePendingTodos():
   bucket==='completed'?originVisibleCompletedTodos():null;
 const order=visibleOrder?visibleOrder.map(item=>item.id):
   inBucket.map(row=>row.querySelector('[data-action="todo-check"]')?.dataset.id).filter(Boolean);
 const index=order.indexOf(id);
 const previous=inBucket[sourceIndex-1];
 return {view,room:snapshot.roomId,user:snapshot.currentUser,bucket,id,
   rowTop:source.getBoundingClientRect().top,
   nextId:index>=0?order[index+1]||'':'',
   previousId:index>=0?order[index-1]||'':'',
   previousTop:previous?.getBoundingClientRect().top??source.getBoundingClientRect().top};
}
function restoreOriginTodoListReturn(context,{sameItem=false,action='todo-check'}={}){
 if(!context||context.view!==view||context.room!==snapshot.roomId||
   context.user!==snapshot.currentUser||panelOpen)return false;
 const root=$('#workspace');
 const selector=context.bucket==='today'?':is(.mini-todo,.right-stack .todo-entry)':
   context.bucket==='completed'?'#originCompletedTodos .todo-entry':'.origin-todo-list .todo-entry';
 const rows=[...root.querySelectorAll(selector)].filter(row=>row.getClientRects().length);
 const lookup=id=>rows.find(row=>row.querySelector('[data-action="todo-check"]')?.dataset.id===id);
 let target=null,top=context.rowTop;
 if(sameItem)target=lookup(context.id);
 if(!target&&context.nextId)target=lookup(context.nextId);
 if(!target&&context.previousId){
   target=lookup(context.previousId);
   if(target)top=context.previousTop;
 }
 // Search editing returns to the query after the last match disappears.
 // Without a query, an empty pending list should offer "add", not archive.
 const queryInput=todoSearchOpen&&todoQuery.trim()?root.querySelector('#originTodoQuery'):null;
 const fallback=context.bucket==='today'
   ?root.querySelector('[data-form="quick-todo"] [name="title"]')||root.querySelector('[data-route="todos"]')
   :queryInput?.getClientRects().length
     ?queryInput
     :context.bucket==='completed'
       ?root.querySelector('.origin-todo-archive-toggle')||root.querySelector('.origin-todo-add [name="title"]')
       :root.querySelector('.origin-todo-add [name="title"]')||root.querySelector('.origin-todo-archive-toggle');
 const control=target?.querySelector('[data-action="'+action+'"]')||
   target?.querySelector('[data-action="todo-check"]')||fallback;
 if(!control||!control.getClientRects().length)return false;
 control.focus({preventScroll:true});
 if(!target){
   // After the final matching item is removed, reveal search or archive controls.
   control.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
   return true;
 }
 const rect=target.getBoundingClientRect();
 const maximum=Math.max(0,document.documentElement.scrollHeight-window.innerHeight);
 const destination=window.scrollY+rect.top-top;
 window.scrollTo({top:Math.max(0,Math.min(maximum,destination)),behavior:'instant'});
 return true;
}
function originScheduleMeta(e){
 const items=[];
 if(e.assignee)items.push('<span title="担当者：'+esc(e.assignee)+'">担当 '+esc(e.assignee)+'</span>');
 if(e.category)items.push('<span title="分類：'+esc(e.category)+'">分類 '+esc(e.category)+'</span>');
 return items.length?'<span class="origin-event-meta">'+items.join('')+'</span>':'';
}
function renderCalendar(){
 const monthly=scheduleView==='month',monthWeeks=monthly?window.WorkBoardCalendarLayout.monthWeeks(selectedDay):[];
 const start=monthly?parseDay(monthWeeks[0][0]):monday(parseDay(selectedDay)),end=addDay(start,monthly?monthWeeks.length*7-1:6),query=scheduleQuery.trim(),matchesWords=window.WorkBoardSearchText.matcher(query);
 const filterCount=Number(Boolean(query))+Number(scheduleAssignee!=='all')+
   (scheduleSearchScope==='all'?Number(scheduleCategory!=='all')+Number(Boolean(scheduleDateFrom))+Number(Boolean(scheduleDateTo)):0);
 // 日をまたぐ予定は、かかっているすべての日に出す。月の表示では、前後の月の日も数に入れない。
 const onDay=(event,day)=>event.date<=day&&event.endDate>=day;
 const inRange=monthly?[selectedDay.slice(0,7)+'-01',window.WorkBoardCalendarLayout.addDays(window.WorkBoardCalendarLayout.shiftMonth(selectedDay.slice(0,7)+'-01',1),-1)]:[key(start),key(end)];
 const weekAll=data.events.filter(e=>e.date<=inRange[1]&&e.endDate>=inRange[0]);
 const periodName=monthly?'この月':'この週',weekCountLabel=monthly?(selectedDay.slice(0,7)===base.slice(0,7)?'今月':'表示中の月'):originDisplayedWeekLabel(start);
 // A cross-week query does not erase the visible calendar week.
 const matchesConditions=e=>(scheduleAssignee==='all'||e.assignee===scheduleAssignee)
   &&matchesWords(e.title,e.location,e.assignee,e.category,e.desc);
 const shown=weekAll.filter(e=>scheduleSearchScope==='all'||matchesConditions(e));
 const hasGlobalCriteria=Boolean(query||scheduleAssignee!=='all'||scheduleCategory!=='all'||scheduleDateFrom||scheduleDateTo);
 const invalidSchedulePeriod=Boolean(scheduleDateFrom&&scheduleDateTo&&scheduleDateFrom>scheduleDateTo);
 const now=Date.now();
 const eventTime=e=>{
  const parsed=Date.parse(e.startAt);
  return Number.isFinite(parsed)?parsed:Date.parse(e.date+'T00:00:00')||0;
 };
 const compareGlobal=(a,b)=>{
  const at=eventTime(a),bt=eventTime(b);
  if(scheduleSearchSort==='newest')return bt-at||String(a.id).localeCompare(String(b.id));
  if(scheduleSearchSort==='oldest')return at-bt||String(a.id).localeCompare(String(b.id));
  const af=!originIsFinished('events',a,now),bf=!originIsFinished('events',b,now);
  if(af!==bf)return af?-1:1;
  return (af?at-bt:bt-at)||String(a.id).localeCompare(String(b.id));
 };
 const globalMatches=scheduleSearchScope==='all'&&hasGlobalCriteria&&!invalidSchedulePeriod
  ?data.events.filter(e=>matchesConditions(e)
    &&(scheduleCategory==='all'||e.category===scheduleCategory)
    &&(!scheduleDateFrom||e.date>=scheduleDateFrom)
    &&(!scheduleDateTo||e.date<=scheduleDateTo)):[];
 const scheduleCompletionCounts=originCompletionCounts(globalMatches.map(e=>originIsFinished('events',e,now)));
 const scheduleCompletionLabels={open:'終了前',done:'終了済みのみ'};
 const globalResults=globalMatches.filter(e=>originCompletionMatches(originIsFinished('events',e,now),scheduleCompletion)).sort(compareGlobal);
 const globalVisible=globalResults.slice(0,scheduleSearchLimit);
 const jumpCandidates=scheduleSearchScope==='all'?globalVisible:shown;
 // Use every sorted match as the inspector sequence, not only 30 rendered rows.
 scheduleGlobalResultIds=globalResults.map(event=>event.id);
 // Group the displayed week once instead of re-filtering all events for every day.
 const eventsByDay=new Map();
 for(const event of monthly?[]:shown){
   for(let day=event.date<key(start)?key(start):event.date;day<=event.endDate&&day<=key(end);day=shift(day,1)){
     if(!eventsByDay.has(day))eventsByDay.set(day,[]);
     eventsByDay.get(day).push(event);
   }
 }
 for(const events of eventsByDay.values())
   events.sort((a,b)=>a.time.localeCompare(b.time)||String(a.id).localeCompare(String(b.id)));
 const daysInWeek=[0,1,2,3,4,5,6].map(i=>{
   const date=addDay(start,i),dateKey=key(date);
   return {date,dateKey,events:eventsByDay.get(dateKey)||[]};
 });
 scheduleWeekResultIds=monthly?[...shown].sort((a,b)=>String(a.startAt).localeCompare(String(b.startAt))).map(event=>event.id):[...new Set(daysInWeek.flatMap(day=>day.events.map(event=>event.id)))];
 calendarRenderedMobile=window.innerWidth<=770;
 const mobile=scheduleView==='week'&&calendarRenderedMobile?daysInWeek.map(({date,dateKey,events})=>{
    const selected=dateKey===selectedDay;
    const condensed=scheduleWeekDensity==='compact'&&!selected;
    const expanded=scheduleExpandedDays.has(dateKey),visible=expanded?events:events.slice(0,ORIGIN_MOBILE_DAY_PREVIEW);
    const dayAction=condensed?'schedule-week-focus':'calendar-day';
    const dayActionLabel=condensed?dateLabel(dateKey)+'の予定を週の表示で開く':dateLabel(dateKey)+'の日の表示';
    return `<div class="agenda-day ${selected?'origin-selected':''} ${events.length?'':'origin-agenda-empty'} ${events.length>ORIGIN_MOBILE_DAY_PREVIEW?'origin-agenda-busy':''} ${condensed?'origin-agenda-compact-row':''}" data-date="${dateKey}">
     <div class="agenda-day-head">
       <button type="button" class="origin-agenda-day-label" data-action="${dayAction}" data-date="${dateKey}" aria-label="${esc(dayActionLabel)}" ${condensed?'aria-expanded="false"':''}>
         <span class="origin-agenda-day-line"><strong>${date.getMonth()+1}/${date.getDate()}（${days[date.getDay()]}）${dateKey===base?' · 今日':''}</strong><span class="origin-agenda-day-count">${events.length}件</span></span>
         ${condensed&&events.length?`<span class="origin-agenda-day-preview"><time>${esc(originCalendar.dayTime(events[0],dateKey))}</time> ${esc(events[0].title)}</span>`:''}
       </button>
       <button type="button" data-action="new" data-kind="events" data-date="${dateKey}" aria-label="${esc(dateLabel(dateKey))}に予定を追加">＋ 予定</button>
     </div>
     ${condensed?'':events.length?visible.map(e=>`<button class="agenda-entry" data-action="open" data-kind="events" data-id="${esc(e.id)}" title="${esc(e.title)}"><span class="agenda-time">${esc(originCalendar.dayTime(e,dateKey))}</span><span><span class="agenda-name">${esc(e.title)}</span>${e.location?`<span class="agenda-location">${esc(e.location)}</span>`:''}${originScheduleMeta(e)}</span></button>`).join(''):`<span class="quiet-small">${query||scheduleAssignee!=='all'?'条件に合う予定なし':'予定なし'}</span>`}
     ${!condensed&&events.length>ORIGIN_MOBILE_DAY_PREVIEW?`<button type="button" class="origin-agenda-more" data-action="schedule-day-expand" data-date="${dateKey}" aria-expanded="${expanded}" aria-label="${esc(dateLabel(dateKey))}の予定を${expanded?'折りたたむ':'すべて表示'}">${expanded?'折りたたむ':'残り'+(events.length-ORIGIN_MOBILE_DAY_PREVIEW)+'件を見る'} ${icon(expanded?'arrowUp':'chevron',14)}</button>`:''}
    </div>`;
 }).join(''):'';
 // Agenda scans scheduled days only; weekly view still shows all seven days.
 const agendaDays=scheduleView==='agenda'?daysInWeek.filter(({events})=>events.length>0):[];
 const agenda=scheduleView!=='agenda'?'':agendaDays.length
  ?agendaDays.map(({dateKey,events})=>`<section class="origin-agenda-group"><strong>${dateLabel(dateKey)} · ${events.length}件</strong>${events.map(e=>`<button class="origin-agenda-entry" data-action="open" data-kind="events" data-id="${esc(e.id)}" title="${esc(e.title)}"><time>${esc(originCalendar.dayTime(e,dateKey))}</time><strong>${esc(e.title)}</strong><small>${esc(e.location||'')}</small>${originScheduleMeta(e)}</button>`).join('')}</section>`).join('')
  :`<div class="origin-schedule-empty">${empty('この週に該当する予定はありません',query||scheduleAssignee!=='all'?'検索や担当者の条件を変更してください。':'上の「予定を追加」から登録できます。')}</div>`;
 // 月の表示では、前後の月にはみ出した日の予定も出す。
 const shownEvents=monthly?data.events.filter(e=>e.date<=key(end)&&e.endDate>=key(start)&&(scheduleSearchScope==='all'||matchesConditions(e))):shown;
 const focused=scheduleView==='day'?eventsByDay.get(selectedDay)||[]:[];
 const dayView=scheduleView==='day'?`<div class="origin-day-focus"><div class="origin-day-heading"><div><h2>${dateLabel(selectedDay)} <span>${focused.length}件</span></h2></div><div class="origin-day-controls"><button type="button" data-action="day-prev" aria-label="前の日へ">${icon('left',17)}</button><button type="button" data-action="day-next" aria-label="次の日へ">${icon('right',17)}</button></div></div>${!focused.length&&scheduleSearchScope==='week'&&(query||scheduleAssignee!=='all')&&weekAll.some(e=>onDay(e,selectedDay))?'<p class="quiet-small">条件に一致する予定はありません</p>':''}${originCalendar.grid(shownEvents,[selectedDay])}<button class="text-button origin-day-add" data-action="new" data-kind="events" data-date="${selectedDay}">${icon('plus',15)} この日に予定を追加</button></div>`:'';
 const weekJump=scheduleView==='week'&&calendarRenderedMobile?`<div class="origin-week-jump" role="group" aria-label="週間の日付へ移動">${daysInWeek.map(({date,dateKey,events})=>
   `<button type="button" data-action="schedule-week-focus" data-date="${dateKey}" aria-pressed="${dateKey===selectedDay}" aria-label="${dateLabel(dateKey)}の予定${events.length}件へ移動" class="${dateKey===base?'origin-week-today':''}"><span>${days[date.getDay()]}</span><strong>${date.getDate()}</strong><small>${events.length||''}</small></button>`).join('')}</div>`:'';
 const weekFooter=scheduleView==='week'&&calendarRenderedMobile?`<div class="origin-mobile-week-actions" role="group" aria-label="週を移動"><button type="button" data-action="week-prev">${icon('left',16)} 前の週</button><button type="button" class="origin-week-density-toggle" data-action="schedule-week-density" aria-pressed="${scheduleWeekDensity==='all'}">${scheduleWeekDensity==='all'?'選んだ日だけ開く':'すべての日を開く'}</button><button type="button" data-action="week-next">次の週 ${icon('right',16)}</button></div>`:'';

 const calendarBody=scheduleView==='day'?dayView:scheduleView==='agenda'?agenda:monthly?originCalendar.month(shownEvents,selectedDay,calendarRenderedMobile)
  :calendarRenderedMobile?`${weekJump}<div class="mobile-agenda" data-density="${scheduleWeekDensity}">${mobile}</div>${weekFooter}`
  :originCalendar.grid(shownEvents,daysInWeek.map(day=>day.dateKey));
 const globalPanel=scheduleSearchScope==='all'? `<section class="origin-schedule-global-results" aria-label="全期間の予定検索結果">
   <div class="origin-schedule-global-head"><strong>全期間の検索結果</strong><small role="status">${invalidSchedulePeriod?'期間を確認してください':hasGlobalCriteria?globalResults.length+'件一致'+(globalResults.length>globalVisible.length?' · '+globalVisible.length+'件表示':''):'条件を指定して検索してください'}</small></div>
   ${hasGlobalCriteria&&!invalidSchedulePeriod?originCompletionFilter('schedule-completion',scheduleCompletion,scheduleCompletionCounts,scheduleCompletionLabels):''}
   ${invalidSchedulePeriod?'<p class="origin-schedule-global-empty" role="alert">開始日が終了日より後です。期間を修正してください。</p>':
     !hasGlobalCriteria?'<p class="origin-schedule-global-empty">検索語・担当者・分類・期間のいずれかを指定すると、全期間から探せます。</p>':
     globalResults.length?`<div class="origin-schedule-global-list">${globalVisible.map(e=>`
       <article class="origin-schedule-global-item" data-id="${esc(e.id)}">
        <div class="origin-schedule-global-when"><time datetime="${esc(e.startAt||e.date)}"><strong>${esc(e.date.slice(5).replace('-','/'))}<span>（${esc(days[parseDay(e.date).getDay()])}）</span></strong><small>${esc(e.date.slice(0,4))}年 · ${esc(originCalendar.timeText(e))}</small></time></div>
        <div class="origin-schedule-global-info"><strong>${esc(e.title)}</strong>${e.location?'<small>'+esc(e.location)+'</small>':''}${originScheduleMeta(e)}</div>
        <div class="origin-schedule-global-actions"><button type="button" data-action="schedule-global-week" data-id="${esc(e.id)}" aria-label="${esc(e.title)}の週へ移動">該当週へ</button><button type="button" data-action="open" data-kind="events" data-id="${esc(e.id)}" aria-label="${esc(e.title)}の詳細を開く">詳細</button></div>
       </article>`).join('')}</div>${globalResults.length>globalVisible.length?`<button type="button" class="origin-schedule-global-more" data-action="schedule-global-more">さらに${Math.min(30,globalResults.length-globalVisible.length)}件表示</button>`:''}`:
      originCompletionHint('schedule-completion',scheduleCompletion,scheduleCompletionCounts,{open:'終了前の予定',done:'終了済みの予定'})||'<p class="origin-schedule-global-empty">一致する予定はありません。検索語や担当者を変更してください。</p>'}
  </section>`:'';

 const activeCriteriaText=[
   scheduleSearchScope==='all'?'範囲：全期間':'',
   query?'検索：'+scheduleQuery.trim():'',
   scheduleAssignee!=='all'?'担当：'+scheduleAssignee:'',
   scheduleSearchScope==='all'&&scheduleCategory!=='all'?'分類：'+scheduleCategory:'',
   scheduleSearchScope==='all'&&scheduleDateFrom?'開始：'+scheduleDateFrom:'',
   scheduleSearchScope==='all'&&scheduleDateTo?'終了：'+scheduleDateTo:''
 ].filter(Boolean);
 const activeCriteria=calendarRenderedMobile&&filterCount&&!scheduleFiltersOpen
   ?`<div class="origin-schedule-active-criteria" role="status" aria-live="polite" aria-label="適用中の予定検索条件">
     <span class="origin-schedule-criteria-text">${activeCriteriaText.map(t=>`<span class="origin-schedule-criteria-pill" title="${esc(t)}">${esc(t)}</span>`).join('')}</span>
     <strong>${scheduleSearchScope==='all'?'全期間 '+globalResults.length+'件一致':'表示 '+shown.length+'件 / 登録'+weekAll.length+'件'}</strong>
   </div>`:'';
 const movedSchedule=originScheduleMoveNotice
   ?data.events.find(item=>item.id===originScheduleMoveNotice.id
     &&item.date===originScheduleMoveNotice.date):null;
 const moveClearsFilters=scheduleSearchScope!=='week'
   ||Boolean(scheduleQuery.trim())||scheduleAssignee!=='all';
 const movedNotice=movedSchedule?`<section class="origin-schedule-move-notice"
   role="status" aria-live="polite" aria-label="更新した予定の移動先">
   <div class="origin-schedule-move-copy"><strong>予定の日付を変更しました</strong>
     <span>${esc(movedSchedule.title)} · ${esc(dateLabel(movedSchedule.date))}</span></div>
   <div class="origin-schedule-move-actions">
     <button type="button" data-action="schedule-move-open">${icon('calendar',15)} 変更先を見る${moveClearsFilters?'（検索条件を解除）':''}</button>
     <button type="button" data-action="schedule-move-dismiss">閉じる</button>
   </div>
 </section>`:'';
 // スマホでは、期間の文字そのものを押すと日付を選べる。
 const dateJump=`<input type="date" id="originDateJump" aria-label="表示する日付を選ぶ" value="${selectedDay}"/>`;
 const exportButton=`<button type="button" class="secondary-button" data-action="calendar-export">${icon('calendar',16)} 予定表へ書き出す</button>`;
 return `${head('予定','日・週・月・一覧を、用途に合わせて切り替えられます。',`<span>${weekCountLabel} ${weekAll.length}件</span>${phone()?'':exportButton}<button type="button" class="secondary-button origin-page-primary" data-action="new" data-kind="events">${icon('plus',16)} 予定を追加</button>`)}
 <div class="work-toolbar origin-schedule-toolbar"><div class="calendar-tools"><button data-action="week-prev" aria-label="前の${monthly?'月':'週'}">${icon('left')}</button><span class="period">${phone()?icon('calendar',18):''}<span>${monthly?Number(selectedDay.slice(0,4))+'年'+Number(selectedDay.slice(5,7))+'月':rangeLabel(selectedDay)}</span>${phone()?dateJump:''}</span><button data-action="week-next" aria-label="次の${monthly?'月':'週'}">${icon('right')}</button></div><div class="origin-calendar-controls">
  ${phone()?'':dateJump}
  <div class="origin-schedule-view" role="group" aria-label="予定の表示形式">${[['day','日'],['week','週'],['month','月'],['agenda','一覧']].map(([mode,label])=>`<button type="button" data-action="calendar-view" data-value="${mode}" class="${scheduleView===mode?'active':''}" aria-pressed="${scheduleView===mode}">${label}</button>`).join('')}</div>
  <button type="button" class="origin-schedule-filter-toggle" data-action="schedule-filter-toggle" aria-controls="originScheduleFilterPanel" aria-expanded="${scheduleFiltersOpen}" aria-label="予定の検索と絞り込みを${scheduleFiltersOpen?'閉じる':'開く'}">${icon('search',phone()?20:16)}${phone()?'':' 検索・絞り込み '}${filterCount?'<span class="origin-schedule-filter-count">'+filterCount+'件</span>':''}</button>
  <span class="origin-schedule-filter-summary" role="status" aria-live="polite">${scheduleSearchScope==='all'?'全期間 '+globalResults.length+'件':'表示 '+shown.length+' / '+weekAll.length+'件'}</span>
  <div id="originScheduleFilterPanel" class="origin-schedule-filter-panel" data-open="${scheduleFiltersOpen}" role="group" aria-label="予定の検索条件">
   <input type="search" id="originScheduleSearch" class="origin-calendar-search" value="${esc(scheduleQuery)}" placeholder="${scheduleSearchScope==='all'?'全期間の予定を検索':periodName+'の予定を検索'}" aria-label="予定を検索"/>
    <div class="origin-schedule-scope" role="group" aria-label="予定の検索範囲">
      <button type="button" data-action="schedule-search-scope" data-value="week" aria-pressed="${scheduleSearchScope==='week'}">${periodName}</button>
      <button type="button" data-action="schedule-search-scope" data-value="all" aria-pressed="${scheduleSearchScope==='all'}">全期間</button>
    </div>
   ${scheduleSearchScope==='all'?`<button type="button" class="origin-schedule-advanced-trigger" data-action="schedule-advanced-toggle" aria-expanded="${scheduleAdvancedOpen}" aria-controls="originScheduleAdvanced">詳細条件 ${scheduleCategory!=='all'||scheduleDateFrom||scheduleDateTo||scheduleSearchSort!=='upcoming'?'・指定中':''} ${icon('chevron',14)}</button><div id="originScheduleAdvanced" class="origin-schedule-advanced" role="group" aria-label="全期間の詳細条件" ${scheduleAdvancedOpen?'':'hidden'}>
    <label>分類<select id="originScheduleCategory" aria-label="予定の分類で絞り込む"><option value="all">すべての分類</option>${[...new Set(data.events.map(e=>e.category).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ja')).map(c=>`<option value="${esc(c)}" ${scheduleCategory===c?'selected':''}>${esc(c)}</option>`).join('')}</select></label>
    <label>開始日<input type="date" id="originScheduleFrom" aria-label="検索期間の開始日" value="${esc(scheduleDateFrom)}"/></label>
    <label>終了日<input type="date" id="originScheduleTo" aria-label="検索期間の終了日" value="${esc(scheduleDateTo)}"/></label>
    <label>並び順<select id="originScheduleSort" aria-label="全期間の検索結果の並び順">${[['upcoming','近日優先'],['newest','新しい順'],['oldest','古い順']].map(([v,l])=>`<option value="${v}" ${scheduleSearchSort===v?'selected':''}>${l}</option>`).join('')}</select></label>
   </div>`:''}
   <button type="button" class="origin-jump-result" data-action="jump-result" data-kind="events" aria-label="${scheduleSearchScope==='all'?'全期間の検索結果':periodName+'の予定'}の先頭へ移動" ${jumpCandidates.length?'':'disabled'}>${icon('arrow',16)} <span>結果へ</span></button>
   <select class="select-small" id="originScheduleAssignee" aria-label="予定担当者で絞り込む"><option value="all">担当者：全員</option>${[...new Set(data.events.map(e=>e.assignee).filter(Boolean))].map(a=>`<option value="${esc(a)}" ${scheduleAssignee===a?'selected':''}>${esc(a)}</option>`).join('')}</select>
  </div>
  ${filterCount?'<button type="button" class="origin-schedule-filter-reset" data-action="schedule-filter-reset" aria-label="予定の検索語・担当者・分類・期間などの条件を解除">条件を解除</button>':''}
  ${scheduleView==='agenda'||calendarRenderedMobile&&scheduleView==='week'?'':originCalendar.options()}

 </div><div class="spacer"></div><button class="secondary-button" data-action="pick-today" ${phone()?'aria-label="今日に戻る"':''}>${phone()?'今日':'今日に戻る'}</button></div>
 ${activeCriteria}${movedNotice}<section class="surface" ${phone()?'data-phone-page':''}>${calendarBody}<div class="calendar-footer"><span>${scheduleView==='agenda'||calendarRenderedMobile?'予定を押すと詳細を確認できます':'予定を押すと詳細、つまんで動かすと日時を変えられます。空いた所を押すと登録できます'}</span><span>表示 ${shown.length}件 ／ ${periodName} ${weekAll.length}件</span></div></section>${globalPanel}${phone()?`<div class="phone-end">${exportButton}</div>`:''}`;
}
const MEMO_RENDER_BATCH=24;
const memoColors=[['ivory','白'],['lemon','レモン'],['peach','ピーチ'],['mint','ミント'],['sky','スカイ'],['lavender','ラベンダー']];function memoColor(v){return memoColors.some(x=>x[0]===v)?v:'ivory'}
function originMemoBodyMarkup(body,format){return originNoteEditor?.markup(body,format)??esc(body)}
function originMemoMatchesQuery(m,query){return window.WorkBoardSearchText.matcher(query)(m.title,m.body,m.category,m.tags||[])}
function originVisibleMemos(){
 const query=memoQuery.trim();
 return data.memos.filter(m=>{
   if(memoColorFilter!=='all'&&memoColor(m.paperColor)!==memoColorFilter)return false;
   if(memoFilter==='pinned'&&!m.pinned)return false;
   if(memoFilter!=='all'&&memoFilter!=='pinned'&&m.category!==memoFilter)return false;
   return originMemoMatchesQuery(m,query);
 }).sort((a,b)=>{
   const pin=Number(Boolean(b.pinned))-Number(Boolean(a.pinned));
   if(pin)return pin;
   const fallback=Number(b.updated||0)-Number(a.updated||0)||String(a.id).localeCompare(String(b.id));
   if(memoSort==='title')return String(a.title||'').localeCompare(String(b.title||''),'ja')||fallback;
   if(memoSort==='category')return String(a.category||'').localeCompare(String(b.category||''),'ja')||fallback;
   return fallback;
 });
}
function renderNotes(){
 if(originStickyMemoModeV659==='personal'){
   return `${head('個人付箋','自分だけの付箋を整理できます。')}
     <div id="originStickyMountV659" aria-label="個人付箋"></div>`;
 }
 const query=memoQuery.trim();
 const items=originVisibleMemos();
 const mountedMemos=items.slice(0,memoVisibleLimit);
 const memoRemaining=items.length-mountedMemos.length;
 const categories=Array.from(new Set([...(memoBridge?.categories||[]),...data.memos.map(m=>m.category)].filter(Boolean)));
 // Provide contextual counts: each dimension ignores its own selected value.
 const categoryPool=data.memos.filter(m=>originMemoMatchesQuery(m,query)&&(memoColorFilter==='all'||memoColor(m.paperColor)===memoColorFilter));
 const colorPool=data.memos.filter(m=>originMemoMatchesQuery(m,query)&&(memoFilter==='all'||(memoFilter==='pinned'?Boolean(m.pinned):m.category===memoFilter)));
 const categoryCount=id=>categoryPool.filter(m=>id==='all'||(id==='pinned'?Boolean(m.pinned):m.category===id)).length;
 const colorCount=id=>colorPool.filter(m=>id==='all'||memoColor(m.paperColor)===id).length;
 const memoEmptyMarkup=data.memos.length?`<section class="origin-memo-empty" aria-label="検索結果が0件">
 <span class="origin-memo-empty-icon" aria-hidden="true">${icon('notes',28)}</span><strong role="status">該当するメモがありません</strong>
 <p>検索語・分類・色の条件を解除すると、保存済みのメモを再び確認できます。</p>
 <div class="origin-memo-empty-actions"><button class="primary-button" data-action="memo-reset" type="button">${icon('filter',15)} 絞り込みを解除</button>
 <button class="secondary-button" data-action="new" data-kind="memos" type="button">${icon('plus',15)} 新しいメモ</button></div></section>`
 :`<section class="origin-memo-empty" aria-label="メモの新規作成">
 <span class="origin-memo-empty-icon" aria-hidden="true">${icon('notes',28)}</span><strong role="status">メモはまだありません</strong>
 <p>業務手順や連絡先、繰り返し参照する情報をメモにまとめておけます。</p>
 <div class="origin-memo-empty-actions"><button class="primary-button" data-action="new" data-kind="memos" type="button">${icon('plus',15)} 最初のメモを書く</button></div></section>`;
 const filtered=memoFilter!=='all'||memoColorFilter!=='all'||Boolean(query);
 const memoConditionCount=Number(memoFilter!=='all')+Number(memoColorFilter!=='all')+Number(Boolean(query));
 const memoFilterSummary=[
   memoFilter==='pinned'?'固定のみ':memoFilter!=='all'?'分類：'+memoFilter:'',
   memoColorFilter!=='all'?'色：'+(memoColors.find(([id])=>id===memoColorFilter)?.[1]||memoColorFilter):'',
   query?'検索：'+memoQuery.trim():''
 ].filter(Boolean).map(value=>esc(value)).join(' / ');
 return `${head('業務メモ','分類や色、キーワードからメモを探せます。',`<span>保存 ${data.memos.length}件</span><button type="button" class="secondary-button origin-page-primary" data-action="new" data-kind="memos">${icon('plus',16)} メモを書く</button>`)}
 <div class="origin-memo-utility" data-mobile-advanced="${memoAdvancedOpen}">
  <input type="search" id="originMemoQuery" placeholder="メモを検索" aria-label="メモを検索" aria-description="タイトル・本文・タグを検索" title="タイトル・本文・タグを検索" autocomplete="off" value="${esc(memoQuery)}"/>
  <button type="button" class="origin-jump-result" data-action="jump-result" data-kind="memos" aria-label="表示中のメモの先頭へ移動" ${items.length?'':'disabled'}>${icon('arrow',16)} <span>結果へ</span></button>
  <div class="origin-mobile-advanced-switch"><button type="button" data-action="memo-advanced-toggle"
   aria-controls="originMemoColorFilters originMemoSort" aria-expanded="${memoAdvancedOpen}">
   ${icon('filter',15)} 詳細条件 ${memoConditionCount?`<span class="origin-advanced-count"><span class="origin-advanced-count-label">適用中 </span>${memoConditionCount}</span>`:''}${icon('chevron',14)}
  </button></div>
  <label for="originMemoSort">並び順 <select id="originMemoSort" aria-label="メモの並び順"><option value="updated" ${memoSort==='updated'?'selected':''}>最近の内容更新</option><option value="title" ${memoSort==='title'?'selected':''}>タイトル順</option><option value="category" ${memoSort==='category'?'selected':''}>分類順</option></select></label>
 </div>
 <div class="memo-toolbar"><div class="tab-pills" data-origin-scroll-key="memo-categories" role="group" aria-label="メモの分類で絞り込む">${[['all','すべて'],['pinned','固定'],...categories.map(x=>[x,x])].map(([id,label])=>`<button type="button" data-action="memo-filter" data-value="${esc(id)}" class="${memoFilter===id?'active':''}" aria-pressed="${memoFilter===id}" aria-label="${esc(label)}：${categoryCount(id)}件">${esc(label)}<small class="origin-memo-count" aria-hidden="true">${categoryCount(id)}</small></button>`).join('')}</div></div>
 <div class="origin-memo-filters" id="originMemoColorFilters" data-mobile-advanced="${memoAdvancedOpen}" data-origin-scroll-key="memo-colors" role="group" aria-label="メモの色で絞り込む">${[['all','全色'],...memoColors].map(([id,label])=>`<button type="button" data-action="memo-color-filter" data-value="${id}" class="${memoColorFilter===id?'active':''}" aria-pressed="${memoColorFilter===id}" aria-label="${esc(label)}：${colorCount(id)}件">${label}<small class="origin-memo-count" aria-hidden="true">${colorCount(id)}</small></button>`).join('')}</div>
 <div class="origin-memo-result" data-filtered="${filtered}"><span role="status">表示 ${items.length}件 ／ 全体 ${data.memos.length}件${memoRemaining>0?' · 画面に'+mountedMemos.length+'件':''}${memoFilterSummary?`<span class="origin-filter-current">${memoFilterSummary}</span>`:''}</span>
    <div class="origin-memo-result-actions"><div class="origin-memo-layout" role="group" aria-label="メモの表示形式">
    <button type="button" data-action="memo-layout" data-value="cards" aria-pressed="${memoLayout==='cards'}">カード</button>
    <button type="button" data-action="memo-layout" data-value="list" aria-pressed="${memoLayout==='list'}">一覧</button></div>
    ${filtered?'<button type="button" data-action="memo-reset">絞り込みを解除</button>':''}</div></div>
 <div class="memo-grid ${memoLayout==='list'?'origin-memo-list':''}">${items.length?mountedMemos.map(m=>`<div class="origin-memo-shell" data-paper-color="${memoColor(m.paperColor)}"><button class="memo-card" data-action="open" data-kind="memos" data-id="${esc(m.id)}" title="${esc(m.title)}"><span class="memo-icon">${icon('notes',19)}</span><h3>${esc(m.title)}</h3><p>${originMemoBodyMarkup(m.body,m.bodyFormat)}</p><span class="memo-bottom"><span class="origin-memo-metadata"><span class="origin-memo-category">${esc(m.category||'分類なし')}</span><time class="origin-memo-date">${Number.isFinite(m.updated)&&m.updated>0?new Date(m.updated).toLocaleDateString('ja-JP'):'更新日未設定'}</time></span><span class="${m.pinned?'origin-memo-pinned':'origin-memo-next'}">${m.pinned?'固定 '+icon('pin',15):icon('right',15)}</span></span></button><div class="origin-memo-action-row"><div class="origin-memo-colors"><span>色変更</span>${memoColors.map(([value,label])=>`<button type="button" class="origin-color-dot" data-paper-color="${value}" data-action="memo-color" data-id="${esc(m.id)}" data-value="${value}" aria-label="${esc(m.title)}を${label}に変更" title="${label}" aria-pressed="${memoColor(m.paperColor)===value}"></button>`).join('')}</div><button type="button" class="origin-list-quick-edit" data-action="list-quick-edit" data-kind="memos" data-id="${esc(m.id)}" aria-label="${esc(m.title)}を編集" title="メモを編集">${icon('edit',14)} <span class="origin-edit-label">編集</span></button></div></div>`).join(''):memoEmptyMarkup}</div>
 ${memoRemaining>0?`<div class="origin-memo-more" role="group" aria-label="メモの追加表示"><span>${mountedMemos.length} / ${items.length}件を表示</span><div class="origin-memo-more-actions"><button type="button" data-action="memo-load-more" aria-label="メモをさらに${Math.min(MEMO_RENDER_BATCH,memoRemaining)}件表示">${icon('plus',15)} あと${Math.min(MEMO_RENDER_BATCH,memoRemaining)}件</button><button type="button" data-action="memo-show-all" aria-label="残りのメモ${memoRemaining}件をすべて表示">残りすべて</button></div></div>`:''}`;
}
const singular={tasks:'タスク',todos:'ToDo',events:'予定',memos:'メモ',templates:'テンプレート',knowledge:'ナレッジ'};
function findItem(kind,id){return data[kind]?.find(x=>x.id===id)}
// Native schedule editor over the canonical (single-owner) schedule writer.
// Recurrence dates and overlaps are calculated by the canonical adapter.
// The Origin editor keeps one draft and requires a fresh review after edits.
function originScheduleBatchFields(v){
 const date=v.date||selectedDay;
 const methods=[['daily','毎日'],['weekdays','平日のみ'],['weekly','毎週・曜日指定'],['monthlyDay','毎月の指定日'],['monthlyNth','毎月の第N曜日'],['monthEnd','毎月末'],['lastWeekday','毎月の最終平日'],['yearly','毎年'],['dates','日付を個別指定']];
 return `<details class="origin-task-optional origin-batch-options"><summary>繰り返し・複数日登録</summary><div class="origin-task-extra-grid">
 <label class="form-field full"><span><input type="checkbox" name="batchEnabled"/>複数の予定をまとめて作成する</span></label>
 <div id="originBatchFields" class="form-grid" hidden>
 <label class="form-field">登録方法<select name="batchMethod">${methods.map(([value,label])=>`<option value="${value}">${label}</option>`).join('')}</select></label>
 <label class="form-field" data-batch-field="interval">間隔（1〜36）<input name="batchInterval" type="number" min="1" max="36" value="1"/></label>
 <fieldset class="form-field full" data-batch-field="weekdays"><legend>対象曜日</legend><div class="origin-batch-weekdays">${days.map((d,i)=>`<label><input name="batchWeekdays" type="checkbox" value="${i}" ${i===parseDay(date).getDay()?'checked':''}/>${d}</label>`).join('')}</div></fieldset>
 <label class="form-field" data-batch-field="monthDay">毎月の何日<input name="batchMonthDay" type="number" min="1" max="31" value="${parseDay(date).getDate()}"/></label>
 <label class="form-field" data-batch-field="nth">第何週<select name="batchNth">${[['1','第1'],['2','第2'],['3','第3'],['4','第4'],['5','第5'],['last','最終']].map(([v,l])=>`<option value="${v}">${l}</option>`).join('')}</select></label>
 <label class="form-field" data-batch-field="nthWeekday">何曜日<select name="batchNthWeekday">${days.map((d,i)=>`<option value="${i}" ${i===parseDay(date).getDay()?'selected':''}>${d}曜日</option>`).join('')}</select></label>
 <label class="form-field full" data-batch-field="dates">登録する日付<textarea name="batchDates" placeholder="YYYY-MM-DD（改行またはカンマ区切り）">${esc(date)}</textarea></label>
 <label class="form-field" data-batch-field="endMode">終了条件<select name="batchEndMode"><option value="count">件数で指定</option><option value="date">終了日まで</option></select></label>
 <label class="form-field" data-batch-field="count">作成件数（最大200）<input name="batchCount" type="number" min="1" max="200" value="4"/></label>
 <label class="form-field" data-batch-field="endDate">終了日${originDateControl('batchEndDate',date)}</label>
 <button class="secondary-button" type="button" data-action="schedule-preview">作成日を確認</button>
 <div id="originBatchReview" class="form-field full origin-batch-review" role="status" aria-live="polite">条件を指定し、作成日を確認してください。</div>
 </div></div></details>`;
}
function syncOriginBatchFields(form){
 const fields=form.querySelector('#originBatchFields');if(!fields)return;
 const enabled=form.elements.batchEnabled.checked,method=form.elements.batchMethod.value;
 fields.hidden=!enabled;
 const visible={interval:!['dates','weekdays'].includes(method),weekdays:method==='weekly',monthDay:method==='monthlyDay',nth:method==='monthlyNth',nthWeekday:method==='monthlyNth',dates:method==='dates',endMode:method!=='dates',count:method!=='dates'&&form.elements.batchEndMode.value==='count',endDate:method!=='dates'&&form.elements.batchEndMode.value==='date'};
 fields.querySelectorAll('[data-batch-field]').forEach(group=>{group.hidden=!visible[group.dataset.batchField]});
 fields.querySelectorAll('input,select,textarea').forEach(control=>{control.disabled=!enabled||Boolean(control.closest('[data-batch-field]')?.hidden)});
}
function originBatchCommand(form){
 const fd=new FormData(form);
 return {type:'schedule.preview-batch',revision:0,ownerRoom:form.dataset.ownerRoom,ownerUser:form.dataset.ownerUser,
 values:{title:String(fd.get('title')||'').trim(),startAt:String(fd.get('startAt')||''),endAt:String(fd.get('endAt')||''),assignee:String(fd.get('assignee')||''),category:String(fd.get('category')||''),relatedTaskId:String(fd.get('relatedTaskId')||''),location:String(fd.get('location')||''),memo:String(fd.get('memo')||'')},
 copyConfig:{method:String(fd.get('batchMethod')||'daily'),startDate:String(fd.get('startAt')||'').slice(0,10),interval:Number(fd.get('batchInterval')||1),count:Number(fd.get('batchCount')||4),endMode:String(fd.get('batchEndMode')||'count'),endDate:String(fd.get('batchEndDate')||''),selectedDates:String(fd.get('batchDates')||''),weekdays:fd.getAll('batchWeekdays').map(Number),monthDay:Number(fd.get('batchMonthDay')||1),nth:String(fd.get('batchNth')||'1'),nthWeekday:Number(fd.get('batchNthWeekday')||0)}};
}
function invalidateOriginBatchReview(form){
 if(!form?.querySelector('#originBatchReview'))return;
 delete form.dataset.batchReviewed;
 form.querySelector('#originBatchReview').textContent='条件を指定し、作成日を確認してください。';
}
async function previewOriginBatch(form){
 if(busy||!form?.elements.batchEnabled?.checked||!form.reportValidity())return;
 const command=originBatchCommand(form),signature=JSON.stringify(command);
 busy=true;markOriginEditorSaving(true,command);
 try{
  const result=await bridge.dispatch(command);
  if(!form.isConnected)return;
  if(!result?.ok){invalidateOriginBatchReview(form);notify('作成日を計算できませんでした。日時と繰り返し条件を確認してください。');return}
  if(JSON.stringify(originBatchCommand(form))!==signature)return;
  form.dataset.batchReviewed=signature;
  const clashes=new Set((result.conflicts||[]).map(x=>x.date));
  form.querySelector('#originBatchReview').innerHTML=`<strong>${result.count}件の作成日</strong><div class="origin-batch-dates">${result.dates.map(date=>`<span class="tag ${clashes.has(date)?'overdue':''}">${esc(date)}${clashes.has(date)?' · 時間重複':''}</span>`).join('')}</div><p>${clashes.size?'既存予定との時間重複があります。登録時に再確認します。':'この日程で登録します。'}条件や予定内容を変更すると再確認が必要です。</p>`;
 }catch(error){invalidateOriginBatchReview(form);notify('作成日の確認に失敗しました。入力内容は保持しています。');}
 finally{busy=false;markOriginEditorSaving(false)}
}
// The shared date-segments controller turns these into 年/月/日 時:分 fields.
function originDateControl(name,value,mode='date',required=false){
 return `<input type="${mode==='datetime'?'datetime-local':'date'}" name="${esc(name)}" value="${esc(value||'')}" ${required?'required':''}/>`;
}
function attachOriginDateControls(root){if(root)window.WorkBoardDateSegments?.attach(root)}
// Moving the start keeps the meeting length, so the end is not left behind.
function keepOriginScheduleDuration(form,start){
 const end=form.elements.namedItem('endAt'),before=new Date(form.dataset.startAt||''),after=new Date(start.value),until=new Date(end?.value||'');
 if(!Number.isFinite(after.getTime()))return;
 form.dataset.startAt=start.value;
 if(!Number.isFinite(before.getTime())||!Number.isFinite(until.getTime())||until<=before||+after===+before)return;
 window.WorkBoardDateSegments?.setValue(end,scheduleLocalInput(new Date(+until+(after-before))));
}
function originScheduleEditor(v,id){
 const date=/^\d{4}-\d{2}-\d{2}$/.test(v.date||'')?v.date:selectedDay;
 const start=scheduleLocalInput(v.startAt)||date+'T09:00';
 const end=scheduleLocalInput(v.endAt)||date+'T10:00';
 const assignee=v.assignee||snapshot.currentUser;
 const category=v.category||snapshot.categories[0]||'その他';
 const options=(items,current)=>[...new Set([current,...(items||[])].filter(Boolean))]
   .map(x=>`<option value="${esc(x)}" ${x===current?'selected':''}>${esc(x)}</option>`).join('');
 return `${v.originTaskDraft||!phone()?`<div class="origin-schedule-intro"><strong>${v.originTaskDraft?'タスクから関連予定を作成':'予定を登録・編集'}</strong><p>${v.originTaskDraft?'タスク名と関連付けを引き継ぎました。日時は仮入力です。確認してから登録してください。':'日時と担当者を選び、この画面でそのまま保存できます。'}</p></div>`:''}
 <div class="form-grid">
 <label class="form-field full">予定名<input name="title" value="${esc(v.title||'')}" maxlength="80" required placeholder="例：部署ミーティング"/></label>
 ${originCalendar.editorMarkup(start,end)}
 <label class="form-field" data-schedule-times>開始日時${originDateControl('startAt',start,'datetime',true)}</label>
 <label class="form-field" data-schedule-times>終了日時${originDateControl('endAt',end,'datetime',true)}</label>
 <div class="form-field full origin-schedule-duration" data-schedule-times role="group" aria-label="所要時間"><span>所要時間</span><button type="button" data-action="schedule-duration" data-minutes="30">30分</button><button type="button" data-action="schedule-duration" data-minutes="60">1時間</button><button type="button" data-action="schedule-duration" data-minutes="120">2時間</button></div>
 <label class="form-field">担当者<select name="assignee" required>${options(snapshot.assignees,assignee)}</select></label>
 <label class="form-field">分類<select name="category" required>${options(snapshot.categories,category)}</select></label>
 <div class="form-field full origin-related-picker" role="group" aria-label="関連するタスク"><span>関連するタスク（任意）</span>${originTaskPickField('relatedTaskId',v.relatedTaskId||'','related-task-pick','related-task-clear')}<span id="originRelatedTaskHint" class="origin-related-picker-hint" role="status" aria-live="polite"></span></div>
 <label class="form-field full">場所・方法<input name="location" maxlength="60" value="${esc(v.location||'')}" placeholder="会議室・オンラインなど"/></label>
 <label class="form-field full">メモ<textarea name="memo" maxlength="1000" placeholder="議題や補足">${esc(v.desc||'')}</textarea></label>
 </div><div id="originScheduleClash" class="origin-schedule-clash" role="status" hidden></div><p id="originScheduleError" class="origin-schedule-error" role="alert" hidden></p>
 ${v.recurrenceSeriesId?'<p class="origin-schedule-note">繰り返し予定のこの1件のみ編集し、系列の設定は維持します。</p>':''}
 ${!id?originScheduleBatchFields(v):''}
`;
}

// A picked task is shown by name; the hidden field keeps its id for the existing save paths.
function originTaskPickName(id){return !id?'タスクを選択':findItem('tasks',id)?.title||'以前の関連タスク（現在は参照できません）'}
function originTaskPickField(name,id,pickAction,clearAction){
 return `<div class="origin-task-pick"><button type="button" class="origin-task-pick-open" data-action="${pickAction}" data-picked="${Boolean(id)}">${icon('search',16)}<span>${esc(originTaskPickName(id))}</span></button><button type="button" class="secondary-button" data-action="${clearAction}" ${id?'':'hidden'}>解除</button><input type="hidden" name="${name}" value="${esc(id)}"/></div>`;
}
function setOriginTaskPick(field,id){
 field.querySelector('input').value=id;
 const open=field.querySelector('.origin-task-pick-open');
 open.dataset.picked=String(Boolean(id));open.querySelector('span').textContent=originTaskPickName(id);
 field.querySelector('.secondary-button').hidden=!id;
}
async function pickOriginTask(title,tasks,selectedId=''){
 try{
  const {openOriginTaskPicker}=await import('./origin-task-picker.js');
  return await openOriginTaskPicker({mount,title,tasks,roomId:snapshot.roomId,currentUser:'自分',selectedId});
 }catch(error){console.error('Task picker failed',error);notify('タスクの選択画面を開けませんでした。通信状態を確認してください。');return null;}
}
function setOriginRelatedTask(id,hint=''){
 const form=$('#editForm'),field=form?.querySelector('.origin-related-picker .origin-task-pick');
 if(!field)return;
 setOriginTaskPick(field,id);
 form.querySelector('#originRelatedTaskHint').textContent=hint;
 invalidateOriginBatchReview(form);updateOriginDraftState();
}
function taskCheckRow(x={}){return '<div class="origin-checkrow">'+window.WorkBoardOriginListEntry.grip+'<input type="checkbox" name="checkDone" aria-label="この項目を完了にする" '+(x.done?'checked':'')+'/><input type="text" name="checkText" maxlength="180" value="'+esc(x.text||'')+'" aria-label="チェック項目の内容" placeholder="作業項目を入力"/><button type="button" data-action="task-check-remove" aria-label="このチェック項目を削除" title="削除">'+icon('trash',14)+'</button></div>'}
function taskCheckboxRows(v){return (v.checklist||[]).map(taskCheckRow).join('')}
let originInboxSection='important',originInboxGenre='all',originInboxReadFilter='all',originInboxQuery='',originInboxLimit=40;
let originInboxBusy=false,originInboxUser='',originInboxPreviousOverflow='';
// Temporary return target for an inspector opened from the inbox; never persisted.
let originInboxReturn=null;
// Messaging unread counts are a live projection of the approved session.
// Do not copy private message contents into the legacy workflow inbox.
let originMessagingUnreadSummary=null;
function currentOriginMessagingUnread(){
 const current=bridge.readSnapshot(),saved=originMessagingUnreadSummary;
 if(!saved||window.WORK_BOARD_MESSAGING?.enabled!==true
  ||current?.connectionMode!=='remote-online'||saved.roomId!==current.roomId||saved.user!==current.currentUser
  ||saved.roomId!==snapshot?.roomId||saved.user!==snapshot?.currentUser)return null;
 return saved.value;
}
function originMessagingUnreadCount(){const value=currentOriginMessagingUnread();return value?value.unread+value.invites:0;}
// まとめを開いているタスク、時刻を選んでいるお知らせ、「あとで確認」の一覧を開いているか。
let originInboxOpenGroups=new Set(),originInboxLaterChoosing='',originInboxLaterOpen=false,originInboxShownGroups=[];
const originNoticeList=window.WorkBoardNoticeListCore;
// 1行にまとめた行なら、その中のお知らせすべてのID。
function originInboxMemberIds(id){
 if(!id.startsWith('group:'))return [id];
 return originInboxShownGroups.find(row=>row.id===id)?.members.map(row=>row.id)||[];
}
function originInboxLaterChoices(id){
 return `<div class="origin-inbox-later" role="group" aria-label="もう一度知らせる時刻">${originNoticeList.laterTimes(Date.now()).map(item=>`<button type="button" data-action="origin-inbox-later-set" data-id="${esc(id)}" data-value="${item.at}" title="${esc(originNoticeList.timeText(item.at))}">${item.label}</button>`).join('')}</div>`;
}
function originInboxLaterMarkup(){
 const later=Object.entries(window.WorkBoardWorkflowV152?.laterInbox?.()||{}).map(([id,item])=>({id,at:window.WorkBoardNoticeLater.until(id),title:findItem('tasks',String(item.taskId||''))?.title||item.title||'お知らせ'})).sort((a,b)=>a.at-b.at);
 if(!later.length)return '';
 return `<div class="origin-inbox-muted">「あとで確認」にしたお知らせが${later.length}件あります。<button type="button" data-action="origin-inbox-later-list" aria-expanded="${originInboxLaterOpen}">${originInboxLaterOpen?'閉じる':'見る'}</button>
 ${originInboxLaterOpen?`<ul class="origin-inbox-later-list">${later.map(item=>`<li><span><strong>${esc(item.title)}</strong><small>${esc(originNoticeList.timeText(item.at))}に戻ります</small></span><button type="button" data-action="origin-inbox-later-back" data-id="${esc(item.id)}">今すぐ戻す</button></li>`).join('')}</ul>`:''}</div>`;
}
async function originInboxLater(id,at){
 if(originInboxBusy)return;
 const cursor=at?originInboxReadCursor(id):null,ids=originInboxMemberIds(id);
 originInboxBusy=true;originInboxLaterChoosing='';renderOriginInbox();
 const saved=await window.WorkBoardNoticeLater.set(ids,at);
 originInboxBusy=false;renderOriginInbox();
 notify(!saved?'保存できませんでした。通信を確認して、もう一度お試しください。':at?originNoticeList.timeText(at)+'にもう一度出します。':'受信箱に戻しました。');
 if(cursor)restoreOriginInboxReadCursor(cursor,saved);
}
function originInboxUnreadWeight(row){return row.notification&&!row.readAt?(row.messageCount??1):0;}
function setOriginMessagingUnreadSummary(value){
 const current=bridge.readSnapshot();
 originMessagingUnreadSummary=value?{roomId:current.roomId,user:current.currentUser,value}:null;
 originInboxUpdateBadge();
 if($('#originInboxDialog')?.open)renderOriginInbox();
}
function originInboxStamp(value){
 const n=Number(value);
 if(Number.isFinite(n)&&n>0)return n<1e11?n*1000:n;
 const date=Date.parse(String(value||''));
 return Number.isFinite(date)?date:0;
}
// In Origin, the subject is the work item, not the generic event verb.
// Keep the original title/body on each row for backwards-compatible searching.
function originInboxDisplay(row){
 if(row.kind==='messaging')return {subject:row.title,detail:'会話を開いて確認してください。'};
 const title=String(row.title||'').trim(),body=String(row.body||'').trim();
 const generic=new Set(['予定を作成','予定を更新','タスクを作成','タスクを更新',
  'コメントが追加されました','コメントに返信がありました',
  'コメントにリアクションがありました','@メンションされました',
  '担当になりました','状態が変更されました','更新があります','お知らせ']);
 const templated=generic.has(title);
 const removeActor=text=>{
  const actor=String(row.actor||'').trim();
  return actor&&(text.startsWith(actor+'：')||text.startsWith(actor+':'))
   ?text.slice(actor.length+1).trim():text;
 };
 let subject=String(row.targetTitle||'').trim(),detail=body;
 if(row.type==='status'&&body.includes('｜')){
  const [change,...rest]=body.split('｜');
  if(!subject)subject=rest.join('｜').trim();
  detail=change.trim();
 }
 if(!subject&&body){
  // A deleted or inaccessible target has no available title. Prefer useful
  // content to repeating a generic event phrase.
  subject=['mention','reply','comment','reaction','watch'].includes(row.type)?removeActor(body)||body:body;
  detail='';
 }
 if(!subject&&!templated)subject=title;
 if(!subject)subject=row.notification?'対象のタスクを確認できません':'対象名がありません';
 if(!row.notification||detail===subject)detail='';
 // The actor is already shown in the metadata next to the timestamp.
 detail=removeActor(detail);
 if(title&&!templated&&title!==subject)
  detail=[title,detail].filter(Boolean).join(' · ');
 return {subject,detail};
}
function originInboxData(){
 const inbox=window.WorkBoardWorkflowV152?.inboxFor?.()||{};
 const priority=new Set(['mention','reply','comment','reaction','assign','watch','rule']);
 // Task references in the canonical inbox are ID-only. Resolve accessible
 // names from the current shared snapshot without persisting derived fields.
 const taskNames=new Map((snapshot?.tasks||[]).filter(t=>t?.id)
  .map(t=>[String(t.id),String(t.title||'').trim()]));
 const important=[],activity=[];
 const messaging=currentOriginMessagingUnread(),messageCount=messaging?messaging.unread+messaging.invites:0;
 if(messageCount>0){
  const parts=[];
  if(messaging.unread)parts.push((messaging.complete?'未読メッセージ ':'取得済みの未読メッセージ ')+(messaging.unread>=100?'99+':messaging.unread)+'件');
  if(messaging.invites)parts.push('グループ招待 '+messaging.invites+'件');
  important.push({id:'messaging:unread-summary',type:'message',createdAt:0,readAt:0,notification:true,
   title:parts.join(' / '),body:'',actor:'',label:'メッセージ',targetTitle:'',category:'message',kind:'messaging',targetId:'',messageCount});
 }
 const labels={mention:'メンション',reply:'返信',comment:'コメント',reaction:'リアクション',assign:'担当依頼',watch:'見守り',rule:'自動のきまり',status:'状態変更',update:'通知',create:'新規作成'};
 for(const [id,x] of Object.entries(inbox)){
  if(!x||typeof x!=='object')continue;
  const type=String(x.type||'update'),isImportant=priority.has(type);
  // 「あとで確認」から戻ったものは、戻った時刻の新しさで並べる。
  const row={id:String(id),type,createdAt:Math.max(originInboxStamp(x.createdAt),Number(x.readAt)?0:window.WorkBoardNoticeLater?.until(id)||0),readAt:Number(x.readAt)||0,notification:true,
   title:String(x.title||'お知らせ'),body:String(x.body||''),actor:String(x.actor||''),label:labels[type]||'通知',
   targetTitle:taskNames.get(String(x.taskId||''))||'',
   category:isImportant?(['reaction','comment','watch'].includes(type)?'conversation':type):(type==='status'?'status':'notice'),
   kind:'tasks',targetId:String(x.taskId||'')};
  (isImportant?important:activity).push(row);
 }
 // The presentation bridge intentionally omits creation metadata. Use the
 // canonical room-scoped collection caches for timestamps, while the current
 // bridge snapshot remains the authority for visible IDs and latest revisions.
 // This is a current-state summary, not an append-only audit history.
 const room=String(snapshot?.roomId||'');
 const cachedRecords=collection=>{
  if(!room)return new Map();
  let raw=[];
  try{
   const key='system-task-'+(collection==='tasks'?'tasks':'schedules')+':'+room;
   const parsed=JSON.parse(localStorage.getItem(key)||'[]');
   if(Array.isArray(parsed))raw=parsed;
  }catch(error){/* Cache unavailable; the bridge still supplies visible records. */}
  return new Map(raw.filter(item=>item&&item.id).map(item=>[String(item.id),item]));
 };
 for(const [kind,items,label] of [['tasks',snapshot?.tasks||[],'タスク'],['events',snapshot?.schedules||[],'予定']]){
  const cache=cachedRecords(kind);
  for(const current of items){
   if(!current?.id)continue;
   const saved=cache.get(String(current.id))||{};
   const created=originInboxStamp(saved.createdAt||current.createdAt);
   const updated=originInboxStamp(current.updatedAt||saved.updatedAt);
   const revision=Math.max(Number(saved.revision)||0,Number(current.revision)||0);
   const base={notification:false,readAt:0,category:kind==='tasks'?'task':'schedule',
    kind,targetId:String(current.id),body:String(current.title||label),
    targetTitle:String(current.title||'').trim()};
   if(created)activity.push({...base,id:kind+':created:'+current.id,createdAt:created,
    title:label+'を作成',label:label+'・作成',actor:String(saved.createdBy||'')});
   if(created&&updated>created&&revision>1)
    activity.push({...base,id:kind+':updated:'+current.id,createdAt:updated,
     title:label+'を更新',label:label+'・更新',actor:String(saved.updatedBy||'')});
  }
 }
 const sorter=(a,b)=>b.createdAt-a.createdAt||a.id.localeCompare(b.id);
 return {important:important.sort(sorter),activity:activity.sort(sorter),unread:Object.values(inbox).filter(x=>x&&!Number(x.readAt)).length,messageCount};
}
let originAppEntry=null;
function originInboxUpdateBadge(){
 const count=Number(window.WorkBoardWorkflowV152?.unreadCount?.()||0)+originMessagingUnreadCount();
 originAppEntry?.setBadge(count);
 const badge=$('#originInboxBadge'),trigger=$('#originInboxButton');
 if(badge){badge.hidden=count===0;badge.textContent=count>99?'99+':String(count)}
 if(trigger)trigger.setAttribute('aria-label',count?'受信箱を開く・未読'+count+'件':'受信箱を開く');
}
function renderOriginInbox(){
 const dialog=$('#originInboxDialog');
 if(!dialog?.open)return;
 if(originInboxUser!==snapshot.currentUser){closeOriginInbox(false);return}
 const all=originInboxData(),important=originInboxSection==='important',rows=important?all.important:all.activity;
 const options=important?[['all','すべて'],['mention','メンション'],['reply','返信'],['assign','担当依頼'],['conversation','コメント・反応'],['rule','自動のきまり']]
  :[['all','すべて'],['task','タスク'],['schedule','予定'],['status','状態変更'],['notice','その他']];
 if(important&&(all.messageCount||originInboxGenre==='message'))options.push(['message','メッセージ']);
 const matches=window.WorkBoardSearchText.matcher(originInboxQuery);
 const found=rows.filter(row=>(originInboxGenre==='all'||row.category===originInboxGenre)
  &&(!important||originInboxReadFilter==='all'||(originInboxReadFilter==='unread'?!row.readAt:!!row.readAt))
  &&matches(row.title,row.body,row.targetTitle,row.label,row.actor))
  // Unread notification records come first; activity projections are not treated as unread.
  // Keep the original newest-first order inside both groups.
  .sort((a,b)=>Number(b.kind==='messaging')-Number(a.kind==='messaging')||Number(Boolean(b.notification&&!b.readAt))-Number(Boolean(a.notification&&!a.readAt))
   ||b.createdAt-a.createdAt||a.id.localeCompare(b.id));
 const list=$('#originInboxList'),genre=$('#originInboxGenres'),active=mount.activeElement,scroll=list.scrollTop;
 const fromList=Boolean(active&&list.contains(active)),fromGenre=Boolean(active&&genre.contains(active));
 const focusId=active?.dataset?.id,focusAction=active?.dataset?.action,focusValue=active?.dataset?.value;
 const focusNotification=fromList?active.closest('[data-inbox-id]')?.dataset.inboxId:undefined;
 $('#originInboxImportantCount').textContent=all.important.reduce((sum,row)=>sum+originInboxUnreadWeight(row),0)+'件未読';
 $('#originInboxActivityCount').textContent=all.activity.length+'件';
 dialog.querySelectorAll('[data-action="origin-inbox-section"]').forEach(button=>{
  const isSelected=button.dataset.value===originInboxSection;
  button.setAttribute('aria-selected',String(isSelected));button.tabIndex=isSelected?0:-1;
 });
 $('#originInboxReadLabel').hidden=!important;
 $('#originInboxReadFilter').value=originInboxReadFilter;
 genre.innerHTML=options.map(([id,label])=>{
  const categoryRows=rows.filter(row=>id==='all'||row.category===id);
  const unread=categoryRows.reduce((sum,row)=>sum+originInboxUnreadWeight(row),0);
  const aria=label+' '+categoryRows.length+'件'+(unread?'、未読'+unread+'件':'');
  return `<button type="button" data-action="origin-inbox-genre" data-value="${id}" aria-label="${esc(aria)}" aria-pressed="${originInboxGenre===id}">${esc(label)} <small>${categoryRows.length}</small>${unread?` <span class="origin-inbox-unread-count" aria-hidden="true">未読${unread}</span>`:''}</button>`;
 }).join('');
 const unreadVisible=found.reduce((sum,row)=>sum+originInboxUnreadWeight(row),0);
 $('#originInboxSummary').textContent=found.length+'件の'+(important?'重要な通知':'アクティビティ')
  +(unreadVisible&&originInboxReadFilter==='all'?' · 未読'+unreadVisible+'件を先に表示':'')
  +(originNoticeList.groupRows(found).length>originInboxLimit?'（先頭'+originInboxLimit+'件を表示）':'');
 const quick=$('#originInboxUnreadQuick');
 quick.hidden=!important||originInboxReadFilter==='read'||(originInboxReadFilter==='all'&&!unreadVisible);
 quick.textContent=originInboxReadFilter==='unread'?'すべて表示':'未読'+unreadVisible+'件だけ表示';
 $('#originInboxFootNote').textContent=important?(all.messageCount?'メッセージは会話を読むと既読になります。業務通知の既読操作とは別に管理されます。':'通知の既読状態は自分だけに保存されます。'):
  '保存済みの作成・最新更新を表示しています。すべての変更を記録した監査ログではありません。';
 const bulk=dialog.querySelector('[data-action="origin-inbox-read-all"]');
 bulk.disabled=originInboxBusy||all.unread===0;
 bulk.textContent=originInboxBusy?'保存中…':all.unread?(all.messageCount?'業務通知':'通知')+'をすべて既読（'+all.unread+'件）':all.messageCount?'未読の業務通知はありません':'未読通知はありません';
 const grouped=originNoticeList.groupRows(found);
 originInboxShownGroups=grouped.filter(row=>row.members);
 const html=grouped.slice(0,originInboxLimit).map(x=>{
  const target=x.targetId&&findItem(x.kind,x.targetId);
  const opened=Boolean(x.members)&&originInboxOpenGroups.has(x.id);
  const display=x.members?{subject:x.targetTitle||'対象のタスクを確認できません',detail:originNoticeList.groupText(x.members)}:originInboxDisplay(x);
  const read=x.notification&&Boolean(x.readAt);
  const unread=x.notification&&!read;
  const date=x.kind==='messaging'?'現在の未読':x.createdAt?new Date(x.createdAt).toLocaleString('ja-JP',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}):'日時不明';
  const meta=[x.actor,date].filter(Boolean).join(' · ');
  const glyph=x.category==='schedule'?'calendar':x.category==='message'||x.category==='mention'?'mail':x.category==='reply'?'notes':x.category==='status'?'check':x.category==='conversation'?'spark':'tasks';
  return `<article class="origin-inbox-item${read?' is-read':''}${unread?' is-unread':''}" data-inbox-id="${esc(x.id)}">
   <div class="origin-inbox-avatar">${icon(glyph,20)}</div><div class="origin-inbox-item-body">
     <div class="origin-inbox-item-meta"><span class="origin-inbox-label">${esc(x.members?x.members.length+'件':x.label)}</span>${x.notification&&!read?'<span class="origin-inbox-unread">未読</span>':''}<time>${esc(meta)}</time></div>
     <strong class="origin-inbox-subject">${esc(display.subject)}</strong>${display.detail?`<p class="origin-inbox-detail">${esc(display.detail)}</p>`:''}
     ${opened?`<ul class="origin-inbox-members">${x.members.map(row=>`<li><small>${esc([row.label,row.actor,new Date(row.createdAt).toLocaleString('ja-JP',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})].filter(Boolean).join(' · '))}</small>${row.body?esc(row.body):esc(row.title)}</li>`).join('')}</ul>`:''}
     <div class="origin-inbox-actions">${x.kind==='messaging'?`<button type="button" class="origin-inbox-open" data-action="origin-inbox-message-open">${icon('right',14)} メッセージを開く</button>`:''}${target?`<button type="button" class="origin-inbox-open" data-action="origin-inbox-open" data-kind="${x.kind}" data-id="${esc(x.targetId)}">${icon('right',14)} ${x.kind==='tasks'?'タスク':'予定'}を開く</button>`:''}
     ${x.notification&&x.kind!=='messaging'?`<button type="button" data-action="origin-inbox-read" data-id="${esc(x.id)}" ${originInboxBusy?'disabled':''}>${read?'未読に戻す':x.members?'まとめて既読にする':'既読にする'}</button>`:''}${x.members?`<button type="button" data-action="origin-inbox-group" data-id="${esc(x.id)}" aria-expanded="${opened}">${opened?'内訳を閉じる':'内訳を見る'}</button>`:''}${unread&&x.kind!=='messaging'?`<button type="button" data-action="origin-inbox-later" data-id="${esc(x.id)}" aria-expanded="${originInboxLaterChoosing===x.id}" ${originInboxBusy?'disabled':''}>あとで確認</button>`:''}</div>
     ${originInboxLaterChoosing===x.id?originInboxLaterChoices(x.id):''}
    </div></article>`;
 }).join('');
 list.innerHTML=html?(html+(grouped.length>originInboxLimit?`<button type="button" class="origin-inbox-more" data-action="origin-inbox-more">さらに表示（${originInboxLimit} / ${grouped.length}件）</button>`:''))
 :`<div class="origin-inbox-empty">${icon(important?'mail':'layers',28)}<strong>${important?'該当する重要通知はありません':'アクティビティがありません'}</strong><p>${originInboxQuery.trim()?'検索・分類を変更してください。':important?'メンションや返信、担当依頼をここで確認できます。':'保存済みの作成・更新がここに並びます。'}</p></div>`;
 list.insertAdjacentHTML('beforeend',originInboxLaterMarkup()+originNoticeSettings.mutedMarkup());
 list.scrollTop=scroll;originInboxUpdateBadge();
 if(fromList){
  // Different notices may send the reader to the same task or schedule.
  const same=Array.from(list.querySelectorAll('button')).find(el=>el.dataset.action===focusAction&&el.dataset.id===focusId
    &&el.closest('[data-inbox-id]')?.dataset.inboxId===focusNotification);
  (same||(important?$('#originInboxReadFilter'):null)||genre.querySelector('button'))?.focus({preventScroll:true});
 }else if(fromGenre){
  const same=Array.from(genre.querySelectorAll('button')).find(el=>el.dataset.action===focusAction&&el.dataset.value===focusValue);
  (same||genre.querySelector('button'))?.focus({preventScroll:true});
 }
}
function openOriginInbox(preserve=false){
 const dialog=$('#originInboxDialog');if(!dialog||dialog.open)return;
 closeOriginSettings();closeCreateMenu();closeSearch();
 if(!preserve){
  originInboxReturn=null;originInboxOpenGroups=new Set();originInboxLaterChoosing='';originInboxLaterOpen=false;
  originInboxSection='important';originInboxGenre='all';originInboxReadFilter='all';originInboxQuery='';originInboxLimit=40;
 }
 originInboxUser=snapshot.currentUser;
 $('#originInboxSearch').value=originInboxQuery;
 originInboxPreviousOverflow=document.body.style.overflow;
 dialog.showModal();document.body.style.overflow='hidden';
 renderOriginInbox();
 if(preserve&&originInboxReturn){
  const list=$('#originInboxList'),saved=originInboxReturn;
  list.scrollTop=saved.scrollTop;
  const target=Array.from(list.querySelectorAll('[data-inbox-id]'))
   .find(item=>item.dataset.inboxId===saved.notificationId);
  (target?.querySelector('.origin-inbox-open')||target?.querySelector('[data-action="origin-inbox-read"]')
   ||dialog.querySelector('[data-action="origin-inbox-close"]'))?.focus({preventScroll:true});
 }else dialog.querySelector('[data-action="origin-inbox-close"]')?.focus({preventScroll:true});
}
function closeOriginInbox(restoreFocus=true){
 const dialog=$('#originInboxDialog');if(!dialog?.open)return;
 dialog.close();document.body.style.overflow=originInboxPreviousOverflow;
 if(restoreFocus)$('#originInboxButton')?.focus({preventScroll:true});
}
// Keep a stable reading cursor while a notification moves between the read and unread groups.
function originInboxReadCursor(id){
 const items=Array.from($('#originInboxList')?.querySelectorAll('.origin-inbox-item')||[]);
 const index=items.findIndex(item=>item.dataset.inboxId===id);
 return {user:snapshot.currentUser,section:originInboxSection,genre:originInboxGenre,
  readFilter:originInboxReadFilter,query:originInboxQuery,id,
  nextId:index>=0?items[index+1]?.dataset.inboxId||'':'',
  previousId:index>0?items[index-1].dataset.inboxId:''};
}
function restoreOriginInboxReadCursor(cursor,saved){
 const dialog=$('#originInboxDialog');
 if(!cursor||!dialog?.open||snapshot.currentUser!==cursor.user
   ||originInboxSection!==cursor.section||originInboxGenre!==cursor.genre
   ||originInboxReadFilter!==cursor.readFilter||originInboxQuery!==cursor.query)return;
 const rows=Array.from($('#originInboxList')?.querySelectorAll('.origin-inbox-item')||[]);
 const candidates=saved?[cursor.nextId,cursor.previousId,cursor.id]
  :[cursor.id,cursor.nextId,cursor.previousId];
 for(const id of candidates){
  if(!id)continue;
  const row=rows.find(item=>item.dataset.inboxId===id);
  // Read actions take precedence over the detail button in the same notification row.
  const action=row?.querySelector('[data-action="origin-inbox-read"]:not(:disabled)')
   ||row?.querySelector('[data-action="origin-inbox-open"]');
  if(action){action.focus({preventScroll:true});action.scrollIntoView({block:'nearest',behavior:'instant'});return;}
 }
 // When the last matching notification disappears, keep keyboard focus in the inbox.
 const quick=$('#originInboxUnreadQuick');
 const fallback=originInboxSection==='important'
  ?(!quick.hidden?quick:$('#originInboxReadFilter'))
  :$('#originInboxGenres [data-action="origin-inbox-genre"][aria-pressed="true"]');
 fallback?.focus({preventScroll:true});
}
async function originInboxRead(id){
 const flow=window.WorkBoardWorkflowV152,inbox=flow?.inboxFor?.()||{};
 const targets=originInboxMemberIds(id).map(key=>({key,record:inbox[key]})).filter(item=>item.record);
 if(!targets.length||originInboxBusy)return;
 const cursor=originInboxReadCursor(id);
 let saved=false;
 originInboxBusy=true;renderOriginInbox();
 try{
  const results=await Promise.all(targets.map(({key,record})=>flow.markInboxRead(key,!Number(record.readAt),snapshot.currentUser,Number(record.readAt)||0)));
  saved=results.every(result=>result?.ok);
  if(!saved)notify('既読の保存に失敗しました。最新の通知を確認してください。');
 }catch(e){notify('通知の操作に失敗しました。再度お試しください。')}
 finally{
  originInboxBusy=false;renderOriginInbox();originInboxUpdateBadge();
  restoreOriginInboxReadCursor(cursor,saved);
 }
}
async function originInboxReadAll(){
 const flow=window.WorkBoardWorkflowV152;if(!flow||originInboxBusy)return;
 originInboxBusy=true;renderOriginInbox();
 try{
  const result=await flow.markAllInboxRead(snapshot.currentUser);
  if(!result?.ok)notify('一部の既読状態を保存できませんでした。');
 }catch(e){notify('通知を既読にできませんでした。')}
 finally{originInboxBusy=false;renderOriginInbox();originInboxUpdateBadge()}
}
let originTool='templates',originToolQuery='',originToolLimit=60;
mount.querySelector('style').appendChild(document.createTextNode(window.WorkBoardOriginWorkTools.css));
const originWorkTools=window.WorkBoardOriginWorkTools.create({
 mount,esc,icon,notify,newId,
 getSnapshot:()=>snapshot,getMemos:()=>memoItems,
 dispatch:command=>bridge.dispatch(command),
 // 取り込み中に別の画面へ移っても、そちらの入力を描き直さない。
 refresh:()=>{if(view==='tools'&&['report','transfer'].includes(originTool))render();}
});
mount.querySelector('style').appendChild(document.createTextNode(window.WorkBoardOriginWorkload.css+window.WorkBoardOriginWeekly.css+window.WorkBoardOriginCompanyOverview.css));
const originCompanyOverview=window.WorkBoardOriginCompanyOverview.create({esc,icon,refresh:()=>{if(view==='tools'&&originTool==='report'&&originWorkload.isOverview())render()}});
const originWeekly=window.WorkBoardOriginWeekly.create({mount,esc,icon,notify,getSnapshot:()=>snapshot,refresh:()=>{if(view==='tools'&&originTool==='report'&&originWorkload.isWeekly())render()}});
const originWorkload=window.WorkBoardOriginWorkload.create({
 mount,esc,icon,notify,getData:()=>data,getSnapshot:()=>snapshot,dispatch:dispatchFromTool,today:()=>base,
 holidayName:date=>bridge.holidayName?.(date)||'',canEdit:()=>snapshot.canEdit,weekly:originWeekly,overview:originCompanyOverview,
 refresh:()=>{if(view==='tools'&&originTool==='report')render();}
});
mount.addEventListener('change',event=>{
 const memoId=event.target.dataset?.memoDocument,projectId=event.target.value;
 if(memoId===undefined||!projectId)return;
 const memo=findItem('memos',memoId);
 event.target.value='';
 if(memo&&closePanel(false,false))originProjects.documents.fromMemo(projectId,{title:memo.title,body:memo.body||'',runs:window.WorkBoardNoteTextFormatV671.read(memo.body||'',memo.bodyFormat)});
});
mount.addEventListener('change',event=>{if(!originWorkTools.change(event.target))void originWorkload.change(event.target)});
// 保存の順番を守るため、ほかの保存が終わるまで受け付けない。
async function dispatchFromTool(command){
 if(busy)return {ok:false,error:'busy'};
 busy=true;
 try{return await dispatchWithStatusChoice(command)}
 catch(error){console.warn('Tool command failed',error);return {ok:false,error:'write-failed'}}
 finally{busy=false;syncSnapshot()}
}
// 左メニューの6つとは別の画面。同じ画面を選び直したときは、内容だけを描き直す。
const SIDE_VIEWS=['project','intake','start','departments','people','bulletin','checks','apply','bookings','duty','meetings','ledger'];
function openSideView(route){
 closeSideNav();
 if(view===route){if(panelOpen&&!closePanel(false,false))return;window.scrollTo({top:0,behavior:'instant'});render();return}
 handleRoute(route);
}
mount.querySelector('style').appendChild(document.createTextNode(window.WorkBoardOriginCategoryStyle.css+window.WorkBoardOriginTaskLinks.css+window.WorkBoardOriginProjectSetup.css+window.WorkBoardOriginFiles.css+window.WorkBoardOriginDocuments.css+window.WorkBoardOriginProjects.css+window.WorkBoardOriginIntake.css+window.WorkBoardOriginStartGuide.css));
const originCategoryStyle=window.WorkBoardOriginCategoryStyle.create({
 mount,esc,getSnapshot:()=>snapshot,send,refresh:()=>render(),
 attach:attachOriginDescription,formatOf:form=>originMemoEditors.get(form)?.getFormat()||null,onApplied:()=>updateOriginDraftState()
});
const originFiles=window.WorkBoardOriginFiles.create({
 mount,esc,icon,notify,dateLabel,confirm:message=>window.confirm(message),today:()=>base,getTasks:()=>data.tasks,
 getDocuments:()=>originProjects.documents.titles(),getProjects:()=>snapshot.projects
});
const originCalendarExport=window.WorkBoardOriginCalendarExport.create({
 mount,esc,dateControl:originDateControl,attachDates:attachOriginDateControls,today:()=>base,getSnapshot:()=>snapshot,download:(...args)=>originWorkTools.download(...args)
});
// 項目を直接開くリンク。ToDoと付箋は本人だけのものなので、リンクは作らない。
const ORIGIN_LINK_KINDS={tasks:'task',events:'schedule',memos:'memo'};
const ORIGIN_LINK_PANELS={task:'tasks',schedule:'events',memo:'memos'};
const originProjects=window.WorkBoardOriginProjects.create({
 copyLink:id=>originLinks.copy('document',id),files:originFiles,exportCalendar:project=>originCalendarExport.open({project}),
 mount,esc,icon,notify,dateLabel,dateControl:originDateControl,attachDates:attachOriginDateControls,today:()=>base,
 getData:()=>data,getSnapshot:()=>snapshot,dispatch:dispatchFromTool,setStatus:setOriginTaskStatus,
 openView:openSideView,refresh:()=>{if(['project','tasks'].includes(view))render()},isActive:()=>view==='project',picked:selectedBulk,boardMarkup:originBoardMarkup,bulkBar:originBulkBar,searchInTasks:openOriginTaskSearch,isTaskGantt:originTaskGanttOpen,holidayName:date=>bridge.holidayName?.(date)||'',
 copySection:project=>originStart.projectSection(project),
 deviceDrafts:{read:(...args)=>originDrafts.read(...args),write:(...args)=>originDrafts.write(...args),clear:(...args)=>originDrafts.clear(...args)},
 newTask:seed=>{if(closePanel(false,false))panelShow('tasks',null,true,seed)},
 // 検索の画面に、後から届いた文書の題名を加える。
 onDocuments:()=>{if(view==='search')render()},
 sideChanged:()=>renderSideProjects(),placesMarkup:active=>originDepartments.sideMarkup(active),inboxLink:active=>originStart.sideLink(active)+originBulletin.sideLink(active)+originApply.sideLink(active)+originChecks.sideLink(active)+originBookings.sideLink(active)+originDuty.sideLink(active)+originMeetings.sideLink(active)+originLedger.sideLink(active)+originIntake.sideLink(active)+originSavedFilters.sideMarkup()
});
const originConditions=window.WorkBoardOriginTaskConditions.create({
 mount,esc,icon,dateControl:originDateControl,today:()=>base,getData:()=>data,getSnapshot:()=>snapshot,
 onChange:change=>renderOriginTaskViewKeepingAnchor(()=>{change();taskVisibleLimits.clear();selectedBulk.clear()},{filterChange:true})
});
const originColumns=window.WorkBoardOriginTaskColumns.create({
 mount,esc,icon,getSnapshot:()=>snapshot,categoryMark:name=>originCategoryStyle.dot(name),dueText:originDueText,shortDate:day=>day?(day.slice(0,4)===base.slice(0,4)?'':day.slice(0,4)+'/')+Number(day.slice(5,7))+'/'+Number(day.slice(8)):'',
 onChange(){queueOriginTaskViewSave();render()},
 // 画面に出ている条件と並び順のまま書き出す。
 exportCsv(chosenOnly){
  const tasks=taskVisible(),csv=window.WorkBoardTaskCsv;
  if(!tasks.length)return notify('書き出すタスクがありません。条件を変えてください。');
  const source=new Map(snapshot.tasks.map(task=>[task.id,task]));
  originWorkTools.download('タスク一覧',chosenOnly?csv.stringify(originColumns.table(tasks)):csv.exportTasks(tasks.map(task=>source.get(task.id)),snapshot.projects,window.WorkBoardOriginStartBridge?.readSnapshot()));
 }
});
// 名前を付けて残した条件。並び順も残した条件を開いている間だけ、普段の並び順を控えておく。
let originUsualTaskView=null;
const originSavedFilters=window.WorkBoardOriginSavedFilters.create({
 mount,esc,icon,notify,getSnapshot:()=>snapshot,getFilter:taskUrlValue,getView:originCurrentTaskView,isActive:()=>view==='tasks',
 describe:filter=>[TASK_SCOPES[filter.scope]||'',filter.words?'検索：'+filter.words:'',...window.WorkBoardTaskFilterCore.describe(filter,originConditions.name).map(item=>item.label+'：'+item.text)].filter(Boolean).join(' ／ '),
 countOf:filter=>originTasksMatching(filter).length,
 open(filter,savedView){
  if(view!=='tasks'){handleRoute('tasks');if(view!=='tasks')return}
  else if(panelOpen&&!closePanel(false,false))return;
  closeSideNav();
  if(savedView){originUsualTaskView||=originCurrentTaskView();useOriginTaskView(savedView)}else restoreOriginUsualTaskView();
  applyOriginTaskFilter(filter);originConditions.close();
  render();window.scrollTo({top:0,behavior:'instant'});
  $('#originTasksHeading')?.focus({preventScroll:true});
 },
 refresh(){if(view==='tasks')render();else renderSideProjects()}
});
const originNoticeSettings=window.WorkBoardOriginNoticeSettings.create({mount,esc,notify,returnFocus(){($('#originInboxDialog')?.open?$('#originInboxDialog [data-action="origin-inbox-close"]'):$('#originSettingsToggle'))?.focus({preventScroll:true})}});
const originTrouble=window.WorkBoardOriginTrouble.create({mount,esc,notify,copyText:window.WorkBoardOriginLinks.copyText,returnFocus(){$('#originSettingsToggle').focus({preventScroll:true})}});
const originAppInstall=window.WorkBoardOriginAppInstall.create({mount,notify});
window.WorkBoardOriginConnection.create({mount});
// 期限のお知らせから、その日が期限の自分の担当を開く。
function openOriginDueTasks(day){openOriginTaskSearch({scope:'mine',due:{from:day,to:day}})}
const originLinks=window.WorkBoardOriginLinks.create({notify,getSnapshot:()=>snapshot,
 has:(kind,id)=>kind==='document'?originProjects.documents.find(id.split('.')[1])?.project===id.split('.')[0]:Boolean(findItem(ORIGIN_LINK_PANELS[kind],id)),
 open(kind,id){
  if(!closePanel(false,false))return;
  if(kind==='due')return openOriginDueTasks(id);
  if(kind==='document'){const [project,document]=id.split('.');originProjects.openPlace(JSON.stringify([project,'links',document]))}
  else panelShow(ORIGIN_LINK_PANELS[kind],id);
 }
});
originLinks.openFromAddress();
originAppEntry=window.WorkBoardOriginAppEntry.create({notify,getSnapshot:()=>snapshot,
 newTask(seed){if(closePanel(false,false))panelShow('tasks',null,true,seed)},openToday:()=>handleRoute('today'),openSearch:()=>$('#originSearchInput').focus()
});
// 条件つきのURLで開いたときは、その条件のタスク画面から始める。
let originTaskUrlShown=false;
const originUrlFilter=originConditions.readUrl();
if(originUrlFilter){view='tasks';applyOriginTaskFilter(originUrlFilter)}
function openOriginTaskUrl(){
 const value=originConditions.readUrl();
 if(!value&&view!=='tasks')return;
 if(view!=='tasks')handleRoute('tasks');
 if(view==='tasks'){applyOriginTaskFilter(value||window.WorkBoardTaskFilterCore.normalize(null));originTaskUrlShown=false}
 render();
}
// ブラウザの「戻る」「進む」。いま見ている場所を渡し、選ばれた場所を開く。
const originOpenDialogs=()=>[...document.querySelectorAll('dialog[open]'),...mount.querySelectorAll('dialog[open]')];
const originPlace=()=>({view,sub:view==='project'?originProjects.place():view==='tools'?originTool:view==='notes'?originStickyMemoModeV659:'',
 panel:panelOpen?{kind:panelKind,id:panelId,edit:panelMode==='edit'}:null,over:originOpenDialogs().length>0});
// 不具合の記録に残す画面の名前。何を開いていたかまでで、件名は入れない。
window.WorkBoardTroubleLog.setScreen(()=>(viewDefs.find(([id])=>id===view)?.[1]||{intake:'受付',project:'プロジェクト'}[view]||view)+(panelOpen?'の詳細':''));
const originHistory=window.WorkBoardOriginHistory.create({
 mount,unknown:openOriginTaskUrl,read:originPlace,
 go(place){
  // 重なっている窓は、その窓の「閉じる」と同じ確認を通して閉じる。
  for(const dialog of originOpenDialogs().reverse())if(dialog.dispatchEvent(new Event('cancel',{cancelable:true}))&&dialog.open)dialog.close();
  if(originOpenDialogs().length)return false;
  const target=place.panel,here=place.view===view&&place.sub===originPlace().sub;
  if(panelOpen&&!(target&&panelMode==='detail'&&panelKind===target.kind&&panelId===target.id)){
   const source=detailTrail.at(-1),editing=originDetailEditReturn;
   if(target&&here&&panelMode==='detail'&&source?.kind===target.kind&&source.id===target.id){backOriginRelatedDetail();return true}
   if(target&&here&&panelMode==='edit'&&editing?.kind===target.kind&&editing.id===target.id)return returnOriginEditorToDetail();
   if(!closePanel(false,here&&!target))return false;
  }
  if(!here){
   if(place.view==='project')originProjects.openPlace(place.sub);
   else if(place.view==='search'){viewScrollPositions[view]=window.scrollY;view='search';render()}
   else if(place.view==='notes')openOriginMemos(place.sub);
   else{
    if(place.view==='tools')originTool=place.sub;
    if(view!==place.view)handleRoute(place.view);else render();
   }
   if(view!==place.view||view==='notes'&&place.sub!==originStickyMemoModeV659)return false;
  }
  if(view==='tasks'&&!window.WorkBoardTaskFilterCore.same(taskUrlValue(),originConditions.readUrl()||window.WorkBoardTaskFilterCore.normalize(null)))openOriginTaskUrl();
  if(target&&!panelOpen&&target.id&&findItem(target.kind,target.id))panelShow(target.kind,target.id);
  return true;
 }
});
const originStaff=window.WorkBoardOriginPeople.create({
 mount,esc,notify,dateControl:originDateControl,openView:openSideView,sideChanged:()=>renderSideProjects(),
 refresh:()=>{if(view==='people')render()},isActive:()=>view==='people'
});
const originDepartments=window.WorkBoardOriginDepartments.create({
 mount,esc,icon,notify,dateControl:originDateControl,peopleLink:originStaff.sideLink,openView:openSideView,sideChanged:()=>renderSideProjects(),
 refresh:()=>{if(view==='departments'||view==='today')render()},isActive:()=>view==='departments'||view==='today'
});
const originIntake=window.WorkBoardOriginIntake.create({
 mount,esc,icon,notify,dateLabel,getData:()=>data,getSnapshot:()=>snapshot,dispatch:dispatchFromTool,
 openView:openSideView,refresh:()=>{if(view==='intake')render()},isActive:()=>view==='intake',
 holidayName:date=>bridge.holidayName?.(date)||'',assigneeFor:kind=>originAutomation.assigneeFor(kind)
});
const originOffice={mount,esc,icon,notify,dateLabel,dateControl:originDateControl,openView:openSideView,holidayName:date=>bridge.holidayName?.(date)||'',
 sideChanged(){renderSideProjects();syncOriginOfficeReminders()}};
const originBulletin=window.WorkBoardOriginBulletin.create({...originOffice,refresh:()=>{if(view==='bulletin')render()},isActive:()=>view==='bulletin'});
const originChecks=window.WorkBoardOriginChecks.create({...originOffice,refresh:()=>{if(view==='checks')render()},isActive:()=>view==='checks'});
const originApply=window.WorkBoardOriginApply.create({...originOffice,fields:originProjects.fields,refresh:()=>{if(view==='apply')render()},isActive:()=>view==='apply'});
const originDrafts=window.WorkBoardOriginDrafts.create({esc,getSnapshot:()=>snapshot});
const originRoutine={...originOffice,getData:()=>data,getSnapshot:()=>snapshot,dispatch:dispatchFromTool,newTask:seed=>{if(closePanel(false,false))panelShow('tasks',null,true,seed)}};
const originBookings=window.WorkBoardOriginBookings.create({...originRoutine,refresh:()=>{if(view==='bookings')render()},isActive:()=>view==='bookings'});
const originDuty=window.WorkBoardOriginDuty.create({...originRoutine,refresh:()=>{if(['duty','today'].includes(view))render()},isActive:()=>['duty','today'].includes(view)});
const originMeetings=window.WorkBoardOriginMeetings.create({...originRoutine,drafts:originDrafts,refresh:()=>{if(view==='meetings')render()},isActive:()=>view==='meetings'});
const originLedger=window.WorkBoardOriginLedger.create({...originRoutine,refresh:()=>{if(view==='ledger')render()},isActive:()=>view==='ledger'});
const originAutomation=window.WorkBoardOriginAutomation.create({...originRoutine,today:()=>base,refresh:()=>{if(view==='tools'&&originTool==='settings')render()},isActive:()=>view==='tools'&&originTool==='settings'});
// 確認を待っている申請と、「読みました」を求めるお知らせは、確認するまで画面の隅に残す。
function syncOriginOfficeReminders(){
 const center=window.WorkBoardReminderCenter;
 center?.sync('apply',originApply.waiting().map(item=>({key:`apply:${item.id}:${item.round}`,kind:'apply',id:item.id,title:item.title,note:item.by,at:item.sentAt})));
 center?.sync('bulletin',originBulletin.waiting().filter(item=>item.confirm).map(item=>({key:`bulletin:${item.id}:${item.updatedAt}`,kind:'bulletin',id:item.id,title:item.title,note:item.placeName+' '+item.by,at:item.at})));
}
const originStart=window.WorkBoardOriginStartGuide.create({
 mount,esc,icon,notify,dateLabel,dateControl:originDateControl,today:()=>base,
 getData:()=>data,getSnapshot:()=>snapshot,dispatch:dispatchFromTool,showProject:originProjects.show,
 openView:openSideView,refresh:()=>{if(view==='start'){render();renderSideProjects()}},isActive:()=>view==='start',
 holidayName:date=>bridge.holidayName?.(date)||'',needsOf:id=>window.WorkBoardWorkflowV152?.depIds(id)||[]
});
mount.querySelector('style').appendChild(document.createTextNode(window.WorkBoardRichText.css+window.WorkBoardOriginRetention.css+window.WorkBoardOriginCompanyBrand.css+window.WorkBoardOriginNews.css+window.WorkBoardOriginRoleView.css+window.WorkBoardOriginProjectPrivacy.css+window.WorkBoardOriginDepartments.css+window.WorkBoardOriginPeople.css+window.WorkBoardOriginBulletin.css+window.WorkBoardOriginChecks.css+window.WorkBoardOriginRoutineParts.css+window.WorkBoardOriginBookings.css+window.WorkBoardOriginDuty.css+window.WorkBoardOriginMeetings.css+window.WorkBoardOriginLedger.css+window.WorkBoardOriginAutomation.css+window.WorkBoardOriginApply.css+window.WorkBoardOriginPeopleGroups.css+window.WorkBoardOriginAuditLog.css+window.WorkBoardOriginTrash.css+window.WorkBoardOriginUndo.css+window.WorkBoardOriginConnection.css+window.WorkBoardOriginBackup.css+window.WorkBoardOriginGuide.css+window.WorkBoardOriginCalendarExport.css+window.WorkBoardOriginPeoplePicker.css+window.WorkBoardOriginDrafts.css+window.WorkBoardOriginComments.css+window.WorkBoardOriginBulkEdit.css+window.WorkBoardOriginTaskConditions.css+window.WorkBoardOriginSavedFilters.css+window.WorkBoardOriginNoticeSettings.css+window.WorkBoardOriginAppInstall.css+window.WorkBoardOriginTrouble.css+window.WorkBoardOriginTaskColumns.css+window.WorkBoardOriginDatePicks.css+window.WorkBoardOriginQuickEdit.css+window.WorkBoardOriginQuickEntry.css+window.WorkBoardOriginListEntry.css+window.WorkBoardOriginCommentPhrases.css+window.WorkBoardOriginCalendar.css+window.WorkBoardOriginTodoDays.css+window.WorkBoardOriginDayFocus.css+window.WorkBoardOriginRecent.css+`
small{font-size:max(11px,.85em)}
.section-head h2{white-space:nowrap}
.searchbox input{min-height:28px}

@media(max-width:770px){.origin-wide-only{display:none}.section-head,.origin-todo-main .section-head{flex-wrap:wrap}.section-head .text-button{white-space:nowrap}}
.origin-search-snippet{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--ink-soft);font-size:12px;line-height:1.6}
.origin-full-search .origin-search-snippet{margin-top:3px;font-size:13px}
.search-hit mark,.origin-full-search mark{padding:0 1px;border-radius:3px;background:var(--warn-bg);color:inherit}
.origin-search-filters button{flex:1 0 auto}
.origin-today-groups{margin:2px 0 8px;max-width:100%;overflow-x:auto}
.origin-today-groups small{font-variant-numeric:tabular-nums}
.origin-task-watch{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;margin-top:14px;padding-top:14px;border-top:1px solid var(--line)}
.origin-task-watch button{display:inline-flex;align-items:center;gap:7px}
.origin-task-watch button[aria-pressed=true]{border-color:var(--accent);background:var(--accent-bg);color:var(--accent-dark)}
.origin-task-watch button{flex:none}
.origin-task-watch p{flex:1 1 240px;margin:0;color:var(--muted);font-size:12px;line-height:1.65;overflow-wrap:anywhere}`));
window.WorkBoardOriginTextSize.create({mount});
mount.querySelector('style').appendChild(document.createTextNode(window.WorkBoardOriginGlass.css+window.WorkBoardOriginDesk.css));
window.WorkBoardOriginGlass.create({mount});
window.WorkBoardOriginDesk.create({mount,icon});
const originPeople=window.WorkBoardOriginPeoplePicker.create({esc,getSnapshot:()=>snapshot});
const originPeopleGroups=window.WorkBoardOriginPeopleGroups.create({mount,esc,notify,getSnapshot:()=>snapshot,dispatch:dispatchFromTool});
const originAuditLog=window.WorkBoardOriginAuditLog.create({mount,esc,notify,download:(...args)=>originWorkTools.download(...args),stringify:rows=>window.WorkBoardTaskCsv.stringify(rows)});
const originUndo=window.WorkBoardOriginUndo.create({mount,notify,getSnapshot:()=>snapshot,dispatch:dispatchFromTool});
const originTrash=window.WorkBoardOriginTrash.create({mount,esc,notify,showUndo:originUndo.show,refresh:()=>{if(view==='tools'&&originTool==='trash')render()}});
const originGuide=window.WorkBoardOriginGuide.create({mount,notify,getView:()=>view==='project'&&originProjects.isOverview()?'projects':view,openNews:()=>originNews.open()});
window.WorkBoardOriginKeys.create({mount,notify,getView:()=>view,canAdd:()=>snapshot.canAdd!==false,canEdit:()=>snapshot.canEdit!==false,complete:id=>toggleTaskDone(id),openHelp:()=>originGuide.open(),
 focusSearch(){const input=$('#originSearchInput');input.focus();input.select();renderSearch(input.value)},
 isBusy:()=>panelOpen||Boolean(mount.querySelector('dialog[open]')||document.querySelector('dialog[open]'))||!$('#createMenu').hidden||!$('#originSettingsPanel').hidden||!$('#searchResults').hidden});
const originBackup=window.WorkBoardOriginBackup.create({mount,esc,notify,getSnapshot:()=>snapshot,download:(...args)=>originWorkTools.download(...args),render:()=>{if(view==='today'||view==='tools'&&originTool==='settings')render()}});
const originRetention=window.WorkBoardOriginRetention.create({mount,esc,notify,getSnapshot:()=>snapshot,remove:id=>dispatchFromTool({type:'task.expire',id,ownerRoom:snapshot.roomId,ownerUser:snapshot.currentUser}),render:()=>{if(view==='tools'&&originTool==='settings')render()}});
const originCompanyBrand=window.WorkBoardOriginCompanyBrand.create({mount,esc,notify,render:()=>{if(view==='tools'&&originTool==='settings')render()}});
const originNews=window.WorkBoardOriginNews.create({mount,esc,notify,render:()=>{if(view==='today')render()}});
originDrafts.purge();
const originWorkLogs=window.WorkBoardOriginWorkLogs.create({
 mount,esc,icon,notify,dateLabel,confirm:message=>window.confirm(message),dateControl:originDateControl,attachDates:attachOriginDateControls,
 today:()=>base,findTask:id=>findItem('tasks',id),getTasks:()=>data.tasks,
 isOpen:id=>panelOpen&&panelMode==='detail'&&panelKind==='tasks'&&panelId===id,
 openTask(id){if(!panelOpen||closePanel(false,false))panelShow('tasks',id);},
 // 実績時間が変わる一覧だけを直す。開いている詳細は、作業時間の部分だけを直す。
 onTotals(){
  const actual=new Map(snapshot.tasks.map(task=>[task.id,window.WorkBoardTaskWorkLogs.hoursOf(task)]));
  data.tasks=data.tasks.map(task=>({...task,actual:actual.get(task.id)??task.actual}));
  if(view==='tasks'||(view==='project'&&!originProjects.isHeld())||(view==='tools'&&originTool==='report'))render();
 }
});
mount.querySelector('style').appendChild(document.createTextNode(window.WorkBoardOriginWorkLogs.css));
// スマホの書式は、それまでの書式の後に置く。文字の大きさは決めてあるので、一括の直しから外す。
const originPhoneStyle=document.createElement('style');originPhoneStyle.dataset.phone='';originPhoneStyle.textContent=window.WorkBoardOriginPhone.css;
mount.querySelector('style').after(originPhoneStyle);
const originPhone=window.WorkBoardOriginPhone.create({
 mount,esc,icon,today:()=>base,getView:()=>view,getPlace:()=>originDepartments.place(),render,closePanel,closeMenu:()=>closeCreateMenu(true),closeSearch:()=>closeSearch(true),closeSideNav,
 menuFor:originPhoneMenu,setStatus:(id,status)=>setOriginTaskStatus(id,status),
 changeDue:(kind,id,due)=>kind==='tasks'?originQuickEdit.changeDue(id,due):originTodoDays.changeDue(id,due),
 putOff:id=>originTodoDays.open(id),
 select(id){const anchor=captureOriginTaskRowAction(id,originReturnCard('tasks',id));selectedBulk.add(id);render();restoreOriginTaskRowAction(anchor)},
 turnPage(step){const button=$(`#workspace [data-action="${scheduleView==='day'?'day':'week'}-${step>0?'next':'prev'}"]`);if(button)handleAction(button)}
});
// 「…」・長押し・スワイプで出す、1件の操作。
function originPhoneMenu(kind,id){
 const item=findItem(kind,id);if(!item)return null;
 const editable=kind==='todos'||snapshot.canEdit!==false,name=esc(item.title),of=`data-kind="${kind}" data-id="${esc(id)}"`,done=kind==='tasks'?item.completed:item.done;
 const row=(attributes,glyph,label)=>`<button type="button" ${attributes}>${icon(glyph,21)}<span>${label}</span></button>`;
 const picked=originDayFocus.isPicked(kind,id),later=kind==='todos'&&window.WorkBoardDayFocus.isLater(item,base);
 const choices=done?'':(later?'':row(`data-day-pick="${kind}" data-day-id="${esc(id)}"`,'spark',picked?'今日やることから外す':'今日やることに入れる'))
  +(kind==='tasks'?'':later?row(`data-todo-back="${esc(id)}"`,'arrow','今すぐ一覧に戻す'):row(`data-todo-later="${esc(id)}"`,'clock','「あとで」に送る'));
 const rows=[row(`data-action="open" ${of} aria-label="${name}の詳細を開く"`,'right','詳細を開く'),
  editable?row(`data-action="list-quick-edit" ${of} aria-label="${name}を編集する"`,'edit','編集する'):'',choices,
  kind==='tasks'&&editable&&['tasks','project'].includes(view)&&!done?row(`data-phone-select="${esc(id)}"`,'check','選択して、まとめて変更する'):''].join('');
 return {title:item.title,due:item.due||'',canEdit:editable&&!done,status:item.status,statuses:kind==='tasks'?originStatusChoices(item):null,rows,
  finish:()=>kind==='tasks'?toggleTaskDone(id):toggleTodo(id)};
}
const originComments=window.WorkBoardOriginComments.create({
 mount,esc,icon,notify,getSnapshot:()=>snapshot,findTask:id=>findItem('tasks',id),
 send:(command,label)=>send(command,label),isBusy:()=>busy,confirm:message=>window.confirm(message),
 people:originPeople,drafts:originDrafts,dateControl:originDateControl,attachDates:attachOriginDateControls
});
function renderSideProjects(){
 const box=$('#sideProjects'),markup=originProjects.sideMarkup(view),place=$('#originPlace'),name=originDepartments.place();
 // どの部署を見ているかを、どの画面でも上の帯に出す。
 if(place.textContent!==name){place.textContent=name;place.title=name?name+'を開いています':'';place.hidden=!name;originPhone.showTitle()}
 if(box.dataset.markup===markup)return;
 const last=()=>[...box.querySelectorAll('.side-list')].at(-1),top=last()?.scrollTop||0;
 box.innerHTML=markup;box.dataset.markup=markup;
 if(last())last().scrollTop=top;
}
// 電話の幅で、左メニューを引き出しとして開く。
function openSideNav(){
 closeOriginSettings();closeCreateMenu();closeSearch();
 $('#sideNav').classList.add('is-open');$('#sideNav').scrollTop=0;$('#sideToggle').setAttribute('aria-expanded','true');
 document.body.style.overflow='hidden';
 $('#sideProjects [aria-current="page"]:not(.side-rail),#sideProjects .side-list button')?.focus({preventScroll:true});
}
function closeSideNav(returnFocus=false){
 if(!$('#sideNav').classList.contains('is-open'))return false;
 $('#sideNav').classList.remove('is-open');$('#sideToggle').setAttribute('aria-expanded','false');
 document.body.style.overflow='';
 if(returnFocus)$('#sideToggle').focus({preventScroll:true});
 return true;
}
// 業務メモと個人付箋を切り替える。
function openOriginMemos(mode){
 if(mode!==originStickyMemoModeV659&&view==='notes'&&originStickyMemoModeV659==='personal'
   &&originStickyControllerV659?.hasPending()
   &&!confirm('個人付箋に未保存の変更があります。切り替えると保存されない可能性があります。このまま切り替えますか？'))return;
 if(mode!==originStickyMemoModeV659){originStickyMemoModeV659=mode;originMemoSaveV660();}
 if(view==='notes')render();else handleRoute('notes');
}
const originManagementDrafts=Object.create(null);
const ORIGIN_TOOLS=[['templates','テンプレート','繰り返し使う作業','file'],['archive','アーカイブ','完了した業務を保管','check'],['trash','ごみ箱','消したものを30日以内なら戻す','trash'],['knowledge','ナレッジ','対応手順を共有','notes'],['report','レポート','実績・作業時間・仕事量','tasks'],['transfer','取り込み・書き出し','CSVや表でまとめて','arrow'],['settings','管理','分類・状態・メンバー','filter']];
// 「管理」の中のまとまり。名前で探して、その場所まで開けるようにする。
const ORIGIN_TOOL_PARTS=[['categories','分類','タスクの分類を足す・並べ替える',''],['statuses','自分の状態','状態の名前を足す・並べ替える',''],['groups','グループ','まとめて選べる人の組',''],['automation','自動のきまり','担当や状態を自動で変える','自動化'],['features','使う機能','使わない機能を隠す','機能 表示'],['task-keep','完了したタスクの保存期間','古いタスクの扱い','削除'],['brand','企業のロゴと色','','会社 見た目'],['backup','控えと復元','データの控えを取る・戻す','バックアップ'],['audit','操作の記録','だれが何をしたかを見る','監査 ログ 履歴']];
// 開けない人には出さないよう、いま表示できるまとまりだけを返す。
function originToolPlaces(){
 const canManage=snapshot.canEdit!==false,sections=canManage?originToolSections():'';
 return [...ORIGIN_TOOLS.filter(([id])=>id!=='settings'||canManage).map(([id,title,hint])=>({id,title,hint:'その他・'+hint,words:''})),
  ...ORIGIN_TOOL_PARTS.filter(([id])=>sections.includes(`data-group="${id}"`)).map(([id,title,hint,words])=>({id:'settings/'+id,title,hint:['その他・管理',hint].filter(Boolean).join('・'),words}))];
}
function originToolSections(){return originManagementMarkup()+originPeopleGroups.section()+originAutomation.rulesSection()+originAutomation.featuresSection()+originRetention.section()+originCompanyBrand.section()+originBackup.section()+originAuditLog.section()}
function openOriginTool(place){
 const [tool,part]=place.split('/');
 closeSearch();originTool=tool;originToolQuery='';originToolLimit=60;
 if(view==='tools')render();else handleRoute('tools');
 const target=part?$(`#workspace .origin-management[data-group="${part}"]`):null;
 if(!target)return;
 const title=target.querySelector('h2');title.tabIndex=-1;title.focus({preventScroll:true});
 target.scrollIntoView({block:'start',behavior:'instant'});
}
function renderOriginTools(){
 const workflow=window.WorkBoardWorkflowV152,q=originToolQuery.trim(),matchesTool=window.WorkBoardSearchText.matcher(q),match=values=>matchesTool(values);
 const tabs=ORIGIN_TOOLS;
 let body='';
 if(originTool==='templates')body=`<div class="section-head"><h2>タスクテンプレート</h2><button type="button" class="primary-button" data-action="template-new">テンプレートを追加</button></div><div class="origin-tool-list">${data.templates.filter(t=>match([t.name,t.title,t.description])).map(t=>`<button type="button" class="origin-tool-row" data-action="template-edit" data-id="${esc(t.id)}"><span><strong>${esc(t.name)}</strong><small>${esc(t.title)} · ${esc(t.category)}</small></span>${icon('edit',16)}</button>`).join('')}</div>`;
 if(originTool==='knowledge'){
   const rows=data.knowledge.filter(t=>match([t.title,t.summary,t.symptom,t.action,t.checkpoint]));
   body=`<h2>業務ナレッジ</h2><p class="quiet-small">タスク詳細の「ナレッジとして残す」から登録できます。</p><div class="origin-tool-list">${rows.slice(0,originToolLimit).map(t=>`<button type="button" class="origin-tool-row" data-action="open" data-kind="knowledge" data-id="${esc(t.id)}"><span><strong>${esc(t.title)}</strong><small>${esc(t.summary||t.action).slice(0,160)}</small></span>${icon('right',16)}</button>`).join('')}</div>${rows.length>originToolLimit?'<button type="button" class="secondary-button" data-action="tool-more">さらに表示</button>':''}`;
 }
 if(originTool==='archive'){
   const rows=data.tasks.filter(t=>workflow?.isArchived(t.id)&&match([t.title,t.desc,t.category,t.assignee]));
   body=`<h2>アーカイブ</h2><div class="origin-tool-list">${rows.slice(0,originToolLimit).map(t=>`<article class="origin-tool-row"><button type="button" class="text-button" data-action="open" data-kind="tasks" data-id="${esc(t.id)}">${esc(t.title)}</button><button type="button" class="secondary-button" data-action="archive-restore" data-id="${esc(t.id)}" data-base="${esc(JSON.stringify(workflow.archiveInfo(t.id)))}">一覧へ戻す</button></article>`).join('')}</div>${rows.length>originToolLimit?'<button type="button" class="secondary-button" data-action="tool-more">さらに表示</button>':''}${!rows.length?empty('アーカイブはありません','完了済みタスクの詳細からアーカイブできます。'):''}`;
 }
 if(originTool==='trash')body=originTrash.markup(match,originToolLimit);
 if(originTool==='settings')body=originToolSections();
 if(originTool==='report')body=originWorkload.switcher()+originReportScope()+(originWorkload.isOpen()?originWorkload.markup():originWorkload.isWeekly()?originWeekly.markup():originWorkload.isOverview()?originCompanyOverview.markup():originWorkTools.reportMarkup());
 if(originTool==='transfer')body=originWorkTools.transferMarkup();
 const links=[['bookings',originBookings,'予約','会議室や備品の空きを見る'],['duty',originDuty,'当番表','電話当番などの割り当てと交代'],['meetings',originMeetings,'会議の記録','決まったことと宿題'],['ledger',originLedger,'台帳','機器の貸し出しと契約の期限']].filter(([,part])=>part.available());
 return `${head('その他','')}<nav class="origin-tool-nav" aria-label="業務ツール">${tabs.map(([id,label,hint,glyph])=>`<button type="button" class="${originTool===id?'active':''}" data-action="tool-tab" data-value="${id}" aria-pressed="${originTool===id}">${icon(glyph,20)}<span><strong>${label}</strong><small>${hint}</small></span></button>`).join('')}${links.map(([id,,label,hint])=>`<button type="button" data-action="${id}-open">${window['WorkBoardOrigin'+id[0].toUpperCase()+id.slice(1)].ICON}<span><strong>${label}</strong><small>${hint}</small></span></button>`).join('')}</nav>${!['report','transfer','settings'].includes(originTool)?`<label class="form-field origin-tool-search">この一覧を検索<input type="search" id="originToolQuery" value="${esc(originToolQuery)}"/></label>`:''}<section class="surface surface-section">${body}</section>`;
}
function originManagementMarkup(){
 const management=snapshot.management||{};
 return [['categories','分類'],['statuses','自分の状態'],['users','メンバー']].map(([group,label])=>{
   const values=management[group]||[];
   return `<section class="origin-management" data-group="${group}" data-base="${esc(JSON.stringify(values))}"><h2>${label}</h2><div class="origin-workflow-add"><label class="form-field">追加する${label}<input data-management-draft="${group}:new" maxlength="${group==='users'?12:20}" value="${esc(originManagementDrafts[group+':new']||'')}"/></label><button type="button" class="secondary-button" data-action="management-write" data-operation="add">追加</button></div><div class="origin-tool-list">${values.map((name,index)=>`<div class="origin-tool-row" data-management-name="${esc(name)}"><div>${group==='users'?`<strong>${esc(name)}</strong>`:`<input aria-label="${esc(name)}の新しい名称" data-management-draft="${esc(group+':'+name)}" maxlength="20" value="${esc(originManagementDrafts[group+':'+name]??name)}"/><button type="button" class="secondary-button" data-action="management-write" data-operation="rename" ${name==='完了'?'disabled':''}>名称変更</button>`}<div class="origin-comment-actions"><button type="button" class="secondary-button" data-action="management-write" data-operation="up" data-target="${esc(values[index-1]||'')}" ${index===0?'disabled':''}>上へ</button><button type="button" class="secondary-button" data-action="management-write" data-operation="down" data-target="${esc(values[index+1]||'')}" ${index===values.length-1?'disabled':''}>下へ</button><button type="button" class="secondary-button" data-action="management-write" data-operation="delete" ${values.length<=1||(group==='statuses'&&(management.protectedStatuses||[]).includes(name))?'disabled':''}>削除</button></div></div>${group==='categories'?originCategoryStyle.settings(name):''}</div>`).join('')}</div></section>`;
 }).join('');
}
async function saveOriginManagement(el){
 const group=el.closest('.origin-management'),row=el.closest('[data-management-name]'),operation=el.dataset.operation;
 if(!group||busy)return;
 const command={type:'management.write',group:group.dataset.group,base:group.dataset.base,action:['up','down'].includes(operation)?'move':operation,name:operation==='add'?group.querySelector('[data-management-draft]').value:row?.dataset.managementName,next:['up','down'].includes(operation)?el.dataset.target:row?.querySelector('input')?.value,ownerRoom:snapshot.roomId,ownerUser:snapshot.currentUser};
 const ok=await send(command,'管理情報を更新しました');
 if(ok){for(const key of Object.keys(originManagementDrafts))if(key.startsWith(command.group+':'))delete originManagementDrafts[key];render();}
}
async function originSidecarAction(el){
 if(busy)return;
 const workflow=window.WorkBoardWorkflowV152;if(!workflow)return;
 const action=el.dataset.action,id=el.dataset.id;
 if(action==='task-archive'&&originDetailHasDraft()&&!window.confirm('未保存の入力を破棄してアーカイブしますか？'))return;
 busy=true;
 try{
   const result=action==='task-archive'?await workflow.archiveTask(id,'manual',JSON.parse(el.dataset.base))
     :await workflow.unarchiveTask(id,JSON.parse(el.dataset.base));
   if(result?.ok){if(action==='task-archive')closePanel(true,false);render();notify('更新しました。')}
   else notify('更新できませんでした。ほかの端末の更新や接続状態を確認してください。');
 }finally{busy=false}
}
function originKnowledgeEditor(v){
 return `<div class="form-grid"><label class="form-field full">件名<input name="title" maxlength="80" required value="${esc(v.title||'')}"/></label>${[['summary','概要'],['symptom','症状・背景'],['action','対応内容'],['checkpoint','確認事項']].map(([id,label])=>`<label class="form-field full">${label}<textarea name="${id}" maxlength="6000" ${id==='action'?'required':''}>${esc(v[id]||'')}</textarea></label>`).join('')}</div>`;
}
function originTemplateEditor(v){
 return `<div class="form-grid"><label class="form-field full">テンプレート名<input name="name" maxlength="30" required value="${esc(v.name||'')}"/></label><label class="form-field full">件名<input name="title" maxlength="80" required value="${esc(v.title||'')}"/></label>
 <label class="form-field">優先度<select name="priority">${['緊急','高','中','低'].map(x=>`<option ${x===(v.priority||'中')?'selected':''}>${x}</option>`).join('')}</select></label>
 <label class="form-field">分類<select name="category">${[...new Set([v.category,...snapshot.categories].filter(Boolean))].map(x=>`<option ${x===v.category?'selected':''}>${esc(x)}</option>`).join('')}</select></label>
 <label class="form-field full">タグ<input name="tags" maxlength="80" value="${esc(v.tags||'')}"/></label><label class="form-field full">説明<textarea name="description" maxlength="6000">${esc(v.description||'')}</textarea></label><label class="form-field full">チェックリスト（1行に1項目）<textarea name="checklist" maxlength="6000">${esc(v.checklist||'')}</textarea></label></div>`;
}
function originTemplatePicker(){
 return `<div class="form-field full origin-template-picker"><label>テンプレート<select id="originTemplateSelect"><option value="">選択してください</option>${data.templates.map(t=>`<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('')}</select></label><button type="button" class="secondary-button" data-action="template-apply">入力欄へ反映</button></div>`;
}
function applyOriginTemplate(){
 const form=$('#editForm'),template=data.templates.find(x=>x.id===$('#originTemplateSelect')?.value);if(!template||!form)return;
 if(['title','desc'].some(name=>form.elements[name].value.trim())&&!window.confirm('現在の入力内容にテンプレートを反映しますか？'))return;
 for(const [field,key] of [['title','title'],['priority','priority'],['category','category'],['tags','tags'],['desc','description']]){
   const control=form.elements[field];if(control.tagName!=='SELECT'||Array.from(control.options).some(x=>x.value===template[key]))control.value=template[key]||'';
 }
 form.elements.desc.dispatchEvent(new Event('input',{bubbles:true}));
 $('#originTaskChecks').innerHTML=String(template.checklist||'').split('\n').filter(x=>x.trim()).map(text=>taskCheckRow({text,done:false})).join('');
 updateOriginDraftState();form.elements.title.focus();
}
function originRecurrenceEditor(v){
 const r=v.recurrenceRule||{},method=v.recurrence||'none',date=r.anchorDate||v.due||base;
 const options=[['none','繰り返さない'],['daily','毎日・N日ごと'],['weekdays','平日のみ'],['weekly','毎週・曜日指定'],['monthlyDay','毎月の指定日'],['monthlyNth','毎月の第N曜日'],['monthEnd','毎月末'],['lastWeekday','毎月の最終平日'],['yearly','毎年'],['dates','日付を個別指定']];
 return `<details class="origin-task-optional origin-recurrence" ${method!=='none'?'open':''}><summary>繰り返し設定</summary><div class="origin-task-extra-grid">
 <p class="quiet-small form-field full">このタスクの完了時に、次回の1件を自動作成します。</p>
 <label class="form-field full">繰り返し<select name="recurrence">${options.map(([id,label])=>`<option value="${id}" ${method===id?'selected':''}>${label}</option>`).join('')}</select></label>
 <div id="originRecurrenceFields" class="form-grid">
 <label class="form-field" data-recur-field="anchor">繰り返し開始日${originDateControl('repeatAnchor',date)}</label>
 <label class="form-field" data-recur-field="interval">間隔（1〜36）<input name="repeatInterval" type="number" min="1" max="36" value="${r.interval||1}"/></label>
 <fieldset class="form-field full" data-recur-field="weekdays"><legend>対象曜日</legend><div class="origin-batch-weekdays">${days.map((d,i)=>`<label><input name="repeatWeekdays" type="checkbox" value="${i}" ${(r.weekdays||[parseDay(date).getDay()]).includes(i)?'checked':''}/>${d}</label>`).join('')}</div></fieldset>
 <label class="form-field" data-recur-field="monthDay">毎月の何日<input name="repeatMonthDay" type="number" min="1" max="31" value="${r.monthDay||parseDay(date).getDate()}"/></label>
 <label class="form-field" data-recur-field="nth">第何週<select name="repeatNth">${['1','2','3','4','5','last'].map(x=>`<option value="${x}" ${String(r.nth||'1')===x?'selected':''}>${x==='last'?'最終':'第'+x}</option>`).join('')}</select></label>
 <label class="form-field" data-recur-field="weekday">何曜日<select name="repeatWeekday">${days.map((d,i)=>`<option value="${i}" ${i===(r.weekday??parseDay(date).getDay())?'selected':''}>${d}曜日</option>`).join('')}</select></label>
 <label class="form-field full" data-recur-field="dates">指定日（最大200件）<textarea name="repeatDates" placeholder="YYYY-MM-DD（改行またはカンマ区切り）">${esc((r.selectedDates||[]).join('\n'))}</textarea></label>
 <label class="form-field" data-recur-field="endMode">終了条件<select name="repeatEndMode">${[['count','件数で指定'],['date','終了日まで'],['unlimited','無期限']].map(([id,label])=>`<option value="${id}" ${id===(r.endMode||'count')?'selected':''}>${label}</option>`).join('')}</select></label>
 <label class="form-field" data-recur-field="count">自動作成する件数<input name="repeatCount" type="number" min="1" max="200" value="${r.count||4}"/></label>
 <label class="form-field" data-recur-field="endDate">終了日${originDateControl('repeatEndDate',r.endDate||'')}</label>
 <button type="button" class="secondary-button" data-action="task-recurrence-preview">次回の日付を確認</button><div id="originRecurrenceReview" class="form-field full origin-batch-review" role="status" aria-live="polite">${Number(r.generatedCount)||0}件作成済み。条件を指定して次回の日付を確認できます。</div>
 </div></div></details>`;
}
function syncOriginRecurrenceFields(form){
 const root=form?.querySelector('#originRecurrenceFields');if(!root)return;
 const method=form.elements.recurrence.value,end=form.elements.repeatEndMode.value;
 root.hidden=method==='none';
 const visible={anchor:method!=='dates',interval:!['dates','weekdays'].includes(method),weekdays:method==='weekly',monthDay:method==='monthlyDay',nth:method==='monthlyNth',weekday:method==='monthlyNth',dates:method==='dates',endMode:method!=='dates',count:method!=='dates'&&end==='count',endDate:method!=='dates'&&end==='date'};
 root.querySelectorAll('[data-recur-field]').forEach(el=>{el.hidden=!visible[el.dataset.recurField]});
 // Retain hidden calendar defaults so an unchanged series keeps its identity.
}
function originRecurrenceValues(form){
 const e=form.elements,method=e.recurrence.value;
 return {recurrence:method,recurrenceRule:{anchorDate:e.repeatAnchor.value,interval:Number(e.repeatInterval.value),weekdays:Array.from(form.querySelectorAll('[name="repeatWeekdays"]:checked')).map(x=>Number(x.value)),monthDay:Number(e.repeatMonthDay.value),nth:e.repeatNth.value,weekday:Number(e.repeatWeekday.value),endMode:method==='dates'?'dates':e.repeatEndMode.value,count:Number(e.repeatCount.value),endDate:e.repeatEndDate.value,selectedDates:e.repeatDates.value.split(/[\s,、]+/).filter(Boolean)}};
}
async function previewOriginTaskRecurrence(form){
 if(busy||!form)return;
 busy=true;
 try{
   const result=await bridge.dispatch({type:'task.preview-recurrence',id:form.dataset.id,revision:Number(form.dataset.revision),ownerRoom:form.dataset.ownerRoom,ownerUser:form.dataset.ownerUser,...originRecurrenceValues(form)});
   if(!form.isConnected)return;
   form.querySelector('#originRecurrenceReview').textContent=result?.ok
     ?result.description+'：'+(result.dates.length?result.dates.join(' ／ '):'今後の作成日はありません。')
     :result?.detail||'繰り返し条件を確認してください。';
 }finally{busy=false}
}
// 前提タスク accepts only unfinished tasks that do not create a cycle.
function originWorkflowCandidates(taskId,kind,ids){
 if(kind==='duplicate')return data.tasks.filter(x=>x.id!==taskId&&!window.WorkBoardWorkflowV152?.duplicateOf(x.id));
 return data.tasks.filter(x=>x.id!==taskId&&!ids.includes(x.id)
   &&(kind!=='dependencies'||(!x.completed&&!window.WorkBoardCompletionGuardV149?.wouldCycle(taskId,x.id))));
}
function originWorkflowPanel(t){
 const workflow=window.WorkBoardWorkflowV152;
 if(!workflow)return '';
 const waiting=originProjects.waiting(t.id),deps=workflow.depIds(t.id),relations=workflow.relationIds(t.id),reminder=workflow.reminderFor(t.id);
 const group=(kind,label,ids)=>{
   return `<section data-origin-workflow-kind="${kind}" data-expected="${esc(JSON.stringify(ids))}"><h4>${label}</h4>
   <ul class="origin-workflow-list">${ids.map(id=>{const item=findItem('tasks',id);return `<li>${item?`<button type="button" class="text-button" data-action="related-open" data-kind="tasks" data-id="${esc(id)}">${esc(item.title)} · ${esc(item.status)}</button>`:'<span>削除済みのタスク</span>'}<button type="button" class="secondary-button" data-action="workflow-remove" data-value="${esc(id)}">解除</button></li>`}).join('')}</ul>
   <button type="button" class="secondary-button origin-workflow-pick" data-action="workflow-add" data-label="${label}">${icon('search',15)} ${label}を選んで追加</button>
   <p class="quiet-small">${kind==='dependencies'?'未完了の前提タスクがある間は、このタスクを完了できません。':'一緒に確認するタスクを関連付けます。'}</p></section>`;
 };
 return `<details class="origin-task-section origin-workflow" id="originWorkflow" data-id="${esc(t.id)}" data-owner-room="${esc(snapshot.roomId)}" data-owner-user="${esc(snapshot.currentUser)}"><summary>前提・関連タスク・確認リマインダー<small>前提 ${deps.length}件 · 関連 ${relations.length}件${reminder?' · リマインダー設定中':''}</small></summary>
 ${group('dependencies','前提タスク',deps)}${waiting.length?`<section><h4>このタスクを待っているタスク</h4><ul class="origin-workflow-list">${waiting.map(item=>`<li><button type="button" class="text-button" data-action="related-open" data-kind="tasks" data-id="${esc(item.id)}">${esc(item.title)} · ${esc(item.status)}</button>${item.due?`<time>${esc(originDueText(item))}</time>`:''}</li>`).join('')}</ul></section>`:''}${group('relations','関連タスク',relations)}
 <section data-origin-workflow-kind="reminder" data-expected="${esc(JSON.stringify(reminder))}"><h4>自分の確認リマインダー</h4>
 ${t.completed?'<p class="quiet-small">完了済みタスクにはリマインダーを設定しません。</p>':`<div class="origin-workflow-add"><label class="form-field">再確認日時<input type="datetime-local" name="reminderAt" value="${reminder?scheduleLocalInput(reminder.at):''}"/></label><label class="form-field">メモ<input name="reminderNote" maxlength="120" value="${esc(reminder?.note||'')}"/></label></div><div class="origin-sheet-secondary"><button type="button" class="secondary-button" data-action="workflow-reminder">保存</button>${reminder?'<button type="button" class="secondary-button" data-action="workflow-reminder-clear">解除</button>':''}</div>`}</section>
 <section class="origin-duplicate"><h4>重複タスクの統合</h4><p class="quiet-small">説明・コメント・チェックリストを統合先へ引き継ぎ、元タスクを完了・アーカイブします。共同編集接続時に利用できます。</p>${originTaskPickField('duplicateTarget','','duplicate-pick','duplicate-clear')}<div class="origin-sheet-secondary"><button type="button" class="secondary-button" data-action="duplicate-merge" data-id="${esc(t.id)}" ${snapshot.connectionMode!=='remote-online'?'disabled':''}>統合する</button></div></section>
 <p class="origin-schedule-error" role="alert" hidden></p></details>`;
}
async function writeOriginWorkflow(button,picked=''){
 if(busy)return;
 const root=button.closest('#originWorkflow'),group=button.closest('[data-origin-workflow-kind]'),workflow=window.WorkBoardWorkflowV152;
 if(!root||!group||!workflow)return;
 const id=root.dataset.id,kind=group.dataset.originWorkflowKind;
 if(root.dataset.ownerRoom!==snapshot.roomId||root.dataset.ownerUser!==snapshot.currentUser||!findItem('tasks',id))return notify('利用者またはタスクが変わりました。詳細を開き直してください。');
 if(!workflow.dependencyStateReady())return notify('前提・関連情報を確認中です。通信状態を確認して再試行してください。');
 const expected=JSON.parse(group.dataset.expected),action=button.dataset.action;
 let value;
 if(kind==='reminder'){
   value=action==='workflow-reminder-clear'?null:{at:new Date(group.querySelector('[name="reminderAt"]').value).getTime(),note:group.querySelector('[name="reminderNote"]').value.trim()};
   if(value&&(!Number.isFinite(value.at)||value.at<=Date.now()+30000))return notify('現在より後の再確認日時を入力してください。');
 }else{
   const candidate=action==='workflow-remove'?button.dataset.value:picked;
   if(!candidate)return;
   if(action==='workflow-add'&&kind==='dependencies'&&window.WorkBoardCompletionGuardV149?.wouldCycle(id,candidate))return notify('前提タスクが循環するため追加できません。');
   value=action==='workflow-remove'?expected.filter(x=>x!==candidate):[...expected,candidate];
 }
 busy=true;root.inert=true;
 const error=root.querySelector('[role="alert"]');error.hidden=true;
 try{
   const result=kind==='reminder'?await workflow.writeReminder(id,value,undefined,expected)
     :kind==='dependencies'?await workflow.writeDependencies(id,value,expected):await workflow.writeRelations(id,value,expected);
   if(!root.isConnected)return;
   if(!result?.ok){error.hidden=false;error.textContent='保存できませんでした。他端末の更新や通信状態を確認してください。入力内容は保持しています。';return}
   const markup=document.createElement('div');markup.innerHTML=originWorkflowPanel(findItem('tasks',id));
   const replacement=markup.querySelector('[data-origin-workflow-kind="'+kind+'"]');
   group.replaceWith(replacement);attachOriginDateControls(replacement);replacement.querySelector('.origin-workflow-pick,input,button')?.focus({preventScroll:true});
   notify('設定を保存しました。');
 }catch(errorObject){error.hidden=false;error.textContent='保存に失敗しました。入力内容は保持しています。';}
 finally{busy=false;root.inert=false}
}
// 接続や他端末の更新は、書いている途中の欄を作り直さずに反映する。
function syncOriginSharedControls(){
 if(!panelOpen||panelMode!=='detail'||panelKind!=='tasks')return;
 const online=snapshot.connectionMode==='remote-online';
 $('#sheet').querySelectorAll('[data-action="comment-reaction"],[data-action="duplicate-merge"]').forEach(button=>{button.disabled=!online;});
 originComments.sync(panelId);
}
async function submitOriginComment(form){
 const id=form.dataset.id,result=await originComments.submit(form);
 // 状態や期限も変えたときは、詳細の上の部分も新しい内容にする。
 if(result==='changed'&&panelOpen&&panelMode==='detail'&&panelId===id){
  refreshDetailAfterStatusWrite('tasks',id,'');
  originComments.focus();
 }
}
// 祝日の名前は、読み込めてから出す。読み込めなくても予定は使える。
let originHolidayName=()=>'';
void import('./japanese-holidays.js').then(module=>{originHolidayName=module.getJapaneseHolidayName;if(view==='calendar'&&!panelOpen)render();}).catch(error=>console.warn('祝日を読み込めませんでした',error));
const originCalendar=window.WorkBoardOriginCalendar.create({
 mount,esc,icon,notify,getSnapshot:()=>snapshot,today:()=>base,holidayOf:day=>originHolidayName(parseDay(day)),colorOf:name=>originCategoryStyle.color(name),
 render:()=>render(),dateControl:originDateControl,attachDates:attachOriginDateControls,
 // 予定の担当者と検索語の絞り込みを、期限の表示にも使う。
 getTasks(){const words=window.WorkBoardSearchText.matcher(scheduleQuery.trim());return data.tasks.filter(task=>!task.completed&&task.due&&(scheduleAssignee==='all'||task.assignee===scheduleAssignee)&&words(task.title));},
 save:(item,startAt,endAt,label)=>send({type:'schedule.update',id:item.id,revision:Number(item.revision),ownerRoom:snapshot.roomId,ownerUser:snapshot.currentUser,dragged:true,clashShown:true,
  values:{title:item.title,startAt,endAt,assignee:item.assignee,category:item.category,relatedTaskId:item.relatedTaskId||'',location:item.location||'',memo:item.memo||''}},label),
 createAt(startAt,endAt,assignee){if(closePanel(false,false))panelShow('events',null,true,{date:startAt.slice(0,10),startAt,endAt,...(assignee?{assignee}:{})});}
});
const originQuickEdit=window.WorkBoardOriginQuickEdit.create({
 mount,esc,icon,notify,getSnapshot:()=>snapshot,getStart:id=>findItem('tasks',id)?.startDate||'',today:()=>base,
 dateControl:originDateControl,attachDates:attachOriginDateControls,statusesOf:originStatusChoices,setStatus:setOriginTaskStatus,
 send:(command,label)=>send(command,label),showDone:(label,before,items)=>originBulkEdit.show(label,before,items),
 refresh:id=>refreshDetailAfterStatusWrite('tasks',id,'')
});
const originTodoDays=window.WorkBoardOriginTodoDays.create({
 mount,esc,icon,notify,today:()=>base,getTodo:id=>findItem('todos',id),dateControl:originDateControl,attachDates:attachOriginDateControls,
 save:(todo,hiddenUntil,label,more={})=>send({type:'todo.update',id:todo.id,text:todo.title,memo:todo.memo,completed:todo.done,hiddenUntil,...more,revision:Number(todo.revision),ownerRoom:snapshot.roomId,ownerUser:snapshot.currentUser},label),
 // 一覧から外れたあとも続けて操作できるよう、近くの押せる場所へ戻す。
 saved(id){
  if(panelOpen)return refreshDetailAfterStatusWrite('todos',id,'todo-toggle');
  $('#workspace .todo-later-toggle, #workspace .origin-todo-add [name="title"]')?.focus({preventScroll:true});
 },
 toggleList(){todoLaterOpen=!todoLaterOpen;render();$('#workspace .todo-later-toggle')?.focus({preventScroll:true})}
});
const originDayFocus=window.WorkBoardOriginDayFocus.create({
 mount,esc,icon,notify,today:()=>base,getSnapshot:()=>snapshot,getEvents:()=>data.events,
 find(kind,id){const item=findItem(kind,id);return item&&!item.completed&&!item.done&&!(kind==='todos'&&window.WorkBoardDayFocus.isLater(item,base))?item:null},
 dueText:(kind,item)=>({text:item.due?'期限 '+humanDue(item.due)+(item.dueTime?' '+item.dueTime:''):'',late:Boolean(item.due&&item.due<base)}),
 eventTime:(item,day)=>originCalendar.dayTime(item,day),
 refresh:()=>{if(['today','todos'].includes(view)&&!todoComposing)render()}
});
const originRecent=window.WorkBoardOriginRecent.create({esc,getSnapshot:()=>snapshot,find:findItem,detail:originSearchDetails});
const originQuickEntry=window.WorkBoardOriginQuickEntry.create({mount,esc,getSnapshot:()=>snapshot,today:()=>base});
const originListEntry=window.WorkBoardOriginListEntry.create({
 mount,esc,notify,checkRow:taskCheckRow,todoLimit:()=>snapshot.todoTitleMaxLength,
 onChecksChanged(){reconcileOriginChecklistAfterRemoval();updateOriginDraftState();},
 addTodo:async text=>Boolean((await dispatchFromTool({type:'todo.create',text}))?.ok),
 afterTodos(){render();$('#workspace [data-form="quick-todo"] [name="title"]')?.focus({preventScroll:true});}
});
async function changeOriginDoneReason(select){
 const id=select.dataset.id,previous=findItem('tasks',id)?.completedReason||window.WorkBoardOriginBulkEdit.REASONS[0];
 originBulkEdit.hide();
 if(!await originBulkEdit.saveReason([id],select.value)&&select.isConnected)select.value=previous;
}
// 保存できなかったときは、書いた内容を残したままにする。
async function changeOriginDoneMemo(field){
 const memo=field.value.trim();
 if(memo===(findItem('tasks',field.dataset.id)?.completedMemo||''))return;
 originBulkEdit.hide();
 await originBulkEdit.saveMemo(field.dataset.id,memo);
}
function originRecurrenceSummary(t){
 const r=t.recurrenceRule||{},labels={daily:'日ごと',weekly:'週ごと',monthlyDay:'か月ごと',monthlyNth:'か月ごと',monthEnd:'か月ごとの月末',lastWeekday:'か月ごとの最終平日',yearly:'年ごと'};
 const cadence=t.recurrence==='weekdays'?'平日のみ':t.recurrence==='dates'?'指定日 '+(r.selectedDates||[]).length+'件':String(r.interval||1)+(labels[t.recurrence]||'');
 const detail=t.recurrence==='weekly'?(r.weekdays||[]).map(x=>days[x]).join('・')+'曜日':t.recurrence==='monthlyDay'?String(r.monthDay)+'日':t.recurrence==='monthlyNth'?(r.nth==='last'?'最終':'第'+r.nth)+days[r.weekday]+'曜日':'';
 const end=r.endMode==='count'?'自動作成 '+r.count+'件まで':r.endMode==='date'?r.endDate+'まで':r.endMode==='dates'?'':'終了期限なし';
 return [cadence,detail,end].filter(Boolean).join(' · ');
}
function taskPanel(t){
 const items=t.checklist||[];
 const done=items.filter(x=>x.done).length;
 const pct=items.length?Math.round(done/items.length*100):0;
 const history=(t.history||[]).slice().reverse();
 const related=data.events.filter(e=>e.relatedTaskId===t.id);
 // Ended appointments are historical; in-progress appointments remain upcoming.
 const eventStart=e=>{const at=Date.parse(e.startAt);return Number.isFinite(at)?at:0};
 const eventEnd=e=>{const at=Date.parse(e.endAt);return Number.isFinite(at)?at:eventStart(e)};
 const now=Date.now();
 const future=related.filter(e=>eventEnd(e)>=now).sort((a,b)=>eventStart(a)-eventStart(b)||String(a.id).localeCompare(String(b.id)));
 const past=related.filter(e=>eventEnd(e)<now).sort((a,b)=>eventStart(b)-eventStart(a)||String(a.id).localeCompare(String(b.id)));
 const showPastInline=!future.length&&past.length<=3;
 const relatedEventLink=e=>`<div class="origin-related-entry"><button type="button" class="origin-related-link" data-action="related-open" data-kind="events" data-id="${esc(e.id)}" aria-label="関連予定「${esc(e.title)}」の詳細を開く">
 ${icon('calendar',16)}<span><strong>${esc(e.title)}</strong><small>${esc(dateLabel(e.date))}${e.time?' · '+esc(e.time):''}</small></span>${icon('right',15)}</button>
 <button type="button" class="origin-related-edit" data-action="related-event-menu" data-id="${esc(e.id)}" aria-label="関連予定「${esc(e.title)}」の操作" aria-expanded="false" aria-controls="originRelatedMenu-${esc(e.id)}">${icon('more',15)}<span>操作</span></button>
 <div class="origin-related-entry-actions" id="originRelatedMenu-${esc(e.id)}" role="group" aria-label="関連予定「${esc(e.title)}」の操作メニュー" hidden>
  <button type="button" data-action="related-event-edit" data-id="${esc(e.id)}">予定を編集</button>
  <button type="button" data-action="related-event-manage" data-id="${esc(e.id)}">紐付けを変更</button>
  <button type="button" data-action="related-event-unlink" data-id="${esc(e.id)}">関連を解除</button>
 </div></div>`;
 const formatHistory=events=>events.map(x=>`<li>${esc(x.text)}<small>${esc(x.author)} · ${x.createdAt?esc(new Date(x.createdAt).toLocaleString('ja-JP')):''}</small></li>`).join('');
 const due=t.due?dateLabel(t.due)+(t.dueTime?' '+t.dueTime:''):'期限なし';
 const count=history.length,commentCount=originComments.count(t.id);
 return `<div class="origin-task-detail">
 <nav class="origin-reader-nav" aria-label="タスク詳細の目次"><button type="button" data-action="detail-jump" data-value="originTaskOverview" aria-current="location">概要</button>${t.desc||items.length?'<button type="button" data-action="detail-jump" data-value="originTaskWork">作業内容</button>':''}<button type="button" data-action="detail-jump" data-value="originTaskComments">コメント<small>${commentCount}</small></button><button type="button" data-action="detail-jump" data-value="originTaskLinks">関連予定</button>${window.WorkBoardWorkflowV152?'<button type="button" data-action="detail-jump" data-value="originWorkflow">前提・設定</button>':''}</nav>
 <div class="record-meta">${originProjects.number(t)}${badge(t)}<span class="tag">${esc(t.priority||'中')}優先</span><span class="tag">${originCategoryStyle.dot(t.category)}${esc(t.category||'分類なし')}</span></div>
 <div class="origin-task-detail-canvas"><aside class="origin-task-detail-aside" aria-label="タスクの属性"><section class="origin-task-overview" id="originTaskOverview" aria-label="タスクの要点">
 <dl class="detail-list origin-task-facts">${originQuickEdit.facts(t,{due,dueClass:t.due&&!t.completed&&t.due<base?'is-overdue':t.due?'':'is-undated'})}${t.completed?`<div><dt>完了の理由</dt><dd>${snapshot.canEdit?`<select class="origin-done-reason" data-action="task-reason" data-id="${esc(t.id)}" aria-label="完了の理由">${window.WorkBoardOriginBulkEdit.REASONS.map((reason,index)=>`<option ${reason===t.completedReason||(!t.completedReason&&!index)?'selected':''}>${esc(reason)}</option>`).join('')}</select>`:esc(t.completedReason||window.WorkBoardOriginBulkEdit.REASONS[0])}</dd></div>${snapshot.canEdit?`<div><dt><label for="originDoneMemo">完了メモ</label></dt><dd><textarea id="originDoneMemo" class="origin-done-memo" data-action="task-done-memo" data-id="${esc(t.id)}" rows="2" maxlength="1000" placeholder="再発したときの確認点など（任意）">${esc(t.completedMemo)}</textarea></dd></div>`:t.completedMemo?`<div><dt>完了メモ</dt><dd>${esc(t.completedMemo)}</dd></div>`:''}`:''}${t.startDate?`<div><dt>開始日・予約</dt><dd>${esc(dateLabel(t.startDate))}</dd></div>`:''}${t.recurrence&&t.recurrence!=='none'?`<div class="origin-recurrence-fact"><dt>繰り返し</dt><dd>${esc(originRecurrenceSummary(t))}</dd></div>`:''}${originProjects.detailFacts(t)}</dl>
 ${items.length?`<div class="origin-task-check-progress"><div class="origin-progress-head"><strong>作業項目の進捗</strong><b>${pct}%</b></div><div class="origin-progress"><i style="width:${pct}%"></i></div><small>${done} / ${items.length} 完了</small></div>`:''}
 </section>${taskWatchMarkup(t)}</aside><div class="origin-task-detail-main">
 ${t.desc?`<section class="origin-task-section origin-detail-section" id="originTaskWork"><h3>説明</h3><div class="record-description rich-text">${window.WorkBoardRichText.markup(t.desc,t.descFormat)}</div></section>`:''}
 ${items.length?`<section class="origin-task-section" ${!t.desc?'id="originTaskWork"':''}><h3>作業項目 <small>${done}/${items.length}</small></h3>${items.map((x,i)=>`<label class="origin-task-check"><input data-action="task-check" data-id="${esc(t.id)}" data-index="${i}" data-revision="${t.revision}" type="checkbox" ${x.done?'checked':''}/><span class="${x.done?'is-done':''}">${esc(x.text)}</span></label>`).join('')}</section>`:''}
 ${t.tags?.length?`<section class="origin-task-section"><h3>タグ</h3><div class="record-meta">${t.tags.map(x=>`<span class="tag">${esc(x)}</span>`).join('')}</div></section>`:''}
 ${originProjects.detailFields(t)}${originProjects.detailChildren(t)}${originProjects.documents.citing(t)}
 ${originFiles.section('task',t.id,'origin-task-section')}
 ${originWorkLogs.markup(t)}
 ${originComments.markup(t)}
 <section class="origin-task-section origin-task-related-section" id="originTaskLinks">
 <div class="origin-task-related-head"><h3>関連する予定 <small>${related.length}件</small></h3>
 <button type="button" class="secondary-button origin-task-schedule-add" data-action="task-schedule-new" data-id="${esc(t.id)}" aria-label="このタスクに関連する予定を作成">${icon('plus',14)} 予定を作成</button></div>
 ${future.length?`<div class="origin-related-group-label"><strong>これからの予定</strong><small>${future.length}件</small></div>
 <div class="origin-task-related origin-related-future-group">${future.slice(0,3).map(relatedEventLink).join('')}</div>
 ${future.length>3?`<details class="origin-related-more"><summary>今後の予定をさらに${future.length-3}件表示</summary><div class="origin-task-related origin-related-future-group">${future.slice(3).map(relatedEventLink).join('')}</div></details>`:''}`:
 related.length?'<p class="origin-detail-empty">これからの予定はありません。</p>':'<p class="origin-detail-empty">関連する予定はまだありません。</p>'}
 ${past.length?`<div class="origin-related-group-label"><strong>過去の予定</strong><small>${past.length}件</small></div>
 ${showPastInline?`<div class="origin-task-related origin-related-history-group">${past.map(relatedEventLink).join('')}</div>`:
 `<details class="origin-related-past"><summary>過去の予定 ${past.length}件を表示</summary><div class="origin-task-related origin-related-history-group">${past.map(relatedEventLink).join('')}</div></details>`}`:''}
 </section>
 ${count?`<section class="origin-task-section origin-task-audit"><h3>最近の更新 <small>${count}件</small></h3><ol class="origin-task-history">${formatHistory(history.slice(0,3))}</ol>${count>3?`<details class="origin-task-history-more"><summary>以前の履歴 ${count-3}件を表示</summary><ol class="origin-task-history">${formatHistory(history.slice(3))}</ol></details>`:''}</section>`:''}
 ${originWorkflowPanel(t)}
 </div></div>
 <p class="origin-task-last-updated">最終更新：${t.updatedAt?esc(new Date(t.updatedAt).toLocaleString('ja-JP')):'未記録'}</p>
 </div>`;
}
// お気に入りは自分の目印、見守りは受信箱へのお知らせ。違いが分かるよう、説明をそばに置く。
function taskWatchMarkup(t){
 const names=window.WorkBoardTaskWatch.names(t.id).map(name=>name===snapshot.currentUser?'自分':name);
 return `<section class="origin-task-watch" aria-label="見守り"><button type="button" class="secondary-button" id="originTaskWatch" data-action="task-watch" data-id="${esc(t.id)}" aria-pressed="${t.watching}">${icon('eye',16)} ${t.watching?'見守り中':'見守る'}</button>
 <p>${t.watching?'変更とコメントを受信箱でお知らせしています。もう一度押すと止まります。':'担当でなくても、変更とコメントが受信箱に届きます。お気に入りは目印だけで、お知らせは届きません。'}</p>${names.length?`<p>見守っている人：${esc(names.join('、'))}</p>`:''}</section>`;
}
async function toggleTaskWatch(id){
 const task=findItem('tasks',id),watching=!window.WorkBoardTaskWatch.isWatching(id);
 if(!task)return;
 const result=await window.WorkBoardTaskWatch.set(id,watching);
 if(!result.ok)return notify({limit:`1件のタスクを見守れるのは${window.WorkBoardTaskWatch.LIMIT}人までです。`,'not-ready':'見守りを読み込めていません。通信を確認して、もう一度お試しください。'}[result.error]||'見守りを変更できませんでした。通信を確認して、もう一度お試しください。');
 notify(watching?'見守りを始めました。変更とコメントを受信箱でお知らせします。':'見守りをやめました。お知らせは届かなくなります。');
}
// 見守りの変更は、開いている詳細の該当部分と一覧だけを直す。
function refreshTaskWatch(){
 for(const task of data.tasks)task.watching=window.WorkBoardTaskWatch.isWatching(task.id);
 data.tasks=[...data.tasks];
 if(['tasks','today'].includes(view))render();else renderSideProjects();
 const box=$('#sheet .origin-task-watch'),task=panelOpen&&panelKind==='tasks'&&panelMode==='detail'&&findItem('tasks',panelId);
 if(!box||!task)return;
 const focused=box.contains(mount.activeElement);
 box.outerHTML=taskWatchMarkup(task);
 if(focused)$('#originTaskWatch')?.focus({preventScroll:true});
}
async function taskCheckToggle(el){
 const t=findItem('tasks',el.dataset.id),index=Number(el.dataset.index);
 if(busy){el.checked=!el.checked;notify('保存中です。処理完了後に操作してください。');return;}
 if(!t||!t.checklist[index]||Number(t.revision)!==Number(el.dataset.revision)){notify('更新競合があります。最新の内容を開き直してください。');el.checked=!el.checked;return;}
 const states=t.checklist.map((x,i)=>i===index?el.checked:Boolean(x.done)),scroll=$('#sheet .sheet-body')?.scrollTop||0;
 const ok=await send({type:'task.update',id:t.id,revision:Number(t.revision),ownerRoom:snapshot.roomId,ownerUser:snapshot.currentUser,
 title:t.title,assignee:t.assignee==='自分'?snapshot.currentUser:t.assignee,status:t.status,priority:t.priority,category:t.category,
 dueDate:t.due,dueTime:t.due?t.dueTime:'',requester:t.requester,description:t.desc,tags:t.tags.join(','),
 checklist:t.checklist.map(x=>x.text).join('\n'),checklistDone:states,pinned:Boolean(t.pinned)},'チェックリストを更新しました');
 if(ok&&panelOpen&&panelKind==='tasks'&&panelMode==='detail'&&panelId===t.id){panelShow('tasks',t.id);const body=$('#sheet .sheet-body');if(body)body.scrollTop=scroll;$('#sheet [data-action="task-check"][data-index="'+index+'"]')?.focus({preventScroll:true});}
 else if(!ok)el.checked=!el.checked;
}

function badge(t){return t.status==='完了'?'<span class="tag done">完了</span>':taskTag(t)}
function sheetFrame(kicker,title,content,footer){
 const reading=panelMode==='detail'?`<div class="origin-detail-reading" data-kind="${esc(panelKind)}">${content}</div>`:content;
 return `<div class="sheet-head"><div>${kicker?`<small>${esc(kicker)}</small>`:''}<h2 id="panelHeading" title="${esc(title)}">${esc(title)}</h2></div><button class="sheet-close" type="button" data-action="close" aria-label="閉じる">${icon('close',20)}</button></div><div class="sheet-body">${reading}</div><div class="sheet-foot">${panelMode==='edit'?'<p id="originDraftState" class="origin-draft-state" role="status" aria-live="polite">変更はありません</p>':''}${footer}</div>`}
let panelMode='detail', panelKind='', panelId='', initialFormSnapshot='',panelReturnScrollY=0,panelReturnSearch=null,panelReturnAnchor=null;
// Keeps the specific global search row and viewport offset while its detail is open.
let scheduleGlobalReturn=null;
let scheduleGlobalResultIds=[];
let scheduleWeekResultIds=[];
const ORIGIN_MOBILE_DAY_PREVIEW=4;
// Compact mobile week preserves one-day detail; expanded mode restores all seven lists.
let scheduleWeekDensity='compact';
const scheduleExpandedDays=new Set();
// A transient route back to a schedule moved by a successful editor save.
let originScheduleMoveNotice=null;
let calendarRenderedMobile=window.innerWidth<=770;
let detailSequence=null;
// Linked task/event browsing is local to this open inspector, never persisted.
let detailTrail=[];
// Transient return point for a task editor opened from its detail.
let originDetailEditReturn=null;
// Local context for returning from a task-initiated schedule create or edit.
let originTaskScheduleSource=null;
// Build a lightweight detail sequence from matching IDs, not mounted DOM rows.
// Grouped tasks use the same order as the board and omit deliberately collapsed groups.
function originPagedDetailIds(kind){
 if(kind==='memos'&&view==='notes')return originVisibleMemos().map(m=>m.id);
 if(kind==='todos'&&view==='todos'){
   const ids=originVisiblePendingTodos().map(todo=>todo.id);
   if(todoCompletedOpen)ids.push(...originVisibleCompletedTodos().map(todo=>todo.id));
   return ids;
 }
 // ガントチャートは全件を描くので、画面の並びをそのまま使う。
 if(kind!=='tasks'||view!=='tasks'||originTaskGanttOpen())return null;
 const groups={};
 for(const task of taskVisible()){
   const name=originTaskGroupName(task);
   if(taskCollapsedGroups.has(taskGrouping+'|'+name))continue;
   (groups[name]??=[]).push(task.id);
 }
 return Object.values(groups).flat();
}
// Global search and small dashboard lists still follow their actually visible cards.
function captureDetailSequence(kind,id,trigger){
 // A global result's pager follows every filtered match, not weekly cards or the first 30.
 const globalRow=kind==='events'&&view==='calendar'&&scheduleSearchScope==='all'
   ?trigger?.closest('.origin-schedule-global-item'):null;
 if(globalRow){
   const ids=scheduleGlobalResultIds.filter(candidate=>findItem(kind,candidate));
   if(id&&!ids.includes(id))ids.push(id);
   detailSequence={kind,view,ids};
   return;
 }
 if(kind==='events'&&view==='calendar'&&['week','month'].includes(scheduleView)&&trigger?.closest('.mobile-agenda,.cal-grid,.cal-month,.cal-selected')){
   const ids=scheduleWeekResultIds.filter(candidate=>findItem(kind,candidate));
   if(id&&!ids.includes(id))ids.push(id);
   detailSequence={kind,view,ids};
   return;
 }
 const container=trigger?.closest('#workspace')||trigger?.closest('#searchResults');
 const ids=[],seen=new Set();
 const virtualIds=container?.id==='workspace'&&trigger?.dataset.action==='open'
   ?originPagedDetailIds(kind):null;
 if(virtualIds!==null){
   for(const candidate of virtualIds){
     if(!candidate||seen.has(candidate)||!findItem(kind,candidate))continue;
     seen.add(candidate);ids.push(candidate);
   }
 }else{
   for(const button of container?.querySelectorAll('[data-kind][data-id][data-action]')||[]){
     if(!['open','search-open'].includes(button.dataset.action)||button.dataset.kind!==kind)continue;
     const candidate=button.dataset.id;
     if(!candidate||seen.has(candidate)||!findItem(kind,candidate)||!button.getClientRects().length)continue;
     seen.add(candidate);ids.push(candidate);
   }
 }
 if(id&&!seen.has(id))ids.push(id);
 detailSequence={kind,view,ids};
}
function detailNeighbors(kind,id){
 const ids=detailSequence?.kind===kind&&detailSequence?.view===view
   ?detailSequence.ids.filter(candidate=>findItem(kind,candidate)):[];
 const index=ids.indexOf(id);
 return {ids,index,previous:index>0?ids[index-1]:'',next:index>=0&&index<ids.length-1?ids[index+1]:''};
}
function detailPager(kind,id){
 const {ids,index,previous,next}=detailNeighbors(kind,id);
 if(index<0||ids.length<2)return '';
 const label=singular[kind];
 return `<nav class="origin-detail-pager" aria-label="${label}を続けて確認。左右矢印キー・スマホでは左右スワイプでも移動できます"><span class="origin-detail-position">${index+1} / ${ids.length}件</span><div class="origin-detail-controls"><button type="button" data-action="detail-prev" ${previous?'':'disabled'} aria-label="前の${label}を表示">${icon('left',15)} 前へ</button><button type="button" data-action="detail-next" ${next?'':'disabled'} aria-label="次の${label}を表示">次へ ${icon('right',15)}</button></div></nav>`;
}
// Capture a visible record instead of relying only on an absolute scroll offset.
// A saved edit can reorder notes or tasks, and pagination can hide that record.
function originReturnCard(kind,id){
 if(!id)return null;
 const selector=kind==='tasks'
  ?'.origin-task-collection :is(.item-name,.gantt-name button)[data-action="open"][data-kind="tasks"]'
  :kind==='memos'?'.memo-grid .memo-card[data-action="open"][data-kind="memos"]'
  :kind==='todos'?'.origin-todo-main .todo-text[data-action="open"][data-kind="todos"]'
  :kind==='events'?
    '.mobile-agenda .agenda-entry[data-action="open"][data-kind="events"],.cal-item[data-action="open"][data-kind="events"],.origin-agenda-entry[data-action="open"][data-kind="events"]':'';
 if(!selector)return null;
 return Array.from($('#workspace').querySelectorAll(selector))
  .find(button=>button.dataset.id===id&&button.getClientRects().length)||null;
}
function originReturnRow(kind,card){
 if(!card)return null;
 return kind==='tasks'?card.closest('.item-row,.gantt-row')
  :kind==='todos'?card.closest('.todo-entry')
  :kind==='memos'?card.closest('.origin-memo-shell')
  :card;
}
function captureOriginReturnAnchor(kind,id,trigger){
 if(!((view==='tasks'&&kind==='tasks')||(view==='notes'&&kind==='memos')
   ||(view==='todos'&&kind==='todos')||(view==='calendar'&&kind==='events')))return null;
 const card=originReturnCard(kind,id);
 if(!card||!trigger)return null;
 const row=originReturnRow(kind,card);
 const sameRow=Boolean(row&&row===originReturnRow(kind,trigger));
 if(!sameRow&&!card.contains(trigger)&&card!==trigger)return null;
 return row?{view,kind,id,top:row.getBoundingClientRect().top,
   action:trigger.dataset.action==='list-quick-edit'?'list-quick-edit':'open'}:null;
}
// Find a nearby *still matching* result in the list order captured on opening
// the inspector. Never reset filters or choose an unrelated record.
function originAdjacentReturnIds(kind,id,currentIds){
 if(detailSequence?.kind!==kind||detailSequence.view!==view)return [];
 const ids=detailSequence.ids,index=ids.indexOf(id);
 if(index<0)return [];
 const allowed=new Set(currentIds);
 return ids.slice(index+1).concat(ids.slice(0,index).reverse())
   .filter(candidate=>allowed.has(candidate));
}
function revealOriginAdjacentReturnCard(kind,id){
 const current=kind==='tasks'&&view==='tasks'?taskVisible().map(t=>t.id)
  :kind==='memos'&&view==='notes'?originVisibleMemos().map(m=>m.id)
  :kind==='events'&&view==='calendar'?scheduleWeekResultIds:[];
 for(const candidate of originAdjacentReturnIds(kind,id,current)){
   const row=revealOriginReturnCard(kind,candidate);
   if(row)return row;
 }
 return null;
}
function revealOriginReturnCard(kind,id){
 let target=originReturnCard(kind,id);
 if(target||!id)return target;
 if(view==='tasks'&&kind==='tasks'){
  const visible=taskVisible(),item=visible.find(t=>t.id===id);
  if(!item)return null;
  const name=originTaskGroupName(item),groupKey=taskGrouping+'|'+name;
  const index=visible.filter(t=>originTaskGroupName(t)===name).findIndex(t=>t.id===id);
  const previous=taskVisibleLimits.get(groupKey);
  const limit=previous===Infinity?Infinity:Math.max(TASK_RENDER_BATCH,previous||TASK_RENDER_BATCH);
  let changed=taskCollapsedGroups.delete(groupKey);
  if(index>=limit){
   taskVisibleLimits.set(groupKey,Math.ceil((index+1)/TASK_RENDER_BATCH)*TASK_RENDER_BATCH);
   changed=true;
  }
  if(changed)render();
 }else if(view==='todos'&&kind==='todos'){
   const completed=originVisibleCompletedTodos(),doneIndex=completed.findIndex(todo=>todo.id===id);
   if(doneIndex>=0){
     let changed=!todoCompletedOpen;
     todoCompletedOpen=true;
     if(doneIndex>=todoCompletedLimit){
       todoCompletedLimit=Math.ceil((doneIndex+1)/TODO_RENDER_BATCH)*TODO_RENDER_BATCH;
       changed=true;
     }
     if(changed)render();
   }else{
     const index=originVisiblePendingTodos().findIndex(todo=>todo.id===id);
     if(index<0)return null;
     if(index>=todoPendingLimit){
       todoPendingLimit=Math.ceil((index+1)/TODO_RENDER_BATCH)*TODO_RENDER_BATCH;
       render();
     }
   }
 }else if(view==='notes'&&kind==='memos'){
  const index=originVisibleMemos().findIndex(m=>m.id===id);
  if(index<0)return null;
  if(index>=memoVisibleLimit){
   memoVisibleLimit=Math.ceil((index+1)/MEMO_RENDER_BATCH)*MEMO_RENDER_BATCH;
   render();
  }
 }else if(view==='calendar'&&kind==='events'&&scheduleView==='week'
   &&calendarRenderedMobile&&scheduleWeekResultIds.includes(id)){
   // The next matching appointment may be beyond the four-card day preview.
   const event=data.events.find(item=>item.id===id);
   if(event&&(!scheduleExpandedDays.has(event.date)
     ||(scheduleWeekDensity==='compact'&&selectedDay!==event.date))){
     scheduleExpandedDays.add(event.date);
     if(scheduleWeekDensity==='compact')selectedDay=event.date;
     render();
   }
 }
 return originReturnCard(kind,id);
}
function restoreDetailFocus(kind,id,created=false){
 const workspace=$('#workspace');
 const visible=Array.from(workspace?.querySelectorAll('[data-action="open"][data-kind][data-id]')||[])
   .filter(button=>button.dataset.kind===kind&&button.getClientRects().length);
 let target=visible.find(button=>button.dataset.id===id);
 // If the item left this filter or was removed, return to a nearby visible row.
 if(!target&&detailSequence?.kind===kind&&detailSequence?.view===view){
   const visibleById=new Map(visible.map(button=>[button.dataset.id,button]));
   target=originAdjacentReturnIds(kind,id,visibleById.keys())
     .map(candidate=>visibleById.get(candidate))
     .find(Boolean);
 }
 const navigation=window.innerWidth<=770?$('#mobileNav'):$('#desktopNav');
 // 作ったものがいまの一覧に無いときは、関係のない行を選ばず、作成のボタンへ戻る。
 const start=created?[$('#createBtn')].find(button=>button?.getClientRects().length):visible[0];
 (target||start||navigation?.querySelector('[data-route="'+view+'"]'))?.focus({preventScroll:true});
}
function restorePanelReturnPosition(kind,id,created=false){
 // Restore a week item even if it is beyond the four-card mobile preview.
 if(kind==='events'&&view==='calendar'&&scheduleView==='week'&&scheduleSearchScope==='week'&&calendarRenderedMobile
   &&scheduleWeekResultIds.includes(id)
   &&!Array.from($('#workspace .mobile-agenda')?.querySelectorAll('.agenda-entry[data-id]')||[])
      .some(button=>button.dataset.id===id)){
   const event=data.events.find(item=>item.id===id);
   if(event){scheduleExpandedDays.add(event.date);render();}
 }
 // Global search retains its own query/facet/scroll restoration.
 const search=$('#originSearchInput');
 const anchor=panelReturnAnchor;
 let aligned=false;
 if(scheduleGlobalReturn&&view==='calendar'&&scheduleSearchScope==='all'){
   const saved=scheduleGlobalReturn;
   // After a deletion or filter change, continue with an adjacent matching
   // result instead of unexpectedly jumping to the first search hit.
   const available=scheduleGlobalResultIds;
   const resultId=[saved.id,...originAdjacentReturnIds('events',saved.id,available)]
     .find(candidate=>available.includes(candidate))||'';
   const resultIndex=available.indexOf(resultId);
   if(resultIndex>=scheduleSearchLimit){
     scheduleSearchLimit=Math.ceil((resultIndex+1)/30)*30;
     render();
   }
   const row=Array.from($('#workspace').querySelectorAll('.origin-schedule-global-item'))
     .find(element=>element.dataset.id===resultId);
   const target=row?.querySelector('[data-action="open"][data-kind="events"]')
     ||(window.innerWidth<=770?$('#workspace [data-action="schedule-filter-toggle"]'):$('#originScheduleSearch'));
   target?.focus({preventScroll:true});
   const maximum=Math.max(0,document.documentElement.scrollHeight-window.innerHeight);
   const destination=row?window.scrollY+row.getBoundingClientRect().top-saved.top:panelReturnScrollY;
   window.scrollTo({top:Math.max(0,Math.min(maximum,destination)),behavior:'instant'});
   if(!row&&target?.getClientRects().length){
     // The final filtered appointment is gone: don't leave the focused filter
     // off-screen at the old result's scroll position.
     target.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
   }
   aligned=true;
 }else if(panelReturnSearch&&search?.value.trim()){
   renderSearch(search.value);
   const hits=Array.from($('#searchResults').querySelectorAll('.search-hit'));
   const target=hits.find(hit=>hit.dataset.id===id&&panelReturnSearch.comment&&hit.dataset.comment===panelReturnSearch.comment)
     ||hits.find(hit=>hit.dataset.kind===kind&&hit.dataset.id===id)
     ||hits.find(hit=>hit.dataset.kind===panelReturnSearch.kind
       &&hit.dataset.id===panelReturnSearch.id)
     ||hits[0];
   if(target)focusSearchResult(target);
   else search.focus({preventScroll:true});
 }else if(anchor&&anchor.view===view&&anchor.kind===kind){
   const moved=kind==='events'&&originScheduleMoveNotice?.id===id
     ?$('#workspace .origin-schedule-move-notice [data-action="schedule-move-open"]'):null;
   const visible=button=>button&&button.getClientRects().length?button:null;
   const target=revealOriginReturnCard(kind,id)||revealOriginAdjacentReturnCard(kind,id);
   const resolved=visible(moved)||target;
   if(resolved){
     const row=originReturnRow(kind,resolved);
     const quick=anchor.action==='list-quick-edit'
       ?row?.querySelector('[data-action="list-quick-edit"]'):null;
     (quick||resolved).focus({preventScroll:true});
     const top=row?.getBoundingClientRect().top??resolved.getBoundingClientRect().top;
     // When deleting an entry shortens the page below the desired scroll,
     // reserve only that missing scroll range for the next actionable row.
     // This spacer is presentation-only and disappears on the next render.
     $('#workspace .origin-task-scroll-reserve')?.remove();
     const desiredScroll=window.scrollY+top-anchor.top;
     const maximumBefore=Math.max(0,document.documentElement.scrollHeight-window.innerHeight);
     if(kind==='tasks'&&view==='tasks'&&desiredScroll>maximumBefore+1){
       const reserve=document.createElement('div');
       reserve.className='origin-task-scroll-reserve';
       reserve.setAttribute('aria-hidden','true');
       reserve.style.height=Math.ceil(desiredScroll-maximumBefore+2)+'px';
       $('#workspace').appendChild(reserve);
     }
     const maximum=Math.max(0,document.documentElement.scrollHeight-window.innerHeight);
     const destination=Math.max(0,Math.min(maximum,desiredScroll));
     window.scrollTo({top:destination,behavior:'instant'});
     aligned=true;
   }else{
     // When the final matching record disappears, focus a useful filter/input.
     const fallback=kind==='tasks'?$('#originTaskQuery')
       :kind==='memos'?$('#originMemoQuery')
       :kind==='events'?$('#workspace [data-action="schedule-filter-toggle"]')
       :$('#workspace [data-form="quick-todo"] [name="title"]');
     const effectiveFallback=kind==='events'&&!fallback?.getClientRects().length
       ?$('#originDateJump'):fallback;
     if(effectiveFallback?.getClientRects().length){
       effectiveFallback.focus({preventScroll:true});
       effectiveFallback.scrollIntoView({block:'nearest',behavior:'instant'});
       aligned=true;
     }else restoreDetailFocus(kind,id);
   }
 }else restoreDetailFocus(kind,id,created);
 if(!aligned){
   const maximum=Math.max(0,document.documentElement.scrollHeight-window.innerHeight);
   window.scrollTo({top:Math.min(panelReturnScrollY,maximum),behavior:'instant'});
 }
 panelReturnAnchor=null;panelReturnSearch=null;scheduleGlobalReturn=null;
}
function navigateDetail(direction){
 if(!panelOpen||panelMode!=='detail')return;
 const neighbor=detailNeighbors(panelKind,panelId);
 const nextId=direction<0?neighbor.previous:neighbor.next;
 if(!nextId)return;
 if(scheduleGlobalReturn&&panelKind==='events'&&view==='calendar'&&scheduleSearchScope==='all')
   scheduleGlobalReturn.id=nextId;
 panelShow(panelKind,nextId,false);
 // Retain the browse control after swapping details so the next item is one click away.
 const preferred=$('#sheet [data-action="'+(direction<0?'detail-prev':'detail-next')+'"]');
 const fallback=$('#sheet [data-action="'+(direction<0?'detail-next':'detail-prev')+'"]');
 (preferred&&!preferred.disabled?preferred:fallback)?.focus({preventScroll:true});
}
// A related detail is a nested inspector, not a new workspace or search result.
function originRelatedBackBar(){
 const previous=detailTrail[detailTrail.length-1];
 if(!previous)return '';
 const source=findItem(previous.kind,previous.id);
 const label=source?.title||singular[previous.kind]||'前の項目';
 return `<nav class="origin-related-back" aria-label="関連元の詳細へ戻る"><button type="button" data-action="related-back" aria-label="関連元「${esc(label)}」の詳細へ戻る">${icon('left',16)} <span>${esc(label)}に戻る</span></button></nav>`;
}
function openOriginRelatedDetail(kind,id){
 if(!panelOpen||panelMode!=='detail'||!id||!['tasks','events'].includes(kind))return;
 const target=findItem(kind,id);
 if(!target){notify('関連情報が見つかりません。内容を更新してから開き直してください。');return}
 const linked=panelKind==='tasks'&&kind==='events'&&target.relatedTaskId===panelId
  ||panelKind==='events'&&kind==='tasks'&&findItem('events',panelId)?.relatedTaskId===id;
 if(!linked)return notify('関連付けが変更されました。詳細を開き直してください。');
 if(detailTrail.length>=8)return notify('関連情報を戻りながら確認してください。');
 const previous={kind:panelKind,id:panelId,
  sequence:detailSequence?{...detailSequence,ids:[...detailSequence.ids]}:null,
  scrollTop:$('#sheet .sheet-body')?.scrollTop||0,
  relatedExpanded:Boolean($('#sheet .origin-related-more')?.open),
  relatedPastExpanded:Boolean($('#sheet .origin-related-past')?.open)};
 detailTrail.push(previous);
 detailSequence=null;
 panelShow(kind,id,false);
}
function backOriginRelatedDetail(){
 if(!panelOpen||panelMode!=='detail'||!detailTrail.length)return;
 const from={kind:panelKind,id:panelId};
 while(detailTrail.length){
  const previous=detailTrail.pop();
  if(!findItem(previous.kind,previous.id))continue;
  detailSequence=previous.sequence;
  panelShow(previous.kind,previous.id,false);
  const body=$('#sheet .sheet-body');
  // Keep the source link reachable when it was inside an expanded list.
  const relatedMore=$('#sheet .origin-related-more');
  if(relatedMore&&previous.relatedExpanded)relatedMore.open=true;
  const pastMore=$('#sheet .origin-related-past');
  if(pastMore&&previous.relatedPastExpanded)pastMore.open=true;
  if(body)body.scrollTop=previous.scrollTop;
  const button=Array.from($('#sheet').querySelectorAll('[data-action="related-open"]'))
   .find(x=>x.dataset.kind===from.kind&&x.dataset.id===from.id);
  (button||$('#sheet [data-action="related-back"]')||$('#sheet .sheet-close'))?.focus({preventScroll:true});
  return;
 }
 notify('関連元の項目が見つかりません。');
 closePanel();
}
// Capture transient UI state without changing canonical schedule or task data.
function captureOriginTaskScheduleSource(taskId,scheduleId=''){
 return {taskId,scheduleId,
  scrollTop:$('#sheet .sheet-body')?.scrollTop||0,
  relatedExpanded:Boolean($('#sheet .origin-related-more')?.open),
  relatedPastExpanded:Boolean($('#sheet .origin-related-past')?.open),
  relatedEventIds:data.events.filter(event=>event.relatedTaskId===taskId).map(event=>event.id)};
}
// Keep Origin inspector history and list/search return position intact.
function restoreOriginTaskFromSchedule(saved=false){
 const source=originTaskScheduleSource;if(!source)return false;
 originTaskScheduleSource=null;
 const listScroll=panelReturnScrollY,trail=detailTrail.slice();
 const sequence=detailSequence?{...detailSequence,ids:[...detailSequence.ids]}:null;
 closePanel(true,false);
 if(!findItem('tasks',source.taskId)){
   detailTrail=[];detailSequence=null;
   restorePanelReturnPosition('tasks',source.taskId);
   return false;
 }
 detailTrail=trail;detailSequence=sequence;
 panelShow('tasks',source.taskId,false);panelReturnScrollY=listScroll;
 const body=$('#sheet .sheet-body'),expanded=$('#sheet .origin-related-more');
 if(expanded&&source.relatedExpanded)expanded.open=true;
 const pastExpanded=$('#sheet .origin-related-past');
 if(pastExpanded&&source.relatedPastExpanded)pastExpanded.open=true;
 if(saved){
   const targetId=source.scheduleId||data.events.find(event=>
     event.relatedTaskId===source.taskId&&!source.relatedEventIds.includes(event.id))?.id;
   const link=Array.from($('#sheet').querySelectorAll('[data-action="related-open"][data-kind="events"]'))
     .find(button=>button.dataset.id===targetId);
   if(link){
     const details=link.closest('details');if(details)details.open=true;
     link.focus({preventScroll:true});link.scrollIntoView({block:'nearest'});return true;
   }
 }
 if(body)body.scrollTop=source.scrollTop;
 $('#sheet [data-action="task-schedule-new"]')?.focus({preventScroll:true});
 return true;
}
function originPanelFooter(kind,id,editing,item){
 const safeId=esc(id||'');
 const taskDetail=kind==='tasks'&&!editing;
 const todoDone=kind==='todos'&&!editing?`<button type="button" class="secondary-button" data-action="todo-toggle" data-id="${safeId}">${item.done?'未完了に戻す':'完了にする'}</button>`:'',doneFirst=phone()&&todoDone;
 const main=editing
   ?`<button type="submit" class="primary-button" form="editForm">${id?'変更を保存':'登録する'}</button><button type="button" class="secondary-button" data-action="${originDetailEditReturn?.kind===kind&&originDetailEditReturn?.id===id?'origin-edit-back-detail':'close'}">${originDetailEditReturn?.kind===kind&&originDetailEditReturn?.id===id?'詳細に戻る':'やめる'}</button>`
   :taskDetail
   ?`<button type="button" class="primary-button" data-action="edit" data-kind="${kind}" data-id="${safeId}">${icon('edit',16)} 編集する</button><button type="button" class="secondary-button origin-task-primary-done" data-action="task-done" data-id="${safeId}">${item.completed?'未完了に戻す':'完了にする'}</button>`
   :`<button type="button" class="primary-button" data-action="edit" data-kind="${kind}" data-id="${safeId}">${icon('edit',16)} 編集する</button>${doneFirst?todoDone:`<button type="button" class="secondary-button origin-sheet-dismiss" data-action="close">閉じる</button>`}`;
 let secondary='';
 if(!editing){
   if(kind==='tasks')secondary=`${originDayFocus.toggle('tasks',item,{className:'secondary-button'})}<button type="button" class="secondary-button" data-action="task-star" data-id="${safeId}" aria-pressed="${Boolean(item.favorite)}">${item.favorite?'★ お気に入り解除':'☆ お気に入り'}</button><button type="button" class="secondary-button" data-action="task-copy" data-id="${safeId}">複製して作成</button>`;
   if(kind==='tasks')secondary+=`<button type="button" class="secondary-button" data-action="task-knowledge" data-id="${safeId}">ナレッジ${item.knowledgeId?'を開く':'として残す'}</button>${item.completed?`<button type="button" class="secondary-button" data-action="task-archive" data-id="${safeId}" data-base="${esc(JSON.stringify(window.WorkBoardWorkflowV152?.archiveInfo(id)||null))}">アーカイブ</button>`:''}<button type="button" class="secondary-button" data-action="close">閉じる</button>`;
   if(kind==='todos'){
     const [previous,next]=originTodoNeighbors(item);
     secondary=`${window.WorkBoardDayFocus.isLater(item,base)?'':originDayFocus.toggle('todos',item,{className:'secondary-button'})}${originTodoDays.rowAction(item,'secondary-button')}${doneFirst?'':todoDone}<button type="button" class="secondary-button" data-action="todo-move" data-id="${safeId}" data-value="up" ${previous?'':'disabled'}>上へ移動</button><button type="button" class="secondary-button" data-action="todo-move" data-id="${safeId}" data-value="down" ${next?'':'disabled'}>下へ移動</button>`;
   }
   if(kind==='memos')secondary=`<button type="button" class="secondary-button" data-action="memo-task" data-id="${safeId}">タスクにする</button>${snapshot.canEdit&&snapshot.projects?.some(p=>!p.archived)?`<select class="secondary-button" data-memo-document="${safeId}" aria-label="このメモを文書にするプロジェクト"><option value="">文書にする…</option>${snapshot.projects.filter(p=>!p.archived).map(p=>`<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}</select>`:''}`;
   if(originMessagingEntry&&['tasks','events','memos'].includes(kind)){
     secondary+='<button type="button" class="secondary-button" data-action="message-share" data-kind="'+kind+'" data-id="'+safeId+'">メッセージに共有</button>';
   }
   if(ORIGIN_LINK_KINDS[kind])secondary+=`<button type="button" class="secondary-button" data-action="copy-link" data-kind="${kind}" data-id="${safeId}">リンクをコピー</button>`;
   if(kind==='events')secondary+=`<button type="button" class="secondary-button" data-action="schedule-copy" data-id="${safeId}">複製して作成</button>`;
 }
 const dangerous=editing&&id
   ?`<div class="origin-sheet-danger"><button type="button" class="danger-button" data-action="delete" data-kind="${kind}" data-id="${safeId}">${icon('trash',14)} 削除する</button></div>`:'';
 const extras=secondary?(taskDetail||phone()
   ?`<details class="origin-task-more-actions"><summary>その他の操作</summary><div class="origin-sheet-secondary">${secondary}</div></details>`
   :`<div class="origin-sheet-secondary">${secondary}</div>`):'';
 return `<div class="origin-sheet-actions"><div class="origin-sheet-primary">${main}</div>${extras}${dangerous}</div>`;
}
function panelShow(kind,id,edit=false,seed={}){
 const obj=id?findItem(kind,id):null;if(id&&!obj)return;
 if(edit||id!==panelId)originQuickEdit.leave();originListEntry.leave();
 // Capture the detail reading state before switching to a task editor.
 const detailReturn=edit&&id&&panelOpen&&panelMode==='detail'
   &&panelKind===kind&&panelId===id&&['tasks','todos','events','memos'].includes(kind)?{
    kind,
    id,scrollTop:$('#sheet .sheet-body')?.scrollTop||0,
    workflowOpen:Boolean($('#sheet #originWorkflow')?.open),
    relatedExpanded:Boolean($('#sheet .origin-related-more')?.open),
    relatedPastExpanded:Boolean($('#sheet .origin-related-past')?.open),
    section:$('#sheet .origin-reader-nav [aria-current="location"]')?.dataset.value||''
   }:null;
 const replacing=panelOpen;
 if(replacing&&!closePanel(false,false))return;
 originDetailEditReturn=detailReturn;
 if(!replacing)panelReturnScrollY=window.scrollY;
 panelOpen=true;panelMode=edit?'edit':'detail';panelKind=kind;panelId=id||'';originHistory.later();
 const freshObj=obj||{},v={...freshObj,...seed};
 if(edit){
 const fields=kind==='tasks'?`<div class="origin-task-editor">${v.intakeId?`<input type="hidden" name="intakeId" value="${esc(v.intakeId)}"/>`:''}${v.documentId?`<input type="hidden" name="documentId" value="${esc(v.documentId)}"/>`:''}<section class="origin-editor-block origin-editor-primary"><div class="origin-editor-block-head"><h3>タスクの内容</h3><p>まず、取り組む内容を明確にします。</p></div><div class="form-grid"><div class="form-field full"><label class="form-field full">件名<input name="title" maxlength="80" required value="${esc(v.title||'')}"/></label>${id?'':originQuickEntry.markup}</div><div class="form-field full"><label for="originTaskDescription">説明</label><textarea id="originTaskDescription" name="desc" class="origin-task-description-input" maxlength="6000" placeholder="対応内容や補足事項"></textarea>${originCategoryStyle.slot}</div></div></section><section class="origin-editor-block origin-editor-planning"><div class="origin-editor-block-head"><h3>担当・状態と期限</h3></div><div class="form-grid"><label class="form-field">状態<select name="status" required>${originStatusChoices({...v,status:v.status||'未着手'}).map(s=>`<option value="${esc(s)}" ${s===(v.status||'未着手')?'selected':''}>${esc(s)}</option>`).join('')}</select></label><label class="form-field">優先度<select name="priority">${['緊急','高','中','低'].map(s=>`<option value="${s}" ${s===(v.priority||'中')?'selected':''}>${s}</option>`).join('')}</select></label><label class="form-field">開始日・予約（任意）${originDateControl('startDate',v.startDate||'')}</label><div class="date-pick-field"><label class="form-field">期限日（任意）${originDateControl('due',v.due||'')}</label>${window.WorkBoardOriginDatePicks.markup('due',base)}</div><label class="form-field">期限時刻（任意）<input name="dueTime" type="time" value="${esc(v.dueTime||'')}"/></label><label class="form-field">担当者<select name="assignee">${[...new Set(['自分',...snapshot.assignees.filter(x=>x!==snapshot.currentUser),v.assignee])].filter(Boolean).map(s=>`<option value="${esc(s)}" ${s===(v.assignee||'自分')?'selected':''}>${esc(s)}</option>`).join('')}</select></label><label class="form-field">分類<select name="category">${snapshot.categories.map(s=>`<option value="${esc(s)}" ${s===(v.category||snapshot.categories[0])?'selected':''}>${esc(s)}</option>`).join('')}</select></label></div></section><section class="origin-editor-block"><div class="origin-editor-block-head"><h3>プロジェクトと時間</h3></div>${originProjects.editorFields(v)}</section><section class="origin-editor-block origin-editor-extras"><div class="origin-editor-block-head"><h3>必要な情報だけを追加</h3></div>${originTemplatePicker()}<details class="origin-task-optional" ${v.requester||(v.tags||[]).length||(v.checklist||[]).length||v.pinned?'open':''}><summary>追加情報 <small>依頼者・タグ・チェックリスト・固定</small><span class="origin-task-expand-cue" aria-hidden="true">${icon('chevron',14)}</span></summary><div class="origin-task-extra-grid"><label class="form-field">依頼者<input name="requester" maxlength="40" value="${esc(v.requester||'')}"/></label><label class="form-field">タグ<input name="tags" maxlength="80" value="${esc((v.tags||[]).join(', '))}"/></label><div class="form-field full"><strong>チェックリスト</strong><div id="originTaskChecks">${taskCheckboxRows(v)}</div>${originListEntry.slot('check')}<button type="button" class="secondary-button" data-action="task-check-add">＋ 項目を追加</button></div><label class="form-field full"><span><input type="checkbox" name="pinned" ${v.pinned?'checked':''}/>固定する</span></label></div></details>${originRecurrenceEditor(v)}${originPeople.markup()}<p id="originTaskError" class="origin-task-error" role="alert" hidden></p></section></div>`:
 kind==='templates'?originTemplateEditor(v):kind==='knowledge'?originKnowledgeEditor(v):
 kind==='todos'?`<div class="origin-todo-edit-fields"><label class="form-field">やること <span class="help">必須</span><input name="title" value="${esc(v.title||'')}" maxlength="${snapshot.todoTitleMaxLength}" required placeholder="何をしますか？"/></label><label class="form-field origin-todo-status-field"><span>状態</span><select name="done"><option value="false" ${!v.done?'selected':''}>未完了</option><option value="true" ${v.done?'selected':''}>完了</option></select></label><div class="date-pick-field"><label class="form-field">期限（任意）${originDateControl('dueDate',v.due)}</label>${window.WorkBoardOriginDatePicks.markup('dueDate',base)}</div><label class="form-field">補足メモ<textarea name="memo" maxlength="${snapshot.todoMemoMaxLength}" placeholder="必要な情報を記録（任意）">${esc(v.memo||'')}</textarea></label></div>`:
 kind==='events'?originScheduleEditor(v,id):
  `<div class="origin-memo-edit-fields"><label class="form-field">タイトル <span class="help">必須</span><input name="title" value="${esc(v.title||'')}" maxlength="80" required placeholder="メモのタイトル"/></label><fieldset class="form-field full"><legend>カードの色</legend><div class="origin-memo-palette">${memoColors.map(([k,label])=>`<label data-paper-color="${k}"><input type="radio" name="paperColor" value="${k}" ${memoColor(v.paperColor)===k?'checked':''}/><span class="origin-memo-swatch" aria-hidden="true"></span>${label}</label>`).join('')}</div></fieldset><label class="form-field">分類<select name="category">${Array.from(memoBridge?.categories||['その他']).map(s=>`<option value="${esc(s)}" ${s===(v.category||'その他')?'selected':''}>${esc(s)}</option>`).join('')}</select></label><label class="form-field">タグ<input name="tags" maxlength="80" value="${esc((v.tags||[]).join(', '))}" placeholder="カンマ区切りで入力"/></label><div class="form-field"><label for="originBusinessMemoBody">内容</label><textarea id="originBusinessMemoBody" name="body" maxlength="6000" required class="origin-memo-body-input" placeholder="ここに内容を記入"></textarea></div><label class="form-field" style="flex-direction:row;align-items:center"><input style="width:auto;min-height:auto" type="checkbox" name="pinned" ${v.pinned?'checked':''}/>固定メモとして表示する</label></div>`;
 const f=`<form id="editForm" data-kind="${kind}" data-id="${esc(id||'')}"><p id="originEditorError" class="origin-editor-error" role="alert" hidden></p><div id="originSaveRecovery" class="origin-save-recovery" role="group" aria-label="保存失敗への対応" hidden><p id="originSaveRecoveryText"></p><div class="origin-save-recovery-actions"><button type="button" class="secondary-button" data-action="origin-copy-draft">入力内容をコピー</button><button type="button" class="secondary-button" data-action="origin-save-again" hidden>もう一度保存</button></div><textarea id="originDraftCopyFallback" readonly hidden aria-label="手動コピー用の入力内容"></textarea></div>${kind==='tasks'&&!id?window.WorkBoardOriginRoleView.newTaskNote(snapshot):''}${fields}</form>`;
 const footer=originPanelFooter(kind,id,true,v);
 $('#sheet').innerHTML=sheetFrame('',id?singular[kind]+'を編集':singular[kind]+'を新規作成',f,footer);
 if(kind==='events'||kind==='tasks'||kind==='memos'||kind==='todos'){
   const original=id?(kind==='events'?snapshot.schedules.find(x=>x.id===id):
     kind==='tasks'?snapshot.tasks.find(x=>x.id===id):
     kind==='memos'?memoItems.find(x=>x.id===id):snapshot.todos.find(x=>x.id===id)):null;
   const f=$('#editForm');
   f.dataset.revision=String(original?.revision??0);
   f.dataset.ownerRoom=String(snapshot.roomId);
   f.dataset.ownerUser=String(snapshot.currentUser);
 }
 syncOriginBatchFields($('#editForm'));syncOriginRecurrenceFields($('#editForm'));
 if(kind==='tasks'){$('#editForm').dataset.startRevision=String(v.startRevision||0);$('#editForm').dataset.planProject=v.projectId||'';}
 if(kind==='knowledge'){const form=$('#editForm');form.dataset.revision=String(v.revision||0);form.dataset.taskId=v.taskId||'';form.dataset.taskRevision=String(v.taskRevision||0);form.dataset.ownerRoom=snapshot.roomId;form.dataset.ownerUser=snapshot.currentUser;}
 if(kind==='templates'){const form=$('#editForm');form.dataset.revision=String(snapshot.templateRevision||0);form.dataset.ownerRoom=snapshot.roomId;form.dataset.ownerUser=snapshot.currentUser;}
 if(kind==='memos'){
   const form=$('#editForm'),textarea=form.elements.body;
   textarea.value=v.body||'';
   const editor=originNoteEditor?.attach(textarea,{format:v.bodyFormat,onChange:updateOriginDraftState});
   if(editor)originMemoEditors.set(form,editor);
 }
 if(kind==='tasks')attachOriginDescription($('#editForm'),v.desc,v.descFormat);
 if(kind==='events')originCalendar.syncEditor($('#editForm'));
 if(kind==='events')$('#editForm').dataset.startAt=$('#editForm').elements.namedItem('startAt').value;
 attachOriginDateControls($('#editForm'));
 originPhone.arrangeForm($('#editForm'),{isNew:!id});
 initialFormSnapshot=formSnapshot($('#editForm'));
 if(kind==='tasks'){offerOriginTaskDraft($('#editForm'),Boolean(seed.title||seed.desc||seed.intakeId||seed.documentId));originCategoryStyle.offer($('#editForm'));}
 updateOriginDraftState();
 }else{
 const t=obj;let body='';originRecent.remember(kind,id);
 if(kind==='tasks'){body=taskPanel(t);}
 if(kind==='todos'){
  body=`<section class="origin-detail-summary origin-todo-overview" aria-label="ToDoの状態"><div class="record-meta">${t.done?'<span class="tag done">完了</span>':'<span class="tag">未完了</span>'}<span class="tag">ToDo</span></div></section>
  ${originTodoDays.detail(t)}
  <section class="origin-detail-section"><h3 class="detail-subheading">補足メモ</h3>${t.memo?`<p class="record-description">${esc(t.memo)}</p>`:'<p class="origin-detail-empty">補足メモはありません。</p>'}</section>`;
 }
 if(kind==='events'){
  const linked=snapshot.tasks.find(x=>x.id===t.relatedTaskId);
  const linkedDue=linked?.dueDate
    ?'期限 '+humanDue(linked.dueDate)+(linked.dueTime?' '+linked.dueTime:'')
    :'期限なし';
  const linkedLate=Boolean(linked?.dueDate&&linked.dueDate<base&&linked.status!=='完了');
  const span=window.WorkBoardCalendarLayout.period(t);
  const formatAt=value=>value?new Date(value).toLocaleString('ja-JP',{year:'numeric',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}):'未設定';
  const sameDay=Boolean(t.startAt&&t.endAt&&String(t.startAt).slice(0,10)===String(t.endAt).slice(0,10));
  const endText=sameDay?new Date(t.endAt).toLocaleTimeString('ja-JP',{hour:'2-digit',minute:'2-digit'}):formatAt(t.endAt);
  body=`<dl class="detail-list origin-schedule-facts origin-detail-summary" aria-label="予定の要点">
  <div class="origin-event-times origin-detail-main-fact"><dt>日時</dt><dd>${span?.allDay?`<time>${esc([...new Set([span.first,span.last])].map(day=>day.replaceAll('-','/')).join('〜'))} 終日</time>`:`<time>${esc(formatAt(t.startAt))}</time><span aria-hidden="true"> → </span><time>${esc(endText)}</time>`}</dd></div>
  <div><dt>担当者</dt><dd>${esc(t.assignee||'未設定')}</dd></div>
  <div><dt>分類</dt><dd>${esc(t.category||'未設定')}</dd></div>
  <div><dt>場所・方法</dt><dd>${esc(t.location||'指定なし')}</dd></div>
  ${t.relatedTaskId?`<div><dt>関連タスク</dt><dd>${linked
    ?`<button type="button" class="origin-related-link" data-action="related-open" data-kind="tasks" data-id="${esc(linked.id)}" aria-label="関連タスク「${esc(linked.title)}」の詳細を開く">${icon('tasks',16)}<span><strong>${esc(linked.title)}</strong><small>${esc(linked.status||'状態未設定')} · <span class="origin-linked-task-due ${linkedLate?'is-late':''}">${esc(linkedDue)}</span> · ${esc(linked.assignee||'担当未設定')}</small></span>${icon('right',15)}</button>`
    :'<span class="origin-related-missing">以前の関連タスク（現在は参照できません）</span>'}</dd></div>`:''}
  </dl>
  ${t.recurrenceSeriesId?'<p class="origin-schedule-note">繰り返し予定のこの1件です。編集画面から削除する範囲を選べます。</p>':''}
  ${t.desc?`<section class="origin-detail-section"><h3 class="detail-subheading">メモ</h3><p class="record-description">${esc(t.desc)}</p></section>`:''}`;
 }
 if(kind==='knowledge'){body=`<dl class="detail-list">${[['summary','概要'],['symptom','症状・背景'],['action','対応内容'],['checkpoint','確認事項']].map(([k,l])=>`<div><dt>${l}</dt><dd class="record-description">${esc(t[k]||'未記入')}</dd></div>`).join('')}</dl>`;}
 if(kind==='memos'){
  body=`<section class="origin-detail-summary origin-memo-summary" aria-label="メモの分類と状態"><div class="record-meta"><span class="tag">${esc(t.category||'その他')}</span>${t.pinned?`<span class="tag med">${icon('pin',12)} 固定</span>`:''}</div></section>
  ${t.tags?.length?`<div class="record-meta">${t.tags.map(x=>`<span class="tag">${esc(x)}</span>`).join('')}</div>`:''}
  <section class="origin-detail-section origin-memo-document-section" aria-label="メモ本文"><article class="memo-document origin-memo-paper" data-paper-color="${memoColor(t.paperColor)}">${originMemoBodyMarkup(t.body||'内容はありません。',t.bodyFormat)}</article></section>
  <p class="quiet-small origin-memo-updated">内容更新：${t.updated?esc(new Date(t.updated).toLocaleString('ja-JP')):'未記録'}</p>`;
 }
 const footer=originPanelFooter(kind,id,false,t);
 $('#sheet').innerHTML=sheetFrame(singular[kind],t.title,detailPager(kind,id)+originRelatedBackBar()+body,footer);
 }
 $('#sheet').dataset.readerKind=edit?'':kind;
 if(!edit)attachOriginDateControls($('#sheet'));
 if(!edit&&kind==='tasks'){originComments.mounted();originWorkLogs.mounted(id);originProjects.documents.fillCiting();}else originWorkLogs.closed();
 if(!edit&&id&&(kind==='tasks'||kind==='events'))showOriginMessageLink(kind,id);
 // 書式の :has(#overlay) は、描き直しのたびに全体の計算が走って遅い。開いている印を付けて使う。
 $('#overlay').hidden=false;$('#app').classList.add('has-sheet');document.body.style.overflow='hidden';syncOriginEditorViewport();if(edit&&window.innerWidth>770)$('#editForm [name="title"]')?.focus();else $('#sheet .sheet-close')?.focus();
}
// An explicit "check the source message" action. Nothing connects to messaging
// or reveals whether a link exists until the person asks and their own device
// is approved; the record itself never depends on the link.
const originMessageLinkNotice={
 locked:'メッセージに接続できないため確認できません。通信を確認してください。',
 retry:'元メッセージを確認できませんでした。接続を確認して、もう一度お試しください。',
 unavailable:'確認できる元メッセージはありません。リンクがないか、閲覧できない会話です。'
};
function originRecordLinksEnabled(){return window.WORK_BOARD_MESSAGING?.recordLinksEnabled===true;}
function showOriginMessageLink(kind,id){
 const entry=originMessagingEntry;if(!originRecordLinksEnabled()||typeof entry?.openRecordLink!=='function')return;
 const anchor=$('#sheet .detail-list');if(!anchor||$('#sheet .origin-message-link'))return;
 const ref={roomId:snapshot.roomId,type:kind==='tasks'?'task':'schedule',recordId:id};
 const button=document.createElement('button');button.type='button';button.className='origin-related-link origin-message-link';button.textContent='元メッセージを確認';
 button.addEventListener('click',async()=>{
  button.disabled=true;
  const status=await entry.openRecordLink(ref).catch(()=>'retry');
  button.disabled=false;
  if(status!=='opened'){notify(originMessageLinkNotice[status]||originMessageLinkNotice.unavailable);if(button.isConnected&&status!=='locked')button.focus({preventScroll:true});}
 });
 anchor.after(button);
}
function attachOriginDescription(form,text,format){
 originMemoEditors.get(form)?.destroy();
 const textarea=form.elements.desc;textarea.value=text||'';
 const editor=originNoteEditor?.attach(textarea,{format,onChange:()=>{updateOriginDraftState();originCategoryStyle.offer(form);},showInstruction:false,choicesBar:false,lineTools:true});
 if(editor)originMemoEditors.set(form,editor);
}
// ---- タスクの書きかけ ------------------------------------------------------
// 編集のときは変えた項目だけを残し、続けるときに今の内容へ重ねる。ほかの人の更新を古い値で戻さないため。
let originTaskDraftBase=null,originTaskDraftPending=null,originTaskDraftTimer=0;
function originTaskDraftFields(form){
 const fields={};
 for(const field of form.elements){
  if(!field.name||['checkText','checkDone','desc','intakeId','documentId'].includes(field.name))continue;
  const toggle=['checkbox','radio'].includes(field.type);
  fields[field.name]=[...(fields[field.name]||[]),...(toggle&&!field.checked?[]:[field.value])];
 }
 const editor=originMemoEditors.get(form);
 fields.desc={text:form.elements.desc.value,format:editor?.getFormat()||null};
 fields.checks=[...form.querySelectorAll('.origin-checkrow')].map(row=>({text:row.querySelector('[name="checkText"]').value,done:row.querySelector('[name="checkDone"]').checked}));
 return fields;
}
function offerOriginTaskDraft(form,seeded){
 originTaskDraftBase=originTaskDraftFields(form);originTaskDraftPending=null;
 // メッセージや受付から作るタスクは内容が決まっているため、ほかの書きかけと混ぜない。
 if(seeded){form.dataset.noDraft='true';return;}
 const draft=originDrafts.read('task',form.dataset.id);
 if(!draft)return;
 originTaskDraftPending=draft;
 const moved=form.dataset.id&&Number(draft.revision)!==Number(form.dataset.revision);
 form.insertAdjacentHTML('afterbegin',originDrafts.banner(draft,'task',moved?'そのあとタスクが更新されています。続けると、前回変えた項目だけを今の内容に重ねます':''));
}
function saveOriginTaskDraft(form){
 window.clearTimeout(originTaskDraftTimer);
 originTaskDraftTimer=window.setTimeout(()=>{
  if(!form.isConnected||busy)return;
  if(formSnapshot(form)===initialFormSnapshot){if(!originTaskDraftPending)originDrafts.clear('task',form.dataset.id);return;}
  const now=originTaskDraftFields(form);
  const fields=form.dataset.id?Object.fromEntries(Object.entries(now).filter(([name,value])=>JSON.stringify(value)!==JSON.stringify(originTaskDraftBase[name]))):now;
  originDrafts.write('task',form.dataset.id,{revision:Number(form.dataset.revision),fields});
 },400);
}
function restoreOriginTaskDraft(){
 const form=$('#editForm'),fields=originTaskDraftPending?.fields;
 form?.querySelector('.draft-banner')?.remove();originTaskDraftPending=null;
 if(!form||!fields)return;
 const controls=name=>[...form.elements].filter(field=>field.name===name);
 const put=(name,values)=>{
  for(const field of controls(name)){
   if(['checkbox','radio'].includes(field.type))field.checked=values.includes(field.value);
   else if(field.tagName==='SELECT'){if([...field.options].some(option=>option.value===values[0]))field.value=values[0];}
   else if(['date','datetime-local','time'].includes(field.type))window.WorkBoardDateSegments?.setValue(field,values[0]||'');
   else field.value=values[0]||'';
  }
 };
 // プロジェクトを先に選ぶと、マイルストーンと親タスクの候補がそろう。
 if(fields.projectId){put('projectId',fields.projectId);originProjects.syncEditor(form,form.elements.projectId);}
 for(const [name,values] of Object.entries(fields))if(!['projectId','desc','checks'].includes(name)&&Array.isArray(values))put(name,values);
 if(fields.desc)attachOriginDescription(form,fields.desc.text,fields.desc.format);
 if(fields.checks){$('#originTaskChecks').innerHTML=fields.checks.map(taskCheckRow).join('');if(fields.checks.length)form.querySelector('.origin-task-optional').open=true;}
 syncOriginRecurrenceFields(form);updateOriginDraftState();form.elements.title.focus({preventScroll:true});
}
function discardOriginTaskDraft(){
 const form=$('#editForm');if(!form)return;
 originTaskDraftPending=null;form.querySelector('.draft-banner')?.remove();
 originDrafts.clear('task',form.dataset.id);saveOriginTaskDraft(form);
 form.elements.title.focus({preventScroll:true});
}
function formSnapshot(f){
 if(!f)return '';
 const fields=[...new FormData(f).entries()].map(([k,v])=>`${k}=${v}`);
 const editor=originMemoEditors.get(f);
 if(editor)fields.push('bodyFormat='+JSON.stringify(editor.getFormat()));
 return fields.join('&');
}

function syncOriginSharedToastSpace(){
 const sheet=$('#sheet'),notice=document.getElementById('toast');
 if(!sheet)return;
 if(!panelOpen||!notice||notice.hidden||notice.parentNode!==document.body){
   sheet.style.removeProperty('--origin-shared-toast-room');return;
 }
 const rect=notice.getBoundingClientRect();
 // When the fallback notice and drawer share a column, keep the notification
 // below (not on top of) the footer. The drawer body still scrolls independently.
 const viewport=panelMode==='edit'&&window.innerWidth<=770?window.visualViewport:null;
 const height=viewport?.height||window.innerHeight;
 const bottom=(viewport?.offsetTop||0)+height;
 const overlaps=rect.width&&rect.height&&rect.right>window.innerWidth-sheet.offsetWidth;
 const reserve=overlaps?Math.min(Math.max(0,Math.floor(height-220)),Math.max(0,Math.ceil(bottom-rect.top+8))):0;
 if(reserve)sheet.style.setProperty('--origin-shared-toast-room',reserve+'px');
 else sheet.style.removeProperty('--origin-shared-toast-room');
}
// 面の位置と高さは origin-phone.js が、見えている範囲に合わせる。ここでは、入力中の見た目と、入力欄が見える位置を保つ。
function syncOriginEditorViewport(){
 const sheet=$('#sheet');if(!sheet)return;
 syncOriginSharedToastSpace();
 if(!panelOpen||!phone()){delete sheet.dataset.originKeyboard;return;}
 const focused=mount.activeElement;
 sheet.dataset.originKeyboard=String(originPhone.keyboardOpen()&&Boolean(focused&&sheet.contains(focused)&&focused.matches('input,select,textarea,[data-origin-note-editor]')));
 keepOriginEditorFieldVisible();
}
function keepOriginEditorFieldVisible(field=mount.activeElement){
 // パソコンでは、入力の誤りを知らせるときだけ動かす。
 if(!panelOpen||(!phone()&&field?.getAttribute('aria-invalid')!=='true'))return;
 const body=$('#sheet .sheet-body');
 if(!body||!field||!body.contains(field)||!field.matches('input,select,textarea,[data-origin-note-editor]'))return;
 const viewport=body.getBoundingClientRect(),bounds=field.getBoundingClientRect();
 const tools=phone()&&field.parentElement.querySelector('.origin-note-format-tools')?.offsetHeight||0; // スマホでは、書式の道具が本文の下に出る
 const top=viewport.top+12,bottom=viewport.bottom-22-tools;
 // When a field is invalid, keep its inline explanation visible as well.
 const note=field.dataset.originFieldInvalid==='true'||field.getAttribute('aria-invalid')==='true'?body.querySelector('#originFieldError'):null;
 const visibleEnd=Math.max(bounds.bottom,note?.getBoundingClientRect().bottom||bounds.bottom);
 if(visibleEnd>bottom)body.scrollTop+=visibleEnd-bottom;
 const updated=field.getBoundingClientRect();
 if(updated.top<top)body.scrollTop-=top-updated.top;
}
function clearOriginFieldError(form){
 if(!form)return;
 const field=form.querySelector('[data-origin-field-invalid="true"]');
 if(field){
   field.removeAttribute('aria-invalid');
   if(['body','desc'].includes(field.name)){
     const surface=originMemoEditors.get(form)?.surface;
     surface?.removeAttribute('aria-invalid');
     surface?.removeAttribute('aria-describedby');
   }
   const segments=window.WorkBoardDateSegments?.presentation(field);
   if(segments){segments.wrapper.classList.remove('is-invalid');segments.field.removeAttribute('aria-invalid');segments.field.removeAttribute('aria-describedby');}
   delete field.dataset.originFieldInvalid;
   delete field.dataset.originErrorCode;
   const ids=(field.getAttribute('aria-describedby')||'').split(/\s+/).filter(id=>id&&id!=='originFieldError');
   if(ids.length)field.setAttribute('aria-describedby',ids.join(' '));
   else field.removeAttribute('aria-describedby');
 }
 form.querySelector('#originFieldError')?.remove();
}

function reconcileOriginFieldError(form,changed){
 const field=form?.querySelector('[data-origin-field-invalid="true"]');
 if(!field||!changed)return;
 const code=field.dataset.originErrorCode||'field';
 if(code==='date-range'&&!['startAt','endAt'].includes(changed.name))return;
 if(code==='checklist-total'&&!['checkText','checkDone'].includes(changed.name))return;
 if(!['date-range','checklist-total'].includes(code)&&changed!==field)return;
 let resolved=false;
 if(code==='date-range'){
   const start=new Date(form.elements.namedItem('startAt')?.value||'');
   const end=new Date(form.elements.namedItem('endAt')?.value||'');
   resolved=Number.isFinite(start.getTime())&&Number.isFinite(end.getTime())&&end>start;
 }else if(code==='checklist-total'){
   const texts=[...form.querySelectorAll('.origin-checkrow [name="checkText"]')]
     .map(input=>input.value.trim()).filter(Boolean);
   resolved=texts.join('\n').length<=6000;
 }else{
   resolved=field.validity.valid&&(field.name!=='title'||Boolean(field.value.trim()));
 }
 if(!resolved)return;
 clearOriginFieldError(form);
 for(const id of ['originEditorError','originScheduleError','originTaskError']){
   const error=form.querySelector('#'+id);if(error)error.hidden=true;
 }
}
function reconcileOriginChecklistAfterRemoval(){
 const form=$('#editForm'),field=form?.querySelector('[data-origin-error-code="checklist-total"]');
 if(!field)return;
 const texts=[...form.querySelectorAll('.origin-checkrow [name="checkText"]')]
   .map(input=>input.value.trim()).filter(Boolean);
 if(texts.join('\n').length<=6000){
   clearOriginFieldError(form);
   const error=form.querySelector('#originTaskError');if(error)error.hidden=true;
 }
}
// 閉じた枠の中の欄は、囲む枠をすべて開いて見せる。
function openAround(field){for(let box=field.closest('details');box;box=box.parentElement.closest('details'))box.open=true}
function markOriginInvalidField(form,name,message){
 if(!form)return false;
 const item=form.elements.namedItem(name);
 const field=item?.matches?.('input,select,textarea')?item:item?.item?.(0);
 if(!field?.focus)return false;
 clearOriginFieldError(form);
 openAround(field);
 const note=document.createElement('p');
 note.id='originFieldError';note.className='origin-field-error';note.textContent=message;
 const row=field.closest('.origin-checkrow');
 const segments=window.WorkBoardDateSegments?.presentation(field);
 if(row)row.appendChild(note);else (segments?.wrapper||field).insertAdjacentElement('afterend',note);
 field.dataset.originFieldInvalid='true';
 field.dataset.originErrorCode=name==='checkText'&&message.includes('6,000')?'checklist-total':
   (name==='startAt'||name==='endAt')&&message.includes('終了日時')?'date-range':'field';
 field.setAttribute('aria-invalid','true');
 const existing=field.getAttribute('aria-describedby');
 field.setAttribute('aria-describedby',[existing,note.id].filter(Boolean).join(' '));
 const target=segments?.field||(['body','desc'].includes(name)?(originMemoEditors.get(form)?.surface||field):field);
 if(target!==field){target.setAttribute('aria-invalid','true');target.setAttribute('aria-describedby',note.id);}
 segments?.wrapper.classList.add('is-invalid');
 target.focus({preventScroll:true});
 requestAnimationFrame(()=>{
   if(!form.isConnected||!target.isConnected)return;
   if(mount.activeElement!==target)target.focus({preventScroll:true});
   keepOriginEditorFieldVisible(target);
 });
 return true;
}
function updateOriginDraftState(){
 const indicator=$('#originDraftState'),form=$('#editForm');if(!indicator||!form)return;
 const unsaved=formSnapshot(form)!==initialFormSnapshot;
 indicator.dataset.unsaved=String(unsaved);
 indicator.textContent=unsaved?'未保存の変更があります':'変更はありません';
 if(form.dataset.kind==='tasks'&&!form.dataset.noDraft&&form.dataset.messagingSource!=='true')saveOriginTaskDraft(form);
}
function markOriginEditorSaving(saving,command){
 const form=$('#editForm'),indicator=$('#originDraftState');
 if(!form||panelMode!=='edit')return;
 if(!saving&&form.dataset.messagingInvalidated==='true'){closePanel(true,false);return;}
 form.inert=saving;
 form.setAttribute('aria-busy',String(saving));
 if(indicator){
  if(saving){
   indicator.dataset.saving='true';
   indicator.textContent=command?.type?.endsWith('.delete')?'削除中…':'保存中…';
  }else{
   delete indicator.dataset.saving;
   updateOriginDraftState();
  }
 }
}
function originSheetFocusable(){
 // A single modal dialog must contain keyboard focus until it is closed.
 const sheet=$('#sheet');
 return Array.from(sheet?.querySelectorAll(
   'a[href],button:not([disabled]),summary:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'
 )||[]).filter(el=>{
  if(!el.getClientRects().length||el.closest('[hidden]'))return false;
  // Author grid rules can leave closed <details> descendants with rectangles.
  // Only the direct summary of the nearest closed details remains tabbable.
  const closed=el.closest('details:not([open])');
  return !closed||(el.matches('summary')&&el.parentElement===closed
    &&!closed.parentElement.closest('details:not([open])'));
 });
}
function handleOriginModalKeys(e){
 if(!panelOpen)return false;
 if(e.key==='Escape'){
   const expanded=$('#sheet .origin-related-entry-actions:not([hidden])');
   if(expanded){
     e.preventDefault();
     expanded.hidden=true;
     const trigger=expanded.closest('.origin-related-entry')?.querySelector('[data-action="related-event-menu"]');
     trigger?.setAttribute('aria-expanded','false');
     trigger?.focus({preventScroll:true});
     return true;
   }
   e.preventDefault();
   closePanel();
   return true;
 }
 if(e.key==='Tab'){
   const candidates=originSheetFocusable();
   const first=candidates[0],last=candidates[candidates.length-1];
   if(!first){e.preventDefault();$('#sheet')?.focus({preventScroll:true});return true}
   const inside=$('#sheet')?.contains(e.target);
   if(e.shiftKey&&(!inside||e.target===first)){
     e.preventDefault();last.focus({preventScroll:true});return true;
   }
   if(!e.shiftKey&&(!inside||e.target===last)){
     e.preventDefault();first.focus({preventScroll:true});return true;
   }
   return false;
 }
 if(panelMode==='detail'&&!e.altKey&&!e.ctrlKey&&!e.metaKey&&!e.isComposing
   &&(e.key==='ArrowLeft'||e.key==='ArrowRight')
   &&!e.target.closest('input,select,textarea,[contenteditable="true"]')){
   const direction=e.key==='ArrowLeft'?-1:1;
   const state=detailNeighbors(panelKind,panelId);
   if(direction<0?state.previous:state.next){
     e.preventDefault();navigateDetail(direction);return true;
   }
 }
 return false;
}
function originDetailHasDraft(){
 return Boolean(originComments.hasDraft()||originWorkLogs.hasDraft()
   ||Array.from($('#originWorkflow')?.querySelectorAll('input[name]')||[]).some(input=>input.value!==input.defaultValue));
}
function closePanel(force=false,restoreFocus=true){
 if(!panelOpen)return true;
 if(!force&&panelMode==='detail'&&originDetailHasDraft()
   &&!window.confirm('入力中のコメント・設定を破棄して閉じますか？'))return false;
 if(!force&&busy){notify('保存処理中です。完了後に閉じてください。');return false;}
 if(!force&&restoreFocus&&originTaskScheduleSource&&panelMode==='edit'&&panelKind==='events'){
   if(busy){notify('保存処理中です。完了後に閉じてください。');return false;}
   if(formSnapshot($('#editForm'))!==initialFormSnapshot
     &&!window.confirm('入力中の変更を破棄してタスク詳細に戻りますか？'))return false;
   return restoreOriginTaskFromSchedule(false);
 }
 if(!force&&panelMode==='edit'&&busy){notify('保存処理中です。完了後に閉じてください。');return false;}
 if(!force&&panelMode==='edit'&&formSnapshot($('#editForm'))!==initialFormSnapshot){
   if(!window.confirm('入力中の変更を破棄して閉じますか？'))return false;
 }
 const kind=panelKind,id=panelId;
 originWorkLogs.closed();
 // 保存できたとき、または破棄を選んだときに、書きかけも消す。まだ選んでいない前回の書きかけは残す。
 if(kind==='tasks'&&panelMode==='edit'){
  window.clearTimeout(originTaskDraftTimer);
  const form=$('#editForm');
  if(!form.dataset.noDraft&&(!originTaskDraftPending||force||formSnapshot(form)!==initialFormSnapshot))originDrafts.clear('task',id);
 }
 if(kind==='tasks'&&panelMode==='detail'&&originComments.hasDraft())originComments.forgetDraft();
 originDetailEditReturn=null;
 const returnToInbox=Boolean(restoreFocus&&originInboxReturn&&originInboxReturn.user===snapshot.currentUser);
 originTaskScheduleSource=null;
 originMemoEditors.get($('#editForm'))?.destroy();
 $('#overlay').hidden=true;$('#app').classList.remove('has-sheet');$('#sheet').innerHTML='';syncOriginEditorViewport();document.body.style.overflow='';
 panelOpen=false;panelKind='';panelId='';originHistory.later();
 if(restoreFocus){
  // A close from any related detail restores the original list/search context.
  const origin=detailTrail[0];
  if(origin)detailSequence=origin.sequence;
  restorePanelReturnPosition(origin?.kind||kind,origin?.id||id);
  detailTrail=[];
  if(returnToInbox)openOriginInbox(true);
  else void originMessagingEntry?.resume();
  originInboxReturn=null;
 }else if(force){detailTrail=[];originInboxReturn=null;}
 return true;
}
function returnOriginEditorToDetail(){
 const state=originDetailEditReturn,kind=panelKind;
 // Task-linked schedule editing already returns to its source task.
 if(originTaskScheduleSource&&kind==='events')return closePanel();
 if(!state||panelMode!=='edit'||panelKind!==state.kind||panelId!==state.id
   ||!findItem(kind,state.id))return closePanel();
 // Reuse the same unsaved-change guard as the existing cancel action.
 if(!closePanel(false,false))return false;
 panelShow(kind,state.id,false);
 if(!panelOpen||panelMode!=='detail'||panelKind!==kind||panelId!==state.id)return false;
 const workflow=$('#sheet #originWorkflow');
 if(kind==='tasks'&&workflow)workflow.open=state.workflowOpen;
 const related=$('#sheet .origin-related-more'),past=$('#sheet .origin-related-past');
 if(kind==='tasks'&&related)related.open=state.relatedExpanded;
 if(kind==='tasks'&&past)past.open=state.relatedPastExpanded;
 if(kind==='tasks'&&state.section){
   $('#sheet .origin-reader-nav')?.querySelectorAll('button').forEach(button=>
     button.dataset.value===state.section?button.setAttribute('aria-current','location'):button.removeAttribute('aria-current'));
 }
 const body=$('#sheet .sheet-body');
 if(body)body.scrollTop=state.scrollTop;
 $('#sheet .origin-sheet-primary [data-action="edit"]')?.focus({preventScroll:true});
 return true;
}
function notify(message){const t=$('#originToast');window.clearTimeout(toastTimer);
 if(originTrash.offer(String(message)))return;
 t.textContent=String(message);t.hidden=false;
 // 「元に戻す」が出ている間も、次の操作の結果が隠れないよう、重ねずに隣へ出す。
 const box=[...mount.querySelectorAll('.done-notice')].find(item=>item.getClientRects().length)?.getBoundingClientRect(),low=box&&box.top>window.innerHeight/2;
 t.style.bottom=box?low?window.innerHeight-box.top+8+'px':'auto':'';t.style.top=box&&!low?box.bottom+8+'px':'';
 toastTimer=window.setTimeout(()=>{t.hidden=true},4200)}
async function quickTodo(title){const value=String(title||'').trim();if(!value)return;
 const ok=await send({type:'todo.create',text:value},'ToDoを追加しました');
 if(ok){quickTodoDraft='';if(todoQuery){todoQuery='';render();}const next=$('#workspace [data-form="quick-todo"] [name="title"]');if(next){next.value='';next.focus({preventScroll:true})}}
}
function refreshDetailAfterStatusWrite(kind,id,action){
 if(!panelOpen||panelMode!=='detail'||panelKind!==kind||panelId!==id)return;
 const scroll=$('#sheet .sheet-body')?.scrollTop||0,writing=kind==='tasks'&&originComments.keep();
 panelShow(kind,id,false);
 if(writing)originComments.restoreDraft();
 const body=$('#sheet .sheet-body');
 if(body)body.scrollTop=scroll;
 // Updating status should not move the operator away from the same action.
 $('#sheet [data-action="'+action+'"]')?.focus({preventScroll:true});
}
async function toggleTodo(id){
 const listReturn=!panelOpen?captureOriginTodoListReturn(id):null;
 const saved=await send({type:'todo.toggle',id},'ToDoを更新しました');
 if(panelOpen){
   if(saved)refreshDetailAfterStatusWrite('todos',id,'todo-toggle');
   return Boolean(saved);
 }
 if(!listReturn)return Boolean(saved);
 if(!saved){
   // An unsuccessful write must not leave the checkbox visually toggled.
   syncSnapshot();render();
 }
 originPhone.settled(()=>restoreOriginTodoListReturn(listReturn,{sameItem:!saved}));
 return Boolean(saved);
}
// Preserve keyboard context for task row actions without changing canonical data.
function captureOriginTaskRowAction(id,control){
 // スマホの一覧から選んだ操作や、なぞる・運ぶ操作には、押したボタンが無い。その行の件名を起点にする。
 if(!control&&phone())control=originReturnCard('tasks',id);
 if(view!=='tasks'||panelOpen||!control?.closest('.origin-task-collection :is(.item-row,.gantt-row)'))return null;
 const row=control.closest('.item-row,.gantt-row');
 const order=Array.from($('#workspace .origin-task-collection')?.querySelectorAll(':is(.item-row .item-name,.gantt-name [data-action="open"])[data-kind="tasks"]')||[])
   .filter(el=>el.getClientRects().length).map(el=>el.dataset.id);
 if(!order.includes(id))return null;
 return {id,action:control.dataset.action,order,top:row.getBoundingClientRect().top,
   filter:taskUrlValue(),query:taskQuery,group:taskGrouping,layout:taskLayoutMode};
}
function restoreOriginTaskRowAction(anchor){
 if(!anchor||view!=='tasks'||panelOpen
   ||!window.WorkBoardTaskFilterCore.same(taskUrlValue(),anchor.filter)
   ||taskQuery!==anchor.query||taskGrouping!==anchor.group||taskLayoutMode!==anchor.layout)return;
 const index=anchor.order.indexOf(anchor.id);
 const ids=[anchor.id,...anchor.order.slice(index+1),...anchor.order.slice(0,index).reverse()];
 const card=ids.map(candidate=>originReturnCard('tasks',candidate)).find(Boolean);
 if(!card){
   // All matching records may be gone; keep the user's query rather than resetting it.
   // スマホで検索欄へ移すと、画面のキーボードが開いてしまうため、表示条件のボタンへ移す。
   const input=phone()?$('#workspace [data-action="task-filter"][aria-pressed="true"]'):$('#originTaskQuery');
   if(input?.getClientRects().length){
     input.focus({preventScroll:true});
     input.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
   }
   return;
 }
 const row=originReturnRow('tasks',card);
 const sameTask=card.dataset.id===anchor.id;
 const sameStatus=anchor.action==='task-inline-status'&&sameTask;
 const sameCheckbox=anchor.action==='bulk-toggle'&&sameTask;
 const control=sameStatus?row?.querySelector('[data-action="task-inline-status"]'):
   sameCheckbox?row?.querySelector('[data-action="bulk-toggle"]'):null;
 (control||card).focus({preventScroll:true});
 const desired=window.scrollY+row.getBoundingClientRect().top-anchor.top;
 const maximum=Math.max(0,document.documentElement.scrollHeight-window.innerHeight);
 window.scrollTo({top:Math.max(0,Math.min(maximum,desired)),behavior:'instant'});
 // A regrouped board card may now be in a different horizontally-scrolled column.
 const board=row.closest('.origin-task-layout-board');
 if(board){
   const bounds=board.getBoundingClientRect(),item=row.getBoundingClientRect();
   if(item.left<bounds.left||item.right>bounds.right)
     row.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
 }
}
// After a batch completion, continue with the next unselected task rather
// than focusing the toolbar button that disappears when selection is cleared.
function captureOriginTaskBulkReturn(items){
 if(view!=='tasks'||panelOpen||!items.length)return null;
 const selected=new Set(items.map(item=>item.id));
 const cards=Array.from($('#workspace .origin-task-collection')?.querySelectorAll(
   '.item-row .item-name[data-action="open"][data-kind="tasks"]')||[])
  .filter(card=>card.getClientRects().length&&!card.closest('[hidden]'));
 const selectedCards=cards.filter(card=>selected.has(card.dataset.id));
 if(!selectedCards.length)return null;
 const headerBottom=Math.max(0,$('.header')?.getBoundingClientRect().bottom||0);
 const inViewport=selectedCards.filter(card=>{
  const rect=card.closest('.item-row').getBoundingClientRect();
  return rect.bottom>headerBottom&&rect.top<window.innerHeight;
 });
 const source=(inViewport.length?inViewport:selectedCards).slice(-1)[0];
 const control=source.closest('.item-row')?.querySelector('[data-action="bulk-toggle"]');
 const anchor=captureOriginTaskRowAction(source.dataset.id,control);
 if(!anchor)return null;
 const index=cards.indexOf(source);
 const mounted=cards.slice(index+1).concat(cards.slice(0,index).reverse())
  .map(card=>card.dataset.id).find(id=>!selected.has(id));
 // A whole loaded page may be selected while more tasks remain unmounted.
 const allIds=taskVisible().map(task=>task.id);
 const virtualIndex=allIds.indexOf(source.dataset.id);
 const virtual=virtualIndex<0?'':allIds.slice(virtualIndex+1)
  .concat(allIds.slice(0,virtualIndex).reverse()).find(id=>!selected.has(id));
 anchor.id=mounted||virtual||source.dataset.id;
 anchor.action='bulk-done';
 if(anchor.top<headerBottom+18||anchor.top>window.innerHeight-56){
  anchor.top=Math.max(headerBottom+56,Math.min(210,window.innerHeight*.24));
 }
 return anchor;
}
// The same canonical status writer backs both the existing select and one-tap start.
async function setOriginTaskStatus(id,status,control=null,label='状態を変更しました'){
 const task=findItem('tasks',id);
 if(!task||!originStatusChoices(task).includes(status)){
   if(task&&snapshot.statuses.includes(status))notify(`このタスクのプロジェクトでは、「${status}」を使いません。`);
   if(control?.tagName==='SELECT')render();
   return false;
 }
 if(task.status===status)return true;
 const previous=task.status;
 const returnAnchor=captureOriginTaskRowAction(id,control);
 if(control)control.disabled=true;
 try{
   const ok=await send({type:'task.status',id,status},label);
   if(!ok&&control?.isConnected){
     if(control.tagName==='SELECT')control.value=previous;
     control.disabled=false;
   }
   restoreOriginTaskRowAction(returnAnchor);
   return Boolean(ok);
 }catch(error){
   if(control?.isConnected){
     if(control.tagName==='SELECT')control.value=previous;
     control.disabled=false;
   }
   restoreOriginTaskRowAction(returnAnchor);
   notify('状態を変更できませんでした。最新の内容を確認してください。');
   return false;
 }
}
function updateOriginInlineStatus(select){
 return setOriginTaskStatus(select.dataset.id,select.value,select);
}
// 続けて片付けられるよう、完了は1回押すだけにする。理由とメモは、完了したあとの詳細で付ける。
async function toggleTaskDone(id,control=null){
 const t=findItem('tasks',id);if(!t)return;
 const returnAnchor=captureOriginTaskRowAction(id,control);
 const type=t.completed?'task.reopen':'task.complete';
 const saved=await send({type,id},type==='task.complete'?'タスクを完了しました':'タスクを再開しました');
 if(saved&&type==='task.reopen')originBulkEdit.hide();
 if(saved)refreshDetailAfterStatusWrite('tasks',id,'task-done');
 originPhone.settled(()=>restoreOriginTaskRowAction(returnAnchor));
 return Boolean(saved);
}
function closeSearch(clear=false){
 const sr=$('#searchResults'),input=$('#originSearchInput');
 sr.hidden=true;
 if(clear){if(input)input.value='';searchQuery='';searchKind='all';searchCompletion='open'}
}
function handleRoute(route){
 if(!viewDefs.some(x=>x[0]===route)&&!SIDE_VIEWS.includes(route))return;
 if(view==='notes'&&originStickyMemoModeV659==='personal'&&route!==view
   &&originStickyControllerV659?.hasPending()
   &&!confirm('個人付箋に未保存の変更があります。移動すると保存されない可能性があります。このまま移動しますか？'))return;
 originInboxReturn=null;
 closeOriginInbox(false);
 closeOriginSettings();
 if(panelOpen&&!closePanel(false,false))return;
 originMessagingEntry?.close(false);
 panelReturnAnchor=null;detailTrail=[];scheduleGlobalReturn=null;
 if(route===view){viewScrollPositions[view]=0;window.scrollTo({top:0,behavior:'instant'});return}
 viewScrollPositions[view]=window.scrollY;
 if(route!=='calendar')originScheduleMoveNotice=null;
 const order=name=>{const index=viewDefs.findIndex(([id])=>id===name);return index<0?viewDefs.length:index},direction=Math.sign(order(route)-order(view));
 detailSequence=null;panelReturnSearch=null;view=route;selectedBulk.clear();closeSearch(true);
 closeCreateMenu();
 render();originPhone.entered(direction);
 const saved=Number(viewScrollPositions[route]||0);
 window.scrollTo({top:Math.max(0,saved),behavior:'instant'});
}
function originEventEnd(event){
 const end=Date.parse(event.endAt),start=Date.parse(event.startAt);
 return Number.isFinite(end)?end:Number.isFinite(start)?start:Date.parse(event.date+'T23:59:59')||0;
}
// Memos have no finished state, so they stay with unfinished work. Ended events count as finished.
function originIsFinished(kind,item,now=Date.now()){
 return kind==='tasks'?Boolean(item.completed):kind==='todos'?Boolean(item.done):kind==='events'?originEventEnd(item)<now:false;
}
function originCompletionMatches(finished,scope){return scope==='all'||finished===(scope==='done')}
function originCompletionCounts(finishedFlags){
 const done=finishedFlags.filter(Boolean).length;
 return {open:finishedFlags.length-done,done,all:finishedFlags.length};
}
function originCompletionFilter(action,current,counts,labels={}){
 const names={open:'未完了',done:'完了のみ',all:'全表示',...labels};
 return `<div class="origin-completion-filter" role="group" aria-label="完了区分で絞り込む">${COMPLETION_CHOICES.map(id=>`<button type="button" data-action="${action}" data-value="${id}" aria-pressed="${current===id}">${names[id]} <small>${counts[id]}</small></button>`).join('')}</div>`;
}
// Point to hidden matches instead of claiming that nothing exists.
// 部署に分けている企業では、開いている場所だけを探している。見つからないときに、その範囲を伝える。
// 部署に分けている企業では、「全社」を開いていても会社全体の数字ではない。取り違えないよう、数えた範囲を書く。
function originReportScope(){const name=originDepartments.place();return name&&!originWorkload.isOverview()?`<p class="work-note">「${esc(name)}」に入っている分だけの数字です。${originCompanyOverview.available()?'会社全体は「部署ごとの状況」で見られます。':'ほかの部署の分は含みません。'}</p>`:''}
function originSearchScope(){const name=originDepartments.place();return name?`<br>探したのは「${esc(name)}」だけです。ほかの部署は、${phone()?'右下の「メニュー」':'左のメニュー'}で切り替えてから探してください。`:''}
function originCompletionHint(action,current,counts,labels={}){
 const other=current==='open'?counts.done:current==='done'?counts.open:0;
 if(counts[current]||!other)return '';
 const name=current==='open'?labels.done||'完了したもの':labels.open||'未完了のもの';
 return `<p class="origin-completion-hint">${name}には${other}件の一致があります。<button type="button" class="text-button" data-action="${action}" data-value="all">全表示にする</button></p>`;
}
// 見つかった言葉の前後を1行で返す。長い本文は、言葉が見える位置から切り出す。
function originSearchSnippet(value,tokens){
 const text=String(value||'').replace(/\s+/g,' ').trim(),at=window.WorkBoardSearchText.ranges(text,tokens)[0]?.[0];
 if(at===undefined)return '';
 const from=at>24?at-16:0;
 return (from?'…':'')+text.slice(from,from+110)+(text.length>from+110?'…':'');
}
function originSearchMark(value,term){
 const text=String(value);let at=0,markup='';
 for(const [from,to] of window.WorkBoardSearchText.ranges(text,window.WorkBoardSearchText.words(term))){markup+=esc(text.slice(at,from))+'<mark>'+esc(text.slice(from,to))+'</mark>';at=to}
 return markup+esc(text.slice(at));
}
// 検索結果の押す場所に付ける、開く先。コメントは、そのタスクのコメントの位置まで移る。
function originSearchTarget(item){
 return ' data-kind="'+(item.kind==='comments'?'tasks':item.kind)+'" data-id="'+esc(item.kind==='comments'?item.taskId:item.id)+'"'
  +(item.kind==='comments'?' data-comment="'+esc(item.id)+'"':'');
}
// 検索結果と「最近開いたもの」で、題名の下に出す1行。
function originSearchDetails(kind,item){
 if(kind==='tasks')return [item.number?'#'+item.number:'',item.status,item.due?humanDue(item.due):''].filter(Boolean).join(' · ');
 if(kind==='todos')return item.done?'完了':'未完了';
 if(kind==='events')return [item.date,originCalendar.dayTime(item,item.date),originIsFinished(kind,item)?'終了':''].filter(Boolean).join(' ');
 return kind==='memos'?item.category||'':'';
}
function originSearchMatches(query){
 const fold=window.WorkBoardSearchText.fold,term=fold(query).trim(),tokens=window.WorkBoardSearchText.words(term),matches=window.WorkBoardSearchText.matcher(tokens);
 // 「#12」は番号だけで探す。「12」は、番号の一致を先頭に置いて、ほかの一致も出す。
 const numbered=/^(#?)(\d{1,9})$/.exec(term),number=Number(numbered?.[2]||0),numberOnly=Boolean(numbered?.[1]);
 const types=[['tasks','タスク'],['todos','ToDo'],['events','予定'],['memos','メモ'],['comments','コメント'],['links','資料'],['places','画面']];
 const found=[],counts=Object.fromEntries(types.map(([kind])=>[kind,0]));
 for(const [order,[kind,label]] of term?types.entries():[]){
   for(const item of numberOnly&&kind!=='tasks'?[]:data[kind]||[]){
     const title=String(item.title||''),lower=fold(title);
     const fields=[title,item.desc,item.body,item.memo,item.category,item.assignee,
       item.status,item.location,item.date,item.due,item.fieldWords,...(item.tags||[])];
     const byNumber=kind==='tasks'&&number>0&&item.number===number;
     if(!byNumber&&(numberOnly||!matches(fields)))continue;
     const score=byNumber?-1:lower.startsWith(term)?0:lower.includes(term)?1
       :tokens.every(token=>lower.includes(token))?2:3;
     const finished=originIsFinished(kind,item),details=originSearchDetails(kind,item);
     const snippet=score>2?originSearchSnippet(item.desc||item.body||item.memo,tokens)||originSearchSnippet((item.tags||[]).map(tag=>'#'+tag).join(' '),tokens):'';
     found.push({kind,id:item.id,label,title,details,snippet,score,order,finished});
   }
 }
 if(term&&!numberOnly){
   const tasks=new Map(data.tasks.map(task=>[task.id,task]));
   for(const comment of bridge.searchComments(tokens)){
     const task=tasks.get(comment.taskId);
     if(task)found.push({kind:'comments',id:comment.id,taskId:task.id,label:'コメント',title:task.title,details:[comment.author,comment.createdAt?dateLabel(key(new Date(comment.createdAt))):''].filter(Boolean).join(' · '),
       snippet:originSearchSnippet(window.WorkBoardRichText.plain(comment.text),tokens),score:4,order:4,finished:Boolean(task.completed)});
   }
   for(const project of snapshot.projects||[])for(const [index,link] of (project.links||[]).entries()){
     const title=String(link.title||link.url),lower=fold(title);
     if(!matches(title,link.url))continue;
     found.push({kind:'links',action:'search-link',id:project.id+'/'+index,label:'資料',title,details:project.name,snippet:'',score:lower.startsWith(term)?0:lower.includes(term)?1:3,order:5,finished:Boolean(project.archived)});
   }
   for(const tool of originToolPlaces())if(matches([tool.title,tool.words]))
     found.push({kind:'places',action:'search-tool',id:tool.id,label:'画面',title:tool.title,details:tool.hint,snippet:'',score:fold(tool.title).startsWith(term)?0:1,order:6,finished:false});
   for(const paper of originProjects.documents.titles()){
     const lower=fold(paper.title),project=(snapshot.projects||[]).find(item=>item.id===paper.project);
     if(project&&tokens.every(token=>lower.includes(token)))found.push({kind:'links',action:'document-show',id:paper.id,label:'文書',title:paper.title,details:project.name,snippet:'',score:lower.startsWith(term)?0:1,order:5,finished:Boolean(project.archived)});
   }
 }
 const completion=originCompletionCounts(found.filter(item=>searchKind==='all'||item.kind===searchKind).map(item=>item.finished));
 const shown=found.filter(item=>originCompletionMatches(item.finished,searchCompletion));
 for(const item of shown)counts[item.kind]++;
 shown.sort((a,b)=>a.score-b.score||a.order-b.order
   ||a.title.localeCompare(b.title,'ja')||String(a.id).localeCompare(String(b.id)));
 // 画面は件数が少ないため、種類の絞り込みには出さず「すべて」の中に並べる。
 return {types:types.filter(([kind])=>kind!=='places'),counts,matches:shown,completion};
}
function originFullSearchResults(){
 const collected=originSearchMatches(originFullSearchQuery);
 const filtered=searchKind==='all'?collected.matches:collected.matches.filter(item=>item.kind===searchKind);
 if(originFullSearchSort==='title')filtered.sort((a,b)=>a.title.localeCompare(b.title,'ja')||a.order-b.order||String(a.id).localeCompare(String(b.id)));
 return {...collected,filtered};
}
function renderOriginFullSearch(){
 const {types,counts,matches,filtered,completion}=originFullSearchResults();
 const total=matches.length,visible=filtered.slice(0,originFullSearchLimit);
 const facets=[['all','すべて'],...types].map(([id,label])=>
  `<button type="button" data-action="full-search-kind" data-value="${id}" aria-pressed="${searchKind===id}">${esc(label)} <small>${id==='all'?total:counts[id]}</small></button>`).join('');
 const rows=visible.map(item=>`<button type="button" class="origin-full-search-hit" data-action="${item.action||'open'}"${originSearchTarget(item)}>
  <span class="origin-full-search-kind">${esc(item.label)}</span>
  <span class="origin-full-search-hit-body"><strong>${originSearchMark(item.title,originFullSearchQuery.trim())}</strong><small>${esc(item.details||'詳細を開いて確認')}</small>${item.snippet?`<span class="origin-search-snippet">${originSearchMark(item.snippet,originFullSearchQuery.trim())}</span>`:''}</span>
  <span class="origin-full-search-chevron">${icon('right',16)}</span>
 </button>`).join('');
 const more=filtered.length>visible.length
  ?`<div class="origin-full-search-more"><span>${visible.length} / ${filtered.length}件表示</span>
   <button type="button" data-action="full-search-more">さらに${Math.min(30,filtered.length-visible.length)}件</button>
   <button type="button" data-action="full-search-show-all">残りすべて表示</button></div>`:'';
 return `${head('詳細検索','タスク・予定・ToDo・メモと、コメント、プロジェクトの資料をまとめて探せます。')}
 <div class="origin-full-search">
  <button type="button" class="origin-full-search-back" data-action="full-search-back">${icon('left',16)} 元の画面に戻る</button>
  <section class="surface origin-full-search-shell" aria-label="横断検索の全結果">
   <div class="origin-full-search-controls">
    <label class="origin-full-search-field" for="originFullSearchInput">${icon('search',18)}
     <input type="search" id="originFullSearchInput" value="${esc(originFullSearchQuery)}"
       placeholder="件名・担当・説明などで検索" aria-label="すべての記録を検索" autocomplete="off"/>
    </label>
    <label class="origin-full-search-order">並び順
     <select id="originFullSearchSort" aria-label="検索結果の並び順">
      <option value="relevance" ${originFullSearchSort==='relevance'?'selected':''}>関連度順</option>
      <option value="title" ${originFullSearchSort==='title'?'selected':''}>件名順</option>
     </select></label>
   </div>
   ${originCompletionFilter('full-search-completion',searchCompletion,completion)}
   <div class="origin-full-search-facets" role="group" aria-label="検索対象の種類">${facets}</div>
   <p class="origin-full-search-summary" role="status">${originFullSearchQuery.trim()?filtered.length+'件の結果（全種類 '+total+'件）':'検索キーワードを入力してください'}${filtered.length>visible.length?' · 上位'+visible.length+'件を表示':''}</p>
   <div class="origin-full-search-list">${rows||(originFullSearchQuery.trim()?originCompletionHint('full-search-completion',searchCompletion,completion)||`<p class="origin-full-search-empty">一致する項目はありません。検索語や種類を変更してください。${originSearchScope()}</p>`:`<p class="origin-full-search-empty">検索語を入力すると、${originDepartments.place()?`「${esc(originDepartments.place())}」の`:''}全データから探せます。</p>`)}${more}</div>
  </section>
 </div>`;
}
function openOriginFullSearch(){
 const input=$('#originSearchInput'),query=String(input?.value||'').trim();
 if(!query)return;
 if(view!=='search'){originFullSearchReturn=view;viewScrollPositions[view]=window.scrollY;}
 originFullSearchQuery=query;originFullSearchLimit=30;originFullSearchSort='relevance';
 view='search';closeSearch();render();
 window.scrollTo({top:0,behavior:'instant'});
 $('#originFullSearchInput')?.focus({preventScroll:true});
}
function backOriginFullSearch(){
 if(view!=='search')return;
 view=originFullSearchReturn;
 render();window.scrollTo({top:Number(viewScrollPositions[view]||0),behavior:'instant'});
 const input=$('#originSearchInput');
 if(input){input.value=originFullSearchQuery;renderSearch(input.value);input.focus({preventScroll:true});}
}
function updateOriginFullSearchQuery(input){
 const start=input.selectionStart,end=input.selectionEnd;
 originFullSearchQuery=input.value;originFullSearchLimit=30;render();
 const next=$('#originFullSearchInput');
 if(next){next.focus({preventScroll:true});if(start!==null)next.setSelectionRange(start,end);}
}
function renderSearch(q){
 const sr=$('#searchResults'),input=$('#originSearchInput');
 const oldQuery=searchQuery;
 const oldKind=sr.querySelector('.origin-search-filters [aria-pressed="true"]')?.dataset.value;
 const oldRailScroll=sr.querySelector('.origin-search-filters')?.scrollLeft||0;
 const oldResultScroll=sr.scrollTop;
 const term=String(q||'').trim();searchQuery=term;
 if(!term){
  // 空のままなら、最近開いたものを出す。
  const recent=mount.activeElement===input?originRecent.markup():'';
  if(recent){sr.innerHTML=recent;sr.hidden=false;sr.scrollTop=0}else closeSearch();
  return;
 }
 const {types,counts,matches,completion}=originSearchMatches(term);
 const total=matches.length;
 const filtered=searchKind==='all'?matches:matches.filter(item=>item.kind===searchKind);
 const visible=filtered.slice(0,10);
 const buttons=[['all','すべて'],...types].map(([kind,label])=>
   '<button type="button" data-action="search-kind" data-value="'+kind
   +'" aria-pressed="'+(searchKind===kind)+'">'+label
   +'<span class="origin-search-count">'+(kind==='all'?total:counts[kind])+'</span></button>'
 ).join('');
 const results=visible.map(item=>'<button type="button" class="search-hit"'
   +' data-action="'+(item.action||'search-open')+'"'+originSearchTarget(item)+'>'
   +'<strong>'+originSearchMark(item.title,term)+'</strong><span>'+esc(item.label)
   +(item.details?' · '+esc(item.details):'')+'</span>'
   +(item.snippet?'<span class="origin-search-snippet">'+originSearchMark(item.snippet,term)+'</span>':'')+'</button>').join('');
 sr.innerHTML='<div class="origin-search-filters" role="group" aria-label="検索結果の種類">'
   +buttons+'</div>'+originCompletionFilter('search-completion',searchCompletion,completion)
   +'<div class="origin-search-summary" role="status">'
   +filtered.length+'件の結果'+(filtered.length>visible.length?'（上位'+visible.length+'件を表示）':'')
   +'</div><button type="button" class="origin-search-all" data-action="search-all">すべての結果を確認（'
   +filtered.length+'件） →</button><div class="origin-search-list">'
   +(results||originCompletionHint('search-completion',searchCompletion,completion)||`<p class="origin-search-empty">一致する項目がありません。別の種類やキーワードをお試しください。${originSearchScope()}</p>`)
   +'</div>';
 sr.hidden=false;
 const filterRail=sr.querySelector('.origin-search-filters');
 if(filterRail)filterRail.scrollLeft=oldRailScroll;
 // Data-refresh preserves the current result, a new query/type starts at the top.
 sr.scrollTop=oldQuery===term&&oldKind===searchKind?oldResultScroll:0;
}
// Focus the first visible record; do not change filter state or canonical data.
function focusOriginFirstResult(kind){
 // A user may collapse history while searching; reveal matching history only
 // when the pending list has no result, so the jump button is never a dead end.
 if(kind==='todos'&&view==='todos'&&todoSearchHistory&&!todoCompletedOpen
   &&!originVisiblePendingTodos().length&&originVisibleCompletedTodos().length){
   todoCompletedOpen=true;render();
 }
 const selectors={
  tasks:'.origin-task-collection [data-action="open"][data-kind="tasks"]',
  todos:'.origin-todo-list [data-action="open"][data-kind="todos"]'
    +(todoSearchHistory?',#originCompletedTodos [data-action="open"][data-kind="todos"]':''),
  events:view==='calendar'&&scheduleSearchScope==='all'
    ?'.origin-schedule-global-results .origin-schedule-global-item [data-action="open"][data-kind="events"]'
    :'[data-action="open"][data-kind="events"]',
  memos:'.memo-grid .memo-card[data-action="open"]'
 };
 const selector=selectors[kind];
 if(!selector)return;
 const first=Array.from($('#workspace').querySelectorAll(selector))
  .find(el=>el.getClientRects().length>0&&!el.closest('[hidden]'));
 if(!first){notify('該当する項目はありません。検索条件を確認してください。');return;}
 first.focus({preventScroll:true});
 first.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
}
function focusSearchResult(button){
 button.focus({preventScroll:true});
 const panel=$('#searchResults');
 const bounds=button.getBoundingClientRect(),frame=panel.getBoundingClientRect();
 // Keep the keyboard-selected result visible inside the popup, without
 // unexpectedly scrolling the entire task page under the sticky header.
 if(bounds.bottom>frame.bottom-8)panel.scrollTop+=bounds.bottom-frame.bottom+8;
 else if(bounds.top<frame.top+8)panel.scrollTop-=frame.top-bounds.top+8;
}
function closeOriginSettings(returnFocus=false){
 const panel=$('#originSettingsPanel'),toggle=$('#originSettingsToggle');
 if(!panel||panel.hidden)return;
 panel.hidden=true;toggle.setAttribute('aria-expanded','false');
 if(returnFocus)(phone()?$('#sideToggle'):toggle).focus({preventScroll:true});
}
// 画面内のお知らせは許可に関係なく表示される。ここではWindows側の通知だけを案内する。
function syncOriginNotificationSetting(){
 const permission=window.WorkBoardReminderCenter?.permission()||'unsupported',button=$('#originNotificationButton');
 const [text,label]={
  granted:['Windowsの通知はオンです。ボードを開いている間、確認するまで画面にも残ります。','通知を試す'],
  default:['お知らせはボードの画面に出ます。許可すると、別の作業中もWindowsの通知で気づけます。','Windowsの通知を許可'],
  denied:['Windowsの通知はブラウザで止められています。アドレス欄の左のマークを押し、「通知」を許可にしてください。ボードの画面には表示されます。',''],
  unsupported:['このブラウザはWindowsの通知に対応していません。お知らせはボードの画面に表示されます。','']
 }[permission];
 // スマホではWindowsという名前を出さない。
 const named=value=>phone()?value.replace('Windows','この端末'):value;
 $('#originNotificationStatus').textContent=named(text);
 button.textContent=named(label);button.hidden=!label;
}
async function runOriginNotificationAction(){
 const center=window.WorkBoardReminderCenter;if(!center)return;
 if(center.permission()==='granted'){
  if(!center.test())notify('通知を表示できませんでした。ブラウザの通知設定をご確認ください。');
  return;
 }
 await center.requestPermission();
 syncOriginNotificationSetting();
}
function toggleOriginSettings(){
 const panel=$('#originSettingsPanel'),toggle=$('#originSettingsToggle');
 if(!panel.hidden){closeOriginSettings(true);return;}
 closeCreateMenu();closeSearch();syncOriginNotificationSetting();originAppInstall.sync();
 panel.hidden=false;toggle.setAttribute('aria-expanded','true');
}
function closeCreateMenu(returnFocus=false){
 const menu=$('#createMenu'),trigger=$('#createBtn');
 if(menu.hidden)return;
 menu.hidden=true;trigger.setAttribute('aria-expanded','false');
 if(returnFocus)trigger.focus({preventScroll:true});
}
function openCreateMenu(keyboard=false){
 const menu=$('#createMenu'),trigger=$('#createBtn');
 if(!menu.hidden){closeCreateMenu();return;}
 closeOriginSettings();closeSearch();
 const kinds=[['tasks','タスク','tasks'],['todos','ToDo','todo'],['events','予定','calendar'],['memos','業務メモ','notes']];
 // スマホでは下ほど押しやすいので、いまの画面で使う種類を一番下に置く。
 const nearest={todos:'todos',calendar:'events',notes:'memos'}[view]||'tasks';
 if(phone())kinds.sort((a,b)=>(a[0]===nearest)-(b[0]===nearest));
 const grid=snapshot.canEdit?`<button class="pop-row" type="button" data-action="tasks-grid">${icon('tasks',19)} タスクをまとめて登録</button>`:'';
 menu.innerHTML=(phone()?grid:'')+kinds.map(([k,n,ic])=>`<button class="pop-row" type="button" data-action="new" data-kind="${k}">${icon(ic,19)} ${n}を作成</button>`).join('')+(phone()?'':grid);
 menu.hidden=false;trigger.setAttribute('aria-expanded','true');
 if(keyboard)menu.querySelector('button')?.focus({preventScroll:true});
}
async function saveForm(f){
 if(busy)return false;
 const invalidDate=window.WorkBoardDateSegments?.findInvalid(f);
 if(invalidDate){markOriginInvalidField(f,invalidDate.name,invalidDate.type==='date'?'年・月・日を正しく入力してください。':'年・月・日と時刻を正しく入力してください。');return false}
 hideOriginSaveRecovery();
 const kind=f.dataset.kind,id=f.dataset.id;
 // 件名から読み取った値が欄に入ってから、入力内容を集める。
 const quickTitle=kind==='tasks'?originQuickEntry.finish(f):'',fd=new FormData(f);
 const title=kind==='tasks'?quickTitle:String(fd.get('title')||'').trim();
 if(!title){
  const message='件名・タイトルを入力してください。';
  const error=f.querySelector('#originEditorError');
  if(error){error.hidden=false;error.textContent=message}
  markOriginInvalidField(f,'title',message);
  return false;
 }
 if(kind==='templates')return send({type:'template.save',id,revision:Number(f.dataset.revision),ownerRoom:f.dataset.ownerRoom,ownerUser:f.dataset.ownerUser,values:Object.fromEntries(fd)},'テンプレートを保存しました',{close:true});
 if(kind==='knowledge')return send({type:'knowledge.save',id,revision:Number(f.dataset.revision),ownerRoom:f.dataset.ownerRoom,ownerUser:f.dataset.ownerUser,taskId:f.dataset.taskId,taskRevision:Number(f.dataset.taskRevision),values:Object.fromEntries(fd)},'ナレッジを保存しました',{close:true});
 if(kind==='events'){
   const invalid=(message,field,reason='validation')=>{
     const region=f.querySelector('#originScheduleError');
     if(region){region.textContent=message;region.hidden=false}
     markOriginInvalidField(f,field,message);
     if(reason==='conflict')showOriginSaveRecovery('conflict');
     return false;
   };
   const startAt=String(fd.get('startAt')||''),endAt=String(fd.get('endAt')||'');
   const start=new Date(startAt),end=new Date(endAt);
   if(!Number.isFinite(start.getTime())||!Number.isFinite(end.getTime()))
     return invalid('開始日時と終了日時を入力してください。','startAt');
   if(end<=start)return invalid('終了日時は開始日時より後にしてください。','endAt');
   if(f.dataset.ownerRoom!==snapshot.roomId||f.dataset.ownerUser!==snapshot.currentUser)
     return invalid('共有ルームまたは利用者が変わりました。開き直してください。','title','conflict');
   const revision=Number(f.dataset.revision);
   const record=id?snapshot.schedules.find(x=>x.id===id):null;
   if(!Number.isSafeInteger(revision)||revision<0||(id&&(!record||Number(record.revision)!==revision)))
     return invalid('ほかの端末で変更されました。編集中の入力を保っています。','title','conflict');
   const values={title,startAt,endAt,
     assignee:String(fd.get('assignee')||snapshot.currentUser),
     category:String(fd.get('category')||snapshot.categories[0]||'その他'),
     relatedTaskId:String(fd.get('relatedTaskId')||''),
     location:String(fd.get('location')||''),memo:String(fd.get('memo')||'')};
   if(!id&&fd.has('batchEnabled')){
     const command=originBatchCommand(f);
     if(f.dataset.batchReviewed!==JSON.stringify(command)){
       f.querySelector('#originBatchReview')?.scrollIntoView({block:'center'});
       return invalid('作成日を確認してから登録してください。','title');
     }
     return send({...command,type:'schedule.batch'},'複数日の予定を登録しました',{close:true,returnToTask:Boolean(originTaskScheduleSource)});
   }
   return send({type:id?'schedule.update':'schedule.create',id,revision,
     ownerRoom:f.dataset.ownerRoom,ownerUser:f.dataset.ownerUser,values,clashShown:originCalendar.clashShown(f)},
     id?'予定を更新しました':'予定を登録しました',{close:true,returnToTask:Boolean(originTaskScheduleSource)});
 }
 const existing=id ? (kind==='tasks'?snapshot.tasks.find(t=>t.id===id):
  kind==='memos'?memoItems.find(t=>t.id===id):snapshot.todos.find(t=>t.id===id)) :null;
 if(kind==='tasks'){
  const rev=Number(f.dataset.revision),error=f.querySelector('#originTaskError');
  if(fd.get('startDate')&&fd.get('due')&&String(fd.get('startDate'))>String(fd.get('due'))){
    markOriginInvalidField(f,'startDate','開始日は期限日以前の日付を指定してください。');return false;
  }
  if(f.dataset.ownerRoom!==snapshot.roomId||f.dataset.ownerUser!==snapshot.currentUser||(!Number.isSafeInteger(rev)||rev<0)||(id&&Number(existing?.revision)!==rev)){
    if(error){error.hidden=false;error.textContent='ほかの端末で変更された可能性があります。入力内容を保持しています。'}
    showOriginSaveRecovery('conflict');return false;
  }
  const rows=[...f.querySelectorAll('.origin-checkrow')].map(x=>({text:x.querySelector('[name="checkText"]').value.trim(),done:x.querySelector('[name="checkDone"]').checked})).filter(x=>x.text);
  if(rows.map(x=>x.text).join('\n').length>6000){
    const message='チェック項目は合計6,000文字以内にしてください。';
    if(error){error.hidden=false;error.textContent=message}
    markOriginInvalidField(f,'checkText',message);
    return false;
   }
  const extra=originProjects.editorProblem(fd,findItem('tasks',id));
  if(extra){markOriginInvalidField(f,extra.name,extra.message);return false;}
  const command={type:'task.'+(id?'update':'create'),id,revision:rev,ownerRoom:snapshot.roomId,ownerUser:snapshot.currentUser,title,
   assignee:String(fd.get('assignee'))==='自分'?snapshot.currentUser:String(fd.get('assignee')),
   status:String(fd.get('status')),priority:String(fd.get('priority')),category:String(fd.get('category')),
   dueDate:String(fd.get('due')||''),dueTime:fd.get('due')?String(fd.get('dueTime')||''):'',description:String(fd.get('desc')||''),descriptionFormat:originMemoEditors.get(f)?.getFormat()||null,notify:originPeople.read(f),
   requester:String(fd.get('requester')||''),tags:String(fd.get('tags')||''),checklist:rows.map(x=>x.text).join('\n'),
   checklistDone:rows.map(x=>x.done),pinned:fd.has('pinned'),startDate:String(fd.get('startDate')||''),startRevision:Number(f.dataset.startRevision),...originRecurrenceValues(f),...originProjects.editorValues(fd),...(fd.get('intakeId')?{intakeId:String(fd.get('intakeId'))}:{}),...(fd.get('documentId')?{documentId:String(fd.get('documentId'))}:{})};
  const saved=await send(command,id?'タスクを更新しました':'タスクを登録しました',{close:true});
  if(saved)originPeople.remember(command.notify);
  return saved;
 }
 if(kind==='todos'){
  const completed=String(fd.get('done'))==='true';
  if(id){
    // Never overwrite a newer ToDo when its revision changed after editing began.
    const revision=Number(f.dataset.revision);
    if(f.dataset.ownerRoom!==snapshot.roomId||f.dataset.ownerUser!==snapshot.currentUser
      ||!Number.isSafeInteger(revision)||revision<0
      ||!existing||Number(existing.revision)!==revision){
      showEditorSaveError('ToDoが他端末で変更されました。編集中の入力は残しています。','conflict');
      return false;
    }
    // Commit details and completion in one canonical CAS transaction.
    return send({type:'todo.update',id,text:title,memo:String(fd.get('memo')||''),
      completed,dueDate:String(fd.get('dueDate')||''),revision,ownerRoom:f.dataset.ownerRoom,ownerUser:f.dataset.ownerUser},
      'ToDoを更新しました',{close:true});
  }
  return send({type:'todo.create',text:title,memo:String(fd.get('memo')||''),completed,dueDate:String(fd.get('dueDate')||'')},
    'ToDoを追加しました',{close:true});
 }
 if(kind==='memos'){
  const revision=Number(f.dataset.revision);
  if(f.dataset.ownerRoom!==snapshot.roomId||f.dataset.ownerUser!==snapshot.currentUser
    ||!Number.isSafeInteger(revision)||revision<0
    ||(id&&(!existing||Number(existing.revision)!==revision))){
    showEditorSaveError('他端末でメモが変更されました。入力内容を保持しています。','conflict');
    return false;
  }
  const editor=originMemoEditors.get(f);
  return send({type:'memo.'+(id?'update':'create'),id,revision,
    ownerRoom:snapshot.roomId,ownerUser:snapshot.currentUser,
    title,category:String(fd.get('category')||memoBridge?.categories?.[0]||'その他'),
    body:String(fd.get('body')||''),...(editor?{bodyFormat:editor.getFormat()}:{}),tags:String(fd.get('tags')||''),
    pinned:fd.has('pinned'),paperColor:memoColor(fd.get('paperColor'))},id?'メモを更新しました':'メモを登録しました',{close:true});
 }
}
async function deleteItem(kind,id){
 if(kind==='knowledge'){
   const form=$('#editForm');
   return send({type:'knowledge.delete',id,revision:Number(form.dataset.revision),ownerRoom:form.dataset.ownerRoom,ownerUser:form.dataset.ownerUser},'ナレッジを削除しました',{close:true});
 }
 if(kind==='templates'){
   if(!window.confirm('このテンプレートを削除しますか？'))return;
   const form=$('#editForm');
   return send({type:'template.delete',id,revision:Number(form.dataset.revision),ownerRoom:form.dataset.ownerRoom,ownerUser:form.dataset.ownerUser},'テンプレートを削除しました',{close:true});
 }
 const record=findItem(kind,id);
 if((kind==='events'&&record?.recurrenceSeriesId)||(kind==='tasks'&&(record?.hasSeries||record?.recurrence&&record.recurrence!=='none'))){
   const form=$('#editForm');if(!form||busy)return;
   busy=true;
   try{
     const result=await bridge.dispatch({type:'series.preview-delete',kind,id,revision:Number(form.dataset.revision),ownerRoom:form.dataset.ownerRoom,ownerUser:form.dataset.ownerUser});
     if(!result?.ok)return notify('系列が更新されています。詳細を開き直して確認してください。');
     form.querySelector('.origin-series-delete')?.remove();
     form.dataset.deleteToken=result.token;
     form.insertAdjacentHTML('beforeend',`<section class="origin-series-delete origin-batch-review" aria-label="系列の削除範囲を確認"><h3>削除する範囲を確認</h3><p>未保存の入力は保存されません。${esc(window.WorkBoardTrash.advice())}</p><fieldset class="form-field"><legend>対象範囲</legend>${[['one','この1件'],['following','この回以降'],['all','系列全体']].map(([scope,label])=>`<label><input type="radio" name="deleteScope" value="${scope}" ${scope==='one'?'checked':''}/> ${label}（${result.counts[scope]}件）</label>`).join('')}</fieldset><p>${kind==='tasks'?'この1件の削除では、未完了なら次回のタスクを作成して繰り返しを継続します。関連予定は残し、参照を解除します。':'選択範囲の予定を削除します。'}</p><button type="button" class="danger-button" data-action="series-delete-confirm">指定した範囲を削除する</button></section>`);
     form.querySelector('.origin-series-delete').scrollIntoView({block:'center'});
   }finally{busy=false}
   return;
 }
 if(kind==='todos'){
   // Canonical delete keeps its confirmation; Origin adds only the revision guard.
   const form=$('#editForm'),current=snapshot.todos.find(todo=>todo.id===id);
   if(!panelOpen||panelMode!=='edit'||panelKind!=='todos'||panelId!==id
     ||form?.dataset.kind!=='todos'||form.dataset.id!==id)
     return notify('ToDoの編集画面を開き直してください。');
   const revision=Number(form.dataset.revision);
   if(!current||form.dataset.ownerRoom!==snapshot.roomId
     ||form.dataset.ownerUser!==snapshot.currentUser
     ||!Number.isSafeInteger(revision)||revision<0
     ||Number(current.revision)!==revision){
     showEditorSaveError('このToDoは他端末で変更または削除されています。入力内容は保持しています。','conflict');
     return false;
   }
   return send({type:'todo.delete',id,revision,ownerRoom:form.dataset.ownerRoom,
     ownerUser:form.dataset.ownerUser},'ToDoを削除しました',{close:true});
 }
 if(!findItem(kind,id))return;
 if(kind==='events'){
   const item=snapshot.schedules.find(x=>x.id===id);
   if(!item)return notify('予定が更新されました。開き直してください。');
   const form=$('#editForm'),revision=form?.dataset.kind==='events'&&form.dataset.id===id
     ?Number(form.dataset.revision):Number(item.revision);
   return send({type:'schedule.delete',id,revision,
     ownerRoom:snapshot.roomId,ownerUser:snapshot.currentUser},
     '予定を削除しました',{close:true});
 }
 // タスクの確認（子タスクや関連予定の扱いも伝える）は、保存側が1回だけ行う。
 if(kind==='memos'&&!window.confirm('この業務メモを削除しますか？\n'+window.WorkBoardTrash.advice()))return;
 const item=findItem(kind,id),type=kind==='tasks'?'task.delete':'memo.delete';
 return send({type,id,revision:item.revision,ownerRoom:snapshot.roomId,ownerUser:snapshot.currentUser},
 singular[kind]+'を削除しました',{close:true});
}
function setTheme(){theme=theme==='dark'?'light':'dark';window.WorkBoardColorThemes?.saveMode(theme);initTheme();syncOriginColorTheme();window.WorkBoardReminderCenter?.refreshAppearance()}
function handleAction(el,event){const a=el.dataset.action,id=el.dataset.id,kind=el.dataset.kind,value=el.dataset.value;
 if(a==='settings-toggle')return toggleOriginSettings();
 if(a==='settings-close')return closeOriginSettings(true);
 if(a==='notification')return void runOriginNotificationAction();
 if(a==='app-install')return void originAppInstall.ask();
 if(a==='trouble'){closeOriginSettings();return originTrouble.open()}
 if(a==='notice-settings'){closeOriginSettings();return originNoticeSettings.open()}
 if(a==='detail-jump'){
   const target=$('#sheet')?.querySelector('#'+value);if(!target)return;
   // Workflow settings live inside a closed details element. Open it before scrolling and focus its native summary.
   const summary=target.matches('details')?target.querySelector(':scope > summary'):null;
   if(summary)target.open=true;
   const composer=value==='originTaskComments'?target.querySelector('#originCommentForm [data-origin-note-editor]'):null;
   const heading=summary||target.querySelector('h3')||target;
   if(!summary&&!composer)heading.tabIndex=-1;
   (composer||heading).focus({preventScroll:true});
   // Use a fixed section anchor inside the scrolling sheet. Nearest-edge
   // scrolling moved the composer differently after Work and Related jumps.
   const body=$('#sheet .sheet-body'),nav=body?.querySelector('.origin-reader-nav');
   if(body){
    const offset=(nav?.getBoundingClientRect().height||0)+12;
    const scrollTarget=composer?target.querySelector('#originCommentForm'):target;
    const top=body.scrollTop+scrollTarget.getBoundingClientRect().top-body.getBoundingClientRect().top-offset;
    body.scrollTo({top:Math.max(0,top),behavior:'instant'});
   }else target.scrollIntoView({block:'start',behavior:'instant'});
   el.closest('nav').querySelectorAll('button').forEach(button=>button===el?button.setAttribute('aria-current','location'):button.removeAttribute('aria-current'));
   return;
 }
 if(a==='duplicate-merge'){
   if(busy)return;const target=el.closest('.origin-duplicate').querySelector('[name="duplicateTarget"]').value;if(!target)return notify('統合先を選択してください。');
   if(originDetailHasDraft()&&!window.confirm('未保存の入力を破棄して統合に進みますか？'))return;
   busy=true;
   return window.WorkBoardDuplicateV182?.mergeDuplicate(id,target).then(result=>{
     if(result?.ok){closePanel(true,false);syncSnapshot();render();notify(result.cleanupPending?'統合本体は保存済みです。関連設定の整理が未完了のため、再統合せず設定を確認してください。':'重複タスクを統合しました。');}
     else if(!result?.cancelled)notify('統合できませんでした。接続状態・前提タスク・他端末の更新を確認してください。');
   }).finally(()=>{busy=false});
 }
 if(['task-archive','archive-restore'].includes(a))return originSidecarAction(el);
 if(a==='board-lane-jump'){
  if(phone())return originPhone.showLane(Number(value));
  const board=$('#workspace .origin-task-layout-board');
  const index=Number(value),lanes=board?.querySelectorAll(':scope > .origin-task-group');
  if(!lanes||!Number.isSafeInteger(index)||index<0||index>=lanes.length)return;
  const heading=lanes[index].querySelector('.origin-task-group-toggle');
  if(!heading)return;
  // Preserve filters and canonical task state: this action only changes reading position.
  heading.focus({preventScroll:true});
  const stickyBottom=Math.max(0,$('.header')?.getBoundingClientRect().bottom||0);
  const target=window.scrollY+heading.getBoundingClientRect().top-stickyBottom-16;
  const reduced=window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  window.scrollTo({top:Math.max(0,target),behavior:reduced?'instant':'smooth'});
  return;
 }
 if(a==='task-layout'){
  if(!['list','board','timeline'].includes(value)||taskLayoutMode===value)return;
  return renderOriginTaskViewKeepingAnchor(()=>{
   if(value==='board'){groupingBeforeBoard=taskGrouping;taskGrouping='status';}
   else if(taskLayoutMode==='board'&&groupingBeforeBoard&&taskGrouping==='status')taskGrouping=groupingBeforeBoard;
   taskLayoutMode=value;
   taskCollapsedGroups.clear();taskVisibleLimits.clear();selectedBulk.clear();
  },{resetToTop:true});
 }
 if(a==='account'){window.WorkBoardAccount?.open();return;}
 if(a==='people-manage'){window.WorkBoardAccount?.openPeople();return;}
 if(a==='tool-tab'){if(!['templates','archive','trash','knowledge','report','transfer','settings'].includes(value))return;originTool=value;originToolQuery='';originToolLimit=60;render();
  // スマートフォンでは中身が選択肢の下にあるため、見える所まで動かす。
  if(phone())$('#workspace .origin-tool-nav')?.nextElementSibling?.scrollIntoView({block:'start',behavior:'instant'});return;}
 if(a==='work-tool')return originWorkTools.action(el);
 if(a.startsWith('load-'))return originWorkload.action(el);
 if(a.startsWith('weekly-'))return void originWeekly.action(el);
 if(a.startsWith('news-'))return void originNews.action(a);
 if(a==='brand-clear')return void originCompanyBrand.action(el);
 if(a==='overview-reload')return originCompanyOverview.reload();
 if(a==='tasks-grid'){closeCreateMenu();originTool='transfer';originWorkTools.openGrid();handleRoute('tools');const cell=$('#grid-0-title');cell?.focus({preventScroll:true});cell?.scrollIntoView({block:'center'});return;}
 if(a.startsWith('condition-'))return originConditions.action(el,render);
 if(a.startsWith('columns-'))return originColumns.action(el,render);
 if(a.startsWith('saved-filter-'))return originSavedFilters.action(el);
 if(a.startsWith('privacy-'))return void originProjects.privacyAction(el);
 if(/^(project|milestone|link|gantt|setup|doc)-/.test(a))return originProjects.action(el);
 if(a==='document-show'){const paper=originProjects.documents.find(id);if(!paper||(panelOpen&&!closePanel(false,false)))return;closeSearch();originProjects.documents.open(paper.project,id);return originProjects.show(paper.project,'links');}
 if(a==='intake-task'){if(!closePanel(false,false))return;return panelShow('tasks',null,true,originIntake.seed(id)||{});}
 if(a.startsWith('intake-'))return originIntake.action(el);
 if(a.startsWith('dept-')||a.startsWith('guest-'))return void originDepartments.action(el);
 if(a.startsWith('staff-'))return void originStaff.action(el);
 if(a.startsWith('bulletin-'))return void originBulletin.action(el);
 if(a.startsWith('checks-'))return void originChecks.action(el);
 if(a.startsWith('bookings-'))return void originBookings.action(el);
 if(a.startsWith('duty-'))return void originDuty.action(el);
 if(a.startsWith('meetings-'))return void originMeetings.action(el);
 if(a.startsWith('ledger-'))return void originLedger.action(el);
 if(a.startsWith('auto-'))return void originAutomation.action(el);
 if(a.startsWith('apply-'))return void originApply.action(el);
 if(a.startsWith('start-'))return void originStart.action(el);
 if(a==='side-toggle')return openSideNav();
 if(a==='side-close')return void closeSideNav(true);
 if(a==='tool-more'){originToolLimit+=60;return render();}
 if(a==='management-write')return saveOriginManagement(el);
 if(a==='category-style-save')return originCategoryStyle.save(el.dataset.value);
 if(a==='category-starter')return originCategoryStyle.insert($('#editForm'));
 if(a==='task-knowledge'){
   const task=findItem('tasks',id);if(!task)return;
   if(task.knowledgeId)return panelShow('knowledge',task.knowledgeId,true);
   return panelShow('knowledge',null,true,{taskId:id,taskRevision:task.revision,title:task.title,summary:task.desc,symptom:task.desc,action:task.desc,checkpoint:task.checklist.map(x=>x.text).join(' / ')});
 }
 if(a==='series-delete-confirm'){
   const form=$('#editForm');if(!form?.dataset.deleteToken)return;
   return send({type:'series.delete',token:form.dataset.deleteToken,scope:form.querySelector('[name="deleteScope"]:checked')?.value,ownerRoom:form.dataset.ownerRoom,ownerUser:form.dataset.ownerUser},'指定範囲を削除しました',{close:true});
 }
 if(a.startsWith('file-'))return void originFiles.action(el);
 if(a.startsWith('worklog-'))return void originWorkLogs.action(el);
 if(a.startsWith('comment-'))return originComments.action(el);
 if(a==='people-last')return originPeople.useLast(el);
 if(a==='people-group')return originPeople.useGroup(el);
 if(a==='group-edit')return originPeopleGroups.action(el);
 if(a==='audit-open')return originAuditLog.open();
 if(a==='guide'){closeOriginSettings();return originGuide.open()}
 if(a.startsWith('backup-'))return originBackup.action(a);
 if(a==='keep-remove')return void originRetention.action();
 if(a.startsWith('trash-'))return void originTrash.action(el);
 if(a==='draft-restore')return kind==='comment'?originComments.restoreDraft():restoreOriginTaskDraft();
 if(a==='draft-discard')return kind==='comment'?originComments.discardDraft():discardOriginTaskDraft();
 if(a==='template-new')return panelShow('templates',null,true);
 if(a==='template-edit')return panelShow('templates',id,true);
 if(a==='template-apply')return applyOriginTemplate();
 if(a==='workflow-add'){
  const group=el.closest('[data-origin-workflow-kind]'),taskId=el.closest('#originWorkflow').dataset.id;
  return void pickOriginTask(el.dataset.label+'を選択',originWorkflowCandidates(taskId,group.dataset.originWorkflowKind,JSON.parse(group.dataset.expected)))
   .then(picked=>{if(picked&&el.isConnected)return writeOriginWorkflow(el,picked)});
 }
 if(a==='duplicate-pick'||a==='duplicate-clear'){
  const field=el.closest('.origin-task-pick');
  if(a==='duplicate-clear')return setOriginTaskPick(field,'');
  return void pickOriginTask('統合先のタスクを選択',originWorkflowCandidates(el.closest('#originWorkflow').dataset.id,'duplicate'),field.querySelector('input').value)
   .then(picked=>{if(picked&&field.isConnected)setOriginTaskPick(field,picked)});
 }
 if(['workflow-remove','workflow-reminder','workflow-reminder-clear'].includes(a))return writeOriginWorkflow(el);
 if(a==='task-recurrence-preview')return previewOriginTaskRecurrence($('#editForm'));
 if(a==='schedule-preview')return previewOriginBatch($('#editForm'));
 if(a==='task-copy'){
   if(busy)return;
   const source=findItem('tasks',id);if(!source)return;
   return send({type:'task.duplicate',id,revision:source.revision,ownerRoom:snapshot.roomId,ownerUser:snapshot.currentUser},'タスクを複製しました',{close:true});
 }
 if(a==='schedule-copy'){
   if(busy)return;
   const source=findItem('events',id);if(!source)return;
   const seed={...source,recurrenceSeriesId:'',date:source.date};
   return panelShow('events',null,true,seed);
 }
 if(a==='task-watch')return toggleTaskWatch(id);
 if(a==='task-star'){
   if(busy)return;
   const wasOpen=Boolean(el.closest('.origin-task-more-actions')?.open);
   const previousScroll=$('#sheet .sheet-body')?.scrollTop||0;
   return send({type:'task.star',id},'お気に入りを更新しました').then(ok=>{
     if(!ok||!panelOpen||panelMode!=='detail'||panelId!==id)return;
     panelShow('tasks',id);
     const more=$('#sheet .origin-task-more-actions');
     if(more&&wasOpen)more.open=true;
     const body=$('#sheet .sheet-body');if(body)body.scrollTop=previousScroll;
     more?.querySelector('[data-action="task-star"]')?.focus({preventScroll:true});
   });
 }
 if(a==='todo-move'){
   const item=findItem('todos',id),other=item&&originTodoNeighbors(item)[value==='up'?0:1];if(!other||busy)return;
   return send({type:'todo.move',id,targetId:other.id,direction:value,segment:item.done?'completed':'open'},'ToDoの並び順を変更しました').then(ok=>{if(ok&&panelOpen&&panelId===id)panelShow('todos',id)});
 }
 if(a==='origin-copy-draft'){
   const form=$('#editForm');if(form&&!busy)void copyOriginDraft(form);
   return;
 }
 if(a==='origin-save-again'){
   const form=$('#editForm'),panel=form?.querySelector('#originSaveRecovery');
   if(!busy&&form?.dataset.id&&panel?.dataset.reason==='retry'
     &&['tasks','events','memos','todos'].includes(form.dataset.kind))form.requestSubmit();
   return;
 }
 if(a==='related-event-menu'){
  if(!panelOpen||panelMode!=='detail'||panelKind!=='tasks')return;
  const entry=el.closest('.origin-related-entry'),menu=entry?.querySelector('.origin-related-entry-actions');
  if(!menu)return;
  const shouldOpen=menu.hidden;
  // A single expanded action group keeps longer task lists readable.
  for(const expanded of $('#sheet').querySelectorAll('.origin-related-entry-actions:not([hidden])')){
    expanded.hidden=true;
    expanded.closest('.origin-related-entry')?.querySelector('[data-action="related-event-menu"]')?.setAttribute('aria-expanded','false');
  }
  if(shouldOpen){menu.hidden=false;el.setAttribute('aria-expanded','true')}
  return;
 }
 if(['related-event-edit','related-event-manage','related-event-unlink'].includes(a)){
  if(!panelOpen||panelMode!=='detail'||panelKind!=='tasks')return;
  const taskId=panelId,appointment=findItem('events',id);
  if(!appointment||appointment.relatedTaskId!==taskId)
    return notify('関連付けが変更されました。内容を開き直してください。');
  const source=captureOriginTaskScheduleSource(taskId,id);
  panelShow('events',id,true);
  if(panelOpen&&panelMode==='edit'&&panelKind==='events'&&panelId===id){
    originTaskScheduleSource=source;
    if(a==='related-event-manage'){
      $('#originRelatedTaskHint').textContent='関連先を選び直して「変更を保存」で確定します。';
      const open=$('#editForm [data-action="related-task-pick"]');
      open.focus({preventScroll:true});open.scrollIntoView({block:'center',behavior:'instant'});
    }else if(a==='related-event-unlink'){
      setOriginRelatedTask('','このタスクとの関連だけを解除します。予定は削除されません。「変更を保存」で確定します。');
      const open=$('#editForm [data-action="related-task-pick"]');
      open.focus({preventScroll:true});open.scrollIntoView({block:'center',behavior:'instant'});
    }
  }
  return;
 }
 if(a==='task-schedule-new'){
  if(!panelOpen||panelMode!=='detail'||panelKind!=='tasks'||panelId!==id)return;
  const task=findItem('tasks',id);if(!task)return notify('元のタスクが見つかりません。');
  const source=captureOriginTaskScheduleSource(id);
  const date=/^\d{4}-\d{2}-\d{2}$/.test(task.due||'')&&task.due>=base?task.due:selectedDay;
  const assignee=task.assignee==='自分'?snapshot.currentUser:task.assignee;
  panelShow('events',null,true,{originTaskDraft:true,title:task.title.slice(0,80),
    relatedTaskId:task.id,date,assignee,category:task.category});
  if(panelOpen&&panelMode==='edit'&&panelKind==='events'&&!panelId)originTaskScheduleSource=source;
  return;
 }
 if(a==='related-task-clear'){
  setOriginRelatedTask('');
  $('#editForm [data-action="related-task-pick"]')?.focus({preventScroll:true});return;
 }
 if(a==='related-task-pick'){
  return void pickOriginTask('関連するタスクを選択',data.tasks,$('#editForm').elements.relatedTaskId.value)
   .then(picked=>{if(picked&&el.isConnected)setOriginRelatedTask(picked)});
 }
 if(a==='task-check-add'){const c=$('#originTaskChecks');if(c){if(c.children.length>=80)return notify('チェック項目は80件以内にしてください。');c.insertAdjacentHTML('beforeend',taskCheckRow());c.lastElementChild.querySelector('[name="checkText"]')?.focus();updateOriginDraftState();}return;}
 if(a==='task-check-remove'){const row=el.closest('.origin-checkrow');const next=row?.nextElementSibling||row?.previousElementSibling;row?.remove();(next?.querySelector('[name="checkText"]')||$('#editForm [name="title"]'))?.focus();reconcileOriginChecklistAfterRemoval();updateOriginDraftState();return;}
 if(a==='search-kind'){
  searchKind=['all','tasks','todos','events','memos'].includes(value)?value:'all';
  renderSearch($('#originSearchInput').value);
  $('#searchResults [data-action="search-kind"][data-value="'+searchKind+'"]')?.focus({preventScroll:true});
  return;
 }
 if(a==='search-completion'||a==='full-search-completion'){
  searchCompletion=COMPLETION_CHOICES.includes(value)?value:'open';
  if(a==='search-completion')renderSearch($('#originSearchInput').value);
  else{originFullSearchLimit=30;render();}
  $((a==='search-completion'?'#searchResults':'#workspace')+' .origin-completion-filter [data-value="'+searchCompletion+'"]')?.focus({preventScroll:true});
  return;
 }
 if(a==='schedule-completion'){
  scheduleCompletion=COMPLETION_CHOICES.includes(value)?value:'open';scheduleSearchLimit=30;render();
  $('#workspace .origin-completion-filter [data-value="'+scheduleCompletion+'"]')?.focus({preventScroll:true});
  return;
 }
 if(a==='search-all')return openOriginFullSearch();
 if(a==='full-search-back')return backOriginFullSearch();
 if(a==='full-search-kind'){
  searchKind=['all','tasks','todos','events','memos'].includes(value)?value:'all';
  originFullSearchLimit=30;render();
  $('#workspace [data-action="full-search-kind"][data-value="'+searchKind+'"]')?.focus({preventScroll:true});return;
 }
 if(a==='full-search-more'||a==='full-search-show-all'){
  const previous=$('#workspace .origin-full-search-list')?.querySelectorAll('.origin-full-search-hit').length||0;
  originFullSearchLimit=a==='full-search-show-all'?Infinity:originFullSearchLimit+30;render();
  const first=$('#workspace .origin-full-search-list')?.querySelectorAll('.origin-full-search-hit')[previous];
  if(first){first.focus({preventScroll:true});first.scrollIntoView({block:'nearest',behavior:'instant'});}
  return;
 }
 if(a==='inbox-shortcut')return openOriginInbox();
 if(a==='origin-inbox-close')return closeOriginInbox();
 if(a==='origin-inbox-section'){originInboxSection=value==='activity'?'activity':'important';originInboxGenre='all';originInboxLimit=40;renderOriginInbox();return}
 if(a==='origin-inbox-genre'){originInboxGenre=value;originInboxLimit=40;renderOriginInbox();return}
 if(a==='origin-inbox-more'){originInboxLimit+=40;return renderOriginInbox()}
 if(a==='origin-inbox-unread-quick'){originInboxReadFilter=originInboxReadFilter==='unread'?'all':'unread';originInboxLimit=40;return renderOriginInbox()}
 if(a==='origin-inbox-read')return originInboxRead(id);
 if(a==='origin-inbox-group'){if(!originInboxOpenGroups.delete(id))originInboxOpenGroups.add(id);return renderOriginInbox()}
 if(a==='origin-inbox-later'){originInboxLaterChoosing=originInboxLaterChoosing===id?'':id;return renderOriginInbox()}
 if(a==='origin-inbox-later-set')return originInboxLater(id,Number(value));
 if(a==='origin-inbox-later-list'){originInboxLaterOpen=!originInboxLaterOpen;return renderOriginInbox()}
 if(a==='origin-inbox-later-back')return originInboxLater(id,0);
 if(a==='origin-inbox-read-all')return originInboxReadAll();
 if(a==='origin-inbox-message-open'){if(originMessagingEntry&&originMessagingUnreadCount()>0){closeOriginInbox(false);void originMessagingEntry.open();}return;}
 if(a==='origin-inbox-open'){
  if(!findItem(kind,id))return notify('該当の記録が見つかりません。');
  const list=$('#originInboxList');
  const selected=el.closest('[data-inbox-id]');
  const returnContext={user:snapshot.currentUser,scrollTop:list?.scrollTop||0,notificationId:selected?.dataset.inboxId||''};
  closeOriginInbox(false);
  panelShow(kind,id,false);
  // A failed navigation must not leave a stale return context.
  originInboxReturn=panelOpen&&panelId===id&&panelKind===kind?returnContext:null;
  return;
 }
 if(a==='theme')return setTheme();
 // スマホの検索欄は虫めがねで開き閉じする。見えない検索語で絞り込んだままにしないよう、閉じるときは検索語も消す。
 if(a==='task-search-toggle'){
  const open=!(taskSearchOpen||taskQuery);
  taskSearchOpen=open;if(!open)taskQuery='';
  render();$(open?'#originTaskQuery':'#workspace [data-action="task-search-toggle"]')?.focus({preventScroll:true});return;
 }
 if(a==='task-advanced-toggle'){
  taskAdvancedOpen=!taskAdvancedOpen;render();
  $('#workspace [data-action="task-advanced-toggle"]')?.focus({preventScroll:true});return;
 }
 if(a==='memo-advanced-toggle'){
  memoAdvancedOpen=!memoAdvancedOpen;render();
  $('#workspace [data-action="memo-advanced-toggle"]')?.focus({preventScroll:true});return;
 }
 if(a==='todo-new-focus'){if(view==='todos')$('#workspace .origin-todo-add [name="title"]')?.focus({preventScroll:true});return;}
 if(a==='todo-clear-query'){
  if(view!=='todos'||!todoSearchOpen||!todoQuery.trim())return;
  // Clear only the typed query; keep the history opt-in and the search panel.
  todoQuery='';
  todoPendingLimit=TODO_RENDER_BATCH;
  todoCompletedLimit=TODO_RENDER_BATCH;
  render();
  $('#originTodoQuery')?.focus({preventScroll:true});
  return;
 }
 if(a==='todo-search-toggle'){
  todoSearchOpen=!todoSearchOpen;
  if(!todoSearchOpen){todoQuery='';todoSearchHistory=false;todoPendingLimit=TODO_RENDER_BATCH;todoCompletedLimit=TODO_RENDER_BATCH;}
  render();
  if(todoSearchOpen)$('#originTodoQuery')?.focus({preventScroll:true});
  return;
 }
 if(a==='todo-search-history'){
  if(view!=='todos'||!todoSearchOpen)return;
  todoSearchHistory=!todoSearchHistory;
  todoPendingLimit=TODO_RENDER_BATCH;todoCompletedLimit=TODO_RENDER_BATCH;
  if(todoSearchHistory)todoCompletedOpen=true;
  render();
  $('#workspace [data-action="todo-search-history"]')?.focus({preventScroll:true});
  return;
 }
 if(a==='jump-result')return focusOriginFirstResult(kind);
 if(a==='todo-history-jump'){
  todoCompletedOpen=true;render();
  const button=$('#workspace .origin-todo-archive-toggle');
  if(button){
   const stickyBottom=Math.max(0,$('.header')?.getBoundingClientRect().bottom||0);
   window.scrollTo({top:Math.max(0,window.scrollY+button.getBoundingClientRect().top-stickyBottom-16),behavior:'instant'});
   button.focus({preventScroll:true});
  }
  return;
 }
 if(a==='todo-completed-toggle'){todoCompletedOpen=!todoCompletedOpen;return render()}
 if(a==='todo-load-more'||a==='todo-show-all'){
  if(view!=='todos'||!['pending','completed'].includes(value))return;
  if(value==='completed'&&!todoCompletedOpen)return;
  const parent=value==='pending'?$('#workspace .origin-todo-list'):$('#originCompletedTodos');
  if(!parent||!el.closest('.origin-todo-more')||!parent.contains(el))return;
  const oldCount=parent.querySelectorAll('.todo-entry').length;
  const limit=a==='todo-show-all'?Infinity:oldCount+TODO_RENDER_BATCH;
  if(value==='completed')todoCompletedLimit=limit;else todoPendingLimit=limit;
  render();
  const nextParent=value==='pending'?$('#workspace .origin-todo-list'):$('#originCompletedTodos');
  const next=nextParent?.querySelectorAll('.todo-entry')[oldCount];
  const first=next?.querySelector('.todo-text');
  if(first){first.focus({preventScroll:true});next.scrollIntoView({block:'nearest',behavior:'instant'});}
  return;
 }
 if(a==='today-group'){originTodayGroup=value;render();return $('[data-action="today-group"][data-value="'+value+'"]')?.focus({preventScroll:true})}
 if(a==='today-group-open'){
   const group=TODAY_GROUPS.find(item=>item.id===originTodayGroup);
   if(!group)return;
   viewScrollPositions.tasks=0;handleRoute('tasks');
   if(view!=='tasks')return;
   originSavedFilters.forget();restoreOriginUsualTaskView();applyOriginTaskFilter(window.WorkBoardTaskFilterCore.normalize(group.filter));render();
   return $('#originTasksHeading')?.focus({preventScroll:true});
 }
 if(a==='today-task-filter'){
   if(!['all','active','late','waiting'].includes(value))return;
   taskFilter=value==='waiting'?'active':value;
   originConditions.clear();
   if(value==='waiting')originConditions.set({status:['確認待ち']},{silent:true});
   taskQuery='';taskCollapsedGroups.clear();taskVisibleLimits.clear();selectedBulk.clear();
   viewScrollPositions.tasks=0;
   handleRoute('tasks');
   if(value==='all'&&view==='tasks')$('#originTasksHeading')?.focus({preventScroll:true});
   return;
  }
  if(a==='today-calendar-day'){
   scheduleView='day';
   viewScrollPositions.calendar=0;
   return handleRoute('calendar');
  }
  if(a==='detail-prev'||a==='detail-next')return navigateDetail(a==='detail-prev'?-1:1);
 if(a==='related-open')return openOriginRelatedDetail(kind,id);
 if(a==='related-back')return backOriginRelatedDetail();
 if(a==='schedule-filter-toggle'){
  scheduleFiltersOpen=!scheduleFiltersOpen;render();
  (scheduleFiltersOpen?$('#originScheduleSearch'):$('#workspace [data-action="schedule-filter-toggle"]'))?.focus({preventScroll:true});
  return;
 }
 if(a==='schedule-filter-reset'){
  scheduleQuery='';scheduleAssignee='all';scheduleCategory='all';scheduleDateFrom='';scheduleDateTo='';scheduleSearchSort='upcoming';scheduleCompletion='open';scheduleSearchScope='week';scheduleSearchLimit=30;scheduleFiltersOpen=false;render();
  (window.innerWidth<=770?$('#workspace [data-action="schedule-filter-toggle"]'):$('#originScheduleSearch'))?.focus({preventScroll:true});
  return;
 }
 if(a==='schedule-advanced-toggle'){scheduleAdvancedOpen=!scheduleAdvancedOpen;render();return}
 if(a==='schedule-search-scope'){
  if(!['week','all'].includes(value)||scheduleSearchScope===value)return;
  scheduleSearchScope=value;scheduleSearchLimit=30;render();
  $('#workspace [data-action="schedule-search-scope"][data-value="'+value+'"]')?.focus({preventScroll:true});
  return;
 }
 if(a==='schedule-global-more'){
  if(view!=='calendar'||scheduleSearchScope!=='all')return;
  const oldCount=scheduleSearchLimit;scheduleSearchLimit+=30;render();
  const row=$('#workspace .origin-schedule-global-item:nth-child('+(oldCount+1)+')');
  const next=row?.querySelector('[data-action="schedule-global-week"]')
    ||$('#workspace [data-action="schedule-global-more"]');
  next?.focus({preventScroll:true});next?.scrollIntoView({block:'nearest',behavior:'instant'});
  return;
 }
 if(a==='schedule-global-week'){
  if(view!=='calendar'||scheduleSearchScope!=='all')return;
  const event=data.events.find(e=>e.id===id);
  if(!event||!/^\d{4}-\d{2}-\d{2}$/.test(event.date))return notify('予定が見つかりません。検索し直してください。');
  selectedDay=event.date;scheduleView='week';scheduleSearchScope='week';scheduleFiltersOpen=false;scheduleSearchLimit=30;scheduleExpandedDays.add(event.date);render();
  const target=Array.from($('#workspace').querySelectorAll('[data-action="open"][data-kind="events"]'))
    .find(button=>button.dataset.id===id&&button.getClientRects().length);
  if(target){target.focus({preventScroll:true});target.scrollIntoView({block:'center',behavior:'instant'});}
  else $('#workspace .origin-week-jump [data-action="schedule-week-focus"][aria-pressed="true"]')?.focus({preventScroll:true});
  return;
 }
 if(a==='calendar-export')return originCalendarExport.open();
 if(a==='calendar-view'){scheduleView=['week','agenda','day','month'].includes(value)?value:'week';originCalendar.resetScroll();return render()}
 if(a==='calendar-day'){if(/^\d{4}-\d{2}-\d{2}$/.test(el.dataset.date||'')){selectedDay=el.dataset.date;scheduleView='day';return render()}}
 if(a==='schedule-day-expand'){
   const date=el.dataset.date||'';
   if(view!=='calendar'||scheduleView!=='week'||!/^\d{4}-\d{2}-\d{2}$/.test(date))return;
   if(scheduleExpandedDays.has(date))scheduleExpandedDays.delete(date);
   else scheduleExpandedDays.add(date);
   render();
   $('#workspace .origin-agenda-more[data-date="'+date+'"]')?.focus({preventScroll:true});
   return;
 }
 if(a==='schedule-week-density'){
   if(view!=='calendar'||scheduleView!=='week'||!calendarRenderedMobile)return;
   scheduleWeekDensity=scheduleWeekDensity==='compact'?'all':'compact';
   render();
   $('#workspace [data-action="schedule-week-density"]')?.focus({preventScroll:true});
   return;
 }
 if(a==='schedule-week-focus'){
  const date=el.dataset.date||'';
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||view!=='calendar'||scheduleView!=='week')return;
  selectedDay=date;scheduleExpandedDays.add(date);render();
  const day=$('#workspace .mobile-agenda .agenda-day[data-date="'+date+'"]');
  day?.scrollIntoView({block:'start',behavior:'instant'});
  day?.querySelector('.origin-agenda-day-label')?.focus({preventScroll:true});
  return;
 }
 if(a==='day-prev'||a==='day-next'){selectedDay=shift(selectedDay,a==='day-prev'?-1:1);return render()}
 if(a==='create-menu')return openCreateMenu(event?.detail===0);
 if(a==='schedule-duration'){
   const f=$('#editForm');if(!f||f.dataset.kind!=='events')return;
   const start=new Date(f.elements.namedItem('startAt')?.value||'');
   const minutes=Number(el.dataset.minutes);
   if(!Number.isFinite(start.getTime())||![30,60,120].includes(minutes))return;
   window.WorkBoardDateSegments?.setValue(f.elements.namedItem('endAt'),scheduleLocalInput(new Date(start.getTime()+minutes*60000)));
   invalidateOriginBatchReview(f);
   const msg=f.querySelector('#originScheduleError');if(msg&&!f.querySelector('#originFieldError'))msg.hidden=true;
   updateOriginDraftState();
   return;
 }
 if(a==='new'){const planSeed=kind==='tasks'?originProjects.seed(el):{};if(!closePanel(false,false))return;detailSequence=null;detailTrail=[];panelReturnSearch=null;panelReturnAnchor=null;scheduleGlobalReturn=null;closeCreateMenu();return panelShow(kind,null,true,{date:el.dataset.date||selectedDay,...planSeed})}
 if(a==='copy-link')return void originLinks.copy(ORIGIN_LINK_KINDS[kind],id);
 if(a==='message-share'){
   const type=ORIGIN_LINK_KINDS[kind];
   if(panelOpen&&panelMode==='detail'&&panelKind===kind&&panelId===id&&type&&findItem(kind,id)){
     void originMessagingEntry?.share({roomId:snapshot.roomId,type,recordId:id}).then(ok=>{if(!ok)notify('メッセージの共有先を開けませんでした。');});
   }
   return;
 }
 if(a==='list-quick-edit'){
   const routes={tasks:'tasks',todos:'todos',memos:'notes'};
   if(panelOpen||routes[kind]!==view||!id||!findItem(kind,id))return;
   // Preserve the source card's sequence and scroll context: the shortcut
   // is a sibling button rather than the detail-opening title/card.
   const card=originReturnCard(kind,id);
   if(!card)return;
   detailTrail=[];panelReturnSearch=null;scheduleGlobalReturn=null;
   panelReturnAnchor=captureOriginReturnAnchor(kind,id,el);
   captureDetailSequence(kind,id,card);
   return panelShow(kind,id,true);
 }
 if(a==='search-tool')return openOriginTool(id);
 if(a==='search-link'){closeSearch();return originProjects.show(id.slice(0,id.lastIndexOf('/')),'links')}
 if(a==='open'||a==='search-open'){
   if(!panelOpen){
     detailTrail=[];panelReturnSearch=a==='search-open'?{kind,id,comment:el.dataset.comment||''}:null;
     panelReturnAnchor=a==='open'?captureOriginReturnAnchor(kind,id,el):null;
     const row=a==='open'&&kind==='events'&&view==='calendar'?el.closest('.origin-schedule-global-item'):null;
     scheduleGlobalReturn=row?{id,top:row.getBoundingClientRect().top}:null;
   }
   captureDetailSequence(kind,id,el);
   if(a==='search-open')closeSearch();
   const comment=el.dataset.comment||'',shown=panelShow(kind,id,false);
   if(comment&&panelOpen&&panelId===id)originComments.reveal(comment);
   return shown;
 }
 if(a==='schedule-move-dismiss'){
   originScheduleMoveNotice=null;render();
   $('#originDateJump')?.focus({preventScroll:true});
   return;
 }
 if(a==='schedule-move-open'){
   const changed=originScheduleMoveNotice
     ?data.events.find(item=>item.id===originScheduleMoveNotice.id):null;
   if(!changed){originScheduleMoveNotice=null;render();return notify('移動先の予定が見つかりません。検索し直してください。')}
   // Only the explicit jump may clear a query that would hide the moved item.
   selectedDay=changed.date;scheduleView='day';scheduleSearchScope='week';
   scheduleQuery='';scheduleAssignee='all';scheduleFiltersOpen=false;scheduleSearchLimit=30;
   originScheduleMoveNotice=null;render();
   const target=Array.from($('#workspace').querySelectorAll('.cal-grid .cal-item[data-id]'))
     .find(button=>button.dataset.id===changed.id);
   (target||$('#originDateJump'))?.focus({preventScroll:true});
   target?.scrollIntoView({block:'center',behavior:'instant'});
   return;
 }
 if(a==='close')return closePanel();
 if(a==='origin-edit-back-detail')return returnOriginEditorToDetail();
 if(a==='edit')return panelShow(kind,id,true);
 if(a==='delete')return deleteItem(kind,id);
if(a==='task-done'){originPhone.finish(el,()=>toggleTaskDone(id,el));return}
 if(a==='todo-toggle'){toggleTodo(id);return}
 if(a==='pick-day'){selectedDay=el.dataset.date;return render()}
 if(a==='pick-today'){selectedDay=base;return render()}
 if(a==='week-prev'||a==='week-next'){
  const fromBottom=Boolean(el.closest('.origin-mobile-week-actions'));
  selectedDay=scheduleView==='month'?window.WorkBoardCalendarLayout.shiftMonth(selectedDay,a==='week-prev'?-1:1):shift(selectedDay,a==='week-prev'?-7:7);render();
  if(fromBottom){
   $('#workspace .origin-week-jump')?.scrollIntoView({block:'start',behavior:'instant'});
   $('#workspace .origin-week-jump button[aria-pressed="true"]')?.focus({preventScroll:true});
  }
  return;
 }
 if(a==='task-filter'){
  if(!Object.hasOwn(TASK_SCOPES,value))return;
  if(taskFilter===value&&!originConditions.status())return;
  return renderOriginTaskViewKeepingAnchor(()=>{
   taskFilter=value;clearOriginTaskStatus();taskVisibleLimits.clear();selectedBulk.clear();
  },{filterChange:true});
 }
 if(a==='task-sort-advanced'){taskSortAdvancedOpen=!taskSortAdvancedOpen;render();$('#workspace [data-action="task-sort-advanced"]')?.focus({preventScroll:true});return;}
 if(a==='task-density')return renderOriginTaskViewKeepingAnchor(()=>{
  taskDensity=taskDensity==='compact'?'comfortable':'compact';
 })
 if(a==='task-load-more'||a==='task-show-all'){
  const groupKey=el.dataset.value||'',rowGroup=el.closest('.origin-task-group-rows');
  if(!rowGroup||rowGroup.hidden||rowGroup.dataset.groupKey!==groupKey
    ||!groupKey.startsWith(taskGrouping+'|'))return;
  const oldCount=rowGroup.querySelectorAll('.item-row').length;
  taskVisibleLimits.set(groupKey,a==='task-show-all'?Infinity:oldCount+TASK_RENDER_BATCH);
  render();
  // Place keyboard focus on the first newly revealed item, not the removed button.
  const updated=Array.from($('#workspace').querySelectorAll('.origin-task-group-rows'))
    .find(group=>group.dataset.groupKey===groupKey);
  const next=updated?.querySelectorAll('.item-row')[oldCount];
  const first=next?.querySelector('.item-name');
  if(first){first.focus({preventScroll:true});next.scrollIntoView({block:'nearest',behavior:'instant'})}
  return;
 }
 if(a==='task-group-toggle'){
   const key=el.dataset.value||'';
   if(!key)return;
   if(taskCollapsedGroups.has(key))taskCollapsedGroups.delete(key);
   else{
     // Prevent hidden selections from being completed by an unrelated bulk action.
     let released=0;
     for(const box of el.closest('.group-title')?.nextElementSibling?.querySelectorAll('[data-action="bulk-toggle"]')||[])
       if(selectedBulk.delete(box.dataset.id))released++;
     taskCollapsedGroups.add(key);
     notifyOriginTaskSelectionReleased(released,'グループを閉じたため');
   }
   return render();
 }
 if(a==='task-reset')return resetOriginTaskFilters('active');
 if(a==='task-empty-all')return resetOriginTaskFilters('all');
 if(a==='filter-status'){
  const status=el.dataset.status||'';
  if(!snapshot.statuses.includes(status))return;
  return renderOriginTaskViewKeepingAnchor(()=>{
   const chosen=originConditions.status()===status;
   clearOriginTaskStatus();
   if(!chosen)originConditions.set({...originConditions.get(),status:[status]},{silent:true});
   taskFilter='all';taskVisibleLimits.clear();selectedBulk.clear();
  },{filterChange:true});
 }
 if(a==='memo-load-more'||a==='memo-show-all'){
  if(view!=='notes'||!$('#workspace .origin-memo-more'))return;
  const oldCount=$('#workspace .memo-grid')?.querySelectorAll('.memo-card').length||0;
  memoVisibleLimit=a==='memo-show-all'?Infinity:oldCount+MEMO_RENDER_BATCH;
  render();
  // Move to the first newly revealed memo, preserving the reader's position.
  const next=$('#workspace .memo-grid')?.querySelectorAll('.memo-card')[oldCount];
  if(next){next.focus({preventScroll:true});next.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'})}
  return;
 }
 if(a==='memo-layout'){memoLayout=value==='list'?'list':'cards';return render()}
 if(a==='memo-filter'){memoFilter=value;memoVisibleLimit=MEMO_RENDER_BATCH;return render()}
 if(a==='memo-color-filter'){memoColorFilter=value;memoVisibleLimit=MEMO_RENDER_BATCH;return render()}
 if(a==='memo-reset'){memoFilter='all';memoColorFilter='all';memoQuery='';memoVisibleLimit=MEMO_RENDER_BATCH;render();$('#originMemoQuery')?.focus({preventScroll:true});return}
 if(a==='memo-color'){
  const m=findItem('memos',id);if(!m||memoColor(m.paperColor)===value)return;
  const user=snapshot.currentUser,room=snapshot.roomId,filter=memoColorFilter;
  const cards=Array.from($('#workspace').querySelectorAll('.origin-memo-shell .memo-card[data-id]'));
  const priorIds=cards.map(button=>button.dataset.id),position=priorIds.indexOf(id);
  const leavingFilter=filter!=='all'&&filter!==value;
  const label=leavingFilter
    ?'メモの色を変更しました。現在の色の絞り込みから外れました。':'メモの色を変更しました';
  return send({type:'memo.update',id,revision:m.revision,ownerRoom:room,ownerUser:user,title:m.title,category:m.category,body:m.body,tags:[...m.tags],pinned:Boolean(m.pinned),paperColor:memoColor(value)},label).then(ok=>{
    if(!ok||view!=='notes'||snapshot.currentUser!==user||snapshot.roomId!==room||memoColorFilter!==filter)return;
    const workspace=$('#workspace');
    // Reuse the recolored swatch if the memo remains in this view.
    const swatch=Array.from(workspace.querySelectorAll('[data-action="memo-color"]'))
      .find(button=>button.dataset.id===id&&button.dataset.value===value);
    if(swatch){swatch.focus({preventScroll:true});return}
    // If it leaves the filtered view, return to the nearest remaining memo.
    const visible=Array.from(workspace.querySelectorAll('.origin-memo-shell .memo-card[data-id]'));
    const after=priorIds.slice(Math.max(0,position+1));
    const before=priorIds.slice(0,Math.max(0,position)).reverse();
    const target=after.concat(before).map(key=>visible.find(button=>button.dataset.id===key))
      .find(Boolean)||visible[0]||workspace.querySelector(
        '[data-action="memo-color-filter"][data-value="'+filter+'"]');
    target?.focus({preventScroll:true});
  });
}
 if(a==='task-write-dismiss'){setOriginTaskListWriteFeedback('idle');return;}
 if(a==='task-select-shown'){
   if(busy||view!=='tasks')return;
   // This DOM selection is deliberate: do not include results outside the
   // mounted page or inside a collapsed group, even if they match the query.
   const visibleBoxes=Array.from($('#workspace .origin-task-collection')?.querySelectorAll(
     '.origin-task-group-rows:not([hidden]) [data-action="bulk-toggle"]')||[])
     .filter(box=>box.getClientRects().length);
   const ids=visibleBoxes.map(box=>box.dataset.id).filter(Boolean);
   if(!ids.length)return;
   const alreadySelected=ids.every(key=>selectedBulk.has(key));
   if(!alreadySelected&&new Set([...selectedBulk,...ids]).size>ORIGIN_BULK_MAX_ITEMS){
     notify('一括選択は200件までです。表示条件を絞ってください。');return;
   }
   for(const key of ids){
     if(alreadySelected)selectedBulk.delete(key);
     else selectedBulk.add(key);
   }
   if(originTaskListWriteState==='error')setOriginTaskListWriteFeedback('idle');
   render();
   $('#originTaskSelectShown')?.focus({preventScroll:true});
   return;
 }
 if(a==='bulk-clear'){
   // The toolbar disappears when selection is cleared. Return to the last
   // visible selected checkbox rather than leaving focus on a removed button.
   const boxes=Array.from($('#workspace .origin-task-collection')?.querySelectorAll(
     '[data-action="bulk-toggle"]:checked')||[]).filter(box=>box.getClientRects().length);
   const headerBottom=Math.max(0,$('.header')?.getBoundingClientRect().bottom||0);
   const visible=boxes.filter(box=>{
     const bounds=box.closest('.item-row').getBoundingClientRect();
     return bounds.bottom>headerBottom&&bounds.top<window.innerHeight;
   });
   const source=(visible.length?visible:boxes).slice(-1)[0];
   const anchor=source?captureOriginTaskRowAction(source.dataset.id,source):null;
   selectedBulk.clear();render();restoreOriginTaskRowAction(anchor);
   return;
 }
 if(a==='bulk-status-apply')return openOriginBulkReview('status',bulkStatusTarget);
 if(a==='bulk-done')return openOriginBulkReview('complete');
 if(a==='bulk-edit')return openOriginBulkReview('edit');
 if(a==='memo-task'){const m=findItem('memos',id);if(!m)return;return panelShow('tasks',null,true,{title:m.title,desc:m.body,category:snapshot.categories[0]||'その他'})}
 if(a==='undo')return;
}
setIconPlaceholders(mount);initTheme();selectOriginColorMode();syncSnapshot();render();
// Installed only in an explicitly enabled release. Existing inbox, navigation
// and canonical board storage remain independent of the messaging workspace.
// 企業のメンバーではない人（社外の人と代理確認）は、会話に入らない。
if(window.WORK_BOARD_MESSAGING?.enabled===true&&!window.WorkBoardSession?.current()?.outside&&typeof bridge.getMessagingConnection==='function'){
 Promise.all([import('./origin-messaging-entry.js'),import('./origin-messaging-live.js'),window.WorkBoardCompany?.ready]).then(([entry,cloud])=>{
  const recordKind={task:'tasks',schedule:'events',memo:'memos'};
  // 会話は企業のルームに置く。部署や限定プロジェクトを開いていても、同じ会話を使う。
  const company=window.WorkBoardCompany,companyId=()=>company?.companyId()||bridge.readSnapshot().roomId;
  const withCompany=current=>({...current,companyId:company?.companyId()||current.roomId});
  // 開いていない部署の業務データ。自分が開ける場所のときだけ、開くためのリンクを返す。
  const findPlace=ref=>{
   if(!company||ref.roomId===bridge.readSnapshot().roomId)return null;
   const name=ref.roomId===company.companyId()?'全社':company.departments().find(item=>item.id===ref.roomId)?.name;
   return name?{name,href:company.link(ref.roomId)+(ref.type==='memo'?'':'&open='+encodeURIComponent(ref.type+'.'+ref.recordId))}:null;
  };
  const canReadRecord=(ref,scope)=>{
   const current=bridge.readSnapshot(),kind=recordKind[ref?.type];
   return Boolean(kind&&current.connectionMode==='remote-online'&&companyId()===scope?.roomId&&ref.roomId===current.roomId&&findItem(kind,ref.recordId));
  };
  // 招待・部署・権限を変えたら、会話の参加者もすぐに合わせる。
  window.addEventListener('workboard-people-changed',()=>void originMessagingEntry?.refreshPeople());
  originMessagingEntry=entry.installOriginMessagingEntry({
   root:mount,anchor:$('#originInboxButton'),readConfig:()=>window.WORK_BOARD_MESSAGING,
   cssUrl:new URL('origin-messaging.css?v='+window.WORK_BOARD_RELEASE_VERSION,document.baseURI).href,
   connect:()=>bridge.getMessagingConnection(),mountCloud:cloud.mountCloudOriginMessaging,
   warmOnStart:true,onUnreadSummary:setOriginMessagingUnreadSummary,
   onNotification:kind=>notify(kind==='invite'?'新しいグループ招待があります。':'新着メッセージがあります。'),
   board:{readSnapshot:()=>withCompany(bridge.readSnapshot()),readMemos:()=>memoBridge.readSnapshot(),subscribe:fn=>bridge.subscribe(current=>fn(withCompany(current))),
    canReadRecord,findPlace,
    closeMessagingDraft(){
     const form=$('#editForm');
     if(form?.dataset.messagingSource!=='true')return;
     if(!busy){closePanel(true,false);return;}
     form.dataset.messagingInvalidated='true';
     form.inert=true;
     form.style.visibility='hidden';
    },
    openBusinessDraft(draft,scope){
     const current=bridge.readSnapshot(),kind={task:'tasks',schedule:'events'}[draft?.kind];
     if(!kind||companyId()!==scope?.roomId||draft.source?.roomId!==companyId()||current.connectionMode!=='remote-online')return false;
     closeOriginSettings();closeCreateMenu();closeSearch();
     panelShow(kind,null,true,{title:draft.title,desc:draft.description??draft.memo,date:selectedDay});
     const form=$('#editForm');
     if(!form||form.dataset.kind!==kind||form.dataset.id)return false;
     form.dataset.messagingSource='true';
     return true;
    },
    openRecord(ref,scope){if(!canReadRecord(ref,scope))return false;closeOriginSettings();closeCreateMenu();closeSearch();panelShow(recordKind[ref.type],ref.recordId,false);return panelOpen&&panelKind===recordKind[ref.type]&&panelId===ref.recordId;}
   }
  });
 }).catch(()=>notify('\u30e1\u30c3\u30bb\u30fc\u30b8\u6a5f\u80fd\u3092\u8d77\u52d5\u3067\u304d\u307e\u305b\u3093\u3067\u3057\u305f\u3002'));
}
// Subscriptions can arrive during Japanese IME composition. Defer only the
// presentation refresh until compositionend (which already renders the final
// committed query); always ingest the canonical snapshot immediately.
function refreshFromCanonical(){
 const identity=String(snapshot.roomId||'')+'\u0000'+String(snapshot.currentUser||'');
 if(identity!==originMemoIdentityV660){
   originMemoIdentityV660=identity;
   originStickyMemoModeV659=originMemoReadV660();
 }
 const sr=$('#searchResults'),active=mount.activeElement;
 const open=!sr.hidden&&$('#originSearchInput').value.trim()&&!searchComposing;
 const selectedHit=active?.dataset?.action==='search-open'
   ?{kind:active.dataset.kind,id:active.dataset.id}:null;
 const selectedKind=active?.dataset?.action==='search-kind'?active.dataset.value:null;
 const selectedAll=active?.dataset?.action==='search-all';
 syncSnapshot();
 syncOriginSharedControls();
 if(taskComposing||memoComposing||scheduleComposing||todoComposing)return;
 render();
 if(open){
   renderSearch($('#originSearchInput').value);
   const buttons=Array.from(sr.querySelectorAll('button'));
   const target=selectedHit?buttons.find(button=>button.dataset.action==='search-open'
     &&button.dataset.kind===selectedHit.kind&&button.dataset.id===selectedHit.id)
     :selectedKind?buttons.find(button=>button.dataset.action==='search-kind'&&button.dataset.value===selectedKind)
     :selectedAll?sr.querySelector('[data-action="search-all"]'):null;
   if(selectedHit||selectedKind||selectedAll)(target||$('#originSearchInput')).focus({preventScroll:true});
 }
}
// 小窓を開いている間に一覧が描き直されると、開いたボタンが作り直されて戻り先を失う。
// 小窓が閉じても操作位置がどこにもないときだけ、同じ役割のボタンへ戻す。
let originOpenerKey='';
const originControlKey=node=>node?.dataset?.action?JSON.stringify(Object.entries(node.dataset).sort()):'';
$('#workspace').addEventListener('focusin',event=>{originOpenerKey=originControlKey(event.target.closest('[data-action]'))});
mount.addEventListener('close',()=>{
 const wanted=originOpenerKey;if(!wanted)return;
 setTimeout(()=>{
  if(mount.activeElement||mount.querySelector('dialog[open]'))return;
  [...$('#workspace').querySelectorAll('[data-action]')].find(node=>originControlKey(node)===wanted)?.focus({preventScroll:true});
 });
},true);
// 画面を開いたまま日付が変わったら、今日の日付を進めて描き直す。
function rollOriginDay(){
 const today=key(new Date());if(today===base)return;
 if(selectedDay===base)selectedDay=today;
 base=today;
 // 詳細や編集を開いている間は、閉じたあとの描き直しに任せる。
 if(!panelOpen)refreshFromCanonical();
}
setInterval(rollOriginDay,60000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)rollOriginDay()});
bridge.subscribe(s=>{snapshot=s;refreshFromCanonical()});
bridge.subscribe(()=>originProjects.documents.onData());
memoBridge?.subscribe?.(items=>{memoItems=items;refreshFromCanonical()});
window.addEventListener('workboard:task-starts-changed',refreshFromCanonical);
window.WorkBoardTaskWatch.subscribe(refreshTaskWatch);
originWorkLogs.paintTimer();
let originWorkflowRenderPending=false;
for(const event of ['workflow-v150-update','workflow-v152-update'])window.addEventListener(event,()=>{
 if(originWorkflowRenderPending)return;
 originWorkflowRenderPending=true;
 queueMicrotask(()=>{originWorkflowRenderPending=false;restoreOriginTaskView();originInboxUpdateBadge();if($('#originInboxDialog')?.open)renderOriginInbox();
  // Own saved-view notifications do not change task records; avoid replacing
  // the DOM after the anchored layout/sort operation has already rendered.
  if(originTaskViewSaving&&event==='workflow-v150-update')return;
  if(['today','tools','tasks'].includes(view)||(view==='project'&&!originProjects.isHeld()))render();});
});
$('#originInboxDialog').addEventListener('cancel',e=>{e.preventDefault();closeOriginInbox()});
$('#originInboxDialog').addEventListener('click',e=>{if(e.target===$('#originInboxDialog'))closeOriginInbox()});
mount.addEventListener('click',e=>{
 const target=e.target;
 if(!target.closest('.origin-header-settings'))closeOriginSettings();
 if(!target.closest('#createMenu,#createBtn'))closeCreateMenu();
 const memoChoice=target.closest('[data-memo-nav-mode],[data-memo-header-mode]');
 if(memoChoice){
  const next=memoChoice.dataset.memoNavMode||memoChoice.dataset.memoHeaderMode;
  if(next==='personal'||next==='business')return openOriginMemos(next);
 }
 const route=target.closest('[data-route]');if(route){handleRoute(route.dataset.route);return}
 const action=target.closest('[data-action]');if(action){if(['todo-check','bulk-toggle','task-check','task-reason','task-done-memo'].includes(action.dataset.action))return;handleAction(action,e);return}
 if(!target.closest('#searchbox'))closeSearch();
 if(target.id==='overlay')closePanel();
});
mount.addEventListener('change',e=>{
 if(e.target.id==='originInboxReadFilter'){originInboxReadFilter=['all','unread','read'].includes(e.target.value)?e.target.value:'all';originInboxLimit=40;renderOriginInbox();return}
 if(originComments.change(e.target))return;

 if(e.target.closest?.('#editForm')){
   const form=e.target.closest('#editForm');
   if(form.dataset.kind==='events'){syncOriginBatchFields(form);invalidateOriginBatchReview(form);}
   if(form.dataset.kind==='tasks'){syncOriginRecurrenceFields(form);originProjects.syncEditor(form,e.target);if(e.target.name==='category')originCategoryStyle.insert(form);}
   reconcileOriginFieldError(e.target.closest('#editForm'),e.target);
   updateOriginDraftState();
 }
  const t=e.target;
  if(t.id==='originDateJump'){if(/^\d{4}-\d{2}-\d{2}$/.test(t.value)){selectedDay=t.value;render()}return}
 if(t.id==='originScheduleAssignee'){scheduleAssignee=t.value;scheduleSearchLimit=30;render();return}
 if(t.id==='originScheduleCategory'){scheduleCategory=t.value;scheduleSearchLimit=30;render();return}
 if(t.id==='originScheduleFrom'||t.id==='originScheduleTo'){
  const date=/^\d{4}-\d{2}-\d{2}$/.test(t.value)?t.value:'';
  if(t.id==='originScheduleFrom')scheduleDateFrom=date;else scheduleDateTo=date;
  scheduleSearchLimit=30;render();return;
 }
 if(t.id==='originScheduleSort'){
  if(!['upcoming','newest','oldest'].includes(t.value))return;
  scheduleSearchSort=t.value;scheduleSearchLimit=30;render();return;
 }
 if(t.id==='originFullSearchSort'){originFullSearchSort=['relevance','title'].includes(t.value)?t.value:'relevance';originFullSearchLimit=30;render();$('#originFullSearchSort')?.focus({preventScroll:true});return}
 if(t.id==='originMemoSort'){memoSort=['updated','title','category'].includes(t.value)?t.value:'updated';memoVisibleLimit=MEMO_RENDER_BATCH;render();return}
 if(t.id==='groupSelect'){
  if(!ORIGIN_TASK_GROUPS.some(([id])=>id===t.value)||taskGrouping===t.value)return;
  return renderOriginTaskViewKeepingAnchor(()=>{
   taskGrouping=t.value;
   taskVisibleLimits.clear();selectedBulk.clear();
  },{resetToTop:true});
 }
 if(t.id==='originBulkStatus'){
  bulkStatusTarget=t.value;
  const apply=$('#workspace [data-action="bulk-status-apply"]');
  if(apply)apply.disabled=!bulkStatusTarget;
  return;
 }
 if(t.id==='originTaskSort'){
  if(!ORIGIN_SORT_FIELDS.some(([key])=>key===t.value)||taskSortMode===t.value)return;
  return renderOriginTaskViewKeepingAnchor(()=>{
   taskSortMode=t.value;
   if(taskSortSecondary===taskSortMode)taskSortSecondary='none';
   taskVisibleLimits.clear();selectedBulk.clear();
  },{resetToTop:true});
 }
 if(t.id==='originTaskSortDirection'){
  if(!['asc','desc'].includes(t.value)||t.value===taskSortDirection)return;
  return renderOriginTaskViewKeepingAnchor(()=>{taskSortDirection=t.value;taskVisibleLimits.clear();selectedBulk.clear()},{resetToTop:true});
 }
 if(t.id==='originTaskSortSecondary'){
  if(t.value===taskSortMode||!(t.value==='none'||ORIGIN_SORT_FIELDS.some(([key])=>key===t.value))||t.value===taskSortSecondary)return;
  return renderOriginTaskViewKeepingAnchor(()=>{taskSortSecondary=t.value;taskVisibleLimits.clear();selectedBulk.clear()},{resetToTop:true});
 }
 if(t.id==='originTaskSecondaryDirection'){
  if(!['asc','desc'].includes(t.value)||t.value===taskSecondaryDirection||taskSortSecondary==='none')return;
  return renderOriginTaskViewKeepingAnchor(()=>{taskSecondaryDirection=t.value;taskVisibleLimits.clear();selectedBulk.clear()},{resetToTop:true});
 }
  if(t.dataset.action==='task-inline-status'){updateOriginInlineStatus(t);return}
 if(t.dataset.action==='task-check'){taskCheckToggle(t);return}
 if(t.dataset.action==='task-reason'){void changeOriginDoneReason(t);return}
 if(t.dataset.action==='task-done-memo'){void changeOriginDoneMemo(t);return}
 if(t.dataset.action==='todo-check'){originPhone.finish(t,()=>toggleTodo(t.dataset.id));return}
 if(t.dataset.action==='bulk-toggle'){
  if(t.checked&&!selectedBulk.has(t.dataset.id)&&selectedBulk.size>=ORIGIN_BULK_MAX_ITEMS){
   t.checked=false;
   notify('一括選択は200件までです。表示条件を絞ってください。');return;
  }
  // Rebuilding the bulk toolbar changes the space above this row.
  // Preserve its viewport position as well as its keyboard focus.
  const anchor=captureOriginTaskRowAction(t.dataset.id,t);
  if(originTaskListWriteState==='error')setOriginTaskListWriteFeedback('idle');
  if(t.checked)selectedBulk.add(t.dataset.id);else selectedBulk.delete(t.dataset.id);
  render();restoreOriginTaskRowAction(anchor);return;
 }
});
mount.addEventListener('focusin',e=>{
 if(!$('#originSettingsPanel').hidden&&!e.target.closest('.origin-header-settings'))closeOriginSettings();
});
mount.addEventListener('focusout',e=>{
 const disclosure='#createMenu,#createBtn';
 if(e.target.closest(disclosure)&&!e.relatedTarget?.closest?.(disclosure))closeCreateMenu();
});
mount.addEventListener('input',e=>{if(e.target.id==='originInboxSearch'&&!e.isComposing){originInboxQuery=e.target.value;originInboxLimit=40;renderOriginInbox()}});
mount.addEventListener('compositionstart',e=>{
 if(e.target.id==='originScheduleSearch')scheduleComposing=true;
 if(e.target.id==='originMemoQuery')memoComposing=true;
 if(e.target.id==='originTaskQuery')taskComposing=true;
 if(e.target.id==='originTodoQuery')todoComposing=true;
 if(e.target.id==='originFullSearchInput')originFullSearchComposing=true;
});
mount.addEventListener('compositionend',e=>{
 if(e.target.id==='originInboxSearch'){originInboxQuery=e.target.value;originInboxLimit=40;renderOriginInbox();return}
 if(e.target.id==='originScheduleSearch'){scheduleComposing=false;updateScheduleSearch(e.target)}
 if(e.target.id==='originMemoQuery'){memoComposing=false;updateMemoQuery(e.target)}
 if(e.target.id==='originTaskQuery'){taskComposing=false;updateTaskQuery(e.target)}
 if(e.target.id==='originTodoQuery'){todoComposing=false;updateTodoQuery(e.target)}
 if(e.target.id==='originFullSearchInput'){originFullSearchComposing=false;updateOriginFullSearchQuery(e.target)}
});
function updateScheduleSearch(input){
 const start=input.selectionStart,end=input.selectionEnd;
 scheduleQuery=input.value;scheduleSearchLimit=30;render();
 const next=$('#originScheduleSearch');
 if(next){next.focus({preventScroll:true});if(start!==null)next.setSelectionRange(start,end)}
}
function updateTodoQuery(input){
 const start=input.selectionStart,end=input.selectionEnd;
 todoQuery=input.value;todoPendingLimit=TODO_RENDER_BATCH;todoCompletedLimit=TODO_RENDER_BATCH;render();
 const next=$('#originTodoQuery');
 if(next){next.focus({preventScroll:true});if(start!==null)next.setSelectionRange(start,end)}
}
function updateMemoQuery(input){
 const start=input.selectionStart,end=input.selectionEnd;
 memoQuery=input.value;memoVisibleLimit=MEMO_RENDER_BATCH;render();
 const next=$('#originMemoQuery');
 if(next){next.focus({preventScroll:true});if(start!==null)next.setSelectionRange(start,end)}
}
function updateTaskQuery(input){
 const start=input.selectionStart,end=input.selectionEnd,query=input.value;
 const apply=()=>{taskQuery=query;taskSearchOpen=true;taskVisibleLimits.clear();selectedBulk.clear()};
 // The anchor-preserving path already announces a scope reset. Only the
 // direct, visible-input path needs its own announcement.
 if(originTaskFocusIsVisible(input)){
  const released=selectedBulk.size;
  apply();notifyOriginTaskSelectionReleased(released);render();
 }else renderOriginTaskViewKeepingAnchor(apply,{filterChange:true});
 const next=$('#originTaskQuery');
 if(next){next.focus({preventScroll:true});if(start!==null)next.setSelectionRange(start,end)}
}
mount.addEventListener('focusin',e=>{
  if(e.target.closest?.('#sheet')&&phone())requestAnimationFrame(syncOriginEditorViewport);
 });
 mount.addEventListener('focusout',e=>{
  if(e.target.closest?.('#sheet')&&phone())requestAnimationFrame(syncOriginEditorViewport);
 });
 const sharedToast=document.getElementById('toast');
 if(sharedToast&&typeof ResizeObserver==='function')new ResizeObserver(syncOriginSharedToastSpace).observe(sharedToast);
 window.visualViewport?.addEventListener('resize',syncOriginEditorViewport);
 window.visualViewport?.addEventListener('scroll',syncOriginEditorViewport);
 window.addEventListener('resize',syncOriginEditorViewport);
 // Switching between mobile/desktop rebuilds only the relevant calendar markup.
 window.addEventListener('resize',()=>{
   if(view==='calendar'&&(window.innerWidth<=770)!==calendarRenderedMobile)render();
 });
 mount.addEventListener('change',e=>{
  const form=e.target.form;
  if(form?.id!=='editForm'||form.dataset.kind!=='events'||!['startAt','endAt'].includes(e.target.name))return;
  if(e.target.name==='startAt')keepOriginScheduleDuration(form,e.target);
  reconcileOriginFieldError(form,e.target);updateOriginDraftState();
 });
 mount.addEventListener('invalid',e=>{
 const form=e.target?.form;
 if(form?.id!=='editForm'||!e.target.matches?.('input,select,textarea'))return;
 e.preventDefault();
 hideOriginSaveRecovery();
 if(form.querySelector('#originFieldError'))return;
 const message=e.target.validity.valueMissing?(e.target.name==='title'?'件名・タイトルを入力してください。':'必須項目を入力してください。'):
   e.target.validity.tooLong?'入力文字数が上限を超えています。':'入力内容を確認してください。';
 const region=form.querySelector('#originEditorError');
 if(region){region.hidden=false;region.textContent=message}
 markOriginInvalidField(form,e.target.name,message);
},true);
mount.addEventListener('input',e=>{
 if(originWorkLogs.input(e.target)||originWorkload.input(e.target))return;
 if(e.target.dataset.managementDraft){originManagementDrafts[e.target.dataset.managementDraft]=e.target.value;return;}
 if(e.target.id==='originToolQuery'&&!e.isComposing){originToolQuery=e.target.value;originToolLimit=60;render();return;}

 if(e.target.id==='originTodoQuery'){
   if(!e.isComposing&&!todoComposing)updateTodoQuery(e.target);
   return;
 }
 if(e.target.id==='originFullSearchInput'){
   if(!e.isComposing&&!originFullSearchComposing)updateOriginFullSearchQuery(e.target);
   return;
 }
 if(e.target.id==='originTaskQuery'){
   if(!e.isComposing&&!taskComposing)updateTaskQuery(e.target);
   return;
 }
 if(e.target.id==='originMemoQuery'){
   if(!e.isComposing&&!memoComposing)updateMemoQuery(e.target);
   return;
 }
 if(e.target.id==='originScheduleSearch'){
   if(!e.isComposing&&!scheduleComposing)updateScheduleSearch(e.target);
   return;
 }
 if(e.target.matches('[data-form="quick-todo"] [name="title"]'))quickTodoDraft=e.target.value;
 const f=e.target.form;
 if(f?.id==='editForm'&&f.dataset.kind==='tasks'&&!f.querySelector('#originFieldError')){const message=f.querySelector('#originTaskError');if(message)message.hidden=true;}
 if(f?.id==='editForm'){
  reconcileOriginFieldError(f,e.target);
  if(!f.querySelector('#originFieldError')){
   const error=f.querySelector('#originEditorError');if(error)error.hidden=true;
  }
  updateOriginDraftState();
 }
  if(f?.id==='editForm'&&f.dataset.kind==='events'){
   invalidateOriginBatchReview(f);
   const msg=f.querySelector('#originScheduleError');if(msg)msg.hidden=true;
 }
});
mount.addEventListener('submit',e=>{const form=e.target;
 if(form.matches('.comment-form')){e.preventDefault();void submitOriginComment(form);return}
 if(form.matches('[data-form="quick-todo"]')){e.preventDefault();const inp=form.querySelector('[name="title"]');const title=inp.value;quickTodo(title);return}
 if(form.id==='loadHoursForm'){e.preventDefault();void originWorkload.submit(form);return}
 if(form.id==='workLogForm'){e.preventDefault();void originWorkLogs.submit(form);return}
 if(form.id==='editForm'){e.preventDefault();saveForm(form);return}
});
$('#originColorSelect').addEventListener('change',e=>{
 if(window.WorkBoardColorThemes?.select(e.target.value))selectOriginColorMode();
 else{notify('カラー設定を読み込めませんでした。画面を再読み込みしてください。');syncOriginColorTheme()}
});
new MutationObserver(selectOriginColorMode).observe(document.documentElement,{attributes:true,attributeFilter:['data-wb-color-theme']});
$('#originSearchInput').addEventListener('input',e=>{
 if(!searchComposing&&!e.isComposing)renderSearch(e.target.value);
});
$('#originSearchInput').addEventListener('focus',e=>{
 if(!panelOpen)renderSearch(e.target.value);
});
$('#originSearchInput').addEventListener('compositionstart',()=>{searchComposing=true});
$('#originSearchInput').addEventListener('compositionend',e=>{
 searchComposing=false;renderSearch(e.target.value);
});
// Detail-only swipe browsing: leave editing, native scrolling and controls untouched.
let detailSwipeStart=null;
mount.addEventListener('touchstart',e=>{
 detailSwipeStart=null;
 if(!panelOpen||panelMode!=='detail'||window.innerWidth>770||e.touches.length!==1)return;
 const target=e.target;
 const body=$('#sheet .sheet-body');
 if(!(target instanceof Element)||!body?.contains(target))return;
 if(target.closest('button,a,input,select,textarea,label,[role="button"],[role="link"],[contenteditable],.origin-detail-controls'))return;
 // Horizontally scrollable content takes precedence over record navigation.
 for(let el=target;el&&el!==body;el=el.parentElement){
   if(el.scrollWidth>el.clientWidth+6)return;
 }
 const touch=e.touches[0];
 detailSwipeStart={identifier:touch.identifier,x:touch.clientX,y:touch.clientY,
   at:Date.now(),kind:panelKind,id:panelId};
},{passive:true});
mount.addEventListener('touchend',e=>{
 const start=detailSwipeStart;detailSwipeStart=null;
 if(!start||!panelOpen||panelMode!=='detail'||window.innerWidth>770
   ||panelKind!==start.kind||panelId!==start.id||Date.now()-start.at>900)return;
 const touch=Array.from(e.changedTouches).find(item=>item.identifier===start.identifier);
 if(!touch)return;
 const dx=touch.clientX-start.x,dy=touch.clientY-start.y;
 if(Math.abs(dx)<85||Math.abs(dx)<=Math.abs(dy)*1.5||Math.abs(dy)>65)return;
 if(window.getSelection?.()?.toString().trim())return;
 navigateDetail(dx>0?-1:1);
},{passive:true});
mount.addEventListener('touchcancel',()=>{detailSwipeStart=null},{passive:true});
mount.addEventListener('keydown',e=>{
 if(e.target.closest?.('.origin-message-host'))return;
 // Let the browser close an IME candidate menu without closing the editor.
 if(e.isComposing)return;
 const inboxDialog=$('#originInboxDialog');
 if(inboxDialog?.open){
  const tab=e.target.closest?.('[data-action="origin-inbox-section"]');
  if(tab&&['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){
   e.preventDefault();
   const tabs=Array.from(inboxDialog.querySelectorAll('[data-action="origin-inbox-section"]'));
   const next=e.key==='Home'?tabs[0]:e.key==='End'?tabs[tabs.length-1]:
     tabs[(tabs.indexOf(tab)+(e.key==='ArrowRight'?1:tabs.length-1))%tabs.length];
   next?.click();next?.focus({preventScroll:true});return;
  }
  if(e.key==='Escape'){e.preventDefault();closeOriginInbox();return}
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();return}
  if(e.key==='Tab'){
   const focusables=Array.from(inboxDialog.querySelectorAll('button:not([disabled]),input:not([disabled]),select:not([disabled])')).filter(node=>node.getClientRects().length);
   const first=focusables[0],last=focusables[focusables.length-1];
   if(first&&((e.shiftKey&&mount.activeElement===first)||(!e.shiftKey&&mount.activeElement===last))){
    e.preventDefault();(e.shiftKey?last:first).focus();return;
   }
  }
  return;
 }
 if(e.key==='Escape'&&closeSideNav(true)){e.preventDefault();return}
 if(e.key==='Escape'&&!$('#createMenu').hidden){
   e.preventDefault();closeCreateMenu(Boolean(e.target.closest?.('#createMenu,#createBtn')));return;
 }
 if(e.key==='Escape'&&!$('#originSettingsPanel').hidden){e.preventDefault();closeOriginSettings(true);return}
 if(panelOpen){
   // Prevent global search from stealing focus from an open modal.
   if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();return}
   if(handleOriginModalKeys(e))return;
 }
 if(e.key==='Escape'&&!e.isComposing&&!panelOpen&&e.target.closest?.('.origin-memo-nav')&&dismissOriginMemoNav()){
   e.preventDefault();return;
 }
 if(e.key==='Enter'&&!e.isComposing&&!e.altKey&&!e.ctrlKey&&!e.metaKey&&!e.repeat){
   const matchKind={originTaskQuery:'tasks',originMemoQuery:'memos',
    originScheduleSearch:'events',originTodoQuery:'todos'}[e.target.id];
   if(matchKind){e.preventDefault();focusOriginFirstResult(matchKind);return;}
 }
 const input=$('#originSearchInput'),results=$('#searchResults');
 const hit=e.target.closest?.('.search-hit'),inResults=results.contains(e.target);
 if(!panelOpen&&(e.target===input||inResults)){
   if(e.key==='Escape'){
     if(!e.isComposing)dismissOriginMemoNav();
     e.preventDefault();input.focus({preventScroll:true});closeSearch(true);return;
   }
   if(!results.hidden){
     const hits=Array.from(results.querySelectorAll('.search-hit'));
     if(e.key==='ArrowDown'&&(e.target===input||hit)){
       if(hits.length){e.preventDefault();focusSearchResult(hits[Math.min(hit?hits.indexOf(hit)+1:0,hits.length-1)])}
       return;
     }
     if(e.key==='ArrowUp'&&(e.target===input||hit)){
       e.preventDefault();const previous=hit?hits[hits.indexOf(hit)-1]:null;
       if(previous)focusSearchResult(previous);else input.focus({preventScroll:true});return;
     }
     if(e.key==='Enter'&&e.target===input&&input.value.trim()&&hits.length){
       e.preventDefault();hits[0].click();return;
     }
   }
 }
 if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){
   e.preventDefault();input.focus();input.select();
   renderSearch(input.value);
   return;
 }
 if(e.key==='Escape'){
   if(!e.isComposing&&!panelOpen)dismissOriginMemoNav();
   closeSearch();
 }
});
// お知らせの「開く」は、Origin表示中はこの画面の詳細で開く。
window.addEventListener('workboard:open-reminder',e=>{
 e.preventDefault();
 const kind=e.detail.kind==='schedule'?'events':'tasks',id=String(e.detail.id);
 closeOriginSettings();closeCreateMenu();closeSearch();
 const place={intake:originIntake,bulletin:originBulletin,apply:originApply}[e.detail.kind];
 if(place){place.show();e.detail.opened=view===e.detail.kind;return}
 if(e.detail.kind==='due'){
  openOriginDueTasks(id);e.detail.opened=view==='tasks';return;
 }
 panelShow(kind,id,false);
 e.detail.opened=panelOpen&&panelKind===kind&&panelId===id;
 if(!findItem(kind,id))notify('この項目は見つかりません。削除された可能性があります。');
});
// Hover can open the desktop chooser when focus is on the page rather than
// in Origin. Dismiss it without intercepting keys used by other displays.
document.addEventListener('keydown',e=>{
 if(e.key!=='Escape'||e.isComposing||e.defaultPrevented||e.composedPath().includes(host))return;
 // 右下のお知らせを閉じた後など、どこも選ばれていないときも、開いている詳細を閉じられるようにする。
 if(!panelOpen)dismissOriginMemoNav();
 else if(e.target===document.body)handleOriginModalKeys(e);
});
})();

    document.documentElement.dataset.modernOriginReady='true';
    window.dispatchEvent(new Event('workboard:display-ready'));
  };
  if(window.WORK_BOARD_ASSETS_READY)activate();
  else window.addEventListener('workboard:assets-ready',activate,{once:true});
  document.addEventListener('DOMContentLoaded',activate,{once:true});
  window.addEventListener('workboard:canonical-bridge-ready',activate,{once:true});
})();
