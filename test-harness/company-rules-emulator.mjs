// 企業・人数の上限・部署・停止の許可と拒否を、Auth / Database Emulator と合成アカウントで確認する。
import assert from 'node:assert/strict';
import { initializeApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, signInWithEmailAndPassword } from 'firebase/auth';
import { getDatabase, connectDatabaseEmulator, ref, get, set, update, query, orderByChild, equalTo, serverTimestamp } from 'firebase/database';
import { PASSWORD, createAccount, database, emailOf, prepareBoard, uidOf } from '../tests/helpers/board-login.mjs';
import { withLog } from './logged-writes.mjs';

const PROJECT = 'demo-task-kanri';
if (process.env.FIREBASE_DATABASE_EMULATOR_HOST !== '127.0.0.1:9000') throw new Error('Database emulator required');
let checks = 0;
async function connect(name, place = '') {
  const app = initializeApp({ apiKey: 'demo', projectId: PROJECT, databaseURL: `http://127.0.0.1:9000/?ns=${PROJECT}` }, `company-${name}${place}`);
  const auth = getAuth(app), db = getDatabase(app);
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectDatabaseEmulator(db, '127.0.0.1', 9000);
  if (name !== '未ログイン') await signInWithEmailAndPassword(auth, emailOf(name), PASSWORD);
  const write = changes => { const all = withLog(changes, { uid: auth.currentUser?.uid || 'nobody', name, at: serverTimestamp() }); return Object.keys(all).length === 1 ? set(ref(db, Object.keys(all)[0]), Object.values(all)[0]) : update(ref(db), all); };
  return { db, auth, name, uid: auth.currentUser?.uid || 'nobody', get: child => get(ref(db, child)), set: (child, value) => write({ [child]: value }), update: write };
}
const allow = async (label, work) => { checks += 1; await assert.doesNotReject(work, `許可されるはず: ${label}`); };
const deny = async (label, work) => { checks += 1; await assert.rejects(work, /permission/i, `拒否されるはず: ${label}`); };
const put = (child, value) => database(PROJECT, child, 'PUT', value), stamp = serverTimestamp(), DAY = 86400000;
const fresh = letter => `${letter}-${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`.replace(/[^a-z0-9-]/g, '').padEnd(26, 'x').slice(0, 26);
const token = letter => letter.repeat(32);

