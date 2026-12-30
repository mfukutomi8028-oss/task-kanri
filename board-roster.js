// 名簿のCSVから、何人もまとめて招待する画面。「利用者の管理」の「招待」から開く。
// 名簿の読み取りは company-work-core.js、招待の保存は board-account.js。名簿そのものは、どこにも送らず残さない。
(function installBoardRoster(root) {
  'use strict';
  if (root.WorkBoardRoster) return;
  const el = root.WorkBoardSession.element, core = root.WorkBoardCompanyWorkCore;
  let dialog = null;

  // Excelでそのまま開けるよう、文字コードの印を付けて保存する。
  function save(name, rows) {
    const link = el('a', { href: URL.createObjectURL(new Blob([root.WorkBoardTaskCsv.stringify(rows)], { type: 'text/csv;charset=utf-8' })), download: `${name}.csv` });
    document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  }
  const table = (heads, rows) => el('div', { class: 'roster-scroll', tabindex: '0', role: 'region', 'aria-label': '名簿の内容' }, el('table', {},
    el('thead', {}, el('tr', {}, ...heads.map(text => el('th', { scope: 'col' }, text)))), el('tbody', {}, ...rows)));

  function build({ roles, taken, departments, clean, free, status, create }) {
    const file = el('input', { id: 'rosterFile', type: 'file', accept: '.csv,.txt,text/csv,text/plain' }), body = el('div', { class: 'roster-body' });
    const message = el('p', { class: 'account-status', role: 'status' });
    const report = (text, error = false) => { message.textContent = text; message.classList.toggle('is-error', error); };
    const sample = () => save('招待の名簿のひな形', [['名前', '権限', '部署'], ['山田', '編集者', departments[0]?.name || ''], ['佐藤', '閲覧者', departments.slice(0, 2).map(item => item.name).join('、')]]);

    file.addEventListener('change', async () => {
      const chosen = file.files[0];
      body.replaceChildren(); report('');
      if (!chosen) return;
      if (chosen.size > 1024 * 1024) return report('ファイルが大きすぎます。名前、権限、部署の列だけにして、もう一度選んでください。', true);
      const csv = root.WorkBoardTaskCsv;
      let found;
      try { found = core.roster(csv.parse(csv.decode(new Uint8Array(await chosen.arrayBuffer()))), { clean, roles, taken, departments, free }); }
      catch (error) { console.warn('名簿を読めませんでした', error); return report('ファイルを読めませんでした。CSV形式で保存し直してください。', true); }
      if (found.error) return report('1行目に「名前」の見出しがありません。ひな形の形に合わせてください。', true);
      if (!found.items.length) return report('名簿に人が入っていません。', true);
      preview(found);
    });
    function preview({ items, ready }) {
      const rest = items.length - ready.length;
      const make = el('button', { type: 'button', class: 'primary-button', disabled: !ready.length }, ready.length ? `${ready.length}人の招待リンクを作る` : '招待できる人がいません');
      make.addEventListener('click', async () => {
        make.disabled = file.disabled = true; report('招待リンクを作っています…');
        const made = await create(ready.map(item => ({ name: item.name, role: item.role, departments: item.departments.map(place => place.id) })));
        if (!made) { make.disabled = file.disabled = false; return report(status() || '作れませんでした。もう一度お試しください。', true); }
        done(ready.map((item, at) => ({ ...item, link: made[at].link })));
      });
      body.replaceChildren(table(['行', '名前', '権限', '部署', '確認'], items.map(item => el('tr', { class: item.problem ? 'is-problem' : '' }, el('td', {}, String(item.line)), el('th', { scope: 'row' }, item.name || '（空欄）'), el('td', {}, item.roleLabel),
        el('td', {}, item.departments.map(place => place.name).join('、') || '全社のみ'), el('td', {}, item.problem || '招待できます')))), el('div', { class: 'dialog-actions' }, make));
      report(rest ? `${items.length}人のうち${ready.length}人を招待できます。残りの${rest}人は、理由を直して選び直すか、このまま除いて進めてください。` : `${items.length}人を招待できます。`);
    }
    function done(list) {
      file.closest('.roster-choose').hidden = true;
      const rows = [['名前', '権限', '部署', '招待リンク'], ...list.map(item => [item.name, item.roleLabel, item.departments.map(place => place.name).join('、'), item.link])];
      body.replaceChildren(table(rows[0], list.map(item => el('tr', {}, el('th', { scope: 'row' }, item.name), el('td', {}, item.roleLabel), el('td', {}, item.departments.map(place => place.name).join('、') || '全社のみ'),
        el('td', {}, el('button', { type: 'button', class: 'ghost-button', 'aria-label': `${item.name}への招待リンクをコピー`, onclick: async () => { try { await navigator.clipboard.writeText(item.link); report(`${item.name}への招待リンクをコピーしました。`); } catch { root.prompt('次のリンクをコピーしてください。', item.link); } } }, 'コピー'))))),
      el('div', { class: 'dialog-actions' }, el('button', { type: 'button', class: 'primary-button', onclick: () => save('招待リンクの一覧', rows) }, '一覧をCSVで保存')));
      report(`${list.length}人の招待リンクを作りました。リンクは1人に1つです。知った人は誰でも登録できるため、本人だけに届く方法で送ってください。`);
    }
    const box = el('dialog', { id: 'rosterDialog', class: 'dialog account-dialog roster-dialog', 'aria-labelledby': 'rosterTitle' },
      el('div', { class: 'dialog-head' }, el('h2', { id: 'rosterTitle' }, '名簿からまとめて招待'), el('button', { type: 'button', class: 'icon-button', 'aria-label': 'まとめて招待を閉じる', onclick: () => box.close() }, '×')),
      el('div', { class: 'roster-choose account-board' },
        el('p', { class: 'account-note' }, `「名前」「権限」「部署」の列があるCSVを選びます。1回に${core.ROSTER_LIMIT}人までです。権限が空なら編集者、部署が空なら全社だけに入ります。部署が2つ以上のときは「、」で区切ります。${Number.isFinite(free) ? `いま招待できるのは、あと${Math.max(0, free)}人です。` : ''}`),
        el('label', { for: 'rosterFile' }, '名簿のCSV'), file, el('div', {}, el('button', { type: 'button', class: 'ghost-button', onclick: sample }, 'ひな形を保存'))), body, message);
    box.addEventListener('close', () => { box.remove(); dialog = null; });
    document.body.append(box);
    return box;
  }
  function open(options) {
    if (dialog) return;
    dialog = build(options);
    dialog.dataset.theme = document.getElementById('modernOriginRoot')?.dataset.theme || 'light';
    dialog.showModal();
  }
  root.WorkBoardRoster = Object.freeze({ open });
})(window);
