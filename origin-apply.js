// 「申請・依頼」の画面。申請は決まった人が順番に確認し、依頼はほかの部署の「受付」へ届く。
// 確認する順番と、出したあとに中身を変えられないことは、許可の設定（security/account-rules.mjs）が守る。
(function installOriginApply(root) {
  'use strict';
  const store = root.WorkBoardOffice, core = root.WorkBoardOfficeCore, fieldCore = root.WorkBoardProjectCore, company = root.WorkBoardCompany;
  if (!store || root.WorkBoardOriginApply) return;
  const PAPER = '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h8l4 4v14H6zM14 3v4h4M9 12l2 2 4-4M9 18h6"/></svg>';
  const css = `
.apply-faq{margin-top:14px}
.apply-faq h3{margin:0 0 4px;font-size:14px}
.apply-faq summary{min-height:44px;display:flex;align-items:center;cursor:pointer;font-size:14px;color:var(--accent-dark)}
.apply-faq details{border-top:1px solid var(--line-soft)}
.apply-faq p{padding-bottom:12px}
.apply-choices{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,230px),1fr));gap:10px;margin-top:12px}
.apply-choice{display:grid;gap:4px;align-content:start;min-height:64px;padding:12px 14px;border:1px solid var(--line);border-radius:10px;background:var(--paper);color:var(--ink);font:inherit;text-align:left}
.apply-choice:hover{border-color:var(--accent);background:var(--hover)}
.apply-choice strong{font-size:15px;line-height:1.5;overflow-wrap:anywhere}
.apply-choice small{color:var(--muted);font-size:12px;line-height:1.6;overflow-wrap:anywhere}
.apply-content{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,200px),1fr));gap:8px 18px;margin:0;font-size:14px}
.apply-content dt{font-size:12px;color:var(--muted)}
.apply-content dd{margin:2px 0 0;line-height:1.7;white-space:pre-wrap;overflow-wrap:anywhere}
.apply-content .is-wide{grid-column:1/-1}
.apply-route{display:flex;flex-wrap:wrap;gap:6px 22px;margin:0;padding:0;list-style:none;font-size:13px;line-height:1.6}
.apply-route li{position:relative}
.apply-route li+li::before{content:"";position:absolute;left:-15px;top:7px;width:6px;height:6px;border:solid var(--muted);border-width:1.5px 1.5px 0 0;transform:rotate(45deg)}
.apply-route small{display:block;color:var(--muted);font-size:12px}
.apply-route .is-now{font-weight:700;color:var(--accent-dark)}
.apply-history{margin:0;padding:0;list-style:none;font-size:13px;line-height:1.8}
.apply-history p{white-space:pre-wrap;overflow-wrap:anywhere;color:var(--ink-soft)}
.apply-fields{display:grid;gap:10px;margin:0;padding:0;list-style:none}
.apply-fields li{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,170px);gap:8px;padding:12px;border:1px solid var(--line);border-radius:10px}
.apply-fields .is-wide{grid-column:1/-1}
.apply-fields .apply-field-end{grid-column:1/-1;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px}
.apply-fields textarea{min-height:76px!important}`;
  const ERRORS = {
    refused: '保存できませんでした。書式や確認する人が変わったか、ほかの人が先に進めています。画面を読み込み直して、もう一度お試しください。', network: '保存できませんでした。入力した内容は残っています。通信を確認して、もう一度お試しください。',
    left: '確認する人の中に、もう使っていない人がいます。書式を作った管理者に、確認する人を直してもらってください。', alone: 'この書式は、確認する人があなただけです。管理者に、ほかの人を足してもらってください。'
  };
  const INTAKE = { new: '受付を待っています', task: '対応中', done: '完了', declined: '見送り' };

  function create({ mount, esc, icon, notify, dateLabel, dateControl, fields, openView, refresh, sideChanged, isActive }) {
    let tab = '', writing = null, noting = null, replacing = '', editing = null, error = '', busy = false, everything = null, members = null;
    const when = time => new Date(time).toLocaleString('ja-JP', { year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    const turns = () => store.uses('apply') ? store.turns() : [], isBoss = () => company.isCompanyAdmin();
    // 依頼する先が決めた、返事の目安とよくある質問。
    const guideMarkup = guide => !guide ? '' : `${guide.promise?.days[''] === undefined ? '' : `<p class="project-note" style="margin-top:6px">返事の目安：${root.WorkBoardRoutineCore.promiseText(guide.promise.days[''])}（土日・祝日を除く）</p>`}${guide.faq.length ? `<div class="apply-faq"><h3>よくある質問</h3>${guide.faq.map((item, n) => `<details data-keep="apply-faq-${n}"><summary>${esc(item.q)}</summary><p class="routine-text">${esc(item.a)}</p></details>`).join('')}</div>` : ''}`;
    const mine = () => store.papers().filter(item => item.uid === store.uid());
    const manages = () => store.places().filter(store.canManage), papers = () => tab === 'all' ? everything || [] : store.papers();
    store.subscribe(() => { sideChanged(); if (isActive()) refresh(); });

    function sideLink(activeView) {
      if (!store.uses('apply')) return '';
      const count = turns().length, returned = mine().filter(item => item.status === 'returned').length, all = count + returned;
      if (!all && activeView !== 'apply' && !store.forms().length && !store.desks().length && !store.papers().length && !manages().length) return '';
      return `<button type="button" class="side-link" data-action="apply-open" ${activeView === 'apply' ? 'aria-current="page"' : ''}>${PAPER}<span>申請・依頼</span>${all ? `<small class="is-new" aria-label="あなたの対応を待っているもの${all}件">${all}</small>` : ''}</button>`;
    }

    // ---- 申請の中身 ----------------------------------------------------------
    const contentOf = item => core.parse(item.content);
    const contentMarkup = item => `<dl class="apply-content">${contentOf(item).map(answer => `<div class="${answer.type === 'long' ? 'is-wide' : ''}"><dt>${esc(answer.name)}</dt><dd>${esc(fieldCore.fieldText(answer, answer.value)) || 'なし'}</dd></div>`).join('')}</dl>`;
    const RESULT_TAG = { done: 'done' };
    // 代理で確認するときは、だれの代わりかを添える。
    const turnLabel = item => { const owner = item.steps[core.stepNow(item)]; return owner.uid === store.uid() ? 'あなたの確認待ち' : `あなたの確認待ち（${owner.name}の代理）`; };
    const tag = item => `<span class="tag ${RESULT_TAG[item.status] || ''}">${core.stepNow(item) && store.isTurn(item) ? esc(turnLabel(item)) : core.STATUS[item.status]}</span>`;
    const routeMarkup = item => `<ol class="apply-route" aria-label="確認する人の順番">${core.route(item).map(entry => `<li class="${entry.now ? 'is-now' : ''}">${esc(entry.name)}<small>${entry.decision ? `${core.RESULTS[entry.decision.result]}${entry.decision.for ? `（代理：${esc(entry.decision.by)}）` : ''}　${when(entry.decision.at)}` : entry.now ? '確認待ち' : 'まだ'}</small></li>`).join('')}</ol>`;
    function historyMarkup(item) {
      const list = core.decisions(item).filter(entry => entry.comment || entry.round < item.round);
      return list.length ? `<ul class="apply-history">${list.map(entry => `<li><strong>${core.RESULTS[entry.result]}</strong>　${esc(entry.by)}　${when(entry.at)}${entry.comment ? `<p>${esc(entry.comment)}</p>` : ''}</li>`).join('')}</ul>` : '';
    }
    const NOTE = { ok: ['承認する', '伝えたいこと（任意）'], return: ['差し戻す', '直してほしいこと（必ず入力）'], reject: ['却下する', '却下の理由（必ず入力）'] };
    function paperMarkup(item) {
      const id = `data-id="${esc(item.id)}"`, turn = store.isTurn(item) && store.canSend(), own = item.uid === store.uid() && store.canSend(), step = core.stepNow(item);
      const note = noting?.id === item.id ? `<form class="project-form" data-apply-form="note"><label>${NOTE[noting.result][1]}<textarea id="applyNote" name="comment" maxlength="500"${noting.result === 'ok' ? '' : ' required'}>${esc(noting.comment)}</textarea></label><div class="project-actions"><button class="primary-button"${busy ? ' disabled' : ''}>${NOTE[noting.result][0]}</button><button type="button" class="secondary-button" data-action="apply-note-cancel">やめる</button></div></form>` : '';
      const replace = replacing === item.id && members ? `<form class="project-form" data-apply-form="replace"><label>いま確認を待っている${esc(item.steps[step]?.name || '')}の代わりに確認する人<select id="applyReplace" name="uid" required><option value="">選んでください</option>${members.filter(person => person.uid !== item.uid && person.uid !== item.steps[step]?.uid).map(person => `<option value="${esc(person.uid)}">${esc(person.name)}</option>`).join('')}</select></label><div class="project-actions"><button class="primary-button">替える</button><button type="button" class="secondary-button" data-action="apply-replace-cancel">やめる</button></div></form>` : '';
      const buttons = note || replace ? '' : `<div class="project-actions">${turn ? `<button type="button" class="primary-button" data-action="apply-decide" data-value="ok" ${id}>${icon('check', 16)} 承認</button><button type="button" class="secondary-button" data-action="apply-decide" data-value="return" ${id}>差し戻す</button><button type="button" class="text-button project-danger" data-action="apply-decide" data-value="reject" ${id}>却下</button>` : ''}${own && item.status === 'returned' ? `<button type="button" class="primary-button" data-action="apply-again" ${id}>直して出し直す</button>` : ''}${own && (step || item.status === 'returned') ? `<button type="button" class="text-button" data-action="apply-withdraw" ${id}>取り下げる</button>` : ''}${isBoss() && store.canSend() && step ? `<button type="button" class="text-button" data-action="apply-replace" ${id}>確認する人を替える</button>` : ''}<button type="button" class="text-button" data-action="apply-print" ${id}>印刷</button></div>`;
      return `<article class="office-item" data-new="${turn || (own && item.status === 'returned')}"><div class="office-tags">${tag(item)}</div><h3>${esc(item.title)}</h3><div class="office-meta"><span>${esc(item.by)}</span><span>${when(item.sentAt)}</span>${item.place === store.home() ? '' : `<span>${esc(store.placeName(item.place))}</span>`}${item.round > 1 ? `<span>${item.round}回目</span>` : ''}</div>
${turn || item.status === 'returned' ? contentMarkup(item) : `<details data-keep="${esc(item.id)}"><summary>内容を見る</summary>${contentMarkup(item)}</details>`}${routeMarkup(item)}${historyMarkup(item)}${note}${replace}${buttons}</article>`;
    }
    function sentMarkup(item) {
      const status = item.state.status || 'new', closed = ['done', 'declined'].includes(status);
      return `<article class="office-item"><div class="office-tags"><span class="tag ${status === 'done' ? 'done' : ''}">${INTAKE[status]}</span></div><h3>${esc(item.title)}</h3><div class="office-meta"><span>${esc(item.name)}への依頼</span><span>${when(item.at)}</span></div>${item.state.reply ? `<div class="intake-reply"><strong>返信</strong><p class="intake-body">${esc(item.state.reply)}</p></div>` : ''}${closed ? `<div class="project-actions"><button type="button" class="text-button" data-action="apply-forget" data-id="${esc(item.id)}">一覧から外す</button></div>` : ''}</article>`;
    }

    // ---- 書く ----------------------------------------------------------------
    function chooseMarkup() {
      const forms = store.forms().filter(form => !form.stopped), desks = store.desks();
      const button = (kind, id, name, note) => `<button type="button" class="apply-choice" data-action="apply-write" data-kind="${kind}" data-id="${esc(id)}"><strong>${esc(name)}</strong>${note ? `<small>${esc(note)}</small>` : ''}</button>`;
      return `<section class="project-panel"><h2>申請する</h2><p class="project-note" style="margin-top:6px">決まった人が、順番に確認します。</p>${forms.length ? `<div class="apply-choices">${forms.map(form => button('form', form.id, form.title, [form.placeName, core.waits(form.steps, store.uid()).map(n => form.steps[n].name).join('→')].filter(Boolean).join('　'))).join('')}</div>` : `<p class="project-note" style="margin-top:10px">使える書式はまだありません。${manages().length ? '「書式」から作れます。' : '管理者が作ると、ここに出ます。'}</p>`}</section>
<section class="project-panel"><h2>ほかの部署へ依頼する</h2><p class="project-note" style="margin-top:6px">依頼は、その部署の「受付」に届きます。相手の部署の中身は見えません。</p>${desks.length ? `<div class="apply-choices">${desks.map(desk => button('desk', desk.id, desk.name, desk.note)).join('')}</div>` : '<p class="project-note" style="margin-top:10px">依頼を受け付けている部署はありません。部署の管理者が、部署の「受付」で始められます。</p>'}</section>`;
    }
    function writeMarkup() {
      const { form, desk, item } = writing, project = form ? core.fieldsOf(form) : null, title = form?.title || item?.title;
      const end = `${error ? `<p class="project-error" role="alert">${esc(error)}</p>` : ''}<p class="project-note">お客さまや患者さんなど、個人が分かる情報は書かないでください。${desk ? '' : '出したあとは、差し戻されたときだけ直せます。'}</p><div class="project-actions"><button class="primary-button"${busy ? ' disabled' : ''}>${desk ? '依頼する' : item ? '出し直す' : '申請する'}</button><button type="button" class="secondary-button" data-action="apply-cancel">やめる</button></div>`;
      if (desk) return `<section class="project-panel"><h2>${esc(desk.name)}への依頼</h2>${desk.note ? `<p class="project-note" style="margin-top:6px;white-space:pre-wrap">${esc(desk.note)}</p>` : ''}${guideMarkup(writing.guide)}<form class="project-form" data-apply-form="desk" style="margin-top:14px"><label>件名<input id="applyTitle" name="title" maxlength="80" required value="${esc(writing.title)}"></label><label>内容<textarea id="applyBody" name="body" maxlength="3000" required style="min-height:150px">${esc(writing.body)}</textarea></label><label>希望日（任意）${dateControl('due', writing.due || '')}</label>${end}</form></section>`;
      const names = (item ? core.waits(item.steps, item.uid).map(n => item.steps[n].name) : core.waits(form.steps, store.uid()).map(n => form.steps[n].name)).join('→');
      return `<section class="project-panel"><h2>${esc(title)}</h2>${form?.description ? `<p class="project-note" style="margin-top:6px;white-space:pre-wrap">${esc(form.description)}</p>` : ''}<p class="project-note" style="margin-top:6px">確認する人：${esc(names)}</p>${item ? historyMarkup(item) : ''}<form class="project-form" data-apply-form="paper" style="margin-top:14px"><label>件名<input id="applyTitle" name="title" maxlength="80" required value="${esc(writing.title)}"></label>${fields.inputs(project, writing.values, '')}${end}</form></section>`;
    }

    // ---- 書式 ----------------------------------------------------------------
    const choices = type => ['select', 'multi'].includes(type);
    const option = (value, label, chosen) => `<option value="${esc(value)}"${value === chosen ? ' selected' : ''}>${esc(label)}</option>`;
    function editMarkup() {
      const { id, place } = editing, list = manages();
      return `<section class="project-panel"><h2>${id ? '書式を直す' : '書式を作る'}</h2><form class="project-form" data-apply-form="form" style="margin-top:14px">${id || list.length < 2 ? `<p class="project-note">使える人：${esc(store.placeName(place))}</p>` : `<label>使える人<select id="applyPlace" name="place">${list.map(value => option(value, store.placeName(value), place)).join('')}</select></label>`}
<label>書式の名前<input id="applyFormTitle" name="title" maxlength="60" required placeholder="例：物品の購入" value="${esc(editing.title)}"></label><label>書く人への説明（任意）<textarea id="applyFormNote" name="description" maxlength="500" style="min-height:76px">${esc(editing.description)}</textarea></label>
<fieldset><legend>書いてもらう項目</legend><ol class="apply-fields">${editing.fields.map((field, at) => `<li><label>項目の名前<input id="applyField-${at}" name="name-${at}" maxlength="${fieldCore.LIMITS.fieldName}" value="${esc(field.name)}"></label><label>種類<select id="applyType-${at}" name="type-${at}">${Object.entries(fieldCore.FIELD_TYPES).map(([value, label]) => option(value, label, field.type)).join('')}</select></label>${choices(field.type) ? `<label class="is-wide">選択肢（1行に1つ）<textarea id="applyOptions-${at}" name="options-${at}">${esc(field.options)}</textarea></label>` : ''}<div class="apply-field-end"><label class="office-check"><input type="checkbox" name="required-${at}"${field.required ? ' checked' : ''}>必須にする</label><button type="button" class="text-button project-danger" data-action="apply-field-remove" data-value="${at}" aria-label="${esc(field.name || `${at + 1}番目の項目`)}を外す">外す</button></div></li>`).join('')}</ol>
<button type="button" class="secondary-button" data-action="apply-field-add" style="justify-self:start"${editing.fields.length >= core.LIMITS.fields ? ' disabled' : ''}>${icon('plus', 16)} 項目を足す</button></fieldset>
<fieldset><legend>確認する人（上から順番に、3人まで）</legend>${core.STEPS.map(n => `<label>${n}人目${n === 1 ? '' : '（任意）'}<select id="applyStep-${n}" name="step-${n}"${n === 1 ? ' required' : ''}><option value="">${n === 1 ? '選んでください' : 'なし'}</option>${(members || []).map(person => option(person.uid, person.name, editing.steps[n - 1])).join('')}</select></label>`).join('')}</fieldset>
<p class="project-note">申請した人が確認する人でもあるときは、その順番を飛ばします。直しても、すでに出ている申請は変わりません。</p>${error ? `<p class="project-error" role="alert">${esc(error)}</p>` : ''}<div class="project-actions"><button class="primary-button"${busy ? ' disabled' : ''}>保存</button><button type="button" class="secondary-button" data-action="apply-edit-cancel">やめる</button></div></form></section>`;
    }
    function formsMarkup() {
      const list = store.forms().filter(form => store.canManage(form.place));
      return `${editing ? editMarkup() : `<div><button type="button" class="primary-button" data-action="apply-form-new">${icon('plus', 16)} 書式を作る</button></div>`}${list.length ? `<ul class="checks-list">${list.map(form => `<li><div><strong>${esc(form.title)}</strong><small>${esc(form.placeName)}　確認：${esc(core.STEPS.map(n => form.steps[n]?.name).filter(Boolean).join('→'))}${form.stopped ? '　使用を止めています' : ''}</small></div><div class="checks-buttons"><button type="button" class="secondary-button" data-action="apply-form-edit" data-id="${esc(form.id)}">直す</button><button type="button" class="text-button" data-action="apply-form-stop" data-id="${esc(form.id)}">${form.stopped ? '使えるようにする' : '使用を止める'}</button><button type="button" class="text-button project-danger" data-action="apply-form-delete" data-id="${esc(form.id)}">削除</button></div></li>`).join('')}</ul>` : editing ? '' : '<section class="project-panel"><p class="project-note">書式はまだありません。購入、休暇、稟議などの書式を作ると、申請できるようになります。</p></section>'}`;
    }

    // ---- 画面 ----------------------------------------------------------------
    const empty = text => `<section class="project-panel"><p class="project-note">${text}</p></section>`;
    function render() {
      const head = `<div class="page-heading"><div><h1>申請・依頼</h1><p class="page-desc">上司などの承認が要る申請と、ほかの部署への依頼を出します。</p></div>${store.enabled() && store.canSend() && tab !== 'new' ? `<button type="button" class="primary-button" data-action="apply-new">${icon('plus', 16)} 申請・依頼を出す</button>` : ''}</div>`;
      if (!store.uses('apply') || !store.loaded('papers')) return `${head}<section class="project-panel"><p class="project-note" role="status">${!store.enabled() ? '申請・依頼は、共同データに接続しているときに使えます。' : !store.uses('apply') ? 'この企業では使わない設定です。' : store.failed() ? '申請・依頼を読めませんでした。通信を確認して、画面を読み込み直してください。' : '読み込んでいます…'}</p></section>`;
      const wait = turns(), own = [...mine().map(item => ({ at: item.sentAt, open: Boolean(core.stepNow(item)) || item.status === 'returned', markup: () => paperMarkup(item) })), ...store.sent().map(item => ({ at: item.at, open: !['done', 'declined'].includes(item.state.status), markup: () => sentMarkup(item) }))].sort((a, b) => Number(b.open) - Number(a.open) || b.at - a.at);
      if (!tab) tab = wait.length ? 'turn' : 'mine';
      const seen = store.papers().filter(item => item.uid !== store.uid() && !store.isTurn(item));
      const tabs = [['turn', `確認待ち ${wait.length}`], ['mine', `自分が出したもの ${own.length}`], ...(seen.length ? [['seen', `確認したもの ${seen.length}`]] : []), ...(isBoss() ? [['all', '企業のすべての申請']] : []), ...(manages().length ? [['forms', '書式']] : [])];
      const body = { new: () => writing ? writeMarkup() : chooseMarkup(), turn: () => wait.map(paperMarkup).join('') || empty('あなたの確認を待っている申請はありません。'), mine: () => own.map(entry => entry.markup()).join('') || empty('まだ何も出していません。'),
        seen: () => seen.map(paperMarkup).join(''), forms: formsMarkup, all: () => everything ? everything.map(paperMarkup).join('') || empty('申請はまだありません。') : empty('読み込んでいます…') }[tab]?.() || '';
      return `${head}<div class="office-stack"><nav class="project-tabs" aria-label="申請・依頼の種類" data-origin-scroll-key="apply-tabs">${tabs.map(([id, label]) => `<button type="button" data-action="apply-tab" data-value="${id}" ${tab === id ? 'aria-current="page"' : ''}>${label}</button>`).join('')}</nav>${body}</div>`;
    }
    // 申請書の形で印刷する。確認した人と日時を、欄にして並べる。
    function print(item) {
      root.WorkBoardPrintSheet.print({ label: '印刷用の申請書', title: esc(item.title),
        style: 'h1{font-size:17pt;margin:0 0 3mm}table{border-collapse:collapse;width:100%;margin:4mm 0}th,td{border:.6pt solid #444;padding:2.5mm 3mm;text-align:left;vertical-align:top;overflow-wrap:anywhere;white-space:pre-wrap}.content th{width:42mm}.route{width:auto;margin-left:auto}.route td,.route th{text-align:center;min-width:32mm}',
        body: `<h1>${esc(item.title)}</h1><p>${core.STATUS[item.status]}　申請した人：${esc(item.by)}　${when(item.sentAt)}</p><table class="route"><tr>${core.route(item).map(entry => `<th>${esc(entry.name)}</th>`).join('')}</tr><tr>${core.route(item).map(entry => `<td>${entry.decision ? `${core.RESULTS[entry.decision.result]}${entry.decision.for ? `<br>（代理：${esc(entry.decision.by)}）` : ''}<br>${when(entry.decision.at)}` : '　'}</td>`).join('')}</tr></table>
<table class="content">${contentOf(item).map(answer => `<tr><th>${esc(answer.name)}</th><td>${esc(fieldCore.fieldText(answer, answer.value))}</td></tr>`).join('')}</table>${core.decisions(item).filter(entry => entry.comment).map(entry => `<p>${core.RESULTS[entry.result]}（${esc(entry.by)}、${when(entry.at)}）：${esc(entry.comment)}</p>`).join('')}` });
    }

    // ---- 操作 ----------------------------------------------------------------
    const focus = selector => mount.querySelector(selector)?.focus({ preventScroll: true });
    async function run(work, done) {
      if (busy) return false;
      busy = true; error = '';
      let result;
      try { result = await work(); } catch (cause) { console.warn(cause); result = { ok: false, error: 'network' }; }
      busy = false;
      if (result.ok) { if (done) notify(done); } else { error = ERRORS[result.error]; notify(error, true); }
      return result.ok;
    }
    async function loadAll() { try { everything = await store.allPapers(); } catch (cause) { console.warn(cause); everything = []; notify('申請を読めませんでした。', true); } if (isActive()) refresh(); }
    async function loadMembers() { try { members = await store.people(store.home()); } catch (cause) { console.warn(cause); notify('人の一覧を読めませんでした。', true); } }
    const settled = async () => { if (tab === 'all') await loadAll(); else refresh(); };
    const readForm = box => {
      const data = new FormData(box);
      editing = { ...editing, title: String(data.get('title')), description: String(data.get('description')), place: String(data.get('place') || editing.place), steps: core.STEPS.map(n => String(data.get(`step-${n}`) || '')),
        fields: editing.fields.map((field, at) => ({ ...field, name: String(data.get(`name-${at}`) || ''), type: String(data.get(`type-${at}`)), options: data.has(`options-${at}`) ? String(data.get(`options-${at}`)) : field.options, required: data.has(`required-${at}`) })) };
    };
    const newField = () => ({ id: `f-${Math.random().toString(36).slice(2, 10)}`, name: '', type: 'text', options: '', required: false });
    async function action(element) {
      const { action: name, id, value, kind } = element.dataset, item = papers().find(entry => entry.id === id) || store.papers().find(entry => entry.id === id), form = store.forms().find(entry => entry.id === id);
      // 書きかけのまま別の画面へ行って戻ったときは、続きから書けるようにする。やめるときは「やめる」を押してもらう。
      if (name === 'apply-open' && (writing || editing)) return openView('apply');
      if (name === 'apply-open') { tab = turns().length ? 'turn' : 'mine'; writing = editing = noting = null; error = ''; return openView('apply'); }
      if (name === 'apply-tab') { tab = value; writing = editing = noting = null; replacing = error = ''; refresh(); if (tab === 'all') { everything = null; await loadAll(); } return; }
      if (name === 'apply-new' || name === 'apply-cancel') { const again = name === 'apply-cancel' && writing?.item; tab = again ? 'mine' : 'new'; writing = null; error = ''; return refresh(); }
      if (name === 'apply-write') { writing = kind === 'desk' ? { desk: store.desks().find(desk => desk.id === id), title: '', body: '', due: '' } : { form, title: form.title, values: {} }; error = ''; refresh(); focus('#applyTitle'); if (kind === 'desk') void root.WorkBoardRoutine.receptionOf(id).then(guide => { if (writing?.desk?.id === id) { writing.guide = guide; refresh(); focus('#applyTitle'); } }); return; }
      if (name === 'apply-again') {
        const answers = contentOf(item);
        writing = { item, form: { title: item.title, fields: JSON.stringify(answers), steps: item.steps }, title: item.title, values: Object.fromEntries(answers.map(answer => [answer.id, answer.value])) };
        tab = 'new'; error = ''; refresh(); return focus('#applyTitle');
      }
      if (name === 'apply-decide') { noting = { id, result: value, comment: '' }; refresh(); return focus('#applyNote'); }
      if (name === 'apply-note-cancel') { noting = null; return refresh(); }
      if (name === 'apply-withdraw') { if (root.confirm(`「${item.title}」を取り下げますか？元に戻せません。`)) { await run(() => store.withdraw(item), '取り下げました'); await settled(); } return; }
      if (name === 'apply-replace') { if (!members) await loadMembers(); replacing = id; refresh(); return focus('#applyReplace'); }
      if (name === 'apply-replace-cancel') { replacing = ''; return refresh(); }
      if (name === 'apply-print') return print(item);
      if (name === 'apply-forget') { await run(() => store.removeSent({ id })); return refresh(); }
      if (name === 'apply-form-new' || name === 'apply-form-edit') {
        if (!members) await loadMembers();
        editing = form ? { id, place: form.place, title: form.title, description: form.description || '', fields: core.parse(form.fields).map(field => ({ ...field, options: (field.options || []).join('\n') })), steps: core.STEPS.map(n => form.steps[n]?.uid || '') }
          : { place: manages()[0], title: '', description: '', fields: [{ ...newField(), name: '内容', type: 'long', required: true }], steps: ['', '', ''] };
        error = ''; refresh(); return focus('#applyFormTitle');
      }
      if (name === 'apply-edit-cancel') { editing = null; error = ''; return refresh(); }
      if (name === 'apply-field-add') { editing.fields.push(newField()); refresh(); return focus(`#applyField-${editing.fields.length - 1}`); }
      if (name === 'apply-field-remove') { editing.fields.splice(Number(value), 1); refresh(); return focus('[data-action="apply-field-add"]'); }
      if (name === 'apply-form-stop') { await run(() => store.stopForm(form, !form.stopped), form.stopped ? '使えるようにしました' : '使用を止めました'); return refresh(); }
      if (name === 'apply-form-delete') { if (root.confirm(`書式「${form.title}」を削除しますか？\nすでに出ている申請は残ります。元に戻せません。`)) { await run(() => store.removeForm(form), '書式を削除しました'); refresh(); } }
    }
    const keep = box => {
      const kind = box.dataset.applyForm, data = new FormData(box);
      if (kind === 'form' && editing) readForm(box);
      else if (kind === 'note' && noting) noting.comment = String(data.get('comment'));
      else if (kind === 'desk' && writing) writing = { ...writing, ...Object.fromEntries(data) };
      else if (kind === 'paper' && writing) writing = { ...writing, title: String(data.get('title')), values: fields.read(data, core.fieldsOf(writing.form)) || {} };
    };
    mount.addEventListener('input', event => { const box = event.target.closest?.('[data-apply-form]'); if (box) keep(box); });
    mount.addEventListener('change', event => { const box = event.target.closest?.('[data-apply-form]'); if (!box) return; keep(box); if (event.target.id?.startsWith('applyType-')) { const { id } = event.target; refresh(); focus(`#${id}`); } });
    async function saveForm() {
      const list = editing.fields.map(field => ({ ...field, name: field.name.trim(), options: choices(field.type) ? [...new Set(field.options.split(/\r?\n/).map(line => line.trim()).filter(Boolean))] : [] }));
      const steps = editing.steps.filter(Boolean).map(uid => members.find(person => person.uid === uid)).filter(Boolean), title = editing.title.trim();
      error = !title ? '書式の名前を入力してください。' : list.some(field => !field.name) ? '名前が空の項目があります。' : new Set(list.map(field => fieldCore.same(field.name))).size !== list.length ? '同じ名前の項目があります。'
        : list.some(field => choices(field.type) && !field.options.length) ? '選択肢を1つ以上入力してください。' : list.some(field => field.options.length > fieldCore.LIMITS.fieldOptions || field.options.some(text => text.length > fieldCore.LIMITS.optionName)) ? `選択肢は${fieldCore.LIMITS.fieldOptions}個まで、1つ${fieldCore.LIMITS.optionName}文字以内にしてください。`
          : !editing.steps[0] ? '1人目の確認する人を選んでください。' : new Set(steps.map(person => person.uid)).size !== steps.length ? '同じ人が2回入っています。' : '';
      if (error) return;
      const before = editing.id && store.forms().find(form => form.id === editing.id);
      if (await run(() => store.saveForm(editing.place, before || null, { title, description: editing.description.trim(), fields: list, steps }), '書式を保存しました')) editing = null;
    }
    async function sendPaper() {
      const { form, item } = writing, project = core.fieldsOf(form), { values, errors } = fieldCore.readFields(project, writing.values), title = writing.title.trim();
      error = !title ? '件名を入力してください。' : errors[0] ? `「${errors[0].name}」：${errors[0].message}` : '';
      if (error) return;
      // 項目の定義ごと残し、あとで書式が変わっても、出したときの形で読めるようにする。
      const content = fieldCore.fieldList(project).map(({ id, name, type, options, required }) => ({ id, name, type, options, required, ...(values[id] === undefined ? {} : { value: values[id] }) }));
      if (JSON.stringify(content).length > 16000) { error = '入力した内容が長すぎます。短くしてください。'; return; }
      if (await run(() => item ? store.resend(item, { title, content }) : store.send(form, { title, content }), item ? '出し直しました' : '申請しました')) { writing = null; tab = 'mine'; }
    }
    mount.addEventListener('submit', async event => {
      const box = event.target.closest?.('[data-apply-form]');
      if (!box) return;
      event.preventDefault(); event.stopImmediatePropagation();
      keep(box);
      const kind = box.dataset.applyForm;
      if (kind === 'form') await saveForm();
      else if (kind === 'paper') await sendPaper();
      else if (kind === 'desk') {
        const values = { title: writing.title.trim(), body: writing.body.trim(), due: writing.due };
        error = !values.title || !values.body ? '件名と内容を入力してください。' : '';
        if (!error && await run(() => store.ask(writing.desk, values), `${writing.desk.name}へ依頼しました`)) { writing = null; tab = 'mine'; }
      } else if (kind === 'note') {
        const { id, result } = noting, comment = noting.comment.trim(), item = papers().find(entry => entry.id === id);
        if (result !== 'ok' && !comment) return notify('理由を入力してください。', true);
        if (await run(() => store.decide(item, result, comment), `${core.RESULTS[result]}にしました`)) noting = null;
        return settled();
      } else if (kind === 'replace') {
        const item = papers().find(entry => entry.id === replacing), person = members.find(entry => entry.uid === String(new FormData(box).get('uid')));
        if (person && await run(() => store.replaceStep(item, core.stepNow(item), person), `確認する人を${person.name}に替えました`)) replacing = '';
        return settled();
      }
      refresh();
    }, true);
    return Object.freeze({ render, action, sideLink, waiting: turns, show: () => { tab = 'turn'; writing = editing = noting = null; openView('apply'); } });
  }
  root.WorkBoardOriginApply = Object.freeze({ css, create });
})(window);
