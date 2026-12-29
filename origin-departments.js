// 全社と部署の画面。左メニューの場所の一覧、「部署と権限」、企業からのお知らせの帯を受け持つ。
// 保存は company-store.js、席と権限の計算は company-core.js。見られる人を守るのは許可の設定（security/account-rules.mjs）。
(function installOriginDepartments(root) {
  'use strict';
  const store = root.WorkBoardCompany, core = root.WorkBoardCompanyCore;
  if (!store || root.WorkBoardOriginDepartments) return;

  const svg = body => `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
  const BUILDING = svg('<path d="M5 21V4h9v17M14 9h5v12M3 21h18M8 8h3M8 12h3M8 16h3"/>');
  const LOCK = svg('<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>');
  const PEOPLE = svg('<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.6 2.6-6 6-6s6 2.4 6 6M16 5.2a3 3 0 0 1 0 5.6M18 14.6c1.9.8 3 2.7 3 5.4"/>');
  const ERRORS = Object.freeze({
    conflict: 'ほかの端末の更新と重なったか、権限がないため、変えられませんでした。画面を読み込み直して、もう一度お試しください。', network: '保存できませんでした。通信を確認して、もう一度お試しください。',
    'permission-denied': 'この操作は、企業の管理者だけが行えます。', unregistered: '部署を使うには、Matomiaの運営者による企業の登録が必要です。'
  });
  const FULL = '使わない部署をしまうか、「アカウント」の「上限を増やす申し込み」から申し込んでください。';
  const errorText = result => result.error === 'department-limit' ? `部署数の上限（${result.limit}）に達しています。${FULL}` : ERRORS[result.error] || ERRORS.network;

  const css = `
.side-projects:has(.side-places){overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin}
.side-projects:has(.side-places)>*{flex:none}
.side-places{padding-bottom:8px;margin-bottom:8px;border-bottom:1px solid var(--line)}
.side-link .side-place{flex:none;display:grid;place-items:center;width:17px;color:var(--muted)}
.side-link[aria-current] .side-place{color:inherit}
.dept-stack{display:grid;gap:18px}
.dept-stack h2,.dept-stack p{margin:0}
.dept-add{display:flex;flex-wrap:wrap;gap:8px;align-items:end;margin-top:14px}
.dept-add label{flex:0 1 320px;display:grid;gap:6px;min-width:0;font-size:13px;font-weight:650;color:var(--ink-soft)}
.dept-add input,.dept-table select,.dept-rename input{min-height:44px;min-width:0;padding:8px 11px;border:1px solid var(--line);border-radius:9px;background:var(--paper);color:var(--ink);font:inherit;font-size:14px}
.dept-scroll{overflow:auto;max-height:min(70dvh,680px);margin-top:14px;border-top:1px solid var(--line)}
.dept-table{border-collapse:separate;border-spacing:0;font-size:14px}
.dept-table th,.dept-table td{padding:7px 12px;border-bottom:1px solid var(--line);text-align:left;white-space:nowrap;background:var(--paper)}
.dept-table thead th{position:sticky;top:0;z-index:2;font-size:13px;color:var(--ink-soft)}
.dept-table th:first-child{position:sticky;left:0;z-index:1;max-width:180px;overflow:hidden;text-overflow:ellipsis;font-weight:650}
.dept-table thead th:first-child{z-index:3}
.dept-table small{display:block;color:var(--muted);font-size:12px;font-weight:400}
.dept-table select{min-width:128px}
.dept-table select.is-none{color:var(--muted)}
.dept-list{list-style:none;margin:12px 0 0;padding:0}
.dept-list li{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;padding:9px 0;border-top:1px solid var(--line)}
.dept-list li>div:first-child{flex:1 1 200px;min-width:0;overflow-wrap:anywhere}
.dept-list strong{display:block;font-size:15px}
.dept-list small{color:var(--muted);font-size:13px}
.dept-rename{display:flex;flex-wrap:wrap;gap:8px;flex:1 1 260px}
.dept-rename input{flex:1 1 180px}
.dept-mine .section-head{margin-bottom:0}
.dept-task{display:block;padding:11px 0;border-bottom:1px solid var(--line-soft);color:inherit;text-decoration:none}
.dept-task:last-of-type{border-bottom:0}
.dept-task strong{display:block;font-size:14px;line-height:1.5;overflow-wrap:anywhere}
.dept-task:hover strong{color:var(--accent-dark)}
.dept-task>span{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;margin-top:4px;color:var(--muted);font-size:12px}
.dept-task .is-late{color:var(--red);font-weight:700}
.company-notice{display:flex;align-items:flex-start;gap:10px;margin:0 0 14px;padding:10px 14px;border:1px solid var(--line);border-left:4px solid var(--accent);border-radius:10px;background:var(--paper);font-size:14px;line-height:1.7}
.company-notice p{flex:1;margin:0;white-space:pre-wrap;overflow-wrap:anywhere}
.company-notice.is-closed{flex-wrap:wrap}.company-notice.is-closed p{flex:1 1 260px}
.company-notice button:not(.secondary-button){flex:none;display:grid;place-items:center;width:44px;height:44px;margin:-6px -8px -6px 0;border:0;border-radius:8px;background:transparent;color:var(--muted)}
@media(min-width:771px) and (max-width:1199px){.side-places{display:none}}
@media(max-width:600px){.dept-table th:first-child{max-width:112px}.dept-table th,.dept-table td{padding:7px 8px}}`;

  function create({ mount, esc, icon, notify, openView, refresh, sideChanged, isActive }) {
    const roles = root.WorkBoardSession.ROLES, HIDDEN = 'work-board-company-notice:';
    let table = null, loading = false, failed = false, busy = false, renaming = '', adding = '', error = '';
    const shown = () => store.state() === 'ready' && (store.departments().length > 0 || store.canManage());
    const here = () => store.roomId();
    const go = id => root.location.assign(store.link(id));
    // 問い合わせへの返信が届いているか。読むのは、画面を開いたときの1回だけ。
    let replies = 0;
    void store.ready.then(() => root.WorkBoardInquiry.unread()).then(count => { replies = count; if (count && isActive()) refresh(); }, cause => console.warn('問い合わせの返信を確かめられませんでした', cause));
    store.subscribe(() => { sideChanged(); if (isActive()) refresh(); });

    // ---- 左メニュー ----------------------------------------------------------
    const due = item => item.due && item.id !== here() ? `<small class="is-due" aria-label="自分の今日までのタスク${item.due}件">${item.due}</small>` : '';
    function placeRow(item, mark) {
      const current = item.id === here();
      return `<button type="button" class="side-link" data-action="dept-open" data-id="${esc(item.id)}"${current ? ' aria-current="true"' : ''} title="${esc(item.name)}"><i class="side-place">${mark}</i><span>${esc(item.name)}</span>${due(item)}</button>`;
    }
    const company = () => ({ id: store.companyId(), name: '全社', due: store.company().due, tasks: store.company().tasks });
    function sideMarkup(activeView) {
      if (!shown()) return '';
      const label = store.canManage() ? '部署と権限' : '部署';
      return `<div class="side-places"><div class="side-heading"><span>部署</span></div><div class="side-list" role="group" aria-label="全社と部署">${placeRow(company(), BUILDING)}${store.departments().map(item => placeRow(item, LOCK)).join('')}</div>${store.canManage() ? `<button type="button" class="side-link" data-action="dept-manage"${activeView === 'departments' ? ' aria-current="page"' : ''}>${PEOPLE}<span>${label}</span></button>` : ''}</div>
<button type="button" class="side-link side-rail" data-action="dept-manage"${activeView === 'departments' ? ' aria-current="page"' : ''}>${PEOPLE}<span>部署</span></button>`;
    }

    // ---- 今日の画面に出す、ほかの場所の自分の担当 --------------------------------
    // 開いている場所の分は、すぐ上の「先に進めたいこと」に出ている。部署を切り替えずに、残りをまとめて見られるようにする。
    const MINE_SHOWN = 5;
    let mineOpen = false;
    function todayMarkup({ due: dueText, base }) {
      if (!shown()) return '';
      const rows = [company(), ...store.departments()].filter(item => item.id !== here()).flatMap(place => (place.tasks || []).map(task => ({ ...task, place })))
        .sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'));
      if (!rows.length) return '';
      const list = mineOpen ? rows : rows.slice(0, MINE_SHOWN);
      return `<section class="surface dept-mine"><div class="surface-section"><div class="section-head"><h2>ほかの部署の自分の担当 <span class="count">${rows.length}</span></h2></div>${list.map(task => {
        const late = task.due && task.due < base, name = task.title || '件名なし';
        return `<a class="dept-task" href="${esc(`${store.link(task.place.id)}&open=${encodeURIComponent(`task.${task.id}`)}`)}" title="${esc(name)}"><strong>${esc(name)}</strong><span>${late ? '<span class="origin-today-reason" data-tone="late">期限超過</span>' : ''}<span>${esc(task.place.name)}</span><span>${esc(task.status)}</span><span${late ? ' class="is-late"' : ''}>${esc(dueText({ due: task.due, dueTime: task.time }))}</span></span></a>`;
      }).join('')}${rows.length > MINE_SHOWN ? `<button type="button" class="origin-today-more" data-action="dept-mine">${mineOpen ? '一部だけ表示' : `残り${rows.length - MINE_SHOWN}件を表示`}</button>` : ''}</div></section>`;
    }

    // ---- 権限の見直し --------------------------------------------------------
    const dayText = at => { const d = new Date(at); return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`; };
    function reviewMarkup() {
      if (!store.isCompanyAdmin() || !store.company().registered) return '';
      const { reviewed, review } = store.company(), admins = table.people.filter(item => item.role === 'admin').length;
      return `<section class="project-panel"><div class="project-panel-head" style="margin:0"><h2>権限の見直し</h2><span class="project-note">${reviewed ? `前回：${dayText(reviewed.at)} ${esc(reviewed.by)}` : 'まだ確かめていません'}</span></div>
<p class="project-note" style="margin-top:6px">3か月ごとに、辞めた人や異動した人が残っていないか、管理者が多すぎないかを確かめます。いまは${table.people.length}人が使っていて、企業の管理者は${admins}人です。人の一覧は「アカウント」で確かめられます。${review.due ? '<strong>見直しの時期です。</strong>' : review.next ? `次の目安は${dayText(review.next)}です。` : ''}</p>
<button type="button" class="secondary-button" data-action="dept-review" style="margin-top:10px"${busy ? ' disabled' : ''}>確かめたことを記録する</button></section>`;
    }

    // ---- 部署と権限 ----------------------------------------------------------
    async function load() {
      if (loading) return;
      loading = true; failed = false;
      try { table = await store.board(); } catch (cause) { console.warn('部署と権限を読めませんでした', cause); failed = true; }
      loading = false;
      if (isActive()) refresh();
    }
    const usable = item => item.role === 'admin' ? '管理者（固定）' : '';
    function cell(person, department) {
      const role = department.members[person.uid]?.role || '';
      if (person.role === 'admin') return `<td>${usable(person)}</td>`;
      const own = person.uid === root.WorkBoardSession.current().uid;
      return `<td>${own ? esc(roles[role] || 'なし') : `<select id="dept-${esc(person.uid)}-${esc(department.id)}" data-dept-role="${esc(department.id)}" data-uid="${esc(person.uid)}" class="${role ? '' : 'is-none'}" aria-label="${esc(`${person.name}の${department.name}での権限`)}"${busy ? ' disabled' : ''}><option value="">なし</option>${Object.entries(roles).map(([id, label]) => `<option value="${id}"${id === role ? ' selected' : ''}>${label}</option>`).join('')}</select>`}</td>`;
    }
    function matrixMarkup(active) {
      if (!active.length) return '';
      return `<section class="project-panel"><h2>部署ごとの権限</h2><p class="project-note" style="margin-top:6px">「なし」の人には、部署の名前も中身も見えません。企業の管理者は、すべての部署の管理者です。</p>
<div class="dept-scroll" tabindex="0" role="region" aria-label="部署ごとの権限の表" data-origin-scroll-key="dept-table"><table class="dept-table"><thead><tr><th scope="col">名前</th>${active.map(item => `<th scope="col">${esc(item.name)}</th>`).join('')}</tr></thead>
<tbody>${table.people.map(person => `<tr><th scope="row" title="${esc(person.name)}">${esc(person.name)}${store.isCompanyAdmin() ? `<small>全社：${esc(roles[person.role] || '')}</small>` : ''}</th>${active.map(item => cell(person, item)).join('')}</tr>`).join('')}</tbody></table></div></section>`;
    }
    function row(item) {
      const count = Object.keys(item.members).length;
      if (renaming === item.id) return `<li><form class="dept-rename" data-dept-form="rename" data-id="${esc(item.id)}"><input id="deptRename" name="name" maxlength="30" required aria-label="部署の新しい名前" value="${esc(item.name)}"><button class="primary-button"${busy ? ' disabled' : ''}>保存</button><button type="button" class="secondary-button" data-action="dept-rename" data-id="">やめる</button></form></li>`;
      const manage = store.isCompanyAdmin() ? `${item.archived ? '' : `<button type="button" class="text-button" data-action="dept-rename" data-id="${esc(item.id)}">名前を変える</button>`}<button type="button" class="text-button" data-action="dept-archive" data-id="${esc(item.id)}"${busy ? ' disabled' : ''}>${item.archived ? '戻す' : 'しまう'}</button>` : '';
      return `<li><div><strong>${esc(item.name)}</strong><small>${count}人</small></div>${item.archived ? '' : `<button type="button" class="secondary-button" data-action="dept-open" data-id="${esc(item.id)}"${item.id === here() ? ' disabled' : ''}>${item.id === here() ? '表示中' : '開く'}</button>`}${manage}</li>`;
    }
    function manageMarkup() {
      if (!table) {
        if (!failed) void load();
        return `<section class="project-panel"><p class="project-note" role="status">${failed ? '部署と権限を読めませんでした。' : '読み込んでいます…'}</p>${failed ? '<button type="button" class="secondary-button" data-action="dept-reload" style="margin-top:10px">もう一度読み込む</button>' : ''}</section>`;
      }
      const active = table.departments.filter(item => !item.archived), away = table.departments.filter(item => item.archived), plan = store.company().plan;
      const add = store.isCompanyAdmin() ? `<form class="dept-add" data-dept-form="new"><label>新しい部署の名前<input id="deptName" name="name" maxlength="30" autocomplete="off" value="${esc(adding)}"></label><button class="primary-button"${busy ? ' disabled' : ''}>${icon('plus', 16)} 部署を作る</button></form>${error ? `<p class="project-error" role="alert" style="margin-top:8px">${esc(error)}</p>` : ''}` : '';
      return `<section class="project-panel"><div class="project-panel-head" style="margin:0"><h2>部署</h2>${plan ? `<span class="project-note">使える部署：${plan.departments}つのうち${active.length}つ</span>` : ''}</div>
<p class="project-note" style="margin-top:6px">部署に入っている人だけが、その部署のタスク・予定・メモ・プロジェクトを見られます。付箋とToDoは、どの部署を開いても同じものが出ます。</p>${add}
${active.length ? `<ul class="dept-list">${active.map(row).join('')}</ul>` : '<p class="project-note" style="margin-top:12px">部署はまだありません。</p>'}</section>${matrixMarkup(active)}${reviewMarkup()}
${away.length ? `<section class="project-panel"><h2>しまった部署</h2><p class="project-note" style="margin-top:6px">中身と権限は残っています。企業の管理者以外の一覧には出ません。</p><ul class="dept-list">${away.map(row).join('')}</ul></section>` : ''}`;
    }
    function listMarkup() {
      return `<section class="project-panel"><h2>使える場所</h2><ul class="dept-list">${[company(), ...store.departments()].map(item => `<li><div><strong>${esc(item.name)}</strong><small>${item.id === store.companyId() ? '企業の全員が見られます' : `あなたの権限：${esc(roles[item.role] || '')}`}</small></div><button type="button" class="secondary-button" data-action="dept-open" data-id="${esc(item.id)}"${item.id === here() ? ' disabled' : ''}>${item.id === here() ? '表示中' : '開く'}</button></li>`).join('')}</ul></section>`;
    }
    function render() {
      const manage = store.canManage(), states = { loading: '読み込んでいます…', error: '部署を読めませんでした。通信を確認して、画面を読み込み直してください。' };
      const body = store.state() !== 'ready' ? `<section class="project-panel"><p class="project-note" role="status">${states[store.state()] || '部署は、共同データに接続しているときに使えます。'}</p></section>` : manage ? manageMarkup() : listMarkup();
      return `<div class="page-heading"><div><h1>${manage ? '部署と権限' : '部署'}</h1></div></div><div class="dept-stack">${body}</div>`;
    }

    // ---- 操作 ----------------------------------------------------------------
    async function run(work, done) {
      if (busy) return null;
      busy = true; error = ''; refresh();
      const result = await work();
      busy = false;
      if (result.ok) { notify(done); await load(); } else { error = errorText(result); notify(error, true); await load(); }
      return result.ok ? result : null;
    }
    const found = id => table?.departments.find(item => item.id === id);
    async function action(element) {
      const { action: name, id } = element.dataset;
      if (name === 'dept-open') return id === here() ? undefined : go(id);
      if (name === 'dept-manage') { table = null; error = ''; renaming = ''; return openView('departments'); }
      if (name === 'dept-mine') { mineOpen = !mineOpen; refresh(); return mount.querySelector('[data-action="dept-mine"]')?.focus({ preventScroll: true }); }
      if (name === 'dept-review') return void await run(() => store.reviewed(`${table.people.length}人・${table.departments.filter(item => !item.archived).length}部署`), '権限の見直しを記録しました');
      if (name === 'dept-copied') {
        if (root.confirm('必要な控えをすべて保存しましたか？\n記録すると、Matomiaの運営者が停止へ進めるようになります。')) await run(() => store.copied(), '控えを受け取ったことを記録しました');
        return;
      }
      if (name === 'dept-reload') { failed = false; return refresh(); }
      if (name === 'dept-notice-close') { const text = element.dataset.value; try { root.localStorage.setItem(HIDDEN + store.companyId(), text); } catch { /* 覚えられない端末では、また出る */ } return refresh(); }
      if (name === 'dept-rename') { const before = renaming; renaming = id; refresh(); (id ? mount.querySelector('#deptRename') : mount.querySelector(`[data-action="dept-rename"][data-id="${before}"]`))?.focus(); return; }
      if (name === 'dept-archive') {
        const item = found(id);
        if (!item) return;
        if (!item.archived && !root.confirm(`「${item.name}」をしまいますか？\n中身と権限は残り、いつでも戻せます。しまっている間は、企業の管理者以外の一覧に出ません。`)) return;
        await run(() => store.archive(item, !item.archived), item.archived ? `「${item.name}」を戻しました` : `「${item.name}」をしまいました`);
      }
    }
    mount.addEventListener('submit', async event => {
      const form = event.target.closest?.('[data-dept-form]');
      if (!form) return;
      event.preventDefault(); event.stopImmediatePropagation();
      const kind = form.dataset.deptForm, name = new FormData(form).get('name').normalize('NFKC').trim(), id = form.dataset.id;
      const taken = (table?.departments || []).some(item => item.name === name && item.id !== id);
      error = !name ? '部署の名前を入力してください。' : name === '全社' || taken ? '同じ名前の部署があります。別の名前にしてください。' : '';
      if (kind === 'new') adding = name;
      if (error) { notify(error, true); refresh(); return mount.querySelector(kind === 'new' ? '#deptName' : '#deptRename')?.focus(); }
      if (kind === 'new') { if (await run(() => store.create(name), `「${name}」を作りました。使う人の権限を選んでください。`)) { adding = ''; refresh(); } }
      else if (await run(() => store.rename(id, name), '名前を変えました')) { renaming = ''; refresh(); }
    }, true);
    mount.addEventListener('input', event => { if (event.target.id === 'deptName') adding = event.target.value; });
    mount.addEventListener('change', async event => {
      const select = event.target.closest?.('[data-dept-role]');
      if (!select) return;
      event.stopImmediatePropagation();
      const department = found(select.dataset.deptRole), person = table.people.find(item => item.uid === select.dataset.uid), role = select.value, id = select.id;
      if (role === 'admin' && !root.confirm(`${person.name}を「${department.name}」の管理者にしますか？\nこの部署の人と権限を変えられるようになります。`)) { select.value = department.members[person.uid]?.role || ''; return; }
      await run(() => store.setRole(department, person, role), `${person.name}の「${department.name}」での権限を「${roles[role] || 'なし'}」にしました`);
      mount.getElementById?.(id)?.focus({ preventScroll: true });
    }, true);

    // ---- お知らせと契約の終わり ------------------------------------------------
    // 解約の手続き中の案内。企業の管理者だけに出し、控えを受け取ったことを記録してもらう。
    function closingMarkup({ lastDay, copiedAt }, over) {
      const last = dayText(Date.parse(`${lastDay}T00:00:00`));
      return `<div class="company-notice is-closed" role="status"><p>${over ? `利用の最終日（${last}）を過ぎました。いまは、読むことと控えの保存だけできます。` : `解約の手続き中です。利用の最終日は${last}で、その後は読むことと控えの保存だけできます。`}\n${copiedAt ? `控えは${dayText(copiedAt)}に受け取り済みです。` : '全社と部署のそれぞれを開いて、控えを保存してください。添付ファイルは控えに入らないため、必要なものを別に保存してください。'}</p><button type="button" class="secondary-button" data-action="backup-save">控えを保存</button>${copiedAt ? '' : `<button type="button" class="secondary-button" data-action="dept-copied"${busy ? ' disabled' : ''}>控えを受け取った</button>`}</div>`;
    }
    function banner() {
      let hidden = '';
      try { hidden = root.localStorage.getItem(HIDDEN + store.companyId()) || ''; } catch { /* 出すだけ */ }
      const items = store.notices().map(item => ({ key: `n${item.at}`, text: item.text }));
      const { trialEnd, plan, closing } = store.company(), over = core.trialOver(trialEnd), term = core.term(plan?.until);
      if (replies) items.push({ key: `r${replies}`, text: '問い合わせに返信が届いています。「アカウント」の「問い合わせ」で読めます。' });
      if (trialEnd && !closing && !over && term.state === 'near') items.push({ key: `t${trialEnd}`, text: `お試し期間は、あと${term.days}日です。終わると、読むことだけできるようになります。` });
      if (!trialEnd && (term.state === 'near' || term.state === 'over')) items.push({ key: `t${plan.until}-${term.state}`, text: term.state === 'over' ? '契約の期間が終わっています。続けて使うときは、Matomiaの運営者へ連絡してください。' : `契約の期間は、あと${term.days}日で終わります。続けて使うときは、Matomiaの運営者へ連絡してください。` });
      if (store.isCompanyAdmin() && store.company().review?.due) items.push({ key: `v${store.company().review.next}`, text: '人と権限を見直す時期です。左メニューの「部署と権限」で確かめて、記録してください。' });
      const key = items.map(item => item.key).join('|');
      const closed = over ? '<div class="company-notice is-closed" role="status"><p>利用できる期間が終わりました。いまは読むことだけできます。タスクや文書は残っています。続けて使うときは、企業の管理者からMatomiaの運営者へ連絡してください。</p></div>' : '';
      const leaving = closing ? closingMarkup(closing, over) : over ? closed : '';
      if (!items.length || hidden === key) return leaving;
      return `${leaving}<div class="company-notice" role="status"><p>${items.map(item => esc(item.text)).join('\n')}</p><button type="button" data-action="dept-notice-close" data-value="${esc(key)}" aria-label="お知らせを閉じる">${icon('close', 16)}</button></div>`;
    }
    return Object.freeze({ render, sideMarkup, todayMarkup, action, banner });
  }
  root.WorkBoardOriginDepartments = Object.freeze({ css, create });
})(window);
