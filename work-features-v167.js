// Ver.167: shared business memos + future task start dates.
(function installWorkFeaturesV167() {
  'use strict';

  const MEMO_CATEGORIES = ['定型情報', '宛先・連絡先', '手順', 'URL・リンク', 'その他'];
  // Shared per-memo stationery color. Neutral ivory is the legacy default.
  const MEMO_PAPER_COLORS = Object.freeze(['ivory', 'lemon', 'peach', 'mint', 'sky', 'lavender']);
  const firebaseModules = {};
  const featureState = {
    roomId: '',
    db: null,
    online: false,
    memos: {},
    tasks: {},
    taskStarts: {},
    tasksLoaded: false,
    startsLoaded: false,
    startDateWriteBusy: new Set(),
    firebaseReady: null
  };

  function sanitizeRoomId(value) {
    return String(value || 'default').replace(/[.#$/\[\]]/g, '-').slice(0, 60);
  }

  function getRoomId() {
    const query = new URLSearchParams(location.search).get('room');
    return sanitizeRoomId(query || localStorage.getItem('systemTaskRoomId') || 'default');
  }

  function currentUser() {
    return String(localStorage.getItem('systemTaskUser') || '').normalize('NFKC').replace(/\s+/g, '').slice(0, 12) || '未選択';
  }

  function finiteRevision(value) {
    const n = Number(value);
    return Number.isSafeInteger(n) && n >= 0 ? n : 0;
  }

  function generateId(prefix) {
    return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
  }

  function memoStorageKey() {
    return `system-business-memos:${featureState.roomId}`;
  }

  function memoOrderKeyV531() {
    return `workBoardMemoOrderV531:${featureState.roomId}:${currentUser()}`;
  }

  function readMemoOrderV531() {
    try {
      const saved = JSON.parse(localStorage.getItem(memoOrderKeyV531()) || '[]');
      return Array.isArray(saved) ? [...new Set(saved.filter(id => typeof id === 'string'))].slice(0, 3000) : [];
    } catch (_) { return []; }
  }
  function taskStorageKey() {
    return `system-task-tasks:${featureState.roomId}`;
  }

  function startStorageKey() {
    return `system-task-start-dates:${featureState.roomId}`;
  }

  function loadLocalMemos() {
    try {
      const value = JSON.parse(localStorage.getItem(memoStorageKey()) || '{}');
      return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    } catch {
      return {};
    }
  }

  function loadLocalTasks() {
    try {
      const list = JSON.parse(localStorage.getItem(taskStorageKey()) || '[]');
      return Object.fromEntries((Array.isArray(list) ? list : []).filter(Boolean).map(task => [String(task.id || ''), task]).filter(([id]) => id));
    } catch {
      return {};
    }
  }

  function loadLocalStarts() {
    try {
      const value = JSON.parse(localStorage.getItem(startStorageKey()) || '{}');
      return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    } catch {
      return {};
    }
  }

  async function ensureFirebase() {
    if (featureState.firebaseReady) return featureState.firebaseReady;
    featureState.firebaseReady = (async () => {
      const session = await window.WorkBoardSession.ready;
      if (session.account) {
        Object.assign(firebaseModules, session.sdk.database);
        featureState.db = session.db;
        featureState.online = true;
        return true;
      }
      featureState.online = false;
      featureState.memos = loadLocalMemos();
      featureState.tasks = loadLocalTasks();
      featureState.taskStarts = loadLocalStarts();
      featureState.tasksLoaded = true;
      featureState.startsLoaded = true;
      window.dispatchEvent(new Event('workboard:task-starts-changed'));
      notifyPaletteMemoPreview();
      return false;
    })();
    return featureState.firebaseReady;
  }

  async function subscribeFeatureData() {
    await ensureFirebase();
    if (!featureState.online) return;
    const { ref, onValue } = firebaseModules;
    onValue(ref(featureState.db, `roomsV2/${featureState.roomId}/shared/businessMemos`), snapshot => {
      featureState.memos = snapshot.val() || {};
      localStorage.setItem(memoStorageKey(), JSON.stringify(featureState.memos));
      notifyPaletteMemoPreview();
    }, error => {
      console.warn('Business memo subscription degraded.', error);
    });
    onValue(ref(featureState.db, `roomsV2/${featureState.roomId}/shared/taskStarts`), snapshot => {
      featureState.taskStarts = snapshot.val() || {};
      featureState.startsLoaded = true;
      window.dispatchEvent(new Event('workboard:task-starts-changed'));
      localStorage.setItem(startStorageKey(), JSON.stringify(featureState.taskStarts));
      cleanupOrphanStarts();
    });
    onValue(ref(featureState.db, `roomsV2/${featureState.roomId}/shared/tasks`), snapshot => {
      featureState.tasks = snapshot.val() || {};
      featureState.tasksLoaded = true;
      cleanupOrphanStarts();
    });
  }

  // Preserve pinned grouping and per-user memo order.
  function compareMemoDisplayV555(a, b, order) {
    const pinDifference = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned));
    if (pinDifference) return pinDifference;
    const aIndex = order.indexOf(a.id);
    const bIndex = order.indexOf(b.id);
    if (aIndex >= 0 && bIndex >= 0) return aIndex - bIndex;
    if (aIndex >= 0) return 1;
    if (bIndex >= 0) return -1;
    return Number(b.updatedAt || 0) - Number(a.updatedAt || 0)
      || String(a.id).localeCompare(String(b.id));
  }

  function memoList() {
    const memoOrder = readMemoOrderV531();
    return Object.entries(featureState.memos || {})
      .map(([id, memo]) => ({ id, ...(memo || {}) }))
      .sort((a, b) => compareMemoDisplayV555(a, b, memoOrder));
  }

  function validatedMemoBodyFormat(body, value) {
    const format = window.WorkBoardNoteTextFormatV671;
    return format ? format.envelope(body, format.read(body, value)) : null;
  }

  function trimMemoBodyFormat(rawBody, body, value) {
    let result = validatedMemoBodyFormat(rawBody, value);
    if (!result || rawBody === body) return result;
    const format = window.WorkBoardNoteTextFormatV671;
    // Both trim edges are known deletions, not ambiguous text replacements.
    const leftTrimmed = rawBody.trimStart();
    if (leftTrimmed !== rawBody) {
      result = format.retarget(rawBody, leftTrimmed, result, {
        start: 0, end: rawBody.length - leftTrimmed.length
      });
    }
    return leftTrimmed === body ? result : format.retarget(leftTrimmed, body, result, {
      start: body.length, end: leftTrimmed.length
    });
  }

  // Normalize memo input once before saving.
  // Revision/identity checks and the canonical repository remain the only writers.
  async function saveMemoValuesV370(values) {
    const expectedRoom = String(values.ownerRoom || '');
    const expectedUser = String(values.ownerUser || '');
    if (expectedRoom !== featureState.roomId || expectedUser !== currentUser()) {
      return { ok: false, error: 'owner-mismatch' };
    }
    const id = String(values.id || generateId('memo'));
    const title = String(values.title || '').trim();
    const rawBody = String(values.body || '');
    const body = rawBody.trim();
    if (!title || !body || title.length > 80 || body.length > 6000) {
      return { ok: false, error: 'invalid-input' };
    }
    const category = String(values.category || '定型情報');
    if (!MEMO_CATEGORIES.includes(category)) return { ok: false, error: 'invalid-category' };
    const tags = (Array.isArray(values.tags) ? values.tags : String(values.tags || '').split(/[,、\n]/))
      .map(tag => String(tag).trim()).filter(Boolean).slice(0, 12);
    const expectedRevision = finiteRevision(values.revision);
    const existing = featureState.memos[id] || null;
    if ((existing && finiteRevision(existing.revision) !== expectedRevision)
      || (!existing && expectedRevision !== 0)) {
      return { ok: false, error: 'revision-or-state-mismatch' };
    }
    const now = Date.now();
    // An edit may omit paperColor: preserve the existing choice.
    const proposedPaperColor = values.paperColor ?? existing?.paperColor ?? 'ivory';
    const paperColor = MEMO_PAPER_COLORS.includes(proposedPaperColor) ? proposedPaperColor : 'ivory';
    // A stationery color is presentation metadata, not a new content edit.
    // Keep content-modified ordering stable on color-only changes while the
    // canonical repository still increments revision for conflict detection.
    const originalTags = Array.isArray(existing?.tags) ? existing.tags : [];
    const originalFormat = validatedMemoBodyFormat(existing?.body || '', existing?.bodyFormat);
    // Plain legacy editors do not send formatting. Safe metadata-only edits
    // preserve it, but changed text cannot inherit ranges from the old body.
    const bodyFormat = values.bodyFormat === undefined
      ? (existing?.body === body ? originalFormat : null)
      : trimMemoBodyFormat(rawBody, body, values.bodyFormat);
    const contentUnchanged = Boolean(existing)
      && title === String(existing.title || '')
      && body === String(existing.body || '')
      && JSON.stringify(bodyFormat) === JSON.stringify(originalFormat)
      && category === String(existing.category || '')
      && Boolean(values.pinned) === Boolean(existing.pinned)
      && tags.length === originalTags.length
      && tags.every((tag, index) => tag === originalTags[index]);
    const colorOnly = contentUnchanged
      && paperColor !== (MEMO_PAPER_COLORS.includes(existing.paperColor) ? existing.paperColor : 'ivory');
    const draft = {
      id, title, body, ...(bodyFormat ? { bodyFormat } : {}), category, tags, pinned: Boolean(values.pinned), paperColor,
      revision: expectedRevision,
      createdBy: existing?.createdBy || currentUser(),
      createdAt: Number(existing?.createdAt || now),
      updatedBy: colorOnly ? String(existing.updatedBy || existing.createdBy || currentUser()) : currentUser(),
      updatedAt: colorOnly ? Number(existing.updatedAt || existing.createdAt || now) : now
    };
    const ok = await commitMemo(draft, expectedRevision);
    return ok ? { ok: true, id } : { ok: false, error: 'revision-or-state-mismatch' };
  }

  // Data ownership stays in this sidecar; the shared repository performs the
  // existing revision-safe local/Firebase writes without subscribing again.
  const memoRepository = window.WorkBoardMemoPersistenceV539.create({
    getFeatureState: () => featureState,
    ensureFirebase,
    firebaseModules,
    finiteRevision,
    persistLocalMemos: () => localStorage.setItem(memoStorageKey(), JSON.stringify(featureState.memos)),
    renderMemoView: notifyPaletteMemoPreview
  });

  async function commitMemo(next, expectedRevision) {
    return memoRepository.commit(next, expectedRevision);
  }

  async function deleteMemoByIdV167(id, expectedRevision, expectedUser = currentUser()) {
    const memo = featureState.memos[id];
    if (!memo || finiteRevision(memo.revision) !== expectedRevision) {
      return { ok: false, error: 'revision-or-state-mismatch' };
    }
    if (!confirm(`「${memo.title || '業務メモ'}」を削除しますか？`)) {
      return { ok: false, error: 'cancelled' };
    }
    // Never adopt the latest revision after confirmation. The repository owns
    // the final Firebase compare-and-swap, and local mode checks the same base.
    if (expectedUser !== currentUser()
      || !featureState.memos[id]
      || finiteRevision(featureState.memos[id].revision) !== expectedRevision) {
      return { ok: false, error: 'revision-or-state-mismatch' };
    }
    const ok = await window.WorkBoardTrash.around('delete.memo', id, [{ kind: 'memo', id }], () => memoRepository.remove(id, expectedRevision), { refused: false });
    if (!ok) {
      return { ok: false, error: 'revision-or-state-mismatch' };
    }
    return { ok: true };
  }

  async function toggleMemoPin(id) {
    const memo = featureState.memos[id];
    if (!memo) return false;
    const ok = await commitMemo({
      ...memo, id, pinned: !memo.pinned, updatedBy: currentUser(), updatedAt: Date.now()
    }, finiteRevision(memo.revision));
    return ok;
  }

  // The shared repository owns only revision-safe local/remote start-date writes.
  const startDateRepository = window.WorkBoardStartDatePersistenceV548.create({
    getFeatureState: () => featureState,
    ensureFirebase,
    firebaseModules,
    finiteRevision,
    currentUser,
    loadLocalStarts,
    persistLocalStarts: starts => localStorage.setItem(startStorageKey(), JSON.stringify(starts)),
    reportCleanupError: error => console.warn('Could not clean orphan task start date', error)
  });

  async function persistStartDate(id, startDate, expectedRevision = null) {
    if (!id || featureState.startDateWriteBusy.has(id)) return false;
    featureState.startDateWriteBusy.add(id);
    try {
      await ensureFirebase();
      const nextDate = String(startDate || '');
      const currentRecord = featureState.taskStarts[id] || {};
      const expected = expectedRevision == null ? finiteRevision(currentRecord.revision) : finiteRevision(expectedRevision);
      const result = await startDateRepository.save(id, nextDate, expected);
      if (!result.ok) {
        return false;
      }
      if (result.localOnly) {
        window.dispatchEvent(new Event('workboard:task-starts-changed'));
      }
      return true;
    } catch (error) {
      console.warn('Could not save start date', error);
      return false;
    } finally {
      featureState.startDateWriteBusy.delete(id);
    }
  }

  // Presentations share this sidecar's existing subscription and repository.
  // storeLocal は、共有先の無い単独利用のときだけ、計画の一括変更から呼ばれる。
  window.WorkBoardOriginStartBridge = Object.freeze({
    readSnapshot:() => {
      const starts = JSON.parse(JSON.stringify(featureState.taskStarts || {}));
      // Presentation-only fallback; never persist inferred recurrence dates.
      for (const [id, task] of Object.entries(currentTaskRecords() || {})) {
        if (!Object.prototype.hasOwnProperty.call(starts, id)) {
          const date = effectiveTaskStart(id, task);
          if (date) starts[id] = { date, revision: 0 };
        }
      }
      return starts;
    },
    storeLocal(records) {
      if (featureState.online) return;
      featureState.taskStarts = { ...loadLocalStarts(), ...records };
      localStorage.setItem(startStorageKey(), JSON.stringify(featureState.taskStarts));
      window.dispatchEvent(new Event('workboard:task-starts-changed'));
    },
    async save(command={}) {
      if(command.ownerRoom!==featureState.roomId||command.ownerUser!==currentUser())
        return {ok:false,error:'owner-mismatch'};
      const task=window.WorkBoardPaletteBridge?.readSnapshot().tasks.find(x=>x.id===command.id);
      const date=String(command.date||'');
      const parsed=new Date(date+'T12:00:00');
      if(!task||!Number.isSafeInteger(command.revision)||command.revision<0
        ||(date&&(!/^\d{4}-\d{2}-\d{2}$/.test(date)||Number.isNaN(parsed.getTime())
          ||`${parsed.getFullYear()}-${String(parsed.getMonth()+1).padStart(2,'0')}-${String(parsed.getDate()).padStart(2,'0')}`!==date
          ||(task.dueDate&&date>task.dueDate))))
        return {ok:false,error:'invalid-input'};
      const ok=await persistStartDate(command.id,date,command.revision);
      return ok?{ok:true}:{ok:false,error:'revision-or-state-mismatch'};
    }
  });

  async function cleanupOrphanStarts() {
    if (window.WorkBoardSession.current().canEdit === false) return;
    return startDateRepository.cleanupOrphans();
  }

  // A generated recurrence has a scheduled occurrence date, but no explicit
  // taskStarts record. Resolve it as the initial start date instead of creating
  // a second write outside the canonical task-completion transaction. Any saved
  // taskStarts entry (including an explicit empty date) takes precedence.
  function effectiveTaskStart(id, task) {
    if (Object.prototype.hasOwnProperty.call(featureState.taskStarts, id)) {
      return String(featureState.taskStarts[id]?.date || '');
    }
    if (task?.recurringParentId && /^\d{4}-\d{2}-\d{2}$/.test(String(task.recurrenceRule?.occurrenceDate || ''))) {
      return String(task.recurrenceRule.occurrenceDate);
    }
    return '';
  }

  function currentTaskRecords() {
    // Local-only commits update app.js's task cache; the feature
    // sidecar has no Firebase task subscription in that mode.
    return featureState.online ? featureState.tasks : loadLocalTasks();
  }

  // Palette NEXT reads the canonical memo collection without
  // introducing another Firebase subscription / write route.
  const paletteMemoSubscribersV369 = new Set();
  let paletteMemoNotifyQueuedV369 = false;

  function paletteMemoSnapshotV369() {
    return memoList().map(memo => {
      const body = memo.body || '';
      const bodyFormat = validatedMemoBodyFormat(body, memo.bodyFormat);
      return {
        id: memo.id, title: memo.title || '', body, ...(bodyFormat ? { bodyFormat } : {}),
        category: memo.category || '', tags: Array.isArray(memo.tags) ? [...memo.tags] : [],
        pinned: Boolean(memo.pinned), paperColor: MEMO_PAPER_COLORS.includes(memo.paperColor) ? memo.paperColor : 'ivory',
        revision: finiteRevision(memo.revision),
        createdAt: Number(memo.createdAt || 0),
        updatedAt: Number(memo.updatedAt || memo.createdAt || 0),
        updatedBy: String(memo.updatedBy || memo.createdBy || '')
      };
    });
  }

  function notifyPaletteMemoPreview() {
    if (!paletteMemoSubscribersV369.size || paletteMemoNotifyQueuedV369) return;
    paletteMemoNotifyQueuedV369 = true;
    queueMicrotask(() => {
      paletteMemoNotifyQueuedV369 = false;
      if (!paletteMemoSubscribersV369.size) return;
      const snapshot = paletteMemoSnapshotV369();
      for (const listener of paletteMemoSubscribersV369) {
        try { listener(snapshot); }
        catch (error) { console.error('Palette NEXT memo subscriber failed', error); }
      }
    });
  }

  window.WorkBoardPaletteMemoBridgeV369 = Object.freeze({
    categories: Object.freeze([...MEMO_CATEGORIES]),
    readSnapshot: paletteMemoSnapshotV369,
    subscribe(listener) {
      if (typeof listener !== 'function') throw new TypeError('memo subscriber must be a function');
      paletteMemoSubscribersV369.add(listener);
      listener(paletteMemoSnapshotV369());
      return () => paletteMemoSubscribersV369.delete(listener);
    },
    async dispatch(command = {}) {
      const expectedRoom = String(command.ownerRoom || '');
      const expectedUser = String(command.ownerUser || '');
      if (expectedRoom !== featureState.roomId || expectedUser !== currentUser()) {
        return { ok: false, error: 'owner-mismatch' };
      }
      const id = String(command.id || '');
      const existing = id ? featureState.memos[id] : null;
      const expectedRevision = finiteRevision(command.revision);
      if (command.type !== 'memo.create' && (!existing
        || finiteRevision(existing.revision) !== expectedRevision)) {
        return { ok: false, error: 'revision-or-state-mismatch' };
      }
      switch (command.type) {
        case 'memo.create':
          if (id) return { ok: false, error: 'invalid-id' };
          return saveMemoValuesV370({ ...command, id:'', revision:0 });
        case 'memo.update':
          return saveMemoValuesV370({ ...command, id, revision: expectedRevision });
        case 'memo.pin': {
          const ok = await toggleMemoPin(id);
          return ok ? { ok: true, id } : { ok: false, error: 'revision-or-state-mismatch' };
        }
        case 'memo.delete':
          return deleteMemoByIdV167(id, expectedRevision, expectedUser);
        default:
          return { ok: false, error: 'unsupported-action' };
      }
    }
  });

  async function init() {
    featureState.roomId = getRoomId();
    featureState.memos = loadLocalMemos();
    featureState.tasks = loadLocalTasks();
    featureState.taskStarts = loadLocalStarts();
    subscribeFeatureData();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
