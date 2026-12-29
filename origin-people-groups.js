// お知らせの相手をまとめる「グループ」の一覧と編集。保存は app.js の groups.save が meta/peopleGroups へ行う。
// グループは相手を選ぶ手間を省くためのもので、担当者にはしない。責任の所在を1人に決めておくため。
(function installOriginPeopleGroups(root) {
  'use strict';
  const core = root.WorkBoardProjectCore;
  if (!core || root.WorkBoardOriginPeopleGroups) return;

  const css = `
.group-list{display:grid;margin:12px 0 0;padding:0;list-style:none}
.group-list li{display:flex;align-items:center;gap:12px;padding:10px 0;border-top:1px solid var(--line)}
.group-list li>div{flex:1;min-width:0}
.group-list small{display:block;color:var(--muted);font-size:13px;line-height:1.6;overflow-wrap:anywhere}
.group-members{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:0 14px;max-height:240px;min-width:0;margin:0;padding:0;border:0;overflow-y:auto}
.group-members legend{padding:0;font-size:13px;font-weight:650}
.status-ask .group-members label{display:flex;align-items:center;gap:8px;min-height:44px;font-size:14px;font-weight:400;cursor:pointer;overflow-wrap:anywhere}
.group-members input{flex:none;width:19px;height:19px;margin:0;accent-color:var(--accent)}
.status-ask .group-name{width:100%;min-height:44px;padding:8px 11px;border:1px solid var(--line);border-radius:9px;background:var(--paper);color:var(--ink);font:inherit}
.status-ask .group-delete{margin-right:auto;color:var(--red)}`;
  const ERRORS = {
    'name-taken': 'メンバーやボードと同じ名前は使えません。担当者と見分けがつかなくなるためです。別の名前にしてください。',
    'revision-or-relation-mismatch': 'ほかの端末で先に変わりました。いったん閉じて、もう一度お試しください。', 'permission-denied': '編集する権限がないため、保存できませんでした。'
  };

  function create({ mount, esc, notify, getSnapshot, dispatch }) {
    const groups = () => getSnapshot().peopleGroups || [];
    function section() {
      const { canEdit, users } = getSnapshot(), rows = groups(), known = new Set(users);
      return `<section class="origin-management" data-group="groups"><h2>グループ</h2><p class="quiet-small">「外来」「委員会」のように人をまとめておくと、タスクやコメントの「お知らせする人」で一度に選べます。担当者は、今までどおり1人だけです。</p>
${rows.length ? `<ul class="group-list">${rows.map(group => { const names = group.members.filter(name => known.has(name)); return `<li><div><strong>${esc(group.name)}</strong><small>${names.length}人${names.length ? `：${names.map(esc).join('、')}` : ''}</small></div>${canEdit ? `<button type="button" class="secondary-button" data-action="group-edit" data-id="${esc(group.id)}" aria-label="${esc(group.name)}を編集">編集</button>` : ''}</li>`; }).join('')}</ul>` : ''}
${canEdit && rows.length < core.LIMITS.groups ? '<button type="button" class="secondary-button" data-action="group-edit">グループを作る</button>' : ''}</section>`;
    }
    function open(id = '') {
      const snapshot = getSnapshot(), revision = snapshot.peopleGroupsRevision, group = groups().find(item => item.id === id) || { id: '', name: '', members: [] };
      const dialog = document.createElement('dialog');
      dialog.className = 'status-ask'; dialog.id = 'originGroupDialog'; dialog.setAttribute('aria-labelledby', 'originGroupTitle');
      dialog.innerHTML = `<form method="dialog" novalidate><h2 id="originGroupTitle">${group.id ? 'グループを編集' : 'グループを作る'}</h2>
<label>名前<input class="group-name" name="name" maxlength="${core.LIMITS.groupName}" value="${esc(group.name)}" autocomplete="off"/></label>
<fieldset class="group-members"><legend>入れる人</legend>${snapshot.users.map(name => `<label><input type="checkbox" name="member" value="${esc(name)}"${group.members.includes(name) ? ' checked' : ''}/>${esc(name)}</label>`).join('')}</fieldset>
<p class="project-error" role="alert" hidden></p><footer>${group.id ? '<button type="button" class="secondary-button group-delete" data-group-command="delete">削除</button>' : ''}<button type="button" class="secondary-button" data-group-command="cancel">やめる</button><button type="submit" class="primary-button">保存する</button></footer></form>`;
      mount.appendChild(dialog);
      const form = dialog.querySelector('form'), error = dialog.querySelector('[role=alert]');
      let saving = false;
      const fail = text => { error.textContent = text; error.hidden = false; };
      async function save(values, done) {
        if (saving) return;
        saving = true; error.hidden = true;
        for (const button of dialog.querySelectorAll('button')) button.disabled = true;
        const result = await dispatch({ type: 'groups.save', values, revision, ownerRoom: snapshot.roomId, ownerUser: snapshot.currentUser });
        saving = false;
        for (const button of dialog.querySelectorAll('button')) button.disabled = false;
        if (!result?.ok) return fail(ERRORS[result?.error] || '保存できませんでした。通信を確認して、もう一度お試しください。');
        dialog.close(); notify(done);
      }
      for (const type of ['input', 'change', 'click', 'keydown']) dialog.addEventListener(type, event => event.stopPropagation());
      dialog.addEventListener('cancel', event => { if (saving) event.preventDefault(); });
      dialog.addEventListener('close', () => { dialog.remove(); (mount.querySelector(`[data-action="group-edit"][data-id="${CSS.escape(id)}"]`) || mount.querySelector('[data-action="group-edit"]:not([data-id])'))?.focus({ preventScroll: true }); });
      dialog.addEventListener('click', event => {
        const command = event.target.closest('[data-group-command]')?.dataset.groupCommand;
        if (command === 'cancel' && !saving) dialog.close();
        if (command === 'delete') void save(groups().filter(item => item.id !== id), `グループ「${group.name}」を削除しました。`);
      });
      dialog.addEventListener('submit', event => {
        event.preventDefault(); event.stopPropagation();
        const name = form.elements.name.value.trim(), members = [...form.querySelectorAll('[name="member"]:checked')].map(box => box.value);
        if (!name) { fail('名前を入力してください。'); return form.elements.name.focus(); }
        if (!members.length) return fail('入れる人を1人以上選んでください。');
        if (groups().some(item => item.id !== id && item.name === name)) return fail('同じ名前のグループがあります。');
        const next = { id: group.id || `g-${crypto.randomUUID()}`, name, members };
        void save(group.id ? groups().map(item => item.id === id ? next : item) : [...groups(), next], `グループ「${name}」を保存しました。`);
      });
      dialog.showModal();
      form.elements.name.focus();
    }
    return Object.freeze({ section, action: element => open(element.dataset.id) });
  }

  root.WorkBoardOriginPeopleGroups = Object.freeze({ css, create });
})(window);
