// ログインと権限の確認は board-session.js が済ませる。ここでは確認済みの接続だけを使う。
import {
  captureDeleteBaseFromRoot as captureDeleteBaseFromProtocol,
  classifyDeleteConflict as classifyDeleteConflictProtocol,
  planDeleteMutation,
  reduceDeleteSync
} from './task-delete-v134.js';
import { selectVisibleTodos } from './workspace-core-v537.js';
import {
  captureRecurringDelete, recurringDeleteTargets, planRecurringDelete,
  isRecurringDeleteCandidate
} from './recurrence-series-v354.js';
import './import-links-core.js';
import './audit-log.js';
import './trash-core.js';
import './trash-store.js';
import { createWorkspaceWriteCoordinator } from "./workspace-write-v538.js";
import { createReminderCenter } from './reminder-center.js';
import { getJapaneseHolidayName } from './japanese-holidays.js';
import { createProjectStore } from './workspace-projects.js';
import { createIntakeStore } from './workspace-intake.js';
import { createBoardPersonalStickyStore } from './personal-sticky-store-v659.js';
import { TODO_MAX_LENGTH, TODO_MEMO_MAX_LENGTH, canonicalTodoRecord, isCanonicalTodoId, normalizeTodo, reduceTodoSync, sortTodos, todoSegment, todoDataSignature, withTodoDays } from './todo-sync-v136.js';

const session = await window.WorkBoardSession.ready;
const { ref, get, onValue, set, update, push, remove, serverTimestamp, runTransaction } = session.sdk?.database || {};

const $ = (id) => document.getElementById(id);

const DEFAULT_STATUSES = ["未着手", "対応中", "確認待ち", "保留", "完了"];
const COMPLETED_STATUS = "完了";
const PRIORITY_ORDER = { "緊急": 0, "高": 1, "中": 2, "低": 3 };
const DEFAULT_CATEGORIES = ["PC", "プリンタ", "ネットワーク", "Web/HP", "アカウント", "業者対応", "定期作業", "その他"];
// メンバーの一覧が届くまでの仮の値。ログインしているときは本人だけにし、知らない人の名前を出さない。
const DEFAULT_USERS = session.account ? [session.user] : ["福冨", "森井"];
const DEFAULT_TASK_TEMPLATES = [
  {
    id: "printer",
    name: "プリンタ不具合",
    title: "プリンタ不具合対応",
    category: "プリンタ",
    priority: "中",
    tags: "現地確認, 印刷",
    description: "現象：\n対象端末：\n対象プリンタ：\n確認したこと：",
    checklist: "現地確認\nプリンタ電源・紙詰まり確認\nIPアドレス確認\nping確認\n印刷キュー確認\nドライバ確認\nテスト印刷\n依頼元へ確認"
  },
  {
    id: "pc-setup",
    name: "PCキッティング",
    title: "PCキッティング",
    category: "PC",
    priority: "中",
    tags: "キッティング, 端末",
    description: "用途：\n設置場所：\n利用者：",
    checklist: "初期設定\nPC名設定\nドメイン参加\n必要ソフト導入\nプリンタ設定\n業務ソフト接続確認\n現地設置\n利用者確認"
  },
  {
    id: "account",
    name: "アカウント作成",
    title: "アカウント作成",
    category: "アカウント",
    priority: "中",
    tags: "アカウント",
    description: "対象者：\n所属：\n必要な権限：",
    checklist: "申請内容確認\nアカウント作成\n権限設定\n初期パスワード連絡\nログイン確認"
  },
  {
    id: "web",
    name: "Web/HP修正",
    title: "ホームページ修正",
    category: "Web/HP",
    priority: "中",
    tags: "Web, HP",
    description: "対象ページ：\n修正内容：\n確認者：",
    checklist: "修正内容確認\nテスト反映\n表示確認\nスマホ表示確認\n本番反映\n依頼元へ報告"
  },
  {
    id: "vendor",
    name: "業者問い合わせ",
    title: "業者問い合わせ",
    category: "業者対応",
    priority: "中",
    tags: "業者待ち",
    description: "業者名：\n問い合わせ内容：\n回答期限：",
    checklist: "問い合わせ内容整理\n業者へ連絡\n回答確認\n社内共有\n必要に応じて再依頼"
  }
];
const DEFAULT_COLORS = session.account ? {} : { "福冨": "#3c92df", "森井": "#4ebd69" };
const ROOM_ID = getRoomId();
// 全員で使うデータと、本人だけが読み書きできるデータの保存場所。
const SHARED_PATH = window.WorkBoardSession.sharedPath(ROOM_ID);
const PERSONAL_PATH = window.WorkBoardSession.personalPath(ROOM_ID, session.uid);
// 付箋とToDoは、部署を切り替えても同じものを使うため、企業のルームに置く。
const HOME_ID = session.homeId || ROOM_ID;
const HOME_PATH = window.WorkBoardSession.personalPath(HOME_ID, session.uid);

const state = {
  firebaseReady: false,
  connectionMode: "initializing", // local-only | remote-loading | remote-online | remote-degraded
  collectionState: { tasks: "loading", schedules: "loading", knowledge: "loading", todos: "loading", meta: "loading", statusSettings: "loading" },
  metaRevisions: {},
  inFlightOperations: new Map(),
  db: null,
  dbApi: null,
  sharedRef: null,
  tasksRef: null,
  schedulesRef: null,
  knowledgeRef: null,
  todosRef: null,
  metaRef: null,
  statusSettingsRef: null,
  tasks: [],
  schedules: [],
  knowledge: [],
  todos: [],
  todoRaw: {},
  todoBarriers: {},
  scheduleReminderTimer: null,
  favoriteTaskIds: [],
  users: loadUsers(),
  userColors: loadUserColors(),
  categories: loadCategories(),
  categoryStyles: loadCategoryStyles(),
  weekHours: loadWeekHours(),
  peopleGroups: loadPeopleGroups(),
  taskTemplates: loadTaskTemplates(),
  // 本人が決めた状態の一覧。未設定なら、ボード共通の初期値（sharedStatuses）を使う。
  statusSettings: { list: null, revision: 0 },
  sharedStatuses: null,
  statuses: loadStatuses(),
  currentUser: localStorage.getItem("systemTaskUser") || "",
  roomName: localStorage.getItem(roomNameKey()) || "",
  committedRevisions: new Map(),
  deleteTombstones: new Map(),
  // Deletion compares raw RTDB records. Display collections are normalized and
  // must not be used as the base for a raw transaction callback.
  deleteBaseRoot: { tasks: {}, schedules: {}, knowledge: {} },
  deleteBarrier: null,
  deleteControllers: new Map()
};

// 付箋はログイン中の本人の保存場所だけを、ボードと同じ接続で読み書きする。
const personalStickyStoreV659 = window.WorkBoardPersonalStickyStoreV659
  ? null : createBoardPersonalStickyStore({roomId:HOME_ID,storage:window.localStorage});
if(personalStickyStoreV659)window.WorkBoardPersonalStickyStoreV659=personalStickyStoreV659;
function syncPersonalStickyContextV659() {
  personalStickyStoreV659?.setContext({
    user:getCurrentUser(),uid:session.uid||'',mode:state.connectionMode,
    database:state.db,firebase:state.dbApi
  });
}
const toastElement = $("toast");

function init() {
  document.title = "Matoria";
  state.favoriteTaskIds = loadFavoriteTaskIds();
  syncCurrentUserStatuses();
  setupFirebase();
  startScheduleReminderWatcher();
  render();
  window.WORK_BOARD_CORE_READY = true;
  window.dispatchEvent(new Event("workboard:core-ready"));
}

function getRoomId() {
  const params = new URLSearchParams(location.search);
  const fromQuery = params.get("room");
  if (fromQuery) return sanitizeRoomId(fromQuery);
  const saved = localStorage.getItem("systemTaskRoomId");
  if (saved) return sanitizeRoomId(saved);
  const generated = `sys-${Math.random().toString(36).slice(2, 8)}-${Date.now().toString(36).slice(-4)}`;
  localStorage.setItem("systemTaskRoomId", generated);
  history.replaceState(null, "", `${location.pathname}?room=${encodeURIComponent(generated)}`);
  return generated;
}

