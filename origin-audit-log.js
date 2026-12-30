// 「操作の記録」の画面。管理者が、期間・人・種類で絞って確かめ、CSVで書き出す。保存と読み込みは audit-log.js。
(function installOriginAuditLog(root) {
  'use strict';
  const audit = root.WorkBoardAudit, DAY = 86400000, SHOWN = 200;
  if (!audit || root.WorkBoardOriginAuditLog) return;
  const PERIODS = [['30', '30日以内'], ['90', '90日以内'], ['365', '1年以内'], ['0', 'すべて']];
  const css = `
.status-ask.audit-dialog{width:min(860px,calc(100vw - 28px))}
.audit-filter{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
.audit-filter select{width:100%}
.audit-list{max-height:min(46dvh,460px);overflow:auto;border-top:1px solid var(--line)}
.audit-list table{width:100%;border-collapse:collapse;font-size:13px}
.audit-list th,.audit-list td{padding:9px 12px 9px 0;border-bottom:1px solid var(--line);text-align:left;font-weight:400;overflow-wrap:anywhere;vertical-align:top}
.audit-list thead th{position:sticky;top:0;background:var(--paper);color:var(--muted);font-size:12px}
.audit-list td:first-child{white-space:nowrap;font-variant-numeric:tabular-nums}
.audit-list .is-failed{color:var(--red)}
.audit-dialog footer .audit-old{margin-right:auto}
@media(max-width:600px){.audit-filter{grid-template-columns:1fr 1fr}.audit-filter label:first-child{grid-column:1/-1}
.audit-list thead{display:none}.audit-list tr{display:grid;grid-template-columns:auto 1fr;gap:2px 12px;padding:9px 0;border-bottom:1px solid var(--line)}.audit-list td{padding:0;border:0}.audit-list td:nth-child(3){grid-column:1/-1;font-weight:650}.audit-list td:nth-child(4){grid-column:1/-1}}`;
  const pad = value => String(value).padStart(2, '0');
  const time = at => { const d = new Date(at); return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const kindOf = item => item.action.split('.')[0], label = item => audit.ACTIONS[item.action] || item.action;
  const detail = item => item.detail === 'failed' ? '行われませんでした' : item.detail || '';
  const table = items => [['日時', '人', '操作', '対象', '補足'], ...items.map(item => [time(item.at), item.name, label(item), item.target, detail(item)])];

  function create({ mount, esc, notify, download, stringify }) {
    const section = () => audit.canView() ? `<section class="origin-management" data-group="audit"><h2>操作の記録</h2><p class="quiet-small">だれが、いつ、何を消した・書き出した・権限を変えたかを確かめられます。件名や本文は記録しません。</p>
<button type="button" class="secondary-button" data-action="audit-open">記録を見る</button></section>` : '';
    function open() {
      const dialog = document.createElement('dialog');
      dialog.className = 'status-ask audit-dialog'; dialog.id = 'originAuditDialog'; dialog.setAttribute('aria-labelledby', 'originAuditTitle');
      const options = pairs => pairs.map(([value, text]) => `<option value="${esc(value)}">${esc(text)}</option>`).join('');
      dialog.innerHTML = `<form method="dialog"><h2 id="originAuditTitle">操作の記録</h2>
<div class="audit-filter"><label>期間<select name="period">${options(PERIODS)}</select></label><label>人<select name="person"><option value="">すべて</option></select></label><label>種類<select name="kind"><option value="">すべて</option>${options(Object.entries(audit.KINDS))}</select></label></div>
<p class="audit-count" role="status">読み込んでいます…</p><div class="audit-list" tabindex="0" aria-label="記録の一覧"></div>
<p class="quiet-small">「権限とメンバー」「部署」「公開範囲」「社外の人」の変更は、記録と同時でなければ保存できません。削除と書き出しは各自の画面から記録する方式で、改造した画面からの操作までは証明できません。</p>
<footer><button type="button" class="secondary-button audit-old" data-audit="purge" hidden></button><button type="button" class="secondary-button" data-audit="csv" disabled>CSVで書き出す</button><button type="submit" class="primary-button">閉じる</button></footer></form>`;
      mount.appendChild(dialog);
      const form = dialog.querySelector('form'), status = dialog.querySelector('.audit-count'), box = dialog.querySelector('.audit-list'), purge = dialog.querySelector('[data-audit="purge"]'), csv = dialog.querySelector('[data-audit="csv"]');
      let items = [], old = [], more = false, turn = 0;
      const chosen = () => items.filter(item => (!form.elements.person.value || item.name === form.elements.person.value) && (!form.elements.kind.value || kindOf(item) === form.elements.kind.value));
      function draw() {
        const found = chosen(), shown = found.slice(0, SHOWN);
        csv.disabled = !found.length;
        status.textContent = `${found.length}件${found.length > SHOWN ? `（新しい${SHOWN}件を表示。すべて見るには、CSVで書き出してください）` : ''}${more ? '　記録が多いため、古い分を省いています。期間を短くしてください。' : ''}`;
        const [head, ...body] = table(shown);
        box.innerHTML = shown.length ? `<table><thead><tr>${head.map(text => `<th scope="col">${text}</th>`).join('')}</tr></thead><tbody>${body.map((cells, at) => `<tr>${cells.map((cell, column) => `<td${column === 4 && shown[at].detail === 'failed' ? ' class="is-failed"' : ''}>${esc(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table>` : '<p class="quiet-small">あてはまる記録はありません。</p>';
      }
      async function load() {
        const mine = ++turn, days = Number(form.elements.period.value);
        status.textContent = '読み込んでいます…';
        try {
          const [found, before] = await Promise.all([audit.list(days ? Date.now() - days * DAY : 0), audit.old()]);
          if (mine !== turn) return;
          ({ items, more } = found); old = before;
          const person = form.elements.person.value, people = [...new Set(items.map(item => item.name))].sort((a, b) => a.localeCompare(b, 'ja'));
          form.elements.person.innerHTML = '<option value="">すべて</option>' + options(people.map(name => [name, name]));
          form.elements.person.value = people.includes(person) ? person : '';
          purge.hidden = !old.length; purge.textContent = `1年より古い${old.length}件を整理`;
          draw();
        } catch (error) { console.warn('操作の記録を読めませんでした', error); if (mine === turn) status.textContent = '読み込めませんでした。通信を確認して、もう一度開いてください。'; }
      }
      for (const type of ['input', 'change', 'click', 'keydown']) dialog.addEventListener(type, event => event.stopPropagation());
      dialog.addEventListener('close', () => { turn++; dialog.remove(); mount.querySelector('[data-action="audit-open"]')?.focus({ preventScroll: true }); });
      form.addEventListener('change', event => event.target.name === 'period' ? void load() : draw());
      dialog.addEventListener('click', async event => {
        const command = event.target.closest('[data-audit]')?.dataset.audit;
        if (command === 'csv') { if (await download('操作の記録', stringify(table(chosen())))) void load(); }
        if (command !== 'purge') return;
        // 先に手元へ残してから消す。書き出せなければ、消さない。
        if (!root.confirm(`1年より古い${old.length}件を、CSVで保存してから消しますか？\n消した記録は、ボードへ戻せません。`)) return;
        purge.disabled = true;
        try {
          if (!await download('操作の記録_1年より前', stringify(table(old)))) return;
          await audit.purge(old); notify(`1年より古い記録を${old.length}件整理しました。`);
        } catch (error) { console.warn('古い記録を整理できませんでした', error); notify('整理できませんでした。通信を確認して、もう一度お試しください。'); }
        finally { purge.disabled = false; void load(); }
      });
      dialog.showModal(); void load();
    }
    return Object.freeze({ section, open });
  }
  root.WorkBoardOriginAuditLog = Object.freeze({ css, create });
})(window);
