// 管理者ボード。Matoria全体の管理者が、企業の作成、人数と部署数の上限、契約の期間、停止、お知らせを管理する。
// 企業の中のタスクや会話は、この画面からは読めない（security/account-rules.mjs が断る）。操作はすべて siteAudit へ同じ更新で残す。
(async function installSiteAdmin(root) {
  'use strict';
  const session = await root.WorkBoardSession.ready, core = root.WorkBoardCompanyCore, { sanitizeName, inviteLink, accessPath } = root.WorkBoardSession;
  const { ref, get, update, push, query, orderByChild, limitToLast, serverTimestamp } = session.sdk.database;
  const mount = document.getElementById('siteAdmin'), DAY = 86400000, INVITE_DAYS = 7, DRILL_DAYS = 182, SHOWN = 200, { LIMITS } = core;
  const KINDS = root.WorkBoardInquiry.KINDS, usage = root.WorkBoardSiteUsage, presets = root.WorkBoardSitePlans, incidents = root.WorkBoardSiteIncidents, server = root.WorkBoardSession.service('WORK_BOARD_SITE', 'site');
  const CALL_TIME = 30000, REMOVE_TIME = 150000;
  const ACTIONS = Object.freeze({
    'company.create': '企業を作成', 'company.register': '企業として登録', 'company.plan': '上限と契約を変更', 'company.contact': '連絡先とメモを変更', 'company.pause': '利用を停止', 'company.resume': '利用を再開',
    'company.notice': '企業へのお知らせ', 'company.invite': '管理者を招待', 'company.uninvite': '管理者の招待を取り消し', 'site.notice': '全企業へのお知らせ',
    'company.closing': '解約の手続きを開始', 'company.unclose': '解約の手続きを中止', 'company.arm': '企業の削除を予約', 'company.disarm': '削除の予約を取り消し', 'company.remove': '企業を削除',
    'company.accept': '申し込みを承認', 'company.decline': '申し込みを見送り', 'site.reply': '問い合わせへの返信', 'site.close': '問い合わせを対応済みに変更', 'site.reopen': '問い合わせを未対応に戻す', 'site.drill': '復旧の訓練', 'site.preset': 'プランを変更', 'site.release': '2段階認証を外す', 'site.incident': '稼働状況のお知らせ', 'support.open': '代理確認で開く', 'support.end': '代理確認を終える'
  });
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  const clean = value => value && typeof value === 'object' ? value : {};
  const read = async path => (await get(ref(session.db, path))).val();
  const day = at => at ? core.dateOf(at).replaceAll('-', '/') : '';
  const clock = at => { const d = new Date(at); return `${day(at)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
  let companies = [], unregistered = [], notice = null, log = [], inquiries = [], closedShown = false, tab = 'companies', opened = '', creating = false, busy = false, problem = '', made = null, state = 'loading';
  let plans = [], editing = ''; // プランの一覧と、直しているプラン（'new' は新しいプラン）
  let drill = null; // 最後の復旧の訓練
  let reported = null; // 稼働状況のお知らせ。null は読み込み中、false は読めなかった。
  let measured = null, month = ''; // 無料枠と月末の人数。タブを開いたときにサーバーから読む。

  const companyOf = id => companies.find(item => item.id === id);

  // ---- 読み書き --------------------------------------------------------------
  async function load() {
    try {
      const [all, supports, saved, own, site, trained, records, asked] = await Promise.all([read('companies'), read('siteSupport'), read('sitePlans'), read(`userBoards/${session.uid}`), read('siteNotice'), read('siteDrill'), get(query(ref(session.db, 'siteAudit'), orderByChild('at'), limitToLast(SHOWN))), get(query(ref(session.db, 'siteInquiries'), orderByChild('at'), limitToLast(SHOWN)))]);
      companies = (await Promise.all(Object.entries(clean(all)).filter(([, item]) => item.plan).map(async ([id, item]) => {
        const [seats, slots, guestSeats, invite] = await Promise.all([read(accessPath(id, 'seats')), read(accessPath(id, 'departmentSlots')), read(accessPath(id, 'guestSeats')), item.invite ? read(accessPath(id, `invites/${item.invite.token}`)) : null]);
        return { id, ...item, seats: clean(seats), used: core.used(seats), departments: core.used(slots), guests: core.used(guestSeats), supports: Object.entries(clean(supports)).filter(([, support]) => support.company === id && support.until > Date.now()).map(([place, support]) => ({ place, ...support })), pending: invite && !invite.usedBy ? { ...item.invite, expiresAt: invite.expiresAt } : null };
      }))).sort((a, b) => a.plan.name.localeCompare(b.plan.name, 'ja'));
      unregistered = (await Promise.all(Object.keys(clean(own)).filter(id => core.kindOf(id) === 'company' && !all?.[id]?.plan).map(async id => {
        try { return await read(accessPath(id, `members/${session.uid}/role`)) === 'admin' ? { id, name: String(await read(`roomsV2/${id}/shared/meta/roomName`) || id), members: clean(await read(accessPath(id, 'members'))), invites: clean(await read(accessPath(id, 'invites'))) } : null; }
        catch { return null; }
      }))).filter(Boolean);
      plans = presets.list(saved); notice = site; drill = trained; log = Object.entries(clean(records.val())).map(([id, item]) => ({ id, ...item })).sort((a, b) => b.at - a.at);
      inquiries = Object.entries(clean(asked.val())).map(([id, item]) => ({ id, ...item })).sort((a, b) => b.at - a.at);
      state = 'ready';
    } catch (error) { console.warn('管理者ボードを読めませんでした', error); state = 'error'; }
  }
  const entry = (action, target, detail = '') => ({ [`siteAudit/${push(ref(session.db, 'siteAudit')).key}`]: { at: serverTimestamp(), uid: session.uid, action, target: String(target).slice(0, 60), ...(detail ? { detail: String(detail).slice(0, 120) } : {}) } });
  async function save(changes, done) {
    if (busy) return false;
    busy = true; problem = '';
    mount.querySelectorAll('button').forEach(button => { button.disabled = true; });
    let ok = true;
    try { await update(ref(session.db), changes); }
    catch (error) { console.warn('保存できませんでした', error); ok = false; problem = /permission/i.test(`${error?.code || ''} ${error?.message || ''}`) ? '保存できませんでした。その間に企業の側で人数や部署が変わった可能性があります。いまの内容を確かめて、もう一度お試しください。' : '保存できませんでした。通信を確認して、もう一度お試しください。'; }
    busy = false;
    await load(); render();
    report(ok ? done : problem);
    return ok;
  }
  let timer = 0;
  function report(text) { const box = document.getElementById('siteStatus'); box.textContent = text; clearTimeout(timer); timer = setTimeout(() => { box.textContent = ''; }, 6000); }

  // 企業の側の操作の記録。管理者の招待は、企業からも見えるようにここへ残さないと Rules が断る。
  const companyLog = (id, action, name) => { const log = push(ref(session.db, `roomsV2/${id}/audit`)).key; return { [`roomsV2/${id}/auditLast`]: log, [`roomsV2/${id}/audit/${log}`]: { at: serverTimestamp(), uid: session.uid, name: root.WorkBoardSession.SUPPORT_NAME, action, target: name } }; };
  const adminInvite = (id, token, company, name, seat) => ({
    ...companyLog(id, 'support.invite', name),
    [accessPath(id, `invites/${token}`)]: { board: company, role: 'admin', name, by: core.OPERATOR, seat, createdAt: serverTimestamp(), expiresAt: Date.now() + INVITE_DAYS * DAY - 3600000 },
    [accessPath(id, `seats/s${seat}`)]: token, [`companies/${id}/invite`]: { token, name }
  });
  const boardLink = (id, token) => inviteLink(id, token).replace(/admin\.html(?=\?)/, '');

  // ---- 画面 ------------------------------------------------------------------
  function status(item) {
    if (item.closing) return item.paused ? ['stop', '解約の手続き中（停止）'] : ['warn', '解約の手続き中'];
    if (item.paused) return ['stop', '停止中'];
    if (item.trialEnd) return core.trialOver(item.trialEnd) ? ['warn', 'お試し終了（読むだけ）'] : ['', `お試し中（${day(item.trialEnd)}まで）`];
    const term = core.term(item.plan.until);
    if (term.state === 'over') return ['warn', '契約の期限切れ'];
    if (term.state === 'near') return ['warn', `契約はあと${term.days}日`];
    return item.used === 1 && item.pending ? ['', '管理者を招待中'] : core.quiet(item) ? ['warn', `${core.QUIET_DAYS}日以上使われていません`] : ['ok', '利用中'];
  }
  const tag = item => { const [kind, text] = status(item); return `<span class="tag ${kind}">${text}</span>`; };
  const planFields = (plan, trialEnd = null) => `<label>企業の名前<input name="name" maxlength="40" required value="${esc(plan.name || '')}"></label>
${presets.companyFields(plans, plan)}
<div class="pair"><label>人数の上限<input name="seats" type="number" min="1" max="${LIMITS.seats}" step="1" required value="${esc(plan.seats ?? 10)}"><small>招待中の人も数えます。</small></label><label>部署数の上限<input name="departments" type="number" min="0" max="${LIMITS.departments}" step="1" required value="${esc(plan.departments ?? 5)}"><small>しまった部署は数えません。</small></label></div>
<label>社外の人の上限<input name="guests" type="number" min="0" max="${LIMITS.guests}" step="1" required value="${esc(plan.guests ?? 0)}"><small>1つの部署か限定プロジェクトだけを使う、取引先などの人です。使う人の数とは別に数えます。</small></label>
${presets.featureFields(plan.off)}
<div class="pair"><label>契約の開始日（任意）<input name="start" type="date" value="${esc(plan.start || '')}"></label><label>契約の終了日（任意）<input name="until" type="date" value="${esc(plan.until || '')}"></label></div>
<label class="check"><input type="checkbox" name="trial" value="1"${trialEnd ? ' checked' : ''}><span>お試しとして使ってもらう<small>終了日を過ぎると、読むことだけできるようになります。タスクや文書は残り、外して保存すると続きから使えます。</small></span></label>`;
  const errorBox = () => `<p class="error" role="alert">${esc(problem)}</p>`;
  const linkBox = (id, token) => `<div class="link"><input readonly aria-label="招待リンク" value="${esc(boardLink(id, token))}"><button type="button" data-action="copy">コピー</button></div>`;

  function listMarkup() {
    const people = companies.reduce((sum, item) => sum + item.used, 0);
    return `<div class="head"><div><h1 tabindex="-1">企業</h1><p class="note">${companies.length}社・${people}人が使っています。企業の中のタスクや会話は、ここからは見えません。</p></div><button type="button" class="primary" data-action="new">企業を作る</button></div>
${unregistered.map(item => `<section class="panel"><h2>「${esc(item.name)}」は、まだ企業として登録していません</h2><p class="note">いまのルームをそのまま企業にします。アドレスも中身も変わりません。登録すると、人数の上限と部署が使えるようになります。</p><form data-form="register" data-id="${esc(item.id)}">${planFields({ name: item.name.slice(0, 40), seats: Math.max(10, Object.keys(item.members).length) })}${errorBox()}<div class="actions"><button class="primary">企業として登録する</button></div></form></section>`).join('')}
<section class="panel">${companies.length ? `<table class="list"><thead><tr><th scope="col">企業</th><th scope="col">状態</th><th scope="col">人数</th><th scope="col">部署</th><th scope="col">契約の終了日</th><th scope="col">最後の利用</th></tr></thead><tbody>${companies.map(item => `<tr><td><button type="button" class="plain company" data-action="open" data-id="${esc(item.id)}">${esc(item.plan.name)}</button></td><td class="wide">${tag(item)}${item.request ? ' <span class="tag warn">増枠の申し込み</span>' : ''}</td><td class="number" data-label="人数">${item.used}／${item.plan.seats}</td><td class="number" data-label="部署">${item.departments}／${item.plan.departments}</td><td class="number" data-label="終了日">${item.plan.until ? day(Date.parse(`${item.plan.until}T00:00:00`)) : 'なし'}</td><td class="number" data-label="最後の利用">${day(item.lastUsed) || 'まだありません'}</td></tr>`).join('')}</tbody></table>` : '<p class="note">企業はまだありません。</p>'}</section>`;
  }
  function newMarkup() {
    if (made) return `<div class="head"><div><h1 tabindex="-1">「${esc(made.name)}」を作りました</h1></div></div><section class="panel"><p>次のリンクを、最初の管理者になる${esc(made.admin)}さんへ送ってください。${INVITE_DAYS}日以内に開いて登録すると、この企業の管理者として使い始められます。</p>${linkBox(made.id, made.token)}<p class="note">リンクを知った人は誰でも管理者になれるため、本人だけに届く方法で送ってください。</p><div class="actions"><button type="button" data-action="list">企業の一覧へ</button></div></section>`;
    return `<div class="head"><div><h1 tabindex="-1">企業を作る</h1><p class="note">1つの企業に、Matoriaのルームを1つ作ります。</p></div></div><section class="panel"><form data-form="create">${planFields({})}<label>最初の管理者の名前<input name="admin" maxlength="12" autocomplete="off" required><small>12文字まで。画面に担当者名として出ます。社員の招待は、この人が行います。</small></label>${errorBox()}<div class="actions"><button class="primary">作成して招待リンクを作る</button><button type="button" data-action="list">やめる</button></div></form></section>`;
  }
  const noticeForm = (current, id) => `<form data-form="notice" data-id="${esc(id)}"><label>内容<textarea name="text" maxlength="200" required>${esc(core.noticeOpen(current) ? current.text : '')}</textarea></label><label>いつまで出すか<input name="until" type="date" required min="${core.dateOf(Date.now())}" value="${core.noticeOpen(current) ? core.dateOf(current.until) : core.dateOf(Date.now() + 7 * DAY)}"></label><div class="actions"><button class="primary">${core.noticeOpen(current) ? 'お知らせを更新' : 'お知らせを出す'}</button>${core.noticeOpen(current) ? `<button type="button" data-action="notice-clear" data-id="${esc(id)}">取り下げる</button>` : ''}</div></form>`;
  function companyMarkup(item) {
    const contact = clean(item.contact);
    return `<div><button type="button" class="plain" data-action="list" style="padding-left:0">← 企業の一覧</button></div><div class="head"><div><h1 tabindex="-1">${esc(item.plan.name)}</h1></div>${tag(item)}</div>${errorBox()}${supportMarkup(item)}${requestMarkup(item)}
<div class="columns"><div><section class="panel"><h2>上限と契約</h2>${item.closing ? '<p class="note">解約の手続き中は変えられません。</p>' : `<form data-form="plan" data-id="${esc(item.id)}">${planFields(item.plan, item.trialEnd)}<p class="note">終了日の${core.WARN_DAYS}日前から、ここと企業の管理者の画面に目印を出します。お試しでないときは、過ぎても自動では止まりません。</p><div class="actions"><button class="primary">保存</button></div></form>`}</section>
<section class="panel"><h2>連絡先とメモ</h2><p class="note">企業の人には見えません。</p><form data-form="contact" data-id="${esc(item.id)}"><label>担当者<input name="person" maxlength="40" value="${esc(contact.person || '')}"></label><label>連絡先<input name="address" maxlength="120" value="${esc(contact.address || '')}"></label><label>メモ<textarea name="memo" maxlength="1000">${esc(contact.memo || '')}</textarea></label><div class="actions"><button class="primary">保存</button></div></form></section></div>
<div><section class="panel"><h2>利用状況</h2><dl class="facts"><dt>プラン</dt><dd>${esc(item.plan.label || '名前なし')}（${esc(presets.featureText(item.plan.off))}）</dd><dt>人数</dt><dd>${item.used}人（上限${item.plan.seats}人）</dd><dt>部署</dt><dd>${item.departments}（上限${item.plan.departments}）</dd><dt>社外の人</dt><dd>${item.guests}人（上限${item.plan.guests || 0}人）</dd><dt>最後の利用</dt><dd>${day(item.lastUsed) || 'まだありません'}</dd><dt>作成日</dt><dd>${day(item.createdAt)}</dd></dl></section>
<section class="panel"><h2>企業の管理者の招待</h2>${item.pending ? `<p>${esc(item.pending.name)}さんを招待中です（${item.pending.expiresAt > Date.now() ? `${day(item.pending.expiresAt)}まで` : '期限切れ'}）。</p>${item.pending.expiresAt > Date.now() ? linkBox(item.id, item.pending.token) : ''}<div class="actions"><button type="button" data-action="uninvite" data-id="${esc(item.id)}">招待を取り消す</button></div>`
      : `<p class="note">管理者がいなくなった企業へ、新しい管理者を招くときに使います。人数の上限のうち1人分を使います。招いたことは、企業の「操作の記録」にも残ります。</p><form data-form="invite" data-id="${esc(item.id)}"><label>管理者にする人の名前<input name="name" maxlength="12" autocomplete="off" required></label><div class="actions"><button>招待リンクを作る</button></div></form>`}</section>
<section class="panel"><h2>この企業へのお知らせ</h2><p class="note">この企業の全員の「今日」に出ます。</p>${noticeForm(item.notice, item.id)}</section>
<section class="panel"><h2>利用の停止</h2>${item.paused ? `<p>${day(item.paused.at)}から停止しています。${item.paused.reason ? `理由：${esc(item.paused.reason)}` : ''}</p><div class="actions"><button type="button" class="primary" data-action="resume" data-id="${esc(item.id)}">利用を再開する</button></div>` : `<p class="note">止めている間は、この企業の誰も開けません。タスクや文書は残り、再開すると続きから使えます。</p><form data-form="pause" data-id="${esc(item.id)}"><label>理由（企業の人に表示）<input name="reason" maxlength="200" autocomplete="off"></label><div class="actions"><button class="danger">利用を停止する</button></div></form>`}</section>${closingMarkup(item)}</div></div>`;
  }
  // 解約の手続き。最終日 → 控え → 停止 → 30日 → 削除の予約 → 24時間 → 削除。削除するまでは、いつでもやめられる。
  function closingMarkup(item) {
    const { closing, paused } = item, id = esc(item.id);
    if (!closing) return `<section class="panel"><h2>解約</h2><p class="note">利用の最終日、控えの受け渡し、停止、${core.KEEP_DAYS}日後の削除までを、順番に進めます。削除するまでは、いつでもやめられます。</p><form data-form="closing" data-id="${id}"><label>利用の最終日<input name="lastDay" type="date" required min="${core.dateOf(Date.now())}"><small>この日を過ぎると、読むことと控えの保存だけができるようになります。</small></label><div class="actions"><button class="danger">解約の手続きを始める</button></div></form></section>`;
    const step = core.closingStep(item), typed = (form, label, button) => `<form data-form="${form}" data-id="${id}"><label>確認のため、企業の名前「${esc(item.plan.name)}」を入力してください<input name="name" maxlength="40" autocomplete="off" required></label><div class="actions"><button class="danger">${label}</button>${button}</div></form>`;
    const line = (at, title, body) => `<li class="${at < step.at ? 'is-done' : at === step.at ? 'is-now' : ''}"${at === step.at ? ' aria-current="step"' : ''}><strong>${title}</strong>${body ? `<p>${body}</p>` : ''}</li>`;
    return `<section class="panel"><h2>解約の手続き</h2><ol class="steps">
${line(1, '控えを受け取ってもらう', closing.copiedAt ? `企業の管理者が、${day(closing.copiedAt)}に受け取ったと記録しました。` : '企業の管理者の「今日」に、控えの保存の案内が出ています。')}
${line(2, `利用の最終日（${day(Date.parse(`${closing.lastDay}T00:00:00`))}）を過ぎたら、停止する`, paused ? `${day(paused.at)}に停止しました。` : '上の「利用の停止」から止めます。')}
${line(3, `停止から${core.KEEP_DAYS}日待つ`, paused ? Date.now() < step.keepUntil ? `${day(step.keepUntil)}までは消せません。` : `${core.KEEP_DAYS}日がたちました。` : '')}
${line(4, '削除を予約する', closing.armedAt ? `${clock(closing.armedAt)}に予約しました。` : '')}
${line(5, `予約から${core.COOL_HOURS}時間たったら、完全に削除する`, closing.armedAt ? `${clock(step.coolUntil)}から削除できます。` : '')}</ol>
${step.at === 4 ? typed('arm', '削除を予約する', '') : ''}${step.at === 5 ? `${step.ready ? `<p>タスク、予定、文書、メッセージ、添付、${item.used}人分の登録を消します。ほかの企業で使っていない人は、アカウントも消えます。<strong>元には戻せません。</strong></p>${typed('remove', '完全に削除する', '')}` : ''}<div class="actions"><button type="button" data-action="disarm" data-id="${id}">削除の予約を取り消す</button></div>` : ''}
<div class="actions"><button type="button" data-action="unclose" data-id="${id}">解約の手続きをやめる</button></div></section>`;
  }
  // 企業の管理者が見せることを許した場所。開くと読むことだけでき、開いたことは企業の「操作の記録」に残る。
  const supportMarkup = item => !item.supports.length ? '' : `<section class="panel"><h2>代理確認</h2><p class="note">企業の管理者が、画面を見せることを許しています。読むことだけでき、開いたことは企業の記録に残ります。終わったら「確認を終える」を押してください。</p><dl class="facts">${item.supports.map(entry => `<dt>${esc(entry.name)}</dt><dd>${clock(entry.until)}まで（${esc(entry.by)}さん）<div class="actions"><button type="button" class="primary" data-action="support-open" data-id="${esc(item.id)}" data-place="${esc(entry.place)}" aria-label="「${esc(entry.name)}」を開く">開く</button><button type="button" data-action="support-end" data-id="${esc(item.id)}" data-place="${esc(entry.place)}" aria-label="「${esc(entry.name)}」の確認を終える">確認を終える</button></div></dd>`).join('')}</dl></section>`;
  // 企業の管理者からの、人数や部署数を増やす申し込み。
  const requestMarkup = item => !item.request ? '' : `<section class="panel"><h2>上限を増やす申し込みが届いています</h2><dl class="facts"><dt>人数</dt><dd>${item.plan.seats}人から${esc(item.request.seats)}人へ</dd><dt>部署数</dt><dd>${item.plan.departments}から${esc(item.request.departments)}へ</dd><dt>申し込み</dt><dd>${esc(item.request.by)}さん（${clock(item.request.at)}）</dd>${item.request.note ? `<dt>理由</dt><dd>${esc(item.request.note)}</dd>` : ''}</dl>
<form data-form="decline" data-id="${esc(item.id)}"><label>企業の管理者への返事（任意）<input name="text" maxlength="200" autocomplete="off"></label><div class="actions"><button type="button" class="primary" data-action="accept" data-id="${esc(item.id)}">承認して上限を変える</button><button>見送る</button></div></form></section>`;
  const waitingInquiries = () => inquiries.filter(item => !item.closedAt);
  function inquiriesMarkup() {
    const waiting = waitingInquiries(), done = inquiries.filter(item => item.closedAt), list = closedShown ? done : waiting;
    return `<div class="head"><div><h1 tabindex="-1">問い合わせ</h1><p class="note">使っている人から届いた困りごとや要望です。返信は、送った本人だけが読めます。</p></div></div>
<nav class="tabs" aria-label="問い合わせの状況">${[[false, '未対応', waiting], [true, '対応済み', done]].map(([value, label, items]) => `<button type="button" data-action="inquiry-tab" data-id="${value ? 'done' : ''}"${closedShown === value ? ' aria-current="page"' : ''}>${label} ${items.length}</button>`).join('')}</nav>${errorBox()}
${list.map(item => `<section class="panel"><div class="head"><div><h2>${esc(KINDS[item.kind] || item.kind)}：${esc(nameOf(item.company))} ${esc(item.name)}さん</h2><p class="note">${clock(item.at)}・画面「${esc(item.screen)}」・Ver.${esc(item.version)}</p></div></div><p class="message">${esc(item.text)}</p>
<form data-form="reply" data-id="${esc(item.id)}"><label>返信<textarea name="text" maxlength="1000">${esc(item.reply || '')}</textarea></label><div class="actions"><button class="primary">${item.reply ? '返信を直す' : '返信して対応済みにする'}</button><button type="button" data-action="inquiry-close" data-id="${esc(item.id)}">${item.closedAt ? '未対応に戻す' : '返信せず対応済みにする'}</button></div></form></section>`).join('') || `<section class="panel"><p class="note">${closedShown ? '対応済みの' : '未対応の'}問い合わせはありません。</p></section>`}
<section class="panel"><h2>ログインできなくなった人の2段階認証を外す</h2><p class="note">メンバーの分は、その企業の管理者が外せます。管理者が1人だけの企業で、その人がスマートフォンをなくしたときに使います。本人だと、登録してある連絡先への電話などで確かめてから外してください。</p>
<form data-form="release"><label>その人のメールアドレス<input name="email" type="email" maxlength="254" autocomplete="off"></label><div class="actions"><button>2段階認証を外す</button></div></form></section>`;
  }
  function usageMarkup() {
    if (!server.endpoint()) return '<div class="head"><div><h1 tabindex="-1">利用量</h1></div></div><section class="panel"><p class="note">いまは使えません。</p></section>';
    const body = !measured ? '<section class="panel"><p class="note" role="status">読み込んでいます…</p></section>' : measured.status !== 'ok' ? '<section class="panel"><p>利用量を読めませんでした。通信を確認して、もう一度お試しください。</p><div class="actions"><button type="button" data-action="usage-reload">もう一度読み込む</button></div></section>'
      : `${usage.jobsMarkup(measured, { esc, clock })}${usage.usageMarkup(measured.days)}<section class="panel"><h2>月末の人数</h2><p class="note">請求のもとになる一覧です。今月の分は、最後に測った日の人数です。人数には招待中の人も入ります。</p>${measured.months.length ? `<form data-form="billing"><label>月<select name="month">${measured.months.map(item => `<option${item === month ? ' selected' : ''}>${esc(item)}</option>`).join('')}</select></label><div class="actions"><button class="primary">CSVで保存</button></div></form>` : '<p class="note">まだ記録がありません。</p>'}</section>`;
    return `<div class="head"><div><h1 tabindex="-1">利用量</h1><p class="note">無料で使える量のうち、どこまで使っているかを1日1回測ります。</p></div></div>${errorBox()}${body}`;
  }
  // 復旧の訓練。控えが本当に戻せるかは、戻してみないと分からないため、半年ごとに確かめる。
  const drillDue = () => state === 'ready' && !(drill?.ok && drill.at > Date.now() - DRILL_DAYS * DAY);
  function drillMarkup() {
    const step = (title, text) => `<li><strong>${title}</strong><p>${text}</p></li>`;
    return `<div class="head"><div><h1 tabindex="-1">復旧の訓練</h1><p class="note">控えから本当に戻せるかを、半年に1回確かめます。使っている企業ではなく、訓練用の企業で行います。</p></div>${drillDue() ? '<span class="tag warn">訓練の時期です</span>' : `<span class="tag ok">次は${day(drill.at + DRILL_DAYS * DAY)}まで</span>`}</div>
<section class="panel"><h2>前回の訓練</h2>${drill ? `<dl class="facts"><dt>日時</dt><dd>${clock(drill.at)}</dd><dt>結果</dt><dd>${drill.ok ? '戻せた' : '戻せなかった'}</dd><dt>かかった時間</dt><dd>${esc(drill.minutes)}分</dd>${drill.memo ? `<dt>メモ</dt><dd>${esc(drill.memo)}</dd>` : ''}</dl>` : '<p class="note">まだ行っていません。</p>'}</section>
<section class="panel"><h2>手順</h2><ol class="steps">${step('訓練用の企業を開く', 'なければ「企業を作る」で「訓練用」という名前の企業を作り、自分を管理者として招きます。見本のタスクと文書を何件か入れておきます。')}${step('控えを保存する', '訓練用の企業の「設定」にある「控えと復元」で、「控えを保存」を押します。')}${step('控えから新しい部署へ戻す', '同じ場所の「控えから新しい部署を作る」で、いま保存したファイルを選びます。')}${step('一致したかを確かめる', '「控えと一致しました」と出れば成功です。戻した部署を開き、タスクと文書が読めることも見ます。')}${step('後片付けをする', '戻した部署を「部署と権限」でしまい、保存したファイルをパソコンから消します。')}</ol></section>
<section class="panel"><h2>結果を記録する</h2><form data-form="drill"><label>結果<select name="ok"><option value="">選んでください</option><option value="1">戻せた</option><option value="0">戻せなかった</option></select></label><label>かかった時間（分）<input name="minutes" type="number" min="1" max="999" step="1" inputmode="numeric"></label><label>メモ（任意）<input name="memo" maxlength="200" autocomplete="off"></label>${errorBox()}<div class="actions"><button class="primary">記録する</button></div></form></section>`;
  }
  const usageLabel = () => `利用量${usage.stopped(measured).length ? '（止まっている作業）' : ''}`;
  async function loadUsage() {
    measured = null; if (tab === 'usage') render();
    measured = await server.ask('usage', {}, CALL_TIME);
    if (tab === 'usage') return render();
    // ほかの画面で入力していることがあるので、描き直さずに見出しだけを変える。
    const label = mount.querySelector('nav [data-id="usage"]');
    if (label) label.textContent = usageLabel();
  }
  async function loadIncidents() {
    reported = null; render();
    reported = server.endpoint() ? await incidents.load(server.endpoint()) : false;
    if (tab === 'status') render();
  }
  function saveFile(name, text) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' })); link.download = name;
    document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  }
  const noticeMarkup = () => `<div class="head"><div><h1 tabindex="-1">全企業へのお知らせ</h1><p class="note">すべての企業の全員の「今日」に出ます。期間が過ぎると自動で消えます。</p></div></div><section class="panel">${errorBox()}${noticeForm(notice, '')}</section>`;
  const nameOf = id => companyOf(id)?.plan.name || id;
  const logMarkup = () => `<div class="head"><div><h1 tabindex="-1">操作の記録</h1><p class="note">この管理者ボードでの操作です。新しい${SHOWN}件を表示します。後から直すことはできません。</p></div></div><section class="panel">${log.length ? `<table class="list"><thead><tr><th scope="col">日時</th><th scope="col">操作</th><th scope="col">対象</th><th scope="col">内容</th></tr></thead><tbody>${log.map(item => `<tr><td class="number">${clock(item.at)}</td><td>${esc(ACTIONS[item.action] || item.action)}</td><td>${esc(item.target === 'site' ? '全企業' : nameOf(item.target))}</td><td class="wide">${esc(item.detail || '')}</td></tr>`).join('')}</tbody></table>` : '<p class="note">まだ記録はありません。</p>'}</section>`;

  function render(focus = false) {
    const item = companyOf(opened), scroll = root.scrollY;
    const body = state === 'loading' ? '<p class="note" role="status">読み込んでいます…</p>' : state === 'error' ? '<section class="panel"><p>読み込めませんでした。通信を確認して、もう一度お試しください。</p><div class="actions"><button type="button" data-action="reload">もう一度読み込む</button></div></section>'
      : tab === 'notice' ? noticeMarkup() : tab === 'inquiries' ? inquiriesMarkup() : tab === 'usage' ? usageMarkup() : tab === 'status' ? incidents.markup({ esc, clock, items: reported, errorBox: errorBox() }) : tab === 'plans' ? presets.markup(plans, companies, editing, problem) : tab === 'drill' ? drillMarkup() : tab === 'log' ? logMarkup() : creating ? newMarkup() : item ? companyMarkup(item) : listMarkup();
    mount.innerHTML = `<header class="top"><strong><img src="assets/matoria-icon.svg" alt="" width="26" height="26">管理者ボード</strong><nav aria-label="管理者ボードの画面">${[['companies', '企業'], ['plans', 'プラン'], ['inquiries', `問い合わせ${waitingInquiries().length ? ` ${waitingInquiries().length}` : ''}`], ['usage', usageLabel()], ['drill', `復旧の訓練${drillDue() ? '（時期）' : ''}`], ['notice', 'お知らせ'], ['status', '稼働状況'], ['log', '操作の記録']].map(([id, label]) => `<button type="button" class="plain" data-action="tab" data-id="${id}"${tab === id ? ' aria-current="page"' : ''}>${label}</button>`).join('')}</nav><a class="button plain" href="./">Matoriaへ</a><button type="button" class="plain" data-action="signout">ログアウト</button></header><div class="page">${body}</div><p class="status" id="siteStatus" role="status"></p>`;
    if (focus) { root.scrollTo(0, 0); mount.querySelector('h1')?.focus({ preventScroll: true }); } else root.scrollTo(0, scroll);
  }

  // ---- 操作 ------------------------------------------------------------------
  function planOf(values, used = 0, departments = 0, guests = 0) {
    const label = values.label.normalize('NFKC').trim(), off = presets.offOf(values);
    const plan = { name: values.name.normalize('NFKC').trim(), seats: Number(values.seats), departments: Number(values.departments), ...(Number(values.guests) ? { guests: Number(values.guests) } : {}), ...(label ? { label } : {}), ...(Object.keys(off).length ? { off } : {}), ...(values.start ? { start: values.start } : {}), ...(values.until ? { until: values.until } : {}) };
    const whole = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
    problem = !plan.name ? '企業の名前を入力してください。' : !whole(plan.seats, 1, LIMITS.seats) ? `人数の上限は、1〜${LIMITS.seats}で入力してください。` : !whole(plan.departments, 0, LIMITS.departments) ? `部署数の上限は、0〜${LIMITS.departments}で入力してください。` : !whole(plan.guests || 0, 0, LIMITS.guests) ? `社外の人の上限は、0〜${LIMITS.guests}で入力してください。` : (plan.guests || 0) < guests ? `いま${guests}人の社外の人がいるため、上限を${plan.guests || 0}人にはできません。`
      : plan.seats < used ? `いま${used}人が使っているため、上限を${plan.seats}人にはできません。` : plan.departments < departments ? `いま${departments}つの部署があるため、上限を${plan.departments}にはできません。`
        : plan.start && plan.until && plan.start > plan.until ? '契約の終了日は、開始日より後にしてください。' : values.trial && !plan.until ? 'お試しにするときは、契約の終了日を入力してください。' : '';
    return problem ? null : plan;
  }
  const fail = form => { let box = form.querySelector('.error'); if (!box) { box = document.createElement('p'); box.className = 'error'; box.setAttribute('role', 'alert'); form.querySelector('.actions').before(box); } box.textContent = problem; };
  const planText = (plan, trial) => `${presets.text(plan)}${plan.until ? `・${plan.until}まで` : ''}${trial ? '（お試し）' : ''}`;
  // お試しなら、終了日の終わりの時刻を許可の設定が読める形でも残す。
  const trialChange = (id, values) => ({ [`companies/${id}/trialEnd`]: values.trial ? core.trialEndOf(values.until) : null });
  function sameName(form, values, id) {
    problem = values.name.normalize('NFKC').trim() === companyOf(id).plan.name.normalize('NFKC') ? '' : '企業の名前が違います。';
    if (problem) fail(form);
    return !problem;
  }
  const submits = {
    async create(form, values) {
      const plan = planOf(values), admin = sanitizeName(values.admin);
      if (plan && !admin) problem = '最初の管理者の名前を入力してください。';
      if (problem) return fail(form);
      const id = core.companyId(), token = core.inviteToken();
      const ok = await save({ [`companies/${id}/plan`]: plan, ...trialChange(id, values), [`companies/${id}/createdAt`]: serverTimestamp(), [accessPath(id, 'origin')]: { from: 'site', by: session.uid }, [`roomsV2/${id}/shared/meta`]: { roomName: plan.name, users: [admin] },
        ...adminInvite(id, token, plan.name, admin, 1), ...entry('company.create', id, `${plan.name}：${planText(plan)}`) }, `「${plan.name}」を作りました`);
      if (ok) { made = { id, token, name: plan.name, admin }; render(true); }
    },
    async register(form, values, id) {
      const room = unregistered.find(item => item.id === id), people = Object.keys(room.members), waiting = Object.entries(room.invites).filter(([, item]) => !item.usedBy).map(([token]) => token);
      const plan = planOf(values, people.length + waiting.length);
      if (!plan) return fail(form);
      const seats = [...people.map(uid => [`members/${uid}`, uid]), ...waiting.map(token => [`invites/${token}`, token])];
      await save({ [`companies/${id}/plan`]: plan, ...trialChange(id, values), [`companies/${id}/createdAt`]: serverTimestamp(), ...Object.fromEntries(seats.flatMap(([at, holder], index) => [[accessPath(id, `seats/s${index + 1}`), holder], [accessPath(id, `${at}/seat`), index + 1]])),
        ...entry('company.register', id, `${plan.name}：${planText(plan)}`) }, `「${plan.name}」を企業として登録しました`);
    },
    async plan(form, values, id) {
      const item = companyOf(id), plan = planOf(values, item.used, item.departments, item.guests);
      if (!plan) return fail(form);
      await save({ [`companies/${id}/plan`]: plan, ...trialChange(id, values), ...entry('company.plan', id, `${planText(item.plan, item.trialEnd)} → ${planText(plan, values.trial)}`) }, '保存しました');
    },
    async preset(form, values, id) {
      const { problem: wrong, plan } = presets.read(values, plans, id);
      problem = wrong;
      if (problem) return fail(form);
      const { name, ...rest } = plan, now = editing;
      editing = '';
      const ok = await save({ [`sitePlans/${id || push(ref(session.db, 'sitePlans')).key}`]: plan, ...entry('site.preset', 'site', presets.text({ label: name, ...rest })) }, `プラン「${name}」を保存しました`);
      if (!ok) { editing = now; render(); }
    },
    async contact(form, values, id) {
      const contact = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value.trim()]).filter(([, value]) => value));
      await save({ [`companies/${id}/contact`]: Object.keys(contact).length ? contact : null, ...entry('company.contact', id) }, '保存しました');
    },
    async invite(form, values, id) {
      const item = companyOf(id), name = sanitizeName(values.name), seat = core.nextSeat(item.seats, item.plan.seats);
      problem = !name ? '名前を入力してください。' : !seat ? '人数の上限に達しています。先に上限を増やしてください。' : '';
      if (problem) return fail(form);
      await save({ ...adminInvite(id, core.inviteToken(), item.plan.name, name, seat), ...entry('company.invite', id, name) }, '招待リンクを作りました');
    },
    async decline(form, values, id) {
      const text = values.text.trim();
      await save({ [`companies/${id}/request`]: null, [`companies/${id}/answer`]: { ok: false, at: serverTimestamp(), ...(text ? { text } : {}) }, ...entry('company.decline', id, text) }, '申し込みを見送りました');
    },
    async reply(form, values, id) {
      const text = values.text.trim(), item = inquiries.find(entry => entry.id === id);
      problem = text ? '' : '返信を入力してください。';
      if (problem) return fail(form);
      await save({ [`siteInquiries/${id}/reply`]: text, [`siteInquiries/${id}/closedAt`]: item.closedAt || serverTimestamp(), ...entry('site.reply', item.company, item.name) }, '返信しました');
    },
    async pause(form, values, id) {
      const item = companyOf(id), reason = values.reason.trim();
      if (!root.confirm(`「${item.plan.name}」の利用を停止しますか？\n${item.used}人が、すぐに使えなくなります。中身は残ります。`)) return;
      await save({ [`companies/${id}/paused`]: { at: serverTimestamp(), ...(reason ? { reason } : {}) }, ...entry('company.pause', id, reason) }, '利用を停止しました');
    },
    // もとのお試しの終わりは closing に控え、やめたときに戻す。
    async closing(form, values, id) {
      const item = companyOf(id);
      problem = values.lastDay >= core.dateOf(Date.now()) ? '' : '今日以降の日付を選んでください。';
      if (problem) return fail(form);
      if (!root.confirm(`「${item.plan.name}」の解約の手続きを始めますか？\n企業の管理者の画面に、最終日と控えの案内が出ます。`)) return;
      await save({ [`companies/${id}/closing`]: { at: serverTimestamp(), lastDay: values.lastDay, ...(item.trialEnd ? { trialEnd: item.trialEnd } : {}) }, [`companies/${id}/trialEnd`]: core.trialEndOf(values.lastDay), ...entry('company.closing', id, `最終日 ${values.lastDay}`) }, '解約の手続きを始めました');
    },
    async arm(form, values, id) {
      if (!sameName(form, values, id)) return;
      await save({ [`companies/${id}/closing/armedAt`]: serverTimestamp(), ...entry('company.arm', id, values.name) }, `削除を予約しました。${core.COOL_HOURS}時間後から削除できます`);
    },
    async remove(form, values, id) {
      if (!sameName(form, values, id) || !root.confirm(`「${values.name}」を完全に削除しますか？\n元には戻せません。`)) return;
      busy = true; form.querySelectorAll('button').forEach(button => { button.disabled = true; }); report('削除しています。画面を閉じずにお待ちください');
      const result = await server.ask('remove', { company: id, name: companyOf(id).plan.name }, REMOVE_TIME);
      busy = false;
      const done = result.status === 'ok';
      problem = done ? '' : result.status === 'forbidden' ? '自分が入っている企業は削除できません。' : result.status === 'conflict' ? 'まだ削除できません。停止からの日数と、予約からの時間を確かめてください。' : '削除が終わっていない可能性があります。通信を確認して、もう一度「完全に削除する」を押してください。続きから消します。';
      if (done) opened = '';
      await load(); render(done); report(done ? `「${values.name}」を削除しました（${result.accounts}人・添付${result.files}件）` : problem);
    },
    async billing(form, values) {
      month = values.month;
      const result = await server.ask('billing', { month }, CALL_TIME);
      if (result.status !== 'ok') return report('月末の人数を読めませんでした。もう一度お試しください');
      saveFile(`Matoria_月末の人数_${month}.csv`, usage.csv(month, result.rows)); report(`${month}の${result.rows.length}社分を保存しました`);
    },
    async incident(form, values, id) {
      const row = { id: id || null, title: values.title.trim(), body: values.body.trim(), state: values.state };
      problem = row.title && row.body ? '' : '件名と内容を入力してください。';
      if (problem) return fail(form);
      const result = await server.ask('incident', row, CALL_TIME);
      problem = result.status === 'ok' ? '' : '載せられませんでした。通信を確認して、もう一度お試しください。';
      if (problem) return fail(form);
      await Promise.all([load(), loadIncidents()]); render(); report(id ? '更新しました' : '稼働状況のページに載せました');
    },
    async release(form, values) {
      const email = values.email.trim();
      problem = /^[^\s@]+@[^\s@]+$/.test(email) ? '' : 'メールアドレスを入力してください。';
      if (problem) return fail(form);
      if (!root.confirm(`${email} の2段階認証を外しますか？\nパスワードだけでログインできるようになります。`)) return;
      const result = await server.ask('release', { email }, CALL_TIME);
      problem = result.status === 'ok' ? '' : result.status === 'missing' ? 'このメールアドレスの人は見つかりません。' : '外せませんでした。もう一度お試しください。';
      if (problem) return fail(form);
      await load(); render(); report('2段階認証を外しました');
    },
    async drill(form, values) {
      const minutes = Number(values.minutes), ok = values.ok === '1', memo = values.memo.trim();
      problem = !values.ok ? '結果を選んでください。' : !(Number.isInteger(minutes) && minutes >= 1 && minutes <= 999) ? 'かかった時間は、1〜999分で入力してください。' : '';
      if (problem) return fail(form);
      await save({ siteDrill: { at: serverTimestamp(), ok, minutes, ...(memo ? { memo } : {}) }, ...entry('site.drill', 'site', `${ok ? '戻せた' : '戻せなかった'}・${minutes}分${memo ? `・${memo}` : ''}`) }, '訓練の結果を記録しました');
    },
    async notice(form, values, id) {
      const text = values.text.trim(), until = Date.parse(`${values.until}T23:59:59`);
      problem = !text ? '内容を入力してください。' : !(until > Date.now()) ? '今日以降の日付を選んでください。' : '';
      if (problem) return fail(form);
      await save({ [id ? `companies/${id}/notice` : 'siteNotice']: { text, until, at: serverTimestamp() }, ...entry(id ? 'company.notice' : 'site.notice', id || 'site', text) }, 'お知らせを出しました');
    }
  };
  mount.addEventListener('submit', event => {
    event.preventDefault();
    const form = event.target;
    if (!busy) void submits[form.dataset.form](form, Object.fromEntries(new FormData(form)), form.dataset.id);
  });
  mount.addEventListener('change', event => {
    if (event.target.name === 'preset') presets.apply(event.target.form, plans, event.target.value);
  });
  mount.addEventListener('click', async event => {
    const button = event.target.closest('[data-action]');
    if (!button || busy) return;
    const { action, id } = button.dataset, item = companyOf(id);
    if (action === 'copy') {
      const input = button.parentElement.querySelector('input');
      try { await navigator.clipboard.writeText(input.value); report('リンクをコピーしました'); } catch { input.select(); report('リンクを選択しました。Ctrl＋Cでコピーしてください'); }
      return;
    }
    if (action === 'support-open') {
      const { place } = button.dataset, support = item.supports.find(entry => entry.place === place);
      const ok = await save({ ...(support.openedAt ? {} : { [`siteSupport/${place}/openedAt`]: serverTimestamp() }), ...entry('support.open', id, support.name) }, `「${support.name}」を開きます`);
      return void (ok && root.location.assign(`./?room=${encodeURIComponent(place)}`));
    }
    if (action === 'support-end') return void save({ [`siteSupport/${button.dataset.place}`]: null, ...entry('support.end', id, item.supports.find(entry => entry.place === button.dataset.place).name) }, '確認を終えました');
    if (action === 'signout') return void root.WorkBoardSession.signOut();
    if (action === 'resume') return void save({ [`companies/${id}/paused`]: null, ...(item.closing?.armedAt ? { [`companies/${id}/closing/armedAt`]: null } : {}), ...entry('company.resume', id) }, '利用を再開しました');
    if (action === 'unclose') {
      if (!root.confirm(`「${item.plan.name}」の解約の手続きをやめますか？\n最終日の後も書き込めるようになります。${item.paused ? '停止は続くので、必要なら「利用を再開する」も押してください。' : ''}`)) return;
      return void save({ [`companies/${id}/closing`]: null, [`companies/${id}/trialEnd`]: item.closing.trialEnd || null, ...entry('company.unclose', id) }, '解約の手続きをやめました');
    }
    if (action === 'disarm') return void save({ [`companies/${id}/closing/armedAt`]: null, ...entry('company.disarm', id) }, '削除の予約を取り消しました');
    if (action === 'preset-remove') {
      const plan = plans.find(entry => entry.id === id);
      if (!root.confirm(`プラン「${plan.name}」を消しますか？\nこのプランを選んだ企業の人数や機能は、そのまま変わりません。`)) return;
      editing = '';
      return void save({ [`sitePlans/${id}`]: null, ...entry('site.preset', 'site', `「${plan.name}」を消した`) }, `プラン「${plan.name}」を消しました`);
    }
    if (action === 'usage-reload') return void loadUsage();
    if (action === 'incidents-reload') return void loadIncidents();
    if (action === 'notice-clear') return void save({ [id ? `companies/${id}/notice` : 'siteNotice']: null, ...entry(id ? 'company.notice' : 'site.notice', id || 'site', '取り下げ') }, 'お知らせを取り下げました');
    if (action === 'uninvite') {
      if (!root.confirm(`${item.pending.name}さんへの招待を取り消しますか？\n送ったリンクは使えなくなります。`)) return;
      const seat = core.holders(item.seats).find(holder => holder.id === item.pending.token)?.at;
      return void save({ [accessPath(id, `invites/${item.pending.token}`)]: null, ...(seat ? { [accessPath(id, `seats/s${seat}`)]: null } : {}), [`companies/${id}/invite`]: null, ...companyLog(id, 'support.uninvite', item.pending.name), ...entry('company.uninvite', id, item.pending.name) }, '招待を取り消しました');
    }
    if (action === 'accept') {
      const plan = { ...item.plan, seats: item.request.seats, departments: item.request.departments }, text = button.form.elements.text.value.trim();
      if (plan.seats < item.used || plan.departments < item.departments) { problem = '申し込みの後に、使っている人数か部署が増えています。「上限と契約」で直接変えてください。'; return render(); }
      return void save({ [`companies/${id}/plan`]: plan, [`companies/${id}/request`]: null, [`companies/${id}/answer`]: { ok: true, at: serverTimestamp(), ...(text ? { text } : {}) }, ...entry('company.accept', id, `${planText(item.plan)} → ${planText(plan)}`) }, '上限を変えました');
    }
    if (action === 'inquiry-close') {
      const asked = inquiries.find(entry => entry.id === id);
      return void save({ [`siteInquiries/${id}/closedAt`]: asked.closedAt ? null : serverTimestamp(), ...entry(asked.closedAt ? 'site.reopen' : 'site.close', asked.company, asked.name) }, asked.closedAt ? '未対応に戻しました' : '対応済みにしました');
    }
    problem = '';
    if (action === 'inquiry-tab') { closedShown = id === 'done'; return render(); }
    if (action === 'reload') { state = 'loading'; render(); await load(); return render(); }
    if (action === 'tab') { tab = id; opened = ''; editing = ''; creating = false; made = null; if (id === 'usage' && measured?.status !== 'ok' && server.endpoint()) void loadUsage(); if (id === 'status') return void loadIncidents(); }
    if (action.startsWith('preset-')) {
      editing = action === 'preset-new' ? 'new' : action === 'preset-edit' ? id : ''; render();
      return void mount.querySelector(editing ? 'form[data-form="preset"] input' : 'h1')?.focus();
    }
    if (action === 'new') { creating = true; made = null; }
    if (action === 'open') opened = id;
    if (action === 'list') { opened = ''; creating = false; made = null; }
    render(true);
  });
  render();
  await load();
  render();
  // 止まっている作業に気付けるよう、利用量は開いたときに一度読む。
  if (state === 'ready' && server.endpoint()) void loadUsage();
})(window);