function sanitizeRoomId(value) {
  return String(value || "default").replace(/[.#$/\[\]]/g, "-").slice(0, 60);
}

function roomNameKey() {
  return `system-task-room-name:${ROOM_ID}`;
}
function usersKey() {
  return `system-task-users:${ROOM_ID}`;
}
function colorsKey() {
  return `system-task-user-colors:${ROOM_ID}`;
}
function tasksKey() {
  return `system-task-tasks:${ROOM_ID}`;
}
function schedulesKey() {
  return `system-task-schedules:${ROOM_ID}`;
}
function knowledgeKey() {
  return `system-task-knowledge:${ROOM_ID}`;
}
function todosKey() {
  return `system-task-todos:${ROOM_ID}`;
}

// 端末に控えを持つのは、ログインの無い見本と検査だけ。ログインして使うときは持たない。
// 件数が増えると端末の上限（約5MB）に当たって保存できなくなり、使えなくなった人の端末にも中身が残るため。
const LOCAL_COPY = /^(system-task-(tasks|schedules|knowledge|todos|start-dates)|system-business-memos):/;
function saveLocalCopy(key, value) {
  if (!session.account) localStorage.setItem(key, JSON.stringify(value));
}
// 名前や分類など、次に開いたときの見た目のための控え。端末に書けなくても、画面と保存は止めない。
function remember(key, value) {
  try { localStorage.setItem(key, value); } catch (error) { console.warn('端末に控えを書けませんでした', error); }
}
// 以前の版がこの端末に残した控えを消す。元のデータは共有の保存先にある。
function removeLocalCopies() {
  try {
    Object.keys(localStorage).filter(key => LOCAL_COPY.test(key)).forEach(key => localStorage.removeItem(key));
  } catch (error) { console.warn('以前の控えを片付けられませんでした', error); }
}

function activityReadAtKey() {
  return `system-task-activity-read-at:${ROOM_ID}:${getCurrentUser()}`;
}

function scheduleReminderSeenKey() {
  return `system-task-schedule-reminders:${ROOM_ID}:${getCurrentUser()}`;
}

function favoriteTaskIdsKey(user = getCurrentUser()) {
  return `system-task-favorites:${ROOM_ID}:${sanitizeUser(user)}`;
}

function loadFavoriteTaskIds(user = getCurrentUser()) {
  try {
    const saved = JSON.parse(localStorage.getItem(favoriteTaskIdsKey(user)) || "[]");
    if (Array.isArray(saved)) {
      return [...new Set(saved.map(id => String(id || "")).filter(Boolean))];
    }
  } catch {}
  return [];
}

function saveFavoriteTaskIds() {
  state.favoriteTaskIds = [...new Set((state.favoriteTaskIds || []).map(id => String(id || "")).filter(Boolean))];
  remember(favoriteTaskIdsKey(), JSON.stringify(state.favoriteTaskIds));
}

function isTaskStarred(taskId) {
  return (state.favoriteTaskIds || []).includes(String(taskId || ""));
}

function toggleTaskFavorite(taskId) {
  const id = String(taskId || "");
  if (!id) return;
  const starred = isTaskStarred(id);
  state.favoriteTaskIds = starred
    ? state.favoriteTaskIds.filter(item => item !== id)
    : [...state.favoriteTaskIds, id];
  saveFavoriteTaskIds();
  render();
  toast(starred ? "スターを外しました" : "スターを付けました");
}

function setupFirebase() {
  if (!session.account) {
    setConnectionMode("local-only");
    loadLocalTasks();
    loadLocalSchedules();
    loadLocalKnowledge();
    loadLocalTodos();
    projectStore.start();
    return;
  }
  removeLocalCopies();
  state.db = session.db;
  state.dbApi = { ref, get, onValue, set, update, push, remove, serverTimestamp, runTransaction };
  state.sharedRef = ref(state.db, SHARED_PATH);
  state.tasksRef = ref(state.db, `${SHARED_PATH}/tasks`);
  state.schedulesRef = ref(state.db, `${SHARED_PATH}/schedules`);
  state.knowledgeRef = ref(state.db, `${SHARED_PATH}/knowledge`);
  state.metaRef = ref(state.db, `${SHARED_PATH}/meta`);
  state.todosRef = ref(state.db, `${HOME_PATH}/todos`);
  state.statusSettingsRef = ref(state.db, `${PERSONAL_PATH}/statusSettings`);
  setConnectionMode("remote-loading");

  // 一度つながった後に切れたことを、画面へ知らせる。開いた直後の「まだつながっていない」は知らせない。
  let connectedOnce = false;
  onValue(ref(state.db, '.info/connected'), snapshot => {
    const online = snapshot.val() === true;
    connectedOnce ||= online;
    state.offline = connectedOnce && !online;
    // 通信の失敗で止めた保存を、つながり直したら再開する。
    if (online && Object.values(state.collectionState).every(value => value === 'ready')) setConnectionMode('remote-online');
    if (connectedOnce) window.dispatchEvent(new CustomEvent('workboard:connection', { detail: { online } }));
  });

  onValue(state.metaRef, (snapshot) => {
    const meta = snapshot.val() || {};
    state.metaRevisions = (meta._revisions && typeof meta._revisions === 'object') ? meta._revisions : {};
    if (Array.isArray(meta.users)) setUsers(meta.users, { persist: false, silent: true });
    if (meta.userColors && typeof meta.userColors === "object") setUserColors(meta.userColors, { persist: false, silent: true });
    if (Array.isArray(meta.categories)) setCategories(meta.categories, { persist: false, silent: true });
    setCategoryStyles(meta.categoryStyles);
    setWeekHours(meta.weekHours);
    setPeopleGroups(meta.peopleGroups);
    if (Array.isArray(meta.taskTemplates)) setTaskTemplates(meta.taskTemplates, { persist: false, silent: true });
    state.sharedStatuses = Array.isArray(meta.statuses) ? uniqueStatuses(meta.statuses) : null;
    syncCurrentUserStatuses();
    if (typeof meta.roomName === "string") {
      state.roomName = meta.roomName;
      remember(roomNameKey(), state.roomName);
    }
    markCollectionReady("meta");
    // 利用者・分類・使える時間を他の人が変えたとき、開いている画面にも反映する。
    notifyPaletteNextSubscribers();
  }, error => markCollectionError("meta", error));

  onValue(state.tasksRef, (snapshot) => {
    const value = snapshot.val() || {};
    mergeSubscribedCollection('tasks', value);
    // The subscription reducer already refreshes related choices and queues
    // one canonical paint for the incoming task snapshot.
    markCollectionReady("tasks");
  }, (error) => {
    loadLocalTasks();
    markCollectionError("tasks", error);
  });

  onValue(state.schedulesRef, (snapshot) => {
    const value = snapshot.val() || {};
    mergeSubscribedCollection('schedules', value);
    syncScheduleReminderWatcher();
    markCollectionReady("schedules");
  }, (error) => {
    loadLocalSchedules();
    markCollectionError("schedules", error);
  });

  onValue(state.knowledgeRef, (snapshot) => {
    const value = snapshot.val() || {};
    mergeSubscribedCollection('knowledge', value);
    markCollectionReady("knowledge");
  }, (error) => {
    loadLocalKnowledge();
    markCollectionError("knowledge", error);
  });
  onValue(state.todosRef, (snapshot) => {
    applyTodoSync({ type: 'receive-authoritative-snapshot', roomId: ROOM_ID, value: snapshot.val() || {} });
    markCollectionReady('todos');
  }, (error) => {
    loadLocalTodos();
    markCollectionError('todos', error);
  });
  onValue(state.statusSettingsRef, (snapshot) => {
    state.statusSettings = normalizeStatusSettings(snapshot.val());
    syncCurrentUserStatuses();
    markCollectionReady('statusSettings');
    render();
  }, error => markCollectionError('statusSettings', error));
  projectStore.start();
  intakeStore.start();
}

function markCollectionReady(name) {
  state.collectionState[name] = "ready";
  if (Object.values(state.collectionState).every(value => value === "ready")) {
    state.firebaseReady = true;
    setConnectionMode("remote-online");
  } else if (state.connectionMode !== "remote-degraded") {
    setConnectionMode("remote-loading");
  }
}

function markCollectionError(name, error) {
  console.warn(`Firebase ${name} subscription failed`, error);
  state.collectionState[name] = "error";
  state.firebaseReady = false;
  setConnectionMode("remote-degraded");
}

function setConnectionMode(mode) {
  state.connectionMode = mode;
  syncPersonalStickyContextV659();
}

// 空は「対応済み」として扱う。以前に完了したタスクも、そのまま同じ意味になる。
const COMPLETION_REASONS = ["対応済み", "対応しない", "重複", "再現しない", "その他"];

function normalizeTask({ notice, descriptionFormat, fields, ...task }) {
  return {
    ...task,
    // 使っていないときは項目ごと持たない。
    ...(notice ? { notice } : {}),
    ...(descriptionFormat ? { descriptionFormat } : {}),
    ...(fields && Object.keys(fields).length ? { fields } : {}),
    ...window.WorkBoardProjectCore.planFields(task),
    id: task.id,
    title: task.title || "",
    description: task.description || "",
    status: normalizeStatus(task.status),
    priority: ["緊急", "高", "中", "低"].includes(task.priority) ? task.priority : "中",
    assignee: normalizeUser(task.assignee),
    category: normalizeCategory(task.category || "その他"),
    requester: task.requester || "",
    tags: Array.isArray(task.tags) ? task.tags : splitTags(task.tags || ""),
    checklist: normalizeChecklist(task.checklist),
    comments: normalizeComments(task.comments),
    history: Array.isArray(task.history) ? task.history : [],
    recurrence: normalizeRecurrence(task.recurrence),
    // Legacy recurring tasks used the deadline as the cycle anchor. Preserve
    // that former cadence on read; newly saved rules use their own start date.
    recurrenceRule: normalizeRecurrenceRule(
      normalizeRecurrence(task.recurrence),
      {
        ...(task.recurrenceRule || {}),
        occurrenceDate: task.recurrenceRule?.occurrenceDate ||
          (normalizeRecurrence(task.recurrence) !== "none" && !task.recurrenceRule?.anchorDate ? task.dueDate : ""),
        seriesId: task.recurrenceRule?.seriesId || task.id
      },
      task.recurrenceRule?.anchorDate ||
        (normalizeRecurrence(task.recurrence) !== "none" ? task.dueDate : "") ||
        (task.createdAt ? toISODate(new Date(task.createdAt)) : todayISO())
    ),
    nextRecurringTaskId: task.nextRecurringTaskId || "",
    recurringParentId: String(task.recurringParentId || ""),
    operationId: String(task.operationId || ""),
    dueDate: task.dueDate || "",
    dueTime: task.dueTime || "",
    pinned: Boolean(task.pinned),
    createdBy: normalizeUser(task.createdBy || task.assignee),
    revision: normalizeRevision(task.revision),
    createdAt: finiteTimestamp(task.createdAt, 0),
    updatedBy: normalizeUser(task.updatedBy || task.createdBy || task.assignee),
    updatedAt: finiteTimestamp(task.updatedAt, Date.now()),
    completedAt: task.completedAt ? finiteTimestamp(task.completedAt, 0) : 0,
    completedMemo: String(task.completedMemo || ""),
    completedReason: COMPLETION_REASONS.includes(task.completedReason) ? task.completedReason : "",
    // 完了にする直前の状態。完了を取り消したときに戻す先になる。
    completedFrom: isCompletedStatus(task.status) ? String(task.completedFrom || "") : "",
    knowledgeId: String(task.knowledgeId || ""),
    lastChange: normalizeActivityChange(task.lastChange)
  };
}

function completedFrom(task) {
  return isCompletedStatus(task?.status) ? task.completedFrom || '' : task?.status || '';
}

function normalizeRevision(value) {
  const revision = typeof value === "number"
    ? value
    : (typeof value === "string" && /^(?:0|[1-9]\d*)$/.test(value) ? Number(value) : NaN);
  return Number.isSafeInteger(revision) && revision >= 0 ? revision : 0;
}

const RECORD_NORMALIZERS = { tasks: normalizeTask, schedules: normalizeSchedule, knowledge: normalizeKnowledge };
const RECORD_CACHE_KEYS = { tasks: tasksKey, schedules: schedulesKey, knowledge: knowledgeKey };

function committedKey(collection, id) { return `${collection}:${id}`; }

function persistCollectionCache(collection) {
  const key = RECORD_CACHE_KEYS[collection];
  if (key) saveLocalCopy(key(), state[collection]);
}

function affectedCollections(affectedPaths = []) {
  return new Set(affectedPaths.map(path => String(path).split('/')).map(parts => parts.find(part => ['tasks', 'schedules', 'knowledge'].includes(part))).filter(Boolean));
}

function applyDeleteSyncAction(action, { refreshDetail = false } = {}) {
  const previous = {
    roomId: ROOM_ID,
    collections: state.deleteBaseRoot,
    deleteBaseRoot: state.deleteBaseRoot,
    barrier: state.deleteBarrier
  };
  const next = reduceDeleteSync(previous, action);
  if (next === previous) return new Set();
  state.deleteBaseRoot = next.deleteBaseRoot;
  state.deleteBarrier = next.barrier;
  const touched = action.type === 'receive-subscription'
    ? new Set([action.collection])
    : affectedCollections(action.affectedPaths);
  for (const collection of touched) {
    state[collection] = Object.entries(next.collections[collection] || {})
      .map(([id, record]) => RECORD_NORMALIZERS[collection]({ id, ...record }));
    persistCollectionCache(collection);
  }
  if (touched.has('tasks')) { projectStore.assignNumbers(); intakeStore.follow(); }
  if (touched.size) {
    // Coalesce background Firebase updates without delaying user actions.
    if (action.type === 'receive-subscription') scheduleSubscribedRender();
    else render();
  }
  return touched;
}

function applyCommittedResult({ snapshot, snapshotScope = 'root', affectedPaths = [], mutationKind = 'write' }) {
  if (mutationKind === 'task-delete') {
    return applyDeleteSyncAction({ type: 'apply-delete-commit', roomId: ROOM_ID, snapshot, affectedPaths }, { refreshDetail: true });
  }
  const root = snapshotScope === 'root' ? (snapshot || {}) : null;
  const touched = new Set();
  for (const path of affectedPaths) {
    const parts = String(path).split('/');
    const collectionIndex = parts.findIndex(part => ['tasks', 'schedules', 'knowledge'].includes(part));
    if (collectionIndex < 0) continue;
    const collection = parts[collectionIndex];
    const id = parts[collectionIndex + 1] || '';
    const source = snapshotScope === 'record' ? snapshot : root?.[collection]?.[id];
    if (!id) continue; // whole-collection paths are never used for local replacement.
    const rawCollection = state.deleteBaseRoot[collection] || (state.deleteBaseRoot[collection] = {});
    const list = state[collection];
    const index = list.findIndex(item => item.id === id);
    if (source == null) {
      delete rawCollection[id];
      if (index >= 0) list.splice(index, 1);
      state.deleteTombstones.set(committedKey(collection, id), { generation: Date.now(), mutationKind });
      state.committedRevisions.delete(committedKey(collection, id));
    } else {
      rawCollection[id] = source;
      const normalized = RECORD_NORMALIZERS[collection]({ id, ...source });
      const key = committedKey(collection, id);
      if (index >= 0) list[index] = normalized; else list.unshift(normalized);
      state.committedRevisions.set(key, normalized.revision);
      state.deleteTombstones.delete(key);
    }
    touched.add(collection);
  }
  touched.forEach(persistCollectionCache);
  if (touched.has('tasks')) { projectStore.assignNumbers(); intakeStore.follow(); }
  // A locally committed edit becomes the new deletion base.  Subscription data
  // never refreshes this snapshot, so another user's update is still a conflict.
  if (touched.size) {
    render();
  }
}

function mergeSubscribedCollection(collection, value) {
  const incoming = { ...(value || {}) };
  for (const [id, record] of Object.entries(incoming)) {
    const key = committedKey(collection, id);
    const committedRevision = state.committedRevisions.get(key);
    const current = state.deleteBaseRoot[collection]?.[id];
    if (committedRevision != null && normalizeRevision(record?.revision) < committedRevision && current) incoming[id] = current;
    if (state.deleteTombstones.has(key)) state.deleteTombstones.delete(key); // a later authoritative snapshot may restore an ID.
  }
  applyDeleteSyncAction({ type: 'receive-subscription', roomId: ROOM_ID, collection, value: incoming, complete: true });
}

function applyTodoSync(action) {
  const previousSignature = todoDataSignature(state.todoRaw);
  const next = reduceTodoSync({ roomId: ROOM_ID, raw: state.todoRaw, barriers: state.todoBarriers }, action);
  state.todoRaw = next.raw;
  state.todoBarriers = next.barriers;
  // Acknowledging a local write can clear a barrier without changing the
  // canonical ToDo records. Do not redraw or rewrite the cache for such echoes.
  if (previousSignature === todoDataSignature(next.raw)) return;
  state.todos = Object.entries(next.raw).flatMap(([id, record]) => {
    const todo = canonicalTodoRecord(id, record);
    return todo ? [todo] : [];
  });
  saveLocalCopy(todosKey(), state.todos);
  if (action.type === 'receive-authoritative-snapshot') scheduleSubscribedRender();
  else render();
}

function loadLocalTodos() {
  try {
    const records = JSON.parse(localStorage.getItem(todosKey()) || '[]');
    state.todoRaw = Object.fromEntries((Array.isArray(records) ? records : []).map(todo => {
      const normalized = normalizeTodo(todo); return [normalized.id, normalized];
    }).filter(([id]) => isCanonicalTodoId(id)));
  } catch { state.todoRaw = {}; }
  state.todoBarriers = {};
  state.todos = Object.values(state.todoRaw).map(normalizeTodo);
  render();
}

function visibleTodos() {
  return selectVisibleTodos(state.todoRaw, normalizeUser(getCurrentUser()), todayISO());
}

function newTodoId() {
  if (state.firebaseReady && state.todosRef && push) return push(state.todosRef).key;
  return `todo-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

async function commitTodoRecord(kind, id, expectedRevision, build) {
  if (!isCanonicalTodoId(id)) throw new Error('invalid-todo-id');
  const path = `${HOME_PATH}/todos/${id}`;
  return executeWrite(kind, id, async () => {
    let committed;
    if (state.connectionMode === 'local-only') {
      const current = state.todoRaw[id] || null;
      if (current && (current.id !== id || normalizeRevision(current.revision) !== normalizeRevision(expectedRevision))) throw new Error('revision-or-relation-mismatch');
      const candidate = build(current);
      committed = candidate == null ? null : { ...candidate, id, revision: normalizeRevision(current?.revision) + 1 };
    } else {
      let conflict = false;
      const result = await runTransaction(ref(state.db, path), current => {
        if (current && (current.id !== id || normalizeRevision(current.revision) !== normalizeRevision(expectedRevision))) { conflict = true; return; }
        const candidate = build(current);
        return candidate == null ? null : { ...candidate, id, revision: normalizeRevision(current?.revision) + 1 };
      });
      if (!result.committed) throw new Error(conflict ? 'revision-or-relation-mismatch' : 'transaction-aborted-or-invariant-failure');
      committed = result.snapshot?.val() ?? null;
    }
    if (committed != null && !canonicalTodoRecord(id, committed)) throw new Error('invalid-todo-record');
    applyTodoSync({ type: 'apply-commit', roomId: ROOM_ID, sourceKind: kind, changes: [{ id, record: committed, baseRevision: expectedRevision }] });
    return { committed: true, affectedPaths: [path] };
  });
}

function rejectTodoInput(message, field, reason, maxLength) {
  toast(message, true);
  // Public editors need a validation result, not a generic "write-failed".
  // No write has started; the existing form and entered text remain intact.
  return { ok: false, error: 'invalid-input', field, reason, maxLength, affectedPaths: [] };
}

async function createTodo(input, memoInput = '', options = {}) {
  const text = String(input || '').trim();
  const memo = String(memoInput || '').trim();
  if (!text) return rejectTodoInput('やることを入力してください。', 'text', 'required', TODO_MAX_LENGTH);
  if (text.length > TODO_MAX_LENGTH)
    return rejectTodoInput(`やることは${TODO_MAX_LENGTH}文字以内で入力してください。`, 'text', 'too-long', TODO_MAX_LENGTH);
  if (memo.length > TODO_MEMO_MAX_LENGTH)
    return rejectTodoInput(`メモは${TODO_MEMO_MAX_LENGTH}文字以内で入力してください。`, 'memo', 'too-long', TODO_MEMO_MAX_LENGTH);
  const setCompleted = Object.prototype.hasOwnProperty.call(options, 'completed');
  if (setCompleted && typeof options.completed !== 'boolean')
    return { ok: false, error: 'invalid-input', field: 'completed', reason: 'invalid-value' };
  if (!withTodoDays({}, options)) return { ok: false, error: 'invalid-input', field: 'dueDate', reason: 'invalid-value' };
  const completed = options.completed === true;
  const owner = normalizeUser(getCurrentUser()); const id = newTodoId(); const now = Date.now();
  if (!isCanonicalTodoId(id)) return { ok: false, error: 'invalid-todo-id', affectedPaths: [] };
  const result = await executeWrite('todo-create', 'form', async () => {
    let record;
    if (state.connectionMode === 'local-only') {
      const orders = sortTodos(state.todoRaw, owner).map(todo => todo.order);
      record = withTodoDays({ id, text, memo, completed, completedAt: completed ? now : 0, order: (orders.length ? Math.min(...orders) - 1024 : 0), owner, createdAt: now, updatedAt: now, revision: 1 }, options);
    } else {
      const tx = await runTransaction(state.todosRef, current => {
        const records = current && typeof current === 'object' ? current : {};
        if (records[id]) return;
        const orders = sortTodos(records, owner).map(todo => todo.order);
        record = withTodoDays({ id, text, memo, completed, completedAt: completed ? now : 0, order: (orders.length ? Math.min(...orders) - 1024 : 0), owner, createdAt: now, updatedAt: now, revision: 1 }, options);
        return { ...records, [id]: record };
      });
      if (!tx.committed) throw new Error('transaction-aborted-or-invariant-failure');
      record = tx.snapshot.val()?.[id];
    }
    if (!canonicalTodoRecord(id, record)) throw new Error('invalid-todo-record');
    applyTodoSync({ type: 'apply-commit', roomId: ROOM_ID, changes: [{ id, record, baseRevision: 0 }] });
    return { affectedPaths: [`${HOME_PATH}/todos/${id}`] };
  });
  return result;
}

async function updateTodoDetails(id, textInput, memoInput, options = {}) {
  const text = String(textInput || '').trim();
  const memo = String(memoInput || '').trim();
  if (!text) return rejectTodoInput('やることを入力してください。', 'text', 'required', TODO_MAX_LENGTH);
  if (text.length > TODO_MAX_LENGTH)
    return rejectTodoInput(`やることは${TODO_MAX_LENGTH}文字以内で入力してください。`, 'text', 'too-long', TODO_MAX_LENGTH);
  if (memo.length > TODO_MEMO_MAX_LENGTH)
    return rejectTodoInput(`メモは${TODO_MEMO_MAX_LENGTH}文字以内で入力してください。`, 'memo', 'too-long', TODO_MEMO_MAX_LENGTH);
  const setCompleted = Object.prototype.hasOwnProperty.call(options, 'completed');
  if (setCompleted && typeof options.completed !== 'boolean')
    return { ok: false, error: 'invalid-input', field: 'completed', reason: 'invalid-value' };
  if (!withTodoDays({}, options)) return { ok: false, error: 'invalid-input', field: 'dueDate', reason: 'invalid-value' };
  // Origin passes the revision/owner captured when editing began; other views
  // can continue using this function without optional arguments.
  if ((options.ownerRoom !== undefined && String(options.ownerRoom) !== ROOM_ID)
    || (options.ownerUser !== undefined
      && normalizeUser(options.ownerUser) !== normalizeUser(getCurrentUser())))
    return { ok: false, error: 'owner-mismatch' };
  const todo = state.todos.find(item => item.id === id && item.owner === normalizeUser(getCurrentUser()));
  if (!todo) return toast('このやることは見つかりません。', true);
  const expectedRevision = Object.prototype.hasOwnProperty.call(options, 'revision')
    ? Number(options.revision) : todo.revision;
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0
    || normalizeRevision(todo.revision) !== expectedRevision)
    return { ok: false, error: 'revision-or-relation-mismatch' };
  // One CAS-checked write updates title, memo and completed state together.
  const result = await commitTodoRecord('todo-update', id, expectedRevision, current => {
    if (!current || current.owner !== todo.owner) throw new Error('revision-or-relation-mismatch');
    const now = Date.now();
    const next = withTodoDays({ ...current, text, memo, updatedAt: now }, options);
    if (setCompleted && options.completed !== Boolean(current.completed)) {
      next.completed = options.completed;
      next.completedAt = options.completed ? now : 0;
    }
    return next;
  });
  if (!result.ok) {
    showWriteFailure(result, 'やることの内容を保存できませんでした。');
    return result;
  }
  toast('やることを更新しました');
  return result;
}
async function toggleTodo(id) {
  const todo = state.todos.find(item => item.id === id && item.owner === normalizeUser(getCurrentUser()));
  if (!todo) return toast('このやることは見つかりません。', true);
  const result = await commitTodoRecord('todo-toggle', id, todo.revision, current => {
    if (!current || current.owner !== todo.owner) throw new Error('revision-or-relation-mismatch');
    const completed = !Boolean(current.completed); return { ...current, completed, completedAt: completed ? Date.now() : 0, updatedAt: Date.now() };
  });
  if (!result.ok) showWriteFailure(result, '完了状態を保存できませんでした。');
  return result;
}

// 「元に戻す」のために、この画面で消した内容だけを覚えておく。画面を閉じると消える。
const deletedTodos = new Map();
async function deleteTodo(id, options = {}) {
  const owner = normalizeUser(getCurrentUser());
  const todo = state.todos.find(item => item.id === id && item.owner === owner);
  if (!todo) return { ok: false, error: 'not-found' };
  // The caller supplies the edit-start revision.
  if ((options.ownerRoom !== undefined && String(options.ownerRoom) !== ROOM_ID)
    || (options.ownerUser !== undefined && normalizeUser(options.ownerUser) !== owner))
    return { ok: false, error: 'owner-mismatch' };
  const guarded = Object.prototype.hasOwnProperty.call(options, 'revision');
  const expectedRevision = guarded ? Number(options.revision) : normalizeRevision(todo.revision);
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0
    || (guarded && normalizeRevision(todo.revision) !== expectedRevision))
    return { ok: false, error: 'revision-or-relation-mismatch' };
  if (!confirm(`「${todo.text}」を削除しますか？`)) return { ok: false, error: 'cancelled' };
  const result = await commitTodoRecord('todo-delete', id, expectedRevision, current => {
    if (!current || current.owner !== todo.owner) throw new Error('revision-or-relation-mismatch');
    return null;
  });
  if (result.ok) deletedTodos.set(id, { ...todo }); else showWriteFailure(result, 'やることを削除できませんでした。');
  return result;
}

// 消した直後のToDoを、同じ内容・同じ並びで戻す。その間に同じ番号が使われていれば何もしない。
async function restoreTodo(id, options = {}) {
  const owner = normalizeUser(getCurrentUser()), source = deletedTodos.get(id);
  if (String(options.ownerRoom) !== ROOM_ID || normalizeUser(options.ownerUser) !== owner) return { ok: false, error: 'owner-mismatch' };
  if (!source || source.owner !== owner) return { ok: false, error: 'not-found' };
  const result = await commitTodoRecord('todo-restore', id, 0, current => {
    if (current) throw new Error('revision-or-relation-mismatch');
    return { ...source, updatedAt: Date.now() };
  });
  if (result.ok) deletedTodos.delete(id); else showWriteFailure(result, 'やることを戻せませんでした。');
  return result;
}

// targetId は、画面で隣に見えているToDo。間に隠れているものがあるときに渡す。
async function reorderTodo(id, direction, segment, targetId = '') {
  const owner = normalizeUser(getCurrentUser());
  const sorted = todoSegment(state.todoRaw, owner, segment, todayISO());
  const index = sorted.findIndex(item => item.id === id); const todo = sorted[index], target = targetId ? sorted.find(item => item.id === targetId) : sorted[index + direction];
  if (!todo || !target) return;
  const result = await executeWrite('todo-reorder', id, async () => {
    const updateBoth = records => {
      const a = records?.[todo.id], b = records?.[target.id];
      const currentSegment = todoSegment(records, owner, segment, todayISO());
      const currentIndex = currentSegment.findIndex(item => item.id === todo.id);
      if (!a || !b || a.id !== todo.id || b.id !== target.id || a.owner !== owner || b.owner !== owner || (targetId ? !currentSegment.some(item => item.id === target.id) : currentSegment[currentIndex + direction]?.id !== target.id) || normalizeRevision(a.revision) !== todo.revision || normalizeRevision(b.revision) !== target.revision) throw new Error('revision-or-relation-mismatch');
      return { ...records, [todo.id]: { ...a, id: todo.id, order: b.order, revision: normalizeRevision(a.revision) + 1, updatedAt: Date.now() }, [target.id]: { ...b, id: target.id, order: a.order, revision: normalizeRevision(b.revision) + 1, updatedAt: Date.now() } };
    };
    let next;
    if (state.connectionMode === 'local-only') next = updateBoth(state.todoRaw);
    else { const tx = await runTransaction(state.todosRef, updateBoth); if (!tx.committed) throw new Error('revision-or-relation-mismatch'); next = tx.snapshot.val() || {}; }
    applyTodoSync({ type: 'apply-commit', roomId: ROOM_ID, changes: [todo, target].map(item => ({ id: item.id, record: next[item.id], baseRevision: item.revision })) });
    return { affectedPaths: [`${HOME_PATH}/todos/${todo.id}`, `${HOME_PATH}/todos/${target.id}`] };
  });
  if (!result.ok) showWriteFailure(result, '並び順を保存できませんでした。');
  return result;
}

function finiteTimestamp(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function normalizeRecurrence(value) {
  const raw = String(value || "none");
  if (raw === "monthly") return "monthlyDay";
  return ["none", "dates", "daily", "weekdays", "weekly", "monthlyDay", "monthlyNth", "monthEnd", "lastWeekday", "yearly"].includes(raw) ? raw : "none";
}

function validRecurrenceDate(value) {
  const text = String(value || "");
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(text) ? parseISODate(text) : null;
  return Boolean(parsed && toISODate(parsed) === text);
}

function normalizeRecurrenceRule(recurrence, rule = {}, fallbackDate = "") {
  const anchorDate = parseISODate(rule?.anchorDate)
    ? String(rule.anchorDate)
    : parseISODate(fallbackDate) ? String(fallbackDate) : todayISO();
  const base = parseISODate(anchorDate) || startOfToday();
  const interval = clampNumber(rule?.interval, 1, 36, 1);
  const weekday = clampWeekday(rule?.weekday ?? base.getDay());
  const weekdays = Array.isArray(rule?.weekdays)
    ? [...new Set(rule.weekdays.map(value => clampWeekday(value)).filter(value => value >= 0))]
    : [base.getDay()];
  const nth = ["1", "2", "3", "4", "5", "last"].includes(String(rule?.nth)) ? String(rule.nth) : String(getNthWeekInMonth(base));
  const monthDay = clampNumber(rule?.monthDay ?? base.getDate(), 1, 31, base.getDate());
  const active = recurrence !== "none";
  // Existing recurring records had no termination fields. Keep their old
  // unlimited behavior until an operator intentionally chooses an end rule.
  // Newly created tasks explicitly default to a bounded 4-child series.
  const endMode = !active ? "count" : recurrence === "dates" ? "dates"
    : ["count", "date", "unlimited"].includes(rule?.endMode) ? rule.endMode : "unlimited";
  const selectedDates = Array.isArray(rule?.selectedDates)
    ? [...new Set(rule.selectedDates.filter(validRecurrenceDate))].sort().slice(0, SCHEDULE_COPY_MAX)
    : [];
  return {
    interval,
    weekdays: weekdays.length ? weekdays : [base.getDay()],
    nth,
    weekday,
    monthDay,
    anchorDate: active ? anchorDate : "",
    occurrenceDate: active && validRecurrenceDate(rule?.occurrenceDate) ? String(rule.occurrenceDate) : "",
    // A stable series ID avoids lengthening IDs on every recurrence cycle.
    seriesId: active ? String(rule?.seriesId || "") : "",
    endMode,
    count: clampNumber(rule?.count, 1, SCHEDULE_COPY_MAX, 4),
    endDate: active && validRecurrenceDate(rule?.endDate) ? String(rule.endDate) : "",
    // Count only children actually committed; skipped calendar dates do not
    // consume the quota. Each child inherits the cumulative counter.
    generatedCount: active ? Math.max(0, Math.min(Number.MAX_SAFE_INTEGER,
      clampNumber(rule?.generatedCount, 0, Number.MAX_SAFE_INTEGER, 0))) : 0,
    selectedDates: active && recurrence === "dates" ? selectedDates : []
  };
}

function clampNumber(value, min, max, fallback) {
  const num = Number.parseInt(value, 10);
  if (Number.isNaN(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

function clampWeekday(value) {
  const num = Number.parseInt(value, 10);
  if (Number.isNaN(num)) return 1;
  return Math.min(6, Math.max(0, num));
}

function normalizeComments(comments) {
  // RTDB may return sparse numeric-key arrays as objects. Preserve server
  // comment order and IDs instead of silently dropping the entire thread.
  const records = Array.isArray(comments) ? comments
    : comments && typeof comments === "object"
      ? Object.entries(comments).sort(([a], [b]) =>
          /^\d+$/.test(a) && /^\d+$/.test(b) ? Number(a) - Number(b) : a.localeCompare(b)
        ).map(([, item]) => item)
      : [];
  return records.filter(comment => comment && typeof comment === "object").map(comment => ({
    ...comment,
    id: comment.id ? String(comment.id) : '',
    author: normalizeUser(comment.author || getCurrentUser()),
    type: comment.type || "作業メモ",
    text: String(comment.text || ""),
    createdAt: finiteTimestamp(comment.createdAt, 0)
  }));
}

function normalizeKnowledge(item) {
  return {
    ...item,
    id: item.id || generateKnowledgeId(),
    taskId: String(item.taskId || ""),
    title: String(item.title || "名称未設定のナレッジ"),
    summary: String(item.summary || ""),
    symptom: String(item.symptom || ""),
    action: String(item.action || ""),
    checkpoint: String(item.checkpoint || ""),
    author: normalizeUser(item.author || getCurrentUser()),
    revision: normalizeRevision(item.revision),
    createdAt: finiteTimestamp(item.createdAt, 0)
  };
}

function generateKnowledgeId() {
  if (state.firebaseReady && state.dbApi && state.knowledgeRef) return push(state.knowledgeRef).key;
  return `knowledge-${Date.now().toString(36)}-${Math.random().toString(36).slice(2,8)}`;
}

function operationKey(kind, id = "") {
  return `${kind}:${id || "new"}`;
}

// 同じ操作を二重に保存しないための、ただ1つの受付。
const sharedWriteCoordinator = createWorkspaceWriteCoordinator({
  operationKey,
  inFlightOperations: state.inFlightOperations,
  getConnectionMode: () => state.connectionMode,
  logFailure: (key, error) => console.warn(`Write failed: ${key}`, error),
  onNetworkFailure: () => setConnectionMode('remote-degraded'),
  onSettled: kind => { if (String(kind).startsWith('todo-')) render(); }
});

// 消す操作は、先に「操作の記録」へ残し、ごみ箱へ写しを置いてから行う。どちらかに失敗したら消さない。
const TRASHED_WRITES = Object.freeze({
  'task-delete': ['delete.task', 'task'], 'schedule-delete': ['delete.schedule', 'schedule'], 'project-delete': ['delete.project', 'project'],
  'recurring-delete': ['delete.series', ''], 'knowledge-delete': ['delete.knowledge', 'knowledge'], 'knowledge-unlink': ['delete.knowledge', 'knowledge']
});
// 記録に書く対象。件名は書かず、番号（まだ無ければ内部の番号）だけにする。
const auditTaskTarget = id => projectStore.numberOf(id) ? `#${projectStore.numberOf(id)}` : id;

// 切れている間に書くと、いつ終わるか分からないまま「保存中」が続く。少しだけ待ち、戻らなければ保存しなかったとはっきり返す。
const RECONNECT_WAIT = 6000;
async function isReachable() {
  for (let waited = 0; state.offline && waited < RECONNECT_WAIT; waited += 200) await new Promise(resolve => setTimeout(resolve, 200));
  return !state.offline;
}

// targets は、消すものの番号が id と違うとき（繰り返しのまとめて削除など）にだけ渡す。
async function executeWrite(kind, id, writer, targets = null) {
  if (!await isReachable()) return { ok: false, error: 'network-or-read-failure' };
  if (!TRASHED_WRITES[kind]) return sharedWriteCoordinator.execute(kind, id, writer);
  const [action, type] = TRASHED_WRITES[kind], items = targets || [{ kind: type, id }];
  return sharedWriteCoordinator.execute(kind, id, key => window.WorkBoardTrash.around(action, auditTaskTarget(items[0].id), items, () => writer(key)));
}


function showWriteFailure(result, fallback = '保存できませんでした。入力内容を確認して再試行してください') {
  if (result?.error === 'remote-content-changed' || result?.error === 'revision-or-relation-mismatch') return toast('他の更新と競合しました。最新内容を確認してください', true);
  if (result?.error === 'already-deleted') return toast('すでに削除されています。画面を更新しました。', true);
  if (result?.error === 'permission-denied') return toast('権限がないため保存できません。', true);
  if (result?.error === 'network-or-read-failure') return toast('インターネットにつながっていないため、保存していません。つながってから、もう一度お試しください。', true);
  if (result?.error === 'delete-not-persisted') return toast('共同データ上で削除を確認できなかったため、画面からは削除していません。通信状態を確認して再試行してください。', true);
  if (result?.error === 'transaction-aborted-or-invariant-failure') return toast('保存処理を完了できませんでした。再試行してください。', true);
  if (result?.error === 'write-not-available') return toast('共同データの状態を確認中またはエラーのため保存できません。', true);
  if (result?.error === 'in-flight') return toast('同じ操作を保存中です。', true);
  return toast(fallback, true);
}

// タスクを含む保存は、確定するまで画面やお知らせの監視へ流さない。
// 流すと、同時の編集に負けて保存されなかったコメントでも、相手にお知らせが届いてしまう。
const TASK_WRITE = { applyLocally: false };

// 共有データ全体を読み替えて保存する。全体を常に受け取っている画面はないため、そのまま始めると、
// 手元に控えがない（null）と判断して、変わっていないデータでも「変更された」と断ってしまう。
// 保存が終わるまでの間だけ全体を受け取り、最新の内容に対して mutate を当てる。
async function transactWithWatch(target, mutate) {
  let stop = null, timer = 0;
  try {
    await new Promise((resolve, reject) => {
      // 通信が切れたまま、保存中の表示が残り続けないようにする。
      timer = setTimeout(() => reject(new Error('network-or-read-failure')), 30000);
      stop = onValue(target, resolve, reject);
    });
    clearTimeout(timer);
    return await runTransaction(target, mutate, TASK_WRITE);
  } finally {
    clearTimeout(timer);
    stop?.();
  }
}

async function transactionRecord(collection, id, expectedRevision, nextRecord) {
  const path = `${SHARED_PATH}/${collection}/${id}`;
  if (state.connectionMode === 'local-only') {
    const collectionState = state[collection];
    const index = collectionState.findIndex(item => item.id === id);
    const current = index >= 0 ? collectionState[index] : null;
    if ((!current && normalizeRevision(expectedRevision) > 0)
      || (current && normalizeRevision(current.revision) !== normalizeRevision(expectedRevision))) throw new Error('conflict');
    const next = nextRecord(current);
    const committed = next === null ? null : { ...next, revision: normalizeRevision(current?.revision) + 1 };
    applyCommittedResult({ snapshot: committed, snapshotScope: 'record', affectedPaths: [path], mutationKind: collection });
    return { committed: true, snapshot: committed, snapshotScope: 'record', affectedPaths: [path], mutationKind: collection };
  }
  let conflict = false;
  const result = await runTransaction(ref(state.db, path), current => {
    const currentRevision = normalizeRevision(current?.revision);
    if ((!current && normalizeRevision(expectedRevision) > 0)
      || (current && currentRevision !== normalizeRevision(expectedRevision))) {
      conflict = true;
      return;
    }
    const next = nextRecord(current);
    if (next === null) return null;
    const nextWithRevision = { ...next, revision: currentRevision + 1 };
    Object.assign(next, nextWithRevision);
    return nextWithRevision;
  }, TASK_WRITE);
  if (!result.committed) throw new Error(conflict ? 'revision-or-relation-mismatch' : 'transaction-aborted-or-invariant-failure');
  const snapshot = result.snapshot?.val() ?? null;
  applyCommittedResult({ snapshot, snapshotScope: 'record', affectedPaths: [path], mutationKind: collection });
  return { committed: true, snapshot, snapshotScope: 'record', affectedPaths: [path], mutationKind: collection };
}

async function persistMetaFields(fields) {
  const names = Object.keys(fields);
  const expectedRevisions = {...state.metaRevisions};
  if (!names.length) return { ok: true, mode: state.connectionMode, operationId: 'meta:none', affectedPaths: [] };
  const key = names.sort().join(',');
  return executeWrite('meta', key, async () => {
    if (state.connectionMode === 'local-only') {
      const snapshot = { meta: { _revisions: { ...state.metaRevisions } } };
      const revisions = snapshot.meta._revisions;
      names.forEach(name => { revisions[name] = normalizeRevision(revisions[name]) + 1; snapshot.meta[name] = fields[name]; });
      applyCommittedResult({ snapshot, affectedPaths: names.map(name => `${SHARED_PATH}/meta/${name}`), mutationKind: 'meta' });
      applyCommittedMeta(snapshot.meta);
      return { committed: true, snapshot, snapshotScope: 'root', affectedPaths: names.map(name => `${SHARED_PATH}/meta/${name}`), mutationKind: 'meta' };
    }
    let conflict = false;
    const result = await runTransaction(state.metaRef, current => {
      const meta = current && typeof current === 'object' ? current : {};
      const revisions = meta._revisions && typeof meta._revisions === 'object' ? meta._revisions : {};
      for (const name of names) {
        if (normalizeRevision(revisions[name]) !== normalizeRevision(expectedRevisions[name])) {
          conflict = true;
          return;
        }
      }
      const nextRevisions = { ...revisions };
      names.forEach(name => { nextRevisions[name] = normalizeRevision(revisions[name]) + 1; });
      return { ...meta, ...fields, _revisions: nextRevisions };
    });
    if (!result.committed) throw new Error(conflict ? 'revision-or-relation-mismatch' : 'transaction-aborted-or-invariant-failure');
    const snapshot = result.snapshot?.val() || {};
    applyCommittedMeta(snapshot);
    return { committed: true, snapshot: { meta: snapshot }, snapshotScope: 'root', affectedPaths: names.map(name => `${SHARED_PATH}/meta/${name}`), mutationKind: 'meta' };
  });
}

function applyCommittedMeta(meta) {
  state.metaRevisions = meta?._revisions && typeof meta._revisions === 'object' ? meta._revisions : state.metaRevisions;
}

async function transactionShared(mutator, affectedPaths) {
  if (state.connectionMode === 'local-only') {
    const root = {
      tasks: Object.fromEntries(state.tasks.map(item => [item.id, item])),
      schedules: Object.fromEntries(state.schedules.map(item => [item.id, item])),
      knowledge: Object.fromEntries(state.knowledge.map(item => [item.id, item]))
    };
    const next = mutator(root);
    applyCommittedResult({ snapshot: next, affectedPaths, mutationKind: 'room' });
    return { committed: true, snapshot: next, snapshotScope: 'root', affectedPaths, mutationKind: 'room' };
  }
  let conflict = false;
  const remote = await transactWithWatch(state.sharedRef, current => {
    try { return mutator(current && typeof current === 'object' ? current : {}); }
    catch (error) { conflict = error.message === 'conflict'; return; }
  });
  if (!remote.committed) throw new Error(conflict ? 'revision-or-relation-mismatch' : 'transaction-aborted-or-invariant-failure');
  const snapshot = remote.snapshot?.val() || {};
  applyCommittedResult({ snapshot, affectedPaths, mutationKind: 'room' });
  return { committed: true, snapshot, snapshotScope: 'root', affectedPaths, mutationKind: 'room' };
}

// 共有データと個人データは保存場所が違い、1つのトランザクションでは扱えない。
// 両方を1回の更新で送り、writeGuard に「変更前の版」を添える。Rules が現在の版と
// 照合し、1つでも違えば全体を拒否するため、片方だけが保存されることはない。
// tasks の版 -1 は「まだ存在しないこと」を表す。ToDoは企業のルームにあるので、その分の版はそちらへ添える。
async function commitGuardedUpdate(changes, guard) {
  if (state.connectionMode === 'local-only') return;
  try {
    const { todos, ...rest } = guard;
    await update(ref(state.db), { ...changes, ...(todos && HOME_PATH !== PERSONAL_PATH
      ? { [`${PERSONAL_PATH}/writeGuard`]: rest, [`${HOME_PATH}/writeGuard`]: { todos } } : { [`${PERSONAL_PATH}/writeGuard`]: guard }) });
  } catch (error) {
    // 保存権限のある人が拒否されるのは、版が変わっていた場合だけ。
    const denied = /permission/i.test(`${error?.code || ''} ${error?.message || ''}`);
    if (denied && session.canEdit !== false) throw new Error('revision-or-relation-mismatch');
    throw error;
  }
}

async function persistKnowledge(item) {
  const expectedRevision = normalizeRevision(item.revision);
  return executeWrite('knowledge', item.id, () => transactionRecord('knowledge', item.id, expectedRevision, () => item));
}

async function createKnowledgeFromTask(id, values = null) {
  const task = state.tasks.find(t => t.id === id);
  if (!task) return;
  const action = values ? String(values.action||'') : prompt("ナレッジとして残す対応内容を入力してください。", task.completedMemo || task.description || "");
  if (action === null) return;
  const item = normalizeKnowledge({
    id: task.knowledgeId || generateKnowledgeId(),
    taskId: task.id,
    title: task.title,
    summary: task.description,
    symptom: task.description,
    action: action.trim(),
    checkpoint: (task.checklist || []).map(i => i.text).join(" / "),
    author: getCurrentUser(),
    createdAt: Date.now(),
    ...(values?{title:values.title,summary:values.summary,symptom:values.symptom,checkpoint:values.checkpoint}:{})
  });
  const expectedKnowledge = task.knowledgeId ? state.knowledge.find(item => item.id === task.knowledgeId) : null;
  const result = await executeWrite('knowledge-link', task.id, () => transactionShared(root => {
    const currentTask = root.tasks?.[task.id];
    if (!currentTask || normalizeRevision(currentTask.revision) !== normalizeRevision(task.revision)) throw new Error('conflict');
    if (currentTask.knowledgeId !== (task.knowledgeId || '')) throw new Error('conflict');
    root.knowledge ||= {};
    const existingKnowledge = root.knowledge[item.id];
    if (expectedKnowledge) {
      if (!existingKnowledge || existingKnowledge.taskId !== task.id || normalizeRevision(existingKnowledge.revision) !== normalizeRevision(expectedKnowledge.revision)) throw new Error('conflict');
    } else if (existingKnowledge) {
      throw new Error('conflict');
    }
    root.knowledge[item.id] = { ...item, revision: normalizeRevision(existingKnowledge?.revision) + 1 };
    root.tasks[task.id] = { ...currentTask, knowledgeId: item.id, history: appendHistory(currentTask.history, 'タスクをナレッジ化しました。'), updatedAt: Date.now(), updatedBy: getCurrentUser(), revision: normalizeRevision(currentTask.revision) + 1 };
    return root;
  }, [`${SHARED_PATH}/knowledge/${item.id}`, `${SHARED_PATH}/tasks/${task.id}`]));
  if (!result.ok) return showWriteFailure(result, 'ナレッジを作成できませんでした。');
  toast("ナレッジを作成しました");
  return {ok:true,id:item.id};
}

async function unlinkKnowledgeFromTask(id) {
  const task = state.tasks.find(t => t.id === id);
  if (!task || !task.knowledgeId) return;
  if (!confirm("このタスクのナレッジ化を解除しますか？\n作成済みのナレッジも一覧から削除されます。\n" + window.WorkBoardTrash.advice())) return;

  const knowledgeId = task.knowledgeId;
  const expectedKnowledge = state.knowledge.find(item => item.id === knowledgeId);
  const result = await executeWrite('knowledge-unlink', task.id, () => transactionShared(root => {
    const currentTask = root.tasks?.[task.id];
    if (!currentTask || normalizeRevision(currentTask.revision) !== normalizeRevision(task.revision)) throw new Error('conflict');
    if (currentTask.knowledgeId !== knowledgeId) throw new Error('conflict');
    const currentKnowledge = root.knowledge?.[knowledgeId];
    if (!expectedKnowledge || !currentKnowledge || currentKnowledge.taskId !== task.id || normalizeRevision(currentKnowledge.revision) !== normalizeRevision(expectedKnowledge.revision)) throw new Error('conflict');
    delete root.knowledge[knowledgeId];
    root.tasks[task.id] = { ...currentTask, knowledgeId: '', history: appendHistory(currentTask.history, 'ナレッジ化を解除しました。'), updatedAt: Date.now(), updatedBy: getCurrentUser(), revision: normalizeRevision(currentTask.revision) + 1 };
    return root;
  }, [`${SHARED_PATH}/knowledge/${knowledgeId}`, `${SHARED_PATH}/tasks/${task.id}`]), [{ kind: 'knowledge', id: knowledgeId }]);
  if (!result.ok) return showWriteFailure(result, 'ナレッジ化を解除できませんでした。');
  toast("ナレッジ化を解除しました");
  return {ok:true};
}

// 複製したタスク。新しい記録なので、版・系列・実績・コメントは引き継がない。
function copyOfTask(source, now, values = {}) {
  return normalizeTask({
    ...source,
    id: generateId(),
    // A new record must start at revision zero. Inheriting the source's
    // revision makes transactionRecord reject it as an update to a missing ID.
    revision: 0,
    operationId: "",
    nextRecurringTaskId: "",
    recurringParentId: "",
    // A duplicate begins an independent series, not a child occurrence.
    recurrenceRule: { ...source.recurrenceRule, anchorDate: todayISO(),
      occurrenceDate: "", seriesId: "", generatedCount: 0,
      selectedDates: source.recurrence === "dates"
        ? (source.recurrenceRule?.selectedDates || []).filter(date => date > todayISO()) : [] },
    status: getDefaultOpenStatus(source.projectId),
    pinned: false,
    completedAt: 0,
    completedMemo: "",
    completedReason: "",
    notice: null,
    knowledgeId: "",
    actual: 0,
    comments: [],
    history: appendHistory([], `「${source.title}」を複製して作成しました。`),
    lastChange: makeActivityChange("新規タスク", [`「${source.title}」を複製`], { summary: "既存タスクから複製して作成" }),
    createdBy: getCurrentUser(),
    createdAt: now,
    updatedBy: getCurrentUser(),
    updatedAt: now,
    ...values
  });
}
async function duplicateTask(id) {
  const source = state.tasks.find(t => t.id === id);
  if (!source) return;
  const now = Date.now(), copy = copyOfTask(source, now, { title: `コピー：${source.title}` });
  const below = projectStore.descendantsOf(id);
  const together = below.length > 0 && below.length < 200
    && confirm(`下のタスク${below.length}件も一緒に複製しますか？\n「キャンセル」を選ぶと、このタスクだけを複製します。`);
  let result;
  if (together) {
    // 親から順に並んでいるので、写した親の番号を引きながら同じ形を作れる。
    const ids = new Map([[id, copy.id]]), copies = [copy];
    below.forEach((task, index) => {
      const child = copyOfTask(task, now + index + 1, { parentId: ids.get(task.parentId) });
      ids.set(task.id, child.id);
      copies.push(child);
    });
    result = await commitTaskSet('task-duplicate', Object.fromEntries(copies.map(task => [task.id, { ...task, revision: 1 }])),
      Object.fromEntries(copies.map(task => [task.id, -1])));
  } else result = await persistTask(copy);
  if (!result.ok) return showWriteFailure(result, "タスクを複製できませんでした。元のタスクは変更されていません。");
  render();
  toast(together ? `タスクを${below.length + 1}件複製しました` : "タスクを複製しました");
  return {ok:true,id:copy.id};
}


// Merge concurrent Firebase collection snapshots into one animation frame.
// Direct user navigation and committed writes still render immediately.
let subscriptionRenderFrame = null;
// 他端末の更新による描き直しの間だけ true。直接の操作や保存は、自分で位置を戻す。
let subscribedRenderActive = false;
function scheduleSubscribedRender() {
  if (subscriptionRenderFrame !== null) return;
  subscriptionRenderFrame = requestAnimationFrame(() => {
    subscriptionRenderFrame = null;
    subscribedRenderActive = true;
    try { render(); }
    finally { subscribedRenderActive = false; }
  });
}

// データが変わったことを、画面（Origin）と付箋の保存へ伝える。
function render() {
  // A user-triggered render already includes every queued remote update.
  if (subscriptionRenderFrame !== null) {
    cancelAnimationFrame(subscriptionRenderFrame);
    subscriptionRenderFrame = null;
  }
  syncPersonalStickyContextV659();
  notifyPaletteNextSubscribers();
}

function getActivityReadAt() {
  const key = activityReadAtKey();
  const saved = Number(localStorage.getItem(key));
  if (saved > 0) return saved;

  // 初回だけは現在時刻を基準にする。
  // 既存タスク・過去データを大量にお知らせしないため。
  const now = Date.now();
  remember(key, String(now));
  return now;
}

function isTomorrowDue(dateString) {
  if (!dateString) return false;
  return dateString === toISODate(addDays(startOfToday(), 1));
}

function isScheduleTodayOrTomorrow(schedule) {
  const date = scheduleLocalDate(schedule);
  return date === todayISO() || date === toISODate(addDays(startOfToday(), 1));
}

function isTaskActivityImportant(task) {
  return isCurrentUserOrGroupAssignee(task.assignee)
    || isOverdue(task)
    || isDueToday(task)
    || isTomorrowDue(task.dueDate)
    || ["緊急", "高"].includes(task.priority);
}

function isScheduleActivityImportant(schedule) {
  return isCurrentUserOrGroupAssignee(schedule.assignee) || isScheduleTodayOrTomorrow(schedule);
}


function formatTaskActivityMeta(task) {
  return [
    `担当: ${task.assignee}`,
    task.status,
    `優先度: ${task.priority}`,
    task.dueDate ? `期限 ${formatDueForChange(task)}` : "期限なし"
  ].filter(Boolean).join(" / ");
}

function formatScheduleActivityMeta(schedule) {
  return [
    formatScheduleDateTimeRange(schedule),
    schedule.assignee ? `担当: ${schedule.assignee}` : "",
    schedule.location
  ].filter(Boolean).join(" / ");
}

function getActivityItems() {
  const since = getActivityReadAt();
  const current = getCurrentUser();
  const items = [];

  state.tasks.forEach(task => {
    const created = Number(task.createdAt) || 0;
    const updated = Number(task.updatedAt) || 0;
    const createdByOther = task.createdBy && task.createdBy !== current;
    const updatedByOther = task.updatedBy && task.updatedBy !== current;

    if (created > since && createdByOther) {
      const change = normalizeActivityChange(task.lastChange);
      items.push({
        kind: "task",
        action: change.label || "新規タスク",
        changeSummary: "",
        important: true,
        at: created,
        id: task.id,
        title: task.title,
        meta: formatTaskActivityMeta(task)
      });
    } else if (updated > since && updatedByOther) {
      const important = isTaskActivityImportant(task);
      const change = normalizeActivityChange(task.lastChange);
      items.push({
        kind: "task",
        action: change.label || (important ? "重要更新" : "更新"),
        changeSummary: change.summary || latestActivitySummary(task),
        important,
        at: updated,
        id: task.id,
        title: task.title,
        meta: formatTaskActivityMeta(task)
      });
    }
  });

  state.schedules.forEach(schedule => {
    const created = Number(schedule.createdAt) || 0;
    const updated = Number(schedule.updatedAt) || 0;
    const createdByOther = schedule.createdBy && schedule.createdBy !== current;
    const updatedByOther = schedule.updatedBy && schedule.updatedBy !== current;

    if (created > since && createdByOther) {
      const change = normalizeActivityChange(schedule.lastChange);
      items.push({
        kind: "schedule",
        action: change.label || "新規予定",
        changeSummary: "",
        important: true,
        at: created,
        id: schedule.id,
        title: schedule.title,
        meta: formatScheduleActivityMeta(schedule)
      });
    } else if (updated > since && updatedByOther) {
      const important = isScheduleActivityImportant(schedule);
      const change = normalizeActivityChange(schedule.lastChange);
      items.push({
        kind: "schedule",
        action: change.label || (important ? "重要更新" : "更新"),
        changeSummary: change.summary || latestActivitySummary(schedule, "予定の内容が更新されました"),
        important,
        at: updated,
        id: schedule.id,
        title: schedule.title,
        meta: formatScheduleActivityMeta(schedule)
      });
    }
  });

  return items.sort((a, b) => b.at - a.at);
}


 // Presentation only; no changes to stored ToDo records.

const SCHEDULE_REMINDER_BEFORE_MS = 15 * 60 * 1000;
// お知らせの表示は全画面共通。reminders-v152.js と Origin からも同じものを使う。
const reminderCenter = createReminderCenter();
window.WorkBoardReminderCenter = reminderCenter;
reminderCenter.configure({
  scope: () => `${ROOM_ID}:${getCurrentUser()}`,
  darkMode: () => document.getElementById("modernOriginRoot")?.dataset.theme === "dark",
  requestPermission: requestScheduleNotificationPermission,
  // 確認リマインダーは、予定と同じ設定にまとめる。
  policy: item => window.WorkBoardNoticeSettings?.policy(item.notice || (["intake", "apply"].includes(item.kind) ? "intake" : "schedule"),
    { holiday: Boolean(getJapaneseHolidayName(new Date())) }),
  desktop: (title, options, item) => window.WorkBoardPush?.show(title, options, item) === true,
  sound: title => {
    flashReminderTitle(title);
    playReminderBeep();
  }
});

function clearScheduleReminderTimer() {
  if (!state.scheduleReminderTimer) return;
  clearTimeout(state.scheduleReminderTimer);
  state.scheduleReminderTimer = 0;
}

function nextScheduleReminderBoundary(now = Date.now()) {
  if (!Array.isArray(state.schedules) || !state.schedules.length) return 0;

  const seen = getScheduleReminderMap();
  let nextAt = 0;

  state.schedules.forEach(schedule => {
    if (!shouldScheduleReminderNotify(schedule)) return;

    const start = new Date(schedule.startAt).getTime();
    if (Number.isNaN(start) || start <= now) return;

    const key = scheduleReminderKey(schedule);
    if (seen[key]) return;

    const boundary = start - SCHEDULE_REMINDER_BEFORE_MS;
    if (boundary <= now) return;
    if (!nextAt || boundary < nextAt) nextAt = boundary;
  });

  return nextAt;
}

function armScheduleReminderTimer() {
  clearScheduleReminderTimer();
  const now = Date.now();
  const nextAt = nextScheduleReminderBoundary(now);
  if (!nextAt) return;

  const maxDelay = 2147483647;
  const delay = Math.min(Math.max(1, nextAt - now), maxDelay);
  state.scheduleReminderTimer = setTimeout(() => {
    state.scheduleReminderTimer = 0;
    syncScheduleReminderWatcher();
  }, delay);
}

function syncScheduleReminderWatcher() {
  checkScheduleReminders();
  armScheduleReminderTimer();
}

function startScheduleReminderWatcher() {
  if (state.scheduleReminderWatcherStarted) return;
  state.scheduleReminderWatcherStarted = true;

  setTimeout(syncScheduleReminderWatcher, 1200);
  window.addEventListener("focus", syncScheduleReminderWatcher);
  window.addEventListener("pageshow", syncScheduleReminderWatcher);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) syncScheduleReminderWatcher();
  });
}

