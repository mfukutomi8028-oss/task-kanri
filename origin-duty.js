// 「当番表」の画面。電話当番や土曜当番を割り当て、都合が悪いときは本人どうしで交代する。勤怠や給与の計算はしない。
(function installOriginDuty(root) {
  'use strict';
  const office = root.WorkBoardOffice, store = root.WorkBoardRoutine, core = root.WorkBoardRoutineCore, base = root.WorkBoardOfficeCore, parts = root.WorkBoardOriginRoutineParts;
  if (!store || !parts || root.WorkBoardOriginDuty) return;
  const ICON = parts.glyph('<circle cx="8.500" cy="8" r="3"/><path d="M3 19c0-3 2.300-5 5.500-5M13 15h7l-2.200-2.200M20 18h-7l2.200 2.200"/>');
  const PEOPLE = 60;
  const css = `
.duty-table{width:100%;border-collapse:collapse;font-size:14px}
.duty-table th,.duty-table td{padding:8px 10px;border-bottom:1px solid var(--line-soft);text-align:left;vertical-align:middle}
.duty-table th{font-weight:600;white-space:nowrap}
.duty-table tr.is-now{background:var(--accent-bg)}
.duty-table tr.is-mine td:nth-child(2){font-weight:700}
.duty-table select{min-height:40px;width:min(100%,220px);padding:6px 9px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--ink);font:inherit}
.duty-table small{display:block;color:var(--muted);font-size:12px;line-height:1.6}
.duty-order{list-style:none;margin:0;padding:0;border:1px solid var(--line);border-radius:9px}
.duty-order li{display:flex;align-items:center;gap:8px;min-height:44px;padding:2px 10px;border-top:1px solid var(--line-soft);font-size:14px}
.duty-order li:first-child{border-top:0}
.duty-order span{flex:1;min-width:0;overflow-wrap:anywhere}
.duty-now{margin:0 0 14px;padding:0;list-style:none;border:1px solid var(--line);border-radius:12px;background:var(--paper)}
.duty-now li{display:flex;flex-wrap:wrap;align-items:center;gap:6px 14px;padding:9px 16px;border-top:1px solid var(--line-soft);font-size:14px}
.duty-now li:first-child{border-top:0}
.duty-now div{flex:1 1 220px;min-width:0;overflow-wrap:anywhere}`;

  function create({ mount, esc, icon, notify, dateLabel, holidayName, openView, refresh, sideChanged, isActive }) {
    // opened は開いている当番表、month は表に出す月（1か月ごとの当番では年）。swap は交代を頼む回。
    let opened = '', month = '', form = null, swap = null, people = null;
    const work = parts.runner(notify), isHoliday = day => Boolean(holidayName(day)), today = () => office.today();
    const find = id => store.duties().find(item => item.id === id), available = () => office.uses('duty');
    const can = () => office.canWrite(office.here());
    // 描き直すのは、入力の途中でないときだけ。
    store.subscribe(() => { sideChanged(); if (isActive() && !form && !swap) refresh(); });
    const sideLink = active => available() && store.activeDuties().length ? parts.sideLink({ action: 'duty-open', active: active === 'duty', icon: ICON, label: '当番表', count: store.asked().length, countLabel: '頼まれている交代' }) : '';

    const label = (cycle, period) => cycle === 'month' ? `${Number(period.slice(0, 4))}年${Number(period.slice(5))}月` : cycle === 'week' ? `${dateLabel(period)}から1週間` : `${dateLabel(period)}${holidayName(period) ? '祝日' : ''}`;
    const range = sheet => sheet.cycle === 'month' ? [`${month}-01-01`, `${month}-12-31`] : [`${month}-01`, base.lastDay('month', month)];
    const rows = sheet => core.dutyPeriods(sheet.cycle, ...range(sheet), isHoliday);
    // 順番で埋めるのは、これからの回だけ。過ぎた日に、していない当番を残さない。
    const open = sheet => rows(sheet).filter(period => period >= core.dutyPeriod(sheet.cycle, today()));
    const nowOf = sheet => { const period = core.dutyPeriod(sheet.cycle, today()); return core.dutyPeriods(sheet.cycle, today(), today(), isHoliday).length ? period : ''; };

    // 「今日」の画面に出す、今日の当番と、自分に頼まれている交代。
    function banner() {
      const lines = store.activeDuties().map(sheet => ({ sheet, turn: store.turnsOf(sheet.id)[nowOf(sheet)] })).filter(item => item.turn);
      const asked = store.asked();
      if (!lines.length && !asked.length) return '';
      return `<ul class="duty-now" aria-label="今日の当番">${lines.map(({ sheet, turn }) => `<li><div>${esc(sheet.title)}：<strong>${esc(turn.name)}</strong>${turn.uid === office.uid() ? '（あなた）' : ''}</div><button type="button" class="text-button" data-action="duty-show" data-id="${esc(sheet.id)}" aria-label="${esc(sheet.title)}の当番表を開く">当番表</button></li>`).join('')}${asked.map(askedRow).join('')}</ul>`;
    }
    const askedRow = item => `<li><div><strong>${esc(item.fromName)}さんから交代の依頼</strong>　${esc(item.sheet.title)}　${label(item.sheet.cycle, item.period)}${item.note ? `　${esc(item.note)}` : ''}</div><button type="button" class="primary-button" data-action="duty-take" data-id="${esc(item.sheet.id)}" data-value="${item.period}">引き受ける</button><button type="button" class="secondary-button" data-action="duty-swap-end" data-id="${esc(item.sheet.id)}" data-value="${item.period}" data-kind="refuse">断る</button></li>`;

    function formMarkup() {
      const chosen = form.people, rest = (people || []).filter(person => !chosen.some(item => item.uid === person.uid)), place = (n, step) => `data-value="${n}" data-kind="${step}"`;
      return `<section class="project-panel"><h2>${form.id ? '当番表の内容を変える' : '当番表を作る'}</h2><form class="project-form" data-duty-form="sheet" style="margin-top:12px"><label>名前<input id="dutyTitle" name="title" required maxlength="60" placeholder="例：電話当番" value="${esc(form.title)}"></label>${form.id ? `<p class="project-note">間隔：${core.DUTY_CYCLES[form.cycle]}</p>` : `<label>間隔<select name="cycle">${parts.options(esc, Object.entries(core.DUTY_CYCLES), form.cycle)}</select></label>`}
<div><strong style="font-size:13px">当番をする人（回す順）</strong>${chosen.length ? `<ol class="duty-order" style="margin-top:6px">${chosen.map((person, n) => `<li><span>${n + 1}. ${esc(person.name)}</span><button type="button" class="text-button" data-action="duty-order" ${place(n, 'up')} aria-label="${esc(person.name)}を前へ"${n ? '' : ' disabled'}>前へ</button><button type="button" class="text-button" data-action="duty-order" ${place(n, 'out')} aria-label="${esc(person.name)}を外す">外す</button></li>`).join('')}</ol>` : '<p class="project-note">まだ選んでいません。</p>'}</div>
<label>人を足す<select id="dutyPerson" name="add">${parts.options(esc, rest.map(person => [person.uid, person.name]), '', people ? rest.length ? '選んでください' : '全員を選びました' : '読み込んでいます…')}</select></label>${people && rest.length > 1 ? '<div class="project-actions"><button type="button" class="text-button" data-action="duty-all">残りの全員を足す</button></div>' : ''}
<label>決めごと（任意）<textarea name="note" maxlength="500" style="min-height:70px" placeholder="例：朝8時30分から。昼は次の順番の人が代わります">${esc(form.note)}</textarea></label>${work.markup(esc)}<div class="project-actions"><button class="primary-button"${work.busy ? ' disabled' : ''}>${form.id ? '保存' : '作る'}</button><button type="button" class="secondary-button" data-action="duty-cancel">やめる</button></div></form></section>`;
    }
    function listMarkup() {
      const active = store.activeDuties(), ended = store.duties().filter(item => item.stopped), row = sheet => { const turn = store.turnsOf(sheet.id)[nowOf(sheet)]; return `<li><div><strong>${esc(sheet.title)}</strong><small>${core.DUTY_CYCLES[sheet.cycle]}　${sheet.stopped ? '終えた当番表' : nowOf(sheet) ? `今日：${turn ? esc(turn.name) : '決まっていません'}` : '今日は当番のない日です'}</small></div><button type="button" class="secondary-button" data-action="duty-show" data-id="${esc(sheet.id)}" aria-label="${esc(sheet.title)}を開く">開く</button></li>`; };
      return `<div class="office-stack">${form ? formMarkup() : ''}${store.asked().length ? `<ul class="duty-now" aria-label="頼まれている交代">${store.asked().map(askedRow).join('')}</ul>` : ''}${active.length ? `<ul class="checks-list">${active.map(row).join('')}</ul>` : form ? '' : `<section class="project-panel"><p class="project-note">当番表はまだありません。${can() ? '電話当番や土曜当番、鍵の当番などを登録できます。' : ''}</p></section>`}${ended.length ? `<details class="office-past" data-keep="duty-ended"><summary>終えた当番表（${ended.length}件）</summary><ul class="checks-list">${ended.map(row).join('')}</ul></details>` : ''}</div>`;
    }
    function sheetMarkup(sheet) {
      const turns = store.turnsOf(sheet.id), swaps = store.swapsOf(sheet.id), list = rows(sheet), now = nowOf(sheet), edit = can() && !sheet.stopped, empty = open(sheet).filter(period => !turns[period]).length;
      const others = sheet.people.filter(person => person.uid !== office.uid());
      const line = period => {
        const turn = turns[period], asked = swaps[period], mine = turn?.uid === office.uid(), past = period < now || (!now && period < today()), names = sheet.people.map(person => [person.uid, person.name]);
        if (turn && !names.some(([uid]) => uid === turn.uid)) names.push([turn.uid, turn.name]);
        const cell = edit ? `<select data-duty-turn="${period}" aria-label="${label(sheet.cycle, period)}の当番">${parts.options(esc, names, turn?.uid || '', '決まっていません')}</select>` : turn ? esc(turn.name) : '<small>決まっていません</small>';
        const state = asked ? `<small>${esc(asked.toName)}さんへ交代を依頼中</small>${asked.from === office.uid() || edit ? `<button type="button" class="text-button" data-action="duty-swap-end" data-id="${esc(sheet.id)}" data-value="${period}">依頼を取り消す</button>` : ''}`
          : swap === period ? `<form class="routine-row" data-duty-form="swap"><select id="dutySwap" name="to" required aria-label="交代を頼む人">${parts.options(esc, others.map(person => [person.uid, person.name]), '', '頼む人')}</select><button class="primary-button">頼む</button><button type="button" class="secondary-button" data-action="duty-cancel">やめる</button></form>`
            : mine && !past && !sheet.stopped && office.canSend() && others.length ? `<button type="button" class="text-button" data-action="duty-swap" data-value="${period}" aria-label="${label(sheet.cycle, period)}の交代を頼む">交代を頼む</button>` : '';
        return `<tr class="${period === now ? 'is-now' : ''}${mine ? ' is-mine' : ''}"><th scope="row">${label(sheet.cycle, period)}${period === now ? '<small>いまの当番</small>' : ''}</th><td>${cell}</td><td>${state}</td></tr>`;
      };
      const title = sheet.cycle === 'month' ? `${month}年` : `${Number(month.slice(0, 4))}年${Number(month.slice(5))}月`;
      return `<div class="office-stack">${form ? formMarkup() : ''}${sheet.note ? `<section class="project-panel"><p class="routine-text">${esc(sheet.note)}</p></section>` : ''}<section class="project-panel"><div class="project-panel-head" style="margin:0"><h2>${title}</h2><div class="routine-row"><button type="button" class="secondary-button" data-action="duty-range" data-value="-1">${icon('left', 16)} 前へ</button><button type="button" class="secondary-button" data-action="duty-range" data-value="1">次へ ${icon('right', 16)}</button><button type="button" class="secondary-button" data-action="duty-print"${list.length ? '' : ' disabled'}>印刷</button></div></div>
${edit ? `<div class="project-actions" style="margin:10px 0"><button type="button" class="${empty ? 'primary-button' : 'secondary-button'}" data-action="duty-fill"${empty && sheet.people.length ? '' : ' disabled'}>空いている${empty}回を順番で埋める</button></div>` : ''}<table class="duty-table"><thead><tr><th scope="col">${sheet.cycle === 'week' ? '週' : sheet.cycle === 'month' ? '月' : '日'}</th><th scope="col">当番</th><th scope="col">交代</th></tr></thead><tbody>${list.map(line).join('') || '<tr><td colspan="3">この期間に当番の日はありません。</td></tr>'}</tbody></table></section>
${can() && !form ? `<div class="project-actions"><button type="button" class="secondary-button" data-action="duty-edit">内容を変える</button><button type="button" class="text-button" data-action="duty-stop">${sheet.stopped ? '再開する' : 'この当番表を終える'}</button><button type="button" class="text-button project-danger" data-action="duty-remove">削除</button></div>` : ''}</div>`;
    }
    function render() {
      const sheet = opened && find(opened);
      if (sheet) { month ||= today().slice(0, sheet.cycle === 'month' ? 4 : 7); store.showDuties(...range(sheet)); }
      const heading = sheet ? `<div class="page-heading"><div><button type="button" class="text-button" data-action="duty-back">${icon('left', 16)} 当番表の一覧</button><h1>${esc(sheet.title)}</h1><p class="page-desc">${core.DUTY_CYCLES[sheet.cycle]}　交代は、頼まれた人が引き受けると入れ替わります。</p></div></div>`
        : `<div class="page-heading"><div><h1>当番表</h1><p class="page-desc">電話当番や土曜当番を割り当て、都合が悪いときは交代を頼めます。</p></div>${available() && can() && !form ? `<button type="button" class="primary-button" data-action="duty-new">${icon('plus', 16)} 当番表を作る</button>` : ''}</div>`;
      if (!available() || !store.loaded('duty')) return `${heading}<section class="project-panel"><p class="project-note" role="status">${!available() ? 'この企業では使わない設定です。' : office.failed() ? '当番表を読めませんでした。画面を読み込み直してください。' : '読み込んでいます…'}</p></section>`;
      return heading + (sheet ? sheetMarkup(sheet) : listMarkup());
    }
    function print(sheet) {
      const turns = store.turnsOf(sheet.id), list = rows(sheet);
      root.WorkBoardPrintSheet.print({ label: '印刷用の当番表', title: esc(sheet.title), style: '@page{size:A4 portrait;margin:14mm}h1{font-size:16pt;margin:0 0 2mm}p{margin:0 0 4mm;font-size:10pt;white-space:pre-wrap}table{border-collapse:collapse;width:100%;font-size:11pt}th,td{border:.5pt solid #555;padding:1.4mm 3mm;text-align:left}th{width:46%}',
        body: `<h1>${esc(sheet.title)}　${sheet.cycle === 'month' ? `${month}年` : `${Number(month.slice(0, 4))}年${Number(month.slice(5))}月`}</h1>${sheet.note ? `<p>${esc(sheet.note)}</p>` : ''}<table>${list.map(period => `<tr><th>${label(sheet.cycle, period)}</th><td>${esc(turns[period]?.name || '')}</td></tr>`).join('')}</table>` });
    }

    const focus = selector => mount.querySelector(selector)?.focus({ preventScroll: true });
    async function openForm(next) {
      form = next; work.error = ''; refresh(); focus('#dutyTitle');
      try { people = await office.people(office.here()); } catch (error) { console.warn('人の一覧を読めませんでした', error); people = []; }
      if (form) { refresh(); focus('#dutyTitle'); }
    }
    const show = id => { opened = id; month = ''; form = swap = null; work.error = ''; };
    async function action(element) {
      const { action: name, id, value, kind } = element.dataset, sheet = find(opened);
      // 書きかけのまま別の画面へ行って戻ったときは、続きから書けるようにする。やめるときは「やめる」を押してもらう。
      if (name === 'duty-open' && (form || swap)) return openView('duty');
      if (name === 'duty-open' || name === 'duty-back') { show(''); return openView('duty'); }
      if (name === 'duty-show') { show(id); return openView('duty'); }
      if (name === 'duty-new') return openForm({ title: '', cycle: 'weekday', people: [], note: '' });
      if (name === 'duty-edit') return openForm({ id: sheet.id, title: sheet.title, cycle: sheet.cycle, people: sheet.people, note: sheet.note || '' });
      if (name === 'duty-cancel') { form = swap = null; work.error = ''; return refresh(); }
      if (name === 'duty-all') { form.people = [...form.people, ...people.filter(person => !form.people.some(item => item.uid === person.uid))].slice(0, PEOPLE); refresh(); return focus('#dutyPerson'); }
      if (name === 'duty-order') { const n = Number(value), list = [...form.people]; if (kind === 'out') list.splice(n, 1); else list.splice(n - 1, 0, ...list.splice(n, 1)); form.people = list; refresh(); return focus(`[data-action="duty-order"][data-value="${Math.max(0, kind === 'out' ? n : n - 1)}"][data-kind="out"]`); }
      if (name === 'duty-range') { const at = new Date(Number(month.slice(0, 4)) + (month.length === 4 ? Number(value) : 0), month.length === 4 ? 0 : Number(month.slice(5)) - 1 + Number(value), 1); month = base.textOf(at).slice(0, month.length); swap = null; return refresh(); }
      if (name === 'duty-print') return print(sheet);
      if (name === 'duty-fill') {
        const list = open(sheet), turns = store.turnsOf(sheet.id);
        if (await work.run(async () => { let before = ''; try { before = await store.lastBefore(sheet.id, list[0]); } catch (error) { console.warn(error); return { ok: false, error: 'network' }; } return store.setTurns(sheet.id, core.fill(list, sheet.people, turns, before)); }, '順番で埋めました')) work.error = '';
        return refresh();
      }
      if (name === 'duty-swap') { swap = value; refresh(); return focus('#dutySwap'); }
      if (name === 'duty-swap-end') { await work.run(() => store.endSwap(id, value), kind === 'refuse' ? '交代の依頼を断りました' : '交代の依頼を取り消しました'); return refresh(); }
      if (name === 'duty-take') { await work.run(() => store.takeSwap(id, value), '当番を引き受けました'); return refresh(); }
      if (name === 'duty-stop') { if (sheet.stopped || root.confirm(`「${sheet.title}」を終えますか？\n割り当ては残り、いつでも再開できます。`)) await work.run(() => store.stopDuty(sheet, !sheet.stopped), sheet.stopped ? '当番表を再開しました' : '当番表を終えました'); return refresh(); }
      if (name === 'duty-remove') { if (root.confirm(`「${sheet.title}」を、これまでの割り当てごと削除しますか？\n元に戻せません。`) && await work.run(() => store.removeDuty(sheet), '当番表を削除しました')) show(''); return refresh(); }
    }
    mount.addEventListener('change', async event => {
      if (!isActive()) return;
      const turn = event.target.dataset?.dutyTurn;
      if (turn) {
        const sheet = find(opened), person = sheet.people.find(item => item.uid === event.target.value) || null;
        await work.run(() => store.setTurns(sheet.id, { [turn]: person })); refresh(); return focus(`[data-duty-turn="${turn}"]`);
      }
      if (event.target.id === 'dutyPerson') { const person = people.find(item => item.uid === event.target.value); if (person && form.people.length < PEOPLE) form.people = [...form.people, { uid: person.uid, name: person.name }]; refresh(); focus('#dutyPerson'); }
    });
    mount.addEventListener('input', event => { const box = event.target.closest?.('[data-duty-form="sheet"]'); if (box && form) { const { title, cycle, note } = Object.fromEntries(new FormData(box)); form = { ...form, title, note, cycle: cycle || form.cycle }; } });
    mount.addEventListener('submit', async event => {
      const box = event.target.closest?.('[data-duty-form]');
      if (!box) return;
      event.preventDefault(); event.stopImmediatePropagation();
      const sheet = find(opened);
      if (box.dataset.dutyForm === 'swap') { const person = sheet.people.find(item => item.uid === new FormData(box).get('to')); if (person && await work.run(() => store.askSwap(sheet.id, swap, person), `${person.name}さんへ交代を頼みました`)) swap = null; return refresh(); }
      const title = form.title.trim();
      work.error = !title ? '名前を入力してください。' : !form.people.length ? '当番をする人を選んでください。' : '';
      if (!work.error) { const done = await work.run(() => store.saveDuty(form.id ? find(form.id) : null, { title, cycle: form.cycle, people: form.people, note: form.note.trim() }), form.id ? '当番表を保存しました' : '当番表を作りました'); if (done) { if (!form.id) show(done.id); form = null; } }
      refresh();
    }, true);
    return Object.freeze({ render, action, sideLink, banner, available });
  }
  root.WorkBoardOriginDuty = Object.freeze({ css, create, ICON });
})(window);
