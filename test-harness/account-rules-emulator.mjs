// firebase-rules.json の許可と拒否を、Auth / Database Emulator と合成アカウントで確認する。
import assert from 'node:assert/strict';
import { initializeApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, signInWithEmailAndPassword, signInAnonymously } from 'firebase/auth';
import {
  getDatabase, connectDatabaseEmulator, ref, get, set, update, onValue, runTransaction, serverTimestamp, increment
} from 'firebase/database';
import { PASSWORD, createAccount, database, emailOf, prepareBoard, uidOf } from '../tests/helpers/board-login.mjs';

const PROJECT = 'demo-task-kanri';
if (process.env.FIREBASE_DATABASE_EMULATOR_HOST !== '127.0.0.1:9000') throw new Error('Database emulator required');
let checks = 0;
async function connect(name) {
  const app = initializeApp({ apiKey: 'demo', projectId: PROJECT, databaseURL: `http://127.0.0.1:9000/?ns=${PROJECT}` }, `rules-${name}`);
  const auth = getAuth(app), db = getDatabase(app);
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectDatabaseEmulator(db, '127.0.0.1', 9000);
  if (name === '匿名') await signInAnonymously(auth);
  else if (name !== '未ログイン') await signInWithEmailAndPassword(auth, emailOf(name), PASSWORD);
  return {
    uid: auth.currentUser?.uid || 'nobody',
    get: child => get(ref(db, child)), set: (child, value) => set(ref(db, child), value),
    update: changes => update(ref(db), changes),
    transact: (child, change) => new Promise(resolve => onValue(ref(db, child), resolve, { onlyOnce: true }))
      .then(() => runTransaction(ref(db, child), change)).then(result => assert.ok(result.committed))
  };
}
const allow = async (label, work) => { checks += 1; await assert.doesNotReject(work, `許可されるはず: ${label}`); };
const deny = async (label, work) => { checks += 1; await assert.rejects(work, /permission/i, `拒否されるはず: ${label}`); };