function getScheduleReminderMap() {
  try {
    const saved = JSON.parse(localStorage.getItem(scheduleReminderSeenKey()) || "{}");
    return saved && typeof saved === "object" ? saved : {};
  } catch {
    return {};
  }
}

function setScheduleReminderMap(map) {
  remember(scheduleReminderSeenKey(), JSON.stringify(map || {}));
}

function scheduleReminderKey(schedule) {
  return `${schedule.id}:${schedule.startAt}`;
}

function shouldScheduleReminderNotify(schedule) {
  if (!schedule?.startAt) return false;
  if (!schedule.assignee) return true;
  if (isCurrentUserOrGroupAssignee(schedule.assignee)) return true;
  return ["システム", "全員", "共通"].includes(schedule.assignee);
}

// 15分前から終了までの予定。開始時に席を外していても、戻ったときに気づける。
// 出張や休暇など何日も続く予定が毎朝出ないよう、開始から半日を過ぎたものは除く。
function scheduleReminderItem(schedule, now) {
  const start = new Date(schedule.startAt).getTime();
  if (Number.isNaN(start) || start - now > SCHEDULE_REMINDER_BEFORE_MS) return null;
  if (now - start > 12 * 60 * 60 * 1000) return null;
  const end = new Date(schedule.endAt).getTime();
  const until = end > start ? end : start + 60 * 60 * 1000;
  if (until <= now) return null;
  return {
    key: scheduleReminderKey(schedule),
    kind: "schedule",
    id: schedule.id,
    title: schedule.title || "名称未設定の予定",
    note: [
      isAllDaySchedule(schedule) ? "終日" : `${formatScheduleTime(schedule.startAt)}〜${formatScheduleTime(schedule.endAt)}`,
      schedule.location ? `場所：${schedule.location}` : "",
      schedule.assignee ? `担当：${schedule.assignee}` : ""
    ].filter(Boolean).join(" / "),
    at: start,
    until
  };
}

function checkScheduleReminders() {
  if (!Array.isArray(state.schedules)) return;

  const now = Date.now();
  reminderCenter.sync("schedule", state.schedules.filter(shouldScheduleReminderNotify)
    .map(schedule => scheduleReminderItem(schedule, now)).filter(Boolean));
  if (!state.schedules.length) return;

  const seen = getScheduleReminderMap();
  let changed = false;

  // 古い通知済み記録は肥大化防止のため削除
  Object.keys(seen).forEach(key => {
    if (now - Number(seen[key]) > 7 * 24 * 60 * 60 * 1000) {
      delete seen[key];
      changed = true;
    }
  });

  state.schedules.forEach(schedule => {
    if (!shouldScheduleReminderNotify(schedule)) return;

    const start = new Date(schedule.startAt).getTime();
    if (Number.isNaN(start)) return;

    const diff = start - now;
    const key = scheduleReminderKey(schedule);

    if (diff > 0 && diff <= SCHEDULE_REMINDER_BEFORE_MS && !seen[key]) {
      seen[key] = now;
      changed = true;
      fireScheduleReminder(schedule);
    }
  });

  if (changed) setScheduleReminderMap(seen);
}

// 未対応の依頼は、対応できる人の画面へ、確認するまで残す。音とWindows通知は、届いてすぐのものだけ。
function syncIntakeReminders() {
  const { items, canEdit } = intakeStore.snapshot(), now = Date.now();
  const waiting = canEdit ? items.filter(item => item.status === "new" && now - item.createdAt < 7 * 24 * 60 * 60 * 1000)
    .map(item => ({ key: `intake:${item.id}`, kind: "intake", id: item.id, title: item.title, note: [item.kind, item.dept, item.name].filter(Boolean).join(" / "), at: item.createdAt })) : [];
  reminderCenter.sync("intake", waiting);
  waiting.filter(item => now - item.at < 10 * 60 * 1000).forEach(item => reminderCenter.alertOnce(item));
}

async function requestScheduleNotificationPermission() {
  if (!("Notification" in window)) {
    toast("このブラウザは通知に対応していません", true);
    return;
  }

  try {
    const result = await Notification.requestPermission();
    if (result === "granted") {
      toast("予定通知をONにしました");
      syncScheduleReminderWatcher();
    } else {
      toast("通知が許可されませんでした。ブラウザ設定を確認してください", true);
    }
    render();
  } catch {
    toast("通知許可を取得できませんでした", true);
  }
}

function fireScheduleReminder(schedule) {
  const item = scheduleReminderItem(schedule, Date.now());
  if (item) reminderCenter.alertOnce(item);
}

// Only the newest reminder owns title restoration; preserve the original page title.
let reminderTitleRestoreTimer = 0;
let reminderTitleBeforeFlash = "";
function flashReminderTitle(message) {
  if (reminderTitleRestoreTimer) clearTimeout(reminderTitleRestoreTimer);
  else reminderTitleBeforeFlash = document.title;
  document.title = `🔔 ${message}`;
  reminderTitleRestoreTimer = setTimeout(() => {
    reminderTitleRestoreTimer = 0;
    document.title = reminderTitleBeforeFlash || "Matoria";
  }, 15000);
}

function playReminderBeep() {
  try {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = 880;
    gain.gain.value = 0.04;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    setTimeout(() => {
      osc.stop();
      ctx.close();
    }, 180);
  } catch {}
}

const SCHEDULE_COPY_MAX = 200;
const SCHEDULE_COPY_LARGE_WARNING = 50;
let scheduleCopyOwnerRoom = ROOM_ID;

function scheduleCopyDateSerial(date) {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000;
}

function scheduleCopyNthWeekday(year, monthIndex, nth, weekday) {
  const lastDay = daysInMonth(new Date(year, monthIndex, 1));
  if (nth === "last") {
    const date = new Date(year, monthIndex, lastDay);
    while (date.getDay() !== weekday) date.setDate(date.getDate() - 1);
    return date;
  }
  const number = clampNumber(nth, 1, 5, 1);
  const first = new Date(year, monthIndex, 1);
  const offset = (weekday - first.getDay() + 7) % 7;
  const day = 1 + offset + (number - 1) * 7;
  return day <= lastDay ? new Date(year, monthIndex, day) : null;
}

function scheduleCopyLastWeekday(year, monthIndex) {
  const date = new Date(year, monthIndex, daysInMonth(new Date(year, monthIndex, 1)));
  while (date.getDay() === 0 || date.getDay() === 6) date.setDate(date.getDate() - 1);
  return date;
}

function buildScheduleCopyDates(source, config) {
  const result = { dates: [], truncated: false, error: "" };
  if (!source) {
    result.error = "コピー元の予定が見つかりません";
    return result;
  }

  if (config.method === "dates") {
    result.dates = [...new Set(config.selectedDates.filter(date => parseISODate(date)))].sort();
    if (!result.dates.length) result.error = "コピーする日付を追加してください";
    return result;
  }

  const start = parseISODate(config.startDate);
  if (!start) {
    result.error = "開始日を指定してください";
    return result;
  }
  start.setHours(0, 0, 0, 0);

  if (config.method === "once") {
    result.dates = [toISODate(start)];
    return result;
  }

  const end = config.endMode === "date" ? parseISODate(config.endDate) : null;
  if (config.endMode === "date") {
    if (!end) {
      result.error = "終了日を指定してください";
      return result;
    }
    end.setHours(0, 0, 0, 0);
    if (end < start) {
      result.error = "終了日は開始日以降にしてください";
      return result;
    }
  }

  if (config.method === "weekly" && !config.weekdays.length) {
    result.error = "曜日を1つ以上選択してください";
    return result;
  }

  const seen = new Set();
  const targetCount = config.endMode === "count" ? config.count : SCHEDULE_COPY_MAX + 1;
  const pushCandidate = candidate => {
    if (!candidate || Number.isNaN(candidate.getTime())) return false;
    candidate.setHours(0, 0, 0, 0);
    if (candidate < start) return false;
    if (end && candidate > end) return "stop";
    const iso = toISODate(candidate);
    if (!seen.has(iso)) {
      seen.add(iso);
      result.dates.push(iso);
    }
    if (result.dates.length > SCHEDULE_COPY_MAX) {
      result.truncated = true;
      result.dates = result.dates.slice(0, SCHEDULE_COPY_MAX);
      return "stop";
    }
    if (config.endMode === "count" && result.dates.length >= targetCount) return "stop";
    return false;
  };

  if (config.method === "daily") {
    let cursor = new Date(start);
    for (let guard = 0; guard < 100000; guard += 1) {
      if (pushCandidate(new Date(cursor)) === "stop") break;
      cursor = addDays(cursor, config.interval);
    }
  } else if (config.method === "weekdays") {
    let cursor = new Date(start);
    for (let guard = 0; guard < 100000; guard += 1) {
      if (cursor.getDay() >= 1 && cursor.getDay() <= 5) {
        if (pushCandidate(new Date(cursor)) === "stop") break;
      } else if (end && cursor > end) break;
      cursor = addDays(cursor, 1);
    }
  } else if (config.method === "weekly") {
    const anchorWeek = startOfWeekMonday(start);
    const weekdays = new Set(config.weekdays);
    let cursor = new Date(start);
    for (let guard = 0; guard < 100000; guard += 1) {
      if (end && cursor > end) break;
      const weekStart = startOfWeekMonday(cursor);
      const weekIndex = Math.floor((scheduleCopyDateSerial(weekStart) - scheduleCopyDateSerial(anchorWeek)) / 7);
      if (weekIndex >= 0 && weekIndex % config.interval === 0 && weekdays.has(cursor.getDay())) {
        if (pushCandidate(new Date(cursor)) === "stop") break;
      }
      cursor = addDays(cursor, 1);
    }
  } else if (["monthlyDay", "monthlyNth", "monthEnd", "lastWeekday"].includes(config.method)) {
    let monthCursor = new Date(start.getFullYear(), start.getMonth(), 1);
    for (let guard = 0; guard < 10000; guard += 1) {
      let candidate = null;
      const year = monthCursor.getFullYear();
      const month = monthCursor.getMonth();
      if (config.method === "monthlyDay") {
        const lastDay = daysInMonth(monthCursor);
        if (config.monthDay <= lastDay) candidate = new Date(year, month, config.monthDay);
      } else if (config.method === "monthlyNth") {
        candidate = scheduleCopyNthWeekday(year, month, config.nth, config.nthWeekday);
      } else if (config.method === "monthEnd") {
        candidate = new Date(year, month, daysInMonth(monthCursor));
      } else {
        candidate = scheduleCopyLastWeekday(year, month);
      }
      const outcome = pushCandidate(candidate);
      if (outcome === "stop") break;
      if (end && monthCursor > end) break;
      monthCursor = addMonths(monthCursor, config.interval);
    }
  } else if (config.method === "yearly") {
    const sourceStart = new Date(source.startAt);
    const month = sourceStart.getMonth();
    const day = sourceStart.getDate();
    let year = start.getFullYear();
    for (let guard = 0; guard < 1000; guard += 1) {
      const candidate = new Date(year, month, day);
      if (candidate.getMonth() === month && candidate.getDate() === day) {
        const outcome = pushCandidate(candidate);
        if (outcome === "stop") break;
      }
      if (end && candidate > end && year > end.getFullYear()) break;
      year += config.interval;
    }
  } else {
    result.error = "コピー方法を選択してください";
  }

  if (!result.error && !result.dates.length) result.error = "条件に該当する日付がありません";
  return result;
}

function scheduleCopyDraftForDate(source, isoDate, id, timestamp = Date.now(), seriesId = "") {
  const sourceStart = new Date(source.startAt);
  const sourceEnd = new Date(source.endAt);
  const day = parseISODate(isoDate);
  if (!day || Number.isNaN(sourceStart.getTime()) || Number.isNaN(sourceEnd.getTime())) return null;
  day.setHours(sourceStart.getHours(), sourceStart.getMinutes(), sourceStart.getSeconds(), sourceStart.getMilliseconds());
  const duration = Math.max(60000, sourceEnd.getTime() - sourceStart.getTime());
  const draft = normalizeSchedule({
    id,
    title: source.title,
    startAt: day.toISOString(),
    endAt: new Date(day.getTime() + duration).toISOString(),
    assignee: source.assignee,
    location: source.location,
    category: source.category,
    memo: source.memo,
    relatedTaskId: source.relatedTaskId,
    // New copies are grouped by this batch only; the source event remains
    // independent, even if it was itself part of another recurring series.
    recurrenceSeriesId: seriesId,
    recurrenceDate: seriesId ? isoDate : "",
    revision: 0,
    createdAt: timestamp,
    createdBy: getCurrentUser(),
    updatedAt: timestamp,
    updatedBy: getCurrentUser()
  });
  draft.lastChange = makeScheduleChangeInfo(null, draft);
  return draft;
}

function scheduleCopyConflicts(source, dates) {
  return dates.flatMap((isoDate, index) => {
    const draft = scheduleCopyDraftForDate(source, isoDate, `preview-copy-${index}`, Date.now());
    if (!draft) return [];
    return getScheduleConflicts(draft).map(conflict => ({ date: isoDate, conflict }));
  });
}

async function createScheduleBatch(source, dates, issuedIds = null) {
  const timestamp = Date.now();
  // Each batch gets a unique identity, never inferred from matching titles.
  // Single-occurrence copies remain ordinary independent schedules.
  const seriesId = dates.length > 1 ? "copy-" + generateScheduleId() : "";
  const items = dates.map((date, index) =>
    scheduleCopyDraftForDate(source, date, generateScheduleId(), timestamp + index, seriesId)).filter(Boolean)
    // Ids issued by the messaging server for a create-from-message keep their link.
    .map((item, index) => issuedIds ? { ...item, id: issuedIds[index] } : item);
  if (items.length !== dates.length) return { ok: false, error: "invalid-copy-date" };
  const affectedPaths = items.map(item => `${SHARED_PATH}/schedules/${item.id}`);

  const outcome = await executeWrite("schedule-copy", source.id, async () => {
    if (state.connectionMode === "local-only") {
      return transactionShared(root => {
        root.schedules ||= {};
        for (const item of items) {
          if (root.schedules[item.id]) throw new Error("conflict");
          root.schedules[item.id] = { ...item, revision: 1 };
        }
        return root;
      }, affectedPaths);
    }

    // Schedule synchronization is collection-scoped, so keep this atomic batch
    // transaction on the same schedules collection instead of the whole room.
    await get(state.schedulesRef);
    let conflict = false;
    const remote = await runTransaction(state.schedulesRef, current => {
      const schedules = current && typeof current === "object" ? { ...current } : {};
      try {
        for (const item of items) {
          if (schedules[item.id]) throw new Error("conflict");
          schedules[item.id] = { ...item, revision: 1 };
        }
        return schedules;
      } catch (error) {
        conflict = error.message === "conflict";
        return;
      }
    });
    if (!remote.committed) throw new Error(conflict ? "revision-or-relation-mismatch" : "transaction-aborted-or-invariant-failure");

    const committedSchedules = remote.snapshot?.val() || {};
    const snapshot = { schedules: committedSchedules };
    applyCommittedResult({ snapshot, affectedPaths, mutationKind: "schedule-copy" });
    return { committed: true, snapshot, snapshotScope: "root", affectedPaths, mutationKind: "schedule-copy" };
  });
  // The ids actually created, so callers can attach per-record metadata.
  return outcome?.ok ? { ...outcome, createdIds: items.map(item => item.id) } : outcome;
}

