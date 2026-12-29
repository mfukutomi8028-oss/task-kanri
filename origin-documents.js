// プロジェクトの「資料」にある文書の画面。読む・書く・版を見比べる・重なった変更を選ぶ。
// 保存は project-documents.js、書き方の解釈は document-text.js が受け持つ。
(function installOriginDocuments(root) {
  'use strict';
  const store = root.WorkBoardProjectDocuments, words = root.WorkBoardDocumentText;
  if (!store || !words || root.WorkBoardOriginDocuments) return;

  const NARROW = 900, PICKS = 6, CONTEXT = 3, DRAFT_DELAY = 500, PREVIEW_DELAY = 120;
  const ERRORS = Object.freeze({
    'permission-denied': '文書を変える権限がありません。', 'invalid-title': `題名を${store.LIMITS.title}文字までで入力してください。`,
    'too-long': `1つの文書は${store.LIMITS.text.toLocaleString('ja-JP')}文字までです。文書を分けてください。`, limit: `文書は、1つのボードに${store.LIMITS.documents}件までです。使わない文書を消してください。`,
    'too-deep': `文書の階層は${store.LIMITS.depth}段までです。`, 'invalid-parent': 'その場所へは移せません。', gone: 'この文書は、ほかの端末で消されました。',
    conflict: 'ほかの人の保存と重なりました。少し待って、もう一度保存してください。', network: '保存できませんでした。通信を確認して、もう一度お試しください。', storage: 'この端末に保存できませんでした。空き容量を確認してください。'
  });
  const TOOLS = [['h1', '見出し'], ['h2', '小見出し'], ['bold', '太字'], ['ul', '箇条書き'], ['ol', '番号'], ['check', 'チェック'], ['in', '字下げ'], ['out', '戻す'], ['quote', '引用'], ['table', '表'], ['link', 'リンク'], ['task', 'タスク']];
  const HELP = [['# 見出し', '見出し（## で小さく）'], ['・項目', '箇条書き。先頭に空白を足すと1段下がる'], ['1. 項目', '番号つき'], ['[ ] 項目', 'チェック。読む画面で押せる'], ['| 品名 | 数 |', '表。Excelの表はそのまま貼り付けられる'],
    ['**文字**', '太字'], ['> 文', '引用'], ['#12', 'タスクの呼び出し。# に続けて件名を打つと候補が出る'], ['画像', '本文の欄に貼り付けるか、下の「添付」から入れる'], ['```', '上下の行に置くと、間をそのまま表示（コマンドなど）'], ['---', '区切り線']];

  const css = `
.doc-layout{display:grid;grid-template-columns:260px minmax(0,1fr);gap:18px;align-items:start}
.doc-side{padding:14px 10px;border:1px solid var(--line);border-radius:12px;background:var(--paper);min-width:0}
.doc-side-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:0 6px 8px}
.doc-side-head button{display:inline-flex;align-items:center;gap:5px}
.doc-side input{width:100%;min-height:42px;margin-bottom:8px;padding:0 11px;border:1px solid var(--line);border-radius:9px;background:var(--bg);color:var(--ink);font:inherit;font-size:13px}
.project-view .doc-tree{list-style:none;padding:0;max-height:62vh;overflow:auto;scrollbar-width:thin}
.doc-tree button,.doc-side-links{display:flex;align-items:center;gap:8px;width:100%;min-height:40px;padding:6px 8px 6px calc(8px + var(--depth,0)*16px);border:0;border-radius:8px;background:transparent;color:var(--ink);font-size:13px;line-height:1.45;text-align:left;overflow-wrap:anywhere}
.doc-tree button:hover,.doc-side-links:hover{background:var(--hover)}
.doc-tree button[aria-current=page],.doc-side-links[aria-current=page]{background:var(--accent-bg);color:var(--accent-dark);font-weight:650}
.doc-tree svg,.doc-side-links svg{flex:none;color:var(--muted)}
.doc-side-links{margin-top:8px;padding-top:10px;border-top:1px solid var(--line-soft);border-radius:0 0 8px 8px}
.doc-side-links small{margin-left:auto;color:var(--muted)}
.doc-main{min-width:0}
.doc-head{display:flex;flex-wrap:wrap;align-items:flex-start;gap:8px 14px;margin-bottom:12px}
.doc-head>div:first-child{flex:1 1 240px;min-width:0}
.project-view .doc-head h2{font-size:22px;line-height:1.45;overflow-wrap:anywhere}
.doc-meta{color:var(--muted);font-size:12px;line-height:1.7}
.doc-actions{display:flex;flex-wrap:wrap;gap:8px}
.doc-actions button,.doc-actions summary{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:44px}
.doc-back{display:none;align-items:center;gap:4px;min-height:44px;padding:0 8px 0 0;border:0;background:none;color:var(--accent-dark);font-size:13px;font-weight:650}
.doc-menu{position:relative}
.doc-menu summary{list-style:none;padding:0 14px;border:1px solid var(--line);border-radius:9px;background:var(--paper);font-size:13px;font-weight:650;cursor:pointer}
.doc-menu summary::-webkit-details-marker{display:none}
.doc-menu>div{position:absolute;right:0;top:calc(100% + 5px);z-index:12;display:grid;min-width:210px;padding:6px;border:1px solid var(--line);border-radius:11px;background:var(--paper);box-shadow:0 12px 34px rgba(20,31,60,.18)}
.doc-menu>div button{justify-content:flex-start;width:100%;padding:0 12px;border:0;border-radius:7px;background:transparent;color:var(--ink);font-size:13px;text-align:left}
.doc-menu>div button:hover{background:var(--hover)}
.doc-menu>div .project-danger{color:var(--red)}
.doc-peers{display:flex;align-items:center;gap:8px;margin:0 0 12px;padding:9px 13px;border-radius:9px;background:var(--accent-bg);color:var(--accent-dark);font-size:13px}
.doc-peers:empty{display:none}
.doc-body{max-width:860px;font-size:15px;line-height:1.85;overflow-wrap:anywhere}
.doc-body :is(p,ul,ol,h3,h4,h5,blockquote,pre,.doc-table){margin:0 0 .85em}
.doc-body :is(h3,h4,h5){margin-top:1.5em;line-height:1.5;scroll-margin-top:90px}
.doc-body>:first-child{margin-top:0}
.project-view .doc-body h3{font-size:20px;padding-bottom:6px;border-bottom:1px solid var(--line)}
.project-view .doc-body h4{font-size:17px}.project-view .doc-body h5{font-size:15px}
.doc-body :is(ul,ol){padding-left:1.7em}
.doc-body ul{list-style:disc}.doc-body ol{list-style:decimal}
.doc-body li>:is(ul,ol){margin:0}
.doc-body .doc-checks{list-style:none;padding-left:0}
.doc-body li>.doc-checks{padding-left:1.7em}
.doc-checks label{display:flex;gap:10px;align-items:flex-start;min-height:32px;padding:2px 0;cursor:pointer}
.doc-checks input{flex:none;width:18px;height:18px;margin:5px 0 0;accent-color:var(--accent)}
.doc-checks .is-done>label>span{color:var(--muted);text-decoration:line-through}
.doc-body blockquote{padding:4px 0 4px 14px;border:0;border-left:3px solid var(--line);border-radius:0;background:none;color:var(--ink-soft);font-size:inherit}
.doc-body a{color:var(--accent-dark);text-decoration:underline;text-underline-offset:2px}
.doc-body :is(code,pre){font-family:Consolas,"BIZ UDGothic",monospace;font-size:.92em}
.doc-body code{padding:1px 5px;border-radius:4px;background:var(--hover)}
.doc-body pre{padding:12px 14px;border:1px solid var(--line);border-radius:9px;background:var(--bg);overflow:auto;line-height:1.6;white-space:pre}
.doc-body pre code{padding:0;background:none}
.doc-body hr{margin:1.6em 0;border:0;border-top:1px solid var(--line)}
.doc-table{overflow:auto;max-width:100%}
.doc-table table{border-collapse:collapse;font-size:14px;line-height:1.6}
.doc-table :is(th,td){padding:7px 12px;border:1px solid var(--line);text-align:left;vertical-align:top;min-width:70px}
.doc-table th{background:var(--hover);font-weight:650}
.doc-task{display:inline-flex;align-items:baseline;gap:6px;max-width:100%;min-height:26px;padding:1px 8px;border:1px solid var(--line);border-radius:7px;background:var(--bg);color:var(--ink);font:inherit;font-size:.93em;line-height:1.5;text-align:left;vertical-align:baseline}
button.doc-task:hover{border-color:var(--accent);color:var(--accent-dark)}
.doc-task small{flex:none;color:var(--muted);font-size:12px}
.doc-task.is-done span{text-decoration:line-through;color:var(--muted)}
.doc-task.is-gone{color:var(--muted);border-style:dashed}
.doc-toc{margin:0 0 18px;padding:10px 14px;border:1px solid var(--line);border-radius:10px;background:var(--bg);font-size:13px}
.doc-toc summary{min-height:28px;font-weight:650;cursor:pointer}
.project-view .doc-toc ol{list-style:none;padding:4px 0 0}
.doc-toc button{min-height:32px;padding:2px 6px 2px calc(6px + var(--depth)*16px);border:0;background:none;color:var(--accent-dark);font-size:13px;text-align:left}
.doc-toc button:hover{text-decoration:underline}
.doc-make{position:fixed;z-index:40;display:inline-flex;align-items:center;gap:6px;min-height:44px;padding:0 14px;border:0;border-radius:10px;background:var(--ink);color:var(--paper);font-size:13px;font-weight:650;box-shadow:0 8px 22px rgba(20,31,60,.28)}
.doc-title{width:100%;min-height:48px;padding:0 13px;border:1px solid var(--line);border-radius:9px;background:var(--bg);color:var(--ink);font:inherit;font-size:18px;font-weight:650}
.doc-tools{display:flex;flex-wrap:wrap;gap:4px;margin:12px 0 8px}
.doc-tools button{min-width:44px;min-height:40px;padding:0 11px;border:1px solid var(--line);border-radius:8px;background:var(--paper);color:var(--ink);font-size:12px}
.doc-tools button:hover{background:var(--hover);border-color:var(--accent)}
.doc-split{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
.doc-split textarea{width:100%;height:max(320px,calc(100dvh - 500px));padding:14px;border:1px solid var(--line);border-radius:10px;background:var(--bg);color:var(--ink);font:inherit;font-size:14px;line-height:1.8;resize:vertical;tab-size:2}
.doc-preview{height:max(320px,calc(100dvh - 500px));padding:14px 16px;border:1px solid var(--line-soft);border-radius:10px;overflow:auto}
.project-actions.doc-switch{display:none}
.doc-layout.is-writing{grid-template-columns:minmax(0,1fr)}.doc-layout.is-writing .doc-side{display:none}
.doc-foot{display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px;margin-top:12px}
.doc-foot .doc-meta{flex:1 1 200px}
.doc-help{margin-top:10px;font-size:13px}
.doc-help summary{min-height:32px;color:var(--accent-dark);cursor:pointer}
.project-view .doc-help dl{display:grid;grid-template-columns:auto minmax(0,1fr);gap:4px 16px;padding-top:6px;line-height:1.7}
.doc-help dt{font-family:Consolas,"BIZ UDGothic",monospace;white-space:nowrap}
.doc-help dd{color:var(--ink-soft)}
.doc-pick{position:fixed;z-index:41;width:min(360px,calc(100vw - 24px));margin:0;padding:5px;border:1px solid var(--line);border-radius:10px;background:var(--paper);box-shadow:0 12px 34px rgba(20,31,60,.2);list-style:none}
.doc-pick li{display:flex;gap:8px;min-height:40px;padding:8px 10px;border-radius:7px;font-size:13px;line-height:1.5;cursor:pointer}
.doc-pick li[aria-selected=true],.doc-pick li:hover{background:var(--accent-bg);color:var(--accent-dark)}
.doc-pick small{margin-left:auto;flex:none;color:var(--muted)}
.doc-form{display:grid;gap:14px;max-width:520px}
.doc-form label{display:grid;gap:6px;font-size:13px;font-weight:650}
.doc-versions{display:grid;grid-template-columns:220px minmax(0,1fr);gap:18px;align-items:start}
.project-view .doc-versions ol{list-style:none;padding:0;max-height:66vh;overflow:auto}
.doc-versions li button{display:grid;gap:1px;width:100%;min-height:50px;padding:7px 10px;border:0;border-radius:8px;background:transparent;color:var(--ink);font-size:13px;text-align:left}
.doc-versions li button:hover{background:var(--hover)}
.doc-versions li button[aria-current=true]{background:var(--accent-bg);color:var(--accent-dark)}
.doc-versions li small{color:var(--muted);font-size:12px}
.doc-diff{border:1px solid var(--line);border-radius:10px;overflow:hidden;font-size:14px;line-height:1.75}
.doc-diff>div{display:grid;grid-template-columns:34px minmax(0,1fr);white-space:pre-wrap;overflow-wrap:anywhere}
.doc-diff b{text-align:center;font-weight:700;color:var(--muted);user-select:none}
.doc-diff .is-add{background:color-mix(in srgb,var(--p-green) 15%,transparent)}.doc-diff .is-add b{color:var(--p-green)}
.doc-diff .is-cut{background:color-mix(in srgb,var(--red) 12%,transparent)}.doc-diff .is-cut b{color:var(--red)}
.doc-diff .is-skip{grid-template-columns:1fr;padding:4px 14px;background:var(--hover);color:var(--muted);font-size:12px}
.doc-clash{margin:0 0 16px;padding:0;border:1px solid var(--line);border-radius:11px;overflow:hidden}
.doc-clash legend{padding:0 6px;margin-left:12px;font-size:13px;font-weight:650}
.doc-clash>div{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}
.doc-clash>div>label{display:grid;gap:6px;align-content:start;padding:12px 14px;cursor:pointer;font-size:13px}
.doc-clash>div>label+label{border-left:1px solid var(--line)}
.doc-clash label:has(:checked){background:var(--accent-bg)}
.doc-clash pre{margin:0;font:inherit;font-size:14px;line-height:1.75;white-space:pre-wrap;overflow-wrap:anywhere}
.doc-clash .is-all{display:flex;gap:8px;padding:11px 14px;border-top:1px solid var(--line);font-size:13px;cursor:pointer}
@media(max-width:1180px){.doc-split{grid-template-columns:minmax(0,1fr)}.project-actions.doc-switch{display:flex}
.doc-split:not(.is-preview) .doc-preview,.doc-split.is-preview textarea{display:none}}
@media(max-width:${NARROW}px){.doc-layout{grid-template-columns:minmax(0,1fr)}.doc-layout.has-doc .doc-side{display:none}.doc-back{display:inline-flex}
.project-view .doc-tree{max-height:none}.doc-versions{grid-template-columns:minmax(0,1fr)}.project-view .doc-versions ol{max-height:230px}.doc-tree button,.doc-side-links{min-height:46px}}
@media(max-width:600px){.doc-main .project-panel{padding:16px 14px}.doc-tools{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;margin-inline:-14px;padding-inline:14px}.doc-tools button{flex:none;min-height:44px}
.doc-split textarea,.doc-preview{height:max(260px,calc(100dvh - 470px))}.doc-split textarea{font-size:16px}
.doc-clash>div{grid-template-columns:1fr}.doc-clash>div>label+label{border-left:0;border-top:1px solid var(--line)}}`;
  const PRINT = 'h1{font-size:18pt;margin:0 0 2mm}h3{font-size:14pt;border-bottom:.3mm solid #999}h4{font-size:12pt}h5{font-size:11pt}p.meta{color:#555;font-size:9pt}table{border-collapse:collapse;width:100%}th,td{border:.2mm solid #888;padding:1.5mm 2.5mm;text-align:left;vertical-align:top}th{background:#eee}tr{break-inside:avoid}h3,h4,h5{break-after:avoid}pre{border:.2mm solid #aaa;padding:3mm;white-space:pre-wrap}blockquote{margin:0;padding-left:4mm;border-left:1mm solid #aaa}.doc-checks{list-style:none;padding-left:0}a{color:inherit}img{max-width:100%;max-height:200mm;vertical-align:top}';

  function create({ mount, esc, icon, notify, confirm, drafts, today, dateLabel, getProject, getProjects, getTasks, files, canWork, refresh, isActive, openProject, newTask, onLoaded, copyLink, linksMarkup, linkCount }) {
    const $ = selector => mount.querySelector(selector);
    const chosen = new Map();
    // edit は書いている文書、clash は重なった変更、log は変更履歴、wait は番号が付くのを待っているタスク。
    let mode = 'read', edit = null, clash = null, log = null, query = '', saving = false, forced = false, tocOpen = true, draftTimer = 0, previewTimer = 0, picks = null, makeLines = null;
    const waiting = [];

    const project = () => getProject();
    const docId = () => { const id = chosen.get(project()?.id) || ''; return store.find(id)?.project === project()?.id ? id : ''; };
    const { time } = files;
    const draftKey = () => edit.id || `new-${project().id}`;
    const say = result => notify(ERRORS[result.error] || ERRORS.network);
    // 編集中は、ほかの更新で書き直さない。自分の操作で画面を変えるときだけ描き直す。
    const redraw = () => { forced = true; try { refresh(); } finally { forced = false; } };
    const isHeld = () => !forced && Boolean((edit && $('#documentText, #documentClash')) || (mode === 'files' && $('#fileRows')) || $('.doc-menu[open]'));

    // ---- タスクの呼び出し --------------------------------------------------
    const byNumber = number => getTasks().find(task => task.number === number);
    function mention(number, still = false) {
      const task = byNumber(number);
      if (!task) return `<span class="doc-task is-gone">#${number}（見つからないタスク）</span>`;
      const inner = `#${number} <span>${esc(task.title)}</span> <small>${esc(task.status)}</small>`;
      return still ? `<span class="doc-task${task.completed ? ' is-done' : ''}">${inner}</span>` : `<button type="button" class="doc-task${task.completed ? ' is-done' : ''}" data-action="open" data-kind="tasks" data-id="${esc(task.id)}">${inner}</button>`;
    }

    // 本文に入れた画像。まだ保存していない文書には、画像は付けられない。
    const pictures = id => id ? (file, label) => files.figure(id, file, label) : null;
    // 添付の欄や貼り付けから呼ばれ、書いている本文のカーソルの所へ画像を入れる。引数なしは、いま入れられるかどうか。
    files.setInserter(item => {
      if (!isActive() || mode !== 'edit' || !edit?.id) return false;
      if (!item) return true;
      const box = area();
      if (item.key !== `document:${edit.id}` || !box || !/\.(?:png|jpe?g|webp)$/i.test(item.name)) return false;
      const { selectionStart: a, selectionEnd: b, value } = box;
      replace(a, b, `${a && value[a - 1] !== '\n' ? '\n' : ''}![${item.name.replace(/\.\w+$/, '').replace(/[[\]]/g, '')}](file:${item.id})\n`);
      return true;
    });

    // ---- 左の一覧 ----------------------------------------------------------
    function sideMarkup() {
      const all = store.tree(project().id), needle = query.trim(), matches = root.WorkBoardSearchText.matcher(needle), open = mode === 'files' || (mode === 'edit' && !edit.id) ? null : docId();
      const list = needle ? all.filter(item => matches(item.title)).map(item => ({ ...item, depth: 0 })) : all;
      const rows = list.map(item => `<li><button type="button" data-action="doc-open" data-id="${esc(item.id)}" style="--depth:${item.depth}" ${item.id === open ? 'aria-current="page"' : ''}>${icon('notes', 16)}<span>${esc(item.title)}</span></button></li>`).join('');
      const empty = store.state() === 'error' ? '文書の一覧を読み込めませんでした。' : store.state() !== 'ready' ? '読み込んでいます…' : needle ? '題名に合う文書はありません。' : 'まだ文書はありません。';
      return `<aside class="doc-side" aria-label="文書の一覧"><div class="doc-side-head"><h2>文書</h2>${canWork() && store.state() === 'ready' ? `<button type="button" class="text-button" data-action="doc-new">${icon('plus', 15)}追加</button>` : ''}</div>
${all.length > 7 || needle ? `<input type="search" id="documentQuery" value="${esc(query)}" placeholder="題名で探す" aria-label="文書を題名で探す">` : ''}
<div id="documentTree">${rows ? `<ul class="doc-tree">${rows}</ul>` : `<p class="project-note" style="padding:6px">${empty}</p>`}</div>
${files.available() ? `<button type="button" class="doc-side-links" data-action="doc-files" ${mode === 'files' ? 'aria-current="page"' : ''}>${icon('file', 16)}ファイル</button>` : ''}<button type="button" class="doc-side-links" data-action="doc-home" ${open === '' ? 'aria-current="page"' : ''}>${icon('link', 16)}資料へのリンク<small>${linkCount()}件</small></button></aside>`;
    }

    // ---- 読む --------------------------------------------------------------
    const peersText = () => { const names = store.current()?.editors || []; return names.length ? `${icon('edit', 15)}<span>${names.map(name => `${esc(name)}さん`).join('、')}が編集中です。${mode === 'edit' ? '離れた所なら、両方の変更が残ります。' : ''}</span>` : ''; };
    const back = (label = '文書の一覧') => `<button type="button" class="doc-back" data-action="doc-home">${icon('left', 16)}${label}</button>`;
    function readMarkup(item) {
      const now = store.current();
      if (!now || now.state === 'loading') return `${back()}<section class="project-panel"><p class="project-note">読み込んでいます…</p></section>`;
      if (now.state !== 'ready') return `${back()}<section class="project-panel"><p class="project-note">${now.state === 'missing' ? 'この文書は、ほかの端末で消されました。' : '文書を読み込めませんでした。通信を確認して、画面を開き直してください。'}</p></section>`;
      const editable = canWork(), heads = words.outline(now.text), siblings = store.tree(project().id).filter(other => other.parent === item.parent), at = siblings.findIndex(other => other.id === item.id);
      const act = (action, label, extra = '') => `<button type="button" data-action="${action}" ${extra}>${label}</button>`;
      return `${back()}<section class="project-panel"><div class="doc-head"><div><h2 id="documentTitle" tabindex="-1">${esc(item.title)}</h2><p class="doc-meta">${esc(item.by)}が${time(item.updatedAt)}に更新</p></div>
<div class="doc-actions">${editable ? `<button type="button" class="primary-button" data-action="doc-edit">${icon('edit', 16)}編集</button>` : ''}<details class="doc-menu"><summary aria-label="この文書のほかの操作">${icon('more', 17)}ほかの操作</summary><div>
${editable ? act('doc-new', '下に文書を追加', `data-id="${esc(item.id)}"`) + act('doc-move', '置き場所を変える') + (siblings.length > 1 ? act('doc-shift', '1つ上へ', `data-value="-1"${at ? '' : ' disabled'}`) + act('doc-shift', '1つ下へ', `data-value="1"${at < siblings.length - 1 ? '' : ' disabled'}`) : '') : ''}${act('doc-link', 'リンクをコピー')}${act('doc-log', '変更履歴')}${act('doc-print', '印刷')}${editable ? act('doc-delete', '削除', 'class="project-danger"') : ''}</div></details></div></div>
<p class="doc-peers" id="documentPeers" role="status">${peersText()}</p>
${heads.length > 2 ? `<details class="doc-toc"${tocOpen ? ' open' : ''}><summary>目次</summary><ol>${heads.map(head => `<li><button type="button" data-action="doc-jump" data-value="${head.id}" style="--depth:${head.level - 1}">${esc(head.text)}</button></li>`).join('')}</ol></details>` : ''}
<div class="doc-body" id="documentBody">${now.text.trim() ? words.markup(now.text, { mention, canCheck: editable, picture: pictures(item.id) }) : `<p class="project-note">まだ本文がありません。${editable ? '「編集」から書き始めてください。' : ''}</p>`}</div></section>${files.section('document', item.id, 'project-panel')}`;
    }
    function homeMarkup() {
      const all = store.tree(project().id), recent = [...all].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 5);
      const first = store.state() === 'ready' && !all.length && canWork() ? `<section class="project-panel"><h2>手順書や議事録を、ここに残せます</h2><p class="project-note" style="margin:8px 0 14px">見出し、表、チェックを使えます。タスクを「#12」のように呼び出すと、いまの状態が一緒に表示されます。</p><div class="project-actions"><button type="button" class="primary-button" data-action="doc-new">${icon('plus', 16)}最初の文書を書く</button></div></section>` : '';
      return `<div class="project-stack">${first}${recent.length ? `<section class="project-panel"><div class="project-panel-head"><h2>最近更新した文書</h2></div><ol class="project-feed">${recent.map(item => `<li><button type="button" data-action="doc-open" data-id="${esc(item.id)}"><strong>${esc(item.title)}</strong><time>${time(item.updatedAt)}</time><small>${esc(item.by)}が更新</small></button></li>`).join('')}</ol></section>` : ''}${linksMarkup()}</div>`;
    }

    // ---- 書く --------------------------------------------------------------
    const changed = () => edit.title !== edit.base.title || edit.text !== edit.base.text;
    const countText = () => `${edit.text.length.toLocaleString('ja-JP')}文字${changed() ? '・保存していない変更があります（この端末に控えています）' : ''}`;
    function editMarkup() {
      return `<section class="project-panel" aria-label="${edit.id ? '文書の編集' : '新しい文書'}">
${edit.restored ? `<div class="draft-banner" role="group" aria-label="前回の入力"><p>前回の書きかけを開いています。<small>${time(edit.restored)}の入力${edit.stale ? '。そのあと、ほかの人が更新しています。保存するときに合わせます。' : ''}</small></p><button type="button" class="secondary-button" data-action="doc-undraft">書きかけを破棄する</button></div>` : ''}
<p class="doc-peers" id="documentPeers" role="status">${peersText()}</p>
<input class="doc-title" id="documentName" maxlength="${store.LIMITS.title}" value="${esc(edit.title)}" placeholder="題名" aria-label="題名" required>
<div class="doc-tools" role="toolbar" aria-label="書式">${TOOLS.map(([id, label]) => `<button type="button" data-action="doc-tool" data-value="${id}">${label}</button>`).join('')}</div>
<div class="doc-switch project-actions" style="margin-bottom:8px"><button type="button" class="secondary-button" data-action="doc-preview" aria-pressed="${edit.preview}">${edit.preview ? '書く画面へ戻る' : '仕上がりを見る'}</button></div>
<div class="doc-split${edit.preview ? ' is-preview' : ''}"><textarea id="documentText" maxlength="${store.LIMITS.text}" aria-label="本文" placeholder="本文を入力します。" spellcheck="false">${esc(edit.text)}</textarea><div class="doc-preview doc-body" id="documentPreview" tabindex="0" role="region" aria-label="仕上がり">${previewMarkup()}</div></div>
<div class="doc-foot"><p class="doc-meta" id="documentCount" role="status">${countText()}</p><div class="project-actions"><button type="button" class="secondary-button" data-action="doc-cancel">やめる</button><button type="button" class="primary-button" data-action="doc-save">保存</button></div></div>
<details class="doc-help"><summary>書き方</summary><dl>${HELP.map(([mark, note]) => `<dt>${esc(mark)}</dt><dd>${esc(note)}</dd>`).join('')}</dl></details></section>${edit.id ? files.section('document', edit.id, 'project-panel') : ''}`;
    }
    const previewMarkup = () => words.markup(edit.text, { mention: number => mention(number, true), prefix: 'preview', picture: pictures(edit.id) }) || '<p class="project-note">書いた内容の仕上がりが、ここに出ます。</p>';
    function startEdit(id, parent = '') {
      const item = store.find(id), now = store.current();
      if (id && now?.state !== 'ready') return;
      const base = { title: item?.title || '', text: id ? now.text : '', revision: id ? now.revision : 0 };
      edit = { id, parent, base, title: base.title, text: base.text, preview: false, restored: 0, stale: false };
      const draft = drafts.read('document', draftKey());
      if (draft && (draft.title !== base.title || draft.text !== base.text) && (!id || draft.base)) {
        Object.assign(edit, { title: draft.title, text: draft.text, parent: draft.parent && store.find(draft.parent) ? draft.parent : parent, base: draft.base || base, restored: draft.at, stale: Boolean(id && draft.base.revision !== now.revision) });
      }
      mode = 'edit'; redraw();
      $(edit.title ? '#documentText' : '#documentName')?.focus({ preventScroll: true });
      void store.setEditing(id);
    }
    function keepDraft() {
      clearTimeout(draftTimer); draftTimer = 0;
      if (!edit) return;
      if (changed()) drafts.write('document', draftKey(), { title: edit.title, text: edit.text, base: edit.base, parent: edit.parent });
      else drafts.clear('document', draftKey());
    }
    // 画面を離れる。書きかけはこの端末に残り、次に開いたときに続きから書ける。
    function leave() {
      if (edit) { keepDraft(); if (changed()) notify('書きかけは、この端末に残しました。次に編集するときに続けられます。'); }
      closePick(); hideMake(); $('.doc-menu[open]')?.removeAttribute('open');
      edit = clash = log = null; mode = 'read'; files.leavePage();
      void store.setEditing('');
    }
    async function save(choice = null) {
      if (saving || !edit) return;
      const target = edit, title = target.title.trim();
      if (!title) { notify(ERRORS['invalid-title']); $('#documentName')?.focus(); return; }
      if (!choice && target.id && !changed()) { leave(); return redraw(); }
      if (root.WorkBoardPolicy?.mayWrite(...(choice ? [choice.text] : [title, target.text])) === false) return;
      saving = true;
      mount.querySelectorAll('[data-action="doc-save"],[data-action="doc-settle"]').forEach(item => { item.disabled = true; item.textContent = '保存中…'; });
      const key = draftKey(), from = choice || { text: target.text, base: target.base };
      const result = target.id ? await store.save(target.id, { title: title === target.base.title ? undefined : title, ...from }) : await store.create({ project: project().id, title, text: target.text, parent: target.parent });
      saving = false;
      if (edit !== target) return;
      if (result.ok) {
        clearTimeout(draftTimer); draftTimer = 0;
        drafts.clear('document', key);
        edit = clash = null; mode = 'read';
        if (result.id) chosen.set(project().id, result.id);
        void store.setEditing('');
        notify(result.merged ? 'ほかの人の変更と合わせて保存しました。' : '文書を保存しました。');
        redraw();
        $('#documentTitle')?.focus({ preventScroll: true });
        return;
      }
      if (result.error === 'overlap') { clash = { parts: result.parts, latest: result.latest, choices: result.parts.filter(part => part.type === 'both').map(() => 'mine') }; mode = 'clash'; redraw(); $('#documentClash')?.focus({ preventScroll: true }); return; }
      if (result.error === 'gone') { target.id = ''; target.base = { title: '', text: '', revision: 0 }; keepDraft(); notify('この文書は、ほかの端末で消されました。もう一度保存すると、新しい文書として残せます。'); } else say(result);
      mount.querySelectorAll('[data-action="doc-save"],[data-action="doc-settle"]').forEach(item => { item.disabled = false; item.textContent = item.dataset.action === 'doc-save' ? '保存' : 'この内容で保存'; });
    }

    // ---- 同じ段落が重なったとき --------------------------------------------
    function clashMarkup() {
      let index = -1, near = '';
      const block = lines => lines.length ? `<pre>${esc(lines.join('\n')) || '（空の行）'}</pre>` : '<pre class="project-note">（この部分を消した）</pre>';
      const rows = clash.parts.map(part => {
        if (part.type === 'same') { near = part.lines.findLast(line => line.trim()) || near; return ''; }
        index += 1;
        const choice = (value, label) => `<input type="radio" name="clash${index}" data-doc-clash="${index}" value="${value}" ${clash.choices[index] === value ? 'checked' : ''}> ${label}`;
        return `<fieldset class="doc-clash"><legend>${index + 1}か所目${near ? `（「${esc(words.plainInline(near).slice(0, 30))}」の後）` : ''}</legend><div><label><span>${choice('mine', 'あなたの文章')}</span>${block(part.mine)}</label><label><span>${choice('theirs', `${esc(clash.latest.by)}さんの文章`)}</span>${block(part.theirs)}</label></div><label class="is-all">${choice('all', '両方を残す')}</label></fieldset>`;
      }).join('');
      return `<section class="project-panel" id="documentClash" tabindex="-1" aria-label="重なった変更"><h2>${esc(clash.latest.by)}さんと、同じ所を直しました</h2><p class="project-note" style="margin:8px 0 16px">残す文章を選んでください。ほかの所の変更は、両方とも入っています。</p>${rows}
<div class="project-actions"><button type="button" class="primary-button" data-action="doc-settle">この内容で保存</button><button type="button" class="secondary-button" data-action="doc-unsettle">編集に戻る</button></div></section>`;
    }

    // ---- 変更履歴 ----------------------------------------------------------
    async function openLog() {
      const id = docId(), own = log = { id, list: null, revision: 0, text: null, before: null, error: false };
      mode = 'log'; redraw();
      try { own.list = await store.versions(id); } catch (error) { console.warn('変更履歴を読み込めませんでした', error); own.error = true; }
      if (log !== own) return;
      if (own.list?.length) return showVersion(own.list[0].revision);
      redraw();
    }
    async function showVersion(revision) {
      const own = log, at = own.list.findIndex(item => item.revision === revision), older = own.list[at + 1];
      Object.assign(own, { revision, text: null, before: null });
      redraw();
      try {
        const [text, before] = await Promise.all([store.versionText(own.id, revision), older ? store.versionText(own.id, older.revision) : '']);
        if (log === own && own.revision === revision) { own.text = text; own.before = before; redraw(); mount.querySelector(`.doc-versions [data-value="${revision}"]`)?.focus({ preventScroll: true }); }
      } catch (error) { console.warn('版を読み込めませんでした', error); if (log === own) { own.error = true; redraw(); } }
    }
    function diffMarkup(before, after) {
      const rows = words.diff(before, after), show = rows.map(() => false);
      rows.forEach((row, index) => { if (row.type !== 'same') for (let at = index - CONTEXT; at <= index + CONTEXT; at += 1) if (rows[at]) show[at] = true; });
      if (!show.includes(true)) return '<p class="project-note">文章の違いはありません。</p>';
      let html = '', hidden = 0;
      const flush = () => { if (hidden) html += `<div class="is-skip">変わっていない${hidden}行</div>`; hidden = 0; };
      rows.forEach((row, index) => {
        if (!show[index]) { hidden += 1; return; }
        flush();
        const [cls, mark, label] = { add: ['is-add', '＋', '足した行'], cut: ['is-cut', '－', '消した行'], same: ['', '', ''] }[row.type];
        html += `<div class="${cls}"><b${label ? ` role="img" aria-label="${label}"` : ''}>${mark}</b><span>${esc(row.text) || '&nbsp;'}</span></div>`;
      });
      flush();
      return `<div class="doc-diff">${html}</div>`;
    }
    function logMarkup(item) {
      const head = `<div class="doc-head"><div><h2>「${esc(item.title)}」の変更履歴</h2><p class="doc-meta">新しい${store.LIMITS.versions}版までを残します。同じ人が10分以内に続けて保存した分は、1つにまとめます。</p></div><div class="doc-actions"><button type="button" class="secondary-button" data-action="doc-read">文書に戻る</button></div></div>`;
      if (log.error) return `<section class="project-panel">${head}<p class="project-note">変更履歴を読み込めませんでした。通信を確認して、もう一度開いてください。</p></section>`;
      if (!log.list) return `<section class="project-panel">${head}<p class="project-note">読み込んでいます…</p></section>`;
      const latest = log.list[0]?.revision, chosenRow = log.list.find(row => row.revision === log.revision), oldest = log.list.at(-1)?.revision === log.revision;
      const list = log.list.map(row => `<li><button type="button" data-action="doc-version" data-value="${row.revision}" aria-current="${row.revision === log.revision}"><span>${time(row.at)}${row.revision === latest ? '（いま）' : ''}</span><small>${esc(row.by)}・${row.size.toLocaleString('ja-JP')}文字${row.from ? '・前の版に戻した' : ''}</small></button></li>`).join('');
      const body = !chosenRow ? '' : log.text === null ? '<p class="project-note">読み込んでいます…</p>'
        : `<div class="project-panel-head"><h3>${oldest && latest === log.revision ? '最初の内容' : oldest ? '残っている中で最も古い版' : '1つ前の版との違い'}</h3>${canWork() && log.revision !== latest ? '<button type="button" class="secondary-button" data-action="doc-restore">この版に戻す</button>' : ''}</div>${oldest ? `<div class="doc-body">${words.markup(log.text, { mention: number => mention(number, true), picture: pictures(item.id) }) || '<p class="project-note">本文はありません。</p>'}</div>` : diffMarkup(log.before ?? '', log.text)}`;
      return `<section class="project-panel">${head}<div class="doc-versions"><ol aria-label="版">${list}</ol><div>${body}</div></div></section>`;
    }

    // ---- 置き場所 ----------------------------------------------------------
    let movingTo = '';
    function moveMarkup(item) {
      const target = movingTo || item.project, below = new Set([item.id, ...store.descendants(item.id)]);
      const parents = store.tree(target).filter(other => !below.has(other.id) && store.canPlace(item.id, other.id));
      const option = (value, label, selected) => `<option value="${esc(value)}"${selected ? ' selected' : ''}>${esc(label)}</option>`;
      return `<section class="project-panel"><h2 style="margin-bottom:14px">「${esc(item.title)}」の置き場所</h2><div class="doc-form"><label>プロジェクト<select id="documentProject">${getProjects().filter(each => !each.archived || each.id === item.project).map(each => option(each.id, each.name, each.id === target)).join('')}</select></label>
<label>上の文書<select id="documentParent">${option('', 'なし（いちばん上）', target !== item.project || !item.parent)}${parents.map(other => option(other.id, '　'.repeat(other.depth) + other.title, target === item.project && other.id === item.parent)).join('')}</select></label>
${below.size > 1 ? `<p class="project-note">下にある文書${below.size - 1}件も一緒に移ります。</p>` : ''}<div class="project-actions"><button type="button" class="primary-button" data-action="doc-place">移す</button><button type="button" class="secondary-button" data-action="doc-read">やめる</button></div></div></section>`;
    }

    // ---- 画面全体 ----------------------------------------------------------
    function markup() {
      store.open();
      const id = docId(), item = store.find(id);
      if (!item && ['log', 'move'].includes(mode)) mode = 'read';
      store.watch(id);
      const main = mode === 'files' ? files.pageMarkup(project()) : mode === 'edit' ? editMarkup() : mode === 'clash' ? clashMarkup() : !item ? homeMarkup() : mode === 'log' ? logMarkup(item) : mode === 'move' ? moveMarkup(item) : readMarkup(item);
      return `<div class="doc-layout${item || mode !== 'read' ? ' has-doc' : ''}${['edit', 'clash'].includes(mode) ? ' is-writing' : ''}">${sideMarkup()}<div class="doc-main">${main}</div></div>`;
    }
    function open(id) { if (edit || mode !== 'read') leave(); chosen.set(project().id, id); redraw(); if (id) mount.querySelector('#workspace')?.scrollIntoView?.({ block: 'start' }); }
    async function print() {
      const item = store.find(docId()), now = store.current();
      if (now?.state !== 'ready') return;
      const picture = await files.printable(item.id, words.pictures(now.text));
      root.WorkBoardPrintSheet.print({ label: '文書の印刷', title: esc(item.title), style: PRINT, body: `<h1>${esc(item.title)}</h1><p class="meta">${esc(project().name)}・${esc(item.by)}が${time(item.updatedAt)}に更新</p>${words.markup(now.text, { mention: number => { const task = byNumber(number); return task ? `#${number} ${esc(task.title)}（${esc(task.status)}）` : `#${number}`; }, picture })}` });
    }

    async function action(element) {
      const { action: name, id, value } = element.dataset;
      element.closest('.doc-menu')?.removeAttribute('open');
      if (name === 'doc-open') return open(id);
      if (name === 'doc-home') return open('');
      if (name === 'doc-files') { leave(); mode = 'files'; redraw(); $('#filePageTitle')?.focus({ preventScroll: true }); return; }
      if (name === 'doc-new') { if (edit) leave(); return startEdit('', id || ''); }
      if (name === 'doc-edit') return startEdit(docId());
      if (name === 'doc-save') return save();
      if (name === 'doc-cancel') {
        if (changed() && !confirm('書きかけの変更を破棄しますか？')) return;
        drafts.clear('document', draftKey()); edit.title = edit.base.title; edit.text = edit.base.text; leave(); return redraw();
      }
      if (name === 'doc-undraft') { if (!confirm('書きかけを破棄して、保存済みの内容から始めますか？')) return; drafts.clear('document', draftKey()); clearTimeout(draftTimer); draftTimer = 0; return startEdit(edit.id, edit.parent); }
      if (name === 'doc-preview') { edit.preview = !edit.preview; redraw(); $('[data-action="doc-preview"]')?.focus({ preventScroll: true }); return; }
      if (name === 'doc-tool') return tool(value);
      if (name === 'doc-settle') return save({ text: words.resolve(clash.parts, clash.choices), base: clash.latest });
      if (name === 'doc-unsettle') { clash = null; mode = 'edit'; return redraw(); }
      if (name === 'doc-jump') { const spot = mount.querySelector(`#doc-h${value}`); spot?.scrollIntoView({ block: 'start', behavior: root.matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' }); spot?.focus({ preventScroll: true }); return; }
      if (name === 'doc-log') return openLog();
      if (name === 'doc-version') return showVersion(Number(value));
      if (name === 'doc-read') { log = null; mode = 'read'; return redraw(); }
      if (name === 'doc-move') { movingTo = ''; mode = 'move'; redraw(); $('#documentProject')?.focus({ preventScroll: true }); return; }
      if (name === 'doc-print') return print();
      if (name === 'doc-make') return makeTask();
      if (saving) return;
      saving = true;
      try {
        if (name === 'doc-shift') { const result = await store.shift(docId(), Number(value)); if (!result.ok) say(result); return redraw(); }
        if (name === 'doc-place') {
          const target = $('#documentProject').value, moved = docId(), result = await store.place(moved, { project: target, parent: $('#documentParent').value });
          if (!result.ok) return say(result);
          mode = 'read'; notify('文書を移しました。'); chosen.set(target, moved);
          return target === project().id ? redraw() : openProject(target);
        }
        if (name === 'doc-restore') {
          const row = log.list.find(item => item.revision === log.revision);
          if (!confirm(`${time(row.at)}の内容に戻しますか？\nいまの内容も、変更履歴に残ります。`)) return;
          const result = await store.restore(log.id, row.revision);
          if (!result.ok) return say(result);
          notify('前の版の内容に戻しました。');
          return void openLog();
        }
        if (name === 'doc-link') { $('.doc-menu').open = false; return void copyLink(`${project().id}.${docId()}`); }
        if (name === 'doc-delete') {
          const item = store.find(docId()), under = store.all().filter(other => other.parent === item.id).length;
          if (!confirm(`「${item.title}」を削除しますか？\n${root.WorkBoardTrash.advice()}${under ? `\n下にある文書${under}件は、1段上に残ります。` : ''}`)) return;
          const attached = files.countOf(item.id), result = await store.remove(item.id);
          if (!result.ok) return say(result);
          notify(attached ? `文書を削除しました。付いていた${attached}件は、ごみ箱から完全に消えるまで「ファイル」の「ボード全体」に残ります。` : '文書を削除しました。'); chosen.set(project().id, ''); return redraw();
        }
      } finally { saving = false; }
    }

    // ---- 本文の入力 --------------------------------------------------------
    const area = () => $('#documentText');
    // ブラウザの「元に戻す」が効くよう、入力として書き換える。
    function replace(from, to, text, start = from + text.length, end = start) {
      const box = area();
      box.focus({ preventScroll: true });
      box.setSelectionRange(from, to);
      const before = box.value;
      let done = false;
      try { done = text ? document.execCommand('insertText', false, text) : document.execCommand('delete'); } catch { /* 下の方法で書き換える */ }
      if (!done || (box.value === before && before.slice(from, to) !== text)) { box.setRangeText(text, from, to, 'end'); typed(box); }
      box.setSelectionRange(start, end);
    }
    const linesAt = box => { const from = box.value.lastIndexOf('\n', box.selectionStart - 1) + 1, next = box.value.indexOf('\n', Math.max(box.selectionStart, box.selectionEnd - (box.selectionEnd > box.selectionStart && box.value[box.selectionEnd - 1] === '\n' ? 1 : 0))); return [from, next < 0 ? box.value.length : next]; };
    function tool(kind) {
      const box = area();
      if (!box) return;
      if (edit.preview) { edit.preview = false; $('.doc-split').classList.remove('is-preview'); const toggle = $('[data-action="doc-preview"]'); toggle.textContent = '仕上がりを見る'; toggle.setAttribute('aria-pressed', 'false'); }
      const { selectionStart: a, selectionEnd: b, value } = box, picked = value.slice(a, b);
      if (kind === 'bold') { const inner = picked || '太字'; return replace(a, b, `**${inner}**`, a + 2, a + 2 + inner.length); }
      if (kind === 'link') { const isUrl = /^https?:\/\/\S+$/.test(picked), label = isUrl ? '表示する文字' : picked || '表示する文字', text = `[${label}](${isUrl ? picked : 'https://'})`; return isUrl || !picked ? replace(a, b, text, a + 1, a + 1 + label.length) : replace(a, b, text, a + text.length - 1); }
      if (kind === 'task') { const gap = a && !/\s/.test(value[a - 1]) ? ' ' : ''; replace(a, b, `${gap}#`); return suggest(true); }
      const [from, to] = linesAt(box), lines = value.slice(from, to).split('\n');
      if (kind === 'table') { const lead = value.slice(from, to).trim() ? '\n\n' : '', at = lead ? to : from; return replace(at, to, `${lead}| 項目 | 内容 |\n| --- | --- |\n|  |  |\n`, at + lead.length + 2, at + lead.length + 4); }
      const next = (kind === 'in' || kind === 'out' ? words.indent(lines, kind === 'in' ? 1 : -1) : words.mark(lines, kind)).join('\n');
      return lines.length > 1 ? replace(from, to, next, from, from + next.length) : replace(from, to, next);
    }
    function typed(box) {
      edit.text = box.value;
      $('#documentCount').textContent = countText();
      clearTimeout(draftTimer); draftTimer = setTimeout(keepDraft, DRAFT_DELAY);
      clearTimeout(previewTimer); previewTimer = setTimeout(() => { const view = $('#documentPreview'); if (view && edit) view.innerHTML = previewMarkup(); }, PREVIEW_DELAY);
    }

    // ---- 「#」に続けて打ったときの候補 --------------------------------------
    function caretSpot(box, index) {
      const copy = document.createElement('div'), style = getComputedStyle(box), mark = document.createElement('span'), rect = box.getBoundingClientRect();
      for (const key of ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'padding', 'border', 'boxSizing', 'tabSize']) copy.style[key] = style[key];
      Object.assign(copy.style, { position: 'fixed', visibility: 'hidden', left: `${rect.left}px`, top: `${rect.top}px`, width: `${box.clientWidth + 2}px`, whiteSpace: 'pre-wrap', overflowWrap: 'break-word' });
      copy.textContent = box.value.slice(0, index); mark.textContent = '#'; copy.append(mark); box.after(copy);
      const spot = mark.getBoundingClientRect(); copy.remove();
      return { left: spot.left, top: Math.min(rect.bottom - 30, Math.max(rect.top, spot.top - box.scrollTop)), height: spot.height };
    }
    function closePick() { picks = null; $('#documentPick')?.remove(); area()?.removeAttribute('aria-activedescendant'); area()?.removeAttribute('aria-controls'); }
    // 行の先頭の「# 」は見出しなので、先頭では1文字以上打ったときだけ候補を出す。ボタンから開いたときは、すぐに出す。
    function suggest(always = false) {
      const box = area(), before = box.value.slice(0, box.selectionStart), match = /(?:^|[^\w#＃&/])[#＃]([^\s#＃]{0,20})$/.exec(before);
      if (!match || box.selectionStart !== box.selectionEnd || (!always && !match[1] && /(?:^|\n)[#＃]$/.test(before))) return closePick();
      const needle = root.WorkBoardSearchText.fold(match[1]), matches = root.WorkBoardSearchText.matcher(needle), own = project().id;
      const found = getTasks().filter(task => task.number && (String(task.number).startsWith(needle) || matches(task.title)))
        .sort((a, b) => (String(b.number) === needle) - (String(a.number) === needle) || (b.projectId === own) - (a.projectId === own) || a.completed - b.completed || b.number - a.number).slice(0, PICKS);
      if (!found.length) return closePick();
      closePick();
      picks = { from: box.selectionStart - match[1].length - 1, to: box.selectionStart, list: found, at: 0 };
      const spot = caretSpot(box, picks.from), list = document.createElement('ul');
      list.id = 'documentPick'; list.className = 'doc-pick'; list.setAttribute('role', 'listbox'); list.setAttribute('aria-label', 'タスクの候補');
      list.innerHTML = found.map((task, index) => `<li role="option" id="documentPick${index}" data-doc-pick="${index}" aria-selected="${!index}"><span>#${task.number} ${esc(task.title)}</span><small>${esc(task.status)}</small></li>`).join('');
      box.after(list);
      const size = list.getBoundingClientRect(), under = spot.top + spot.height + 6;
      list.style.left = `${Math.max(12, Math.min(spot.left, root.innerWidth - size.width - 12))}px`;
      list.style.top = `${under + size.height < root.innerHeight - 8 ? under : Math.max(8, spot.top - size.height - 6)}px`;
      box.setAttribute('aria-controls', 'documentPick'); box.setAttribute('aria-activedescendant', 'documentPick0');
    }
    function movePick(step) {
      picks.at = (picks.at + step + picks.list.length) % picks.list.length;
      mount.querySelectorAll('[data-doc-pick]').forEach((item, index) => item.setAttribute('aria-selected', String(index === picks.at)));
      area().setAttribute('aria-activedescendant', `documentPick${picks.at}`);
    }
    function take(index = picks.at) {
      const { from, to, list } = picks, rest = area().value[to] || '';
      closePick();
      replace(from, to, `#${list[index].number}${/^\s/.test(rest) ? '' : ' '}`);
      closePick();
    }

    // ---- 選んだ文をタスクにする ----------------------------------------------
    function hideMake() { makeLines = null; $('.doc-make')?.remove(); }
    function offerMake() {
      if (!isActive() || mode !== 'read' || !canWork()) return hideMake();
      const body = $('#documentBody'), view = body?.getRootNode(), selection = view?.getSelection?.() || document.getSelection();
      let range = null;
      try { range = selection?.getComposedRanges?.({ shadowRoots: [view] })[0] || null; } catch { /* 古い形では下の方法で読む */ }
      if (!range && selection?.rangeCount) range = selection.getRangeAt(0);
      const live = range && document.createRange();
      if (live) { live.setStart(range.startContainer, range.startOffset); live.setEnd(range.endContainer, range.endOffset); }
      const text = live && body?.contains(live.startContainer) && body.contains(live.endContainer) ? live.toString().trim() : '';
      if (!text) return hideMake();
      // 選択をまとめて読むと段落の切れ目が消えるため、行ごとの文字は選んだ部分の要素から拾う。
      const parts = [...body.querySelectorAll('p,li,h3,h4,h5,td,th,blockquote,pre')].filter(item => live.intersectsNode(item) && !item.querySelector('p,li,td')).map(item => item.textContent.trim()).filter(Boolean);
      const rect = live.getBoundingClientRect();
      let button = $('.doc-make');
      if (!button) { button = document.createElement('button'); button.type = 'button'; button.className = 'doc-make'; button.dataset.action = 'doc-make'; button.innerHTML = `${icon('plus', 15)}タスクにする`; body.after(button); }
      makeLines = { text, first: parts[0] || text };
      button.style.left = `${Math.max(12, Math.min(rect.left, root.innerWidth - 160))}px`;
      button.style.top = `${rect.bottom + 54 < root.innerHeight ? rect.bottom + 8 : Math.max(8, rect.top - 52)}px`;
    }
    function makeTask() {
      if (!makeLines) return;
      const { text, first } = makeLines, [title, ...rest] = text.split('\n').map(line => line.trim()).filter(Boolean), id = docId();
      hideMake();
      newTask({ title: title.slice(0, 80), desc: title.length > 80 ? text : rest.join('\n'), projectId: project().id, documentId: `${id}\n${first.slice(0, 200)}` });
    }
    // 登録したタスクに番号が付いたら、選んだ行の終わりに番号を書き足す。
    function taskCreated(mark, taskId) { const [id, ...line] = mark.split('\n'); waiting.push({ id, line: line.join('\n'), taskId }); void settleTasks(); }
    async function settleTasks() {
      for (const item of [...waiting]) {
        const task = getTasks().find(each => each.id === item.taskId);
        if (!task?.number) continue;
        waiting.splice(waiting.indexOf(item), 1);
        const now = store.current();
        if (now?.id !== item.id || now.state !== 'ready') continue;
        const lines = now.text.split('\n'), plain = value => words.plainInline(value).replace(/\s+/g, ' ').trim();
        const at = lines.findIndex(line => plain(line).includes(item.line.split('\n')[0].replace(/\s+/g, ' ').trim()) && !line.startsWith('|'));
        if (at >= 0) lines[at] = `${lines[at].trimEnd()} #${task.number}`; else lines.push(`#${task.number}`);
        const result = await store.save(item.id, { text: lines.join('\n'), base: now });
        if (!result.ok) notify(`タスク #${task.number} は登録しました。文書への書き足しはできませんでした。`);
      }
    }

    // ---- 入力の受け口 ------------------------------------------------------
    const mine = event => isActive() && event.target.closest?.('.doc-layout');
    mount.addEventListener('input', event => {
      if (!mine(event)) return;
      if (event.target.id === 'documentText') { typed(event.target); if (!event.isComposing) suggest(); }
      if (event.target.id === 'documentName') { edit.title = event.target.value; clearTimeout(draftTimer); draftTimer = setTimeout(keepDraft, DRAFT_DELAY); $('#documentCount').textContent = countText(); }
      if (event.target.id === 'documentQuery') { query = event.target.value; const holder = document.createElement('div'); holder.innerHTML = sideMarkup(); $('#documentTree').replaceWith(holder.querySelector('#documentTree')); }
    });
    mount.addEventListener('compositionend', event => { if (mine(event) && event.target.id === 'documentText') suggest(); });
    mount.addEventListener('change', event => {
      if (!mine(event)) return;
      const { docClash, docCheck } = event.target.dataset;
      if (docClash !== undefined) clash.choices[Number(docClash)] = event.target.value;
      if (event.target.id === 'documentProject') { movingTo = event.target.value; redraw(); $('#documentProject')?.focus({ preventScroll: true }); }
      if (docCheck !== undefined) void check(Number(docCheck), event.target);
    });
    async function check(line, box) {
      const now = store.current(), text = now?.state === 'ready' ? words.toggle(now.text, line) : null;
      if (saving || text === null) { box.checked = !box.checked; return; }
      saving = true;
      const result = await store.save(now.id, { text, base: now });
      saving = false;
      if (!result.ok) { box.checked = !box.checked; if (result.error === 'overlap') notify('ほかの人が先に変えました。最新の内容で、もう一度押してください。'); else say(result); }
      redraw();
      mount.querySelector(`[data-doc-check="${line}"]`)?.focus({ preventScroll: true });
    }
    mount.addEventListener('keydown', event => {
      if (event.key === 'Escape' && $('.doc-menu[open]')) { event.stopPropagation(); const menu = $('.doc-menu[open]'); menu.removeAttribute('open'); menu.querySelector('summary').focus(); return; }
      if (!mine(event) || mode !== 'edit') return;
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.isComposing && (event.key.toLowerCase() === 's' || event.key === 'Enter')) { event.preventDefault(); event.stopPropagation(); return void save(); }
      if (event.target.id !== 'documentText' || event.isComposing) return;
      if (picks) {
        const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
        if (step) { event.preventDefault(); return movePick(step); }
        if (event.key === 'Enter' || event.key === 'Tab') { event.preventDefault(); return take(); }
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); return closePick(); }
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'b') { event.preventDefault(); return tool('bold'); }
      if (event.key === 'Enter' && !event.shiftKey && !event.ctrlKey && !event.metaKey) {
        const box = event.target, at = box.selectionStart, from = box.value.lastIndexOf('\n', at - 1) + 1, next = words.continuation(box.value.slice(from, at));
        if (next === '' || at !== box.selectionEnd) return;
        event.preventDefault();
        if (next === null) replace(from, at, ''); else replace(at, at, `\n${next}`);
      }
    }, true);
    mount.addEventListener('paste', event => {
      if (event.target.id !== 'documentText') return;
      const pasted = event.clipboardData?.getData('text/plain') || '', area = event.target;
      const link = root.WorkBoardRichText.linkFor(area.value.slice(area.selectionStart, area.selectionEnd), pasted);
      if (link) { event.preventDefault(); return replace(area.selectionStart, area.selectionEnd, link); }
      const table = words.fromTsv(pasted);
      if (!table) return;
      event.preventDefault();
      const box = area, { selectionStart: a, selectionEnd: b, value } = box, lead = a && value[a - 1] !== '\n' ? '\n' : '';
      replace(a, b, `${lead}${table}\n`);
      notify('表として貼り付けました。');
    });
    mount.addEventListener('pointerdown', event => { const item = event.target.closest?.('[data-doc-pick]'); if (item) { event.preventDefault(); take(Number(item.dataset.docPick)); } });
    mount.addEventListener('focusout', event => { if (event.target.id === 'documentText') closePick(); });
    mount.addEventListener('scroll', () => { if (picks) closePick(); if (makeLines) hideMake(); }, true);
    root.addEventListener('scroll', () => { if (picks) closePick(); if (makeLines) hideMake(); }, { passive: true });
    mount.addEventListener('toggle', event => { if (event.target.classList?.contains('doc-toc')) tocOpen = event.target.open; }, true);
    mount.addEventListener('click', event => { const menu = $('.doc-menu[open]'); if (menu && !menu.contains(event.target)) menu.removeAttribute('open'); });
    let selecting = 0;
    document.addEventListener('selectionchange', () => { clearTimeout(selecting); if (isActive() && mode === 'read') selecting = setTimeout(offerMake, 180); });
    root.addEventListener('pagehide', () => { if (edit && draftTimer) keepDraft(); });

    // このタスクを呼び出している文書。タスクの詳細に出す。一覧がまだ届いていないときは、届いてから入れる。
    function citing(task) { store.open(); return `<section class="origin-task-section" data-doc-citing="${esc(task.id)}" hidden></section>`; }
    function fillCiting() {
      const box = $('[data-doc-citing]'), task = box && getTasks().find(item => item.id === box.dataset.docCiting);
      if (!box) return;
      const list = task?.number ? store.all().filter(item => item.tasks.includes(task.number)) : [];
      box.hidden = !list.length;
      box.innerHTML = `<div class="origin-task-related-head"><h3>このタスクが出てくる文書</h3></div><ol class="project-feed">${list.map(item => `<li><button type="button" data-action="document-show" data-id="${esc(item.id)}"><strong>${esc(item.title)}</strong><time>${time(item.updatedAt)}</time><small>${esc(getProjects().find(project => project.id === item.project)?.name || '')}</small></button></li>`).join('')}</ol>`;
    }

    store.subscribe(() => {
      void settleTasks(); fillCiting(); onLoaded();
      if (!isActive()) return;
      const peers = $('#documentPeers');
      if (peers && isHeld()) { peers.innerHTML = peersText(); return; }
      refresh();
    });

    return Object.freeze({
      markup, action, leave, isHeld, redraw, taskCreated, open(projectId, id) { if (edit || mode !== 'read') leave(); chosen.set(projectId, id); },
      count: projectId => { store.open(); return store.state() === 'ready' ? store.all().filter(item => item.project === projectId).length : null; },
      onData() { void settleTasks(); fillCiting(); if (mode === 'files') files.refresh(); }, fillCiting,
      citing, find: store.find, openId: docId,
      // 詳細検索で、題名を探すための一覧。
      titles() { store.open(); return store.all(); },
      // 業務メモの内容で、新しい文書を書き始める。保存するまでは文書にならず、元のメモは変えない。
      fromMemo(projectId, { title, body, runs }) {
        leave(); openProject(projectId);
        if (drafts.read('document', `new-${projectId}`) && !confirm('このプロジェクトに、書きかけの新しい文書があります。破棄して、メモの内容で始めますか？')) return;
        chosen.set(projectId, '');
        edit = { id: '', parent: '', base: { title: '', text: '', revision: 0 }, title: title.slice(0, store.LIMITS.title), text: words.fromNote(body, runs), preview: false, restored: 0, stale: false };
        mode = 'edit'; keepDraft(); redraw(); $('#documentText')?.focus({ preventScroll: true });
      }
    });
  }

  root.WorkBoardOriginDocuments = Object.freeze({ css, create });
})(globalThis);
