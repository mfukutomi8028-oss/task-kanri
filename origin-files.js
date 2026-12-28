// タスクと文書の「添付」の欄、その場で見る画面、プロジェクトのファイル一覧。
// 通信と保存は board-files.js が受け持つ。使えない環境（ログインなし・停止中）では、欄そのものを出さない。
(function installOriginFiles(root) {
  'use strict';
  const store = root.WorkBoardFiles;
  if (!store || root.WorkBoardOriginFiles) return;

  const STEP = 100, TEXT_VIEW = 200000, MB = 1000000;
  const ERRORS = Object.freeze({
    type: '付けられるのは、画像（PNG・JPEG・WebP）、PDF、Word、Excel、PowerPoint、テキスト、CSVです。古い形式（.docや.xls）は、新しい形式で保存し直してください。', empty: '中身が空のファイルです。', size: '1つ5MBまでです。大きなファイルは、共有フォルダーに置いて「資料へのリンク」に登録してください。',
    invalid: 'ファイルの中身を確かめられませんでした。マクロや外部へのリンクを含むもの、パスワード付きのもの、壊れたものは付けられません。', forbidden: 'ファイルを付ける・消す権限がありません。', missing: '付け先が見つかりません。ほかの端末で消された可能性があります。',
    conflict: '同じファイルを送る処理が重なりました。もう一度お試しください。', expired: '時間がかかりすぎたため、受け付けられませんでした。もう一度お試しください。', 'storage-limit': 'ボードに保存できる量（800MB）がいっぱいです。「資料」の「ファイル」で、使わないファイルを消してください。',
    'daily-limit': '1日に付けられる量（20MB）を超えました。明日、もう一度お試しください。', limit: '短い時間に多く使われたため、少し時間をおいてからお試しください。', unavailable: '届きませんでした。通信を確認して、もう一度お試しください。'
  });
  const GROUPS = [['image', '画像', ['png', 'jpg', 'jpeg', 'webp']], ['pdf', 'PDF', ['pdf']], ['word', 'Word', ['docx']], ['excel', 'Excel・CSV', ['xlsx', 'csv']], ['other', 'その他', ['pptx', 'txt']]];
  const SORTS = { new: '新しい順', name: '名前', kind: '種類', size: '大きい順', source: '付いている先' };
  const ACCEPT = Object.keys(store.TYPES).map(kind => `.${kind}`).join(',');

  const css = `
.file-box{min-width:0}
.file-head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px}
.file-head :is(h2,h3){margin:0}
.file-pick{position:relative;display:inline-flex;align-items:center;gap:7px;min-height:44px;cursor:pointer}
.file-pick input{position:absolute;inset:0;width:100%;opacity:0;cursor:pointer}
.file-pick:focus-within{outline:2px solid var(--accent);outline-offset:2px}
.file-box ul.file-list,.file-page ul.file-list{list-style:none;margin:0;padding:0}
.file-list li{display:flex;align-items:center;gap:6px;min-width:0;border-top:1px solid var(--line-soft)}
.file-list li:first-child{border-top:0}
.file-open{display:flex;align-items:center;gap:12px;flex:1 1 auto;min-width:0;min-height:52px;padding:6px 4px;border:0;border-radius:8px;background:none;color:var(--ink);font:inherit;font-size:14px;text-align:left}
.file-open:hover{background:var(--hover)}.file-open:hover strong{color:var(--accent-dark)}
.file-open>span{display:grid;gap:1px;min-width:0}
.file-open strong{font-weight:600;overflow-wrap:anywhere;line-height:1.5}
.file-open small,.file-note{color:var(--muted);font-size:12px;line-height:1.7}
:is(.file-box,.file-page) p.file-note{margin:6px 0 0;color:var(--muted);font-size:12px;line-height:1.7}:is(.file-box,.file-page) .file-note.is-warn{color:var(--warn)}
@media(hover:none){.file-note>span{display:none}}
.doc-main>.file-box{margin-top:14px}
.file-mark{flex:none;display:grid;place-items:center;width:44px;height:32px;border:1px solid var(--line);border-radius:6px;background:var(--bg);color:var(--ink-soft);font-size:11px;font-weight:700}
.file-mark[data-group=image]{color:var(--success)}.file-mark[data-group=pdf]{color:var(--red)}.file-mark[data-group=word]{color:var(--blue)}.file-mark[data-group=excel]{color:var(--success)}
.file-act{flex:none;display:inline-flex;align-items:center;justify-content:center;gap:6px;min-width:44px;min-height:44px;padding:0 8px;border:0;border-radius:8px;background:none;color:var(--ink-soft);font:inherit;font-size:12px}
.file-act:hover{background:var(--hover);color:var(--ink)}
.file-job{padding:8px 4px}.file-job>span{flex:1 1 auto;min-width:0;font-size:13px;line-height:1.6;overflow-wrap:anywhere}
.file-job p{margin:0;color:var(--red);font-size:12px;line-height:1.7}
.file-job progress{display:block;width:100%;height:4px;margin-top:5px;accent-color:var(--accent)}
.file-box.is-over,.is-over>.file-box{outline:2px dashed var(--accent);outline-offset:6px;border-radius:8px}
.doc-body .doc-figure{display:inline-block;max-width:100%;vertical-align:top}
.doc-figure button{display:block;max-width:100%;padding:0;border:1px solid var(--line);border-radius:8px;background:var(--bg);overflow:hidden;cursor:zoom-in}
.doc-figure img{display:block;max-width:100%;max-height:70vh;width:auto;height:auto}
.doc-figure .is-wait{display:grid;place-items:center;min-width:min(260px,70vw);min-height:120px;padding:12px;color:var(--muted);font-size:13px}
.doc-figure.is-gone{padding:6px 12px;border:1px dashed var(--line);border-radius:8px;color:var(--muted);font-size:13px}
.file-view{width:min(1100px,calc(100vw - 32px));height:min(900px,calc(100dvh - 32px));max-width:none;max-height:none;padding:0;border:0;border-radius:14px;background:var(--paper);color:var(--ink);box-shadow:var(--shadow)}
.file-view[open]{display:grid;grid-template-rows:auto minmax(0,1fr)}
.file-view::backdrop{background:rgba(15,23,42,.55)}
.file-view header{display:flex;align-items:center;gap:6px;padding:8px 10px 8px 18px;border-bottom:1px solid var(--line)}
.file-view h2{flex:1 1 auto;min-width:0;margin:0;font-size:15px;line-height:1.5;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.file-stage{display:grid;place-items:center;min-height:0;overflow:auto;background:var(--bg)}
.file-stage img{max-width:100%;height:auto;cursor:zoom-in}.file-stage:not(.is-large) img{max-height:100%;object-fit:contain}.file-stage.is-large{place-items:start}.file-stage.is-large img{max-width:none;cursor:zoom-out}
.file-stage iframe{width:100%;height:100%;border:0;background:#fff}
.file-stage pre{justify-self:stretch;align-self:start;margin:0;padding:18px 20px;font-family:Consolas,"BIZ UDGothic",monospace;font-size:13px;line-height:1.7;white-space:pre-wrap;overflow-wrap:anywhere}
.file-stage p{max-width:44em;padding:24px;text-align:center;line-height:1.8}
.file-usage{display:grid;gap:6px;margin:0 0 16px;font-size:13px;color:var(--ink-soft)}
.file-usage meter{width:min(360px,100%);height:10px}
.file-filter{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:8px}
.file-filter :is(input,select){min-height:44px;padding:0 11px;border:1px solid var(--line);border-radius:9px;background:var(--bg);color:var(--ink);font:inherit;font-size:13px}
.file-filter input{flex:1 1 200px;min-width:0}
.file-row{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,220px) auto;align-items:center;gap:4px 12px}
.file-from{display:flex;align-items:center;gap:6px;min-width:0;min-height:44px;padding:4px 8px;border:0;border-radius:8px;background:none;color:var(--accent-dark);font:inherit;font-size:13px;text-align:left}
button.file-from:hover{background:var(--hover)}.file-from span{overflow:hidden;text-overflow:ellipsis;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow-wrap:anywhere}
span.file-from{color:var(--muted)}
@media(max-width:700px){.file-row{grid-template-columns:minmax(0,1fr) auto}.file-row .file-from{grid-row:2;grid-column:1/-1;margin:-6px 0 4px 54px}.file-view{width:100vw;height:100dvh;border-radius:0}.file-filter :is(input,select){font-size:16px}}`;

  function create({ mount, esc, icon, notify, confirm, today, dateLabel, getTasks, getDocuments, getProjects }) {
    const $ = selector => mount.querySelector(selector);
    // jobs は、送っている途中と失敗したファイル。画面を移っても続き、終わると一覧の側に出る。
    const jobs = new Map(), page = { query: '', group: '', sort: 'new', wide: false, limit: STEP, project: '' };
    let painting = false, viewing = null, inserter = null, over = null;

    const keyOf = (kind, target) => `${kind}:${target}`;
    const split = key => { const at = key.indexOf(':'); return [key.slice(0, at), key.slice(at + 1)]; };
    const groupOf = name => { const kind = /\.(\w+)$/.exec(name)?.[1].toLowerCase(); return GROUPS.find(([, , kinds]) => kinds.includes(kind)) || GROUPS.at(-1); };
    const size = bytes => bytes >= MB ? `${(bytes / MB).toFixed(1)}MB` : `${Math.max(1, Math.round(bytes / 1000)).toLocaleString('ja-JP')}KB`;
    const time = value => { if (!value) return ''; const at = new Date(value), day = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`; return `${day === today() ? '今日' : dateLabel(day)} ${at.getHours()}:${String(at.getMinutes()).padStart(2, '0')}`; };
    const mark = name => `<span class="file-mark" data-group="${groupOf(name)[0]}" aria-hidden="true">${esc(/\.(\w+)$/.exec(name)?.[1].toUpperCase().slice(0, 4) || '')}</span>`;
    const data = item => `data-id="${esc(item.id)}" data-value="${esc(keyOf(item.kind, item.target))}"`;
    const openButton = item => `<button type="button" class="file-open" data-action="file-open" ${data(item)}>${mark(item.name)}<span><strong>${esc(item.name)}</strong><small>${size(item.bytes)}・${esc(item.by)}・${time(item.at)}</small></span></button>`;
    const removeButton = item => `<button type="button" class="file-act" data-action="file-remove" ${data(item)} aria-label="「${esc(item.name)}」を削除">${icon('trash', 16)}</button>`;
    const find = (id, key) => { const list = key ? store.of(...split(key)).items : []; return list.find(item => item.id === id) || (page.project && store.all().items.find(item => item.id === id)) || null; };

    // ---- 添付の欄 ----------------------------------------------------------
    function content(key) {
      const [kind, target] = split(key), entry = store.of(kind, target), own = jobs.get(key) || [], editable = store.canEdit(), inserting = kind === 'document' && inserter?.(null);
      const rows = entry.items.map(item => `<li>${openButton(item)}${inserting && groupOf(item.name)[0] === 'image' ? `<button type="button" class="file-act" data-action="file-insert" ${data(item)}>本文に入れる</button>` : ''}${editable ? removeButton(item) : ''}</li>`).join('');
      const waiting = own.map(job => `<li class="file-job"><span>${esc(job.name)}${job.error ? `<p role="alert">${ERRORS[job.error] || ERRORS.unavailable}</p>` : '<progress aria-label="送っています"></progress>'}</span>${job.error ? `${job.item ? `<button type="button" class="file-act" data-action="file-retry" data-id="${job.id}" data-value="${esc(key)}">もう一度</button>` : ''}<button type="button" class="file-act" data-action="file-dismiss" data-id="${job.id}" data-value="${esc(key)}" aria-label="「${esc(job.name)}」の知らせを消す">${icon('close', 15)}</button>` : ''}</li>`).join('');
      const level = kind === 'document' ? 'h2' : 'h3', usage = store.usageNow(), left = usage ? usage.limitBytes - usage.usedBytes : null;
      const low = editable && usage && usage.usedBytes >= usage.warnBytes ? `<p class="file-note is-warn">保存できる残りが${size(Math.max(0, left))}になりました。使わないファイルは、プロジェクトの「資料」の「ファイル」から消せます。</p>` : '';
      const state = entry.state === 'error' ? '<p class="file-note">添付の一覧を読み込めませんでした。通信を確認して、開き直してください。</p>' : entry.state === 'loading' ? '<p class="file-note">読み込んでいます…</p>' : '';
      return `<div class="file-head"><${level}>添付${entry.items.length ? ` <small>${entry.items.length}件</small>` : ''}</${level}>${editable ? `<label class="secondary-button file-pick">${icon('plus', 15)}ファイルを付ける<input type="file" multiple accept="${ACCEPT}" data-file-pick="${esc(key)}"></label>` : ''}</div>
${rows || waiting ? `<ul class="file-list">${rows}${waiting}</ul>` : ''}${state}${low}${editable && entry.state === 'ready' ? `<p class="file-note"><span>ここへドラッグするか、画面の写しをCtrl+Vで貼り付けても付けられます。</span>1つ5MBまで。</p>` : ''}`;
    }
    // 見るだけの人には、ファイルがあるときだけ欄を出す。
    const hidden = key => !store.available() || (!store.canEdit() && !store.of(...split(key)).items.length);
    function section(kind, target, className = '') {
      const key = keyOf(kind, target);
      schedule();
      return `<section class="file-box ${className}" data-files="${esc(key)}" aria-label="添付"${hidden(key) ? ' hidden' : ''}>${store.available() ? content(key) : ''}</section>`;
    }
    // 届いた変更は、欄の中だけを描き直す。押そうとしていたボタンの位置は保つ。
    function repaint(box, html) {
      if (box.dataset.shown === html) return;
      const active = mount.getRootNode().activeElement, spot = box.contains(active) ? active.dataset : null, wanted = spot && [spot.action, spot.id, spot.filePick];
      box.innerHTML = html; box.dataset.shown = html;
      if (!wanted) return;
      const again = [...box.querySelectorAll('button,input')].find(item => item.dataset.action === wanted[0] && item.dataset.id === wanted[1] && item.dataset.filePick === wanted[2]);
      (again || box.querySelector('input,button'))?.focus({ preventScroll: true });
    }
    function paint() {
      painting = false;
      for (const box of mount.querySelectorAll('[data-files]')) { box.hidden = hidden(box.dataset.files); if (!box.hidden) repaint(box, content(box.dataset.files)); }
      const rows = $('#fileRows');
      if (rows) { repaint(rows, rowsMarkup()); $('#fileUsage').innerHTML = usageMarkup(); }
      paintFigures();
      if (store.canEdit() && $('[data-files]:not([hidden]),#fileRows')) void store.usage();
    }
    // 画面を組み立てた側が差し込み終わってから、画像などを埋める。
    function schedule() { if (!painting) { painting = true; queueMicrotask(paint); } }

    // ---- 付ける ------------------------------------------------------------
    async function send(key, job) {
      job.error = ''; schedule();
      const result = await store.add(...split(key), job.item);
      if (result.status === 'ok') {
        const list = jobs.get(key).filter(other => other !== job);
        if (list.length) jobs.set(key, list); else jobs.delete(key);
        if (job.insert) inserter?.({ id: result.id, name: result.name, key });
      } else job.error = result.status;
      schedule();
      return result;
    }
    // 1つずつ順に送る。途中で上限に達したら、残りは送らずに知らせる。
    async function take(key, files, { pasted = false, insert = false } = {}) {
      const added = [...files].map(file => ({ id: crypto.randomUUID(), name: file.name || '貼り付けた画像', file, error: '', item: null, insert }));
      if (!added.length) return;
      jobs.set(key, [...(jobs.get(key) || []), ...added]); schedule();
      let stop = '', done = 0;
      for (const job of added) {
        const ready = await store.prepare(job.file, { pasted });
        job.name = ready.name; job.file = null;
        if (ready.error) { job.error = ready.error; schedule(); continue; }
        job.item = ready;
        if (stop) { job.error = stop; schedule(); continue; }
        const result = await send(key, job);
        if (result.status === 'ok') done += 1; else if (['storage-limit', 'daily-limit', 'forbidden', 'limit'].includes(result.status)) stop = result.status;
        if (result.status === 'ok' && ready.shrunk) notify(`「${ready.name}」は、5MBに収まるよう縮めて付けました。`);
      }
      const failed = added.length - done;
      if (failed) notify(done ? `${done}件を付けました。${failed}件は付けられませんでした。` : `ファイルを付けられませんでした。「添付」の欄で理由を確認してください。`);
      else if (!mount.querySelector(`[data-files="${CSS.escape(key)}"]`) || pasted) notify(done > 1 ? `${done}件のファイルを付けました。` : 'ファイルを付けました。');
    }

    // ---- 文書の本文に入れた画像 ----------------------------------------------
    function figure(target, id, label) {
      schedule();
      return `<span class="doc-figure" data-file-figure="${esc(id)}" data-value="${esc(keyOf('document', target))}" data-label="${esc(label)}"><span class="is-wait">画像を読み込んでいます…</span></span>`;
    }
    function paintFigures() {
      for (const box of mount.querySelectorAll('[data-file-figure]:not([data-done])')) {
        const { fileFigure: id, value: key, label } = box.dataset, entry = store.of(...split(key)), item = entry.items.find(each => each.id === id);
        const gone = text => { box.dataset.done = ''; box.classList.add('is-gone'); box.textContent = text; };
        if (!item) { if (!store.available() || entry.state === 'ready') gone(`画像「${label || '名前なし'}」は、ここには付いていません`); continue; }
        box.dataset.done = '';
        void store.open(item).then(result => {
          if (!box.isConnected) return;
          if (result.status !== 'ok') return gone(`画像「${label || item.name}」を読み込めませんでした`);
          box.innerHTML = `<button type="button" data-action="file-open" ${data(item)} aria-label="「${esc(label || item.name)}」を大きく見る"><img src="${esc(result.url)}" alt="${esc(label || item.name)}"></button>`;
        });
      }
    }
    // 印刷に使う画像。読めなかったものは名前だけを出す。
    async function printable(target, ids) {
      const items = store.of('document', target).items, found = new Map();
      await Promise.all(ids.map(async id => { const item = items.find(each => each.id === id), result = item && await store.open(item); if (result?.status === 'ok') found.set(id, result.url); }));
      return (id, label) => found.has(id) ? `<img src="${esc(found.get(id))}" alt="${esc(label)}">` : `（画像：${esc(label || '名前なし')}）`;
    }

    // ---- その場で見る --------------------------------------------------------
    function save(result) { const link = document.createElement('a'); link.href = result.url; link.download = result.name; link.click(); }
    function closeView() { const dialog = viewing?.dialog; viewing = null; dialog?.remove(); }
    async function show(item) {
      closeView();
      const dialog = document.createElement('dialog'), from = mount.getRootNode().activeElement;
      dialog.className = 'file-view'; dialog.setAttribute('aria-labelledby', 'fileViewTitle');
      dialog.innerHTML = `<header><h2 id="fileViewTitle" title="${esc(item.name)}">${esc(item.name)}</h2><button type="button" class="file-act" data-file-view="save" disabled>${icon('download', 16)}保存</button><button type="button" class="file-act" data-file-view="close" aria-label="閉じる" autofocus>${icon('close', 18)}</button></header><div class="file-stage" tabindex="0" role="region" aria-label="ファイルの中身"><p role="status">読み込んでいます…</p></div>`;
      const own = viewing = { dialog, result: null }, stage = dialog.querySelector('.file-stage');
      dialog.addEventListener('click', event => {
        event.stopPropagation();
        const act = event.target.closest('[data-file-view]')?.dataset.fileView;
        if (act === 'close' || event.target === dialog) return dialog.close();
        if (act === 'save') return save(own.result);
        if (act === 'tab') return void root.open(own.result.url, '_blank', 'noopener');
        if (event.target.tagName === 'IMG') stage.classList.toggle('is-large');
      });
      // 下のタスク詳細まで一緒に閉じないよう、ここで受け止める。
      dialog.addEventListener('keydown', event => event.stopPropagation());
      dialog.addEventListener('close', () => { if (viewing === own) closeView(); if (from?.isConnected) from.focus({ preventScroll: true }); });
      mount.append(dialog); dialog.showModal();
      const result = await store.open(item);
      if (viewing !== own) return;
      if (result.status !== 'ok') { stage.innerHTML = `<p role="alert">${result.status === 'missing' ? 'このファイルは、ほかの端末で消されました。' : result.status === 'limit' ? ERRORS.limit : 'ファイルを読み込めませんでした。通信を確認して、もう一度お試しください。'}</p>`; return; }
      own.result = result;
      dialog.querySelector('[data-file-view="save"]').disabled = false;
      const group = groupOf(result.name)[0];
      if (group === 'image') stage.innerHTML = `<img src="${esc(result.url)}" alt="${esc(result.name)}">`;
      else if (group === 'pdf' && navigator.pdfViewerEnabled !== false) stage.innerHTML = `<iframe src="${esc(result.url)}" title="${esc(result.name)}"></iframe>`;
      else if (result.mime.startsWith('text/')) {
        let text; try { text = new TextDecoder('utf-8', { fatal: true }).decode(result.bytes); } catch { text = new TextDecoder('shift_jis').decode(result.bytes); }
        stage.innerHTML = `<pre>${esc(text.slice(0, TEXT_VIEW))}</pre>${text.length > TEXT_VIEW ? '<p>長いため、途中までを表示しています。続きは保存してご覧ください。</p>' : ''}`;
      } else stage.innerHTML = `<p>${group === 'pdf' ? 'この端末では、PDFをこの画面に表示できません。' : 'この種類のファイルは、この画面では表示できません。'}<br>「保存」してから、対応するアプリで開いてください。</p>`;
      if (group === 'pdf') dialog.querySelector('[data-file-view="save"]').insertAdjacentHTML('beforebegin', `<button type="button" class="file-act" data-file-view="tab">${icon('external', 16)}別の画面で開く</button>`);
    }

    // ---- プロジェクトのファイル一覧 --------------------------------------------
    function sourceOf(item) {
      const found = item.kind === 'task' ? getTasks().find(task => task.id === item.target) : getDocuments().find(paper => paper.id === item.target);
      return found && { title: found.title, project: found.projectId ?? found.project ?? '', label: item.kind === 'task' && found.number ? `#${found.number} ${found.title}` : found.title };
    }
    function chosen() {
      const words = page.query.trim().toLocaleLowerCase(), name = new Intl.Collator('ja', { numeric: true }).compare;
      const list = store.all().items.map(item => ({ ...item, source: sourceOf(item) }))
        .filter(item => (page.wide || item.source?.project === page.project) && (!page.group || groupOf(item.name)[0] === page.group) && (!words || `${item.name}\n${item.source?.label || ''}\n${item.by}`.toLocaleLowerCase().includes(words)));
      const by = { new: () => 0, name: (a, b) => name(a.name, b.name), kind: (a, b) => GROUPS.indexOf(groupOf(a.name)) - GROUPS.indexOf(groupOf(b.name)) || name(a.name, b.name), size: (a, b) => b.bytes - a.bytes, source: (a, b) => Number(!a.source) - Number(!b.source) || name(a.source?.label || '', b.source?.label || '') }[page.sort];
      return list.sort((a, b) => by(a, b) || b.at - a.at);
    }
    function rowsMarkup() {
      const { state } = store.all();
      if (state !== 'ready') return `<p class="project-note">${state === 'error' ? 'ファイルの一覧を読み込めませんでした。通信を確認して、開き直してください。' : '読み込んでいます…'}</p>`;
      const list = chosen(), total = list.reduce((sum, item) => sum + item.bytes, 0), filtered = page.query.trim() || page.group;
      if (!list.length) return `<p class="project-note">${filtered ? '条件に合うファイルはありません。' : 'まだファイルはありません。タスクの詳細か文書の「添付」から付けられます。'}</p>`;
      const names = new Map(getProjects().map(project => [project.id, project.name]));
      const from = item => !item.source ? '<span class="file-from"><span>付いていたものは見つかりません</span></span>'
        : `<button type="button" class="file-from" data-action="${item.kind === 'task' ? 'open' : 'document-show'}" ${item.kind === 'task' ? 'data-kind="tasks" ' : ''}data-id="${esc(item.target)}">${icon(item.kind === 'task' ? 'check' : 'notes', 15)}<span>${esc(item.source.label)}${page.wide ? `<br><small>${esc(names.get(item.source.project) || 'プロジェクトなし')}</small>` : ''}</span></button>`;
      return `<p class="file-note" role="status">${list.length.toLocaleString('ja-JP')}件・${size(total)}</p><ul class="file-list">${list.slice(0, page.limit).map(item => `<li class="file-row">${openButton(item)}${from(item)}${store.canEdit() ? removeButton(item) : '<span></span>'}</li>`).join('')}</ul>${list.length > page.limit ? `<button type="button" class="secondary-button" data-action="file-more">さらに${Math.min(STEP, list.length - page.limit)}件を表示</button>` : ''}`;
    }
    function usageMarkup() {
      const value = store.usageNow();
      if (!value) return '';
      const near = value.usedBytes >= value.warnBytes;
      return `<span>保存している量：${size(value.usedBytes)} ／ ${size(value.limitBytes)}（すべてのボードの添付と、メッセージの添付を含む）</span><meter min="0" max="${value.limitBytes}" high="${value.warnBytes}" value="${value.usedBytes}" aria-label="保存している量"></meter>${near ? `<span class="file-note is-warn">残りが${size(Math.max(0, value.limitBytes - value.usedBytes))}になりました。使わないファイルを消してください。</span>` : ''}`;
    }
    function pageMarkup(project) {
      if (page.project !== project.id) Object.assign(page, { query: '', group: '', wide: false, limit: STEP, project: project.id });
      schedule(); void store.usage();
      const option = (value, label, now) => `<option value="${value}"${value === now ? ' selected' : ''}>${label}</option>`;
      return `<section class="project-panel file-page"><div class="project-panel-head"><h2 id="filePageTitle" tabindex="-1">ファイル</h2></div>
<p class="project-note" style="margin-bottom:12px">タスクと文書に付けたファイルを、まとめて探せます。5MBを超えるファイルは、共有フォルダーに置いて「資料へのリンク」に登録してください。</p>
<div class="file-usage" id="fileUsage">${usageMarkup()}</div>
<div class="file-filter"><input type="search" id="fileQuery" value="${esc(page.query)}" placeholder="名前・付いている先・付けた人で探す" aria-label="ファイルを探す"><select data-file-set="group" aria-label="種類">${option('', 'すべての種類', page.group)}${GROUPS.map(([id, label]) => option(id, label, page.group)).join('')}</select><select data-file-set="sort" aria-label="並び順">${Object.entries(SORTS).map(([id, label]) => option(id, label, page.sort)).join('')}</select><select data-file-set="wide" aria-label="範囲">${option('', 'このプロジェクト', page.wide ? '1' : '')}${option('1', 'ボード全体', page.wide ? '1' : '')}</select></div>
<div id="fileRows">${rowsMarkup()}</div></section>`;
    }
    function leavePage() { page.project = ''; store.closeAll(); }

    // ---- 操作の受け口 --------------------------------------------------------
    async function action(element) {
      const { action: name, id, value: key } = element.dataset;
      if (name === 'file-more') { page.limit += STEP; return paint(); }
      if (name === 'file-retry' || name === 'file-dismiss') {
        const job = jobs.get(key)?.find(item => item.id === id);
        if (!job) return;
        if (name === 'file-retry') return void send(key, job);
        const rest = jobs.get(key).filter(item => item !== job);
        if (rest.length) jobs.set(key, rest); else jobs.delete(key);
        return schedule();
      }
      const item = find(id, key);
      if (!item) return notify('このファイルは、ほかの端末で消されました。');
      if (name === 'file-open') return show(item);
      if (name === 'file-insert') return void inserter?.({ id: item.id, name: item.name, key });
      if (name === 'file-remove') {
        if (!confirm(`「${item.name}」を削除しますか？\n元に戻せません。`)) return;
        element.disabled = true;
        const result = await store.remove(item);
        if (element.isConnected) element.disabled = false;
        notify(result.status === 'ok' ? 'ファイルを削除しました。' : ERRORS[result.status] || ERRORS.unavailable);
      }
    }
    const boxNear = target => target?.closest?.('[data-files]') || target?.closest?.('.sheet,.doc-layout')?.querySelector('[data-files]:not([hidden])') || null;
    mount.addEventListener('change', event => {
      const { filePick, fileSet } = event.target.dataset || {};
      if (filePick) { const files = [...event.target.files]; event.target.value = ''; void take(filePick, files); }
      if (fileSet) { page[fileSet] = fileSet === 'wide' ? event.target.value === '1' : event.target.value; page.limit = STEP; paint(); }
    });
    mount.addEventListener('input', event => { if (event.target.id === 'fileQuery') { page.query = event.target.value; page.limit = STEP; paint(); } });
    const lift = () => { over?.classList.remove('is-over'); over = null; };
    const holds = event => [...(event.dataTransfer?.types || [])].includes('Files');
    mount.addEventListener('dragover', event => {
      if (!holds(event)) return;
      const box = store.canEdit() && boxNear(event.target);
      if (box !== over) lift();
      if (!box) return;
      event.preventDefault(); event.dataTransfer.dropEffect = 'copy';
      over = box; box.classList.add('is-over');
    });
    mount.addEventListener('dragleave', event => { if (over && !mount.contains(event.relatedTarget)) lift(); });
    mount.addEventListener('drop', event => {
      const box = over; lift();
      if (!holds(event) || !box) return;
      event.preventDefault();
      void take(box.dataset.files, event.dataTransfer.files, { insert: event.target.id === 'documentText' });
    });
    // 画面の写しの貼り付け。文字も一緒に入っているとき（Excelの表など）は、文字の貼り付けを優先する。
    document.addEventListener('paste', event => {
      const files = [...(event.clipboardData?.files || [])], target = event.composedPath()[0];
      if (!files.length || !store.canEdit() || event.defaultPrevented || viewing) return;
      const typing = target.matches?.('input,textarea,[contenteditable]') || target.isContentEditable;
      if (typing && event.clipboardData.getData('text/plain')) return;
      const box = target instanceof Element && mount.contains(target) && boxNear(target) || $('.overlay:not([hidden]) .sheet [data-files]:not([hidden])') || ($('.overlay:not([hidden])') ? null : $('.doc-layout [data-files]:not([hidden])'));
      if (!box) { if (target.id === 'documentText') { event.preventDefault(); notify('新しい文書は、一度保存すると画像を付けられます。'); } return; }
      event.preventDefault();
      void take(box.dataset.files, files, { pasted: true, insert: target.id === 'documentText' });
    });
    root.addEventListener('beforeunload', event => { if ([...jobs.values()].flat().some(job => !job.error)) event.preventDefault(); });
    store.subscribe(schedule);

    return Object.freeze({ section, action, figure, printable, pageMarkup, leavePage, refresh: schedule, time, available: store.available, countOf: target => store.of('document', target).items.length,
      // 文書を書いている間だけ、画像を本文に入れられるようにする。
      setInserter(value) { inserter = value; } });
  }
  root.WorkBoardOriginFiles = Object.freeze({ css, create });
})(window);
