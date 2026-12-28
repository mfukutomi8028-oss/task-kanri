// 「お知らせする人」を選ぶ欄。タスクの作成・編集とコメントで同じものを使う。
// 前回選んだ人は候補として出すだけで、自動では選ばない（知らせすぎを防ぐため）。
(function installOriginPeoplePicker(root) {
  'use strict';
  if (root.WorkBoardOriginPeoplePicker) return;

  const css = `
.people-picker{border:0;margin:0;padding:0;min-width:0;display:grid;gap:8px}
.people-picker legend{padding:0;font-size:12px;font-weight:700;color:var(--ink-soft)}
.people-picker legend small{font-weight:500;color:var(--muted)}
.people-list{display:flex;flex-wrap:wrap;gap:7px;max-height:148px;overflow-y:auto;margin-top:7px}
.people-list label{display:inline-flex;align-items:center;gap:7px;min-height:44px;padding:6px 13px;border:1px solid var(--line);border-radius:99px;background:var(--paper);color:var(--ink);font-size:13px;font-weight:600;cursor:pointer}
.people-list label:hover{border-color:var(--accent)}
.people-list label:has(input:checked){border-color:var(--accent);background:var(--accent-bg);color:var(--accent-dark)}
.people-list label:has(input:focus-visible){outline:2px solid var(--accent);outline-offset:2px}
.people-list input{width:17px;height:17px;min-height:0;margin:0;accent-color:var(--accent)}
.people-last{justify-self:start;min-height:44px;padding:6px 0;border:0;background:none;color:var(--accent-dark);font-size:12px;font-weight:700;text-align:left;cursor:pointer;text-decoration:underline;text-underline-offset:3px}
.people-last:focus-visible{outline:2px solid var(--accent);outline-offset:2px}`;

  function create({ esc, getSnapshot }) {
    const key = () => `work-board-notify-last:${getSnapshot().roomId}:${getSnapshot().currentUser}`;
    const others = () => (getSnapshot().users || []).filter(name => name !== getSnapshot().currentUser);
    function last() {
      try {
        const saved = JSON.parse(localStorage.getItem(key()) || '[]'), users = others();
        return Array.isArray(saved) ? saved.filter(name => users.includes(name)) : [];
      } catch { return []; }
    }
    function markup() {
      const users = others(), previous = last();
      if (!users.length) return '';
      return `<fieldset class="people-picker"><legend>お知らせする人 <small>任意。担当者とコメントの返信先には、選ばなくても届きます</small></legend>
<div class="people-list">${users.map(name => `<label><input type="checkbox" name="notify" value="${esc(name)}">${esc(name)}</label>`).join('')}</div>
${previous.length ? `<button type="button" class="people-last" data-action="people-last">前回と同じ人を選ぶ（${esc(previous.join('、'))}）</button>` : ''}</fieldset>`;
    }
    const read = form => [...form.querySelectorAll('[name="notify"]:checked')].map(box => box.value);
    function write(form, names) { for (const box of form.querySelectorAll('[name="notify"]')) box.checked = (names || []).includes(box.value); }
    return Object.freeze({
      markup, read, write,
      remember(names) { if (names.length) try { localStorage.setItem(key(), JSON.stringify(names)); } catch { /* 候補が出ないだけ */ } },
      useLast(button) {
        const form = button.closest('form');
        write(form, last());
        form.querySelector('[name="notify"]:checked')?.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
  }
  root.WorkBoardOriginPeoplePicker = Object.freeze({ css, create });
})(window);
