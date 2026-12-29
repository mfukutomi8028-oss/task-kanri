// ログインと権限の確認は board-session.js が済ませる。ここでは確認済みの接続だけを使う。
import {
  captureDeleteBaseFromRoot as captureDeleteBaseFromProtocol,
  classifyDeleteConflict as classifyDeleteConflictProtocol,
  planDeleteMutation,
  reduceDeleteSync
} from './task-delete-v134.js';
import { selectVisibleTodos, summarizeTaskCounters } from './workspace-core-v537.js';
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
import { TODO_MAX_LENGTH, TODO_MEMO_MAX_LENGTH, canonicalTodoRecord, isCanonicalTodoId, normalizeTodo, reduceTodoSync, sortTodos, todoSegment, canPromoteTodo, todoDataSignature, withTodoDays } from './todo-sync-v136.js';

const session = await window.WorkBoardSession.ready;
const { ref, get, onValue, set, update, push, remove, serverTimestamp, runTransaction } = session.sdk?.database || {};

const $ = (id) => document.getElementById(id);

const DEFAULT_STATUSES = ["未着手", "対応中", "確認待ち", "保留", "完了"];
const COMPLETED_STATUS = "完了";
const TIMELINE_RANGES = { "14": 14, "month": 31 };
const PRIORITY_ORDER = { "緊急": 0, "高": 1, "中": 2, "低": 3 };
const DEFAULT_CATEGORIES = ["PC", "プリンタ", "ネットワーク", "電子カルテ", "Web/HP", "アカウント", "業者対応", "定期作業", "その他"];
const DEFAULT_USERS = ["福冨", "森井"];
const STALE_DAYS = 7;
const RECURRENCE_LABELS = { none: "なし", daily: "毎日", weekly: "毎週", monthly: "毎月", monthlyDay: "毎月", monthlyNth: "毎月 第n曜日", yearly: "毎年" };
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
    checklist: "初期設定\nPC名設定\nドメイン参加\n必要ソフト導入\nプリンタ設定\n電子カルテ接続確認\n現地設置\n利用者確認"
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
    id: "karte",
    name: "電子カルテ端末確認",
    title: "電子カルテ端末確認",
    category: "電子カルテ",
    priority: "高",
    tags: "電子カルテ, 現地確認",
    description: "対象端末：\n場所：\n症状：",
    checklist: "端末起動確認\nネットワーク確認\nMALL接続確認\nプリンタ確認\n資格確認関連の影響確認\n利用者確認"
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
    checklist: "問い合わせ内容整理\n業者へ連絡\n回答確認\n院内共有\n必要に応じて再依頼"
  }
];
const DEFAULT_COLORS = { "福冨": "#3c92df", "森井": "#4ebd69" };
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
  expandedTodoIds: new Set(),
  todoRaw: {},
  todoBarriers: {},
  todoPromotionContext: null,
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
  timelineStart: localStorage.getItem(timelineStartKey()) || todayISO(),
  timelineRange: localStorage.getItem(timelineRangeKey()) || "14",
  currentUser: localStorage.getItem("systemTaskUser") || "",
  selectedId: "",
  layout: "today",
  taskLayout: normalizeTaskLayout(localStorage.getItem(taskLayoutKey()) || "board"),
  scheduleRange: localStorage.getItem(scheduleRangeKey()) || "today",
  scheduleDisplayMode: normalizeScheduleDisplayMode(localStorage.getItem(scheduleDisplayModeKey()) || "list"),
  scheduleAnchor: localStorage.getItem(scheduleAnchorKey()) || todayISO(),
  pendingScheduleTaskLink: "",
  scope: "all",
  roomName: localStorage.getItem(roomNameKey()) || "",
  unsubscribed: false,
  committedRevisions: new Map(),
  deleteTombstones: new Map(),
  // Deletion compares raw RTDB records. Display collections are normalized and
  // must not be used as the base for a raw transaction callback.
  deleteBaseRoot: { tasks: {}, schedules: {}, knowledge: {} },
  deleteBarrier: null,
  detailDeleteBase: null,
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
const elements = {
  appShell: document.querySelector(".app-shell"),
  mainContent: $("mainContent"),
  detailPanel: document.querySelector(".detail-panel"),
  currentUserDot: $("currentUserDot"),
  currentUserLabel: $("currentUserLabel"),
  manageUsers: $("manageUsers"),
  userManageDialog: $("userManageDialog"),
  userManageForm: $("userManageForm"),
  closeUserManage: $("closeUserManage"),
  newUserName: $("newUserName"),
  newUserColor: $("newUserColor"),
  userList: $("userList"),
  roomNameInput: $("roomNameInput"),
  roomNameBadge: $("roomNameBadge"),
  connectionPill: $("connectionPill"),
  navItems: document.querySelectorAll(".nav-item"),
  taskViewButtons: [...document.querySelectorAll("[data-task-layout]")],
  statButtons: [...document.querySelectorAll("[data-stat-layout]")],
  todayView: $("todayView"),
  todoView: $("todoView"),
  boardView: $("boardView"),
  listView: $("listView"),
  timelineView: $("timelineView"),
  dashboardView: $("dashboardView"),
  scheduleView: $("scheduleView"),
  detailBody: $("detailBody"),
  closeDetail: $("closeDetail"),
  searchInput: $("searchInput"),
  assigneeFilter: $("assigneeFilter"),
  statusFilter: $("statusFilter"),
  manageStatuses: $("manageStatuses"),
  statusManageDialog: $("statusManageDialog"),
  statusManageForm: $("statusManageForm"),
  closeStatusManage: $("closeStatusManage"),
  newStatusName: $("newStatusName"),
  statusList: $("statusList"),
  priorityFilter: $("priorityFilter"),
  categoryFilter: $("categoryFilter"),
  manageCategories: $("manageCategories"),
  categoryManageDialog: $("categoryManageDialog"),
  categoryManageForm: $("categoryManageForm"),
  closeCategoryManage: $("closeCategoryManage"),
  newCategoryName: $("newCategoryName"),
  categoryList: $("categoryList"),
  overdueOnly: $("overdueOnly"),
  todayOnly: $("todayOnly"),
  pinOnly: $("pinOnly"),
  favoriteOnly: $("favoriteOnly"),
  resetFilters: $("resetFilters"),
  sortSelect: $("sortSelect"),
  newTask: $("newTask"),
  scheduleDialog: $("scheduleDialog"),
  scheduleForm: $("scheduleForm"),
  closeScheduleDialog: $("closeScheduleDialog"),
  timelineMoveDialog: $("timelineMoveDialog"),
  timelineMoveTaskTitle: $("timelineMoveTaskTitle"),
  timelineMoveStatus: $("timelineMoveStatus"),
  timelineMoveDueDate: $("timelineMoveDueDate"),
  confirmTimelineMove: $("confirmTimelineMove"),
  cancelTimelineMove: $("cancelTimelineMove"),
  closeTimelineMoveDialog: $("closeTimelineMoveDialog"),
  activityDialog: $("activityDialog"),
  activityDialogBody: $("activityDialogBody"),
  closeActivityDialog: $("closeActivityDialog"),
  scheduleDialogTitle: $("scheduleDialogTitle"),
  openRelatedTaskFromSchedule: $("openRelatedTaskFromSchedule"),
  createTaskFromSchedule: $("createTaskFromSchedule"),
  deleteSchedule: $("deleteSchedule"),
  taskDialog: $("taskDialog"),
  taskForm: $("taskForm"),
  closeTaskDialog: $("closeTaskDialog"),
  taskDialogTitle: $("taskDialogTitle"),
  taskTemplate: $("taskTemplate"),
  manageTemplates: $("manageTemplates"),
  templateManageDialog: $("templateManageDialog"),
  templateManageForm: $("templateManageForm"),
  closeTemplateManage: $("closeTemplateManage"),
  newTemplateButton: $("newTemplateButton"),
  templateList: $("templateList"),
  templateEditTitle: $("templateEditTitle"),
  templateIdField: $("templateIdField"),
  templateName: $("templateName"),
  templateTitle: $("templateTitle"),
  templatePriority: $("templatePriority"),
  templateCategory: $("templateCategory"),
  templateTags: $("templateTags"),
  templateDescription: $("templateDescription"),
  templateChecklist: $("templateChecklist"),
  deleteTemplateButton: $("deleteTemplateButton"),
  saveTemplateButton: $("saveTemplateButton"),
  deleteTask: $("deleteTask"),
  deleteConflictDialog: $("deleteConflictDialog"),
  deleteConflictSummary: $("deleteConflictSummary"),
  deleteConflictChanges: $("deleteConflictChanges"),
  viewLatestDeleteConflict: $("viewLatestDeleteConflict"),
  cancelDeleteConflict: $("cancelDeleteConflict"),
  copyRoomLink: $("copyRoomLink"),
  toast: $("toast"),
  openCount: $("openCount"),
  overdueCount: $("overdueCount"),
  todayCount: $("todayCount"),
  myCount: $("myCount")
};

function init() {
  document.title = "Matoria";
  installDialogFallback();
  setupEvents();
  state.favoriteTaskIds = loadFavoriteTaskIds();
  syncCurrentUserStatuses();
  syncUserUi();
  syncRoomUi();
  setupFirebase();
  startScheduleReminderWatcher();
  installScheduleTodayLifecycle();
  render();
  window.WORK_BOARD_CORE_READY = true;
  window.dispatchEvent(new Event("workboard:core-ready"));
}

function installDialogFallback() {
  document.querySelectorAll('dialog').forEach(dialog => {
    if (typeof dialog.showModal !== 'function') {
      dialog.showModal = function () { this.setAttribute('open', ''); this.setAttribute('role', 'dialog'); this.setAttribute('aria-modal', 'true'); };
    }
    if (typeof dialog.close !== 'function') {
      dialog.close = function () { this.removeAttribute('open'); };
    }
  });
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
function savedFiltersKey() {
  return `system-task-saved-filters:${ROOM_ID}`;
}
function taskLayoutKey() {
  return `system-task-layout:${ROOM_ID}`;
}
function scheduleRangeKey() {
  return `system-task-schedule-range:${ROOM_ID}`;
}
function scheduleDisplayModeKey() {
  return `system-task-schedule-display-mode:${ROOM_ID}`;
}
function scheduleAnchorKey() {
  return `system-task-schedule-anchor:${ROOM_ID}`;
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
  localStorage.setItem(favoriteTaskIdsKey(), JSON.stringify(state.favoriteTaskIds));
}

function isTaskStarred(taskId) {
  return (state.favoriteTaskIds || []).includes(String(taskId || ""));
}

function favoriteButton(task, extraClass = "") {
  const starred = isTaskStarred(task.id);
  return `<button type="button" class="favorite-button ${extraClass} ${starred ? "starred" : ""}" data-star-task="${escapeHtml(task.id)}" aria-pressed="${starred ? "true" : "false"}" title="${starred ? "スターを外す" : "スターを付ける"}">${starred ? "★" : "☆"}</button>`;
}

function bindFavoriteButtons(root) {
  if (!root) return;
  root.querySelectorAll("[data-star-task]").forEach(button => {
    if (button.dataset.favoriteBound === "true") return;
    button.dataset.favoriteBound = "true";
    button.addEventListener("click", event => {
      event.preventDefault();
      event.stopPropagation();
      toggleTaskFavorite(button.dataset.starTask);
    });
    button.addEventListener("dblclick", event => {
      event.preventDefault();
      event.stopPropagation();
    });
    button.addEventListener("mousedown", event => event.stopPropagation());
    button.addEventListener("dragstart", event => {
      event.preventDefault();
      event.stopPropagation();
    });
  });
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
      localStorage.setItem(roomNameKey(), state.roomName);
      syncRoomUi();
    }
    markCollectionReady("meta");
    // 利用者・分類・使える時間を他の人が変えたとき、開いている画面にも反映する。
    notifyPaletteNextSubscribers();
  }, error => markCollectionError("meta", error));

  onValue(state.tasksRef, (snapshot) => {
    const value = snapshot.val() || {};
    mergeSubscribedCollection('tasks', value);
    syncStatusOptions($("taskStatus"));
    syncStatusOptions(elements.statusFilter, true);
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
  setConnectionMode("remote-degraded", `${name}の読込に失敗しました。キャッシュは閲覧のみです`);
}

function setConnectionMode(mode, detail = "") {
  state.connectionMode = mode;
  syncPersonalStickyContextV659();
  const labels = {
    "local-only": "端末内保存（共有されません）",
    "remote-loading": "共同データを確認中（保存不可）",
    "remote-online": "共同編集ON",
    "remote-degraded": "共同データ読込エラー（保存不可）"
  };
  setConnection(detail || labels[mode] || "接続状態を確認中", mode);
}

function setupEvents() {
  document.addEventListener("dragend", () => {
    if (state.draggingTaskId || document.body.classList.contains("task-dragging")) cleanupTaskDragUi();
  });
  document.addEventListener("drop", () => {
    if (state.draggingTaskId || document.body.classList.contains("task-dragging")) {
      setTimeout(cleanupTaskDragUi, 0);
    }
  });

  elements.navItems.forEach(button => {
    button.addEventListener("click", () => {
      if (button.dataset.layout) {
        state.layout = button.dataset.layout;
        if (state.layout !== "tasks") closeDetail();
      }
      if (button.dataset.filter) {
        if (button.dataset.filter === "favorite") {
          if (elements.favoriteOnly) elements.favoriteOnly.checked = !elements.favoriteOnly.checked;
          state.layout = "tasks";
          closeDetail();
        } else {
          state.scope = toggleScopeFilter(state.scope, button.dataset.filter);
        }
      }
      syncNavigationUi();
      render();
    });
  });

  (elements.taskViewButtons || []).forEach(button => {
    button.addEventListener("click", () => {
      state.layout = "tasks";
      state.taskLayout = normalizeTaskLayout(button.dataset.taskLayout);
      localStorage.setItem(taskLayoutKey(), state.taskLayout);
      syncNavigationUi();
      render();
    });
  });

  (elements.statButtons || []).forEach(button => {
    button.addEventListener("click", () => {
      state.layout = button.dataset.statLayout || "dashboard";
      closeDetail();
      syncNavigationUi();
      render();
    });
  });

  elements.manageUsers.addEventListener("click", () => {
    renderUserManager();
    elements.userManageDialog.showModal();
  });
  elements.closeUserManage.addEventListener("click", () => elements.userManageDialog.close());
  elements.userManageForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    await addUserFromForm();
  });

  let roomTimer = null;
  elements.roomNameInput.addEventListener("input", () => {
    state.roomName = elements.roomNameInput.value.trim();
    syncRoomUi(false);
    clearTimeout(roomTimer);
    roomTimer = setTimeout(saveRoomName, 400);
  });

  // Only search needs an IME guard; keep every other filter's canonical
  // "input -> render" binding unchanged, including the primary sort owner.
  let composingMainSearch = false;
  elements.searchInput?.addEventListener('compositionstart', () => { composingMainSearch = true; });
  elements.searchInput?.addEventListener('compositionend', () => {
    composingMainSearch = false;
    render();
  });
  elements.searchInput?.addEventListener("input", event => {
    if (composingMainSearch || event.isComposing) return;
    render();
  });
  [elements.assigneeFilter, elements.statusFilter, elements.priorityFilter, elements.categoryFilter, elements.overdueOnly, elements.todayOnly, elements.pinOnly, elements.favoriteOnly, elements.sortSelect]
    .forEach(el => el?.addEventListener("input", render));

  elements.statusFilter.addEventListener("input", () => {
    // 詳細絞り込みで「完了」を選んだ場合も、上の完了ボタンと同じ扱いにする。
    if (isCompletedStatus(elements.statusFilter.value)) {
      state.scope = makeScope(scopeHasMine(), true);
    } else if (scopeHasDone()) {
      state.scope = makeScope(scopeHasMine(), false);
    }
    render();
  });

  elements.resetFilters.addEventListener("click", () => {
    state.scope = "all";
    elements.searchInput.value = "";
    elements.assigneeFilter.value = "";
    elements.statusFilter.value = "";
    elements.priorityFilter.value = "";
    elements.categoryFilter.value = "";
    elements.overdueOnly.checked = false;
    elements.todayOnly.checked = false;
    elements.pinOnly.checked = false;
    if (elements.favoriteOnly) elements.favoriteOnly.checked = false;
    render();
  });

  elements.scheduleForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    await saveScheduleFromForm();
  });
  elements.confirmTimelineMove?.addEventListener("click", () => confirmTimelineMove());
  elements.cancelTimelineMove?.addEventListener("click", () => elements.timelineMoveDialog.close());
  elements.closeTimelineMoveDialog?.addEventListener("click", () => elements.timelineMoveDialog.close());

  elements.closeActivityDialog?.addEventListener("click", () => elements.activityDialog.close());

  elements.closeScheduleDialog.addEventListener("click", () => elements.scheduleDialog.close());
  $("scheduleStart").addEventListener("input", syncScheduleEndFromStart);
  $("scheduleStart").addEventListener("change", syncScheduleEndFromStart);
  elements.openRelatedTaskFromSchedule.addEventListener("click", () => {
    const taskId = $("scheduleRelatedTask").value;
    if (!taskId) return toast("関連タスクが選択されていません", true);
    elements.scheduleDialog.close();
    navigateToTask(taskId);
  });
  elements.createTaskFromSchedule.addEventListener("click", () => {
    const id = $("scheduleId").value;
    const schedule = state.schedules.find(s => s.id === id);
    if (!schedule) return toast("保存済みの予定から作成できます", true);
    openTaskDialogFromSchedule(schedule);
  });
  $("copySchedule")?.addEventListener("click", () => {
    const id = $("scheduleId").value;
    const source = state.schedules.find(item => item.id === id);
    if (id && !source) return toast("予定が更新されました。開き直してください。", true);
    if (!source && (elements.scheduleForm.dataset.roomId !== ROOM_ID ||
        elements.scheduleForm.dataset.selectedUser !== getCurrentUser())) {
      return toast("ルームまたは利用者が変更されました。予定を開き直してください。", true);
    }
    const draft = source ? null : readScheduleDraftFromForm("draft-" + generateScheduleId());
    if (draft?.error) return toast(draft.error, true);
    elements.scheduleDialog.close();
    openScheduleCopyDialog(source || draft.schedule, { fromNewForm: !source });
  });

  $("closeScheduleCopyDialog")?.addEventListener("click", () => closeScheduleCopyDialog(true));
  $("scheduleCopyBack")?.addEventListener("click", () => closeScheduleCopyDialog(true));
  $("scheduleCopyDialog")?.addEventListener("cancel", event => {
    event.preventDefault();
    closeScheduleCopyDialog(true);
  });
  $("scheduleCopyMethod")?.addEventListener("change", syncScheduleCopyUi);
  $("scheduleCopyStartDate")?.addEventListener("change", syncScheduleCopyPreview);
  $("scheduleCopyInterval")?.addEventListener("input", syncScheduleCopyPreview);
  $("scheduleCopyMonthDay")?.addEventListener("input", syncScheduleCopyPreview);
  $("scheduleCopyNth")?.addEventListener("change", syncScheduleCopyPreview);
  $("scheduleCopyNthWeekday")?.addEventListener("change", syncScheduleCopyPreview);
  $("scheduleCopyEndMode")?.addEventListener("change", syncScheduleCopyUi);
  $("scheduleCopyCount")?.addEventListener("input", syncScheduleCopyPreview);
  $("scheduleCopyEndDate")?.addEventListener("change", syncScheduleCopyPreview);
  document.querySelectorAll("[data-copy-weekday]").forEach(input => input.addEventListener("change", syncScheduleCopyPreview));
  $("scheduleCopyAddDate")?.addEventListener("click", addScheduleCopyDateFromInput);
  $("scheduleCopyDateList")?.addEventListener("click", event => {
    const button = event.target.closest("[data-remove-copy-date]");
    if (!button) return;
    scheduleCopySelectedDates.delete(button.dataset.removeCopyDate);
    renderScheduleCopySelectedDates();
    syncScheduleCopyPreview();
  });
  $("scheduleCopyForm")?.addEventListener("submit", async event => {
    event.preventDefault();
    await submitScheduleCopy();
  });
  elements.deleteSchedule.addEventListener("click", async () => {
    const id = $("scheduleId").value;
    if (!id) return elements.scheduleDialog.close();
    if (elements.scheduleForm.dataset.roomId !== ROOM_ID
      || elements.scheduleForm.dataset.selectedUser !== getCurrentUser()) {
      return toast("ルームまたは利用者が変更されました。予定を開き直してください。", true);
    }
    const result = await requestDeleteWithSeries("schedule", id, {
      expectedRevision: Number(elements.scheduleForm.dataset.baseRevision)
    });
    if (result?.ok) {
      elements.scheduleDialog.close();
    }
  });
  elements.newTask.addEventListener("click", () => openTaskDialog());
  $("taskRecurrence")?.addEventListener("change", () => {
    applyRecurrenceDefaultsFromAnchorDate();
    syncRecurrenceUi();
  });
  $("taskRecurrenceAnchorDate")?.addEventListener("change", () => {
    applyRecurrenceDefaultsFromAnchorDate();
    syncRecurrenceUi();
  });
  ["taskRecurrenceInterval", "taskRecurrenceMonthDay", "taskRecurrenceNth", "taskRecurrenceWeekday"].forEach(id => {
    const input = $(id);
    if (!input) return;
    const update = () => {
      if (id !== "taskRecurrenceInterval") input.dataset.manual = "true";
      syncRecurrenceUi();
    };
    input.addEventListener("input", update);
    input.addEventListener("change", update);
  });
  document.querySelectorAll("[data-repeat-weekday]").forEach(input => input.addEventListener("change", syncRecurrenceUi));
  $("taskRecurrenceEndMode")?.addEventListener("change", syncRecurrenceUi);
  $("taskRecurrenceCount")?.addEventListener("input", syncRecurrenceUi);
  $("taskRecurrenceCount")?.addEventListener("change", syncRecurrenceUi);
  $("taskRecurrenceEndDate")?.addEventListener("change", syncRecurrenceUi);
  $("taskRecurrenceEndDate")?.addEventListener("input", syncRecurrenceUi);
  $("taskRecurrenceAddDate")?.addEventListener("click", addTaskRecurrenceDate);
  $("taskRecurrenceDateList")?.addEventListener("click", event => {
    const button = event.target.closest("[data-task-recurrence-date]");
    if (!button) return;
    renderTaskRecurrenceDates(taskRecurrenceDates().filter(date => date !== button.dataset.taskRecurrenceDate));
    syncRecurrenceUi();
  });

  elements.taskTemplate.addEventListener("change", () => applyTemplate(elements.taskTemplate.value));
  elements.manageTemplates.addEventListener("click", () => {
    renderTemplateManager();
    elements.templateManageDialog.showModal();
  });
  elements.closeTemplateManage.addEventListener("click", () => elements.templateManageDialog.close());
  elements.newTemplateButton.addEventListener("click", () => clearTemplateEditor());
  elements.templateManageForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    await saveTemplateFromForm();
  });
  elements.deleteTemplateButton.addEventListener("click", async () => deleteSelectedTemplate());

  elements.manageStatuses.addEventListener("click", () => {
    renderStatusManager();
    elements.statusManageDialog.showModal();
  });
  elements.closeStatusManage.addEventListener("click", () => elements.statusManageDialog.close());
  elements.statusManageForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    await addStatusFromForm();
  });

  elements.manageCategories.addEventListener("click", () => {
    renderCategoryManager();
    elements.categoryManageDialog.showModal();
  });
  elements.closeCategoryManage.addEventListener("click", () => elements.categoryManageDialog.close());
  elements.categoryManageForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    await addCategoryFromForm();
  });
  document.querySelectorAll('input[name="recurringDeleteScope"]').forEach(input =>
    input.addEventListener("change", updateRecurringDeleteDialog));
  const dismissRecurringDelete = () => {
    if (!recurringDeleteBusy) $("recurringDeleteDialog").close();
  };
  $("closeRecurringDelete")?.addEventListener("click", dismissRecurringDelete);
  $("cancelRecurringDelete")?.addEventListener("click", dismissRecurringDelete);
  $("recurringDeleteDialog")?.addEventListener("cancel", event => {
    if (recurringDeleteBusy) event.preventDefault();
  });
  $("recurringDeleteDialog")?.addEventListener("close", () => { pendingRecurringDelete = null; });
  $("recurringDeleteForm")?.addEventListener("submit", event => event.preventDefault());
  $("confirmRecurringDelete")?.addEventListener("click", confirmRecurringDelete);
  elements.closeTaskDialog.addEventListener("click", () => { clearTaskDialogContexts(); elements.taskDialog.close(); });
  elements.taskDialog.addEventListener('cancel', clearTaskDialogContexts);
  elements.taskDialog.addEventListener('close', clearTaskDialogContexts);
  elements.taskForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    await saveTaskFromForm();
  });
  elements.deleteTask.addEventListener("click", async () => {
    const id = $("taskId").value;
    if (!id) return;
    elements.deleteTask.dataset.operationKey = operationKey('task-delete', id);
    const result = await requestDeleteWithSeries("task", id, {
      base: readTaskDialogBase(id)?.deleteBase
    });
    if (result?.ok) elements.taskDialog.close();
  });
  elements.closeDetail.addEventListener("click", closeDetail);

  elements.mainContent.addEventListener("click", (event) => {
    if (!state.selectedId) return;
    const interactiveSelector = [
      "[data-task-id]",
      "button",
      "input",
      "select",
      "textarea",
      "label",
      "a",
      "dialog",
      ".dialog",
      ".timeline-actions"
    ].join(",");
    if (event.target.closest(interactiveSelector)) return;
    closeDetail();
  });
  elements.copyRoomLink?.addEventListener("click", async () => {
    const url = `${location.origin}${location.pathname}?room=${encodeURIComponent(ROOM_ID)}`;
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard-unavailable');
      await navigator.clipboard.writeText(url);
      toast("共有リンクをコピーしました");
    } catch {
      window.prompt("コピーできなかったため、次のURLを手動でコピーしてください。", url);
      toast("共有リンクを手動コピーしてください", true);
    }
  });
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
    knowledgeId: String(task.knowledgeId || ""),
    lastChange: normalizeActivityChange(task.lastChange)
  };
}

function normalizeRevision(value) {
  const revision = typeof value === "number"
    ? value
    : (typeof value === "string" && /^(?:0|[1-9]\d*)$/.test(value) ? Number(value) : NaN);
  return Number.isSafeInteger(revision) && revision >= 0 ? revision : 0;
}

const RECORD_NORMALIZERS = { tasks: normalizeTask, schedules: normalizeSchedule, knowledge: normalizeKnowledge };
const RECORD_CACHE_KEYS = { tasks: tasksKey, schedules: schedulesKey, knowledge: knowledgeKey };

function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`;
  return JSON.stringify(value);
}

function committedKey(collection, id) { return `${collection}:${id}`; }

function persistCollectionCache(collection) {
  const key = RECORD_CACHE_KEYS[collection];
  if (key) localStorage.setItem(key(), JSON.stringify(state[collection]));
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
  if (refreshDetail && state.selectedId && touched.size) state.detailDeleteBase = captureDeleteBase(state.selectedId);
  if (touched.size) {
    syncScheduleRelatedTaskOptions();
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
  if (state.selectedId && touched.size) state.detailDeleteBase = captureDeleteBase(state.selectedId);
  if (touched.size) {
    syncScheduleRelatedTaskOptions();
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
  if (action?.type === 'apply-commit' && action.sourceKind === 'todo-update') {
    // This editor was committed successfully. Render canonical values rather
    // than copying back its pre-commit fields as an unsaved draft.
    for (const change of action.changes || []) classicTodoCommittedEditIds.add(String(change.id));
  }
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
  localStorage.setItem(todosKey(), JSON.stringify(state.todos));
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
  // Origin supplies the edit-start revision. Legacy Classic calls without
  // options still use the visible current revision and the same confirmation.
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

// ドロップ位置が行の中央なら、ドラッグ方向から「前/後」を決める。
function shouldDropAfterV531(event, target, sourceId, key) {
  const rect = target.getBoundingClientRect();
  const fraction = (event.clientY - rect.top) / Math.max(1, rect.height);
  if (fraction < 0.4) return false;
  if (fraction > 0.6) return true;
  const siblings = [...(target.parentElement?.children || [])].filter(item => item.dataset?.[key]);
  const sourceIndex = siblings.findIndex(item => item.dataset[key] === sourceId);
  const targetIndex = siblings.indexOf(target);
  return sourceIndex >= 0 && targetIndex >= 0 && sourceIndex < targetIndex;
}

// PC操作用: 既存の▲▼ボタンは維持し、離れた行へは1回のトランザクションで移動する。
function todoDragPlanV531(items, sourceId, targetId, after) {
  const source = items.find(item => item.id === sourceId);
  const target = items.find(item => item.id === targetId);
  if (!source || !target || source.id === target.id) return null;
  const next = items.filter(item => item.id !== sourceId);
  const position = next.findIndex(item => item.id === targetId);
  next.splice(position + (after ? 1 : 0), 0, source);
  if (next.every((item, index) => item.id === items[index].id)) return null;
  const index = next.findIndex(item => item.id === sourceId);
  const before = next[index - 1];
  const following = next[index + 1];
  const low = before ? Number(before.order) : null;
  const high = following ? Number(following.order) : null;
  let order = before && following ? low + (high - low) / 2
    : before ? low + 1024 : following ? high - 1024 : 0;
  if (!Number.isFinite(order) || (before && !(order > low)) || (following && !(order < high))) {
    // 旧データの順序値が重複している場合だけ、現在の表示区分を再採番する。
    return next.map((item, position) => ({ id: item.id, order: position * 1024 }))
      .filter(change => items.find(item => item.id === change.id)?.order !== change.order);
  }
  return [{ id: sourceId, order }];
}

async function moveTodoByDropV531(sourceId, targetId, after, segment) {
  const owner = normalizeUser(getCurrentUser());
  const baseline = todoSegment(state.todoRaw, owner, segment, todayISO());
  const updates = todoDragPlanV531(baseline, sourceId, targetId, after);
  if (!updates?.length) return { ok: false, error: 'no-op' };
  const result = await executeWrite('todo-reorder', sourceId, async () => {
    const updateRecords = records => {
      const fresh = todoSegment(records, owner, segment, todayISO());
      if (fresh.length !== baseline.length || fresh.some((item, index) => item.id !== baseline[index].id || item.revision !== baseline[index].revision)) {
        throw new Error('revision-or-relation-mismatch');
      }
      const next = { ...records };
      const now = Date.now();
      for (const change of updates) {
        const record = records?.[change.id];
        if (!record || record.id !== change.id || record.owner !== owner) throw new Error('revision-or-relation-mismatch');
        next[change.id] = { ...record, order: change.order, revision: normalizeRevision(record.revision) + 1, updatedAt: now };
      }
      return next;
    };
    let next;
    if (state.connectionMode === 'local-only') next = updateRecords(state.todoRaw);
    else {
      const tx = await runTransaction(state.todosRef, updateRecords);
      if (!tx.committed) throw new Error('revision-or-relation-mismatch');
      next = tx.snapshot.val() || {};
    }
    applyTodoSync({ type: 'apply-commit', roomId: ROOM_ID, changes: updates.map(change => ({
      id: change.id, record: next[change.id],
      baseRevision: baseline.find(item => item.id === change.id).revision
    })) });
    return { affectedPaths: updates.map(change => `${HOME_PATH}/todos/${change.id}`) };
  });
  if (!result.ok) showWriteFailure(result, 'ドラッグによる並び順を保存できませんでした。');
  return result;
}

/* Use the rendered card/row as the native HTML drag preview instead of
   dragging the small grip icon. No cloned DOM, data changes, or ghost listeners. */
function setSortDragPreviewV338(event, source) {
  const transfer = event?.dataTransfer;
  if (!transfer || typeof transfer.setDragImage !== "function" || !(source instanceof Element)) return;
  const rect = source.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;
  const x = Math.round(Math.min(rect.width - 1, Math.max(0, event.clientX - rect.left)));
  const y = Math.round(Math.min(rect.height - 1, Math.max(0, event.clientY - rect.top)));
  try {
    transfer.setDragImage(source, x, y);
  } catch (_) {
    // Unsupported drag images fall back to the browser's default preview.
  }
}
window.WORK_BOARD_SET_SORT_DRAG_PREVIEW_V338 = setSortDragPreviewV338;

function bindTodoDragListV531(list, segment) {
  let sourceId = '';
  const clear = () => list.querySelectorAll('.todo-item').forEach(row => row.classList.remove('todo-drop-before-v531', 'todo-drop-after-v531'));
  list.addEventListener('dragstart', event => {
    const handle = event.target?.closest?.('.todo-drag-handle-v531');
    const row = handle?.closest?.('[data-todo-id]');
    if (!row || row.getAttribute('aria-busy') === 'true') return;
    sourceId = row.dataset.todoId;
    if (event.dataTransfer) { event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', sourceId); }
    setSortDragPreviewV338(event, row);
  });
  list.addEventListener('dragover', event => {
    const row = event.target?.closest?.('[data-todo-id]');
    if (!sourceId || !row || row.dataset.todoId === sourceId || row.getAttribute('aria-busy') === 'true') return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    clear();
    const rect = row.getBoundingClientRect();
    row.classList.add(shouldDropAfterV531(event, row, sourceId, 'todoId') ? 'todo-drop-after-v531' : 'todo-drop-before-v531');
  });
  list.addEventListener('drop', event => {
    const row = event.target?.closest?.('[data-todo-id]');
    if (!sourceId || !row || row.dataset.todoId === sourceId) return;
    event.preventDefault();
    const rect = row.getBoundingClientRect();
    const after = shouldDropAfterV531(event, row, sourceId, 'todoId');
    const source = sourceId;
    sourceId = '';
    clear();
    moveTodoByDropV531(source, row.dataset.todoId, after, segment);
  });
  list.addEventListener('dragend', () => { sourceId = ''; clear(); });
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

// One shared operation lock for Classic.
// UI busy indications and canonical transaction writers remain owned by Classic.
const sharedWriteCoordinator = createWorkspaceWriteCoordinator({
  operationKey,
  inFlightOperations: state.inFlightOperations,
  getConnectionMode: () => state.connectionMode,
  setOperationBusy: setOperationDisabled,
  logFailure: (key, error) => console.warn(`Write failed: ${key}`, error),
  onNetworkFailure: () => setConnectionMode('remote-degraded', '共同保存に失敗しました。再読込後に同じ操作を実行してください'),
  onSettled: kind => { if (String(kind).startsWith('todo-')) render(); }
});

// 消す操作は、先に「操作の記録」へ残し、ごみ箱へ写しを置いてから行う。どちらかに失敗したら消さない。
const TRASHED_WRITES = Object.freeze({
  'task-delete': ['delete.task', 'task'], 'schedule-delete': ['delete.schedule', 'schedule'], 'project-delete': ['delete.project', 'project'],
  'recurring-delete': ['delete.series', ''], 'knowledge-delete': ['delete.knowledge', 'knowledge'], 'knowledge-unlink': ['delete.knowledge', 'knowledge']
});
// 記録に書く対象。件名は書かず、番号（まだ無ければ内部の番号）だけにする。
const auditTaskTarget = id => projectStore.numberOf(id) ? `#${projectStore.numberOf(id)}` : id;

// targets は、消すものの番号が id と違うとき（繰り返しのまとめて削除など）にだけ渡す。
async function executeWrite(kind, id, writer, targets = null) {
  if (!TRASHED_WRITES[kind]) return sharedWriteCoordinator.execute(kind, id, writer);
  const [action, type] = TRASHED_WRITES[kind], items = targets || [{ kind: type, id }];
  return sharedWriteCoordinator.execute(kind, id, key => window.WorkBoardTrash.around(action, auditTaskTarget(items[0].id), items, () => writer(key)));
}

