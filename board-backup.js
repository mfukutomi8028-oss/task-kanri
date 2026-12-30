// ボード全体の控えの読み書き。計算は backup-core.js、画面は origin-backup.js。
// 戻す先は必ず新しい部署で、使っているボードへは書かない。戻せるのは企業の管理者だけ。
(function installBoardBackup(root) {
  'use strict';
  const core = root.WorkBoardBackupCore;
  if (!core || root.WorkBoardBackup) return;
  const listeners = new Set();
  let session = null, last = null, loaded = false, asked = false, days = null; // days は自動の控えの一覧。読めないときは null のまま。
  const ready = Promise.resolve(root.WorkBoardSession?.ready).then(value => { session = value || {}; watch(); });
  const available = () => Boolean(session?.account) && session.role === 'admin';
  const canRestore = () => available() && Boolean(root.WorkBoardCompany?.isCompanyAdmin());
  const read = async child => { const { ref, get } = session.sdk.database; return (await get(ref(session.db, child))).val(); };
  const write = async changes => { const { ref, update } = session.sdk.database; await update(ref(session.db), changes); };
  function watch() {
    if (!available()) return;
    const { ref, onValue } = session.sdk.database;
    onValue(ref(session.db, `roomsV2/${session.roomId}/shared/backup`), value => { last = value.val(); loaded = true; for (const listener of listeners) listener(); }, error => console.warn('前回の控えの日付を読めませんでした', error));
  }
  const contents = async id => Object.fromEntries(await Promise.all(core.PARTS.map(async part => [part, await read(`roomsV2/${id}/${part}`)])));

  // 毎日の自動の控え。取るのも渡すのもサーバー（board-backup-job.mjs、board-site.mjs）で、企業の管理者が自分の入っている場所の分だけを受け取れる。
  const server = root.WorkBoardSession?.service?.('WORK_BOARD_SITE', 'site');
  async function loadAutomatic() {
    if (asked || !canRestore() || !server?.endpoint()) return;
    asked = true;
    const result = await server.ask('backups', { company: root.WorkBoardCompany.companyId() }, 30000);
    if (result.status !== 'ok') { asked = false; return; }
    days = result.days;
    for (const listener of listeners) listener();
  }
  async function openAutomatic(day, place) {
    const result = await server.ask('backup', { company: root.WorkBoardCompany.companyId(), day, place }, 60000);
    return result.status === 'ok' ? core.read(JSON.stringify(result.file)) : { error: result.status === 'forbidden' || result.status === 'missing' ? 'permission-denied' : 'unreachable' };
  }

  // 控えのファイルの中身を作る。保存できてから、日付を残す。
  async function make(name) {
    const file = await core.make(await contents(session.roomId), { name, by: session.user, now: Date.now() });
    return { file, text: JSON.stringify(file) };
  }
  // 会社全体の控え。全社、部署、自分が見られる限定プロジェクトを、1つのファイルにまとめる。
  const canSaveCompany = () => canRestore() && session.roomId === root.WorkBoardCompany.companyId();
  async function makeCompany(name, onProgress = () => {}) {
    const places = await root.WorkBoardCompany.everywhere(), files = [];
    for (const [at, place] of places.entries()) {
      onProgress(at + 1, places.length);
      files.push(await core.make(await contents(place.id), { name: place.name, by: session.user, now: Date.now() }));
    }
    return { places, files, text: JSON.stringify(core.makeCompany(files, { name, by: session.user, now: Date.now() })) };
  }
  // 利用できる期間が終わった後は書き込めないため、控えだけを渡し、保存した日は残さない。
  const markSaved = async (file, id = session.roomId) => session.readOnly ? undefined : write({ [`roomsV2/${id}/shared/backup`]: { at: session.sdk.database.serverTimestamp(), by: session.user, tasks: file.counts.tasks } });

  async function restore(file, name, onProgress = () => {}) {
    if (!canRestore()) return { ok: false, error: 'permission-denied' };
    const { serverTimestamp } = session.sdk.database, company = root.WorkBoardCompany;
    let id = '';
    try {
      const made = await company.open(name);
      if (!made.ok) return made;
      id = made.id;
      const base = `roomsV2/${id}`, packs = core.chunks(file.data, { uid: session.uid, stamp: serverTimestamp() }), stamp = `${base}/access/moving/${session.uid}`;
      for (const [at, pack] of packs.entries()) {
        onProgress(at, packs.length);
        // ほかの人が作った記録を日時や名前ごと戻すための、2分で切れる印。
        await write({ [stamp]: serverTimestamp() });
        await write(Object.fromEntries(Object.entries(pack).map(([child, value]) => [`${base}/${child}`, value])));
      }
      await write({ [stamp]: null });
      const result = core.compare(file.data, await contents(id));
      if (!result.ok) { console.warn('控えと一致しません', result.differ); throw new Error('mismatch'); }
      const users = Object.values(file.data.shared?.meta?.users || {}).filter(Boolean);
      await write({ [`${base}/shared/meta/roomName`]: name, [`${base}/shared/meta/users`]: [...new Set([...users, session.user])], ...company.withAdmins(id, made.members), ...await root.WorkBoardAudit.entry('department.create', name, '控えから復元', session.companyId) });
      await company.load();
      return { ok: true, id, counts: result.counts };
    } catch (error) {
      console.warn('控えから戻せませんでした', error);
      // 途中まで書いた新しい部署は、中身を消して一覧からも外す。
      if (id) await company.discard(id).catch(cause => console.warn('作りかけの部署を片付けられませんでした', cause));
      return { ok: false, error: error.message === 'mismatch' ? 'mismatch' : /permission/i.test(`${error?.code || ''} ${error?.message || ''}`) ? 'permission-denied' : 'network' };
    }
  }
  root.WorkBoardBackup = Object.freeze({ ready, available, canRestore, canSaveCompany, make, makeCompany, markSaved, restore, loadAutomatic, openAutomatic, automatic: () => days, last: () => last, loaded: () => loaded, link: id => `${root.location.pathname}?room=${encodeURIComponent(id)}`,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); } });
})(window);