try {
  await prepareBoard(PROJECT, 'test-company-other', { 他社: 'admin' });
  for (const name of ['運営', '社長', '社員', '課員', '新入', '余分']) await createAccount(PROJECT, name);
  await put('siteAdmins', { [uidOf('運営')]: true });
  const [site, boss, staff, clerk, rookie, extra, other, nobody] = await Promise.all(['運営', '社長', '社員', '課員', '新入', '余分', '他社', '未ログイン'].map(name => connect(name)));
  const C = fresh('b'), R = `roomsV2/${C}`, A = `${R}/access`, OP = 'Matomia';
  const plan = change => ({ name: '合成株式会社', seats: 3, departments: 2, ...change });
  const invitation = change => ({ board: '合成株式会社', role: 'admin', name: '社長', by: OP, createdAt: stamp, expiresAt: Date.now() + DAY, seat: 1, ...change });
  const found = (user, change = {}, room = C) => ({
    [`companies/${room}/plan`]: plan(), [`companies/${room}/createdAt`]: stamp, [`roomsV2/${room}/access/origin`]: { from: 'site', by: user.uid }, [`roomsV2/${room}/shared/meta`]: { roomName: '合成株式会社', users: ['社長'] },
    [`roomsV2/${room}/access/invites/${token('a')}`]: invitation(), [`roomsV2/${room}/access/seats/s1`]: token('a'), ...called(user, room, 'support.invite', '社長'), ...change });
  // 全体の管理者が企業の側へ残す記録。画面（site-admin.js の companyLog）と同じ形。
  function called(user, room, action, target, change = {}) {
    const id = `op${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
    return { [`roomsV2/${room}/auditLast`]: id, [`roomsV2/${room}/audit/${id}`]: { at: stamp, uid: user.uid, name: '運営者', action, target, ...change } };
  }

  // 企業を作れるのは、Matoria全体の管理者だけ。
  for (const [label, user] of [['ほかの企業の管理者', other], ['一般の人', staff], ['未ログイン', nobody]]) {
    await deny(`${label}の企業の作成`, () => user.update(found(user)));
    await deny(`${label}のルームだけの作成`, () => user.update({ [`${A}/origin`]: { from: 'test-company-other', by: user.uid }, [`${A}/members/${user.uid}`]: { role: 'admin', name: '他社' }, [`userBoards/${user.uid}/${C}`]: true }));
    for (const child of ['companies', 'siteAudit', 'siteAdmins']) await deny(`${label}の ${child} の読取`, () => user.get(child));
    await deny(`${label}が全体の管理者になる`, () => user.set(`siteAdmins/${user.uid}`, true));
  }
  await deny('全体の管理者による、管理者の追加', () => site.set(`siteAdmins/${staff.uid}`, true));
  await allow('自分が全体の管理者かの確認', () => staff.get(`siteAdmins/${staff.uid}`));
  await deny('上限を超える番号の席での作成', () => site.update(found(site, { [`${A}/invites/${token('a')}`]: invitation({ seat: 4 }), [`${A}/seats/s1`]: null, [`${A}/seats/s4`]: token('a') })));
  await deny('席の無い招待での作成', () => site.update(found(site, { [`${A}/seats/s1`]: null })));
  await deny('自分を中の人にする作成', () => site.update(found(site, { [`${A}/members/${site.uid}`]: { role: 'admin', name: '運営', seat: 1 } })));
  await allow('全体の管理者による企業の作成', () => site.update(found(site)));
  await deny('企業を作り直す', () => site.update(found(site)));
  for (const child of ['shared', 'access/members', 'access/invites', 'audit', 'personal']) await deny(`全体の管理者による ${child} の読取`, () => site.get(`${R}/${child}`));
  await deny('全体の管理者による、作った後の内容の書込', () => site.set(`${R}/shared/meta/roomName`, 'x'));
  await allow('全体の管理者による、使っている席の確認', () => site.get(`${A}/seats`));

  // 参加。席の値が、招待の番号から人の番号へ変わる。
  const joining = (user, letter, role, name, seat, change = {}) => ({ [`${A}/members/${user.uid}`]: { role, name, invite: token(letter), seat }, [`${A}/invites/${token(letter)}/usedBy`]: user.uid, [`${A}/invites/${token(letter)}/usedAt`]: stamp,
    [`${A}/seats/s${seat}`]: user.uid, [`userBoards/${user.uid}/${C}`]: true, ...change });
  await deny('席を持たない参加', () => boss.update(joining(boss, 'a', 'admin', '社長', 1, { [`${A}/seats/s1`]: null })));
  await deny('違う席での参加', () => boss.update(joining(boss, 'a', 'admin', '社長', 2)));
  await allow('最初の管理者の参加', () => boss.update(joining(boss, 'a', 'admin', '社長', 1)));
  await allow('企業の管理者による、上限の確認', () => boss.get(`companies/${C}/plan`));
  for (const child of ['', '/contact', '/createdAt']) await deny(`企業の管理者による companies${child}`, () => boss.get(`companies/${C}${child}`));
  await deny('企業の管理者による上限の変更', () => boss.set(`companies/${C}/plan/seats`, 100));
  await deny('企業の管理者による企業の作成', () => boss.update(found(boss, {}, fresh('b'))));

  // 招待と人数の上限。
  const invite = (letter, name, seat, change = {}) => ({ [`${A}/invites/${token(letter)}`]: { board: '合成株式会社', role: 'editor', name, by: '社長', createdAt: stamp, expiresAt: Date.now() + DAY, seat, ...change }, [`${A}/seats/s${seat}`]: token(letter) });
  await deny('席の無い招待', () => boss.set(`${A}/invites/${token('b')}`, { board: 'x', role: 'editor', name: '社員', by: '社長', createdAt: stamp, expiresAt: Date.now() + DAY }));
  await deny('席を飛ばした招待', () => boss.update(invite('b', '社員', 3)));
  await deny('使っている席での招待', () => boss.update(invite('b', '社員', 1)));
  await deny('企業の管理者による、管理者の招待', () => boss.update(invite('b', '社員', 2, { role: 'admin' })));
  await deny('運営を名乗る招待', () => boss.update(invite('b', '社員', 2, { by: OP })));
  await allow('2人目の招待', () => boss.update(invite('b', '社員', 2)));
  await allow('3人目の招待', () => boss.update(invite('c', '課員', 3)));
  await deny('上限を超える招待', () => boss.update(invite('d', '余分', 4)));
  await deny('席だけを空ける', () => boss.set(`${A}/seats/s3`, null));
  await deny('招待の席の番号だけを消す', () => boss.set(`${A}/invites/${token('c')}/seat`, null));
  await deny('席の無いメンバーの追加', () => boss.set(`${A}/members/${extra.uid}`, { role: 'editor', name: '余分' }));
  await allow('社員の参加', () => staff.update(joining(staff, 'b', 'editor', '社員', 2)));
  await allow('課員の参加', () => clerk.update(joining(clerk, 'c', 'editor', '課員', 3)));
  await deny('参加した人の席を消す', () => boss.set(`${A}/members/${staff.uid}/seat`, null));
  await deny('参加した人の記録を、席の無い形で書き直す', () => boss.set(`${A}/members/${staff.uid}`, { role: 'editor', name: '社員' }));
  await deny('参加した人の席を空ける', () => boss.set(`${A}/seats/s2`, null));
  await allow('権限の変更', () => boss.set(`${A}/members/${staff.uid}/role`, 'viewer'));
  await allow('権限を戻す', () => boss.set(`${A}/members/${staff.uid}/role`, 'editor'));
  await deny('使っている人数より少ない上限', () => site.set(`companies/${C}/plan/seats`, 2));
  for (const value of [0, 2.5, 201, '9']) await deny(`決まりにない上限 ${value}`, () => site.set(`companies/${C}/plan/seats`, value));
  await allow('上限を増やす', () => site.set(`companies/${C}/plan/seats`, 4));
  await allow('増やした分の招待', () => boss.update(invite('d', '新入', 4)));

  // 部署。
  const D = fresh('d'), E = fresh('d'), F = fresh('d'), dept = id => `roomsV2/${id}`;
  const open = (user, id, name, slot, change = {}) => ({ [`${A}/departments/${id}`]: { name, slot, createdAt: stamp }, [`${A}/departmentSlots/s${slot}`]: id,
    [`${dept(id)}/access/origin`]: { from: C, by: user.uid, company: C }, [`${dept(id)}/access/members/${user.uid}`]: { role: 'admin', name: '社長' }, [`userBoards/${user.uid}/${id}`]: true, ...change });
  await deny('編集者による部署の作成', () => staff.update(open(staff, D, '総務課', 1)));
  await deny('一覧に載せない部署の作成', () => boss.update({ ...open(boss, D, '総務課', 1), [`${A}/departments/${D}`]: null, [`${A}/departmentSlots/s1`]: null }));
  await deny('ほかの企業の部署としての作成', () => other.update(open(other, D, '総務課', 1)));
  await deny('企業を偽った部署の作成', () => boss.update(open(boss, D, '総務課', 1, { [`${dept(D)}/access/origin`]: { from: C, by: boss.uid, company: 'test-company-other' } })));
  await allow('部署の作成', () => boss.update(open(boss, D, '総務課', 1)));
  await allow('2つ目の部署', () => boss.update(open(boss, E, 'システム課', 2)));
  await deny('上限を超える部署', () => boss.update(open(boss, F, '経理課', 3)));
  await allow('部署の内容', () => boss.set(`${dept(D)}/shared/meta/roomName`, '総務課'));
  await deny('中身のある部署の記録の削除', () => boss.set(`${A}/departments/${D}`, null));
  for (const user of [staff, clerk, other, site, nobody]) for (const child of ['shared', 'access/members', 'access/origin', 'documents']) await deny(`入っていない人の部署の ${child}`, () => user.get(`${dept(D)}/${child}`));
  await deny('入っていない人の、部署の一覧の読取', () => staff.get(`${A}/departments`));
  await deny('部署への申請', () => staff.set(`${dept(D)}/access/requests/${staff.uid}`, { email: emailOf('社員'), name: '社員', requestedAt: stamp }));
  const assign = (id, user, role, name) => ({ [`${dept(id)}/access/members/${user.uid}`]: role ? { role, name } : null, [`userBoards/${user.uid}/${id}`]: role ? true : null });
  await allow('部署の管理者を決める', () => boss.update(assign(D, staff, 'admin', '社員')));
  await allow('部署の人の読取', () => staff.get(`${dept(D)}/shared`));
  await deny('部署の管理者による、別の部署の読取', () => staff.get(`${dept(E)}/shared`));
  await deny('部署の管理者による、別の部署への参加', () => staff.update(assign(E, staff, 'admin', '社員')));
  await deny('企業にいない人を部署へ入れる', () => staff.update(assign(D, other, 'editor', '他社')));
  await deny('企業と違う名前で部署へ入れる', () => staff.update(assign(D, clerk, 'editor', '別名')));
  await allow('部署の管理者が、企業の人を入れる', () => staff.update(assign(D, clerk, 'viewer', '課員')));
  await deny('部署の管理者が、企業の管理者を外す', () => staff.update(assign(D, boss, null)));
  await deny('部署の管理者が、企業の管理者の権限を下げる', () => staff.set(`${dept(D)}/access/members/${boss.uid}/role`, 'viewer'));
  await deny('部署の管理者による、企業の人の変更', () => staff.set(`${A}/members/${clerk.uid}/role`, 'admin'));
  await deny('部署の閲覧者の書込', () => clerk.set(`${dept(D)}/shared/meta/roomName`, 'x'));
  await allow('閲覧者の全社での書込', () => clerk.set(`${R}/shared/meta/roomName`, '全社'));
  await allow('部署をしまう', () => boss.update({ [`${A}/departments/${E}/slot`]: null, [`${A}/departments/${E}/archivedAt`]: stamp, [`${A}/departmentSlots/s2`]: null }));
  await allow('しまって空いた分の部署', () => boss.update(open(boss, F, '経理課', 2)));
  await deny('使っている部署より少ない上限', () => site.set(`companies/${C}/plan/departments`, 1));

  // 部署の中の限定プロジェクト。
  const P = fresh('p'), hide = (user, from, companyId, id = P) => ({ [`roomsV2/${id}/access/origin`]: { from, by: user.uid, company: companyId }, [`roomsV2/${id}/access/members/${user.uid}`]: { role: 'admin', name: '社員' }, [`userBoards/${user.uid}/${id}`]: true });
  await deny('企業を偽った限定プロジェクト', () => staff.update(hide(staff, D, 'test-company-other')));
  await deny('部署を企業とした限定プロジェクト', () => staff.update(hide(staff, D, D)));
  await deny('閲覧者の限定プロジェクト', () => clerk.update(hide(clerk, D, C)));
  await allow('部署の管理者の限定プロジェクト', () => staff.update(hide(staff, D, C)));
  await allow('限定プロジェクトの内容', () => staff.set(`roomsV2/${P}/shared/meta/roomName`, '限定'));
  await deny('限定プロジェクトに企業の外の人を入れる', () => staff.update({ [`roomsV2/${P}/access/members/${other.uid}`]: { role: 'editor', name: '他社' } }));

  // 招待と同時に部署へ入る。
  const both = { ...invite('e', '新入', 4, { departments: { [D]: true } }), [`${A}/invites/${token('d')}`]: null, [`${dept(D)}/access/invites/${token('e')}`]: { board: '総務課', role: 'editor', name: '新入', by: '社長', createdAt: stamp, expiresAt: Date.now() + DAY } };
  await allow('席を引き継いだ招待の作り直しと、部署の指定', () => boss.update(both));
  const intoD = { [`${dept(D)}/access/members/${rookie.uid}`]: { role: 'editor', name: '新入', invite: token('e') }, [`${dept(D)}/access/invites/${token('e')}/usedBy`]: rookie.uid, [`${dept(D)}/access/invites/${token('e')}/usedAt`]: stamp, [`userBoards/${rookie.uid}/${D}`]: true };
  await deny('企業に入らずに部署だけへ参加', () => rookie.update(intoD));
  await deny('招待に無い部署への参加', () => rookie.update({ ...joining(rookie, 'e', 'editor', '新入', 4), [`${dept(F)}/access/members/${rookie.uid}`]: { role: 'editor', name: '新入', invite: token('e') } }));
  await allow('企業と部署へ一度に参加', () => rookie.update({ ...joining(rookie, 'e', 'editor', '新入', 4), ...intoD }));
  await allow('参加した部署の読取', () => rookie.get(`${dept(D)}/shared`));

  // 利用の停止。後ろの席の人を前へ詰める。部署の登録が残っていても、企業を抜けた時点で入れない。
  const leave = { [`${A}/members/${staff.uid}`]: null, [`userBoards/${staff.uid}/${C}`]: null, [`${A}/seats/s2`]: rookie.uid, [`${A}/members/${rookie.uid}/seat`]: 2, [`${A}/seats/s4`]: null };
  await allow('抜けた人の席を詰める', () => boss.update(leave));
  for (const id of [D, P]) await deny('企業を抜けた人の読取', () => staff.get(`${dept(id)}/shared`));
  await deny('企業を抜けた人が部署の人を変える', () => staff.update(assign(D, clerk, 'editor', '課員')));
  await allow('空いた分の上限を下げる', () => site.set(`companies/${C}/plan/seats`, 3));

  // 企業の利用の停止と再開。
  await allow('最後に使われた日', () => clerk.set(`companies/${C}/lastUsed`, stamp));
  await deny('続けての記録', () => clerk.set(`companies/${C}/lastUsed`, stamp));
  await deny('企業の外の人の記録', () => other.set(`companies/${C}/lastUsed`, stamp));
  // 上限を増やす申し込み。送れるのは企業の管理者、消せるのは企業の管理者と全体の管理者。
  const wish = change => ({ seats: 20, departments: 5, by: '社長', at: stamp, note: '採用のため', ...change });
  await allow('企業の管理者による申し込み', () => boss.set(`companies/${C}/request`, wish()));
  await deny('企業の管理者以外の申し込み', () => clerk.set(`companies/${C}/request`, wish({ by: '課員' })));
  await deny('上限を超える申し込み', () => boss.set(`companies/${C}/request`, wish({ seats: 101 })));
  await deny('別の人の名前での申し込み', () => boss.set(`companies/${C}/request`, wish({ by: '社員' })));
  await deny('ほかの企業の申し込みの読取', () => other.get(`companies/${C}/request`));
  await deny('一般の人による申し込みの読取', () => clerk.get(`companies/${C}/request`));
  await deny('企業の管理者による、上限の直接の変更', () => boss.set(`companies/${C}/plan/seats`, 20));
  await deny('企業の管理者による、返事の書込', () => boss.set(`companies/${C}/answer`, { ok: true, at: stamp }));
  await allow('申し込みの返事', () => site.update({ [`companies/${C}/request`]: null, [`companies/${C}/answer`]: { ok: false, at: stamp, text: '来月に承ります' } }));
  await allow('返事の確認', () => boss.get(`companies/${C}/answer`));
  await deny('全体の管理者が申し込みを作る', () => site.set(`companies/${C}/request`, wish({ by: '運営' })));

  // 権限の見直しの記録。企業の管理者だけが残せて、消せない。
  const checked = change => ({ at: stamp, by: '社長', ...change });
  await allow('企業の管理者による見直しの記録', () => boss.set(`companies/${C}/review`, checked()));
  await deny('一般の人による見直しの記録', () => clerk.set(`companies/${C}/review`, checked({ by: '課員' })));
  await deny('ほかの人の名前での見直しの記録', () => boss.set(`companies/${C}/review`, checked({ by: '社員' })));
  await deny('日付をさかのぼった見直しの記録', () => boss.set(`companies/${C}/review`, checked({ at: 1 })));
  await deny('見直しの記録の取り消し', () => boss.set(`companies/${C}/review`, null));
  await deny('ほかの企業からの見直しの記録の読取', () => other.get(`companies/${C}/review`));

  // 問い合わせ。読めるのは、送った本人と全体の管理者だけ。
  const ask = (user, name, change = {}) => ({ company: C, uid: user.uid, name, kind: 'trouble', text: '開けません', screen: '今日', version: '802', at: stamp, ...change });
  await allow('問い合わせの送信', () => clerk.set(`siteInquiries/ask-clerk-${C.slice(2, 14)}`, ask(clerk, '課員')));
  const asked = `siteInquiries/ask-clerk-${C.slice(2, 14)}`, mineOf = user => query(ref(user.db, 'siteInquiries'), orderByChild('uid'), equalTo(user.uid));
  await deny('ほかの人の名前での問い合わせ', () => clerk.set('siteInquiries/ask-false-name', ask(clerk, '社長')));
  await deny('入っていない企業としての問い合わせ', () => other.set('siteInquiries/ask-other-company', ask(other, '他社')));
  await deny('自分で返信を付けた問い合わせ', () => clerk.set('siteInquiries/ask-with-reply', ask(clerk, '課員', { reply: '自分で' })));
  await deny('送った後の書き直し', () => clerk.set(`${asked}/text`, '別の内容'));
  await allow('自分の問い合わせの一覧', () => get(mineOf(clerk)));
  await deny('ほかの人の分を求める一覧', () => get(query(ref(boss.db, 'siteInquiries'), orderByChild('uid'), equalTo(clerk.uid))));
  await deny('企業の管理者による全件の読取', () => boss.get('siteInquiries'));
  await allow('全体の管理者による全件の読取', () => site.get('siteInquiries'));
  await allow('全体の管理者による返信', () => site.update({ [`${asked}/reply`]: '確認しました', [`${asked}/closedAt`]: stamp }));
  await deny('全体の管理者による、内容の書き換え', () => site.set(`${asked}/text`, '別の内容'));

  // お試し期間。過ぎた後は、読むことだけできる。
  await deny('企業の管理者による、お試し期間の変更', () => boss.set(`companies/${C}/trialEnd`, Date.now() + DAY));
  await allow('お試し中にする', () => site.set(`companies/${C}/trialEnd`, Date.now() + DAY));
  await allow('お試し中の書込', () => boss.set(`${R}/shared/meta/roomName`, '合成株式会社'));
  await allow('お試し期間の終わり', () => site.set(`companies/${C}/trialEnd`, Date.now() - 1000));
  await allow('終わった後の読取', () => clerk.get(`${R}/shared`));
  await deny('終わった後の書込', () => boss.set(`${R}/shared/meta/roomName`, '変えられない'));
  await deny('終わった後のメモの追加', () => boss.set(`${R}/shared/businessMemos/late`, { title: 'x' }));
  await allow('終わった後の、自分のToDo', () => boss.set(`${R}/personal/${boss.uid}/todos/late`, { id: 'late', text: 'x', revision: 1 }));
  await allow('終わった後の申し込み', () => boss.set(`companies/${C}/request`, wish()));
  await allow('終わりの日の確認', () => clerk.get(`companies/${C}/trialEnd`));
  await deny('外の人による、終わりの日の確認', () => other.get(`companies/${C}/trialEnd`));
  await allow('正式な契約にする', () => site.set(`companies/${C}/trialEnd`, null));
  await allow('正式な契約の後の書込', () => boss.set(`${R}/shared/meta/roomName`, '合成株式会社'));

  // ログインの記録と、端末を外すこと。
  const loginOf = async user => `s${(await user.auth.currentUser.getIdTokenResult()).claims.auth_time}`, clerkLogin = await loginOf(clerk), clerkPath = `${A}/logins/${clerk.uid}`, seen = change => ({ seen: stamp, device: 'Windows・Edge', ...change });
  await new Promise(done => setTimeout(done, 1100)); // 番号は秒の単位
  const again = await connect('課員', '2台目'), secondLogin = await loginOf(again);
  assert.notEqual(clerkLogin, secondLogin);
  await allow('この端末の記録', () => clerk.set(`${clerkPath}/${clerkLogin}`, seen()));
  await deny('ほかの端末になりすました記録', () => clerk.set(`${clerkPath}/${secondLogin}`, seen()));
  await deny('ほかの人の記録', () => clerk.set(`${A}/logins/${boss.uid}/${clerkLogin}`, seen()));
  await deny('うその時刻の記録', () => clerk.set(`${clerkPath}/${clerkLogin}`, seen({ seen: 1 })));
  await allow('2台目の記録', () => again.set(`${clerkPath}/${secondLogin}`, seen({ device: 'iPhone・Safari' })));
  await allow('本人による一覧', () => clerk.get(clerkPath));
  await allow('企業の管理者による一覧', () => boss.get(clerkPath));
  await deny('ほかの人による一覧', () => rookie.get(clerkPath));
  await deny('全体の管理者による一覧', () => site.get(clerkPath));
  await allow('企業の管理者による、全員の一覧', () => boss.get(`${A}/logins`));
  await deny('ほかの人による、全員の一覧', () => clerk.get(`${A}/logins`));
  await deny('90日たっていない記録の削除', () => clerk.set(`${clerkPath}/${secondLogin}`, null));
  await allow('外す前の読取', () => again.get(`${R}/shared`));
  await deny('ほかの人が端末を外す', () => rookie.set(`${clerkPath}/${secondLogin}/out`, stamp));
  await allow('本人が2台目を外す', () => clerk.set(`${clerkPath}/${secondLogin}/out`, stamp));
  await deny('外された端末からの読取', () => again.get(`${R}/shared`));
  await deny('外された端末からの書込', () => again.set(`${R}/shared/meta/roomName`, 'x'));
  await deny('外された端末が、外した記録を取り消す', () => again.set(`${clerkPath}/${secondLogin}/out`, null));
  await deny('本人による取り消し', () => clerk.set(`${clerkPath}/${secondLogin}/out`, null));
  await allow('外された端末で、理由を確かめる', () => again.get(`${clerkPath}/${secondLogin}/out`));
  await allow('もとの端末は使える', () => clerk.get(`${R}/shared`));
  await put(`${clerkPath}/s1700000000`, { seen: Date.now() - 91 * DAY, device: '古い端末' }); await put(`${clerkPath}/s1700000001`, { seen: Date.now() - 91 * DAY, device: '古い端末', out: Date.now() - 91 * DAY });
  await allow('90日たった記録の片付け', () => clerk.set(`${clerkPath}/s1700000000`, null));
  await deny('外した端末の記録の片付け', () => clerk.set(`${clerkPath}/s1700000001`, null));
  await allow('ログアウトの記録', () => clerk.update({ [`${clerkPath}/${clerkLogin}/left`]: stamp }));

  // 2段階認証。認証アプリを使ったログインの印を付けた通行証で、同じ人として読み書きする。
  const strongly = async user => {
    const [head, body] = (await user.auth.currentUser.getIdToken()).split('.'), claims = JSON.parse(Buffer.from(body, 'base64url')), again = value => Buffer.from(JSON.stringify(value)).toString('base64url');
    const pass = `${head}.${again({ ...claims, firebase: { ...claims.firebase, sign_in_second_factor: 'totp' } })}.`;
    const ask = async (child, options) => { const response = await fetch(`http://127.0.0.1:9000/${child.split('/').map(encodeURIComponent).join('/')}.json?ns=${PROJECT}&auth=${pass}`, options), value = await response.json(); if (!response.ok) throw new Error(value.error); return value; };
    return { get: child => ask(child), set: (child, value) => ask('', { method: 'PATCH', body: JSON.stringify(withLog({ [child]: value }, { uid: user.uid, name: user.name, at: stamp })) }) };
  };
  const strongBoss = await strongly(boss), strongClerk = await strongly(clerk), needed = `${A}/secondFactor`;
  await deny('使っていない管理者が、全員に2段階認証を求める', () => boss.set(needed, true));
  await deny('管理者でない人が求める', () => strongClerk.set(needed, true));
  await deny('使っていないログインを、使ったと記録する', () => clerk.set(`${clerkPath}/${clerkLogin}/strong`, true));
  await allow('使ったログインの記録', () => strongClerk.set(`${clerkPath}/${clerkLogin}/strong`, true));
  await deny('ほかの値で求める', () => strongBoss.set(needed, 'yes'));
  await allow('使っている管理者が求める', () => strongBoss.set(needed, true));
  await deny('求められた後の、使っていない人の読取', () => clerk.get(`${R}/shared`));
  await deny('求められた後の、使っていない管理者の読取', () => boss.get(`${R}/shared`));
  await deny('使っていない管理者が、求めるのをやめる', () => boss.set(needed, null));
  await allow('求められていることの確認', () => clerk.get(needed));
  await deny('外の人による確認', () => other.get(needed));
  // 使えない状態の管理者は、読み書きのほかの入口（新しい場所、公開フォーム、契約、代理確認）からも締め出す。
  const p1 = fresh('p'), private1 = { [`roomsV2/${p1}/access/origin`]: { from: C, by: boss.uid, company: C }, [`roomsV2/${p1}/access/members/${boss.uid}`]: { role: 'admin', name: '社長' } };
  const form = { [`intakeForms/${token('g')}`]: { board: C, enabled: true, title: '受付', createdAt: stamp } };
  const shutOut = async why => {
    await deny(`${why}管理者による契約の読取`, () => boss.get(`companies/${C}/plan`));
    await deny(`${why}管理者による限定プロジェクトの作成`, () => boss.update(private1));
    await deny(`${why}管理者による公開フォームの作成`, () => boss.update(form));
  };
  await shutOut('2段階認証を使っていない');
  await allow('使っている人の読取', () => strongClerk.get(`${R}/shared`));
  await allow('使っている管理者による契約の読取', () => strongBoss.get(`companies/${C}/plan`));
  await allow('求めるのをやめる', () => strongBoss.set(needed, null));
  await allow('やめた後の、使っていない人の読取', () => clerk.get(`${R}/shared`));

  // もう一度ログインするまでの日数、書き出せる人、番号の確認、タスクを残す年数
  const crew = (await boss.get(`${A}/members`)).val(); let marks = 0; const mark = () => `log-${++marks}`, days = `${A}/loginDays`, exportFrom = `${A}/exportFrom`, exported = user => ({ at: stamp, uid: user.uid, name: crew[user.uid].name, action: 'export.file', target: 'タスク' });
  await deny('一般の人がログインの日数を決める', () => clerk.set(days, 7));
  await deny('決まりにない日数', () => boss.set(days, 2));
  await allow('企業の管理者がログインの日数を決める', () => boss.set(days, 1));
  await allow('ログインしたばかりの人の読取', () => clerk.get(`${R}/shared`));
  await put(days, 0.00001);
  await deny('日数を過ぎた人の読取', () => clerk.get(`${R}/shared`));
  await deny('日数を過ぎた人の書込', () => boss.set(days, null));
  await shutOut('日数を過ぎた');
  await put(days, 7); await put(`companies/${C}/paused`, { at: Date.now() });
  await allow('停止中の契約の確認', () => boss.get(`companies/${C}/plan`));
  await deny('停止中の限定プロジェクトの作成', () => boss.update(private1)); await deny('停止中の公開フォームの作成', () => boss.update(form));
  await put(`companies/${C}/paused`, null);
  await allow('使える管理者による公開フォームの作成', () => boss.update(form)); await allow('フォームの片付け', () => boss.update({ [`intakeForms/${token('g')}`]: null }));
  await allow('使える管理者による限定プロジェクトの作成', () => boss.update(private1));
  await allow('日数を過ぎた人が、決まりを確かめる', () => clerk.get(days));
  await put(days, null);
  await allow('書き出せる人を決めていないときの記録', () => clerk.set(`${R}/audit/${mark()}`, exported(clerk)));
  await deny('一般の人が書き出せる人を決める', () => clerk.set(exportFrom, 'editor'));
  await deny('決まりにない権限', () => boss.set(exportFrom, 'viewer'));
  await allow('書き出しを管理者だけにする', () => boss.set(exportFrom, 'admin'));
  await deny('書き出せない人の、書き出しの記録', () => clerk.set(`${R}/audit/${mark()}`, exported(clerk)));
  await allow('書き出せない人の、ほかの操作の記録', () => clerk.set(`${R}/audit/${mark()}`, { ...exported(clerk), action: 'delete.comment' }));
  await allow('管理者の、書き出しの記録', () => boss.set(`${R}/audit/${mark()}`, exported(boss)));
  await allow('書き出せる人を全員に戻す', () => boss.set(exportFrom, null));
  await deny('一般の人が番号の確認を決める', () => clerk.set(`${A}/guard`, { phone: true }));
  await deny('決まりにない桁数', () => boss.set(`${A}/guard`, { digits: 3 }));
  await deny('決まりにない種類', () => boss.set(`${A}/guard`, { address: true }));
  await allow('企業の管理者が番号の確認を決める', () => boss.set(`${A}/guard`, { digits: 8, phone: true }));
  await allow('全員が番号の確認を読む', () => clerk.get(`${A}/guard`));
  await deny('決まりにない年数', () => boss.set(`${A}/taskKeep`, 2));
  await allow('企業の管理者がタスクを残す年数を決める', () => boss.set(`${A}/taskKeep`, 5));
  await deny('一般の人がタスクを残す年数を変える', () => clerk.set(`${A}/taskKeep`, null));

  // 企業のロゴと色
  const brand = `${A}/brand`, logo = `data:image/png;base64,${'A'.repeat(200)}=`;
  await deny('一般の人がロゴを決める', () => clerk.set(brand, { logo }));
  await deny('外の住所の画像をロゴにする', () => boss.set(brand, { logo: 'https://example.com/logo.png' }));
  await deny('SVGをロゴにする', () => boss.set(brand, { logo: 'data:image/svg+xml;base64,PHN2Zz4=' }));
  await deny('大きすぎるロゴ', () => boss.set(brand, { logo: `data:image/png;base64,${'A'.repeat(30000)}` }));
  await deny('色でない文字', () => boss.set(brand, { color: 'red;}' }));
  await allow('企業の管理者がロゴと色を決める', () => boss.set(brand, { logo, color: '#2a6f4e' }));
  await allow('全員がロゴを読む', () => clerk.get(brand));
  await deny('外の人がロゴを読む', () => other.get(brand));

  // プランのひな形と、企業へ写した値
  const preset = change => ({ name: '標準', seats: 30, departments: 10, off: { bookings: true }, ...change }), shape = `sitePlans/${fresh('p')}`;
  await deny('企業の管理者がプランを作る', () => boss.set(shape, preset()));
  await deny('企業の管理者がプランの一覧を読む', () => boss.get('sitePlans'));
  await deny('決まりにない機能を止めるプラン', () => site.set(shape, preset({ off: { tasks: true } })));
  await deny('上限より多い人数のプラン', () => site.set(shape, preset({ seats: 100000 })));
  await allow('全体の管理者がプランを作る', () => site.set(shape, preset()));
  await allow('全体の管理者がプランを消す', () => site.set(shape, null));
  const now = (await site.get(`companies/${C}/plan`)).val();
  await deny('企業の管理者が、プランで使えない機能を戻す', () => boss.set(`companies/${C}/plan/off`, null));
  await deny('決まりにない機能を、企業のプランで止める', () => site.set(`companies/${C}/plan`, { ...now, off: { tasks: true } }));
  await allow('企業にプランの名前と使えない機能を写す', () => site.set(`companies/${C}/plan`, { ...now, label: '標準', off: { bookings: true } }));
  await allow('一般の人が、使えない機能を読む', () => clerk.get(`companies/${C}/plan/off`));
  await deny('一般の人がプランを読む', () => clerk.get(`companies/${C}/plan`));
  await deny('外の人が、使えない機能を読む', () => other.get(`companies/${C}/plan/off`));
  await allow('プランを元に戻す', () => site.set(`companies/${C}/plan`, now));

  // 会話の保存期間
  const keep = `${A}/messageKeep`;
  await deny('一般の人が保存期間を決める', () => clerk.set(keep, { months: 12, at: stamp }));
  await deny('決まりにない長さ', () => boss.set(keep, { months: 1, at: stamp }));
  await deny('前の日付にして、待つ日数を飛ばす', () => boss.set(keep, { months: 12, at: Date.now() - 31 * DAY }));
  await allow('企業の管理者が保存期間を決める', () => boss.set(keep, { months: 12, at: stamp }));
  await allow('全員が保存期間を読む', () => clerk.get(keep));
  await deny('長さだけを変えて、待つ日数を引き継ぐ', () => boss.set(`${keep}/months`, 36));
  await deny('外の人が読む', () => other.get(keep));
  await allow('ずっと残すに戻す', () => boss.set(keep, null));

  // 解約の手続き。始める・やめる・予約するのは全体の管理者、控えを受け取った記録は企業の管理者だけ。
  const leaving = `companies/${C}/closing`, begin = change => ({ at: stamp, lastDay: '2027-01-31', ...change });
  await deny('企業の管理者による解約の開始', () => boss.set(leaving, begin()));
  await deny('手続きの前の、控えを受け取った記録', () => boss.set(`${leaving}/copiedAt`, stamp));
  await deny('最終日のない手続き', () => site.set(leaving, { at: stamp }));
  await allow('解約の開始', () => site.set(leaving, begin()));
  await allow('企業の管理者による確認', () => boss.get(leaving));
  await deny('一般の人による確認', () => clerk.get(leaving));
  await deny('一般の人による、控えを受け取った記録', () => clerk.set(`${leaving}/copiedAt`, stamp));
  await deny('うその日時の記録', () => boss.set(`${leaving}/copiedAt`, 1));
  await allow('控えを受け取った記録', () => boss.set(`${leaving}/copiedAt`, stamp));
  await deny('企業の管理者による最終日の変更', () => boss.set(`${leaving}/lastDay`, '2028-01-31'));
  await deny('停止していない企業の削除の予約', () => site.set(`${leaving}/armedAt`, stamp));
  await put(`companies/${C}/paused`, { at: Date.now() - 29 * DAY });
  await deny('停止から29日での削除の予約', () => site.set(`${leaving}/armedAt`, stamp));
  await put(`companies/${C}/paused`, { at: Date.now() - 31 * DAY });
  await deny('企業の管理者による削除の予約', () => boss.set(`${leaving}/armedAt`, stamp));
  await deny('日時をさかのぼった予約', () => site.set(`${leaving}/armedAt`, Date.now() - 2 * DAY));
  await allow('停止から31日での削除の予約', () => site.set(`${leaving}/armedAt`, stamp));
  await deny('画面からの企業の削除', () => site.set(`companies/${C}`, null));
  await deny('画面からの中身の削除', () => site.set(R, null));
  await allow('手続きの中止と再開', () => site.update({ [leaving]: null, [`companies/${C}/paused`]: null }));

  await deny('企業の管理者による停止', () => boss.set(`companies/${C}/paused`, { at: stamp }));
  await allow('停止', () => site.set(`companies/${C}/paused`, { at: stamp, reason: '契約の終了' }));
  for (const [label, user, child] of [['管理者の全社', boss, `${R}/shared`], ['管理者の部署', boss, `${dept(D)}/shared`], ['人の一覧', clerk, `${A}/members`], ['自分の付箋', clerk, `${R}/personal/${clerk.uid}`], ['文書', rookie, `${dept(D)}/documents`]]) await deny(`停止中の読取：${label}`, () => user.get(child));
  await deny('停止中の書込', () => boss.set(`${R}/shared/meta/roomName`, 'x'));
  await deny('停止中の部署の書込', () => rookie.set(`${dept(D)}/shared/meta/roomName`, 'x'));
  await allow('停止の理由の確認', () => clerk.get(`companies/${C}/paused`));
  await deny('外の人による停止の確認', () => other.get(`companies/${C}/paused`));
  await allow('部署から企業をたどる', () => rookie.get(`${dept(D)}/access/origin`));
  await allow('再開', () => site.set(`companies/${C}/paused`, null));
  await allow('再開後の読取', () => rookie.get(`${dept(D)}/shared`));

  // 管理者がいなくなったときの再招待、お知らせ、記録。
  await deny('全体の管理者による、編集者の招待', () => site.update({ [`${A}/invites/${token('f')}`]: invitation({ role: 'editor', name: '後任', seat: 4 }), [`${A}/seats/s4`]: token('f') }));
  await site.set(`companies/${C}/plan/seats`, 4);
  const reinvite = { [`${A}/invites/${token('f')}`]: invitation({ name: '後任', seat: 4 }), [`${A}/seats/s4`]: token('f'), [`companies/${C}/invite`]: { token: token('f'), name: '後任' } };
  const cancel = { [`${A}/invites/${token('f')}`]: null, [`${A}/seats/s4`]: null, [`companies/${C}/invite`]: null };
  await deny('企業に記録を残さない、管理者の招待', () => site.update(reinvite));
  await deny('ほかの操作に見せかけた記録での招待', () => site.update({ ...reinvite, ...called(site, C, 'member.role', '後任') }));
  await deny('企業の人の名前をかたる記録での招待', () => site.update({ ...reinvite, ...called(site, C, 'support.invite', '後任', { name: '社長' }) }));
  await allow('管理者の再招待', () => site.update({ ...reinvite, ...called(site, C, 'support.invite', '後任') }));
  assert.equal(Object.values((await boss.get(`${R}/audit`)).val()).filter(item => item.action === 'support.invite' && item.target === '後任').length, 1, '企業の管理者から見える');
  await deny('記録を残さない取り消し', () => site.update(cancel));
  await allow('再招待の取り消し', () => site.update({ ...cancel, ...called(site, C, 'support.uninvite', '後任') }));
  await deny('一般の人による運営者の記録', () => staff.update(called(staff, C, 'support.invite', '社員')));

  // 共有データを丸ごと消せない。1件ずつの変更と、名前などの変更は今までどおり。
  await allow('消す前の書込', () => boss.update({ [`${R}/shared/tasks/keep1`]: { title: '残る', revision: 1 } }));
  for (const [label, path] of [['共有データ全体', 'shared'], ['名前・状態・担当者の設定全体', 'shared/meta']]) for (const user of [staff, boss]) await deny(`${user.name}による${label}の消去`, () => user.set(`${R}/${path}`, null));
  await deny('中身を入れ替える形での消去', () => staff.set(`${R}/shared`, { tasks: { x: { title: 'x', revision: 1 } } }));
  await allow('1件の削除', () => boss.update({ [`${R}/shared/tasks/keep1`]: null }));
  const notice = { text: '合成のお知らせ', until: Date.now() + DAY, at: stamp };
  await deny('企業の管理者による、全企業へのお知らせ', () => boss.set('siteNotice', notice));
  await allow('全企業へのお知らせ', () => site.set('siteNotice', notice));
  await allow('お知らせの読取', () => clerk.get('siteNotice'));
  await deny('未ログインのお知らせの読取', () => nobody.get('siteNotice'));
  await allow('企業へのお知らせ', () => site.set(`companies/${C}/notice`, notice));
  await allow('企業へのお知らせの読取', () => clerk.get(`companies/${C}/notice`));
  await deny('ほかの企業へのお知らせの読取', () => other.get(`companies/${C}/notice`));
  await allow('連絡先とメモ', () => site.set(`companies/${C}/contact`, { person: '担当', memo: 'メモ' }));
  await allow('管理の記録', () => site.set('siteAudit/a1' + Date.now(), { at: stamp, uid: site.uid, action: 'company.create', target: C }));
  await allow('復旧の訓練の記録', () => site.set('siteDrill', { at: stamp, ok: true, minutes: 25, memo: '合成' }));
  for (const [label, value] of [['時間のない', { at: stamp, ok: true }], ['うその日時の', { at: 1, ok: true, minutes: 5 }]]) await deny(`${label}訓練の記録`, () => site.set('siteDrill', value));
  await deny('訓練の記録の削除', () => site.set('siteDrill', null)); await deny('企業の管理者による訓練の記録', () => boss.set('siteDrill', { at: stamp, ok: true, minutes: 5 })); await deny('企業の管理者による訓練の読取', () => boss.get('siteDrill'));
  const kept = `siteAudit/k${Date.now()}`; await put(kept, { at: 1, uid: site.uid, action: 'company.create', target: C });
  await deny('管理の記録の書き換え', () => site.set(`${kept}/target`, 'x')); await deny('管理の記録の削除', () => site.set(kept, null));

  // いまあるルームを企業として登録する。登録する人が、そのルームの管理者でもある場合。
  const OLD = 'test-company-old', O = `roomsV2/${OLD}/access`;
  await database(PROJECT, `roomsV2/${OLD}`, 'DELETE'); await database(PROJECT, `companies/${OLD}`, 'DELETE');
  await prepareBoard(PROJECT, OLD, { 運営: 'admin', 余分: 'editor' });
  await allow('登録前のルームは、いままでどおり使える', () => extra.get(`roomsV2/${OLD}/shared`));
  await allow('登録前のルームへの、席の無い追加', () => site.set(`${O}/members/${clerk.uid}`, { role: 'editor', name: '課員' }));
  const take = seats => ({ [`companies/${OLD}/plan`]: plan({ seats }), [`companies/${OLD}/createdAt`]: stamp, ...Object.fromEntries([site, extra, clerk].flatMap((user, at) => [[`${O}/seats/s${at + 1}`, user.uid], [`${O}/members/${user.uid}/seat`, at + 1]])) });
  await deny('人数に足りない上限での登録', () => site.update(take(2)));
  await allow('いまの人に席を付けて登録', () => site.update(take(3)));
  await allow('登録後の書込', () => extra.set(`roomsV2/${OLD}/shared/meta/roomName`, '登録'));
  await deny('登録後の、席の無い追加', () => site.set(`${O}/members/${rookie.uid}`, { role: 'editor', name: '新入' }));

  console.log(`企業・部署の許可と拒否: ${checks}項目すべて想定どおり`);
  process.exit(0);
} catch (error) {
  console.error(error);
  process.exit(1);
}