function setOperationDisabled(key, disabled) {
  document.querySelectorAll(`[data-operation-key="${cssEscape(key)}"]`).forEach(button => {
    button.disabled = disabled;
    button.setAttribute('aria-busy', disabled ? 'true' : 'false');
    if (button.dataset.action === 'delete') {
      if (disabled) {
        button.dataset.originalLabel ||= button.textContent;
        button.textContent = '削除中…';
      } else if (button.dataset.originalLabel) button.textContent = button.dataset.originalLabel;
    }
  });
  const kind = String(key).split(':', 1)[0];
  const button = kind.startsWith('schedule')
    ? elements.scheduleForm?.querySelector('[type="submit"]')
    : (kind.startsWith('task') || ['recurring', 'bulk'].includes(kind))
      ? (kind === 'bulk' ? elements.listView?.querySelector('[data-apply-bulk]') : elements.taskForm?.querySelector('[type="submit"]'))
      : null;
  if (button) {
    button.disabled = disabled;
    button.setAttribute('aria-busy', disabled ? 'true' : 'false');
  }
  if (kind === 'todo-create') {
    document.querySelectorAll('[data-todo-form]').forEach(form => {
      form.setAttribute('aria-busy', disabled ? 'true' : 'false');
      form.querySelectorAll('input, button').forEach(control => {
        control.disabled = disabled;
        control.setAttribute('aria-busy', disabled ? 'true' : 'false');
      });
    });
  }
  if (kind.startsWith('todo-') && kind !== 'todo-create') {
    const [, id = ''] = String(key).split(':', 2);
    document.querySelectorAll(`[data-todo-id="${cssEscape(id)}"]`).forEach(row => {
      row.setAttribute('aria-busy', disabled ? 'true' : 'false');
      row.classList.toggle('is-busy', disabled);
      row.querySelectorAll('input, button').forEach(control => {
        control.disabled = disabled;
        control.setAttribute('aria-busy', disabled ? 'true' : 'false');
      });
    });
  }
}

