// アカウント情報、メンバー管理、ボードの切り替え、ログアウトの画面。
// 通常の画面（Origin）は設定パネルから、予備の画面は利用者カードのボタンから開く。
// 権限の正本は Rules で、ここでは管理者に操作の入口を見せるかどうかだけを決める。
(function installBoardAccount(root) {
  'use strict';
  if (root.WorkBoardAccount) return;
  const board = root.WorkBoardSession;
  const session = board?.current();
  if (!session?.account) return;

  const { element: el, sanitizeName, ROLES } = board;
  const { ref, update, onValue } = session.sdk.database;
  const isAdmin = session.role === 'admin', isPrivate = board.isPrivateBoard(session.roomId);
  const path = child => board.accessPath(session.roomId, child);
  const INVITE_DAYS = 7;
  // 管理者にするのは、参加した後に改めて行う。リンクが別の人に渡ったときの影響を小さくするため。
  const INVITE_ROLES = Object.freeze(Object.keys(ROLES).filter(id => id !== 'admin'));
  let members = {}, requests = {}, invites = {}, stop = null, busy = false;

  const list = el('ul', { class: 'account-members' });
  const waiting = el('ul', { class: 'account-members' });
  const waitingSection = el('section', { hidden: true }, el('h3', {}, '利用の申請'), waiting);
  const invited = el('ul', { class: 'account-members account-invites' });
  const message = el('p', { class: 'account-status', role: 'status' });
  const dialog = el('dialog', { id: 'accountDialog', class: 'dialog small-dialog account-dialog', 'aria-labelledby': 'accountTitle' },
    el('div', { class: 'dialog-head' }, el('h2', { id: 'accountTitle' }, 'アカウント'),
      el('button', { type: 'button', class: 'icon-button', 'aria-label': 'アカウントを閉じる', onclick: () => dialog.close() }, '×')),
    el('dl', { class: 'account-profile' },
      el('dt', {}, '名前'), el('dd', {}, session.user),
      el('dt', {}, 'メールアドレス'), el('dd', {}, session.email),
      el('dt', {}, '権限'), el('dd', {}, session.roleLabel)),
    isPrivate ? el('p', { class: 'account-note' }, 'ここは限定プロジェクトです。見られる人はプロジェクトの「設定」で、権限と名前は元のボードで変えます。') : isAdmin ? el('div', { class: 'account-admin' }, waitingSection,
      el('section', {}, el('h3', {}, 'メンバー'), list, roleTable(),
        el('button', { type: 'button', class: 'ghost-button', onclick: () => void copy(boardLink) }, 'このボードのリンクをコピー')),
      inviteSection(),
      newBoardSection(), message) : null,
    el('div', { class: 'dialog-actions account-actions' },
      session.boardCount > 1
        ? el('button', { type: 'button', class: 'ghost-button', onclick: () => leaveWith(board.chooseBoard) }, 'ボードを切り替える') : null,
      el('button', { type: 'button', class: 'ghost-button', onclick: () => leaveWith(board.signOut) }, 'ログアウト')));
  document.body.append(dialog);

  // 権限の違い。どれを選べばよいかを、その場で確かめられるようにする。
  function roleTable() {
    const rows = [['見る', 1, 1, 1, 1], ['自分の付箋・ToDo', 1, 1, 1, 1], ['タスクの登録・コメント', 1, 1, 1, 0], ['変更・完了・削除、予定、文書', 1, 1, 0, 0], ['メンバー・招待の管理', 1, 0, 0, 0]];
    const cell = allowed => el('td', { 'aria-label': allowed ? 'できる' : 'できない' }, allowed ? '○' : '—');
    return el('details', { class: 'account-roles' }, el('summary', {}, '権限の違いを見る'), el('table', {},
      el('thead', {}, el('tr', {}, el('th', { scope: 'col' }, 'できること'), ...Object.values(ROLES).map(text => el('th', { scope: 'col' }, text)))),
      el('tbody', {}, ...rows.map(([label, ...allowed]) => el('tr', {}, el('th', { scope: 'row' }, label), ...allowed.map(cell))))));
  }

  // 別の組織や部署のためのボード。人もデータも、いまのボードとは共有しない。
  function newBoardSection() {
    const name = el('input', { id: 'accountBoardName', name: 'boardName', type: 'text', maxlength: '40', required: true, placeholder: '例：〇〇委員会、△△事業所' });
    const form = el('form', { class: 'account-board', novalidate: true },
      el('label', { for: 'accountBoardName' }, '新しいボードの名前'),
      el('div', {}, name, el('button', { type: 'submit', class: 'ghost-button' }, '作成して開く')));
    form.addEventListener('submit', event => { event.preventDefault(); void createBoard(name); });
    return el('section', {}, el('h3', {}, '別の組織・部署のボード'),
      el('p', { class: 'account-note' }, 'メンバー、タスク、付箋などを完全に分けたボードを作ります。いまのボードのメンバーは自動では入りません。追加の費用はかかりません。'), form);
  }
  async function createBoard(input) {
    const boardName = input.value.trim();
    if (busy) return;
    if (!boardName) { report('ボードの名前を入力してください。', true); return input.focus(); }
    if (!root.confirm(`「${boardName}」を作成して開きます。\n保存していない入力は失われます。続けますか？`)) return;
    const id = `b-${Array.from(crypto.getRandomValues(new Uint8Array(24)), value => (value % 36).toString(36)).join('')}`;
    const created = await save({
      [board.accessPath(id, 'origin')]: { from: session.roomId, by: session.uid },
      [`${board.accessPath(id, 'members')}/${session.uid}`]: { role: 'admin', name: session.user },
      [`userBoards/${session.uid}/${id}`]: true
    }, 'ボードを作成しました。');
    if (!created) return;
    // 権限は書き込みの前の状態で判定されるため、名前は管理者になってから保存する。
    if (await save({ [board.sharedPath(id, 'meta')]: { roomName: boardName, users: [session.user] } }, 'ボードを作成しました。開いています…')) {
      location.assign(`${location.pathname}?room=${encodeURIComponent(id)}`);
    }
  }
  const boardLink = `${location.origin}${location.pathname}?room=${encodeURIComponent(session.roomId)}`;
  async function copy(link) {
    try { await navigator.clipboard.writeText(link); report('リンクをコピーしました。'); }
    catch { root.prompt('次のリンクをコピーしてください。', link); }
  }

  // 新しい人を招く。名前と権限はここで決め、相手は自分のメールアドレスとパスワードを決めるだけで使い始める。
  function inviteSection() {
    const name = el('input', { id: 'accountInviteName', name: 'inviteName', type: 'text', maxlength: '12', required: true, list: 'accountInviteNames', autocomplete: 'off' });
    const names = el('datalist', { id: 'accountInviteNames' }), role = roleSelect('editor', '招待する人の権限', INVITE_ROLES);
    const form = el('form', { class: 'account-board account-invite', novalidate: true },
      el('label', { for: 'accountInviteName' }, '招待する人の名前（担当者名）'),
      el('div', {}, name, names, role, el('button', { type: 'submit', class: 'ghost-button' }, '招待リンクを作る')));
    name.addEventListener('focus', () => names.replaceChildren(...assignees().filter(value => !taken().has(value)).map(value => el('option', { value }))));
    form.addEventListener('submit', event => { event.preventDefault(); void invite(name, role); });
    return el('section', {}, el('h3', {}, '招待'),
      el('p', { class: 'account-note' }, `リンクを本人に送ると、相手がメールアドレスとパスワードを決めて使い始めます。リンクは、作ってから${INVITE_DAYS}日以内に1人だけが登録に使えます。登録した後は、期限なくボードを使えます。リンクを知った人は誰でも登録できるため、本人だけに届く方法で送ってください。`), form, invited);
  }
  const openInvites = () => Object.entries(invites).filter(([, item]) => !item.usedBy);
  const taken = () => new Set([...Object.values(members), ...openInvites().map(([, item]) => item)].map(item => sanitizeName(item.name)));
  async function invite(input, role) {
    const name = sanitizeName(input.value);
    if (busy) return;
    if (!name) { report('招待する人の名前を入力してください。', true); return input.focus(); }
    if (taken().has(name)) { report(`「${name}」は、すでにメンバーか招待中です。別の名前にするか、前の招待を取り消してください。`, true); return input.focus(); }
    if (!await ensureAssignee(name)) return;
    const token = Array.from(crypto.getRandomValues(new Uint8Array(32)), value => (value % 36).toString(36)).join('');
    const now = Date.now(), { serverTimestamp } = session.sdk.database;
    // 端末の時計が少し進んでいても断られないよう、期限は7日より1時間短くする。
    if (!await save({ [`${path('invites')}/${token}`]: { board: boardTitle(), role: role.value, name, by: session.user, createdAt: serverTimestamp(), expiresAt: now + INVITE_DAYS * 86400000 - 3600000 } },
      `${name}への招待リンクを作りました。`, ['member.invite', name, ROLES[role.value]])) return;
    input.value = '';
    await copy(board.inviteLink(session.roomId, token));
  }
  const boardTitle = () => String(root.WorkBoardPaletteBridge?.readSnapshot().roomName || '業務管理ボード').slice(0, 40);
  function inviteRow([token, item]) {
    const until = new Date(item.expiresAt), expired = item.expiresAt <= Date.now();
    return el('li', {}, el('div', {}, el('strong', {}, item.name), el('small', {}, `${ROLES[item.role]}・${expired ? 'リンクの期限切れ' : `登録は${until.getMonth() + 1}月${until.getDate()}日まで`}`)),
      expired ? el('span') : el('button', { type: 'button', class: 'ghost-button', 'aria-label': `${item.name}への招待リンクをコピー`, onclick: () => void copy(board.inviteLink(session.roomId, token)) }, 'コピー'),
      el('button', { type: 'button', class: 'ghost-button', 'aria-label': `${item.name}への招待を取り消す`, onclick: () => {
        if (expired || root.confirm(`${item.name}への招待を取り消しますか？\n送ったリンクは使えなくなります。`)) void save({ [`${path('invites')}/${token}`]: null }, '招待を取り消しました。', ['member.uninvite', item.name]);
      } }, expired ? '消す' : '取り消す'));
  }

  function leaveWith(action) {
    if (root.confirm('保存していない入力は失われます。続けますか？')) void action();
  }
  function report(text, error = false) {
    message.textContent = text;
    message.classList.toggle('is-error', error);
  }
  function assignees() {
    try {
      const value = JSON.parse(localStorage.getItem(`system-task-users:${session.roomId}`) || '[]');
      return Array.isArray(value) ? value.map(sanitizeName).filter(Boolean) : [];
    } catch { return []; }
  }

  // audit は [操作, 相手の名前, 補足]。「操作の記録」も同じ更新に入れ、記録できなければ権限も変わらないようにする。
  // 別のボードの作成は、このボードのメンバーも権限も変えないので、audit を渡さない。
  async function save(changes, done, audit) {
    if (busy) return false;
    busy = true;
    dialog.setAttribute('aria-busy', 'true');
    report('保存しています…');
    try {
      await update(ref(session.db), { ...changes, ...(audit ? await root.WorkBoardAudit.entry(...audit) : {}) });
      report(done);
      return true;
    } catch (error) {
      console.warn('Member update failed', error);
      report('保存できませんでした。画面を読み込み直して、もう一度お試しください。', true);
      return false;
    } finally {
      busy = false;
      dialog.removeAttribute('aria-busy');
      renderMembers();
    }
  }
  function roleSelect(value, label, ids = Object.keys(ROLES)) {
    const select = el('select', { 'aria-label': label },
      ...Object.entries(ROLES).filter(([id]) => ids.includes(id)).map(([id, text]) => el('option', { value: id }, text)));
    select.value = value;
    return select;
  }

  // 限定プロジェクトの側の権限も、同じ更新でそろえる。外した人が、限定プロジェクトだけ見られるまま残らないようにするため。
  const follow = (uid, member) => root.WorkBoardProjectPrivacy?.follow(uid, member) || {};
  function memberRow([uid, member]) {
    const own = uid === session.uid;
    const role = roleSelect(member.role, `${member.name}の権限`);
    role.disabled = own;
    role.addEventListener('change', () => void save(
      { [`${path('members')}/${uid}/role`]: role.value, ...follow(uid, { role: role.value, name: member.name }) }, `${member.name}の権限を「${ROLES[role.value]}」に変更しました。`, ['member.role', member.name, `${ROLES[member.role]}→${ROLES[role.value]}`]));
    return el('li', {}, el('strong', {}, member.name), role,
      own ? el('span', { class: 'account-self' }, '自分')
        : el('button', { type: 'button', class: 'ghost-button', onclick: () => {
          if (!root.confirm(`${member.name}の利用を停止しますか？\n本人の付箋やToDoは残り、もう一度承認すると使えるようになります。`)) return;
          void save({ [`${path('members')}/${uid}`]: null, [`userBoards/${uid}/${session.roomId}`]: null, ...follow(uid, null) },
            `${member.name}の利用を停止しました。`, ['member.stop', member.name]);
        } }, '利用を停止'));
  }

  function requestRow([uid, request]) {
    const linked = new Set(Object.values(members).map(member => sanitizeName(member.name)));
    const requested = sanitizeName(request.name);
    const known = assignees();
    // 担当者名と結び付けることで、これまでの担当タスクや通知がそのまま本人のものになる。
    const choices = [...new Set([...known, requested])].filter(name => name && !linked.has(name));
    const name = el('select', { 'aria-label': `${request.email}の担当者名` },
      ...choices.map(value => el('option', { value }, known.includes(value) ? value : `${value}（新しい担当者）`)));
    if (choices.includes(requested)) name.value = requested;
    const role = roleSelect('editor', `${request.email}の権限`);
    return el('li', { class: 'account-request' },
      el('div', {}, el('strong', {}, requested), el('small', {}, request.email)),
      el('label', {}, '担当者名', name), el('label', {}, '権限', role),
      el('button', { type: 'button', class: 'primary-button', disabled: !choices.length, onclick: () => void approve(uid, name.value, role.value) }, '承認'),
      el('button', { type: 'button', class: 'ghost-button', onclick: () => {
        if (root.confirm(`${requested}（${request.email}）の申請を却下しますか？`)) {
          void save({ [`${path('requests')}/${uid}`]: null }, '申請を却下しました。', ['member.reject', requested]);
        }
      } }, '却下'));
  }
  async function ensureAssignee(name) {
    if (assignees().includes(name)) return true;
    try {
      const added = await root.WorkBoardUserRegistration.add(name, '#7c5cff');
      if (!added.ok && !added.duplicate) throw new Error('assignee-not-added');
      return true;
    } catch (error) {
      console.warn('Assignee was not added', error);
      report('担当者を追加できませんでした。もう一度お試しください。', true);
      return false;
    }
  }
  async function approve(uid, name, role) {
    if (busy || !await ensureAssignee(name)) return;
    await save({
      [`${path('members')}/${uid}`]: { role, name },
      [`userBoards/${uid}/${session.roomId}`]: true,
      [`${path('requests')}/${uid}`]: null, ...follow(uid, { role, name })
    }, `${name}の利用を承認しました。`, ['member.approve', name, ROLES[role]]);
  }

  function renderMembers() {
    if (!isAdmin || busy) return;
    list.replaceChildren(...Object.entries(members)
      .sort(([, a], [, b]) => a.name.localeCompare(b.name, 'ja')).map(memberRow));
    invited.replaceChildren(...openInvites().sort(([, a], [, b]) => b.expiresAt - a.expiresAt).map(inviteRow));
    const pending = Object.entries(requests);
    waitingSection.hidden = !pending.length;
    waiting.replaceChildren(...pending.map(requestRow));
  }
  // 申請とメンバーの一覧は、管理者が画面を開いている間だけ取得する。
  function watch() {
    if (!isAdmin || isPrivate || stop) return;
    const failed = error => {
      console.warn('Member list is unavailable', error);
      report('メンバーの一覧を取得できませんでした。', true);
    };
    const stops = [
      onValue(ref(session.db, path('members')), value => { members = value.val() || {}; renderMembers(); }, failed),
      onValue(ref(session.db, path('invites')), value => { invites = value.val() || {}; renderMembers(); }, failed),
      onValue(ref(session.db, path('requests')), value => { requests = value.val() || {}; renderMembers(); }, failed)
    ];
    stop = () => { stops.forEach(end => end()); stop = null; };
  }
  dialog.addEventListener('close', () => stop?.());

  function open() {
    if (dialog.open) return;
    report('');
    watch();
    if (isAdmin && !isPrivate) void root.WorkBoardProjectPrivacy?.load();
    // Originの明るい・暗い表示に合わせる。予備の画面には明るい表示しかない。
    dialog.dataset.theme = document.getElementById('modernOriginRoot')?.dataset.theme || 'light';
    dialog.showModal();
  }

  const panel = document.getElementById('accountPanel');
  if (panel) {
    panel.append(
      el('p', { class: 'account-role' }, ({ viewer: '閲覧者（変更はできません）', contributor: '登録のみ（登録とコメントだけができます）' })[session.role] || session.roleLabel),
      el('button', { type: 'button', class: 'ghost-button', id: 'openAccount', onclick: open },
        isAdmin ? 'アカウント・メンバー管理' : 'アカウント'));
    panel.hidden = false;
  }
  root.WorkBoardAccount = Object.freeze({ open });
})(window);
