// 掲示板・点検表・申請・部署間の依頼の許可と拒否を、Auth / Database Emulator と合成アカウントで確認する。
import assert from 'node:assert/strict';
import { initializeApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, signInWithEmailAndPassword } from 'firebase/auth';
import { getDatabase, connectDatabaseEmulator, ref, get, set, update, serverTimestamp } from 'firebase/database';
import { PASSWORD, createAccount, database, emailOf, prepareBoard, uidOf } from '../tests/helpers/board-login.mjs';

const PROJECT = 'demo-task-kanri';
if (process.env.FIREBASE_DATABASE_EMULATOR_HOST !== '127.0.0.1:9000') throw new Error('Database emulator required');
let checks = 0;
async function connect(name) {
  const app = initializeApp({ apiKey: 'demo', projectId: PROJECT, databaseURL: `http://127.0.0.1:9000/?ns=${PROJECT}` }, `office-${name}`);
  const auth = getAuth(app), db = getDatabase(app);
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectDatabaseEmulator(db, '127.0.0.1', 9000);
  await signInWithEmailAndPassword(auth, emailOf(name), PASSWORD);
  return { uid: auth.currentUser.uid, name, get: child => get(ref(db, child)), set: (child, value) => set(ref(db, child), value), update: changes => update(ref(db), changes) };
}
const allow = async (label, work) => { checks += 1; await assert.doesNotReject(work, `許可されるはず: ${label}`); };
const deny = async (label, work) => { checks += 1; await assert.rejects(work, /permission/i, `拒否されるはず: ${label}`); };
const put = (child, value) => database(PROJECT, child, 'PUT', value), stamp = serverTimestamp(), DAY = 86400000;
const id = name => `${name}-${Math.random().toString(36).slice(2).padEnd(12, 'x')}`, token = letter => letter.repeat(28);