function showWriteFailure(result, fallback = '保存できませんでした。入力内容を確認して再試行してください') {
  if (result?.error === 'remote-content-changed' || result?.error === 'revision-or-relation-mismatch') return toast('他の更新と競合しました。最新内容を確認してください', true);
  if (result?.error === 'already-deleted') return toast('すでに削除されています。画面を更新しました。', true);
  if (result?.error === 'permission-denied') return toast('権限がないため保存できません。競合ではありません。', true);
  if (result?.error === 'network-or-read-failure') return toast('通信を確認できないため保存できません。競合ではありません。', true);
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

function getSchedulesForTask(taskId) {
  return state.schedules
    .filter(schedule => schedule.relatedTaskId === taskId)
    .sort((a,b) => new Date(a.startAt) - new Date(b.startAt));
}

function renderActivity(task, mode = "comments") {
  const history = (Array.isArray(task.history) ? task.history : []).map(item => ({ ...item, kind: "history", type: "履歴" }));
  const comments = (Array.isArray(task.comments) ? task.comments : []).map(item => ({ ...item, kind: "comment", type: item.type || "作業メモ" }));
  const items = (mode === "history" ? history : comments).sort((a,b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
  if (!items.length) {
    return mode === "history"
      ? `<p class="description compact-empty">対応履歴はまだありません。</p>`
      : `<p class="description compact-empty">コメントはまだありません。</p>`;
  }
  return items.map(item => {
    const label = item.kind === "comment" ? (item.type || "作業メモ") : "履歴";
    return `<div class="history-item activity-${item.kind}">
      <div class="comment-head compact-comment-head">
        <span class="activity-left">${userBadge(item.author)}<span class="activity-label inline-label">${escapeHtml(label)}</span></span>
        <span class="activity-time">${formatDateTime(item.createdAt)}</span>
      </div>
      <div class="activity-text">${item.deletedAt ? "削除されました" : escapeHtml(item.text)}</div>
    </div>`;
  }).join("");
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
  state.selectedId = copy.id;
  state.layout = "tasks";
  render();
  toast(together ? `タスクを${below.length + 1}件複製しました` : "タスクを複製しました");
  return {ok:true,id:copy.id};
}

function openTaskDialogWithSeed(seed = {}) {
  openTaskDialog();
  if (seed.title) $("taskTitle").value = seed.title;
  if (seed.description != null) $("taskDescription").value = String(seed.description);
  if (seed.status && [...$("taskStatus").options].some(opt => opt.value === seed.status)) $("taskStatus").value = seed.status;
  if (seed.category && [...$("taskCategory").options].some(opt => opt.value === seed.category)) $("taskCategory").value = seed.category;
  if (seed.tags) $("taskTags").value = Array.isArray(seed.tags) ? seed.tags.join(", ") : seed.tags;
  if (seed.dueDate) $("taskDueDate").value = seed.dueDate;
}

function clearTodoPromotionContext() { state.todoPromotionContext = null; }
function clearTaskDialogContexts() {
  clearTodoPromotionContext();
  state.pendingScheduleTaskLink = "";
}

function promoteTodo(todo) {
  const current = state.todos.find(row => row.id === todo?.id
    && row.owner === normalizeUser(getCurrentUser()));
  if (!current || !canPromoteTodo({ todoId: todo.id, owner: todo.owner, baseRevision: todo.revision }, current)) {
    return { ok: false, error: 'revision-or-relation-mismatch' };
  }
  if (state.inFlightOperations.has(operationKey('todo-promote', current.id))) {
    return { ok: false, error: 'in-flight' };
  }
  openTaskDialogWithSeed({ title: current.text, description: current.memo || '' });
  state.todoPromotionContext = { todoId: current.id, owner: current.owner, baseRevision: current.revision };
  return { ok: true, pending: true };
}

// タスクの追加とToDoの完了を1回で保存する。競合や通信エラーのときは
// どちらも変わらず、入力中のダイアログも開いたままになる。
async function persistPromotedTaskV559(task, context) {
  const todo = state.todos.find(row => row.id === context?.todoId);
  if (!todo || !canPromoteTodo(context, todo)
    || normalizeUser(getCurrentUser()) !== context.owner) {
    return { ok: false, error: 'revision-or-relation-mismatch', affectedPaths: [] };
  }
  const taskPath = `${SHARED_PATH}/tasks/${task.id}`;
  const todoPath = `${HOME_PATH}/todos/${context.todoId}`;
  return executeWrite('todo-promote', context.todoId, async () => {
    const source = state.todoRaw[context.todoId];
    if (!source || source.id !== context.todoId || !canPromoteTodo(context, source)
      || state.tasks.some(item => item.id === task.id)) throw new Error('revision-or-relation-mismatch');
    const now = Date.now();
    const promoted = { ...task, revision: 1 };
    const completed = {
      ...source, completed: true, completedAt: now, updatedAt: now, revision: normalizeRevision(source.revision) + 1
    };
    await commitGuardedUpdate({ [taskPath]: promoted, [todoPath]: completed }, {
      tasks: { [task.id]: -1 }, todos: { [context.todoId]: normalizeRevision(source.revision) }
    });
    applyCommittedResult({ snapshot: { tasks: { [task.id]: promoted } }, affectedPaths: [taskPath], mutationKind: 'todo-promote' });
    applyTodoSync({ type: 'apply-commit', roomId: ROOM_ID, changes: [{
      id: context.todoId, record: completed, baseRevision: context.baseRevision
    }] });
    return { committed: true, affectedPaths: [taskPath, todoPath] };
  });
}

function syncHeroUi() {
  const eyebrow = document.querySelector(".hero .eyebrow");
  const title = document.querySelector(".hero h2");
  if (!eyebrow || !title) return;

  const map = {
    today: {
      eyebrow: "TODAY WORK HUB",
      title: "本日の業務確認"
    },
    tasks: {
      eyebrow: state.taskLayout === "timeline" ? "TASK TIMELINE" : state.taskLayout === "list" ? "TASK LIST" : "TASK BOARD",
      title: "タスク進行管理"
    },
    dashboard: {
      eyebrow: "TASK INSIGHT",
      title: "進捗ダッシュボード"
    },
    schedule: {
      eyebrow: "SCHEDULE MANAGEMENT",
      title: "予定・スケジュール管理"
    },
    todos: {
      eyebrow: "PERSONAL TODO",
      title: "ToDo・個人メモ管理"
    }
  };

  const current = map[state.layout] || map.today;
  eyebrow.textContent = current.eyebrow;
  title.textContent = current.title;
}

function syncToolbarUi() {
  if (!elements.searchInput) return;
  if (state.layout === "schedule") {
    elements.searchInput.placeholder = "予定名・メモ・場所・分類で検索";
  } else if (state.layout === "todos") {
    elements.searchInput.placeholder = "ToDoページでは個人ToDoのみを表示します";
  } else {
    elements.searchInput.placeholder = "件名・内容・依頼元・タグで検索";
  }
}


function scopeHasMine(scope = state.scope) {
  return scope === "mine" || scope === "mineDone";
}

function scopeHasDone(scope = state.scope) {
  return scope === "done" || scope === "mineDone";
}

function makeScope(mine, done) {
  if (mine && done) return "mineDone";
  if (mine) return "mine";
  if (done) return "done";
  return "all";
}

function toggleScopeFilter(scope, filter) {
  const mine = scopeHasMine(scope);
  const done = scopeHasDone(scope);
  if (filter === "mine") return makeScope(!mine, done);
  if (filter === "done") return makeScope(mine, !done);
  return scope || "all";
}

function normalizeScopeForLayout() {
  // 今日ビュー・スケジュール・ToDo には「完了」の概念を出さないため、非表示中の完了絞り込みは解除する。
  if ((state.layout === "today" || state.layout === "schedule" || state.layout === "todos") && scopeHasDone()) {
    state.scope = makeScope(scopeHasMine(), false);
  }

  // スケジュール / ToDo では状態・優先度・期限系フィルターは使わないため、裏で効いたままにしない。
  if (state.layout === "schedule" || state.layout === "todos") {
    if (elements.statusFilter) elements.statusFilter.value = "";
    if (elements.priorityFilter) elements.priorityFilter.value = "";
    if (elements.overdueOnly) elements.overdueOnly.checked = false;
    if (elements.todayOnly) elements.todayOnly.checked = false;
    if (elements.pinOnly) elements.pinOnly.checked = false;
    if (elements.favoriteOnly) elements.favoriteOnly.checked = false;
  }
}

function syncNavigationUi() {
  elements.navItems.forEach(item => {
    let active = false;
    if (item.dataset.layout) {
      active = item.dataset.layout === "tasks"
        ? ["tasks", "dashboard"].includes(state.layout)
        : item.dataset.layout === state.layout;
      item.classList.toggle("active", active);
      if (active) item.setAttribute('aria-current', 'page');
      else item.removeAttribute('aria-current');
    }
    if (item.dataset.filter === "mine") active = scopeHasMine();
    if (item.dataset.filter === "favorite") active = Boolean(elements.favoriteOnly?.checked);
    if (item.dataset.filter === "done") active = scopeHasDone();
    if (item.dataset.filter) {
      item.classList.toggle("active", active);
      item.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
  });
  (elements.taskViewButtons || []).forEach(item => {
    const active = item.dataset.taskLayout === state.taskLayout && state.layout === "tasks";
    item.classList.toggle("active", active);
    item.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
  (elements.statButtons || []).forEach(item => {
    const active = item.dataset.statLayout === state.layout;
    item.classList.toggle("active", active);
    item.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
}

function normalizeTaskLayout(layout) {
  return ["board", "list", "timeline"].includes(layout) ? layout : "board";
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

function render() {
  // A user-triggered render already includes every queued remote update.
  if (subscriptionRenderFrame !== null) {
    cancelAnimationFrame(subscriptionRenderFrame);
    subscriptionRenderFrame = null;
  }
  try {
    renderCore();
  } catch (error) {
    console.error("render failed", error);
    showRenderError(error);
  }
}

function renderCore() {
  // Follow user switches even when managed by the Classic user editor.
  syncPersonalStickyContextV659();
  syncUserUi();
  syncRoomUi();
  normalizeScopeForLayout();
  syncNavigationUi();
  syncToolbarUi();
  syncHeroUi();

  const isToday = state.layout === "today";
  const isTodos = state.layout === "todos";
  const isTasks = state.layout === "tasks";
  const isDashboard = state.layout === "dashboard";
  const isSchedule = state.layout === "schedule";
  // Classic discards its hidden ToDo DOM when a different layout is shown.
  // Take a page-memory snapshot before it is hidden/removed, not after.
  if (!isTodos && !elements.todoView.hidden
    && document.documentElement.dataset.wbDisplay === 'classic') {
    rememberClassicTodoNavigationDraft();
  }
  document.body.classList.toggle("today-mode", isToday);
  document.body.classList.toggle("todo-mode", isTodos);
  document.body.classList.toggle("task-mode", isTasks);
  document.body.classList.toggle("dashboard-mode", isDashboard);
  document.body.classList.toggle("schedule-mode", isSchedule);
  renderSummary();
  renderScheduleNotificationSidebar();

  const tasks = getFilteredTasks();
  elements.todayView.hidden = !isToday;
  elements.todoView.hidden = !isTodos;
  elements.boardView.hidden = !(isTasks && state.taskLayout === "board");
  elements.listView.hidden = !(isTasks && state.taskLayout === "list");
  elements.timelineView.hidden = !(isTasks && state.taskLayout === "timeline");
  elements.dashboardView.hidden = !isDashboard;
  elements.scheduleView.hidden = !isSchedule;

  if (isToday) {
    elements.todoView.innerHTML = "";
    elements.boardView.innerHTML = "";
    elements.listView.innerHTML = "";
    elements.timelineView.innerHTML = "";
    elements.dashboardView.innerHTML = "";
    elements.scheduleView.innerHTML = "";
    renderTodayView();
  } else if (isTodos) {
    elements.todayView.innerHTML = "";
    elements.boardView.innerHTML = "";
    elements.listView.innerHTML = "";
    elements.timelineView.innerHTML = "";
    elements.dashboardView.innerHTML = "";
    elements.scheduleView.innerHTML = "";
    renderTodoView();
  } else if (isTasks && state.taskLayout === "list") {
    elements.todayView.innerHTML = "";
    elements.todoView.innerHTML = "";
    elements.boardView.innerHTML = "";
    elements.timelineView.innerHTML = "";
    elements.dashboardView.innerHTML = "";
    elements.scheduleView.innerHTML = "";
    renderList(tasks);
  } else if (isTasks && state.taskLayout === "timeline") {
    elements.todayView.innerHTML = "";
    elements.todoView.innerHTML = "";
    elements.boardView.innerHTML = "";
    elements.listView.innerHTML = "";
    elements.dashboardView.innerHTML = "";
    elements.scheduleView.innerHTML = "";
    renderTimeline(tasks);
  } else if (isDashboard) {
    elements.todayView.innerHTML = "";
    elements.todoView.innerHTML = "";
    elements.boardView.innerHTML = "";
    elements.listView.innerHTML = "";
    elements.timelineView.innerHTML = "";
    elements.scheduleView.innerHTML = "";
    renderDashboard(getDashboardFilteredTasks());
  } else if (isSchedule) {
    elements.todayView.innerHTML = "";
    elements.todoView.innerHTML = "";
    elements.boardView.innerHTML = "";
    elements.listView.innerHTML = "";
    elements.timelineView.innerHTML = "";
    elements.dashboardView.innerHTML = "";
    renderScheduleView(getFilteredSchedules());
  } else if (isTasks && state.taskLayout === "board") {
    elements.todayView.innerHTML = "";
    elements.todoView.innerHTML = "";
    elements.listView.innerHTML = "";
    elements.timelineView.innerHTML = "";
    elements.dashboardView.innerHTML = "";
    elements.scheduleView.innerHTML = "";
    renderBoard(tasks);
  } else {
    state.layout = "today";
    elements.todoView.innerHTML = "";
    elements.boardView.innerHTML = "";
    elements.listView.innerHTML = "";
    elements.timelineView.innerHTML = "";
    elements.dashboardView.innerHTML = "";
    elements.scheduleView.innerHTML = "";
    renderTodayView();
  }

  if (state.layout === "tasks") renderDetail();
  notifyPaletteNextSubscribers();
}

function showRenderError(error) {
  const message = error?.message || String(error || "不明なエラー");
  const target = elements.todayView || elements.boardView || elements.mainContent;
  if (!target) return;

  [elements.todayView, elements.todoView, elements.boardView, elements.listView, elements.timelineView, elements.dashboardView, elements.scheduleView].forEach(view => {
    if (!view) return;
    view.hidden = true;
    view.innerHTML = "";
  });

  target.hidden = false;
  target.innerHTML = `<section class="render-error">
    <h3>画面の描画中にエラーが発生しました</h3>
    <p>再読み込みしても改善しない場合は、今回の更新ファイルを確認してください。</p>
    <code>${escapeHtml(message)}</code>
  </section>`;
}

function renderSummary() {
  // Shared read-only selectors: identical status, due-date and group-assignee semantics.
  const { open, overdue, today, mine } = summarizeTaskCounters(state.tasks, {
    today: startOfToday(),
    isCompleted: isCompletedStatus,
    isMine: isCurrentUserOrGroupAssignee,
    parseDueDate: toDate
  });
  elements.openCount.textContent = `${open}件`;
  elements.overdueCount.textContent = `${overdue}件`;
  elements.todayCount.textContent = `${today}件`;
  elements.myCount.textContent = `${mine}件`;
}

function getActivityReadAt() {
  const key = activityReadAtKey();
  const saved = Number(localStorage.getItem(key));
  if (saved > 0) return saved;

  // 初回だけは現在時刻を基準にする。
  // 既存タスク・過去データを大量にお知らせしないため。
  const now = Date.now();
  localStorage.setItem(key, String(now));
  return now;
}

function setActivityReadAt(value = Date.now()) {
  localStorage.setItem(activityReadAtKey(), String(value));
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


function renderActivityPanel() {
  const items = getActivityItems();
  const importantItems = items.filter(item => item.important);
  const visibleItems = importantItems.slice(0, 10);
  const hiddenImportantCount = Math.max(0, importantItems.length - visibleItems.length);
  const otherCount = items.filter(item => !item.important).length;
  const unreadCount = items.length;
  const lastRead = Number(localStorage.getItem(activityReadAtKey())) || 0;

  return `<section class="today-panel activity-panel">
    <div class="activity-head">
      <div>
        <h4 class="activity-title activity-title-emoji">
          <span class="activity-title-bell" aria-hidden="true"><svg class="activity-bell-outline-v337" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="M18 8a6 6 0 0 0-12 0c0 6-3 7-3 9h18c0-2-3-3-3-9Z"/><path d="M10 20h4"/></svg></span>
          <span class="activity-title-text">お知らせ</span>
          ${unreadCount ? `<span class="activity-count">${unreadCount}件</span>` : ""}
        </h4>
        <p>新規追加と、見落としやすい重要更新をここで確認できます。</p>
      </div>
      <div class="activity-actions">
        <button class="ghost-button activity-read-button" type="button" data-mark-activity-read ${unreadCount ? "" : "disabled"}>確認済みにする</button>
        <span class="today-action-divider-v220" aria-hidden="true"></span>
        <button class="ghost-button today-compact-action-v176" type="button" data-layout-jump="schedule">スケジュールを見る</button>
        <button class="primary-button today-compact-action-v176" type="button" data-new-task>＋ 新しいタスク</button>
      </div>
    </div>

    ${visibleItems.length ? `
      <div class="activity-list">
        ${visibleItems.map(renderActivityItem).join("")}
      </div>
    ` : `
      <div class="activity-empty">
        <strong>新しい重要なお知らせはありません。</strong>
        <p>${lastRead ? `最終確認：${escapeHtml(formatDateTime(lastRead))}` : "確認済みの情報はありません。"}</p>
      </div>
    `}

    ${(hiddenImportantCount || otherCount) ? `
      <div class="activity-more-row">
        <p>${hiddenImportantCount ? `未表示の重要なお知らせが ${hiddenImportantCount}件 あります。` : ""}${otherCount ? ` 重要度が低い更新が ${otherCount}件 あります。` : ""}</p>
        <button class="ghost-button" type="button" data-open-activity-dialog>すべて見る</button>
      </div>
    ` : ""}
  </section>`;
}

function renderActivityItem(item) {
  const badgeClass = item.kind === "schedule" ? "schedule" : "task";
  const targetAttr = item.kind === "schedule"
    ? `data-activity-schedule="${escapeHtml(item.id)}"`
    : `data-activity-task="${escapeHtml(item.id)}"`;

  return `<button type="button" class="activity-item ${badgeClass} ${item.changeSummary ? "" : "no-change-summary"}" ${targetAttr}>
    <span class="activity-topline-v531">
      <span class="activity-kind">${escapeHtml(item.action)}</span>
      <time>${escapeHtml(formatDateTime(item.at))}</time>
    </span>
    <strong>${escapeHtml(item.title)}</strong>
    ${item.changeSummary ? `<small class="activity-change">${escapeHtml(item.changeSummary)}</small>` : ""}
    <small class="activity-meta">${escapeHtml(item.meta)}</small>
  </button>`;
}

function renderNotificationPermissionButton() {
  if (!("Notification" in window)) {
    return `<span class="notification-status unsupported">通知非対応</span>`;
  }
  if (Notification.permission === "granted") {
    return `<span class="notification-status granted">予定通知ON</span>`;
  }
  if (Notification.permission === "denied") {
    return `<span class="notification-status denied">通知ブロック中</span>`;
  }
  return `<button class="ghost-button notification-enable-button" type="button" data-enable-schedule-notifications>予定通知ON</button>`;
}

function renderScheduleNotificationSidebar() {
  const connection = elements.connectionPill;
  if (!connection) return;

  let host = document.getElementById("scheduleNotificationSidebarV220");
  if (!host) {
    host = document.createElement("div");
    host.id = "scheduleNotificationSidebarV220";
    host.className = "schedule-notification-sidebar-v220";
    host.setAttribute("aria-label", "予定通知");
    connection.insertAdjacentElement("afterend", host);
  } else if (connection.nextElementSibling !== host) {
    connection.insertAdjacentElement("afterend", host);
  }

  host.innerHTML = renderNotificationPermissionButton();
  host.querySelector("[data-enable-schedule-notifications]")?.addEventListener("click", requestScheduleNotificationPermission);
}

function bindActivityPanel(root) {
  root.querySelector("[data-mark-activity-read]")?.addEventListener("click", () => {
    setActivityReadAt(Date.now());
    render();
    toast("お知らせを確認済みにしました");
  });

  root.querySelector("[data-open-activity-dialog]")?.addEventListener("click", openActivityDialog);
  bindActivityItemActions(root);
}

function noteClassicActivityNavigationV317(){
  window.dispatchEvent(new Event('workboard:classic-surface-navigation-v317'));
}

function bindActivityItemActions(root) {
  root.querySelectorAll("[data-activity-task]").forEach(button => {
    button.addEventListener("click", () => {
      if (button.__activityClickTimer) clearTimeout(button.__activityClickTimer);
      button.__activityClickTimer = setTimeout(() => {
        button.__activityClickTimer = null;
        const task = state.tasks.find(item => item.id === button.dataset.activityTask);
        if (!task) return;
        noteClassicActivityNavigationV317();
        if (elements.activityDialog?.open) elements.activityDialog.close();
        selectTask(task.id);
      }, 220);
    });

    button.addEventListener("dblclick", event => {
      event.preventDefault();
      event.stopPropagation();
      if (button.__activityClickTimer) {
        clearTimeout(button.__activityClickTimer);
        button.__activityClickTimer = null;
      }
      const task = state.tasks.find(item => item.id === button.dataset.activityTask);
      if (!task) return;
      noteClassicActivityNavigationV317();
      if (elements.activityDialog?.open) elements.activityDialog.close();
      openTaskEditorById(task.id);
    });
  });

  root.querySelectorAll("[data-activity-schedule]").forEach(button => {
    button.addEventListener("click", () => {
      const schedule = state.schedules.find(item => item.id === button.dataset.activitySchedule);
      if (!schedule) return;
      noteClassicActivityNavigationV317();
      if (elements.activityDialog?.open) elements.activityDialog.close();
      openScheduleDialog(schedule);
    });
  });
}

function openActivityDialog() {
  const items = getActivityItems();
  const importantItems = items.filter(item => item.important);
  const otherItems = items.filter(item => !item.important);

  elements.activityDialogBody.innerHTML = `
    <div class="activity-dialog-summary">
      <strong>${items.length}件のお知らせ</strong>
      <span>重要 ${importantItems.length}件 / その他 ${otherItems.length}件</span>
    </div>

    ${importantItems.length ? `
      <section class="activity-dialog-section">
        <h3>重要なお知らせ</h3>
        <div class="activity-dialog-list">${importantItems.map(renderActivityItem).join("")}</div>
      </section>
    ` : ""}

    ${otherItems.length ? `
      <section class="activity-dialog-section">
        <h3>その他の更新</h3>
        <div class="activity-dialog-list">${otherItems.map(renderActivityItem).join("")}</div>
      </section>
    ` : ""}

    ${!items.length ? `<div class="activity-empty"><strong>お知らせはありません。</strong><p>確認が必要な追加・更新はありません。</p></div>` : ""}
  `;
  bindActivityItemActions(elements.activityDialogBody);
  elements.activityDialog.showModal();
}

function renderTodayView() {
  const today = startOfToday();
  const todayIso = todayISO();
  // Only the Today schedule/task panels participate in sidebar filtering.
  // Activity notices and personal ToDo have their own independent semantics.
  const todayAssignee = elements.assigneeFilter?.value || "";
  const todayCategory = elements.categoryFilter?.value || "";
  const todayConditions = [
    scopeHasMine() ? "自分の担当" : "",
    todayAssignee ? `担当者：${todayAssignee}` : "",
    todayCategory ? `分類：${todayCategory}` : ""
  ].filter(Boolean);
  const matchesTodaySidebarFilters = item =>
    (!todayAssignee || item.assignee === todayAssignee)
    && (!todayCategory || item.category === todayCategory);
  const emptyTodayPanel = (title, description, buttonText = "", action = "task") =>
    todayConditions.length
      ? todayEmpty("表示条件に該当する項目はありません。", "条件をクリアすると、他の予定・タスクを確認できます。", buttonText, action)
      : todayEmpty(title, description, buttonText, action);
  const filterSummary = todayConditions.length ? `
    <section class="today-filter-summary-v375" data-today-filter-summary-v375 role="status">
      <div>
        <strong>予定・タスクを絞り込み中</strong>
        <p>表示条件：${todayConditions.map(escapeHtml).join("・")}</p>
        <small>お知らせ・個人ToDoには適用しません。</small>
      </div>
      <button type="button" class="ghost-button" data-today-filter-clear-v375>条件をクリア</button>
    </section>` : "";
  const openTasks = state.tasks.filter(t => !isCompletedStatus(t.status) && normalizeText(t.status) !== normalizeText("保留") && (!scopeHasMine() || isCurrentUserOrGroupAssignee(t.assignee)) && matchesTodaySidebarFilters(t));
  const schedules = state.schedules
    .filter(s => scheduleLocalDate(s) === todayIso)
    .filter(s => !scopeHasMine() || isCurrentUserOrGroupAssignee(s.assignee))
    .filter(matchesTodaySidebarFilters)
    .sort((a,b) => new Date(a.startAt) - new Date(b.startAt));

  const overdue = openTasks.filter(isOverdue).sort(compareSmartTasks);
  const dueToday = openTasks.filter(isDueToday).sort(compareSmartTasks);
  const spare = openTasks.filter(t => !t.dueDate && normalizeText(t.status) !== normalizeText("確認待ち")).sort(compareSmartTasks).slice(0, 10);

  elements.todayView.innerHTML = `
    ${renderActivityPanel()}


    ${renderTodayTodoPreview()}

    ${filterSummary}

    <div class="today-grid">
      ${todayPanel("今日の予定", schedules.length ? schedules.map(scheduleCard).join("") : emptyTodayPanel("今日の予定はありません。", "時間指定の説明会・打合せ・立会いはスケジュールへ登録します。", "予定を追加", "schedule"))}
      ${todayPanel("期限超過", overdue.length ? overdue.map(taskCard).join("") : emptyTodayPanel("期限超過はありません。", "今すぐ対応すべき滞留タスクはありません。"))}
      ${todayPanel("今日までのタスク", dueToday.length ? dueToday.map(taskCard).join("") : emptyTodayPanel("今日までのタスクはありません。", "本日締切のタスクはありません。"))}
      ${todayPanel("空き時間にやるタスク", spare.length ? spare.map(taskCard).join("") : emptyTodayPanel("期限なしの作業はありません。", "急がない作業が出たら、期限なしで登録しておくと便利です。"))}
    </div>
  `;

  enableTodayPanelOrderingV531(elements.todayView);
  bindTaskCards(elements.todayView);
  bindScheduleCardsInRoot(elements.todayView);
  bindActivityPanel(elements.todayView);
  bindTodayTodoPreview();
  elements.todayView.querySelector("[data-today-filter-clear-v375]")?.addEventListener("click", () => elements.resetFilters.click());
  elements.todayView.querySelector("[data-new-task]")?.addEventListener("click", () => openTaskDialog());
  elements.todayView.querySelector("[data-layout-jump='schedule']")?.addEventListener("click", () => {
    state.layout = "schedule";
    render();
  });
  elements.todayView.querySelectorAll("[data-empty-action]").forEach(button => {
    button.addEventListener("click", () => {
      const action = button.dataset.emptyAction;
      if (action === "schedule") openScheduleDialog();
      else openTaskDialog();
    });
  });
}

function renderTodayTodoPreview() {
  const todos = visibleTodos();
  const open = todos.filter(todo => !todo.completed);
  const completed = todos.filter(todo => todo.completed);
  const previewItems = open.slice(0, 3);
  return `
    <section class="today-todo-preview" aria-labelledby="todayTodoPreviewTitle">
      <div class="today-todo-preview-head">
        <div>
          <span class="todo-section-label">PERSONAL TODO</span>
          <h4 id="todayTodoPreviewTitle">個人ToDo</h4>
          <p>簡易なやることだけをここで確認し、詳しい管理は左メニューの「ToDo」で行います。</p>
        </div>
        <div class="today-todo-preview-actions">
          <div class="today-todo-preview-stats">
            <span class="todo-section-chip">未完了 ${open.length}件</span>
            <span class="todo-section-chip todo-section-chip-muted">本日完了 ${completed.length}件</span>
          </div>
          <button class="ghost-button" type="button" data-layout-jump="todos">ToDoを開く</button>
        </div>
      </div>
      ${previewItems.length ? `
        <ul class="todo-preview-items">
          ${previewItems.map(todo => `
            <li class="todo-preview-item" data-todo-id="${escapeHtml(todo.id)}">
              <label class="todo-preview-checkline">
                <input type="checkbox" class="todo-preview-check" data-todo-preview-toggle="${escapeHtml(todo.id)}" ${todo.completed ? 'checked' : ''} aria-label="「${escapeHtml(todo.text)}」を完了にする" />
                <span class="todo-preview-text">${escapeHtml(todo.text)}</span>
              </label>
              <div class="todo-preview-meta">
                ${todo.memo ? '<span class="todo-preview-badge">メモあり</span>' : ''}
                <button class="todo-preview-open" type="button" data-open-todo="${escapeHtml(todo.id)}">詳細を見る</button>
              </div>
            </li>
          `).join('')}
        </ul>
      ` : `
        <div class="todo-preview-empty">
          <strong>未完了のToDoはありません。</strong>
          <p>軽い個人メモが必要になったら、ToDoページから追加できます。</p>
        </div>
      `}
    </section>
  `;
}

function openTodoWorkspace(todoId = '') {
  state.layout = 'todos';
  if (todoId) state.expandedTodoIds.add(todoId);
  closeDetail();
  render();
  if (!todoId) return;
  requestAnimationFrame(() => {
    elements.todoView?.querySelector(`[data-todo-id="${CSS.escape(todoId)}"] .todo-summary-button`)?.focus();
  });
}

function bindTodayTodoPreview() {
  const root = elements.todayView; if (!root) return;
  root.querySelector("[data-layout-jump='todos']")?.addEventListener('click', () => openTodoWorkspace());
  root.querySelectorAll('[data-todo-preview-toggle]').forEach(input => {
    input.addEventListener('change', () => toggleTodo(input.dataset.todoPreviewToggle));
  });
  root.querySelectorAll('[data-open-todo]').forEach(button => {
    button.addEventListener('click', () => openTodoWorkspace(button.dataset.openTodo));
  });
}

 // Presentation only; no changes to stored ToDo records.

let classicTodoRenderedPage = null;
let classicTodoRenderedSignature = '';

// Classic keeps unsaved edits in page memory only. No draft is written into
// Firebase or localStorage, and the server remains the canonical data source.
let classicTodoCommittedEditIds = new Set();
let classicTodoRecoveryDrafts = new Map();
let classicTodoRecoveryOwner = '';
// Short-lived in-page snapshots keyed by room and user. No new storage keys,
// observers or Firebase writes: leaving and returning use the same draft logic
// as canonical ToDo redraws.
const classicTodoNavigationDrafts = new Map();
// Only transient search text is retained per room/user. Do not persist it to
// Firebase, localStorage, or sessionStorage, and never share another user's filter.
const classicTodoSearchQueriesByOwner = new Map();
let classicTodoSearchActiveOwnerKey = '';
// A WeakMap avoids holding onto detached ToDo pages after canonical redraws.
// Clicking a navigation button blurs the editor before renderCore() captures it.
const classicTodoBlurredFocus = new WeakMap();
function trackClassicTodoEditorBlur(event) {
  const page = event.currentTarget;
  const field = event.target;
  if (!field?.matches?.('.todo-detail input, .todo-detail textarea, #todayTodoInput, #todayTodoMemo, .todo-search-input-v145')) return;
  const next = event.relatedTarget;
  // A normal move to another editor/action within ToDo is not a navigation
  // return anchor. Page-local layout jump buttons are exceptions.
  if (next && page.contains(next) && !next.closest?.('[data-layout-jump]')) {
    classicTodoBlurredFocus.delete(page);
    return;
  }
  const row = field.closest('.todo-item[data-todo-id]');
  classicTodoBlurredFocus.set(page, {
    ...(row ? { id: row.dataset.todoId, field: field.matches('textarea') ? 'memo' : 'text' }
      : { field: field.matches('.todo-search-input-v145') ? 'search' : field.id }),
    start: field.selectionStart,
    end: field.selectionEnd,
    top: field.getBoundingClientRect().top
  });
}
function classicTodoNavigationKey(owner) {
  return ROOM_ID + ':' + String(owner || '');
}
// Keep just the nearby visible IDs, not the entire long list. If another
// device deletes the current row, the next survivor takes priority.
function captureClassicTodoListAnchor(page) {
  if (!page) return null;
  const rows = [...page.querySelectorAll('.todo-list .todo-item[data-todo-id]')]
    .filter(row => !row.hidden && !row.closest('.todo-list')?.hidden && row.getClientRects().length);
  const index = rows.findIndex(row => {
    const rect = row.getBoundingClientRect();
    return rect.bottom > 0 && rect.top < window.innerHeight;
  });
  if (index < 0) return null;
  return {
    id: rows[index].dataset.todoId,
    top: rows[index].getBoundingClientRect().top,
    // Bounded neighboring IDs cover ordinary edits. Progress gives a
    // deterministic fallback if a large batch removes all 101 known rows.
    progress: rows.length > 1 ? index / (rows.length - 1) : 0,
    nextIds: rows.slice(index + 1, index + 51).map(row => row.dataset.todoId),
    previousIds: rows.slice(Math.max(0, index - 50), index).reverse().map(row => row.dataset.todoId)
  };
}
function restoreClassicTodoListAnchor(page, anchor) {
  if (!anchor) {
    // Zero-result searches have no row anchor. Show the existing reset action
    // instead of restoring an unrelated list position.
    const reset = page.querySelector('.todo-search-empty-v145:not([hidden]) .todo-search-reset-v145');
    if (reset?.getClientRects().length) reset.scrollIntoView({ block: 'nearest' });
    return;
  }
  const rows = [...page.querySelectorAll('.todo-list .todo-item[data-todo-id]')]
    .filter(row => !row.hidden && !row.closest('.todo-list')?.hidden && row.getClientRects().length);
  const byId = new Map(rows.map(row => [row.dataset.todoId, row]));
  const candidates = [anchor.id, ...(anchor.nextIds || []), ...(anchor.previousIds || [])];
  const survivingNeighbor = candidates.map(id => byId.get(id)).find(Boolean);
  // Large imports or remote batch deletions may remove the anchor plus every
  // nearby ID. Approximate the same relative reading position in the new list
  // instead of reusing a stale raw scrollTop. No new persistence is required.
  const progress = Number.isFinite(anchor.progress)
    ? Math.max(0, Math.min(1, anchor.progress)) : null;
  const target = survivingNeighbor || (rows.length && progress !== null
    ? rows[Math.round(progress * (rows.length - 1))] : null);
  if (target && Number.isFinite(anchor.top)) {
    alignClassicTodoElementAtViewportPosition(target, anchor.top);
    return;
  }
  // With no matching rows, preserve the query and expose the reset control.
  const reset = page.querySelector('.todo-search-empty-v145:not([hidden]) .todo-search-reset-v145');
  if (reset?.getClientRects().length) reset.scrollIntoView({ block: 'nearest' });
}
function rememberClassicTodoNavigationDraft() {
  if (document.documentElement.dataset.wbDisplay !== 'classic') return;
  const page = elements.todoView?.querySelector('.todo-page');
  const owner = page?.dataset.todoOwner;
  if (!page || !owner) return;
  const snapshot = captureClassicTodoDraftState(page, { departing: true });
  if (!snapshot) return;
  // Both main and page may scroll depending on the viewport and layout.
  snapshot.scrollMain = elements.mainContent?.scrollTop || 0;
  snapshot.scrollDocument = document.scrollingElement?.scrollTop || 0;
  snapshot.searchQuery = page.querySelector('.todo-search-input-v145')?.value
    ?? window.WorkBoardTodoSearchBridgeV393?.getQuery?.() ?? '';
  // Keep the same reader position when data changes on another device.
  snapshot.listAnchor = captureClassicTodoListAnchor(page);
  snapshot.roomId = ROOM_ID;
  snapshot.owner = owner;
  snapshot.recoveryDrafts = classicTodoRecoveryOwner === owner
    ? [...classicTodoRecoveryDrafts.entries()] : [];
  const ownerKey = classicTodoNavigationKey(owner);
  classicTodoNavigationDrafts.set(ownerKey, snapshot);
  classicTodoSearchQueriesByOwner.set(ownerKey, snapshot.searchQuery);
}

function captureClassicTodoDraftState(page, { departing = false } = {}) {
  if (!page) return null;
  const drafts = [];
  page.querySelectorAll('.todo-item[data-todo-id]').forEach(row => {
    if (classicTodoCommittedEditIds.has(row.dataset.todoId)) return;
    const title = row.querySelector('.todo-detail input');
    const memo = row.querySelector('.todo-detail textarea');
    if (!title || !memo || (title.value === row.dataset.todoEditBaseText
      && memo.value === row.dataset.todoEditBaseMemo)) return;
    drafts.push({
      id: row.dataset.todoId,
      text: title.value,
      memo: memo.value,
      baseRevision: Number(row.dataset.todoEditBaseRevision),
      baseText: row.dataset.todoEditBaseText || '',
      baseMemo: row.dataset.todoEditBaseMemo || '',
      expanded: !row.querySelector('.todo-detail')?.hidden,
      compareOpen: Boolean(row.querySelector('.todo-edit-compare-v529')?.open),
      comparedVersion: row.dataset.todoEditComparedVersion || '',
      resolveText: row.querySelector('[data-todo-resolve-field="text"]')?.value || '',
      resolveMemo: row.querySelector('[data-todo-resolve-field="memo"]')?.value || ''
    });
  });
  const active = document.activeElement;
  let focus = null;
  if (active && page.contains(active)) {
    const row = active.closest?.('.todo-item[data-todo-id]');
    if (row && active.matches('.todo-detail input, .todo-detail textarea')) {
      focus = { id: row.dataset.todoId,
        field: active.matches('textarea') ? 'memo' : 'text' };
    } else if (active.id === 'todayTodoInput' || active.id === 'todayTodoMemo') {
      focus = { field: active.id };
    } else if (active.matches('.todo-search-input-v145')) {
      focus = { field: 'search' };
    }
    if (focus) {
      focus.start = active.selectionStart;
      focus.end = active.selectionEnd;
      focus.top = active.getBoundingClientRect().top;
    }
  }
  // The current focus is often the sidebar button by the time we capture.
  // Use the editor's last blur only for deliberate layout/user navigation;
  // ordinary Firebase redraws must not steal focus from unrelated controls.
  if (!focus && departing) focus = classicTodoBlurredFocus.get(page) || null;
  return {
    drafts,
    focus,
    newText: page.querySelector('#todayTodoInput')?.value || '',
    newMemo: page.querySelector('#todayTodoMemo')?.value || '',
    composeOpen: Boolean(page.querySelector('.todo-compose-details')?.open),
    scrollTop: document.scrollingElement?.scrollTop || 0
  };
}

function showClassicTodoEditConflict(row, latest) {
  if (row.querySelector('.todo-edit-conflict-v527')) return;
  const detail = row.querySelector('.todo-detail');
  const save = row.querySelector('.todo-detail-save');
  const title = row.querySelector('.todo-detail input');
  const memo = row.querySelector('.todo-detail textarea');
  if (!detail || !save || !title || !memo) return;
  row.dataset.todoEditConflict = 'true';
  row.dataset.todoEditComparedVersion = JSON.stringify([
    latest.revision, latest.text, latest.memo || ''
  ]);
  save.disabled = true;

  const alert = document.createElement('div');
  alert.className = 'todo-edit-conflict-v527';
  alert.setAttribute('role', 'status');
  const headline = document.createElement('strong');
  headline.textContent = '別の操作で更新されています';
  const message = document.createElement('p');
  message.textContent = '入力中の内容は残っています。最新内容と比較してから編集し直してください。古い改訂番号での保存や自動結合は行いません。';

  const compare = document.createElement('details');
  compare.className = 'todo-edit-compare-v529';
  const summary = document.createElement('summary');
  summary.textContent = '自分の下書きと共有の最新内容を比較';
  const grid = document.createElement('div');
  grid.className = 'todo-edit-compare-columns-v529';
  const column = (label, kind) => {
    const panel = document.createElement('section');
    panel.className = 'todo-edit-version-v529 todo-edit-' + kind + '-v529';
    if (kind === 'latest') panel.classList.add('todo-edit-latest-v527');
    panel.setAttribute('aria-label', label);
    const heading = document.createElement('h6');
    heading.textContent = label;
    const titleLabel = document.createElement('small');
    titleLabel.textContent = 'やること';
    const titleText = document.createElement('p');
    titleText.className = 'todo-edit-compare-title-v529';
    const memoLabel = document.createElement('small');
    memoLabel.textContent = 'メモ';
    const memoText = document.createElement('p');
    memoText.className = 'todo-edit-compare-memo-v529';
    panel.append(heading, titleLabel, titleText, memoLabel, memoText);
    return { panel, titleText, memoText };
  };
  const mine = column('自分の下書き（未保存）', 'mine');
  const remote = column('共有の最新内容', 'latest');
  grid.append(mine.panel, remote.panel);
  const differences = document.createElement('p');
  differences.className = 'todo-edit-differences-v529';
  differences.setAttribute('aria-live', 'polite');
  let refreshSelectionPreview = () => {};
  // The local editor remains editable, but Save is blocked until the user
  // explicitly chooses the latest baseline. No implicit merge or write.
  const differenceLabel = (draft, base, server) => {
    if (draft === server) return '同じ内容';
    if (draft !== base && server !== base) return '両方が変更';
    if (server !== base) return '共有側が変更';
    if (draft !== base) return '自分だけ変更';
    return '差分あり';
  };
  const refreshComparison = () => {
    const current = state.todoRaw[row.dataset.todoId] || latest;
    mine.titleText.textContent = title.value || '（空欄）';
    mine.memoText.textContent = memo.value || '（なし）';
    remote.titleText.textContent = current.text || '（空欄）';
    remote.memoText.textContent = current.memo || '（なし）';
    differences.textContent = 'やること：' +
      differenceLabel(title.value.trim(), row.dataset.todoEditBaseText || '', current.text) +
      '　／　メモ：' +
      differenceLabel(memo.value.trim(), row.dataset.todoEditBaseMemo || '', current.memo || '');
    refreshSelectionPreview();
  };
  title.addEventListener('input', refreshComparison);
  memo.addEventListener('input', refreshComparison);
  refreshComparison();
  compare.append(summary, differences, grid);

  // Selection only revises the local form; it must never write to Firebase.
  // For differing fields the user must make an explicit choice. Identical
  // fields may safely preselect the local value without losing information.
  const resolution = document.createElement('section');
  resolution.className = 'todo-edit-resolution-v530';
  resolution.setAttribute('aria-label', '項目ごとに取り込む内容を選択');
  const resolutionHeading = document.createElement('h6');
  resolutionHeading.textContent = '編集に使う内容を選ぶ';
  const resolutionHelp = document.createElement('p');
  resolutionHelp.textContent = '件名とメモを別々に選択できます。ここでは共有データを保存しません。選択後に内容を確認して、通常の「内容を保存」で確定してください。';
  const choices = document.createElement('div');
  choices.className = 'todo-edit-resolution-choices-v530';
  const createChoice = (field, label, localValue, remoteValue) => {
    const holder = document.createElement('label');
    holder.className = 'todo-edit-resolution-field-v530';
    const caption = document.createElement('span');
    caption.textContent = label;
    const select = document.createElement('select');
    select.dataset.todoResolveField = field;
    select.className = 'todo-edit-resolution-select-v530';
    for (const [value, name] of [
      ['', '取り込む内容を選択'],
      ['mine', '自分の下書き'],
      ['latest', '共有の最新内容']
    ]) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = name;
      select.appendChild(option);
    }
    select.value = localValue === remoteValue ? 'mine' : '';
    holder.append(caption, select);
    choices.appendChild(holder);
    return select;
  };
  const titleChoice = createChoice('text', 'やること', title.value.trim(), latest.text);
  const memoChoice = createChoice('memo', 'メモ', memo.value.trim(), latest.memo || '');
  const preview = document.createElement('div');
  preview.className = 'todo-edit-resolution-preview-v530';
  preview.setAttribute('aria-live', 'polite');
  const previewText = document.createElement('p');
  previewText.className = 'todo-edit-preview-text-v530';
  const previewMemo = document.createElement('p');
  previewMemo.className = 'todo-edit-preview-memo-v530';
  preview.append(previewText, previewMemo);
  const resume = document.createElement('button');
  resume.type = 'button';
  resume.className = 'ghost-button todo-edit-resume-v530';
  resume.textContent = '選択した内容で編集を再開';
  resume.disabled = true;
  const selectedValue = (choice, draft, remote) =>
    choice.value === 'mine' ? draft : (choice.value === 'latest' ? remote : null);
  refreshSelectionPreview = () => {
    const current = state.todoRaw[row.dataset.todoId] || latest;
    const textValue = selectedValue(titleChoice, title.value, current.text);
    const memoValue = selectedValue(memoChoice, memo.value, current.memo || '');
    previewText.textContent = 'やること：' + (textValue === null ? '未選択' : textValue || '（空欄）');
    previewMemo.textContent = 'メモ：' + (memoValue === null ? '未選択' : memoValue || '（なし）');
    resume.disabled = textValue === null || memoValue === null
      || !textValue.trim() || textValue.length > TODO_MAX_LENGTH
      || memoValue.length > TODO_MEMO_MAX_LENGTH;
  };
  titleChoice.addEventListener('change', refreshSelectionPreview);
  memoChoice.addEventListener('change', refreshSelectionPreview);
  refreshSelectionPreview();
  resolution.append(resolutionHeading, resolutionHelp, choices, preview, resume);

  const copy = document.createElement('button');
  copy.type = 'button';
  copy.className = 'ghost-button todo-edit-copy-v529';
  copy.textContent = '自分の下書きをコピー';
  copy.addEventListener('click', async () => {
    const content = 'やること：' + title.value + '\nメモ：\n' + memo.value;
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard-unavailable');
      await navigator.clipboard.writeText(content);
      toast('下書きをコピーしました');
    } catch {
      // Some browser/privacy settings prohibit clipboard access. Show an
      // explicitly selectable text area instead of losing the recovery path.
      let fallback = alert.querySelector('.todo-edit-copy-fallback-v529');
      if (!fallback) {
        fallback = document.createElement('textarea');
        fallback.className = 'todo-edit-copy-fallback-v529';
        fallback.readOnly = true;
        fallback.rows = 5;
        fallback.setAttribute('aria-label', '手動コピーする下書き');
        alert.appendChild(fallback);
      }
      fallback.value = content;
      fallback.focus();
      fallback.select();
      toast('下書きを選択しました。コピーして保管してください。');
    }
  });

  const applySelectedRevision = (current, nextText, nextMemo) => {
    // A successful rebase changes only the local editor baseline, and existing
    // optimistic-concurrency checks still protect the eventual save.
    title.value = nextText;
    memo.value = nextMemo;
    row.dataset.todoEditBaseText = current.text;
    row.dataset.todoEditBaseMemo = current.memo || '';
    row.dataset.todoEditBaseRevision = String(current.revision);
    delete row.dataset.todoEditConflict;
    delete row.dataset.todoEditComparedVersion;
    if (nextText.trim() !== current.text || nextMemo.trim() !== (current.memo || '')) {
      row.dataset.todoDraftDirtyV527 = 'true';
    } else {
      delete row.dataset.todoDraftDirtyV527;
    }
    save.disabled = false;
    title.removeEventListener('input', refreshComparison);
    memo.removeEventListener('input', refreshComparison);
    alert.remove();
    title.dispatchEvent(new Event('input', { bubbles: true }));
    title.focus({ preventScroll: true });
  };
  resume.addEventListener('click', () => {
    const current = state.todoRaw[row.dataset.todoId];
    if (!row.isConnected || !current || current.owner !== normalizeUser(getCurrentUser())) {
      toast('元のToDoが見つかりません。下書きをコピーしてください。', true);
      return;
    }
    // Do not rebase to a revision that changed after the user reviewed the
    // comparison. Require a fresh review instead of silently picking new text.
    if (Number(current.revision) !== Number(latest.revision)
      || current.text !== latest.text || (current.memo || '') !== (latest.memo || '')) {
      toast('共有データが再度変更されました。最新内容を確認してください。', true);
      render();
      return;
    }
    const nextText = selectedValue(titleChoice, title.value, current.text);
    const nextMemo = selectedValue(memoChoice, memo.value, current.memo || '');
    if (nextText === null || nextMemo === null || !nextText.trim()
      || nextText.length > TODO_MAX_LENGTH || nextMemo.length > TODO_MEMO_MAX_LENGTH) return;
    const fieldName = choice => choice.value === 'mine' ? '自分の下書き' : '共有の最新内容';
    const confirmed = window.confirm('やること：' + fieldName(titleChoice)
      + '\nメモ：' + fieldName(memoChoice)
      + '\nこの組み合わせで編集を再開しますか？'
      + '\nこの操作ではまだ共有データを保存しません。');
    if (!confirmed) return;
    applySelectedRevision(current, nextText, nextMemo);
  });

  const reload = document.createElement('button');
  reload.type = 'button';
  reload.className = 'ghost-button todo-edit-reload-v527';
  reload.textContent = '最新の内容で編集し直す';
  reload.addEventListener('click', () => {
    if (!window.confirm('現在入力中の未保存内容を破棄して、最新の内容を読み込みますか？')) return;
    const current = state.todoRaw[row.dataset.todoId];
    if (!current || current.owner !== normalizeUser(getCurrentUser())) {
      toast('元のToDoは表示できません。入力内容をコピーしてください。', true);
      return;
    }
    applySelectedRevision(current, current.text, current.memo || '');
  });
  const actions = document.createElement('div');
  actions.className = 'todo-edit-conflict-actions-v529';
  actions.append(copy, reload);
  alert.append(headline, message, compare, resolution, actions);
  detail.appendChild(alert);
}

function restoreClassicTodoDraftState(page, snapshot, { fromNavigation = false, preserveSearchViewport = false } = {}) {
  if (!page) return;
  const owner = normalizeUser(getCurrentUser());
  if (classicTodoRecoveryOwner !== owner) {
    classicTodoRecoveryDrafts.clear();
    classicTodoRecoveryOwner = owner;
  }
  if (snapshot) {
    const title = page.querySelector('#todayTodoInput');
    const memo = page.querySelector('#todayTodoMemo');
    if (title) title.value = snapshot.newText;
    if (memo) memo.value = snapshot.newMemo;
    const details = page.querySelector('.todo-compose-details');
    if (details) details.open = snapshot.composeOpen;
  }

  // Previously disappeared drafts remain recoverable while this user stays
  // in the current tab. If an item reappears, move its draft back to the row.
  const drafts = new Map(classicTodoRecoveryDrafts);
  for (const [id, draft] of snapshot?.recoveryDrafts || []) drafts.set(id, draft);
  for (const draft of snapshot?.drafts || []) drafts.set(draft.id, draft);
  const recovery = new Map();
  for (const [id, draft] of drafts) {
    const row = page.querySelector('.todo-item[data-todo-id="' + cssEscape(id) + '"]');
    const current = state.todoRaw[id];
    if (!row || !current || current.owner !== owner) {
      recovery.set(id, draft);
      continue;
    }
    const title = row.querySelector('.todo-detail input');
    const memo = row.querySelector('.todo-detail textarea');
    const detail = row.querySelector('.todo-detail');
    if (!title || !memo || !detail) continue;
    // If the draft already equals the newly committed state, use the
    // canonical values and revision rather than presenting a false conflict.
    if (draft.text.trim() === current.text && draft.memo.trim() === (current.memo || '')) continue;
    title.value = draft.text;
    memo.value = draft.memo;
    row.dataset.todoEditBaseRevision = String(draft.baseRevision);
    row.dataset.todoEditBaseText = draft.baseText;
    row.dataset.todoEditBaseMemo = draft.baseMemo;
    row.dataset.todoDraftDirtyV527 = 'true';
    const expanded = draft.expanded || Number(draft.baseRevision) !== Number(current.revision);
    detail.hidden = !expanded;
    row.classList.toggle('is-expanded', expanded);
    row.querySelector('.todo-summary-button')?.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    const chevron = row.querySelector('.todo-chevron');
    if (chevron) chevron.textContent = expanded ? '⌃' : '⌄';
    if (expanded) state.expandedTodoIds.add(id);
    else state.expandedTodoIds.delete(id);
    if (Number(draft.baseRevision) !== Number(current.revision)
      || draft.baseText !== current.text || draft.baseMemo !== (current.memo || '')) {
      showClassicTodoEditConflict(row, current);
      const compare = row.querySelector('.todo-edit-compare-v529');
      if (compare && draft.compareOpen) compare.open = true;
      // Preserve decisions across unrelated subscribed data changes. A change
      // to this ToDo's latest revision invalidates previous choices.
      const latestVersion = JSON.stringify([
        current.revision, current.text, current.memo || ''
      ]);
      if (draft.comparedVersion && draft.comparedVersion === latestVersion) {
        for (const [field, value] of [['text', draft.resolveText], ['memo', draft.resolveMemo]]) {
          const select = row.querySelector('[data-todo-resolve-field="' + field + '"]');
          if (select && ['mine', 'latest'].includes(value)) {
            select.value = value;
            select.dispatchEvent(new Event('change', { bubbles: true }));
          }
        }
      }
    }
  }
  classicTodoRecoveryDrafts = recovery;
  if (recovery.size) {
    const block = document.createElement('section');
    block.className = 'todo-draft-recovery-v527';
    block.setAttribute('aria-label', '一覧から移動・削除されたToDoの下書き');
    const heading = document.createElement('h5');
    heading.textContent = '一覧から移動・削除されたToDoの未保存内容';
    block.appendChild(heading);
    for (const [id, draft] of recovery) {
      const item = document.createElement('article');
      const note = document.createElement('p');
      note.textContent = '対象のToDoは現在の一覧にありません。下書きをコピーして保管してください。';
      const saved = document.createElement('textarea');
      saved.readOnly = true;
      saved.rows = 5;
      saved.value = 'やること：' + draft.text + '\nメモ：\n' + draft.memo;
      saved.setAttribute('aria-label', '回収用の未保存ToDo');
      const copy = document.createElement('button');
      copy.type = 'button';
      copy.className = 'ghost-button';
      copy.textContent = '入力内容をコピー';
      copy.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(saved.value);
          toast('下書きをコピーしました');
        } catch (_) {
          saved.focus();
          saved.select();
          toast('文章を選択しました。コピーして保存してください。');
        }
      });
      const dismiss = document.createElement('button');
      dismiss.type = 'button';
      dismiss.className = 'ghost-button';
      dismiss.textContent = '下書きを閉じる';
      dismiss.addEventListener('click', () => {
        if (!window.confirm('この下書きを画面から消しますか？')) return;
        classicTodoRecoveryDrafts.delete(id);
        item.remove();
        if (!block.querySelector('article')) block.remove();
      });
      item.append(note, saved, copy, dismiss);
      block.appendChild(item);
    }
    page.querySelector('.todo-workspace')?.appendChild(block);
  }

  const focus = snapshot?.focus;
  if (focus) requestAnimationFrame(() => {
    const active = document.activeElement;
    const navigationControl = fromNavigation && (
      active?.matches?.('.nav-item[data-layout="todos"]')
      || active?.closest?.('[data-layout-jump="todos"], [data-open-todo]')
    );
    if (state.layout !== 'todos' || document.documentElement.dataset.wbDisplay !== 'classic'
      || elements.todoView?.querySelector('.todo-page') !== page
      || (![document.body, document.documentElement].includes(active) && !navigationControl)) return;
    const field = focus.id
      ? page.querySelector('.todo-item[data-todo-id="' + cssEscape(focus.id) + '"] .todo-detail '
          + (focus.field === 'memo' ? 'textarea' : 'input'))
      : (focus.field === 'search'
        ? page.querySelector('.todo-search-input-v145')
        : page.querySelector('#' + focus.field));
    if (!field || !field.getClientRects().length) return;
    // When an item was deleted, the list/recovery reset already owns the
    // viewport. Restore the search caret without undoing the row alignment.
    if (preserveSearchViewport && focus.field === 'search') {
      field.focus({ preventScroll: true });
    } else if (!focusClassicTodoActionAtViewportPosition(field, focus.top)) return;
    if (focus.start != null && focus.end != null) {
      field.setSelectionRange(focus.start, focus.end);
    }
  });
}

function renderTodoView() {
  // Other collection subscriptions also call renderCore(). Reuse the Classic
  // ToDo DOM when its own canonical data and write state are unchanged, so a
  // background task/schedule update cannot erase an unsaved ToDo draft.
  const isClassicTodo = document.documentElement?.dataset?.wbDisplay === 'classic';
  const signature = isClassicTodo ? JSON.stringify([
    ROOM_ID, normalizeUser(getCurrentUser()), todayISO(),
    todoDataSignature(state.todoRaw, normalizeUser(getCurrentUser())),
    [...state.inFlightOperations.keys()].filter(key => key.startsWith('todo-')).sort()
  ]) : '';
  const currentPage = elements.todoView?.querySelector('.todo-page');
  if (isClassicTodo && currentPage && currentPage === classicTodoRenderedPage
    && signature === classicTodoRenderedSignature) return;
  const currentOwner = isClassicTodo ? normalizeUser(getCurrentUser()) : '';
  const navigationKey = isClassicTodo ? classicTodoNavigationKey(currentOwner) : '';
  const switchingClassicTodoOwner = isClassicTodo && Boolean(currentPage?.dataset.todoOwner)
    && currentPage.dataset.todoOwner !== currentOwner;
  if (isClassicTodo && classicTodoSearchActiveOwnerKey !== navigationKey) {
    // A shared ToDo search bridge must never carry the previous user's query
    // into a newly selected account, including when switching outside ToDo.
    // The previous owner's snapshot was saved before the account changed.
    classicTodoSearchActiveOwnerKey = navigationKey;
    const ownerQuery = classicTodoNavigationDrafts.get(navigationKey)?.searchQuery
      ?? classicTodoSearchQueriesByOwner.get(navigationKey) ?? '';
    window.WorkBoardTodoSearchBridgeV393?.setQuery?.(ownerQuery);
  }
  const navigationDraft = isClassicTodo
    ? classicTodoNavigationDrafts.get(navigationKey) : null;
  const previousDraftState = isClassicTodo && currentPage
    && currentPage.dataset.todoOwner === currentOwner
    ? captureClassicTodoDraftState(currentPage)
    : (navigationDraft?.owner === currentOwner && navigationDraft?.roomId === ROOM_ID
      ? navigationDraft : null);
  // Direct saves and user navigation already own their focus restoration.
  // Capture this anchor only for subscribed updates to the current user's list.
  const subscribedListAnchor = isClassicTodo && subscribedRenderActive
    && currentPage?.dataset.todoOwner === currentOwner && !elements.todoView.hidden
    ? captureClassicTodoListAnchor(currentPage) : null;
  classicTodoCommittedEditIds.clear();
  // Snapshot search focus before canonical rendering replaces the search sidecar.
  // Only restore an actively focused search, never steal focus from a ToDo editor.
  const previousSearch = elements.todoView?.querySelector('.todo-search-input-v145');
  // A focused search in the departing user's page is never the new user's
  // redraw anchor. Navigation snapshots already restore each owner's caret.
  const searchAnchor = previousSearch && !switchingClassicTodoOwner
    && document.activeElement === previousSearch
    ? { start: previousSearch.selectionStart, end: previousSearch.selectionEnd,
        top: previousSearch.getBoundingClientRect().top }
    : null;
  const todos = visibleTodos();
  const open = todos.filter(todo => !todo.completed);
  const completed = todos.filter(todo => todo.completed);
  const memoCount = todos.filter(todo => String(todo.memo || '').trim()).length;

  elements.todoView.innerHTML = `
    <section class="todo-page">
      <header class="todo-page-head">
        <div>
          <span class="todo-section-label">PERSONAL TODO</span>
          <h3>ToDo・個人メモ</h3>
          <p>タスクほど重くない個人用のやることをまとめる専用ページです。詳細メモや並び替え、タスク化もここで行えます。</p>
        </div>
        <div class="todo-page-actions">
          <button class="ghost-button" type="button" data-layout-jump="today">今日ビューに戻る</button>
          <button class="primary-button" type="button" data-layout-jump="tasks">正式タスクを見る</button>
        </div>
      </header>
      <section class="todo-page-stats" aria-label="ToDoの件数サマリー">
        <article class="todo-page-stat-card">
          <small>未完了</small>
          <strong>${open.length}件</strong>
          <span>今日動かす個人ToDo</span>
        </article>
        <article class="todo-page-stat-card">
          <small>本日完了</small>
          <strong>${completed.length}件</strong>
          <span>完了済みの控え</span>
        </article>
        <article class="todo-page-stat-card">
          <small>メモあり</small>
          <strong>${memoCount}件</strong>
          <span>詳細メモを付けたToDo</span>
        </article>
      </section>
      <section class="today-todos todo-workspace" aria-labelledby="todoWorkspaceTitle">
        <div class="today-todos-head todo-workspace-head">
          <div>
            <h4 id="todoWorkspaceTitle">ToDoを追加する</h4>
            <p>簡単なやることはタイトルだけで追加できます。必要ならメモも残せます。</p>
          </div>
          <span class="todo-section-chip">自分だけに表示</span>
        </div>
        <form class="todo-create-form" data-todo-form>
          <div class="todo-compose-main">
            <label class="todo-input-stack">
              <span>やること</span>
              <input id="todayTodoInput" maxlength="${TODO_MAX_LENGTH}" autocomplete="off" placeholder="例：備品を確認する" />
            </label>
            <button class="primary-button todo-add-button" type="submit" data-operation-key="todo-create:form">＋ 追加</button>
          </div>
          <details class="todo-compose-details">
            <summary>＋ メモを追加（任意）</summary>
            <label class="todo-input-stack" for="todayTodoMemo">
              <span>メモ</span>
              <textarea id="todayTodoMemo" maxlength="${TODO_MEMO_MAX_LENGTH}" rows="3" placeholder="補足、確認先、注意点など"></textarea>
            </label>
          </details>
        </form>
        <p class="todo-privacy-note">${session.account ? "ToDoとメモは、ログインしている本人だけが見られます。" : "ToDoとメモは、この端末の中だけに保存されます。"}</p>
        <div class="todo-lists" data-todo-lists></div>
      </section>
    </section>
  `;

  bindTodoWorkspace(elements.todoView);
  if (isClassicTodo) {
    classicTodoRenderedPage = elements.todoView?.querySelector('.todo-page');
    classicTodoRenderedPage.dataset.todoOwner = normalizeUser(getCurrentUser());
    classicTodoRenderedPage.addEventListener('focusout', trackClassicTodoEditorBlur);
    classicTodoRenderedSignature = signature;
    const fromNavigation = Boolean(navigationDraft && previousDraftState === navigationDraft);
    if (fromNavigation) {
      classicTodoNavigationDrafts.delete(navigationKey);
      // The search sidecar owns the query. Restore via its existing bridge
      // instead of creating a second filter state or persistent storage.
      const searchBridge = window.WorkBoardTodoSearchBridgeV393;
      if (searchBridge?.getQuery?.() !== navigationDraft.searchQuery) {
        searchBridge?.setQuery?.(navigationDraft.searchQuery ?? '');
      }
      classicTodoSearchQueriesByOwner.set(navigationKey, navigationDraft.searchQuery ?? '');
      const restoredPage = classicTodoRenderedPage;
      // MutationObserver adopts the ToDo search/filter before this frame.
      // Restore scroll, then align the same visible item even when a remote
      // update inserted or removed rows while another menu was open.
      requestAnimationFrame(() => {
        if (state.layout !== 'todos' || document.documentElement.dataset.wbDisplay !== 'classic'
          || elements.todoView?.querySelector('.todo-page') !== restoredPage
          || normalizeUser(getCurrentUser()) !== navigationDraft.owner) return;
        if (elements.mainContent) elements.mainContent.scrollTop = navigationDraft.scrollMain;
        if (document.scrollingElement) document.scrollingElement.scrollTop = navigationDraft.scrollDocument;
        restoreClassicTodoListAnchor(restoredPage, navigationDraft.listAnchor);
      });
    } else if (subscribedListAnchor) {
      const updatedPage = classicTodoRenderedPage;
      requestAnimationFrame(() => {
        if (state.layout !== 'todos' || document.documentElement.dataset.wbDisplay !== 'classic'
          || elements.todoView?.querySelector('.todo-page') !== updatedPage
          || normalizeUser(getCurrentUser()) !== currentOwner) return;
        restoreClassicTodoListAnchor(updatedPage, subscribedListAnchor);
      });
    }
    if (switchingClassicTodoOwner && !fromNavigation) {
      // A first-time account has no saved viewport. Do not reuse the departing
      // account's scroller position, which may open this user's list mid-way.
      const initialPage = classicTodoRenderedPage;
      requestAnimationFrame(() => {
        if (state.layout !== 'todos' || document.documentElement.dataset.wbDisplay !== 'classic'
          || elements.todoView?.querySelector('.todo-page') !== initialPage
          || normalizeUser(getCurrentUser()) !== currentOwner) return;
        if (elements.mainContent) elements.mainContent.scrollTop = 0;
        if (document.scrollingElement) document.scrollingElement.scrollTop = 0;
      });
    }
    restoreClassicTodoDraftState(classicTodoRenderedPage, previousDraftState, {
      fromNavigation, preserveSearchViewport: fromNavigation || Boolean(subscribedListAnchor)
    });
  }
  if (searchAnchor) {
    // ToDo tools adopt the new .todo-page via a root MutationObserver.
    // The next frame runs after that adoption without introducing another observer.
    requestAnimationFrame(() => {
      if (state.layout !== 'todos' || document.documentElement.dataset.wbDisplay !== 'classic'
        || ![document.body, document.documentElement].includes(document.activeElement)) return;
      const search = elements.todoView?.querySelector('.todo-search-input-v145');
      if (!search || !search.getClientRects().length) return;
      // The subscribed list anchor is the scroll owner. Search still retains
      // its focus and selection, but must not reverse that position correction.
      if (!subscribedListAnchor) {
        const delta = search.getBoundingClientRect().top - searchAnchor.top;
        if (Math.abs(delta) > 1) {
          const scroller = document.scrollingElement || document.documentElement;
          scroller.scrollTop += delta;
        }
      }
      search.focus({ preventScroll: true });
      if (searchAnchor.start != null && searchAnchor.end != null) {
        search.setSelectionRange(searchAnchor.start, searchAnchor.end);
      }
    });
  }
  elements.todoView.querySelector("[data-layout-jump='today']")?.addEventListener('click', () => {
    state.layout = 'today';
    render();
  });
  elements.todoView.querySelector("[data-layout-jump='tasks']")?.addEventListener('click', () => {
    state.layout = 'tasks';
    render();
  });
}

// Keep the same visible action at the same viewport position after Classic's
// canonical ToDo redraw. Shared by detail save and completion transitions.
function alignClassicTodoElementAtViewportPosition(element, previousTop) {
  if (!element?.getClientRects().length) return false;
  const delta = element.getBoundingClientRect().top - previousTop;
  if (Math.abs(delta) > 1) {
    let scrollParent = element.parentElement;
    while (scrollParent && scrollParent !== document.documentElement) {
      const style = getComputedStyle(scrollParent);
      if (/auto|scroll/.test(style.overflowY)
        && scrollParent.scrollHeight > scrollParent.clientHeight + 1) break;
      scrollParent = scrollParent.parentElement;
    }
    const scroller = scrollParent || document.scrollingElement || document.documentElement;
    scroller.scrollTop += delta;
  }
  return true;
}

function focusClassicTodoActionAtViewportPosition(control, previousTop) {
  if (!control || control.disabled || !alignClassicTodoElementAtViewportPosition(control, previousTop)) return false;
  control.focus({ preventScroll: true });
  return true;
}

function bindTodoWorkspace(root = elements.todoView) {
  if (!root) return;
  const listRoot = root.querySelector('[data-todo-lists]');
  const form = root.querySelector('[data-todo-form]');
  const input = root.querySelector('#todayTodoInput');
  const memoInput = root.querySelector('#todayTodoMemo');
  const composeDetails = root.querySelector('.todo-compose-details');
  if (!listRoot || !form || !input || !memoInput) return;
  const todos = visibleTodos(); const open = todos.filter(todo => !todo.completed); const completed = todos.filter(todo => todo.completed);

  const buildActionButton = ({ label, action, className = '', disabled = false, title = '', ariaLabel = '', icon = '' }) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `todo-action ${className}`.trim();
    button.disabled = disabled;
    button.dataset.todoAction = action;
    if (title) button.title = title;
    if (ariaLabel) button.setAttribute('aria-label', ariaLabel);
    if (icon) {
      const mark = document.createElement('span'); mark.className = 'todo-action-icon'; mark.setAttribute('aria-hidden', 'true'); mark.textContent = icon; button.append(mark);
    }
    if (label) { const text = document.createElement('span'); text.className = 'todo-action-label'; text.textContent = label; button.append(text); }
    return button;
  };

  const buildList = (items, label, done) => {
    const section = document.createElement('section'); section.className = `todo-list${done ? ' is-completed' : ''}`;
    const heading = document.createElement('div'); heading.className = 'todo-list-heading';
    const headingTitle = document.createElement('h5'); headingTitle.textContent = label;
    const count = document.createElement('span'); count.className = 'todo-count'; count.textContent = `${items.length}件`;
    heading.append(headingTitle, count); section.append(heading);
    if (!items.length) {
      const empty = document.createElement('p'); empty.className = 'todo-empty'; empty.textContent = done ? '本日完了したやることはありません。' : 'やることを追加するとここに表示されます。'; section.append(empty); return section;
    }
    const ul = document.createElement('ul'); ul.className = 'todo-items';
    items.forEach((todo, index) => {
      const busy = state.inFlightOperations.has(operationKey('todo-toggle', todo.id)) || state.inFlightOperations.has(operationKey('todo-delete', todo.id)) || state.inFlightOperations.has(operationKey('todo-reorder', todo.id)) || state.inFlightOperations.has(operationKey('todo-promote', todo.id)) || state.inFlightOperations.has(operationKey('todo-update', todo.id));
      const expanded = state.expandedTodoIds.has(todo.id);
      const row = document.createElement('li'); row.className = `todo-item${busy ? ' is-busy' : ''}${expanded ? ' is-expanded' : ''}`; row.dataset.todoId = todo.id; row.setAttribute('aria-busy', busy ? 'true' : 'false');
      // The editor's starting revision must not advance with a remote redraw.
      row.dataset.todoEditBaseRevision = String(todo.revision);
      row.dataset.todoEditBaseText = todo.text;
      row.dataset.todoEditBaseMemo = todo.memo || '';

      const dragHandle = document.createElement('span');
      dragHandle.className = 'todo-drag-handle-v531';
      dragHandle.textContent = '⠿';
      dragHandle.title = 'PCではここをドラッグして並べ替え（スマホは▲▼）';
      dragHandle.setAttribute('aria-hidden', 'true');
      dragHandle.draggable = !busy;
      row.append(dragHandle);
      const check = document.createElement('input'); check.className = 'todo-check'; check.type = 'checkbox'; check.checked = todo.completed; check.disabled = busy; check.setAttribute('aria-label', `「${todo.text}」を${todo.completed ? '未完了' : '完了'}にする`); check.addEventListener('change', async () => {
        const sourceControl = row.querySelector('.todo-state-toggle-v144') || check;
        const previousTop = sourceControl.getBoundingClientRect().top;
        const focused = document.activeElement;
        const fromCurrentAction = focused === sourceControl || focused === check
          || focused === document.body || focused === document.documentElement;
        const visibleSiblings = [...(row.parentElement?.children || [])]
          .filter(item => item.classList.contains('todo-item') && !item.hidden && item.getClientRects().length);
        const position = visibleSiblings.indexOf(row);
        const neighborIds = [visibleSiblings[position + 1]?.dataset.todoId,
          visibleSiblings[position - 1]?.dataset.todoId].filter(Boolean);
        const result = await toggleTodo(todo.id);
        // Failed writes and switches to other screens must not move the cursor.
        if (!result?.ok || !fromCurrentAction || state.layout !== 'todos'
          || document.documentElement.dataset.wbDisplay !== 'classic') return;
        // The root observer adds the visible completion buttons after the
        // canonical redraw. Use one frame, not another permanent observer.
        requestAnimationFrame(() => {
          if (state.layout !== 'todos' || document.documentElement.dataset.wbDisplay !== 'classic'
            || ![document.body, document.documentElement].includes(document.activeElement)) return;
          const page = elements.todoView?.querySelector('.todo-page');
          if (!page) return;
          const usable = control => Boolean(control && !control.disabled && control.getClientRects().length);
          const toggleForId = id => page.querySelector(
            `[data-todo-id="${cssEscape(id)}"] .todo-state-toggle-v144`);
          // Continue with the next visible item in the original section.
          // When the section becomes empty, choose the closest usable action.
          const neighbor = neighborIds.map(toggleForId).find(usable);
          const sameTodo = toggleForId(todo.id);
          // If filtering leaves this as the only visible row, keep the
          // completion action focused after it moves between sections.
          // Search/reset controls are fallback actions, not competitors
          // for an available ToDo button just because they are closer.
          const fallbacks = [
            page.querySelector('.todo-list.is-completed .todo-completed-toggle-v145'),
            page.querySelector('.todo-search-reset-v145'),
            page.querySelector('.todo-search-input-v145')
          ].filter(usable);
          const closestFallback = fallbacks.sort((a, b) =>
            Math.abs(a.getBoundingClientRect().top - previousTop)
              - Math.abs(b.getBoundingClientRect().top - previousTop))[0];
          focusClassicTodoActionAtViewportPosition(
            neighbor || (usable(sameTodo) ? sameTodo : closestFallback), previousTop
          );
        });
      }); row.append(check);

      const content = document.createElement('div'); content.className = 'todo-content';
      const summary = document.createElement('button'); summary.type = 'button'; summary.className = 'todo-summary-button'; summary.disabled = busy; summary.setAttribute('aria-expanded', expanded ? 'true' : 'false'); summary.setAttribute('aria-controls', `todo-detail-${todo.id}`);
      const title = document.createElement('span'); title.className = 'todo-text'; title.textContent = todo.text;
      const summaryMeta = document.createElement('span'); summaryMeta.className = 'todo-summary-meta';
      const memoBadge = document.createElement('span'); memoBadge.className = `todo-memo-indicator${todo.memo ? ' has-memo' : ''}`; memoBadge.textContent = todo.memo ? 'メモあり' : '詳細・メモ';
      const chevron = document.createElement('span'); chevron.className = 'todo-chevron'; chevron.setAttribute('aria-hidden', 'true'); chevron.textContent = expanded ? '⌃' : '⌄';
      summaryMeta.append(memoBadge, chevron); summary.append(title, summaryMeta); content.append(summary);

      const detail = document.createElement('div'); detail.className = 'todo-detail'; detail.id = `todo-detail-${todo.id}`; detail.hidden = !expanded;
      const detailGrid = document.createElement('div'); detailGrid.className = 'todo-detail-grid';
      const titleLabel = document.createElement('label'); titleLabel.innerHTML = '<span>やること</span>';
      const titleInput = document.createElement('input'); titleInput.type = 'text'; titleInput.maxLength = TODO_MAX_LENGTH; titleInput.value = todo.text; titleInput.disabled = busy; titleLabel.append(titleInput);
      const memoLabel = document.createElement('label'); memoLabel.className = 'todo-memo-field'; memoLabel.innerHTML = '<span>メモ</span>';
      const note = document.createElement('textarea'); note.rows = 4; note.maxLength = TODO_MEMO_MAX_LENGTH; note.value = todo.memo || ''; note.placeholder = '補足、確認先、注意点など'; note.disabled = busy; memoLabel.append(note);
      detailGrid.append(titleLabel, memoLabel); detail.append(detailGrid);
      const detailFooter = document.createElement('div'); detailFooter.className = 'todo-detail-footer';
      const detailHint = document.createElement('span'); detailHint.textContent = 'タスク化すると、メモは「内容・メモ」へ引き継がれます。';
      const save = document.createElement('button'); save.type = 'button'; save.className = 'todo-detail-save'; save.textContent = '内容を保存'; save.disabled = busy;
      save.dataset.operationKey = operationKey('todo-update', todo.id);
      save.addEventListener('click', async () => {
        // A successful canonical ToDo write redraws this entire list. Restore
        // the same action and its on-screen position instead of losing focus
        // or sending the user back to the beginning of a long mobile list.
        const oldTop = save.getBoundingClientRect().top;
        const baseRevision = Number(row.dataset.todoEditBaseRevision);
        const result = await updateTodoDetails(todo.id, titleInput.value, note.value, { revision: baseRevision });
        if (!result?.ok && result?.error === 'revision-or-relation-mismatch') {
          showWriteFailure(result, 'ほかの端末による変更を確認してください。');
          render(); // Repaint latest data, retaining this unsaved draft.
        }
        if (!result?.ok || state.layout !== 'todos'
          || document.documentElement.dataset.wbDisplay !== 'classic') return;
        const currentRow = elements.todoView?.querySelector(`[data-todo-id="${cssEscape(todo.id)}"]`);
        const currentSave = currentRow?.querySelector('.todo-detail-save');
        if (!currentSave || currentSave.disabled || !currentSave.getClientRects().length) return;

        focusClassicTodoActionAtViewportPosition(currentSave, oldTop);
      });
      detailFooter.append(detailHint, save); detail.append(detailFooter); content.append(detail); row.append(content);

      summary.addEventListener('click', () => {
        const nextExpanded = detail.hidden;
        detail.hidden = !nextExpanded;
        row.classList.toggle('is-expanded', nextExpanded);
        summary.setAttribute('aria-expanded', nextExpanded ? 'true' : 'false');
        chevron.textContent = nextExpanded ? '⌃' : '⌄';
        if (nextExpanded) state.expandedTodoIds.add(todo.id); else state.expandedTodoIds.delete(todo.id);
      });

      const actions = document.createElement('div'); actions.className = 'todo-actions';
      const segment = done ? 'completed-today' : 'open';
      const move = document.createElement('div'); move.className = 'todo-move-actions'; move.setAttribute('aria-label', '並び替え');
      const up = buildActionButton({ action: 'up', className: 'todo-move-button', disabled: busy || index === 0, title: '上へ移動', ariaLabel: `「${todo.text}」を上へ移動`, icon: '▲' });
      up.dataset.operationKey = operationKey('todo-reorder', todo.id); up.addEventListener('click', () => reorderTodo(todo.id, -1, segment));
      const down = buildActionButton({ action: 'down', className: 'todo-move-button', disabled: busy || index === items.length - 1, title: '下へ移動', ariaLabel: `「${todo.text}」を下へ移動`, icon: '▼' });
      down.dataset.operationKey = operationKey('todo-reorder', todo.id); down.addEventListener('click', () => reorderTodo(todo.id, 1, segment));
      move.append(up, down);
      const promote = buildActionButton({ label: 'タスク化', action: 'promote', className: 'todo-promote-button', disabled: busy, title: '正式タスクへ引き継ぐ', ariaLabel: `「${todo.text}」をタスク化`, icon: '↗' });
      promote.dataset.operationKey = operationKey('todo-promote', todo.id); promote.addEventListener('click', () => promoteTodo(todo));
      const del = buildActionButton({ label: '削除', action: 'delete', className: 'todo-delete-button', disabled: busy, title: 'このやることを削除', ariaLabel: `「${todo.text}」を削除`, icon: '×' });
      del.dataset.operationKey = operationKey('todo-delete', todo.id); del.addEventListener('click', () => deleteTodo(todo.id));
      actions.append(move, promote, del); row.append(actions); ul.append(row);
    });
    bindTodoDragListV531(ul, done ? 'completed-today' : 'open');
    section.append(ul); return section;
  };

  listRoot.replaceChildren(buildList(open, '未完了', false), buildList(completed, '本日完了', true));
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const result = await createTodo(input.value, memoInput.value);
    if (result?.ok) {
      const currentInput = root.querySelector('#todayTodoInput');
      const currentMemo = root.querySelector('#todayTodoMemo');
      const currentDetails = root.querySelector('.todo-compose-details');
      if (currentInput) currentInput.value = '';
      if (currentMemo) currentMemo.value = '';
      if (currentDetails) currentDetails.open = false;
      currentInput?.focus();
      toast('やることを追加しました');
    } else if (result?.ok === false && result.error !== 'invalid-input') showWriteFailure(result, 'やることを追加できませんでした。入力は残っています。');
  });
}

const TODAY_PANEL_KEYS_V531 = ['schedule', 'overdue', 'due-today', 'spare'];

function todayPanelOrderKeyV531() {
  return `workBoardTodayPanelOrderV531:${ROOM_ID}:${normalizeUser(getCurrentUser())}`;
}

function readTodayPanelOrderV531() {
  let saved = [];
  try {
    const raw = JSON.parse(localStorage.getItem(todayPanelOrderKeyV531()) || '[]');
    if (Array.isArray(raw)) saved = raw.filter(id => TODAY_PANEL_KEYS_V531.includes(id));
  } catch (_) {}
  return [...new Set([...saved, ...TODAY_PANEL_KEYS_V531])];
}

function moveTodayPanelV531(source, target, after = false) {
  const original = readTodayPanelOrderV531();
  if (source === target || !original.includes(source) || !original.includes(target)) return;
  const next = original.filter(id => id !== source);
  next.splice(next.indexOf(target) + (after ? 1 : 0), 0, source);
  if (next.every((id, i) => id === original[i])) return;
  try { localStorage.setItem(todayPanelOrderKeyV531(), JSON.stringify(next)); }
  catch (_) { toast('表示順を保存できませんでした。', true); return; }
  renderTodayView();
}

function enableTodayPanelOrderingV531(root) {
  const grid = root?.querySelector('.today-grid');
  if (!grid) return;
  const original = [...grid.children].filter(node => node.classList.contains('today-panel'));
  if (original.length !== TODAY_PANEL_KEYS_V531.length) return;
  const panels = new Map();
  original.forEach((panel, index) => {
    const key = TODAY_PANEL_KEYS_V531[index];
    panel.dataset.todayPanelId = key;
    panels.set(key, panel);
    const heading = panel.querySelector(':scope > h4');
    if (!heading) return;
    const wrap = document.createElement('div');
    wrap.className = 'today-panel-sort-head-v531';
    panel.insertBefore(wrap, heading);
    wrap.appendChild(heading);
    const controls = document.createElement('span');
    controls.className = 'today-panel-sort-controls-v531';
    const button = (direction, label) => {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'today-panel-shift-v531';
      el.textContent = label;
      el.title = direction < 0 ? 'この項目を上へ移動' : 'この項目を下へ移動';
      el.setAttribute('aria-label', `${heading.textContent}を${direction < 0 ? '前' : '後'}へ移動`);
      el.addEventListener('click', () => {
        const order = readTodayPanelOrderV531();
        const position = order.indexOf(key);
        const neighbor = order[position + direction];
        if (neighbor) moveTodayPanelV531(key, neighbor, direction > 0);
      });
      return el;
    };
    const up = button(-1, '↑');
    const down = button(1, '↓');
    controls.append(up, down);
    const handle = document.createElement('span');
    handle.className = 'today-panel-drag-v531';
    handle.textContent = '⠿';
    handle.title = 'PCではドラッグして表示順を変更できます';
    handle.setAttribute('aria-hidden', 'true');
    handle.draggable = true;
    handle.addEventListener('dragstart', event => {
      grid.dataset.draggingTodayPanel = key;
      event.dataTransfer?.setData('text/plain', key);
      if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
      setSortDragPreviewV338(event, panel);
    });
    controls.append(handle);
    wrap.append(controls);
    panel.dataset.todayShiftReady = '1';
    panel._todayShiftButtonsV531 = [up, down];
  });
  const order = readTodayPanelOrderV531();
  order.forEach(key => { const panel = panels.get(key); if (panel) grid.appendChild(panel); });
  order.forEach((key, index) => {
    const buttons = panels.get(key)?._todayShiftButtonsV531;
    if (buttons) { buttons[0].disabled = index === 0; buttons[1].disabled = index === order.length - 1; }
  });
  const clearMarks = () => grid.querySelectorAll('.today-panel').forEach(panel => {
    panel.classList.remove('is-drop-before-v531', 'is-drop-after-v531');
  });
  grid.addEventListener('dragover', event => {
    const target = event.target?.closest?.('[data-today-panel-id]');
    const source = grid.dataset.draggingTodayPanel;
    if (!target || !source || target.dataset.todayPanelId === source) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    clearMarks();
    const rect = target.getBoundingClientRect();
    target.classList.add(shouldDropAfterV531(event, target, source, 'todayPanelId') ? 'is-drop-after-v531' : 'is-drop-before-v531');
  });
  grid.addEventListener('drop', event => {
    const target = event.target?.closest?.('[data-today-panel-id]');
    const source = grid.dataset.draggingTodayPanel;
    if (!target || !source || target.dataset.todayPanelId === source) return;
    event.preventDefault();
    const rect = target.getBoundingClientRect();
    const after = shouldDropAfterV531(event, target, source, 'todayPanelId');
    delete grid.dataset.draggingTodayPanel;
    clearMarks();
    moveTodayPanelV531(source, target.dataset.todayPanelId, after);
  });
  grid.addEventListener('dragend', () => { delete grid.dataset.draggingTodayPanel; clearMarks(); });
}
function todayPanel(title, body) {
  return `<section class="today-panel">
    <h4>${escapeHtml(title)}</h4>
    <div class="today-panel-body">${body}</div>
  </section>`;
}

function todayEmpty(title, desc, buttonText = "", action = "task") {
  return `<div class="today-empty">
    <strong>${escapeHtml(title)}</strong>
    <p>${escapeHtml(desc)}</p>
    ${buttonText ? `<button type="button" class="ghost-button" data-empty-action="${escapeHtml(action)}">${escapeHtml(buttonText)}</button>` : ""}
  </div>`;
}

// 描き直しで作り直された検索欄へ、すぐに戻す。次の文字を打つまでに戻らないと、入力が抜ける。
function restoreScheduleSearchFocus(selection) {
  const restore = () => {
    const input = elements.scheduleView?.querySelector('.schedule-search-v176 input');
    if (!input || document.activeElement === input) return;
    input.focus({ preventScroll: true });
    try { input.setSelectionRange(selection.start, selection.end); } catch (_) {}
  };
  restore();
  requestAnimationFrame(restore);
}

function bindScheduleSearchProxy() {
  const input = elements.scheduleView?.querySelector('.schedule-search-v176 input');
  const original = elements.searchInput;
  if (!input || !original) return;

  let isComposing = false;
  const sync = () => {
    if (isComposing) return;
    const selection = {
      start: input.selectionStart ?? input.value.length,
      end: input.selectionEnd ?? input.value.length
    };
    original.value = input.value;
    original.dispatchEvent(new Event('input', { bubbles: true }));
    restoreScheduleSearchFocus(selection);
  };

  input.addEventListener('compositionstart', () => { isComposing = true; });
  input.addEventListener('compositionend', () => {
    isComposing = false;
    sync();
  });
  input.addEventListener('input', event => {
    if (event.isComposing || isComposing) return;
    sync();
  });
  input.addEventListener('search', sync);
}

 


 

function renderScheduleView(schedules) {
  syncScheduleTodayAnchor();
  const rangeLabel = formatScheduleRangeLabel();
  const body = state.scheduleDisplayMode === "calendar"
    ? renderScheduleCalendar(schedules)
    : renderScheduleList(schedules);

  elements.scheduleView.innerHTML = `
    <div class="schedule-head">
      <div class="schedule-toolbar-v176">
        <div class="schedule-toolbar-controls-v176">
          <button type="button" class="primary-button schedule-new-button" data-new-schedule>＋ 新しい予定</button>

          <div class="schedule-control-group">
            <span>表示期間</span>
            <div class="segmented-buttons">
              <button type="button" class="schedule-range ${state.scheduleRange === "today" ? "active" : ""}" data-schedule-range="today">今日</button>
              <button type="button" class="schedule-range ${state.scheduleRange === "week" ? "active" : ""}" data-schedule-range="week" title="今日から7日間を表示します">7日間</button>
              <button type="button" class="schedule-range ${state.scheduleRange === "month" ? "active" : ""}" data-schedule-range="month">今月</button>
            </div>
          </div>

          <div class="schedule-control-group">
            <span>表示日を移動</span>
            <div class="segmented-buttons">
              <button type="button" class="schedule-range" data-schedule-move="prev" ${state.scheduleRange === "today" ? 'disabled aria-disabled="true" title="「今日」表示中は移動できません"' : ''}>← 前へ</button>
              <button type="button" class="schedule-range" data-schedule-move="today">今日へ</button>
              <button type="button" class="schedule-range" data-schedule-move="next" ${state.scheduleRange === "today" ? 'disabled aria-disabled="true" title="「今日」表示中は移動できません"' : ''}>次へ →</button>
            </div>
          </div>

          <div class="schedule-control-group">
            <span>表示形式</span>
            <div class="segmented-buttons">
              <button type="button" class="schedule-range ${state.scheduleDisplayMode === "list" ? "active" : ""}" data-schedule-mode="list">一覧</button>
              <button type="button" class="schedule-range ${state.scheduleDisplayMode === "calendar" ? "active" : ""}" data-schedule-mode="calendar">月カレンダー</button>
            </div>
          </div>
        </div>

        <div class="schedule-toolbar-utility-v176">
          <div class="schedule-date-v176" aria-label="現在の表示日">
            <span class="schedule-range-label">${escapeHtml(rangeLabel)}</span>
          </div>
          <label class="schedule-search-v176">
            <span aria-hidden="true">⌕</span>
            <input type="search" autocomplete="off" aria-label="予定を検索" placeholder="予定名・メモ・場所・分類で検索" value="${escapeHtml(elements.searchInput?.value || '')}" />
          </label>
        </div>
      </div>
    </div>

    ${body}
  `;

  elements.scheduleView.querySelectorAll("[data-schedule-range]").forEach(button => {
    button.addEventListener("click", () => {
      state.scheduleRange = button.dataset.scheduleRange;
      if (state.scheduleRange === "today") syncScheduleTodayAnchor();
      if (state.scheduleRange !== "month" && state.scheduleDisplayMode === "calendar") state.scheduleDisplayMode = "list";
      localStorage.setItem(scheduleRangeKey(), state.scheduleRange);
      localStorage.setItem(scheduleDisplayModeKey(), state.scheduleDisplayMode);
      render();
    });
  });
  elements.scheduleView.querySelectorAll("[data-schedule-move]").forEach(button => {
    button.addEventListener("click", () => moveScheduleAnchor(button.dataset.scheduleMove));
  });
  elements.scheduleView.querySelectorAll("[data-schedule-mode]").forEach(button => {
    button.addEventListener("click", () => setScheduleDisplayMode(button.dataset.scheduleMode));
  });
  elements.scheduleView.querySelector("[data-new-schedule]")?.addEventListener("click", () => openScheduleDialog());
  bindScheduleSearchProxy();
  elements.scheduleView.querySelectorAll("[data-new-schedule-empty]").forEach(button => button.addEventListener("click", () => openScheduleDialog()));
  bindScheduleCardEvents();
}

function renderScheduleList(schedules) {
  const grouped = groupSchedulesByDate(schedules);
  return `<div class="schedule-list">
    ${schedules.length ? Object.entries(grouped).map(([date, items]) => scheduleDayGroup(date, items)).join("") : emptyScheduleMessage()}
  </div>`;
}

function renderScheduleCalendar(schedules) {
  const range = getScheduleRange();
  const monthStart = range.start;
  const monthEnd = range.end;
  const firstDay = monthStart.getDay();
  const totalDays = daysInMonth(monthStart);
  const today = todayISO();
  const cells = [];
  for (let i = 0; i < firstDay; i += 1) cells.push(`<div class="calendar-cell muted"></div>`);
  for (let day = 1; day <= totalDays; day += 1) {
    const date = new Date(monthStart.getFullYear(), monthStart.getMonth(), day);
    const iso = toISODate(date);
    const items = schedules.filter(schedule => scheduleLocalDate(schedule) === iso);
    const dayClass = dayKindClass(date);
    const holidayName = getJapaneseHolidayName(date);
    cells.push(`<div class="calendar-cell ${iso === today ? "today" : ""} ${dayClass}" data-calendar-date="${escapeHtml(iso)}">
      <div class="calendar-date ${dayClass}">${day}${holidayName ? `<small>${escapeHtml(holidayName)}</small>` : ""}</div>
      <div class="calendar-items">
        ${items.slice(0, 4).map(schedule => `<button type="button" class="calendar-schedule" data-schedule-id="${escapeHtml(schedule.id)}">
          <span>${escapeHtml(formatScheduleTime(schedule.startAt))}</span>${escapeHtml(schedule.title)}
        </button>`).join("")}
        ${items.length > 4 ? `<small>＋${items.length - 4}件</small>` : ""}
      </div>
    </div>`);
  }

  return `<section class="schedule-calendar">
    <div class="calendar-head">
      <h4>${monthStart.getFullYear()}年 ${monthStart.getMonth()+1}月</h4>
      <span>${schedules.filter(s => {
        const start = new Date(s.startAt);
        return start >= monthStart && start < monthEnd;
      }).length}件</span>
    </div>
    <div class="calendar-weekdays">
      ${["日","月","火","水","木","金","土"].map((d, index) => `<span class="${index === 0 ? "sunday" : index === 6 ? "saturday" : ""}">${d}</span>`).join("")}
    </div>
    <div class="calendar-grid">${cells.join("")}</div>
  </section>`;
}

function setScheduleDisplayMode(mode) {
  state.scheduleDisplayMode = normalizeScheduleDisplayMode(mode);
  if (state.scheduleDisplayMode === "calendar") state.scheduleRange = "month";
  localStorage.setItem(scheduleDisplayModeKey(), state.scheduleDisplayMode);
  localStorage.setItem(scheduleRangeKey(), state.scheduleRange);
  render();
}

function normalizeScheduleDisplayMode(mode) {
  return ["list", "calendar"].includes(mode) ? mode : "list";
}

function bindScheduleCardsInRoot(root) {
  root.querySelectorAll("[data-related-task-id]").forEach(button => {
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      navigateToTask(button.dataset.relatedTaskId);
    });
  });
  root.querySelectorAll("[data-schedule-id]").forEach(card => {
    card.addEventListener("click", () => {
      const schedule = state.schedules.find(s => s.id === card.dataset.scheduleId);
      if (schedule) openScheduleDialog(schedule);
    });
  });
}

