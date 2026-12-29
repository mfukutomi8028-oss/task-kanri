// 週報。レポートの「週報」で、タスクから下書きを作り、その場所の管理者が直して残す。入っている人は、だれでも読める。
// 企業の管理者は、全社を開いているときに、部署ごとの週報も続けて読める。下書きの計算は work-report-core.js。
(function installOriginWeekly(root) {
  'use strict';
  const office = root.WorkBoardOffice, report = root.WorkBoardReportCore, parts = root.WorkBoardOriginRoutineParts, company = root.WorkBoardCompany;
  if (!office || !report || !parts || root.WorkBoardOriginWeekly) return;
  const LIMIT = 6000, DAY = 86400000, PAST = 12;
  const css = `
.load-switch{flex-wrap:wrap}.load-switch button{white-space:nowrap}
.weekly-page .project-actions{margin-top:12px}
.weekly-page{display:grid;grid-template-columns:minmax(0,1fr);gap:16px;max-width:900px}
.weekly-page h2,.weekly-page h3,.weekly-page p{margin:0}
.weekly-page textarea{width:100%;min-height:380px;padding:14px;border:1px solid var(--line);border-radius:10px;background:var(--paper);color:var(--ink);font:inherit;font-size:14px;line-height:1.8;resize:vertical}
.weekly-page form{display:grid;gap:12px}
.weekly-past,.weekly-places{list-style:none;margin:0;padding:0;border-top:1px solid var(--line)}
.weekly-past li{border-bottom:1px solid var(--line)}
.weekly-past button{display:flex;justify-content:space-between;gap:14px;width:100%;min-height:44px;align-items:center;padding:8px 4px;border:0;background:none;color:var(--ink);text-align:left}
.weekly-past button:hover{background:var(--hover)}
.weekly-places>li{padding:14px 0;border-bottom:1px solid var(--line);display:grid;gap:6px}`;

  function create({ mount, esc, icon, notify, getSnapshot, refresh }) {
    const pad = value => String(value).padStart(2, '0'), keyOf = at => { const d = new Date(at); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
    const mondayAt = key => new Date(`${key}T00:00:00`).getTime(), shift = (key, count) => keyOf(mondayAt(key) + count * 7 * DAY);
    const thisWeek = () => keyOf(report.mondayOf(Date.now())), short = at => { const d = new Date(at); return `${d.getMonth() + 1}/${d.getDate()}`; };
    const label = key => `${key.slice(0, 4)}年${short(mondayAt(key))}〜${short(mondayAt(key) + 6 * DAY + DAY / 2)}`;
    const work = parts.runner(notify), available = () => office.enabled();
    // 書いている間は、ほかの端末の更新で欄を作り直さない。自分の操作では描き直す。
    let redrawing = false;
    const draw = () => { redrawing = true; try { refresh(); } finally { redrawing = false; } };
    let week = '', list = null, failed = false, listening = false, form = null, places = null;
    const path = (place, key) => office.io.room(place, key ? `weeklies/${key}` : 'weeklies'), can = () => office.canManage(office.here());
    // 開いたときに読み始め、その後の変更も受け取る。
    function follow() {
      if (listening) return;
      listening = true;
      const { query, orderByKey, limitToLast, onValue } = office.io.sdk();
      onValue(query(office.io.at(path(office.here())), orderByKey(), limitToLast(60)), value => { list = value.val() || {}; failed = false; if (!form) refresh(); }, error => { console.warn('週報を読めませんでした', error); failed = true; draw(); });
    }
    const overseen = () => office.here() === office.home() && company.isCompanyAdmin() ? company.departments().filter(item => !item.archived) : [];
    async function loadPlaces(key) {
      const mine = places = { key, rows: null };
      mine.rows = await Promise.all(overseen().map(async item => { try { return { name: item.name, value: await office.io.read(path(item.id, key)) }; } catch (error) { console.warn('部署の週報を読めませんでした', error); return { name: item.name, failed: true }; } }));
      if (places === mine) draw();
    }
    const stamp = item => `${esc(item.by)}　${short(item.updatedAt)} 保存`;

    function placesMarkup() {
      const departments = overseen();
      if (!departments.length) return '';
      if (places?.key !== week) void loadPlaces(week);
      return `<section class="weekly-page"><h3>部署の週報</h3>${!places.rows ? '<p class="work-note" role="status">読み込んでいます…</p>' : `<ul class="weekly-places">${places.rows.map(({ name, value, failed: wrong }) => `<li><strong>${esc(name)}</strong>${wrong ? '<p class="work-note">読めませんでした。通信を確認して、週を選び直してください。</p>' : value ? `<p class="routine-text">${esc(value.text)}</p><p class="work-note">${stamp(value)}</p>` : '<p class="work-note">この週の週報は、まだありません。</p>'}</li>`).join('')}</ul>`}</section>`;
    }
    function formMarkup() {
      return `<form data-weekly-form><label for="weeklyText" class="work-note">タスクから作った下書きです。困っていることや、数字に出ないことを書き足してください。</label><textarea id="weeklyText" name="text" maxlength="${LIMIT}" required>${esc(form.text)}</textarea>${work.markup(esc)}<div class="work-actions" style="margin:0"><button class="primary-button"${work.busy ? ' disabled' : ''}>保存</button><button type="button" class="secondary-button" data-action="weekly-cancel">やめる</button></div></form>`;
    }
    function markup() {
      follow();
      week ||= thisWeek();
      const saved = list?.[week], past = Object.keys(list || {}).filter(key => key !== week).sort().reverse().slice(0, PAST);
      const bar = `<div class="work-bar"><h2>週報</h2><div class="work-period"><button type="button" data-action="weekly-shift" data-value="-1" aria-label="前の週"${form ? ' disabled' : ''}>${icon('left', 18)}</button><strong aria-live="polite">${label(week)}</strong><button type="button" data-action="weekly-shift" data-value="1" aria-label="次の週"${form || week >= thisWeek() ? ' disabled' : ''}>${icon('right', 18)}</button></div></div>`;
      const body = failed ? '<p class="work-note">週報を読めませんでした。通信を確認して、画面を読み込み直してください。</p>' : !list ? '<p class="work-note" role="status">読み込んでいます…</p>' : form ? formMarkup()
        : saved ? `<section class="project-panel"><p class="routine-text">${esc(saved.text)}</p><p class="work-note" style="margin-top:14px">${stamp(saved)}</p></section><div class="work-actions" style="margin:0"><button type="button" class="secondary-button" data-action="weekly-copy">コピー</button>${can() ? '<button type="button" class="secondary-button" data-action="weekly-edit">直す</button>' : ''}</div>`
          : `<section class="project-panel"><p class="work-note">この週の週報は、まだありません。</p>${can() ? '<div class="project-actions"><button type="button" class="primary-button" data-action="weekly-edit">下書きを作る</button></div>' : `<p class="work-note">${esc(office.placeName(office.here()))}の管理者が書きます。</p>`}</section>`;
      return `<div class="weekly-page">${bar}${body}${form ? '' : placesMarkup()}${past.length && !form ? `<section class="weekly-page"><h3>ほかの週</h3><ul class="weekly-past">${past.map(key => `<li><button type="button" data-action="weekly-show" data-value="${key}"><span>${label(key)}</span><small class="work-note">${esc(list[key].by)}</small></button></li>`).join('')}</ul></section>` : ''}</div>`;
    }

    async function action(element) {
      const { action: name, value } = element.dataset;
      if (name === 'weekly-copy') return notify(await root.WorkBoardOriginLinks.copyText(`【週報】${label(week)}\n\n${list[week].text}`) ? '週報をコピーしました。' : 'コピーできませんでした。ブラウザの設定を確認してください。');
      work.error = '';
      if (name === 'weekly-edit') form = { base: list[week] || null, text: list[week]?.text || report.weeklyDraft(getSnapshot().tasks, mondayAt(week), Date.now()).slice(0, LIMIT) };
      else if (name === 'weekly-cancel') { if (form.touched && !root.confirm('書いた内容を保存せずに閉じますか？')) return; form = null; }
      else if (name === 'weekly-shift') week = shift(week, Number(value));
      else if (name === 'weekly-show') week = value;
      draw();
      if (form) mount.querySelector('#weeklyText')?.focus({ preventScroll: true });
    }
    mount.addEventListener('input', event => { if (form && event.target.id === 'weeklyText') { form.text = event.target.value; form.touched = true; } });
    mount.addEventListener('submit', async event => {
      if (!event.target.matches?.('[data-weekly-form]')) return;
      event.preventDefault(); event.stopImmediatePropagation();
      const { base, text } = form, stampNow = office.io.sdk().serverTimestamp(), target = path(office.here(), week), change = { text: text.trim(), revision: (base?.revision || 0) + 1, updatedAt: stampNow };
      if (!change.text) return;
      const saving = work.run(() => office.io.write(base ? Object.fromEntries(Object.entries(change).map(([key, value]) => [`${target}/${key}`, value])) : { [target]: { ...office.io.author(), ...change } }), '週報を保存しました',
        result => result.error === 'refused' ? 'ほかの人が先に保存したか、権限がないため保存できませんでした。書いた内容をコピーしてから、「やめる」で開き直してください。' : '');
      draw();
      if (await saving) form = null;
      draw();
    }, true);
    return Object.freeze({ available, markup, action, isHeld: () => Boolean(form) && !redrawing });
  }
  root.WorkBoardOriginWeekly = Object.freeze({ css, create });
})(window);
