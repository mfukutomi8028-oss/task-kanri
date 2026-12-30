// 「予約」の画面。会議室と備品の空きを1日ずつ見て、30分単位で予約する。
(function installOriginBookings(root) {
  'use strict';
  const office = root.WorkBoardOffice, store = root.WorkBoardRoutine, core = root.WorkBoardRoutineCore, parts = root.WorkBoardOriginRoutineParts;
  if (!store || !parts || root.WorkBoardOriginBookings) return;
  const ICON = parts.glyph('<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 9.5h16M8.5 3v4M15.500 3v4M8 13.500h4v3H8z"/>');
  const OPEN = 16, CLOSE = 38, TIMES = 12;
  const css = `
.booking-day{display:flex;flex-wrap:wrap;align-items:end;gap:8px;margin-bottom:14px}
.booking-day .date-field,.booking-day label{flex:0 1 210px}
.booking-day h2{margin:0 6px 11px 0;font-size:18px}
.booking-list{list-style:none;margin:0;padding:0;border:1px solid var(--line);border-radius:12px;background:var(--paper)}
.booking-list>li{padding:14px 16px;border-top:1px solid var(--line-soft)}
.booking-list>li:first-child{border-top:0}
.booking-head{display:flex;flex-wrap:wrap;align-items:center;gap:6px 14px}
.booking-head>div{flex:1 1 200px;min-width:0;overflow-wrap:anywhere}
.booking-head strong{font-size:15px}
.booking-head small{display:block;color:var(--muted);font-size:13px;line-height:1.6}
.booking-bar{position:relative;height:30px;margin-top:10px;border-radius:6px;background:repeating-linear-gradient(90deg,var(--line) 0 1px,transparent 1px var(--hour));background-color:var(--bg)}
.booking-bar i{position:absolute;top:3px;bottom:3px;border-radius:4px;background:var(--accent)}
.booking-bar i.is-mine{background:var(--success)}
.booking-hours{display:flex;justify-content:space-between;color:var(--muted);font-size:11px;font-variant-numeric:tabular-nums}
.booking-items{list-style:none;margin:8px 0 0;padding:0;font-size:14px}
.booking-items li{display:flex;flex-wrap:wrap;align-items:center;gap:2px 12px;min-height:36px}
.booking-items b{font-variant-numeric:tabular-nums}
.booking-items span{flex:1 1 160px;min-width:0;overflow-wrap:anywhere}
.booking-list .project-form{margin-top:12px}`;

  function create({ mount, esc, icon, notify, dateLabel, dateControl, openView, refresh, sideChanged, isActive }) {
    // form は予約の入力、editing は会議室や備品の登録。
    let day = '', form = null, editing = null;
    const work = parts.runner(notify), today = () => office.today(), { addDays } = root.WorkBoardOfficeCore;
    store.subscribe(() => { sideChanged(); if (isActive() && !form && !editing) refresh(); });
    const manage = () => office.canManage(office.home()), can = () => office.uses('bookings') && office.canSend();
    const available = () => office.uses('bookings');
    const sideLink = active => available() && store.resources().some(item => !item.stopped) ? parts.sideLink({ action: 'bookings-open', active: active === 'bookings', icon: ICON, label: '予約' }) : '';

    const times = (from, to) => Array.from({ length: to - from + 1 }, (_, n) => [String(from + n), core.timeOf(from + n)]);
    function formMarkup(item) {
      const from = Number(form.from);
      return `<form class="project-form" data-bookings-form="book"><div class="project-pair"><label>始まり<select id="bookingFrom" name="from">${parts.options(esc, times(0, core.SLOTS - 1), form.from)}</select></label><label>終わり<select id="bookingTo" name="to">${parts.options(esc, times(from + 1, core.SLOTS), form.to)}</select></label></div>
<label>使う目的<input id="bookingTitle" name="title" required maxlength="60" placeholder="例：課内会議" value="${esc(form.title)}"></label><label>くり返し<select name="times">${parts.options(esc, [['1', 'この日だけ'], ...Array.from({ length: TIMES - 1 }, (_, n) => [String(n + 2), `毎週、${n + 2}回`])], form.times)}</select></label>
<p class="project-note">${esc(item.title)}を、${dateLabel(day)}${form.times === '1' ? '' : 'から毎週'}予約します。目的と名前は企業の全員に見えます。</p>${work.markup(esc)}<div class="project-actions"><button class="primary-button"${work.busy ? ' disabled' : ''}>予約する</button><button type="button" class="secondary-button" data-action="bookings-cancel">やめる</button></div></form>`;
    }
    function resourceForm() {
      return `<form class="project-form" data-bookings-form="resource"><label>名前<input id="bookingResource" name="title" required maxlength="40" placeholder="例：会議室A、プロジェクター" value="${esc(editing.title)}"></label><label>説明（任意）<input name="note" maxlength="200" placeholder="例：10人まで。2階" value="${esc(editing.note)}"></label>${work.markup(esc)}<div class="project-actions"><button class="primary-button"${work.busy ? ' disabled' : ''}>保存</button><button type="button" class="secondary-button" data-action="bookings-cancel">やめる</button></div></form>`;
    }
    function row(item) {
      if (editing?.id === item.id) return `<li>${resourceForm()}</li>`;
      const value = store.dayOf(item.id, day), list = value ? core.bookings(value) : [], open = form?.id === item.id, admin = manage(), id = `data-id="${esc(item.id)}"`;
      const from = Math.min(OPEN, ...list.map(entry => entry.from)), to = Math.max(CLOSE, ...list.map(entry => entry.to)), at = n => (n - from) / (to - from) * 100;
      const mine = entry => entry.uid === office.uid();
      return `<li><div class="booking-head"><div><strong>${esc(item.title)}</strong>${item.note ? `<small>${esc(item.note)}</small>` : ''}</div>${item.stopped ? '<span class="tag">予約の停止中</span>' : can() && !open ? `<button type="button" class="secondary-button" data-action="bookings-book" ${id} aria-label="${esc(item.title)}を予約する">予約する</button>` : ''}${admin && !open ? `<button type="button" class="text-button" data-action="bookings-edit" ${id} aria-label="${esc(item.title)}の内容を変える">変える</button><button type="button" class="text-button" data-action="bookings-stop" ${id} aria-label="${esc(item.title)}の予約を${item.stopped ? '再開する' : '止める'}">${item.stopped ? '再開する' : '止める'}</button>${item.stopped ? `<button type="button" class="text-button project-danger" data-action="bookings-remove" ${id} aria-label="${esc(item.title)}を削除">削除</button>` : ''}` : ''}</div>
${value ? `<div class="booking-bar" style="--hour:${200 / (to - from)}%" aria-hidden="true">${list.map(entry => `<i class="${mine(entry) ? 'is-mine' : ''}" style="left:${at(entry.from)}%;width:${at(entry.to) - at(entry.from)}%"></i>`).join('')}</div><div class="booking-hours" aria-hidden="true"><span>${core.timeOf(from)}</span><span>${core.timeOf(to)}</span></div>
<ul class="booking-items">${list.map(entry => `<li><b>${core.timeOf(entry.from)}〜${core.timeOf(entry.to)}</b><span>${esc(entry.title)}　${esc(entry.by)}</span>${office.canSend() && (mine(entry) || admin) ? `<button type="button" class="text-button" data-action="bookings-undo" ${id} data-value="${entry.from}" aria-label="${core.timeOf(entry.from)}からの予約を取り消す">取り消す</button>` : ''}</li>`).join('') || '<li><span class="project-note">予約はありません。</span></li>'}</ul>` : '<p class="project-note" role="status">読み込んでいます…</p>'}${open ? formMarkup(item) : ''}</li>`;
    }
    function render() {
      day ||= today();
      const head = `<div class="page-heading"><div><h1>予約</h1><p class="page-desc">会議室と備品の空きを見て、30分単位で予約します。</p></div>${available() && manage() && !editing ? `<button type="button" class="secondary-button" data-action="bookings-new">${icon('plus', 16)} 会議室・備品を足す</button>` : ''}</div>`;
      if (!available() || !store.loaded('bookings')) return `${head}<section class="project-panel"><p class="project-note" role="status">${!available() ? 'この企業では使わない設定です。' : office.failed() ? '予約を読めませんでした。画面を読み込み直してください。' : '読み込んでいます…'}</p></section>`;
      store.showDays([day]);
      const list = store.resources().filter(item => !item.stopped || manage());
      return `${head}<div class="office-stack">${editing && !editing.id ? `<section class="project-panel"><h2>会議室・備品を足す</h2><div style="margin-top:12px">${resourceForm()}</div></section>` : ''}${list.length ? `<section><div class="booking-day"><h2 aria-live="polite">${dateLabel(day)}</h2><button type="button" class="secondary-button" data-action="bookings-day" data-value="-1">${icon('left', 16)} 前の日</button><button type="button" class="secondary-button" data-action="bookings-day" data-value="0"${day === today() ? ' disabled' : ''}>今日</button><button type="button" class="secondary-button" data-action="bookings-day" data-value="1">次の日 ${icon('right', 16)}</button><label data-bookings-date>日付${dateControl('bookingDay', day, 'date', true)}</label></div><ul class="booking-list">${list.map(row).join('')}</ul></section>`
        : `<section class="project-panel"><p class="project-note">予約できる会議室や備品はまだありません。${manage() ? '「会議室・備品を足す」から登録してください。' : '企業の管理者が登録できます。'}</p></section>`}</div>`;
    }
    const focus = selector => mount.querySelector(selector)?.focus({ preventScroll: true });
    const find = id => store.resources().find(item => item.id === id);
    async function action(element) {
      const { action: name, id, value } = element.dataset, item = find(id);
      // 書きかけのまま別の画面へ行って戻ったときは、続きから書けるようにする。やめるときは「やめる」を押してもらう。
      if (name === 'bookings-open' && (form || editing)) return openView('bookings');
      if (name === 'bookings-open') { day = today(); form = editing = null; work.error = ''; return openView('bookings'); }
      if (name === 'bookings-day') { day = value === '0' ? today() : addDays(day, Number(value)); form = null; return refresh(); }
      if (name === 'bookings-new') { editing = { title: '', note: '' }; form = null; work.error = ''; refresh(); return focus('#bookingResource'); }
      if (name === 'bookings-edit') { editing = { id, title: item.title, note: item.note || '' }; form = null; work.error = ''; refresh(); return focus('#bookingResource'); }
      if (name === 'bookings-cancel') { form = editing = null; work.error = ''; return refresh(); }
      if (name === 'bookings-book') {
        // 次に空いている枠を、はじめの候補にする。
        const now = new Date(), list = core.bookings(store.dayOf(id, day)), start = day === today() ? Math.min(core.SLOTS - 2, Math.max(18, now.getHours() * 2 + Math.ceil(now.getMinutes() / 30))) : 18;
        let from = start; while (from < core.SLOTS - 1 && list.some(entry => entry.from <= from && from < entry.to)) from += 1;
        const next = list.find(entry => entry.from > from);
        form = { id, from: String(from), to: String(Math.min(from + 2, next?.from ?? core.SLOTS, core.SLOTS)), title: '', times: '1' }; editing = null; work.error = ''; refresh(); return focus('#bookingFrom');
      }
      if (name === 'bookings-undo') { const entry = core.bookings(store.dayOf(id, day)).find(found => found.from === Number(value)); if (entry && root.confirm(`${dateLabel(day)} ${core.timeOf(entry.from)}〜${core.timeOf(entry.to)}の「${entry.title}」を取り消しますか？`)) { await work.run(() => store.unbook(id, day, entry), '予約を取り消しました'); refresh(); } return; }
      if (name === 'bookings-stop') { await work.run(() => store.stopResource(item, !item.stopped), item.stopped ? '予約を再開しました' : '新しい予約を止めました。入っている予約は残ります。'); return refresh(); }
      if (name === 'bookings-remove') { if (root.confirm(`「${item.title}」を削除しますか？\n予約が1件でも残っているときは削除できません。`)) { await work.run(() => store.removeResource(item), '削除しました', result => result.error === 'refused' ? '予約が残っているため、削除できません。止めたままにしてください。' : ''); work.error = ''; refresh(); } }
    }
    mount.addEventListener('change', event => {
      if (!isActive()) return;
      const field = event.target;
      if (field.closest('[data-bookings-date]')) { const next = mount.querySelector('[data-bookings-date] input[name="bookingDay"]')?.value; if (next && next !== day) { day = next; form = null; refresh(); } return; }
      const box = field.closest('[data-bookings-form="book"]');
      if (!box || !form) return;
      form = { ...form, ...Object.fromEntries(new FormData(box)) };
      if (Number(form.to) <= Number(form.from)) form.to = String(Math.min(core.SLOTS, Number(form.from) + 2));
      if (['from', 'times'].includes(field.name)) { refresh(); focus(field.name === 'from' ? '#bookingFrom' : '[data-bookings-form="book"] [name="times"]'); }
    });
    mount.addEventListener('input', event => { const box = event.target.closest?.('[data-bookings-form]'); if (box?.dataset.bookingsForm === 'resource' && editing) editing = { ...editing, ...Object.fromEntries(new FormData(box)) }; else if (box && form) form = { ...form, ...Object.fromEntries(new FormData(box)) }; });
    mount.addEventListener('submit', async event => {
      const box = event.target.closest?.('[data-bookings-form]');
      if (!box) return;
      event.preventDefault(); event.stopImmediatePropagation();
      const values = Object.fromEntries(new FormData(box)), title = values.title.trim();
      if (!title) { work.error = '入力してください。'; return refresh(); }
      if (box.dataset.bookingsForm === 'resource') { if (await work.run(() => store.saveResource(editing.id ? find(editing.id) : null, { title, note: values.note.trim() }), '保存しました')) editing = null; return refresh(); }
      const days = core.weekly(day, Number(values.times));
      const done = await work.run(() => store.book(form.id, days, Number(values.from), Number(values.to), title), days.length > 1 ? `${days.length}回分を予約しました` : '予約しました',
        result => result.error === 'taken' ? `ほかの予約と重なっています：${result.taken.slice(0, 3).map(({ day: at, item }) => `${dateLabel(at)} ${core.timeOf(item.from)}〜${core.timeOf(item.to)}（${item.by}）`).join('、')}` : result.error === 'refused' ? '予約できませんでした。ほかの人が先に予約した可能性があります。' : '');
      if (done) form = null;
      refresh();
    }, true);
    return Object.freeze({ render, action, sideLink, available });
  }
  root.WorkBoardOriginBookings = Object.freeze({ css, create, ICON });
})(window);
