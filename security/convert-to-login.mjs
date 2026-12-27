// 旧保存場所（rooms）の書き出しを、ログイン方式の保存場所（roomsV2 / userBoards）へ変換する。
//   node security/convert-to-login.mjs <roomsの書き出し.json> <対応表.json> <出力フォルダー>
// 対応表: { "ボードID": { "members": { "利用者UID": { "name": "担当者名", "role": "admin" } }, "ignoreOwners": [] } }
// 手元のファイルだけを読み書きし、Firebase へは接続しない。書き出しと出力は業務データなので、
// 公開リポジトリやチャットへ置かない。画面には件数だけを出し、対応が決まらない場合のみ名前を示す。
import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { pathToFileURL } from 'node:url';
import { isStickyNote } from '../personal-sticky-core-v659.js';
import { userKeyFromDisplayName } from '../personal-sticky-store-v659.js';

const SHARED = ['tasks', 'schedules', 'knowledge', 'businessMemos', 'taskStarts'];
const PERSONAL = ['todos', 'personalStickyNotes'];
const WORKFLOW_V148 = ['dependencies', 'relations', 'savedViews', 'reminders'];
const WORKFLOW_V152 = ['archives', 'duplicates', 'inbox'];
const ROLES = ['admin', 'editor', 'viewer'];
const ORIGIN_VIEW = 'origin-';

