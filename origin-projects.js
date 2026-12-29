// プロジェクトの画面（ホーム、タスク、ボード、ガント、マイルストーン、資料、設定）と、左メニューの一覧。
// ガントチャートは、タスク画面の「ガントチャート」でも同じものを使う（taskGantt）。
// 計算は project-core.js、保存は app.js の project.* / task.plan が受け持つ。
(function installOriginProjects(root) {
  'use strict';
  const core = root.WorkBoardProjectCore;
  if (!core || !root.WorkBoardOriginProjectSetup || root.WorkBoardOriginProjects) return;

  const ALL = 'all', LIST_STEP = 100, BOARD_STEP = 40, DONE_CARDS = 10, UPDATES = 12, PLAN_LIMIT = 200;
  const SCALES = Object.freeze({ day: ['日', 30], week: ['週', 12], month: ['月', 5] });
  const GROUPS = Object.freeze({ milestone: 'マイルストーン', assignee: '担当者', status: '状態', project: 'プロジェクト', none: 'まとめない' });
  const TASK_GROUPS = Object.freeze(['project', 'assignee', 'status', 'none']), GANTT_VIEW_KEY = 'workBoardGanttView';
  const TABS = Object.freeze([['home', 'ホーム', 'home'], ['tasks', 'タスク', 'tasks'], ['board', 'ボード', 'board'], ['gantt', 'ガントチャート', 'gantt'],
    ['milestones', 'マイルストーン', 'flag'], ['links', '資料', 'link'], ['settings', '設定', 'settings']]);
  const ERRORS = Object.freeze({
    busy: '保存処理中です。完了してから操作してください。',
    'permission-denied': '編集する権限がないため、保存できませんでした。',
    'network-or-read-failure': '通信を確認できないため、保存できませんでした。',
    'write-not-available': '共同データに接続していないため、保存できませんでした。',
    'revision-or-relation-mismatch': '他の端末の更新と重なったため、保存しませんでした。最新の内容を確認して、もう一度操作してください。',
    'invalid-input': '保存できない値があります。日付の前後と入力内容を確認してください。',
    'project-in-use': 'タスクが残っているため削除できません。タスクを移すか、アーカイブしてください。',
    'status-required': '使えなくなる状態のタスクがあります。移す先の状態を選んで、もう一度保存してください。',
    'too-many': `状態の移し替えは、一度に${PLAN_LIMIT}件までです。先にタスクの一覧でまとめて状態を変えてください。`,
    'not-found': '対象が見つかりません。他の端末で削除された可能性があります。'
  });

  const css = `
:host{--p-indigo:#535fd0;--p-teal:#1f857d;--p-green:#3f8a45;--p-amber:#a0730f;--p-orange:#c0652a;--p-rose:#bf4668;--p-purple:#8a55c2;--p-slate:#66748a}
:host([data-theme="dark"]){--p-indigo:#8e97f0;--p-teal:#4db3a8;--p-green:#74b878;--p-amber:#d3a849;--p-orange:#e08e58;--p-rose:#e37f9b;--p-purple:#b78ae6;--p-slate:#98a5b8}
.project-dot{flex:none;display:inline-block;width:10px;height:10px;border-radius:3px;background:var(--p,var(--p-slate))}
.project-view{display:grid;grid-template-columns:minmax(0,1fr);gap:18px}
.project-view h2,.project-view h3,.project-view p,.project-view dl,.project-view dd,.project-view ul,.project-view ol{margin:0}
.project-view h2{font-size:17px}.project-view h3{font-size:15px}
.project-title{display:flex;align-items:center;gap:11px}
.project-title .project-dot{width:15px;height:15px;border-radius:5px}
.project-tabs{display:flex;gap:2px;overflow-x:auto;scrollbar-width:none;border-bottom:1px solid var(--line)}
.project-tabs button{flex:none;display:flex;align-items:center;gap:7px;min-height:46px;padding:8px 13px;border:0;border-bottom:3px solid transparent;background:transparent;color:var(--ink-soft);font-size:14px;font-weight:650;white-space:nowrap}
.project-tabs button:hover{color:var(--ink);background:var(--hover)}
.project-tabs button[aria-current=page]{border-color:var(--accent);color:var(--accent-dark)}
.project-tabs button:focus-visible{outline-offset:-3px}
.project-panel{padding:20px 22px;border:1px solid var(--line);border-radius:12px;background:var(--paper);min-width:0}
.project-panel-head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 14px;margin-bottom:14px}
.project-home{display:grid;grid-template-columns:minmax(0,1.6fr) minmax(280px,1fr);gap:18px;align-items:start}
.project-stack{display:grid;gap:18px;min-width:0}
.project-view .project-numbers{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));border-bottom:1px solid var(--line);margin-bottom:16px;padding-bottom:14px}
.project-numbers dt{font-size:12px;color:var(--muted)}
.project-numbers dd{margin-top:3px;font-size:25px;line-height:1.25;font-variant-numeric:tabular-nums}
.project-numbers dd.is-late{color:var(--red)}
.project-meter{height:10px;border-radius:5px;overflow:hidden;background:var(--line);display:flex}
.project-meter i{display:block;height:100%;background:var(--p,var(--accent))}
.project-note{font-size:13px;line-height:1.7;color:var(--muted)}
.project-feed{list-style:none;padding:0;display:grid}
.project-feed button{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:2px 12px;width:100%;padding:12px 6px;border:0;border-bottom:1px solid var(--line-soft);background:transparent;color:var(--ink);text-align:left}
.project-feed li:last-child button{border-bottom:0}
.project-feed button:hover{background:var(--hover)}
.project-feed strong{font-size:14px;line-height:1.5;overflow-wrap:anywhere}
.project-feed small{font-size:12px;color:var(--muted);line-height:1.6;overflow-wrap:anywhere}
.project-feed time{font-size:12px;color:var(--muted);white-space:nowrap}
.project-number{flex:none;white-space:nowrap;color:var(--muted);font-size:12px;font-weight:600;font-variant-numeric:tabular-nums;margin-right:6px}
.project-milestones{display:grid;gap:15px;list-style:none;padding:0}
.project-milestones>li{min-width:0}
.project-line{display:flex;align-items:baseline;justify-content:space-between;gap:10px;margin-bottom:6px;font-size:13px}
.project-line strong{font-size:14px;overflow-wrap:anywhere}
.project-line .project-open{width:auto;min-height:36px;padding:4px 0}
.project-line>span{flex:none;color:var(--muted);font-variant-numeric:tabular-nums}
.project-line>span.is-late{color:var(--red);font-weight:700}
.project-bar{display:flex;flex-wrap:wrap;align-items:center;gap:9px}
.project-bar select,.project-bar input[type=search],.project-form input:not([type=radio]),.project-form textarea,.project-form select{min-height:44px;padding:8px 11px;border:1px solid var(--line);border-radius:9px;background:var(--paper);color:var(--ink);font-size:14px;min-width:0;max-width:100%}
.project-bar input[type=search]{flex:1 1 180px}
.project-bar .project-count{margin-left:auto;font-size:13px;color:var(--muted)}
.project-segment{display:inline-flex;border:1px solid var(--line);border-radius:9px;overflow:hidden}
.project-segment button{min-height:42px;min-width:44px;padding:7px 13px;border:0;background:var(--paper);color:var(--ink-soft);font-size:13px}
.project-segment button+button{border-left:1px solid var(--line)}
.project-segment button[aria-pressed=true]{background:var(--accent-bg);color:var(--accent-dark);font-weight:750}
.project-segment button:focus-visible{outline-offset:-3px}
.project-selection{display:flex;flex-wrap:wrap;align-items:center;gap:9px;padding:10px 13px;border:1px solid var(--accent);border-radius:11px;background:var(--accent-bg);font-size:13px}
.project-table{width:100%;border-collapse:collapse;font-size:13px}
.project-table th{padding:9px 10px;border-bottom:1px solid var(--line);text-align:left;font-size:12px;font-weight:650;color:var(--muted);white-space:nowrap}
.project-table td{padding:0 10px;height:50px;border-bottom:1px solid var(--line-soft);vertical-align:middle}
.project-table tbody tr:last-child td{border-bottom:0}
.project-table tbody tr:hover{background:var(--hover)}
.project-table .is-check{width:44px;padding:0}
.project-check{display:grid;place-items:center;width:44px;height:44px}
.project-check input{width:18px;height:18px;margin:0}
.project-table .is-name{min-width:190px}
.project-open{display:block;width:100%;min-height:44px;padding:8px 0;border:0;background:transparent;color:var(--ink);font-size:14px;font-weight:650;text-align:left;line-height:1.5;overflow-wrap:anywhere}
.project-open:hover{color:var(--accent-dark);text-decoration:underline;text-underline-offset:3px}
.project-table .is-child .project-open{font-weight:550}
.project-table .is-name>div{display:flex;align-items:center;gap:4px;padding-left:calc(var(--depth,0)*24px)}
.project-table .is-name .project-open{flex:1;min-width:0}
.tree-fold{flex:none;display:grid;place-items:center;width:32px;height:42px;padding:0;border:0;border-radius:7px;background:transparent;color:var(--ink-soft)}
.tree-fold svg{transition:transform .16s}
.tree-fold[aria-expanded=false] svg{transform:rotate(-90deg)}
.tree-fold:hover{background:var(--hover);color:var(--accent-dark)}
.project-card-parent{display:block;margin-bottom:2px;font-size:12px;line-height:1.5;color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.project-table td.is-nowrap{white-space:nowrap}
.project-late{color:var(--red);font-weight:700}
.project-tablebox{overflow-x:auto}
.project-lanes{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(196px,1fr);gap:12px;overflow-x:auto;padding-bottom:10px;align-items:start}
.project-lane{border-radius:12px;background:color-mix(in srgb,var(--ink) 4%,var(--bg));padding:6px 8px 10px;min-width:0}
.project-lane.is-over{outline:2px solid var(--accent);outline-offset:-2px}
.project-lane header{display:flex;align-items:center;justify-content:space-between;gap:6px;min-height:44px;padding:0 2px 0 6px;font-size:14px}
.project-lane header small{color:var(--muted);font-size:13px;margin-left:7px;font-weight:600}
.project-lane header button{display:grid;place-items:center;width:44px;height:40px;border:0;border-radius:8px;background:transparent;color:var(--ink-soft)}
.project-lane header button:hover{background:var(--paper)}
.project-cards{display:grid;gap:8px;min-height:40px}
.project-card{padding:10px 12px;border:1px solid var(--line);border-radius:10px;background:var(--paper);display:grid;gap:7px;min-width:0}
.project-card[draggable=true]{cursor:grab}
.project-card.is-dragging{opacity:.45}
.project-card .project-open{min-height:0;padding:2px 0}
.project-card-meta{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;font-size:12px;color:var(--muted)}
.project-card select{margin:-4px -7px -4px auto;max-width:100%;min-height:36px;padding:4px 6px;border:1px solid transparent;border-radius:7px;background:transparent;color:var(--ink-soft);font-size:12px}
.project-card select:hover{border-color:var(--line);background:var(--bg)}
.project-more{width:100%;margin-top:8px}
.gantt{--day:30px;--name:270px;position:relative;overflow:auto;max-height:max(340px,calc(100dvh - 290px));border:1px solid var(--line);border-radius:12px;background:var(--paper);overscroll-behavior-x:contain}
.gantt-body{position:relative;width:calc(var(--name) + var(--days)*var(--day));min-width:100%}
.gantt-head{position:sticky;top:0;z-index:6;display:flex;height:52px;border-bottom:1px solid var(--line);background:var(--paper)}
.gantt-name{position:sticky;left:0;z-index:4;flex:none;width:var(--name);display:flex;align-items:center;gap:8px;min-width:0;padding:0 8px 0 14px;border-right:1px solid var(--line);background:var(--paper);font-size:13px}
.gantt-head .gantt-name{z-index:7;color:var(--muted);font-size:12px}
.gantt-scale{position:relative;flex:1}
.gantt-scale span{position:absolute;white-space:nowrap;font-size:11px;color:var(--muted);font-variant-numeric:tabular-nums}
.gantt-scale .is-month{top:5px;padding-left:6px;font-size:12px;font-weight:700;color:var(--ink-soft)}
.gantt-scale .is-tick{top:29px;width:var(--day);text-align:center}
.gantt-scale .is-week{top:29px;padding-left:4px;border-left:1px solid var(--line)}
.gantt-scale .is-today{color:var(--accent-dark);font-weight:800}
.gantt-under{position:absolute;inset:52px 0 0 var(--name);pointer-events:none}
.gantt-under i{position:absolute;top:0;bottom:0;width:var(--day);background:color-mix(in srgb,var(--ink) 4%,transparent)}
.gantt-under b{position:absolute;top:0;bottom:0;width:2px;background:var(--accent);opacity:.65}
.gantt-row{position:relative;display:flex;height:42px;border-bottom:1px solid var(--line-soft)}
.gantt-row .gantt-name [data-action=open]{flex:1;min-width:0;height:42px;padding:0;border:0;background:transparent;color:var(--ink);font-size:13px;text-align:left;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.gantt-row .gantt-name [data-action=open]:hover{color:var(--accent-dark);text-decoration:underline}
.gantt-row .gantt-name [data-action=open]:focus-visible{outline-offset:-3px}
.gantt-done{flex:none;display:inline-flex;align-items:center;justify-content:center;min-width:46px;height:30px;padding:0 9px;border:1px solid transparent;border-radius:7px;background:var(--accent-bg);color:var(--accent-dark);font-size:12px;font-weight:650;cursor:pointer}
.gantt-done:hover{border-color:var(--accent)}
.gantt-row.is-child .gantt-name{padding-left:calc(14px + var(--depth)*20px)}
.gantt-row small{flex:none;font-size:11px;color:var(--muted)}
.gantt-group{height:38px}
.gantt-group .gantt-name{font-weight:750}
.gantt-group .gantt-name span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.gantt-group .gantt-name,.gantt-group{background:color-mix(in srgb,var(--ink) 3%,var(--paper))}
.gantt-track{position:relative;flex:1}
.gantt-due{position:absolute;top:12px;width:13px;height:13px;margin-left:-7px;transform:rotate(45deg);border-radius:2px;background:var(--ink-soft)}
.project-step .step-result{display:flex;flex-wrap:wrap;gap:4px 22px;margin:9px 0 0;font-size:13px}
.step-result div{display:flex;gap:8px}.step-result dt{color:var(--muted)}.step-result dd{margin:0;font-weight:650}
.step-left{margin:0;padding:0;list-style:none;border:1px solid var(--line);border-radius:9px}
.step-left li{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 6px;padding:7px 12px;border-bottom:1px solid var(--line-soft);font-size:13px}
.step-left li:last-child{border-bottom:0}.step-left small{margin-left:auto;color:var(--muted);font-size:12px}
.project-form h3{margin:0;font-size:16px}
.gantt-notes{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.gantt-notes p{flex:1 1 200px;margin:0;color:var(--muted);font-size:13px}
.gantt-notes strong,.gantt-sign,.gantt-mark,.gantt-alerts{color:var(--red)}
.gantt-notes svg,.gantt-sign svg,.gantt-mark svg,.gantt-alerts svg{display:inline-block;margin-right:3px;vertical-align:-2px}
.gantt-notes button{min-height:38px}
.gantt-notes [aria-pressed=true]{border-color:var(--accent);background:var(--accent-bg);color:var(--accent-dark)}
.gantt-sign{margin-right:4px}
.gantt-mark{margin-right:7px;font-weight:700}
.gantt-row small.gantt-alerts{color:var(--red);font-weight:700;white-space:nowrap}
.gantt-span{position:absolute;top:17px;height:3px;border-radius:2px;background:var(--ink-soft);opacity:.45}
.gantt-task{position:absolute;top:9px;height:24px;min-width:8px;padding:0;border:0;border-radius:6px;background:var(--p,var(--accent));touch-action:none;cursor:grab}
.gantt-task.is-done{opacity:.42}
.gantt-task.is-late{box-shadow:inset 0 0 0 2px var(--red)}
.gantt-task.is-point{border-radius:12px}
.gantt-task.is-moving{cursor:grabbing;box-shadow:0 0 0 2px var(--paper),0 0 0 4px var(--accent);z-index:3}
.gantt-task[data-fixed]{cursor:pointer}
.gantt-task i{position:absolute;top:0;bottom:0;width:10px;cursor:ew-resize}
.gantt-task i:first-child{left:-3px}.gantt-task i:last-of-type{right:-3px}
.gantt-label{position:absolute;top:12px;padding-left:9px;font-size:12px;line-height:18px;white-space:nowrap;color:var(--ink-soft);pointer-events:none}
.gantt-ask{display:flex;flex-wrap:wrap;align-items:center;gap:9px;padding:12px 15px;border:1px solid var(--accent);border-radius:11px;background:var(--accent-bg);font-size:14px}
.gantt-undated{list-style:none;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:0 18px}
.gantt-undated li{border-bottom:1px solid var(--line-soft)}
.project-steps{display:grid;gap:14px;list-style:none;padding:0}
.project-step{padding:18px 20px;border:1px solid var(--line);border-radius:12px;background:var(--paper);display:grid;gap:12px}
.project-step.is-done{background:transparent}
.project-actions{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.project-form{display:grid;gap:15px;max-width:640px}
.project-form label,.project-form fieldset{display:grid;gap:6px;margin:0;padding:0;border:0;min-width:0;font-size:13px;font-weight:650;color:var(--ink-soft)}
.project-form legend{padding:0;margin-bottom:6px}
.project-form textarea{min-height:110px;line-height:1.7;resize:vertical;font-family:inherit}
.project-form .project-pair{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:15px}
.project-error{color:var(--red);font-size:13px;font-weight:650}
.project-colors{display:flex;flex-wrap:wrap;gap:6px}
.project-form .project-colors label{display:flex;align-items:center;gap:7px;min-height:44px;padding:6px 12px;border:1px solid var(--line);border-radius:9px;cursor:pointer}
.project-colors label:has(:checked){border-color:var(--accent);background:var(--accent-bg);color:var(--accent-dark)}
.project-colors input{position:absolute;opacity:0;width:1px;height:1px}
.project-colors label:has(:focus-visible){outline:2px solid var(--accent);outline-offset:2px}
.project-links{list-style:none;padding:0}
.project-links li{display:flex;align-items:center;gap:10px;border-bottom:1px solid var(--line-soft)}
.project-links a{flex:1;min-width:0;display:grid;gap:2px;padding:12px 4px;color:var(--ink);text-decoration:none}
.project-links a:hover strong{color:var(--accent-dark);text-decoration:underline}
.project-links strong{font-size:14px;overflow-wrap:anywhere}
.project-links small{color:var(--muted);font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.project-danger{color:var(--red)}
.burndown{--plan:#c0702f;--actual:#535fd0;position:relative;max-width:820px}
:host([data-theme="dark"]) .burndown{--plan:#c9803f;--actual:#7f89ee}
.burndown svg{display:block;width:100%;height:auto;overflow:visible}
.burndown text{font-size:11px;fill:var(--muted)}
.burndown .is-ideal{stroke:var(--muted);stroke-dasharray:4 4;stroke-width:1.5;fill:none}
.burndown .is-plan{stroke:var(--plan);stroke-width:2;fill:none}
.burndown .is-actual{stroke:var(--actual);stroke-width:2.5;fill:none}
.burndown-legend{display:flex;flex-wrap:wrap;gap:6px 18px;margin-bottom:8px;font-size:12px;color:var(--ink-soft)}
.burndown-legend span{display:flex;align-items:center;gap:7px}
.burndown-legend i{width:18px;border-top:3px solid var(--line-color)}
.burndown-legend i.is-dash{border-top-style:dashed;border-top-width:2px}
.burndown-tip{position:absolute;top:4px;z-index:2;padding:8px 11px;border:1px solid var(--line);border-radius:9px;background:var(--paper);box-shadow:0 8px 22px rgba(20,31,60,.16);font-size:12px;line-height:1.6;pointer-events:none;white-space:nowrap}
.burndown details{margin-top:8px;font-size:13px}
.project-stored{margin-top:12px}
.project-feed.is-nested{margin-left:18px;border-left:2px solid var(--line-soft);padding-left:8px}
.burndown summary,.project-stored summary{min-height:44px;display:flex;align-items:center;color:var(--accent-dark);cursor:pointer}
.burndown-table{max-height:260px;overflow:auto}
@media(min-width:1200px){.heading-meta .project-chooser{display:none}}
@media(max-width:1050px){.project-home{grid-template-columns:minmax(0,1fr)}}
@media(max-width:770px){
 .project-tabs button svg{display:none}.project-tabs button{padding:8px 11px}
 .project-panel{padding:16px 14px}
 .project-view .project-numbers{grid-template-columns:repeat(2,minmax(0,1fr));gap:12px 0}
 .project-bar select{flex:1 1 130px}
 .project-lanes{grid-auto-columns:min(270px,78vw);scroll-snap-type:x proximity}
 .project-lane{scroll-snap-align:start}
 .gantt{--name:164px;max-height:max(320px,calc(100dvh - 250px))}
 .gantt-name{padding-left:9px}.gantt-row.is-child .gantt-name{padding-left:calc(9px + var(--depth)*11px)}
 .gantt-name .tree-fold{width:26px}
 .gantt-row .gantt-name small:not(.gantt-alerts){display:none}
 .gantt-notes p{flex-basis:100%}
 .gantt-row:not(.gantt-group) .gantt-name{padding-right:0;gap:2px}
 .gantt-done{min-width:44px;height:42px;padding:0;border:solid transparent;border-width:6px 3px;border-radius:12px;background-clip:padding-box}
 .project-table,.project-table tbody,.project-table tr{display:block}
 .project-table thead{display:none}
 .project-table tr{position:relative;border-bottom:1px solid var(--line-soft);padding:6px 6px 10px 46px}
 .project-table tbody tr:last-child{border-bottom:0}
 .project-table td{height:auto;border:0;padding:0}
 .project-table .is-check{position:absolute;left:0;top:6px}
 .project-table .is-child{padding-left:calc(46px + var(--depth)*16px)}
 .project-table .is-name>div{padding-left:0}
 .project-table td:not(.is-check):not(.is-name){display:inline-block;margin-right:14px;font-size:12px;line-height:1.9;color:var(--ink-soft)}
 .project-table td.project-late:not(.is-check):not(.is-name){color:var(--red)}
 .project-table td[data-label]:not(:empty)::before{content:attr(data-label) "：";font-weight:400;color:var(--muted)}
 .project-table td:empty{display:none!important}
}
@media(max-width:380px){.search-results{left:-46px!important;right:auto!important;width:calc(100% + 46px)!important;max-width:none!important;min-width:0!important}}
@media(prefers-reduced-motion:reduce){.side-nav{transition:none!important}}
`;

  function create({ mount, esc, icon, notify, dateLabel, dateControl, attachDates, today, getData, getSnapshot, dispatch, setStatus, openView, refresh, isActive, isTaskGantt, sideChanged, inboxLink, copySection, holidayName, deviceDrafts, files, copyLink, newTask, onDocuments, exportCalendar }) {
    let selected = ALL, tab = 'home', creating = false, dragging = null, pendingMove = null, keyMove = null, linked = false;
    // 注意のあるものだけに絞っているか。shown は、いま表に出ている内容（印刷に使う）。
    let alertOnly = false, shown = null;
    let limit = LIST_STEP, formError = '', editMilestone = '', closing = '', chosenMilestone = '';
    // たたんだ親タスク。一覧とガントチャートで同じものを使う。
    const folded = new Set();
    const filters = { query: '', state: 'open', assignee: '', milestone: '', scope: '' };
    const picked = new Set(), openLanes = new Set(), drafts = Object.create(null), ganttScroll = Object.create(null);
    const view = { group: 'milestone', taskGroup: 'project', scale: 'day', ...savedGantt() };
    // 表示中のガントごとに、スクロール位置を分けて覚える。
    const ganttKey = () => isTaskGantt() ? 'task-view' : selected;
    // ガントの目盛りとまとめ方は、この端末だけの表示設定として残す。
    function savedGantt() {
      try {
        const saved = JSON.parse(root.localStorage.getItem(GANTT_VIEW_KEY)) || {};
        return { ...(SCALES[saved.scale] ? { scale: saved.scale } : {}), ...(TASK_GROUPS.includes(saved.taskGroup) ? { taskGroup: saved.taskGroup } : {}) };
      } catch { return {}; }
    }
    function saveGantt() {
      try { root.localStorage.setItem(GANTT_VIEW_KEY, JSON.stringify({ scale: view.scale, taskGroup: view.taskGroup })); } catch { /* 保存できない端末でも、表示はそのまま続ける。 */ }
    }

    const projects = () => getSnapshot().projects || [];
    const current = () => selected === ALL ? null : projects().find(project => project.id === selected) || null;
    const canEdit = () => getSnapshot().canEdit !== false;
    const inScope = task => selected === ALL || task.projectId === selected;
    const scoped = () => getData().tasks.filter(inScope);
    const projectOf = task => projects().find(project => project.id === task.projectId);
    const colorOf = project => `--p:var(--p-${project?.color || 'slate'})`;
    const dot = project => `<i class="project-dot" style="${colorOf(project)}"></i>`;
    const number = task => task.number ? `<span class="project-number">#${task.number}</span>` : '';
    const option = (value, label, chosen) => `<option value="${esc(value)}" ${value === chosen ? 'selected' : ''}>${esc(label)}</option>`;
    const late = task => !task.completed && task.due && task.due < today();
    const short = date => date ? `${Number(date.slice(5, 7))}/${Number(date.slice(8))}` : '';
    const period = item => item.startDate || item.dueDate ? `${short(item.startDate)}〜${short(item.dueDate)}` : '期間なし';
    const amount = value => String(Math.round(value * 100) / 100);
    const meter = (percent, label) => `<div class="project-meter" role="img" aria-label="${esc(label)} ${percent}%"><i style="width:${percent}%"></i></div>`;
    const open = (task, label = esc(task.title)) => `<button type="button" class="project-open" data-action="open" data-kind="tasks" data-id="${esc(task.id)}">${label}</button>`;
    const addButton = (label, extra = '', style = 'secondary-button') => canEdit() ? `<button type="button" class="${style}" data-action="new" data-kind="tasks" ${extra}>${icon('plus', 16)} ${label}</button>` : '';

    async function write(command, label) {
      const { roomId, currentUser } = getSnapshot();
      const result = await dispatch({ ...command, ownerRoom: roomId, ownerUser: currentUser });
      if (result?.ok) { if (label) notify(label); return result; }
      if (result?.error !== 'cancelled') notify(ERRORS[result?.error] || '保存できませんでした。時間をおいて、もう一度操作してください。');
      return null;
    }

    const statusesOf = task => { const list = core.taskStatuses(getSnapshot(), task.projectId); return list.includes(task.status) ? list : [task.status, ...list]; };
    const parentOf = task => getData().tasks.find(item => item.id === task.parentId);
    const fold = (task, children) => children ? `<button type="button" class="tree-fold" data-action="project-fold" data-id="${esc(task.id)}" aria-expanded="${!folded.has(task.id)}" aria-label="${esc(task.title)}の子タスク${children}件" title="${folded.has(task.id) ? '子タスクを表示' : '子タスクをたたむ'}">${icon('chevron', 15)}</button>` : '';
    const print = root.WorkBoardOriginGanttPrint.create({ mount, esc, dateControl, attachDates, isRest: date => isRest(date), today, roomName: () => getSnapshot().roomName || '業務管理ボード' });
    const links = root.WorkBoardOriginTaskLinks.create({ mount, esc, notify, getData, getSnapshot, dispatch });
    const setup = root.WorkBoardOriginProjectSetup.create({ mount, esc, icon, dateControl, getData, getSnapshot, write, refresh });

    const documents = root.WorkBoardOriginDocuments.create({ copyLink, mount, esc, icon, notify, confirm: message => root.confirm(message), drafts: deviceDrafts, today, dateLabel, getProject: current, getProjects: projects, getTasks: () => getData().tasks, files, canWork: canEdit, refresh, onLoaded: () => onDocuments(),
      isActive: () => isActive() && !creating && tab === 'links' && Boolean(current()), openProject: id => show(id, 'links'), newTask, linksMarkup: () => linksMarkup(), linkCount: () => current().links.length });

    const privacy = { inside: Boolean(root.WorkBoardProjectPrivacy?.inside()), ...root.WorkBoardOriginProjectPrivacy.create({ mount, esc, notify, getSnapshot,
      refresh: () => { sideChanged(); if (isActive() && (creating || tab === 'settings')) refresh(); }, isShown: () => isActive() && (creating || tab === 'settings') }) };

    // ---- 左メニュー --------------------------------------------------------
    let opening = privacy.takeOpening();
    function sideMarkup(activeView) {
      if (opening && projects().length) { opening = false; setTimeout(() => show(projects()[0].id, 'home')); }
      const active = projects().filter(project => !project.archived), tasks = getData().tasks;
      const count = id => tasks.filter(task => !task.completed && (id === ALL || task.projectId === id)).length;
      const isOpen = id => activeView === 'project' && !creating && selected === id;
      const row = (id, label, mark) => `<button type="button" class="side-link" data-action="project-open" data-id="${esc(id)}" ${isOpen(id) ? 'aria-current="page"' : ''}>${mark}<span title="${esc(label)}">${esc(label)}</span><small aria-label="未完了${count(id)}件">${count(id)}</small></button>`;
      return `${privacy.inside ? privacy.sideMarkup() : ''}${inboxLink(activeView)}
<button type="button" class="side-link side-rail" data-action="project-open" data-id="${esc(selected)}" ${activeView === 'project' ? 'aria-current="page"' : ''}>${icon('folder', 19)}<span>プロジェクト</span></button>
<div class="side-heading"><span>プロジェクト</span>${canEdit() && !privacy.inside ? `<button type="button" data-action="project-new" title="新しいプロジェクト" aria-label="新しいプロジェクト">${icon('plus', 17)}</button>` : ''}</div>
<div class="side-list">${row(ALL, '全体', icon('layers', 17))}${active.map(project => row(project.id, project.name, dot(project))).join('')}${privacy.inside ? '' : privacy.sideMarkup()}</div>`;
    }

    // ---- 画面全体 ----------------------------------------------------------
    function render() {
      if (creating) return newMarkup();
      if (selected !== ALL && !current()) selected = ALL;
      const project = current();
      if (!project && ['milestones', 'links', 'settings'].includes(tab)) tab = 'home';
      const tabs = TABS.filter(([id]) => project || !['milestones', 'links', 'settings'].includes(id));
      const chooser = `<select data-project-change="project" class="select-small" aria-label="表示するプロジェクト">${option(ALL, '全体', selected)}${projects().map(item => option(item.id, item.name + (item.archived ? '（アーカイブ）' : ''), selected)).join('')}</select>`;
      const bodies = { home: homeMarkup, tasks: tasksMarkup, board: boardMarkup, gantt: ganttMarkup, milestones: milestonesMarkup, links: documents.markup, settings: settingsMarkup };
      return `<div class="page-heading"><div><h1 class="project-title">${dot(project)}${esc(project?.name || 'すべてのタスク')}</h1></div><div class="heading-meta"><span class="project-chooser">${chooser}</span>${addButton('タスクを追加', '', 'origin-page-primary')}</div></div>
<div class="project-view"><nav class="project-tabs" aria-label="プロジェクトの表示" data-origin-scroll-key="project-tabs">${tabs.map(([id, label, glyph]) => `<button type="button" data-action="project-tab" data-value="${id}" ${tab === id ? 'aria-current="page"' : ''}>${icon(glyph, 17)}${label}</button>`).join('')}</nav>
${project?.archived ? '<p class="project-note">このプロジェクトはアーカイブ中です。左の一覧には出ません。設定から戻せます。</p>' : ''}${bodies[tab]()}</div>`;
    }

    // ---- ホーム ------------------------------------------------------------
    function homeMarkup() {
      const tasks = scoped(), project = current(), sum = core.progress(tasks, today());
      if (!tasks.length && project) return `<section class="project-panel"><h2>最初のタスクを追加しましょう</h2><p class="project-note" style="margin:8px 0 14px">${project.description ? esc(project.description) : 'タスクに期限と担当者を入れると、ここに進み具合と最近の動きが表示されます。'}</p><div class="project-actions">${addButton('タスクを追加', '', 'primary-button')}${canEdit() ? `<button type="button" class="secondary-button" data-action="project-tab" data-value="milestones">${icon('flag', 16)} マイルストーンを決める</button>` : ''}</div></section>`;
      const updates = tasks.filter(task => task.updatedAt).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, UPDATES);
      const feed = updates.map(task => {
        const at = new Date(task.updatedAt), day = core.dayOf(task.updatedAt), time = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
        return `<li><button type="button" data-action="open" data-kind="tasks" data-id="${esc(task.id)}"><strong>${number(task)}${esc(task.title)}</strong><time>${day === today() ? '今日 ' + time : short(day) + ' ' + time}</time><small>${selected === ALL && projectOf(task) ? `${dot(projectOf(task))} ${esc(projectOf(task).name)}・` : ''}${esc(task.updatedBy || '不明')}：${esc(task.changeSummary || task.changeLabel || '登録・更新しました')}</small></button></li>`;
      }).join('');
      const late = tasks.filter(task => !task.completed && task.due && task.due < today()).sort((a, b) => a.due.localeCompare(b.due)).slice(0, 5);
      const hours = sum.estimate || sum.actual ? `<p class="project-note" style="margin-top:12px">予定 ${amount(sum.estimate)}時間・実績 ${amount(sum.actual)}時間</p>` : '';
      const list = project ? core.milestoneList(project).filter(item => !item.done).slice(0, 5).map(item => {
        const part = core.progress(tasks.filter(task => task.milestoneId === item.id), today()), over = item.dueDate && item.dueDate < today();
        return `<li style="${colorOf(project)}"><div class="project-line"><strong>${esc(item.name)}</strong><span class="${over ? 'is-late' : ''}">${item.dueDate ? short(item.dueDate) + 'まで' : '期限なし'}・${part.done}/${part.total}件</span></div>${meter(part.percent, item.name)}</li>`;
      }).join('') : projects().filter(item => !item.archived).map(item => {
        const part = core.progress(tasks.filter(task => task.projectId === item.id), today());
        return `<li style="${colorOf(item)}"><div class="project-line"><button type="button" class="project-open" data-action="project-open" data-id="${esc(item.id)}">${esc(item.name)}</button><span>${part.done}/${part.total}件</span></div>${meter(part.percent, item.name)}</li>`;
      }).join('');
      const stored = project ? [] : projects().filter(item => item.archived);
      return `<div class="project-home"><section class="project-panel"><div class="project-panel-head"><h2>最近の更新</h2></div>${feed ? `<ol class="project-feed">${feed}</ol>` : '<p class="project-note">まだ更新はありません。</p>'}</section>
<div class="project-stack"><section class="project-panel" style="${colorOf(project)}"><div class="project-panel-head"><h2>進み具合</h2></div><dl class="project-numbers"><div><dt>未完了</dt><dd>${sum.open}</dd></div><div><dt>完了</dt><dd>${sum.done}</dd></div><div><dt>期限切れ</dt><dd class="${sum.overdue ? 'is-late' : ''}">${sum.overdue}</dd></div><div><dt>7日以内</dt><dd>${sum.dueSoon}</dd></div></dl><div class="project-line"><strong>完了 ${sum.percent}%</strong><span>${sum.done}/${sum.total}件</span></div>${meter(sum.percent, '完了')}${hours}</section>
${late.length ? `<section class="project-panel"><div class="project-panel-head"><h2>期限が過ぎているタスク</h2></div><ol class="project-feed">${late.map(task => `<li><button type="button" data-action="open" data-kind="tasks" data-id="${esc(task.id)}"><strong>${esc(task.title)}</strong><time class="project-late">${short(task.due)}</time><small>${esc(task.assignee || '担当者なし')}・${esc(task.status)}</small></button></li>`).join('')}</ol></section>` : ''}
<section class="project-panel"><div class="project-panel-head"><h2>${project ? 'マイルストーン' : 'プロジェクト'}</h2>${canEdit() ? (project ? `<button type="button" class="text-button" data-action="project-tab" data-value="milestones">管理する</button>` : `<button type="button" class="text-button" data-action="project-new">追加する</button>`) : ''}</div>${list ? `<ul class="project-milestones">${list}</ul>` : `<p class="project-note">${project ? '区切りとなる時期と目標を決めると、進み具合を段階ごとに確認できます。' : '仕事のまとまりごとにプロジェクトを作ると、進み具合を並べて確認できます。'}</p>`}${stored.length ? `<details class="project-stored"><summary>アーカイブ済み（${stored.length}件）</summary>${stored.map(item => `<button type="button" class="project-open" data-action="project-open" data-id="${esc(item.id)}">${dot(item)} ${esc(item.name)}</button>`).join('')}</details>` : ''}</section>
${project?.description ? `<section class="project-panel"><div class="project-panel-head"><h2>説明</h2></div><p class="project-note" style="white-space:pre-wrap;color:var(--ink-soft)">${esc(project.description)}</p></section>` : ''}</div></div>`;
    }

    // ---- 絞り込み（タスク・ボード・ガントで共通）---------------------------
    function filtered({ ignoreState = false } = {}) {
      const matches = root.WorkBoardSearchText.matcher(filters.query);
      return scoped().filter(task => (ignoreState || filters.state === 'all' || task.completed === (filters.state === 'done'))
        && (!filters.assignee || (task.assignee || '') === filters.assignee)
        && (!filters.milestone || (filters.milestone === 'none' ? !task.milestoneId : task.milestoneId === filters.milestone))
        && (!filters.scope || !task.projectId)
        && matches(`#${task.number}`, task.title, task.desc, task.category, task.tags, task.fieldWords));
    }
    function filterBar({ state = true, extra = '' } = {}) {
      const project = current(), people = [...new Set(scoped().map(task => task.assignee).filter(Boolean))].sort((a, b) => a === '自分' ? -1 : b === '自分' ? 1 : a.localeCompare(b, 'ja'));
      return `<div class="project-bar"><input type="search" id="projectQuery" data-project-input="query" value="${esc(filters.query)}" placeholder="番号や件名で絞り込む" aria-label="番号や件名で絞り込む">
${state ? `<select id="projectState" data-project-change="state" aria-label="完了区分">${option('open', '未完了', filters.state)}${option('done', '完了のみ', filters.state)}${option('all', 'すべて', filters.state)}</select>` : ''}
<select id="projectAssignee" data-project-change="assignee" aria-label="担当者">${option('', '担当者：全員', filters.assignee)}${people.map(name => option(name, name, filters.assignee)).join('')}</select>
${project ? `<select id="projectMilestone" data-project-change="milestone" aria-label="マイルストーン">${option('', 'マイルストーン：すべて', filters.milestone)}${core.milestoneList(project).map(item => option(item.id, item.name, filters.milestone)).join('')}${option('none', 'マイルストーンなし', filters.milestone)}</select>`
    : `<select id="projectScope" data-project-change="scope" aria-label="プロジェクトの有無">${option('', 'すべてのプロジェクト', filters.scope)}${option('none', 'プロジェクトなしだけ', filters.scope)}</select>`}${extra}</div>`;
    }

    // ---- タスク ------------------------------------------------------------
    function tasksMarkup() {
      return `${filterBar()}<div id="projectTaskList" class="project-stack">${taskList()}</div>`;
    }
    function taskList() {
      const tasks = filtered(), tree = core.buildTree(tasks), project = current();
      const compare = (a, b) => (a.due || '9999').localeCompare(b.due || '9999') || (a.number || 1e9) - (b.number || 1e9);
      const rows = tree.rowsOf(tree.roots, compare, folded);
      for (const id of picked) if (!tasks.some(task => task.id === id)) picked.delete(id);
      const milestoneOf = task => projectOf(task)?.milestones[task.milestoneId]?.name || '';
      const editable = canEdit(), hasHours = tasks.some(task => task.estimate || task.actual);
      if (!rows.length) return `<section class="project-panel"><p class="project-note">条件に合うタスクはありません。</p></section>`;
      const body = rows.slice(0, limit).map(({ task, depth, children }) => `<tr class="${depth ? 'is-child' : ''}" style="--depth:${depth}">
<td class="is-check">${editable ? `<label class="project-check"><input type="checkbox" data-project-pick="${esc(task.id)}" ${picked.has(task.id) ? 'checked' : ''} aria-label="${esc(task.title)}を選択"></label>` : ''}</td>
<td class="is-name"><div>${fold(task, children)}${open(task, `${number(task)}${esc(task.title)}`)}</div></td>
<td class="is-nowrap" data-label="状態">${esc(task.status)}</td><td class="is-nowrap" data-label="担当">${esc(task.assignee || '')}</td>
<td data-label="${project ? 'マイルストーン' : 'プロジェクト'}">${project ? esc(milestoneOf(task)) : projectOf(task) ? `<span class="is-nowrap">${dot(projectOf(task))} ${esc(projectOf(task).name)}</span>` : ''}</td>
<td class="is-nowrap" data-label="開始">${short(task.startDate)}</td><td class="is-nowrap ${late(task) ? 'project-late' : ''}" data-label="期限">${short(task.due)}${late(task) ? '（超過）' : ''}</td>
${hasHours ? `<td class="is-nowrap" data-label="予定/実績">${task.estimate || task.actual ? `${amount(task.estimate) === '0' ? '—' : amount(task.estimate)} / ${amount(task.actual)}h` : ''}</td>` : ''}</tr>`).join('');
      return `${picked.size ? selectionBar() : ''}<section class="project-panel" style="padding:6px 8px"><div class="project-tablebox"><table class="project-table"><thead><tr><th class="is-check">${editable ? `<label class="project-check"><input type="checkbox" data-project-pick-all ${rows.slice(0, limit).every(({ task }) => picked.has(task.id)) ? 'checked' : ''} aria-label="表示中のタスクをすべて選択"></label>` : ''}</th><th>件名</th><th>状態</th><th>担当</th><th>${project ? 'マイルストーン' : 'プロジェクト'}</th><th>開始</th><th>期限</th>${hasHours ? '<th>予定/実績</th>' : ''}</tr></thead><tbody>${body}</tbody></table></div>
${rows.length > limit ? `<button type="button" class="secondary-button project-more" data-action="project-more">さらに表示（残り${rows.length - limit}件）</button>` : ''}</section><p class="project-note">${rows.length}件を表示${tasks.length > rows.length ? `（たたんでいる子タスク${tasks.length - rows.length}件）` : ''}</p>`;
    }
    function selectionBar() {
      const target = projects().find(project => project.id === (drafts.move?.projectId || (selected === ALL ? '' : selected)));
      return `<div class="project-selection project-bar" role="group" aria-label="選択したタスクの操作"><strong>${picked.size}件を選択中</strong>
<select id="projectMove" data-project-move="projectId" aria-label="移動先のプロジェクト">${option('', 'プロジェクト：変えない', drafts.move?.projectId || '')}${projects().filter(project => !project.archived).map(project => option(project.id, project.name, drafts.move?.projectId || '')).join('')}${option('none', 'プロジェクトから外す', drafts.move?.projectId || '')}</select>
${target ? `<select id="projectMoveMilestone" data-project-move="milestoneId" aria-label="マイルストーン">${option('', 'マイルストーン：変えない', drafts.move?.milestoneId || '')}${core.milestoneList(target).map(item => option(item.id, item.name, drafts.move?.milestoneId || '')).join('')}${option('none', 'マイルストーンから外す', drafts.move?.milestoneId || '')}</select>` : ''}
<button type="button" class="primary-button" data-action="project-move">所属を変更</button><button type="button" class="secondary-button" data-action="bulk-edit">担当・期限などを変更</button><button type="button" class="secondary-button" data-action="bulk-done">まとめて完了</button><button type="button" class="text-button" data-action="project-unpick">選択を解除</button></div>`;
    }
    async function movePicked() {
      const move = drafts.move || {}, patch = {};
      if (move.projectId) patch.projectId = move.projectId === 'none' ? '' : move.projectId;
      if (move.milestoneId) patch.milestoneId = move.milestoneId === 'none' ? '' : move.milestoneId;
      if (!Object.keys(patch).length) { notify('変更する項目を選んでください。'); return; }
      const items = scoped().filter(task => picked.has(task.id));
      if (items.length > PLAN_LIMIT) { notify(`一度に変更できるのは${PLAN_LIMIT}件までです。`); return; }
      const result = await write({ type: 'task.plan', items: items.map(task => ({ id: task.id, revision: Number(task.revision), patch })) }, `${items.length}件の所属を変更しました`);
      if (result) { picked.clear(); delete drafts.move; refresh(); }
    }

    // ---- ボード ----------------------------------------------------------
    function boardMarkup() {
      return `${filterBar({ state: false })}<div id="projectTaskList">${lanes()}</div>`;
    }
    function lanes() {
      const tasks = filtered({ ignoreState: true }), project = current(), editable = canEdit();
      // プロジェクトの一覧に無い状態のタスクも、列を足して必ず表示する。
      const base = project ? core.taskStatuses(getSnapshot(), project.id) : getSnapshot().statuses, used = [...new Set(tasks.map(task => task.status))].filter(name => !base.includes(name));
      const statuses = [...base.filter(name => name !== core.DONE_STATUS), ...used, core.DONE_STATUS];
      const mark = name => project?.statuses.length ? dot({ color: core.statusColor(project, name) }) + ' ' : '';
      return `<div class="project-lanes" data-origin-scroll-key="project-lanes">${statuses.map(status => {
        const all = tasks.filter(task => task.status === status), done = all.some(task => task.completed);
        const sorted = done ? all.sort((a, b) => (b.completedAt || b.updatedAt) - (a.completedAt || a.updatedAt)) : all.sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999') || (a.number || 1e9) - (b.number || 1e9));
        const max = openLanes.has(status) ? Infinity : done ? DONE_CARDS : BOARD_STEP;
        return `<section class="project-lane" data-lane="${esc(status)}" aria-label="${esc(status)} ${all.length}件"><header><h3>${mark(status)}${esc(status)}<small>${all.length}</small></h3>${editable && !done ? `<button type="button" data-action="new" data-kind="tasks" data-status="${esc(status)}" aria-label="「${esc(status)}」にタスクを追加">${icon('plus', 17)}</button>` : ''}</header><div class="project-cards">${sorted.slice(0, max).map(task => `<article class="project-card" data-card="${esc(task.id)}" ${editable ? 'draggable="true"' : ''}>${parentOf(task) ? `<small class="project-card-parent" title="${esc(parentOf(task).title)}">${esc(parentOf(task).title)}</small>` : ''}${open(task, `${number(task)}${esc(task.title)}`)}<div class="project-card-meta">${selected === ALL && projectOf(task) ? `<span>${dot(projectOf(task))} ${esc(projectOf(task).name)}</span>` : ''}<span>${esc(task.assignee || '担当者なし')}</span>${task.due ? `<span class="${late(task) ? 'project-late' : ''}">${short(task.due)}${late(task) ? '（超過）' : ''}</span>` : ''}${['緊急', '高'].includes(task.priority) ? `<span class="project-late">${esc(task.priority)}</span>` : ''}${task.checklist.length ? `<span>${task.checklist.filter(item => item.done).length}/${task.checklist.length}</span>` : ''}${editable ? `<select data-project-status="${esc(task.id)}" aria-label="${esc(task.title)}の状態">${statusesOf(task).map(name => option(name, name, status)).join('')}</select>` : ''}</div></article>`).join('')}</div>${sorted.length > max ? `<button type="button" class="text-button project-more" data-action="project-lane" data-value="${esc(status)}">さらに${sorted.length - max}件</button>` : ''}</section>`;
      }).join('')}</div>`;
    }

    // ---- ガント ------------------------------------------------------------
    const ganttTools = (groups, chosen) => `<select id="projectGroup" data-project-change="group" aria-label="まとめ方">${groups.map(id => option(id, `まとめ方：${GROUPS[id]}`, chosen)).join('')}</select><div class="project-segment" role="group" aria-label="目盛り">${Object.entries(SCALES).map(([id, [label]]) => `<button type="button" data-action="project-scale" data-value="${id}" aria-pressed="${view.scale === id}">${label}</button>`).join('')}</div>`;
    function ganttMarkup() {
      const groups = selected === ALL ? TASK_GROUPS : ['milestone', ...TASK_GROUPS.filter(id => id !== 'project')];
      if (!groups.includes(view.group)) view.group = groups[0];
      return `${filterBar({ extra: ganttTools(groups, view.group) })}<div id="projectTaskList" class="project-stack">${projectChart()}</div>`;
    }
    const projectChart = () => chart(filtered(), view.group, current());
    // タスク画面用。絞り込みはタスク画面が受け持ち、渡されたタスクだけを描く。
    const taskGantt = Object.freeze({
      tools: () => ganttTools(TASK_GROUPS, view.taskGroup),
      markup: tasks => `<div class="project-stack">${chart(tasks, view.taskGroup, null)}</div>`
    });
    const isRest = date => [0, 6].includes(new Date(date + 'T00:00:00Z').getUTCDay()) || Boolean(holidayName(date));
    const marksOf = task => core.ganttMarks(task, { today: today(), isRest, firstStatus: core.taskStatuses(getSnapshot(), task.projectId)[0], before: links.before(task.id) });
    const markWords = marks => marks.map(mark => `<span class="gantt-mark">${icon('alert', 12)}${core.MARKS[mark]}</span>`).join('');
    function chart(tasks, group, project) {
      const every = tasks.filter(task => core.barRange(task)), undated = alertOnly ? [] : tasks.filter(task => !core.barRange(task));
      const marks = new Map(every.map(task => [task.id, marksOf(task)])), marked = every.filter(task => marks.get(task.id).length);
      if (!marked.length) alertOnly = false;
      const dated = alertOnly ? marked : every;
      shown = null;
      const ask = pendingMove ? moveQuestion(pendingMove) : '';
      const rest = undated.length ? `<section class="project-panel"><h3>期限が未定のタスク（${undated.length}件）</h3><p class="project-note" style="margin:4px 0 6px">期限を入れると、上の表に表示されます。</p><ul class="gantt-undated">${undated.slice(0, 60).map(task => `<li>${open(task, `${number(task)}${esc(task.title)}`)}</li>`).join('')}</ul>${undated.length > 60 ? `<p class="project-note">ほか${undated.length - 60}件は、タスクの一覧で確認できます。</p>` : ''}</section>` : '';
      if (!dated.length) return `<section class="project-panel"><p class="project-note">期限のあるタスクがまだありません。タスクに開始日と期限を入れると、予定の長さが棒で表示されます。</p></section>${rest}`;
      const totals = Object.entries(core.MARKS).map(([mark, label]) => [label, marked.filter(task => marks.get(task.id).includes(mark)).length]).filter(([, count]) => count);
      const notes = `<div class="gantt-notes"><p role="status">${marked.length ? `<strong>${icon('alert', 15)} 注意 ${marked.length}件</strong> ${totals.map(([label, count]) => `${label} ${count}`).join('・')}` : '注意の必要なタスクはありません'}</p>${marked.length ? `<button type="button" class="secondary-button" data-action="gantt-alert" aria-pressed="${alertOnly}">注意のあるものだけ</button>` : ''}<button type="button" class="secondary-button" data-action="gantt-print">${icon('printer', 15)} 印刷</button><button type="button" class="secondary-button" data-action="gantt-calendar">${icon('calendar', 15)} 予定表へ書き出す</button></div>`;
      const range = core.ganttRange(dated, today()), size = SCALES[view.scale][1];
      const x = date => core.daysBetween(range.from, date), clamp = value => Math.max(0, Math.min(range.days, value));
      const months = [], ticks = [], rests = [];
      for (let index = 0; index < range.days; index += 1) {
        const date = core.addDays(range.from, index), week = new Date(date + 'T00:00:00Z').getUTCDay(), day = Number(date.slice(8));
        if (!index || day === 1) months.push(`<span class="is-month" style="left:calc(${index}*var(--day))">${day === 1 || range.days - index > 6 ? `${date.slice(0, 4)}年${Number(date.slice(5, 7))}月` : ''}</span>`);
        if (view.scale === 'day') ticks.push(`<span class="is-tick ${date === today() ? 'is-today' : ''}" style="left:calc(${index}*var(--day))">${day}</span>`);
        else if (view.scale === 'week' && week === 1) ticks.push(`<span class="is-week" style="left:calc(${index}*var(--day))">${short(date)}</span>`);
        if (view.scale !== 'month' && isRest(date)) rests.push(`<i style="left:calc(${index}*var(--day))"></i>`);
      }
      // 月の頭が隣と近いときは、先頭の月名を省いて重なりを避ける。
      if (months.length > 1 && x(core.addDays(range.from, 0)) === 0 && Number(range.from.slice(8)) > 1) {
        const next = new Date(range.from + 'T00:00:00Z'); next.setUTCMonth(next.getUTCMonth() + 1, 1);
        if (core.daysBetween(range.from, next.toISOString().slice(0, 10)) * size < 76) months.shift();
      }
      const sections = core.ganttRows(dated, { group, project, projects: projects(), statuses: getSnapshot().statuses, folded });
      shown = { title: project?.name || (group === 'none' ? 'タスク' : `${GROUPS[group]}ごとのタスク`), sections, headed: group !== 'none', from: range.from, to: range.to, marksOf: task => marks.get(task.id).map(mark => core.MARKS[mark]) };
      const rows = sections.map(section => {
        const alerts = section.rows.filter(({ task }) => marks.get(task.id).length).length;
        const mark = section.milestone;
        const head = group === 'none' ? '' : `<div class="gantt-row gantt-group"><div class="gantt-name">${group === 'project' ? dot(projects().find(item => item.id === section.key)) : ''}<span title="${esc(section.label)}">${esc(section.label)}</span><small>${section.rows.length}件</small>${alerts ? `<small class="gantt-alerts">${icon('alert', 12)}注意 ${alerts}</small>` : ''}</div><div class="gantt-track">${mark?.startDate && mark.dueDate ? `<i class="gantt-span" style="left:calc(${clamp(x(mark.startDate))}*var(--day));width:calc(${Math.max(0, clamp(x(mark.dueDate) + 1) - clamp(x(mark.startDate)))}*var(--day))"></i>` : ''}${mark?.dueDate && x(mark.dueDate) >= 0 && x(mark.dueDate) < range.days ? `<i class="gantt-due" title="${esc(mark.name)}の期限 ${short(mark.dueDate)}" style="left:calc(${x(mark.dueDate) + 1}*var(--day))"></i>` : ''}</div></div>`;
        return head + section.rows.map(({ task, depth, children }) => {
          const bar = core.barRange(task), from = clamp(x(bar.start)), to = clamp(x(bar.end) + 1), locked = !canEdit() || task.completed;
          const span = bar.start === bar.end ? short(bar.end) : `${short(bar.start)}〜${short(bar.end)}`;
          return `<div class="gantt-row ${depth ? 'is-child' : ''}" data-row="${esc(task.id)}" style="${colorOf(projectOf(task))};--depth:${depth}"><div class="gantt-name">${fold(task, children)}<button type="button" data-action="open" data-kind="tasks" data-id="${esc(task.id)}" title="${esc(task.title)}">${marks.get(task.id).length ? `<span class="gantt-sign" title="${marks.get(task.id).map(mark => core.MARKS[mark]).join('・')}">${icon('alert', 13)}</span>` : ''}${number(task)}${esc(task.title)}</button>${children ? `<small>子${children}</small>` : ''}${canEdit() ? `<button type="button" class="gantt-done" data-action="task-done" data-id="${esc(task.id)}" aria-label="${esc(task.title)}を${task.completed ? '未完了に戻す' : '完了にする'}" title="${task.completed ? '未完了に戻す' : '完了にする'}">${task.completed ? '戻す' : '完了'}</button>` : ''}</div><div class="gantt-track">${to > from ? `<button type="button" class="gantt-task ${task.completed ? 'is-done' : ''} ${late(task) ? 'is-late' : ''} ${bar.guessed ? 'is-point' : ''}" data-bar="${esc(task.id)}" ${locked ? 'data-fixed' : ''} style="left:calc(${from}*var(--day) + 2px);width:calc(${to - from}*var(--day) - 4px)" aria-label="${esc(task.title)} ${span} ${esc(task.status)}${marks.get(task.id).map(mark => ' ' + core.MARKS[mark]).join('')}${esc(links.spoken(task))}">${locked ? '' : `<i data-edge="start"></i><i data-edge="end"></i>${links.handle}`}</button>` : ''}<span class="gantt-label" style="left:calc(${to}*var(--day))">${markWords(marks.get(task.id))}${span}・${esc(task.assignee || '担当者なし')}</span></div></div>`;
        }).join('');
      }).join('');
      return `${ask}${notes}<div class="gantt" id="projectGantt" tabindex="0" role="region" aria-label="ガントチャート" style="--days:${range.days};--day:${size}px" data-from="${range.from}"><div class="gantt-body"><div class="gantt-head"><div class="gantt-name">タスク</div><div class="gantt-scale">${months.join('')}${ticks.join('')}</div></div><div class="gantt-under">${rests.join('')}<b style="left:calc(${x(today())}*var(--day) + var(--day)/2)"></b></div>${rows}${links.lines(sections, { from: range.from, days: range.days, size, headed: group !== 'none' })}</div></div>
<p class="project-note">${canEdit() ? '棒を動かすと日程、両端を動かすと開始日・期限を変更できます。キーボードでは、棒を選んで左右キーで移動、Shift＋左右キーで期限を変更、Enterで保存、Escで取り消します。棒の右の丸を次の棒まで引くと「終わってから始める」線で結べます（詳細の「前提タスク」でも選べます）。点線は、前のタスクが終わる前に次が始まる予定です。' : '棒を選ぶと内容を開きます。'}</p>${rest}`;
    }
    // 印刷の期間は、いま画面に見えている日付から始める。
    function printGantt() {
      const box = mount.querySelector('#projectGantt'), day = SCALES[view.scale][1], names = box?.querySelector('.gantt-head .gantt-name').offsetWidth || 0;
      if (!shown || !box) return;
      const from = core.addDays(shown.from, Math.floor(box.scrollLeft / day)), last = core.addDays(from, Math.max(6, Math.ceil((box.clientWidth - names) / day) - 1));
      const style = getComputedStyle(mount.host || document.documentElement);
      print.open({ ...shown, from, to: last > shown.to ? shown.to : last, colorOf: task => style.getPropertyValue(`--p-${projectOf(task)?.color || 'slate'}`).trim() || '#64748b' });
    }
    async function moveTask(task, mode, days) {
      const moved = core.moveBar(task, mode, days);
      if (!moved) { refresh(); return; }
      const children = mode === 'move' ? core.buildTree(getData().tasks).descendantsOf(task.id).filter(item => !item.completed && core.barRange(item)) : [];
      // 終わりの日が後ろへ延びるときだけ、このタスクを待つタスクもずらすかを尋ねる。
      const delayed = ids => days > 0 && mode !== 'start' ? links.followers(new Map(ids.map(id => [id, days]))) : [];
      const together = [...children.map(child => ({ task: child, days, kind: '子' })), ...delayed([task.id, ...children.map(child => child.id)]).map(item => ({ ...item, kind: '後ろ' }))];
      if (!together.length) return savePlan(task, mode, days);
      pendingMove = { task, mode, days, children: children.length, together }; refresh();
      mount.querySelector('.gantt-ask button')?.focus({ preventScroll: true });
    }
    function moveQuestion({ task, days, children, together }) {
      const later = together.length - children, button = (name, label, style = 'secondary-button') => `<button type="button" class="${style}" data-action="gantt-move-${name}">${label}</button>`;
      const reason = [children ? `未完了の子タスクが${children}件` : '', later ? `このタスクが終わるのを待つタスクが${later}件` : ''].filter(Boolean).join('、');
      const tooMany = together.length >= links.SAVE_LIMIT;
      return `<div class="gantt-ask" role="alertdialog" aria-label="一緒に動かすタスク"><span>「${esc(task.title)}」には、${reason}あります。${tooMany ? `一度に動かせるのは${links.SAVE_LIMIT}件までです。` : `同じ${Math.abs(days)}日だけ${days > 0 ? '後ろ' : '前'}へ動かしますか？`}</span>${links.list(together)}
<div>${tooMany ? '' : button('all', !later ? '子も一緒に動かす' : children ? '子も後ろも一緒に動かす' : '後ろも一緒に動かす', 'primary-button')}${children && later ? button('children', '子だけ一緒に動かす') : ''}${button('one', 'この1件だけ')}${button('cancel', 'やめる', 'text-button')}</div></div>`;
    }
    // 一覧を見せたときの版のまま、影響する全件を1回で保存する。その間に誰かが変えていれば、保存せずに知らせる。
    async function savePlan(task, mode, days, together = []) {
      const items = [{ id: task.id, revision: Number(task.revision), patch: core.moveBar(task, mode, days) }, ...links.shiftItems(together)];
      await write({ type: 'task.plan', items }, items.length > 1 ? `${items.length}件の日程を変更しました` : `「${task.title}」を${short(items[0].patch.dueDate)}までに変更しました`);
      refresh();
    }
    const preview = (bar, mode, days) => {
      const size = SCALES[view.scale][1], left = parseFloat(bar.dataset.left), width = parseFloat(bar.dataset.width);
      const shift = mode === 'end' ? 0 : days * size, grow = mode === 'start' ? -days * size : mode === 'end' ? days * size : 0;
      bar.style.left = `${left + shift}px`; bar.style.width = `${Math.max(size - 4, width + grow)}px`;
      const task = getData().tasks.find(item => item.id === bar.dataset.bar), next = days ? core.moveBar(task, mode, days) : null, label = bar.parentElement.querySelector('.gantt-label');
      if (label) { label.style.left = `${parseFloat(bar.style.left) + parseFloat(bar.style.width) + 2}px`; if (next) label.textContent = `${next.startDate ? short(next.startDate) + '〜' : ''}${short(next.dueDate)}`; }
    };
    function hold(bar) { bar.dataset.left = bar.offsetLeft; bar.dataset.width = bar.offsetWidth; bar.classList.add('is-moving'); }

    // ---- マイルストーン ----------------------------------------------------
    function milestonesMarkup() {
      const project = current(), tasks = scoped(), list = core.milestoneList(project), editable = canEdit();
      const chosen = list.find(item => item.id === chosenMilestone) || list.find(item => !item.done && item.startDate && item.dueDate) || null;
      const shownPeriod = item => item.done && item.result ? `予定 ${period(item)}` : period(item);
      const chartBox = chosen ? `<section class="project-panel"><div class="project-panel-head"><h2>${esc(chosen.name)}の残り作業</h2>${list.length > 1 ? `<select data-project-change="chart" id="projectChart" aria-label="グラフにするマイルストーン" class="select-small">${list.map(item => option(item.id, item.name, chosen.id)).join('')}</select>` : ''}</div>${burndownMarkup(chosen, tasks.filter(task => task.milestoneId === chosen.id))}</section>` : '';
      const items = list.map(item => {
        if (editMilestone === item.id) return `<li class="project-step">${milestoneForm(item)}</li>`;
        if (closing === item.id && !item.done && editable) return `<li class="project-step">${closeForm(item, list, tasks.filter(task => task.milestoneId === item.id))}</li>`;
        const result = item.result, mine = tasks.filter(task => task.milestoneId === item.id), part = result ? { total: result.total, done: result.done, percent: result.total ? Math.floor(result.done / result.total * 100) : 0 } : core.progress(mine, today()), over = !item.done && item.dueDate && item.dueDate < today();
        return `<li class="project-step ${item.done ? 'is-done' : ''}" style="${colorOf(project)}"><div><div class="project-line"><strong style="font-size:16px">${esc(item.name)}${item.done ? ' <span class="tag done">終了</span>' : ''}</strong><span class="${over ? 'is-late' : ''}">${shownPeriod(item)}${over ? '（超過）' : ''}</span></div>${meter(part.percent, item.name)}${result ? resultMarkup(item) : `<p class="project-note" style="margin-top:7px">${part.total ? `${part.done}/${part.total}件が完了${part.overdue ? `・期限切れ${part.overdue}件` : ''}` : 'タスクはまだありません'}</p>`}</div>
<div class="project-actions"><button type="button" class="text-button" data-action="milestone-tasks" data-id="${esc(item.id)}">タスクを見る</button>${editable ? `${item.done ? '' : addButton('タスクを追加', `data-milestone="${esc(item.id)}"`)}<button type="button" class="secondary-button" data-action="milestone-edit" data-id="${esc(item.id)}">編集</button><button type="button" class="secondary-button" data-action="milestone-done" data-id="${esc(item.id)}">${item.done ? '再開する' : '終了にする…'}</button>` : ''}</div></li>`;
      }).join('');
      return `${chartBox}<div class="project-panel-head" style="margin:0"><h2>マイルストーン</h2>${editable && editMilestone !== 'new' ? `<button type="button" class="secondary-button" data-action="milestone-edit" data-id="new">${icon('plus', 16)} マイルストーンを追加</button>` : ''}</div>${editMilestone === 'new' ? `<section class="project-panel">${milestoneForm(null)}</section>` : ''}
${items ? `<ul class="project-steps">${items}</ul>` : editMilestone === 'new' ? '' : '<section class="project-panel"><p class="project-note">「設計」「テスト」「公開」のように、いつまでに何を終えるかの区切りです。期間を決めると、残り作業のグラフも表示されます。</p></section>'}`;
    }
    // 終えたときの結果。その後にタスクが動いても、終えた時点の数を示し続ける。
    function resultMarkup({ dueDate, result }) {
      const gap = dueDate ? core.daysBetween(dueDate, result.endedAt) : 0;
      const hours = result.estimate || result.actual ? `<div><dt>時間</dt><dd>予定 ${amount(result.estimate)}・実績 ${amount(result.actual)}時間</dd></div>` : '';
      return `<dl class="step-result"><div><dt>終えた日</dt><dd>${short(result.endedAt)}${dueDate ? `（${gap > 0 ? `予定より${gap}日遅れ` : gap < 0 ? `予定より${-gap}日早い` : '予定どおり'}）` : ''}</dd></div><div><dt>完了</dt><dd>${result.done}/${result.total}件</dd></div><div><dt>残り</dt><dd>${result.moved ? `${result.moved}件を${result.movedTo ? `「${esc(result.movedTo)}」へ移動` : 'マイルストーンから外しました'}` : 'なし'}</dd></div>${hours}</dl>`;
    }
    function closeForm(item, list, mine) {
      const left = mine.filter(task => !task.completed), next = list.filter(other => !other.done && other.id !== item.id), key = `close:${item.id}`;
      const later = next.find(other => (other.dueDate || '9999') >= (item.dueDate || '')) || next[0], chosen = drafts[key]?.to ?? later?.id ?? '';
      return `<form class="project-form" data-project-form="close" data-key="${esc(key)}" data-id="${esc(item.id)}"><h3>「${esc(item.name)}」を終了にする</h3><p class="project-note">完了 ${mine.length - left.length}件・残り ${left.length}件。終えた時点の件数と時間、残り作業のグラフを、結果として残します。</p>
${left.length ? `<ul class="step-left">${left.slice(0, 8).map(task => `<li>${number(task)}${esc(task.title)}<small>${esc(task.assignee || '担当者なし')}・${task.due ? short(task.due) : '期限なし'}</small></li>`).join('')}${left.length > 8 ? `<li><small>ほか${left.length - 8}件</small></li>` : ''}</ul><label>残った${left.length}件の移す先<select name="to">${next.map(other => option(other.id, `${other.name}（${period(other)}）`, chosen)).join('')}${option('', 'マイルストーンから外す（プロジェクトには残ります）', chosen)}</select></label>` : ''}
<label>終えた日${dateControl('endedAt', drafts[key]?.endedAt ?? today())}</label>${errorMarkup()}<div class="project-actions"><button class="primary-button">終了にする</button><button type="button" class="secondary-button" data-action="milestone-close-cancel">やめる</button></div></form>`;
    }
    const field = (key, name, fallback) => esc(drafts[key]?.[name] ?? fallback ?? '');
    function milestoneForm(item) {
      const key = `milestone:${item?.id || 'new'}`;
      return `<form class="project-form" data-project-form="milestone" data-key="${esc(key)}" data-id="${esc(item?.id || '')}"><label>名前<input id="milestoneName" name="name" required maxlength="${core.LIMITS.milestoneName}" value="${field(key, 'name', item?.name)}"></label><div class="project-pair"><label>開始日（任意）${dateControl('startDate', drafts[key]?.startDate ?? item?.startDate ?? '')}</label><label>期限（任意）${dateControl('dueDate', drafts[key]?.dueDate ?? item?.dueDate ?? '')}</label></div>${errorMarkup()}<div class="project-actions"><button class="primary-button">保存</button><button type="button" class="secondary-button" data-action="milestone-cancel">やめる</button>${item ? `<button type="button" class="text-button project-danger" data-action="milestone-delete" data-id="${esc(item.id)}">削除</button>` : ''}</div></form>`;
    }
    const errorMarkup = () => formError ? `<p class="project-error" role="alert">${esc(formError)}</p>` : '';

    function burndownMarkup(milestone, tasks) {
      const chart = core.burndown(milestone, tasks, today()), ended = Boolean(milestone.result);
      if (!chart) return `<p class="project-note">${!tasks.length ? 'このマイルストーンにタスクを入れると、残り作業のグラフが表示されます。' : '開始日と期限の両方を決めると、残り作業のグラフが表示されます。'}</p>`;
      const W = root.innerWidth <= 770 ? 350 : 720, H = 230, L = 38, B = 26, T = 10, R = 8, count = chart.points.length - 1, unit = chart.unit === 'hours' ? '時間' : '件';
      const px = index => L + (W - L - R) * index / count, py = value => T + (H - T - B) * (1 - value / chart.total);
      const path = (key, step) => chart.points.filter(point => point[key] !== null).map((point, index) => `${index ? (step ? `H${px(index).toFixed(1)}V` : `L${px(index).toFixed(1)} `) : `M${px(0)} `}${py(point[key]).toFixed(1)}`).join('');
      const marks = [0, .5, 1].map(rate => chart.total * rate), every = Math.max(1, Math.ceil(count / (W < 500 ? 3 : 6)));
      const seen = chart.points.filter(point => point.actual !== null), now = seen[seen.length - 1];
      const summary = now ? chart.late > 0 ? `${ended ? '終えた時点で' : ''}計画より${amount(chart.late)}${unit}遅れて${ended ? 'いました' : 'います'}。残りは${amount(now.actual)}${unit}${ended ? 'でした' : 'です'}。` : `計画どおり、または早く${ended ? '終わりました' : '進んでいます'}。残りは${amount(now.actual)}${unit}${ended ? 'でした' : 'です'}。` : 'まだ開始前です。';
      return `<p class="project-note" style="margin-bottom:10px;color:var(--ink-soft)">${summary}</p><div class="burndown" data-burndown="${esc(JSON.stringify(chart.points))}" data-unit="${unit}" data-width="${W}"><div class="burndown-legend"><span><i style="--line-color:var(--actual)"></i>実績</span><span><i style="--line-color:var(--plan)"></i>各タスクの期限どおりの場合</span><span><i class="is-dash" style="--line-color:var(--muted)"></i>均等に進めた場合</span></div>
<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(milestone.name)}の残り作業。${summary}">${marks.map(value => `<line x1="${L}" x2="${W - R}" y1="${py(value)}" y2="${py(value)}" stroke="var(--line)"/><text x="${L - 7}" y="${py(value) + 4}" text-anchor="end">${amount(value)}</text>`).join('')}${chart.points.map((point, index) => index % every === 0 && (count - index >= every * .6 || index === count) || index === count ? `<text x="${px(index)}" y="${H - 7}" text-anchor="${index ? index === count ? 'end' : 'middle' : 'start'}">${short(point.date)}</text>` : '').join('')}<path class="is-ideal" d="${path('ideal')}"/><path class="is-plan" d="${path('plan', true)}"/>${now ? `<path class="is-actual" d="${path('actual', true)}"/><circle cx="${px(seen.length - 1)}" cy="${py(now.actual)}" r="4.5" fill="var(--actual)" stroke="var(--paper)" stroke-width="2"/>` : ''}<line class="burndown-guide" y1="${T}" y2="${H - B}" stroke="var(--muted)" visibility="hidden"/></svg><div class="burndown-tip" hidden></div>
<details><summary>数値を表で見る</summary><div class="burndown-table"><table class="project-table"><thead><tr><th>日付</th><th>実績</th><th>期限どおり</th><th>均等</th></tr></thead><tbody>${chart.points.map(point => `<tr><td data-label="日付">${short(point.date)}</td><td data-label="実績">${point.actual === null ? '—' : amount(point.actual)}</td><td data-label="期限どおり">${amount(point.plan)}</td><td data-label="均等">${amount(point.ideal)}</td></tr>`).join('')}</tbody></table></div></details></div>`;
    }

    // ---- 資料・設定・新規 --------------------------------------------------
    function linksMarkup() {
      const project = current(), editable = canEdit();
      return `<section class="project-panel"><div class="project-panel-head"><h2>資料へのリンク</h2></div><p class="project-note">共有フォルダー、Googleドライブ、社内サイトなど、よく使う資料のURLを登録します。ここに登録するのは場所だけで、ファイルそのものは保存しません。</p>
${project.links.length ? `<ul class="project-links" style="margin-top:10px">${project.links.map((link, index) => `<li>${icon('file', 18)}<a href="${esc(link.url)}" target="_blank" rel="noopener noreferrer"><strong>${esc(link.title)}</strong><small>${esc(link.url)}</small></a>${editable ? `<button type="button" class="text-button project-danger" data-action="link-delete" data-value="${index}" aria-label="「${esc(link.title)}」を一覧から外す">外す</button>` : ''}</li>`).join('')}</ul>` : ''}</section>
${editable ? `<section class="project-panel"><h2 style="margin-bottom:14px">資料を追加</h2><form class="project-form" data-project-form="link" data-key="link"><label>URL<input id="projectLinkUrl" name="url" type="url" required maxlength="${core.LIMITS.linkUrl}" placeholder="https://" value="${field('link', 'url')}"></label><label>表示名（任意）<input id="projectLinkTitle" name="title" maxlength="${core.LIMITS.linkTitle}" value="${field('link', 'title')}"></label>${errorMarkup()}<div class="project-actions"><button class="primary-button">追加</button></div></form></section>` : ''}`;
    }
    function projectFields(key, project) {
      const color = drafts[key]?.color ?? project?.color ?? core.COLORS[projects().length % core.COLORS.length];
      return `<label>プロジェクト名<input id="projectName" name="name" required maxlength="${core.LIMITS.name}" value="${field(key, 'name', project?.name)}"></label><fieldset><legend>色</legend><div class="project-colors">${core.COLORS.map(value => `<label><input type="radio" name="color" value="${value}" ${value === color ? 'checked' : ''}>${dot({ color: value })}${core.COLOR_NAMES[value]}</label>`).join('')}</div></fieldset><label>説明（任意）<textarea id="projectDescription" name="description" maxlength="${core.LIMITS.description}" placeholder="目的、関係者、終わりの条件など">${field(key, 'description', project?.description)}</textarea></label>`;
    }
    function settingsMarkup() {
      const project = current(), count = scoped().length;
      if (!canEdit()) return '<section class="project-panel"><p class="project-note">設定を変更できるのは、編集できる利用者だけです。</p></section>';
      return `<section class="project-panel"><form class="project-form" data-project-form="settings" data-key="settings:${esc(project.id)}">${projectFields(`settings:${project.id}`, project)}${errorMarkup()}<div class="project-actions"><button class="primary-button">保存</button></div></form></section>
${setup.settings(project)}
${copySection(project)}
${privacy.settingsMarkup(project)}
<section class="project-panel"><h2>${project.archived ? 'アーカイブから戻す' : '終わったプロジェクト'}</h2><p class="project-note" style="margin:6px 0 12px">${project.archived ? '左の一覧へ戻します。' : 'アーカイブすると左の一覧から外れます。タスクは残り、いつでも戻せます。'}</p><div class="project-actions"><button type="button" class="secondary-button" data-action="project-archive">${project.archived ? '一覧へ戻す' : 'アーカイブする'}</button><button type="button" class="text-button project-danger" data-action="project-delete" ${count ? 'disabled' : ''}>削除</button>${count ? `<span class="project-note">タスクが${count}件あるため削除できません。</span>` : ''}</div></section>`;
    }
    function newMarkup() {
      return `<div class="page-heading"><div><h1>新しいプロジェクト</h1></div></div><div class="project-view"><section class="project-panel"><form class="project-form" data-project-form="new" data-key="new">${projectFields('new', null)}${privacy.newMarkup()}${errorMarkup()}<div class="project-actions"><button class="primary-button">作成</button><button type="button" class="secondary-button" data-action="project-new-cancel">やめる</button></div></form></section><p class="project-note">仕事の種類に合わせたタスクも一緒に用意したいときは、<button type="button" class="text-button" data-action="start-open">ひな形から始める</button></p></div>`;
    }

    async function saveProject(values, label) {
      const project = current();
      return write({ type: 'project.save', id: project.id, revision: project.revision, values }, label);
    }
    async function submit(form) {
      const values = Object.fromEntries(new FormData(form)), kind = form.dataset.projectForm, key = form.dataset.key;
      formError = '';
      let result = null;
      if (kind === 'new' || kind === 'settings') {
        const next = { name: values.name.trim(), color: values.color, description: values.description.trim() };
        if (!next.name) formError = 'プロジェクト名を入力してください。';
        else if (projects().some(project => project.name === next.name && project.id !== (kind === 'new' ? '' : selected))) formError = '同じ名前のプロジェクトがあります。';
        else if (kind === 'new' && privacy.isPrivateNew()) return void privacy.submitNew(next);
        else result = kind === 'new' ? await write({ type: 'project.save', values: next }, 'プロジェクトを作成しました') : await saveProject(next, 'プロジェクトを保存しました');
        if (result && kind === 'new') { creating = false; selected = result.id; tab = 'home'; }
      }
      if (kind === 'milestone') {
        const item = { name: values.name.trim(), startDate: values.startDate || '', dueDate: values.dueDate || '' };
        if (!item.name) formError = '名前を入力してください。';
        else if (item.startDate && item.dueDate && item.startDate > item.dueDate) formError = '開始日は、期限と同じ日か、それより前にしてください。';
        else {
          const milestones = { ...current().milestones }, id = form.dataset.id || `m-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
          milestones[id] = { ...(milestones[id] || {}), ...item };
          result = await saveProject({ milestones }, 'マイルストーンを保存しました');
          if (result) editMilestone = '';
        }
      }
      if (kind === 'close') {
        const project = current(), left = scoped().filter(task => task.milestoneId === form.dataset.id && !task.completed).length;
        if (!core.isDate(values.endedAt) || values.endedAt > today()) formError = '終えた日は、今日までの日付を入れてください。';
        else result = await write({ type: 'milestone.close', id: project.id, revision: project.revision, milestoneId: form.dataset.id, to: values.to || '', endedAt: values.endedAt }, left ? `マイルストーンを終了にし、残り${left}件を${values.to ? '移しました' : '外しました'}` : 'マイルストーンを終了にしました');
        if (result) closing = '';
      }
      if (kind === 'link') {
        const url = values.url.trim();
        if (!core.isLink(url)) formError = 'https:// から始まるURLを入力してください。';
        else result = await saveProject({ links: [...current().links, { url, title: values.title.trim() }] }, '資料を追加しました');
      }
      if (result) delete drafts[key];
      refresh();
    }

    // ---- 操作の受け口 ------------------------------------------------------
    function show(id, next = tab) { documents.leave(); selected = id; tab = next; creating = false; limit = LIST_STEP; formError = ''; editMilestone = closing = ''; pendingMove = null; alertOnly = false; picked.clear(); filters.query = ''; filters.assignee = ''; filters.milestone = ''; filters.scope = ''; openView('project'); }
    async function action(element) {
      const { action: name, id, value } = element.dataset;
      if (name.startsWith('doc-')) return documents.action(element);
      if (name.startsWith('setup-')) return setup.action(element, current());
      if (name === 'project-fold') { if (!folded.delete(id)) folded.add(id); return refresh(); }
      if (name === 'project-open') return show(id, selected === id && isActive() ? 'home' : tab);
      if (name === 'project-new') { documents.leave(); creating = true; formError = ''; privacy.reset(); openView('project'); mount.querySelector('#projectName')?.focus({ preventScroll: true }); return; }
      if (name === 'project-new-cancel') { creating = false; delete drafts.new; return refresh(); }
      if (name === 'project-tab') { documents.leave(); tab = value; formError = ''; pendingMove = null; editMilestone = closing = ''; return refresh(); }
      if (name === 'project-more') { limit += LIST_STEP; return refresh(); }
      if (name === 'project-lane') { openLanes.add(value); return refresh(); }
      if (name === 'project-scale') { view.scale = value; saveGantt(); delete ganttScroll[ganttKey()]; return refresh(); }
      if (name === 'project-unpick') { picked.clear(); return refresh(); }
      if (name === 'project-move') return movePicked();
      if (name === 'gantt-alert') { alertOnly = !alertOnly; delete ganttScroll[ganttKey()]; refresh(); mount.querySelector('[data-action="gantt-alert"]')?.focus({ preventScroll: true }); return; }
      if (name === 'gantt-print') return printGantt();
      if (name === 'gantt-calendar') return exportCalendar(isActive() ? current() : null);
      if (name.startsWith('gantt-move')) {
        const move = pendingMove; pendingMove = null;
        if (!move || name === 'gantt-move-cancel') return refresh();
        return savePlan(move.task, move.mode, move.days, { 'gantt-move-all': move.together, 'gantt-move-children': move.together.slice(0, move.children) }[name]);
      }
      if (name === 'milestone-tasks') { filters.milestone = id; filters.state = 'all'; tab = 'tasks'; return refresh(); }
      if (name === 'milestone-edit') { editMilestone = id; closing = ''; formError = ''; refresh(); mount.querySelector('#milestoneName')?.focus(); return; }
      if (name === 'milestone-cancel') { delete drafts[`milestone:${editMilestone}`]; editMilestone = ''; formError = ''; return refresh(); }
      if (name === 'milestone-close-cancel') { delete drafts[`close:${closing}`]; closing = ''; formError = ''; return refresh(); }
      if (name === 'milestone-done') {
        const { result, ...item } = current().milestones[id];
        if (!item.done) { closing = id; editMilestone = ''; formError = ''; refresh(); mount.querySelector('[data-project-form="close"] :is(select,input,button)')?.focus({ preventScroll: true }); return; }
        if (result && !root.confirm(`「${item.name}」を再開しますか？\n終えたときの結果の記録は消えます。${result.moved ? '移したタスクは、移した先に残ります。' : ''}`)) return;
        await saveProject({ milestones: { ...current().milestones, [id]: { ...item, done: false } } }, 'マイルストーンを再開しました');
        return refresh();
      }
      if (name === 'milestone-delete') {
        const used = scoped().filter(task => task.milestoneId === id).length;
        if (!root.confirm(`「${current().milestones[id].name}」を削除しますか？${used ? `\n${used}件のタスクは「マイルストーンなし」になります。タスクは削除されません。` : ''}`)) return;
        const { [id]: _, ...milestones } = current().milestones;
        if (await saveProject({ milestones }, 'マイルストーンを削除しました')) editMilestone = '';
        return refresh();
      }
      if (name === 'link-delete') { await saveProject({ links: current().links.filter((_, index) => index !== Number(value)) }, '資料を一覧から外しました'); return refresh(); }
      if (name === 'project-archive') { await saveProject({ archived: !current().archived }, current().archived ? '一覧へ戻しました' : 'アーカイブしました'); return refresh(); }
      if (name === 'project-delete') {
        const project = current(), papers = documents.count(project.id);
        if (papers === null) return notify('文書があるかを確かめています。少し待って、もう一度押してください。');
        if (papers) return notify(`文書が${papers}件残っているため削除できません。文書を移すか消すか、アーカイブしてください。`);
        if (!root.confirm(`プロジェクト「${project.name}」を削除しますか？マイルストーンと資料のリンクも消えます。\n${root.WorkBoardTrash.advice()}`)) return;
        if (await write({ type: 'project.delete', id: project.id, revision: project.revision }, 'プロジェクトを削除しました')) show(ALL, 'home');
      }
    }
    const redrawList = () => {
      const box = mount.querySelector('#projectTaskList');
      if (box) { box.innerHTML = tab === 'board' ? lanes() : tab === 'gantt' ? projectChart() : taskList(); placeGantt(); }
    };
    function change(target) {
      if (privacy.change(target)) return;
      const set = target.dataset;
      if (set.projectChange === 'project') return show(target.value);
      if (set.projectChange === 'group') { if (isTaskGantt()) { view.taskGroup = target.value; saveGantt(); } else view.group = target.value; return refresh(); }
      if (set.projectChange === 'chart') { chosenMilestone = target.value; return refresh(); }
      if (set.projectChange) { filters[set.projectChange] = target.value; limit = LIST_STEP; return refresh(); }
      if (set.projectMove) { drafts.move = { ...(drafts.move || {}), [set.projectMove]: target.value }; if (set.projectMove === 'projectId') delete drafts.move.milestoneId; return refresh(); }
      if (set.projectStatus) return setStatus(set.projectStatus, target.value, target);
      if (set.projectPick !== undefined) { if (target.checked) picked.add(set.projectPick); else picked.delete(set.projectPick); redrawList(); mount.querySelector(`[data-project-pick="${CSS.escape(set.projectPick)}"]`)?.focus({ preventScroll: true }); return; }
      if (set.projectPickAll !== undefined) { const boxes = [...mount.querySelectorAll('[data-project-pick]')]; for (const box of boxes) if (target.checked) picked.add(box.dataset.projectPick); else picked.delete(box.dataset.projectPick); redrawList(); mount.querySelector('[data-project-pick-all]')?.focus({ preventScroll: true }); }
    }
    // 他の端末の更新で描き直しても、入力途中の値を失わないように控える。
    function keepDraft(target) { const form = target.closest?.('[data-project-form]'); if (form) drafts[form.dataset.key] = Object.fromEntries(new FormData(form)); }
    function placeGantt() {
      const box = mount.querySelector('#projectGantt');
      if (!box) return;
      const saved = ganttScroll[ganttKey()], day = SCALES[view.scale][1];
      // 絞り込みで表の始まりの日が変わっても、見ていた日付の位置を保つ。
      box.scrollLeft = saved ? saved.left + core.daysBetween(box.dataset.from, saved.from) * day : Math.max(0, core.daysBetween(box.dataset.from, today()) * day - box.clientWidth * .2);
      box.scrollTop = saved?.top || 0;
      links.light();
    }

    mount.addEventListener('submit', event => { if (!event.target.closest?.('[data-setup-form]')) return; event.preventDefault(); event.stopImmediatePropagation(); void setup.submit(current()); }, true);
    mount.addEventListener('submit', event => { const form = event.target.closest?.('[data-project-form]'); if (!form) return; event.preventDefault(); event.stopImmediatePropagation(); void submit(form); }, true);
    mount.addEventListener('change', event => { if (!isActive() && !(isTaskGantt() && event.target.dataset?.projectChange === 'group')) return; keepDraft(event.target); void change(event.target); });
    mount.addEventListener('input', event => {
      if (!isActive()) return;
      keepDraft(event.target);
      if (event.target.dataset?.projectInput === 'query' && !event.isComposing) { filters.query = event.target.value; limit = LIST_STEP; redrawList(); }
    });
    mount.addEventListener('compositionend', event => { if (isActive() && event.target.dataset?.projectInput === 'query') { filters.query = event.target.value; redrawList(); } });
    mount.addEventListener('scroll', event => { if (event.target.id === 'projectGantt') ganttScroll[ganttKey()] = { from: event.target.dataset.from, left: event.target.scrollLeft, top: event.target.scrollTop }; }, true);

    // ボードの移動
    mount.addEventListener('dragstart', event => {
      const card = event.target.closest?.('[data-card]');
      if (!card) return;
      dragging = { card: card.dataset.card }; card.classList.add('is-dragging');
      event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', card.dataset.card);
    });
    mount.addEventListener('dragover', event => {
      const lane = dragging?.card && event.target.closest?.('[data-lane]');
      mount.querySelectorAll('.project-lane.is-over').forEach(item => { if (item !== lane) item.classList.remove('is-over'); });
      if (lane) { event.preventDefault(); lane.classList.add('is-over'); }
    });
    mount.addEventListener('drop', event => {
      const lane = dragging?.card && event.target.closest?.('[data-lane]');
      if (!lane) return;
      event.preventDefault();
      const id = dragging.card; dragging = null;
      void setStatus(id, lane.dataset.lane);
    });
    mount.addEventListener('dragend', () => { if (dragging) dragging = null; if (isActive()) refresh(); });

    // ガントの棒の移動。動かさずに離したときは内容を開く。
    mount.addEventListener('pointerdown', event => {
      const bar = event.target.closest?.('.gantt-task');
      if (!bar || event.button || bar.dataset.fixed !== undefined) return;
      keyMove = null;
      if (event.target.dataset.link !== undefined) return links.grab(event);
      hold(bar);
      dragging = { bar, x: event.clientX, days: 0, mode: event.target.dataset.edge || 'move' };
      bar.setPointerCapture(event.pointerId);
    });
    mount.addEventListener('pointermove', event => {
      if (links.isDragging()) return links.pull(event);
      if (dragging?.bar) {
        const days = Math.round((event.clientX - dragging.x) / SCALES[view.scale][1]);
        if (days !== dragging.days) { dragging.days = days; preview(dragging.bar, dragging.mode, days); }
        return;
      }
      hoverChart(event);
    });
    const finish = event => {
      if (links.isDragging()) { linked = true; setTimeout(() => { linked = false; }); return void links.release(event).then(refresh); }
      if (!dragging?.bar) return;
      const { bar, mode, days } = dragging, id = bar.dataset.bar;
      dragging = null; bar.classList.remove('is-moving');
      if (event.type === 'pointercancel') return refresh();
      if (!days) return;
      bar.dataset.moved = '1';
      void moveTask(getData().tasks.find(task => task.id === id), mode, days);
    };
    mount.addEventListener('pointerup', finish); mount.addEventListener('pointercancel', finish);
    mount.addEventListener('click', event => {
      const bar = event.target.closest?.('.gantt-task');
      if (!bar || bar.dataset.moved || linked) return;
      bar.closest('.gantt-row').querySelector('.gantt-name [data-action="open"]')?.click();
    });
    mount.addEventListener('keydown', event => {
      const bar = event.target.closest?.('.gantt-task');
      if (!bar || bar.dataset.fixed !== undefined) return;
      const step = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
      if (step) {
        event.preventDefault();
        const mode = event.shiftKey ? 'end' : 'move';
        if (keyMove?.id !== bar.dataset.bar || keyMove.mode !== mode) { if (!keyMove) hold(bar); keyMove = { id: bar.dataset.bar, mode, days: 0 }; }
        keyMove.days += step; preview(bar, mode, keyMove.days);
      } else if (keyMove && event.key === 'Enter') {
        event.preventDefault();
        const { id, mode, days } = keyMove; keyMove = null;
        void moveTask(getData().tasks.find(task => task.id === id), mode, days).then(() => mount.querySelector(`[data-bar="${CSS.escape(id)}"]`)?.focus({ preventScroll: true }));
      } else if (keyMove && event.key === 'Escape') {
        event.preventDefault(); event.stopPropagation();
        const id = keyMove.id; keyMove = null; refresh(); mount.querySelector(`[data-bar="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
      }
    });
    mount.addEventListener('focusout', event => { if (keyMove && event.target.closest?.('.gantt-task')) { keyMove = null; setTimeout(refresh); } });

    function hoverChart(event) {
      const svg = event.target.closest?.('.burndown svg');
      const box = svg?.closest('.burndown');
      mount.querySelectorAll('.burndown').forEach(item => { if (item !== box) { item.querySelector('.burndown-tip').hidden = true; item.querySelector('.burndown-guide').setAttribute('visibility', 'hidden'); } });
      if (!box) return;
      const points = JSON.parse(box.dataset.burndown), rect = svg.getBoundingClientRect(), W = Number(box.dataset.width), scale = rect.width / W;
      const index = Math.max(0, Math.min(points.length - 1, Math.round(((event.clientX - rect.left) / scale - 38) / (W - 46) * (points.length - 1))));
      const point = points[index], guide = box.querySelector('.burndown-guide'), tip = box.querySelector('.burndown-tip'), x = 38 + (W - 46) * index / (points.length - 1);
      guide.setAttribute('x1', x); guide.setAttribute('x2', x); guide.setAttribute('visibility', 'visible');
      tip.innerHTML = `<strong>${short(point.date)}</strong><br>実績 ${point.actual === null ? '—' : amount(point.actual) + box.dataset.unit}<br>期限どおり ${amount(point.plan)}${box.dataset.unit}`;
      tip.hidden = false; tip.style.top = `${svg.offsetTop}px`;
      tip.style.left = `${Math.min(rect.width - tip.offsetWidth, Math.max(0, x * scale + (x * scale > rect.width / 2 ? -tip.offsetWidth - 10 : 10)))}px`;
    }

    // ---- タスクの編集画面に入れる項目 ----------------------------------------
    function editorFields(task) {
      const list = projects().filter(project => !project.archived || project.id === task.projectId);
      return `<div class="form-grid" data-plan-fields>${planInputs({ projectId: task.projectId || '', milestoneId: task.milestoneId || '', parentId: task.parentId || '' }, task.id || '', list)}<label class="form-field">予定時間（任意）<input type="number" name="estimate" min="0" max="${core.LIMITS.hours}" step="0.25" inputmode="decimal" placeholder="時間" value="${task.estimate || ''}"></label><label class="form-field">記録とは別の実績時間（任意）<input type="number" name="actual" min="0" max="${core.LIMITS.hours}" step="0.25" inputmode="decimal" placeholder="時間" title="日ごとの作業時間は、タスクの詳細の「作業時間」から記録します" value="${(task.actualBase ?? task.actual) || ''}"></label>${setup.inputs(projects().find(project => project.id === task.projectId), task.fields)}</div>`;
    }
    function planInputs(value, id, list = projects().filter(project => !project.archived || project.id === value.projectId)) {
      const project = projects().find(item => item.id === value.projectId), tasks = getData().tasks, tree = core.buildTree(tasks), self = { id: id || '(new)', projectId: value.projectId };
      const parents = tasks.filter(task => (!task.completed || task.id === value.parentId) && core.canBeParent(self, task, tasks, tree)).sort((a, b) => a.title.localeCompare(b.title, 'ja'));
      return `<label class="form-field">プロジェクト<select name="projectId" data-plan-project>${option('', 'なし', value.projectId)}${list.map(item => option(item.id, item.name, value.projectId)).join('')}</select></label><label class="form-field">マイルストーン<select name="milestoneId" ${project ? '' : 'disabled'}>${option('', 'なし', value.milestoneId)}${core.milestoneList(project).filter(item => !item.done || item.id === value.milestoneId).map(item => option(item.id, item.name, value.milestoneId)).join('')}</select></label><label class="form-field full">親タスク（任意）<select name="parentId" ${parents.length ? '' : 'disabled'}>${option('', parents.length ? 'なし' : 'なし（選べるタスクがありません）', value.parentId)}${parents.map(task => option(task.id, `${task.number ? '#' + task.number + ' ' : ''}${task.title}`, value.parentId)).join('')}</select></label>`;
    }
    // プロジェクトを選び直したら、マイルストーンと親の候補を入れ替える。
    function syncEditor(form, target) {
      if (target.dataset?.planProject === undefined) return;
      const box = form.querySelector('[data-plan-fields]');
      box.querySelectorAll('[name=projectId],[name=milestoneId],[name=parentId]').forEach(input => input.closest('label').remove());
      box.insertAdjacentHTML('afterbegin', planInputs({ projectId: target.value, milestoneId: '', parentId: '' }, form.dataset.id));
      // 追加の項目も入れ替える。入力した値は、同じ名前と種類の項目があれば引き継ぐ。
      const before = projects().find(project => project.id === form.dataset.planProject), project = projects().find(item => item.id === target.value);
      const values = core.carryFields(before, project, before ? core.readFields(before, setup.read(new FormData(form), before), {}, { checkRequired: false }).values : {});
      const saved = getData().tasks.find(task => task.id === form.dataset.id);
      box.querySelector('[data-extra-fields]')?.remove();
      box.insertAdjacentHTML('beforeend', setup.inputs(project, saved?.projectId === target.value ? { ...values, ...saved.fields } : values));
      attachDates(box.querySelector('[data-extra-fields]'));
      form.dataset.planProject = target.value;
      syncStatus(form, target.value);
      box.querySelector('[name=projectId]').focus({ preventScroll: true });
    }
    // 選んだプロジェクトに今の状態が無いときは、空にして選び直してもらう。
    function syncStatus(form, projectId) {
      const select = form.elements.status, list = core.taskStatuses(getSnapshot(), projectId), kept = list.includes(select.value);
      select.innerHTML = `${kept ? '' : `<option value="">${select.value ? `「${esc(select.value)}」の代わりを選ぶ` : '選んでください'}</option>`}${list.map(name => option(name, name, kept ? select.value : '')).join('')}`;
      select.required = true;
    }
    const editorValues = data => ({ projectId: String(data.get('projectId') || ''), milestoneId: String(data.get('milestoneId') || ''), parentId: String(data.get('parentId') || ''), estimate: String(data.get('estimate') || ''), actual: String(data.get('actual') || ''), ...fieldValues(data) });
    function fieldValues(data) {
      const fields = setup.read(data, projects().find(project => project.id === String(data.get('projectId') || '')));
      return fields ? { fields } : {};
    }
    const editorProblem = (data, task) => setup.problem(data, projects().find(project => project.id === String(data.get('projectId') || '')), task?.projectId === String(data.get('projectId') || '') ? task.fields : {});
    // プロジェクトの画面から作るタスクは、そのプロジェクトに入れておく。
    const seed = element => {
      const parent = element.dataset.parent && getData().tasks.find(task => task.id === element.dataset.parent);
      if (parent) return { parentId: parent.id, projectId: parent.projectId, milestoneId: parent.milestoneId };
      return isActive() && !creating ? { projectId: current()?.archived ? '' : current()?.id || '', milestoneId: element.dataset.milestone || '', ...(element.dataset.status ? { status: element.dataset.status } : {}) } : {};
    };
    // タスクの詳細に出す、所属と子タスク。
    function detailFacts(task) {
      const project = projectOf(task), milestone = project?.milestones[task.milestoneId], parent = getData().tasks.find(item => item.id === task.parentId);
      const row = (label, value) => `<div><dt>${label}</dt><dd>${value}</dd></div>`;
      return `${project ? row('プロジェクト', `${dot(project)} ${esc(project.name)}`) : ''}${milestone ? row('マイルストーン', esc(milestone.name)) : ''}${parent ? row('親タスク', `<button type="button" class="text-button" style="padding-left:0;text-align:left" data-action="related-open" data-kind="tasks" data-id="${esc(parent.id)}">${number(parent)}${esc(parent.title)}</button>`) : ''}${task.estimate || task.actual ? row('予定・実績', `${task.estimate ? amount(task.estimate) : '—'} / ${amount(task.actual || 0)}時間`) : ''}`;
    }
    function detailChildren(task) {
      const tree = core.buildTree(getData().tasks);
      if (tree.depthOf(task) >= core.MAX_DEPTH) return '';
      const list = tree.childrenOf(task.id), done = list.filter(item => item.completed).length;
      if (!list.length && !canEdit()) return '';
      const row = item => `<li><button type="button" data-action="related-open" data-kind="tasks" data-id="${esc(item.id)}"><strong>${number(item)}${esc(item.title)}</strong><time class="${late(item) ? 'project-late' : ''}">${short(item.due)}</time><small>${esc(item.status)}・${esc(item.assignee || '担当者なし')}</small></button>${tree.childrenOf(item.id).length ? `<ol class="project-feed is-nested">${tree.childrenOf(item.id).map(row).join('')}</ol>` : ''}</li>`;
      return `<section class="origin-task-section"><div class="origin-task-related-head"><h3>子タスク${list.length ? ` <small>${done}/${list.length}</small>` : ''}</h3>${canEdit() ? `<button type="button" class="secondary-button" data-action="new" data-kind="tasks" data-parent="${esc(task.id)}">${icon('plus', 14)} 子タスクを追加</button>` : ''}</div>${list.length ? `<ol class="project-feed">${list.map(row).join('')}</ol>` : ''}</section>`;
    }
    const detailFields = task => projectOf(task) ? setup.detail(projectOf(task), task) : '';

    return Object.freeze({
      selection: () => scoped().filter(task => picked.has(task.id)).map(task => task.id), clearSelection() { picked.clear(); refresh(); },
      render, action, privacyAction: privacy.action, sideMarkup, editorFields, editorValues, syncEditor, editorProblem, seed, detailFacts, detailFields, detailChildren, parentOf, askStatus: setup.askStatus, show, taskGantt,
      // 「戻る」で同じ所を開くための、いま見ている場所。
      place: () => creating ? 'new' : JSON.stringify([selected, tab, tab === 'links' ? documents.openId() : '']),
      openPlace(value) {
        if (value === 'new') { creating = true; return openView('project'); }
        const [id, name, doc] = JSON.parse(value);
        if (doc) documents.open(id, doc);
        show(id, name);
      },
      afterRender: placeGantt, offerShift: links.offer, waiting: links.waiting, documents, isHeld: () => documents.isHeld() || Boolean(dragging || keyMove || links.isDragging()), number, ALL
    });
  }

  root.WorkBoardOriginProjects = Object.freeze({ css, create });
})(globalThis);
