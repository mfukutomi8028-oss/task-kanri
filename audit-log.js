// 操作の記録。だれが、いつ、何を消した・書き出した・権限を変えたかを、追加だけができる場所（roomsV2/{board}/audit）へ残す。
// 書くのは対象の番号と操作だけで、件名や本文は書かない。直す・消すことは Rules が拒み、1年より古い記録だけ管理者が整理できる。
// 限定プロジェクトの中での操作も、元のボードに残す。管理者が1か所で確かめられ、限定をやめても記録が残るようにするため。
// 権限・部署・公開範囲・社外の人・安全の設定は、同じ更新で記録を足さないと Rules が変更を断るため、改造した画面からでも記録が残る。
// 記録の番号を auditLast に書いて、Rules に確かめてもらう。それ以外（削除や書き出しなど）は画面が記録する。
(function installAuditLog(root) {
  'use strict';
  if (root.WorkBoardAudit) return;
  const YEAR = 365 * 86400000, READ_LIMIT = 3000, PURGE_SIZE = 200;
  const KINDS = Object.freeze({ delete: '削除', restore: 'ごみ箱から復元', export: '書き出し', member: '権限とメンバー', privacy: '公開範囲', department: '部署', company: '契約', guest: '社外の人', support: '運営者による確認', backup: '控え', audit: '記録の整理' });
  const ACTIONS = Object.freeze({
    'delete.task': 'タスクを削除', 'delete.schedule': '予定を削除', 'delete.series': '繰り返しをまとめて削除', 'delete.memo': '業務メモを削除', 'delete.knowledge': 'ナレッジを削除', 'delete.comment': 'コメントを削除',
    'delete.document': '文書を削除', 'delete.file': '添付を削除', 'delete.project': 'プロジェクトを削除', 'delete.template': 'テンプレートを削除', 'delete.intake': '受付を削除',
    'delete.forever': 'ごみ箱から完全に削除', 'delete.expired': '30日を過ぎて削除', 'restore.task': 'タスクを復元', 'restore.schedule': '予定を復元', 'restore.memo': '業務メモを復元', 'restore.knowledge': 'ナレッジを復元', 'restore.document': '文書を復元', 'restore.project': 'プロジェクトを復元',
    'export.file': 'ファイルに書き出し', 'member.approve': '利用を承認', 'member.role': '権限を変更', 'member.stop': '利用を停止', 'member.reject': '申請を却下', 'member.invite': '招待リンクを作成', 'member.device': '端末を外す', 'member.release': '2段階認証を外す', 'member.second': '全員への2段階認証', 'member.keep': '会話の保存期間', 'member.export': '書き出せる人', 'member.guard': '保存前の番号の確認', 'member.login-days': 'もう一度ログインするまでの日数', 'member.task-keep': '完了したタスクを残す年数', 'member.feature': '使う機能を変更', 'member.gather': '本人のデータを集める', 'member.forget': '本人のデータを削除', 'member.uninvite': '招待を取り消し', 'member.reserve': '異動を予約', 'member.unreserve': '異動の予約を取り消し', 'member.move': '予約した異動', 'member.expire': '期間が終わった権限を外す', 'member.handover': '担当を引き継ぎ', 'member.review': '権限を見直し',
    'privacy.create': '限定プロジェクトを作成', 'privacy.restrict': '限定に変更', 'privacy.release': '限定をやめる', 'privacy.people': '見られる人を変更', 'department.create': '部署を作成', 'department.rename': '部署の名前を変更', 'department.parent': '部署の並べ方を変更', 'department.role': '部署での権限を変更', 'department.archive': '部署をしまう', 'department.restore': '部署を戻す', 'privacy.relocate': '別の場所へ移す',
    'company.request': '上限を増やす申し込み', 'company.brand': '企業のロゴと色を変更', 'company.withdraw': '申し込みを取り下げ',
    'guest.invite': '社外の人を招待', 'guest.uninvite': '社外の人の招待を取り消し', 'guest.until': '社外の人の期間を変更', 'guest.role': '社外の人の権限を変更', 'guest.end': '社外の人の利用を終了',
    'support.allow': '運営者に見せる', 'support.end': '運営者に見せるのをやめる', 'support.open': '運営者が開いた', 'support.invite': '運営者が管理者を招待', 'support.uninvite': '運営者が管理者の招待を取り消し',
    'backup.open': '自動の控えを取り出した',
    'audit.purge': '1年より古い記録を整理'
  });
  const LOGGED = /^(member|department|privacy|guest|support)\./;
  let session = null;
  const ready = Promise.resolve(root.WorkBoardSession?.ready).then(value => { session = value || {}; });
  const active = () => Boolean(session?.account);

  // 記録するボード。限定プロジェクトの中にいるときは、元のボード。
  async function board() {
    const privacy = root.WorkBoardProjectPrivacy;
    if (!root.WorkBoardSession.isPrivateBoard?.(session.roomId)) return session.roomId;
    await privacy?.ready;
    if (!privacy?.parent()) await privacy?.load();
    if (!privacy?.parent()) throw new Error('audit-unavailable');
    return privacy.parent();
  }
  const short = (value, max) => String(value ?? '').slice(0, max);
  // ほかの保存と同じ更新に入れる分。記録だけ、または保存だけになることを防ぐ。
  // room は、いま開いている場所とは別の場所へ残すとき（部署の管理は、企業の記録へ残す）に渡す。
  async function entry(action, target, detail = '', room = '') {
    await ready;
    if (!active()) return {};
    const { ref, push, serverTimestamp } = session.sdk.database, home = `roomsV2/${room || await board()}`, id = push(ref(session.db, `${home}/audit`)).key;
    return { ...(LOGGED.test(action) ? { [`${home}/auditLast`]: id } : {}), [`${home}/audit/${id}`]: { at: serverTimestamp(), uid: session.uid, name: session.user, action, target: short(target, 120), ...(detail ? { detail: short(detail, 80) } : {}) } };
  }
  async function record(action, target, detail) {
    const changes = await entry(action, target, detail);
    if (Object.keys(changes).length) { const { ref, update } = session.sdk.database; await update(ref(session.db), changes); }
  }
  const succeeded = result => !(result === false || result?.ok === false || (typeof result?.status === 'string' && result.status !== 'ok'));
  // 記録してから行う。記録できなければ行わず、行えなかったときは「行われなかった」ことも残す。
  // refused を渡すと、記録できなかったときにその値を返す。渡さなければ例外にする。
  async function around(action, target, operation, { detail = '', refused } = {}) {
    try { await record(action, target, detail); }
    catch (error) { console.warn('操作を記録できませんでした', error); if (refused !== undefined) return refused; throw error; }
    const undone = () => record(action, target, 'failed').catch(error => console.warn('結果を記録できませんでした', error));
    let result;
    try { result = await operation(); } catch (error) { await undone(); throw error; }
    if (!succeeded(result)) await undone();
    return result;
  }

  // ---- 管理者の確認と整理 ----
  const canView = () => active() && session.role === 'admin';
  const rows = value => Object.entries(value || {}).map(([id, item]) => ({ id, ...item })).sort((a, b) => b.at - a.at);
  async function list(from = 0) {
    await ready;
    const { ref, get, query, orderByChild, startAt, limitToLast } = session.sdk.database;
    const items = rows((await get(query(ref(session.db, `roomsV2/${await board()}/audit`), orderByChild('at'), startAt(from), limitToLast(READ_LIMIT)))).val());
    return { items, more: items.length === READ_LIMIT };
  }
  // 1年より古い記録。端末の時計のずれを見込んで、1日余らせる。
  async function old() {
    await ready;
    const { ref, get, query, orderByChild, endAt } = session.sdk.database;
    return rows((await get(query(ref(session.db, `roomsV2/${await board()}/audit`), orderByChild('at'), endAt(Date.now() - YEAR - 86400000)))).val());
  }
  async function purge(items) {
    const { ref, update } = session.sdk.database, path = `roomsV2/${await board()}/audit`;
    await record('audit.purge', `${items.length}件`);
    for (let at = 0; at < items.length; at += PURGE_SIZE) await update(ref(session.db), Object.fromEntries(items.slice(at, at + PURGE_SIZE).map(item => [`${path}/${item.id}`, null])));
  }

  root.WorkBoardAudit = Object.freeze({ KINDS, ACTIONS, entry, record, around, canView, list, old, purge });
})(window);
