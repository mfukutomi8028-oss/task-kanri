// 「予定表へ書き出す」の画面。期間と種類を選び、OutlookやGoogleカレンダーに取り込むファイルを保存する。
// 自動で更新される購読用のURLは作らない。URLを知る人が誰でも読めてしまうため。
(function installOriginCalendarExport(root) {
  'use strict';
  const core = root.WorkBoardCalendarExport, dates = root.WorkBoardProjectCore;
  if (!core || !dates || root.WorkBoardOriginCalendarExport) return;

  const KINDS = Object.freeze({ schedules: '予定', tasks: 'タスクの期限', milestones: 'マイルストーン' });
  const css = `
.calendar-export fieldset{display:flex;flex-wrap:wrap;gap:2px 18px;min-width:0;margin:0;padding:0;border:0}
.calendar-export legend{padding:0;font-size:13px;font-weight:650}
.calendar-export .calendar-check{display:flex;align-items:center;gap:8px;min-height:44px;font-size:14px;font-weight:400;cursor:pointer}
.calendar-export input[type=checkbox],.calendar-export input[type=radio]{flex:none;width:19px;height:19px;margin:0;accent-color:var(--accent)}
.calendar-export .calendar-range{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:14px}
.calendar-export [role=status]{font-weight:650}
.calendar-export details{font-size:13px;line-height:1.75;color:var(--ink-soft)}
.calendar-export summary{min-height:32px;cursor:pointer;color:var(--accent-dark)}
.calendar-export ul{margin:0;padding-left:20px}`;

  function create({ mount, esc, dateControl, attachDates, today, getSnapshot, download }) {
    function open({ project = null } = {}) {
      const dialog = document.createElement('dialog'), before = mount.activeElement, room = getSnapshot().roomName || 'Matoria';
      const check = (name, label, checked, type = 'checkbox', value = '') => `<label class="calendar-check"><input type="${type}" name="${name}" ${value ? `value="${value}"` : ''} ${checked ? 'checked' : ''}/>${label}</label>`;
      dialog.className = 'status-ask calendar-export'; dialog.id = 'originCalendarExport'; dialog.setAttribute('aria-labelledby', 'originCalendarExportTitle');
      dialog.innerHTML = `<form method="dialog"><h2 id="originCalendarExportTitle">予定表へ書き出す</h2><p>${project ? `「${esc(project.name)}」の期限を、` : ''}OutlookやGoogleカレンダーに取り込めるファイルを保存します。書き出した後の変更は、自動では反映されません。</p>
<div class="calendar-range"><label>始まり${dateControl('from', today())}</label><label>終わり${dateControl('to', dates.addDays(today(), 90))}</label></div>
<fieldset><legend>種類</legend>${Object.entries(KINDS).filter(([kind]) => !project || kind !== 'schedules').map(([kind, label]) => check(kind, label, true)).join('')}</fieldset>
<fieldset><legend>対象</legend>${check('who', '自分の分と全員の分', !project, 'radio', 'mine') + check('who', 'ほかの人の分も含める', Boolean(project), 'radio', 'all')}</fieldset>
${check('memo', '予定のメモとタスクの説明も入れる', false)}
<p>外部のカレンダーに入れると、件名・場所・担当の名前がその会社のサービスに保存されます。お客さまや患者さんなど、個人の情報が含まれないことを確かめてください。</p>
<details><summary>取り込み方</summary><ul><li>Googleカレンダー：PCで設定を開き、「インポート / エクスポート」から、このファイルを選びます。</li><li>Outlook：予定表の「予定表を追加」から「ファイルからアップロード」を選びます。以前からのPC版では「ファイル」→「開く/エクスポート」→「インポート」です。</li><li>もう一度取り込むと、同じものは新しい内容に置き換わります。ボードで消したものは、カレンダーからは消えません。</li></ul></details>
<p role="status"></p><p class="project-error" role="alert" hidden></p>
<footer><button type="button" class="secondary-button" data-cancel>やめる</button><button type="submit" class="primary-button">保存する</button></footer></form>`;
      mount.appendChild(dialog); attachDates(dialog);
      const form = dialog.querySelector('form'), error = dialog.querySelector('[role=alert]'), status = dialog.querySelector('[role=status]'), value = name => form.elements[name];
      const chosen = () => core.collect({ snapshot: getSnapshot(), from: value('from').value, to: value('to').value, mine: value('who').value === 'mine', projectId: project?.id || '', withMemo: value('memo').checked,
        kinds: Object.fromEntries(Object.keys(KINDS).map(kind => [kind, Boolean(value(kind)?.checked)])) });
      function count() {
        const items = chosen();
        error.hidden = true;
        status.textContent = items ? `書き出すもの：${Object.entries(KINDS).filter(([kind]) => value(kind)?.checked).map(([kind, label]) => `${label} ${items.filter(item => item.kind === kind).length}件`).join('、') || 'なし'}` : '';
      }
      for (const type of ['input', 'change', 'click', 'keydown']) dialog.addEventListener(type, event => { event.stopPropagation(); if (type === 'input' || type === 'change') count(); });
      dialog.querySelector('[data-cancel]').addEventListener('click', () => dialog.close());
      dialog.addEventListener('close', () => { dialog.remove(); before?.focus?.({ preventScroll: true }); });
      dialog.addEventListener('submit', event => {
        event.preventDefault(); event.stopPropagation();
        const items = chosen();
        error.hidden = Boolean(items?.length);
        error.textContent = items ? '書き出すものがありません。期間か種類を変えてください。' : `始まりから終わりまでを、${core.MAX_DAYS}日以内で入れてください。`;
        if (!items?.length) return;
        dialog.close();
        download('予定表', core.write(items, { roomId: getSnapshot().roomId, title: project ? `${room} ${project.name}` : room }), 'ics');
      });
      count();
      dialog.showModal();
      form.elements[project ? 'tasks' : 'schedules'].focus();
    }
    return Object.freeze({ open });
  }

  root.WorkBoardOriginCalendarExport = Object.freeze({ css, create });
})(window);
