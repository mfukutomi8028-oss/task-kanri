// ガントチャートの印刷。画面に出ている行を、選んだ期間とA3・A4の横向きに合わせて描き直す。
(function (root) {
  const core = root.WorkBoardProjectCore;
  const MAX_DAYS = 400;
  const short = date => `${Number(date.slice(5, 7))}/${Number(date.slice(8))}`;

  function create({ mount, esc, dateControl, attachDates, isRest, today, roomName }) {
    // sections は画面と同じ並び。marksOf は注意の言葉、groupLabel はまとめ方の見出しの有無。
    function markup({ title, sections, headed, from, to, marksOf, colorOf }) {
      const days = core.daysBetween(from, to) + 1, at = date => core.daysBetween(from, date) / days * 100;
      const step = days <= 62 ? 'day' : days <= 200 ? 'week' : 'month', heads = [], lines = [], rests = [];
      let month = '';
      for (let index = 0; index < days; index += 1) {
        const date = core.addDays(from, index), day = Number(date.slice(8)), left = index / days * 100;
        if (date.slice(0, 7) !== month) {
          month = date.slice(0, 7);
          const last = core.addDays(`${core.addDays(`${month}-28`, 7).slice(0, 7)}-01`, -1), wide = (core.daysBetween(date, last < to ? last : to) + 1) / days;
          if (wide > .05) heads.push(`<b style="left:${left}%">${date.slice(0, 4)}年${Number(date.slice(5, 7))}月</b>`);
          if (index) lines.push(left);
        }
        if (step === 'day') heads.push(`<i style="left:${left}%;width:${100 / days}%">${day}</i>`);
        else if (step === 'week' && new Date(date + 'T00:00:00Z').getUTCDay() === 1 && index < days - 3) heads.push(`<i class="w" style="left:${left}%">${short(date)}</i>`);
        if (step !== 'month' && isRest(date)) rests.push(`transparent ${left}%,#ececec ${left}%,#ececec ${left + 100 / days}%,transparent ${left + 100 / days}%`);
      }
      const now = today() >= from && today() <= to ? `<u style="left:${at(today()) + 50 / days}%"></u>` : '';
      const guide = lines.map(left => `<s style="left:${left}%"></s>`).join('') + now;
      let count = 0;
      const body = sections.map(section => {
        const rows = section.rows.filter(({ task }) => { const bar = core.barRange(task); return bar.start <= to && bar.end >= from; });
        count += rows.length;
        if (!rows.length) return '';
        return (headed ? `<tr class="g"><th colspan="4">${esc(section.label)}（${rows.length}件）</th></tr>` : '') + rows.map(({ task, depth }) => {
          const bar = core.barRange(task), left = Math.max(0, at(bar.start)), right = Math.min(100, at(bar.end) + 100 / days), marks = marksOf(task);
          return `<tr><td style="padding-left:${2 + depth * 4}mm">${task.number ? `#${task.number} ` : ''}${esc(task.title)}${marks.length ? ` <em>${marks.map(esc).join('・')}</em>` : ''}</td><td>${esc(task.assignee || '')}</td><td class="n">${bar.start === bar.end ? '' : `${short(bar.start)}〜`}${short(bar.end)}${task.completed ? ' 済' : ''}</td><td class="c">${guide}<span style="left:${left}%;width:${right - left}%;background:${colorOf(task)}${task.completed ? ';opacity:.45' : ''}"></span></td></tr>`;
        }).join('');
      }).join('');
      const style = size => `@page{size:${size} landscape;margin:10mm}*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}body{margin:0;font-size:8.5pt;line-height:1.35}h1{margin:0;font-size:14pt}p{margin:1mm 0 3mm}
table{width:100%;border-collapse:collapse;table-layout:fixed}thead{display:table-header-group}tr{break-inside:avoid}th,td{border:1px solid #bbb;padding:1mm 1.5mm;text-align:left;vertical-align:middle;overflow-wrap:anywhere}thead th{height:11mm;background:#f3f3f3}
.g{break-after:avoid}.g th{background:#f3f3f3}.n{white-space:nowrap}.c{position:relative;height:7mm;padding:0}td.c{background-image:${rests.length ? `linear-gradient(90deg,${rests.join(',')})` : 'none'}}
.c span{position:absolute;top:1.6mm;bottom:1.6mm;min-width:1mm;border-radius:1mm}.c s,.c u{position:absolute;top:0;bottom:0;border-left:1px solid #bbb;text-decoration:none}.c u{border-left:.5mm solid #333}
.c b,.c i{position:absolute;font-size:7.5pt;font-style:normal;white-space:nowrap}.c b{top:.8mm;padding-left:1mm}.c i{bottom:.8mm;text-align:center;font-weight:400}.c i.w{padding-left:.5mm}em{font-style:normal;font-weight:700;font-size:7.5pt;border:1px solid #333;border-radius:1mm;padding:0 1mm;white-space:nowrap}`;
      return { count, style, body: `<h1>${esc(title)}　ガントチャート</h1><p>${esc(roomName())}／${from.replaceAll('-', '/')}〜${to.replaceAll('-', '/')}／${count}件／出力日 ${today().replaceAll('-', '/')}　太い縦線は出力日${step === 'month' ? '' : '、灰色は土日と祝日'}</p>
<table><colgroup><col style="width:27%"><col style="width:8%"><col style="width:9%"><col></colgroup><thead><tr><th>タスク</th><th>担当</th><th>日程</th><th class="c">${heads.join('')}</th></tr></thead><tbody>${body}</tbody></table>` };
    }

    function open(chart) {
      const dialog = document.createElement('dialog'), before = mount.activeElement;
      dialog.className = 'status-ask'; dialog.id = 'originGanttPrint'; dialog.setAttribute('aria-labelledby', 'originGanttPrintTitle');
      dialog.innerHTML = `<form method="dialog"><h2 id="originGanttPrintTitle">ガントチャートを印刷</h2><p>表に出ている行を、横向きで印刷します。たたんだ子タスクと、絞り込みで隠れているタスクは含みません。</p>
<label>用紙<select name="paper"><option value="A4">A4</option><option value="A3">A3</option></select></label><label>始まり${dateControl('from', chart.from)}</label><label>終わり${dateControl('to', chart.to)}</label><p class="project-error" role="alert" hidden></p>
<footer><button type="button" class="secondary-button" data-cancel>やめる</button><button type="submit" class="primary-button">印刷する</button></footer></form>`;
      mount.appendChild(dialog); attachDates(dialog);
      const form = dialog.querySelector('form'), error = dialog.querySelector('[role=alert]');
      for (const type of ['input', 'change', 'click', 'keydown']) dialog.addEventListener(type, event => event.stopPropagation());
      dialog.querySelector('[data-cancel]').addEventListener('click', () => dialog.close());
      dialog.addEventListener('close', () => { dialog.remove(); before?.focus?.({ preventScroll: true }); });
      dialog.addEventListener('submit', event => {
        event.preventDefault(); event.stopPropagation();
        const from = form.elements.from.value, to = form.elements.to.value, size = form.elements.paper.value;
        const page = core.isDate(from) && core.isDate(to) && from <= to && core.daysBetween(from, to) < MAX_DAYS ? markup({ ...chart, from, to }) : null;
        error.hidden = Boolean(page?.count);
        error.textContent = page ? 'この期間に重なるタスクがありません。期間を変えてください。' : `始まりから終わりまでを、${MAX_DAYS}日以内で入れてください。`;
        if (!page?.count) return;
        dialog.close();
        root.WorkBoardPrintSheet.print({ label: '印刷用のガントチャート', title: `ガントチャート ${esc(chart.title)}`, style: page.style(size), body: page.body });
      });
      dialog.showModal();
      form.elements.paper.focus();
    }
    return Object.freeze({ open });
  }

  root.WorkBoardOriginGanttPrint = Object.freeze({ create });
})(globalThis);