// 画面側（board-session.js、workflow-core-v150.js）と同じ名前の揃え方。
const nameOf = value => String(value ?? '').normalize('NFKC').replace(/\s+/g, '').slice(0, 12);
const userKey = value => String(value || 'default').replace(/[.#$/[\]]/g, '-').slice(0, 60);
const rows = value => Object.entries(value ?? {});
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function onlyKnown(value, known, label) {
  if (value === undefined || value === null) return {};
  if (!isRecord(value)) throw new Error(`${label} の形式が想定と違います。`);
  const unknown = Object.keys(value).filter(key => !known.includes(key));
  if (unknown.length) throw new Error(`${label} に、移し先を決めていないデータがあります: ${unknown.join(', ')}`);
  return value;
}
function put(target, key, value, label) {
  if (Object.hasOwn(target, key) && !isDeepStrictEqual(target[key], value)) throw new Error(`${label} の番号が重なっています。`);
  target[key] = value;
}
function readMembers(boardId, plan) {
  const members = rows(plan?.members).map(([uid, member]) => ({ uid, name: nameOf(member?.name), role: member?.role }));
  if (members.some(({ uid, name, role }) => !/^[A-Za-z0-9_-]{1,128}$/.test(uid) || !name || !ROLES.includes(role))) {
    throw new Error(`${boardId} の対応表に、番号・名前・権限の不備があります。`);
  }
  if (new Set(members.map(member => member.name)).size !== members.length) throw new Error(`${boardId} の対応表に、同じ名前があります。`);
  if (!members.some(member => member.role === 'admin')) throw new Error(`${boardId} の対応表に、管理者がいません。`);
  return members;
}

export function convertBoard(boardId, room, plan) {
  const source = onlyKnown(room, [...SHARED, ...PERSONAL, 'meta', 'workflowV148', 'workflowV152'], boardId);
  const v148 = onlyKnown(source.workflowV148, WORKFLOW_V148, `${boardId}/workflowV148`);
  const v152 = onlyKnown(source.workflowV152, WORKFLOW_V152, `${boardId}/workflowV152`);
  const members = readMembers(boardId, plan);
  const ignored = new Set((plan.ignoreOwners ?? []).map(nameOf));
  const personal = Object.fromEntries(members.map(member => [member.uid, {}]));
  const unassigned = new Map();
  const counts = { shared: 0, personal: 0, ignored: 0 };

  // 持ち主の分からない個人データは、黙って捨てずに変換を止める。
  function give(owner, section, records) {
    const member = members.find(item => item.name === nameOf(owner) || userKey(item.name) === owner
      || userKeyFromDisplayName(item.name) === owner);
    if (!member) {
      const ignoredName = [...ignored].find(name => name === nameOf(owner) || userKeyFromDisplayName(name) === owner);
      if (ignoredName !== undefined) counts.ignored += records.length;
      else unassigned.set(String(owner), (unassigned.get(String(owner)) ?? 0) + records.length);
      return;
    }
    const target = (personal[member.uid][section] ??= {});
    for (const [id, value] of records) put(target, id, value, `${boardId} ${section}`);
    counts.personal += records.length;
    return member;
  }

  for (const [id, todo] of rows(source.todos)) give(todo?.owner, 'todos', [[id, todo]]);
  for (const [key, notes] of rows(source.personalStickyNotes)) {
    const owner = members.find(member => userKeyFromDisplayName(member.name) === key);
    give(key, 'stickyNotes', rows(notes).map(([id, note]) => {
      const next = owner ? { ...note, ownerUid: owner.uid } : note;
      if (owner && (!isStickyNote(next) || next.id !== id || next.roomId !== boardId || note.ownerUid !== key)) {
        throw new Error(`${boardId} に、読み取れない付箋があります。`);
      }
      return [id, next];
    }));
  }
  for (const [key, events] of rows(v152.inbox)) give(key, 'inbox', rows(events));
  for (const [key, reminders] of rows(v148.reminders)) give(key, 'reminders', rows(reminders));
  const sharedViews = {};
  for (const [id, view] of rows(v148.savedViews)) {
    if (!id.startsWith(ORIGIN_VIEW)) { sharedViews[id] = view; continue; }
    const owner = id.slice(ORIGIN_VIEW.length);
    const member = members.find(item => item.name === nameOf(owner) || userKey(item.name) === owner);
    give(owner, 'savedViews', [[member ? ORIGIN_VIEW + userKey(member.name) : id, view]]);
  }
  const { statusesByUser, ...meta } = source.meta ?? {};
  if (isRecord(meta._revisions)) { meta._revisions = { ...meta._revisions }; delete meta._revisions.statusesByUser; }
  for (const [owner, list] of rows(statusesByUser)) {
    if (!Array.isArray(list)) throw new Error(`${boardId} に、読み取れない状態の設定があります。`);
    const member = give(owner, 'statusSettings', [['list', list]]);
    if (member) personal[member.uid].statusSettings.revision = 1;
  }
  if (unassigned.size) {
    throw new Error(`${boardId} に、持ち主が対応表に無い個人データがあります。members に加えるか、移さない場合は ignoreOwners に加えてください: `
      + [...unassigned].map(([owner, count]) => `${owner}（${count}件）`).join('、'));
  }

  const shared = { meta };
  for (const section of SHARED) {
    if (source[section] === undefined) continue;
    shared[section] = source[section];
    counts.shared += rows(source[section]).length;
  }
  const workflow = (value, sections) => Object.fromEntries(sections.filter(name => value[name] !== undefined).map(name => [name, value[name]]));
  shared.workflowV148 = workflow(v148, ['dependencies', 'relations']);
  if (rows(sharedViews).length) shared.workflowV148.savedViews = sharedViews;
  shared.workflowV152 = workflow(v152, ['archives', 'duplicates']);
  const board = {
    access: { members: Object.fromEntries(members.map(({ uid, name, role }) => [uid, { name, role }])) }, shared, personal
  };
  // 担当者の一覧に無い名前は、担当タスクや通知と結び付かない。
  const missing = members.filter(member => !(Array.isArray(meta.users) ? meta.users : []).map(nameOf).includes(member.name));
  if (missing.length) throw new Error(`${boardId} の担当者に無い名前が対応表にあります: ${missing.map(member => member.name).join('、')}`);
  return { board, counts };
}

// 変換結果を元データと突き合わせる。変換処理の途中経過は使わず、元の1件ずつが移し先にあることを数え直す。
export function verifyBoard(room, board, counts) {
  const same = (label, before, after) => {
    if (!isDeepStrictEqual(before ?? {}, after ?? {})) throw new Error(`変換後の ${label} が元データと一致しません。`);
  };
  for (const section of SHARED) same(section, room[section], board.shared[section]);
  for (const section of ['dependencies', 'relations']) same(section, room.workflowV148?.[section], board.shared.workflowV148[section]);
  for (const section of ['archives', 'duplicates']) same(section, room.workflowV152?.[section], board.shared.workflowV152[section]);
  const owned = Object.values(board.personal);
  const moved = section => owned.flatMap(person => rows(person[section]));
  const total = value => rows(value).reduce((sum, [, records]) => sum + rows(records).length, 0);
  const views = Object.keys(room.workflowV148?.savedViews ?? {});
  const before = rows(room.todos).length + total(room.personalStickyNotes) + total(room.workflowV152?.inbox)
    + total(room.workflowV148?.reminders) + views.filter(id => id.startsWith(ORIGIN_VIEW)).length + rows(room.meta?.statusesByUser).length;
  const after = ['todos', 'stickyNotes', 'inbox', 'reminders', 'savedViews'].reduce((sum, section) => sum + moved(section).length, 0)
    + owned.filter(person => person.statusSettings).length;
  if (before !== after + counts.ignored) throw new Error(`個人データの件数が一致しません（元 ${before}件、変換後 ${after}件、対象外 ${counts.ignored}件）。`);
  for (const [id, todo] of moved('todos')) same('ToDo', room.todos[id], todo);
  const originals = Object.assign({}, ...Object.values(room.personalStickyNotes ?? {}));
  for (const [id, note] of moved('stickyNotes')) same('付箋', { ...originals[id], ownerUid: '' }, { ...note, ownerUid: '' });
  return { shared: counts.shared, personal: after, ignored: counts.ignored };
}

export function convertRooms(exported, plans) {
  const rooms = isRecord(exported?.rooms) ? exported.rooms : exported;
  if (!isRecord(rooms) || !isRecord(plans) || !rows(plans).length) throw new Error('書き出しまたは対応表を読み取れません。');
  const roomsV2 = {}, userBoards = {}, report = {};
  for (const [boardId, plan] of rows(plans)) {
    if (!isRecord(rooms[boardId])) throw new Error(`書き出しに ${boardId} がありません。`);
    const { board, counts } = convertBoard(boardId, rooms[boardId], plan);
    report[boardId] = verifyBoard(rooms[boardId], board, counts);
    roomsV2[boardId] = board;
    for (const uid of Object.keys(board.access.members)) (userBoards[uid] ??= {})[boardId] = true;
  }
  return { roomsV2, userBoards, report, skipped: Object.keys(rooms).filter(id => !Object.hasOwn(plans, id)) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const [source, plan, output, ...extra] = process.argv.slice(2);
  if (!output || extra.length) {
    console.error('使い方: node security/convert-to-login.mjs <roomsの書き出し.json> <対応表.json> <出力フォルダー>');
    process.exit(1);
  }
  // Windows のメモ帳などが付ける BOM は読み飛ばす。
  const read = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  try {
    const { roomsV2, userBoards, report, skipped } = convertRooms(read(source), read(plan));
    fs.mkdirSync(output, { recursive: true });
    for (const [name, value] of Object.entries({ roomsV2, userBoards })) {
      fs.writeFileSync(path.join(output, `${name}.json`), JSON.stringify(value), { flag: 'wx' });
    }
    for (const [id, count] of rows(report)) console.log(`${id}: 共有 ${count.shared}件、個人 ${count.personal}件、対象外 ${count.ignored}件`);
    if (skipped.length) console.log(`対応表に無いため変換しなかったボード: ${skipped.length}件`);
    console.log('元データとの突き合わせに成功しました。roomsV2.json と userBoards.json を作成しました。');
  } catch (error) {
    console.error(`変換を中止しました。${error.message}`);
    process.exitCode = 1;
  }
}