// The canonical schedule draft construction is shared between the existing form
// and the independent Palette NEXT editor. Never build a second schedule schema.
function buildScheduleDraftFromValuesV372(values, id, existing = null, revision = 0) {
  const start = new Date(values.startAt);
  const end = new Date(values.endAt);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()))
    return { error: "開始日時と終了日時を入力してください" };
  const title = String(values.title || "").trim();
  if (!title) return { error: "予定の件名を入力してください" };
  if (end <= start) return { error: "終了日時は開始日時より後にしてください" };
  const now = Date.now();
  return { schedule: normalizeSchedule({
    id, title, startAt: start.toISOString(), endAt: end.toISOString(),
    assignee: values.assignee,
    location: String(values.location || "").trim(),
    category: values.category,
    memo: String(values.memo || "").trim(),
    relatedTaskId: String(values.relatedTaskId || ""),
    // Editing a single occurrence keeps its existing independent-copy batch.
    recurrenceSeriesId: existing?.recurrenceSeriesId || "",
    recurrenceDate: existing?.recurrenceDate || "",
    revision,
    createdAt: existing?.createdAt || now, createdBy: existing?.createdBy || getCurrentUser(),
    updatedAt: now, updatedBy: getCurrentUser()
  }) };
}

function startOfWeekMonday(date) {
  const start = new Date(date);
  const day = start.getDay();
  const offset = day === 0 ? -6 : 1 - day;
  start.setDate(start.getDate() + offset);
  start.setHours(0,0,0,0);
  return start;
}

function scheduleLocalDate(schedule) {
  const date = new Date(schedule.startAt);
  return Number.isNaN(date.getTime()) ? "" : toISODate(date);
}

function getScheduleConflicts(schedule) {
  const start = new Date(schedule.startAt);
  const end = new Date(schedule.endAt);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return [];
  return state.schedules.filter(item => {
    if (item.id === schedule.id) return false;
    if (item.assignee !== schedule.assignee) return false;
    const otherStart = new Date(item.startAt);
    const otherEnd = new Date(item.endAt);
    if (Number.isNaN(otherStart.getTime()) || Number.isNaN(otherEnd.getTime())) return false;
    return start < otherEnd && end > otherStart;
  });
}

function formatScheduleDateTimeRange(schedule) {
  const start = new Date(schedule.startAt);
  const end = new Date(schedule.endAt);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return "";
  const lastDate = toISODate(end) === toISODate(start) ? "" : toISODate(end);
  if (isAllDaySchedule(schedule)) return `${toISODate(start)}${lastDate ? `〜${lastDate}` : ""} 終日`;
  return `${toISODate(start)} ${formatScheduleTime(schedule.startAt)}〜${lastDate ? `${lastDate} ` : ""}${formatScheduleTime(schedule.endAt)}`;
}

// 0時から23時59分までの予定は「終日」として扱う（判定は calendar-layout-core.js にそろえる）。
function isAllDaySchedule(schedule) {
  return Boolean(window.WorkBoardCalendarLayout?.period(schedule)?.allDay);
}

function normalizeSchedule(schedule) {
  const startAt = schedule.startAt && !Number.isNaN(new Date(schedule.startAt).getTime()) ? schedule.startAt : defaultScheduleStart();
  const endAt = schedule.endAt && !Number.isNaN(new Date(schedule.endAt).getTime()) ? schedule.endAt : defaultScheduleEnd();
  return {
    ...schedule,
    id: schedule.id || generateScheduleId(),
    title: String(schedule.title || "").trim() || "名称未設定の予定",
    startAt,
    endAt,
    assignee: normalizeUser(schedule.assignee || getCurrentUser()),
    location: String(schedule.location || "").trim(),
    category: state.categories.includes(schedule.category) ? schedule.category : (schedule.category || state.categories[0] || "その他"),
    memo: String(schedule.memo || "").trim(),
    relatedTaskId: String(schedule.relatedTaskId || ""),
    recurrenceSeriesId: String(schedule.recurrenceSeriesId || ""),
    recurrenceDate: validRecurrenceDate(schedule.recurrenceDate) ? String(schedule.recurrenceDate) : "",
    revision: normalizeRevision(schedule.revision),
    createdAt: finiteTimestamp(schedule.createdAt, 0),
    createdBy: schedule.createdBy || getCurrentUser(),
    updatedAt: finiteTimestamp(schedule.updatedAt, 0),
    updatedBy: schedule.updatedBy || getCurrentUser(),
    lastChange: normalizeActivityChange(schedule.lastChange)
  };
}

async function persistSchedule(schedule) {
  const expectedRevision = normalizeRevision(schedule.revision);
  return executeWrite('schedule', schedule.id, () => transactionRecord('schedules', schedule.id, expectedRevision, () => schedule));
}

async function deleteSchedule(id, expectedRevision = null) {
  const schedule = state.schedules.find(item => item.id === id);
  if (!schedule) return { ok: false, error: 'not-found' };
  const revision = expectedRevision === null ? normalizeRevision(schedule.revision) : expectedRevision;
  if (!Number.isSafeInteger(revision) || revision < 0
    || normalizeRevision(schedule.revision) !== revision) {
    const failure = { ok: false, error: 'revision-or-relation-mismatch' };
    showWriteFailure(failure, '予定を削除できませんでした。');
    return failure;
  }
  const result = await executeWrite('schedule-delete', id,
    () => transactionRecord('schedules', id, revision, () => null));
  if (!result.ok) {
    showWriteFailure(result, '予定を削除できませんでした。');
    return result;
  }
  toast("予定を削除しました");
  return result;
}

const originRecurringDeleteSelections = new Map();

function rawRecurringDeleteRoot() {
  const records = name => {
    const raw = state.deleteBaseRoot?.[name] || {};
    return Object.keys(raw).length ? { ...raw }
      : Object.fromEntries((state[name] || []).map(item => [item.id, item]));
  };
  return {
    tasks: records("tasks"),
    schedules: records("schedules"),
    knowledge: records("knowledge")
  };
}


async function confirmAndDeleteTask(id) {
  const item = state.tasks.find(task => task.id === id);
  if (!item) return { ok: false, error: "not-found" };
  const base = captureDeleteBase(id);
  if (isRecurringDeleteCandidate("task", item)) {
    // 繰り返しは series.preview-delete と series.delete で範囲を選んで消す。
    // ここで1件だけ消すと、続きの作成が止まることがある。
    toast("繰り返しの範囲を確認できませんでした。開き直してから、もう一度削除してください。", true);
    return { ok: false, error: "series-unavailable" };
  }
  const children = state.tasks.filter(task => task.parentId === id).map(task => task.id);
  const about = !children.length ? "" : item.parentId ? `\n下の${children.length}件は残り、1つ上のタスクの下へ移ります。` : `\n子タスク${children.length}件は削除されず、独立したタスクになります。`;
  if (!confirm(`「${item.title || id}」を削除しますか？関連予定の参照も解除されます。${about}\n${window.WorkBoardTrash.advice()}`)) {
    return { ok: false, error: "cancelled" };
  }
  const result = await requestTaskDelete(id, base);
  if (result?.ok && children.length) await projectStore.liftChildren(children, item.parentId || "");
  return result;
}

async function commitRecurringDelete(selection, scope) {
  const kind = selection.kind;
  const refForSeries = kind === "schedule" ? state.schedulesRef : state.sharedRef;
  const createNext = kind === "task" ? current => {
    const task = normalizeTask({ id: selection.selectedId, ...current });
    // A completed occurrence never creates a new child merely by being deleted.
    return isCompletedStatus(task.status) || task.nextRecurringTaskId
      ? null : nextRecurringChild(task);
  } : null;

  return executeWrite("recurring-delete", kind + ":" + selection.selectedId, async () => {
    let committedPlan = null;
    const compute = root => {
      const plan = planRecurringDelete(selection, scope, root, createNext);
      if (plan.action !== "commit") throw new Error("revision-or-relation-mismatch");
      committedPlan = plan;
      return plan;
    };
    const applyCommit = (snapshot, plan) => {
      const affectedPaths = plan.affectedPaths.map(path => `${SHARED_PATH}/${path}`);
      applyCommittedResult({
        snapshot,
        affectedPaths,
        mutationKind: kind === "task" ? "task-delete" : "schedule-delete-series"
      });
      return {
        committed: true, snapshot, snapshotScope: "root",
        affectedPaths, deletedIds: plan.deletedIds,
        createdTaskId: plan.createdTaskId, mutationKind: "recurring-delete"
      };
    };

    if (state.connectionMode === "local-only") {
      const plan = compute(rawRecurringDeleteRoot());
      return applyCommit(plan.nextRoot, plan);
    }
    // 控えがない状態から部屋を組み立てない。同時の変更を消したり、消えた繰り返しを作り直したりするため。
    let conflict = false;
    const tx = await transactWithWatch(refForSeries, current => {
      const raw = current && typeof current === "object" ? current : {};
      const root = kind === "schedule" ? { schedules: raw } : raw;
      try {
        const plan = compute(root);
        return kind === "schedule" ? plan.nextRoot.schedules : plan.nextRoot;
      } catch (error) {
        conflict = true;
        return;
      }
    });
    if (!tx.committed || !committedPlan) {
      throw new Error(conflict ? "revision-or-relation-mismatch" : "transaction-aborted-or-invariant-failure");
    }

    const snapshot = kind === "schedule"
      ? { schedules: tx.snapshot?.val() || {} }
      : tx.snapshot?.val() || {};
    const server = (await get(refForSeries)).val() || {};
    const source = kind === "schedule" ? server : server.tasks || {};
    if (committedPlan.deletedIds.some(id => source[id])) {
      throw new Error("delete-not-persisted");
    }
    if (committedPlan.createdTaskId && !server.tasks?.[committedPlan.createdTaskId]) {
      throw new Error("transaction-aborted-or-invariant-failure");
    }
    return applyCommit(snapshot, committedPlan);
  }, recurringDeleteTargets(selection, scope).map(id => ({ kind, id })));
}

function loadLocalSchedules() {
  try {
    state.schedules = JSON.parse(localStorage.getItem(schedulesKey()) || "[]").map(normalizeSchedule);
  } catch {
    state.schedules = [];
  }
  state.deleteBaseRoot.schedules = Object.fromEntries(state.schedules.map(item => [item.id, item]));
  render();
  syncScheduleReminderWatcher();
}

function generateScheduleId() {
  if (state.firebaseReady && state.dbApi && state.schedulesRef) return push(state.schedulesRef).key;
  return `schedule-${Date.now().toString(36)}-${Math.random().toString(36).slice(2,8)}`;
}

function defaultScheduleStart() {
  const d = new Date();
  d.setMinutes(0, 0, 0);
  d.setHours(d.getHours() + 1);
  return d.toISOString();
}

function defaultScheduleEnd() {
  const d = new Date(defaultScheduleStart());
  d.setHours(d.getHours() + 1);
  return d.toISOString();
}

function formatScheduleTime(value) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "--:--";
  return `${String(d.getHours()).padStart(2,"0")}:${String(d.getMinutes()).padStart(2,"0")}`;
}

// 選んだタスクを、1回の保存でまとめて完了にする。1件でも変わっていたら、どれも変えない。
async function completeTasks({ ids, expectedRevisions }) {
  const selected = ids.map(id => state.tasks.find(task => task.id === id)).filter(Boolean);
  if (selected.length !== ids.length) return { ok: false, error: 'not-found' };
  if (selected.some(task => normalizeRevision(task.revision) !== expectedRevisions[task.id]))
    return { ok: false, error: 'revision-or-relation-mismatch' };
  let records = Object.fromEntries(state.tasks.map(task => [task.id, task]));
  const existing = new Set(Object.keys(records)), tasks = {}, guard = {};
  for (const original of selected) {
    const task = cloneTask(original);
    task.status = COMPLETED_STATUS;
    task.completedFrom = completedFrom(original);
    task.completedAt = task.completedAt || Date.now();
    task.updatedAt = Date.now(); task.updatedBy = getCurrentUser();
    task.lastChange = makeTaskChangeInfo(original, task);
    task.history = appendHistory(task.history, '一括操作で完了しました。');
    try { records = applyTaskDraft(records, original, task).records; }
    catch { return { ok: false, error: 'revision-or-relation-mismatch' }; }
    tasks[original.id] = records[original.id];
    guard[original.id] = normalizeRevision(original.revision);
    // 繰り返しのタスクは、次の回も同じ1回の更新で作る。
    const nextId = records[original.id].nextRecurringTaskId;
    if (nextId && records[nextId] && !existing.has(nextId)) { tasks[nextId] = records[nextId]; guard[nextId] = -1; }
  }
  const result = await commitTaskSet('bulk', tasks, guard);
  if (!result.ok) {
    showWriteFailure(result, '一括操作は実行されませんでした。再読込して確認してください。');
    return result;
  }
  toast('一括操作を実行しました');
  render();
  return { ok: true };
}


function cloneTask(task) {
  return normalizeTask(JSON.parse(JSON.stringify(task)));
}

// Keep a configured deadline at the same day offset from the recurrence cycle.
// The cycle remains independent, and deadline-free tasks remain deadline-free.
function nextRecurringDeadline(parent, rule, repeatDate) {
  if (!parent?.dueDate) return "";
  const due = parseISODate(parent.dueDate);
  const cycle = parseISODate(rule.occurrenceDate || rule.anchorDate);
  const next = parseISODate(repeatDate);
  if (!due || !cycle || !next) return "";
  const dayOffset = scheduleCopyDateSerial(due) - scheduleCopyDateSerial(cycle);
  return toISODate(addDays(next, dayOffset));
}

function nextRecurringChild(parent) {
  if (!parent?.recurrence || parent.recurrence === "none") return null;
  const rule = normalizeRecurrenceRule(parent.recurrence, parent.recurrenceRule,
    parent.createdAt ? toISODate(new Date(parent.createdAt)) : todayISO());
  // Completing early must not duplicate a future occurrence. Completing late
  // skips past cycle dates rather than generating a misleading overdue task.
  const afterDate = rule.occurrenceDate && rule.occurrenceDate > todayISO()
    ? rule.occurrenceDate : todayISO();
  const repeatDate = getRecurringDates(parent.recurrence, rule, afterDate, 1)[0];
  if (!repeatDate) return null;
  const id = "rec-" + (rule.seriesId || parent.id) + "-" + repeatDate;
  const dueDate = nextRecurringDeadline(parent, rule, repeatDate);
  const now = Date.now();
  return {
    id,
    repeatDate,
    task: normalizeTask({
      ...parent,
      id,
      status: getDefaultOpenStatus(parent.projectId),
      dueDate,
      dueTime: dueDate ? String(parent.dueTime || "") : "",
      recurrenceRule: {
        ...rule,
        seriesId: rule.seriesId || parent.id,
        occurrenceDate: repeatDate,
        generatedCount: rule.generatedCount + 1
      },
      completedAt: 0, completedMemo: "", completedReason: "", notice: null,
      knowledgeId: "", pinned: false, comments: [], actual: 0,
      checklist: (parent.checklist || []).map(item => ({ text: item.text, done: false })),
      history: appendHistory([], "定期タスクとして「" + parent.title + "」から作成されました（繰り返し予定日：" + repeatDate + "）。"),
      createdBy: getCurrentUser(), createdAt: now, updatedBy: getCurrentUser(), updatedAt: now,
      nextRecurringTaskId: "", recurringParentId: parent.id
    })
  };
}

function applyTaskDraft(records, original, draft) {
  const current = records?.[original.id];
  if (!current || normalizeRevision(current.revision) !== normalizeRevision(original.revision)) throw new Error('conflict');
  const next = { ...(records || {}) };
  let saved = { ...draft, id: original.id, revision: normalizeRevision(current.revision) + 1 };
  const becameCompleted = !isCompletedStatus(original.status) && isCompletedStatus(saved.status);
  // Reopening and completing the same parent must never spawn another child.
  // The first successful child ID remains an idempotency marker.
  const recurring = becameCompleted && !current.nextRecurringTaskId
    ? nextRecurringChild(saved) : null;
  if (becameCompleted && !recurring && saved.recurrence !== "none" && !current.nextRecurringTaskId) {
    saved = {
      ...saved,
      history: appendHistory(saved.history,
        "繰り返し終了条件に達したか、これ以上の予定日がないため、次回タスクは作成されませんでした。")
    };
  }
  if (recurring) {
    const child = next[recurring.id];
    if (current.nextRecurringTaskId && current.nextRecurringTaskId !== recurring.id) throw new Error('conflict');
    if (child && (child.recurringParentId !== original.id ||
      (child.recurrenceRule?.occurrenceDate || child.dueDate) !== recurring.repeatDate)) throw new Error('conflict');
    if (!child) next[recurring.id] = { ...recurring.task, revision: 1, operationId: recurring.id };
    saved = {
      ...saved,
      recurrenceRule: {
        ...saved.recurrenceRule,
        generatedCount: recurring.task.recurrenceRule.generatedCount
      },
      nextRecurringTaskId: recurring.id,
      history: appendHistory(saved.history, `次回の定期タスクを作成しました（繰り返し予定日：${recurring.repeatDate}）。`)
    };
  }
  next[original.id] = saved;
  return { records: next, recurring };
}

async function commitTaskDraft(kind, original, draft) {
  let applied;
  try { applied = applyTaskDraft(Object.fromEntries(state.tasks.map(item => [item.id, item])), original, draft); }
  catch { return { ok: false, error: 'revision-or-relation-mismatch' }; }
  const base = normalizeRevision(original.revision), { records, recurring } = applied;
  // 変えたタスクだけを送る。タスク全体を読み替えて送ると、件数に比例して、全員の画面へ全件が送り直される。
  if (!recurring || state.tasks.some(item => item.id === recurring.id))
    return executeWrite(kind, original.id, () => transactionRecord('tasks', original.id, base, () => records[original.id]));
  // 繰り返しの次の回は、完了と同じ1回の更新で作る。
  return commitTaskSet(kind, { [original.id]: records[original.id], [recurring.id]: records[recurring.id] }, { [original.id]: base, [recurring.id]: -1 });
}

async function persistTask(task) {
  const expectedRevision = normalizeRevision(task.revision);
  return executeWrite('task', task.id, () => transactionRecord('tasks', task.id, expectedRevision, () => task));
}

// 状態の一覧は本人の設定、状態を使っているタスクは共有データ。まとめて保存する。
async function commitStatusAndTaskUpdates(kind, list, updates) {
  return executeWrite(kind, 'statuses', async () => {
    const changes = {}, tasks = {}, guard = { tasks: {}, statusSettings: state.statusSettings.revision };
    for (const [id, { original, draft }] of Object.entries(updates)) {
      const base = normalizeRevision(original.revision);
      tasks[id] = { ...draft, revision: base + 1 };
      guard.tasks[id] = base;
      changes[`${SHARED_PATH}/tasks/${id}`] = tasks[id];
    }
    changes[`${PERSONAL_PATH}/statusSettings`] = { list, revision: state.statusSettings.revision + 1 };
    const affectedPaths = Object.keys(changes);
    await commitGuardedUpdate(changes, guard);
    applyCommittedResult({ snapshot: { tasks }, affectedPaths, mutationKind: kind });
    return { committed: true, affectedPaths, mutationKind: kind };
  });
}

async function commitMetaAndTaskUpdates(kind, fields, updates) {
  const names = Object.keys(fields);
  const originals = Object.values(updates).map(item => item.original);
  return executeWrite(kind, names.sort().join(','), async () => {
    const apply = root => {
      const next = { ...(root || {}) };
      const meta = next.meta && typeof next.meta === 'object' ? next.meta : {};
      const revisions = meta._revisions && typeof meta._revisions === 'object' ? meta._revisions : {};
      for (const name of names) {
        if (normalizeRevision(revisions[name]) !== normalizeRevision(state.metaRevisions[name])) throw new Error('conflict');
      }
      const tasks = { ...(next.tasks || {}) };
      for (const original of originals) {
        const current = tasks[original.id];
        if (!current || normalizeRevision(current.revision) !== normalizeRevision(original.revision)) throw new Error('conflict');
        tasks[original.id] = { ...updates[original.id].draft, revision: normalizeRevision(current.revision) + 1 };
      }
      const nextRevisions = { ...revisions };
      names.forEach(name => { nextRevisions[name] = normalizeRevision(revisions[name]) + 1; });
      return { ...next, tasks, meta: { ...meta, ...fields, _revisions: nextRevisions } };
    };
    if (state.connectionMode === 'local-only') {
      const root = { tasks: Object.fromEntries(state.tasks.map(item => [item.id, item])), meta: { _revisions: state.metaRevisions } };
      const next = apply(root);
      const affectedPaths = [...originals.map(item => `${SHARED_PATH}/tasks/${item.id}`), ...names.map(name => `${SHARED_PATH}/meta/${name}`)];
      applyCommittedResult({ snapshot: next, affectedPaths, mutationKind: kind });
      applyCommittedMeta(next.meta);
      return { committed: true, snapshot: next, snapshotScope: 'root', affectedPaths, mutationKind: kind };
    }
    let conflict = false;
    const remote = await transactWithWatch(state.sharedRef, current => {
      try { return apply(current || {}); } catch (error) { conflict = error.message === 'conflict'; return; }
    });
    if (!remote.committed) throw new Error(conflict ? 'revision-or-relation-mismatch' : 'transaction-aborted-or-invariant-failure');
    const snapshot = remote.snapshot?.val() || {};
    const affectedPaths = [...originals.map(item => `${SHARED_PATH}/tasks/${item.id}`), ...names.map(name => `${SHARED_PATH}/meta/${name}`)];
    applyCommittedResult({ snapshot, affectedPaths, mutationKind: kind });
    applyCommittedMeta(snapshot.meta);
    return { committed: true, snapshot, snapshotScope: 'root', affectedPaths, mutationKind: kind };
  });
}

function captureDeleteBase(id) {
  const hasRawTask = Object.prototype.hasOwnProperty.call(state.deleteBaseRoot.tasks || {}, id);
  const root = hasRawTask ? state.deleteBaseRoot : {
    tasks: Object.fromEntries(state.tasks.map(item => [item.id, item])),
    schedules: Object.fromEntries(state.schedules.map(item => [item.id, item])),
    knowledge: Object.fromEntries(state.knowledge.map(item => [item.id, item]))
  };
  const base = captureDeleteBaseFromProtocol(id, root);
  return base.task ? base : null;
}

function applyLatestDeleteRoot(id, root) {
  // A conflict read is evidence for this task only.  Collection listeners own
  // normal whole-collection synchronization; never replace them from a
  // failed-delete path.
  applyDeleteSyncAction({
    type: 'apply-delete-target',
    roomId: ROOM_ID,
    snapshot: root,
    affectedPaths: [`${SHARED_PATH}/tasks/${id}`]
  });
}

function applyAlreadyDeletedTask(id, root) {
  applyDeleteSyncAction({
    type: 'apply-already-deleted',
    roomId: ROOM_ID,
    snapshot: root,
    affectedPaths: [`${SHARED_PATH}/tasks/${id}`]
  }, { refreshDetail: true });
}


async function readCurrentDeleteTarget() {
  if (state.connectionMode !== 'remote-online' || !get || !state.sharedRef) throw new Error('network-or-read-failure');
  try { return (await get(state.sharedRef)).val() || {}; }
  catch (error) {
    const code = String(error?.code || '').toLowerCase();
    throw new Error(code.includes('permission') ? 'permission-denied' : 'network-or-read-failure');
  }
}


function deleteAffectedPaths(affectedPaths = []) {
  return affectedPaths.map(path => `${SHARED_PATH}/${path}`);
}

function beginDeleteController(id) {
  const existing = state.deleteControllers.get(id);
  if (existing && ['initial-confirmed', 'refreshing', 'reconfirming'].includes(existing.state)) return null;
  const controller = { taskId: id, state: 'initial-confirmed', retryCount: 0 };
  state.deleteControllers.set(id, controller);
  return controller;
}

function finishDeleteController(controller, terminalState) {
  controller.state = terminalState;
  state.deleteControllers.set(controller.taskId, controller);
}

// Firebase abort is intentionally represented as data.  The transaction callback
// never throws and never updates UI/cache/localStorage; those effects occur only
// after a committed snapshot or a separately classified terminal outcome.
async function transactionDeleteRoom(base) {
  const runPlan = root => planDeleteMutation(base, root && typeof root === 'object' ? root : {});
  if (state.connectionMode === 'local-only') {
    const root = {
      tasks: Object.fromEntries(state.tasks.map(item => [item.id, item])),
      schedules: Object.fromEntries(state.schedules.map(item => [item.id, item])),
      knowledge: Object.fromEntries(state.knowledge.map(item => [item.id, item]))
    };
    const plan = runPlan(root);
    if (plan.action !== 'commit') return plan;
    const affectedPaths = deleteAffectedPaths(plan.affectedPaths);
    applyCommittedResult({ snapshot: plan.nextRoot, affectedPaths, mutationKind: 'task-delete' });
    return { action: 'commit', kind: 'committed', committed: true, snapshot: plan.nextRoot, affectedPaths, cleanupWarnings: [] };
  }

  // Ver.143: parent roomRef is not subscribed as a whole. Therefore a room
  // transaction callback can initially receive an incomplete/null local cache.
  // Never classify that first callback as "already deleted". Read the current
  // server room first, then delete the task child with local events disabled.
  const latestRoot = await readCurrentDeleteTarget();
  const plan = runPlan(latestRoot);
  if (plan.action !== 'commit') return plan;

  const taskPath = `${SHARED_PATH}/tasks/${base.id}`;
  const taskRef = ref(state.db, taskPath);
  let taskChanged = false;
  let alreadyAbsentDuringTransaction = false;
  const remote = await runTransaction(taskRef, current => {
    if (!current) {
      alreadyAbsentDuringTransaction = true;
      return null;
    }
    const descriptor = captureDeleteBaseFromProtocol(base.id, { tasks: { [base.id]: current } }).task;
    if (!descriptor
      || descriptor.projection !== base.task?.projection
      || descriptor.revision !== normalizeRevision(base.task?.revision)) {
      taskChanged = true;
      return;
    }
    return null;
  }, { applyLocally: false });

  if (!remote.committed && !alreadyAbsentDuringTransaction) {
    const currentRoot = await readCurrentDeleteTarget();
    const classification = classifyDeleteConflictProtocol(base, currentRoot);
    return {
      action: 'abort',
      kind: classification.kind || (taskChanged ? 'remote-content-changed' : 'transaction-aborted-or-invariant-failure'),
      changes: classification.changes || ['task'],
      latestRoot: currentRoot
    };
  }

  // A successful transaction result is not enough for this bug class. Confirm
  // the child is truly absent from Firebase before changing UI/cache state.
  const taskAfterDelete = await get(taskRef);
  if (taskAfterDelete.exists()) {
    const currentRoot = await readCurrentDeleteTarget();
    const classification = classifyDeleteConflictProtocol(base, currentRoot);
    return {
      action: 'abort',
      kind: classification.kind === 'ready-to-delete' ? 'delete-not-persisted' : classification.kind,
      changes: classification.changes?.length ? classification.changes : ['task'],
      latestRoot: currentRoot
    };
  }

  // The target task is authoritatively absent. Related records are cleaned on
  // their own child refs so concurrent unrelated edits are never overwritten.
  const cleanupRoot = await readCurrentDeleteTarget();
  const scheduleIds = new Set([
    ...(base.schedules || []).map(item => item.id),
    ...Object.entries(cleanupRoot.schedules || {})
      .filter(([, schedule]) => schedule?.relatedTaskId === base.id)
      .map(([id]) => id)
  ]);
  const knowledgeIds = new Set([
    ...(base.knowledge || []).map(item => item.id),
    ...Object.entries(cleanupRoot.knowledge || {})
      .filter(([, item]) => item?.taskId === base.id)
      .map(([id]) => id)
  ]);

  const cleanupErrors = [];
  for (const scheduleId of scheduleIds) {
    const path = `${SHARED_PATH}/schedules/${scheduleId}`;
    try {
      await runTransaction(ref(state.db, path), current => {
        if (!current || current.relatedTaskId !== base.id) return current;
        return {
          ...current,
          relatedTaskId: '',
          updatedAt: Date.now(),
          updatedBy: getCurrentUser(),
          revision: normalizeRevision(current.revision) + 1
        };
      }, { applyLocally: false });
    } catch (error) {
      console.warn(`Related schedule cleanup failed: ${scheduleId}`, error);
      cleanupErrors.push(path);
    }
  }

  for (const knowledgeId of knowledgeIds) {
    const path = `${SHARED_PATH}/knowledge/${knowledgeId}`;
    try {
      await runTransaction(ref(state.db, path), current => {
        if (!current || current.taskId !== base.id) return current;
        return null;
      }, { applyLocally: false });
    } catch (error) {
      console.warn(`Related knowledge cleanup failed: ${knowledgeId}`, error);
      cleanupErrors.push(path);
    }
  }

  const finalRoot = await readCurrentDeleteTarget();
  if (finalRoot.tasks?.[base.id]) {
    return {
      action: 'abort',
      kind: 'delete-not-persisted',
      changes: ['task'],
      latestRoot: finalRoot
    };
  }

  const stillLinkedSchedules = Object.entries(finalRoot.schedules || {})
    .filter(([, schedule]) => schedule?.relatedTaskId === base.id)
    .map(([id]) => `${SHARED_PATH}/schedules/${id}`);
  const stillLinkedKnowledge = Object.entries(finalRoot.knowledge || {})
    .filter(([, item]) => item?.taskId === base.id)
    .map(([id]) => `${SHARED_PATH}/knowledge/${id}`);
  const cleanupWarnings = [...new Set([...cleanupErrors, ...stillLinkedSchedules, ...stillLinkedKnowledge])];

  const relativeAffectedPaths = [`tasks/${base.id}`];
  for (const scheduleId of scheduleIds) {
    const current = finalRoot.schedules?.[scheduleId];
    if (!current || current.relatedTaskId !== base.id) relativeAffectedPaths.push(`schedules/${scheduleId}`);
  }
  for (const knowledgeId of knowledgeIds) {
    const current = finalRoot.knowledge?.[knowledgeId];
    if (!current || current.taskId !== base.id) relativeAffectedPaths.push(`knowledge/${knowledgeId}`);
  }
  const affectedPaths = deleteAffectedPaths([...new Set(relativeAffectedPaths)]);

  // Only a server-verified deletion may enter the local deletion barrier.
  applyCommittedResult({ snapshot: finalRoot, affectedPaths, mutationKind: 'task-delete' });
  return {
    action: 'commit',
    kind: 'committed',
    committed: true,
    snapshot: finalRoot,
    affectedPaths,
    cleanupWarnings
  };
}

