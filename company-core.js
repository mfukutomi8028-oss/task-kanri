// 1つの企業＝1つのルーム。人数と部署数の「席」の計算と、番号の作り方。通信はしない。
// 席は s1 から続き番号で埋める。上限より大きい番号の席は、許可の設定（security/account-rules.mjs）が断る。
(function installCompanyCore(root) {
  'use strict';
  if (root.WorkBoardCompanyCore) return;
  // OPERATOR は保存する値で、画面には出ない。security/account-rules.mjs と同じにしておく（製品名が変わっても変えない）。
  const OPERATOR = 'Matomia', DAY = 86400000, WARN_DAYS = 30, QUIET_DAYS = 30, KEEP_DAYS = 30, COOL_HOURS = 24, INVITE_DAYS = 7, GUEST_DAYS = 400, LIMITS = Object.freeze({ seats: 100, departments: 60, guests: 100 });
  const clean = value => value && typeof value === 'object' ? value : {};
  const random = length => Array.from(root.crypto.getRandomValues(new Uint8Array(length)), value => (value % 36).toString(36)).join('');
  const companyId = () => `b-${random(24)}`, departmentId = () => `d-${random(24)}`, inviteToken = () => random(32);
  // 場所の種類。company＝全社（企業のルーム）、department＝部署、project＝限定プロジェクト。
  const kindOf = id => /^d-[a-z0-9]{20,40}$/.test(String(id || '')) ? 'department' : /^p-[a-z0-9]{20,40}$/.test(String(id || '')) ? 'project' : 'company';

  const holders = slots => Object.entries(clean(slots)).map(([slot, id]) => ({ at: Number(slot.slice(1)), id })).filter(item => item.id && item.at > 0).sort((a, b) => a.at - b.at);
  const used = slots => holders(slots).length;
  // 次に空いている席。上限に達していれば 0。
  function nextSeat(slots, limit) {
    const taken = new Set(holders(slots).map(item => item.at));
    let at = 1;
    while (taken.has(at)) at += 1;
    return at <= limit ? at : 0;
  }
  // 席を空ける。空いた番号へ後ろの人を移し、番号を続きに保つ。
  // base は席の並びの場所、pathOf は「その人・招待・部署の席の番号」を書く場所。
  function release(slots, ids, base, pathOf) {
    const leaving = new Set(ids), all = holders(slots), stay = all.filter(item => !leaving.has(item.id)), changes = {};
    const free = all.filter(item => leaving.has(item.id)).map(item => item.at);
    for (const at of free) changes[`${base}/s${at}`] = null;
    while (free.length) {
      const at = free.shift(), last = stay.at(-1);
      if (!last || last.at < at) break;
      stay.pop();
      changes[`${base}/s${at}`] = last.id; changes[pathOf(last.id)] = at;
      changes[`${base}/s${last.at}`] = null;
      free.push(last.at); free.sort((a, b) => a - b);
    }
    return changes;
  }

  // 部署と限定プロジェクトの人を、企業の権限に合わせて変える分。places は { id, kind, from, members } の一覧。
  // 企業の管理者は、すべての部署と限定プロジェクトの管理者でもある。member が null なら、企業を抜ける人。
  const setMember = (id, uid, member) => ({ [`roomsV2/${id}/access/members/${uid}`]: member ? { role: member.role, name: member.name, ...(member.until && member.role !== 'admin' ? { until: member.until } : {}) } : null, [`userBoards/${uid}/${id}`]: member ? true : null });
  function follow(places, uid, member, was) {
    const changes = {}, inside = new Set(places.filter(place => place.kind === 'department').map(place => place.id));
    for (const place of places) {
      const included = Boolean(place.members?.[uid]), departmental = inside.has(place.id) || inside.has(place.from);
      if (!member) { if (included) Object.assign(changes, setMember(place.id, uid, null)); }
      else if (member.role === 'admin') Object.assign(changes, setMember(place.id, uid, member));
      // 企業の管理者でなくなった人は、管理者だから入れていた部署から外す。
      else if (departmental) { if (was === 'admin' && included) Object.assign(changes, setMember(place.id, uid, null)); }
      else if (included) Object.assign(changes, setMember(place.id, uid, member));
    }
    return changes;
  }
  // 部署での権限を変える分。部署の中の限定プロジェクトも、同じ更新でそろえる。
  function assign(places, department, uid, member) {
    const changes = setMember(department, uid, member);
    for (const place of places) {
      if (place.from !== department) continue;
      const included = Boolean(place.members?.[uid]);
      if (included || member?.role === 'admin') Object.assign(changes, setMember(place.id, uid, member));
    }
    return changes;
  }

  // 部署の並び。上の部署のすぐ下に、下の部署を深さを付けて並べる。上が見えない・輪になっているときは、一番上に置く。
  function tree(list) {
    const known = new Map(list.map(item => [item.id, item])), done = new Set(), rows = [];
    const add = (item, depth) => { if (done.has(item.id)) return; done.add(item.id); rows.push({ ...item, depth }); for (const child of list) if (child.parent === item.id) add(child, depth + 1); };
    const rooted = item => { const seen = new Set(); for (let at = item; at; at = known.get(at.parent)) { if (seen.has(at.id)) return false; seen.add(at.id); } return true; };
    for (const item of list) if (!known.has(item.parent) || !rooted(item)) add(item, 0);
    return rows;
  }
  // その部署の上に置ける部署。自分と、自分の下にある部署は選べない。3段までにする。
  const DEPTH = 3;
  function parentsFor(list, id) {
    const rows = tree(list), at = rows.findIndex(item => item.id === id), own = rows[at], under = new Set([id]);
    let height = 1;
    if (own) for (const item of rows.slice(at + 1)) { if (item.depth <= own.depth) break; under.add(item.id); height = Math.max(height, item.depth - own.depth + 1); }
    return rows.filter(item => !under.has(item.id) && item.depth + 1 + height <= DEPTH);
  }

  const dateOf = now => { const d = new Date(now); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  // 契約の終わりまでの日数と、目印の要否。自動では止めない。
  function term(until, now = Date.now()) {
    if (!until) return { days: null, state: 'none' };
    const days = Math.round((Date.parse(`${until}T00:00:00Z`) - Date.parse(`${dateOf(now)}T00:00:00Z`)) / DAY);
    return { days, state: days < 0 ? 'over' : days <= WARN_DAYS ? 'near' : 'open' };
  }
  // お試し期間は、終了日の終わりまで使える。過ぎると、許可の設定が読むことだけに変える。
  const trialEndOf = until => Date.parse(`${until}T23:59:59`);
  const trialOver = (end, now = Date.now()) => Number.isFinite(end) && end < now;
  // 解約の手続きが、いまどこまで進んでいるか（1〜5）。消してよいかは、サーバー（board-site.mjs）が同じ日数でもう一度確かめる。
  function closingStep({ closing, paused }, now = Date.now()) {
    const keepUntil = paused ? Number(paused.at) + KEEP_DAYS * DAY : 0, coolUntil = closing.armedAt ? Number(closing.armedAt) + COOL_HOURS * 3600000 : 0;
    const at = closing.armedAt ? 5 : paused ? now > keepUntil ? 4 : 3 : closing.copiedAt || trialOver(trialEndOf(closing.lastDay), now) ? 2 : 1;
    return { at, keepUntil, coolUntil, ready: coolUntil > 0 && now > coolUntil };
  }
  // しばらく使われていない企業か。一度も使われていなければ、作った日から数える。
  const quiet = (item, now = Date.now()) => now - (Number(item.lastUsed) || Number(item.createdAt) || now) >= QUIET_DAYS * DAY;
  const noticeOpen = (notice, now = Date.now()) => Boolean(notice?.text) && Number(notice.until) > now;

  root.WorkBoardCompanyCore = Object.freeze({ OPERATOR, INVITE_DAYS, GUEST_DAYS, WARN_DAYS, QUIET_DAYS, LIMITS, companyId, departmentId, inviteToken, kindOf, holders, used, nextSeat, release, follow, assign, tree, parentsFor, dateOf, term, trialEndOf, trialOver, closingStep, KEEP_DAYS, COOL_HOURS, quiet, noticeOpen });
})(globalThis);