function bindScheduleCardEvents() {
  elements.scheduleView.querySelectorAll("[data-related-task-id]").forEach(button => {
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      navigateToTask(button.dataset.relatedTaskId);
    });
  });
  elements.scheduleView.querySelectorAll("[data-schedule-id]").forEach(card => {
    card.addEventListener("click", () => {
      const schedule = state.schedules.find(s => s.id === card.dataset.scheduleId);
      if (schedule) {
        openScheduleDialog(schedule);
      }
    });
  });
  elements.scheduleView.querySelectorAll("[data-calendar-date]").forEach(cell => {
    cell.addEventListener("dblclick", (event) => {
      if (event.target.closest("[data-schedule-id]")) return;
      openScheduleDialog(newScheduleSeedForDate(cell.dataset.calendarDate));
    });
  });
}

function syncScheduleTodayAnchor({ rerender = false } = {}) {
  if (state.scheduleRange !== "today") return false;
  const today = todayISO();
  if (state.scheduleAnchor === today) return false;
  state.scheduleAnchor = today;
  localStorage.setItem(scheduleAnchorKey(), state.scheduleAnchor);
  if (rerender) render();
  return true;
}

function installScheduleTodayLifecycle() {
  let dayBoundaryTimerV359 = 0;
  const sync = () => syncScheduleTodayAnchor({ rerender: state.layout === "schedule" });
  const clearDayBoundaryV359 = () => {
    if (!dayBoundaryTimerV359) return;
    clearTimeout(dayBoundaryTimerV359);
    dayBoundaryTimerV359 = 0;
  };
  const armDayBoundaryV359 = () => {
    clearDayBoundaryV359();
    if (document.hidden) return;
    const now = new Date();
    const next = new Date(now);
    next.setHours(24, 0, 0, 0);
    const delay = Math.max(1, next.getTime() - now.getTime());
    dayBoundaryTimerV359 = setTimeout(() => {
      dayBoundaryTimerV359 = 0;
      sync();
      armDayBoundaryV359();
    }, delay);
  };
  const resumeDayBoundaryV359 = () => {
    sync();
    armDayBoundaryV359();
  };
  sync();
  armDayBoundaryV359();
  window.addEventListener("pageshow", resumeDayBoundaryV359);
  window.addEventListener("focus", resumeDayBoundaryV359);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) clearDayBoundaryV359();
    else resumeDayBoundaryV359();
  });
}

function moveScheduleAnchor(direction) {
  if (state.scheduleRange === "today" && ["prev", "next"].includes(direction)) {
    syncScheduleTodayAnchor({ rerender: true });
    return;
  }
  if (direction === "today") {
    state.scheduleAnchor = todayISO();
  } else {
    const base = getScheduleAnchorDate();
    if (state.scheduleRange === "month") {
      state.scheduleAnchor = toISODate(addMonths(startOfMonth(base), direction === "next" ? 1 : -1));
    } else if (state.scheduleRange === "week") {
      state.scheduleAnchor = toISODate(addDays(base, direction === "next" ? 7 : -7));
    } else {
      state.scheduleAnchor = toISODate(addDays(base, direction === "next" ? 1 : -1));
    }
  }
  localStorage.setItem(scheduleAnchorKey(), state.scheduleAnchor);
  render();
}


function scheduleDayGroup(date, items, options = {}) {
  const day = parseISODate(date);
  const dayClass = day ? dayKindClass(day) : "";
  const holidayName = day ? getJapaneseHolidayName(day) : "";
  const dayLabel = day ? `${date}（${["日","月","火","水","木","金","土"][day.getDay()]}）` : date;
  return `<section class="schedule-day ${options.showEmpty ? "day-expanded" : ""}">
    <h4><span class="schedule-day-label ${dayClass}">${escapeHtml(dayLabel)}${holidayName ? `<small>${escapeHtml(holidayName)}</small>` : ""}</span><span>${items.length}件</span></h4>
    <div class="schedule-cards">${items.length ? items.map(scheduleCard).join("") : (options.showEmpty ? emptyScheduleMessage("この日の予定はありません。") : "")}</div>
  </section>`;
}


