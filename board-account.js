// 「アカウント」（自分の設定、ボードの切り替え、ログアウト）と、「利用者の管理」（企業の管理者が、人・招待・きまりを扱う）の2つの画面。
// 権限の正本は Rules で、ここでは管理者に操作の入口を見せるかどうかだけを決める。
(function installBoardAccount(root) {
  'use strict';
  if (root.WorkBoardAccount) return;
  const board = root.WorkBoardSession;
  const session = board?.current();
  if (!session?.account) return;

  const { element: el, sanitizeName, ROLES } = board;
  const { ref, get, update, onValue } = session.sdk.database;
  const isAdmin = session.role === 'admin', company = root.WorkBoardCompany, core = root.WorkBoardCompanyCore;
  const isPrivate = board.isPrivateBoard(session.roomId), isDepartment = board.isDepartment(session.roomId);
  // 人の招待と企業での権限は、企業のルーム（全社）だけで扱う。
  const managesPeople = isAdmin && !isPrivate && !isDepartment;
  const path = child => board.accessPath(session.roomId, child);
  const { INVITE_DAYS } = core;
  // 管理者にするのは、参加した後に改めて行う。リンクが別の人に渡ったときの影響を小さくするため。
  const INVITE_ROLES = Object.freeze(Object.keys(ROLES).filter(id => id !== 'admin'));
  // 一度に見渡せる人数までは、探す欄を出さない。
  const FIND_FROM = 8;
  let members = {}, requests = {}, invites = {}, stop = null, busy = false;

  const list = el('ul', { class: 'account-members' });
  const waiting = el('ul', { class: 'account-members' });
  const find = el('input', { id: 'accountMemberFind', type: 'search', autocomplete: 'off', placeholder: '名前で探す', 'aria-label': '利用者を名前で探す' }), findRow = el('div', { class: 'account-find', hidden: true }, find);
  const stopped = el('ul', { class: 'account-members account-stopped' }), stoppedSection = el('section', { hidden: true }, el('h3', {}, '利用を停止した人'), el('p', { class: 'account-note' }, '本人の付箋やToDoは残っています。再開すると、同じ名前と担当のまま使えます。部署は「部署と権限」で入れ直してください。'), stopped);
  const waitingSection = el('section', { hidden: true }, el('h3', {}, '利用の申請'), waiting);
  const usage = el('p', { class: 'account-note', hidden: true }), growth = el('div', { class: 'account-growth', hidden: true });
  const invited = el('ul', { class: 'account-members account-invites' });
  const message = el('p', { class: 'account-status', role: 'status' });
  const dialog = el('dialog', { id: 'accountDialog', class: 'dialog small-dialog account-dialog', 'aria-labelledby': 'accountTitle' },
    el('div', { class: 'dialog-head' }, el('h2', { id: 'accountTitle' }, 'アカウント'),
      el('button', { type: 'button', class: 'icon-button', 'aria-label': 'アカウントを閉じる', onclick: () => dialog.close() }, '×')),
    el('dl', { class: 'account-profile' },
      el('dt', {}, '名前'), el('dd', {}, session.user),
      el('dt', {}, 'メールアドレス'), el('dd', {}, session.email),
      el('dt', {}, '権限'), el('dd', {}, session.roleLabel)),
    session.outside ? el('p', { class: 'account-note' }, session.outside === 'support' ? '代理確認で開いています。読むことだけできます。' : `社外の人として、この場所だけを${new Date(session.until).toLocaleDateString('ja-JP')}まで使えます。`)
      : isPrivate ? el('p', { class: 'account-note' }, 'ここは限定プロジェクトです。見られる人は、プロジェクトの「設定」で選びます。')
      : isDepartment ? el('p', { class: 'account-note' }, isAdmin ? 'この部署の人と権限は、左メニューの「部署と権限」で決めます。新しい人の招待は、企業の管理者が全社の画面で行います。' : '部署での権限を変えたいときは、部署か企業の管理者へ相談してください。')
        : isAdmin ? el('button', { type: 'button', class: 'ghost-button', onclick: () => { dialog.close(); openPeople(); } }, '利用者の管理を開く') : null,
    session.outside === 'support' ? null : secondSection(), session.outside === 'support' ? null : companyLoginSection(), root.WorkBoardLogins?.section(), idleSection(),
    el('div', { class: 'dialog-actions account-actions' },
      session.outside ? null : el('button', { type: 'button', class: 'ghost-button', onclick: () => { dialog.close(); root.WorkBoardInquiry.open(); } }, '問い合わせ'),
      session.siteAdmin ? el('a', { class: 'ghost-button', href: 'admin.html' }, '管理者ボード') : null,
      session.boardCount > 1
        ? el('button', { type: 'button', class: 'ghost-button', onclick: () => leaveWith(board.chooseBoard) }, 'ボードを切り替える') : null,
      el('button', { type: 'button', class: 'ghost-button', onclick: () => leaveWith(board.signOut) }, 'ログアウト')));
  document.body.append(dialog);

  // 利用者の管理。人が増えても探しやすいよう、毎日使わない「きまりと安全」は別の面に分ける。
  const PEOPLE_TABS = { people: '利用者と招待', rules: 'きまりと安全' };
  const people = managesPeople ? peopleDialog() : null;
  function peopleDialog() {
    const panels = {
      people: el('div', { class: 'account-admin', id: 'peopleTabPeople' }, waitingSection, usage, growth, inviteSection(),
        el('section', {}, el('h3', {}, '利用者'), findRow, list, roleTable(), el('button', { type: 'button', class: 'ghost-button', onclick: () => void copy(boardLink) }, 'このボードのリンクをコピー')), stoppedSection),
      rules: el('div', { class: 'account-admin', id: 'peopleTabRules' }, requireSection(), root.WorkBoardPolicy.section((changes, done, audit) => saveWith(async () => changes, done, audit)), keepSection(), root.WorkBoardPersonData.section(() => members), supportSection())
    };
    const buttons = Object.entries(PEOPLE_TABS).map(([id, label]) => el('button', { type: 'button', 'data-people-tab': id, 'aria-controls': panels[id].id, onclick: () => show(id) }, label));
    const box = el('dialog', { id: 'peopleDialog', class: 'dialog account-dialog people-dialog', 'aria-labelledby': 'peopleTitle' },
      el('div', { class: 'dialog-head' }, el('h2', { id: 'peopleTitle' }, '利用者の管理'), el('button', { type: 'button', class: 'icon-button', 'aria-label': '利用者の管理を閉じる', onclick: () => box.close() }, '×')),
      el('div', { class: 'people-tabs', role: 'group', 'aria-label': '表示する内容' }, ...buttons), panels.people, panels.rules, message);
    const show = tab => {
      for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.peopleTab === tab));
      for (const [id, panel] of Object.entries(panels)) panel.hidden = id !== tab;
      report(''); box.scrollTop = 0;
    };
    find.addEventListener('input', renderMembers);
    box.addEventListener('close', () => stop?.());
    document.body.append(box);
    return { box, show };
  }

  // 会社のMicrosoftアカウントと、いまのアカウントを結び付ける。ログインの方法が増えるだけで、中身や権限は変わらない。
  function companyLoginSection() {
    const { company } = session;
    if (!company.enabled) return null;
    const title = el('summary', {}), body = el('div', {}), result = el('p', { class: 'account-part-status', role: 'status' });
    const box = el('details', { class: 'account-roles', id: 'accountCompanyLogin' }, title, body, result);
    function draw(text = '', error = false) {
      const linked = company.linked(), only = linked && !company.hasPassword();
      title.textContent = `会社のMicrosoftアカウント（${linked ? '使用中' : '未設定'}）`;
      result.textContent = text; result.classList.toggle('is-error', error);
      const act = el('button', { type: 'button', class: 'ghost-button', disabled: only, onclick: async () => {
        if (linked && !root.confirm('Microsoftアカウントでのログインをやめますか？\nこれからは、メールアドレスとパスワードでログインします。')) return;
        act.disabled = true;
        try { await (linked ? company.unlink() : company.link()); draw(linked ? 'やめました。' : '設定しました。次のログインから、どちらでも使えます。'); }
        catch (failure) { console.warn('Microsoftアカウントの設定を変えられませんでした', failure); draw(company.messageOf(failure), true); }
      } }, linked ? 'Microsoftアカウントでのログインをやめる' : 'Microsoftアカウントを使う');
      body.replaceChildren(el('p', { class: 'account-note' }, only ? 'いまはこの方法だけでログインしています。やめるときは、先にログイン画面の「パスワードを設定・再設定する」でパスワードを決めてください。'
        : linked ? `${linked.email || 'Microsoftアカウント'} でもログインできます。` : '会社で使っているMicrosoftアカウントでも、ログインできるようにします。いまの内容や権限は変わりません。'), act);
    }
    draw();
    return box;
  }

  // 自分の2段階認証。
  function secondSection() {
    const { second } = session, title = el('summary', {}), body = el('div', {}), box = el('details', { class: 'account-roles', id: 'accountSecond' }, title, body), result = el('p', { class: 'account-note', role: 'status' });
    const heading = () => { title.textContent = `2段階認証（${second.enrolled().length ? '使用中' : '未設定'}）`; };
    const note = text => el('p', { class: 'account-note' }, text);
    async function draw(text = '') {
      heading(); result.textContent = text;
      if (!second.enrolled().length) {
        const begin = el('button', { type: 'button', class: 'ghost-button', onclick: () => body.replaceChildren(second.setup(() => { void session.auth.currentUser.getIdToken(true); return draw('設定しました。次のログインから、コードも入力します。'); })) }, '設定を始める');
        return body.replaceChildren(note('パスワードを知られても、スマートフォンの認証アプリに出るコードがなければログインできなくなります。'), begin, result);
      }
      const needed = !isPrivate && !isDepartment && (await get(ref(session.db, board.accessPath(session.companyId, 'secondFactor'))).catch(() => null))?.val();
      const end = el('button', { type: 'button', class: 'ghost-button', disabled: Boolean(needed), onclick: async () => {
        if (!root.confirm('2段階認証をやめますか？\nパスワードだけでログインできるようになります。')) return;
        end.disabled = true;
        try { await second.stop(); await draw('やめました。'); } catch (error) { console.warn('2段階認証をやめられませんでした', error); end.disabled = false; result.textContent = second.messageOf(error); }
      } }, '2段階認証をやめる');
      body.replaceChildren(note(needed ? 'この企業では全員に必要なため、やめられません。スマートフォンを替えるときは、管理者に一度外してもらってください。' : 'スマートフォンを替えるときは、一度やめてから設定し直してください。'), end, result);
    }
    heading();
    box.addEventListener('toggle', () => { if (box.open) void draw(); });
    return box;
  }
  // 全員に2段階認証を求める。求めた後に、自分が入れなくならないよう、先に自分が使っていることを確かめる。
  function requireSection() {
    const days = root.WorkBoardPolicy.loginDays((changes, done, audit) => saveWith(async () => changes, done, audit));
    const check = el('input', { type: 'checkbox', id: 'accountRequireSecond', disabled: true }), note = el('p', { class: 'account-note' });
    const box = el('details', { class: 'account-roles' }, el('summary', {}, 'ログインのきまり'), el('label', { class: 'account-require', for: 'accountRequireSecond' }, check, '全員に2段階認証を求める'), note, ...days.nodes);
    async function load() {
      const [needed, used] = await Promise.all([get(ref(session.db, path('secondFactor'))), session.second.used()]);
      check.checked = needed.val() === true; check.disabled = !check.checked && !used;
      note.textContent = check.disabled ? '先に、「アカウント」の「2段階認証」で自分の設定を済ませ、ログインし直してください。' : 'まだ設定していない人は、次に開いたときに設定するまで使えません。';
    }
    box.addEventListener('toggle', () => { if (box.open) void days.load(); if (box.open) void load().catch(error => { console.warn('ログインのきまりを読めませんでした', error); note.textContent = '読み込めませんでした。通信を確認して、もう一度開いてください。'; }); });
    check.addEventListener('change', async () => {
      const wanted = check.checked;
      if (wanted && !root.confirm('全員に2段階認証を求めますか？\nいま開いている人も、設定するまで使えなくなります。先に知らせておくことをおすすめします。')) { check.checked = false; return; }
      await saveWith(async () => ({ [path('secondFactor')]: wanted || null }), wanted ? '全員に2段階認証を求めるようにしました。' : '2段階認証は、使いたい人だけにしました。', ['member.second', '全員', wanted ? '求める' : '求めない']);
      await load().catch(() => {});
    });
    return box;
  }

  // 会話を残す期間。決めてから30日は消さない。短くしたときも、あらためて30日待つ。
  function keepSection() {
    const select = el('select', { id: 'accountMessageKeep', disabled: true }, el('option', { value: '0' }, '期間を決めない'), ...[12, 36, 60].map(months => el('option', { value: String(months) }, `${months / 12}年`)));
    const note = el('p', { class: 'account-note' }), show = value => {
      select.value = String(value?.months || 0); select.disabled = false;
      note.textContent = value ? `${value.months / 12}年を過ぎたメッセージと添付を、${new Date(value.at + 30 * 86400000).toLocaleDateString('ja-JP')}から毎日自動で消します。消したものは戻せません。` : 'いまは、メッセージを自動では消しません。';
    };
    const load = async () => show((await get(ref(session.db, path('messageKeep')))).val());
    const box = el('details', { class: 'account-roles' }, el('summary', {}, '会話の保存期間'),
      el('p', { class: 'account-note' }, '残しておく決まりのある記録は、会話ではなくタスクや文書に残してください。会話は、会話設定から1つずつ書き出せます。'),
      el('div', { class: 'account-board' }, el('label', { for: 'accountMessageKeep' }, 'メッセージを残す期間'), select), note);
    const failed = error => { console.warn('会話の保存期間を読めませんでした', error); note.textContent = '読み込めませんでした。通信を確認して、もう一度開いてください。'; };
    box.addEventListener('toggle', () => { if (box.open) void load().catch(failed); });
    select.addEventListener('change', async () => {
      const months = Number(select.value), label = months ? `${months / 12}年` : '期間を決めない';
      if (months && !root.confirm(`メッセージを残す期間を${label}にしますか？\n30日後から、${label}を過ぎたメッセージと添付を自動で消します。消したものは戻せません。`)) { void load().catch(failed); return; }
      await saveWith(async () => ({ [path('messageKeep')]: months ? { months, at: session.sdk.database.serverTimestamp() } : null }), '会話の保存期間を変えました。', ['member.keep', '全員', label]);
      await load().catch(failed);
    });
    return box;
  }

  // 困ったときに、運営者へ画面を見てもらう。ふだん、運営者は企業の中を見られない。
  function supportSection() {
    const HOURS = [1, 3, 24, 72], place = el('select', { id: 'accountSupportPlace' }), hours = el('select', { id: 'accountSupportHours' }, ...HOURS.map(value => el('option', { value: String(value) }, value < 24 ? `${value}時間` : `${value / 24}日間`)));
    const allow = el('button', { type: 'submit', class: 'ghost-button' }, '見せる'), open = el('ul', { class: 'account-members' });
    const form = el('form', { class: 'account-board', novalidate: true }, el('label', { for: 'accountSupportPlace' }, '見せる場所'), place, el('label', { for: 'accountSupportHours' }, '見せる時間'), el('div', {}, hours, allow));
    const box = el('details', { class: 'account-roles' }, el('summary', {}, '運営者に見てもらう'),
      el('p', { class: 'account-note' }, '困ったときに、Matoriaの運営者へ画面を見せられます。運営者は、選んだ場所のタスク・予定・メモ・文書などを、決めた時間だけ読めます。変えることや書き出すことはできません。会話、付箋、ToDo、限定プロジェクトは見えません。開いたことは「操作の記録」に残ります。'), form, open);
    let places = [];
    async function load() {
      places = await company.supports();
      place.replaceChildren(...places.filter(item => !item.support).map(item => el('option', { value: item.id }, item.name)));
      form.hidden = !place.options.length;
      open.replaceChildren(...places.filter(item => item.support).map(item => el('li', {}, el('div', {}, el('strong', {}, item.name), el('small', {}, `${new Date(item.support.until).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' })}まで・${item.support.openedAt ? '運営者が開きました' : 'まだ開いていません'}`)),
        el('button', { type: 'button', class: 'ghost-button', 'aria-label': `${item.name}を見せるのをやめる`, onclick: () => void change(item, 0, '見せるのをやめました。') }, 'やめる'))));
    }
    const failed = error => { console.warn('運営者に見せる設定を読めませんでした', error); report('運営者に見せる設定を読めませんでした。もう一度開いてください。', true); };
    async function change(item, time, done) {
      if (busy) return;
      report('保存しています…');
      const result = await company.setSupport(item, time);
      report(result.ok ? done : '保存できませんでした。もう一度お試しください。', !result.ok);
      await load().catch(failed);
    }
    form.addEventListener('submit', event => {
      event.preventDefault();
      const item = places.find(entry => entry.id === place.value), time = hours.selectedOptions[0].textContent;
      if (root.confirm(`「${item.name}」を、これから${time}、Matoriaの運営者に見せますか？\nこの場所の内容をすべて読めるようになります。`)) void change(item, Number(hours.value), `「${item.name}」を${time}見せるようにしました。「問い合わせ」で、困っていることを知らせてください。`);
    });
    box.addEventListener('toggle', () => { if (box.open) void load().catch(failed); });
    return box;
  }

  // 共用のパソコンの自動ログアウト。この端末だけの設定（board-idle.js）。
  function idleSection() {
    const idle = root.WorkBoardIdle, note = el('p', { class: 'account-note', role: 'status' });
    if (!idle) return null;
    const select = el('select', { id: 'accountIdle' }, el('option', { value: '0' }, '使わない'), ...idle.CHOICES.map(value => el('option', { value: String(value) }, `${value}分`)));
    select.value = String(idle.minutes());
    select.addEventListener('change', () => {
      const value = Number(select.value), saved = idle.choose(value);
      if (!saved) select.value = String(idle.minutes());
      note.textContent = !saved ? 'この端末では設定を残せません。ブラウザーの保存の設定を確認してください。' : value ? `${value}分操作がないと、1分前に知らせてからログアウトします。` : '自動ログアウトを使わない設定にしました。';
    });
    return el('details', { class: 'account-roles' }, el('summary', {}, '共用のパソコンの設定'),
      el('p', { class: 'account-note' }, '受付や事務所などで1台を何人かで使うとき、操作がないまま時間がたつと自動でログアウトします。このパソコンを使う全員に効きます。書きかけのタスク・コメント・文書は7日間この端末に残り、同じ人がログインし直すと続けられます。'),
      el('div', { class: 'account-board' }, el('label', { for: 'accountIdle' }, '自動ログアウトまでの時間'), select), note);
  }

  // 権限の違い。どれを選べばよいかを、その場で確かめられるようにする。
  function roleTable() {
    const rows = [['見る', 1, 1, 1, 1], ['自分の付箋・ToDo', 1, 1, 1, 1], ['タスクの登録・コメント', 1, 1, 1, 0], ['変更・完了・削除、予定、文書', 1, 1, 0, 0], ['メンバー・招待の管理', 1, 0, 0, 0]];
    const cell = allowed => el('td', { 'aria-label': allowed ? 'できる' : 'できない' }, allowed ? '○' : '—');
    return el('details', { class: 'account-roles' }, el('summary', {}, '権限の違いを見る'), el('table', {},
      el('thead', {}, el('tr', {}, el('th', { scope: 'col' }, 'できること'), ...Object.values(ROLES).map(text => el('th', { scope: 'col' }, text)))),
      el('tbody', {}, ...rows.map(([label, ...allowed]) => el('tr', {}, el('th', { scope: 'row' }, label), ...allowed.map(cell))))));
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
    const chosen = el('fieldset', { class: 'account-departments', hidden: true });
    form.append(chosen);
    company?.subscribe(() => showDepartments(chosen)); showDepartments(chosen);
    name.addEventListener('focus', () => names.replaceChildren(...assignees().filter(value => !taken().has(value)).map(value => el('option', { value }))));
    form.addEventListener('submit', event => { event.preventDefault(); void invite(name, role, chosen); });
    return el('section', {}, el('h3', {}, '招待'),
      el('p', { class: 'account-note' }, `リンクを本人に送ると、相手がメールアドレスとパスワードを決めて使い始めます。リンクは、作ってから${INVITE_DAYS}日以内に1人だけが登録に使えます。登録した後は、期限なくボードを使えます。リンクを知った人は誰でも登録できるため、本人だけに届く方法で送ってください。`), form,
      el('button', { type: 'button', class: 'ghost-button', onclick: () => void openRoster() }, '名簿からまとめて招待'), invited);
  }
  // 参加と同時に入る部署。権限は招待と同じになり、後から「部署と権限」で変えられる。
  function showDepartments(box) {
    const list = company?.isCompanyAdmin() ? company.departments() : [], kept = new Set([...box.querySelectorAll('input:checked')].map(input => input.value));
    box.hidden = !list.length;
    box.replaceChildren(el('legend', {}, '最初から入る部署（任意）'), ...list.map(item => {
      const input = el('input', { type: 'checkbox', value: item.id });
      input.checked = kept.has(item.id);
      return el('label', {}, input, item.name);
    }));
  }
  async function openRoster() {
    const capacity = await company.capacity().catch(() => null);
    if (!capacity) return report('人数を確認できませんでした。もう一度お試しください。', true);
    root.WorkBoardRoster.open({ roles: Object.fromEntries(INVITE_ROLES.map(id => [ROLES[id], id])), taken: [...taken()], departments: company.departments(), clean: sanitizeName,
      free: capacity.plan ? capacity.plan.seats - capacity.used : Infinity, status: () => message.textContent,
      create: people => inviteAll(people, `${people.length}人の招待リンクを作りました。`, ['member.invite', `${people.length}人`, '名簿からまとめて']) });
  }
  const fullText = limit => `人数の上限（${limit}人）に達しています。使わない招待を取り消すか、「上限を増やす申し込み」から申し込んでください。`;
  // 部署は一覧から外れた後でも取り消せるよう、招待に書いてあるものを使う。
  const inviteChanges = (token, item) => Object.fromEntries([session.roomId, ...Object.keys(item.departments || {})].map(id => [`${board.accessPath(id, 'invites')}/${token}`, null]));
  const openInvites = () => Object.entries(invites).filter(([, item]) => !item.usedBy);
  const taken = () => new Set([...Object.values(members), ...openInvites().map(([, item]) => item)].map(item => sanitizeName(item.name)));
  async function invite(input, role, chosen) {
    const name = sanitizeName(input.value), departments = [...chosen.querySelectorAll('input:checked')].map(item => item.value);
    if (busy) return;
    if (!name) { report('招待する人の名前を入力してください。', true); return input.focus(); }
    if (taken().has(name)) { report(`「${name}」は、すでにメンバーか招待中です。別の名前にするか、前の招待を取り消してください。`, true); return input.focus(); }
    const made = await inviteAll([{ name, role: role.value, departments }], `${name}への招待リンクを作りました。`, ['member.invite', name, ROLES[role.value]]);
    if (!made) return;
    input.value = '';
    chosen.querySelectorAll('input').forEach(item => { item.checked = false; });
    await copy(made[0].link);
  }
  // 招待リンクを作る。people は { name, role, departments: [部署の番号] }。何人でも1回の更新で保存し、一部だけ作られることを防ぐ。
  async function inviteAll(people, done, audit) {
    const tokens = people.map(() => core.inviteToken()), taking = await seatsFor(tokens);
    if (!taking) return null;
    for (const person of people) if (!await ensureAssignee(person.name)) return null;
    const { serverTimestamp } = session.sdk.database, names = new Map((company?.departments() || []).map(item => [item.id, item.name]));
    const by = members[session.uid]?.name || session.user, title = boardTitle(), changes = { ...taking.changes };
    people.forEach(({ name, role, departments }, at) => {
      // 端末の時計が少し進んでいても断られないよう、期限は7日より1時間短くする。
      const terms = { role, name, by, createdAt: serverTimestamp(), expiresAt: Date.now() + INVITE_DAYS * 86400000 - 3600000 }, seat = taking.seats[at];
      changes[`${path('invites')}/${tokens[at]}`] = { board: title, ...terms, ...(seat ? { seat } : {}), ...(departments.length ? { departments: Object.fromEntries(departments.map(id => [id, true])) } : {}) };
      for (const id of departments) changes[`${board.accessPath(id, 'invites')}/${tokens[at]}`] = { board: names.get(id), ...terms };
    });
    if (!await save(changes, done, audit)) return null;
    return people.map((person, at) => ({ ...person, link: board.inviteLink(session.roomId, tokens[at]) }));
  }
  // 新しい人の席。上限に達していれば、何も書かずに知らせる。
  async function seatsFor(ids) {
    try {
      const taking = await company.takeSeats(ids);
      if (!taking.full) return taking;
      report(fullText(taking.limit), true);
    } catch (error) { console.warn('Seat is unavailable', error); report('人数を確認できませんでした。もう一度お試しください。', true); }
    return null;
  }
  const boardTitle = () => String(root.WorkBoardPaletteBridge?.readSnapshot().roomName || 'Matoria').slice(0, 40);
  function inviteRow([token, item]) {
    const until = new Date(item.expiresAt), expired = item.expiresAt <= Date.now();
    return el('li', {}, el('div', {}, el('strong', {}, item.name), el('small', {}, `${ROLES[item.role]}・${expired ? 'リンクの期限切れ' : `登録は${until.getMonth() + 1}月${until.getDate()}日まで`}`)),
      expired ? el('span') : el('button', { type: 'button', class: 'ghost-button', 'aria-label': `${item.name}への招待リンクをコピー`, onclick: () => void copy(board.inviteLink(session.roomId, token)) }, 'コピー'),
      el('button', { type: 'button', class: 'ghost-button', 'aria-label': `${item.name}への招待を取り消す`, onclick: () => {
        if (expired || root.confirm(`${item.name}への招待を取り消しますか？\n送ったリンクは使えなくなります。`)) void saveWith(async () => ({ ...inviteChanges(token, item), ...await company.freeSeats([token]) }), '招待を取り消しました。', ['member.uninvite', item.name]);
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
  async function save(changes, done, audit) {
    if (busy) return false;
    busy = true;
    people.box.setAttribute('aria-busy', 'true');
    report('保存しています…');
    try {
      await update(ref(session.db), { ...changes, ...(audit ? await root.WorkBoardAudit.entry(...audit) : {}) });
      report(done);
      company?.peopleChanged();
      return true;
    } catch (error) {
      console.warn('Member update failed', error);
      report('保存できませんでした。画面を読み込み直して、もう一度お試しください。', true);
      return false;
    } finally {
      busy = false;
      people.box.removeAttribute('aria-busy');
      renderMembers();
    }
  }
  // いまの席や部署を確かめてから、1回の更新で保存する。
  async function saveWith(build, done, audit) {
    if (busy) return false;
    let changes;
    try { changes = await build(); }
    catch (error) { console.warn('Member update could not be prepared', error); report('保存できませんでした。画面を読み込み直して、もう一度お試しください。', true); renderMembers(); return false; }
    return save(changes, done, audit);
  }
  function roleSelect(value, label, ids = Object.keys(ROLES)) {
    const select = el('select', { 'aria-label': label },
      ...Object.entries(ROLES).filter(([id]) => ids.includes(id)).map(([id, text]) => el('option', { value: id }, text)));
    select.value = value;
    return select;
  }

  // 部署と限定プロジェクトの権限も、同じ更新でそろえる（company-core.js の follow）。
  function memberRow([uid, member]) {
    const own = uid === session.uid;
    const role = roleSelect(member.role, `${member.name}の権限`);
    role.disabled = own;
    role.addEventListener('change', () => {
      const next = role.value, inDepartments = company?.departments().length;
      const warning = !inDepartments ? '' : next === 'admin' ? '企業の管理者になると、すべての部署を見られます。' : member.role === 'admin' ? '管理者だから入れていた部署から、すべて外れます。必要な部署は「部署と権限」で入れ直してください。' : '';
      if (warning && !root.confirm(`${member.name}の権限を「${ROLES[next]}」に変えますか？\n${warning}`)) { role.value = member.role; return; }
      void saveWith(async () => ({ [`${path('members')}/${uid}/role`]: next, ...await company.follow(uid, { role: next, name: member.name }, member.role) }),
        `${member.name}の権限を「${ROLES[next]}」に変更しました。`, ['member.role', member.name, `${ROLES[member.role]}→${ROLES[next]}`]);
    });
    return el('li', {}, el('strong', {}, member.name), role,
      own ? el('span', { class: 'account-self' }, '自分')
        : el('div', { class: 'account-row-actions' }, el('button', { type: 'button', class: 'ghost-button', 'aria-label': `${member.name}の担当を引き継ぐ`, onclick: () => root.WorkBoardHandover.open({ uid, name: member.name, members }) }, '引き継ぐ'),
          el('button', { type: 'button', class: 'ghost-button', 'aria-label': `${member.name}の端末を見る`, onclick: () => root.WorkBoardLogins.open({ uid, name: member.name }) }, '端末'),
          el('button', { type: 'button', class: 'ghost-button', onclick: () => void stopUse(uid, member) }, '利用を停止')));
  }
  // 担当したままの仕事の件数。数えられなくても、停止と再開は止めない。
  const workLeft = async name => {
    try { return (await company.openWork(name)).reduce((sum, place) => sum + place.tasks.length + place.schedules.length, 0); }
    catch (error) { console.warn('担当中の仕事を数えられませんでした', error); return null; }
  };
  async function stopUse(uid, member) {
    if (busy) return;
    report('担当中の仕事を確かめています…');
    const left = await workLeft(member.name);
    report('');
    const work = left ? `\n終わっていない担当の仕事が${left}件あります。停止した後でも、「利用を停止した人」から引き継げます。` : left === null ? '\n担当中の仕事の件数は、確かめられませんでした。' : '';
    if (!root.confirm(`${member.name}の利用を停止しますか？\nすべての部署からも外れます。本人の付箋やToDoは残り、「利用を停止した人」からいつでも再開できます。${work}`)) return;
    // 再開するときに入れ直す部署が分かるよう、外す前に名前を控える。読めなくても停止は進める。
    const places = await company.board().then(({ departments }) => departments.filter(item => item.members[uid]).map(item => item.name), error => { console.warn('入っている部署を確かめられませんでした', error); return []; });
    if (await saveWith(async () => ({ [`${path('members')}/${uid}`]: null, [`userBoards/${uid}/${session.roomId}`]: null, ...await company.follow(uid, null), ...await company.freeSeats([uid]) }),
      `${member.name}の利用を停止しました。`, ['member.stop', member.name, root.WorkBoardPersonDataCore.stopDetail(uid, places)])) await showStopped();
  }

  // 利用を停止した人。だれを停止したかは、操作の記録とログインの記録から求める。
  let stoppedTurn = 0;
  async function showStopped() {
    const mine = ++stoppedTurn, found = await company.stoppedPeople();
    if (mine !== stoppedTurn) return;
    stoppedSection.hidden = !found.length;
    stopped.replaceChildren(...found.map(stoppedRow));
  }
  function stoppedRow({ uid, name, places, at }) {
    const day = at ? `${new Date(at).toLocaleDateString('ja-JP')}に停止${places ? `・入っていた部署：${places}` : ''}` : '停止した日の記録なし', note = el('small', {}, day), role = roleSelect('editor', `${name}を再開するときの権限`, INVITE_ROLES);
    void workLeft(name).then(left => { note.textContent = left ? `${day}・担当のまま残っている仕事 ${left}件` : day; });
    return el('li', {}, el('div', {}, el('strong', {}, name), note), role, el('div', { class: 'account-row-actions' },
      el('button', { type: 'button', class: 'ghost-button', 'aria-label': `${name}の担当を引き継ぐ`, onclick: () => root.WorkBoardHandover.open({ uid, name, members }) }, '引き継ぐ'),
      el('button', { type: 'button', class: 'ghost-button', 'aria-label': `${name}の利用を再開`, onclick: () => {
        if (!uid) return inviteAgain(name, role.value);
        if (root.confirm(`${name}の利用を、「${ROLES[role.value]}」の権限で再開しますか？\n本人が前と同じ方法でログインすると、すぐに使えます。`)) void approve(uid, name, role.value);
      } }, '利用を再開')));
  }

  // 前のアカウントが分からない人は、招待リンクを作り直す。名前と権限を入れて、招待の欄へ移る。
  function inviteAgain(name, role) {
    const input = people.box.querySelector('#accountInviteName'), form = input.closest('form');
    input.value = name; form.querySelector('select').value = role;
    form.scrollIntoView({ block: 'center' }); input.focus({ preventScroll: true });
    report(`${name}の前のアカウントを確かめられないため、招待し直します。「招待リンクを作る」を押してください。`);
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
    if (busy) return;
    if (Object.values(members).some(member => sanitizeName(member.name) === name)) return report(`「${name}」は、いまの利用者が使っている名前です。`, true);
    const taking = await seatsFor([uid]);
    if (!taking || !await ensureAssignee(name)) return;
    await saveWith(async () => ({
      ...taking.changes, [`${path('members')}/${uid}`]: { role, name, ...(taking.seats[0] ? { seat: taking.seats[0] } : {}) },
      [`userBoards/${uid}/${session.roomId}`]: true,
      [`${path('requests')}/${uid}`]: null, ...(role === 'admin' ? await company.follow(uid, { role, name }) : {})
    }), `${name}が使えるようになりました。`, ['member.approve', name, ROLES[role]]);
    await showStopped();
  }

  function renderMembers() {
    if (!managesPeople || busy) return;
    const everyone = Object.entries(members).sort(([, a], [, b]) => a.name.localeCompare(b.name, 'ja')), words = find.value.normalize('NFKC').trim().toLowerCase();
    const found = everyone.filter(([, member]) => member.name.normalize('NFKC').toLowerCase().includes(words));
    findRow.hidden = everyone.length <= FIND_FROM;
    list.replaceChildren(...(found.length ? found.map(memberRow) : [el('li', {}, el('span', {}, 'この名前の利用者はいません。'))]));
    invited.replaceChildren(...openInvites().sort(([, a], [, b]) => b.expiresAt - a.expiresAt).map(inviteRow));
    const pending = Object.entries(requests);
    waitingSection.hidden = !pending.length;
    waiting.replaceChildren(...pending.map(requestRow));
    void showUsage();
  }
  async function showUsage() {
    const capacity = await company.capacity().catch(error => { console.warn('Capacity is unavailable', error); return null; });
    const waitingCount = openInvites().length;
    usage.hidden = !capacity?.plan;
    if (capacity?.plan) usage.textContent = `使える人数：${capacity.plan.seats}人のうち${capacity.used}人${waitingCount ? `（招待中の${waitingCount}人を含む）` : ''}`;
    if (!growth.contains(root.document.activeElement)) showGrowth(capacity);
  }
  // 人数と部署数の上限を増やす申し込み。運営者が承認すると、その場で上限が変わる。
  function showGrowth(capacity) {
    const { plan, request, answer } = company.company();
    growth.hidden = !capacity?.plan || !plan;
    if (growth.hidden) return;
    const send = async wanted => {
      if (busy) return;
      report('保存しています…');
      const result = await company.requestPlan(wanted);
      report(result.ok ? wanted ? '申し込みました。承認されると、上限が変わります。' : '申し込みを取り下げました。' : '保存できませんでした。もう一度お試しください。', !result.ok);
      showGrowth(capacity);
    };
    if (request) {
      return growth.replaceChildren(el('p', { class: 'account-note' }, `上限を増やす申し込みの返事を待っています（${request.seats}人・${request.departments}部署）。`),
        el('button', { type: 'button', class: 'ghost-button', onclick: () => void send(null) }, '申し込みを取り下げる'));
    }
    const field = (id, label, value, min, max) => { const input = el('input', { id, type: 'number', min, max, step: 1, inputmode: 'numeric' }); input.value = String(value); return [el('label', { for: id }, label), input]; };
    const seats = field('growthSeats', `人数の上限（いま${plan.seats}人）`, plan.seats, 1, core.LIMITS.seats), rooms = field('growthDepartments', `部署数の上限（いま${plan.departments}）`, plan.departments, 0, core.LIMITS.departments);
    const note = el('input', { id: 'growthNote', type: 'text', maxlength: '200', autocomplete: 'off' });
    const form = el('form', { class: 'account-board', novalidate: true }, ...seats, ...rooms, el('label', { for: 'growthNote' }, '理由（任意）'), note, el('div', {}, el('button', { type: 'submit', class: 'ghost-button' }, '申し込む')));
    form.addEventListener('submit', event => {
      event.preventDefault();
      const wanted = { seats: Number(seats[1].value), departments: Number(rooms[1].value), note: note.value.trim() };
      const fits = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
      if (!fits(wanted.seats, 1, core.LIMITS.seats) || !fits(wanted.departments, 0, core.LIMITS.departments)) return report(`人数は${core.LIMITS.seats}人まで、部署は${core.LIMITS.departments}までで入力してください。`, true);
      if (wanted.seats < plan.seats || wanted.departments < plan.departments) return report('いまの上限より少なくする申し込みはできません。減らしたいときは「問い合わせ」から連絡してください。', true);
      if (wanted.seats === plan.seats && wanted.departments === plan.departments) return report('いまの上限と同じです。増やしたい数を入力してください。', true);
      void send(wanted);
    });
    growth.replaceChildren(...(answer ? [el('p', { class: 'account-note' }, `前回の申し込み：${answer.ok ? '承認されました' : '見送りになりました'}。${answer.text || ''}`)] : []),
      el('details', { class: 'account-roles' }, el('summary', {}, '上限を増やす申し込み'), form));
  }
  // 申請とメンバーの一覧は、管理者が画面を開いている間だけ取得する。
  function watch() {
    if (!managesPeople || stop) return;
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
  // Originの明るい・暗い表示に合わせる。
  const themed = box => { box.dataset.theme = document.getElementById('modernOriginRoot')?.dataset.theme || 'light'; box.showModal(); };
  function open() { if (!dialog.open) themed(dialog); }
  // 部署を開いているときは、全社の画面へ移ってから開く。
  const OPEN_PEOPLE = 'people';
  function openPeople(tab = 'people') {
    if (!people) { if (company?.isCompanyAdmin()) root.location.assign(`${company.link(company.companyId())}&manage=${OPEN_PEOPLE}`); return; }
    if (people.box.open) { people.show(tab); return; }
    find.value = '';
    people.show(tab);
    watch();
    void company.load();
    void company.ready.then(showStopped).catch(error => console.warn('利用を停止した人を読めませんでした', error));
    themed(people.box);
  }
  const wanted = new URL(root.location.href);
  if (wanted.searchParams.get('manage') === OPEN_PEOPLE) {
    wanted.searchParams.delete('manage');
    root.history.replaceState(root.history.state, '', wanted);
    if (people) root.addEventListener('load', () => openPeople(), { once: true });
  }

  root.WorkBoardAccount = Object.freeze({ open, openPeople });
})(window);
