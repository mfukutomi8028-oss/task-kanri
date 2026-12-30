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
.people-away-mark{color:var(--red);font-size:11px;font-weight:600}
.people-groups{display:flex;flex-wrap:wrap;gap:7px;margin-top:7px}
.people-groups button{min-height:44px;padding:6px 13px;border:1px dashed var(--accent);border-radius:9px;background:none;color:var(--accent-dark);font:inherit;font-size:13px;font-weight:600;cursor:pointer}
.people-groups button:hover{background:var(--accent-bg)}
.people-last{justify-self:start;min-height:44px;padding:6px 0;border:0;background:none;color:var(--accent-dark);font-size:12px;font-weight:700;text-align:left;cursor:pointer;text-decoration:underline;text-underline-offset:3px}
.people-last:focus-visible{outline:2px solid var(--accent);outline-offset:2px}`;

  function create({ esc, getSnapshot }) {
    // いま開いている場所の全員。部署では部署の全員、全社では企業の全員になる。1人ずつ選べる人数のうちは出さない。
    const EVERYONE = 3;
    function everyone(users) {
      const company = root.WorkBoardCompany, here = company?.departments().find(item => item.id === company.roomId());
      return users.length < EVERYONE ? [] : [{ id: 'everyone', name: `${here?.name || (root.WorkBoardCompanyCore?.kindOf(company?.roomId()) === 'project' ? 'プロジェクト' : '全社')}の全員`, members: users }];
    }
    // グループは、入っている人をまとめて選ぶだけ。同じ人が重なっても、お知らせは1人に1通になる。
    const groups = () => { const users = others(); return [...everyone(users), ...(getSnapshot().peopleGroups || []).map(group => ({ ...group, members: group.members.filter(name => users.includes(name)) })).filter(group => group.members.length)]; };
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
${groups().length ? `<div class="people-groups" role="group" aria-label="グループでまとめて選ぶ">${groups().map(group => `<button type="button" data-action="people-group" data-id="${esc(group.id)}" title="${esc(group.members.join('、'))}">${esc(group.name)}（${group.members.length}人）</button>`).join('')}</div>` : ''}
<div class="people-list">${users.map(name => `<label><input type="checkbox" name="notify" value="${esc(name)}">${esc(name)}${awayMark(name)}</label>`).join('')}</div>
${previous.length ? `<button type="button" class="people-last" data-action="people-last">前回と同じ人を選ぶ（${esc(previous.join('、'))}）</button>` : ''}</fieldset>`;
    }
    const awayMark = name => { const away = root.WorkBoardPeople?.absenceOf(name); return away ? `<small class="people-away-mark">不在 ${root.WorkBoardPeopleCore.periodText(away)}</small>` : ''; };
    const read = form => [...form.querySelectorAll('[name="notify"]:checked')].map(box => box.value);
    function write(form, names) { for (const box of form.querySelectorAll('[name="notify"]')) box.checked = (names || []).includes(box.value); }
    // コメントに「@名前」と書いた人へ印を付ける。書いた人が自分で外した印は、付け直さない。
    function mention(form, text) {
      // 名前の長い順に見つけては取り除き、「@田中一郎」を「田中」とは数えない。
      let rest = String(text || '').replaceAll('＠', '@');
      const names = others().sort((a, b) => b.length - a.length).filter(name => rest.includes(`@${name}`) && ((rest = rest.replaceAll(`@${name}`, ' ')), true));
      for (const box of form.querySelectorAll('[name="notify"]')) {
        const named = names.includes(box.value);
        if (named === (box.dataset.mentioned === 'true')) continue;
        box.dataset.mentioned = String(named); box.checked = named;
      }
    }
    const changed = form => form.querySelector('[name="notify"]')?.dispatchEvent(new Event('change', { bubbles: true }));
    return Object.freeze({
      // 全員が選ばれているときは外し、そうでなければ足す。ほかに選んだ人は変えない。
      useGroup(button) {
        const form = button.closest('form'), names = groups().find(group => group.id === button.dataset.id)?.members || [], now = read(form);
        write(form, names.every(name => now.includes(name)) ? now.filter(name => !names.includes(name)) : [...now, ...names]);
        changed(form);
      },
      markup, read, write, mention,
      remember(names) { if (names.length) try { localStorage.setItem(key(), JSON.stringify(names)); } catch { /* 候補が出ないだけ */ } },
      useLast(button) {
        const form = button.closest('form');
        write(form, last());
        changed(form);
      }
    });
  }
  root.WorkBoardOriginPeoplePicker = Object.freeze({ css, create });
})(window);
