// 管理者ボード。Matomia全体の管理者が、企業の作成、人数と部署数の上限、契約の期間、停止、お知らせを管理する。
// 企業の中のタスクや会話は、この画面からは読めない（security/account-rules.mjs が断る）。操作はすべて siteAudit へ同じ更新で残す。
(async function installSiteAdmin(root) {
  'use strict';
  const session = await root.WorkBoardSession.ready, core = root.WorkBoardCompanyCore, { sanitizeName, inviteLink, accessPath } = root.WorkBoardSession;
  const { ref, get, update, push, query, orderByChild, limitToLast, serverTimestamp } = session.sdk.database;
  const mount = document.getElementById('siteAdmin'), DAY = 86400000, INVITE_DAYS = 7, SHOWN = 200;
  const LIMITS = Object.freeze({ seats: 100, departments: 60 });
  const ACTIONS = Object.freeze({
    'company.create': '企業を作成', 'company.register': '企業として登録', 'company.plan': '上限と契約を変更', 'company.contact': '連絡先とメモを変更', 'company.pause': '利用を停止', 'company.resume': '利用を再開',
    'company.notice': '企業へのお知らせ', 'company.invite': '管理者を招待', 'company.uninvite': '管理者の招待を取り消し', 'site.notice': '全企業へのお知らせ'
  });
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  const clean = value => value && typeof value === 'object' ? value : {};
  const read = async path => (await get(ref(session.db, path))).val();
  const day = at => at ? core.dateOf(at).replaceAll('-', '/') : '';
  const clock = at => { const d = new Date(at); return `${day(at)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
  let companies = [], unregistered = [], notice = null, log = [], tab = 'companies', opened = '', creating = false, busy = false, problem = '', made = null, state = 'loading';

  // ---- 読み書き --------------------------------------------------------------
  async function load() {
    try {
      const [all, own, site, records] = await Promise.all([read('companies'), read(`userBoards/${session.uid}`), read('siteNotice'), get(query(ref(session.db, 'siteAudit'), orderByChild('at'), limitToLast(SHOWN)))]);
      companies = (await Promise.all(Object.entries(clean(all)).filter(([, item]) => item.plan).map(async ([id, item]) => {
        const [seats, slots, invite] = await Promise.all([read(accessPath(id, 'seats')), read(accessPath(id, 'departmentSlots')), item.invite ? read(accessPath(id, `invites/${item.invite.token}`)) : null]);
        return { id, ...item, seats: clean(seats), used: core.used(seats), departments: core.used(slots), pending: invite && !invite.usedBy ? { ...item.invite, expiresAt: invite.expiresAt } : null };
      }))).sort((a, b) => a.plan.name.localeCompare(b.plan.name, 'ja'));
      unregistered = (await Promise.all(Object.keys(clean(own)).filter(id => core.kindOf(id) === 'company' && !all?.[id]?.plan).map(async id => {
        try { return await read(accessPath(id, `members/${session.uid}/role`)) === 'admin' ? { id, name: String(await read(`roomsV2/${id}/shared/meta/roomName`) || id), members: clean(await read(accessPath(id, 'members'))), invites: clean(await read(accessPath(id, 'invites'))) } : null; }
        catch { return null; }
      }))).filter(Boolean);
      notice = site; log = Object.entries(clean(records.val())).map(([id, item]) => ({ id, ...item })).sort((a, b) => b.at - a.at);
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

  const adminInvite = (id, token, company, name, seat) => ({
    [accessPath(id, `invites/${token}`)]: { board: company, role: 'admin', name, by: core.OPERATOR, seat, createdAt: serverTimestamp(), expiresAt: Date.now() + INVITE_DAYS * DAY - 3600000 },
    [accessPath(id, `seats/s${seat}`)]: token, [`companies/${id}/invite`]: { token, name }
  });
  const boardLink = (id, token) => inviteLink(id, token).replace(/admin\.html(?=\?)/, '');

  // ---- 画面 ------------------------------------------------------------------
  function status(item) {
    if (item.paused) return ['stop', '停止中'];
    const term = core.term(item.plan.until);
    if (term.state === 'over') return ['warn', '契約の期限切れ'];
    if (term.state === 'near') return ['warn', `契約はあと${term.days}日`];
    return item.used === 1 && item.pending ? ['', '管理者を招待中'] : ['ok', '利用中'];
  }
  const tag = item => { const [kind, text] = status(item); return `<span class="tag ${kind}">${text}</span>`; };
  const planFields = plan => `<label>企業の名前<input name="name" maxlength="40" required value="${esc(plan.name || '')}"></label>
<div class="pair"><label>人数の上限<input name="seats" type="number" min="1" max="${LIMITS.seats}" step="1" required value="${esc(plan.seats ?? 10)}"><small>招待中の人も数えます。</small></label><label>部署数の上限<input name="departments" type="number" min="0" max="${LIMITS.departments}" step="1" required value="${esc(plan.departments ?? 5)}"><small>しまった部署は数えません。</small></label></div>
<div class="pair"><label>契約の開始日（任意）<input name="start" type="date" value="${esc(plan.start || '')}"></label><label>契約の終了日（任意）<input name="until" type="date" value="${esc(plan.until || '')}"></label></div>`;
  const errorBox = () => `<p class="error" role="alert">${esc(problem)}</p>`;
  const linkBox = (id, token) => `<div class="link"><input readonly aria-label="招待リンク" value="${esc(boardLink(id, token))}"><button type="button" data-action="copy">コピー</button></div>`;

  function listMarkup() {
    const people = companies.reduce((sum, item) => sum + item.used, 0);
    return `<div class="head"><div><h1 tabindex="-1">企業</h1><p class="note">${companies.length}社・${people}人が使っています。企業の中のタスクや会話は、ここからは見えません。</p></div><button type="button" class="primary" data-action="new">企業を作る</button></div>
${unregistered.map(item => `<section class="panel"><h2>「${esc(item.name)}」は、まだ企業として登録していません</h2><p class="note">いまのルームをそのまま企業にします。アドレスも中身も変わりません。登録すると、人数の上限と部署が使えるようになります。</p><form data-form="register" data-id="${esc(item.id)}">${planFields({ name: item.name.slice(0, 40), seats: Math.max(10, Object.keys(item.members).length) })}${errorBox()}<div class="actions"><button class="primary">企業として登録する</button></div></form></section>`).join('')}
<section class="panel">${companies.length ? `<table class="list"><thead><tr><th scope="col">企業</th><th scope="col">状態</th><th scope="col">人数</th><th scope="col">部署</th><th scope="col">契約の終了日</th><th scope="col">最後の利用</th></tr></thead><tbody>${companies.map(item => `<tr><td><button type="button" class="plain company" data-action="open" data-id="${esc(item.id)}">${esc(item.plan.name)}</button></td><td class="wide">${tag(item)}</td><td class="number" data-label="人数">${item.used}／${item.plan.seats}</td><td class="number" data-label="部署">${item.departments}／${item.plan.departments}</td><td class="number" data-label="終了日">${item.plan.until ? day(Date.parse(`${item.plan.until}T00:00:00`)) : 'なし'}</td><td class="number" data-label="最後の利用">${day(item.lastUsed) || 'まだありません'}</td></tr>`).join('')}</tbody></table>` : '<p class="note">企業はまだありません。</p>'}</section>`;
  }
  function newMarkup() {
    if (made) return `<div class="head"><div><h1 tabindex="-1">「${esc(made.name)}」を作りました</h1></div></div><section class="panel"><p>次のリンクを、最初の管理者になる${esc(made.admin)}さんへ送ってください。${INVITE_DAYS}日以内に開いて登録すると、この企業の管理者として使い始められます。</p>${linkBox(made.id, made.token)}<p class="note">リンクを知った人は誰でも管理者になれるため、本人だけに届く方法で送ってください。</p><div class="actions"><button type="button" data-action="list">企業の一覧へ</button></div></section>`;
    return `<div class="head"><div><h1 tabindex="-1">企業を作る</h1><p class="note">1つの企業に、Matomiaのルームを1つ作ります。</p></div></div><section class="panel"><form data-form="create">${planFields({})}<label>最初の管理者の名前<input name="admin" maxlength="12" autocomplete="off" required><small>12文字まで。画面に担当者名として出ます。社員の招待は、この人が行います。</small></label>${errorBox()}<div class="actions"><button class="primary">作成して招待リンクを作る</button><button type="button" data-action="list">やめる</button></div></form></section>`;
  }
  const noticeForm = (current, id) => `<form data-form="notice" data-id="${esc(id)}"><label>内容<textarea name="text" maxlength="200" required>${esc(core.noticeOpen(current) ? current.text : '')}</textarea></label><label>いつまで出すか<input name="until" type="date" required min="${core.dateOf(Date.now())}" value="${core.noticeOpen(current) ? core.dateOf(current.until) : core.dateOf(Date.now() + 7 * DAY)}"></label><div class="actions"><button class="primary">${core.noticeOpen(current) ? 'お知らせを更新' : 'お知らせを出す'}</button>${core.noticeOpen(current) ? `<button type="button" data-action="notice-clear" data-id="${esc(id)}">取り下げる</button>` : ''}</div></form>`;
  function companyMarkup(item) {
    const contact = clean(item.contact);
    return `<div><button type="button" class="plain" data-action="list" style="padding-left:0">← 企業の一覧</button></div><div class="head"><div><h1 tabindex="-1">${esc(item.plan.name)}</h1></div>${tag(item)}</div>${errorBox()}
<div class="columns"><div><section class="panel"><h2>上限と契約</h2><form data-form="plan" data-id="${esc(item.id)}">${planFields(item.plan)}<p class="note">終了日の${core.WARN_DAYS}日前から、ここと企業の管理者の画面に目印を出します。過ぎても自動では止まりません。</p><div class="actions"><button class="primary">保存</button></div></form></section>
<section class="panel"><h2>連絡先とメモ</h2><p class="note">企業の人には見えません。</p><form data-form="contact" data-id="${esc(item.id)}"><label>担当者<input name="person" maxlength="40" value="${esc(contact.person || '')}"></label><label>連絡先<input name="address" maxlength="120" value="${esc(contact.address || '')}"></label><label>メモ<textarea name="memo" maxlength="1000">${esc(contact.memo || '')}</textarea></label><div class="actions"><button class="primary">保存</button></div></form></section></div>
<div><section class="panel"><h2>利用状況</h2><dl class="facts"><dt>人数</dt><dd>${item.used}人（上限${item.plan.seats}人）</dd><dt>部署</dt><dd>${item.departments}（上限${item.plan.departments}）</dd><dt>最後の利用</dt><dd>${day(item.lastUsed) || 'まだありません'}</dd><dt>作成日</dt><dd>${day(item.createdAt)}</dd></dl></section>
<section class="panel"><h2>企業の管理者の招待</h2>${item.pending ? `<p>${esc(item.pending.name)}さんを招待中です（${item.pending.expiresAt > Date.now() ? `${day(item.pending.expiresAt)}まで` : '期限切れ'}）。</p>${item.pending.expiresAt > Date.now() ? linkBox(item.id, item.pending.token) : ''}<div class="actions"><button type="button" data-action="uninvite" data-id="${esc(item.id)}">招待を取り消す</button></div>`
      : `<p class="note">管理者がいなくなった企業へ、新しい管理者を招くときに使います。人数の上限のうち1人分を使います。</p><form data-form="invite" data-id="${esc(item.id)}"><label>管理者にする人の名前<input name="name" maxlength="12" autocomplete="off" required></label><div class="actions"><button>招待リンクを作る</button></div></form>`}</section>
<section class="panel"><h2>この企業へのお知らせ</h2><p class="note">この企業の全員の「今日」に出ます。</p>${noticeForm(item.notice, item.id)}</section>
<section class="panel"><h2>利用の停止</h2>${item.paused ? `<p>${day(item.paused.at)}から停止しています。${item.paused.reason ? `理由：${esc(item.paused.reason)}` : ''}</p><div class="actions"><button type="button" class="primary" data-action="resume" data-id="${esc(item.id)}">利用を再開する</button></div>` : `<p class="note">止めている間は、この企業の誰も開けません。タスクや文書は残り、再開すると続きから使えます。</p><form data-form="pause" data-id="${esc(item.id)}"><label>理由（企業の人に表示）<input name="reason" maxlength="200" autocomplete="off"></label><div class="actions"><button class="danger">利用を停止する</button></div></form>`}</section></div></div>`;
  }
  const noticeMarkup = () => `<div class="head"><div><h1 tabindex="-1">全企業へのお知らせ</h1><p class="note">すべての企業の全員の「今日」に出ます。期間が過ぎると自動で消えます。</p></div></div><section class="panel">${errorBox()}${noticeForm(notice, '')}</section>`;
  const nameOf = id => companies.find(item => item.id === id)?.plan.name || id;
  const logMarkup = () => `<div class="head"><div><h1 tabindex="-1">操作の記録</h1><p class="note">この管理者ボードでの操作です。新しい${SHOWN}件を表示します。後から直すことはできません。</p></div></div><section class="panel">${log.length ? `<table class="list"><thead><tr><th scope="col">日時</th><th scope="col">操作</th><th scope="col">対象</th><th scope="col">内容</th></tr></thead><tbody>${log.map(item => `<tr><td class="number">${clock(item.at)}</td><td>${esc(ACTIONS[item.action] || item.action)}</td><td>${esc(item.target === 'site' ? '全企業' : nameOf(item.target))}</td><td class="wide">${esc(item.detail || '')}</td></tr>`).join('')}</tbody></table>` : '<p class="note">まだ記録はありません。</p>'}</section>`;

  function render(focus = false) {
    const item = companies.find(company => company.id === opened), scroll = root.scrollY;
    const body = state === 'loading' ? '<p class="note" role="status">読み込んでいます…</p>' : state === 'error' ? '<section class="panel"><p>読み込めませんでした。通信を確認して、もう一度お試しください。</p><div class="actions"><button type="button" data-action="reload">もう一度読み込む</button></div></section>'
      : tab === 'notice' ? noticeMarkup() : tab === 'log' ? logMarkup() : creating ? newMarkup() : item ? companyMarkup(item) : listMarkup();
    mount.innerHTML = `<header class="top"><strong><img src="assets/matomia-icon.svg" alt="" width="26" height="26">管理者ボード</strong><nav aria-label="管理者ボードの画面">${[['companies', '企業'], ['notice', 'お知らせ'], ['log', '操作の記録']].map(([id, label]) => `<button type="button" class="plain" data-action="tab" data-id="${id}"${tab === id ? ' aria-current="page"' : ''}>${label}</button>`).join('')}</nav><a class="button plain" href="./">Matomiaへ</a><button type="button" class="plain" data-action="signout">ログアウト</button></header><div class="page">${body}</div><p class="status" id="siteStatus" role="status"></p>`;
    if (focus) { root.scrollTo(0, 0); mount.querySelector('h1')?.focus({ preventScroll: true }); } else root.scrollTo(0, scroll);
  }

  // ---- 操作 ------------------------------------------------------------------
  function planOf(values, used = 0, departments = 0) {
    const plan = { name: values.name.normalize('NFKC').trim(), seats: Number(values.seats), departments: Number(values.departments), ...(values.start ? { start: values.start } : {}), ...(values.until ? { until: values.until } : {}) };
    const whole = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
    problem = !plan.name ? '企業の名前を入力してください。' : !whole(plan.seats, 1, LIMITS.seats) ? `人数の上限は、1〜${LIMITS.seats}で入力してください。` : !whole(plan.departments, 0, LIMITS.departments) ? `部署数の上限は、0〜${LIMITS.departments}で入力してください。`
      : plan.seats < used ? `いま${used}人が使っているため、上限を${plan.seats}人にはできません。` : plan.departments < departments ? `いま${departments}つの部署があるため、上限を${plan.departments}にはできません。`
        : plan.start && plan.until && plan.start > plan.until ? '契約の終了日は、開始日より後にしてください。' : '';
    return problem ? null : plan;
  }
  const fail = form => { let box = form.querySelector('.error'); if (!box) { box = document.createElement('p'); box.className = 'error'; box.setAttribute('role', 'alert'); form.querySelector('.actions').before(box); } box.textContent = problem; };
  const planText = plan => `${plan.seats}人・${plan.departments}部署${plan.until ? `・${plan.until}まで` : ''}`;
  const submits = {
    async create(form, values) {
      const plan = planOf(values), admin = sanitizeName(values.admin);
      if (plan && !admin) problem = '最初の管理者の名前を入力してください。';
      if (problem) return fail(form);
      const id = core.companyId(), token = core.inviteToken();
      const ok = await save({ [`companies/${id}/plan`]: plan, [`companies/${id}/createdAt`]: serverTimestamp(), [accessPath(id, 'origin')]: { from: 'site', by: session.uid }, [`roomsV2/${id}/shared/meta`]: { roomName: plan.name, users: [admin] },
        ...adminInvite(id, token, plan.name, admin, 1), ...entry('company.create', id, `${plan.name}：${planText(plan)}`) }, `「${plan.name}」を作りました`);
      if (ok) { made = { id, token, name: plan.name, admin }; render(true); }
    },
    async register(form, values, id) {
      const room = unregistered.find(item => item.id === id), people = Object.keys(room.members), waiting = Object.entries(room.invites).filter(([, item]) => !item.usedBy).map(([token]) => token);
      const plan = planOf(values, people.length + waiting.length);
      if (!plan) return fail(form);
      const seats = [...people.map(uid => [`members/${uid}`, uid]), ...waiting.map(token => [`invites/${token}`, token])];
      await save({ [`companies/${id}/plan`]: plan, [`companies/${id}/createdAt`]: serverTimestamp(), ...Object.fromEntries(seats.flatMap(([at, holder], index) => [[accessPath(id, `seats/s${index + 1}`), holder], [accessPath(id, `${at}/seat`), index + 1]])),
        ...entry('company.register', id, `${plan.name}：${planText(plan)}`) }, `「${plan.name}」を企業として登録しました`);
    },
    async plan(form, values, id) {
      const item = companies.find(company => company.id === id), plan = planOf(values, item.used, item.departments);
      if (!plan) return fail(form);
      await save({ [`companies/${id}/plan`]: plan, ...entry('company.plan', id, `${planText(item.plan)} → ${planText(plan)}`) }, '保存しました');
    },
    async contact(form, values, id) {
      const contact = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value.trim()]).filter(([, value]) => value));
      await save({ [`companies/${id}/contact`]: Object.keys(contact).length ? contact : null, ...entry('company.contact', id) }, '保存しました');
    },
    async invite(form, values, id) {
      const item = companies.find(company => company.id === id), name = sanitizeName(values.name), seat = core.nextSeat(item.seats, item.plan.seats);
      problem = !name ? '名前を入力してください。' : !seat ? '人数の上限に達しています。先に上限を増やしてください。' : '';
      if (problem) return fail(form);
      await save({ ...adminInvite(id, core.inviteToken(), item.plan.name, name, seat), ...entry('company.invite', id, name) }, '招待リンクを作りました');
    },
    async pause(form, values, id) {
      const item = companies.find(company => company.id === id), reason = values.reason.trim();
      if (!root.confirm(`「${item.plan.name}」の利用を停止しますか？\n${item.used}人が、すぐに使えなくなります。中身は残ります。`)) return;
      await save({ [`companies/${id}/paused`]: { at: serverTimestamp(), ...(reason ? { reason } : {}) }, ...entry('company.pause', id, reason) }, '利用を停止しました');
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
  mount.addEventListener('click', async event => {
    const button = event.target.closest('[data-action]');
    if (!button || busy) return;
    const { action, id } = button.dataset, item = companies.find(company => company.id === id);
    if (action === 'copy') {
      const input = button.parentElement.querySelector('input');
      try { await navigator.clipboard.writeText(input.value); report('リンクをコピーしました'); } catch { input.select(); report('リンクを選択しました。Ctrl＋Cでコピーしてください'); }
      return;
    }
    if (action === 'signout') return void root.WorkBoardSession.signOut();
    if (action === 'resume') return void save({ [`companies/${id}/paused`]: null, ...entry('company.resume', id) }, '利用を再開しました');
    if (action === 'notice-clear') return void save({ [id ? `companies/${id}/notice` : 'siteNotice']: null, ...entry(id ? 'company.notice' : 'site.notice', id || 'site', '取り下げ') }, 'お知らせを取り下げました');
    if (action === 'uninvite') {
      if (!root.confirm(`${item.pending.name}さんへの招待を取り消しますか？\n送ったリンクは使えなくなります。`)) return;
      const seat = core.holders(item.seats).find(holder => holder.id === item.pending.token)?.at;
      return void save({ [accessPath(id, `invites/${item.pending.token}`)]: null, ...(seat ? { [accessPath(id, `seats/s${seat}`)]: null } : {}), [`companies/${id}/invite`]: null, ...entry('company.uninvite', id, item.pending.name) }, '招待を取り消しました');
    }
    problem = '';
    if (action === 'reload') { state = 'loading'; render(); await load(); return render(); }
    if (action === 'tab') { tab = id; opened = ''; creating = false; made = null; }
    if (action === 'new') { creating = true; made = null; }
    if (action === 'open') opened = id;
    if (action === 'list') { opened = ''; creating = false; made = null; }
    render(true);
  });
  render();
  await load();
  render();
})(window);
