// 社外の人の招待と代理確認の許可と拒否を、Auth / Database Emulator と合成アカウントで確認する。
import assert from 'node:assert/strict';
import { initializeApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, signInWithEmailAndPassword } from 'firebase/auth';
import { getDatabase, connectDatabaseEmulator, ref, get, set, update, serverTimestamp } from 'firebase/database';
import { PASSWORD, createAccount, database, emailOf, prepareBoard, uidOf } from '../tests/helpers/board-login.mjs';
import { withLog } from './logged-writes.mjs';

const PROJECT = 'demo-task-kanri';
if (process.env.FIREBASE_DATABASE_EMULATOR_HOST !== '127.0.0.1:9000') throw new Error('Database emulator required');
let checks = 0;
async function connect(name) {
  await createAccount(PROJECT, name);
  const app = initializeApp({ apiKey: 'demo', projectId: PROJECT, databaseURL: `http://127.0.0.1:9000/?ns=${PROJECT}` }, `outside-${name}`);
  const auth = getAuth(app), db = getDatabase(app);
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectDatabaseEmulator(db, '127.0.0.1', 9000);
  await signInWithEmailAndPassword(auth, emailOf(name), PASSWORD);
  const login = Number((await auth.currentUser.getIdTokenResult()).claims.auth_time);
  const write = changes => { const all = withLog(changes, { uid: auth.currentUser?.uid || 'nobody', name, at: serverTimestamp() }); return Object.keys(all).length === 1 ? set(ref(db, Object.keys(all)[0]), Object.values(all)[0]) : update(ref(db), all); };
  return { login, uid: auth.currentUser.uid, get: child => get(ref(db, child)), set: (child, value) => write({ [child]: value }), update: write, raw: changes => update(ref(db), changes) };
}
const allow = async (label, work) => { checks += 1; await assert.doesNotReject(work, `許可されるはず: ${label}`); };
const deny = async (label, work) => { checks += 1; await assert.rejects(work, /permission/i, `拒否されるはず: ${label}`); };
const put = (child, value) => database(PROJECT, child, 'PUT', value), stamp = serverTimestamp(), DAY = 86400000, HOUR = 3600000;
const token = letter => letter.repeat(32);