async function deleteTaskV134(id, base, options = {}) {
  const controller = beginDeleteController(id);
  if (!controller) return { ok: false, error: 'in-flight', affectedPaths: [] };
  const result = await executeWrite('task-delete', id, async () => {
    let attempt = await transactionDeleteRoom(base);
    if (attempt.committed) return attempt;

    if (attempt.kind === 'stale-local-state') {
      controller.state = 'refreshing';
      controller.retryCount = 1;
      const refreshed = captureDeleteBaseFromProtocol(id, attempt.latestRoot);
      if (!refreshed.task) attempt = { action: 'abort', kind: 'already-deleted', latestRoot: attempt.latestRoot, changes: ['task'] };
      else {
        controller.state = 'reconfirming';
        attempt = await transactionDeleteRoom(refreshed);
      }
    }

    if (attempt.committed) return { ...attempt, retried: controller.retryCount === 1 };
    if (attempt.kind === 'already-deleted') {
      applyAlreadyDeletedTask(id, attempt.latestRoot || {});
      return { alreadyDeleted: true, affectedPaths: [`${SHARED_PATH}/tasks/${id}`] };
    }
    return {
      ok: false,
      error: attempt.kind || 'transaction-aborted-or-invariant-failure',
      changes: attempt.changes || [],
      latestRoot: attempt.latestRoot || null,
      affectedPaths: []
    };
  });

  if (!result.ok) {
    finishDeleteController(controller, 'failed');
    if (result.error === 'remote-content-changed') return result;
    if (!options.silent) showWriteFailure(result, '削除できませんでした。');
    return result;
  }
  finishDeleteController(controller, result.alreadyDeleted ? 'already-deleted' : 'committed');
  if (result.alreadyDeleted) {
    if (!options.silent) toast('すでに削除されています。最新状態を確認してください。', true);
    return result;
  }
  if (!options.silent) toast('削除しました。');
  return result;
}

async function deleteTask(id, options = {}) {
  const base = options.base || captureDeleteBase(id);
  if (!base) return { ok: false, error: 'not-found' };
  return deleteTaskV134(id, base, options);
}

async function requestTaskDelete(id, base, options = {}) {
  const result = await deleteTask(id, { ...options, base: base || captureDeleteBase(id), silent: true });
  if (result?.error === 'remote-content-changed') {
    // 他の人の変更を画面へ写してから知らせる。消すかどうかは、新しい内容を見て選び直してもらう。
    applyLatestDeleteRoot(id, result.latestRoot || {});
    render();
    showWriteFailure(result);
    return result;
  }
  if (!result?.ok) {
    showWriteFailure(result, '削除できませんでした。');
    return result;
  }
  if (result.cleanupWarnings?.length) {
    toast('タスク本体は削除しましたが、関連情報の解除に失敗した項目があります。再読込後に関連予定を確認してください。', true);
  } else if (!result.alreadyDeleted) {
    toast('削除しました。');
  }
  return result;
}

// 完了を取り消すときは、完了にする前の状態へ戻す。覚えていないか、もう選べない状態なら、最初の状態にする。
function statusBeforeDone(task) {
  const before = task?.completedFrom;
  return before && !isCompletedStatus(before) && taskStatusList(task.projectId).includes(before) ? before : getDefaultOpenStatus(task?.projectId);
}

async function changeStatus(id, status) {
  const task = state.tasks.find(t => t.id === id);
  if (!task) return { ok: false, error: 'not-found' };
  status = normalizeStatus(status);
  const draft = cloneTask(task);
  const beforeStatus = draft.status;
  draft.status = status;
  draft.updatedAt = Date.now();
  draft.updatedBy = getCurrentUser();
  if (isCompletedStatus(status)) {
    draft.completedAt = draft.completedAt || Date.now();
    draft.completedFrom = completedFrom(task);
  } else {
    draft.completedAt = 0;
    draft.completedMemo = "";
    draft.completedReason = "";
    draft.completedFrom = "";
  }
  draft.lastChange = makeActivityChange("状態変更", [`状態: ${beforeStatus} → ${status}`], {
    historyText: `状態を「${beforeStatus}」から「${status}」へ変更しました。`
  });
  draft.history = appendHistory(draft.history, draft.lastChange.historyText);
  const result = await commitTaskDraft('task-status', task, draft);
  if (!result.ok) return showWriteFailure(result, '状態を変更できませんでした。');
  return result;
}

// 書式は本文とは別に持つ。本文と合わない書式は捨て、本文だけを残す。
function textFormat(text, value) {
  const model = window.WorkBoardNoteTextFormatV671;
  if (!model || !value || typeof value !== 'object') return null;
  const source = String(value.text || '');
  if (source === text) return model.envelope(text, value.runs || []);
  // 保存時に前後の空白を取り除いた分だけ、書式の位置をずらす。
  return source.trim() === text ? model.retarget(source, text, value) : null;
}

// お知らせする相手は、いまこのボードを使っている人だけ。自分には知らせない。
function noticeRecipients(names) {
  const chosen = new Set((Array.isArray(names) ? names : []).map(String));
  return state.users.filter(name => name !== getCurrentUser() && chosen.has(name));
}
function noticeOf(names) {
  const to = noticeRecipients(names);
  return to.length ? { id: generateId(), to } : null;
}

// コメントと一緒に変える項目を、下書きのタスクへ反映する。変わった項目だけを返す。
function applyCommentChanges(draft, values, original) {
  const next = {
    status: values.status === undefined ? original.status : String(values.status),
    assignee: values.assignee === undefined ? original.assignee : String(values.assignee),
    dueDate: values.dueDate === undefined ? original.dueDate : String(values.dueDate || ''),
    dueTime: values.dueTime === undefined ? original.dueTime : String(values.dueTime || '')
  };
  if (!next.dueDate) next.dueTime = '';
  const date = next.dueDate ? parseISODate(next.dueDate) : null;
  if (!taskStatusList(original.projectId).concat(original.status).includes(next.status)
    || !getAssigneeOptions().concat(original.assignee).includes(next.assignee)
    || (next.dueDate && !(/^\d{4}-\d{2}-\d{2}$/.test(next.dueDate) && date && toISODate(date) === next.dueDate))
    || (next.dueTime && !/^\d{2}:\d{2}$/.test(next.dueTime))) return null;
  const changes = [];
  const add = (label, from, to) => { if (from !== to) changes.push({ label, from: from || 'なし', to: to || 'なし' }); };
  const due = value => [value.dueDate, value.dueTime].filter(Boolean).join(' ');
  add('状態', original.status, next.status);
  add('担当', original.assignee, next.assignee);
  add('期限', due(original), due(next));
  Object.assign(draft, next);
  if (isCompletedStatus(next.status)) Object.assign(draft, { completedAt: draft.completedAt || Date.now(), completedFrom: completedFrom(original) });
  else Object.assign(draft, { completedAt: 0, completedMemo: '', completedReason: '', completedFrom: '' });
  return changes;
}

// コメントと、状態・担当・期限の変更は、必ず1回の保存にまとめる。どちらか片方だけが残ることはない。
async function addComment(id, text, type = "作業メモ", options = {}) {
  const task = state.tasks.find(t => t.id === id);
  if (!task) return { ok: false, error: 'not-found' };
  const body = String(text || '').trim();
  const replyTo = String(options?.replyTo || '').trim().slice(0, 120);
  if (replyTo && !(task.comments || []).some(comment => String(comment?.id || '') === replyTo)) {
    const failure = { ok: false, error: 'revision-or-relation-mismatch' };
    showWriteFailure(failure, `${type}を保存できませんでした。`);
    return failure;
  }
  const draft = cloneTask(task);
  const comment = { id: generateId(), author: getCurrentUser(), type, text: body, createdAt: Date.now() };
  if (replyTo) comment.replyTo = replyTo;
  const format = textFormat(body, options?.format), notify = noticeRecipients(options?.notify);
  if (format) comment.format = format;
  if (notify.length) comment.notify = notify;
  const changes = options?.changes ? applyCommentChanges(draft, options.changes, task) : [];
  if (!changes) return { ok: false, error: 'invalid-input' };
  if (changes.length) comment.changes = changes;
  draft.comments = [...(draft.comments || []), comment];
  const summary = changes.map(item => `${item.label}: ${item.from} → ${item.to}`);
  draft.history = appendHistory(draft.history, `${type}を追加しました${summary.length ? `（${summary.join('、')}）` : ''}。`);
  // 返信だけなら相手へのお知らせで足りるので、ボード全体の更新としては扱わない。
  if (!replyTo || changes.length) {
    draft.lastChange = makeActivityChange(`${type}追加`, [...summary, `${type}: ${shortText(body, 48)}`],
      summary.length ? {} : { summary: `${type}が追加されました` });
    draft.updatedAt = Date.now();
    draft.updatedBy = getCurrentUser();
  }
  // 状態が変わるときは、定期タスクの次回分も同じ保存で作る。
  const result = session.canEdit === false ? await appendCommentOnly(task, comment) : draft.status !== task.status ? await commitTaskDraft('task-comment', task, draft) : await persistTask(draft);
  if (!result.ok) showWriteFailure(result, `${type}を保存できませんでした。`);
  return result.ok ? { ...result, commentId: comment.id } : result;
}

// 登録だけできる人は、タスクのほかの内容に触れず、コメントを1件足すことだけができる。
// 版も1つ進めるので、同時に編集していた人の保存が、このコメントを消すことはない。
async function appendCommentOnly(task, comment) {
  const path = `${SHARED_PATH}/tasks/${task.id}`, revision = normalizeRevision(task.revision);
  return executeWrite('task', task.id, async () => {
    const keys = Object.keys((await state.dbApi.get(ref(state.db, `${path}/comments`))).val() || {}).filter(key => /^\d+$/.test(key)).map(Number);
    const position = String(Math.max(-1, ...keys) + 1);
    try { await update(ref(state.db), { [`${path}/comments/${position}`]: comment, [`${path}/lastComment`]: position, [`${path}/revision`]: revision + 1 }); }
    catch (error) { throw /permission/i.test(`${error?.code || ''} ${error?.message || ''}`) ? new Error('revision-or-relation-mismatch') : error; }
    return { committed: true, affectedPaths: [path] };
  });
}

// 直すのは本人だけ。消すのは本人と管理者。返信が付いていても、返信は残す。
async function changeComment(command) {
  const task = state.tasks.find(item => item.id === String(command.id || ''));
  const comment = task?.comments.find(item => item.id && item.id === String(command.commentId || ''));
  if (!comment || comment.deletedAt) return { ok: false, error: 'not-found' };
  const removing = command.type === 'comment.delete', mine = comment.author === getCurrentUser();
  if (session.canEdit === false || !(mine || (removing && session.role === 'admin'))) return { ok: false, error: 'permission-denied' };
  const text = String(command.text || '').trim();
  if (!removing && (!text || text.length > 6000)) return { ok: false, error: 'invalid-input' };
  // 開いてから別の人や別の端末で直されていたら、黙って上書きしない。
  if (!removing && Number(command.editedAt || 0) !== Number(comment.editedAt || 0)) return { ok: false, error: 'revision-or-relation-mismatch' };
  const draft = cloneTask(task), target = draft.comments.find(item => item.id === comment.id);
  const legacy = String(target.text || '').match(/^\[\[wb-reply:([A-Za-z0-9_-]{1,120})\]\]/);
  if (legacy && !target.replyTo) target.replyTo = legacy[1];
  delete target.format;
  if (removing) {
    Object.assign(target, { text: '', deletedAt: Date.now(), deletedBy: getCurrentUser() });
    delete target.reactions; delete target.notify;
  } else {
    const format = textFormat(text, command.format);
    Object.assign(target, { text, editedAt: Date.now(), ...(format ? { format } : {}) });
  }
  draft.history = appendHistory(draft.history, removing ? 'コメントを削除しました。' : 'コメントを編集しました。');
  const result = removing ? await window.WorkBoardAudit.around('delete.comment', auditTaskTarget(task.id), () => persistTask(draft), { refused: { ok: false, error: 'audit-failed' } }) : await persistTask(draft);
  if (!result.ok) showWriteFailure(result, `コメントを${removing ? '削除' : '編集'}できませんでした。`);
  return result;
}

function loadLocalKnowledge() {
  try {
    state.knowledge = JSON.parse(localStorage.getItem(knowledgeKey()) || "[]").map(normalizeKnowledge);
  } catch {
    state.knowledge = [];
  }
  state.deleteBaseRoot.knowledge = Object.fromEntries(state.knowledge.map(item => [item.id, item]));
  render();
}

function loadLocalTasks() {
  try {
    state.tasks = JSON.parse(localStorage.getItem(tasksKey()) || "[]").map(normalizeTask);
  } catch {
    state.tasks = [];
  }
  state.deleteBaseRoot.tasks = Object.fromEntries(state.tasks.map(item => [item.id, item]));
  render();
}


function getGroupAssignee() {
  return sanitizeUser(state.roomName || "");
}

function isGroupAssignee(value) {
  const group = getGroupAssignee();
  return Boolean(group && normalizeText(value) === normalizeText(group));
}

function isCurrentUserOrGroupAssignee(value) {
  return normalizeText(value) === normalizeText(getCurrentUser()) || isGroupAssignee(value);
}

function getAssigneeOptions() {
  const result = [...state.users];
  const group = getGroupAssignee();
  if (group && !result.some(user => normalizeText(user) === normalizeText(group))) {
    result.unshift(group);
  }
  return result;
}

function loadUsers() {
  try {
    const list = JSON.parse(localStorage.getItem(usersKey()) || "null");
    if (Array.isArray(list)) return uniqueUsers(list);
  } catch {}
  return [...DEFAULT_USERS];
}

function loadUserColors() {
  try {
    const saved = JSON.parse(localStorage.getItem(colorsKey()) || "{}");
    return { ...DEFAULT_COLORS, ...saved };
  } catch {
    return { ...DEFAULT_COLORS };
  }
}

function uniqueUsers(list) {
  const result = [];
  for (const item of Array.isArray(list) ? list : []) {
    const name = sanitizeUser(item);
    if (name && !result.includes(name)) result.push(name);
  }
  return result.length ? result : [...DEFAULT_USERS];
}

function sanitizeUser(value) {
  return String(value || "").normalize("NFKC").replace(/\s+/g, "").slice(0, 12);
}
function normalizeUser(value) {
  const raw = sanitizeUser(value);
  const group = typeof state !== "undefined" ? getGroupAssignee() : "";
  if (group && normalizeText(raw) === normalizeText(group)) return group;
  return state.users.find(u => normalizeText(u) === normalizeText(raw)) || raw || state.users[0] || DEFAULT_USERS[0];
}
function getCurrentUser() {
  return normalizeUser(state.currentUser || localStorage.getItem("systemTaskUser") || state.users[0]);
}


