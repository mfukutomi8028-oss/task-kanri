// 退職・休職する人の担当を、後任へまとめて渡す画面。企業の管理者が、アカウント画面のメンバーから開く。
// 集める・渡す処理は company-store.js、1件ごとの変え方は company-work-core.js。
(function installBoardHandover(root) {
  'use strict';
  if (root.WorkBoardHandover) return;
  const el = root.WorkBoardSession.element, store = root.WorkBoardCompany;
  const KINDS = Object.freeze({ tasks: 'タスク', schedules: '予定' });
  const day = date => date ? `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}` : '';
  let dialog = null;

  function build({ uid, name, members }) {
    // 担当になっても自分では進められないため、閲覧だけの人は選べない。
    const people = Object.entries(members).filter(([id, item]) => id !== uid && item.role !== 'viewer').sort(([, a], [, b]) => a.name.localeCompare(b.name, 'ja'));
    const next = el('select', { id: 'handoverTo' }, el('option', { value: '' }, '選んでください'), ...people.map(([id, item]) => el('option', { value: id }, item.name)));
    const list = el('div', { class: 'handover-list' }), message = el('p', { class: 'account-status', role: 'status' }, '担当中の仕事を集めています…');
    const submit = el('button', { type: 'submit', class: 'primary-button', disabled: true }, '引き継ぐ');
    const form = el('form', { class: 'account-board', novalidate: true }, el('label', { for: 'handoverTo' }, '後任'), next, list, message, el('div', { class: 'dialog-actions' }, submit));
    const report = (text, error = false) => { message.textContent = text; message.classList.toggle('is-error', error); };
    let places = [], busy = false;

    const chosen = () => [...list.querySelectorAll('input[data-item]:checked:not(:disabled)')].map(input => ({ place: input.dataset.place, kind: input.dataset.kind, id: input.dataset.item }));
    function count() {
      const items = chosen();
      submit.textContent = items.length ? `${items.length}件を引き継ぐ` : '引き継ぐ';
      submit.disabled = busy || !items.length || !next.value;
      for (const all of list.querySelectorAll('input[data-all]')) {
        const inside = [...all.closest('fieldset').querySelectorAll('input[data-item]')], on = inside.filter(input => input.checked).length;
        all.checked = on === inside.length; all.indeterminate = on > 0 && on < inside.length;
      }
    }
    // 後任がその部署に入っていなければ、渡しても見えない。先に部署へ入れてもらう。
    function allow() {
      for (const box of list.querySelectorAll('fieldset')) {
        const place = places.find(item => item.id === box.dataset.place), outside = Boolean(next.value) && !['admin', 'editor', 'contributor'].includes(place.members[next.value]?.role);
        box.querySelectorAll('input').forEach(input => { input.disabled = outside || busy; });
        box.querySelector('.handover-outside').hidden = !outside;
      }
      count();
    }
    function show() {
      list.replaceChildren(...places.map(place => {
        const items = Object.keys(KINDS).flatMap(kind => place[kind].map(item => ({ ...item, kind })));
        return el('fieldset', { 'data-place': place.id }, el('legend', {}, `${place.name}（${items.length}件）`),
          el('p', { class: 'account-note handover-outside', hidden: true }, place.kind === 'project' ? '後任は、この限定プロジェクトを見られません。プロジェクトの「設定」で加えてから、もう一度開いてください。' : '後任は、この部署に入っていません。「部署と権限」で入れてから、もう一度開いてください。'),
          el('label', { class: 'handover-all' }, el('input', { type: 'checkbox', 'data-all': '' }), 'すべて選ぶ'),
          ...items.map(item => el('label', {}, el('input', { type: 'checkbox', 'data-item': item.id, 'data-kind': item.kind, 'data-place': place.id }), el('span', {}, item.title), el('small', {}, `${KINDS[item.kind]}${item.due ? `・${item.kind === 'tasks' ? '期限 ' : ''}${day(item.due)}` : ''}`))));
      }));
      list.querySelectorAll('input[data-item]').forEach(input => { input.checked = true; });
      allow();
    }
    async function load(after = '') {
      try {
        places = await store.openWork(name);
        show();
        const left = places.reduce((sum, place) => sum + place.tasks.length + place.schedules.length, 0);
        report([after, left ? after ? `まだ${left}件あります。` : '' : `${name}が担当している、終わっていない仕事はありません。`].filter(Boolean).join(' '));
      } catch (error) { console.warn('担当中の仕事を集められませんでした', error); report('担当中の仕事を集められませんでした。通信を確認して、開き直してください。', true); }
    }
    list.addEventListener('change', event => {
      if (event.target.dataset.all !== undefined) event.target.closest('fieldset').querySelectorAll('input[data-item]').forEach(input => { input.checked = event.target.checked; });
      count();
    });
    next.addEventListener('change', allow);
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const items = chosen(), to = members[next.value]?.name;
      if (busy || !items.length || !to) return;
      if (!root.confirm(`${items.length}件の担当を、${name}から${to}に変えますか？`)) return;
      busy = true; allow(); report('引き継いでいます…');
      const result = await store.handOver(items, name, to);
      busy = false;
      if (!result.done && !result.skipped) { allow(); return report('引き継げませんでした。通信と権限を確認して、もう一度お試しください。', true); }
      await load([`${result.done}件を${to}に引き継ぎました。`, result.skipped ? `${result.skipped}件は、先に担当が変わっていたため、そのままにしました。` : '', result.failed ? `${result.failed}件は引き継げませんでした。もう一度お試しください。` : ''].filter(Boolean).join(' '));
    });
    const box = el('dialog', { id: 'handoverDialog', class: 'dialog small-dialog account-dialog', 'aria-labelledby': 'handoverTitle' },
      el('div', { class: 'dialog-head' }, el('h2', { id: 'handoverTitle' }, `${name}の担当を引き継ぐ`), el('button', { type: 'button', class: 'icon-button', 'aria-label': '引き継ぎを閉じる', onclick: () => box.close() }, '×')),
      el('p', { class: 'account-note' }, 'すべての部署から、終わっていないタスクと、これからの予定を集めます。完了したタスクや過去の記録の名前は変わりません。'), form);
    box.addEventListener('close', () => { box.remove(); dialog = null; });
    document.body.append(box);
    void load();
    return box;
  }
  function open(person) {
    if (dialog) return;
    dialog = build(person);
    dialog.dataset.theme = document.getElementById('modernOriginRoot')?.dataset.theme || 'light';
    dialog.showModal();
  }
  root.WorkBoardHandover = Object.freeze({ open });
})(window);
