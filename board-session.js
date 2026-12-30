// ログイン、使用ボードの決定、Firebase接続をまとめて受け持つ唯一の入口。
// app.js と config.js は `WorkBoardSession.ready` を待ってから動くため、ログインと
// 権限の確認が終わるまで、ボードの画面もデータも読み込まれない。
// 実際の読み書きの可否は Realtime Database Rules が判定する（この画面は案内役）。
//
// firebaseConfig が無い場合だけ、従来どおり「端末内保存」の単独利用になる。
(function installBoardSession(root) {
  'use strict';
  if (root.WorkBoardSession) return;

  const SDK_BASE = 'https://www.gstatic.com/firebasejs/10.12.5/';
  const REQUEST_TIMEOUT_MS = 20000;
  const PASSWORD_MIN = 8;
  const USER_KEY = 'systemTaskUser';
  const ROOM_KEY = 'systemTaskRoomId';
  const OWNER_KEY = 'work-board-session-owner-v1';
  // 共用のパソコンの自動ログアウト（board-idle.js）。何分で切るかと、最後に操作した時刻。
  const IDLE_KEY = 'work-board-idle-minutes';
  const ACTIVE_KEY = 'work-board-last-active';
  const ROLES = Object.freeze({ admin: '管理者', editor: '編集者', contributor: '登録のみ', viewer: '閲覧者' });
  // 代理確認で開いた人の名前。許可の設定（account-rules.mjs の SUPPORT_NAME）と同じ。
  const SUPPORT_NAME = '運営者';
  const canEditAs = role => role === 'admin' || role === 'editor';
  // サーバーに正本があり、次のログイン時に取り直せる控えと、最近開いたものの記録だけを消す。
  // スターや表示設定など、この端末にしか無いものは含めない。
  const CACHE_PREFIXES = Object.freeze([
    'system-task-tasks:', 'system-task-schedules:', 'system-task-knowledge:', 'system-task-todos:',
    'system-task-start-dates:', 'system-business-memos:', 'system-task-users:',
    'system-task-user-colors:', 'system-task-week-hours:', 'system-task-people-groups:', 'system-task-statuses:', 'system-task-statuses-by-user:',
    'system-task-categories:', 'system-task-templates:', 'system-task-room-name:',
    'work-board-workflow-v148:', 'work-board-workflow-v152:', 'work-board-recent:', 'work-board-notice-later:'
  ]);

  const sanitizeRoomId = value => String(value || '').replace(/[.#$/\[\]]/g, '-').slice(0, 60);
  const sanitizeName = value => String(value || '').normalize('NFKC').replace(/\s+/g, '').slice(0, 12);
  // 企業のルームの中の場所。部署は d-、選んだ人だけの限定プロジェクトは p-。ボードの一覧には出さず、左メニューから開く。
  const isPrivateBoard = roomId => /^p-[a-z0-9]{20,40}$/.test(roomId);
  const isDepartment = roomId => /^d-[a-z0-9]{20,40}$/.test(roomId);
  const isInside = roomId => isPrivateBoard(roomId) || isDepartment(roomId);
  // 企業全体の管理者だけが使う「管理者ボード」（admin.html）。
  const isSitePage = document.documentElement.dataset.page === 'admin';
  const sharedPath = (roomId, child = '') => `roomsV2/${roomId}/shared${child ? `/${child}` : ''}`;
  const personalPath = (roomId, uid, child = '') => `roomsV2/${roomId}/personal/${uid}${child ? `/${child}` : ''}`;
  const accessPath = (roomId, child = '') => `roomsV2/${roomId}/access${child ? `/${child}` : ''}`;

  let current = null;
  let resolveReady;
  const ready = new Promise(resolve => { resolveReady = resolve; });
  let view = null;
  let connection = null;

  function readStorage(key) {
    try { return localStorage.getItem(key) || ''; } catch { return ''; }
  }
  function clearCachedBoardData() {
    try {
      Object.keys(localStorage)
        .filter(key => CACHE_PREFIXES.some(prefix => key.startsWith(prefix)))
        .forEach(key => localStorage.removeItem(key));
    } catch { /* 保存領域が使えない端末には控えも無い。 */ }
  }
  // 書きかけ（origin-drafts.js）は、ログインし直しても続けられるよう、ログアウトの操作をしたときだけ消す。
  function clearDrafts() {
    try { Object.keys(localStorage).filter(key => key.startsWith('work-board-draft:')).forEach(key => localStorage.removeItem(key)); }
    catch { /* 同上 */ }
  }
  // アイコンの未読数と、まだ登録していない「共有」の内容（origin-app-entry.js）も残さない。
  async function clearAppEntry() {
    await Promise.allSettled([navigator.clearAppBadge?.(), root.caches?.delete('matomia-share')]);
  }
  // 画面を閉じている間に、自動ログアウトの時間を過ぎていたか。
  const idleTooLong = () => {
    const minutes = Number(readStorage(IDLE_KEY)) || 0;
    return minutes > 0 && Date.now() - (Number(readStorage(ACTIVE_KEY)) || 0) > minutes * 60000;
  };
  function markActive() { try { localStorage.setItem(ACTIVE_KEY, String(Date.now())); } catch { /* 保存できない端末では、自動ログアウトも使えない */ } }
  function withTimeout(promise) {
    let timer = 0;
    const limit = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('request-timeout')), REQUEST_TIMEOUT_MS);
    });
    return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
  }
  // 招待リンク（#invite=…）。番号はサーバーへ送られるアドレスに含めないよう、# の後ろに置く。
  // 社外の人の招待は #guest=…。企業のメンバーには加わらず、決められた1つの場所だけを使う。
  const inviteOf = () => { const [, kind, token] = /^#(invite|guest)=([A-Za-z0-9]{32})$/.exec(location.hash) || []; return { guest: kind === 'guest', token: token || '' }; };
  const inviteLink = (roomId, token, guest = false) => `${location.origin}${location.pathname}?room=${encodeURIComponent(roomId)}#${guest ? 'guest' : 'invite'}=${token}`;
  const forgetInvite = () => history.replaceState(null, '', location.pathname + location.search);
  const isDenied = error => /permission[_ -]denied/i.test(`${error?.code || ''} ${error?.message || ''}`);

  // 自動テスト用のエミュレータ接続。本番のデータベースや一般のボードには使えない。
  function useEmulator(config, auth, db, sdk) {
    const test = root.WORK_BOARD_TEST;
    if (test?.emulator !== true) return;
    const host = String(test.host || '127.0.0.1');
    const port = Number(test.port || 9000);
    const authPort = Number(test.authPort || 9099);
    const validPort = value => Number.isInteger(value) && value >= 1 && value <= 65535;
    const localHost = host === '127.0.0.1' || host === 'localhost';
    const productionUrl = /firebaseio\.com|firebasedatabase\.app/i.test(String(config.databaseURL || ''));
    if (!localHost || !validPort(port) || !validPort(authPort) || productionUrl
      || !(requestedRoom() === '' || /^(?:test|b|d|p)-/.test(requestedRoom()))) {
      throw new Error('test-emulator-configuration-rejected');
    }
    sdk.auth.connectAuthEmulator(auth, `http://${host}:${authPort}`, { disableWarnings: true });
    sdk.database.connectDatabaseEmulator(db, host, port);
  }

  async function connect(config) {
    if (connection) return connection;
    if (root.WorkBoardDemo) return connection = withLogin(root.WorkBoardDemo.connect());
    const [appSdk, authSdk, database] = await withTimeout(Promise.all([
      import(`${SDK_BASE}firebase-app.js`),
      import(`${SDK_BASE}firebase-auth.js`),
      import(`${SDK_BASE}firebase-database.js`)
    ]));
    const sdk = { auth: authSdk, database };
    const app = appSdk.getApps().length ? appSdk.getApp() : appSdk.initializeApp(config);
    const auth = authSdk.getAuth(app);
    const db = database.getDatabase(app);
    useEmulator(config, auth, db, sdk);
    auth.languageCode = 'ja';
    await withTimeout(auth.authStateReady());
    return connection = withLogin({ app, auth, db, sdk });
  }
  const withLogin = parts => ({ ...parts, second: root.WorkBoardSecondFactor.create({ auth: parts.auth, sdk: parts.sdk.auth, element: el }),
    company: root.WorkBoardCompanyLogin.create({ auth: parts.auth, sdk: parts.sdk.auth }) });

  // メッセージ機能の旧方式が残した匿名の利用者は、ログイン済みとして扱わない。
  const accountOf = auth => auth.currentUser?.providerData?.some(item => item.providerId === 'password' || item.providerId === 'microsoft.com')
    ? auth.currentUser : null;

  function requestedRoom() {
    return sanitizeRoomId(new URLSearchParams(location.search).get('room'));
  }
  function read(path) {
    const { db, sdk } = connection;
    return withTimeout(sdk.database.get(sdk.database.ref(db, path))).then(snapshot => snapshot.val());
  }

  // ---- 画面 ----------------------------------------------------------------
  function el(tag, attributes = {}, ...children) {
    const node = document.createElement(tag);
    for (const [name, value] of Object.entries(attributes)) {
      if (value === false || value === null || value === undefined) continue;
      if (name.startsWith('on')) node.addEventListener(name.slice(2), value);
      else node.setAttribute(name, value === true ? '' : String(value));
    }
    node.append(...children.filter(child => child !== null && child !== undefined));
    return node;
  }
  function show(title, ...children) {
    if (!view) {
      view = el('section', { id: 'boardSession', class: 'board-session', 'aria-labelledby': 'boardSessionTitle' });
      document.body.append(view);
    }
    const heading = el('h1', { id: 'boardSessionTitle', tabindex: '-1' }, title);
    view.replaceChildren(el('div', { class: 'board-session-panel' },
      el('p', { class: 'board-session-brand' },
        el('img', { src: 'assets/matoria-icon.svg', alt: '', width: '28', height: '28' }), 'Matoria'),
      heading, ...children));
    (view.querySelector('[data-focus]') || heading).focus({ preventScroll: true });
  }
  function hide() { view?.remove(); view = null; }
  const status = (text = '', error = false) =>
    el('p', { class: `board-session-status${error ? ' is-error' : ''}`, role: error ? 'alert' : 'status' }, text);
  function setStatus(text, error = false) {
    const next = status(text, error);
    view?.querySelector('.board-session-status')?.replaceWith(next);
  }
  const button = (text, onclick, className = 'board-session-link') =>
    el('button', { type: 'button', class: className, onclick }, text);
  const signedInNote = email => el('p', { class: 'board-session-account' },
    `${email || 'Microsoftアカウント'} でログインしています。`, button('ログアウト', () => void leave()));

  async function whileBusy(form, work) {
    const controls = [...form.elements];
    controls.forEach(control => { control.disabled = true; });
    form.setAttribute('aria-busy', 'true');
    try { return await work(); }
    finally {
      form.removeAttribute('aria-busy');
      controls.forEach(control => { control.disabled = false; });
    }
  }

  function loginMessage(error) {
    const code = String(error?.code || '');
    // どちらが違うかを伝えると、登録済みのアドレスを推測できてしまう。
    if (/invalid-credential|wrong-password|user-not-found|invalid-email|invalid-login/.test(code)) {
      return 'メールアドレスまたはパスワードが違います。';
    }
    if (/user-disabled/.test(code)) return 'このアカウントは停止されています。管理者へご連絡ください。';
    if (/too-many-requests/.test(code)) return '続けて失敗したため、一時的にログインできません。しばらく待ってからお試しください。';
    if (/network|timeout/.test(`${code} ${error?.message || ''}`)) return '通信できませんでした。接続を確認して、もう一度お試しください。';
    return 'ログインできませんでした。もう一度お試しください。';
  }

  // メールアドレスとパスワードの入力。ログインと、招待からの利用開始で共用する。
  function accountFields(passwordKind) {
    const email = el('input', {
      id: 'boardSessionEmail', name: 'email', type: 'email', autocomplete: 'username', required: true, 'data-focus': true
    });
    const password = el('input', {
      id: 'boardSessionPassword', name: 'password', type: 'password', autocomplete: passwordKind, required: true
    });
    const reveal = el('button', { type: 'button', class: 'board-session-reveal', 'aria-pressed': 'false', onclick: () => {
      const visible = password.type === 'password';
      password.type = visible ? 'text' : 'password';
      reveal.setAttribute('aria-pressed', String(visible));
      reveal.textContent = visible ? '隠す' : '表示';
    } }, '表示');
    const keep = el('input', { id: 'boardSessionKeep', name: 'keep', type: 'checkbox' });
    const nodes = [el('label', { for: 'boardSessionEmail' }, 'メールアドレス'), email,
      el('label', { for: 'boardSessionPassword' }, passwordKind === 'new-password' ? `パスワード（${PASSWORD_MIN}文字以上）` : 'パスワード'),
      el('div', { class: 'board-session-password' }, password, reveal),
      el('label', { class: 'board-session-check', for: 'boardSessionKeep' }, keep,
        el('span', {}, 'ログインしたままにする', el('small', {}, '自分専用のパソコンだけで選んでください。')))];
    const persist = () => connection.sdk.auth.setPersistence(connection.auth, keep.checked
      ? connection.sdk.auth.browserLocalPersistence : connection.sdk.auth.browserSessionPersistence);
    return { email, password, nodes, persist };
  }

  // 会社のMicrosoftアカウントでのログイン。使えるように設定するまでは、ボタンを出さない。
  function companyButton(form, text, persist, after) {
    if (!connection.company.enabled) return null;
    return button(text, () => {
      setStatus('Microsoftの画面で、続きを進めてください。');
      void whileBusy(form, async () => {
        try { await persist(); await connection.company.signIn(); return true; }
        catch (error) {
          if (connection.second.isNeeded(error)) { showCode(error); return false; }
          console.warn('Microsoftアカウントでログインできませんでした', error);
          setStatus(connection.company.messageOf(error), true);
          return false;
        }
      }).then(ok => { if (ok) { markActive(); return after(); } });
    }, 'board-session-secondary');
  }

  function showLogin(notice = '') {
    if (!isSitePage) clearCachedBoardData();
    // 未読数だけを消す。「共有」の内容は、ログインした後に使うので残す。
    void navigator.clearAppBadge?.().catch(() => {});
    const { email, password, nodes, persist } = accountFields('current-password');
    const form = el('form', { class: 'board-session-form', novalidate: true }, ...nodes,
      status(notice, Boolean(notice)),
      el('button', { type: 'submit', class: 'board-session-primary' }, 'ログイン'));
    form.addEventListener('submit', event => {
      event.preventDefault();
      const address = email.value.trim(), secret = password.value;
      if (!address || !secret) return setStatus('メールアドレスとパスワードを入力してください。', true);
      setStatus('確認しています…');
      void whileBusy(form, async () => {
        const { auth, sdk } = connection;
        try {
          await persist();
          await withTimeout(sdk.auth.signInWithEmailAndPassword(auth, address, secret));
        } catch (error) {
          if (connection.second.isNeeded(error)) return showCode(error);
          setStatus(loginMessage(error), true);
          return false;
        }
        return true;
      }).then(ok => {
        if (ok === undefined) return;
        if (ok) { markActive(); return enter(); }
        password.value = '';
        password.focus();
      });
    });
    show('ログイン', form, companyButton(form, '会社のMicrosoftアカウントでログイン', persist, () => enter()), button('パスワードを設定・再設定する', () => showReset(email.value.trim())),
      el('a', { class: 'board-session-link', href: 'about.html' }, 'Matoriaについて'));
  }

  // 2段階認証を使っている人の、パスワードの次の画面。
  function showCode(error) {
    show('確認コードを入力', connection.second.challenge(error, () => { markActive(); return enter(); }),
      el('p', {}, 'スマートフォンをなくしたときは、企業の管理者に「端末」の画面から2段階認証を外してもらってください。'), button('ログインへ戻る', () => showLogin()));
  }
  // 企業が全員に2段階認証を求めていて、このログインではまだ使っていないとき。
  function showSecondFactor(account, reopen) {
    clearCachedBoardData();
    const again = notice => connection.sdk.auth.signOut(connection.auth).then(() => showLogin(notice));
    if (connection.second.enrolled().length) return again('この企業では2段階認証が必要です。もう一度ログインして、コードを入力してください。');
    show('2段階認証を設定してください', el('p', {}, 'この企業では、ログインに2段階認証が必要です。設定が終わると、続きから使えます。'),
      connection.second.setup(async () => await connection.second.used(true) ? reopen() : again('設定できました。もう一度ログインして、コードを入力してください。')), signedInNote(account.email));
  }

  function showReset(address) {
    const email = el('input', {
      id: 'boardSessionEmail', name: 'email', type: 'email', autocomplete: 'username', required: true, 'data-focus': true
    });
    email.value = address;
    const form = el('form', { class: 'board-session-form', novalidate: true },
      el('label', { for: 'boardSessionEmail' }, 'メールアドレス'), email, status(),
      el('button', { type: 'submit', class: 'board-session-primary' }, '設定用のメールを送る'));
    form.addEventListener('submit', event => {
      event.preventDefault();
      const target = email.value.trim();
      if (!target) return setStatus('メールアドレスを入力してください。', true);
      setStatus('送信しています…');
      void whileBusy(form, async () => {
        const { auth, sdk } = connection;
        try { await withTimeout(sdk.auth.sendPasswordResetEmail(auth, target)); }
        catch (error) {
          // 未登録のアドレスでも同じ案内を出し、登録の有無を知らせない。
          if (!/user-not-found|invalid-email|invalid-recipient/.test(String(error?.code || ''))) {
            return setStatus(loginMessage(error).replace('ログイン', '送信'), true);
          }
        }
        setStatus('登録されているアドレスであれば、設定用のメールが届きます。届かない場合は管理者へご連絡ください。');
      });
    });
    show('パスワードの設定', el('p', {}, 'パスワードを決めるためのメールを送ります。'), form,
      button('ログインへ戻る', () => showLogin()));
  }

  // ---- 招待 ----------------------------------------------------------------
  async function readInvite() {
    const { guest, token } = inviteOf(), roomId = requestedRoom();
    if (!token || !roomId) return null;
    const invite = await read(accessPath(roomId, `${guest ? 'guestInvites' : 'invites'}/${token}`));
    return { token, roomId, guest, ...(invite || {}), open: Boolean(invite) && !invite.usedBy && invite.expiresAt > Date.now() };
  }
  const dayText = at => { const d = new Date(at); return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`; };
  const inviteNote = invite => el('dl', { class: 'account-profile' }, el('dt', {}, 'ボード'), el('dd', {}, invite.board),
    el('dt', {}, 'あなたの名前'), el('dd', {}, invite.name), el('dt', {}, '権限'), el('dd', {}, ROLES[invite.role] || invite.role),
    ...(invite.guest ? [el('dt', {}, '使える期間'), el('dd', {}, `${dayText(invite.until)}まで`)] : []));
  // 招待を使用済みにすることと、メンバーに加わることを、1回の更新で行う。片方だけが残ることはない。
  // 招待で部署が決まっていれば、その部署にも同じ更新で加わる。招待中の席は、そのまま本人の席になる。
  async function join(invite) {
    if (invite.guest) return joinAsGuest(invite);
    const { db, sdk } = connection, { uid } = accountOf(connection.auth), usedAt = sdk.database.serverTimestamp();
    const seat = invite.seat ? { [accessPath(invite.roomId, `seats/s${invite.seat}`)]: uid } : {};
    const into = roomId => ({
      [accessPath(roomId, `members/${uid}`)]: { role: invite.role, name: invite.name, invite: invite.token, ...(invite.seat && roomId === invite.roomId ? { seat: invite.seat } : {}) },
      [accessPath(roomId, `invites/${invite.token}/usedBy`)]: uid,
      [accessPath(roomId, `invites/${invite.token}/usedAt`)]: usedAt,
      [`userBoards/${uid}/${roomId}`]: true
    });
    await withTimeout(sdk.database.update(sdk.database.ref(db), Object.assign({ [accessPath(invite.roomId, `requests/${uid}`)]: null }, seat, ...[invite.roomId, ...Object.keys(invite.departments || {})].map(into))));
    forgetInvite();
  }
  // 社外の人は、企業には「社外の人」の記録だけを、使う場所にはメンバーとしての記録を残す。
  async function joinAsGuest({ roomId, token, place, name, role, until, seat }) {
    const { db, sdk } = connection, { uid } = accountOf(connection.auth), { ref, update, serverTimestamp } = sdk.database, used = accessPath(roomId, `guestInvites/${token}`);
    await withTimeout(update(ref(db), {
      [accessPath(roomId, `guests/${uid}`)]: { place, name, role, until, seat, invite: token }, [accessPath(roomId, `guestSeats/s${seat}`)]: uid,
      [`${used}/usedBy`]: uid, [`${used}/usedAt`]: serverTimestamp(),
      [accessPath(place, `members/${uid}`)]: { role, name, guest: true }, [`userBoards/${uid}/${place}`]: true
    }));
    history.replaceState(null, '', `${location.pathname}?room=${encodeURIComponent(place)}`);
  }
  // 社外の人の招待を使えない人。企業のメンバーと、すでに別の場所を使っている社外の人。
  async function guestRefusal(invite, assigned, uid) {
    if (assigned.some(board => board.id === invite.roomId)) return 'あなたは、この企業のメンバーです。社外の人としての参加はできません。';
    return await read(accessPath(invite.roomId, `guests/${uid}`)) ? 'すでに社外の人として、この企業の別の場所を使っています。場所を変えるときは、招待した人へ相談してください。' : '';
  }
  function signUpMessage(error) {
    const code = String(error?.code || '');
    if (/email-already-in-use/.test(code)) return 'このメールアドレスは登録済みです。下の「ログインして参加する」から進んでください。';
    if (/invalid-email/.test(code)) return 'メールアドレスの形を確かめてください。';
    if (/weak-password|password-does-not-meet/.test(code)) return 'もう少し長く、推測されにくいパスワードにしてください。';
    if (/admin-restricted-operation|operation-not-allowed/.test(code)) return 'いまは新しい登録を受け付けていません。招待した管理者へご連絡ください。';
    return loginMessage(error).replace('ログイン', '登録');
  }
  function showSignUp(invite) {
    clearCachedBoardData();
    const { email, password, nodes, persist } = accountFields('new-password');
    const form = el('form', { class: 'board-session-form', novalidate: true }, ...nodes, status(),
      el('button', { type: 'submit', class: 'board-session-primary' }, '登録して参加する'));
    form.addEventListener('submit', event => {
      event.preventDefault();
      const address = email.value.trim(), secret = password.value;
      if (!address) return setStatus('メールアドレスを入力してください。', true);
      if (secret.length < PASSWORD_MIN) return setStatus(`パスワードは${PASSWORD_MIN}文字以上にしてください。`, true);
      setStatus('登録しています…');
      void whileBusy(form, async () => {
        try {
          await persist();
          await withTimeout(connection.sdk.auth.createUserWithEmailAndPassword(connection.auth, address, secret));
          return true;
        } catch (error) { setStatus(signUpMessage(error), true); return false; }
      }).then(ok => { if (ok) { markActive(); return enterWith(invite); } });
    });
    show('ボードに招待されています', inviteNote(invite), el('p', {}, 'ログインに使うメールアドレスと、パスワードを決めてください。'), form,
      companyButton(form, '会社のMicrosoftアカウントで参加する', persist, () => enterWith(invite)),
      button('すでに登録がある方は、ログインして参加する', () => showLogin()));
  }
  // すでにログインしている人は、確かめてから参加する。
  function showJoin(invite, notice = '') {
    const confirm = el('button', { type: 'button', class: 'board-session-primary', 'data-focus': true, onclick: () => { confirm.disabled = true; void enterWith(invite); } }, '参加する');
    show('ボードに招待されています', inviteNote(invite), status(notice, Boolean(notice)), confirm, signedInNote(accountOf(connection.auth).email));
  }
  async function enterWith(invite) {
    setStatus('参加しています…');
    try { await join(invite); }
    catch (error) {
      console.warn('Invitation was not accepted', error);
      return isDenied(error) ? enter() : showJoin(invite, '参加できませんでした。通信を確認して、もう一度お試しください。');
    }
    await enter();
  }

  function showBoards(boards, unavailable = '') {
    clearCachedBoardData();
    show('使用するボードを選ぶ', unavailable
      ? status('指定されたボードを使う権限がありません。使用するボードを選んでください。', true) : null,
      el('ul', { class: 'board-session-boards' }, ...boards.map(board => el('li', {},
        el('button', { type: 'button', class: 'board-session-board', onclick: () => void openBoard(board.id, boards) },
          el('strong', {}, board.name || (board.outside ? '社外の人として使う場所' : board.id)), board.outside ? el('small', {}, '社外の人として参加') : board.name ? el('small', {}, board.id) : null)))),
      unavailable ? button('指定されたボードの利用を申請する', () => showRequest(unavailable, false)) : null,
      siteLink(), signedInNote(accountOf(connection.auth).email));
  }

  // 部署と限定プロジェクトは、申請では入れない。見られる人は、それぞれの管理者が選ぶ。
  function showInside(account, roomId) {
    clearCachedBoardData();
    const [title, text] = isDepartment(roomId) ? ['この部署は開けません', '部署に入っている人だけが開けます。必要なときは、部署か企業の管理者へ相談してください。']
      : ['このプロジェクトは開けません', '選ばれた人だけが見られるプロジェクトです。必要なときは、ボードの管理者へ相談してください。'];
    show(title, el('p', {}, text), homeButton(), signedInNote(account.email));
  }
  const homeButton = () => button('自分のボードへ戻る', () => location.assign(location.pathname), 'board-session-primary');
  function showGuestOver(account) {
    clearCachedBoardData();
    show('利用できる期間が終わりました', el('p', {}, '続けて使うときは、招待した人へ期間を延ばしてもらってください。'), signedInNote(account.email));
  }
  // 企業の利用が止められているとき。データは残っているので、消えたと思われないようにする。
  function showPaused(account, paused) {
    clearCachedBoardData();
    show('いまは利用を停止しています', el('p', {}, 'タスクや文書は残っています。再開すると、続きから使えます。'), paused.reason ? el('p', {}, `理由：${paused.reason}`) : null,
      el('p', {}, '詳しくは、自分の企業の管理者へ確認してください。'), button('もう一度確認する', () => location.reload(), 'board-session-primary'), siteLink(), signedInNote(account.email));
  }

  // ---- 管理者ボード ----------------------------------------------------------
  let siteAdmin = false;
  const siteLink = () => siteAdmin ? el('p', {}, el('a', { class: 'board-session-link', href: 'admin.html' }, '管理者ボードを開く')) : null;
  async function enterSite(account) {
    if (!siteAdmin) return show('この画面は開けません', el('p', {}, '管理者ボードは、Matoria全体の管理者だけが使えます。'),
      button('自分のボードへ戻る', () => location.assign('./'), 'board-session-primary'), signedInNote(account.email));
    const { app, auth, db, sdk } = connection;
    current = Object.freeze({ account: true, site: true, uid: account.uid, email: account.email, app, auth, db, sdk });
    sdk.auth.onAuthStateChanged(auth, next => { if (next?.uid !== account.uid) location.reload(); });
    hide();
    resolveReady(current);
  }

  // 代理確認。企業の管理者が許した場所を、許した時間だけ、読むことだけできる。開き始めるのは管理者ボードから。
  const supportOpen = item => Boolean(item?.openedAt) && item.until > Date.now();
  function showSupportClosed(account) {
    clearCachedBoardData();
    show('この場所は開けません', el('p', {}, '代理確認を許された時間が終わったか、まだ始めていません。許された場所は、管理者ボードの企業の画面から開きます。'), siteLink(), homeButton(), signedInNote(account.email));
  }

  // 利用を停止された人の端末にも、ボードの控えを残さない。
  function showRequest(roomId, pending, notice = '') {
    clearCachedBoardData();
    const account = accountOf(connection.auth);
    if (!roomId) {
      return show('使えるボードがありません',
        el('p', {}, '管理者から届いたボードのリンクを開くと、利用を申請できます。'), siteLink(), signedInNote(account.email));
    }
    if (pending) {
      return show('承認を待っています', notice ? status(notice, true) : null,
        el('p', {}, '管理者が承認すると、このボードを開けるようになります。'),
        el('button', { type: 'button', class: 'board-session-primary', onclick: () => void enter() }, 'もう一度確認する'),
        signedInNote(account.email));
    }
    const name = el('input', {
      id: 'boardSessionName', name: 'name', type: 'text', maxlength: '12', autocomplete: 'family-name', required: true, 'data-focus': true
    });
    const form = el('form', { class: 'board-session-form', novalidate: true },
      el('label', { for: 'boardSessionName' }, 'お名前'), name, status(),
      el('button', { type: 'submit', class: 'board-session-primary' }, '利用を申請する'));
    form.addEventListener('submit', event => {
      event.preventDefault();
      const value = sanitizeName(name.value);
      if (!value) return setStatus('お名前を入力してください。', true);
      setStatus('送信しています…');
      void whileBusy(form, async () => {
        const { db, sdk } = connection;
        try {
          await withTimeout(sdk.database.set(
            sdk.database.ref(db, accessPath(roomId, `requests/${account.uid}`)),
            { email: account.email, name: value, requestedAt: sdk.database.serverTimestamp() }));
          showRequest(roomId, true);
        } catch (error) {
          setStatus('申請を送れませんでした。接続を確認して、もう一度お試しください。', true);
        }
      });
    });
    show('このボードの利用を申請する', notice ? el('p', { class: 'board-session-status is-error', role: 'alert' }, notice) : null, el('p', {}, '管理者の承認後に使えるようになります。'), form, signedInNote(account.email));
  }

  function showFailure(error) {
    console.error('Board session could not be confirmed', error);
    show('ボードを開けませんでした',
      el('p', {}, 'ログインと権限を確認できませんでした。通信の状態を確認して、もう一度お試しください。'),
      el('button', { type: 'button', class: 'board-session-primary', onclick: () => location.reload() }, 'もう一度試す'),
      el('a', { class: 'board-session-link', href: 'status.html' }, '稼働状況を確かめる'));
  }

  // ---- 進行 ----------------------------------------------------------------
  async function enter() {
    try {
      if (accountOf(connection.auth) && idleTooLong()) {
        await connection.sdk.auth.signOut(connection.auth);
        return showLogin('しばらく操作がなかったため、ログアウトしました。');
      }
      const account = accountOf(connection.auth), invite = isSitePage ? null : await readInvite();
      if (invite && !invite.open) forgetInvite();
      const closed = invite && !invite.open ? 'この招待リンクは、期限が切れたか、使用済みです。初めての方は、招待した人に新しいリンクを頼んでください。' : '';
      if (!account) return invite?.open ? showSignUp(invite) : showLogin(closed);
      siteAdmin = await read(`siteAdmins/${account.uid}`).then(value => value === true, () => false);
      if (isSitePage) return await enterSite(account);
      const assigned = Object.entries(await read(`userBoards/${account.uid}`) || {})
        .filter(([, allowed]) => allowed === true).map(([id]) => ({ id, name: '' }));
      const requested = requestedRoom(), companies = assigned.filter(board => !isInside(board.id)), everything = withOutside(companies, assigned);
      if (invite?.guest && invite.open) {
        const refusal = await guestRefusal(invite, assigned, account.uid);
        if (!refusal) return showJoin(invite);
        forgetInvite();
        return show('この招待は使えません', el('p', {}, refusal), homeButton(), signedInNote(account.email));
      }
      if (requested && assigned.some(board => board.id === requested)) { if (invite) forgetInvite(); return await openBoard(requested, everything); }
      if (invite?.open) return showJoin(invite);
      if (requested && siteAdmin) return supportOpen(await read(`siteSupport/${requested}`)) ? await openBoard(requested, companies, true) : showSupportClosed(account);
      const boards = await everything;
      if (!requested && boards.length === 1) return await openBoard(boards[0].id, boards);
      if (isInside(requested)) return showInside(account, requested);
      if (!boards.length) {
        const target = requested || sanitizeRoomId(readStorage(ROOM_KEY));
        return showRequest(target, Boolean(target && await read(accessPath(target, `requests/${account.uid}`))), closed);
      }
      await Promise.all(boards.map(async board => {
        board.name = String(await read(sharedPath(board.id, 'meta/roomName')).catch(() => '') || '');
      }));
      showBoards(boards, requested);
    } catch (error) { showFailure(error); }
  }

  // 社外の人として使う場所。企業のメンバーではないため、企業の一覧に加えて選べるようにする。
  async function withOutside(companies, assigned) {
    const found = await Promise.all(assigned.filter(board => isInside(board.id)).map(async board => {
      const origin = await read(accessPath(board.id, 'origin')).catch(() => null), company = origin && (origin.company || origin.from);
      return company && !companies.some(item => item.id === company) ? { ...board, outside: true } : null;
    }));
    return [...companies, ...found.filter(Boolean)];
  }

  async function openBoard(roomId, choices, support = false) {
    let companyId = roomId;
    try {
      const { app, auth, db, sdk } = connection;
      const account = accountOf(auth);
      // 部署と限定プロジェクトは、どの企業のものかを先に確かめる。
      const origin = isInside(roomId) ? await read(accessPath(roomId, 'origin')) : null;
      companyId = origin ? String(origin.company || origin.from) : roomId;
      const [members, trialEnd, boards] = await Promise.all([read(accessPath(roomId, 'members')), read(`companies/${companyId}/trialEnd`), choices]);
      const member = support ? { role: 'viewer', name: SUPPORT_NAME } : members?.[account.uid];
      const outside = support ? 'support' : member?.guest ? 'guest' : '';
      const endPath = support ? `siteSupport/${roomId}/until` : accessPath(companyId, `guests/${account.uid}/until`), until = outside ? await read(endPath) : null;
      const user = sanitizeName(member?.name);
      if (!Object.hasOwn(ROLES, member?.role || '') || !user) throw new Error('membership-unavailable');

      const url = new URL(location.href);
      url.searchParams.set('room', roomId);
      history.replaceState(null, '', url);
      // 表示の初期設定は、ログイン前に端末の利用者名から読まれる。
      // 利用者やボードが変わったときは、正しい名前で読み込み直す。
      const changed = readStorage(USER_KEY) !== user || readStorage(ROOM_KEY) !== roomId;
      if (readStorage(OWNER_KEY) !== account.uid) clearCachedBoardData();
      localStorage.setItem(OWNER_KEY, account.uid);
      localStorage.setItem(USER_KEY, user);
      localStorage.setItem(ROOM_KEY, roomId);
      if (changed) return location.reload();

      const directory = new Map();
      const remember = value => {
        directory.clear();
        Object.entries(value || {}).forEach(([uid, item]) => directory.set(sanitizeName(item?.name), uid));
      };
      remember(members);
      // お試し期間が過ぎた企業は、読むことだけできる（許可の設定も同じ判定で断る）。
      const readOnly = support || Number.isFinite(trialEnd) && trialEnd < Date.now();
      if (support) await recordSupport(roomId, account.uid);
      current = Object.freeze({
        // outside は、企業のメンバーではない人。guest は社外の人、support は代理確認。until は、使える最後の時刻。
        outside, until,
        account: true, uid: account.uid, email: account.email, since: Date.parse(account.metadata?.creationTime) || 0, user, role: member.role, roleLabel: ROLES[member.role],
        // canAdd は、タスクの登録とコメントだけができる人（登録のみ）を含む。
        canEdit: canEditAs(member.role) && !readOnly, canAdd: member.role !== 'viewer' && !readOnly, readOnly,
        // 付箋とToDoは、部署を切り替えても同じものを出すため、企業のルームに置く。Ver.711までの限定プロジェクトだけは、その中に置いたまま。
        roomId, companyId, homeId: outside || origin && !origin.company ? roomId : companyId, siteAdmin,
        boardCount: boards.length, app, auth, db, sdk, second: connection.second, company: connection.company,
        uidFor: name => directory.get(sanitizeName(name)) || '',
        nameOf: uid => [...directory].find(([, value]) => value === uid)?.[0] || ''
      });
      watchAccess(roomId, account.uid, support ? null : member, remember);
      if (outside) watchEnd(endPath, until);
      if (!support) { watchTrial(companyId, readOnly); watchLoginDays(companyId, account); }
      hide();
      resolveReady(current);
    } catch (error) {
      if (isDenied(error)) {
        const account = accountOf(connection.auth);
        if (support) return showSupportClosed(account);
        const { auth_time: login } = (await account.getIdTokenResult()).claims;
        if (await read(accessPath(companyId, `logins/${account.uid}/s${login}/out`)).catch(() => null)) {
          await connection.sdk.auth.signOut(connection.auth);
          return showLogin('この端末は、ログインしている端末の一覧から外されました。続けて使うときは、もう一度ログインしてください。');
        }
        const paused = await read(`companies/${companyId}/paused`).catch(() => null), days = paused ? null : await read(accessPath(companyId, 'loginDays')).catch(() => null);
        if (days && Date.now() >= (Number(login) + days * 86400) * 1000) {
          await connection.sdk.auth.signOut(connection.auth);
          return showLogin(`この企業では、${days}日ごとにログインし直します。もう一度ログインしてください。`);
        }
        if (!paused && await read(accessPath(companyId, 'secondFactor')).catch(() => null) && !await connection.second.used()) return showSecondFactor(account, () => openBoard(roomId, choices));
        const guestEnd = isInside(roomId) ? await read(accessPath(companyId, `guests/${account.uid}/until`)).catch(() => null) : null;
        if (guestEnd && guestEnd <= Date.now()) return showGuestOver(account);
        return paused ? showPaused(account, paused) : isInside(roomId) ? showInside(account, roomId) : showRequest(roomId, false);
      }
      showFailure(error);
    }
  }

  // 利用停止・権限変更・別タブでのログアウトは、開いている画面にもすぐ反映する。
  function watchAccess(roomId, uid, member, remember) {
    const { auth, db, sdk } = connection;
    sdk.database.onValue(sdk.database.ref(db, accessPath(roomId, 'members')), snapshot => {
      const next = snapshot.val();
      if (member && (next?.[uid]?.role !== member.role || next?.[uid]?.name !== member.name)) return location.reload();
      remember(next);
    }, () => location.reload());
    sdk.auth.onAuthStateChanged(auth, account => { if (account?.uid !== uid) location.reload(); });
  }

  // 代理確認で開いたことを、企業の管理者が確かめられるよう、その場所の「操作の記録」に残す。残せなければ開かない。
  async function recordSupport(roomId, uid) {
    const { db, sdk } = connection, { ref, push, set, serverTimestamp } = sdk.database;
    await withTimeout(set(push(ref(db, `roomsV2/${roomId}/audit`)), { at: serverTimestamp(), uid, name: SUPPORT_NAME, action: 'support.open', target: '運営者による確認' }));
  }
  // 社外の人と代理確認の、使える最後の時刻。過ぎたときと変わったときは読み込み直し、開けるかどうかは openBoard が決める。
  function watchEnd(path, end) {
    const { db, sdk } = connection, LONGEST = 86400000;
    const check = () => { const left = end - Date.now(); if (left <= 0) location.reload(); else setTimeout(check, Math.min(left + 1000, LONGEST)); };
    check();
    sdk.database.onValue(sdk.database.ref(db, path), snapshot => { if (snapshot.val() !== end) location.reload(); }, () => location.reload());
  }

  // お試し期間が終わったとき、延びたとき、正式な契約になったときに、開いている画面へ反映する。
  function watchTrial(companyId, readOnly) {
    const { db, sdk } = connection, LONGEST = 86400000;
    let end = null, timer = 0;
    const check = () => {
      clearTimeout(timer);
      if ((Number.isFinite(end) && end < Date.now()) !== readOnly) return location.reload();
      if (Number.isFinite(end) && !readOnly) timer = setTimeout(check, Math.min(end - Date.now() + 1000, LONGEST));
    };
    sdk.database.onValue(sdk.database.ref(db, `companies/${companyId}/trialEnd`), snapshot => { end = snapshot.val(); check(); }, () => {});
  }
  // 企業が決めた日数を過ぎたら読み込み直す。ログイン画面へ戻すのは、開き直したときの同じ処理（openBoard）が行う。
  function watchLoginDays(companyId, account) {
    const { db, sdk } = connection, LONGEST = 86400000;
    let days = null, timer = 0, login = 0;
    const check = () => {
      clearTimeout(timer);
      if (!days || !login) return;
      const left = (login + days * 86400) * 1000 - Date.now();
      if (left <= 0) return location.reload();
      timer = setTimeout(check, Math.min(left + 1000, LONGEST));
    };
    void account.getIdTokenResult().then(({ claims }) => { login = Number(claims.auth_time); check(); });
    sdk.database.onValue(sdk.database.ref(db, accessPath(companyId, 'loginDays')), snapshot => { days = snapshot.val(); check(); }, () => {});
  }
  // keepDrafts は自動ログアウトのとき。書きかけは、同じ人がログインし直すと続けられる。
  async function leave({ keepDrafts = false } = {}) {
    // この端末への届け先は、ログインの印があるうちに消す。
    await root.WorkBoardPush?.release().catch(error => console.warn('お知らせの届け先を消せませんでした', error));
    await root.WorkBoardLogins?.left().catch(error => console.warn('ログアウトを記録できませんでした', error));
    await connection.sdk.auth.signOut(connection.auth);
    clearCachedBoardData();
    if (!keepDrafts) clearDrafts();
    await clearAppEntry();
    try { [USER_KEY, OWNER_KEY].forEach(key => localStorage.removeItem(key)); } catch { /* 同上 */ }
    location.reload();
  }
  // 複数のボードを使える人が、一覧へ戻るときに使う。
  function chooseBoard() { location.assign(location.pathname); }

  async function start() {
    const config = root.firebaseConfig || {};
    if (!config.apiKey || !config.databaseURL) {
      current = Object.freeze({ account: false });
      return resolveReady(current);
    }
    // SDKの取得は画面の解析と並行して進め、表示だけを解析完了まで待つ。
    const connected = connect(config).then(() => null, error => error);
    if (document.readyState === 'loading') {
      await new Promise(resolve => document.addEventListener('DOMContentLoaded', resolve, { once: true }));
    }
    const failure = await connected;
    if (failure) showFailure(failure);
    else await enter();
  }

  // ボードの機能を受け持つサーバー（添付・お知らせ・管理者ボード）を呼ぶ。設定は config.js の WORK_BOARD_○○。
  // 自動テストでは、本番のサーバーへ決してつながない。
  function service(setting, name) {
    function endpoint() {
      const value = root[setting];
      if (value?.enabled !== true || typeof value.endpoint !== 'string') return null;
      const allowed = root.WORK_BOARD_TEST?.emulator === true ? `https://${name}.example.test/` : /^https:\/\/[a-z0-9]{20}\.supabase\.co\/functions\/v1\//.exec(value.endpoint)?.[0] + `workboard-${name}`;
      return value.endpoint === allowed ? value.endpoint + (/^[a-z]{2}-[a-z]+-\d$/.test(value.region || '') ? `?forceFunctionRegion=${value.region}` : '') : null;
    }
    // take は、JSON以外の答え（ファイルの中身）を受け取るときに使う。
    async function call(headers, body, time, take = async () => null) {
      const controller = new AbortController(), timer = setTimeout(() => controller.abort(), time);
      try {
        const token = await current?.auth?.currentUser?.getIdToken();
        if (!token) return { status: 'forbidden' };
        const response = await root.fetch(endpoint(), { method: 'POST', headers: { Authorization: `Bearer ${token}`, ...headers }, body, mode: 'cors', credentials: 'omit', cache: 'no-store', redirect: 'error', signal: controller.signal });
        const value = await take(response) || await response.json();
        return typeof value?.status === 'string' ? value : { status: 'unavailable' };
      } catch (error) { console.warn(`サーバー（${name}）に届きませんでした`, error); return { status: 'unavailable' }; } finally { clearTimeout(timer); }
    }
    return Object.freeze({ endpoint, call, ask: (action, payload, time) => call({ 'Content-Type': 'application/json' }, JSON.stringify({ action, payload }), time) });
  }

  root.WorkBoardSession = Object.freeze({
    ready, service, current: () => current, ROLES, inviteLink, sharedPath, personalPath, accessPath, sanitizeName, element: el, signOut: leave, IDLE_KEY, ACTIVE_KEY, chooseBoard, isPrivateBoard, isDepartment, SUPPORT_NAME
  });
  void start();
})(window);