function reorderValues(list, source, target) {
  const next = [...list];
  const from = next.indexOf(source);
  const to = next.indexOf(target);
  if (from < 0 || to < 0 || from === to) return null;

  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

async function reorderUsers(source, target) {
  const next = reorderValues(state.users, source, target);
  if (!next) return;

  const previous = [...state.users];
  state.users = uniqueUsers(next);
  const result = await saveUserSettings(true);
  if (!result?.ok) { state.users = previous; remember(usersKey(), JSON.stringify(previous)); return showWriteFailure(result, 'ユーザーの順番を保存できませんでした。'); }
  render();
  toast("ユーザーの順番を変更しました");
  return result;
}

async function reorderStatuses(source, target) {
  const next = reorderValues(getStatusList(), source, target);
  if (!next) return;

  const previous = [...state.statuses];
  state.statuses = uniqueStatuses(next);
  const result = await saveStatusSettings();
  if (!result?.ok) { state.statuses = previous; remember(statusesKey(), JSON.stringify(previous)); return showWriteFailure(result, '状態の順番を保存できませんでした。'); }
  render();
  toast("状態の順番を変更しました");
  return result;
}

async function reorderCategories(source, target) {
  const next = reorderValues(state.categories, source, target);
  if (!next) return;

  const previous = [...state.categories];
  state.categories = uniqueCategories(next);
  const result = await saveCategorySettings(true);
  if (!result?.ok) { state.categories = previous; remember(categoriesKey(), JSON.stringify(previous)); return showWriteFailure(result, '分類の順番を保存できませんでした。'); }
  render();
  toast("分類の順番を変更しました");
  return result;
}

async function addUser(rawName, color) {
  const name = sanitizeUser(rawName);
  if (!name) return toast("ユーザー名を入力してください", true);
  if (state.users.some(u => normalizeText(u) === normalizeText(name))) return toast("同じユーザーが既にあります", true);
  const previousUsers = [...state.users]; const previousColors = { ...state.userColors };
  state.users = [...state.users, name];
  state.userColors = { ...state.userColors, [name]: color || "#7c5cff" };
  setUsers(state.users,{persist:false});
  const result = await saveUserSettings(true);
  if (!result?.ok) { state.users = previousUsers; state.userColors = previousColors; remember(usersKey(), JSON.stringify(previousUsers)); remember(colorsKey(), JSON.stringify(previousColors)); return showWriteFailure(result, 'ユーザーを追加できませんでした。'); }
  return result;
}

async function deleteUser(name) {
  if (state.users.length <= 1) return;
  const target = sanitizeUser(name);
  if (target === getCurrentUser() || session.uidFor?.(target)) {
    return toast('ログインして使っている人は削除できません。先に「メンバー管理」で利用を停止してください。', true);
  }
  if (!confirm(`${target}を削除しますか？既存タスクの担当者名は残ります。`)) return;
  const previousUsers = [...state.users]; const previousColors = { ...state.userColors };
  state.users = state.users.filter(u => u !== target);
  delete state.userColors[target];
  const result = await saveUserSettings(true);
  if (!result?.ok) { state.users = previousUsers; state.userColors = previousColors; remember(usersKey(), JSON.stringify(previousUsers)); remember(colorsKey(), JSON.stringify(previousColors)); return showWriteFailure(result, 'ユーザーを削除できませんでした。'); }
  render();
  return result;
}

function setUsers(users, options = {}) {
  state.users = uniqueUsers(users);
  remember(usersKey(), JSON.stringify(state.users));
  if (options.persist !== false) saveUserSettings(true);
  if (!options.silent) render();
}

function setUserColors(colors, options = {}) {
  const safeColors = Object.fromEntries(Object.entries(colors || {}).filter(([name, color]) => sanitizeUser(name) && isSafeColor(color)));
  state.userColors = { ...state.userColors, ...safeColors };
  remember(colorsKey(), JSON.stringify(state.userColors));
  if (options.persist !== false) saveUserSettings(true);
  if (!options.silent) render();
}

function isSafeColor(value) {
  const color = String(value || '').trim();
  return /^#[0-9a-fA-F]{3,8}$/.test(color) || /^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\)$/.test(color);
}

async function saveUserSettings(remote = true) {
  remember(usersKey(), JSON.stringify(state.users));
  remember(colorsKey(), JSON.stringify(state.userColors));
  if (remote) return persistMetaFields({ users: state.users, userColors: state.userColors, usersUpdatedAt: Date.now() });
}

function statusesKey(user = null) {
  const safeUser = sanitizeStatusOwner(user || localStorage.getItem("systemTaskUser") || state?.currentUser || "");
  return `system-task-statuses:${ROOM_ID}:${safeUser || "default"}`;
}
function sanitizeStatusOwner(value) {
  return String(value || "").normalize("NFKC").replace(/\s+/g, "").slice(0, 12);
}
function sanitizeStatus(value) {
  if (typeof value !== "string") return "";
  return value.normalize("NFKC").replace(/[\u0000-\u001F\u007F-\u009F]/g, "").trim().slice(0, 20);
}
function uniqueStatuses(list) {
  const result = [];
  for (const item of Array.isArray(list) ? list : []) {
    const name = sanitizeStatus(item);
    if (name && !result.includes(name)) result.push(name);
  }
  if (!result.length) result.push(...DEFAULT_STATUSES);
  if (!result.includes(COMPLETED_STATUS)) result.push(COMPLETED_STATUS);
  return result;
}
function normalizeStatusSettings(value) {
  return {
    list: Array.isArray(value?.list) ? uniqueStatuses(value.list) : null,
    revision: normalizeRevision(value?.revision)
  };
}
function loadStatuses() {
  const current = sanitizeStatusOwner(localStorage.getItem("systemTaskUser") || "");
  try {
    const list = JSON.parse(localStorage.getItem(statusesKey(current)) || "null");
    if (Array.isArray(list)) return uniqueStatuses(list);
  } catch {}

  try {
    const legacy = JSON.parse(localStorage.getItem(`system-task-statuses:${ROOM_ID}`) || "null");
    if (Array.isArray(legacy)) return uniqueStatuses(legacy);
  } catch {}

  return [...DEFAULT_STATUSES];
}
function getTaskStatusesNotIn(list, tasks) {
  const result = [];
  for (const task of tasks) {
    const name = sanitizeStatus(task.status);
    if (name && !list.includes(name) && !result.includes(name)) result.push(name);
  }
  return result;
}
function getStatusList(options = {}) {
  const base = uniqueStatuses(state.statuses?.length ? state.statuses : DEFAULT_STATUSES);
  if (options.includeTaskOnly === false) return base;

  const taskOnly = getTaskStatusesNotIn(base, options.tasks || state.tasks || []);
  if (!taskOnly.length) return base;

  const withoutComplete = base.filter(status => !isCompletedStatus(status));
  const complete = base.find(isCompletedStatus) || COMPLETED_STATUS;
  return uniqueStatuses([...withoutComplete, ...taskOnly, complete]);
}
// 自分の状態の一覧を持つプロジェクトなら、その一覧。持たないとき、プロジェクトの無いときは null。
function ownStatusesOf(projectId) {
  return projectId ? window.WorkBoardProjectCore.statusNames(projectStore.find(projectId)) : null;
}
// 共通の状態。自分の一覧を持つプロジェクトのタスクだけが使う状態は、ここには混ぜない。
function commonStatusList() {
  return getStatusList({ tasks: (state.tasks || []).filter(task => !ownStatusesOf(task.projectId)) });
}
const taskStatusList = projectId => ownStatusesOf(projectId) || commonStatusList();
function syncCurrentUserStatuses() {
  state.statuses = state.statusSettings.list || state.sharedStatuses || loadStatuses();
  remember(statusesKey(), JSON.stringify(state.statuses));
}
function isCompletedStatus(status) {
  return normalizeText(status) === normalizeText(COMPLETED_STATUS);
}
function isProtectedDeleteStatus(status) {
  return DEFAULT_STATUSES.some(item => normalizeText(item) === normalizeText(status));
}
function getDefaultOpenStatus(projectId = '') {
  return ownStatusesOf(projectId)?.[0] || getStatusList({ includeTaskOnly: false }).find(status => !isCompletedStatus(status)) || "未着手";
}
function normalizeStatus(value) {
  const raw = sanitizeStatus(value);
  if (!raw) return getDefaultOpenStatus();
  // 受信のたびに全タスクで呼ばれる。状態の一覧をその都度作ると件数の2乗の時間がかかるため、見つかった所で止める。
  const key = normalizeText(raw), same = status => normalizeText(status) === key;
  return getStatusList({ includeTaskOnly: false }).find(same)
    || sanitizeStatus((state.tasks || []).find(task => same(sanitizeStatus(task.status)))?.status) || raw;
}
async function addStatus(rawName) {
  const name = sanitizeStatus(rawName);
  if (!name) return toast("状態名を入力してください", true);
  if (getStatusList({ includeTaskOnly: false }).some(status => normalizeText(status) === normalizeText(name))) return toast("同じ状態が既にあります", true);
  const previous = [...state.statuses];
  const completeIndex = state.statuses.findIndex(isCompletedStatus);
  if (completeIndex >= 0) state.statuses.splice(completeIndex, 0, name);
  else state.statuses.push(name);
  const result = await saveStatusSettings();
  if (!result?.ok) { state.statuses = previous; remember(statusesKey(), JSON.stringify(previous)); return showWriteFailure(result, '状態を追加できませんでした。'); }
  render();
  toast("状態を追加しました");
  return result;
}
async function renameStatus(oldName, newValue) {
  const next = sanitizeStatus(newValue);
  if (!next) return toast("状態名を入力してください", true);
  if (isCompletedStatus(oldName)) return toast("完了は名称変更できません", true);
  if (next !== oldName && getStatusList({ includeTaskOnly: false }).some(status => normalizeText(status) === normalizeText(next))) return toast("同じ状態が既にあります", true);
  const nextStatuses = getStatusList({ includeTaskOnly: false }).map(status => status === oldName ? next : status);
  const updates = Object.fromEntries(state.tasks.filter(task => task.status === oldName && !ownStatusesOf(task.projectId)).map(original => {
    const draft = cloneTask(original); draft.status = next; draft.updatedAt = Date.now(); draft.updatedBy = getCurrentUser();
    return [original.id, { original, draft }];
  }));
  const result = await commitStatusAndTaskUpdates('status-rename', nextStatuses, updates);
  if (!result.ok) return showWriteFailure(result, '状態名を更新できませんでした。');
  state.statuses = nextStatuses;
  remember(statusesKey(), JSON.stringify(state.statuses));
  render();
  toast("状態を更新しました");
  return result;
}
async function deleteStatus(name) {
  if (isProtectedDeleteStatus(name)) {
    const message = isCompletedStatus(name) ? "完了は削除できません" : `${name}は基本状態のため削除できません`;
    return toast(message, true);
  }
  const statuses = getStatusList({ includeTaskOnly: false });
  if (statuses.length <= 1) return;
  const usedBy = state.tasks.filter(task => task.status === name && !ownStatusesOf(task.projectId)), used = usedBy.length > 0;
  const fallback = getDefaultOpenStatus() === name
    ? (statuses.find(status => status !== name && !isCompletedStatus(status)) || COMPLETED_STATUS)
    : getDefaultOpenStatus();
  const message = used
    ? `${name}を削除しますか？\nこの状態を使っているタスクは「${fallback}」に変更されます。`
    : `${name}を削除しますか？`;
  if (!confirm(message)) return;
  const nextStatuses = statuses.filter(status => status !== name);
  const updates = Object.fromEntries(usedBy.map(original => {
    const draft = cloneTask(original); draft.status = fallback; draft.updatedAt = Date.now(); draft.updatedBy = getCurrentUser();
    return [original.id, { original, draft }];
  }));
  const result = await commitStatusAndTaskUpdates('status-delete', nextStatuses, updates);
  if (!result.ok) return showWriteFailure(result, '状態を削除できませんでした。');
  state.statuses = nextStatuses;
  remember(statusesKey(), JSON.stringify(state.statuses));
  render();
  toast("状態を削除しました");
  return result;
}
async function saveStatusSettings() {
  state.statuses = uniqueStatuses(state.statuses);
  remember(statusesKey(), JSON.stringify(state.statuses));
  return executeWrite('status-settings', 'own', async () => {
    const affectedPaths = [`${PERSONAL_PATH}/statusSettings`];
    if (state.connectionMode === 'local-only') return { committed: true, affectedPaths };
    const base = state.statusSettings.revision, list = [...state.statuses];
    const result = await runTransaction(state.statusSettingsRef, current =>
      normalizeRevision(current?.revision) === base ? { list, revision: base + 1 } : undefined);
    if (!result.committed) throw new Error('revision-or-relation-mismatch');
    return { committed: true, affectedPaths };
  });
}


function categoriesKey() {
  return `system-task-categories:${ROOM_ID}`;
}
function categoryStylesKey() {
  return `system-task-category-styles:${ROOM_ID}`;
}
function loadCategoryStyles() {
  try { return window.WorkBoardProjectCore.normalizeCategoryStyles(JSON.parse(localStorage.getItem(categoryStylesKey()) || '[]')); }
  catch { return []; }
}
function setCategoryStyles(styles) {
  state.categoryStyles = window.WorkBoardProjectCore.normalizeCategoryStyles(styles);
  remember(categoryStylesKey(), JSON.stringify(state.categoryStyles));
}
// 担当者ごとの、1週間に使える時間。
function weekHoursKey() {
  return `system-task-week-hours:${ROOM_ID}`;
}
function loadWeekHours() {
  try { return window.WorkBoardProjectCore.normalizeWeekHours(JSON.parse(localStorage.getItem(weekHoursKey()) || '[]')); }
  catch { return []; }
}
function setWeekHours(values) {
  state.weekHours = window.WorkBoardProjectCore.normalizeWeekHours(values);
  remember(weekHoursKey(), JSON.stringify(state.weekHours));
}
// お知らせの相手をまとめたグループ。
function peopleGroupsKey() {
  return `system-task-people-groups:${ROOM_ID}`;
}
function loadPeopleGroups() {
  try { return window.WorkBoardProjectCore.normalizePeopleGroups(JSON.parse(localStorage.getItem(peopleGroupsKey()) || '[]')); }
  catch { return []; }
}
function setPeopleGroups(values) {
  state.peopleGroups = window.WorkBoardProjectCore.normalizePeopleGroups(values);
  remember(peopleGroupsKey(), JSON.stringify(state.peopleGroups));
}
// 分類の名前を変える・消すとき、色とテンプレートも同じ保存で合わせる。無いときは書き込みの対象に含めない。
function categoryStyleFields(name, next = '') {
  if (!state.categoryStyles.some(item => item.name === name)) return {};
  const others = state.categoryStyles.filter(item => item.name !== next || next === name);
  return { categoryStyles: next ? others.map(item => item.name === name ? { ...item, name: next } : item) : others.filter(item => item.name !== name) };
}
function sanitizeCategory(value) {
  return String(value || "").normalize("NFKC").trim().slice(0, 20);
}
function uniqueCategories(list) {
  const result = [];
  for (const item of Array.isArray(list) ? list : []) {
    const name = sanitizeCategory(item);
    if (name && !result.includes(name)) result.push(name);
  }
  return result.length ? result : [...DEFAULT_CATEGORIES];
}
function loadCategories() {
  try {
    const list = JSON.parse(localStorage.getItem(categoriesKey()) || "null");
    if (Array.isArray(list)) return uniqueCategories(list);
  } catch {}
  return [...DEFAULT_CATEGORIES];
}
function normalizeCategory(value) {
  const raw = sanitizeCategory(value);
  if (!raw) return state.categories[0] || "その他";
  const exact = state.categories.find(c => normalizeText(c) === normalizeText(raw));
  return exact || raw;
}


async function addCategory(rawName) {
  const name = sanitizeCategory(rawName);
  if (!name) return toast("分類名を入力してください", true);
  if (state.categories.some(c => normalizeText(c) === normalizeText(name))) return toast("同じ分類が既にあります", true);
  const previous = [...state.categories];
  state.categories = [...state.categories, name];
  const result = await saveCategorySettings(true);
  if (!result?.ok) { state.categories = previous; remember(categoriesKey(), JSON.stringify(previous)); return showWriteFailure(result, '分類を追加できませんでした。'); }
  render();
  return result;
}
// テンプレートが使う分類のうち、まだ無いものだけをまとめて足す。
async function addCategories(names) {
  const missing = uniqueCategories(names).filter(name => !state.categories.some(item => normalizeText(item) === normalizeText(name)));
  if (!missing.length) return { ok: true };
  const previous = [...state.categories];
  setCategories([...previous, ...missing], { persist: false, silent: true });
  const result = await saveCategorySettings(true);
  if (!result?.ok) setCategories(previous, { persist: false, silent: true });
  return result;
}
async function renameCategory(oldName, newValue) {
  const next = sanitizeCategory(newValue);
  if (!next) return toast("分類名を入力してください", true);
  if (next !== oldName && state.categories.some(c => normalizeText(c) === normalizeText(next))) return toast("同じ分類が既にあります", true);
  const nextCategories = state.categories.map(c => c === oldName ? next : c);
  const updates = Object.fromEntries(state.tasks.filter(task => task.category === oldName).map(original => {
    const draft = cloneTask(original); draft.category = next; draft.updatedAt = Date.now(); draft.updatedBy = getCurrentUser();
    return [original.id, { original, draft }];
  }));
  const styleFields = categoryStyleFields(oldName, next);
  const result = await commitMetaAndTaskUpdates('category-rename', { categories: nextCategories, categoriesUpdatedAt: Date.now(), ...styleFields }, updates);
  if (!result.ok) return showWriteFailure(result, '分類名を更新できませんでした。');
  if (styleFields.categoryStyles) setCategoryStyles(styleFields.categoryStyles);
  state.categories = nextCategories; remember(categoriesKey(), JSON.stringify(state.categories));
  render();
  toast("分類を更新しました");
  return result;
}
async function deleteCategory(name) {
  if (state.categories.length <= 1) return;
  const used = state.tasks.some(t => t.category === name);
  const message = used
    ? `${name}を削除しますか？\nこの分類を使っているタスクは「その他」に変更されます。`
    : `${name}を削除しますか？`;
  if (!confirm(message)) return;
  const nextCategories = state.categories.filter(c => c !== name);
  const fallback = nextCategories.includes("その他") ? "その他" : nextCategories[0];
  const updates = Object.fromEntries(state.tasks.filter(task => task.category === name).map(original => {
    const draft = cloneTask(original); draft.category = fallback; draft.updatedAt = Date.now(); draft.updatedBy = getCurrentUser();
    return [original.id, { original, draft }];
  }));
  const styleFields = categoryStyleFields(name);
  const result = await commitMetaAndTaskUpdates('category-delete', { categories: nextCategories, categoriesUpdatedAt: Date.now(), ...styleFields }, updates);
  if (!result.ok) return showWriteFailure(result, '分類を削除できませんでした。');
  if (styleFields.categoryStyles) setCategoryStyles(styleFields.categoryStyles);
  state.categories = nextCategories; remember(categoriesKey(), JSON.stringify(state.categories));
  render();
  toast("分類を削除しました");
  return result;
}
function setCategories(categories, options = {}) {
  state.categories = uniqueCategories(categories);
  remember(categoriesKey(), JSON.stringify(state.categories));
  if (options.persist !== false) saveCategorySettings(true);
  if (!options.silent) render();
}
async function saveCategorySettings(remote = true) {
  remember(categoriesKey(), JSON.stringify(state.categories));
  if (remote) return persistMetaFields({ categories: state.categories, categoriesUpdatedAt: Date.now() });
}


function splitTags(value) {
  if (Array.isArray(value)) return value.map(String).map(s => s.trim()).filter(Boolean);
  return String(value || "").split(/[,\n、]/).map(s => s.trim()).filter(Boolean);
}

function taskTemplatesKey() {
  return `system-task-templates:${ROOM_ID}`;
}

function sanitizeTemplate(value) {
  return String(value || "").normalize("NFKC").trim();
}

function normalizeTemplate(template) {
  const id = sanitizeTemplate(template?.id) || generateTemplateId();
  return {
    id,
    name: sanitizeTemplate(template?.name).slice(0, 30) || "名称未設定",
    title: sanitizeTemplate(template?.title).slice(0, 80) || sanitizeTemplate(template?.name).slice(0, 80) || "新しいタスク",
    priority: ["緊急", "高", "中", "低"].includes(template?.priority) ? template.priority : "中",
    category: sanitizeTemplate(template?.category).slice(0, 20) || "その他",
    tags: Array.isArray(template?.tags) ? template.tags.join(", ") : String(template?.tags || ""),
    description: String(template?.description || ""),
    checklist: Array.isArray(template?.checklist)
      ? template.checklist.map(item => typeof item === "string" ? item : item?.text).filter(Boolean).join("\n")
      : String(template?.checklist || "")
  };
}

function uniqueTemplates(list) {
  const result = [];
  const seen = new Set();
  for (const item of Array.isArray(list) ? list : []) {
    const template = normalizeTemplate(item);
    if (!seen.has(template.id)) {
      seen.add(template.id);
      result.push(template);
    }
  }
  return result.length ? result : DEFAULT_TASK_TEMPLATES.map(normalizeTemplate);
}

function loadTaskTemplates() {
  try {
    const saved = JSON.parse(localStorage.getItem(taskTemplatesKey()) || "null");
    if (Array.isArray(saved)) return uniqueTemplates(saved);
  } catch {}
  return DEFAULT_TASK_TEMPLATES.map(normalizeTemplate);
}

function setTaskTemplates(templates, options = {}) {
  state.taskTemplates = uniqueTemplates(templates);
  remember(taskTemplatesKey(), JSON.stringify(state.taskTemplates));
  if (options.persist !== false) saveTemplateSettings(true);
  if (!options.silent) render();
}

async function saveTemplateSettings(remote = true) {
  remember(taskTemplatesKey(), JSON.stringify(state.taskTemplates));
  if (remote) return persistMetaFields({ taskTemplates: state.taskTemplates, taskTemplatesUpdatedAt: Date.now() });
}

function generateTemplateId() {
  return `template-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}


function normalizeChecklist(value) {
  if (!Array.isArray(value)) return [];
  return value
    .map(item => typeof item === "string" ? { text: item, done: false } : { text: String(item?.text || "").trim(), done: Boolean(item?.done) })
    .filter(item => item.text);
}


function normalizeActivityChange(change) {
  if (!change || typeof change !== "object") {
    return { label: "", summary: "", details: [] };
  }
  const details = Array.isArray(change.details)
    ? change.details.map(item => String(item || "").trim()).filter(Boolean).slice(0, 6)
    : [];
  return {
    label: String(change.label || "").trim().slice(0, 18),
    summary: String(change.summary || "").trim().slice(0, 140),
    details
  };
}

function shortText(value, length = 42) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  return text.length > length ? `${text.slice(0, length)}…` : text;
}

function formatDueForChange(task) {
  if (!task?.dueDate) return "期限なし";
  return `${task.dueDate}${task.dueTime ? ` ${task.dueTime}` : ""}`;
}

function makeActivityChange(label, details = [], options = {}) {
  const cleanDetails = (Array.isArray(details) ? details : [details])
    .map(item => String(item || "").trim())
    .filter(Boolean)
    .slice(0, 6);
  const summary = options.summary || cleanDetails.slice(0, 2).join(" / ") || label;
  return {
    label,
    summary,
    details: cleanDetails,
    historyText: options.historyText || `${label}：${cleanDetails.join("、") || summary}`
  };
}

function makeTaskChangeInfo(before, after) {
  if (!before) {
    return makeActivityChange("新規タスク", [
      `担当: ${after.assignee}`,
      `状態: ${after.status}`,
      `優先度: ${after.priority}`,
      `期限: ${formatDueForChange(after)}`
    ], { summary: [after.assignee, after.status, after.priority, formatDueForChange(after)].filter(Boolean).join(" / "), historyText: "タスクを作成しました。" });
  }

  const details = [];
  const labels = [];

  if (before.dueDate !== after.dueDate || before.dueTime !== after.dueTime) {
    labels.push("期限変更");
    details.push(`期限: ${formatDueForChange(before)} → ${formatDueForChange(after)}`);
  }
  if (before.assignee !== after.assignee) {
    labels.push("担当変更");
    details.push(`担当: ${before.assignee} → ${after.assignee}`);
  }
  if (before.status !== after.status) {
    labels.push("状態変更");
    details.push(`状態: ${before.status} → ${after.status}`);
  }
  if (before.priority !== after.priority) {
    labels.push("優先度変更");
    details.push(`優先度: ${before.priority} → ${after.priority}`);
  }
  if (before.title !== after.title) {
    labels.push("件名変更");
    details.push(`件名: ${shortText(before.title, 24)} → ${shortText(after.title, 24)}`);
  }
  if (before.category !== after.category) {
    labels.push("分類変更");
    details.push(`分類: ${before.category} → ${after.category}`);
  }
  if (before.requester !== after.requester) {
    labels.push("依頼元変更");
    details.push(`依頼元: ${before.requester || "未入力"} → ${after.requester || "未入力"}`);
  }
  if (JSON.stringify(before.tags || []) !== JSON.stringify(after.tags || [])) {
    labels.push("タグ変更");
    details.push("タグを変更");
  }
  if (before.description !== after.description) {
    labels.push("内容更新");
    details.push("内容・メモを更新");
  }
  if (JSON.stringify(before.checklist || []) !== JSON.stringify(after.checklist || [])) {
    labels.push("チェックリスト更新");
    details.push("チェックリストを更新");
  }
  if (before.recurrence !== after.recurrence || JSON.stringify(before.recurrenceRule || {}) !== JSON.stringify(after.recurrenceRule || {})) {
    labels.push("繰り返し変更");
    details.push(`繰り返し: ${describeRecurrence(before)}（${describeRecurrenceEnd(before)}） → ${describeRecurrence(after)}（${describeRecurrenceEnd(after)}）`);
  }
  if (Boolean(before.pinned) !== Boolean(after.pinned)) {
    labels.push("固定変更");
    details.push(after.pinned ? "固定表示を有効化" : "固定表示を解除");
  }

  if (!details.length) {
    return makeActivityChange("保存", ["変更なしで保存"], { historyText: "タスクを保存しました。" });
  }

  const priority = ["期限変更", "担当変更", "状態変更", "優先度変更", "件名変更", "分類変更", "内容更新", "チェックリスト更新", "繰り返し変更", "固定変更"];
  const label = priority.find(item => labels.includes(item)) || labels[0] || "更新";
  return makeActivityChange(label, details, {
    historyText: `タスクを編集しました（${details.join("、")}）。`
  });
}

function makeScheduleChangeInfo(before, after) {
  if (!before) {
    return makeActivityChange("新規予定", [
      `日時: ${formatScheduleDateTimeRange(after)}`,
      `担当: ${after.assignee}`,
      after.location ? `場所: ${after.location}` : ""
    ], { summary: [formatScheduleDateTimeRange(after), after.assignee, after.location].filter(Boolean).join(" / ") });
  }

  const details = [];
  const labels = [];

  if (before.startAt !== after.startAt || before.endAt !== after.endAt) {
    labels.push("日時変更");
    details.push(`日時: ${formatScheduleDateTimeRange(before)} → ${formatScheduleDateTimeRange(after)}`);
  }
  if (before.assignee !== after.assignee) {
    labels.push("担当変更");
    details.push(`担当: ${before.assignee} → ${after.assignee}`);
  }
  if (before.location !== after.location) {
    labels.push("場所変更");
    details.push(`場所: ${before.location || "未入力"} → ${after.location || "未入力"}`);
  }
  if (before.title !== after.title) {
    labels.push("件名変更");
    details.push(`件名: ${shortText(before.title, 24)} → ${shortText(after.title, 24)}`);
  }
  if (before.category !== after.category) {
    labels.push("分類変更");
    details.push(`分類: ${before.category} → ${after.category}`);
  }
  if (before.relatedTaskId !== after.relatedTaskId) {
    labels.push("関連タスク変更");
    details.push("関連タスクを変更");
  }
  if (before.memo !== after.memo) {
    labels.push("メモ更新");
    details.push("メモを更新");
  }

  if (!details.length) {
    return makeActivityChange("保存", ["変更なしで保存"], { historyText: "予定を保存しました。" });
  }

  const priority = ["日時変更", "担当変更", "場所変更", "件名変更", "分類変更", "関連タスク変更", "メモ更新"];
  const label = priority.find(item => labels.includes(item)) || labels[0] || "予定更新";
  return makeActivityChange(label, details, {
    historyText: `予定を編集しました（${details.join("、")}）。`
  });
}

function latestActivitySummary(item, fallback = "更新内容を確認してください") {
  const change = normalizeActivityChange(item?.lastChange);
  if (change.summary) return change.summary;
  const history = Array.isArray(item?.history) ? item.history : [];
  const latest = history.length ? history[history.length - 1]?.text : "";
  return latest ? shortText(latest, 90) : fallback;
}

function appendHistory(history, text) {
  const message = String(text || "").trim();
  if (!message) return Array.isArray(history) ? history : [];
  return [...(Array.isArray(history) ? history : []), {
    id: generateId(),
    author: getCurrentUser(),
    text: message,
    createdAt: Date.now()
  }].slice(-80);
}

function summarizeTaskChanges(before, after) {
  const changes = [];
  if (before.title !== after.title) changes.push("件名");
  if (before.assignee !== after.assignee) changes.push(`担当者を「${before.assignee}」から「${after.assignee}」へ変更`);
  if (before.status !== after.status) changes.push(`状態を「${before.status}」から「${after.status}」へ変更`);
  if (before.priority !== after.priority) changes.push(`優先度を「${before.priority}」から「${after.priority}」へ変更`);
  if (before.category !== after.category) changes.push(`分類を「${before.category}」から「${after.category}」へ変更`);
  if (before.dueDate !== after.dueDate || before.dueTime !== after.dueTime) changes.push("期限");
  if (before.recurrence !== after.recurrence || JSON.stringify(before.recurrenceRule || {}) !== JSON.stringify(after.recurrenceRule || {})) changes.push(`繰り返しを「${describeRecurrence(before)}（${describeRecurrenceEnd(before)}）」から「${describeRecurrence(after)}（${describeRecurrenceEnd(after)}）」へ変更`);
  if (before.description !== after.description) changes.push("内容・メモ");
  if (JSON.stringify(before.checklist || []) !== JSON.stringify(after.checklist || [])) changes.push("チェックリスト");
  if (Boolean(before.pinned) !== Boolean(after.pinned)) changes.push(after.pinned ? "固定表示を有効化" : "固定表示を解除");
  if (!changes.length) return "タスクを保存しました。";
  return `タスクを編集しました（${changes.join("、")}）。`;
}


function validateTaskRecurrenceValues(recurrence, rule, isNew) {
  if (recurrence === "none") return "";
  if (recurrence === "dates") {
    if (!rule.selectedDates.length) return "作成する日付を1件以上追加してください。";
    if (isNew && !rule.selectedDates.some(date => date > todayISO())) {
      return "明日以降の作成日を指定してください。";
    }
    return "";
  }
  if (rule.endMode === "count") {
    const value = Number(rule.count);
    if (!Number.isInteger(value) || value < 1 || value > SCHEDULE_COPY_MAX) {
      return "自動作成する件数は1〜200の範囲で指定してください。";
    }
  }
  if (rule.endMode === "date") {
    const endDate = rule.endDate || "";
    if (!validRecurrenceDate(endDate)) return "繰り返しの終了日を指定してください。";
    if (endDate < rule.anchorDate) return "終了日は繰り返し開始日以降にしてください。";
  }
  return "";
}

// Calendar-edit semantics. Display code never
// resets a series counter merely because its termination condition changed.
function taskRecurrenceRuleFromValues(recurrence, rule, existing, existingId) {
  const anchorDate = rule.anchorDate;
  const selectedDates = rule.selectedDates || [];
  const previous = normalizeRecurrenceRule(recurrence, existing?.recurrenceRule || {},
    existing?.recurrenceRule?.anchorDate || anchorDate);
  // End-mode/count edits do not reset the cycle or previously generated count.
  // Changing the actual calendar cadence starts a new independent series.
  const sameSettings = Boolean(existing) && normalizeRecurrence(existing.recurrence) === recurrence
    && ["interval", "nth", "weekday", "monthDay", "anchorDate"].every(key => String(previous[key]) === String(rule[key]))
    && JSON.stringify([...(previous.weekdays || [])].sort()) === JSON.stringify([...rule.weekdays].sort())
    && JSON.stringify(previous.selectedDates || []) === JSON.stringify(selectedDates);
  return normalizeRecurrenceRule(recurrence, {
    ...rule,
    occurrenceDate: sameSettings ? previous.occurrenceDate : "",
    seriesId: sameSettings ? previous.seriesId || existingId : existingId,
    generatedCount: sameSettings ? previous.generatedCount : 0
  }, anchorDate);
}

function describeRecurrence(task) {
  const recurrence = normalizeRecurrence(task?.recurrence || "none");
  if (recurrence === "none") return "なし";
  const rule = normalizeRecurrenceRule(recurrence, task?.recurrenceRule || {}, todayISO());
  const anchor = parseISODate(rule.anchorDate) || startOfToday();
  const interval = rule.interval || 1;
  const weekdays = ["日", "月", "火", "水", "木", "金", "土"];
  if (recurrence === "dates") return "指定日（" + rule.selectedDates.length + "件）";
  if (recurrence === "daily") return interval > 1 ? interval + "日ごと" : "毎日";
  if (recurrence === "weekdays") return "平日（月〜金）";
  if (recurrence === "weekly") return (interval > 1 ? interval + "週ごと " : "毎週 ") +
    (rule.weekdays || [anchor.getDay()]).map(day => weekdays[day]).join("・") + "曜";
  if (recurrence === "monthlyDay") return (interval > 1 ? interval + "か月ごと " : "毎月 ") + rule.monthDay + "日";
  if (recurrence === "monthlyNth") return (interval > 1 ? interval + "か月ごと " : "毎月 ") +
    (rule.nth === "last" ? "最終" : "第" + rule.nth) + weekdays[rule.weekday] + "曜日";
  if (recurrence === "monthEnd") return (interval > 1 ? interval + "か月ごと " : "毎月 ") + "月末";
  if (recurrence === "lastWeekday") return (interval > 1 ? interval + "か月ごと " : "毎月 ") + "最終平日";
  if (recurrence === "yearly") return (interval > 1 ? interval + "年ごと " : "毎年 ") +
    (anchor.getMonth() + 1) + "/" + anchor.getDate();
  return "定期";
}

function describeRecurrenceEnd(task) {
  const recurrence = normalizeRecurrence(task?.recurrence || "none");
  if (recurrence === "none") return "なし";
  const rule = normalizeRecurrenceRule(recurrence, task?.recurrenceRule || {}, todayISO());
  if (recurrence === "dates") return "指定日 " + rule.selectedDates.length + "件で終了";
  if (rule.endMode === "count") return "自動作成 " + rule.count +
    "件まで（作成済み " + rule.generatedCount + "件）";
  if (rule.endMode === "date") return rule.endDate + " まで";
  return "無期限（終了条件なし）";
}

// Reuse the existing calendar planner while preserving the original cycle
// phase, even when a repeated task is completed ahead of time or late.
function getRecurringDates(recurrence, rule = {}, afterDate = todayISO(), count = 1) {
  const method = normalizeRecurrence(recurrence);
  if (method === "none") return [];
  const normalized = normalizeRecurrenceRule(method, rule, todayISO());
  const after = parseISODate(afterDate) || startOfToday();
  // Both preview and completion use this one limiter. A finite series must
  // never generate beyond its committed count or the specified last date.
  if (normalized.endMode === "date" && !validRecurrenceDate(normalized.endDate)) return [];
  const remaining = normalized.endMode === "count"
    ? Math.max(0, normalized.count - normalized.generatedCount) : SCHEDULE_COPY_MAX;
  const requested = Math.min(clampNumber(count, 1, 20, 1), remaining);
  if (!requested) return [];
  if (method === "dates") {
    return normalized.selectedDates
      .filter(date => date > toISODate(after) && (normalized.endMode !== "date" || date <= normalized.endDate))
      .slice(0, requested);
  }
  const anchor = parseISODate(normalized.anchorDate);
  if (!anchor) return [];
  const lowerBound = new Date(Math.max(anchor.getTime(), addDays(after, 1).getTime()));
  let start = lowerBound;
  const interval = normalized.interval;
  if (method === "daily") {
    const days = Math.max(0, scheduleCopyDateSerial(lowerBound) - scheduleCopyDateSerial(anchor));
    start = addDays(anchor, Math.ceil(days / interval) * interval);
  } else if (method === "weekly") {
    const anchorWeek = startOfWeekMonday(anchor);
    const lowerWeek = startOfWeekMonday(lowerBound);
    const weeks = Math.max(0, Math.round((scheduleCopyDateSerial(lowerWeek) - scheduleCopyDateSerial(anchorWeek)) / 7));
    const alignedWeek = addDays(anchorWeek, Math.ceil(weeks / interval) * interval * 7);
    start = alignedWeek > lowerBound ? alignedWeek : lowerBound;
  } else if (["monthlyDay", "monthlyNth", "monthEnd", "lastWeekday"].includes(method)) {
    const months = Math.max(0, (lowerBound.getFullYear() - anchor.getFullYear()) * 12
      + lowerBound.getMonth() - anchor.getMonth());
    const alignedMonth = new Date(anchor.getFullYear(), anchor.getMonth() + Math.ceil(months / interval) * interval, 1);
    start = alignedMonth > lowerBound ? alignedMonth : lowerBound;
  } else if (method === "yearly") {
    const years = Math.max(0, lowerBound.getFullYear() - anchor.getFullYear());
    const alignedYear = new Date(anchor.getFullYear() + Math.ceil(years / interval) * interval, 0, 1);
    start = alignedYear > lowerBound ? alignedYear : lowerBound;
  }
  const plan = buildScheduleCopyDates({ startAt: normalized.anchorDate + "T12:00:00" }, {
    method,
    startDate: toISODate(start),
    interval,
    weekdays: normalized.weekdays,
    monthDay: normalized.monthDay,
    nth: normalized.nth,
    nthWeekday: normalized.weekday,
    endMode: "count",
    count: requested,
    selectedDates: []
  });
  if (plan.error) return [];
  return normalized.endMode === "date"
    ? plan.dates.filter(date => date <= normalized.endDate) : plan.dates;
}

function isDueToday(task) {
  if (!task.dueDate || isCompletedStatus(task.status)) return false;
  return toDate(task.dueDate).getTime() === startOfToday().getTime();
}


function parseChecklist(value, existing = []) {
  const existingByText = new Map(existing.map(item => [normalizeText(item.text), item]));
  return String(value || "").split("\n").map(line => line.trim()).filter(Boolean).map(text => {
    const done = /^\[x\]\s*/i.test(text);
    const clean = text.replace(/^\[(x| )\]\s*/i, "").trim();
    const old = existingByText.get(normalizeText(clean));
    return { id: old?.id || generateId(), text: clean, done: done || Boolean(old?.done) };
  });
}

function isOverdue(task) {
  if (!task.dueDate || isCompletedStatus(task.status)) return false;
  return toDate(task.dueDate) < startOfToday();
}
function smartScore(task) {
  const today = startOfToday();
  const taskDueDate = task.dueDate ? toDate(task.dueDate) : null;

  // おすすめ順：
  // 1. 固定
  // 2. 期限超過
  // 3. 今日まで
  // 4. 優先度
  // 5. 期限が近い
  // 6. 更新が新しい
  // 7. 期限なし
  const pinnedRank = task.pinned ? 0 : 1;
  const dueRank = !taskDueDate
    ? 3
    : taskDueDate < today
      ? 0
      : taskDueDate.getTime() === today.getTime()
        ? 1
        : 2;
  const priorityRank = PRIORITY_ORDER[task.priority] ?? 9;
  const dueTimeRank = task.dueDate ? new Date(`${task.dueDate}T${task.dueTime || "23:59"}`).getTime() : 9999999999999;
  const updatedRank = -(Number(task.updatedAt) || 0);

  return [
    pinnedRank,
    dueRank,
    priorityRank,
    dueTimeRank,
    updatedRank
  ];
}

function compareSmartTasks(a, b) {
  const left = smartScore(a);
  const right = smartScore(b);

  for (let i = 0; i < left.length; i += 1) {
    if (left[i] !== right[i]) return left[i] - right[i];
  }

  return String(a.title || "").localeCompare(String(b.title || ""), "ja");
}
function toDate(value) {
  return new Date(`${value}T00:00:00`);
}
function startOfToday() {
  const d = new Date();
  d.setHours(0,0,0,0);
  return d;
}

function todayISO() {
  return toISODate(startOfToday());
}
function parseISODate(value) {
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime()) ? null : date;
}
function toISODate(date) {
  return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}-${String(date.getDate()).padStart(2,"0")}`;
}
function addDays(date, days) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  next.setHours(0,0,0,0);
  return next;
}
function daysInMonth(date) {
  return new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
}
function addMonths(date, months) {
  return new Date(date.getFullYear(), date.getMonth() + months, 1);
}

