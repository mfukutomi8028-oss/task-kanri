// 「名簿」の画面と、担当を選ぶときに不在を知らせる表示。保存は people-store.js。
// 役職・内線・担当業務・不在は企業の全員に見える。管理者だけのメモは、企業の管理者にだけ出す。
(function installOriginPeople(root) {
  'use strict';
  const store = root.WorkBoardPeople, core = root.WorkBoardPeopleCore;
  if (!store || root.WorkBoardOriginPeople) return;
  const CARD = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="11" r="2.2"/><path d="M5.6 16c.5-1.6 1.8-2.4 3.4-2.4s2.9.8 3.4 2.4M15 10h3M15 14h3"/></svg>';
  const css = `
.staff-search{display:block;width:min(100%,360px);min-height:44px;padding:8px 12px;border:1px solid var(--line);border-radius:9px;background:var(--paper);color:var(--ink);font:inherit;font-size:14px}
.staff-list{list-style:none;margin:14px 0 0;padding:0}
.staff-list>li{display:grid;grid-template-columns:minmax(110px,1.1fr) minmax(90px,1fr) minmax(70px,.7fr) minmax(120px,2fr) auto;gap:4px 16px;align-items:center;padding:10px 0;border-top:1px solid var(--line);font-size:14px;line-height:1.6}
.staff-list>li>*{min-width:0;overflow-wrap:anywhere}
.staff-list strong{font-size:15px}
.staff-list small{display:block;color:var(--muted);font-size:12px}
.staff-list .staff-away{color:var(--red);font-weight:650}
.staff-list .staff-note{grid-column:1/-1;margin:0;color:var(--ink-soft);font-size:13px;white-space:pre-wrap}
.staff-list>li.is-editing{display:block}
.staff-actions{display:flex;flex-wrap:wrap;gap:2px 10px;justify-content:flex-end}
.staff-days{display:flex;flex-wrap:wrap;gap:10px 16px}
.staff-days>label{flex:1 1 200px}
.people-away{display:block;margin-top:4px;color:var(--red);font-size:12px;font-weight:600;line-height:1.6}
@media(max-width:770px){.staff-list>li{grid-template-columns:minmax(0,1fr) auto}.staff-list .staff-cell{grid-column:1/-1}.staff-list .staff-cell:empty{display:none}.staff-actions{grid-column:2;grid-row:1}}`;
  const ERRORS = { refused: '保存できませんでした。画面を読み込み直して、もう一度お試しください。', network: '保存できませんでした。通信を確認して、もう一度お試しください。' };

  function create({ mount, esc, notify, dateControl, openView, refresh, sideChanged, isActive }) {
    let words = '', editing = null, error = '', busy = false;
    const roles = root.WorkBoardSession.ROLES;
    store.subscribe(() => { sideChanged(); if (isActive() && !editing) refresh(); });
    const sideLink = active => store.enabled() ? `<button type="button" class="side-link" data-action="staff-open"${active === 'people' ? ' aria-current="page"' : ''}>${CARD}<span>名簿</span></button>` : '';

    // ---- 一覧 ----------------------------------------------------------------
    function row(item) {
      if (editing?.uid === item.uid) return `<li class="is-editing">${editing.kind === 'profile' ? profileForm(item) : absenceForm(item)}</li>`;
      const { absence } = item, change = store.canChange(item.uid), own = item.uid === store.uid();
      return `<li><div><strong>${esc(item.name)}</strong><small>${own ? '自分・' : ''}${esc(roles[item.role] || '')}</small>${absence ? `<small class="${core.stateOf(absence) === 'away' ? 'staff-away' : ''}">不在 ${core.periodText(absence)}${absence.deputyName ? `　代理：${esc(absence.deputyName)}` : ''}</small>` : ''}</div><div class="staff-cell">${esc(item.title || '')}</div><div class="staff-cell">${item.phone ? `内線 ${esc(item.phone)}` : ''}</div><div class="staff-cell">${esc(item.work || '')}</div>
<div class="staff-actions">${change ? `<button type="button" class="text-button" data-action="staff-edit" data-kind="absence" data-id="${esc(item.uid)}" aria-label="${esc(`${item.name}の不在を${absence ? '変える' : '入れる'}`)}">不在</button><button type="button" class="text-button" data-action="staff-edit" data-kind="profile" data-id="${esc(item.uid)}" aria-label="${esc(`${item.name}の名簿を直す`)}">直す</button>` : ''}</div>${item.note ? `<p class="staff-note">管理者のメモ：${esc(item.note)}</p>` : ''}</li>`;
    }
    const rowsMarkup = () => { const found = store.list().filter((has => item => has(item.name, item.title, item.phone, item.work))(root.WorkBoardSearchText.matcher(words))); return found.length ? found.map(row).join('') : '<li class="is-editing"><p class="project-note">当てはまる人はいません。</p></li>'; };
    const buttons = extra => `${error ? `<p class="project-error" role="alert">${esc(error)}</p>` : ''}<div class="project-actions"><button class="primary-button"${busy ? ' disabled' : ''}>保存</button>${extra}<button type="button" class="secondary-button" data-action="staff-cancel">やめる</button></div>`;
    function profileForm(item) {
      const value = key => esc(editing.values[key] || '');
      return `<form class="project-form" data-staff-form="profile"><h3 style="margin:0">${esc(item.name)}</h3><label>役職（任意）<input id="staffTitle" name="title" maxlength="${core.FIELDS.title}" value="${value('title')}"></label><label>内線（任意）<input name="phone" maxlength="${core.FIELDS.phone}" value="${value('phone')}"></label><label>担当業務（任意）<textarea name="work" maxlength="${core.FIELDS.work}" style="min-height:70px">${value('work')}</textarea></label>
${store.isAdmin() ? `<label>管理者のメモ（任意。企業の管理者だけに見えます）<textarea name="note" maxlength="${core.NOTE_MAX}" style="min-height:70px">${value('note')}</textarea></label>` : ''}${buttons('')}</form>`;
    }
    function absenceForm(item) {
      const { from, to, deputy } = editing.values;
      return `<form class="project-form" data-staff-form="absence"><h3 style="margin:0">${esc(item.name)}の不在</h3><div class="staff-days"><label>始まりの日${dateControl('from', from, 'date', true)}</label><label>終わりの日${dateControl('to', to, 'date', true)}</label></div>
<label>代理の人（任意）<select id="staffDeputy" name="deputy"><option value="">なし</option>${store.list().filter(person => person.uid !== item.uid).map(person => `<option value="${esc(person.uid)}"${person.uid === deputy ? ' selected' : ''}>${esc(person.name)}</option>`).join('')}</select></label>
<p class="project-note">期間は企業の全員に見えます。理由は書きません。代理の人は、期間の間だけ、届いた申請を代わりに確認できます。</p>${buttons(item.absence ? `<button type="button" class="secondary-button" data-action="staff-clear" data-id="${esc(item.uid)}"${busy ? ' disabled' : ''}>不在を取り消す</button>` : '')}</form>`;
    }
    function render() {
      store.openList();
      const head = '<div class="page-heading"><div><h1>名簿</h1><p class="page-desc">役職、内線、担当業務から人を探します。不在の予定もここで入れます。</p></div></div>';
      if (!store.loaded()) return `${head}<section class="project-panel"><p class="project-note" role="status">${store.failed() ? '名簿を読めませんでした。通信を確認して、画面を読み込み直してください。' : '読み込んでいます…'}</p></section>`;
      return `${head}<section class="project-panel"><input type="search" id="staffSearch" class="staff-search" aria-label="名簿を探す" placeholder="名前、役職、内線、担当業務で探す" autocomplete="off" value="${esc(words)}"><ul class="staff-list" id="staffRows">${rowsMarkup()}</ul></section>`;
    }

    // ---- 操作 ----------------------------------------------------------------
    const focus = selector => mount.querySelector(selector)?.focus({ preventScroll: true });
    const back = (id, kind) => focus(`[data-action="staff-edit"][data-id="${id}"][data-kind="${kind}"]`);
    async function run(work, done) {
      if (busy) return;
      const { uid, kind } = editing;
      busy = true; error = ''; refresh();
      const result = await work();
      busy = false;
      if (result.ok) { editing = null; notify(done); } else { error = ERRORS[result.error]; notify(error, true); }
      refresh(); if (result.ok) back(uid, kind);
    }
    async function action(element) {
      const { action: name, id, kind } = element.dataset, item = store.list().find(person => person.uid === id);
      // 書きかけのまま別の画面へ行って戻ったときは、続きから書けるようにする。やめるときは「やめる」を押してもらう。
      if (name === 'staff-open' && editing) return openView('people');
      if (name === 'staff-open') { editing = null; error = ''; return openView('people'); }
      if (name === 'staff-cancel') { const { uid, kind: was } = editing; editing = null; error = ''; refresh(); return back(uid, was); }
      if (name === 'staff-edit') {
        const { absence } = item, today = core.dayOf(Date.now());
        editing = { uid: id, kind, values: kind === 'profile' ? { title: item.title, phone: item.phone, work: item.work, note: item.note } : { from: absence ? core.dayOf(absence.from) : today, to: absence ? core.dayOf(absence.to - 1) : today, deputy: absence?.deputy || '' } };
        error = ''; refresh(); return focus(kind === 'profile' ? '#staffTitle' : '[data-staff-form] input');
      }
      if (name === 'staff-clear') await run(() => store.saveAbsence(item, null), '不在を取り消しました');
    }
    const keep = form => { if (editing) editing.values = { ...editing.values, ...Object.fromEntries([...new FormData(form)].map(([key, value]) => [key, String(value)])) }; };
    mount.addEventListener('input', event => {
      if (event.target.id === 'staffSearch') { words = event.target.value; if (!editing) mount.querySelector('#staffRows').innerHTML = rowsMarkup(); }
      const form = event.target.closest?.('[data-staff-form]'); if (form) keep(form);
    });
    mount.addEventListener('change', event => { const form = event.target.closest?.('[data-staff-form]'); if (form) keep(form); else if (event.target.matches?.('select[name="assignee"]')) sayAway(event.target); });
    mount.addEventListener('focusin', event => { if (event.target.matches?.('select[name="assignee"]')) sayAway(event.target); });
    mount.addEventListener('submit', async event => {
      const form = event.target.closest?.('[data-staff-form]');
      if (!form) return;
      event.preventDefault(); event.stopImmediatePropagation(); keep(form);
      const { values, uid, kind } = editing, person = store.list().find(item => item.uid === uid), text = key => String(values[key] || '').trim();
      if (kind === 'profile') return run(() => store.saveProfile(person, { title: text('title'), phone: text('phone'), work: text('work') }, values.note === undefined ? undefined : text('note')), '名簿を保存しました');
      const { from, to } = values, deputy = store.list().find(item => item.uid === values.deputy);
      error = !from || !to ? '始まりと終わりの日を入れてください。' : to < from ? '終わりの日は、始まりの日と同じか、後にしてください。' : to < core.dayOf(Date.now()) ? '終わりの日が過ぎています。' : core.endOf(to) - core.startOf(from) > 366 * 86400000 ? '1回に入れられるのは1年までです。' : '';
      if (error) { refresh(); return focus('[data-staff-form] input'); }
      await run(() => store.saveAbsence(person, { from, to, deputy }), '不在を保存しました');
    }, true);

    // 担当の欄のすぐ下に、不在の期間と代理を出す。選ぶこと自体は止めない。
    function sayAway(select) {
      const found = store.absenceOf(select.value);
      select.parentElement.querySelector('.people-away')?.remove();
      if (!found) return;
      const line = root.document.createElement('small');
      line.className = 'people-away'; line.setAttribute('role', 'status'); line.textContent = core.awayText(found);
      select.after(line);
    }
    return Object.freeze({ render, sideLink, action });
  }
  root.WorkBoardOriginPeople = Object.freeze({ css, create });
})(window);
