// 1人の人に関わる記録を、ボードの中身から集める計算。通信はしない。
// 出すのは、その人が書いたもの、担当したもの、その人について書かれたものだけ。同じ場所にある、ほかの人の書き込みは入れない。
(function installPersonDataCore(root) {
  'use strict';
  if (root.WorkBoardPersonDataCore) return;
  const KINDS = Object.freeze({
    'shared/tasks': 'タスク', 'shared/schedules': '予定', 'shared/businessMemos': '業務メモ', 'shared/knowledge': 'ナレッジ', 'shared/projects': 'プロジェクト',
    documents: '文書', worklogs: '作業時間の記録', meetings: '会議の記録', weeklies: '週報', ledger: '台帳', bulletins: '掲示板', approvals: '申請', checks: '点検表', bookings: '予約', duties: '当番表', desks: '部署間の依頼',
    absences: '不在', people: '名簿', logins: 'ログインの記録', audit: '操作の記録'
  });
  const ROLES = Object.freeze({ assignee: '担当', by: '書いた人', author: '書いた人', actor: '操作した人', user: '操作した人', uid: '書いた人', createdBy: '作った人', creator: '作った人', updatedBy: '最後に直した人', completedBy: '完了した人', editor: '直した人', owner: '持ち主', holder: '借りた人', deputy: '代理', deputyName: '代理', name: '本人' });
  const TITLES = ['title', 'name', 'text', 'body', 'comment', 'content', 'summary', 'detail', 'action'];
  const TIMES = ['at', 'createdAt', 'updatedAt', 'date', 'day', 'seen', 'from', 'completedAt'];
  const clean = value => value && typeof value === 'object' ? value : {};
  const kindOf = path => { const parts = path.split('/'); if (parts.includes('comments')) return 'コメント'; if (parts.includes('history')) return '変更の履歴'; for (let size = parts.length; size; size -= 1) { const label = KINDS[parts.slice(0, size).join('/')]; if (label) return label; } return 'そのほか'; };
  const pad = value => String(value).padStart(2, '0');
  const when = value => { if (typeof value === 'string') return value.slice(0, 16).replace('T', ' '); const d = new Date(value); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };

  /** contents は {場所の中の道: 中身}。person は {uid, name}。[{kind, role, at, text}] を新しい順に返す。 */
  function collect(contents, person) {
    const rows = [], isPerson = (key, value) => value === person.uid || (Object.hasOwn(ROLES, key) && key !== 'name' && value === person.name);
    function walk(node, path, mine) {
      if (!node || typeof node !== 'object') return;
      const fields = Object.entries(node), roles = [...new Set(fields.filter(([key, value]) => isPerson(key, value)).map(([key]) => ROLES[key] || '関係する人'))];
      if (mine || roles.length) {
        const title = TITLES.map(key => node[key]).filter(value => typeof value === 'string' && value && value !== person.name).slice(0, 2).join('：'), at = TIMES.map(key => node[key]).find(value => typeof value === 'string' || value > 1e11);
        rows.push({ kind: kindOf(path), role: roles.join('・') || '本人', at: at ? when(at) : '', text: title.replace(/\s+/g, ' ').slice(0, 1000) });
      }
      for (const [key, value] of fields) walk(value, `${path}/${key}`, key === person.uid);
    }
    for (const [path, value] of Object.entries(clean(contents))) walk(value, path, false);
    return rows.sort((a, b) => b.at.localeCompare(a.at));
  }
  const HEADS = Object.freeze(['場所', '種類', '関わり方', '日時', '内容']);
  const table = places => [HEADS, ...places.flatMap(place => place.rows.map(row => [place.name, row.kind, row.role, row.at, row.text]))];
  // 退職した人は、名前をメンバー表から引けない。操作の記録に残る名前を使う。
  function former(audit, logins, members) {
    const names = new Map(Object.keys(clean(logins)).map(uid => [uid, '']));
    for (const item of Object.values(clean(audit)).sort((a, b) => a.at - b.at)) if (item?.uid && item.name && (names.has(item.uid) || item.action !== 'member.release')) names.set(item.uid, item.name);
    return [...names].filter(([uid]) => !Object.hasOwn(clean(members), uid)).map(([uid, name]) => ({ uid, name })).sort((a, b) => a.name.localeCompare(b.name, 'ja'));
  }
  // 停止するときに、どのアカウントかを操作の記録の補足へ残す。名前だけでは、再開する相手を決められない。
  const STOP_DETAIL = '利用者番号 ', STOP_PLACES = '・部署 ';
  // 再開したときに入れ直せるよう、入っていた部署の名前も残す。補足は120文字まで。
  const stopDetail = (uid, places = []) => { const text = `${STOP_DETAIL}${uid}${places.length ? STOP_PLACES + places.join('、') : ''}`; return text.length > 120 ? `${text.slice(0, 119)}…` : text; };
  // そのうち、管理者が利用を停止した人と、停止した日時。個人の記録を消した人は、再開する相手がいないため除く。
  function stopped(audit, logins, members) {
    const entries = Object.values(clean(audit)), using = new Set(Object.values(clean(members)).map(item => item.name)), uids = new Map(former(audit, logins, members).map(item => [item.name, item.uid]));
    const stops = entries.filter(item => item?.action === 'member.stop' && !using.has(item.target)).sort((a, b) => a.at - b.at);
    const places = new Map();
    for (const { target, detail } of stops) if (detail?.startsWith(STOP_DETAIL)) {
      const [uid, names = ''] = detail.slice(STOP_DETAIL.length).split(STOP_PLACES);
      uids.set(target, uid); places.set(target, names);
    }
    const last = (name, action) => entries.reduce((at, item) => item?.action === action && item.target === name && item.detail !== 'failed' ? Math.max(at, item.at) : at, 0);
    // Ver.823までに停止した人で、本人の操作の記録もなければ、uid は空になる。招待し直してもらう。
    return [...new Set(stops.map(item => item.target))].map(name => ({ uid: uids.get(name) || '', name, places: places.get(name) || '', at: last(name, 'member.stop') }))
      .filter(({ name, at }) => at > last(name, 'member.forget')).sort((a, b) => b.at - a.at);
  }
  root.WorkBoardPersonDataCore = Object.freeze({ collect, table, former, stopped, stopDetail });
})(typeof window === 'undefined' ? globalThis : window);