function getNthWeekInMonth(date) {
  return Math.ceil(date.getDate() / 7);
}


function normalizeText(value) {
  return String(value || "").normalize("NFKC").toLowerCase().replace(/\s+/g, "");
}
function generateId() {
  if (state.firebaseReady && state.dbApi) return push(state.tasksRef).key;
  return `task-${Date.now().toString(36)}-${Math.random().toString(36).slice(2,8)}`;
}
function toast(message, error = false) {
  const openDialogs = [...document.querySelectorAll("dialog[open]")];
  const topDialog = openDialogs[openDialogs.length - 1];
  if (topDialog) {
    topDialog.appendChild(toastElement);
    toastElement.classList.add("in-dialog");
  } else {
    document.body.appendChild(toastElement);
    toastElement.classList.remove("in-dialog");
  }
  // The single shared notification belongs to the current display theme.
  // Clear any older inline background so light, pastel, pure and dark modes
  // all use the same semantic theme surface without a hardcoded blue fill.
  toastElement.style.removeProperty('background');
  toastElement.classList.toggle('is-error', Boolean(error));
  toastElement.setAttribute('role', error ? 'alert' : 'status');
  toastElement.setAttribute('aria-live', error ? 'assertive' : 'polite');
  toastElement.textContent = message;
  toastElement.hidden = false;
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => toastElement.hidden = true, 3200);
}

/* Palette NEXT Phase 1 — narrow public boundary over canonical in-module state.
   The Origin DOM never writes to Firebase directly.
   Only existing business functions below own validation, revisions and persistence. */
const paletteNextSubscribers = new Set();
let paletteNextNotifyPending = false;

function paletteNextSnapshot() {
  const currentUser = getCurrentUser();
  const todos = visibleTodos();
  const openTasks = state.tasks.filter(task => !isCompletedStatus(task.status)
    && normalizeText(task.status) !== normalizeText("保留"));
  const focusTasks = [...openTasks.filter(task => isOverdue(task) || isDueToday(task)),
    ...openTasks.filter(task => !isOverdue(task) && !isDueToday(task))]
    .sort(compareSmartTasks).slice(0, 3);
  return {
    focusTaskIds: focusTasks.map(task => task.id),
    // One canonical boundary for title/memo limits across all presentations.
    todoTitleMaxLength: TODO_MAX_LENGTH,
    todoMemoMaxLength: TODO_MEMO_MAX_LENGTH,
    roomId: ROOM_ID,
    roomName: state.roomName || '',
    currentUser,
    connectionMode: state.connectionMode,
    canEdit: session.canEdit !== false, canAdd: session.canAdd !== false,
    canAdmin: session.role === 'admin',
    today: todayISO(),
    users: state.users.map(user => String(user)),
    assignees: getAssigneeOptions().map(value => String(value)),
    statuses: getStatusList().map(status => String(status)),
    commonStatuses: commonStatusList(),
    categories: [...state.categories],
    categoryStyles: state.categoryStyles.map(item => ({ ...item })),
    categoryStyleRevision: normalizeRevision(state.metaRevisions.categoryStyles),
    weekHours: state.weekHours.map(item => ({ ...item })),
    weekHoursRevision: normalizeRevision(state.metaRevisions.weekHours),
    peopleGroups: state.peopleGroups.map(item => ({ ...item, members: [...item.members] })),
    peopleGroupsRevision: normalizeRevision(state.metaRevisions.peopleGroups),
    templates: state.taskTemplates.map(item=>({...item})),
    templateRevision: normalizeRevision(state.metaRevisions.taskTemplates),
    management:{users:[...state.users],categories:[...state.categories],statuses:getStatusList({includeTaskOnly:false}),protectedStatuses:getStatusList({includeTaskOnly:false}).filter(isProtectedDeleteStatus),colors:{...state.userColors}},
    knowledge: state.knowledge.map(item=>({...item})),
    tasks: state.tasks.map(task => ({
      id: task.id, title: task.title, status: task.status, priority: task.priority,
      category: task.category, assignee: task.assignee, requester: task.requester || '',
      dueDate: task.dueDate || '', dueTime: task.dueTime || '',
      description: task.description || '', descriptionFormat: task.descriptionFormat || null, completedReason: task.completedReason, completedMemo: task.completedMemo,
      tags: [...(task.tags || [])], checklist: (task.checklist || []).map(item => ({ text: item.text, done: Boolean(item.done) })),
      history: (task.history || []).slice(-5).map(h => ({ text: String(h.text || ''), author: String(h.author || ''), createdAt: Number(h.createdAt) || 0 })),
      recurrence: task.recurrence || 'none', recurrenceRule: {...task.recurrenceRule}, hasSeries:isRecurringDeleteCandidate('task',task),knowledgeId:task.knowledgeId||'', pinned: Boolean(task.pinned),
      favorite: isTaskStarred(task.id), completed: isCompletedStatus(task.status), completedAt: task.completedAt || 0,
      revision: task.revision, updatedAt: task.updatedAt || 0, createdAt: task.createdAt || 0,
      projectId: task.projectId, milestoneId: task.milestoneId, parentId: task.parentId, estimate: task.estimate, actual: task.actual, fields: { ...task.fields },
      ...(task.importedAs === task.id ? { importBatch: task.importBatch || '', importKey: task.importKey || '' } : {}),
      number: projectStore.numberOf(task.id), createdBy: task.createdBy, updatedBy: task.updatedBy, changeSummary: task.lastChange?.summary || '', changeLabel: task.lastChange?.label || ''
    })),
    projects: projectStore.snapshot(),
    intake: intakeStore.snapshot(),
    todos: todos.map(todo => ({
      id: todo.id, text: todo.text, memo: todo.memo || '',
      completed: Boolean(todo.completed), completedAt: todo.completedAt || 0,
      order: todo.order, revision: todo.revision, dueDate: todo.dueDate || '', hiddenUntil: todo.hiddenUntil || ''
    })),
    schedules: state.schedules.map(item => ({
      id: item.id, title: item.title, startAt: item.startAt,
      endAt: item.endAt, location: item.location || '', memo: item.memo || '',
      category: item.category || '', assignee: item.assignee || '',
      relatedTaskId: item.relatedTaskId || '', revision: item.revision,
      createdAt: item.createdAt || 0, updatedAt: item.updatedAt || 0,
      recurrenceSeriesId: item.recurrenceSeriesId || '', recurrenceDate: item.recurrenceDate || ''
    })),
    notices: getActivityItems().slice(0, 16).map(item => ({
      id: item.id, title: item.title, kind: item.kind,
      action: item.action || '', at: item.at || 0,
      important: Boolean(item.important), summary: item.changeSummary || ''
    }))
  };
}

function notifyPaletteNextSubscribers() {
  if (!paletteNextSubscribers.size || paletteNextNotifyPending) return;
  paletteNextNotifyPending = true;
  queueMicrotask(() => {
    paletteNextNotifyPending = false;
    if (!paletteNextSubscribers.size) return;
    const snapshot = paletteNextSnapshot();
    for (const listener of paletteNextSubscribers) {
      try { listener(snapshot); }
      catch (error) { console.error('Palette NEXT subscriber failed', error); }
    }
  });
}

// Palette NEXT schedule adapter: existing state and business functions remain
// the single source of truth for dates, recurrence generation, CAS writes and
// linked-task safety. No second Firebase client.
function paletteScheduleOwnerV372(command) {
  return String(command.ownerRoom || "") === ROOM_ID
    && String(command.ownerUser || "") === getCurrentUser();
}

function originTaskRecurrence(command, existing = null) {
  const recurrence = String(command.recurrence ?? existing?.recurrence ?? 'none');
  if (normalizeRecurrence(recurrence) !== recurrence) return {error:'invalid-input'};
  const raw = command.recurrenceRule || existing?.recurrenceRule || {};
  const rule = normalizeRecurrenceRule(recurrence, raw, todayISO());
  if (recurrence !== 'none' && (!validRecurrenceDate(raw.anchorDate)
    || !Number.isInteger(Number(raw.interval)) || raw.interval < 1 || raw.interval > 36
    || !['count','date','unlimited','dates'].includes(raw.endMode)
    || (recurrence === 'weekly' && (!Array.isArray(raw.weekdays) || !raw.weekdays.length
      || raw.weekdays.some(x=>!Number.isInteger(x)||x<0||x>6)))
    || (recurrence === 'dates' && (!Array.isArray(raw.selectedDates)
      || raw.selectedDates.length > SCHEDULE_COPY_MAX || raw.selectedDates.some(x=>!validRecurrenceDate(x))))))
    return {error:'invalid-input'};
  const message = validateTaskRecurrenceValues(recurrence, {...rule,count:raw.count}, !existing);
  if (message) return {error:'invalid-input',detail:message};
  return {recurrence,rule:taskRecurrenceRuleFromValues(recurrence,rule,existing,existing?.id||'')};
}

function paletteScheduleCopyConfigV372(raw = {}) {
  const method = String(raw.method || "once");
  const permitted = ["once","dates","daily","weekdays","weekly",
    "monthlyDay","monthlyNth","monthEnd","lastWeekday","yearly"];
  if (!permitted.includes(method)) return { error: "invalid-method" };
  const interval = Number(raw.interval ?? 1);
  const count = Number(raw.count ?? 4);
  if (!Number.isSafeInteger(interval) || interval < 1 || interval > 36
    || !Number.isSafeInteger(count) || count < 1 || count > SCHEDULE_COPY_MAX)
    return { error: "invalid-copy-count" };
  const startDate = String(raw.startDate || "");
  const endDate = String(raw.endDate || "");
  const validDate = str => /^\d{4}-\d{2}-\d{2}$/.test(str)
    && !!parseISODate(str) && toISODate(parseISODate(str)) === str;
  if (method !== "dates" && !validDate(startDate)) return { error: "invalid-start-date" };
  if (raw.endMode === "date" && !validDate(endDate)) return { error: "invalid-end-date" };
  const selectedDates = String(raw.selectedDates || "")
    .split(/[\s,、，;；]+/).filter(Boolean);
  if (method === "dates" && (!selectedDates.length
    || selectedDates.length > SCHEDULE_COPY_MAX
    || selectedDates.some(date => !validDate(date)))) return { error: "invalid-dates" };
  const weekdays = (Array.isArray(raw.weekdays) ? raw.weekdays : [])
    .map(Number).filter(day => Number.isInteger(day) && day >= 0 && day <= 6);
  if (method === "weekly" && !weekdays.length) return { error: "invalid-weekdays" };
  const monthDay = Number(raw.monthDay ?? 1);
  const nthWeekday = Number(raw.nthWeekday ?? 1);
  const nth = raw.nth === "last" ? "last" : Number(raw.nth || 1);
  if (!Number.isInteger(monthDay) || monthDay < 1 || monthDay > 31
    || !Number.isInteger(nthWeekday) || nthWeekday < 0 || nthWeekday > 6
    || (nth !== "last" && (!Number.isInteger(nth) || nth < 1 || nth > 5)))
    return { error: "invalid-copy-config" };
  return {
    config:{
      method, interval, count, startDate, endDate,
      endMode: raw.endMode === "date" ? "date" : "count",
      selectedDates, weekdays, monthDay, nthWeekday, nth
    }
  };
}

function validatePaletteScheduleValuesV372(values, existing = null) {
  const title=String(values.title || "").trim();
  const assignee=String(values.assignee || "");
  const category=String(values.category || "");
  const relatedId=String(values.relatedTaskId || "");
  if (!title || title.length > 80
    || String(values.memo || "").length > 1000
    || String(values.location || "").length > 60
    || !getAssigneeOptions().concat(existing?.assignee || []).includes(assignee)
    || !state.categories.concat(existing?.category || []).includes(category)
    || (relatedId && relatedId !== existing?.relatedTaskId
      && !state.tasks.some(item=>item.id === relatedId)))
    return {ok:false,error:"invalid-input"};
  return {ok:true};
}

function paletteScheduleSourceV372(command) {
  if (!paletteScheduleOwnerV372(command))
    return { error: "owner-mismatch" };
  if (String(command.id || "")) return { error: "invalid-id" };
  const validation=validatePaletteScheduleValuesV372(command.values || {});
  if (!validation.ok) return {error:validation.error};
  const build = buildScheduleDraftFromValuesV372(command.values || {},
    "preview-" + generateScheduleId(), null, 0);
  if (build.error) return { error: "invalid-input", detail: build.error };
  return { source: build.schedule };
}

function previewPaletteScheduleCopyV372(command) {
  const parsed = paletteScheduleSourceV372(command);
  if (parsed.error) return { ok: false, error: parsed.error, detail: parsed.detail };
  const config = paletteScheduleCopyConfigV372(command.copyConfig || {});
  if (config.error) return { ok: false, error: config.error };
  const result = buildScheduleCopyDates(parsed.source, config.config);
  if (result.error || result.truncated || result.dates.length > SCHEDULE_COPY_MAX)
    return { ok:false, error:result.error || "too-many-occurrences" };
  const overlaps = scheduleCopyConflicts(parsed.source, result.dates);
  return {
    ok:true, dates:result.dates,
    conflicts:overlaps.map(item=>({
      date:item.date, title:item.conflict?.title || "既存予定"
    })),
    count:result.dates.length
  };
}

// Create-from-message: after every local check and confirmation, ask the
// messaging server for fresh record ids that already carry the source link.
// Without a reservation the record is saved exactly as before, without a link.
const ORIGIN_ISSUED_ID = /^-[0-9A-Za-z_-]{19}$/;
async function reserveOriginRecordIdsV372(command, count) {
  if (typeof command.reserveRecordIds !== "function") return { ids: null, linkStatus: "none" };
  try {
    const reserved = await command.reserveRecordIds(count);
    const ids = reserved?.ids;
    if (Array.isArray(ids) && ids.length === count && new Set(ids).size === count
      && ids.every(id => typeof id === "string" && ORIGIN_ISSUED_ID.test(id))) return { ids, linkStatus: "linked" };
    return originLinkFallbackV372(["forbidden", "locked", "full", "limit"].includes(reserved?.status) ? reserved.status : "unavailable");
  } catch (_) { return originLinkFallbackV372("unavailable"); }
}
// The person decides: save without the link, or keep the input and retry later.
function originLinkFallbackV372(status) {
  const reason = status === "full" ? "元メッセージへのリンクの予約が上限（7日間で50件）に達しています。"
    : status === "limit" ? "メッセージ機能の利用上限に達しています。"
    : status === "forbidden" || status === "locked" ? "元メッセージを参照できないか、この端末がメッセージに接続できません。"
    : "メッセージに接続できません。";
  if (!confirm(reason + "\n元メッセージへのリンクを付けられません。リンクなしで保存しますか？\n（キャンセルすると入力内容を保持したまま保存を中止します）"))
    return { ids: null, linkStatus: status, abort: true };
  return { ids: null, linkStatus: status };
}
// After an unknown save result, a retry with the same issued id finds the record
// it already created instead of creating a second one.
async function originIssuedRecordsExistV372(collection, ids) {
  try {
    for (const id of ids) {
      const value = (await get(ref(state.db, `${SHARED_PATH}/${collection}/${id}`))).val();
      if (!value || value.createdBy !== getCurrentUser()) return false;
    }
    return true;
  } catch (_) { return false; }
}

async function writePaletteScheduleV372(command) {
  if (!paletteScheduleOwnerV372(command))
    return { ok:false, error:"owner-mismatch" };
  const editing = command.type === "schedule.update";
  const id = editing ? String(command.id || "") : generateScheduleId();
  const existing = editing ? state.schedules.find(item=>item.id === id) : null;
  const revision = Number(command.revision);
  if (editing && !existing) return { ok:false, error:"not-found" };
  if (!editing && command.id) return { ok:false, error:"invalid-id" };
  if (!Number.isSafeInteger(revision) || revision < 0
    || (editing && normalizeRevision(existing.revision) !== revision)
    || (!editing && revision !== 0))
    return { ok:false, error:"revision-or-relation-mismatch" };
  const values = command.values || {};
  const validation=validatePaletteScheduleValuesV372(values,existing);
  if (!validation.ok) return validation;
  const built = buildScheduleDraftFromValuesV372(values, id, existing, revision);
  if (built.error) return { ok:false, error:"invalid-input",detail:built.error };
  const schedule = built.schedule;
  const conflicts = getScheduleConflicts(schedule);
  // 重なりを先に画面へ出しているときは、もう一度は尋ねない。
  if (conflicts.length && !command.clashShown) {
    const conflictsText = conflicts.slice(0,3)
      .map(item=>formatScheduleTime(item.startAt)+"〜"+formatScheduleTime(item.endAt)+" "+item.title)
      .join("\n");
    if (!confirm("同じ担当者の予定と時間が重なっています。\n\n"
      + conflictsText + "\n\nこのまま保存しますか？"))
      return { ok:false, error:"cancelled" };
  }
  if (!paletteScheduleOwnerV372(command)
    || (editing && normalizeRevision(state.schedules.find(item=>item.id===id)?.revision) !== revision))
    return { ok:false, error:"revision-or-relation-mismatch" };
  const origin = editing ? { ids:null, linkStatus:"none" } : await reserveOriginRecordIdsV372(command, 1);
  if (origin.abort) return { ok:false, error:"origin-link-unavailable", linkStatus:origin.linkStatus };
  const savedId = origin.ids ? origin.ids[0] : id;
  if (origin.ids) schedule.id = savedId;
  schedule.lastChange = makeScheduleChangeInfo(existing, schedule);
  const result = await persistSchedule(schedule);
  if (result.ok) return { ok:true, id:savedId, linkStatus:origin.linkStatus };
  if (origin.ids && result.error === "revision-or-relation-mismatch" && await originIssuedRecordsExistV372("schedules", origin.ids))
    return { ok:true, id:savedId, linkStatus:origin.linkStatus, existed:true };
  return result;
}

async function copyPaletteScheduleV372(command) {
  const preview = previewPaletteScheduleCopyV372(command);
  if (!preview.ok) return preview;
  if (preview.count >= SCHEDULE_COPY_LARGE_WARNING
    || preview.conflicts.length) {
    const samples = preview.conflicts.slice(0, 4)
      .map(item=>item.date+"："+item.title).join("\n");
    const warning = preview.conflicts.length
      ? "\n重複する予定："+preview.conflicts.length+"件\n"+samples : "";
    if (!confirm(preview.count+"件の予定をまとめて登録します。"+warning+"\n実行しますか？"))
      return { ok:false, error:"cancelled" };
  }
  const parsed = paletteScheduleSourceV372(command);
  if (parsed.error) return {ok:false,error:parsed.error};
  if (!paletteScheduleOwnerV372(command)) return {ok:false,error:"owner-mismatch"};
  const origin = await reserveOriginRecordIdsV372(command, preview.dates.length);
  if (origin.abort) return { ok:false, error:"origin-link-unavailable", linkStatus:origin.linkStatus };
  const result = await createScheduleBatch(parsed.source, preview.dates, origin.ids);
  if (result.ok) return {ok:true,count:preview.count,ids:result.createdIds||[],linkStatus:origin.linkStatus};
  if (origin.ids && result.error === "revision-or-relation-mismatch" && await originIssuedRecordsExistV372("schedules", origin.ids))
    return {ok:true,count:preview.count,ids:origin.ids,linkStatus:origin.linkStatus,existed:true};
  return result;
}

// 画面からの1件保存と取り込みで共通の、タスクとして保存できる値の条件。
function isValidTaskInput(value, existing = null) {
  const parsedDate = /^\d{4}-\d{2}-\d{2}$/.test(value.dueDate) ? parseISODate(value.dueDate) : null;
  return Boolean(value.title) && value.title.length <= 80 && value.requester.length <= 40 && value.tagsRaw.length <= 80
    && value.description.length <= 6000 && value.checklistText.length <= 6000
    && getAssigneeOptions().concat(existing?.assignee || []).includes(value.assignee)
    && taskStatusList(value.projectId).concat(existing && (existing.projectId || '') === (value.projectId || '') ? existing.status : []).includes(value.status)
    && ['緊急','高','中','低'].includes(value.priority)
    && state.categories.concat(existing?.category || []).includes(value.category)
    && (!value.dueDate || Boolean(parsedDate && toISODate(parsedDate) === value.dueDate))
    && (!value.dueTime || /^\d{2}:\d{2}$/.test(value.dueTime));
}

const TASK_IMPORT_CHUNK = 100;
// 1回分（100件まで）を、全部保存するか全部保存しないかのどちらかにする。
// IDは呼び出し側が先に決める。結果が分からず再実行しても、同じIDなので二重に登録されない。
async function importTasks(command) {
  if (!paletteScheduleOwnerV372(command)) return { ok: false, error: 'owner-mismatch' };
  const items = Array.isArray(command.items) ? command.items : [];
  const ids = items.map(item => String(item?.id || ''));
  if (!items.length || items.length > TASK_IMPORT_CHUNK || new Set(ids).size !== ids.length
    || ids.some(id => !/^[A-Za-z0-9_-]{8,80}$/.test(id))) return { ok: false, error: 'invalid-input' };
  const stored = ids.map(id => state.tasks.find(task => task.id === id));
  if (stored.every(task => task && task.importedAs === task.id)) return { ok: true, ids, existed: true };
  if (stored.some(Boolean)) return { ok: false, error: 'revision-or-relation-mismatch' };
  const now = Date.now(), user = getCurrentUser(), tasks = {}, starts = {};
  for (const item of items) {
    const checklist = normalizeChecklist(item.checklist);
    const value = {
      title: String(item.title || '').trim(), description: String(item.description || '').trim(),
      requester: String(item.requester || '').trim(), tagsRaw: splitTags(item.tags).join(','),
      checklistText: checklist.map(entry => entry.text).join('\n'),
      assignee: String(item.assignee || ''), status: String(item.status || ''), priority: String(item.priority || ''),
      category: String(item.category || ''), dueDate: String(item.dueDate || ''), dueTime: String(item.dueTime || ''), projectId: String(item.projectId || '')
    };
    const parentId = String(item.parentId || ''), milestoneId = String(item.milestoneId || ''), startDate = String(item.startDate || '');
    const parent = items.find(entry => entry.id === parentId) || state.tasks.find(task => task.id === parentId);
    const project = value.projectId ? projectStore.find(value.projectId) : null;
    // 取り込みでは、元のファイルに無い必須の項目があっても止めない。次に編集するときに確かめる。
    const extra = window.WorkBoardProjectCore.readFields(project, item.fields || {}, {}, { checkRequired: false });
    if ((value.projectId && !project) || extra.errors.length || (parentId && (parentId === item.id || (parent?.projectId || '') !== value.projectId || !parent))
      || (milestoneId && !project?.milestones[milestoneId]) || (startDate && (!window.WorkBoardProjectCore.isDate(startDate) || (value.dueDate && startDate > value.dueDate)))
      || (item.importBatch && !window.WorkBoardImportLinks.batchTime(item.importBatch))) return { ok: false, error: 'invalid-input' };
    if (startDate) starts[item.id] = { date: startDate, updatedAt: now, updatedBy: user, revision: 1 };
    const createdAt = Number(item.createdAt), completedAt = Number(item.completedAt);
    if (!isValidTaskInput(value) || !(createdAt > 0 && createdAt <= now) || !(completedAt >= 0 && completedAt <= now))
      return { ok: false, error: 'invalid-input' };
    const { tagsRaw, checklistText, ...fields } = value;
    const task = normalizeTask({
      ...fields, fields: extra.values, id: item.id, tags: splitTags(tagsRaw), checklist, recurrence: 'none', recurrenceRule: {},
      comments: [], history: [], createdBy: user, createdAt, updatedBy: user, updatedAt: now,
      // 完了日が分からない完了タスクは空のままにし、取り込んだ日の実績として数えない。
      completedAt: isCompletedStatus(value.status) ? completedAt : 0,
      // 自分のIDと同じ間だけ「取り込んだもの」を表す。複製すると一致しなくなり、通常の新規タスクとして扱われる。
      importedAs: item.id,
      parentId, milestoneId, estimate: item.estimate, actual: item.actual,
      // まとめて取り消すための印と、続きのファイルから親を探すための元の番号。
      ...(item.importBatch ? { importBatch: item.importBatch } : {}),
      ...(item.importKey ? { importKey: String(item.importKey).slice(0, window.WorkBoardImportLinks.KEY_LENGTH) } : {})
    });
    task.lastChange = makeTaskChangeInfo(null, task);
    task.history = appendHistory([], command.source === 'grid' ? '表からまとめて登録しました。' : 'ファイルから取り込みました。');
    tasks[item.id] = { ...task, revision: 1 };
  }
  const result = await commitTaskSet('task-import', tasks, Object.fromEntries(ids.map(id => [id, -1])), Object.fromEntries(Object.entries(starts).map(([id, value]) => [`${SHARED_PATH}/taskStarts/${id}`, value])));
  if (result.ok && Object.keys(starts).length) window.WorkBoardOriginStartBridge?.storeLocal?.(starts);
  return result.ok ? { ok: true, ids } : result;
}

