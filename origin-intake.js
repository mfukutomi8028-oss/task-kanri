// 「受付」の画面。外から届いた依頼を読み、返信し、タスクにするか見送るかを決める。
// 新しく届いたことの知らせは app.js がお知らせ（reminder-center.js）へ渡す。
(function installOriginIntake(root) {
  'use strict';
  const core = root.WorkBoardProjectCore;
  if (root.WorkBoardOriginIntake) return;
  const STEP = 30;
  const TABS = Object.freeze([['new', '未対応'], ['task', '対応中'], ['closed', '終わったもの']]);
  const LABELS = Object.freeze({ new: '未対応', task: '対応中', done: '完了', declined: '見送り' });
  const ERRORS = Object.freeze({
    busy: '保存処理中です。完了してから操作してください。',
    'permission-denied': '権限がないか、受付の準備が終わっていないため、保存できませんでした。',
    'write-not-available': '共同データに接続していないため、保存できませんでした。',
    'invalid-kinds': '種類は12個まで、1つ40文字以内で入力してください。',
    'invalid-asks': '追加で尋ねる項目は10個まで選べます。選択肢が多い項目は、減らしてください。',
    'invalid-reply': '返信は500文字以内で入力してください。',
    'invalid-input': '見出しは1〜60文字、説明は500文字以内で入力してください。'
  });

  const css = `
.intake-layout{display:grid;grid-template-columns:minmax(0,1.7fr) minmax(280px,1fr);gap:18px;align-items:start}
.intake-layout p,.intake-layout h2,.intake-layout h3{margin:0}
.intake-list{display:grid;gap:12px}
.intake-item{padding:18px 20px;border:1px solid var(--line);border-radius:12px;background:var(--paper);display:grid;gap:11px;min-width:0}
.intake-item h3{font-size:16px;line-height:1.5;overflow-wrap:anywhere}
.intake-meta{display:flex;flex-wrap:wrap;gap:3px 15px;font-size:13px;color:var(--muted);overflow-wrap:anywhere}
.intake-body{font-size:14px;line-height:1.8;white-space:pre-wrap;overflow-wrap:anywhere;color:var(--ink-soft)}
.intake-item summary{min-height:44px;display:flex;align-items:center;color:var(--accent-dark);font-size:13px;cursor:pointer}
.intake-link{display:flex;gap:8px;margin:12px 0}
.intake-link input{flex:1;min-width:0;min-height:44px;padding:8px 11px;border:1px solid var(--line);border-radius:9px;background:var(--bg);color:var(--ink);font-size:13px}
.intake-side .project-form{margin-top:14px}
.intake-questions{display:flex;flex-wrap:wrap;gap:0 20px}
.intake-side .intake-check{display:flex;flex-direction:row;align-items:center;gap:9px;min-height:44px}
.intake-extra{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,180px),1fr));gap:8px 18px;margin:0;font-size:14px}
.intake-extra dt{font-size:12px;color:var(--muted)}
.intake-extra dd{margin:2px 0 0;line-height:1.7;white-space:pre-wrap;overflow-wrap:anywhere}
.intake-body+.intake-extra{margin-top:10px}
.intake-check input{width:20px;height:20px;min-height:0;flex:none;accent-color:var(--accent)}
.intake-faq{display:grid;gap:8px;padding-bottom:10px;border-bottom:1px solid var(--line-soft)}
.intake-faq textarea{min-height:76px}
.intake-faq button{justify-self:start}
.tag.intake-late{background:var(--warn-bg);color:var(--red)}
.intake-reply{padding-left:14px;border-left:3px solid var(--accent);display:grid;gap:8px}
.intake-reply strong{font-size:13px}
.intake-reply textarea{width:100%;min-height:96px;padding:10px 12px;border:1px solid var(--line);border-radius:9px;background:var(--bg);color:var(--ink);font:inherit;font-size:14px;line-height:1.7;resize:vertical}
@media(max-width:1050px){.intake-layout{grid-template-columns:minmax(0,1fr)}}
`;

  function create({ mount, esc, icon, notify, dateLabel, getSnapshot, getData, dispatch, openView, refresh, isActive, holidayName, assigneeFor }) {
    const office = root.WorkBoardOffice, routine = root.WorkBoardRoutine, rules = root.WorkBoardRoutineCore, parts = root.WorkBoardOriginRoutineParts, documents = root.WorkBoardProjectDocuments;
    // guide は、返事の目安とよくある質問の、保存する前の入力。
    let guide = null;
    const guideWork = parts?.runner(notify), isHoliday = day => Boolean(holidayName(day)), used = () => !office?.enabled() || office.uses('intake');
    let tab = 'new', limit = STEP, draft = null, error = '', replying = null, editingForm = false, deskNote = null;
    const intake = () => getSnapshot().intake || { state: 'local', items: [], form: null };
    const inTab = item => tab === 'closed' ? ['done', 'declined'].includes(item.status) : item.status === tab;
    const link = token => new URL(`request.html?f=${token}`, root.location.href.split(/[?#]/)[0]).href;
    const when = time => new Date(time).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

    async function write(command, label) {
      const { roomId, currentUser } = getSnapshot(), result = await dispatch({ ...command, ownerRoom: roomId, ownerUser: currentUser });
      if (result?.ok) { if (label) notify(label); } else notify(ERRORS[result?.error] || '保存できませんでした。時間をおいて、もう一度操作してください。');
      refresh();
      return Boolean(result?.ok);
    }
    function sideLink(activeView) {
      const { state, items, form } = intake();
      if (!used() || state === 'local' || (!form && !items.length && !intake().isAdmin && !office?.myDesk())) return '';
      const count = items.filter(item => item.status === 'new').length;
      return `<button type="button" class="side-link" data-action="intake-open" ${activeView === 'intake' ? 'aria-current="page"' : ''}>${icon('tray', 19)}<span>受付</span>${count ? `<small class="is-new" aria-label="未対応${count}件">${count}</small>` : ''}</button>`;
    }

    // 返事の目安までの残り。返事をしたか、未対応でなくしたものは、間に合ったかだけを確かめられる。
    function promiseMarkup(item) {
      const rule = routine?.promise(), due = rule && rules.replyBy(item.createdAt, rule, item.kind, isHoliday), now = Date.now();
      if (!due) return '';
      if (item.repliedAt || item.status !== 'new') return item.repliedAt > due ? '<span>返事：目安より後</span>' : '';
      const left = rules.minutesLeft(now, due, rule, isHoliday);
      return due <= now ? `<span class="tag intake-late">返事の目安を過ぎています（${when(due)}）</span>` : `<span class="tag${left <= 120 ? ' intake-late' : ''}">返事の目安 ${when(due)}まで（受付時間で残り${left >= 60 ? `${Math.floor(left / 60)}時間` : ''}${left % 60 ? `${left % 60}分` : ''}）</span>`;
    }
    const answerText = answer => [answer.value].flat().join('、');
    function itemMarkup(item, canEdit) {
      const task = getData().tasks.find(entry => entry.id === item.taskId);
      const actions = !canEdit ? '' : `<div class="project-actions">${item.status === 'new' ? `<button type="button" class="primary-button" data-action="intake-task" data-id="${esc(item.id)}">${icon('plus', 16)} タスクにする</button><button type="button" class="secondary-button" data-action="intake-status" data-id="${esc(item.id)}" data-value="done">対応済みにする</button><button type="button" class="secondary-button" data-action="intake-status" data-id="${esc(item.id)}" data-value="declined">見送る</button>` : ''}
${task ? `<button type="button" class="secondary-button" data-action="open" data-kind="tasks" data-id="${esc(task.id)}">${icon('tasks', 16)} タスクを開く</button>` : ''}${item.status !== 'new' ? `<button type="button" class="text-button" data-action="intake-status" data-id="${esc(item.id)}" data-value="new">未対応に戻す</button>` : ''}<button type="button" class="text-button" data-action="intake-reply" data-id="${esc(item.id)}">${item.reply ? '返信を直す' : '返信を書く'}</button>${['done', 'declined'].includes(item.status) ? `<button type="button" class="text-button project-danger" data-action="intake-delete" data-id="${esc(item.id)}">削除</button>` : ''}</div>`;
      const body = `<p class="intake-body">${esc(item.body)}</p>${item.extra?.length ? `<dl class="intake-extra">${item.extra.map(answer => `<div><dt>${esc(answer.name)}</dt><dd>${esc(answerText(answer))}</dd></div>`).join('')}</dl>` : ''}`;
      const reply = replying?.id === item.id && canEdit
        ? `<form class="intake-reply" data-intake-reply><label for="intakeReply"><strong>${esc(item.name)}さんへの返信</strong></label><textarea id="intakeReply" name="reply" maxlength="500" placeholder="対応の予定や、確認の結果など">${esc(replying.text)}</textarea><p class="project-note">${item.inside ? '依頼した人が、「申請・依頼」の画面で読めます。' : '送った人が、控えのリンクで読めます。'}お客さまや患者さんなど、個人が分かる情報は書かないでください。${item.reply ? '空にして保存すると、返信を取り消します。' : ''}</p><div class="project-actions"><button class="primary-button">返信を保存</button><button type="button" class="secondary-button" data-action="intake-reply-cancel">やめる</button></div></form>`
        : item.reply ? `<div class="intake-reply"><strong>返信</strong><p class="intake-body">${esc(item.reply)}</p></div>` : '';
      return `<article class="intake-item"><h3>${esc(item.title)}${tab === 'closed' ? ` <span class="tag ${item.status === 'done' ? 'done' : ''}">${LABELS[item.status]}</span>` : ''}</h3><div class="intake-meta">${item.inside ? '<span class="tag">社内</span>' : ''}${item.kind ? `<span>種類：${esc(item.kind)}</span>` : ''}<span>${item.dept ? `${esc(item.dept)}　` : ''}${esc(item.name)}</span>${item.contact ? `<span>連絡先：${esc(item.contact)}</span>` : ''}${item.due ? `<span>希望日：${dateLabel(item.due)}</span>` : ''}<span>${when(item.createdAt)}</span>${promiseMarkup(item)}${item.handledBy ? `<span>対応：${esc(item.handledBy)}</span>` : ''}</div>${item.status === 'new' ? body : `<details><summary>内容を見る</summary>${body}</details>`}${reply}${replying?.id === item.id ? '' : actions}</article>`;
    }
    // プロジェクトに足した項目を、フォームでも尋ねる。答えはタスクの同じ項目へ入る。
    const askedProject = form => (getSnapshot().projects || []).find(project => project.id === (draft?.project ?? form?.project ?? ''));
    const chosenAsks = form => core.fieldList(askedProject(form)).filter(field => draft ? `ask:${field.id}` in draft : form?.asks.some(ask => ask.id === field.id))
      .map(({ id, name, type, options, required }) => ({ id, name, type, options, required }));
    function askMarkup(form) {
      const projects = (getSnapshot().projects || []).filter(project => !project.archived && core.fieldList(project).length), chosen = askedProject(form);
      if (!projects.length && !chosen) return '';
      const asked = new Set(chosenAsks(form).map(ask => ask.id)), stale = !draft && form?.asks.length && JSON.stringify(form.asks) !== JSON.stringify(chosenAsks(form));
      return `<label>プロジェクトの「追加の項目」も尋ねる<select id="intakeProject" name="project"><option value="">尋ねない</option>${[...new Set([...projects, chosen].filter(Boolean))].map(project => `<option value="${esc(project.id)}" ${project === chosen ? 'selected' : ''}>${esc(project.name)}</option>`).join('')}</select></label>
${chosen ? `<div class="intake-questions">${core.fieldList(chosen).map(field => `<label class="intake-check"><input type="checkbox" name="ask:${esc(field.id)}" ${asked.has(field.id) ? 'checked' : ''}>${esc(field.name)}${field.required ? '（必須）' : ''}</label>`).join('')}</div><p class="project-note">タスクにするとき、このプロジェクトの同じ項目に答えが入ります。</p>${stale ? '<p class="project-error" role="status">項目の内容が変わっています。「変更を保存」を押すと、フォームに反映します。</p>' : ''}` : ''}`;
    }
    function formMarkup(form) {
      // 新しく作るときは、院内の依頼でよく要る所属と希望日を、はじめから尋ねる。
      const checked = key => (draft ? key in draft : form ? form[key] : true) ? 'checked' : '';
      const value = key => esc(draft?.[key] ?? form?.[key] ?? (key === 'title' ? 'お問い合わせ・ご依頼' : ''));
      return `<form class="project-form" data-intake-form><label>フォームの見出し<input id="intakeTitle" name="title" required maxlength="60" value="${value('title')}"></label><label>送る人への説明（任意）<textarea id="intakeDescription" name="description" maxlength="500" placeholder="受け付ける内容、返事の目安など">${value('description')}</textarea></label><label>種類の選択肢（任意・1行に1つ）<textarea id="intakeKinds" name="kinds" rows="3" placeholder="例：&#10;パソコンの不具合&#10;アカウントの申請">${value('kinds')}</textarea></label><p class="project-note">タスクの分類と同じ名前にすると、タスクにするときに分類も入ります。</p><div class="intake-questions"><label class="intake-check"><input type="checkbox" name="askDept" ${checked('askDept')}>所属・部署を尋ねる</label><label class="intake-check"><input type="checkbox" name="askDue" ${checked('askDue')}>希望日を尋ねる</label></div>${askMarkup(form)}${error ? `<p class="project-error" role="alert">${esc(error)}</p>` : ''}<div class="project-actions"><button class="${form ? 'secondary-button' : 'primary-button'}">${form ? '変更を保存' : '受付フォームを作る'}</button></div></form>`;
    }
    function sideMarkup({ form, isAdmin }) {
      if (!form) return isAdmin ? `<section class="project-panel intake-side"><h2>受付フォームを作る</h2><p class="project-note" style="margin-top:6px">リンクを知っている人が、ログインせずに依頼や問い合わせを送れるようになります。届いた内容はこのボードのメンバーだけが読めます。</p>${formMarkup(null)}</section>`
        : '<section class="project-panel"><p class="project-note">受付フォームは、管理者が作成できます。</p></section>';
      return `<section class="project-panel intake-side"><div class="project-panel-head" style="margin:0"><h2>受付フォーム</h2><span class="tag ${form.enabled ? 'done' : ''}">${form.enabled ? '受付中' : '停止中'}</span></div><div class="intake-link"><input id="intakeLink" readonly value="${esc(link(form.token))}" aria-label="受付フォームのリンク"><button type="button" class="secondary-button" data-action="intake-copy">コピー</button></div><p class="project-note">このリンクを、案内ページやメールなどで知らせます。1日100件まで受け付けます（直近24時間：${form.today}件）。</p><div class="project-actions" style="margin-top:12px"><button type="button" class="secondary-button" data-action="intake-poster">QRコード付きの案内を印刷</button></div>
${isAdmin ? `<div class="project-actions" style="margin-top:12px"><button type="button" class="secondary-button" data-action="intake-toggle">${form.enabled ? '受付を止める' : '受付を再開する'}</button><button type="button" class="text-button" data-action="intake-renew">リンクを作り直す</button><button type="button" class="text-button" data-action="intake-settings" aria-expanded="${editingForm}">${editingForm ? '変更をやめる' : 'フォームの内容を変更'}</button></div>${editingForm ? formMarkup(form) : ''}` : ''}</section>`;
    }
    // ほかの部署からの依頼を受け付けるか。受け付けている間だけ、部署の名前と案内が、企業の全員の「申請・依頼」に出る。
    function deskMarkup(isAdmin) {
      if (!office?.enabled() || office.here() === office.home()) return '';
      const desk = office.myDesk();
      if (!isAdmin) return desk ? '<section class="project-panel"><h2>ほかの部署からの依頼</h2><p class="project-note" style="margin-top:6px">受け付けています。</p></section>' : '';
      return `<section class="project-panel intake-side"><div class="project-panel-head" style="margin:0"><h2>ほかの部署からの依頼</h2><span class="tag ${desk ? 'done' : ''}">${desk ? '受付中' : '停止中'}</span></div><p class="project-note" style="margin-top:6px">受け付けると、部署の名前と次の案内が、企業の全員の「申請・依頼」に出ます。部署の中身は見えません。</p>
<form class="project-form" data-intake-desk><label>依頼する人への案内（任意）<textarea id="intakeDesk" name="note" maxlength="500" style="min-height:76px" placeholder="受け付ける内容、返事の目安など">${esc(deskNote ?? desk?.note ?? '')}</textarea></label><div class="project-actions"><button class="${desk ? 'secondary-button' : 'primary-button'}">${desk ? '案内を保存' : '受け付ける'}</button>${desk ? '<button type="button" class="text-button" data-action="intake-desk-stop">受け付けをやめる</button>' : ''}</div></form></section>`;
    }
    // ---- 返事の目安とよくある質問 ----
    const kindList = () => String(intake().form?.kinds || '').split('\n').filter(Boolean);
    const openGuide = () => { const saved = routine.promise(); guide = { from: saved?.from || '08:30', to: saved?.to || '17:30', days: saved ? { ...saved.days } : {}, faq: routine.faq(), public: routine.isPublic() || (!routine.faq().length && Boolean(intake().form)) }; };
    const dayChoices = first => [['', first], ...[0, 1, 2, 3, 5, 7, 10].map(days => [String(days), rules.promiseText(days)])];
    function guideMarkup(isAdmin) {
      if (!office?.enabled() || !routine?.loaded('reception') || (!intake().form && !office.myDesk())) return '';
      const saved = routine.promise(), faq = routine.faq(), summary = [saved ? `返事の目安：${saved.days[''] === undefined ? '種類ごと' : rules.promiseText(saved.days[''])}（受付 ${saved.from}〜${saved.to}）` : '返事の目安は決めていません。', `よくある質問：${faq.length}件`];
      const head = '<h2>返事の目安とよくある質問</h2>';
      if (!guide) return `<section class="project-panel intake-side">${head}<p class="project-note" style="margin-top:6px">${summary.join('<br>')}</p>${isAdmin ? '<div class="project-actions" style="margin-top:10px"><button type="button" class="secondary-button" data-action="intake-guide">変える</button></div>' : ''}</section>`;
      const list = documents?.state() === 'ready' ? documents.all() : [];
      return `<section class="project-panel intake-side">${head}<form class="project-form" data-intake-guide><label>返事までの目安<select name="days">${parts.options(esc, dayChoices('決めない'), String(guide.days[''] ?? ''))}</select></label>${kindList().map((kind, n) => `<label>「${esc(kind)}」の目安<select name="days:${n}">${parts.options(esc, dayChoices('上と同じ'), String(guide.days[kind] ?? ''))}</select></label>`).join('')}
<div class="project-pair"><label>受付時間の始まり<input type="time" name="from" required value="${esc(guide.from)}"></label><label>終わり<input type="time" name="to" required value="${esc(guide.to)}"></label></div><p class="project-note">土日と祝日、受付時間の外は数えません。</p>
<strong style="font-size:13px">よくある質問</strong>${guide.faq.map((item, n) => `<div class="intake-faq"><label>質問${n + 1}<input name="q:${n}" maxlength="${rules.FAQ.question}" value="${esc(item.q)}"></label><label>答え<textarea name="a:${n}" maxlength="${rules.FAQ.answer}">${esc(item.a)}</textarea></label><button type="button" class="text-button" data-action="intake-faq-remove" data-value="${n}" aria-label="質問${n + 1}を消す">消す</button></div>`).join('')}
<div class="project-actions"><button type="button" class="secondary-button" data-action="intake-faq-add"${guide.faq.length < rules.FAQ.count ? '' : ' disabled'}>質問を足す</button></div>${list.length && guide.faq.length < rules.FAQ.count ? `<label>文書から写す<select id="intakeFaqDocument">${parts.options(esc, list.map(item => [item.id, item.title]), '', '文書を選ぶ')}</select></label>` : ''}
${intake().form ? `<label class="intake-check"><input type="checkbox" name="public"${guide.public ? ' checked' : ''}>受付フォームを開いた人にも見せる</label><p class="project-note">フォームのリンクを知っている人は、ログインせずに読めます。社外に見せてよい内容だけを書いてください。</p>` : ''}${guideWork.markup(esc)}<div class="project-actions"><button class="primary-button"${guideWork.busy ? ' disabled' : ''}>保存</button><button type="button" class="secondary-button" data-action="intake-guide-cancel">やめる</button></div></form></section>`;
    }
    function keepGuide(box) {
      const data = new FormData(box), days = {};
      if (data.get('days')) days[''] = Number(data.get('days'));
      kindList().forEach((kind, n) => { if (data.get(`days:${n}`)) days[kind] = Number(data.get(`days:${n}`)); });
      guide = { ...guide, from: data.get('from'), to: data.get('to'), days, public: data.has('public'), faq: guide.faq.map((item, n) => ({ q: String(data.get(`q:${n}`) ?? item.q), a: String(data.get(`a:${n}`) ?? item.a) })) };
    }
    async function copyDocument(id) {
      const item = documents.find(id);
      try { const text = await documents.versionText(id, item.revision); guide.faq = [...guide.faq, { q: item.title.slice(0, rules.FAQ.question), a: root.WorkBoardDocumentText.plainInline(text).replace(/^#+\s*/gm, '').trim().slice(0, rules.FAQ.answer) }]; if (text.length > rules.FAQ.answer) notify('長い文書のため、はじめの部分だけを写しました。'); }
      catch (cause) { console.warn('文書を読めませんでした', cause); notify('文書を読めませんでした。通信を確認して、もう一度お試しください。', true); }
      refresh();
    }
    function render() {
      const data = intake();
      const head = `<div class="page-heading"><div><h1>受付</h1><p class="page-desc">外やほかの部署から届いた依頼を確認し、タスクにします。</p></div></div>`;
      if (!used()) return `${head}<section class="project-panel"><p class="project-note">この企業では使わない設定です。</p></section>`;
      if (data.state === 'loading') return `${head}<section class="project-panel"><p class="project-note" role="status">読み込んでいます…</p></section>`;
      if (data.state !== 'ready') return `${head}<section class="project-panel"><p class="project-note">${data.state === 'local' ? '受付は、共同データに接続しているときに使えます。' : '受付を開けませんでした。通信を確認して、画面を読み込み直してください。続くときは、保存先の許可がまだ反映されていない可能性があります。'}</p></section>`;
      const list = data.items.filter(inTab), counts = Object.fromEntries(TABS.map(([id]) => [id, data.items.filter(item => id === 'closed' ? ['done', 'declined'].includes(item.status) : item.status === id).length]));
      const empty = { new: '未対応の受付はありません。', task: '対応中の受付はありません。', closed: '終わった受付はありません。' };
      return `${head}<div class="intake-layout"><div class="project-stack"><nav class="project-tabs" aria-label="受付の状況">${TABS.map(([id, label]) => `<button type="button" data-action="intake-tab" data-value="${id}" ${tab === id ? 'aria-current="page"' : ''}>${label} ${counts[id]}</button>`).join('')}</nav>
<div class="intake-list">${list.slice(0, limit).map(item => itemMarkup(item, data.canEdit)).join('') || `<section class="project-panel"><p class="project-note">${empty[tab]}</p></section>`}</div>${list.length > limit ? `<button type="button" class="secondary-button" data-action="intake-more">さらに表示（残り${list.length - limit}件）</button>` : ''}${data.full ? `<p class="project-note">新しい${data.items.length}件を表示しています。古い受付は、終わったものを削除すると出てきます。</p>` : ''}</div><div class="project-stack">${sideMarkup(data)}${deskMarkup(data.isAdmin)}${guideMarkup(data.isAdmin)}</div></div>`;
    }

    // タスクの編集画面へ、届いた内容を写す。保存できると、app.js が受付とタスクを結び付ける。
    function seed(id) {
      const item = intake().items.find(entry => entry.id === id);
      if (!item) return null;
      // 今の項目に合う答えは項目へ、項目が無くなった・合わない答えは説明へ入れる。
      const project = item.extra?.length ? (getSnapshot().projects || []).find(entry => entry.id === intake().form?.project && !entry.archived) : null;
      const raw = Object.fromEntries((item.extra || []).map(answer => [answer.id, answer.value]));
      for (const field of core.fieldList(project)) if (field.type === 'check' && raw[field.id]) raw[field.id] = true;
      const { values } = core.readFields(project, raw, {}, { checkRequired: false });
      const rest = (item.extra || []).filter(answer => !Object.hasOwn(values, answer.id)).map(answer => `\n${answer.name}：${answerText(answer)}`).join('');
      const assignee = assigneeFor(item.kind);
      return { intakeId: item.id, title: item.title, ...(assignee ? { assignee } : {}), requester: item.dept || item.name, ...(item.due ? { due: item.due } : {}),
        ...(project ? { projectId: project.id, fields: values } : {}), ...(getSnapshot().categories.includes(item.kind) ? { category: item.kind } : {}),
        desc: `${item.body}\n\n受付：${when(item.createdAt)}　${[item.dept, item.name].filter(Boolean).join('　')}${item.contact ? `（${item.contact}）` : ''}${item.kind ? `\n種類：${item.kind}` : ''}${rest}` };
    }

    // 壁や受付に貼る案内。送る人はQRコードを読み取るだけでフォームを開ける。
    function printPoster({ title, description, token }) {
      const address = link(token);
      root.WorkBoardPrintSheet.print({ label: '印刷用の受付案内', title: esc(title),
        style: 'body{text-align:center}h1{font-size:28pt;line-height:1.4;margin:12mm 0 6mm;overflow-wrap:anywhere}p{margin:0 auto 5mm;max-width:150mm;font-size:13pt}.about{white-space:pre-wrap;overflow-wrap:anywhere}svg{width:80mm;height:80mm;margin:4mm 0}.how{font-size:16pt;font-weight:700}.note{border:1.5pt solid #111;border-radius:3mm;padding:4mm 6mm}.address{font-size:9pt;overflow-wrap:anywhere}',
        body: `<h1>${esc(title)}</h1>${description ? `<p class="about">${esc(description)}</p>` : ''}${root.WorkBoardQrCode.svg(address, '受付フォームのQRコード')}<p class="how">スマートフォンで読み取って送信してください</p><p>ログインは要りません。送信後の画面のリンクを控えると、対応の状況と返信を確認できます。</p><p class="note">お客さまや患者さんなど個人が分かる情報や、パスワードは書かないでください。</p><p class="address">パソコンから：${esc(address)}</p>` });
    }

    // お知らせの「開く」から、未対応の一覧を開く。
    function show() { tab = 'new'; limit = STEP; openView('intake'); }

    async function action(element) {
      const { action: name, id, value } = element.dataset, form = intake().form;
      if (name === 'intake-open') { limit = STEP; return openView('intake'); }
      if (name === 'intake-tab') { tab = value; limit = STEP; return refresh(); }
      if (name === 'intake-desk-stop') { if (root.confirm('ほかの部署からの依頼を受け付けるのをやめますか？\nすでに届いた依頼は残ります。')) await saveDesk(null, '受け付けをやめました'); return; }
      if (name === 'intake-guide') { openGuide(); void documents?.open(); guideWork.error = ''; refresh(); return mount.querySelector('[data-intake-guide] select')?.focus({ preventScroll: true }); }
      if (name === 'intake-guide-cancel') { guide = null; return refresh(); }
      if (name === 'intake-faq-add') { guide.faq = [...guide.faq, { q: '', a: '' }]; refresh(); return mount.querySelector(`[name="q:${guide.faq.length - 1}"]`)?.focus({ preventScroll: true }); }
      if (name === 'intake-faq-remove') { guide.faq = guide.faq.filter((_, n) => n !== Number(value)); return refresh(); }
      if (name === 'intake-more') { limit += STEP; return refresh(); }
      if (name === 'intake-status') return write({ type: 'intake.status', id, status: value }, `「${LABELS[value]}」にしました`);
      if (name === 'intake-reply') { replying = { id, text: intake().items.find(item => item.id === id)?.reply || '' }; refresh(); mount.querySelector('#intakeReply')?.focus(); return; }
      if (name === 'intake-reply-cancel') { replying = null; return refresh(); }
      if (name === 'intake-settings') { editingForm = !editingForm; draft = null; error = ''; return refresh(); }
      if (name === 'intake-poster') return printPoster(form);
      if (name === 'intake-delete') { if (root.confirm('この受付を削除しますか？元に戻せません。')) await write({ type: 'intake.delete', id }, '受付を削除しました'); return; }
      if (name === 'intake-toggle') return write({ type: 'intake.form.save', enabled: !form.enabled }, form.enabled ? '受付を止めました' : '受付を再開しました');
      if (name === 'intake-renew') { if (root.confirm('リンクを作り直しますか？いま案内しているリンクは使えなくなります。')) await write({ type: 'intake.form.renew' }, '新しいリンクを作りました'); return; }
      if (name === 'intake-copy') {
        const input = mount.querySelector('#intakeLink');
        try { await navigator.clipboard.writeText(input.value); notify('リンクをコピーしました'); }
        catch { input.select(); notify('リンクを選択しました。Ctrl＋Cでコピーしてください。'); }
      }
    }
    async function saveDesk(note, done) {
      const result = await office.saveDesk(note);
      if (result.ok) deskNote = null;
      notify(result.ok ? done : ERRORS[result.error === 'refused' ? 'permission-denied' : 'write-not-available'], !result.ok);
      refresh();
    }
    office?.subscribe(() => { if (isActive() && !guide) refresh(); });
    for (const type of ['input', 'change']) mount.addEventListener(type, event => {
      const box = guide && event.target.closest?.('[data-intake-guide]');
      if (!box) return;
      keepGuide(box);
      if (type === 'change' && event.target.id === 'intakeFaqDocument' && event.target.value) void copyDocument(event.target.value);
    });
    mount.addEventListener('submit', async event => {
      const box = event.target.closest?.('[data-intake-guide]');
      if (!box) return;
      event.preventDefault(); event.stopImmediatePropagation();
      keepGuide(box);
      const faq = guide.faq.map(item => ({ q: item.q.trim(), a: item.a.trim() })).filter(item => item.q || item.a);
      guideWork.error = guide.from >= guide.to ? '受付時間の終わりは、始まりより後にしてください。' : faq.some(item => !item.q || !item.a) ? '質問と答えの両方を入力してください。' : '';
      const promise = Object.keys(guide.days).length ? JSON.stringify({ from: guide.from, to: guide.to, days: guide.days }) : null;
      if (!guideWork.error && await guideWork.run(() => routine.saveReception({ promise, faq: faq.length ? JSON.stringify(faq) : null, public: guide.public || null }), '保存しました')) guide = null;
      refresh();
    }, true);
    mount.addEventListener('submit', event => {
      if (!event.target.closest?.('[data-intake-desk]')) return;
      event.preventDefault(); event.stopImmediatePropagation();
      void saveDesk((deskNote ?? office.myDesk()?.note ?? '').trim(), office.myDesk() ? '案内を保存しました' : 'ほかの部署からの依頼を受け付けます');
    }, true);
    mount.addEventListener('input', event => { if (event.target.id === 'intakeDesk') deskNote = event.target.value; });
    mount.addEventListener('submit', async event => {
      if (!event.target.closest?.('[data-intake-reply]')) return;
      event.preventDefault(); event.stopImmediatePropagation();
      const { id, text } = replying;
      if (await write({ type: 'intake.reply', id, reply: text }, text.trim() ? '返信を保存しました' : '返信を取り消しました')) { if (replying?.id === id) replying = null; refresh(); }
    }, true);
    mount.addEventListener('submit', async event => {
      const form = event.target.closest?.('[data-intake-form]');
      if (!form) return;
      event.preventDefault(); event.stopImmediatePropagation();
      const values = draft = Object.fromEntries(new FormData(form)), exists = Boolean(intake().form);
      error = values.title.trim() ? '' : '見出しを入力してください。';
      if (error) return refresh();
      if (await write({ type: 'intake.form.save', title: values.title, description: values.description, kinds: values.kinds, askDept: 'askDept' in values, askDue: 'askDue' in values, project: values.project || '', asks: chosenAsks(intake().form) }, exists ? '保存しました' : '受付フォームを作りました')) { draft = null; editingForm = false; refresh(); }
    }, true);
    mount.addEventListener('input', event => { const form = isActive() && event.target.closest?.('[data-intake-form]'); if (form) draft = Object.fromEntries(new FormData(form)); if (replying && event.target.id === 'intakeReply') replying.text = event.target.value; });

    // 尋ねるプロジェクトを変えたら、選べる項目を出し直す。
    mount.addEventListener('change', event => { if (event.target.id === 'intakeProject') { refresh(); mount.querySelector('#intakeProject')?.focus({ preventScroll: true }); } });

    return Object.freeze({ render, action, sideLink, seed, show });
  }
  root.WorkBoardOriginIntake = Object.freeze({ css, create });
})(globalThis);
