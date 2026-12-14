// Ver.137 ToDo protocol. This module deliberately has no DOM/Firebase imports so
// listener ordering and promotion boundaries can be unit-tested in Node.
import {planFormalTaskCreation} from './board-recurring-task-v1.mjs';

export const TODO_MAX_LENGTH = 100;
export const TODO_MEMO_MAX_LENGTH = 1000;
const STALE_SNAPSHOT_LIMIT = 2;
const INVALID_TODO_KEY = /[.#$\[\]\/]/;

export function isCanonicalTodoId(value) {
  const id = String(value || '');
  return Boolean(id) && id.length <= 768 && !INVALID_TODO_KEY.test(id);
}

export function normalizeTodo(value = {}) {
  const text = String(value.text || '').trim().slice(0, TODO_MAX_LENGTH);
  const memo = String(value.memo || '').trim().slice(0, TODO_MEMO_MAX_LENGTH);
  const revision = Number.isSafeInteger(Number(value.revision)) && Number(value.revision) >= 0 ? Number(value.revision) : 0;
  const completed = value.completed === true;
  return { id: String(value.id || ''), text, memo, completed, order: Number.isFinite(Number(value.order)) ? Number(value.order) : 0,
    owner: String(value.owner || ''), revision, createdAt: Number(value.createdAt) || 0, updatedAt: Number(value.updatedAt) || 0,
    completedAt: completed ? (Number(value.completedAt) || 0) : 0 };
}

// The Firebase map key is the only trusted identifier. A record's id field is
// normalized to that key before it reaches rendering or a write path.
export function canonicalTodoRecord(key, value) {
  if (!isCanonicalTodoId(key) || !value || typeof value !== 'object') return null;
  const todo = normalizeTodo({ ...value, id: key });
  return todo.id && todo.text ? todo : null;
}

// Stable signature of canonical ToDo fields, independent of Firebase map key order.
// Keeping archived and completion timestamps in the signature ensures history
// refreshes when the actual data changes; unknown fields do not affect UI.
export function todoDataSignature(records, owner = null) {
  const keys = Object.keys(records || {}).sort();
  return JSON.stringify(keys.flatMap(id => {
    const todo = records[id];
    if (!todo || (owner !== null && todo.owner !== owner)) return [];
    return [[id, todo.text, todo.memo, todo.owner, todo.order, todo.completed,
      todo.completedAt, todo.revision, todo.createdAt, todo.updatedAt]];
  }));
}

export function canonicalTodoMap(records) {
  return Object.fromEntries(Object.entries(records || {}).flatMap(([key, value]) => {
    const todo = canonicalTodoRecord(key, value);
    return todo ? [[key, todo]] : [];
  }));
}

export function sortTodos(records, owner) {
  return Object.entries(records || {}).flatMap(([key, value]) => {
    const todo = canonicalTodoRecord(key, value);
    return todo ? [todo] : [];
  }).filter(todo => todo.owner === owner)
    .sort((a, b) => a.order - b.order || a.createdAt - b.createdAt || a.id.localeCompare(b.id));
}

export function todoSegment(records, owner, segment, today) {
  return sortTodos(records, owner).filter(todo => segment === 'completed-today'
    ? todo.completed && todoLocalDate(todo.completedAt) === today
    : !todo.completed);
}

function todoLocalDate(timestamp) {
  const date = new Date(Number(timestamp));
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function makeBarrier(change, record) {
  const baseRevision = Number.isSafeInteger(Number(change.baseRevision)) && Number(change.baseRevision) >= 0
    ? Number(change.baseRevision) : Number(record?.revision || 0);
  return {
    expected: record,
    revision: Number(record?.revision || 0),
    baseRevision,
    remainingStaleSnapshots: STALE_SNAPSHOT_LIMIT
  };
}

// Only a Todo id behind a pending local commit is protected. Other remote records
// are always authoritative, avoiding whole-collection replacement protection.
export function reduceTodoSync(previous, action) {
  const base = previous || { roomId: '', raw: {}, barriers: {} };
  if (action?.type === 'reset-room' || (action?.roomId && action.roomId !== base.roomId)) return { roomId: action?.roomId || '', raw: {}, barriers: {} };
  const raw = canonicalTodoMap(base.raw); const barriers = { ...(base.barriers || {}) };
  if (action?.type === 'apply-commit') {
    for (const change of action.changes || []) {
      const id = String(change.id || ''); if (!isCanonicalTodoId(id)) continue;
      const record = change.record == null ? null : canonicalTodoRecord(id, change.record);
      if (change.record != null && !record) continue;
      if (record == null) delete raw[id]; else raw[id] = record;
      barriers[id] = makeBarrier(change, record);
    }
    return { roomId: base.roomId || action.roomId || '', raw, barriers };
  }
  if (action?.type !== 'receive-authoritative-snapshot') return base;
  const incoming = canonicalTodoMap(action.value);
  const ids = new Set([...Object.keys(raw), ...Object.keys(incoming), ...Object.keys(barriers)]);
  for (const id of ids) {
    const next = incoming[id] ?? null; const barrier = barriers[id];
    if (!barrier) { if (next == null) delete raw[id]; else raw[id] = next; continue; }
    const expected = barrier.expected;
    const nextRevision = Number(next?.revision || 0);
    const expectedRevision = Number(barrier.revision || 0);
    const baseRevision = Number(barrier.baseRevision || 0);
    if (expected == null) {
      // A delayed pre-delete record cannot revive a locally committed delete.
      // A confirmed absence, or a genuinely newer re-creation, ends protection.
      if (next == null) { delete raw[id]; delete barriers[id]; continue; }
      if (nextRevision > baseRevision) { raw[id] = next; delete barriers[id]; continue; }
      const remaining = Number(barrier.remainingStaleSnapshots ?? STALE_SNAPSHOT_LIMIT) - 1;
      if (remaining <= 0) delete barriers[id];
      else barriers[id] = { ...barrier, remainingStaleSnapshots: remaining };
      continue;
    }
    if (next != null && (nextRevision === expectedRevision || nextRevision > expectedRevision)) {
      raw[id] = next; delete barriers[id]; continue;
    }
    // A remote deletion is authoritative after a bounded acknowledgement window.
    // Older records never overwrite the local commit; their barrier merely expires.
    const remaining = Number(barrier.remainingStaleSnapshots ?? STALE_SNAPSHOT_LIMIT) - 1;
    if (remaining <= 0) {
      if (next == null) delete raw[id];
      delete barriers[id];
    } else barriers[id] = { ...barrier, remainingStaleSnapshots: remaining };
  }
  return { roomId: base.roomId || action.roomId || '', raw, barriers };
}

export function canPromoteTodo(context, todo) {
  return Boolean(context && todo && context.todoId === todo.id && context.owner === todo.owner && Number(context.baseRevision) === Number(todo.revision));
}

// Prepare the two records as one indivisible promotion plan. Both the legacy
// room transaction and a future UID-scoped atomic update use the same checks.
export function planTodoPromotionRecords({source,context,task,existingTask,now}) {
  const revision = Number(source?.revision);
  if (!canPromoteTodo(context, source) || !isCanonicalTodoId(source.id)
    || typeof task?.id !== 'string' || !isCanonicalTodoId(task.id)
    || ['__proto__','constructor','prototype'].includes(task.id) || existingTask != null
    || !Number.isSafeInteger(revision) || revision < 0 || revision >= Number.MAX_SAFE_INTEGER
    || !Number.isSafeInteger(now) || now <= 0) throw new Error('conflict');
  return {
    task: { ...task, revision: 1 },
    todo: { ...source, completed: true, completedAt: now, updatedAt: now, revision: revision + 1 }
  };
}

// Candidate native promotion command. The UI supplies the approved scope and
// a stable task ID for this dialog. The server must still enforce creation,
// source CAS and an immutable receipt in the same atomic multi-path update.
export function planScopedTodoPromotion({scope,roomId,source,context,task,existingTask,now,startIntent,currentStart}) {
  const conflict = () => { throw new Error('conflict'); };
  const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const key = value => typeof value === 'string' && isCanonicalTodoId(value)
    && !/[\u0000-\u001f\u007f]/.test(value) && !['__proto__','constructor','prototype'].includes(value)
    && new TextEncoder().encode(value).length <= 768;
  const timestamp = value => Number.isSafeInteger(value) && value >= 0;
  if (!record(scope) || scope.status !== 'bound' || !['editor','admin'].includes(scope.role)
      || typeof scope.displayName !== 'string' || !scope.displayName) throw new Error('permission-denied');
  if (roomId !== scope.roomId || !key(roomId) || !key(scope.uid) || !record(context)
      || !record(source) || !key(source.id) || source.owner !== scope.displayName
      || context.owner !== scope.displayName || source.completed !== false || source.completedAt !== 0
      || !Number.isSafeInteger(source.revision) || source.revision < 1 || source.revision >= Number.MAX_SAFE_INTEGER
      || context.baseRevision !== source.revision || context.todoId !== source.id
      || !timestamp(source.createdAt) || !timestamp(source.updatedAt) || !Number.isFinite(source.order)
      || !timestamp(now) || now === 0 || (Object.hasOwn(source,'ownerUid') && source.ownerUid !== scope.uid)) conflict();
  const canonical = canonicalTodoRecord(source.id,source);
  if (!canonical || Object.keys(canonical).some(name => canonical[name] !== source[name])
      || Object.keys(source).some(name => name !== 'ownerUid' && !Object.hasOwn(canonical,name))) conflict();
  // Accept the existing Classic task-form record, not arbitrary private data.
  const taskFields = ['id','title','description','assignee','status','priority','category','requester','tags','checklist','comments','history','recurrence','recurrenceRule','nextRecurringTaskId','recurringParentId','operationId','dueDate','dueTime','pinned','createdBy','revision','createdAt','updatedBy','updatedAt','completedAt','completedMemo','knowledgeId','lastChange'];
  if (!record(task) || !key(task.id) || task.id !== context.taskId || existingTask != null
      || task.revision !== 0 || task.createdBy !== scope.displayName || task.updatedBy !== scope.displayName
      || typeof task.title !== 'string' || !task.title.trim() || task.title.length > 1000
      || !timestamp(task.createdAt) || !timestamp(task.updatedAt)
      || Object.keys(task).some(name => !taskFields.includes(name))) conflict();
  let draft;
  try {
    draft = JSON.parse(JSON.stringify(task, (_,value) => {
      if (['undefined','function','symbol','bigint'].includes(typeof value)
          || (typeof value === 'number' && !Number.isFinite(value))) conflict();
      return value;
    }));
  } catch { conflict(); }
  const planned = planTodoPromotionRecords({source:{...canonical,ownerUid:scope.uid},context,task:draft,existingTask,now});
  const taskPath = `rooms/${roomId}/tasks/${task.id}`;
  const privatePath = `boardPrivateV1/${roomId}/${scope.uid}`;
  const todoPath = `${privatePath}/todos/${source.id}`;
  // Receipt identity is the source revision, independent of a retry's task ID.
  // No source ID, UID, private memo or receipt is added to the shared task.
  const receiptPath = `${privatePath}/todoPromotions/${source.id}/${source.revision}`;
  const patch = {[taskPath]:planned.task,[todoPath]:planned.todo,[receiptPath]:{
    taskId:task.id,sourceRevision:source.revision,completedRevision:planned.todo.revision,committedAt:now
  }};
  // The current form always supplies the captured start intent, including an
  // explicit blank. Bind it to the private receipt so recovery cannot confirm
  // a different date. Historical callers retain their original receipt shape.
  if (startIntent !== undefined || currentStart !== undefined) {
    if (!record(startIntent) || startIntent.revision !== 0 || currentStart !== null
        || !/^[A-Za-z0-9_-]{1,128}$/.test(task.id)
        || ['knowledgeId','nextRecurringTaskId','recurringParentId','operationId'].some(k => (draft[k] ?? '') !== '')) conflict();
    const validDate = value => {
      if (value === '') return true;
      if (typeof value !== 'string' || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value)) return false;
      const time = Date.parse(value + 'T00:00:00.000Z');
      return Number.isFinite(time) && new Date(time).toISOString().slice(0,10) === value;
    };
    const date = startIntent.date, due = draft.dueDate ?? '';
    if (!validDate(date) || !validDate(due) || (date && due && date > due)) throw new Error('invalid-input');
    patch[receiptPath].startDate = date;
    if (date !== '') patch[`rooms/${roomId}/taskStarts/${task.id}`] = {
      date,revision:1,updatedBy:scope.displayName,updatedAt:now
    };
  }
  // Keep the receipt's established third-path identity for recovery. Add
  // only the new root's marker and self-edge from the common creation plan.
  const creation = planFormalTaskCreation({scope,roomId,task:planned.task});
  if (!creation.ok) throw new Error(creation.error);
  for (const [path,value] of Object.entries(creation.patch)) {
    if (path !== taskPath) patch[path] = value;
  }
  return {patch,affectedPaths:Object.keys(patch)};
}