// 取り込んだ直後の状態（版が1）のものだけを取り消す。その後に誰かが変更したものは残す。
async function undoTaskImport(command) {
  if (!paletteScheduleOwnerV372(command)) return { ok: false, error: 'owner-mismatch' };
  const ids = Array.isArray(command.ids) ? command.ids.map(String) : [];
  if (!ids.length || ids.length > TASK_IMPORT_CHUNK) return { ok: false, error: 'invalid-input' };
  const linked = new Set(state.schedules.map(item => item.relatedTaskId).filter(Boolean));
  const present = ids.filter(id => state.tasks.some(task => task.id === id));
  let removable = present.filter(id => {
    const task = state.tasks.find(item => item.id === id);
    return task.importedAs === id && normalizeRevision(task.revision) === 1 && !linked.has(id);
  });
  // 残すタスクの親は、一緒に残す。
  for (let before = -1; before !== removable.length;) {
    before = removable.length;
    removable = removable.filter(id => !state.tasks.some(task => task.parentId === id && !removable.includes(task.id)));
  }
  const kept = present.length - removable.length;
  if (!removable.length) return { ok: true, removed: 0, kept };
  const result = await commitTaskSet('task-import-undo', Object.fromEntries(removable.map(id => [id, null])),
    Object.fromEntries(removable.map(id => [id, 1])), Object.fromEntries(removable.map(id => [`${SHARED_PATH}/taskStarts/${id}`, null])));
  return result.ok ? { ok: true, removed: removable.length, kept } : result;
}

// 複数タスクを1回の更新で送る。null は削除。guard の版が1件でも違えば、Rules が全体を拒否する。
// extra には、同時に保存する共有データ（開始日、プロジェクト）を保存場所つきで渡す。
function commitTaskSet(kind, tasks, guard, extra = {}) {
  const ids = Object.keys(tasks);
  return executeWrite(kind, ids[0], async () => {
    const changes = Object.fromEntries(ids.map(id => [`${SHARED_PATH}/tasks/${id}`, tasks[id]]));
    const affectedPaths = Object.keys(changes);
    await commitGuardedUpdate({ ...changes, ...extra }, { tasks: guard });
    applyCommittedResult({ snapshot: { tasks }, affectedPaths, mutationKind: kind });
    return { committed: true, affectedPaths, mutationKind: kind };
  });
}

// Palette NEXT shares the canonical business writers, including optimistic
// revisions, history and recurring-task idempotency; no second data owner.
async function savePaletteNextTaskV370(command) {
  const editing = command.type === 'task.update';
  if (String(command.ownerRoom || '') !== ROOM_ID
    || String(command.ownerUser || '') !== getCurrentUser())
    return { ok: false, error: 'owner-mismatch' };
  let id = editing ? String(command.id || '') : generateId();
  const existing = editing ? state.tasks.find(item => item.id === id) : null;
  if (editing && !existing) return { ok: false, error: 'not-found' };
  if (!editing && command.id) return { ok: false, error: 'invalid-id' };
  const expectedRevision = Number(command.revision);
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0
    || (editing && normalizeRevision(existing.revision) !== expectedRevision)
    || (!editing && expectedRevision !== 0))
    return { ok: false, error: 'revision-or-relation-mismatch' };
  const title = String(command.title || '').trim();
  const description = String(command.description || '').trim();
  const requester = String(command.requester || '').trim();
  const tagsRaw = String(command.tags || '');
  const checklistText = String(command.checklist || '');
  const assignee = String(command.assignee || getCurrentUser());
  const projectId = String(command.projectId ?? existing?.projectId ?? '');
  const status = String(command.status || getDefaultOpenStatus(projectId));
  const priority = String(command.priority || '中');
  const category = String(command.category || state.categories[0] || 'その他');
  const dueDate = String(command.dueDate || '');
  const dueTime = String(command.dueTime || '');
  if (!isValidTaskInput({title,description,requester,tagsRaw,checklistText,assignee,status,priority,category,dueDate,dueTime,projectId}, existing))
    return { ok: false, error: 'invalid-input' };
  const parsedChecklist = parseChecklist(checklistText, existing?.checklist || []);
  if (command.checklistDone !== undefined) {
    if (!Array.isArray(command.checklistDone) || command.checklistDone.length !== parsedChecklist.length
      || command.checklistDone.some(value => typeof value !== 'boolean'))
      return { ok: false, error: 'invalid-input' };
    parsedChecklist.forEach((item,index) => { item.done = command.checklistDone[index]; });
  }
  const recurrenceConfig = command.recurrence === undefined
    ? {recurrence:existing?.recurrence||'none',rule:existing?.recurrenceRule||{}}
    : originTaskRecurrence(command,existing);
  if (recurrenceConfig.error) return {ok:false,...recurrenceConfig};
  const planned = projectStore.planOf(command, existing);
  if (planned.error) return { ok: false, ...planned };
  const blocked = editing && planned.fields.projectId !== existing.projectId && projectStore.childrenBlock(id, planned.fields.projectId, command.statusMap);
  if (blocked) return blocked;
  const origin = editing ? { ids:null, linkStatus:"none" } : await reserveOriginRecordIdsV372(command, 1);
  if (origin.abort) return { ok:false, error:'origin-link-unavailable', linkStatus:origin.linkStatus };
  if (origin.ids) {
    id = origin.ids[0];
    // A retry after an unknown result: the issued id was already created here.
    if (state.tasks.some(item => item.id === id)) return { ok:true, id, linkStatus:origin.linkStatus, existed:true };
  }
  const now = Date.now();
  const draft = normalizeTask({
    ...existing, ...planned.fields, id, title, description, assignee, status, priority, category,
    dueDate, dueTime, requester, tags: splitTags(tagsRaw),
    checklist: parsedChecklist,
    pinned: Boolean(command.pinned),
    recurrence: recurrenceConfig.recurrence,
    recurrenceRule: recurrenceConfig.rule,
    comments: existing?.comments || [], history: existing?.history || [],
    nextRecurringTaskId: existing?.nextRecurringTaskId || '',
    revision: existing?.revision || 0,
    createdBy: existing?.createdBy || getCurrentUser(),
    createdAt: existing?.createdAt || now,
    updatedBy: getCurrentUser(), updatedAt: now,
    completedAt: isCompletedStatus(status) ? (existing?.completedAt || now) : 0,
    completedMemo: isCompletedStatus(status) ? (existing?.completedMemo || '') : '',
    completedReason: isCompletedStatus(status) ? (existing?.completedReason || '') : '',
    completedFrom: completedFrom(existing),
    descriptionFormat: textFormat(description, command.descriptionFormat === undefined ? existing?.descriptionFormat : command.descriptionFormat),
    notice: noticeOf(command.notify),
    knowledgeId: existing?.knowledgeId || ''
  });
  const change = makeTaskChangeInfo(existing, draft);
  draft.lastChange = change;
  const extra = existing ? projectStore.describeFields(existing, draft) : [];
  if (extra.length) draft.history = appendHistory(draft.history, `追加の項目を変更しました（${extra.join('、')}）。`);
  draft.history = appendHistory(draft.history,
    existing ? (change.historyText || summarizeTaskChanges(existing, draft))
      : 'タスクを作成しました。');
  const result = editing
    ? await commitTaskDraft('task-form', existing, draft)
    : await persistTask(draft);
  if (result.ok) {
    if (editing && planned.fields.projectId !== existing.projectId) await projectStore.alignChildren(id, command.statusMap);
    return { ok: true, id, linkStatus: origin.linkStatus };
  }
  if (origin.ids && result.error === 'revision-or-relation-mismatch' && await originIssuedRecordsExistV372('tasks', origin.ids))
    return { ok: true, id, linkStatus: origin.linkStatus, existed: true };
  return result;
}

const projectStore = createProjectStore({
  sharedPath: SHARED_PATH, localKey: `system-task-projects:${ROOM_ID}`,
  api: { db: session.db, ref, onValue, runTransaction },
  canEdit: () => session.canEdit !== false, mode: () => state.connectionMode, tasks: () => state.tasks,
  currentUser: getCurrentUser, revisionOf: normalizeRevision, newId: generateId, isCompleted: isCompletedStatus,
  choices: projectId => ({ status: taskStatusList(projectId), assignee: getAssigneeOptions(), priority: ['緊急', '高', '中', '低'], category: state.categories, completedReason: COMPLETION_REASONS }),
  executeWrite, commitTaskSet, normalizeTask, makeTaskChangeInfo, appendHistory, makeActivityChange, isValidTaskInput,
  defaultStatus: getDefaultOpenStatus, addCategories,
  starts: () => window.WorkBoardOriginStartBridge, onChange: notifyPaletteNextSubscribers
});

const intakeStore = createIntakeStore({
  audited: window.WorkBoardAudit.around,
  api: { db: session.db, ref, onValue, update, serverTimestamp, query: session.sdk?.database.query,
    orderByChild: session.sdk?.database.orderByChild, limitToLast: session.sdk?.database.limitToLast }, account: Boolean(session.account),
  roomId: ROOM_ID, sharedPath: SHARED_PATH, role: session.role, tasks: () => state.tasks.map(task => ({ id: task.id, completed: isCompletedStatus(task.status) })),
  currentUser: getCurrentUser, isOnline: () => state.connectionMode === 'remote-online', onChange: () => { syncIntakeReminders(); notifyPaletteNextSubscribers(); }
});

window.WorkBoardPaletteBridge = Object.freeze({
  readSnapshot: paletteNextSnapshot,
  isOnline: () => state.connectionMode === 'remote-online',
  notify: toast,
  // 祝日の名前（YYYY-MM-DD）。祝日でなければ空。
  holidayName: date => getJapaneseHolidayName(parseISODate(date)),
  // メッセージ機能も、ログイン済みの同じ接続とアカウントを使う。
  async getMessagingConnection() {
    if (window.WORK_BOARD_MESSAGING?.enabled !== true || window.WORK_BOARD_TEST?.emulator === true) throw new Error('Messaging connection is disabled');
    const db = state.db, api = state.dbApi;
    if (!db || !api || state.connectionMode !== 'remote-online') throw new Error('Board connection unavailable');
    return { app: session.app, authSdk: session.sdk.auth, sdk: { db, ...api } };
  },
  // Comment UI reads the canonical subscribed task, not an optional browser
  // cache. Return only the needed fields as a copy.
  // ほかの部品が、タスクどうしのつながりを調べるときに読む。書き換えないこと。
  allTasks() { return state.tasks; },
  readCommentTask(taskId) {
    const task = state.tasks.find(item => item.id === String(taskId || ''));
    if (!task) return null;
    return {
      id: task.id,
      revision: task.revision,
      comments: JSON.parse(JSON.stringify(task.comments || []))
    };
  },
  // 言葉がすべて入っているコメント。件名だけのタスクと違い本文は長いため、一致したものだけを写して渡す。
  searchComments(tokens) {
    const found = [], matches = window.WorkBoardSearchText.matcher(tokens);
    for (const task of state.tasks) for (const comment of task.comments || []) {
      if (comment.deletedAt) continue;
      if (matches(comment.text, comment.author)) found.push({ taskId: task.id, id: comment.id, author: comment.author || '', text: comment.text || '', createdAt: Number(comment.createdAt) || 0 });
    }
    return found.sort((a, b) => b.createdAt - a.createdAt);
  },
  subscribe(listener) {
    if (typeof listener !== 'function') throw new TypeError('onChange must be a function');
    paletteNextSubscribers.add(listener);
    listener(paletteNextSnapshot());
    return () => { paletteNextSubscribers.delete(listener); };
  },
  async dispatch(command = {}) {
    const id = String(command.id || '');
    let result;
    switch (command.type) {
      case 'todo.create':
        result = await createTodo(command.text, command.memo || '', command);
        break;
      case 'todo.toggle':
        result = await toggleTodo(id);
        break;
      case 'todo.update':
        result = await updateTodoDetails(id, command.text, command.memo || '', command);
        break;
      case 'todo.delete':
        result = await deleteTodo(id, command);
        break;
      case 'todo.restore':
        result = await restoreTodo(id, command);
        break;
      case 'todo.move':
        result = await reorderTodo(id, command.direction === 'up' ? -1 : 1,
          command.segment === 'completed' ? 'completed' : 'open', command.targetId);
        break;
      case 'task.create':
      case 'task.update':
        result = await savePaletteNextTaskV370(command);
        // 受付から作ったタスクは、保存できてから受付と結び付ける。
        if (result?.ok && command.intakeId) {
          const linked = await intakeStore.dispatch({ type: 'intake.status', id: command.intakeId, status: 'task', taskId: result.id });
          if (!linked.ok) toast('タスクは登録しましたが、受付を「対応中」にできませんでした。受付の画面で確認してください。', true);
        }
        break;
      case 'intake.status':
      case 'intake.reply':
      case 'intake.delete':
      case 'intake.form.save':
      case 'intake.form.renew':
        if (!paletteScheduleOwnerV372(command)) return { ok: false, error: 'owner-mismatch' };
        result = await intakeStore.dispatch(command);
        break;
      case 'project.save':
      case 'project.statuses':
      case 'milestone.close':
      case 'project.delete':
      case 'project.start':
      case 'task.plan':
        if (!paletteScheduleOwnerV372(command)) return { ok: false, error: 'owner-mismatch' };
        result = await projectStore.dispatch(command);
        break;
      case 'task.import':
        result = await importTasks(command);
        break;
      case 'task.import-undo':
        result = await undoTaskImport(command);
        break;
      case 'task.preview-recurrence': {
        if (!paletteScheduleOwnerV372(command)) return {ok:false,error:'owner-mismatch'};
        const existing = id ? state.tasks.find(item=>item.id===id) : null;
        if (id && (!existing || normalizeRevision(existing.revision)!==command.revision))
          return {ok:false,error:'revision-or-relation-mismatch'};
        const config=originTaskRecurrence(command,existing);
        if (config.error) return {ok:false,...config};
        const after=config.rule.occurrenceDate>todayISO()?config.rule.occurrenceDate:todayISO();
        return {ok:true,dates:getRecurringDates(config.recurrence,config.rule,after,12),
          description:describeRecurrence({recurrence:config.recurrence,recurrenceRule:config.rule})};
      }
      case 'series.preview-delete': {
        if (!paletteScheduleOwnerV372(command)) return {ok:false,error:'owner-mismatch'};
        const kind=command.kind==='events'?'schedule':'task';
        const selection=captureRecurringDelete(kind,rawRecurringDeleteRoot(),id);
        if(!selection||selection.fingerprints[id]?.revision!==command.revision)
          return {ok:false,error:'revision-or-relation-mismatch'};
        const token=generateId();
        originRecurringDeleteSelections.set(token,{selection,user:getCurrentUser(),room:ROOM_ID});
        if(originRecurringDeleteSelections.size>10)originRecurringDeleteSelections.delete(originRecurringDeleteSelections.keys().next().value);
        return {ok:true,token,counts:Object.fromEntries(['one','following','all'].map(scope=>[scope,recurringDeleteTargets(selection,scope).length]))};
      }
      case 'series.delete': {
        const pending=originRecurringDeleteSelections.get(command.token);
        if(!paletteScheduleOwnerV372(command)||!pending||pending.user!==getCurrentUser()||pending.room!==ROOM_ID)
          return {ok:false,error:'owner-mismatch'};
        if(!['one','following','all'].includes(command.scope))return {ok:false,error:'invalid-input'};
        result=await commitRecurringDelete(pending.selection,command.scope);
        if(result?.ok)originRecurringDeleteSelections.delete(command.token);
        break;
      }
      case 'template.save':
      case 'template.delete': {
        if (!paletteScheduleOwnerV372(command)) return {ok:false,error:'owner-mismatch'};
        if (!Number.isSafeInteger(command.revision)
          || command.revision!==normalizeRevision(state.metaRevisions.taskTemplates))
          return {ok:false,error:'revision-or-relation-mismatch'};
        const existing=state.taskTemplates.find(item=>item.id===id);
        if (id&&!existing) return {ok:false,error:'not-found'};
        const values=command.values||{};
        if (command.type==='template.save' && (!String(values.name||'').trim()
          || !String(values.title||'').trim() || String(values.name).length>30
          || String(values.title).length>80 || String(values.description||'').length>6000
          || String(values.checklist||'').length>6000)) return {ok:false,error:'invalid-input'};
        const template=normalizeTemplate({...values,id:id||generateTemplateId()});
        let templates=command.type==='template.delete'?state.taskTemplates.filter(x=>x.id!==id)
          :existing?state.taskTemplates.map(x=>x.id===id?template:x):[...state.taskTemplates,template];
        if (!templates.length) templates=DEFAULT_TASK_TEMPLATES.map(normalizeTemplate);
        result=await persistMetaFields({taskTemplates:templates,taskTemplatesUpdatedAt:Date.now()});
        if (result?.ok){setTaskTemplates(templates,{persist:false,silent:true});result={ok:true,id:template.id};}
        break;
      }
      case 'knowledge.save': {
        if(!paletteScheduleOwnerV372(command))return {ok:false,error:'owner-mismatch'};
        const raw=command.values||{},v=Object.fromEntries(['title','summary','symptom','action','checkpoint'].map(k=>[k,String(raw[k]||'')])),existing=state.knowledge.find(x=>x.id===id);
        if(!String(v.title||'').trim()||!String(v.action||'').trim()
          ||String(v.title).length>80||['summary','symptom','action','checkpoint'].some(k=>String(v[k]||'').length>6000))return {ok:false,error:'invalid-input'};
        if(id){
          if(!existing||existing.revision!==command.revision)return {ok:false,error:'revision-or-relation-mismatch'};
          result=await persistKnowledge(normalizeKnowledge({...existing,...v,id,taskId:existing.taskId,revision:existing.revision}));
        }else{
          const task=state.tasks.find(x=>x.id===command.taskId);
          if(!task||task.revision!==command.taskRevision||task.knowledgeId)return {ok:false,error:'revision-or-relation-mismatch'};
          result=await createKnowledgeFromTask(task.id,v);
        }
        break;
      }
      case 'knowledge.delete': {
        if(!paletteScheduleOwnerV372(command))return {ok:false,error:'owner-mismatch'};
        const record=state.knowledge.find(x=>x.id===id),task=state.tasks.find(x=>x.knowledgeId===id);
        if(!record||record.revision!==command.revision)return {ok:false,error:'revision-or-relation-mismatch'};
        if(task)result=await unlinkKnowledgeFromTask(task.id);
        else {if(!confirm('このナレッジを削除しますか？\n'+window.WorkBoardTrash.advice()))return {ok:false,error:'cancelled'};result=await executeWrite('knowledge-delete',id,()=>transactionRecord('knowledge',id,command.revision,()=>null));}
        break;
      }
      case 'category.style': {
        if (!paletteScheduleOwnerV372(command)) return { ok: false, error: 'owner-mismatch' };
        if (command.revision !== normalizeRevision(state.metaRevisions.categoryStyles)) return { ok: false, error: 'revision-or-relation-mismatch' };
        const core = window.WorkBoardProjectCore, name = String(command.name || ''), template = String(command.template || '');
        if (!state.categories.includes(name) || (command.color && !core.COLORS.includes(command.color)) || template.length > core.LIMITS.categoryTemplate)
          return { ok: false, error: 'invalid-input' };
        const styles = core.normalizeCategoryStyles([...state.categoryStyles.filter(item => item.name !== name), { name, color: command.color, template }]);
        result = await persistMetaFields({ categoryStyles: styles });
        if (result?.ok) { setCategoryStyles(styles); render(); }
        break;
      }
      case 'capacity.save': {
        if (!paletteScheduleOwnerV372(command)) return { ok: false, error: 'owner-mismatch' };
        if (command.revision !== normalizeRevision(state.metaRevisions.weekHours)) return { ok: false, error: 'revision-or-relation-mismatch' };
        const values = window.WorkBoardProjectCore.normalizeWeekHours(command.values);
        result = await persistMetaFields({ weekHours: values });
        if (result?.ok) { setWeekHours(values); render(); }
        break;
      }
      case 'groups.save': {
        if (!paletteScheduleOwnerV372(command)) return { ok: false, error: 'owner-mismatch' };
        if (command.revision !== normalizeRevision(state.metaRevisions.peopleGroups)) return { ok: false, error: 'revision-or-relation-mismatch' };
        const values = window.WorkBoardProjectCore.normalizePeopleGroups(command.values);
        // 担当者の名前や、全員を指す名前と混ざらないようにする。
        const reserved = new Set([...getAssigneeOptions(), ...state.tasks.map(task => task.assignee).filter(Boolean), 'システム', '全員', '共通'].map(normalizeUser));
        const before = new Map(state.peopleGroups.map(item => [item.id, item.name]));
        if (values.some(item => before.get(item.id) !== item.name && reserved.has(normalizeUser(item.name)))) return { ok: false, error: 'name-taken' };
        result = await persistMetaFields({ peopleGroups: values });
        if (result?.ok) { setPeopleGroups(values); render(); }
        break;
      }
      case 'management.write': {
        if(!paletteScheduleOwnerV372(command))return {ok:false,error:'owner-mismatch'};
        const group=command.group,action=command.action;
        const values=group==='users'?state.users:group==='categories'?state.categories:group==='statuses'?getStatusList({includeTaskOnly:false}):null;
        if(!values||JSON.stringify(values)!==command.base)return {ok:false,error:'revision-or-relation-mismatch'};
        const sanitize=group==='users'?sanitizeUser:group==='categories'?sanitizeCategory:sanitizeStatus;
        const name=sanitize(command.name),next=sanitize(command.next);
        if(action==='add'&&(!name||values.some(x=>normalizeText(x)===normalizeText(name))))return {ok:false,error:'invalid-input'};
        if(action!=='add'&&!values.includes(name))return {ok:false,error:'not-found'};
        if(action==='rename'&&(!next||values.some(x=>x!==name&&normalizeText(x)===normalizeText(next))))return {ok:false,error:'invalid-input'};
        if(group==='statuses'&&((action==='delete'&&isProtectedDeleteStatus(name))||(action==='rename'&&isCompletedStatus(name))))return {ok:false,error:'protected-status'};
        if(action==='delete'&&values.length<=1)return {ok:false,error:'invalid-input'};
        if(action==='add')result=group==='users'?await addUser(name,'#7c5cff'):group==='categories'?await addCategory(name):await addStatus(name);
        else if(action==='delete')result=group==='users'?await deleteUser(name):group==='categories'?await deleteCategory(name):await deleteStatus(name);
        else if(action==='rename'&&group!=='users')result=group==='categories'?await renameCategory(name,next):await renameStatus(name,next);
        else if(action==='move'&&values.includes(next))result=group==='users'?await reorderUsers(name,next):group==='categories'?await reorderCategories(name,next):await reorderStatuses(name,next);
        else return {ok:false,error:'unsupported-action'};
        break;
      }
      case 'schedule.create':
      case 'schedule.update':
        result = await writePaletteScheduleV372(command);
        break;
      case 'schedule.preview-batch':
        return previewPaletteScheduleCopyV372(command);
      case 'schedule.batch':
        result = await copyPaletteScheduleV372(command);
        break;
      case 'schedule.delete': {
        if (!paletteScheduleOwnerV372(command)) return {ok:false,error:'owner-mismatch'};
        const existing = state.schedules.find(item=>item.id === id);
        if (!existing) return {ok:false,error:'not-found'};
        const revision = Number(command.revision);
        if (!Number.isSafeInteger(revision)
          || normalizeRevision(existing.revision) !== revision)
          return {ok:false,error:'revision-or-relation-mismatch'};
        // Series deletion requires the existing scoped series dialog and its
        // semantic fingerprints. Never silently delete one member here.
        if (isRecurringDeleteCandidate('schedule',existing))
          return {ok:false,error:'series-requires-scope'};
        if (!confirm('「'+existing.title+'」を削除しますか？\n'+window.WorkBoardTrash.advice()))
          return {ok:false,error:'cancelled'};
        result = await deleteSchedule(id,revision);
        break;
      }
      case 'task.star':
        if (!state.tasks.some(item => item.id === id)) return { ok: false, error: 'not-found' };
        toggleTaskFavorite(id);
        result = { ok: true };
        break;
      case 'task.duplicate': {
        if (!paletteScheduleOwnerV372(command)) return {ok:false,error:'owner-mismatch'};
        const task = state.tasks.find(item => item.id === id);
        if (!task || !Number.isSafeInteger(command.revision)
          || normalizeRevision(task.revision) !== command.revision)
          return {ok:false,error:'revision-or-relation-mismatch'};
        result = await duplicateTask(id);
        break;
      }
      case 'task.comment': {
        // Origin owns presentation; the existing comment writer owns persistence.
        if (!paletteScheduleOwnerV372(command)) return {ok:false,error:'owner-mismatch'};
        const task = state.tasks.find(item => item.id === id);
        if (!task || !Number.isSafeInteger(command.revision)
          || normalizeRevision(task.revision) !== command.revision)
          return {ok:false,error:'revision-or-relation-mismatch'};
        const text = String(command.text || '').trim();
        if (!text || text.length > 6000
          || !['作業メモ','業者回答','確認依頼','申し送り'].includes(command.commentType))
          return {ok:false,error:'invalid-input'};
        result = await addComment(id, text, command.commentType, {replyTo:command.replyTo||'',
          format:command.format, notify:command.notify, changes:command.changes});
        break;
      }
      case 'comment.edit':
      case 'comment.delete':
        if (!paletteScheduleOwnerV372(command)) return {ok:false,error:'owner-mismatch'};
        result = await changeComment(command);
        break;
      case 'task.bulk.complete': {
        // Validate the caller's ownership and every original revision before
        // entering the existing atomic, CAS-checked bulk write.
        if (String(command.ownerRoom || '') !== ROOM_ID
          || String(command.ownerUser || '') !== getCurrentUser())
          return { ok: false, error: 'owner-mismatch' };
        const items = Array.isArray(command.items) ? command.items : [];
        if (!items.length || items.length > 200
          || items.some(item => !item || typeof item.id !== 'string'
            || !Number.isSafeInteger(item.revision) || item.revision < 0))
          return { ok: false, error: 'invalid-bulk-selection' };
        const ids = items.map(item => item.id);
        if (new Set(ids).size !== ids.length)
          return { ok: false, error: 'duplicate-bulk-selection' };
        const expectedRevisions = Object.fromEntries(items.map(item =>
          [item.id, item.revision]));
        result = await completeTasks({ ids, expectedRevisions });
        break;
      }
      case 'task.complete':
        result = await changeStatus(id, COMPLETED_STATUS);
        break;
      case 'task.reopen':
        result = await changeStatus(id, statusBeforeDone(state.tasks.find(task => task.id === id)));
        break;
      // 保存期間を過ぎたタスク。確認は一覧でまとめて済ませているので、繰り返しの扱いを1件ずつ聞かない。
      case 'task.expire':
        if (String(command.ownerRoom || '') !== ROOM_ID || String(command.ownerUser || '') !== getCurrentUser()) return { ok: false, error: 'owner-mismatch' };
        result = await deleteTask(id, { silent: true });
        break;
      case 'task.delete': {
        // Canonical recurring-series and relation-aware delete remains the owner.
        const existing = state.tasks.find(task => task.id === id);
        if (String(command.ownerRoom || '') !== ROOM_ID
          || String(command.ownerUser || '') !== getCurrentUser())
          return { ok: false, error: 'owner-mismatch' };
        if (!existing || normalizeRevision(existing.revision) !== Number(command.revision))
          return { ok: false, error: 'revision-or-relation-mismatch' };
        result = await confirmAndDeleteTask(id);
        break;
      }
      case 'task.status':
        if (!taskStatusList(state.tasks.find(task => task.id === id)?.projectId).includes(command.status)) return { ok: false, error: 'invalid-input' };
        result = await changeStatus(id, command.status);
        break;
      default:
        return { ok: false, error: 'unsupported-action' };
    }
    if (result?.ok) notifyPaletteNextSubscribers();
    return result || { ok: false, error: 'write-failed' };
  }
});

window.dispatchEvent(new Event('workboard:canonical-bridge-ready'));

// 起動の通信と重ならないよう、少し待ってから、期限を過ぎたごみ箱を片付ける。
setTimeout(() => void window.WorkBoardTrash.sweep(), 15000);

// v31: すべての定義が完了してから初期化する
init();