try {
  const C = `office-${Date.now().toString(36)}`, D = `d-${Date.now().toString(36)}${'x'.repeat(24)}`.slice(0, 26), R = `roomsV2/${C}`, E = `roomsV2/${D}`;
  await prepareBoard(PROJECT, C, { 社長: 'admin', 課長: 'editor', 部長: 'viewer', 社員: 'viewer', 課員: 'contributor' });
  await prepareBoard(PROJECT, 'office-other', { 他社: 'admin' });
  await put(`${E}/access/origin`, { from: C, by: uidOf('社長'), company: C });
  await put(`${E}/access/members`, { [uidOf('社長')]: { role: 'admin', name: '社長' }, [uidOf('課長')]: { role: 'admin', name: '課長' }, [uidOf('課員')]: { role: 'contributor', name: '課員' } });
  for (const name of ['社長', '課長', '部長', '社員', '課員', '他社']) await createAccount(PROJECT, name);
  const [boss, chief, head, staff, clerk, other] = await Promise.all(['社長', '課長', '部長', '社員', '課員', '他社'].map(connect));

  // ---- 掲示板 ----
  const B = id('news'), at = `${R}/bulletins/items/${B}`, news = (user, change = {}) => ({ title: '年末の休み', body: '29日から休みます', by: user.name, uid: user.uid, at: stamp, updatedAt: stamp, until: '2027-01-05', confirm: true, ...change });
  await allow('編集者の掲示', () => chief.set(at, news(chief)));
  await deny('閲覧者の掲示', () => staff.set(`${R}/bulletins/items/${id('news')}`, news(staff)));
  await deny('別の人の名前での掲示', () => chief.set(`${R}/bulletins/items/${id('news')}`, news(chief, { by: '社長' })));
  await allow('閲覧者が読む', () => staff.get(`${R}/bulletins`));
  await deny('企業の外の人が読む', () => other.get(`${R}/bulletins`));
  await allow('閲覧者の読んだ印', () => staff.set(`${R}/bulletins/reads/${B}/${staff.uid}`, stamp));
  await deny('ほかの人の読んだ印', () => staff.set(`${R}/bulletins/reads/${B}/${chief.uid}`, stamp));
  await deny('時刻を偽った印', () => staff.set(`${R}/bulletins/reads/${B}/${staff.uid}`, 1));
  await deny('無いお知らせの印', () => staff.set(`${R}/bulletins/reads/${id('none')}/${staff.uid}`, stamp));
  await deny('読んだ印を消す', () => staff.set(`${R}/bulletins/reads/${B}/${staff.uid}`, null));
  await allow('管理者が直す', () => boss.update({ [`${at}/body`]: '30日から休みます', [`${at}/updatedAt`]: stamp }));
  await deny('書いた人を変える', () => boss.update({ [`${at}/by`]: '部長', [`${at}/updatedAt`]: stamp }));
  await deny('お知らせを残して印だけを消す', () => chief.set(`${R}/bulletins/reads/${B}`, null));
  await allow('書いた人が、印ごと消す', () => chief.update({ [at]: null, [`${R}/bulletins/reads/${B}`]: null }));
  await deny('部署に入っていない人が部署の掲示を読む', () => staff.get(`${E}/bulletins`));

  // ---- 点検表 ----
  const S = id('sheet'), sheet = (user, change = {}) => ({ title: '毎日の点検', cycle: 'day', items: '[{"id":"a","text":"鍵"}]', start: '2026-12-01', by: user.name, uid: user.uid, at: stamp, updatedAt: stamp, ...change });
  const mark = (user, change = {}) => ({ result: 'ok', by: user.name, uid: user.uid, at: stamp, ...change }), box = (item, period = '2026-12-29') => `${E}/checks/records/${S}/${period}/${item}`;
  await allow('点検表を作る', () => chief.set(`${E}/checks/sheets/${S}`, sheet(chief)));
  await deny('登録だけできる人が点検表を作る', () => clerk.set(`${E}/checks/sheets/${id('sheet')}`, sheet(clerk)));
  await deny('決まりにない間隔', () => chief.set(`${E}/checks/sheets/${id('sheet')}`, sheet(chief, { cycle: 'year' })));
  await allow('登録だけできる人の点検', () => clerk.set(box('a'), mark(clerk)));
  await deny('別の人の名前の点検', () => clerk.set(box('b'), mark(clerk, { by: '課長' })));
  await deny('時刻を偽った点検', () => clerk.set(box('b'), mark(clerk, { at: 5 })));
  await deny('ほかの人の点検を書き換える', () => chief.set(box('a'), mark(chief)));
  await deny('ほかの人の点検を消す', () => boss.set(box('a'), null));
  await allow('本人がすぐに直す', () => clerk.set(box('a'), mark(clerk, { result: 'ng', note: '鍵が不足' })));
  await put(`${box('c')}`, { ...mark(clerk), at: Date.now() - 2 * DAY });
  await deny('24時間を過ぎた点検を直す', () => clerk.set(box('c'), null));
  await deny('記録のある点検表を消す', () => chief.set(`${E}/checks/sheets/${S}`, null));
  await allow('点検表を終える', () => chief.update({ [`${E}/checks/sheets/${S}/stopped`]: '2026-12-29', [`${E}/checks/sheets/${S}/updatedAt`]: stamp }));
  await deny('部署の外の人の読取', () => staff.get(`${E}/checks`));

  // ---- 申請の書式 ----
  const F = id('form'), person = user => ({ uid: user.uid, name: user.name }), form = (user, change = {}) => ({ title: '購入の申請', description: '10万円まで', fields: '[]', steps: { 1: person(chief), 2: person(head) }, by: user.name, uid: user.uid, at: stamp, updatedAt: stamp, ...change });
  await allow('企業の管理者が書式を作る', () => boss.set(`${R}/approvalForms/${F}`, form(boss)));
  await deny('編集者が書式を作る', () => chief.set(`${R}/approvalForms/${id('form')}`, form(chief)));
  await deny('順番を飛ばした書式', () => boss.set(`${R}/approvalForms/${id('form')}`, form(boss, { steps: { 2: person(chief) } })));
  await deny('企業の外の人が確認する書式', () => boss.set(`${R}/approvalForms/${id('form')}`, form(boss, { steps: { 1: person(other) } })));
  await deny('違う名前の確認者', () => boss.set(`${R}/approvalForms/${id('form')}`, form(boss, { steps: { 1: { uid: chief.uid, name: '別名' } } })));
  const G = id('form');
  await allow('部署の管理者が部署の書式を作る', () => chief.set(`${E}/approvalForms/${G}`, form(chief, { steps: { 1: person(chief), 2: person(head) } })));
  await deny('部署の外の人が部署の書式を読む', () => staff.get(`${E}/approvalForms`));

  // ---- 申請 ----
  const items = `${R}/approvals/items`, index = (who, key) => `${R}/approvals/index/${who.uid}/${key}`;
  const paper = (user, change = {}) => ({ form: F, place: C, title: 'モニター', content: '[]', by: user.name, uid: user.uid, at: stamp, sentAt: stamp, round: 1, status: 'step1', steps: { 1: person(chief), 2: person(head) }, ...change });
  const send = (user, key, change = {}, extra = {}) => user.update({ [`${items}/${key}`]: paper(user, change), ...Object.fromEntries([user, chief, head].map(who => [index(who, key), stamp])), ...extra });
  const A = id('paper');
  await allow('閲覧者の申請', () => send(staff, A));
  await deny('確認する人を減らした申請', () => send(staff, id('paper'), { steps: { 1: person(chief) } }));
  await deny('確認する人を変えた申請', () => send(staff, id('paper'), { steps: { 1: person(clerk), 2: person(head) } }));
  await deny('はじめから承認済みの申請', () => send(staff, id('paper'), { status: 'done' }));
  await deny('順番を飛ばした申請', () => send(staff, id('paper'), { status: 'step2' }));
  await deny('別の人の名前での申請', () => send(staff, id('paper'), { by: '社長' }));
  await deny('入っていない部署の書式での申請', () => send(staff, id('paper'), { form: G, place: D }));
  await deny('無い書式での申請', () => send(staff, id('paper'), { form: id('none') }));
  await deny('企業の外の人の申請', () => send(other, id('paper')));
  await allow('部署の人の、部署の書式での申請', () => send(clerk, id('paper'), { form: G, place: D }));
  for (const who of [staff, chief, head, boss]) await allow(`${who.name}が申請を読む`, () => who.get(`${items}/${A}`));
  await deny('関わりのない人が申請を読む', () => clerk.get(`${items}/${A}`));
  await deny('一般の人が全部の申請を読む', () => staff.get(items));
  await allow('企業の管理者が全部の申請を読む', () => boss.get(items));
  await deny('ほかの人の番号の一覧を読む', () => staff.get(`${R}/approvals/index/${chief.uid}`));
  await deny('関わりのない人の一覧へ足す', () => staff.set(index(clerk, A), stamp));
  await deny('出したあとに中身を変える', () => staff.update({ [`${items}/${A}/content`]: '[1]', [`${items}/${A}/sentAt`]: stamp }));
  const decide = (user, key, round, step, result, status, change = {}) => user.update({ [`${items}/${key}/decisions/${round}-${step}`]: { result, by: user.name, uid: user.uid, at: stamp, ...(result === 'ok' ? {} : { comment: '見積もりを付けてください' }), ...change }, [`${items}/${key}/status`]: status });
  await deny('順番でない人の承認', () => decide(head, A, 1, 1, 'ok', 'step2'));
  await deny('2番目の人が先に承認', () => decide(head, A, 1, 2, 'ok', 'done'));
  await deny('出した人の承認', () => decide(staff, A, 1, 1, 'ok', 'step2'));
  await deny('企業の管理者の割り込み', () => decide(boss, A, 1, 1, 'ok', 'step2'));
  await deny('1人目で決裁まで進める', () => decide(chief, A, 1, 1, 'ok', 'done'));
  await deny('記録の無い承認', () => chief.set(`${items}/${A}/status`, 'step2'));
  await deny('状態を変えない承認の記録', () => chief.set(`${items}/${A}/decisions/1-1`, { result: 'ok', by: '課長', uid: chief.uid, at: stamp }));
  await deny('理由の無い差し戻し', () => decide(chief, A, 1, 1, 'return', 'returned', { comment: null }));
  await allow('差し戻し', () => decide(chief, A, 1, 1, 'return', 'returned'));
  const again = (user, change = {}) => user.update(Object.fromEntries(Object.entries({ content: '[2]', title: 'モニター2台', sentAt: stamp, round: 2, status: 'step1', ...change }).map(([key, value]) => [`${items}/${A}/${key}`, value])));
  await deny('ほかの人の出し直し', () => chief.update({ [`${items}/${A}/status`]: 'step1', [`${items}/${A}/round`]: 2 }));
  await deny('回数を変えない出し直し', () => again(staff, { round: 1 }));
  await allow('本人の出し直し', () => again(staff));
  await allow('1人目の承認', () => decide(chief, A, 2, 1, 'ok', 'step2'));
  await deny('前の人の差し替え', () => boss.set(`${items}/${A}/steps/1`, person(clerk)));
  await deny('出した人を確認者にする', () => boss.set(`${items}/${A}/steps/2`, person(staff)));
  await deny('一般の人による差し替え', () => chief.set(`${items}/${A}/steps/2`, person(clerk)));
  const sentAt = (await boss.get(`${items}/${A}/at`)).val();
  await allow('企業の管理者が、これからの人を替える', () => boss.update({ [`${items}/${A}/steps/2`]: person(clerk), [index(head, A)]: null, [index(clerk, A)]: sentAt }));
  await deny('替えられた人の承認', () => decide(head, A, 2, 2, 'ok', 'done'));
  await allow('替わった人の決裁', () => decide(clerk, A, 2, 2, 'ok', 'done'));
  await deny('決裁後の取り下げ', () => staff.set(`${items}/${A}/status`, 'withdrawn'));
  await deny('決裁後の出し直し', () => again(staff, { round: 3 }));
  await deny('決裁の記録を消す', () => clerk.set(`${items}/${A}/decisions/2-2`, null));
  for (const who of [staff, boss]) await deny(`${who.name}が申請を消す`, () => who.set(`${items}/${A}`, null));
  // 出した人が確認者でもあるときは、その順番を飛ばす。
  const own = id('paper');
  await deny('自分の順番を飛ばさない申請', () => send(chief, own));
  await allow('自分の順番を飛ばした申請', () => send(chief, own, { status: 'step2' }));
  await allow('取り下げ', () => chief.set(`${items}/${own}/status`, 'withdrawn'));
  await deny('取り下げたあとの決裁', () => decide(head, own, 1, 2, 'ok', 'done'));

  // ---- 部署間の依頼 ----
  const desk = { name: 'システム課', note: 'パソコンの相談', at: stamp }, ask = (user, key, change = {}) => user.update({ [`${E}/intake/${key}`]: { form: 'internal', from: user.uid, company: C, title: '印刷できない', body: '2階の複合機', name: user.name, status: 'new', createdAt: stamp, ...change },
    [`intakeStatus/${D}/${key}`]: { status: 'new', updatedAt: stamp }, [`${R}/sent/${user.uid}/${key}`]: { place: D, name: 'システム課', title: '印刷できない', at: stamp } });
  await deny('受け付けていない部署への依頼', () => ask(staff, token('a')));
  await deny('部署の管理者でない人が受け付けを始める', () => clerk.set(`${R}/desks/${D}`, desk));
  await allow('部署の管理者が受け付けを始める', () => chief.set(`${R}/desks/${D}`, desk));
  await allow('企業の人が受け付ける部署を見る', () => staff.get(`${R}/desks`));
  await deny('企業の外の人が見る', () => other.get(`${R}/desks`));
  await allow('ほかの部署からの依頼', () => ask(staff, token('a')));
  await deny('別の人の名前での依頼', () => ask(staff, token('b'), { name: '社長' }));
  await deny('企業を偽った依頼', () => ask(other, token('b'), { company: 'office-other', name: '他社' }));
  await deny('企業の外の人の依頼', () => ask(other, token('b')));
  await deny('はじめから対応済みの依頼', () => ask(staff, token('b'), { status: 'done' }));
  await deny('依頼した人が、部署の受付を読む', () => staff.get(`${E}/intake`));
  await deny('ほかの人が出した依頼の一覧', () => chief.get(`${R}/sent/${staff.uid}`));
  await allow('部署の人が対応する', () => chief.update({ [`${E}/intake/${token('a')}/status`]: 'task', [`${E}/intake/${token('a')}/handledBy`]: '課長', [`${E}/intake/${token('a')}/updatedAt`]: stamp, [`intakeStatus/${D}/${token('a')}`]: { status: 'task', updatedAt: stamp, reply: '明日うかがいます' } }));
  await deny('依頼した人を変える', () => chief.set(`${E}/intake/${token('a')}/from`, chief.uid));
  await allow('依頼した人が状況を確かめる', () => staff.get(`intakeStatus/${D}/${token('a')}`));
  await allow('自分の一覧から外す', () => staff.set(`${R}/sent/${staff.uid}/${token('a')}`, null));
  await allow('受け付けをやめる', () => chief.set(`${R}/desks/${D}`, null));
  await deny('やめたあとの依頼', () => ask(staff, token('c')));

  // ---- 名簿・不在・代理 ----
  const card = { title: '主任', phone: '210', work: 'パソコン', at: stamp }, off = (owner, change = {}) => ({ name: owner.name, from: Date.now() - 1000, to: Date.now() + DAY, ...change });
  await allow('自分の名簿', () => staff.set(`${R}/people/${staff.uid}`, card));
  await allow('企業の管理者がほかの人の名簿を直す', () => boss.set(`${R}/people/${chief.uid}`, card));
  await deny('ほかの人の名簿を直す', () => chief.set(`${R}/people/${staff.uid}`, card));
  await deny('いない人の名簿', () => boss.set(`${R}/people/${other.uid}`, card));
  await deny('企業の外の人が名簿を読む', () => other.get(`${R}/people`));
  await allow('管理者のメモ', () => boss.set(`${R}/peopleNotes/${staff.uid}`, { text: '4月に異動', by: '社長', at: stamp }));
  await deny('本人が管理者のメモを読む', () => staff.get(`${R}/peopleNotes/${staff.uid}`));
  await allow('部署の人が企業の不在を読む', () => clerk.get(`${R}/absences`));
  await deny('ほかの人の不在を入れる', () => staff.set(`${R}/absences/${chief.uid}`, off(chief)));
  await deny('自分を代理にする', () => chief.set(`${R}/absences/${chief.uid}`, off(chief, { deputy: chief.uid, deputyName: '課長' })));
  await deny('企業の外の人を代理にする', () => chief.set(`${R}/absences/${chief.uid}`, off(chief, { deputy: other.uid, deputyName: '他社' })));
  await deny('終わりが過ぎた不在', () => chief.set(`${R}/absences/${chief.uid}`, off(chief, { to: Date.now() - 500 })));
  await deny('長すぎる不在', () => chief.set(`${R}/absences/${chief.uid}`, off(chief, { to: Date.now() + 400 * DAY })));
  const P1 = id('paper'), P2 = id('paper');
  await allow('代理を確かめる申請', () => send(staff, P1));
  await allow('代理の人が出す申請', () => send(clerk, P2));
  const proxy = (user, key, change = {}) => decide(user, key, 1, 1, 'ok', 'step2', { for: '課長', ...change });
  await deny('代理でない人が申請を読む', () => clerk.get(`${items}/${P1}`));
  await allow('まだ始まっていない不在', () => chief.set(`${R}/absences/${chief.uid}`, off(chief, { from: Date.now() + DAY / 2, deputy: clerk.uid, deputyName: '課員' })));
  await deny('始まる前の代理の承認', () => proxy(clerk, P1));
  await allow('代理を決めた不在', () => chief.set(`${R}/absences/${chief.uid}`, off(chief, { deputy: clerk.uid, deputyName: '課員' })));
  await allow('代理の人が一覧を読む', () => clerk.get(`${R}/approvals/index/${chief.uid}`));
  await allow('代理の人が申請を読む', () => clerk.get(`${items}/${P1}`));
  await deny('本来の人の名前が無い代理の承認', () => proxy(clerk, P1, { for: null }));
  await deny('違う人の代理と偽る承認', () => proxy(clerk, P1, { for: '部長' }));
  await deny('自分が出した申請を代理で承認', () => proxy(clerk, P2));
  await allow('代理の承認', () => proxy(clerk, P1));
  await deny('本人の承認に代理の名前を付ける', () => proxy(chief, P2));
  await allow('不在の間も本人は承認できる', () => decide(chief, P2, 1, 1, 'ok', 'step2'));
  await allow('企業の管理者が不在を取り消す', () => boss.set(`${R}/absences/${chief.uid}`, null));
  await deny('取り消したあとの一覧の読取', () => clerk.get(`${R}/approvals/index/${chief.uid}`));

  // ---- 期間を決めた権限・部署の階層・異動の予約 ----
  const seat = `${E}/access/members/${clerk.uid}`, until = value => boss.update({ [seat]: { role: 'contributor', name: '課員', until: value } });
  await allow('終わりのある権限', () => until(Date.now() + DAY));
  await allow('期間の中の読取', () => clerk.get(`${E}/shared`));
  await deny('本人が期間を延ばす', () => clerk.set(`${seat}/until`, Date.now() + 9 * DAY));
  await allow('期間を過ぎた値', () => until(Date.now() - 1000));
  for (const child of ['shared', 'access/members', 'bulletins']) await deny(`期間を過ぎた人の ${child} の読取`, () => clerk.get(`${E}/${child}`));
  await deny('期間を過ぎた人の書込', () => clerk.set(box('q'), mark(clerk)));
  await allow('期間を過ぎても全社は読める', () => clerk.get(`${R}/shared`));
  await deny('管理者に終わりを付ける', () => boss.set(`${E}/access/members/${chief.uid}/until`, Date.now() + DAY));
  await deny('全社の人に終わりを付ける', () => boss.set(`${R}/access/members/${staff.uid}/until`, Date.now() + DAY));
  const U = `d-${Date.now().toString(36)}${'u'.repeat(24)}`.slice(0, 26), directory = `${R}/access/departments`;
  await put(`${directory}/${D}`, { name: 'システム課', slot: 1, createdAt: 1 }); await put(`${directory}/${U}`, { name: '事務部', slot: 2, createdAt: 1 }); await put(`${R}/access/departmentSlots`, { s1: D, s2: U });
  await allow('部署の上を決める', () => boss.set(`${directory}/${D}/parent`, U));
  await deny('自分を自分の上にする', () => boss.set(`${directory}/${D}/parent`, D));
  await deny('無い部署を上にする', () => boss.set(`${directory}/${D}/parent`, 'd-none'));
  await deny('一般の人が上を変える', () => chief.set(`${directory}/${D}/parent`, null));
  await allow('入っている人が上を知る', () => chief.get(`${directory}/${D}/parent`));
  await deny('入っていない人が上を知る', () => staff.get(`${directory}/${D}/parent`));
  await deny('入っている人が部署の一覧を読む', () => chief.get(directory));
  const moves = `${R}/access/moves`, V = id('move'), move = (change = {}) => ({ uid: staff.uid, name: '社員', date: '2027-04-01', roles: { [D]: 'editor' }, by: '社長', byUid: boss.uid, at: stamp, ...change });
  await allow('異動の予約', () => boss.set(`${moves}/${V}`, move()));
  await deny('一般の人の予約', () => chief.set(`${moves}/${id('move')}`, move({ by: '課長', byUid: chief.uid })));
  await deny('管理者の異動', () => boss.set(`${moves}/${id('move')}`, move({ uid: boss.uid, name: '社長' })));
  await deny('無い部署への異動', () => boss.set(`${moves}/${id('move')}`, move({ roles: { 'd-none': 'editor' } })));
  await deny('決まりにない権限', () => boss.set(`${moves}/${id('move')}`, move({ roles: { [D]: 'owner' } })));
  await deny('本人が予約を読む', () => staff.get(moves));
  await deny('予約を書き換える', () => boss.set(`${moves}/${V}/date`, '2027-05-01'));
  await allow('予約の取り消し', () => boss.set(`${moves}/${V}`, null));

  // ---- お試し期間が終わった企業 ----
  await put(`companies/${C}/trialEnd`, Date.now() - 1000);
  await deny('期間が終わったあとの掲示', () => chief.set(`${R}/bulletins/items/${id('news')}`, news(chief)));
  await deny('期間が終わったあとの申請', () => send(staff, id('paper')));
  await deny('期間が終わったあとの点検', () => clerk.set(box('z'), mark(clerk)));
  await allow('期間が終わったあとも読める', () => staff.get(`${items}/${A}`));
  console.log(`掲示板・点検表・申請・部署間の依頼：${checks}項目すべて想定どおり`);
  process.exit(0);
} catch (error) { console.error(error); process.exit(1); }
