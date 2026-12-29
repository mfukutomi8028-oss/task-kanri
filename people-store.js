// 名簿と不在の読み書き。画面は origin-people.js。どちらも企業のルーム（全社）に置き、どの部署を開いていても同じものを使う。
// 見られる人・書ける人を守るのは許可の設定（security/account-rules.mjs）。
(function installPeopleStore(root) {
  'use strict';
  if (root.WorkBoardPeople) return;
  const FIELDS = Object.freeze({ title: 40, phone: 40, work: 200 }), NOTE_MAX = 500, DAY = 86400000;
  const clean = value => value && typeof value === 'object' ? value : {};
  const pad = value => String(value).padStart(2, '0');
  const dayOf = at => { const d = new Date(at); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const shortDay = at => { const d = new Date(at); return `${d.getMonth() + 1}/${d.getDate()}`; };
  const startOf = day => new Date(`${day}T00:00:00`).getTime();
  // 終わりの日の終わりまでを不在とする。
  const endOf = day => { const d = new Date(`${day}T00:00:00`); d.setDate(d.getDate() + 1); return d.getTime(); };
  // 不在の状態。まだ来ていない分も、担当を選ぶときに役立つよう先に知らせる。
  const SOON = 14 * DAY;
  function stateOf(item, now = Date.now()) {
    if (!item || !(item.to > now)) return '';
    return item.from <= now ? 'away' : item.from - now <= SOON ? 'soon' : 'later';
  }
  const periodText = item => { const last = item.to - 1; return dayOf(item.from) === dayOf(last) ? shortDay(item.from) : `${shortDay(item.from)}〜${shortDay(last)}`; };
  const awayText = item => `${item.name}さんは${periodText(item)}が不在です${item.deputyName ? `（代理：${item.deputyName}）` : ''}`;
  root.WorkBoardPeopleCore = Object.freeze({ FIELDS, NOTE_MAX, dayOf, startOf, endOf, stateOf, periodText, awayText });
  if (!root.document) return;

  const listeners = new Set(), emit = () => { for (const listener of listeners) listener(); };
  let session = null, absences = {}, profiles = null, members = null, notes = null, failed = false, watching = false;
  const enabled = () => Boolean(session?.account && !session.site && !session.outside);
  const path = child => `roomsV2/${session.companyId}/${child}`;
  const sdk = () => session.sdk.database, at = child => sdk().ref(session.db, path(child));
  const isAdmin = () => root.WorkBoardCompany.isCompanyAdmin();
  const canChange = uid => enabled() && !root.WorkBoardSession.current().readOnly && (uid === session.uid || isAdmin());

  const watch = (child, receive) => sdk().onValue(at(child), value => { receive(clean(value.val())); emit(); }, error => { console.warn('名簿を読めませんでした', error); failed = true; emit(); });
  // 名簿の中身は、名簿の画面を開いたときに読み始める。不在だけは、担当を選ぶ画面でも使うため、はじめから見張る。
  function openList() {
    if (watching || !enabled()) return;
    watching = true;
    watch('access/members', value => { members = value; });
    watch('people', value => { profiles = value; });
    if (isAdmin()) watch('peopleNotes', value => { notes = value; });
  }
  const list = () => Object.entries(members || {}).map(([uid, item]) => ({ uid, name: String(item.name || ''), role: item.role, ...clean(profiles?.[uid]), absence: stateOf(absences[uid]) ? absences[uid] : null, note: notes?.[uid]?.text || '' }))
    .sort((a, b) => a.name.localeCompare(b.name, 'ja'));
  const absenceOf = name => Object.values(absences).find(item => item.name === name && ['away', 'soon'].includes(stateOf(item))) || null;
  // いま、自分が代理をしている人の番号。
  const standingFor = () => Object.entries(absences).filter(([, item]) => item.deputy === session?.uid && stateOf(item) === 'away').map(([uid]) => uid);

  async function write(changes) {
    try { await sdk().update(sdk().ref(session.db), changes); return { ok: true }; }
    catch (error) { console.warn('名簿を保存できませんでした', error); return { ok: false, error: /permission/i.test(`${error?.code || ''} ${error?.message || ''}`) ? 'refused' : 'network' }; }
  }
  const stamp = () => sdk().serverTimestamp();
  function saveProfile(person, values, note) {
    const filled = Object.fromEntries(Object.keys(FIELDS).map(key => [key, values[key]]).filter(([, value]) => value));
    return write({ [path(`people/${person.uid}`)]: Object.keys(filled).length ? { ...filled, at: stamp() } : null,
      ...(isAdmin() && note !== undefined ? { [path(`peopleNotes/${person.uid}`)]: note ? { text: note, by: session.user, at: stamp() } : null } : {}) });
  }
  const saveAbsence = (person, value) => write({ [path(`absences/${person.uid}`)]: value && { name: person.name, from: startOf(value.from), to: endOf(value.to), ...(value.deputy ? { deputy: value.deputy.uid, deputyName: value.deputy.name } : {}) } });

  const ready = Promise.all([Promise.resolve(root.WorkBoardSession?.ready), root.WorkBoardCompany?.ready]).then(([value]) => {
    session = value || { account: false };
    if (enabled()) watch('absences', next => { absences = next; });
  });
  root.WorkBoardPeople = Object.freeze({ ready, enabled, openList, loaded: () => members !== null && profiles !== null, failed: () => failed, list, absenceOf, standingFor, canChange, isAdmin, uid: () => session?.uid || '', saveProfile, saveAbsence,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); } });
})(globalThis);