try {
  const C = 'b-outside0000000000000001', D = 'd-outside0000000000000001', E = 'd-outside0000000000000002', P = 'p-outside0000000000000001', OTHER = 'test-outside-other';
  for (const id of [C, D, E, P]) await database(PROJECT, `roomsV2/${id}`, 'DELETE');
  await prepareBoard(PROJECT, C, { 社長: 'admin', 社員: 'editor' }); await prepareBoard(PROJECT, OTHER, { 他社: 'admin' });
  const [site, boss, staff, partner, second, other] = await Promise.all(['運営', '社長', '社員', '取引先', '別の人', '他社'].map(connect));
  await put('siteAdmins', { [site.uid]: true });
  await put(`companies/${C}`, { plan: { name: '合成株式会社', seats: 5, departments: 3, guests: 1 } });
  for (const [id, name, slot] of [[D, '総務課', 1], [E, '経理課', 2]]) {
    await put(`roomsV2/${C}/access/departments/${id}`, { name, slot, createdAt: 1 });
    await put(`roomsV2/${id}`, { access: { origin: { from: C, by: boss.uid, company: C }, members: { [boss.uid]: { role: 'admin', name: '社長' }, [staff.uid]: { role: 'admin', name: '社員' } } }, shared: { meta: { roomName: name, users: ['社長'] }, tasks: { t1: { title: '合成' } } } });
  }
  await put(`roomsV2/${P}`, { access: { origin: { from: D, by: boss.uid, company: C }, members: { [boss.uid]: { role: 'admin', name: '社長' } } }, shared: { meta: { roomName: '限定' } } });
  await put(`roomsV2/${C}/access/seats`, { s1: boss.uid, s2: staff.uid });
  const A = `roomsV2/${C}/access`, until = Date.now() + 30 * DAY;

  // 招待。企業の管理者だけが、上限の中で作れる。
  const invite = (letter, change = {}, seat = 1) => ({ [`${A}/guestInvites/${token(letter)}`]: { board: '合成株式会社', place: D, name: '取引先', role: 'editor', until, seat, by: '社長', createdAt: stamp, expiresAt: Date.now() + DAY, ...change }, [`${A}/guestSeats/s${seat}`]: token(letter) });
  await deny('部署の管理者による、社外の人の招待', () => staff.update(invite('a', { by: '社員' })));
  await deny('ほかの企業の管理者による招待', () => other.update(invite('a', { by: '他社' })));
  await deny('席の無い招待', () => boss.update({ ...invite('a'), [`${A}/guestSeats/s1`]: null }));
  await deny('全社への招待', () => boss.update(invite('a', { place: C })));
  await deny('ほかの企業の場所への招待', () => boss.update(invite('a', { place: OTHER })));
  await deny('管理者としての招待', () => boss.update(invite('a', { role: 'admin' })));
  await deny('終わりの日の無い招待', () => boss.update(invite('a', { until: null })));
  await deny('1年を大きく超える招待', () => boss.update(invite('a', { until: Date.now() + 500 * DAY })));
  await allow('招待', () => boss.update(invite('a')));
  await deny('上限を超える招待', () => boss.update(invite('b', { name: '別の人' }, 2)));
  await allow('リンクを知っている人の、招待の読取', () => partner.get(`${A}/guestInvites/${token('a')}`));
  await deny('招待の一覧の読取', () => partner.get(`${A}/guestInvites`));

  // 参加。
  const join = (user, letter, change = {}) => ({ [`${A}/guests/${user.uid}`]: { place: D, name: '取引先', role: 'editor', until, seat: 1, invite: token(letter) }, [`${A}/guestSeats/s1`]: user.uid,
    [`${A}/guestInvites/${token(letter)}/usedBy`]: user.uid, [`${A}/guestInvites/${token(letter)}/usedAt`]: stamp, [`roomsV2/${D}/access/members/${user.uid}`]: { role: 'editor', name: '取引先', guest: true }, [`userBoards/${user.uid}/${D}`]: true, ...change });
  await deny('参加する前の読取', () => partner.get(`roomsV2/${D}/shared`));
  await deny('権限を上げた参加', () => partner.update(join(partner, 'a', { [`roomsV2/${D}/access/members/${partner.uid}`]: { role: 'admin', name: '取引先', guest: true } })));
  await deny('期限を延ばした参加', () => partner.update(join(partner, 'a', { [`${A}/guests/${partner.uid}`]: { place: D, name: '取引先', role: 'editor', until: until + DAY, seat: 1, invite: token('a') } })));
  await deny('別の部署への参加', () => partner.update(join(partner, 'a', { [`roomsV2/${E}/access/members/${partner.uid}`]: { role: 'editor', name: '取引先', guest: true } })));
  await deny('印を付けない参加', () => partner.update(join(partner, 'a', { [`roomsV2/${D}/access/members/${partner.uid}`]: { role: 'editor', name: '取引先' } })));
  await deny('招待を使用済みにしない参加', () => partner.update(join(partner, 'a', { [`${A}/guestInvites/${token('a')}/usedBy`]: null })));
  await deny('企業の人の、社外の人としての参加', () => staff.update(join(staff, 'a')));
  await allow('参加', () => partner.update(join(partner, 'a')));
  await deny('使い終わった招待での参加', () => second.update(join(second, 'a')));

  // 決めた場所だけを使える。
  for (const child of ['shared', 'access/members', 'documents', 'views']) await allow(`決めた部署の ${child}`, () => partner.get(`roomsV2/${D}/${child}`));
  await allow('決めた部署への書込', () => partner.set(`roomsV2/${D}/shared/tasks/t2`, { title: '社外から' }));
  await allow('自分だけの記録', () => partner.set(`roomsV2/${D}/personal/${partner.uid}/todos/x`, { title: '自分' }));
  for (const child of ['shared', 'access/members', 'access/guests', 'access/departments', 'access/seats', 'people', 'bulletins', 'audit', 'desks', 'approvals/items']) await deny(`企業の ${child}`, () => partner.get(`roomsV2/${C}/${child}`));
  for (const id of [E, P]) for (const child of ['shared', 'access/members']) await deny(`ほかの場所の ${child}`, () => partner.get(`roomsV2/${id}/${child}`));
  for (const child of ['access/secondFactor', 'access/loginDays', 'access/exportFrom', 'access/guard', 'access/off']) await allow(`画面の動きを決める ${child}`, () => partner.get(`roomsV2/${C}/${child}`));
  await allow('停止中かの確認', () => partner.get(`companies/${C}/paused`)); await deny('契約の読取', () => partner.get(`companies/${C}/plan`));
  await deny('社外の人による、部署の人の変更', () => partner.set(`roomsV2/${D}/access/members/${second.uid}`, { role: 'viewer', name: '別の人' }));
  await deny('社外の人による、自分の期限の変更', () => partner.set(`${A}/guests/${partner.uid}/until`, until + DAY));
  await deny('社外の人による、新しい部署', () => partner.set('roomsV2/d-outside0000000000000009/access/origin', { from: C, by: partner.uid, company: C }));
  await allow('ログインの記録', () => partner.set(`${A}/logins/${partner.uid}/s${partner.login}`, { seen: stamp, device: '合成' }));
  await deny('部署の管理者による、社外の人を管理者にする変更', () => staff.set(`roomsV2/${D}/access/members/${partner.uid}/role`, 'admin'));
  await allow('部署の管理者による、社外の人の権限の変更', () => staff.set(`roomsV2/${D}/access/members/${partner.uid}/role`, 'viewer'));
  await deny('閲覧者になった社外の人の書込', () => partner.set(`roomsV2/${D}/shared/tasks/t3`, { title: 'x' }));
  await deny('部署の管理者による、登録の無い社外の人の追加', () => staff.set(`roomsV2/${D}/access/members/${second.uid}`, { role: 'viewer', name: '別の人', guest: true }));

  // 企業の決まりと期限は、社外の人にも及ぶ。
  await put(`${A}/secondFactor`, true); await deny('2段階認証を求めている企業での、使っていない社外の人', () => partner.get(`roomsV2/${D}/shared`)); await database(PROJECT, `${A}/secondFactor`, 'DELETE');
  await put(`companies/${C}/paused`, { at: 1 }); await deny('停止中の企業での読取', () => partner.get(`roomsV2/${D}/shared`)); await database(PROJECT, `companies/${C}/paused`, 'DELETE');
  await allow('期限を延ばす', () => boss.set(`${A}/guests/${partner.uid}/until`, until + DAY));
  await put(`${A}/guests/${partner.uid}/until`, Date.now() - 1000);
  for (const child of [`roomsV2/${D}/shared`, `roomsV2/${D}/access/members`, `roomsV2/${D}/personal/${partner.uid}`, `${A}/off`]) await deny('期限を過ぎた社外の人の読取', () => partner.get(child));
  await allow('期限を過ぎた人の、理由の確認', () => partner.get(`${A}/guests/${partner.uid}`));
  await allow('もう一度使えるようにする', () => boss.set(`${A}/guests/${partner.uid}/until`, until));
  await deny('席だけを空ける', () => boss.set(`${A}/guestSeats/s1`, null));
  await deny('使っている人数より少ない上限', () => site.set(`companies/${C}/plan/guests`, 0));
  await allow('利用を終える', () => boss.update({ [`${A}/guests/${partner.uid}`]: null, [`${A}/guestSeats/s1`]: null, [`roomsV2/${D}/access/members/${partner.uid}`]: null, [`userBoards/${partner.uid}/${D}`]: null }));
  await deny('終えた人の読取', () => partner.get(`roomsV2/${D}/shared`));

  // 代理確認。
  const support = (user, place, change = {}) => user.set(`siteSupport/${place}`, { company: C, name: '合成', until: Date.now() + HOUR, by: '社長', uid: user.uid, at: stamp, ...change });
  await deny('許可の無い読取', () => site.get(`roomsV2/${D}/shared`));
  await deny('全体の管理者が、自分で許可を出す', () => support(site, D)); await deny('部署の管理者による許可', () => support(staff, D, { by: '社員' })); await deny('ほかの企業の場所の許可', () => support(boss, OTHER));
  await deny('限定プロジェクトの許可', () => support(boss, P)); await deny('3日を超える許可', () => support(boss, D, { until: Date.now() + 80 * HOUR })); await deny('開いたことにした許可', () => support(boss, D, { openedAt: stamp }));
  await allow('部署の許可', () => support(boss, D)); await allow('許可の確認', () => boss.get(`siteSupport/${D}`)); await deny('ほかの人による許可の確認', () => other.get(`siteSupport/${D}`));
  await deny('開いた記録を残さない読取', () => site.get(`roomsV2/${D}/shared`));
  await deny('企業の管理者による、開いた時刻の記入', () => boss.set(`siteSupport/${D}/openedAt`, stamp));
  await allow('開いた時刻の記録', () => site.set(`siteSupport/${D}/openedAt`, stamp)); await deny('開いた時刻の書き直し', () => site.set(`siteSupport/${D}/openedAt`, stamp));
  for (const child of ['shared', 'access/origin', 'access/members', 'documents', 'intake']) await allow(`代理確認での ${child}`, () => site.get(`roomsV2/${D}/${child}`));
  for (const child of ['audit', `personal/${boss.uid}`, 'access/invites']) await deny(`代理確認での ${child}`, () => site.get(`roomsV2/${D}/${child}`));
  for (const id of [C, E, P]) await deny('許可の無い場所の読取', () => site.get(`roomsV2/${id}/shared`));
  await deny('代理確認での書込', () => site.set(`roomsV2/${D}/shared/tasks/t9`, { title: 'x' }));
  const entry = name => ({ at: stamp, uid: site.uid, name, action: 'support.open', target: '合成' });
  await allow('その部署の操作の記録に残す', () => site.set(`roomsV2/${D}/audit/s${Date.now()}`, entry('Matomia'))); await deny('ほかの人を名乗る記録', () => site.set(`roomsV2/${D}/audit/t${Date.now()}`, entry('社長')));
  await put(`siteSupport/${D}/until`, Date.now() - 1000); await deny('時間を過ぎた読取', () => site.get(`roomsV2/${D}/shared`));
  await allow('許可を出し直す', () => support(boss, D)); await allow('全体の管理者が終える', () => site.set(`siteSupport/${D}`, null)); await deny('終えた後の読取', () => site.get(`roomsV2/${D}/shared`));

  // 権限と安全の設定は、同じ更新で操作の記録を足さないと変えられない。ここは記録を自動で足さない書き方で確かめる。
  let serial = 0;
  const logged = (user, change, { place = C, name = '社長', action = 'member.role', id = `raw${Date.now()}${String(serial += 1).padStart(4, '0')}`, pointed = id, at = stamp } = {}) =>
    user.raw({ ...change, [`roomsV2/${place}/audit/${id}`]: { at, uid: user.uid, name, action, target: '検査' }, [`roomsV2/${place}/auditLast`]: pointed }).then(() => id);
  const role = value => ({ [`${A}/members/${staff.uid}/role`]: value });
  const settings = [role('viewer'), { [`${A}/members/${staff.uid}`]: null }, { [`${A}/exportFrom`]: 'admin' }, { [`${A}/loginDays`]: 30 }, { [`${A}/guard/phone`]: true }, { [`${A}/off/approvals`]: true }, { [`${A}/taskKeep`]: 3 }, { [`${A}/departments/${D}/name`]: '総務' }, { [`siteSupport/${D}`]: { company: C, name: '合成', until: Date.now() + HOUR, by: '社長', uid: boss.uid, at: stamp } }, { [`roomsV2/${D}/access/members/${staff.uid}/role`]: 'viewer' }];
  for (const change of settings) await deny(`記録の無い変更 ${Object.keys(change)[0].split('/').slice(2, 4)}`, () => boss.raw(change));
  await deny('番号の無い記録での変更', () => boss.raw({ ...role('viewer'), [`roomsV2/${C}/audit/raw-no-pointer-0001`]: { at: stamp, uid: boss.uid, name: '社長', action: 'member.role', target: '検査' } }));
  await deny('関係のない操作としての記録', () => logged(boss, role('viewer'), { action: 'delete.task' })); await deny('ほかの人を名乗る記録', () => logged(boss, role('viewer'), { name: '社員' }));
  await deny('ほかの場所への記録', () => logged(boss, role('viewer'), { place: D }));
  let last; await allow('記録と同時の変更', async () => { last = await logged(boss, role('viewer')); });
  await deny('前の記録の使い回し', () => boss.raw({ ...role('editor'), [`roomsV2/${C}/auditLast`]: last })); await deny('前の記録を指す変更', () => logged(boss, role('editor'), { pointed: last }));
  await deny('番号だけを消す', () => boss.raw({ [`roomsV2/${C}/auditLast`]: null }));
  await put(`roomsV2/${D}/auditLast`, null);
  await allow('部署の権限の変更を、企業の記録に残す', () => logged(boss, { [`roomsV2/${D}/access/members/${staff.uid}/role`]: 'viewer' }));

  console.log(`社外の人と代理確認の許可と拒否: ${checks}項目すべて想定どおり`);
  process.exit(0);
} catch (error) {
  console.error(error);
  process.exit(1);
}
