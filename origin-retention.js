// 完了したタスクの保存期間。過ぎたタスクを一覧で見せ、控えを促し、管理者が選んでごみ箱へ移す。自動では消さない。
// 年数は企業で1つ（企業の管理者が決める）。一覧と削除は、開いている場所ごとに、その場所の管理者が行う。
(function installOriginRetention(root) {
  'use strict';
  if (root.WorkBoardOriginRetention) return;
  const YEARS = Object.freeze([1, 3, 5, 7, 10]), SHOWN = 50;
  const css = `
.keep-list{list-style:none;margin:12px 0;padding:0;border-top:1px solid var(--line)}
.keep-list label{display:flex;align-items:center;gap:10px;min-height:44px;padding:6px 2px;border-bottom:1px solid var(--line);cursor:pointer}
.origin-management .keep-list input{width:18px;height:18px;min-height:18px;flex:none}
.keep-list span{flex:1;min-width:0;overflow-wrap:anywhere}.keep-list small{color:var(--muted);white-space:nowrap}
.keep-actions{display:flex;flex-wrap:wrap;gap:10px}`;
  /** 完了してから years 年を過ぎたタスクを、古い順に返す。 */
  function expired(tasks, years, now) {
    if (!YEARS.includes(years)) return [];
    const limit = new Date(now); limit.setFullYear(limit.getFullYear() - years);
    return tasks.filter(task => task.completed && task.completedAt > 0 && task.completedAt < limit.getTime()).sort((a, b) => a.completedAt - b.completedAt);
  }
  function create({ mount, esc, notify, getSnapshot, remove, render }) {
    let session = null, years = 0, chosen = null, progress = '';
    void Promise.resolve(root.WorkBoardSession?.ready).then(value => {
      session = value;
      if (!session?.account || session.site || session.outside) return;
      const { ref, onValue } = session.sdk.database;
      onValue(ref(session.db, root.WorkBoardSession.accessPath(session.companyId, 'taskKeep')), item => { years = Number(item.val()) || 0; chosen = null; render(); }, error => console.warn('タスクの保存期間を読めませんでした', error));
    });
    const decides = () => Boolean(root.WorkBoardCompany?.isCompanyAdmin()) && !session.readOnly, date = at => { const d = new Date(at); return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`; };
    function section() {
      if (!session?.account || session.role !== 'admin' || session.readOnly || !decides() && !years) return '';
      const list = expired(getSnapshot().tasks, years, Date.now()), shown = list.slice(0, SHOWN), ids = new Set(shown.map(task => task.id));
      const picked = [...(chosen || ids)].filter(id => ids.has(id)).length;
      return `<section class="origin-management" data-group="task-keep"><h2>完了したタスクの保存期間</h2><p class="quiet-small">過ぎたタスクをここに集めます。自動では消えません。消したものは、ごみ箱に30日残ります。</p>
${decides() ? `<label class="form-field" style="max-width:280px">完了してから残す年数（企業で1つ）<select id="taskKeepYears"><option value="0">決めない</option>${YEARS.map(value => `<option value="${value}"${value === years ? ' selected' : ''}>${value}年</option>`).join('')}</select></label>` : `<p>企業の決まり：完了してから${years}年</p>`}
${progress ? `<p role="status">${progress}</p>` : !years ? '' : !list.length ? `<p>完了してから${years}年を過ぎたタスクは、ここにはありません。</p>` : `<p><strong>${list.length}件</strong>が、完了してから${years}年を過ぎています。${list.length > SHOWN ? `古いほうから${SHOWN}件を出しています。` : ''}残したい内容があるときは、先に「控えを保存」してください。</p>
<ul class="keep-list">${shown.map(task => `<li><label><input type="checkbox" data-keep-task="${esc(task.id)}"${!chosen || chosen.has(task.id) ? ' checked' : ''}/><span>${esc(task.title)}</span><small>${date(task.completedAt)} 完了</small></label></li>`).join('')}</ul>
<div class="keep-actions"><button type="button" class="secondary-button" data-action="backup-save">控えを保存</button><button type="button" class="secondary-button" data-action="keep-remove"${picked ? '' : ' disabled'}>${picked}件をごみ箱へ移す</button></div>`}</section>`;
    }
    mount.addEventListener('change', async event => {
      if (event.target.id === 'taskKeepYears') {
        const value = Number(event.target.value), { ref, update } = session.sdk.database;
        try { await update(ref(session.db), { [root.WorkBoardSession.accessPath(session.companyId, 'taskKeep')]: value || null, ...await root.WorkBoardAudit.entry('member.task-keep', '全員', value ? `${value}年` : '決めない', session.companyId) }); notify('完了したタスクの保存期間を変えました。'); }
        catch (error) { console.warn('保存期間を変えられませんでした', error); notify('変えられませんでした。通信を確認して、もう一度お試しください。'); render(); }
      } else if (event.target.dataset?.keepTask !== undefined) {
        const boxes = [...mount.querySelectorAll('[data-keep-task]')], id = event.target.dataset.keepTask;
        chosen = new Set(boxes.filter(box => box.checked).map(box => box.dataset.keepTask)); render();
        mount.querySelector(`[data-keep-task="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
      }
    });
    // 1件ずつ、いつもの削除と同じ手順（記録、ごみ箱への写し、削除）で消す。途中で止まっても、残りは一覧に残る。
    async function action() {
      if (progress) return;
      const list = expired(getSnapshot().tasks, years, Date.now()).slice(0, SHOWN).filter(task => !chosen || chosen.has(task.id));
      if (!list.length || !root.confirm(`${list.length}件をごみ箱へ移しますか？\n30日以内なら、ごみ箱から戻せます。`)) return;
      let done = 0;
      for (const task of list) {
        progress = `ごみ箱へ移しています…（${done + 1} / ${list.length}件）`; render();
        const result = await remove(task.id);
        if (!result?.ok) break;
        done += 1;
      }
      progress = ''; chosen = null; render();
      notify(done === list.length ? `${done}件をごみ箱へ移しました。` : `${done}件をごみ箱へ移しました。残りの${list.length - done}件は移せませんでした。通信を確認して、もう一度お試しください。`);
    }
    return Object.freeze({ section, action });
  }
  root.WorkBoardOriginRetention = Object.freeze({ css, expired, create });
})(typeof window === 'undefined' ? globalThis : window);