const SCHEDULE_REMINDER_BEFORE_MS = 15 * 60 * 1000;
// お知らせの表示は全画面共通。reminders-v152.js と Origin からも同じものを使う。
const reminderCenter = createReminderCenter();
window.WorkBoardReminderCenter = reminderCenter;
reminderCenter.configure({
  scope: () => `${ROOM_ID}:${getCurrentUser()}`,
  darkMode: () => document.documentElement.dataset.wbDisplay === "modern"
    ? document.getElementById("modernOriginRoot")?.dataset.theme === "dark"
    : document.documentElement.dataset.wbColorMode === "dark",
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
  localStorage.setItem(scheduleReminderSeenKey(), JSON.stringify(map || {}));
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
    until,
    open: () => openScheduleDialog(state.schedules.find(item => item.id === schedule.id) || schedule)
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

function scheduleCard(schedule) {
  const related = getRelatedTaskTitle(schedule.relatedTaskId);
  return `<article class="schedule-card" data-schedule-id="${escapeHtml(schedule.id)}">
    <div class="schedule-time">
      <strong>${escapeHtml(formatScheduleTime(schedule.startAt))}</strong>
      <span>${escapeHtml(formatScheduleTime(schedule.endAt))}</span>
    </div>
    <div class="schedule-main">
      <h5>${escapeHtml(schedule.title)}</h5>
      <div class="task-meta">
        ${userBadge(schedule.assignee)}
        ${categoryBadge(schedule.category)}
        ${schedule.location ? `<span class="badge location-badge">📍 ${escapeHtml(schedule.location)}</span>` : ""}
        ${relatedTaskButton(schedule)}
      </div>
      ${schedule.memo ? `<p>${escapeHtml(schedule.memo)}</p>` : ""}
    </div>
  </article>`;
}

function emptyScheduleMessage(title = "予定はありません。") {
  return `<div class="empty-schedule">
    <strong>${escapeHtml(title)}</strong>
    <p>日時が決まっている説明会・打合せ・立会いなどは、ここに登録できます。</p>
    <button type="button" class="ghost-button" data-new-schedule-empty>＋ 予定を追加</button>
  </div>`;
}

function getFilteredSchedules(range = getScheduleRange()) {
  return state.schedules
    .filter(schedule => {
      const start = new Date(schedule.startAt);
      if (Number.isNaN(start.getTime())) return false;
      if (start < range.start || start >= range.end) return false;
      if (scopeHasMine() && !isCurrentUserOrGroupAssignee(schedule.assignee)) return false;
      if (elements.assigneeFilter.value && schedule.assignee !== elements.assigneeFilter.value) return false;
      if (elements.categoryFilter.value && schedule.category !== elements.categoryFilter.value) return false;
      const q = normalizeText(elements.searchInput.value);
      if (q) {
        const hay = normalizeText([schedule.title, schedule.memo, schedule.location, schedule.category, schedule.assignee, getRelatedTaskTitle(schedule.relatedTaskId)].join(" "));
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => new Date(a.startAt) - new Date(b.startAt));
}

function getScheduleRange() {
  const anchor = getScheduleAnchorDate();
  if (state.scheduleRange === "week") {
    const start = new Date(anchor);
    start.setHours(0,0,0,0);
    return { start, end: addDays(start, 7) };
  }
  if (state.scheduleRange === "month") {
    const start = startOfMonth(anchor);
    return { start, end: addMonths(start, 1) };
  }
  const start = new Date(anchor);
  start.setHours(0,0,0,0);
  return { start, end: addDays(start, 1) };
}

function groupSchedulesByDate(schedules) {
  return schedules.reduce((acc, schedule) => {
    const key = schedule.startAt ? scheduleLocalDate(schedule) : "日付未設定";
    if (!acc[key]) acc[key] = [];
    acc[key].push(schedule);
    return acc;
  }, {});
}

function openScheduleDialog(schedule = null) {
  const editing = Boolean(schedule?.id);
  elements.scheduleDialogTitle.textContent = editing ? "予定を編集" : "新しい予定";
  syncAssigneeOptions($("scheduleAssignee"));
  syncCategoryOptions($("scheduleCategory"));
  syncScheduleRelatedTaskOptions();

  // Capture the form's original revision and identity when it opens.
  // Never replace this with the latest subscribed revision on submit.
  elements.scheduleForm.dataset.roomId = ROOM_ID;
  elements.scheduleForm.dataset.selectedUser = getCurrentUser();
  elements.scheduleForm.dataset.baseRevision = String(editing ? normalizeRevision(schedule.revision) : 0);
  $("scheduleId").value = schedule?.id || "";
  $("scheduleTitle").value = schedule?.title || "";
  $("scheduleStart").value = toDateTimeLocalValue(schedule?.startAt || defaultScheduleStart());
  $("scheduleEnd").value = toDateTimeLocalValue(schedule?.endAt || getOneHourAfter(schedule?.startAt || defaultScheduleStart()));
  $("scheduleAssignee").value = schedule?.assignee || getCurrentUser();
  $("scheduleLocation").value = schedule?.location || "";
  $("scheduleCategory").value = schedule?.category || state.categories[0] || "その他";
  $("scheduleMemo").value = schedule?.memo || "";
  $("scheduleRelatedTask").value = schedule?.relatedTaskId || "";
  elements.openRelatedTaskFromSchedule.hidden = !schedule?.relatedTaskId;
  elements.createTaskFromSchedule.hidden = !editing;
  $("copySchedule").hidden = false;
  $("copySchedule").textContent = editing ? "コピー" : "まとめて作成";
  elements.deleteSchedule.hidden = !editing;
  elements.scheduleDialog.showModal();
  $("scheduleTitle").focus();
}

const SCHEDULE_COPY_MAX = 200;
const SCHEDULE_COPY_LARGE_WARNING = 50;
let scheduleCopySourceId = "";
let scheduleCopyDraftSource = null;
let scheduleCopyFromNewForm = false;
let scheduleCopySelectedDates = new Set();
let scheduleCopyBaseRevision = 0;
let scheduleCopyOwnerUser = "";
let scheduleCopyOwnerRoom = ROOM_ID;

function scheduleCopySource() {
  return scheduleCopyFromNewForm
    ? scheduleCopyDraftSource
    : state.schedules.find(item => item.id === scheduleCopySourceId) || null;
}

function scheduleCopyDefaultStart(source, fromNewForm = false) {
  const start = new Date(source?.startAt || defaultScheduleStart());
  return toISODate(fromNewForm ? start : addDays(start, 1));
}

function openScheduleCopyDialog(source, { fromNewForm = false } = {}) {
  if (!source?.id) return;
  scheduleCopyFromNewForm = Boolean(fromNewForm);
  scheduleCopyDraftSource = fromNewForm ? { ...source } : null;
  scheduleCopySourceId = source.id;
  scheduleCopyBaseRevision = normalizeRevision(source.revision);
  scheduleCopyOwnerUser = getCurrentUser();
  scheduleCopyOwnerRoom = ROOM_ID;
  scheduleCopySelectedDates = new Set();

  const sourceStart = new Date(source.startAt);
  const defaultStart = scheduleCopyDefaultStart(source, fromNewForm);
  $("scheduleCopyDialogTitle").textContent = fromNewForm ? "予定をまとめて作成" : "予定をコピー";
  $("scheduleCopySourceLabel").textContent = fromNewForm ? "入力中の予定" : "コピー元";
  $("scheduleCopyBack").textContent = fromNewForm ? "新規予定へ戻る" : "予定詳細へ戻る";
  $("scheduleCopyPreviewHint").textContent = fromNewForm
    ? "元の予定は別途保存せず、指定した日付に予定を作成します。"
    : "実際に作成される日付を確認してからコピーします。";
  $("scheduleCopySourceTitle").textContent = source.title || "名称未設定の予定";
  $("scheduleCopySourceTime").textContent = formatScheduleDateTimeRange(source);
  $("scheduleCopyMethod").value = "once";
  $("scheduleCopyStartDate").value = defaultStart;
  $("scheduleCopyDateInput").value = defaultStart;
  $("scheduleCopyInterval").value = "1";
  $("scheduleCopyCount").value = "4";
  $("scheduleCopyEndMode").value = "count";
  $("scheduleCopyEndDate").value = toISODate(addMonths(parseISODate(defaultStart) || startOfToday(), 3));

  if (!Number.isNaN(sourceStart.getTime())) {
    $("scheduleCopyMonthDay").value = String(sourceStart.getDate());
    $("scheduleCopyNth").value = String(Math.min(5, getNthWeekInMonth(sourceStart)));
    $("scheduleCopyNthWeekday").value = String(sourceStart.getDay());
    document.querySelectorAll("[data-copy-weekday]").forEach(input => {
      input.checked = Number(input.value) === sourceStart.getDay();
    });
  }

  $("scheduleCopySubmit").dataset.operationKey = operationKey("schedule-copy", source.id);
  renderScheduleCopySelectedDates();
  syncScheduleCopyUi();
  $("scheduleCopyDialog").showModal();
}

function closeScheduleCopyDialog(reopenSource = false) {
  const source = scheduleCopySource();
  const fromNewForm = scheduleCopyFromNewForm;
  $("scheduleCopyDialog")?.close();
  scheduleCopySelectedDates = new Set();
  scheduleCopySourceId = "";
  scheduleCopyDraftSource = null;
  scheduleCopyFromNewForm = false;
  scheduleCopyBaseRevision = 0;
  scheduleCopyOwnerUser = "";
  if (reopenSource) {
    if (fromNewForm) {
      elements.scheduleDialog.showModal();
      $("scheduleTitle").focus();
    } else if (source) openScheduleDialog(source);
  }
}

function scheduleCopyMethodPresentation(method) {
  const presentations = {
    once: ["指定した日に1件コピー", "下の「コピー先の日付」を選ぶだけでコピーできます。", "設定する項目：コピー先の日付", "コピー先の日付を選んでください。"],
    dates: ["必要な日だけ複数選んでコピー", "日付を1つずつ追加します。連続していない日をまとめて指定したい場合に向いています。", "設定する項目：コピーする日を追加", "日付を選び「この日を追加」を繰り返してください。"],
    daily: ["毎日またはN日おきにコピー", "開始日、何日おきか、何件作るか（または終了日）を順番に設定します。", "設定する項目：開始日 → 間隔 → 終了条件", "開始日から、指定した日数間隔で予定を作成します。"],
    weekdays: ["平日だけコピー", "土日を自動で除外して、月〜金だけ予定を作成します。", "設定する項目：開始日 → 終了条件", "開始日以降の平日だけを対象にします。"],
    weekly: ["毎週、選んだ曜日にコピー", "開始日、何週おきか、対象曜日、終了条件を設定します。複数曜日も選べます。", "設定する項目：開始日 → 間隔 → 曜日 → 終了条件", "曜日は複数選択できます。"],
    monthlyDay: ["毎月、指定した日付にコピー", "例：毎月15日、2か月ごとの25日などを作成できます。存在しない日付はスキップします。", "設定する項目：開始日 → 間隔 → 毎月の日付 → 終了条件", "「毎月の何日」に1〜31を指定してください。"],
    monthlyNth: ["毎月、第n曜日にコピー", "例：毎月第2木曜日、2か月ごとの最終金曜日などを作成できます。", "設定する項目：開始日 → 間隔 → 何週目・曜日 → 終了条件", "何週目と曜日を組み合わせて指定してください。"],
    monthEnd: ["毎月の月末にコピー", "各月の最終日を自動で判定します。2か月ごとなどの間隔指定もできます。", "設定する項目：開始日 → 間隔 → 終了条件", "月末の日付は自動計算されます。"],
    lastWeekday: ["毎月の最終平日にコピー", "月末が土日の場合は直前の金曜日に自動調整します。", "設定する項目：開始日 → 間隔 → 終了条件", "最終平日は自動計算されます。"],
    yearly: ["毎年、コピー元と同じ月日にコピー", "コピー元の月日を維持し、毎年またはN年ごとに予定を作成します。", "設定する項目：開始日 → 間隔 → 終了条件", "月日はコピー元から引き継ぎます。開始日は最初に作る年の基準です。"]
  };
  const [title, text, steps, settings] = presentations[method] || presentations.once;
  return { title, text, steps, settings };
}

function syncScheduleCopyUi() {
  const method = $("scheduleCopyMethod").value;
  const recurring = !["once", "dates"].includes(method);
  const intervalMethods = ["daily", "weekly", "monthlyDay", "monthlyNth", "monthEnd", "lastWeekday", "yearly"];
  const unitMap = { daily: "日ごと", weekly: "週ごと", monthlyDay: "か月ごと", monthlyNth: "か月ごと", monthEnd: "か月ごと", lastWeekday: "か月ごと", yearly: "年ごと" };
  const presentation = scheduleCopyMethodPresentation(method);

  $("scheduleCopyDialog").dataset.copyMethod = method;
  $("scheduleCopyMethodGuideTitle").textContent = presentation.title;
  $("scheduleCopyMethodGuideText").textContent = presentation.text;
  $("scheduleCopyMethodGuideSteps").textContent = presentation.steps;
  $("scheduleCopySettingsHint").textContent = presentation.settings;

  $("scheduleCopyStartRow").hidden = method === "dates";
  const startText = $("scheduleCopyStartRow").childNodes[0];
  if (startText) startText.textContent = method === "once" ? "コピー先の日付 " : method === "yearly" ? "最初に作る年の基準日 " : "開始日 ";
  $("scheduleCopyIntervalRow").hidden = !intervalMethods.includes(method);
  $("scheduleCopyIntervalUnit").textContent = unitMap[method] || "";
  $("scheduleCopyWeekdayRow").hidden = method !== "weekly";
  $("scheduleCopyMonthDayRow").hidden = method !== "monthlyDay";
  $("scheduleCopyNthRow").hidden = method !== "monthlyNth";
  $("scheduleCopyDatesRow").hidden = method !== "dates";
  $("scheduleCopyEndRow").hidden = !recurring;
  const endByDate = $("scheduleCopyEndMode").value === "date";
  $("scheduleCopyCountRow").hidden = !recurring || endByDate;
  $("scheduleCopyEndDateRow").hidden = !recurring || !endByDate;
  syncScheduleCopyPreview();
}
function addScheduleCopyDateFromInput() {
  const value = $("scheduleCopyDateInput").value;
  if (!parseISODate(value)) return toast("追加する日付を選択してください", true);
  if (scheduleCopySelectedDates.has(value)) return toast("この日付はすでに追加されています", true);
  scheduleCopySelectedDates.add(value);
  renderScheduleCopySelectedDates();
  syncScheduleCopyPreview();
}

function renderScheduleCopySelectedDates() {
  const host = $("scheduleCopyDateList");
  if (!host) return;
  const dates = [...scheduleCopySelectedDates].sort();
  host.innerHTML = dates.length
    ? dates.map(date => `<button type="button" class="schedule-copy-date-chip" data-remove-copy-date="${escapeHtml(date)}" title="この日付を外す">${escapeHtml(formatScheduleCopyDate(date))}<span>×</span></button>`).join("")
    : '<span class="schedule-copy-empty">日付を追加するとここに表示されます。</span>';
}

function formatScheduleCopyDate(isoDate) {
  const date = parseISODate(isoDate);
  if (!date) return isoDate;
  const weekday = ["日", "月", "火", "水", "木", "金", "土"][date.getDay()];
  return `${isoDate}（${weekday}）`;
}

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

function readScheduleCopyConfig() {
  return {
    method: $("scheduleCopyMethod").value,
    startDate: $("scheduleCopyStartDate").value,
    interval: clampNumber($("scheduleCopyInterval").value, 1, 36, 1),
    weekdays: [...document.querySelectorAll("[data-copy-weekday]:checked")].map(input => Number(input.value)),
    monthDay: clampNumber($("scheduleCopyMonthDay").value, 1, 31, 1),
    nth: $("scheduleCopyNth").value,
    nthWeekday: clampWeekday($("scheduleCopyNthWeekday").value),
    endMode: $("scheduleCopyEndMode").value,
    count: clampNumber($("scheduleCopyCount").value, 1, SCHEDULE_COPY_MAX, 4),
    endDate: $("scheduleCopyEndDate").value,
    selectedDates: [...scheduleCopySelectedDates].sort()
  };
}

function buildScheduleCopyDates(source, config = readScheduleCopyConfig()) {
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

function syncScheduleCopyPreview() {
  const source = scheduleCopySource();
  const result = buildScheduleCopyDates(source);
  const summary = $("scheduleCopyPreviewSummary");
  const datesHost = $("scheduleCopyPreviewDates");
  const note = $("scheduleCopyPreviewNote");
  const allDetails = $("scheduleCopyPreviewAll");
  const allSummary = $("scheduleCopyPreviewAllSummary");
  const allDatesHost = $("scheduleCopyPreviewAllDates");
  const conflictDetails = $("scheduleCopyConflictDetails");
  const conflictSummary = $("scheduleCopyConflictSummary");
  const conflictList = $("scheduleCopyConflictList");
  if (!summary || !datesHost || !note) return;

  const submit = $("scheduleCopySubmit");
  const resetDetails = () => {
    if (allDetails) allDetails.hidden = true;
    if (allDatesHost) allDatesHost.innerHTML = "";
    if (conflictDetails) conflictDetails.hidden = true;
    if (conflictList) conflictList.innerHTML = "";
  };

  if (result.error) {
    summary.textContent = result.error;
    datesHost.innerHTML = "";
    note.textContent = "";
    note.dataset.level = "info";
    resetDetails();
    if (submit) { submit.disabled = true; submit.textContent = "条件を確認してください"; }
    return;
  }

  const conflicts = scheduleCopyConflicts(source, result.dates);
  const conflictsByDate = new Map();
  conflicts.forEach(item => {
    if (!conflictsByDate.has(item.date)) conflictsByDate.set(item.date, []);
    conflictsByDate.get(item.date).push(item);
  });
  const renderDateChip = date => {
    const hasConflict = conflictsByDate.has(date);
    return `<span${hasConflict ? ' class="has-conflict"' : ''} data-copy-preview-date="${escapeHtml(date)}">${escapeHtml(formatScheduleCopyDate(date))}${hasConflict ? '<b>重複</b>' : ''}</span>`;
  };

  summary.textContent = `${result.dates.length}件の予定を作成`;
  if (submit) {
    submit.disabled = result.truncated || result.dates.length < 1 || result.dates.length > SCHEDULE_COPY_MAX;
    submit.textContent = submit.disabled ? "条件を確認してください" : `${result.dates.length}件${scheduleCopyFromNewForm ? "作成する" : "コピーする"}`;
  }

  datesHost.innerHTML = result.dates.slice(0, 8).map(renderDateChip).join("");
  if (allDetails && allSummary && allDatesHost) {
    if (result.dates.length > 8) {
      allDetails.hidden = false;
      allDetails.open = false;
      allSummary.textContent = `すべての日付を確認（${result.dates.length}件）`;
      allDatesHost.innerHTML = result.dates.map(renderDateChip).join("");
    } else {
      allDetails.hidden = true;
      allDetails.open = false;
      allDatesHost.innerHTML = "";
    }
  }

  if (conflictDetails && conflictSummary && conflictList) {
    if (conflictsByDate.size) {
      conflictDetails.hidden = false;
      conflictDetails.open = false;
      conflictSummary.textContent = `重複候補を確認（${conflictsByDate.size}日）`;
      conflictList.innerHTML = [...conflictsByDate.entries()].map(([date, items]) => {
        const titles = [...new Set(items.map(item => String(item.conflict?.title || "既存予定")))];
        return `<div class="schedule-copy-conflict-item"><strong>${escapeHtml(formatScheduleCopyDate(date))}</strong><span>${titles.map(escapeHtml).join(" / ")}</span></div>`;
      }).join("");
    } else {
      conflictDetails.hidden = true;
      conflictDetails.open = false;
      conflictList.innerHTML = "";
    }
  }

  const notes = [];
  if (result.dates.length > 1) {
    notes.push("今回まとめて作成する予定は同じ系列として扱い、削除時に範囲を選べます（コピー元は対象外）。");
  }
  if (result.truncated) notes.push(`最大${SCHEDULE_COPY_MAX}件を超えています。期間または間隔を調整してください。`);
  if (result.dates.length >= SCHEDULE_COPY_LARGE_WARNING) notes.push(`${result.dates.length}件を一括作成します。内容と期間をもう一度確認してください。`);
  if (["monthlyDay", "yearly"].includes($("scheduleCopyMethod").value)) notes.push("存在しない日付（例：2月30日）は自動でスキップします。");
  if (conflictsByDate.size) notes.push(`「重複」表示のコピー先が${conflictsByDate.size}日あります。既存予定を確認してからコピーしてください。`);
  note.textContent = notes.join(" ");
  note.dataset.level = result.dates.length >= SCHEDULE_COPY_LARGE_WARNING || conflictsByDate.size ? "warning" : "info";
}

async function copyScheduleOccurrences(source, dates, sourceIsDraft = false, issuedIds = null) {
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
        const currentSource = root.schedules?.[source.id];
        if (!sourceIsDraft && (!currentSource || normalizeRevision(currentSource.revision) !== normalizeRevision(source.revision))) throw new Error("conflict");
        root.schedules ||= {};
        for (const item of items) {
          if (root.schedules[item.id]) throw new Error("conflict");
          root.schedules[item.id] = { ...item, revision: 1 };
        }
        return root;
      }, affectedPaths);
    }

    // Schedule synchronization is collection-scoped, so keep this atomic copy
    // transaction on the same schedules collection instead of the whole room.
    // This preserves source revision checks without depending on an unwarmed
    // room-root transaction cache in a fresh remote session.
    await get(state.schedulesRef);
    let conflict = false;
    const remote = await runTransaction(state.schedulesRef, current => {
      const schedules = current && typeof current === "object" ? { ...current } : {};
      try {
        const currentSource = schedules[source.id];
        if (!sourceIsDraft && (!currentSource || normalizeRevision(currentSource.revision) !== normalizeRevision(source.revision))) throw new Error("conflict");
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

async function submitScheduleCopy() {
  const source = scheduleCopySource();
  const fromNewForm = scheduleCopyFromNewForm;
  if (!source) return toast("予定の入力内容が見つかりません", true);
  if (scheduleCopyOwnerRoom !== ROOM_ID || scheduleCopyOwnerUser !== getCurrentUser()
    || (!fromNewForm && normalizeRevision(source.revision) !== scheduleCopyBaseRevision)) {
    return toast("予定または利用者が更新されました。開き直してください。", true);
  }
  const result = buildScheduleCopyDates(source);
  if (result.error) return toast(result.error, true);
  if (result.truncated || result.dates.length > SCHEDULE_COPY_MAX) return toast(`一度に作成できるのは${SCHEDULE_COPY_MAX}件までです`, true);

  const conflicts = scheduleCopyConflicts(source, result.dates);
  if (conflicts.length) {
    const targetDates = [...new Set(conflicts.map(item => item.date))];
    const details = conflicts.slice(0, 5).map(item => `・${formatScheduleCopyDate(item.date)}：${item.conflict.title}`).join("\n");
    if (!confirm(`既存予定と時間が重なるコピー先が${targetDates.length}日あります。\n\n${details}${conflicts.length > 5 ? `\nほか${conflicts.length - 5}件` : ""}\n\nこのままコピーしますか？`)) return;
  }
  if (scheduleCopyOwnerRoom !== ROOM_ID || scheduleCopyOwnerUser !== getCurrentUser()
    || (!fromNewForm && normalizeRevision(scheduleCopySource()?.revision) !== scheduleCopyBaseRevision)) {
    return toast("予定または利用者が更新されたため作成を中止しました。", true);
  }
  const copyResult = await copyScheduleOccurrences(source, result.dates, fromNewForm);
  if (!copyResult.ok) return showWriteFailure(copyResult, "予定を作成できませんでした。条件はそのままです。");
  const count = result.dates.length;
  closeScheduleCopyDialog(false);
  toast(`${count}件の予定を${fromNewForm ? "作成" : "コピー"}しました`);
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

function readScheduleDraftFromForm(id, existing = null, revision = 0) {
  return buildScheduleDraftFromValuesV372({
    title: $("scheduleTitle").value,
    startAt: $("scheduleStart").value, endAt: $("scheduleEnd").value,
    assignee: $("scheduleAssignee").value, location: $("scheduleLocation").value,
    category: $("scheduleCategory").value, memo: $("scheduleMemo").value,
    relatedTaskId: $("scheduleRelatedTask").value
  }, id, existing, revision);
}

async function saveScheduleFromForm() {
  if (elements.scheduleForm.dataset.roomId !== ROOM_ID
    || elements.scheduleForm.dataset.selectedUser !== getCurrentUser()) {
    return toast("ルームまたは利用者が変更されました。予定を開き直してください。", true);
  }
  const editingId = $("scheduleId").value;
  const id = editingId || generateScheduleId();
  const expectedRevision = Number(elements.scheduleForm.dataset.baseRevision);
  const existing = state.schedules.find(s => s.id === editingId);
  const previousDateV639 = existing ? scheduleLocalDate(existing) : '';
  if (editingId && (!existing || normalizeRevision(existing.revision) !== expectedRevision)) {
    return showWriteFailure({ error: 'revision-or-relation-mismatch' }, "予定を更新できませんでした。");
  }
  const draftResult = readScheduleDraftFromForm(id, existing, editingId ? expectedRevision : 0);
  if (draftResult.error) return toast(draftResult.error, true);
  const schedule = draftResult.schedule;

  const conflicts = getScheduleConflicts(schedule);
  if (conflicts.length) {
    const conflictText = conflicts.slice(0, 3).map(item => `・${formatScheduleTime(item.startAt)}〜${formatScheduleTime(item.endAt)} ${item.title}`).join("\n");
    if (!confirm(`同じ担当者の予定と時間が重なっています。\n\n${conflictText}\n\nこのまま保存しますか？`)) return;
  }

  const changeInfo = makeScheduleChangeInfo(existing, schedule);
  schedule.lastChange = changeInfo;
  const result = await persistSchedule(schedule);
  if (!result.ok) return showWriteFailure(result, "予定を保存できませんでした。入力内容はそのままです。");
  elements.scheduleDialog.close();
  toast("予定を保存しました");
}

function syncScheduleEndFromStart() {
  const startValue = $("scheduleStart").value;
  if (!startValue) return;
  const start = new Date(startValue);
  if (!Number.isFinite(start.getTime())) return;

  const endValue = $("scheduleEnd").value;
  const end = endValue ? new Date(endValue) : null;
  // Preserve a deliberately longer appointment; correct only invalid/end-before-start.
  if (!end || !Number.isFinite(end.getTime()) || end <= start) {
    $("scheduleEnd").value = toDateTimeLocalValue(addHours(start, 1).toISOString());
  }
}

function getScheduleAnchorDate() {
  return parseISODate(state.scheduleAnchor) || startOfToday();
}

function startOfWeekMonday(date) {
  const start = new Date(date);
  const day = start.getDay();
  const offset = day === 0 ? -6 : 1 - day;
  start.setDate(start.getDate() + offset);
  start.setHours(0,0,0,0);
  return start;
}

function formatScheduleRangeLabel() {
  const range = getScheduleRange();
  const start = toISODate(range.start);
  const endDate = addDays(range.end, -1);
  const end = toISODate(endDate);
  if (state.scheduleRange === "today") return start;
  if (state.scheduleRange === "week") return `${start} - ${end}`;
  if (state.scheduleRange === "month") return `${range.start.getFullYear()}年${range.start.getMonth()+1}月`;
  return start;
}

function scheduleLocalDate(schedule) {
  const date = new Date(schedule.startAt);
  return Number.isNaN(date.getTime()) ? "" : toISODate(date);
}

function newScheduleSeedForDate(isoDate) {
  const start = new Date(`${isoDate}T09:00`);
  const startAt = Number.isNaN(start.getTime()) ? defaultScheduleStart() : start.toISOString();
  return {
    title: "",
    startAt,
    endAt: getOneHourAfter(startAt),
    assignee: getCurrentUser(),
    location: "",
    category: state.categories[0] || "その他",
    memo: "",
    relatedTaskId: ""
  };
}

function relatedTaskButton(schedule) {
  const related = getRelatedTaskTitle(schedule.relatedTaskId);
  return related ? `<button type="button" class="badge related-badge related-task-button" data-related-task-id="${escapeHtml(schedule.relatedTaskId)}">関連：${escapeHtml(related)}</button>` : "";
}

function navigateToTask(taskId) {
  const task = state.tasks.find(item => item.id === taskId);
  if (!task) return toast("関連タスクが見つかりません", true);

  elements.searchInput.value = task.title;
  elements.assigneeFilter.value = "";
  elements.statusFilter.value = "";
  elements.priorityFilter.value = "";
  elements.categoryFilter.value = "";
  elements.overdueOnly.checked = false;
  elements.todayOnly.checked = false;
  elements.pinOnly.checked = false;
  if (elements.favoriteOnly) elements.favoriteOnly.checked = false;

  state.scope = makeScope(isCurrentUserOrGroupAssignee(task.assignee), isCompletedStatus(task.status));

  state.layout = "tasks";
  state.taskLayout = "list";
  localStorage.setItem(taskLayoutKey(), state.taskLayout);
  state.selectedId = task.id;
  render();
  toast("関連タスクを表示しました");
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

function openTaskDialogFromSchedule(schedule) {
  if (!schedule) return;
  elements.scheduleDialog.close();
  clearTaskDialogContexts();
  state.pendingScheduleTaskLink = schedule.id;
  openTaskDialog(null, { preserveScheduleLink: true });
  $("taskTitle").value = `${schedule.title}の準備`;
  $("taskAssignee").value = schedule.assignee || getCurrentUser();
  $("taskPriority").value = "中";
  if ([...$("taskCategory").options].some(opt => opt.value === schedule.category)) $("taskCategory").value = schedule.category;
  const start = new Date(schedule.startAt);
  if (!Number.isNaN(start.getTime())) {
    $("taskDueDate").value = toISODate(start);
    $("taskDueTime").value = `${String(start.getHours()).padStart(2,"0")}:${String(start.getMinutes()).padStart(2,"0")}`;
  }
  $("taskTags").value = "予定関連";
  $("taskDescription").value = [
    `関連予定：${schedule.title}`,
    `日時：${formatScheduleDateTimeRange(schedule)}`,
    schedule.location ? `場所：${schedule.location}` : "",
    schedule.memo ? `メモ：${schedule.memo}` : ""
  ].filter(Boolean).join("\n");
  $("taskChecklist").value = ["準備内容確認", "関係者へ連絡", "当日対応", "完了確認"].join("\n");
}

function openScheduleDialogFromTask(task) {
  if (!task) return;
  let startAt = defaultScheduleStart();
  if (task.dueDate) {
    const time = task.dueTime || "09:00";
    startAt = new Date(`${task.dueDate}T${time}`).toISOString();
  }
  openScheduleDialog({
    title: task.title,
    startAt,
    endAt: getOneHourAfter(startAt),
    assignee: task.assignee,
    location: "",
    category: task.category,
    memo: [
      task.requester ? `依頼元：${task.requester}` : "",
      task.description || ""
    ].filter(Boolean).join("\n"),
    relatedTaskId: task.id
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

function getOneHourAfter(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return defaultScheduleEnd();
  return addHours(date, 1).toISOString();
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

// A single dialog is used for both task and schedule occurrence deletion.
// The selected members and their revision/semantic fingerprints are frozen
// before confirmation, then checked again inside the Firebase transaction.
let pendingRecurringDelete = null;
let recurringDeleteBusy = false;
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

function openRecurringDelete(kind, id, { base = null, expectedRevision = null } = {}) {
  const root = rawRecurringDeleteRoot();
  const selection = captureRecurringDelete(kind, root, id);
  if (!selection) return false;
  const fingerprint = selection.fingerprints[id];
  if ((base?.task && classifyDeleteConflictProtocol(base, root).kind !== "ready-to-delete")
    || (base?.task && (base.task.projection !== fingerprint.semantic ||
      base.task.revision !== fingerprint.revision))
    || (expectedRevision != null && Number(expectedRevision) !== fingerprint.revision)) {
    showWriteFailure({ error: "revision-or-relation-mismatch" });
    return true;
  }
  pendingRecurringDelete = {
    selection, user: getCurrentUser(), roomId: ROOM_ID
  };
  const label = kind === "schedule" ? "予定" : "タスク";
  $("recurringDeleteSubject").textContent =
    `${label}「${selection.title || id}」${selection.date ? "／" + selection.date : ""}`;
  const initial = document.querySelector('input[name="recurringDeleteScope"][value="one"]');
  if (initial) initial.checked = true;
  updateRecurringDeleteDialog();
  $("recurringDeleteDialog").showModal();
  return true;
}

function updateRecurringDeleteDialog() {
  const pending = pendingRecurringDelete;
  if (!pending) return;
  const scope = document.querySelector('input[name="recurringDeleteScope"]:checked')?.value || "one";
  const { selection } = pending;
  const targets = recurringDeleteTargets(selection, scope);
  const noun = selection.kind === "schedule" ? "予定" : "タスク";
  $("recurringDeleteImpact").textContent =
    `選択範囲：${targets.length}件の${noun}を削除します。`;
  const note = $("recurringDeleteNote"), advice = window.WorkBoardTrash.advice();
  if (selection.kind === "schedule") {
    note.textContent = "このコピー操作で作成された予定のみが対象です。関連タスクは削除されません。" +
      " 元のコピー元や別のコピー操作で作成した予定は削除しません。" + advice;
  } else if (scope === "one") {
    const selected = state.tasks.find(task => task.id === selection.selectedId);
    const next = selected && !isCompletedStatus(selected.status) && !selected.nextRecurringTaskId
      ? nextRecurringChild(selected) : null;
    note.textContent = next
      ? `選択した1件を飛ばし、次の繰り返し日（${next.repeatDate}）のタスクを作成して継続します。関連予定は残し、参照を解除します。${advice}`
      : "ほかのタスクは残ります。すでに後続タスクがある場合、重複作成しません。関連予定は残し、参照を解除します。" + advice;
  } else {
    note.textContent = "選択した範囲のタスクと紐付く業務ナレッジを削除します。" +
      " 関連する予定は残し、タスクへの参照だけ解除します。" +
      " 対象より前のタスクがある場合、その履歴を残します。未作成の後続タスクも生成しません。" + advice;
  }
  const button = $("confirmRecurringDelete");
  button.textContent = `${targets.length}件を削除する`;
  button.disabled = targets.length === 0;
}

async function requestDeleteWithSeries(kind, id, options = {}) {
  const collection = kind === "schedule" ? "schedules" : "tasks";
  const item = state[collection].find(record => record.id === id);
  if (!item) return { ok: false, error: "not-found" };
  if (isRecurringDeleteCandidate(kind, item)) {
    if (openRecurringDelete(kind, id, options)) return { ok: false, pending: true };
    // A missing or incompletely synced series must never silently fall back
    // to single-record deletion, which could terminate a recurring chain.
    toast("繰り返し系列を確認できません。同期後に開き直してください。", true);
    return { ok: false, error: "series-unavailable" };
  }
  if (kind === "schedule") {
    if (!confirm("この予定を削除しますか？\n" + window.WorkBoardTrash.advice())) return { ok: false, error: "cancelled" };
    return deleteSchedule(id, options.expectedRevision ?? null);
  }
  const children = state.tasks.filter(task => task.parentId === id).map(task => task.id);
  const about = !children.length ? "" : item.parentId ? `\n下の${children.length}件は残り、1つ上のタスクの下へ移ります。` : `\n子タスク${children.length}件は削除されず、独立したタスクになります。`;
  if (!confirm(`「${item.title || id}」を削除しますか？関連予定の参照も解除されます。${about}\n${window.WorkBoardTrash.advice()}`)) {
    return { ok: false, error: "cancelled" };
  }
  const result = await requestTaskDelete(id, options.base);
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
    // The room root has no permanent listener. A standalone get() does not
    // guarantee a locally cached root for runTransaction, whose first callback
    // can receive null even when the remote room exists. Keep a temporary
    // authoritative value subscription active until the transaction finishes.
    // Never construct a room from a null callback: doing so could overwrite
    // concurrent data or recreate a genuinely deleted series.
    let stopSeriesWatch = null;
    let seriesWatchTimeout = 0;
    let conflict = false;
    let tx;
    try {
      await new Promise((resolve, reject) => {
        // A dropped connection must not leave the delete confirmation busy.
        seriesWatchTimeout = setTimeout(
          () => reject(new Error("network-or-read-failure")), 30000);
        stopSeriesWatch = onValue(refForSeries,
          snapshot => { clearTimeout(seriesWatchTimeout); resolve(snapshot); },
          error => { clearTimeout(seriesWatchTimeout); reject(error); });
      });
      tx = await runTransaction(refForSeries, current => {
        const raw = current && typeof current === "object" ? current : {};
        const root = kind === "schedule" ? { schedules: raw } : raw;
        try {
          const plan = compute(root);
          return kind === "schedule" ? plan.nextRoot.schedules : plan.nextRoot;
        } catch (error) {
          conflict = true;
          return;
        }
      }, { applyLocally: false });
    } finally {
      clearTimeout(seriesWatchTimeout);
      stopSeriesWatch?.();
    }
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

async function confirmRecurringDelete() {
  const pending = pendingRecurringDelete;
  if (!pending) return;
  if (pending.roomId !== ROOM_ID || pending.user !== getCurrentUser()) {
    toast("ルームまたは利用者が変更されました。削除をやり直してください。", true);
    $("recurringDeleteDialog").close();
    return;
  }
  const scope = document.querySelector('input[name="recurringDeleteScope"]:checked')?.value || "one";
  const targets = recurringDeleteTargets(pending.selection, scope);
  if (!targets.length) return;
  if (recurringDeleteBusy) return;
  const button = $("confirmRecurringDelete");
  recurringDeleteBusy = true;
  button.disabled = true;
  $("cancelRecurringDelete").disabled = true;
  $("closeRecurringDelete").disabled = true;
  document.querySelectorAll('input[name="recurringDeleteScope"]').forEach(input => { input.disabled = true; });
  try {
    const result = await commitRecurringDelete(pending.selection, scope);
    if (!result.ok) {
      showWriteFailure(result, "一括削除できませんでした。最新状態を確認してやり直してください。");
      if (result.error === "revision-or-relation-mismatch") $("recurringDeleteDialog").close();
      return;
    }
    $("recurringDeleteDialog").close();
    if (pending.selection.kind === "task") {
      if ($("taskId")?.value && result.deletedIds.includes($("taskId").value)) {
        elements.taskDialog.close();
      }
      if (state.selectedId && result.deletedIds.includes(state.selectedId)) {
        state.selectedId = "";
        closeDetail();
      }
    } else if ($("scheduleId")?.value && result.deletedIds.includes($("scheduleId").value)) {
      elements.scheduleDialog.close();
    }
    const summary = `${targets.length}件の${pending.selection.kind === "schedule" ? "予定" : "タスク"}を削除しました。`;
    const outcome = pending.selection.kind === "task" && scope !== "one"
      ? "選択範囲の後続タスクは自動生成されません。"
      : pending.selection.kind === "task" && result.createdTaskId
        ? "次回タスクを作成して繰り返しを継続します。" : "";
    toast(summary + outcome);
  } finally {
    recurringDeleteBusy = false;
    button.disabled = false;
    $("cancelRecurringDelete").disabled = false;
    $("closeRecurringDelete").disabled = false;
    document.querySelectorAll('input[name="recurringDeleteScope"]').forEach(input => { input.disabled = false; });
  }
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

function syncScheduleRelatedTaskOptions() {
  const select = $("scheduleRelatedTask");
  if (!select) return;
  const current = select.value;
  select.innerHTML = `<option value="">関連タスクなし</option>${state.tasks.map(task => `<option value="${escapeHtml(task.id)}">${escapeHtml(task.title)}</option>`).join("")}`;
  if ([...select.options].some(opt => opt.value === current)) select.value = current;
}

function getRelatedTaskTitle(id) {
  if (!id) return "";
  return state.tasks.find(task => task.id === id)?.title || "";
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

function toDateTimeLocalValue(value) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const pad = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatScheduleTime(value) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "--:--";
  return `${String(d.getHours()).padStart(2,"0")}:${String(d.getMinutes()).padStart(2,"0")}`;
}

const SCHEDULE_RANGE_LABELS = { today: "今日", week: "今週", month: "今月" };
const SCHEDULE_DISPLAY_LABELS = { list: "一覧", day: "日別", calendar: "月カレンダー" };

function dashboardScopeText() {
  if (state.scope === "mine") return `${getCurrentUser()}さん担当`;
  if (state.scope === "done") return "完了タスク";
  const parts = [];
  if (elements.assigneeFilter?.value) parts.push(`${elements.assigneeFilter.value}さん担当`);
  if (elements.statusFilter?.value) parts.push(`状態：${elements.statusFilter.value}`);
  if (elements.priorityFilter?.value) parts.push(`優先度：${elements.priorityFilter.value}`);
  if (elements.categoryFilter?.value) parts.push(`分類：${elements.categoryFilter.value}`);
  if (elements.overdueOnly?.checked) parts.push("期限超過");
  if (elements.todayOnly?.checked) parts.push("今日まで");
  if (elements.pinOnly?.checked) parts.push("固定のみ");
  return parts.length ? parts.join(" / ") : "全体";
}

function renderDashboard(tasks) {
  // ダッシュボードも、左メニューの「自分の担当」「完了」や各種絞り込みを反映する。
  // 以前は state.tasks を直接参照していたため、常に全体集計になっていた。
  const sourceTasks = Array.isArray(tasks) ? tasks : [];
  const open = sourceTasks.filter(t => !isCompletedStatus(t.status));
  const completed = sourceTasks.filter(t => isCompletedStatus(t.status));
  const stale = open.filter(isStale);
  const completedThisMonth = completed.filter(isCompletedThisMonth);
  const byAssignee = countBy(open, "assignee");
  const byCategory = countBy(open, "category");
  const byStatus = countBy(open, "status");
  const scopeText = dashboardScopeText();

  elements.dashboardView.innerHTML = `
    <div class="dashboard-head">
      <div>
        <h3>ダッシュボード</h3>
        <p>${escapeHtml(scopeText)}の未完了・滞留・担当別の状況をまとめて確認できます。</p>
      </div>
      <button class="ghost-button" type="button" data-dashboard-refresh>更新</button>
    </div>

    <div class="dashboard-kpis">
      ${dashboardKpi("未完了", `${open.length}件`, "対応が必要なタスク")}
      ${dashboardKpi("期限超過", `${open.filter(isOverdue).length}件`, "期限を過ぎています", "danger")}
      ${dashboardKpi("今日まで", `${open.filter(isDueToday).length}件`, "本日中に確認")}
      ${dashboardKpi("放置気味", `${stale.length}件`, `${STALE_DAYS}日以上更新なし`, "warning")}
      ${dashboardKpi("今月完了", `${completedThisMonth.length}件`, "今月完了したタスク", "success")}
    </div>

    <div class="dashboard-grid">
      ${dashboardPanel("担当者別 未完了", renderCountBars(byAssignee, open.length, "user"))}
      ${dashboardPanel("分類別 未完了", renderCountBars(byCategory, open.length))}
      ${dashboardPanel("状態別 未完了", renderCountBars(byStatus, open.length))}
      ${dashboardPanel("見落とし注意", renderAttentionList(open))}
    </div>
  `;

  elements.dashboardView.querySelector("[data-dashboard-refresh]")?.addEventListener("click", render);
  elements.dashboardView.querySelectorAll("[data-task-id]").forEach(el => {
    el.addEventListener("click", () => selectTask(el.dataset.taskId));
    el.addEventListener("dblclick", (event) => {
      event.stopPropagation();
      openTaskEditorById(el.dataset.taskId);
    });
  });
}


function dashboardKpi(label, value, note, type = "") {
  return `<article class="dashboard-kpi ${type}">
    <small>${escapeHtml(label)}</small>
    <strong>${escapeHtml(value)}</strong>
    <span>${escapeHtml(note)}</span>
  </article>`;
}

function dashboardPanel(title, body) {
  return `<section class="dashboard-panel">
    <h4>${escapeHtml(title)}</h4>
    ${body}
  </section>`;
}

function renderCountBars(counts, total, mode = "") {
  const entries = Object.entries(counts).sort((a,b) => b[1] - a[1]);
  if (!entries.length) return `<p class="dashboard-empty">対象はありません。</p>`;
  return `<div class="count-bars">${entries.map(([name, count]) => {
    const percent = total ? Math.round(count / total * 100) : 0;
    return `<div class="count-row">
      <div class="count-label">${mode === "user" ? userBadge(name) : `<strong>${escapeHtml(name)}</strong>`}<span>${count}件</span></div>
      <div class="count-bar"><span style="width:${percent}%"></span></div>
    </div>`;
  }).join("")}</div>`;
}

function renderAttentionList(tasks) {
  const important = [...tasks]
    .filter(t => isOverdue(t) || isDueToday(t) || isStale(t) || t.priority === "緊急")
    .sort(compareSmartTasks)
    .slice(0, 8);
  if (!important.length) return `<p class="dashboard-empty">注意が必要なタスクはありません。</p>`;
  return `<div class="attention-list">${important.map(task => `<button type="button" class="attention-item" data-task-id="${escapeHtml(task.id)}">
    <strong>${escapeHtml(task.title)}</strong>
    <span>${priorityBadge(task.priority)} ${isOverdue(task) ? `<span class="badge priority-緊急">期限超過</span>` : ""}${isDueToday(task) ? `<span class="badge due-today-badge">今日まで</span>` : ""}${isStale(task) ? `<span class="badge stale-badge">放置気味</span>` : ""}</span>
  </button>`).join("")}</div>`;
}

function renderKnowledgeList(limit = 6) {
  const items = [...state.knowledge].sort((a,b) => b.createdAt - a.createdAt).slice(0, limit);
  if (!items.length) return `<p class="dashboard-empty">ナレッジはまだありません。</p>`;
  return `<div class="knowledge-list">${items.map(item => `<article class="knowledge-card" data-knowledge-task="${escapeHtml(item.taskId)}">
    <strong>${escapeHtml(item.title)}</strong>
    <p>${escapeHtml(item.action || item.summary || "対応内容未入力")}</p>
    <small>${formatDateTime(item.createdAt)} / ${escapeHtml(item.author)}</small>
  </article>`).join("")}</div>`;
}

function countBy(tasks, key) {
  return tasks.reduce((acc, task) => {
    const value = task[key] || "未入力";
    acc[value] = (acc[value] || 0) + 1;
    return acc;
  }, {});
}

function renderBoard(tasks) {
  const statuses = getStatusList();
  const completedView = scopeHasDone() || isCompletedStatus(elements.statusFilter.value);
  const visibleStatuses = completedView
    ? statuses.filter(isCompletedStatus)
    : statuses.filter(status => !isCompletedStatus(status));

  const columns = visibleStatuses.map(status => {
    const list = tasks.filter(t => t.status === status);
    return `<section class="board-column" data-drop-kind="status" data-drop-value="${escapeHtml(status)}" data-status="${escapeHtml(status)}" data-task-drop-status="${escapeHtml(status)}">
      <div class="column-head">
        <span class="column-title">
          <span class="column-drag-handle" draggable="true" data-drag-kind="status" data-drag-value="${escapeHtml(status)}" title="ドラッグして状態の順番を変更">☰</span>
          <span>${escapeHtml(status)}</span>
        </span>
        <em>${list.length}</em>
      </div>
      <div class="task-list">${list.map(taskCard).join("") || emptyColumn(status)}</div>
      <div class="board-drop-zone" aria-hidden="true">ここへ移動</div>
    </section>`;
  }).join("");

  const addColumn = completedView ? "" : `<section class="board-column add-status-column">
    <button type="button" data-add-status>＋ セクション追加</button>
    <p>新しい状態を追加できます。</p>
  </section>`;

  elements.boardView.innerHTML = columns + addColumn;
  if (!tasks.length) elements.boardView.insertAdjacentHTML("afterbegin", renderTaskZeroGuideV374());
  bindTaskZeroActionsV374(elements.boardView);
  bindTaskCards(elements.boardView);
  bindBoardTaskDrops(elements.boardView);
  elements.boardView.querySelectorAll("[data-empty-status]").forEach(button => {
    button.addEventListener("click", () => openTaskDialogWithSeed({ status: button.dataset.emptyStatus }));
  });
  elements.boardView.querySelector("[data-add-status]")?.addEventListener("click", () => {
    renderStatusManager();
    elements.statusManageDialog.showModal();
    elements.newStatusName.focus();
  });

  bindReorder(elements.boardView, {
    kind: "status",
    handleSelector: "[data-drag-kind='status']",
    dropSelector: "[data-drop-kind='status']",
    onReorder: reorderStatuses
  });
}


function openTaskDialogFromTimeline(date, status) {
  state.layout = "tasks";
  state.taskLayout = "timeline";
  localStorage.setItem(taskLayoutKey(), state.taskLayout);
  openTaskDialog();
  if ([...$("taskStatus").options].some(opt => opt.value === status)) $("taskStatus").value = status;
  $("taskAssignee").value = getCurrentUser();
  // Keep the visible segmented-date control in sync with the canonical date input.
  const dueDateInput = $("taskDueDate");
  dueDateInput.value = date || "";
  dueDateInput.dispatchEvent(new Event("input", { bubbles: true }));
  dueDateInput.dispatchEvent(new Event("change", { bubbles: true }));
  $("taskDueTime").value = "";
  $("taskTitle").placeholder = `${date || ""} / ${status || ""} のタスク`;
  toast("日付と状態を反映しました");
}

function renderTimeline(tasks) {
  const start = getTimelineStartDate();
  const timelineDays = getTimelineDays(start);
  const dates = Array.from({ length: timelineDays }, (_, index) => addDays(start, index));
  const completedView = scopeHasDone() || isCompletedStatus(elements.statusFilter.value);
  const statuses = completedView
    ? getStatusList().filter(isCompletedStatus)
    : getStatusList().filter(status => !isCompletedStatus(status));

  const dateHeaders = dates.map(date => {
    const dayClass = dayKindClass(date);
    const holidayName = getJapaneseHolidayName(date);
    return `<div class="timeline-date ${isTodayDate(date) ? "today" : ""} ${dayClass}">
      <strong>${date.getDate()}</strong>
      <span>${["日","月","火","水","木","金","土"][date.getDay()]}${holidayName ? "・" + escapeHtml(holidayName) : ""}</span>
    </div>`;
  }).join("");

  const rows = statuses.map(status => {
    const cells = dates.map(date => {
      const iso = toISODate(date);
      const dayTasks = tasks.filter(task => task.status === status && task.dueDate === iso);
      const dayClass = dayKindClass(date);
      return `<div class="timeline-cell ${isTodayDate(date) ? "today" : ""} ${dayClass}" data-timeline-date="${escapeHtml(iso)}" data-timeline-status="${escapeHtml(status)}">
        ${dayTasks.map(timelineTask).join("")}
      </div>`;
    }).join("");
    return `<div class="timeline-row-label">${escapeHtml(status)}<em>${tasks.filter(task => task.status === status).length}</em></div>${cells}`;
  }).join("");

  const undated = tasks.filter(task => !task.dueDate);
  const rangeLabel = `${formatMonthDay(dates[0])} - ${formatMonthDay(dates[dates.length - 1])}`;

  elements.timelineView.innerHTML = `
    <div class="timeline-toolbar">
      <div>
        <strong>タイムライン</strong>
        <span>${escapeHtml(rangeLabel)}</span>
      </div>
      <div class="timeline-actions">
        <select class="timeline-range-select" data-timeline-range aria-label="タイムライン表示範囲">
          <option value="14" ${state.timelineRange === "14" ? "selected" : ""}>14日</option>
          <option value="month" ${state.timelineRange === "month" ? "selected" : ""}>1か月</option>
        </select>
        <button type="button" data-timeline-prev>← 前へ</button>
        <button type="button" data-timeline-today>今日</button>
        <button type="button" data-timeline-next>次へ →</button>
      </div>
    </div>

    <div class="timeline-scroller">
      <div class="timeline-grid" style="--timeline-days:${timelineDays}">
        <div class="timeline-corner">状態</div>
        ${dateHeaders}
        ${rows || `<div class="timeline-empty">表示対象の状態がありません。</div>`}
      </div>
    </div>

    <section class="timeline-undated" data-timeline-undated-drop="true">
      <div class="timeline-undated-head">
        <strong>期限なし</strong>
        <span>${undated.length}件</span>
      </div>
      <div class="timeline-undated-list">
        ${undated.length ? undated.map(timelineTask).join("") : `<p>期限なしのタスクはありません。</p>`}
      </div>
    </section>
  `;

  bindTaskDragSources(elements.timelineView);
  bindTimelineTaskDrops(elements.timelineView);
  elements.timelineView.querySelectorAll("[data-task-id]").forEach(el => {
    el.addEventListener("click", (event) => {
      if (event.target.closest("button,input,select,textarea")) return;
      if (Date.now() - lastTaskDragEndAt < 260) return;
      selectTask(el.dataset.taskId);
    });
    el.addEventListener("dblclick", (event) => {
      if (event.target.closest("button,input,select,textarea")) return;
      if (Date.now() - lastTaskDragEndAt < 260) return;
      event.stopPropagation();
      openTaskEditorById(el.dataset.taskId);
    });
    el.addEventListener("keydown", event => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        selectTask(el.dataset.taskId);
      }
    });
  });
  elements.timelineView.querySelectorAll("[data-move-to-timeline]").forEach(button => {
    button.addEventListener("click", event => {
      event.stopPropagation();
      openTimelineMoveDialog(button.dataset.moveToTimeline);
    });
    button.addEventListener("dblclick", event => event.stopPropagation());
  });

  elements.timelineView.querySelectorAll("[data-timeline-date][data-timeline-status]").forEach(cell => {
    cell.addEventListener("dblclick", (event) => {
      if (event.target.closest("[data-task-id]")) return;
      openTaskDialogFromTimeline(cell.dataset.timelineDate, cell.dataset.timelineStatus);
    });
  });
  elements.timelineView.querySelector("[data-timeline-prev]")?.addEventListener("click", () => shiftTimeline(-1));
  elements.timelineView.querySelector("[data-timeline-today]")?.addEventListener("click", () => setTimelineStart(state.timelineRange === "month" ? toISODate(startOfMonth(startOfToday())) : todayISO()));
  elements.timelineView.querySelector("[data-timeline-next]")?.addEventListener("click", () => shiftTimeline(1));
  elements.timelineView.querySelector("[data-timeline-range]")?.addEventListener("change", (event) => setTimelineRange(event.target.value));
}

function taskStateClasses(task) {
  return [
    task?.pinned ? "pinned" : "",
    isOverdue(task) ? "overdue" : "",
    isDueToday(task) ? "due-today" : "",
    isStale(task) ? "stale" : ""
  ].filter(Boolean).join(" ");
}

function timelineTask(task) {
  return `<article role="button" tabindex="0" class="timeline-task timeline-task-compact ${isTaskStarred(task.id) ? "favorite-task" : ""} priority-line-${escapeHtml(task.priority)} ${taskStateClasses(task)}" draggable="true" data-task-drag-id="${escapeHtml(task.id)}" data-task-id="${escapeHtml(task.id)}" title="${escapeHtml(task.title)}">
    <span class="timeline-task-line">
      ${userAvatarOnly(task.assignee)}
      ${priorityBadge(task.priority)}
      <strong>${escapeHtml(task.title)}</strong>
    </span>
    <button type="button" class="timeline-move-button" data-move-to-timeline="${escapeHtml(task.id)}" title="タイムラインへ移動">移動</button>
  </article>`;
}

function userAvatarOnly(name) {
  const user = normalizeUser(name);
  return `<span class="timeline-user-avatar" style="--user-color:${escapeHtml(userColor(user))}" title="${escapeHtml(user)}">${escapeHtml(user.slice(0,1))}</span>`;
}

function getTimelineStartDate() {
  const base = parseISODate(state.timelineStart) || startOfToday();
  return state.timelineRange === "month" ? startOfMonth(base) : base;
}

function getTimelineDays(startDate = getTimelineStartDate()) {
  if (state.timelineRange === "month") return daysInMonth(startDate);
  return TIMELINE_RANGES["14"];
}

function setTimelineRange(value) {
  state.timelineRange = TIMELINE_RANGES[value] ? value : "14";
  if (state.timelineRange === "month") {
    state.timelineStart = toISODate(startOfMonth(parseISODate(state.timelineStart) || startOfToday()));
    localStorage.setItem(timelineStartKey(), state.timelineStart);
  }
  localStorage.setItem(timelineRangeKey(), state.timelineRange);
  render();
}


function shiftTimeline(direction) {
  const base = getTimelineStartDate();
  if (state.timelineRange === "month") {
    setTimelineStart(toISODate(addMonths(base, direction)));
    return;
  }
  setTimelineStart(toISODate(addDays(base, direction * 7)));
}

function setTimelineStart(value) {
  const date = parseISODate(value) || startOfToday();
  state.timelineStart = state.timelineRange === "month" ? toISODate(startOfMonth(date)) : toISODate(date);
  localStorage.setItem(timelineStartKey(), state.timelineStart);
  render();
}


// Zero-result guidance uses the existing filter reset; it never modifies task data.
function taskZeroContextV374() {
  const conditions = [scopeHasDone() ? "完了" : "未完了"];
  let canReset = scopeHasMine() || scopeHasDone();
  if (scopeHasMine()) conditions.unshift("自分の担当");
  const search = elements.searchInput.value.trim();
  if (search) {
    conditions.push(`検索「${search.slice(0, 50)}${search.length > 50 ? "…" : ""}」`);
    canReset = true;
  }
  for (const [name, label] of [
    ["assigneeFilter", "担当者"], ["statusFilter", "状態"],
    ["priorityFilter", "優先度"], ["categoryFilter", "分類"]
  ]) {
    const value = elements[name]?.value;
    if (value) { conditions.push(`${label}: ${value}`); canReset = true; }
  }
  for (const [name, label] of [
    ["overdueOnly", "期限超過のみ"], ["todayOnly", "今日のみ"],
    ["pinOnly", "固定のみ"], ["favoriteOnly", "スターのみ"]
  ]) {
    if (elements[name]?.checked) { conditions.push(label); canReset = true; }
  }
  return { conditions, canReset, hasTasks: state.tasks.length > 0 };
}

function renderTaskZeroGuideV374() {
  const { conditions, canReset, hasTasks } = taskZeroContextV374();
  const title = !hasTasks ? "まだタスクがありません。" : canReset
    ? "この条件に一致するタスクはありません。" : "表示できる未完了タスクがありません。";
  const detail = !hasTasks ? "新しいタスクを登録できます。" : canReset
    ? "条件をクリアすると、絞り込み前のタスクを確認できます。"
    : "完了済みのタスクは左メニューの「完了」から確認できます。";
  return `<section class="today-empty task-zero-guide-v374" data-task-zero-guide-v374 role="status">
    <strong>${title}</strong><p>${detail}</p>
    <p class="task-zero-conditions-v374">表示条件: ${conditions.map(escapeHtml).join("・")}</p>
    ${canReset ? '<button type="button" class="ghost-button" data-task-zero-clear-v374>条件をクリア</button>' : ''}
    ${!hasTasks ? '<button type="button" class="ghost-button" data-new-task-empty>＋ 新しいタスク</button>' : ''}
  </section>`;
}

function bindTaskZeroActionsV374(container) {
  container.querySelector('[data-task-zero-clear-v374]')?.addEventListener('click', () => elements.resetFilters.click());
  container.querySelector('[data-new-task-empty]')?.addEventListener('click', () => openTaskDialog());
}

function renderList(tasks) {
  elements.listView.innerHTML = `
    <div class="bulk-bar" data-bulk-bar hidden>
      <strong><span data-bulk-count>0</span>件選択中</strong>
      <select data-bulk-action>
        <option value="">操作を選択</option>
        <option value="status">状態を変更</option>
        <option value="assignee">担当者を変更</option>
        <option value="category">分類を変更</option>
        <option value="complete">完了にする</option>
        <option value="delete">削除</option>
      </select>
      <select data-bulk-target hidden></select>
      <button class="primary-button" type="button" data-bulk-apply>適用</button>
    </div>
    <table class="task-table">
      <thead><tr><th class="bulk-check-cell"><input type="checkbox" data-bulk-all /></th><th class="star-cell">★</th><th>件名</th><th>担当</th><th>状態</th><th>優先度</th><th>分類</th><th>期限</th><th>更新</th></tr></thead>
      <tbody>${tasks.length ? tasks.map(t => `<tr class="priority-row priority-${escapeHtml(t.priority)} ${isTaskStarred(t.id) ? "favorite-task" : ""} ${taskStateClasses(t)}" data-task-id="${escapeHtml(t.id)}" tabindex="0" aria-label="${escapeHtml(t.title)}の詳細を開く">
        <td class="bulk-check-cell"><input type="checkbox" data-bulk-id="${escapeHtml(t.id)}" /></td>
        <td class="star-cell">${favoriteButton(t, "list-star")}</td>
        <td><strong>${escapeHtml(t.title)}</strong><br><small>${escapeHtml(t.requester || "依頼元未入力")}</small></td>
        <td>${userBadge(t.assignee)}</td>
        <td>${statusBadge(t.status)}</td>
        <td>${priorityBadge(t.priority)}</td>
        <td>${escapeHtml(t.category)}</td>
        <td>${dueLabel(t)}</td>
        <td>${formatDateTime(t.updatedAt)}</td>
      </tr>`).join("") : `<tr class="task-zero-row-v374"><td colspan="9">${renderTaskZeroGuideV374()}</td></tr>`}</tbody>
    </table>`;

  bindTaskRows(elements.listView);
  bindTaskZeroActionsV374(elements.listView);
  elements.listView.querySelector("[data-bulk-all]")?.addEventListener("change", (event) => {
    elements.listView.querySelectorAll("[data-bulk-id]").forEach(input => input.checked = event.target.checked);
    updateBulkBar();
  });
  elements.listView.querySelectorAll("[data-bulk-id]").forEach(input => input.addEventListener("change", updateBulkBar));
  elements.listView.querySelector("[data-bulk-action]")?.addEventListener("change", updateBulkTarget);
  elements.listView.querySelector("[data-bulk-apply]")?.addEventListener("click", applyBulkAction);
}

function bindTaskDragSources(root) {
  if (!root) return;

  root.querySelectorAll("[data-task-drag-id]").forEach(source => {
    if (source.dataset.taskDragSourceBound === "true") return;
    source.dataset.taskDragSourceBound = "true";
    source.setAttribute("draggable", "true");

    source.addEventListener("dragstart", event => {
      const id = source.dataset.taskDragId;
      if (!id || !event.dataTransfer) return;

      state.draggingTaskId = id;
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", JSON.stringify({ kind: "task", id }));
      setSortDragPreviewV338(event, source);
      source.classList.add("is-task-dragging");
      document.body.classList.add("task-dragging");
    });

    source.addEventListener("dragend", () => cleanupTaskDragUi());
  });
}

function cleanupTaskDragUi() {
  lastTaskDragEndAt = Date.now();
  state.draggingTaskId = "";
  document.body.classList.remove("task-dragging");
  document.querySelectorAll(".is-task-dragging, .task-drop-over").forEach(el => {
    el.classList.remove("is-task-dragging", "task-drop-over");
  });
}

function bindBoardTaskDrops(root) {
  if (!root || root.dataset.boardDropBound === "true") return;
  root.dataset.boardDropBound = "true";

  root.addEventListener("dragover", event => {
    if (!isTaskDragEvent(event)) return;
    const column = event.target.closest("[data-task-drop-status]");
    if (!column || !root.contains(column)) return;

    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
    root.querySelectorAll(".task-drop-over").forEach(el => {
      if (el !== column) el.classList.remove("task-drop-over");
    });
    column.classList.add("task-drop-over");
  });

  root.addEventListener("dragleave", event => {
    const column = event.target.closest("[data-task-drop-status]");
    if (!column || !root.contains(column)) return;
    if (column.contains(event.relatedTarget)) return;
    column.classList.remove("task-drop-over");
  });

  root.addEventListener("drop", async event => {
    const payload = getTaskDragPayload(event);
    if (!payload) return;

    const column = event.target.closest("[data-task-drop-status]");
    if (!column || !root.contains(column)) return;

    event.preventDefault();
    event.stopPropagation();
    column.classList.remove("task-drop-over");

    try {
      await moveTaskByDrag(payload.id, {
        status: column.dataset.taskDropStatus,
        source: "board"
      });
    } finally {
      cleanupTaskDragUi();
    }
  });
}

function bindTimelineTaskDrops(root) {
  if (!root || root.dataset.timelineDropBound === "true") return;
  root.dataset.timelineDropBound = "true";

  root.addEventListener("dragover", event => {
    if (!isTaskDragEvent(event)) return;
    const target = event.target.closest("[data-timeline-date][data-timeline-status], [data-timeline-undated-drop]");
    if (!target || !root.contains(target)) return;

    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
    root.querySelectorAll(".task-drop-over").forEach(el => {
      if (el !== target) el.classList.remove("task-drop-over");
    });
    target.classList.add("task-drop-over");
  });

  root.addEventListener("dragleave", event => {
    const target = event.target.closest("[data-timeline-date][data-timeline-status], [data-timeline-undated-drop]");
    if (!target || !root.contains(target)) return;
    if (target.contains(event.relatedTarget)) return;
    target.classList.remove("task-drop-over");
  });

  root.addEventListener("drop", async event => {
    const payload = getTaskDragPayload(event);
    if (!payload) return;

    const target = event.target.closest("[data-timeline-date][data-timeline-status], [data-timeline-undated-drop]");
    if (!target || !root.contains(target)) return;

    event.preventDefault();
    event.stopPropagation();
    target.classList.remove("task-drop-over");

    try {
      if (target.dataset.timelineUndatedDrop === "true") {
        await moveTaskByDrag(payload.id, {
          dueDate: "",
          source: "timeline-undated"
        });
        return;
      }

      await moveTaskByDrag(payload.id, {
        status: target.dataset.timelineStatus,
        dueDate: target.dataset.timelineDate,
        source: "timeline"
      });
    } finally {
      cleanupTaskDragUi();
    }
  });
}

function isTaskDragEvent(event) {
  if (state.draggingTaskId) return true;
  if (!event.dataTransfer) return false;
  const types = [...(event.dataTransfer.types || [])];
  if (!types.includes("text/plain")) return true;
  const raw = event.dataTransfer.getData("text/plain");
  return !raw || raw.includes('"kind":"task"');
}

function getTaskDragPayload(event) {
  const fallback = state.draggingTaskId ? { kind: "task", id: state.draggingTaskId } : null;
  if (!event.dataTransfer) return fallback;
  const raw = event.dataTransfer.getData("text/plain");
  if (!raw) return fallback;

  try {
    const parsed = JSON.parse(raw);
    return parsed?.kind === "task" && parsed.id ? parsed : fallback;
  } catch {
    return fallback;
  }
}

async function moveTaskByDrag(id, { status, dueDate, source = "board" } = {}) {
  const task = state.tasks.find(item => item.id === id);
  if (!task) return;

  const nextStatus = status ? normalizeStatus(status) : task.status;
  const nextDueDate = dueDate === undefined ? task.dueDate : String(dueDate || "");
  const statusChanged = task.status !== nextStatus;
  const dueChanged = task.dueDate !== nextDueDate;
  if (!statusChanged && !dueChanged) {
    cleanupTaskDragUi();
    return;
  }

  const draft = cloneTask(task);
  const beforeStatus = draft.status;
  const beforeDueDate = task.dueDate || "期限なし";
  draft.status = nextStatus;
  draft.dueDate = nextDueDate;
  draft.updatedAt = Date.now();
  draft.updatedBy = getCurrentUser();

  if (isCompletedStatus(nextStatus)) {
    draft.completedAt = draft.completedAt || Date.now();
  } else {
    draft.completedAt = 0;
    draft.completedMemo = "";
    draft.completedReason = "";
  }

  const changes = [];
  if (statusChanged) changes.push(`状態: ${beforeStatus} → ${nextStatus}`);
  if (dueChanged) changes.push(`期限: ${beforeDueDate} → ${nextDueDate || "期限なし"}`);
  draft.lastChange = makeActivityChange(dueChanged ? "期限変更" : "状態変更", changes, {
    historyText: `ドラッグ操作で${changes.join("、")}しました。`
  });
  draft.history = appendHistory(draft.history, draft.lastChange.historyText);
  const result = await commitTaskDraft('task-drag', task, draft);
  if (!result.ok) return showWriteFailure(result, '状態または期限を変更できませんでした。');

  cleanupTaskDragUi();
  render();
  toast(source === "timeline" ? (statusChanged ? "状態と期限を変更しました" : "期限を変更しました") : source === "timeline-undated" ? "期限なしに変更しました" : "状態を変更しました");
}

let lastTaskDragEndAt = 0;

function bindTaskCards(root) {
  bindFavoriteButtons(root);
  bindTaskDragSources(root);
  root.querySelectorAll("[data-task-id]").forEach(el => {
    el.addEventListener("click", () => {
      if (Date.now() - lastTaskDragEndAt < 260) return;
      selectTask(el.dataset.taskId);
    });
    el.addEventListener("dblclick", (event) => {
      if (Date.now() - lastTaskDragEndAt < 260) return;
      event.stopPropagation();
      openTaskEditorById(el.dataset.taskId);
    });
    el.addEventListener("keydown", (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      if (event.target.closest('button,input,select,textarea')) return;
      event.preventDefault();
      selectTask(el.dataset.taskId);
    });
  });
}

function bindTaskRows(root) {
  bindFavoriteButtons(root);
  root.querySelectorAll("tr[data-task-id]").forEach(row => {
    row.addEventListener("click", (event) => {
      if (event.target.closest("input,button,select")) return;
      selectTask(row.dataset.taskId);
    });
    row.addEventListener("dblclick", (event) => {
      if (event.target.closest("input,button,select")) return;
      event.stopPropagation();
      openTaskEditorById(row.dataset.taskId);
    });
    row.addEventListener("keydown", (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      if (event.target.closest('button,input,select,textarea')) return;
      event.preventDefault();
      selectTask(row.dataset.taskId);
    });
  });
}

function selectedBulkIds() {
  return [...elements.listView.querySelectorAll("[data-bulk-id]:checked")].map(input => input.dataset.bulkId);
}

function updateBulkBar() {
  const ids = selectedBulkIds();
  const bar = elements.listView.querySelector("[data-bulk-bar]");
  if (!bar) return;
  bar.hidden = !ids.length;
  bar.querySelector("[data-bulk-count]").textContent = ids.length;
}

function updateBulkTarget() {
  const action = elements.listView.querySelector("[data-bulk-action]")?.value;
  const target = elements.listView.querySelector("[data-bulk-target]");
  if (!target) return;
  if (!["status", "assignee", "category"].includes(action)) {
    target.hidden = true;
    target.innerHTML = "";
    return;
  }

  if (action === "assignee") {
    const values = getAssigneeOptions();
    target.innerHTML = values.map(value => `<option value="${escapeHtml(value)}">${escapeHtml(assigneeOptionLabel(value))}</option>`).join("");
    target.hidden = false;
    return;
  }

  const values = action === "status" ? getStatusList() : state.categories;
  target.innerHTML = values.map(value => `<option value="${escapeHtml(value)}">${escapeHtml(value)}</option>`).join("");
  target.hidden = false;
}

async function applyBulkAction(options = null) {
  // Modern origin invokes this same canonical atomic transaction without
  // synthesizing or touching the hidden Classic list's selection controls.
  const fromOrigin = options?.source === 'origin';
  const ids = fromOrigin ? options.ids : selectedBulkIds();
  // Originの項目の一括変更は task.plan が受け持ち、ここへ来るのは一括完了だけ。
  const action = fromOrigin ? 'complete'
    : elements.listView.querySelector("[data-bulk-action]")?.value;
  const target = fromOrigin ? ''
    : elements.listView.querySelector("[data-bulk-target]")?.value;
  if (fromOrigin) {
    if (!Array.isArray(ids) || ids.length > 200 || new Set(ids).size !== ids.length)
      return { ok: false, error: 'invalid-bulk-selection' };
  }
  if (!ids.length) {
    if (fromOrigin) return { ok: false, error: 'empty-selection' };
    return toast("タスクを選択してください", true);
  }
  if (!action) return toast("操作を選択してください", true);
  const selected = ids.map(id => state.tasks.find(task => task.id === id)).filter(Boolean);
  if (selected.length !== ids.length) {
    if (fromOrigin) return { ok: false, error: 'not-found' };
    return toast("対象が変わりました。再読込して選び直してください", true);
  }
  if (fromOrigin && selected.some(task =>
    normalizeRevision(task.revision) !== options.expectedRevisions[task.id]))
    return { ok: false, error: 'revision-or-relation-mismatch' };
  if (action === "delete" && selected.some(task => isRecurringDeleteCandidate("task", task))) {
    if (selected.length === 1) {
      // The bulk bar must not bypass the calendar-style scope selector.
      return requestDeleteWithSeries("task", selected[0].id, {
        base: captureDeleteBase(selected[0].id)
      });
    }
    return toast("繰り返しタスクを含む複数選択は一括削除できません。繰り返しの削除範囲を個別画面で指定してください。", true);
  }
  // Continue using the current canonical conflict check and one transaction.
  const deleteBases = action === 'delete'
    ? new Map(ids.map(id => [id, captureDeleteBase(id)])) : null;
  if (deleteBases && [...deleteBases.values()].some(base => !base))
    return toast("削除対象が変わりました。再読込して選び直してください", true);
  if (action === 'delete' && !confirm(ids.length + "件のタスクを削除しますか？"))
    return;
  const affectedBulkPaths = snapshot => [
    ...ids.map(id => `${SHARED_PATH}/tasks/${id}`),
    ...(deleteBases
      ? [...deleteBases.values()].flatMap(base=>base.schedules.map(item=>`${SHARED_PATH}/schedules/${item.id}`))
      : Object.keys(snapshot.schedules||{}).map(id=>`${SHARED_PATH}/schedules/${id}`)),
    ...(deleteBases
      ? [...deleteBases.values()].flatMap(base=>base.knowledge.map(item=>`${SHARED_PATH}/knowledge/${item.id}`))
      : Object.keys(snapshot.knowledge||{}).map(id=>`${SHARED_PATH}/knowledge/${id}`))
  ];
  const result = await executeWrite('bulk', [...ids].sort().join(','), async () => {
    const apply = root => {
      let next = { ...(root?.tasks || {}) };
      let schedules = { ...(root?.schedules || {}) };
      let knowledge = { ...(root?.knowledge || {}) };
      for (const original of selected) {
        const current = next[original.id];
        if (!current || normalizeRevision(current.revision) !== normalizeRevision(original.revision)) throw new Error('conflict');
        if (action === 'delete') {
          // Reuse canonical task-delete V134 for each selected task. The whole
          // sequence runs within ONE room transaction; no partial deletion.
          const plan=planDeleteMutation(deleteBases.get(original.id), {
            ...(root||{}),tasks:next,schedules,knowledge
          });
          if(plan.action!=='commit')throw new Error('conflict');
          next=plan.nextRoot.tasks;
          schedules=plan.nextRoot.schedules;
          knowledge=plan.nextRoot.knowledge;
          continue;
        }
        const task = normalizeTask({ ...current, id: original.id });
        const before = cloneTask(task);
        if (action === 'status') task.status = normalizeStatus(target);
        if (action === 'assignee') task.assignee = normalizeUser(target);
        if (action === 'category') task.category = normalizeCategory(target);
        if (action === 'complete') task.status = COMPLETED_STATUS;
        if (isCompletedStatus(task.status)) task.completedAt = task.completedAt || Date.now();
        else { task.completedAt = 0; task.completedMemo = ''; task.completedReason = ''; }
        task.updatedAt = Date.now(); task.updatedBy = getCurrentUser();
        task.lastChange = makeTaskChangeInfo(before, task);
        task.history = appendHistory(task.history, `一括操作で${bulkActionLabel(action)}しました。`);
        const applied = applyTaskDraft(next, original, task);
        Object.assign(next, applied.records);
      }
      return { ...(root || {}), tasks: next, schedules, knowledge };
    };
    if (state.connectionMode === 'local-only') {
      const root = { tasks: Object.fromEntries(state.tasks.map(task => [task.id, task])), schedules: Object.fromEntries(state.schedules.map(item => [item.id, item])), knowledge: Object.fromEntries(state.knowledge.map(item => [item.id, item])) };
      const next = apply(root);
      const affectedPaths = affectedBulkPaths(next);
      applyCommittedResult({ snapshot: next, affectedPaths, mutationKind: 'bulk' });
      return { committed: true, snapshot: next, snapshotScope: 'root', affectedPaths, mutationKind: 'bulk' };
    }
    let conflict = false;
    const remote = await transactWithWatch(state.sharedRef, current => {
      try { return apply(current || {}); } catch (error) { conflict = error.message === 'conflict'; return; }
    });
    if (!remote.committed) throw new Error(conflict ? 'revision-or-relation-mismatch' : 'transaction-aborted-or-invariant-failure');
    const snapshot = remote.snapshot?.val() || {};
    const affectedPaths = affectedBulkPaths(snapshot);
    applyCommittedResult({ snapshot, affectedPaths, mutationKind: 'bulk' });
    return { committed: true, snapshot, snapshotScope: 'root', affectedPaths, mutationKind: 'bulk' };
  });
  if(!result.ok){
    showWriteFailure(result,'一括操作は実行されませんでした。再読込して確認してください。');
    return fromOrigin ? result : undefined;
  }
  toast("一括操作を実行しました");
  render();
  if (fromOrigin) return { ok: true };
}

function bulkActionLabel(action) {
  return ({ status: "状態を変更", assignee: "担当者を変更", category: "分類を変更", complete: "完了", delete: "削除" })[action] || "更新";
}


function taskCard(task) {
  const overdue = isOverdue(task);
  const dueToday = isDueToday(task);
  const stale = isStale(task);
  const checklist = checklistProgress(task);
  const colorHint = `左端の色：優先度 ${task.priority}${dueToday ? " / 今日まで" : ""}${overdue ? " / 期限超過" : ""}${stale ? " / 放置気味" : ""}${task.pinned ? " / 固定" : ""}`;
  return `<article class="task-card priority-card priority-${escapeHtml(task.priority)} ${isTaskStarred(task.id) ? "favorite-task" : ""} ${task.pinned ? "pinned" : ""} ${overdue ? "overdue" : ""} ${dueToday ? "due-today" : ""} ${stale ? "stale" : ""}" draggable="true" tabindex="0" role="button" aria-label="${escapeHtml(task.title)}の詳細を開く" data-task-drag-id="${escapeHtml(task.id)}" data-task-id="${escapeHtml(task.id)}" title="${escapeHtml(colorHint)}">
    ${favoriteButton(task, "card-star")}
    <p class="task-title">${task.pinned ? `<span class="pin">★</span>` : ""}<span>${escapeHtml(task.title)}</span></p>
    <div class="task-meta">${priorityBadge(task.priority)}${categoryBadge(task.category)}${overdue ? `<span class="badge priority-緊急">期限超過</span>` : ""}${dueToday ? `<span class="badge due-today-badge">今日まで</span>` : ""}${stale ? `<span class="badge stale-badge">放置気味</span>` : ""}${task.recurrence && task.recurrence !== "none" ? `<span class="badge recurrence-badge">定期</span>` : ""}</div>
    <div class="due-line"><span>${userBadge(task.assignee)}</span><span>${dueLabel(task)}</span></div>
    ${task.checklist.length ? `<div class="progress" title="${checklist.done}/${checklist.total}"><span style="width:${checklist.percent}%"></span></div>` : ""}
  </article>`;
}

function renderQuickTaskStatusControl(task) {
  const statuses = getStatusList();
  return `<div class="detail-status-control-v146">
    <div class="detail-status-label-v146">
      <strong>状態を変更</strong>
      <span>編集画面を開かずに更新</span>
    </div>
    <select class="detail-status-select-v146" data-quick-task-status data-operation-key="${escapeHtml(operationKey('task-status', task.id))}" aria-label="タスクの状態を変更">
      ${statuses.map(status => `<option value="${escapeHtml(status)}" ${status === task.status ? "selected" : ""}>${escapeHtml(status)}</option>`).join("")}
    </select>
  </div>`;
}

async function handleQuickTaskStatusChange(task, select) {
  const previousStatus = task.status;
  const targetStatus = normalizeStatus(select.value);
  if (!targetStatus || targetStatus === previousStatus) {
    select.value = previousStatus;
    return;
  }

  if (isCompletedStatus(targetStatus)) {
    // Completion keeps the existing memo-confirmation path. Reset first so
    // cancelling the prompt leaves the visible control on the real status.
    select.value = previousStatus;
    await completeTaskWithMemo(task.id);
    return;
  }

  const result = await changeStatus(task.id, targetStatus);
  if (!result?.ok && select.isConnected) select.value = previousStatus;
}

function renderDetail() {
  const task = state.tasks.find(t => t.id === state.selectedId);
  if (!task) {
    state.selectedId = "";
    elements.appShell.classList.remove("detail-open");
    elements.detailPanel.classList.remove("open");
    elements.detailBody.className = "detail-body empty";
    elements.detailBody.innerHTML = "";
    return;
  }

  if (!state.detailDeleteBase || state.detailDeleteBase.id !== task.id) state.detailDeleteBase = captureDeleteBase(task.id);

  elements.appShell.classList.add("detail-open");
  elements.detailPanel.classList.add("open");
  elements.detailBody.className = "detail-body";
  const progress = checklistProgress(task);
  const relatedSchedules = getSchedulesForTask(task.id);

  elements.detailBody.innerHTML = `
    <h3 class="detail-title">${escapeHtml(task.title)}</h3>
    <div class="task-meta">${statusBadge(task.status)}${priorityBadge(task.priority)}${categoryBadge(task.category)}${task.pinned ? `<span class="badge priority-中">固定</span>` : ""}${task.recurrence && task.recurrence !== "none" ? `<span class="badge recurrence-badge">${escapeHtml(describeRecurrence(task))}</span>` : ""}</div>
    ${renderQuickTaskStatusControl(task)}
    ${detailAlerts(task)}

    <div class="detail-actions detail-actions-v2">
      <div class="main-actions">
        <button class="primary-button" data-action="edit">編集する</button>
        ${!isCompletedStatus(task.status) ? `<button class="complete-button" data-action="done">✓ 完了にする</button>` : `<button class="ghost-button" data-action="reopen">未着手に戻す</button>`}
      </div>
      <div class="sub-actions">
        <button class="ghost-button detail-favorite-button ${isTaskStarred(task.id) ? "starred" : ""}" data-action="favorite">${isTaskStarred(task.id) ? "★ スター解除" : "☆ スター"}</button>
        <button class="ghost-button" data-action="make-schedule">予定を作成</button>
        <button class="ghost-button" data-action="duplicate">複製</button>
        <button class="ghost-button danger-text" data-action="delete" data-operation-key="${escapeHtml(operationKey('task-delete', task.id))}">削除</button>
      </div>
    </div>

    <section class="detail-section">
      <div class="detail-grid">
        <div class="field-card"><small>担当者</small>${userBadge(task.assignee)}</div>
        <div class="field-card"><small>依頼元</small><strong>${escapeHtml(task.requester || "未入力")}</strong></div>
        <div class="field-card"><small>期限</small><strong>${dueLabel(task)}</strong></div>
        <div class="field-card"><small>繰り返し</small><strong>${escapeHtml(describeRecurrence(task))}</strong></div>
        ${task.recurrence !== "none" ? `<div class="field-card"><small>繰り返し終了条件</small><strong>${escapeHtml(describeRecurrenceEnd(task))}</strong></div>` : ""}
        ${task.recurrence !== "none" && task.recurrenceRule?.occurrenceDate ? `<div class="field-card"><small>繰り返し予定日（期限とは別）</small><strong>${escapeHtml(task.recurrenceRule.occurrenceDate)}</strong></div>` : ""}
        <div class="field-card"><small>作成日</small><strong>${formatDateTime(task.createdAt)}</strong></div>
        <div class="field-card"><small>最終更新</small><strong>${formatDateTime(task.updatedAt)}</strong></div>
        <div class="field-card"><small>更新者</small>${userBadge(task.updatedBy)}</div>
        ${task.completedMemo ? `<div class="field-card wide"><small>完了メモ</small><strong>${escapeHtml(task.completedMemo)}</strong></div>` : ""}
      </div>
    </section>

    ${task.description ? `<section class="detail-section"><h4>内容・メモ</h4><div class="description">${escapeHtml(task.description)}</div></section>` : ""}

    <section class="detail-section">
      <h4>チェックリスト ${task.checklist.length ? `(${progress.done}/${progress.total})` : ""}</h4>
      <div class="checklist">
        ${task.checklist.length ? task.checklist.map((item, index) => `<label class="check-item ${item.done ? "done" : ""}">
          <input type="checkbox" data-check-index="${index}" ${item.done ? "checked" : ""} />
          <span>${escapeHtml(item.text)}</span>
        </label>`).join("") : `<p class="description">チェック項目はありません。</p>`}
      </div>
    </section>

    ${relatedSchedules.length ? `<section class="detail-section">
      <h4>関連予定</h4>
      <div class="related-schedules">${relatedSchedules.map(schedule => `<button type="button" class="related-schedule-card" data-related-schedule="${escapeHtml(schedule.id)}">
        <strong>${escapeHtml(schedule.title)}</strong>
        <span>${escapeHtml(formatScheduleDateTimeRange(schedule))}${schedule.location ? " / " + escapeHtml(schedule.location) : ""}</span>
      </button>`).join("")}</div>
    </section>` : ""}

    <section class="detail-section activity-section">
      <h4>対応履歴・コメント</h4>
      <form class="comment-form" id="commentForm">
        <select id="commentType">
          <option>作業メモ</option>
          <option>業者回答</option>
          <option>確認依頼</option>
          <option>申し送り</option>
        </select>
        <textarea id="commentText" placeholder="対応状況や申し送りを入力"></textarea>
        <button class="ghost-button" type="submit">追加</button>
      </form>

      <div class="activity-tabs">
        <input type="radio" name="activityTab-${escapeHtml(task.id)}" id="activityComments-${escapeHtml(task.id)}" checked>
        <input type="radio" name="activityTab-${escapeHtml(task.id)}" id="activityHistory-${escapeHtml(task.id)}">
        <div class="activity-tab-buttons">
          <label for="activityComments-${escapeHtml(task.id)}">コメント <span>${(task.comments || []).filter(item => !item.deletedAt).length}</span></label>
          <label for="activityHistory-${escapeHtml(task.id)}">対応履歴 <span>${(task.history || []).length}</span></label>
        </div>
        <div class="activity-tab-panel activity-comments-panel">
          <div class="history-list compact-activity-list">${renderActivity(task, "comments")}</div>
        </div>
        <div class="activity-tab-panel activity-history-panel">
          <div class="history-list compact-activity-list">${renderActivity(task, "history")}</div>
        </div>
      </div>
    </section>
  `;

  const quickStatusSelect = elements.detailBody.querySelector('[data-quick-task-status]');
  quickStatusSelect?.addEventListener("change", () => handleQuickTaskStatusChange(task, quickStatusSelect));
  elements.detailBody.querySelector('[data-action="edit"]')?.addEventListener("click", () => openTaskDialog(task));
  elements.detailBody.querySelector('[data-action="favorite"]')?.addEventListener("click", () => toggleTaskFavorite(task.id));
  elements.detailBody.querySelector('[data-action="make-schedule"]')?.addEventListener("click", () => openScheduleDialogFromTask(task));
  elements.detailBody.querySelector('[data-action="duplicate"]')?.addEventListener("click", () => duplicateTask(task.id));
  elements.detailBody.querySelector('[data-action="delete"]')?.addEventListener("click", async () => {
    const result = await requestDeleteWithSeries("task", task.id, {
      base: state.detailDeleteBase
    });
    if (result?.ok) closeDetail();
  });
  elements.detailBody.querySelector('[data-action="done"]')?.addEventListener("click", () => completeTaskWithMemo(task.id));
  elements.detailBody.querySelector('[data-action="reopen"]')?.addEventListener("click", () => changeStatus(task.id, getDefaultOpenStatus()));
  elements.detailBody.querySelectorAll("[data-related-schedule]").forEach(button => {
    button.addEventListener("click", () => {
      const schedule = state.schedules.find(s => s.id === button.dataset.relatedSchedule);
      if (schedule) openScheduleDialog(schedule);
    });
  });
  elements.detailBody.querySelectorAll("[data-check-index]").forEach(input => {
    input.addEventListener("change", () => toggleChecklist(task.id, Number(input.dataset.checkIndex), input.checked));
  });
  $("commentForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const textarea = $("commentText");
    const text = textarea.value.trim();
    const type = $("commentType").value;
    if (!text) return;
    const replyTo = String(textarea.dataset.commentReplyTargetV250 || "").trim();
    const result = await addComment(task.id, text, type, { replyTo });
    if (!result?.ok) return;
    textarea.value = "";
    delete textarea.dataset.commentReplyTargetV250;
    if (replyTo) {
      document.dispatchEvent(new CustomEvent('workboard:local-reply-saved-v250', {
        detail: { taskId: task.id, replyTo }
      }));
    }
  });
}


function getFilteredTasks() {
  const q = normalizeText(elements.searchInput.value);
  const now = startOfToday();
  let tasks = state.tasks.filter(task => {
    const mineActive = scopeHasMine();
    const doneActive = scopeHasDone() || isCompletedStatus(elements.statusFilter.value);
    if (mineActive && !isCurrentUserOrGroupAssignee(task.assignee)) return false;
    if (doneActive && !isCompletedStatus(task.status)) return false;
    if (!doneActive && isCompletedStatus(task.status)) return false;
    if (elements.assigneeFilter.value && task.assignee !== elements.assigneeFilter.value) return false;
    if (elements.statusFilter.value && task.status !== elements.statusFilter.value) return false;
    if (elements.priorityFilter.value && task.priority !== elements.priorityFilter.value) return false;
    if (elements.categoryFilter.value && task.category !== elements.categoryFilter.value) return false;
    if (elements.pinOnly.checked && !task.pinned) return false;
    if (elements.favoriteOnly?.checked && !isTaskStarred(task.id)) return false;
    if (elements.overdueOnly.checked && !isOverdue(task)) return false;
    if (elements.todayOnly.checked && (!task.dueDate || toDate(task.dueDate).getTime() > now.getTime())) return false;
    if (q) {
      const hay = normalizeText([task.title, task.description, task.completedMemo, task.requester, task.category, task.assignee, task.status, task.priority, task.tags.join(" "), (task.comments || []).map(c => `${c.type || ""} ${c.text}`).join(" ")].join(" "));
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const sort = elements.sortSelect.value;
  tasks.sort((a,b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    if (sort === "updated") return b.updatedAt - a.updatedAt;
    if (sort === "priority") return PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] || dueScore(a) - dueScore(b);
    if (sort === "due") return dueScore(a) - dueScore(b);
    return compareSmartTasks(a, b);
  });
  return tasks;
}

function getDashboardFilteredTasks() {
  // ダッシュボードでは検索欄を表示しないため、検索文字列では絞り込まない。
  // 左メニューの担当者・状態・優先度・分類などの絞り込みだけを反映する。
  const q = "";
  const now = startOfToday();

  return state.tasks.filter(task => {
    // ダッシュボードでは「自分の担当」でも完了済みタスクを残す。
    // そうしないと「今月完了」が0件になってしまう。
    const mineActive = scopeHasMine();
    const doneActive = scopeHasDone() || isCompletedStatus(elements.statusFilter.value);
    if (mineActive && !isCurrentUserOrGroupAssignee(task.assignee)) return false;
    if (doneActive && !isCompletedStatus(task.status)) return false;

    if (elements.assigneeFilter.value && task.assignee !== elements.assigneeFilter.value) return false;
    if (elements.statusFilter.value && task.status !== elements.statusFilter.value) return false;
    if (elements.priorityFilter.value && task.priority !== elements.priorityFilter.value) return false;
    if (elements.categoryFilter.value && task.category !== elements.categoryFilter.value) return false;
    if (elements.pinOnly.checked && !task.pinned) return false;
    if (elements.favoriteOnly?.checked && !isTaskStarred(task.id)) return false;

    // 期限系フィルターは未完了タスク向け。
    // ただしダッシュボード集計の整合性のため、ONの時だけ対象を絞る。
    if (elements.overdueOnly.checked && !isOverdue(task)) return false;
    if (elements.todayOnly.checked && (!task.dueDate || toDate(task.dueDate).getTime() > now.getTime())) return false;

    if (q) {
      const hay = normalizeText([
        task.title,
        task.description,
        task.completedMemo,
        task.requester,
        task.category,
        task.assignee,
        task.status,
        task.priority,
        task.tags.join(" "),
        (task.comments || []).map(c => `${c.type || ""} ${c.text}`).join(" ")
      ].join(" "));
      if (!hay.includes(q)) return false;
    }

    return true;
  });
}

function openTimelineMoveDialog(taskId) {
  const task = state.tasks.find(item => item.id === taskId);
  if (!task) return toast("対象タスクが見つかりません", true);

  state.pendingTimelineMoveTaskId = task.id;
  elements.timelineMoveTaskTitle.textContent = task.title;
  syncStatusOptions(elements.timelineMoveStatus);
  elements.timelineMoveStatus.value = task.status || getDefaultOpenStatus();
  elements.timelineMoveDueDate.value = task.dueDate || todayISO();
  elements.timelineMoveDialog.showModal();
}

async function confirmTimelineMove() {
  const task = state.tasks.find(item => item.id === state.pendingTimelineMoveTaskId);
  if (!task) return toast("対象タスクが見つかりません", true);

  const dueDate = elements.timelineMoveDueDate.value;
  if (!dueDate) {
    toast("期限日を選択してください", true);
    return;
  }

  const beforeStatus = task.status;
  const beforeDueDate = task.dueDate || "期限なし";
  const nextStatus = normalizeStatus(elements.timelineMoveStatus.value || task.status);
  const statusChanged = task.status !== nextStatus;
  const dueChanged = task.dueDate !== dueDate;
  if (!statusChanged && !dueChanged) {
    elements.timelineMoveDialog.close();
    return;
  }

  const draft = cloneTask(task);
  draft.status = nextStatus;
  draft.dueDate = dueDate;
  draft.updatedAt = Date.now();
  draft.updatedBy = getCurrentUser();

  if (isCompletedStatus(nextStatus)) {
    draft.completedAt = draft.completedAt || Date.now();
  } else {
    draft.completedAt = 0;
    draft.completedMemo = "";
    draft.completedReason = "";
  }

  const changes = [];
  if (statusChanged) changes.push(`状態: ${beforeStatus} → ${nextStatus}`);
  if (dueChanged) changes.push(`期限: ${beforeDueDate} → ${dueDate}`);
  draft.lastChange = makeActivityChange(dueChanged ? "期限変更" : "状態変更", changes, {
    historyText: `タイムライン移動ボタンで${changes.join("、")}しました。`
  });
  draft.history = appendHistory(draft.history, draft.lastChange.historyText);
  const result = await commitTaskDraft('timeline-move', task, draft);
  if (!result.ok) return showWriteFailure(result, 'タイムラインへ移動できませんでした。入力内容はそのままです。');

  elements.timelineMoveDialog.close();
  state.pendingTimelineMoveTaskId = "";
  render();
  toast("タイムラインへ移動しました");
}


function openTaskDialog(task = null, options = {}) {
  clearTodoPromotionContext();
  if (task || !options.preserveScheduleLink) state.pendingScheduleTaskLink = "";
  elements.taskDialogTitle.textContent = task ? "タスクを編集" : "新しいタスク";
  syncTemplateOptions();
  $("taskId").value = task?.id || "";
  elements.taskDialog.dataset.baseRevision = String(normalizeRevision(task?.revision));
  elements.taskDialog.dataset.baseSnapshot = task ? JSON.stringify({ task: cloneTask(task), deleteBase: captureDeleteBase(task.id) }) : '';
  $("taskTitle").value = task?.title || "";
  $("taskAssignee").value = task?.assignee || getCurrentUser();
  syncStatusOptions($("taskStatus"));
  $("taskStatus").value = task?.status || getDefaultOpenStatus();
  $("taskPriority").value = task?.priority || "中";
  syncCategoryOptions($("taskCategory"));
  $("taskCategory").value = task?.category || (state.categories[0] || "PC");
  $("taskDueDate").value = task?.dueDate || "";
  $("taskDueTime").value = task?.dueTime || "";
  $("taskRecurrence").value = normalizeRecurrence(task?.recurrence || "none");
  setRecurrenceFields(task);
  $("taskTemplate").value = "";
  $("taskRequester").value = task?.requester || "";
  $("taskTags").value = task?.tags?.join(", ") || "";
  $("taskDescription").value = task?.description || "";
  $("taskChecklist").value = task?.checklist?.map(i => `${i.done ? "[x] " : ""}${i.text}`).join("\n") || "";
  $("taskPinned").checked = Boolean(task?.pinned);
  syncRecurrenceUi();
  elements.deleteTask.hidden = !task;
  if (task) elements.deleteTask.dataset.operationKey = operationKey('task-delete', task.id);
  else delete elements.deleteTask.dataset.operationKey;
  elements.taskDialog.showModal();
  $("taskTitle").focus();
}

async function saveTaskFromForm() {
  const id = $("taskId").value || generateId();
  const baseSnapshot = readTaskDialogBase(id);
  const existing = baseSnapshot?.task || state.tasks.find(t => t.id === id);
  const status = $("taskStatus").value;
  const recurrence = normalizeRecurrence($("taskRecurrence").value);
  const recurrenceRule = getRecurrenceRuleFromForm();
  const recurrenceError = taskRecurrenceValidationMessage(recurrence, recurrenceRule);
  if (recurrenceError) {
    toast(recurrenceError, true);
    $("recurrenceOptions")?.scrollIntoView({ behavior: "smooth", block: "center" });
    return;
  }
  const now = Date.now();
  const task = normalizeTask({
    ...existing,
    id,
    title: $("taskTitle").value.trim(),
    assignee: $("taskAssignee").value,
    status,
    priority: $("taskPriority").value,
    category: $("taskCategory").value,
    dueDate: $("taskDueDate").value,
    dueTime: $("taskDueTime").value,
    recurrence,
    recurrenceRule,
    requester: $("taskRequester").value.trim(),
    tags: splitTags($("taskTags").value),
    description: $("taskDescription").value.trim(),
    checklist: parseChecklist($("taskChecklist").value, existing?.checklist || []),
    pinned: $("taskPinned").checked,
    comments: existing?.comments || [],
    history: existing?.history || [],
    nextRecurringTaskId: existing?.nextRecurringTaskId || "",
    revision: existing?.revision || 0,
    createdBy: existing?.createdBy || getCurrentUser(),
    createdAt: existing?.createdAt || now,
    updatedBy: getCurrentUser(),
    updatedAt: now,
    completedAt: isCompletedStatus(status) ? (existing?.completedAt || now) : 0,
    completedMemo: isCompletedStatus(status) ? (existing?.completedMemo || "") : "",
    completedReason: isCompletedStatus(status) ? (existing?.completedReason || "") : "",
    knowledgeId: existing?.knowledgeId || ""
  });

  const changeInfo = makeTaskChangeInfo(existing, task);
  task.lastChange = changeInfo;
  task.history = appendHistory(task.history, existing ? (changeInfo.historyText || summarizeTaskChanges(existing, task)) : "タスクを作成しました。");
  const linkedSchedule = state.pendingScheduleTaskLink
    ? state.schedules.find(item => item.id === state.pendingScheduleTaskLink)
    : null;
  if (state.todoPromotionContext && state.pendingScheduleTaskLink) {
    clearTaskDialogContexts();
    return showWriteFailure({ error: 'revision-or-relation-mismatch' }, "タスク化と予定連携を同時に保存することはできません。もう一度操作してください。");
  }
  if (state.pendingScheduleTaskLink && (!linkedSchedule || linkedSchedule.relatedTaskId)) {
    return showWriteFailure({ error: 'conflict' }, "予定は既に別のタスクと関連付けられています。");
  }
  const promotion = state.todoPromotionContext;
  if (promotion && existing) {
    return showWriteFailure({ error: 'conflict' }, "タスク化中に既存タスクを上書きすることはできません。");
  }
  const saveResult = promotion
    ? await persistPromotedTaskV559(task, promotion)
    : linkedSchedule && !linkedSchedule.relatedTaskId
      ? await persistTaskWithScheduleLink(task, linkedSchedule)
      : (existing ? await commitTaskDraft('task-form', existing, task) : await persistTask(task));
  if (!saveResult.ok) {
    // Keep the original promotion intent and unsaved form. The user may
    // cancel/reopen on conflict, without accidentally creating a stray task.
    showWriteFailure(saveResult, "タスクを保存できませんでした。入力内容はそのままです。");
    return;
  }
  state.pendingScheduleTaskLink = "";
  state.selectedId = id;
  clearTodoPromotionContext();
  elements.taskDialog.close();
  toast("保存しました");
}

function readTaskDialogBase(id) {
  try {
    const snapshot = JSON.parse(elements.taskDialog.dataset.baseSnapshot || 'null');
    return snapshot?.task?.id === id ? snapshot : null;
  } catch { return null; }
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
  return executeWrite(kind, original.id, async () => {
    const apply = records => applyTaskDraft(records, original, draft).records;
    if (state.connectionMode === 'local-only') {
      const records = Object.fromEntries(state.tasks.map(item => [item.id, item]));
      const snapshot = { tasks: apply(records) };
      const childId = snapshot.tasks[original.id]?.nextRecurringTaskId;
      const affectedPaths = [`${SHARED_PATH}/tasks/${original.id}`, ...(childId ? [`${SHARED_PATH}/tasks/${childId}`] : [])];
      applyCommittedResult({ snapshot, affectedPaths, mutationKind: kind });
      return { committed: true, snapshot, snapshotScope: 'root', affectedPaths, mutationKind: kind };
    }
    let conflict = false;
    const remote = await runTransaction(state.tasksRef, current => {
      try { return apply(current || {}); } catch (error) { conflict = error.message === 'conflict'; return; }
    }, TASK_WRITE);
    if (!remote.committed) throw new Error(conflict ? 'revision-or-relation-mismatch' : 'transaction-aborted-or-invariant-failure');
    const tasks = remote.snapshot?.val() || {};
    const snapshot = { tasks };
    const childId = tasks[original.id]?.nextRecurringTaskId;
    const affectedPaths = [`${SHARED_PATH}/tasks/${original.id}`, ...(childId ? [`${SHARED_PATH}/tasks/${childId}`] : [])];
    applyCommittedResult({ snapshot, affectedPaths, mutationKind: kind });
    return { committed: true, snapshot, snapshotScope: 'root', affectedPaths, mutationKind: kind };
  });
}

async function persistTask(task) {
  const expectedRevision = normalizeRevision(task.revision);
  return executeWrite('task', task.id, () => transactionRecord('tasks', task.id, expectedRevision, () => task));
}

async function persistTaskWithScheduleLink(task, schedule) {
  return executeWrite('task-schedule-link', task.id, () => transactionShared(root => {
    root.tasks ||= {};
    root.schedules ||= {};
    const currentTask = root.tasks[task.id];
    const currentSchedule = root.schedules[schedule.id];
    if (currentTask || !currentSchedule || normalizeRevision(currentSchedule.revision) !== normalizeRevision(schedule.revision)) throw new Error('conflict');
    if (currentSchedule.relatedTaskId) throw new Error('conflict');
    root.tasks[task.id] = { ...task, revision: 1 };
    root.schedules[schedule.id] = {
      ...currentSchedule, relatedTaskId: task.id, updatedAt: Date.now(), updatedBy: getCurrentUser(),
      revision: normalizeRevision(currentSchedule.revision) + 1
    };
    return root;
  }, [`${SHARED_PATH}/tasks/${task.id}`, `${SHARED_PATH}/schedules/${schedule.id}`]));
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
  state.detailDeleteBase = captureDeleteBaseFromRoot(id, root);
}

function applyAlreadyDeletedTask(id, root) {
  applyDeleteSyncAction({
    type: 'apply-already-deleted',
    roomId: ROOM_ID,
    snapshot: root,
    affectedPaths: [`${SHARED_PATH}/tasks/${id}`]
  }, { refreshDetail: true });
}

function presentDeleteConflict(id, result) {
  const dialog = elements.deleteConflictDialog;
  if (!dialog) return toast('他の更新と競合しました。最新内容を確認してください', true);
  const root = result.latestRoot || {};
  const latest = root?.tasks?.[id];
  elements.deleteConflictSummary.textContent = latest
    ? `「${latest.title || id}」は他の利用者により更新されています。最新内容を確認してから削除してください。`
    : 'このタスクはすでに削除されています。画面を更新してください。';
  elements.deleteConflictChanges.innerHTML = (result.changes || ['内容']).map(change => `<li>${escapeHtml(change)}</li>`).join('');
  elements.viewLatestDeleteConflict.disabled = false;
  elements.cancelDeleteConflict.disabled = false;
  elements.viewLatestDeleteConflict.onclick = () => {
    applyLatestDeleteRoot(id, root);
    if ($('taskId')?.value === id) elements.taskDialog.close();
    state.selectedId = id;
    state.detailDeleteBase = captureDeleteBase(id);
    renderDetail();
    dialog.close();
    toast('最新内容を詳細画面に表示しました。確認後、削除を改めて選択してください。', true);
  };
  elements.cancelDeleteConflict.onclick = () => {
    dialog.close();
    toast('削除を取り消しました。最新内容を確認してください。', true);
  };
  dialog.showModal();
  elements.viewLatestDeleteConflict.focus();
}

async function readCurrentDeleteTarget() {
  if (state.connectionMode !== 'remote-online' || !get || !state.sharedRef) throw new Error('network-or-read-failure');
  try { return (await get(state.sharedRef)).val() || {}; }
  catch (error) {
    const code = String(error?.code || '').toLowerCase();
    throw new Error(code.includes('permission') ? 'permission-denied' : 'network-or-read-failure');
  }
}

function finalizeDeletedTask(id) {
  if (state.selectedId === id) { state.selectedId = ''; closeDetail(); }
  if ($('taskId')?.value === id) elements.taskDialog.close();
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
  finalizeDeletedTask(id);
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
    presentDeleteConflict(id, result);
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

function captureDeleteBaseFromRoot(id, root) {
  return captureDeleteBaseFromProtocol(id, root);
}

async function changeStatus(id, status, memo = "") {
  const task = state.tasks.find(t => t.id === id);
  if (!task) return;
  return transitionTaskStatus(task, status, memo);
}

async function transitionTaskStatus(task, status, memo = "") {
  status = normalizeStatus(status);
  const draft = cloneTask(task);
  const beforeStatus = draft.status;
  draft.status = status;
  draft.updatedAt = Date.now();
  draft.updatedBy = getCurrentUser();
  if (isCompletedStatus(status)) {
    draft.completedAt = draft.completedAt || Date.now();
    if (memo) draft.completedMemo = memo;
  } else {
    draft.completedAt = 0;
    draft.completedMemo = "";
    draft.completedReason = "";
  }
  draft.lastChange = makeActivityChange("状態変更", [`状態: ${beforeStatus} → ${status}`, memo ? `完了メモ: ${shortText(memo, 40)}` : ""], {
    historyText: `状態を「${beforeStatus}」から「${status}」へ変更しました。${memo ? " 完了メモ：" + memo : ""}`
  });
  draft.history = appendHistory(draft.history, draft.lastChange.historyText);
  const result = await commitTaskDraft('task-status', task, draft);
  if (!result.ok) return showWriteFailure(result, '状態を変更できませんでした。');
  return result;
}

async function completeTaskWithMemo(id) {
  const task = state.tasks.find(t => t.id === id);
  if (!task) return { ok: false, error: 'not-found' };
  const memo = prompt("完了メモを残しますか？\n再発時の確認点や対応内容があれば入力してください。", task.completedMemo || "");
  if (memo === null) return { ok: false, error: 'cancelled' };
  // Keep the revision captured before the prompt. Another browser might
  // have edited the task while the operator was entering a completion memo.
  // commitTaskDraft performs the final remote CAS on this original revision.
  return transitionTaskStatus(task, COMPLETED_STATUS, memo.trim());
}

async function toggleChecklist(id, index, done) {
  const task = state.tasks.find(t => t.id === id);
  if (!task || !task.checklist[index]) return;
  const draft = cloneTask(task);
  draft.checklist[index].done = done;
  draft.lastChange = makeActivityChange("チェックリスト更新", [`${done ? "完了" : "未完了"}: ${shortText(draft.checklist[index].text, 42)}`]);
  draft.history = appendHistory(draft.history, `チェックリスト「${draft.checklist[index].text}」を${done ? "完了" : "未完了"}にしました。`);
  draft.updatedAt = Date.now(); draft.updatedBy = getCurrentUser();
  const result = await persistTask(draft);
  if (!result.ok) showWriteFailure(result, 'チェックリストを保存できませんでした。');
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
  if (isCompletedStatus(next.status)) draft.completedAt = draft.completedAt || Date.now();
  else Object.assign(draft, { completedAt: 0, completedMemo: '', completedReason: '' });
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

function assigneeOptionLabel(value) {
  return isGroupAssignee(value) ? `共有ルーム：${value}` : value;
}

function syncAssigneeOptions(select, includeAll = false) {
  if (!select) return;
  const currentValue = select.value;
  const options = getAssigneeOptions();
  select.innerHTML = `${includeAll ? '<option value="">すべて</option>' : ""}${options.map(value => `<option value="${escapeHtml(value)}">${escapeHtml(assigneeOptionLabel(value))}</option>`).join("")}`;
  if ([...select.options].some(opt => opt.value === currentValue)) {
    select.value = currentValue;
  }
}

function syncAssigneeUi() {
  syncAssigneeOptions($("taskAssignee"));
  syncAssigneeOptions($("scheduleAssignee"));
  syncAssigneeOptions(elements.assigneeFilter, true);
}

function syncUserUi() {
  const current = getCurrentUser();
  syncAssigneeUi();
  syncCategoryOptions($("taskCategory"));
  syncCategoryOptions($("scheduleCategory"));
  syncCategoryOptions(elements.categoryFilter, true);
  syncStatusOptions($("taskStatus"));
  syncStatusOptions(elements.statusFilter, true);
  elements.currentUserLabel.textContent = current;
  elements.currentUserDot.textContent = current.slice(0, 1);
  elements.currentUserDot.style.setProperty("--user-color", userColor(current));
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
function userColor(name) {
  const user = normalizeUser(name);
  if (isGroupAssignee(user)) return "#2e9ab7";
  return state.userColors[user] || DEFAULT_COLORS[user] || "#7c5cff";
}
function userBadge(name) {
  const user = normalizeUser(name);
  const group = isGroupAssignee(user);
  const initial = group ? "共" : user.slice(0,1);
  return `<span class="user-badge ${group ? "group-badge" : ""}" title="${group ? "共有ルーム担当" : "担当者"}" style="--user-color:${escapeHtml(userColor(user))}"><span class="tiny-avatar">${escapeHtml(initial)}</span>${escapeHtml(user)}</span>`;
}


function bindReorder(container, { kind, handleSelector, dropSelector, onReorder }) {
  if (!container) return;

  container.querySelectorAll(handleSelector).forEach(handle => {
    handle.addEventListener("dragstart", event => {
      const value = handle.dataset.dragValue;
      if (!value || !event.dataTransfer) return;

      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", JSON.stringify({ kind, value }));
      handle.closest(dropSelector)?.classList.add("is-dragging");
    });

    handle.addEventListener("dragend", () => {
      container.querySelectorAll(".is-dragging, .is-drag-over").forEach(el => {
        el.classList.remove("is-dragging", "is-drag-over");
      });
    });
  });

  container.querySelectorAll(dropSelector).forEach(dropTarget => {
    dropTarget.addEventListener("dragover", event => {
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
      dropTarget.classList.add("is-drag-over");
    });

    dropTarget.addEventListener("dragleave", () => {
      dropTarget.classList.remove("is-drag-over");
    });

    dropTarget.addEventListener("drop", async event => {
      event.preventDefault();
      dropTarget.classList.remove("is-drag-over");

      const payload = getReorderPayload(event);
      if (!payload || payload.kind !== kind) return;

      const target = dropTarget.dataset.dropValue;
      if (!target || payload.value === target) return;

      await onReorder(payload.value, target);
    });
  });
}

function getReorderPayload(event) {
  if (!event.dataTransfer) return null;
  const raw = event.dataTransfer.getData("text/plain");
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw);
    return parsed && parsed.kind && parsed.value ? parsed : null;
  } catch {
    return null;
  }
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
  if (!result?.ok) { state.users = previous; localStorage.setItem(usersKey(), JSON.stringify(previous)); return showWriteFailure(result, 'ユーザーの順番を保存できませんでした。'); }
  syncUserUi();
  renderUserManager();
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
  if (!result?.ok) { state.statuses = previous; localStorage.setItem(statusesKey(), JSON.stringify(previous)); return showWriteFailure(result, '状態の順番を保存できませんでした。'); }
  syncStatusOptions($("taskStatus"));
  syncStatusOptions(elements.statusFilter, true);
  renderStatusManager();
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
  if (!result?.ok) { state.categories = previous; localStorage.setItem(categoriesKey(), JSON.stringify(previous)); return showWriteFailure(result, '分類の順番を保存できませんでした。'); }
  syncCategoryOptions($("taskCategory"));
  syncCategoryOptions($("scheduleCategory"));
  syncCategoryOptions(elements.categoryFilter, true);
  renderCategoryManager();
  render();
  toast("分類の順番を変更しました");
  return result;
}


function renderUserManager() {
  elements.userList.innerHTML = state.users.map(user => `<div class="user-list-item" data-drop-kind="user" data-drop-value="${escapeHtml(user)}">
    <span class="drag-handle" draggable="true" data-drag-kind="user" data-drag-value="${escapeHtml(user)}" title="ドラッグしてユーザーの順番を変更">☰</span>
    ${userBadge(user)}
    <div class="user-list-actions">
      <input class="user-color-input" type="color" value="${escapeHtml(userColor(user))}" data-user-color="${escapeHtml(user)}" />
      <button class="mini-button danger" type="button" data-delete-user="${escapeHtml(user)}" ${state.users.length <= 1 ? "disabled" : ""}>削除</button>
    </div>
  </div>`).join("");

  elements.userList.querySelectorAll("[data-delete-user]").forEach(button => button.addEventListener("click", () => deleteUser(button.dataset.deleteUser)));
  elements.userList.querySelectorAll("[data-user-color]").forEach(input => {
    input.addEventListener("change", async () => {
      const previous = { ...state.userColors };
      state.userColors = { ...state.userColors, [input.dataset.userColor]: input.value };
      const result = await saveUserSettings(true);
      if (!result?.ok) {
        state.userColors = previous;
        input.value = userColor(input.dataset.userColor);
        localStorage.setItem(colorsKey(), JSON.stringify(previous));
        return showWriteFailure(result, '色設定を保存できませんでした。');
      }
      syncUserUi();
      render();
    });
  });

  bindReorder(elements.userList, {
    kind: "user",
    handleSelector: "[data-drag-kind='user']",
    dropSelector: "[data-drop-kind='user']",
    onReorder: reorderUsers
  });
}


async function addUserFromForm(rawName = elements.newUserName.value, color = elements.newUserColor.value) {
  const name = sanitizeUser(rawName);
  if (!name) return toast("ユーザー名を入力してください", true);
  if (state.users.some(u => normalizeText(u) === normalizeText(name))) return toast("同じユーザーが既にあります", true);
  const previousUsers = [...state.users]; const previousColors = { ...state.userColors };
  state.users = [...state.users, name];
  state.userColors = { ...state.userColors, [name]: color || "#7c5cff" };
  elements.newUserName.value = "";
  setUsers(state.users,{persist:false});
  const result = await saveUserSettings(true);
  if (!result?.ok) { state.users = previousUsers; state.userColors = previousColors; localStorage.setItem(usersKey(), JSON.stringify(previousUsers)); localStorage.setItem(colorsKey(), JSON.stringify(previousColors)); return showWriteFailure(result, 'ユーザーを追加できませんでした。'); }
  renderUserManager();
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
  if (!result?.ok) { state.users = previousUsers; state.userColors = previousColors; localStorage.setItem(usersKey(), JSON.stringify(previousUsers)); localStorage.setItem(colorsKey(), JSON.stringify(previousColors)); return showWriteFailure(result, 'ユーザーを削除できませんでした。'); }
  syncUserUi();
  renderUserManager();
  render();
  return result;
}

function setUsers(users, options = {}) {
  state.users = uniqueUsers(users);
  localStorage.setItem(usersKey(), JSON.stringify(state.users));
  syncUserUi();
  if (options.persist !== false) saveUserSettings(true);
  if (!options.silent) render();
}

function setUserColors(colors, options = {}) {
  const safeColors = Object.fromEntries(Object.entries(colors || {}).filter(([name, color]) => sanitizeUser(name) && isSafeColor(color)));
  state.userColors = { ...state.userColors, ...safeColors };
  localStorage.setItem(colorsKey(), JSON.stringify(state.userColors));
  syncUserUi();
  if (options.persist !== false) saveUserSettings(true);
  if (!options.silent) render();
}

function isSafeColor(value) {
  const color = String(value || '').trim();
  return /^#[0-9a-fA-F]{3,8}$/.test(color) || /^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\)$/.test(color);
}

async function saveUserSettings(remote = true) {
  localStorage.setItem(usersKey(), JSON.stringify(state.users));
  localStorage.setItem(colorsKey(), JSON.stringify(state.userColors));
  if (remote) return persistMetaFields({ users: state.users, userColors: state.userColors, usersUpdatedAt: Date.now() });
}

function statusesKey(user = null) {
  const safeUser = sanitizeStatusOwner(user || localStorage.getItem("systemTaskUser") || state?.currentUser || "");
  return `system-task-statuses:${ROOM_ID}:${safeUser || "default"}`;
}
function timelineStartKey() {
  return `system-task-timeline-start:${ROOM_ID}`;
}
function timelineRangeKey() {
  return `system-task-timeline-range:${ROOM_ID}`;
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
  localStorage.setItem(statusesKey(), JSON.stringify(state.statuses));
  syncStatusOptions($("taskStatus"));
  syncStatusOptions(elements.statusFilter, true);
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
  const exact = getStatusList().find(status => normalizeText(status) === normalizeText(raw));
  return exact || raw;
}
function syncStatusOptions(select, includeAll = false) {
  if (!select) return;
  const currentValue = select.value;
  const statuses = getStatusList();
  select.innerHTML = `${includeAll ? '<option value="">すべて</option>' : ""}${statuses.map(status => `<option value="${escapeHtml(status)}">${escapeHtml(status)}</option>`).join("")}`;
  if ([...select.options].some(opt => opt.value === currentValue)) select.value = currentValue;
}
function renderStatusManager() {
  const statuses = getStatusList({ includeTaskOnly: false });
  elements.statusList.innerHTML = statuses.map(status => {
    const nameLocked = isCompletedStatus(status);
    const deleteProtected = isProtectedDeleteStatus(status);
    const deleteAttributes = deleteProtected
      ? `disabled aria-disabled="true" title="${escapeHtml(status)}は基本状態のため削除できません"`
      : (statuses.length <= 1 ? "disabled" : "");
    return `<div class="status-list-item ${nameLocked ? "is-protected" : ""}" data-drop-kind="status" data-drop-value="${escapeHtml(status)}">
      <span class="drag-handle" draggable="true" data-drag-kind="status" data-drag-value="${escapeHtml(status)}" title="ドラッグして状態の順番を変更">☰</span>
      <input class="status-name-input" value="${escapeHtml(status)}" maxlength="20" data-status-old="${escapeHtml(status)}" ${nameLocked ? "readonly" : ""} />
      <div class="status-list-actions">
        ${nameLocked ? `<span class="protected-chip">固定</span>` : `<button class="mini-button" type="button" data-save-status="${escapeHtml(status)}">保存</button>`}
        <button class="mini-button danger" type="button" data-delete-status="${escapeHtml(status)}" ${deleteAttributes}>削除</button>
      </div>
    </div>`;
  }).join("");

  elements.statusList.querySelectorAll("[data-save-status]").forEach(button => {
    button.addEventListener("click", async () => {
      const oldName = button.dataset.saveStatus;
      const input = elements.statusList.querySelector(`[data-status-old="${cssEscape(oldName)}"]`);
      await renameStatus(oldName, input?.value || "");
    });
  });
  elements.statusList.querySelectorAll("[data-delete-status]").forEach(button => {
    button.addEventListener("click", async () => deleteStatus(button.dataset.deleteStatus));
  });

  bindReorder(elements.statusList, {
    kind: "status",
    handleSelector: "[data-drag-kind='status']",
    dropSelector: "[data-drop-kind='status']",
    onReorder: reorderStatuses
  });
}
async function addStatusFromForm(rawName = elements.newStatusName.value) {
  const name = sanitizeStatus(rawName);
  if (!name) return toast("状態名を入力してください", true);
  if (getStatusList({ includeTaskOnly: false }).some(status => normalizeText(status) === normalizeText(name))) return toast("同じ状態が既にあります", true);
  const previous = [...state.statuses];
  const completeIndex = state.statuses.findIndex(isCompletedStatus);
  if (completeIndex >= 0) state.statuses.splice(completeIndex, 0, name);
  else state.statuses.push(name);
  elements.newStatusName.value = "";
  const result = await saveStatusSettings();
  if (!result?.ok) { state.statuses = previous; localStorage.setItem(statusesKey(), JSON.stringify(previous)); return showWriteFailure(result, '状態を追加できませんでした。'); }
  syncStatusOptions($("taskStatus"));
  syncStatusOptions(elements.statusFilter, true);
  renderStatusManager();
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
  localStorage.setItem(statusesKey(), JSON.stringify(state.statuses));
  renderStatusManager();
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
  localStorage.setItem(statusesKey(), JSON.stringify(state.statuses));
  renderStatusManager();
  render();
  toast("状態を削除しました");
  return result;
}
async function saveStatusSettings() {
  state.statuses = uniqueStatuses(state.statuses);
  localStorage.setItem(statusesKey(), JSON.stringify(state.statuses));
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
  localStorage.setItem(categoryStylesKey(), JSON.stringify(state.categoryStyles));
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
  localStorage.setItem(weekHoursKey(), JSON.stringify(state.weekHours));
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
  localStorage.setItem(peopleGroupsKey(), JSON.stringify(state.peopleGroups));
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
function syncCategoryOptions(select, includeAll = false) {
  if (!select) return;
  const currentValue = select.value;
  select.innerHTML = `${includeAll ? '<option value="">すべて</option>' : ""}${state.categories.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("")}`;
  if ([...select.options].some(opt => opt.value === currentValue)) select.value = currentValue;
}
function renderCategoryManager() {
  elements.categoryList.innerHTML = state.categories.map(category => `<div class="category-list-item" data-drop-kind="category" data-drop-value="${escapeHtml(category)}">
    <span class="drag-handle" draggable="true" data-drag-kind="category" data-drag-value="${escapeHtml(category)}" title="ドラッグして分類の順番を変更">☰</span>
    <input class="category-name-input" value="${escapeHtml(category)}" maxlength="20" data-category-old="${escapeHtml(category)}" />
    <div class="category-list-actions">
      <button class="mini-button" type="button" data-save-category="${escapeHtml(category)}">保存</button>
      <button class="mini-button danger" type="button" data-delete-category="${escapeHtml(category)}" ${state.categories.length <= 1 ? "disabled" : ""}>削除</button>
    </div>
  </div>`).join("");

  elements.categoryList.querySelectorAll("[data-save-category]").forEach(button => {
    button.addEventListener("click", async () => {
      const oldName = button.dataset.saveCategory;
      const input = elements.categoryList.querySelector(`[data-category-old="${cssEscape(oldName)}"]`);
      await renameCategory(oldName, input?.value || "");
    });
  });
  elements.categoryList.querySelectorAll("[data-delete-category]").forEach(button => {
    button.addEventListener("click", async () => deleteCategory(button.dataset.deleteCategory));
  });

  bindReorder(elements.categoryList, {
    kind: "category",
    handleSelector: "[data-drag-kind='category']",
    dropSelector: "[data-drop-kind='category']",
    onReorder: reorderCategories
  });
}


async function addCategoryFromForm(rawName = elements.newCategoryName.value) {
  const name = sanitizeCategory(rawName);
  if (!name) return toast("分類名を入力してください", true);
  if (state.categories.some(c => normalizeText(c) === normalizeText(name))) return toast("同じ分類が既にあります", true);
  const previous = [...state.categories];
  state.categories = [...state.categories, name];
  elements.newCategoryName.value = "";
  const result = await saveCategorySettings(true);
  if (!result?.ok) { state.categories = previous; localStorage.setItem(categoriesKey(), JSON.stringify(previous)); return showWriteFailure(result, '分類を追加できませんでした。'); }
  syncCategoryOptions($("taskCategory"));
  syncCategoryOptions($("scheduleCategory"));
  syncCategoryOptions(elements.categoryFilter, true);
  syncStatusOptions($("taskStatus"));
  syncStatusOptions(elements.statusFilter, true);
  renderCategoryManager();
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
  state.categories = nextCategories; localStorage.setItem(categoriesKey(), JSON.stringify(state.categories));
  renderCategoryManager();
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
  state.categories = nextCategories; localStorage.setItem(categoriesKey(), JSON.stringify(state.categories));
  renderCategoryManager();
  render();
  toast("分類を削除しました");
  return result;
}
function setCategories(categories, options = {}) {
  state.categories = uniqueCategories(categories);
  localStorage.setItem(categoriesKey(), JSON.stringify(state.categories));
  syncCategoryOptions($("taskCategory"));
  syncCategoryOptions($("scheduleCategory"));
  syncCategoryOptions(elements.categoryFilter, true);
  syncStatusOptions($("taskStatus"));
  syncStatusOptions(elements.statusFilter, true);
  renderCategoryManager();
  if (options.persist !== false) saveCategorySettings(true);
  if (!options.silent) render();
}
async function saveCategorySettings(remote = true) {
  localStorage.setItem(categoriesKey(), JSON.stringify(state.categories));
  if (remote) return persistMetaFields({ categories: state.categories, categoriesUpdatedAt: Date.now() });
}
function cssEscape(value) {
  if (window.CSS?.escape) return CSS.escape(value);
  return String(value).replace(/["\\]/g, "\\$&");
}


function syncRoomUi(updateInput = true) {
  if (updateInput && document.activeElement !== elements.roomNameInput) elements.roomNameInput.value = state.roomName;
  elements.roomNameBadge.hidden = !state.roomName;
  elements.roomNameBadge.textContent = state.roomName ? `共有ルーム：${state.roomName}` : "";
  syncAssigneeUi();
}
async function saveRoomName() {
  localStorage.setItem(roomNameKey(), state.roomName);
  syncRoomUi(false);
  return persistMetaFields({ roomName: state.roomName, roomNameUpdatedAt: Date.now() });
}

function selectTask(id) {
  state.selectedId = id;
  state.detailDeleteBase = captureDeleteBase(id);
  renderDetail();
}

function closeDetail() {
  state.selectedId = "";
  state.detailDeleteBase = null;
  elements.appShell.classList.remove("detail-open");
  elements.detailPanel.classList.remove("open");
  elements.detailBody.className = "detail-body empty";
  elements.detailBody.innerHTML = "";
}

function openTaskEditorById(id) {
  const task = state.tasks.find(item => item.id === id);
  if (!task) return;
  state.selectedId = id;
  renderDetail();
  openTaskDialog(task);
}

function setConnection(text, type) {
  elements.connectionPill.textContent = text;
  elements.connectionPill.className = `connection-pill ${type || ""}`;
}

function emptyColumn(status) {
  return `<div class="empty-state column-empty">
    <p>${escapeHtml(status)}のタスクはありません。</p>
    <button type="button" class="ghost-button" data-empty-status="${escapeHtml(status)}">この状態で追加</button>
  </div>`;
}

function priorityBadge(priority) {
  return `<span class="badge priority-${escapeHtml(priority)}">${escapeHtml(priority)}</span>`;
}
function statusBadge(status) {
  return `<span class="badge status-${escapeHtml(status)}">${escapeHtml(status)}</span>`;
}
function categoryBadge(category) {
  return `<span class="badge status-未着手 category-badge">${escapeHtml(category)}</span>`;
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
  localStorage.setItem(taskTemplatesKey(), JSON.stringify(state.taskTemplates));
  syncTemplateOptions();
  if (options.persist !== false) saveTemplateSettings(true);
  if (!options.silent) render();
}

async function saveTemplateSettings(remote = true) {
  localStorage.setItem(taskTemplatesKey(), JSON.stringify(state.taskTemplates));
  if (remote) return persistMetaFields({ taskTemplates: state.taskTemplates, taskTemplatesUpdatedAt: Date.now() });
}

function generateTemplateId() {
  return `template-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function syncTemplateOptions() {
  if (!elements.taskTemplate) return;
  const current = elements.taskTemplate.value;
  elements.taskTemplate.innerHTML = `<option value="">テンプレートなし</option>${state.taskTemplates.map(t => `<option value="${escapeHtml(t.id)}">${escapeHtml(t.name)}</option>`).join("")}`;
  if ([...elements.taskTemplate.options].some(opt => opt.value === current)) elements.taskTemplate.value = current;
}

function applyTemplate(templateId) {
  const template = state.taskTemplates.find(t => t.id === templateId);
  if (!template) return;
  const hasInput = $("taskTitle").value.trim() || $("taskDescription").value.trim() || $("taskChecklist").value.trim();
  if (hasInput && !confirm("現在の入力内容にテンプレートを反映しますか？")) {
    elements.taskTemplate.value = "";
    return;
  }

  // 担当者はテンプレートでは変更しない。現在のユーザーを優先。
  $("taskAssignee").value = getCurrentUser();
  $("taskTitle").value = template.title;
  $("taskPriority").value = template.priority;
  if ([...$("taskCategory").options].some(opt => opt.value === template.category)) $("taskCategory").value = template.category;
  $("taskTags").value = template.tags;
  $("taskDescription").value = template.description;
  $("taskChecklist").value = template.checklist;
}

function renderTemplateManager(selectedId = null) {
  syncTemplateOptions();
  const selected = selectedId === null ? (elements.templateIdField.value || state.taskTemplates[0]?.id || "") : selectedId;
  elements.templateList.innerHTML = state.taskTemplates.map(template => `<button type="button" class="template-list-item ${template.id === selected ? "active" : ""}" data-template-id="${escapeHtml(template.id)}">
    <strong>${escapeHtml(template.name)}</strong>
    <span>${escapeHtml(template.category)} / ${escapeHtml(template.priority)}</span>
  </button>`).join("");

  elements.templateList.querySelectorAll("[data-template-id]").forEach(button => {
    button.addEventListener("click", () => selectTemplateForEdit(button.dataset.templateId));
  });

  if (selected) selectTemplateForEdit(selected, false);
  else clearTemplateEditor(false);
}

function selectTemplateForEdit(id, rerenderList = true) {
  const template = state.taskTemplates.find(t => t.id === id);
  if (!template) return clearTemplateEditor(rerenderList);
  elements.templateEditTitle.textContent = "テンプレートを編集";
  elements.templateIdField.value = template.id;
  elements.templateName.value = template.name;
  elements.templateTitle.value = template.title;
  elements.templatePriority.value = template.priority;
  elements.templateCategory.value = template.category;
  elements.templateTags.value = template.tags;
  elements.templateDescription.value = template.description;
  elements.templateChecklist.value = template.checklist;
  elements.deleteTemplateButton.hidden = false;
  if (rerenderList) renderTemplateManager(id);
}

function clearTemplateEditor(rerenderList = true) {
  elements.templateEditTitle.textContent = "新しいテンプレート";
  elements.templateIdField.value = "";
  elements.templateName.value = "";
  elements.templateTitle.value = "";
  elements.templatePriority.value = "中";
  elements.templateCategory.value = "";
  elements.templateTags.value = "";
  elements.templateDescription.value = "";
  elements.templateChecklist.value = "";
  elements.deleteTemplateButton.hidden = true;
  if (rerenderList) renderTemplateManager("");
}

async function saveTemplateFromForm() {
  const name = sanitizeTemplate(elements.templateName.value).slice(0, 30);
  const title = sanitizeTemplate(elements.templateTitle.value).slice(0, 80);
  if (!name) return toast("テンプレート名を入力してください", true);
  if (!title) return toast("件名を入力してください", true);

  const id = elements.templateIdField.value || generateTemplateId();
  const template = normalizeTemplate({
    id,
    name,
    title,
    priority: elements.templatePriority.value,
    category: elements.templateCategory.value,
    tags: elements.templateTags.value,
    description: elements.templateDescription.value,
    checklist: elements.templateChecklist.value
  });

  const previous = [...state.taskTemplates];
  const index = state.taskTemplates.findIndex(t => t.id === id);
  state.taskTemplates = index >= 0 ? state.taskTemplates.map(item => item.id === id ? template : item) : [...state.taskTemplates, template];
  const result = await saveTemplateSettings(true);
  if (!result?.ok) { state.taskTemplates = previous; localStorage.setItem(taskTemplatesKey(), JSON.stringify(previous)); return showWriteFailure(result, 'テンプレートを保存できませんでした。'); }
  syncTemplateOptions();
  renderTemplateManager(id);
  toast("テンプレートを保存しました");
}

async function deleteSelectedTemplate() {
  const id = elements.templateIdField.value;
  const template = state.taskTemplates.find(t => t.id === id);
  if (!template) return;
  if (!confirm(`${template.name}を削除しますか？`)) return;
  const previous = [...state.taskTemplates];
  state.taskTemplates = state.taskTemplates.filter(t => t.id !== id);
  if (!state.taskTemplates.length) state.taskTemplates = DEFAULT_TASK_TEMPLATES.map(normalizeTemplate);
  const result = await saveTemplateSettings(true);
  if (!result?.ok) { state.taskTemplates = previous; localStorage.setItem(taskTemplatesKey(), JSON.stringify(previous)); return showWriteFailure(result, 'テンプレートを削除できませんでした。'); }
  syncTemplateOptions();
  renderTemplateManager(state.taskTemplates[0]?.id || "");
  toast("テンプレートを削除しました");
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

function renderHistory(task) {
  const history = Array.isArray(task.history) ? [...task.history].reverse() : [];
  if (!history.length) return `<p class="description">履歴はまだありません。</p>`;
  return history.map(item => `<div class="history-item">
    <div class="comment-head"><span>${userBadge(item.author)}</span><span>${formatDateTime(item.createdAt)}</span></div>
    <div>${escapeHtml(item.text)}</div>
  </div>`).join("");
}

function detailAlerts(task) {
  const alerts = [];
  if (isOverdue(task)) alerts.push(`<div class="detail-alert danger">期限を過ぎています。対応状況を確認してください。</div>`);
  else if (isDueToday(task)) alerts.push(`<div class="detail-alert warning">今日が期限です。</div>`);
  if (isStale(task)) alerts.push(`<div class="detail-alert muted">${STALE_DAYS}日以上更新されていません。放置タスクの可能性があります。</div>`);
  return alerts.join("");
}


// Explicit dates share the schedule-copy concept but retain task's
// completion-triggered, one-at-a-time creation semantics.
function taskRecurrenceDates() {
  return [...document.querySelectorAll("#taskRecurrenceDateList [data-task-recurrence-date]")]
    .map(button => button.dataset.taskRecurrenceDate)
    .filter(validRecurrenceDate).sort();
}

function renderTaskRecurrenceDates(dates = []) {
  const host = $("taskRecurrenceDateList");
  if (!host) return;
  host.replaceChildren();
  const ordered = [...new Set(dates.filter(validRecurrenceDate))].sort().slice(0, SCHEDULE_COPY_MAX);
  if (!ordered.length) {
    const empty = document.createElement("small");
    empty.className = "recurrence-date-empty";
    empty.textContent = "追加した日付はありません。";
    host.appendChild(empty);
    return;
  }
  ordered.forEach(date => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "recurrence-date-chip";
    button.dataset.taskRecurrenceDate = date;
    button.title = "この日付を外す";
    button.setAttribute("aria-label", formatScheduleCopyDate(date) + "を削除");
    const label = document.createElement("span");
    label.textContent = formatScheduleCopyDate(date);
    const remove = document.createElement("span");
    remove.textContent = "×";
    remove.setAttribute("aria-hidden", "true");
    button.append(label, remove);
    host.appendChild(button);
  });
}

function addTaskRecurrenceDate() {
  const input = $("taskRecurrenceDateInput");
  const value = input?.value || "";
  if (!validRecurrenceDate(value)) return toast("追加する日付を選択してください。", true);
  if (value <= todayISO()) return toast("今後のタスクには明日以降の日付を指定してください。", true);
  const dates = taskRecurrenceDates();
  if (dates.includes(value)) return toast("この日付は既に追加されています。", true);
  if (dates.length >= SCHEDULE_COPY_MAX) return toast("指定できる日付は200件までです。", true);
  renderTaskRecurrenceDates([...dates, value]);
  input.value = "";
  syncRecurrenceUi();
}

function taskRecurrenceValidationMessage(recurrence, rule) {
  return validateTaskRecurrenceValues(recurrence, {
    ...rule, count: $("taskRecurrenceCount")?.value,
    endDate: $("taskRecurrenceEndDate")?.value || rule.endDate
  }, !$("taskId")?.value);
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

function setRecurrenceFields(task = null) {
  const recurrence = normalizeRecurrence(task?.recurrence || "none");
  const rule = normalizeRecurrenceRule(recurrence, task?.recurrenceRule || {},
    task?.recurrenceRule?.anchorDate || todayISO());
  $("taskRecurrenceAnchorDate").value = rule.anchorDate || todayISO();
  $("taskRecurrenceInterval").value = String(rule.interval || 1);
  const monthDay = $("taskRecurrenceMonthDay");
  monthDay.value = String(rule.monthDay);
  monthDay.dataset.manual = task?.recurrenceRule?.monthDay != null ? "true" : "false";
  document.querySelectorAll("[data-repeat-weekday]").forEach(input => {
    input.checked = (rule.weekdays || []).map(Number).includes(Number(input.value));
  });
  const nth = $("taskRecurrenceNth");
  const weekday = $("taskRecurrenceWeekday");
  nth.value = rule.nth || "1";
  weekday.value = String(rule.weekday ?? 1);
  nth.dataset.manual = task?.recurrenceRule?.nth != null ? "true" : "false";
  weekday.dataset.manual = task?.recurrenceRule?.weekday != null ? "true" : "false";
  // Old tasks without an end mode intentionally show "unlimited"; new tasks
  // default to four future children rather than an accidental endless chain.
  $("taskRecurrenceEndMode").value = task ? (rule.endMode === "dates" ? "count" : rule.endMode) : "count";
  $("taskRecurrenceCount").value = String(task ? rule.count : 4);
  $("taskRecurrenceEndDate").value = task ? rule.endDate : "";
  $("taskRecurrenceDateInput").value = "";
  renderTaskRecurrenceDates(task ? rule.selectedDates : []);
}

function applyRecurrenceDefaultsFromAnchorDate() {
  const anchor = parseISODate($("taskRecurrenceAnchorDate")?.value);
  if (!anchor) return;
  const recurrence = normalizeRecurrence($("taskRecurrence")?.value);
  if (recurrence === "weekly") {
    const selected = [...document.querySelectorAll("[data-repeat-weekday]:checked")];
    if (!selected.length) {
      const input = document.querySelector('[data-repeat-weekday][value="' + anchor.getDay() + '"]');
      if (input) input.checked = true;
    }
  }
  if (recurrence === "monthlyDay" && $("taskRecurrenceMonthDay").dataset.manual !== "true") {
    $("taskRecurrenceMonthDay").value = String(anchor.getDate());
  }
  if (recurrence === "monthlyNth") {
    const nth = $("taskRecurrenceNth"), weekday = $("taskRecurrenceWeekday");
    if (nth.dataset.manual !== "true") nth.value = String(getNthWeekInMonth(anchor));
    if (weekday.dataset.manual !== "true") weekday.value = String(anchor.getDay());
  }
}

function syncRecurrenceUi() {
  const recurrence = normalizeRecurrence($("taskRecurrence")?.value || "none");
  const options = $("recurrenceOptions"), weekly = $("weeklyOptions"),
    monthDay = $("monthlyDayOptions"), nth = $("monthlyNthOptions"),
    datesOptions = $("taskRecurrenceDatesOptions"), endOptions = $("taskRecurrenceEndOptions"),
    preview = $("recurrencePreview");
  const explicitDates = recurrence === "dates";
  options.hidden = recurrence === "none";
  weekly.hidden = recurrence !== "weekly";
  monthDay.hidden = recurrence !== "monthlyDay";
  nth.hidden = recurrence !== "monthlyNth";
  datesOptions.hidden = !explicitDates;
  endOptions.hidden = explicitDates;
  $("taskRecurrenceAnchorDate").closest(".recurrence-anchor-field").hidden = explicitDates;
  $("taskRecurrenceInterval").closest(".recurrence-interval-field").hidden =
    explicitDates || recurrence === "weekdays";
  const intervalUnit = { daily: "日", weekly: "週", monthlyDay: "か月",
    monthlyNth: "か月", monthEnd: "か月", lastWeekday: "か月", yearly: "年" };
  $("taskRecurrenceIntervalLabel").textContent =
    "間隔（" + (intervalUnit[recurrence] || "日") + "）";
  const endMode = $("taskRecurrenceEndMode").value;
  $("taskRecurrenceCountRow").hidden = endMode !== "count";
  $("taskRecurrenceEndDateRow").hidden = endMode !== "date";
  if (recurrence === "none") {
    preview.textContent = "繰り返しなし";
    return;
  }

  const rule = getRecurrenceRuleFromForm();
  const note = $("taskRecurrenceEndNote");
  if (explicitDates) {
    note.textContent = "";
  } else if (endMode === "count") {
    note.textContent = "元のタスクを除き、今後の自動作成を最大" + rule.count +
      "件までに制限します。";
  } else if (endMode === "date") {
    note.textContent = "終了日を超える日付のタスクは作成しません。";
  } else {
    note.textContent = "無期限です。完了のたびに次の1件が作成されるため、必要に応じて件数または終了日を設定してください。";
  }

  const error = taskRecurrenceValidationMessage(recurrence, rule);
  if (error) {
    preview.textContent = error;
    return;
  }
  const afterDate = rule.occurrenceDate && rule.occurrenceDate > todayISO()
    ? rule.occurrenceDate : todayISO();
  // Preview uses the SAME termination logic as task creation. Infinite series
  // are always bounded to the next 12 dates on this screen.
  const previewCount = 12;
  const dates = getRecurringDates(recurrence, rule, afterDate, previewCount);
  const wasExpanded = Boolean(preview.querySelector(".recurrence-preview-more[open]"));
  const summary = document.createElement("strong");
  summary.className = "recurrence-preview-kind";
  summary.textContent = describeRecurrence({ recurrence, recurrenceRule: rule });
  const scope = document.createElement("small");
  scope.className = "recurrence-preview-scope";
  if (explicitDates) {
    scope.textContent = "指定日" + rule.selectedDates.length + "件のうち、今後" + dates.length + "件を表示";
  } else if (rule.endMode === "count") {
    const remaining = Math.max(0, rule.count - rule.generatedCount);
    scope.textContent = "自動作成上限" + rule.count + "件（作成済み" + rule.generatedCount +
      "件・残り" + remaining + "件、表示は最大12件）";
  } else if (rule.endMode === "date") {
    scope.textContent = "終了日 " + rule.endDate + " まで（表示は最大12件）";
  } else {
    scope.textContent = "無期限（次の12回分だけを表示）";
  }
  const next = document.createElement("span");
  next.className = "recurrence-preview-first";
  next.textContent = dates.length
    ? "次の繰り返し日：" + formatScheduleCopyDate(dates[0])
    : "終了条件に達したか、今後の予定日がないため、次回の自動作成はありません";
  const nodes = [summary, scope, next];
  if (dates.length > 1) {
    const more = document.createElement("details");
    more.className = "recurrence-preview-more";
    more.open = wasExpanded;
    const toggle = document.createElement("summary");
    const showLabel = document.createElement("span");
    showLabel.className = "recurrence-preview-show-label";
    showLabel.textContent = "残り" + (dates.length - 1) + "件を見る";
    const hideLabel = document.createElement("span");
    hideLabel.className = "recurrence-preview-hide-label";
    hideLabel.textContent = "一覧を閉じる";
    toggle.append(showLabel, hideLabel);
    const list = document.createElement("ol");
    list.className = "recurrence-preview-more-dates";
    list.start = 2;
    list.setAttribute("aria-label", "繰り返し予定日：2回目から" + dates.length + "回目");
    dates.slice(1).forEach((date, index) => {
      const item = document.createElement("li");
      const number = document.createElement("span");
      number.className = "recurrence-preview-date-number";
      number.textContent = String(index + 2);
      number.setAttribute("aria-hidden", "true");
      item.append(number, document.createTextNode(" " + formatScheduleCopyDate(date)));
      list.appendChild(item);
    });
    more.append(toggle, list);
    nodes.push(more);
  }
  preview.replaceChildren(...nodes);
}

function getRecurrenceRuleFromForm() {
  const recurrence = normalizeRecurrence($("taskRecurrence")?.value || "none");
  const anchorDate = $("taskRecurrenceAnchorDate")?.value || todayISO();
  const base = parseISODate(anchorDate) || startOfToday();
  const selectedDates = recurrence === "dates" ? taskRecurrenceDates() : [];
  const rule = {
    interval: clampNumber($("taskRecurrenceInterval")?.value, 1, 36, 1),
    weekdays: [...document.querySelectorAll("[data-repeat-weekday]:checked")].map(input => Number(input.value)),
    nth: $("taskRecurrenceNth")?.value || String(getNthWeekInMonth(base)),
    weekday: clampWeekday($("taskRecurrenceWeekday")?.value ?? base.getDay()),
    monthDay: clampNumber($("taskRecurrenceMonthDay")?.value, 1, 31, base.getDate()),
    anchorDate,
    endMode: recurrence === "dates" ? "dates" : $("taskRecurrenceEndMode").value,
    count: clampNumber($("taskRecurrenceCount").value, 1, SCHEDULE_COPY_MAX, 4),
    endDate: $("taskRecurrenceEndDate").value,
    selectedDates
  };
  if (recurrence === "weekly" && !rule.weekdays.length) rule.weekdays = [base.getDay()];
  const existingId = $("taskId")?.value || "";
  const existing = readTaskDialogBase(existingId)?.task;
  return taskRecurrenceRuleFromValues(recurrence, rule, existing, existingId);
}

// Shared calendar-edit semantics for Classic and Origin. Display code never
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

function isStale(task) {
  if (isCompletedStatus(task.status)) return false;
  const updated = Number(task.updatedAt || task.createdAt || 0);
  if (!updated) return false;
  return Date.now() - updated >= STALE_DAYS * 24 * 60 * 60 * 1000;
}

function isCompletedThisMonth(task) {
  if (!task.completedAt) return false;
  const d = new Date(task.completedAt);
  const now = new Date();
  return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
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
function checklistProgress(task) {
  const total = task.checklist.length;
  const done = task.checklist.filter(i => i.done).length;
  return { total, done, percent: total ? Math.round(done / total * 100) : 0 };
}

function formatWeekdaySuffix(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return "";
  return `（${["日","月","火","水","木","金","土"][date.getDay()]}）`;
}

function dayKindClass(date) {
  const holiday = getJapaneseHolidayName(date);
  if (holiday || date.getDay() === 0) return "holiday";
  if (date.getDay() === 6) return "saturday";
  return "";
}

function dueLabel(task) {
  if (!task.dueDate) return "期限なし";
  const date = new Date(`${task.dueDate}T${task.dueTime || "23:59"}`);
  const text = `${task.dueDate}${formatWeekdaySuffix(date)}${task.dueTime ? " " + task.dueTime : ""}`;
  if (!isCompletedStatus(task.status) && isOverdue(task)) return `⚠ ${text}`;
  return text;
}
function isOverdue(task) {
  if (!task.dueDate || isCompletedStatus(task.status)) return false;
  return toDate(task.dueDate) < startOfToday();
}
function dueScore(task) {
  if (!task.dueDate) return 9999999999999;
  return new Date(`${task.dueDate}T${task.dueTime || "23:59"}`).getTime();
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
function addHours(date, hours) {
  const next = new Date(date);
  next.setHours(next.getHours() + hours);
  return next;
}
function startOfMonth(date) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}
function daysInMonth(date) {
  return new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
}
function addMonths(date, months) {
  return new Date(date.getFullYear(), date.getMonth() + months, 1);
}

function addMonthsKeepDay(date, months, preferredDay = date.getDate()) {
  const first = new Date(date.getFullYear(), date.getMonth() + months, 1);
  const max = daysInMonth(first);
  return new Date(first.getFullYear(), first.getMonth(), Math.min(preferredDay, max));
}

function addYearsKeepDay(date, years) {
  const target = new Date(date.getFullYear() + years, date.getMonth(), 1);
  const max = daysInMonth(target);
  return new Date(target.getFullYear(), target.getMonth(), Math.min(date.getDate(), max));
}

function getNthWeekInMonth(date) {
  return Math.ceil(date.getDate() / 7);
}

function getNthWeekdayOfMonth(year, month, weekday, nth) {
  const targetWeekday = clampWeekday(weekday);
  if (String(nth) === "last") {
    const last = new Date(year, month + 1, 0);
    while (last.getDay() !== targetWeekday) last.setDate(last.getDate() - 1);
    return last;
  }

  const n = clampNumber(nth, 1, 5, 1);
  const first = new Date(year, month, 1);
  const offset = (targetWeekday - first.getDay() + 7) % 7;
  const candidate = new Date(year, month, 1 + offset + (n - 1) * 7);
  if (candidate.getMonth() !== month) {
    return getNthWeekdayOfMonth(year, month, targetWeekday, "last");
  }
  return candidate;
}
function isTodayDate(date) {
  return toISODate(date) === todayISO();
}
function formatMonthDay(date) {
  return `${date.getMonth()+1}/${date.getDate()}`;
}


function formatDateTime(value) {
  if (!value) return "-";
  const d = new Date(value);
  return `${String(d.getMonth()+1).padStart(2,"0")}/${String(d.getDate()).padStart(2,"0")} ${String(d.getHours()).padStart(2,"0")}:${String(d.getMinutes()).padStart(2,"0")}`;
}
function normalizeText(value) {
  return String(value || "").normalize("NFKC").toLowerCase().replace(/\s+/g, "");
}
function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, s => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[s]));
}
function generateId() {
  if (state.firebaseReady && state.dbApi) return push(state.tasksRef).key;
  return `task-${Date.now().toString(36)}-${Math.random().toString(36).slice(2,8)}`;
}
function toast(message, error = false) {
  const openDialogs = [...document.querySelectorAll("dialog[open]")];
  const topDialog = openDialogs[openDialogs.length - 1];
  if (topDialog) {
    topDialog.appendChild(elements.toast);
    elements.toast.classList.add("in-dialog");
  } else {
    document.body.appendChild(elements.toast);
    elements.toast.classList.remove("in-dialog");
  }
  // The single shared notification belongs to the current display theme.
  // Clear any older inline background so light, pastel, pure and dark modes
  // all use the same semantic theme surface without a hardcoded blue fill.
  elements.toast.style.removeProperty('background');
  elements.toast.classList.toggle('is-error', Boolean(error));
  elements.toast.setAttribute('role', error ? 'alert' : 'status');
  elements.toast.setAttribute('aria-live', error ? 'assertive' : 'polite');
  elements.toast.textContent = message;
  elements.toast.hidden = false;
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => elements.toast.hidden = true, 3200);
}

/* Palette NEXT Phase 1 — narrow public boundary over canonical in-module state.
   The independent Palette DOM never scrapes Classic markup or writes to Firebase.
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
// linked-task safety. No Classic form nodes or second Firebase client.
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
  const type = String(command.type || "");
  const copying = type === "schedule.copy" || type === "schedule.preview-copy";
  const id = String(command.id || "");
  if (copying) {
    const existing = state.schedules.find(item => item.id === id);
    if (!existing) return { error: "not-found" };
    if (!Number.isSafeInteger(Number(command.revision))
      || normalizeRevision(existing.revision) !== Number(command.revision))
      return { error: "revision-or-relation-mismatch" };
    return { source: existing, sourceIsDraft: false };
  }
  if (id) return { error: "invalid-id" };
  const validation=validatePaletteScheduleValuesV372(command.values || {});
  if (!validation.ok) return {error:validation.error};
  const build = buildScheduleDraftFromValuesV372(command.values || {},
    "preview-" + generateScheduleId(), null, 0);
  if (build.error) return { error: "invalid-input", detail: build.error };
  return { source: build.schedule, sourceIsDraft: true };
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
    sourceIsDraft:parsed.sourceIsDraft, count:result.dates.length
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
  const preview = previewPaletteScheduleCopyV372({
    ...command,
    type: command.type === "schedule.copy" ? "schedule.preview-copy" : "schedule.preview-batch"
  });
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
  const parsed = paletteScheduleSourceV372({
    ...command,
    type:command.type === "schedule.copy" ? "schedule.preview-copy" : "schedule.preview-batch"
  });
  if (parsed.error) return {ok:false,error:parsed.error};
  if (!paletteScheduleOwnerV372(command)) return {ok:false,error:"owner-mismatch"};
  const origin = command.type === "schedule.batch" ? await reserveOriginRecordIdsV372(command, preview.dates.length) : { ids:null, linkStatus:"none" };
  if (origin.abort) return { ok:false, error:"origin-link-unavailable", linkStatus:origin.linkStatus };
  const result = await copyScheduleOccurrences(parsed.source, preview.dates, parsed.sourceIsDraft, origin.ids);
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
  // cache. Return only the needed fields as a copy; Classic owns all writes.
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
        if(action==='add')result=group==='users'?await addUserFromForm(name,'#7c5cff'):group==='categories'?await addCategoryFromForm(name):await addStatusFromForm(name);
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
      case 'schedule.preview-copy':
      case 'schedule.preview-batch':
        return previewPaletteScheduleCopyV372(command);
      case 'schedule.copy':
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
          return {ok:false,error:'series-requires-classic'};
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
        result = await applyBulkAction({
          source: 'origin', ids, expectedRevisions,
          action: 'complete'
        });
        break;
      }
      case 'task.complete':
        result = await completeTaskWithMemo(id);
        break;
      case 'task.reopen':
        result = await changeStatus(id, getDefaultOpenStatus(state.tasks.find(task => task.id === id)?.projectId));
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
        result = await requestDeleteWithSeries('task', id, { base: captureDeleteBase(id) });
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
