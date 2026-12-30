// 「点検表」の画面。毎日・毎週・毎月の点検を、だれがいつ確かめたかまで残し、抜けた日を表と印刷で確かめる。
(function installOriginChecks(root) {
  'use strict';
  const store = root.WorkBoardOffice, core = root.WorkBoardOfficeCore;
  if (!store || root.WorkBoardOriginChecks) return;
  const LIST = '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 4H5v17h14V4h-2M8 3h8v3H8zM8.5 12l1.5 1.5 2.5-3M8.5 17l1.5 1.5 2.5-3M15 12h1M15 17h1"/></svg>';
  const css = `
.checks-list{list-style:none;margin:0;padding:0;border:1px solid var(--line);border-radius:12px;background:var(--paper);overflow:hidden}
.checks-list>li{display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px;padding:12px 16px;border-top:1px solid var(--line-soft)}
.checks-list>li:first-child{border-top:0}
.checks-list>li>div:first-child{flex:1 1 220px;min-width:0;overflow-wrap:anywhere}
.checks-list strong{display:block;font-size:15px;line-height:1.5}
.checks-list small{color:var(--muted);font-size:13px;line-height:1.6}
.checks-list .is-bad{color:var(--red);font-weight:700}
.checks-buttons{display:flex;flex-wrap:wrap;gap:8px}
.checks-note{display:flex;flex-wrap:wrap;gap:8px;flex:1 1 100%}
.checks-note input{flex:1 1 220px;min-height:44px;min-width:0;padding:8px 11px;border:1px solid var(--line);border-radius:9px;background:var(--bg);color:var(--ink);font:inherit;font-size:14px}
.checks-scroll{overflow:auto;max-height:min(70dvh,640px);border-top:1px solid var(--line);margin-top:12px}
.checks-table{border-collapse:separate;border-spacing:0;font-size:13px}
.checks-table th,.checks-table td{padding:6px 7px;border-bottom:1px solid var(--line-soft);background:var(--paper);text-align:center;white-space:nowrap}
.checks-table thead th{position:sticky;top:0;z-index:2;color:var(--ink-soft);font-variant-numeric:tabular-nums}
.checks-table th:first-child{position:sticky;left:0;z-index:1;text-align:left;white-space:normal;min-width:130px;max-width:220px;overflow-wrap:anywhere;font-weight:600}
.checks-table thead th:first-child{z-index:3}
.checks-table .is-missed{background:var(--warn-bg);color:var(--red);font-weight:700}
.checks-table .is-ng{color:var(--red);font-weight:700}
.checks-table button{min-width:32px;min-height:32px;padding:0 4px;border:0;border-radius:6px;background:transparent;color:inherit;font:inherit}
.checks-table button:hover{background:var(--hover)}
.checks-table th[aria-current=true] button{background:var(--accent-bg);color:var(--accent-dark);font-weight:700}
.checks-range{display:flex;align-items:center;gap:6px}`;
  const ERRORS = { refused: '保存できませんでした。ほかの人が先に記録したか、記録から24時間を過ぎています。', network: '保存できませんでした。通信を確認して、もう一度お試しください。' };
  const DAYS = '日月火水木金土';

  function create({ mount, esc, icon, notify, dateLabel, dateControl, holidayName, openView, refresh, sideChanged, isActive }) {
    // opened は開いている点検表。period は記録する回、shown は表に出す月（毎月の点検では年）。noting は「問題あり」の内容を書いている項目。
    let opened = '', period = '', shown = '', noting = null, form = null, error = '', busy = false;
    const isHoliday = day => Boolean(holidayName(day)), current = sheet => core.periodOf(sheet.cycle, store.today());
    const find = id => store.sheets().find(item => item.id === id);
    store.subscribe(() => { sideChanged(); if (isActive()) refresh(); });
    const label = (cycle, value) => cycle === 'month' ? `${Number(value.slice(0, 4))}年${Number(value.slice(5))}月` : cycle === 'week' ? `${dateLabel(value)}からの週` : dateLabel(value);
    const time = at => new Date(at).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

    function sideLink(activeView) {
      if (!store.uses('checks') || (!store.activeSheets().length && !store.canWrite(store.here()))) return '';
      const count = store.checksLeft(isHoliday);
      return `<button type="button" class="side-link" data-action="checks-open" ${activeView === 'checks' ? 'aria-current="page"' : ''}>${LIST}<span>点検表</span>${count ? `<small class="is-new" aria-label="終わっていない点検表${count}件">${count}</small>` : ''}</button>`;
    }

    // ---- 一覧と作成 ----------------------------------------------------------
    function formMarkup() {
      const sheet = form.id && find(form.id), value = key => esc(form[key] || '');
      return `<section class="project-panel"><h2>${sheet ? '点検表の内容を変える' : '点検表を作る'}</h2><form class="project-form" data-checks-form="sheet" style="margin-top:14px"><label>名前<input id="checksTitle" name="title" maxlength="60" required placeholder="例：サーバー室の点検" value="${value('title')}"></label>
${sheet ? `<p class="project-note">間隔：${core.CYCLES[sheet.cycle]}</p>` : `<div class="project-pair"><label>間隔<select id="checksCycle" name="cycle">${Object.entries(core.CYCLES).map(([id, name]) => `<option value="${id}"${form.cycle === id ? ' selected' : ''}>${name}</option>`).join('')}</select></label><label>始める日${dateControl('start', form.start, 'date', true)}</label></div>`}
<label>確かめる項目（1行に1つ、${core.LIMITS.items}個まで）<textarea id="checksLines" name="lines" required style="min-height:180px" placeholder="例：&#10;室温は25度以下か&#10;警告のランプは消えているか">${value('lines')}</textarea></label>
${sheet ? '<p class="project-note">変えた項目は、いまの回から使います。これまでの記録は、前の項目のまま残ります。</p>' : ''}${error ? `<p class="project-error" role="alert">${esc(error)}</p>` : ''}<div class="project-actions"><button class="primary-button"${busy ? ' disabled' : ''}>${sheet ? '保存' : '作る'}</button><button type="button" class="secondary-button" data-action="checks-cancel">やめる</button></div></form></section>`;
    }
    function row(sheet) {
      const now = current(sheet), sum = core.progress(sheet, now, store.recordsOf(sheet.id)[now]), rest = sheet.cycle === 'weekday' && !core.periods('weekday', now, now, isHoliday).length;
      const state = sheet.start > store.today() ? `${dateLabel(sheet.start)}から` : rest ? '今日は休みの日です' : sum.left ? `残り${sum.left}／${sum.total}項目` : '確認済み';
      return `<li><div><strong>${esc(sheet.title)}</strong><small>${core.CYCLES[sheet.cycle]}　${label(sheet.cycle, now)}：${state}${sum.bad ? `　<span class="is-bad">問題あり${sum.bad}件</span>` : ''}</small></div><button type="button" class="secondary-button" data-action="checks-show" data-id="${esc(sheet.id)}">開く</button></li>`;
    }
    function listMarkup() {
      const today = store.today(), active = store.activeSheets(), ended = store.sheets().filter(item => !active.includes(item));
      return `<div class="office-stack">${form ? formMarkup() : ''}${active.length ? `<ul class="checks-list">${active.map(row).join('')}</ul>` : form ? '' : `<section class="project-panel"><p class="project-note">点検表はまだありません。${store.canWrite(store.here()) ? '毎日の機器の確認や、月末の作業などを登録できます。' : ''}</p></section>`}
${ended.length ? `<details class="office-past" data-keep="ended"><summary>終えた点検表（${ended.length}件）</summary><ul class="checks-list">${ended.map(sheet => `<li><div><strong>${esc(sheet.title)}</strong><small>${dateLabel(sheet.stopped <= today ? sheet.stopped : today)}まで</small></div><button type="button" class="secondary-button" data-action="checks-show" data-id="${esc(sheet.id)}">記録を見る</button></li>`).join('')}</ul></details>` : ''}</div>`;
    }

    // ---- 1つの点検表 ----------------------------------------------------------
    const bounds = sheet => sheet.cycle === 'month' ? [`${shown}-01-01`, `${shown}-12-31`] : [`${shown}-01`, core.lastDay('month', shown)];
    function open(id) {
      const sheet = find(id);
      opened = id; period = current(sheet); noting = null; form = null; error = '';
      if (sheet.stopped && sheet.stopped < store.today()) period = core.periodOf(sheet.cycle, sheet.stopped);
      setShown(sheet, period.slice(0, sheet.cycle === 'month' ? 4 : 7));
    }
    function setShown(sheet, value) {
      shown = value;
      const [from, to] = bounds(sheet);
      store.showRange(sheet.id, core.periodOf(sheet.cycle, from), sheet.cycle === 'month' ? to.slice(0, 7) : to);
    }
    function lineMarkup(sheet, item) {
      const record = store.recordsOf(sheet.id)[period]?.[item.id], id = `data-id="${esc(item.id)}"`, mine = record?.uid === store.uid() && Date.now() - record.at < core.DAY, can = store.canCheck();
      if (noting?.id === item.id) return `<li><div><strong>${esc(item.text)}</strong></div><form class="checks-note" data-checks-form="note"><input id="checksNote" name="note" maxlength="${core.LIMITS.noteText}" required aria-label="問題の内容" placeholder="どんな問題があったか" value="${esc(noting.note)}"><button class="primary-button">記録</button><button type="button" class="secondary-button" data-action="checks-note-cancel">やめる</button></form></li>`;
      if (record) return `<li><div><strong>${esc(item.text)}</strong><small>${record.result === 'ng' ? '<span class="is-bad">問題あり</span>' : '問題なし'}　${esc(record.by)}　${time(record.at)}${record.note ? `　${esc(record.note)}` : ''}</small></div>${mine && can ? `<button type="button" class="text-button" data-action="checks-undo" ${id}>取り消す</button>` : ''}</li>`;
      return `<li><div><strong>${esc(item.text)}</strong><small>まだ確かめていません</small></div>${can ? `<div class="checks-buttons"><button type="button" class="secondary-button" data-action="checks-ok" ${id}>${icon('check', 16)} 問題なし</button><button type="button" class="text-button" data-action="checks-ng" ${id}>問題あり</button></div>` : ''}</li>`;
    }
    const MARK = { ok: '○', ng: '△', missed: '抜け', open: '・', none: '' }, WORD = { ok: '問題なし', ng: '問題あり', missed: '抜け', open: 'まだ', none: '対象外' };
    const head = (cycle, value) => cycle === 'month' ? `${Number(value.slice(5))}月` : cycle === 'week' ? `${Number(value.slice(5, 7))}/${Number(value.slice(8))}〜` : String(Number(value.slice(8)));
    const viewOf = sheet => { const [from, to] = bounds(sheet); return core.table(sheet, store.recordsOf(sheet.id), from, to, store.today(), isHoliday); };
    const rangeName = sheet => sheet.cycle === 'month' ? `${shown}年` : `${Number(shown.slice(0, 4))}年${Number(shown.slice(5))}月`;
    function tableMarkup(sheet) {
      const { columns, lines, missed } = viewOf(sheet), now = sheet.cycle === 'month' ? store.today().slice(0, 4) : store.today().slice(0, 7);
      return `<section class="project-panel"><div class="project-panel-head" style="margin:0"><h2>${rangeName(sheet)}の記録</h2><div class="checks-range"><button type="button" class="secondary-button" data-action="checks-range" data-value="-1">${icon('left', 16)} 前へ</button><button type="button" class="secondary-button" data-action="checks-range" data-value="1"${shown >= now ? ' disabled' : ''}>次へ ${icon('right', 16)}</button><button type="button" class="secondary-button" data-action="checks-print"${lines.length ? '' : ' disabled'}>印刷</button></div></div>
<p class="project-note" style="margin-top:8px">${missed.length ? `抜けが${missed.length}回あります。日付を押すと、その回を後から記録できます。後から付けた記録には「後」と出ます。` : columns.length ? '抜けはありません。' : 'この期間の点検はありません。'}　○ 問題なし　△ 問題あり</p>
${lines.length ? `<div class="checks-scroll" tabindex="0" role="region" aria-label="点検の記録の表" data-origin-scroll-key="checks-table"><table class="checks-table"><thead><tr><th scope="col">項目</th>${columns.map(value => `<th scope="col"${value === period ? ' aria-current="true"' : ''}><button type="button" data-action="checks-period" data-value="${value}" aria-label="${esc(label(sheet.cycle, value))}を開く">${head(sheet.cycle, value)}</button></th>`).join('')}</tr></thead>
<tbody>${lines.map(({ item, cells }) => `<tr><th scope="row">${esc(item.text)}</th>${cells.map(cell => `<td class="${{ missed: 'is-missed', ng: 'is-ng' }[cell.state] || ''}" title="${esc(cell.record ? `${WORD[cell.state]}　${cell.record.by}　${time(cell.record.at)}${cell.record.note ? `　${cell.record.note}` : ''}` : WORD[cell.state])}">${MARK[cell.state]}${cell.late ? '<small>後</small>' : ''}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : ''}</section>`;
    }
    function sheetMarkup(sheet) {
      const items = core.itemsIn(sheet, period), manage = store.canWrite(store.here()), ended = Boolean(sheet.stopped && sheet.stopped < store.today()), started = sheet.start <= store.today();
      return `<div class="office-stack">${form ? formMarkup() : ''}<section><div class="project-panel-head"><h2>${esc(label(sheet.cycle, period))}${period === current(sheet) && !ended ? `（${{ week: '今週', month: '今月' }[sheet.cycle] || '今日'}）` : ''}</h2>${period === current(sheet) || ended ? '' : `<button type="button" class="secondary-button" data-action="checks-period" data-value="${current(sheet)}">いまの回に戻る</button>`}</div>
${started ? `<ul class="checks-list">${items.map(item => lineMarkup(sheet, item)).join('') || '<li><div><small>この回に確かめる項目はありません。</small></div></li>'}</ul>` : `<p class="project-note">${dateLabel(sheet.start)}から始まります。</p>`}</section>${tableMarkup(sheet)}
${manage && !form ? `<div class="project-actions"><button type="button" class="secondary-button" data-action="checks-edit">内容を変える</button><button type="button" class="text-button" data-action="checks-stop">${sheet.stopped ? '再開する' : 'この点検を終える'}</button><button type="button" class="text-button project-danger" data-action="checks-delete">削除</button></div>` : ''}</div>`;
    }
    function render() {
      const sheet = opened && find(opened), manage = store.enabled() && store.canWrite(store.here());
      const heading = sheet ? `<div class="page-heading"><div><button type="button" class="text-button" data-action="checks-back">${icon('left', 16)} 点検表の一覧</button><h1>${esc(sheet.title)}</h1><p class="page-desc">${core.CYCLES[sheet.cycle]}　記録は、付けた人が24時間以内に取り消せます。その後は変えられません。</p></div></div>`
        : `<div class="page-heading"><div><h1>点検表</h1><p class="page-desc">毎日や毎月の点検を、だれがいつ確かめたかまで残します。</p></div>${manage && !form ? `<button type="button" class="primary-button" data-action="checks-new">${icon('plus', 16)} 点検表を作る</button>` : ''}</div>`;
      if (!store.uses('checks') || !store.loaded('checks')) return `${heading}<section class="project-panel"><p class="project-note" role="status">${!store.enabled() || !store.uses('checks') ? store.enabled() ? 'この企業では使わない設定です。' : '点検表は、共同データに接続しているときに使えます。' : store.failed() ? '点検表を読めませんでした。通信を確認して、画面を読み込み直してください。' : '読み込んでいます…'}</p></section>`;
      return heading + (sheet ? sheetMarkup(sheet) : listMarkup());
    }

    // 1枚に、項目と回の表、問題のあった記録を並べる。欄には確かめた人の名前を出す。
    function print(sheet) {
      const { columns, lines, missed } = viewOf(sheet), notes = lines.flatMap(({ item, cells }) => cells.map((cell, at) => ({ item, cell, period: columns[at] }))).filter(entry => entry.cell.state === 'ng');
      root.WorkBoardPrintSheet.print({ label: '印刷用の点検表', title: esc(`${sheet.title} ${rangeName(sheet)}`),
        style: '@page{size:A4 landscape;margin:10mm}h1{font-size:15pt;margin:0}p{margin:1mm 0 3mm}table{border-collapse:collapse;width:100%;table-layout:fixed;font-size:7.5pt}th,td{border:.5pt solid #555;padding:1mm .5mm;text-align:center;overflow-wrap:anywhere;line-height:1.3}th:first-child{width:42mm;text-align:left;padding-left:1.5mm}.missed{background:#ddd;font-weight:700}h2{font-size:11pt;margin:5mm 0 1mm}li{font-size:9pt}',
        body: `<h1>${esc(sheet.title)}　${rangeName(sheet)}</h1><p>${esc(store.placeName(store.here()))}　${core.CYCLES[sheet.cycle]}　抜け：${missed.length}回</p><table><thead><tr><th>項目</th>${columns.map(value => `<th>${head(sheet.cycle, value)}${['day', 'weekday'].includes(sheet.cycle) ? `<br>${DAYS[new Date(`${value}T00:00:00`).getDay()]}` : ''}</th>`).join('')}</tr></thead><tbody>${lines.map(({ item, cells }) => `<tr><th>${esc(item.text)}</th>${cells.map(cell => `<td class="${cell.state === 'missed' ? 'missed' : ''}">${MARK[cell.state]}${cell.record ? `<br>${esc(cell.record.by)}` : ''}${cell.late ? '<br>後' : ''}</td>`).join('')}</tr>`).join('')}</tbody></table>
${notes.length ? `<h2>問題のあった記録</h2><ul>${notes.map(({ item, cell, period: at }) => `<li>${esc(label(sheet.cycle, at))}　${esc(item.text)}：${esc(cell.record.note || '')}（${esc(cell.record.by)}）</li>`).join('')}</ul>` : ''}<p style="margin-top:3mm">○ 問題なし　△ 問題あり　後：その回が終わったあとに付けた記録</p>` });
    }

    // ---- 操作 ----------------------------------------------------------------
    const focus = selector => mount.querySelector(selector)?.focus({ preventScroll: true });
    async function run(work, done) {
      if (busy) return null;
      busy = true; error = '';
      const result = await work();
      busy = false;
      if (result.ok) { if (done) notify(done); } else { error = ERRORS[result.error]; notify(error, true); }
      return result.ok ? result : null;
    }
    async function action(element) {
      const { action: name, id, value } = element.dataset, sheet = find(opened);
      // 書きかけのまま別の画面へ行って戻ったときは、続きから書けるようにする。やめるときは「やめる」を押してもらう。
      if (name === 'checks-open' && form) return openView('checks');
      if (name === 'checks-open' || name === 'checks-back') { opened = ''; form = null; error = ''; return openView('checks'); }
      if (name === 'checks-show') { open(id); return openView('checks'); }
      if (name === 'checks-new') { form = { cycle: 'weekday', start: store.today() }; error = ''; refresh(); return focus('#checksTitle'); }
      if (name === 'checks-edit') { form = { id: sheet.id, title: sheet.title, lines: core.itemsOf(sheet).filter(item => !item.ended).map(item => item.text).join('\n') }; error = ''; refresh(); mount.querySelector('[data-checks-form]')?.scrollIntoView({ block: 'center' }); return focus('#checksTitle'); }
      if (name === 'checks-cancel') { form = null; error = ''; return refresh(); }
      if (name === 'checks-period') { period = value; noting = null; if (value.slice(0, shown.length) !== shown) setShown(sheet, value.slice(0, shown.length)); refresh(); return window.scrollTo({ top: 0, behavior: 'instant' }); }
      if (name === 'checks-range') { const at = new Date(Number(shown.slice(0, 4)) + (shown.length === 4 ? Number(value) : 0), shown.length === 4 ? 0 : Number(shown.slice(5)) - 1 + Number(value), 1); setShown(sheet, core.textOf(at).slice(0, shown.length)); return refresh(); }
      if (name === 'checks-print') return print(sheet);
      if (name === 'checks-ok') { await run(() => store.mark(sheet, period, [id], { result: 'ok' })); refresh(); return focus('[data-action="checks-ok"]'); }
      if (name === 'checks-ng') { noting = { id, note: '' }; refresh(); return focus('#checksNote'); }
      if (name === 'checks-note-cancel') { noting = null; return refresh(); }
      if (name === 'checks-undo') { await run(() => store.mark(sheet, period, [id], null), '記録を取り消しました'); return refresh(); }
      if (name === 'checks-stop') { if (sheet.stopped || root.confirm(`「${sheet.title}」を終えますか？\n今日の分までを残し、明日からは出なくなります。いつでも再開できます。`)) { await run(() => store.stopSheet(sheet, !sheet.stopped), sheet.stopped ? '点検を再開しました' : '点検を終えました'); refresh(); } return; }
      if (name === 'checks-delete') { if (root.confirm(`「${sheet.title}」を削除しますか？\n記録が1件でもある点検表は削除できません。`)) { if (await run(async () => { const result = await store.removeSheet(sheet); if (result.error === 'refused') { notify('記録があるため、削除できません。使わないときは「この点検を終える」を選んでください。', true); return { ok: true, kept: true }; } return result; }) && !find(sheet.id)) opened = ''; refresh(); } }
    }
    mount.addEventListener('input', event => {
      const box = event.target.closest?.('[data-checks-form]');
      if (box?.dataset.checksForm === 'note' && noting) noting.note = event.target.value;
      else if (box && form) form = { ...form, ...Object.fromEntries(new FormData(box)) };
    });
    mount.addEventListener('submit', async event => {
      const box = event.target.closest?.('[data-checks-form]');
      if (!box) return;
      event.preventDefault(); event.stopImmediatePropagation();
      if (box.dataset.checksForm === 'note') {
        const note = noting.note.trim(), id = noting.id;
        if (note && await run(() => store.mark(find(opened), period, [id], { result: 'ng', note }), '記録しました')) noting = null;
        return refresh();
      }
      form = { ...form, ...Object.fromEntries(new FormData(box)) };
      const lines = form.lines.split(/\r?\n/).map(line => line.trim()).filter(Boolean), title = form.title.trim(), sheet = form.id ? find(form.id) : null;
      error = !title ? '名前を入力してください。' : !lines.length ? '確かめる項目を入力してください。' : lines.length > core.LIMITS.items || lines.some(line => line.length > core.LIMITS.itemText) ? `項目は${core.LIMITS.items}個まで、1つ${core.LIMITS.itemText}文字以内にしてください。` : !sheet && !form.start ? '始める日を入力してください。' : '';
      if (!error && await run(() => store.saveSheet(sheet, { title, cycle: form.cycle, start: form.start, lines }), sheet ? '点検表を保存しました' : '点検表を作りました')) form = null;
      refresh();
    }, true);
    return Object.freeze({ render, action, sideLink });
  }
  root.WorkBoardOriginChecks = Object.freeze({ css, create });
})(window);
