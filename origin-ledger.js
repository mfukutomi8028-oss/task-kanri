// 「台帳」の画面。機器・備品の貸し出しと保守の期限、契約の更新と解約の申し出の期限をまとめる。契約書そのものは置かず、置き場所のリンクだけを持つ。
(function installOriginLedger(root) {
  'use strict';
  const office = root.WorkBoardOffice, store = root.WorkBoardRoutine, core = root.WorkBoardRoutineCore, parts = root.WorkBoardOriginRoutineParts;
  if (!store || !parts || root.WorkBoardOriginLedger) return;
  const ICON = parts.glyph('<path d="M6 3.500h12a1 1 0 0 1 1 1v15a1 1 0 0 1-1 1H6a1.500 1.500 0 0 1-1.500-1.500V5A1.500 1.500 0 0 1 6 3.500zM8.500 3.500v17M12 8h4M12 12h4"/>');
  const TABS = Object.freeze([['asset', '機器・備品'], ['contract', '契約']]), STEP = 50;
  const css = `
.ledger-tools{display:flex;flex-wrap:wrap;gap:10px;margin-bottom:12px}
.ledger-tools input{flex:0 1 360px;min-width:0;min-height:44px;padding:8px 12px;border:1px solid var(--line);border-radius:9px;background:var(--paper);color:var(--ink);font:inherit;font-size:14px}
.ledger-list{list-style:none;margin:0;padding:0;border:1px solid var(--line);border-radius:12px;background:var(--paper)}
.ledger-list>li{display:grid;grid-template-columns:minmax(160px,1.6fr) minmax(110px,1fr) minmax(150px,1.2fr) auto;gap:4px 16px;align-items:center;padding:10px 16px;border-top:1px solid var(--line-soft);font-size:14px;line-height:1.6}
.ledger-list>li:first-child{border-top:0}
.ledger-list>li>*{min-width:0;overflow-wrap:anywhere}
.ledger-list strong{display:block;font-size:15px}
.ledger-list small{display:block;color:var(--muted);font-size:12px}
.ledger-list>li.is-open{display:block}
.ledger-facts{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,170px),1fr));gap:10px 18px;margin:12px 0}
.ledger-facts dt{font-size:12px;color:var(--muted)}
.ledger-facts dd{margin:2px 0 0;overflow-wrap:anywhere}
@media(max-width:770px){.ledger-list>li{grid-template-columns:minmax(0,1fr) auto}.ledger-list>li>.ledger-cell{grid-column:1/-1}.ledger-list>li>.ledger-cell:empty{display:none}.ledger-list>li>button{grid-column:2;grid-row:1}}`;

  function create({ mount, esc, icon, notify, dateLabel, dateControl, getSnapshot, newTask, openView, refresh, sideChanged, isActive }) {
    // lending は、貸し出しの相手と返す日を入れている台帳の番号。
    let tab = 'asset', opened = '', form = null, lending = '', words = '', limit = STEP, people = null;
    const work = parts.runner(notify), available = () => office.uses('ledger'), can = () => office.canWrite(office.here()), today = () => office.today();
    store.subscribe(() => { sideChanged(); if (isActive() && !form && !lending) refresh(); });
    const near = () => store.nearLedger();
    const sideLink = active => available() && store.hasLedger() ? parts.sideLink({ action: 'ledger-open', active: active === 'ledger', icon: ICON, label: '台帳', count: near().length, countLabel: '期限の近いもの' }) : '';
    const find = id => store.ledger().find(item => item.id === id);
    const deadlineText = entry => `${entry.label} ${dateLabel(entry.day)}${entry.day < today() ? '（過ぎています）' : entry.day === today() ? '（今日）' : ''}`;

    // ---- 登録 ----------------------------------------------------------------
    function formMarkup() {
      const value = key => esc(form[key] ?? ''), input = (key, label, max, extra = '') => `<label>${label}<input name="${key}" maxlength="${max}" value="${value(key)}" ${extra}></label>`, asset = form.kind === 'asset';
      const person = `<label>担当（任意）<select name="person">${parts.options(esc, (people || []).map(item => [item.uid, item.name]).concat(form.person && !people?.some(item => item.uid === form.person.uid) ? [[form.person.uid, form.person.name]] : []), form.person?.uid || '', '決めない')}</select></label>`;
      return `<form class="project-form" data-ledger-form="item"><h2 style="margin:0">${form.id ? '内容を変える' : asset ? '機器・備品を足す' : '契約を足す'}</h2>${input('title', '名前', 80, `id="ledgerTitle" required placeholder="${asset ? '例：ノートパソコン' : '例：電子カルテの保守契約'}"`)}
<div class="project-pair">${asset ? `${input('number', '管理番号（任意）', 40)}${input('place', '置いている場所（任意）', 60)}` : `${input('partner', '契約の相手（任意）', 80)}${input('number', '契約番号（任意）', 40)}`}</div>
${asset ? `<div class="project-pair"><label>状態<select name="state">${parts.options(esc, Object.entries(core.STATES), form.state || 'use')}</select></label><label>保守や点検の期限（任意）${dateControl('check', form.check)}</label></div>`
    : `<div class="project-pair"><label>契約の終わりの日（任意）${dateControl('end', form.end)}</label><label>解約を申し出る期限（終わりの何日前か、任意）<input name="notice" type="number" min="0" max="730" step="1" inputmode="numeric" placeholder="例：90" value="${value('notice')}"></label></div><div class="routine-pick"><label><input type="checkbox" name="auto"${form.auto ? ' checked' : ''}>申し出がなければ自動で更新される</label></div>${input('amount', '金額（任意）', 40, 'placeholder="例：年額 120,000円"')}`}
${person}<label>${asset ? '説明書など' : '契約書'}の置き場所（任意）<input name="url" type="url" maxlength="500" placeholder="https://" value="${value('url')}"></label><label>メモ（任意）<textarea name="note" maxlength="1000" style="min-height:80px">${value('note')}</textarea></label>
<p class="project-note">${asset ? '保守の期限の14日前' : '申し出の期限と終わりの日の、それぞれ30日前'}から、この画面と左のメニューで知らせます。パスワードやライセンスキーは書かないでください。</p>${work.markup(esc)}<div class="project-actions"><button class="primary-button"${work.busy ? ' disabled' : ''}>保存</button><button type="button" class="secondary-button" data-action="ledger-cancel">やめる</button></div></form>`;
    }

    // ---- 一覧 ----------------------------------------------------------------
    function openMarkup(item) {
      const asset = item.kind === 'asset', edit = can(), id = `data-id="${esc(item.id)}"`, facts = [['管理番号', asset && item.number], ['契約番号', !asset && item.number], ['契約の相手', item.partner], ['置いている場所', item.place], ['貸している相手', item.state === 'lent' && item.holder], ['金額', item.amount], ['担当', item.person?.name], ...core.deadlines(item).map(entry => [entry.label, dateLabel(entry.day)])].filter(([, text]) => text);
      const lend = `<form class="project-form" data-ledger-form="lend"><div class="project-pair"><label>貸す相手<input id="ledgerHolder" name="holder" required maxlength="40" placeholder="例：総務課 佐藤"></label><label>返す予定の日（任意）${dateControl('back', '')}</label></div>${work.markup(esc)}<div class="project-actions"><button class="primary-button">貸し出す</button><button type="button" class="secondary-button" data-action="ledger-cancel">やめる</button></div></form>`;
      return `<li class="is-open"><div class="project-panel-head" style="margin:0"><h2>${esc(item.title)}</h2><button type="button" class="text-button" data-action="ledger-close">閉じる</button></div>${facts.length ? `<dl class="ledger-facts">${facts.map(([name, text]) => `<div><dt>${name}</dt><dd>${esc(text)}</dd></div>`).join('')}</dl>` : ''}${item.url ? `<p style="margin:0 0 10px"><a href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">${asset ? '説明書など' : '契約書'}の置き場所を開く</a></p>` : ''}${item.note ? `<p class="routine-text">${esc(item.note)}</p>` : ''}
${lending === item.id ? lend : edit ? `<div class="project-actions" style="margin-top:12px">${asset && item.state !== 'done' ? item.state === 'lent' ? `<button type="button" class="primary-button" data-action="ledger-back" ${id}>返却された</button>` : `<button type="button" class="secondary-button" data-action="ledger-lend" ${id}>貸し出す</button>` : ''}<button type="button" class="secondary-button" data-action="ledger-task" ${id} data-kind="${asset ? 'repair' : 'renew'}">${asset ? '故障・修理をタスクにする' : '更新の検討をタスクにする'}</button>${asset && getSnapshot().intake?.form?.enabled ? `<button type="button" class="secondary-button" data-action="ledger-label" ${id}>故障の連絡用ラベルを印刷</button>` : ''}<button type="button" class="secondary-button" data-action="ledger-edit" ${id}>変える</button><button type="button" class="text-button project-danger" data-action="ledger-remove" ${id}>削除</button></div>` : ''}</li>`;
    }
    function row(item) {
      if (form?.id === item.id) return `<li class="is-open">${formMarkup()}</li>`;
      if (opened === item.id) return openMarkup(item);
      const next = core.nextDeadline(item, today()), alert = core.isNear(item, today());
      return `<li><div><strong>${esc(item.title)}</strong>${item.number || item.partner ? `<small>${esc([item.partner, item.number].filter(Boolean).join('　'))}</small>` : ''}</div><div class="ledger-cell">${item.kind === 'asset' ? `${core.STATES[item.state] || ''}${item.state === 'lent' && item.holder ? `<small>${esc(item.holder)}</small>` : item.place ? `<small>${esc(item.place)}</small>` : ''}` : esc(item.amount || '')}</div><div class="ledger-cell${alert ? ' routine-near' : ''}">${next ? deadlineText(next) : ''}</div><button type="button" class="secondary-button" data-action="ledger-show" data-id="${esc(item.id)}" aria-label="${esc(item.title)}を開く">開く</button></li>`;
    }
    function listed() {
      const match = root.WorkBoardSearchText.matcher(words), day = item => core.nextDeadline(item, today())?.day || '9';
      return store.ledger().filter(item => item.kind === tab && match([item.title, item.number, item.partner, item.place, item.holder, item.note, item.person?.name, core.STATES[item.state]]))
        .sort((a, b) => core.isNear(b, today()) - core.isNear(a, today()) || (core.isNear(a, today()) ? day(a).localeCompare(day(b)) : 0) || (a.state === 'done') - (b.state === 'done') || a.title.localeCompare(b.title, 'ja'));
    }
    function rowsMarkup() {
      const list = listed();
      return `${list.slice(0, limit).map(row).join('') || `<li class="is-open"><p class="project-note">${words ? '当てはまるものはありません。' : tab === 'asset' ? '機器・備品はまだありません。' : '契約はまだありません。'}</p></li>`}${list.length > limit ? `<li class="is-open"><button type="button" class="secondary-button" data-action="ledger-more">さらに表示（残り${list.length - limit}件）</button></li>` : ''}`;
    }
    function render() {
      store.openLedger();
      const head = `<div class="page-heading"><div><h1>台帳</h1><p class="page-desc">機器の貸し出しと保守の期限、契約の更新の期限をまとめます。</p></div>${available() && can() && !form ? `<button type="button" class="primary-button" data-action="ledger-new">${icon('plus', 16)} ${tab === 'asset' ? '機器・備品を足す' : '契約を足す'}</button>` : ''}</div>`;
      if (!available() || !store.loaded('ledger')) return `${head}<section class="project-panel"><p class="project-note" role="status">${!available() ? 'この企業では使わない設定です。' : office.failed() ? '台帳を読めませんでした。画面を読み込み直してください。' : '読み込んでいます…'}</p></section>`;
      const count = kind => store.ledger().filter(item => item.kind === kind).length;
      return `${head}<div class="office-stack">${form && !form.id ? `<section class="project-panel">${formMarkup()}</section>` : ''}<nav class="project-tabs" aria-label="台帳の種類">${TABS.map(([id, label]) => `<button type="button" data-action="ledger-tab" data-value="${id}"${tab === id ? ' aria-current="page"' : ''}>${label} ${count(id)}</button>`).join('')}</nav>
<div><div class="ledger-tools"><input type="search" id="ledgerSearch" aria-label="台帳を探す" placeholder="名前、番号、場所、相手で探す" autocomplete="off" value="${esc(words)}"></div><ul class="ledger-list">${rowsMarkup()}</ul></div></div>`;
    }
    // 機器に貼るラベル。読み取ると、その機器の名前が入った受付フォームが開く。
    function printLabel(item) {
      const address = new URL(`request.html?${new URLSearchParams({ f: getSnapshot().intake.form.token, t: [item.number, item.title].filter(Boolean).join(' ').slice(0, 60) })}`, root.location.href.split(/[?#]/)[0]).href;
      root.WorkBoardPrintSheet.print({ label: '印刷用のラベル', title: esc(item.title), style: '@page{size:A4 portrait;margin:12mm}.label{display:flex;gap:5mm;align-items:center;width:92mm;border:.5pt dashed #777;padding:4mm}svg{width:28mm;height:28mm;flex:none}h1{font-size:12pt;margin:0 0 1mm;overflow-wrap:anywhere}p{margin:0;font-size:9pt;line-height:1.5}',
        body: `<div class="label">${root.WorkBoardQrCode.svg(address, '故障の連絡用のQRコード')}<div><h1>${esc(item.title)}</h1><p>${esc(item.number || '')}</p><p>故障や不具合は、読み取って連絡してください。</p></div></div>` });
    }

    // ---- 操作 ----------------------------------------------------------------
    const focus = selector => mount.querySelector(selector)?.focus({ preventScroll: true });
    async function openForm(next) {
      form = next; lending = ''; work.error = ''; refresh(); focus('#ledgerTitle');
      if (!people) { try { people = await office.people(office.here()); } catch (error) { console.warn('人の一覧を読めませんでした', error); } if (form && people) { refresh(); focus('#ledgerTitle'); } }
    }
    async function action(element) {
      const { action: name, id, value, kind } = element.dataset, item = find(id);
      // 書きかけのまま別の画面へ行って戻ったときは、続きから書けるようにする。やめるときは「やめる」を押してもらう。
      if (name === 'ledger-open' && (form || lending)) return openView('ledger');
      if (name === 'ledger-open') { opened = lending = ''; form = null; work.error = ''; limit = STEP; const first = near()[0]; if (first) tab = first.kind; return openView('ledger'); }
      if (name === 'ledger-tab') { tab = value; opened = lending = ''; form = null; limit = STEP; return refresh(); }
      if (name === 'ledger-more') { limit += STEP; return refresh(); }
      if (name === 'ledger-show') { opened = id; lending = ''; refresh(); return focus('[data-action="ledger-close"]'); }
      if (name === 'ledger-close') { const was = opened; opened = lending = ''; refresh(); return focus(`[data-action="ledger-show"][data-id="${was}"]`); }
      if (name === 'ledger-new') return openForm({ kind: tab, state: 'use' });
      if (name === 'ledger-edit') return openForm({ ...item, base: item });
      if (name === 'ledger-cancel') { form = null; lending = ''; work.error = ''; return refresh(); }
      if (name === 'ledger-lend') { lending = id; work.error = ''; refresh(); return focus('#ledgerHolder'); }
      if (name === 'ledger-back') { await work.run(() => store.saveLedger(item, { state: 'use', holder: null, back: null }), '返却を記録しました'); return refresh(); }
      if (name === 'ledger-label') return printLabel(item);
      if (name === 'ledger-task') {
        const next = core.nextDeadline(item, today()), about = [item.number && `番号：${item.number}`, item.place && `場所：${item.place}`, item.partner && `相手：${item.partner}`].filter(Boolean).join('\n');
        return newTask({ title: `${item.title}${kind === 'repair' ? 'の故障・修理' : 'の更新を検討する'}`.slice(0, 100), desc: `台帳：${item.title}${about ? `\n${about}` : ''}`, ...(kind === 'renew' && next && next.day >= today() ? { due: next.day } : {}), ...(item.person ? { assignee: item.person.name } : {}) });
      }
      if (name === 'ledger-remove') { if (root.confirm(`「${item.title}」を台帳から削除しますか？\n元に戻せません。${item.kind === 'asset' ? '使い終えただけのときは、「変える」で状態を「使用終了」にすると記録が残ります。' : ''}`) && await work.run(() => store.removeLedger(item), '台帳から削除しました')) opened = ''; return refresh(); }
    }
    const keep = box => { const values = Object.fromEntries(new FormData(box)), { person, ...rest } = values, chosen = people?.find(item => item.uid === person); form = { ...form, ...rest, auto: 'auto' in values, person: person ? chosen ? { uid: chosen.uid, name: chosen.name } : form.person : null }; };
    for (const type of ['input', 'change']) mount.addEventListener(type, event => {
      const box = event.target.closest?.('[data-ledger-form="item"]');
      if (box && form) return keep(box);
      if (event.target.id === 'ledgerSearch') { words = event.target.value; limit = STEP; const list = mount.querySelector('.ledger-list'); if (list) list.innerHTML = rowsMarkup(); }
    });
    mount.addEventListener('submit', async event => {
      const box = event.target.closest?.('[data-ledger-form]');
      if (!box) return;
      event.preventDefault(); event.stopImmediatePropagation();
      if (box.dataset.ledgerForm === 'lend') {
        const { holder, back } = Object.fromEntries(new FormData(box));
        if (holder.trim() && await work.run(() => store.saveLedger(find(lending), { state: 'lent', holder: holder.trim(), back: back || null }), '貸し出しを記録しました')) lending = '';
        return refresh();
      }
      keep(box);
      const text = key => String(form[key] ?? '').trim() || null, url = text('url'), notice = text('notice');
      work.error = !text('title') ? '名前を入力してください。' : url && !/^https?:\/\//i.test(url) ? '置き場所は、https:// から始まるリンクで入力してください。' : notice && (!/^\d+$/.test(notice) || Number(notice) > 730) ? '申し出の期限は、0から730までの日数で入力してください。' : notice && !form.end ? '申し出の期限を数えるために、契約の終わりの日を入力してください。' : '';
      if (!work.error) {
        const asset = form.kind === 'asset', change = { kind: form.kind, title: text('title'), number: text('number'), url, note: text('note'), person: form.person || null,
          ...(asset ? { place: text('place'), state: form.state || 'use', check: text('check'), ...(form.state === 'lent' ? {} : { holder: null, back: null }) } : { partner: text('partner'), end: text('end'), notice: notice ? Number(notice) : null, auto: form.auto || null, amount: text('amount') }) };
        const done = await work.run(() => store.saveLedger(form.base || null, change), '台帳を保存しました', result => result.error === 'refused' ? 'ほかの人が先に変えたか、権限がないため保存できませんでした。「やめる」で最新の内容を確かめてください。' : '');
        if (done) { tab = form.kind; form = null; opened = done.id; }
      }
      refresh();
    }, true);
    return Object.freeze({ render, action, sideLink, available, waiting: near });
  }
  root.WorkBoardOriginLedger = Object.freeze({ css, create, ICON });
})(window);
