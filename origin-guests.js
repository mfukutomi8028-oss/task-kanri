// 「部署と権限」の中の「社外の人」。取引先や委託先の人を、1つの部署か限定プロジェクトだけに、決めた日まで招く。
// 保存は company-store.js、見られる場所と期間を守るのは許可の設定（security/account-rules.mjs の guests）。
(function installOriginGuests(root) {
  'use strict';
  const store = root.WorkBoardCompany, core = root.WorkBoardCompanyCore;
  if (!store || root.WorkBoardOriginGuests) return;
  const ROLES = Object.freeze(['viewer', 'contributor', 'editor']), DAY = 86400000;
  const css = `
.guest-form{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,210px),1fr));gap:12px 16px;margin-top:14px}
.guest-form label{display:grid;gap:6px;min-width:0;font-size:13px;font-weight:650;color:var(--ink-soft)}
.guest-form .project-actions,.guest-form .project-error,.guest-form .project-note{grid-column:1/-1;margin:0}
.guest-form input,.guest-form select{width:100%;min-height:44px;min-width:0;padding:8px 11px;border:1px solid var(--line);border-radius:9px;background:var(--paper);color:var(--ink);font:inherit;font-size:14px}
.dept-list .is-over{color:var(--red)}`;

  function create({ mount, esc, notify, dateControl, refresh, isActive }) {
    const board = root.WorkBoardSession, dayText = at => { const d = new Date(at); return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`; };
    let data = null, places = [], loading = false, failed = false, busy = false, draft = null, extending = '';
    const available = () => store.isCompanyAdmin() && store.company().registered;
    const forget = () => { data = null; draft = null; extending = ''; failed = false; };
    async function load() {
      if (loading) return;
      loading = true; failed = false;
      try { [data, places] = await Promise.all([store.guests(), store.everywhere()]); } catch (error) { console.warn('社外の人を読めませんでした', error); failed = true; }
      loading = false;
      if (isActive()) refresh();
    }
    const placeName = id => places.find(item => item.id === id)?.name || '場所';
    const limitText = item => `<span${item.until <= Date.now() ? ' class="is-over"' : ''}>${dayText(item.until)}まで${item.until <= Date.now() ? '（終了）' : ''}</span>`;
    const button = (action, item, text, label) => `<button type="button" class="text-button" data-action="${action}" data-id="${esc(item.id)}" aria-label="${esc(label)}"${busy ? ' disabled' : ''}>${text}</button>`;
    function row(item) {
      const waiting = !item.invite, late = waiting && item.expiresAt <= Date.now(), about = `${esc(placeName(item.place))}・${esc(board.ROLES[item.role] || '')}・${limitText(item)}${waiting ? `・${late ? 'リンクの期限切れ' : `招待中（登録は${dayText(item.expiresAt)}まで）`}` : ''}`;
      if (extending === item.id) return `<li><form class="dept-until" data-guest-form="until" data-id="${esc(item.id)}"><span>${esc(item.name)}：この日まで</span>${dateControl('until', core.dateOf(item.until), 'date', true)}<span><button class="text-button"${busy ? ' disabled' : ''}>保存</button><button type="button" class="text-button" data-action="guest-until" data-id="">やめる</button></span></form></li>`;
      return `<li><div><strong>${esc(item.name)}</strong><small>${about}</small></div>${waiting && !late ? button('guest-copy', item, 'リンクをコピー', `${item.name}への招待リンクをコピー`) : ''}${button('guest-until', item, '期間を変える', `${item.name}の使える期間を変える`)}${waiting ? button('guest-cancel', item, '取り消す', `${item.name}への招待を取り消す`) : button('guest-end', item, '利用を終える', `${item.name}の利用を終える`)}</li>`;
    }
    function formMarkup(choices) {
      const option = (value, text, chosen) => `<option value="${esc(value)}"${value === chosen ? ' selected' : ''}>${esc(text)}</option>`;
      return `<form class="guest-form" data-guest-form="new"><label>名前（12文字まで）<input id="guestName" name="name" maxlength="12" autocomplete="off" required value="${esc(draft.name)}"></label>
<label>使う場所<select name="place" required>${option('', '選んでください', draft.place)}${choices.map(item => option(item.id, `${item.name}${item.kind === 'project' ? '（限定プロジェクト）' : ''}`, draft.place)).join('')}</select></label>
<label>権限<select name="role">${ROLES.map(id => option(id, board.ROLES[id], draft.role)).join('')}</select></label><label>使える最後の日${dateControl('until', draft.until, 'date', true)}</label>
<p class="project-note">選んだ場所のタスク・予定・メモ・文書・担当者の名前を、すべて見られるようになります。社外に見せたくないものがあるときは、専用の部署か限定プロジェクトを作ってから招いてください。</p>
${draft.error ? `<p class="project-error" role="alert">${esc(draft.error)}</p>` : ''}<div class="project-actions"><button class="primary-button"${busy ? ' disabled' : ''}>招待リンクを作る</button><button type="button" class="secondary-button" data-action="guest-close">やめる</button></div></form>`;
    }
    function markup() {
      if (!available()) return '';
      const head = note => `<div class="project-panel-head" style="margin:0"><h2>社外の人</h2>${note ? `<span class="project-note">${note}</span>` : ''}</div>`;
      if (!data) {
        if (!failed) void load();
        return `<section class="project-panel">${head('')}<p class="project-note" role="status" style="margin-top:6px">${failed ? '社外の人を読めませんでした。' : '読み込んでいます…'}</p>${failed ? '<button type="button" class="secondary-button" data-action="guest-reload" style="margin-top:10px">もう一度読み込む</button>' : ''}</section>`;
      }
      const choices = places.filter(item => item.kind !== 'company' && !item.archived), all = [...data.people, ...data.invites], full = data.used >= data.limit;
      const about = '取引先や委託先の人に、1つの部署か限定プロジェクトだけを、決めた日まで使ってもらえます。ほかの部署、名簿、会話は見えません。';
      const add = draft ? formMarkup(choices) : !data.limit ? '<p class="project-note" style="margin-top:8px">いまの契約では使えません。使いたいときは「アカウント」の「問い合わせ」から知らせてください。</p>' : !choices.length ? '<p class="project-note" style="margin-top:8px">先に、使ってもらう部署か限定プロジェクトを作ってください。</p>'
        : full ? '<p class="project-note" style="margin-top:8px">上限に達しています。使い終わった人の利用を終えると、新しく招けます。</p>' : '<button type="button" class="secondary-button" data-action="guest-new" style="margin-top:10px">社外の人を招待する</button>';
      return `<section class="project-panel">${head(data.limit ? `使える人数：${data.limit}人のうち${data.used}人` : '')}<p class="project-note" style="margin-top:6px">${about}</p>${all.length ? `<ul class="dept-list">${all.map(row).join('')}</ul>` : ''}${add}</section>`;
    }

    async function copy(link, done) {
      try { await root.navigator.clipboard.writeText(link); notify(done); } catch { root.prompt('次のリンクをコピーしてください。', link); }
    }
    const REFUSED = Object.freeze({ 'guest-name': '同じ名前の人が、企業か社外の人にいます。会社名を付けるなど、別の名前にしてください。', 'guest-limit': '社外の人の上限に達しています。', conflict: 'ほかの端末の更新と重なったため、変えられませんでした。もう一度お試しください。', network: '保存できませんでした。通信を確認して、もう一度お試しください。' });
    async function run(work, done) {
      if (busy) return null;
      busy = true; refresh();
      const result = await work();
      busy = false;
      if (!result.ok) notify(REFUSED[result.error] || REFUSED.network, true); else if (done) notify(done);
      await load();
      return result;
    }
    const find = id => [...(data?.people || []), ...(data?.invites || [])].find(item => item.id === id);
    const focus = selector => mount.querySelector(selector)?.focus({ preventScroll: true });
    async function action({ dataset: { action: name, id } }) {
      const item = find(id);
      if (name === 'guest-reload') { failed = false; return refresh(); }
      if (name === 'guest-new') { draft = { name: '', place: '', role: 'viewer', until: core.dateOf(Date.now() + 90 * DAY), error: '' }; refresh(); return focus('#guestName'); }
      if (name === 'guest-close') { draft = null; refresh(); return focus('[data-action="guest-new"]'); }
      if (name === 'guest-until') { const before = extending; extending = id; refresh(); return focus(id ? '[data-guest-form="until"] input' : `[data-action="guest-until"][data-id="${before}"]`); }
      if (name === 'guest-copy') return copy(board.inviteLink(store.companyId(), id, true), 'リンクをコピーしました');
      if (name === 'guest-cancel' && root.confirm(`${item.name}への招待を取り消しますか？\n送ったリンクは使えなくなります。`)) return void await run(() => store.cancelGuest(item), '招待を取り消しました');
      if (name === 'guest-end' && root.confirm(`${item.name}の利用を終えますか？\nすぐに使えなくなります。登録したタスクやコメントは残ります。`)) return void await run(() => store.endGuest(item), `${item.name}の利用を終えました`);
    }
    const dayProblem = day => !day || day < core.dateOf(Date.now()) ? '使える最後の日は、今日か、それより後にしてください。' : core.trialEndOf(day) > Date.now() + (core.GUEST_DAYS - 1) * DAY ? `使える期間は、${core.GUEST_DAYS - 1}日より短くしてください。後から延ばせます。` : '';
    // ほかの人の変更で描き直しても、書きかけを失わない。
    for (const type of ['input', 'change']) mount.addEventListener(type, event => { const form = event.target.closest?.('[data-guest-form="new"]'); if (form && draft) Object.assign(draft, Object.fromEntries(new FormData(form))); });
    mount.addEventListener('submit', async event => {
      const form = event.target.closest?.('[data-guest-form]');
      if (!form) return;
      event.preventDefault(); event.stopImmediatePropagation();
      const values = Object.fromEntries(new FormData(form));
      if (form.dataset.guestForm === 'until') {
        const item = find(form.dataset.id), wrong = dayProblem(values.until);
        if (wrong) return notify(wrong, true);
        extending = '';
        return void await run(() => store.extendGuest(item, values.until), `${item.name}の使える期間を${values.until.replaceAll('-', '/')}までにしました`);
      }
      const name = board.sanitizeName(values.name);
      draft = { ...values, name, error: !name ? '名前を入力してください。' : !values.place ? '使う場所を選んでください。' : data.names.includes(name) ? REFUSED['guest-name'] : dayProblem(values.until) };
      if (draft.error) { refresh(); return focus('#guestName'); }
      const result = await run(() => store.inviteGuest({ place: values.place, placeName: placeName(values.place), name, role: values.role, day: values.until }));
      if (!result?.ok) return;
      draft = null; refresh();
      await copy(result.link, `${name}への招待リンクをコピーしました。${core.INVITE_DAYS}日以内に、本人だけに届く方法で送ってください。`);
    }, true);
    return Object.freeze({ markup, action, forget });
  }
  root.WorkBoardOriginGuests = Object.freeze({ css, create });
})(window);
