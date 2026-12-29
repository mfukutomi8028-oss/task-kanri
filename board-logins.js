// だれが、いつ、どの端末でログインしているか。本人は自分の分、企業の管理者はメンバーの分を見て、覚えのない端末を外せる。
// 番号は s とログインした時刻（秒）。外した端末は、許可の設定（account-rules.mjs の keptIn）とサーバーの両方が断る。
// 場所は推定しない。端末の名前はブラウザーが名乗るもので、証明にはならない。
(function installBoardLogins(root) {
  'use strict';
  const board = root.WorkBoardSession, session = board?.current();
  if (root.WorkBoardLogins || !session?.account || session.outside === 'support') return;
  const el = board.element, KEEP = 90 * 86400000, { ref, get, update, onValue, serverTimestamp } = session.sdk.database;
  const pathOf = (uid, login = '', room = session.companyId) => board.accessPath(room, `logins/${uid}${login ? `/${login}` : ''}`);
  const systems = [[/iPhone/, 'iPhone'], [/iPad/, 'iPad'], [/Android/, 'Android'], [/CrOS/, 'Chromebook'], [/Windows/, 'Windows'], [/Mac OS X/, 'Mac'], [/Linux/, 'Linux']];
  const browsers = [[/Edg(?:e|A|iOS)?\//, 'Edge'], [/Firefox|FxiOS/, 'Firefox'], [/Chrome|CriOS/, 'Chrome'], [/Safari/, 'Safari']];
  const nameOf = agent => [systems, browsers].map(list => list.find(([pattern]) => pattern.test(agent))?.[1] || '').filter(Boolean).join('・') || 'そのほかの端末';
  const time = at => { const d = new Date(at), pad = value => String(value).padStart(2, '0'); return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const loggedIn = login => Number(login.slice(1)) * 1000;
  let here = '', dialog = null;

  // この端末の分を記録し、外されたらすぐログイン画面へ戻す。記録できなくても、仕事は続けられる。
  const ready = (async () => {
    here = `s${(await session.auth.currentUser.getIdTokenResult()).claims.auth_time}`;
    const mine = (await get(ref(session.db, pathOf(session.uid)))).val() || {};
    const strong = await session.second.used(), old = Object.entries(mine).filter(([, item]) => !item.out && item.seen < Date.now() - KEEP).map(([login]) => [pathOf(session.uid, login), null]);
    await update(ref(session.db), { ...Object.fromEntries(old), [`${pathOf(session.uid, here)}/seen`]: serverTimestamp(), [`${pathOf(session.uid, here)}/device`]: nameOf(navigator.userAgent), ...(strong ? { [`${pathOf(session.uid, here)}/strong`]: true } : {}) });
    onValue(ref(session.db, `${pathOf(session.uid, here)}/out`), value => { if (value.exists()) void Promise.resolve(root.WorkBoardPush?.release()).catch(() => {}).then(() => root.location.reload()); }, () => {});
  })().catch(error => console.warn('ログインの記録を残せませんでした', error));

  const left = () => here ? update(ref(session.db), { [`${pathOf(session.uid, here)}/left`]: serverTimestamp() }) : Promise.resolve();
  async function list(uid) {
    await ready;
    return Object.entries((await get(ref(session.db, pathOf(uid)))).val() || {}).map(([login, item]) => ({ login, ...item, here: uid === session.uid && login === here, open: !item.out && !item.left }))
      .sort((a, b) => Number(b.here) - Number(a.here) || Number(b.open) - Number(a.open) || b.seen - a.seen);
  }
  // 自分の端末は、使っているすべての企業で外す。管理者が外すのは、自分の企業の分だけ。
  async function remove({ uid, name }, items) {
    const rooms = uid !== session.uid ? [session.companyId] : Object.keys((await get(ref(session.db, `userBoards/${uid}`))).val() || {}).filter(id => !board.isPrivateBoard(id) && !board.isDepartment(id));
    const found = await Promise.all([...new Set([session.companyId, ...rooms])].map(async room => [room, room === session.companyId || uid === session.uid ? (await get(ref(session.db, pathOf(uid, '', room))).catch(() => null))?.val() || {} : {}]));
    const changes = Object.fromEntries(found.flatMap(([room, known]) => items.filter(({ login }) => known[login] && !known[login].out).map(({ login }) => [`${pathOf(uid, login, room)}/out`, serverTimestamp()])));
    await update(ref(session.db), { ...changes, ...await root.WorkBoardAudit.entry('member.device', name, items.length === 1 ? items[0].device : `${items.length}台`, session.companyId) });
  }

  function view(person) {
    const own = person.uid === session.uid, rows = el('ul', { class: 'account-logins' }), message = el('p', { class: 'account-part-status', role: 'status' });
    const others = el('button', { type: 'button', class: 'ghost-button', hidden: true }, 'この端末以外をすべて外す');
    let items = [];
    const report = (text, error = false) => { message.textContent = text; message.classList.toggle('is-error', error); };
    const state = item => item.out ? `${time(item.out)}に外しました` : item.left ? `${time(item.left)}にログアウト` : `最後に開いた日時 ${time(item.seen)}`;
    function row(item) {
      return el('li', {}, el('div', {}, el('strong', {}, item.device, item.here ? el('span', { class: 'account-here' }, 'この端末') : null), el('small', {}, `ログイン ${time(loggedIn(item.login))}${item.strong ? '（2段階認証）' : ''}`), el('small', {}, state(item))),
        item.open && !item.here ? el('button', { type: 'button', class: 'ghost-button', 'aria-label': `${item.device}（${time(loggedIn(item.login))}にログイン）を外す`, onclick: () => void drop([item]) }, '外す') : null);
    }
    async function load() {
      try {
        items = await list(person.uid);
        rows.replaceChildren(...items.map(row));
        if (!items.length) rows.append(el('li', {}, 'まだ記録がありません。次にMatomiaを開いたときから残ります。'));
        others.hidden = !own || !items.some(item => item.open && !item.here);
      } catch (error) { console.warn('ログインの記録を読めませんでした', error); report('ログインの記録を読めませんでした。通信を確認して、もう一度開いてください。', true); }
    }
    async function drop(chosen) {
      const what = chosen.length === 1 ? `「${chosen[0].device}」` : `${chosen.length}台`;
      if (!root.confirm(`${what}を外しますか？\nその端末はログイン画面に戻り、もう一度ログインするまで使えません。`)) return;
      report('外しています…');
      try { await remove(person, chosen); report(`${what}を外しました。${own ? '覚えのない端末だったときは、ログアウトしてから「パスワードを設定・再設定する」でパスワードも変えてください。' : ''}`); await load(); }
      catch (error) { console.warn('端末を外せませんでした', error); report('外せませんでした。通信を確認して、もう一度お試しください。', true); }
    }
    others.addEventListener('click', () => void drop(items.filter(item => item.open && !item.here)));
    return { node: el('div', {}, el('p', { class: 'account-note' }, `ログインした日時と端末の種類を${KEEP / 86400000}日間残します。場所は記録しません。${own ? '覚えのないものがあれば外してください。' : ''}`), rows, others, message), load };
  }
  // アカウントの画面に入れる、自分の端末の一覧。開いたときに読む。
  function section() {
    const own = view({ uid: session.uid, name: session.user }), box = el('details', { class: 'account-roles' }, el('summary', {}, 'ログインしている端末'), own.node);
    box.addEventListener('toggle', () => { if (box.open) void own.load(); });
    return box;
  }
  // スマートフォンをなくしたメンバーの2段階認証を外す。確かめて外すのはサーバー（board-site.mjs の releaseMember）。
  const server = board.service('WORK_BOARD_SITE', 'site');
  const REFUSED = { forbidden: '外せませんでした。画面を読み込み直してから、もう一度お試しください。', conflict: 'ほかの企業でも使っている人のため、ここからは外せません。「問い合わせ」から知らせてください。', missing: 'この企業のメンバーではありません。', limit: '1日に外せる数を超えました。明日お試しください。' };
  function releaseSection(person) {
    if (!server.endpoint()) return null;
    const message = el('p', { class: 'account-part-status', role: 'status' }), report = (text, error = false) => { message.textContent = text; message.classList.toggle('is-error', error); };
    const press = el('button', { type: 'button', class: 'ghost-button', onclick: async () => {
      if (!root.confirm(`${person.name}の2段階認証を外しますか？\n本人からの依頼だと、電話や対面で確かめてから進めてください。外すと、パスワードだけでログインできます。`)) return;
      press.disabled = true; report('外しています…');
      const result = await root.WorkBoardAudit.around('member.release', person.name, () => server.ask('releaseMember', { company: session.companyId, uid: person.uid }, 20000), { refused: { status: 'unavailable' } });
      press.disabled = false;
      if (result.status === 'ok') report('外しました。本人に、ログインしてから設定し直すよう伝えてください。'); else report(REFUSED[result.status] || '外せませんでした。通信を確認して、もう一度お試しください。', true);
    } }, '2段階認証を外す');
    return el('details', { class: 'account-roles' }, el('summary', {}, 'スマートフォンをなくしたとき'), el('p', { class: 'account-note' }, '認証アプリのコードを出せなくなった人の2段階認証を外します。使っていない人には何も起きません。'), press, message);
  }
  // 企業の管理者が、メンバーの行から開く。
  function open(person) {
    dialog?.remove();
    const shown = view(person), close = () => dialog.close();
    dialog = el('dialog', { id: 'loginsDialog', class: 'dialog small-dialog account-dialog', 'aria-labelledby': 'loginsTitle' },
      el('div', { class: 'dialog-head' }, el('h2', { id: 'loginsTitle' }, `${person.name}の端末`), el('button', { type: 'button', class: 'icon-button', 'aria-label': '端末の一覧を閉じる', onclick: close }, '×')), shown.node, releaseSection(person));
    dialog.dataset.theme = document.getElementById('modernOriginRoot')?.dataset.theme || 'light';
    document.body.append(dialog); dialog.showModal(); void shown.load();
  }
  root.WorkBoardLogins = Object.freeze({ ready, left, section, open });
})(window);