const B1 = 'roomsV2/test-rules-1', B2 = 'roomsV2/test-rules-2', OLD = 'rooms/test-rules-1';
try {
  await prepareBoard(PROJECT, 'test-rules-1', { 管理: 'admin', 編集: 'editor', 閲覧: 'viewer' });
  await prepareBoard(PROJECT, 'test-rules-2', { 別部署: 'editor' });
  for (const child of [`${B1}/shared`, `${B1}/personal`, `${B1}/access/requests`, `${B2}/access/requests`]) await database(PROJECT, child, 'DELETE');
  await createAccount(PROJECT, '新人');
  const [admin, editor, viewer, other, fresh, anonymous, nobody] =
    await Promise.all(['管理', '編集', '閲覧', '別部署', '新人', '匿名', '未ログイン'].map(connect));
  const task = (revision, status = '確認中') => ({ title: '合成', status, ...(revision === undefined ? {} : { revision }) });
  await database(PROJECT, `${B1}/shared`, 'PUT', { tasks: { t1: task(1), t2: task(3), legacy: task() }, meta: { roomName: '合成' } });
  await database(PROJECT, `${B1}/personal/${admin.uid}/stickyNotes/n1`, 'PUT', { text: '合成' });
  await database(PROJECT, `${B1}/personal/${editor.uid}/todos/d1`, 'PUT', { title: '合成', revision: 1 });
  await database(PROJECT, `${OLD}/tasks/t1`, 'PUT', task(1));

  for (const [label, user] of [['未ログイン', nobody], ['匿名', anonymous], ['別ボードの人', other], ['未承認の人', fresh]]) {
    for (const child of ['shared', 'shared/meta/roomName', 'access/members', 'access/requests', 'personal']) {
      await deny(`${label} ${child} 読取`, () => user.get(`${B1}/${child}`));
    }
    await deny(`${label} 共有の書込`, () => user.set(`${B1}/shared/meta/roomName`, 'x'));
    await deny(`${label} 自分の個人データの作成`, () => user.set(`${B1}/personal/${user.uid}/todos/x`, { revision: 1 }));
    await deny(`${label} 旧保存場所の読取`, () => user.get(OLD));
  }
  for (const user of [admin, editor, viewer]) {
    await allow('共有の読取', () => user.get(`${B1}/shared`));
    await allow('利用者一覧の読取', () => user.get(`${B1}/access/members`));
    await deny('ボード全体の読取', () => user.get(B1));
    await deny('旧保存場所の読取', () => user.get(OLD));
    await deny('旧保存場所への書込', () => user.set(`${OLD}/tasks/x`, task(1)));
    await deny('別ボードの読取', () => user.get(`${B2}/shared`));
    await deny('自分の権限変更', () => user.set(`${B1}/access/members/${user.uid}/role`, 'admin'));
    await deny('別ボードへの参加', () => user.set(`${B2}/access/members/${user.uid}`, { role: 'editor', name: 'x' }));
    await deny('自分の使用ボードの追加', () => user.set(`userBoards/${user.uid}/test-rules-2`, true));
    await allow('自分の付箋の保存', () => user.set(`${B1}/personal/${user.uid}/stickyNotes/own`, { text: 'x' }));
  }
  await allow('編集者の共有書込', () => editor.set(`${B1}/shared/meta/roomName`, 'y'));
  await deny('閲覧者の共有書込', () => viewer.set(`${B1}/shared/meta/roomName`, 'z'));
  await allow('共有全体のトランザクション', () => editor.transact(`${B1}/shared`, value => value && { ...value, meta: { roomName: 'w' } }));

  // 個人データは、管理者を含めて本人以外は読めず、書けない。
  for (const [user, target] of [[editor, admin], [admin, editor], [viewer, editor]]) {
    for (const child of ['', '/todos', '/stickyNotes', '/inbox', '/reminders', '/savedViews', '/statusSettings']) {
      await deny(`他の人の個人データの読取 ${child}`, () => user.get(`${B1}/personal/${target.uid}${child}`));
    }
    await deny('他の人の付箋の書込', () => user.set(`${B1}/personal/${target.uid}/stickyNotes/n1`, { text: 'x' }));
    await deny('他の人の状態設定の書込', () => user.set(`${B1}/personal/${target.uid}/statusSettings`, { revision: 1 }));
  }

  // ToDoのタスク化: 両方を保存するか、どちらも保存しないか。
  const own = `${B1}/personal/${editor.uid}`;
  const promote = (id, revision) => editor.update({
    [`${B1}/shared/tasks/${id}`]: task(1), [`${own}/todos/d1`]: { title: '合成', completed: true, revision: revision + 1 },
    [`${own}/writeGuard`]: { tasks: { [id]: -1 }, todos: { d1: revision } }
  });
  await allow('タスク化', () => promote('p1', 1));
  await deny('古いToDoのタスク化', () => promote('p2', 1));
  await deny('既にあるタスク番号でのタスク化', () => promote('p1', 2));
  assert.equal((await editor.get(`${B1}/shared/tasks/p2`)).exists(), false);
  assert.equal((await editor.get(`${own}/todos/d1/revision`)).val(), 2);

  // 状態名の変更: 使用中のタスクと本人の設定をまとめて保存する。版の無い古いタスクも扱える。
  const rename = (guard, settings) => editor.update({
    ...Object.fromEntries(Object.entries(guard).map(([id, base]) => [`${B1}/shared/tasks/${id}`, task(base + 1, '審査中')])),
    [`${own}/statusSettings`]: { list: ['審査中', '完了'], revision: settings + 1 },
    [`${own}/writeGuard`]: { tasks: guard, statusSettings: settings }
  });
  await deny('古いタスクを含む状態名の変更', () => rename({ t1: 1, t2: 2 }, 0));
  assert.equal((await editor.get(`${B1}/shared/tasks/t1/status`)).val(), '確認中');
  await allow('状態名の変更', () => rename({ t1: 1, t2: 3, legacy: 0 }, 0));
  await deny('古い設定からの状態名の変更', () => rename({ t1: 2 }, 0));
  await deny('閲覧者のタスク化', () => viewer.update({ [`${B1}/shared/tasks/p3`]: task(1), [`${B1}/personal/${viewer.uid}/todos/d`]: { revision: 1 } }));

  // 通知
  const inbox = `${B1}/personal/${admin.uid}/inbox`;
  await allow('通知の追加', () => editor.set(`${inbox}/e1`, { taskId: 't1', from: editor.uid }));
  await deny('届いた通知の上書き', () => editor.set(`${inbox}/e1`, { taskId: 't2', from: editor.uid }));
  await deny('届いた通知の削除', () => editor.set(`${inbox}/e1`, null));
  await deny('差出人の詐称', () => editor.set(`${inbox}/e2`, { taskId: 't1', from: admin.uid }));
  await deny('閲覧者からの通知', () => viewer.set(`${inbox}/e3`, { taskId: 't1', from: viewer.uid }));
  await deny('利用者でない人への通知', () => editor.set(`${B1}/personal/${other.uid}/inbox/e1`, { taskId: 't1', from: editor.uid }));
  await allow('本人の既読', () => admin.set(`${inbox}/e1/readAt`, 1));

  // 申請と承認
  const request = `${B1}/access/requests/${fresh.uid}`;
  const entry = values => ({ email: emailOf('新人'), name: '新人', requestedAt: serverTimestamp(), ...values });
  await deny('他の人のアドレスでの申請', () => fresh.set(request, entry({ email: emailOf('管理') })));
  await deny('余分な項目を含む申請', () => fresh.set(request, entry({ role: 'admin' })));
  await deny('匿名の申請', () => anonymous.set(`${B1}/access/requests/${anonymous.uid}`, entry()));
  await allow('申請', () => fresh.set(request, entry()));
  await allow('自分の申請の確認', () => fresh.get(request));
  await deny('申請後の共有読取', () => fresh.get(`${B1}/shared`));
  await deny('編集者の申請一覧', () => editor.get(`${B1}/access/requests`));
  const approve = role => ({ [`${B1}/access/members/${fresh.uid}`]: { role, name: '新人' }, [`userBoards/${fresh.uid}/test-rules-1`]: true, [request]: null });
  await deny('編集者の承認', () => editor.update(approve('viewer')));
  await deny('存在しない権限での承認', () => admin.update(approve('owner')));
  await allow('管理者の承認', () => admin.update(approve('viewer')));
  await allow('承認後の共有読取', () => fresh.get(`${B1}/shared`));
  await allow('自分の使用ボード', () => fresh.get(`userBoards/${fresh.uid}`));
  await deny('他の人の使用ボード', () => editor.get(`userBoards/${fresh.uid}`));
  await allow('権限の変更', () => admin.set(`${B1}/access/members/${fresh.uid}/role`, 'editor'));
  await allow('変更後の書込', () => fresh.set(`${B1}/shared/meta/roomName`, 'v'));
  await allow('利用停止', () => admin.update({ [`${B1}/access/members/${fresh.uid}`]: null, [`userBoards/${fresh.uid}/test-rules-1`]: null }));
  await deny('停止後の共有読取', () => fresh.get(`${B1}/shared`));
  await deny('停止後の個人データ読取', () => fresh.get(`${B1}/personal/${fresh.uid}`));
  await deny('管理者が自分を停止', () => admin.set(`${B1}/access/members/${admin.uid}`, null));

  // 新しいボード: 管理者だけが、何も無い場所に作れる。元のボードの人は入れない。
  const boardOf = letter => `b-${letter.repeat(24)}`;
  const creation = (user, id, from = 'test-rules-1', changes = {}) => ({
    [`roomsV2/${id}/access/origin`]: { from, by: user.uid }, [`roomsV2/${id}/access/members/${user.uid}`]: { role: 'admin', name: '管理' },
    [`userBoards/${user.uid}/${id}`]: true, ...changes
  });
  for (const letter of ['a', 'c', 'd', 'e']) for (const child of [`roomsV2/${boardOf(letter)}`]) await database(PROJECT, child, 'DELETE');
  await deny('編集者によるボード作成', () => editor.update(creation(editor, boardOf('a'))));
  await deny('管理していないボードを元にした作成', () => admin.update(creation(admin, boardOf('a'), 'test-rules-2')));
  await deny('経路を偽った作成', () => admin.update(creation(admin, boardOf('a'), 'test-rules-1/shared')));
  await deny('決まった形でない番号での作成', () => admin.update(creation(admin, 'other-board')));
  await deny('他の人を最初の管理者にする作成', () => admin.update({ ...creation(admin, boardOf('a')), [`roomsV2/${boardOf('a')}/access/members/${editor.uid}`]: { role: 'admin', name: '編集' } }));
  await deny('元を示さない管理者登録', () => admin.set(`roomsV2/${boardOf('a')}/access/members/${admin.uid}`, { role: 'admin', name: '管理' }));
  await allow('管理者によるボード作成', () => admin.update(creation(admin, boardOf('a'))));
  await allow('作ったボードの名前', () => admin.set(`roomsV2/${boardOf('a')}/shared/meta/roomName`, '新しい組織'));
  await deny('既にあるボードの乗っ取り', () => admin.update(creation(admin, 'test-rules-2')));
  await deny('作ったボードへの再作成', () => admin.update(creation(admin, boardOf('a'))));
  await deny('元のボードの編集者による読取', () => editor.get(`roomsV2/${boardOf('a')}/shared`));
  await deny('元のボードの編集者による参加', () => editor.set(`userBoards/${editor.uid}/${boardOf('a')}`, true));
  await deny('元の記録の書き換え', () => admin.set(`roomsV2/${boardOf('a')}/access/origin/from`, 'test-rules-2'));

  // 受付フォーム
  const T = 'T'.repeat(32), id = letter => letter.repeat(28);
  await database(PROJECT, `intakeForms/${T}`, 'DELETE'); await database(PROJECT, `${B1}/intake`, 'DELETE'); await database(PROJECT, 'intakeStatus/test-rules-1', 'DELETE');
  const form = values => ({ board: 'test-rules-1', enabled: true, title: '依頼の受付', createdAt: serverTimestamp(), ...values });
  await deny('編集者によるフォーム作成', () => editor.set(`intakeForms/${T}`, form()));
  await deny('別ボードのフォーム作成', () => admin.set(`intakeForms/${T}`, form({ board: 'test-rules-2' })));
  await allow('管理者によるフォーム作成', () => admin.set(`intakeForms/${T}`, form()));
  await allow('リンクを知る人の表示', () => nobody.get(`intakeForms/${T}`));
  await deny('フォーム一覧の読取', () => nobody.get('intakeForms'));
  const post = (user, key, { item = {}, gate = {}, board = 'test-rules-1' } = {}) => user.update({
    [`roomsV2/${board}/intake/${key}`]: { form: T, title: '合成の依頼', body: '本文', name: '依頼者', status: 'new', createdAt: serverTimestamp(), ...item },
    [`intakeStatus/${board}/${key}`]: { status: 'new', updatedAt: serverTimestamp() },
    [`intakeForms/${T}/gate`]: { at: serverTimestamp(), from: serverTimestamp(), count: 1, last: key, ...gate }
  });
  await deny('上限を超える長さの送信', () => post(nobody, id('a'), { item: { title: 'あ'.repeat(81) } }));
  await deny('対応済みを装った送信', () => post(nobody, id('a'), { item: { status: 'done' } }));
  await deny('余分な項目の送信', () => post(nobody, id('a'), { item: { admin: true } }));
  await deny('返信を装った送信', () => post(nobody, id('a'), { item: { reply: 'x' } }));
  await deny('形の違う希望日の送信', () => post(nobody, id('a'), { item: { due: '来週' } }));
  await deny('長すぎる所属の送信', () => post(nobody, id('a'), { item: { dept: 'あ'.repeat(41) } }));
  await deny('別ボードへの送信', () => post(nobody, id('a'), { board: 'test-rules-2' }));
  await deny('件数を数えない送信', () => nobody.set(`${B1}/intake/${id('a')}`, { form: T, title: 'x', body: 'x', name: 'x', status: 'new', createdAt: serverTimestamp() }));
  await deny('件数だけを進める書込', () => nobody.set(`intakeForms/${T}/gate`, { at: serverTimestamp(), from: serverTimestamp(), count: 1, last: id('a') }));
  await deny('公開の状況に返信を付けた送信', () => nobody.update({
    [`${B1}/intake/${id('a')}`]: { form: T, title: 'x', body: 'x', name: 'x', status: 'new', createdAt: serverTimestamp() },
    [`intakeStatus/test-rules-1/${id('a')}`]: { status: 'new', updatedAt: serverTimestamp(), reply: 'x' },
    [`intakeForms/${T}/gate`]: { at: serverTimestamp(), from: serverTimestamp(), count: 1, last: id('a') }
  }));
  await allow('ログインしていない人の送信', () => post(nobody, id('a'), { item: { dept: '合成の病棟', kind: '端末', due: '2027-01-15' } }));
  const from = (await nobody.get(`intakeForms/${T}/gate/from`)).val();
  await deny('間隔を空けない送信', () => post(nobody, id('b'), { gate: { from, count: 2 } }));
  await new Promise(resolve => setTimeout(resolve, 3200));
  await deny('件数を戻した送信', () => post(nobody, id('b')));
  await allow('間隔を空けた送信', () => post(nobody, id('b'), { gate: { from, count: 2 } }));
  await database(PROJECT, `intakeForms/${T}/gate`, 'PUT', { at: 1, from: Date.now() - 1000, count: 100, last: id('b') });
  const full = (await nobody.get(`intakeForms/${T}/gate/from`)).val();
  await deny('1日の上限を超える送信', () => post(nobody, id('c'), { gate: { from: full, count: 101 } }));
  for (const [label, user] of [['未ログイン', nobody], ['別ボードの人', other]]) {
    await deny(`${label} 受付の一覧`, () => user.get(`${B1}/intake`));
    await deny(`${label} 受付の内容`, () => user.get(`${B1}/intake/${id('a')}`));
    await deny(`${label} 受付の書き換え`, () => user.set(`${B1}/intake/${id('a')}/title`, 'x'));
    await deny(`${label} 状況の書き換え`, () => user.set(`intakeStatus/test-rules-1/${id('a')}`, { status: 'done', updatedAt: serverTimestamp() }));
    await allow(`${label} 控えによる状況の確認`, () => user.get(`intakeStatus/test-rules-1/${id('a')}`));
    await deny(`${label} 状況の一覧`, () => user.get('intakeStatus/test-rules-1'));
  }
  const handle = { [`${B1}/intake/${id('a')}/status`]: 'task', [`${B1}/intake/${id('a')}/taskId`]: 't1', [`${B1}/intake/${id('a')}/handledBy`]: '編集', [`${B1}/intake/${id('a')}/updatedAt`]: serverTimestamp(), [`intakeStatus/test-rules-1/${id('a')}`]: { status: 'task', updatedAt: serverTimestamp() } };
  await allow('閲覧者の受付の読取', () => viewer.get(`${B1}/intake`));
  await deny('閲覧者の対応', () => viewer.update(handle));
  await allow('編集者の対応', () => editor.update(handle));
  const reply = text => ({ [`${B1}/intake/${id('a')}/reply`]: text, [`intakeStatus/test-rules-1/${id('a')}`]: { status: 'task', updatedAt: serverTimestamp(), reply: text } });
  await deny('閲覧者の返信', () => viewer.update(reply('合成の返信')));
  await deny('未ログインの返信', () => nobody.update(reply('合成の返信')));
  await deny('長すぎる返信', () => editor.update(reply('あ'.repeat(501))));
  await allow('編集者の返信', () => editor.update(reply('合成の返信')));
  await deny('編集者による質問の変更', () => editor.set(`intakeForms/${T}/askDept`, true));
  await allow('管理者による質問の変更', () => admin.update({ [`intakeForms/${T}/askDept`]: true, [`intakeForms/${T}/askDue`]: false, [`intakeForms/${T}/kinds`]: '端末\nその他' }));
  await allow('管理者による追加の項目の設定', () => admin.update({ [`intakeForms/${T}/asks`]: '[{"id":"f1"}]', [`intakeForms/${T}/project`]: 'p1' }));
  await deny('長すぎる追加の項目', () => admin.set(`intakeForms/${T}/asks`, 'あ'.repeat(6001)));
  await deny('編集者による追加の項目の設定', () => editor.set(`intakeForms/${T}/project`, 'p2'));
  await allow('追加の項目をやめる', () => admin.update({ [`intakeForms/${T}/asks`]: null, [`intakeForms/${T}/project`]: null }));
  await deny('編集者によるフォームの停止', () => editor.set(`intakeForms/${T}/enabled`, false));
  await allow('管理者によるフォームの停止', () => admin.set(`intakeForms/${T}/enabled`, false));
  await database(PROJECT, `intakeForms/${T}/gate`, 'DELETE');
  await deny('停止中のフォームへの送信', () => post(nobody, id('d')));
  await allow('受付の削除', () => editor.set(`${B1}/intake/${id('b')}`, null));
  await allow('フォームの削除', () => admin.set(`intakeForms/${T}`, null));

  // みんなで使う検索条件
  const view = (by, extra = {}) => ({ name: '今週の点検', query: 'st=対応中&du=week', by, byName: '編集', updatedAt: serverTimestamp(), ...extra });
  const V = `${B1}/views/f-00000001`;
  for (const [label, user] of [['未ログイン', nobody], ['別ボードの人', other]]) {
    await deny(`${label} 条件の読取`, () => user.get(`${B1}/views`));
    await deny(`${label} 条件の作成`, () => user.set(V, view(user.uid)));
    await deny(`${label} 見守りの読取`, () => user.get(`${B1}/watchers`));
    await deny(`${label} 見守りの追加`, () => user.set(`${B1}/watchers/t1/${user.uid}`, '別部署'));
  }
  await deny('閲覧者の条件の作成', () => viewer.set(V, view(viewer.uid)));
  await deny('作った人を偽った作成', () => editor.set(V, view(admin.uid)));
  await deny('長すぎる名前', () => editor.set(V, view(editor.uid, { name: 'あ'.repeat(41) })));
  await deny('知らない項目', () => editor.set(V, view(editor.uid, { other: 1 })));
  await deny('時刻の偽り', () => editor.set(V, view(editor.uid, { updatedAt: 1 })));
  await allow('編集者の条件の作成', () => editor.set(V, view(editor.uid, { view: '{"taskLayout":"board"}' })));
  await allow('閲覧者の条件の読取', () => viewer.get(`${B1}/views`));
  await deny('閲覧者の条件の削除', () => viewer.set(V, null));
  await allow('作った人の変更', () => editor.set(V, view(editor.uid, { name: '点検' })));
  await deny('管理者が作った人を書き換える', () => admin.set(V, view(admin.uid)));
  await allow('管理者の変更', () => admin.set(V, view(editor.uid, { name: '管理者が直した名前' })));
  const byAdmin = `${B1}/views/f-00000002`;
  await allow('管理者の条件の作成', () => admin.set(byAdmin, view(admin.uid)));
  await deny('作っていない編集者の変更', () => editor.set(byAdmin, view(admin.uid, { name: 'x' })));
  await deny('作っていない編集者の削除', () => editor.set(byAdmin, null));
  await allow('作った人の削除', () => editor.set(V, null));

  // 見守り
  await allow('閲覧者が自分で見守る', () => viewer.set(`${B1}/watchers/t1/${viewer.uid}`, '閲覧'));
  await deny('他の人を見守りに加える', () => admin.set(`${B1}/watchers/t1/${editor.uid}`, '編集'));
  await deny('他の人の見守りを外す', () => admin.set(`${B1}/watchers/t1/${viewer.uid}`, null));
  await deny('他の人の名前での見守り', () => editor.set(`${B1}/watchers/t1/${editor.uid}`, '管理'));
  await deny('見守りをまとめて書き換える', () => admin.set(`${B1}/watchers/t1`, null));
  await allow('見守る人の読取', () => editor.get(`${B1}/watchers`));
  await allow('自分で見守りをやめる', () => viewer.set(`${B1}/watchers/t1/${viewer.uid}`, null));

  // 作業時間の記録と合計
  const L = id => `${B1}/worklogs/log-0000000${id}`, total = `${B1}/workTotals/t1`;
  const log = (user, by, minutes, extra = {}) => ({ task: 't1', uid: user.uid, by, date: '2027-01-15', minutes, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), ...extra });
  const put = (id, value, delta, extra = {}) => ({ [L(id)]: value, [total]: increment(delta), ...extra });
  await deny('未ログインの記録', () => nobody.update(put(1, { ...log(editor, '編集', 30) }, 30)));
  await deny('別ボードの人の記録', () => other.update(put(1, log(other, '別部署', 30), 30)));
  await deny('別ボードの人の合計の読取', () => other.get(`${B1}/workTotals`));
  await deny('閲覧者の記録', () => viewer.update(put(1, log(viewer, '閲覧', 30), 30)));
  await deny('他の人としての記録', () => editor.update(put(1, log(admin, '管理', 30), 30)));
  await deny('名前を偽った記録', () => editor.update(put(1, log(editor, '管理', 30), 30)));
  await deny('合計と合わない記録', () => editor.update(put(1, log(editor, '編集', 30), 60)));
  await deny('合計を書かない記録', () => editor.set(L(1), log(editor, '編集', 30)));
  await deny('1日を超える記録', () => editor.update(put(1, log(editor, '編集', 1441), 1441)));
  await deny('端数の分', () => editor.update(put(1, log(editor, '編集', 1.5), 1.5)));
  await deny('知らない項目の記録', () => editor.update(put(1, log(editor, '編集', 30, { other: 1 }), 30)));
  await allow('編集者の記録', () => editor.update(put(1, log(editor, '編集', 30), 30)));
  await allow('管理者の記録', () => admin.update(put(2, log(admin, '管理', 60, { note: '現地調査' }), 60)));
  await allow('閲覧者の記録の読取', () => viewer.get(`${B1}/worklogs`));
  const created = (await editor.get(`${L(1)}/createdAt`)).val(), byOther = (await editor.get(`${L(2)}/createdAt`)).val();
  await deny('古い内容からの変更', () => editor.update(put(1, log(editor, '編集', 45, { createdAt: created }), 5)));
  await allow('本人の変更', () => editor.update(put(1, log(editor, '編集', 45, { createdAt: created }), 15)));
  await deny('他の人の記録の変更', () => editor.update(put(2, log(admin, '管理', 10, { createdAt: byOther }), -50)));
  await deny('他の人の記録の削除', () => editor.update(put(2, null, -60)));
  await deny('別のタスクへの付け替え', () => editor.update(put(1, log(editor, '編集', 45, { createdAt: created, task: 't2' }), 0)));
  await deny('合計を減らさない削除', () => editor.set(L(1), null));
  await allow('管理者による削除', () => admin.update(put(1, null, -45)));
  await allow('合計の読取', async () => { if ((await viewer.get(total)).val() !== 60) throw new Error('合計が違います'); });

  // プロジェクトのひな形
  const P = `${B1}/projectTemplates`, template = (body, extra = {}) => ({ [`${P}/index/x1`]: { name: '型', count: 3, color: 'teal', by: '編集', savedAt: serverTimestamp(), ...extra }, [`${P}/body/x1`]: body });
  for (const [label, user] of [['未ログイン', nobody], ['別ボードの人', other]]) await deny(`${label}のひな形の読取`, () => user.get(`${P}/index`));
  await deny('閲覧者のひな形の保存', () => viewer.update(template('{}')));
  await deny('中身の無いひな形', () => editor.update(template(null)));
  await deny('大きすぎるひな形', () => editor.update(template('あ'.repeat(400001))));
  await deny('知らない項目のひな形', () => editor.update(template('{}', { other: 1 })));
  await allow('編集者のひな形の保存', () => editor.update(template('{}')));
  await allow('閲覧者のひな形の読取', () => viewer.get(`${P}/body/x1`));
  await allow('ひな形の削除', () => admin.update({ [`${P}/index/x1`]: null, [`${P}/body/x1`]: null }));

  // 添付の一覧は、ボードの人が読めるだけ。書くのはサーバー（Rulesを通らない管理者の接続）に限る。
  const F = `${B1}/files/t_t1/00000000-0000-4000-8000-000000000001`, file = { name: '合成.pdf', mime: 'application/pdf', bytes: 10, at: 1, uid: 'x', by: '管理' };
  for (const [label, user] of [['管理者', admin], ['編集者', editor], ['閲覧者', viewer]]) {
    await allow(`${label}の添付の一覧の読取`, () => user.get(`${B1}/files`));
    await deny(`${label}の添付の一覧の書込`, () => user.set(F, file));
    await deny(`${label}の別ボードの添付の読取`, () => user.get(`${B2}/files`));
  }
  await deny('未ログインの添付の一覧の読取', () => nobody.get(`${B1}/files`));

  // プロジェクトの文書
  const D = `${B1}/documents`, stamp = serverTimestamp();
  const row = (by, revision, extra = {}) => ({ project: 'p1', title: '手順書', order: 1, revision, size: 2, by, createdAt: stamp, updatedAt: stamp, ...extra });
  const doc = (user, by, revision, text, extra = {}) => ({ [`${D}/body/doc-0001`]: { text, revision, by, uid: user.uid, at: stamp, since: stamp }, [`${D}/history/doc-0001/${revision}`]: { by, uid: user.uid, at: stamp, size: text.length }, [`${D}/text/doc-0001/${revision}`]: text, ...extra });
  const born = (user, by) => doc(user, by, 1, '本文', { [`${D}/index/doc-0001`]: row(by, 1) });
  const next = (user, by, revision, text, extra = {}) => doc(user, by, revision, text, { [`${D}/index/doc-0001/revision`]: revision, [`${D}/index/doc-0001/by`]: by, [`${D}/index/doc-0001/updatedAt`]: stamp, ...extra });
  await deny('未ログインの文書の作成', () => nobody.update(born(editor, '編集')));
  await deny('閲覧者の文書の作成', () => viewer.update(born(viewer, '閲覧')));
  await deny('名前を偽った文書', () => editor.update(born(editor, '管理')));
  await deny('一覧の無い文書', () => editor.update(doc(editor, '編集', 1, '本文')));
  await deny('本文の無い文書', () => editor.set(`${D}/index/doc-0001`, row('編集', 1)));
  await allow('編集者の文書の作成', () => editor.update(born(editor, '編集')));
  await deny('別ボードの人の文書の読取', () => other.get(`${D}/body/doc-0001`));
  await allow('閲覧者の文書の読取', () => viewer.get(`${D}/body/doc-0001`));
  await deny('閲覧者の文書の変更', () => viewer.update(next(viewer, '閲覧', 2, 'x')));
  await deny('古い版からの上書き', () => admin.update(next(admin, '管理', 1, 'x')));
  await deny('版を飛ばした上書き', () => admin.update(next(admin, '管理', 3, 'x')));
  await deny('一覧を直さない本文の変更', () => admin.update(doc(admin, '管理', 2, 'x')));
  await deny('本文と違う版の記録', () => admin.update(next(admin, '管理', 2, 'x', { [`${D}/text/doc-0001/2`]: 'y' })));
  await deny('長すぎる文書', () => admin.update(next(admin, '管理', 2, 'あ'.repeat(100001))));
  await allow('ほかの編集者の変更', () => admin.update(next(admin, '管理', 2, '本文2')));
  await deny('残した版の書き換え', () => editor.set(`${D}/text/doc-0001/1`, '改ざん'));
  await deny('残した版の人の書き換え', () => editor.set(`${D}/history/doc-0001/1`, { by: '編集', uid: editor.uid, at: stamp, size: 2 }));
  await allow('題名と置き場所の変更', () => editor.update({ [`${D}/index/doc-0001/title`]: '手順', [`${D}/index/doc-0001/order`]: 2 }));
  await deny('無い文書の題名の変更', () => editor.update({ [`${D}/index/doc-0009/title`]: '手順' }));
  await deny('知らない項目の文書', () => editor.set(`${D}/index/doc-0001/other`, 1));
  await allow('編集中の印', () => editor.set(`${D}/editing/doc-0001/${editor.uid}`, { name: '編集', at: stamp }));
  await deny('他の人の編集中の印', () => editor.set(`${D}/editing/doc-0001/${admin.uid}`, { name: '管理', at: stamp }));
  await deny('閲覧者の編集中の印', () => viewer.set(`${D}/editing/doc-0001/${viewer.uid}`, { name: '閲覧', at: stamp }));
  await allow('古い版の整理', () => editor.update({ [`${D}/history/doc-0001/1`]: null, [`${D}/text/doc-0001/1`]: null }));
  await deny('閲覧者の文書の削除', () => viewer.update(Object.fromEntries(['index', 'body', 'history', 'text', 'editing'].map(kind => [`${D}/${kind}/doc-0001`, null]))));
  await allow('文書の削除', () => admin.update(Object.fromEntries(['index', 'body', 'history', 'text', 'editing'].map(kind => [`${D}/${kind}/doc-0001`, null]))));

  // 招待リンク：1つで1人だけ。名前・権限・期限・ボードは、参加する人が変えられない。
  const I = `${B1}/access/invites`, code = letter => letter.repeat(32), HOURS = 3600000;
  const invitation = (change = {}) => ({ board: '合成', role: 'editor', name: '新人', by: '管理', createdAt: stamp, expiresAt: Date.now() + 24 * HOURS, ...change });
  const joining = (user, token, change = {}, room = B1) => ({ [`${room}/access/members/${user.uid}`]: { role: 'editor', name: '新人', invite: token, ...change },
    [`${room}/access/invites/${token}/usedBy`]: user.uid, [`${room}/access/invites/${token}/usedAt`]: stamp, [`userBoards/${user.uid}/${room.split('/')[1]}`]: true });
  await database(PROJECT, I, 'DELETE');
  await database(PROJECT, `${B1}/access/members/${fresh.uid}`, 'DELETE'); await database(PROJECT, `userBoards/${fresh.uid}`, 'DELETE');
  await deny('編集者の招待', () => editor.set(`${I}/${code('a')}`, invitation({ by: '編集' })));
  for (const [label, change] of [['管理者の権限の招待', { role: 'admin' }], ['7日を超える招待', { expiresAt: Date.now() + 8 * 24 * HOURS }], ['過ぎた期限の招待', { expiresAt: Date.now() - 1000 }], ['使用済みの印を付けた招待', { usedBy: fresh.uid }], ['別の人の名前での招待', { by: '編集' }], ['知らない項目の招待', { other: 1 }]])
    await deny(label, () => admin.set(`${I}/${code('a')}`, invitation(change)));
  await deny('短い番号の招待', () => admin.set(`${I}/abc`, invitation()));
  for (const letter of ['a', 'b']) await allow('管理者の招待', () => admin.set(`${I}/${code(letter)}`, invitation(letter === 'b' ? { name: '別の人', role: 'viewer' } : {})));
  await deny('招待の後からの変更', () => admin.set(`${I}/${code('a')}/role`, 'viewer'));
  await allow('リンクを知っている人の確認', () => nobody.get(`${I}/${code('a')}`));
  for (const user of [editor, fresh, nobody]) await deny('管理者以外の招待の一覧', () => user.get(I));
  for (const [label, change] of [['権限を変えた参加', { role: 'admin' }], ['名前を変えた参加', { name: '編集' }], ['無い番号での参加', { invite: code('z') }], ['番号の無い参加', { invite: null }]])
    await deny(label, () => fresh.update(joining(fresh, code('a'), change)));
  await deny('招待を使用済みにしない参加', () => fresh.set(`${B1}/access/members/${fresh.uid}`, { role: 'editor', name: '新人', invite: code('a') }));
  await deny('参加せずに使用済みにする', () => fresh.update({ [`${I}/${code('a')}/usedBy`]: fresh.uid, [`${I}/${code('a')}/usedAt`]: stamp }));
  await deny('別のボードの番号での参加', () => fresh.update(joining(fresh, code('a'), {}, B2)));
  await deny('ログインしていない人の参加', () => nobody.update(joining(nobody, code('a'))));
  await deny('匿名の参加', () => anonymous.update(joining(anonymous, code('a'))));
  await deny('別の人を参加させる', () => fresh.update({ ...joining(fresh, code('a')), [`${B1}/access/members/${other.uid}`]: { role: 'editor', name: '新人', invite: code('a') } }));
  await allow('招待からの参加', () => fresh.update(joining(fresh, code('a'))));
  await allow('参加した人の共有の読み書き', () => fresh.set(`${B1}/shared/meta/roomName`, '参加'));
  await deny('使用済みの番号での参加', () => other.update(joining(other, code('a'))));
  await deny('招待での自分の権限変更', () => fresh.update(joining(fresh, code('b'), { role: 'viewer', name: '別の人' })));
  await allow('参加した人の権限の変更', () => admin.set(`${B1}/access/members/${fresh.uid}/role`, 'viewer'));
  await allow('参加した人の利用の停止', () => admin.update({ [`${B1}/access/members/${fresh.uid}`]: null, [`userBoards/${fresh.uid}/test-rules-1`]: null }));
  await deny('停止された人が、使った番号で戻る', () => fresh.update(joining(fresh, code('a'))));
  await allow('招待の取り消し', () => admin.set(`${I}/${code('b')}`, null));
  await deny('取り消した番号での参加', () => fresh.update(joining(fresh, code('b'), { role: 'viewer', name: '別の人' })));
  await database(PROJECT, `${I}/${code('c')}`, 'PUT', { ...invitation(), createdAt: 1, expiresAt: Date.now() - 1000 });
  await deny('期限の過ぎた番号での参加', () => fresh.update(joining(fresh, code('c'))));
  await deny('無いボードへの申請', () => fresh.set(`roomsV2/test-none/access/requests/${fresh.uid}`, { email: emailOf('新人'), name: '新人', requestedAt: stamp }));
  // 登録だけできる人。画面を通さない書き込みでも、作成とコメントのほかは断る。
  await createAccount(PROJECT, '他部署');
  const helper = await connect('他部署'), JOBS = `${B1}/shared/tasks`;
  await allow('登録のみの追加', () => admin.update({ [`${B1}/access/members/${helper.uid}`]: { role: 'contributor', name: '他部署' }, [`userBoards/${helper.uid}/test-rules-1`]: true }));
  await database(PROJECT, `${JOBS}/base`, 'PUT', { title: '元', status: '確認中', revision: 4, createdBy: '編集', comments: [{ id: 'c0', author: '編集', text: '前から' }] });
  await database(PROJECT, `${JOBS}/plain`, 'PUT', { title: '元', status: '確認中', createdBy: '編集' });
  const made = { title: '依頼', status: '未着手', createdBy: '他部署', revision: 1 }, note = { id: 'c1', author: '他部署', type: '作業メモ', text: '確認しました', createdAt: Date.now() };
  const say = (id, n, revision, change = {}) => ({ [`${JOBS}/${id}/comments/${n}`]: { ...note, ...change }, [`${JOBS}/${id}/lastComment`]: String(n), [`${JOBS}/${id}/revision`]: revision });
  await allow('登録のみの読取', () => helper.get(`${B1}/shared`));
  await allow('登録のみのタスクの登録', () => helper.set(`${JOBS}/helper1`, made));
  await deny('ほかの人の名前での登録', () => helper.set(`${JOBS}/helper2`, { ...made, createdBy: '編集' }));
  await allow('登録した自分のタスクの開始日', () => helper.set(`${B1}/shared/taskStarts/helper1`, { date: '2027-01-05', revision: 1 }));
  await deny('ほかの人のタスクの開始日', () => helper.set(`${B1}/shared/taskStarts/base`, { date: '2027-01-05', revision: 1 }));
  for (const [label, child, value] of [['件名', 'title', 'x'], ['状態', 'status', '完了'], ['担当', 'assignee', '他部署'], ['版', 'revision', 5], ['既存のコメント', 'comments/0', { ...note }], ['既存のコメントの本文', 'comments/0/text', 'x'], ['コメントの印', 'lastComment', '0'], ['履歴', 'history/0', { text: 'x' }]])
    await deny(`登録のみの変更: ${label}`, () => helper.set(`${JOBS}/base/${child}`, value));
  for (const id of ['base', 'helper1']) { await deny('登録のみの削除', () => helper.set(`${JOBS}/${id}`, null)); await deny('登録のみの上書き', () => helper.set(`${JOBS}/${id}`, { ...made, title: 'y' })); }
  await deny('版を進めないコメント', () => helper.set(`${JOBS}/base/comments/1`, note));
  await deny('ほかの人の名前のコメント', () => helper.update(say('base', 1, 5, { author: '編集' })));
  await deny('内容の変更を伴うコメント', () => helper.update(say('base', 1, 5, { changes: [{ label: '状態' }] })));
  await deny('版を2つ進めるコメント', () => helper.update(say('base', 1, 6)));
  await deny('既存のコメントを置き換えるコメント', () => helper.update(say('base', 0, 5)));
  await deny('コメントと一緒の件名の変更', () => helper.update({ ...say('base', 1, 5), [`${JOBS}/base/title`]: 'x' }));
  await deny('無いタスクへのコメント', () => helper.update(say('none', 0, 1)));
  await allow('コメントの追加', () => helper.update(say('base', 1, 5)));
  await allow('続けてのコメント', () => helper.update(say('base', 2, 6)));
  await allow('版の無い古いタスクへのコメント', () => helper.update(say('plain', 0, 1)));
  await deny('コメントの後の、版だけの変更', () => helper.set(`${JOBS}/base/revision`, 7));
  for (const child of ['shared/meta/roomName', 'shared/schedules/x', 'shared/projects/x', 'shared/knowledge/x', 'shared/businessMemos/x', 'shared/workflowV148/dependencies/base', 'shared/numbering/next', 'workTotals/base', 'views/shared-view-1'])
    await deny(`登録のみの書込 ${child}`, () => helper.set(`${B1}/${child}`, { title: 'x' }));
  await allow('登録のみからのお知らせ', () => helper.set(`${B1}/personal/${editor.uid}/inbox/from-helper`, { from: helper.uid, title: 'x' }));
  await allow('登録のみの付箋', () => helper.set(`${B1}/personal/${helper.uid}/stickyNotes/x`, { text: 'x' }));
  await deny('登録のみの権限の変更', () => helper.set(`${B1}/access/members/${helper.uid}/role`, 'editor'));
  await allow('閲覧者は、今までどおり何も書けない', () => assert.rejects(() => viewer.set(`${JOBS}/viewer1`, { ...made, createdBy: '閲覧' }), /permission/i));
  await admin.update({ [`${B1}/access/members/${helper.uid}`]: null, [`userBoards/${helper.uid}/test-rules-1`]: null });

  // 操作の記録。追加だけができ、管理者だけが読める。
  const LOG = `${B1}/audit`, noted = (user, name, change = {}) => ({ at: serverTimestamp(), uid: user.uid, name, action: 'delete.task', target: '#12', ...change });
  await allow('編集者の記録', () => editor.set(`${LOG}/a1`, noted(editor, '編集')));
  await allow('閲覧者の書き出しの記録', () => viewer.set(`${LOG}/a2`, noted(viewer, '閲覧', { action: 'export.file', detail: 'CSV' })));
  for (const [label, user] of [['別ボードの人', other], ['未承認の人', fresh], ['匿名', anonymous], ['未ログイン', nobody]]) await deny(`${label}の記録`, () => user.set(`${LOG}/x`, noted(user, '編集')));
  for (const [label, change] of [['ほかの人の番号', { uid: admin.uid }], ['ほかの人の名前', { name: '管理' }], ['過去の時刻', { at: Date.now() - 86400000 }], ['決まりにない操作', { action: '消した' }], ['長すぎる対象', { target: 'x'.repeat(121) }], ['知らない項目', { title: '件名' }]])
    await deny(`記録: ${label}`, () => editor.set(`${LOG}/x`, noted(editor, '編集', change)));
  for (const user of [editor, admin]) { await deny('記録の書き換え', () => user.set(`${LOG}/a1/target`, '#13')); await deny('記録の上書き', () => user.set(`${LOG}/a1`, noted(user, user === admin ? '管理' : '編集'))); await deny('新しい記録の削除', () => user.set(`${LOG}/a1`, null)); await deny('記録をまとめて削除', () => user.set(LOG, null)); }
  await allow('管理者の記録の読取', () => admin.get(LOG));
  for (const user of [editor, viewer, other]) await deny('管理者以外の記録の読取', () => user.get(LOG));
  await database(PROJECT, `${LOG}/old1`, 'PUT', { at: Date.now() - 366 * 86400000, uid: editor.uid, name: '編集', action: 'delete.task', target: '#1' });
  await deny('編集者による古い記録の削除', () => editor.set(`${LOG}/old1`, null));
  await deny('古い記録の書き換え', () => admin.set(`${LOG}/old1/target`, '#2'));
  await allow('管理者による1年より古い記録の整理', () => admin.set(`${LOG}/old1`, null));
  await deny('消した印を付けた、権限の変更と合わない記録', () => admin.update({ [`${B1}/access/members/${viewer.uid}/role`]: 'editor', [`${LOG}/x`]: noted(admin, '編集') }));
  assert.equal(await database(PROJECT, `${B1}/access/members/${viewer.uid}/role`), 'viewer');

  // ごみ箱。元がある間だけ写しを置け、戻すか、管理者が完全に消すときだけ外せる。
  const BIN = `${B1}/trash`, copyOf = (user, name, kind, id, place, change = {}) => ({ [`${BIN}/index/${kind}-${id}`]: { at: serverTimestamp(), by: name, uid: user.uid, kind, ref: id, place, title: '合成', group: 'g', ...change }, [`${BIN}/body/${kind}-${id}`]: '{"record":{}}' });
  const without = key => ({ [`${BIN}/index/${key}`]: null, [`${BIN}/body/${key}`]: null });
  await database(PROJECT, `${B1}/shared/tasks/bin1`, 'PUT', task(1)); await database(PROJECT, `${B1}/shared/tasks/bin2`, 'PUT', task(1));
  for (const [label, user, name] of [['閲覧者', viewer, '閲覧'], ['別ボードの人', other, '別部署'], ['未承認の人', fresh, '新人']]) await deny(`${label}の写し`, () => user.update(copyOf(user, name, 'task', 'bin1', 'shared/tasks/bin1')));
  for (const [label, id, place, change] of [['無いタスクの写し', 'none', 'shared/tasks/none', {}], ['場所と番号が違う写し', 'bin1', 'shared/tasks/bin2', {}], ['ほかの場所', 'bin1', 'access/members', {}], ['ほかの人の名前', 'bin1', 'shared/tasks/bin1', { by: '管理' }], ['過去の日時', 'bin1', 'shared/tasks/bin1', { at: 1 }]])
    await deny(label, () => editor.update(copyOf(editor, '編集', 'task', id, place, change)));
  await deny('中身の無い写し', () => editor.update({ [`${BIN}/index/task-bin1`]: copyOf(editor, '編集', 'task', 'bin1', 'shared/tasks/bin1')[`${BIN}/index/task-bin1`] }));
  await allow('消す前の写し', () => editor.update(copyOf(editor, '編集', 'task', 'bin1', 'shared/tasks/bin1')));
  await allow('写しの取り直し（元がまだある）', () => editor.update(copyOf(editor, '編集', 'task', 'bin1', 'shared/tasks/bin1')));
  await allow('消せなかったときの片付け', () => editor.update(without('task-bin1')));
  await allow('もう一度の写し', () => editor.update(copyOf(editor, '編集', 'task', 'bin1', 'shared/tasks/bin1')));
  await editor.set(`${B1}/shared/tasks/bin1`, null);
  await allow('ごみ箱の読取', () => viewer.get(BIN)); await deny('ほかのボードの人の読取', () => other.get(BIN));
  await deny('編集者が完全に消す', () => editor.update(without('task-bin1')));
  await deny('中身だけの書き換え', () => editor.set(`${BIN}/body/task-bin1`, '{"record":{"title":"x"}}')); await deny('中身だけの削除', () => editor.set(`${BIN}/body/task-bin1`, null));
  await deny('元の無い写しの上書き', () => editor.update(copyOf(editor, '編集', 'task', 'bin1', 'shared/tasks/bin1')));
  await deny('見出しの書き換え', () => admin.set(`${BIN}/index/task-bin1/title`, 'x'));
  await allow('元へ戻す', () => editor.update({ [`${B1}/shared/tasks/bin1`]: task(2), ...without('task-bin1') }));
  await allow('管理者が完全に消す写し', () => editor.update(copyOf(editor, '編集', 'task', 'bin2', 'shared/tasks/bin2')));
  await editor.set(`${B1}/shared/tasks/bin2`, null);
  await allow('管理者が完全に消す', () => admin.update(without('task-bin2')));
  // 文書は、ごみ箱に写しがあるときだけ、元の人・日時・版のまま戻せる。
  const paperId = 'binned-doc-1', paper = { [`${B1}/documents/index/${paperId}`]: { project: 'p', title: '合成', order: 1, revision: 3, size: 1, by: '別の人', createdAt: 1000, updatedAt: 2000 }, [`${B1}/documents/body/${paperId}`]: { text: 'x', revision: 3, by: '別の人', uid: 'gone', at: 2000, since: 2000 },
    [`${B1}/documents/history/${paperId}/2`]: { by: '別の人', uid: 'gone', at: 1500, size: 1 }, [`${B1}/documents/text/${paperId}/2`]: 'w' };
  await deny('写しの無い文書を、ほかの人の名前で作る', () => editor.update(paper));
  await database(PROJECT, `${B1}/documents/index/${paperId}`, 'PUT', { title: '合成' });
  await allow('文書の写し', () => editor.update(copyOf(editor, '編集', 'document', paperId, `documents/index/${paperId}`)));
  await database(PROJECT, `${B1}/documents/index/${paperId}`, 'DELETE');
  await allow('文書を元の版ごと戻す', () => editor.update({ ...paper, ...without(`document-${paperId}`) }));
  await deny('戻した後に、古い版を足す', () => editor.update({ [`${B1}/documents/history/${paperId}/1`]: { by: '別の人', uid: 'gone', at: 1200, size: 1 }, [`${B1}/documents/text/${paperId}/1`]: 'v' }));
  await admin.update(Object.fromEntries([...['index', 'body', 'history', 'text'].map(part => [`${B1}/documents/${part}/${paperId}`, null]), [`${B1}/shared/tasks/bin1`, null]]));

  // 限定プロジェクト。移すときの印がある間だけ、管理者が、ほかの人の記録を日時ごと写せる。
  const PRIVATE = `p-${'a'.repeat(12)}${Date.now().toString(36)}`.padEnd(26, 'b'), PB = `roomsV2/${PRIVATE}`;
  const making = user => ({ [`${PB}/access/origin`]: { from: 'test-rules-1', by: user.uid }, [`${PB}/access/members/${user.uid}`]: { role: 'admin', name: '管理' }, [`userBoards/${user.uid}/${PRIVATE}`]: true });
  await deny('編集者の限定プロジェクトの作成', () => editor.update(making(editor)));
  await allow('管理者の限定プロジェクトの作成', () => admin.update(making(admin)));
  await allow('中の人の、元のボードの確認', () => admin.get(`${PB}/access/origin/from`));
  for (const user of [editor, viewer, other, nobody]) for (const child of ['access/origin', 'shared/projects', 'access/members']) await deny(`選ばれていない人の ${child}`, () => user.get(`${PB}/${child}`));
  await allow('選んだ人の追加', () => admin.update({ [`${PB}/access/members/${editor.uid}`]: { role: 'editor', name: '編集' }, [`userBoards/${editor.uid}/${PRIVATE}`]: true }));
  await allow('選ばれた人の読取', () => editor.get(`${PB}/shared`));
  const oldLog = { task: 't1', uid: editor.uid, by: '編集', date: '2027-01-05', minutes: 30, createdAt: 1000, updatedAt: 2000 };
  const carry = { [`${PB}/worklogs/log-carried1`]: oldLog, [`${PB}/worklogs/log-carried2`]: { ...oldLog, minutes: 15 }, [`${PB}/workTotals/t1`]: 45 };
  await deny('印の無い、ほかの人の記録の写し', () => admin.update(carry));
  await deny('編集者の印', () => editor.set(`${PB}/access/moving/${editor.uid}`, stamp));
  await deny('ほかの人の印', () => admin.set(`${PB}/access/moving/${editor.uid}`, stamp));
  await deny('先の時刻の印', () => admin.set(`${PB}/access/moving/${admin.uid}`, Date.now() + HOURS));
  await allow('管理者の印', () => admin.set(`${PB}/access/moving/${admin.uid}`, stamp));
  await deny('印があっても、編集者の写し', () => editor.update({ [`${PB}/worklogs/log-carried3`]: { ...oldLog, uid: admin.uid, by: '管理' } }));
  await allow('印のある間の写し', () => admin.update(carry));
  await deny('写した記録の、日時の書き換え', () => admin.update({ [`${PB}/worklogs/log-carried1/createdAt`]: 5 }));
  await allow('印を消す', () => admin.set(`${PB}/access/moving/${admin.uid}`, null));
  await deny('印を消した後の写し', () => admin.update({ [`${PB}/worklogs/log-carried4`]: oldLog, [`${PB}/workTotals/t1`]: 75 }));
  await database(PROJECT, `${PB}/access/moving/${admin.uid}`, 'PUT', Date.now() - 180000);
  await deny('古い印での写し', () => admin.update({ [`${PB}/worklogs/log-carried4`]: oldLog, [`${PB}/workTotals/t1`]: 75 }));
  await database(PROJECT, `userBoards/${admin.uid}/${PRIVATE}`, 'DELETE'); await database(PROJECT, `userBoards/${editor.uid}/${PRIVATE}`, 'DELETE');
  console.log(`ログイン方式の許可と拒否: ${checks}項目すべて想定どおり`);
  // 購読中の接続が残り、自然には終了しない。
  process.exit(0);
} catch (error) {
  console.error(error);
  process.exit(1);
}
