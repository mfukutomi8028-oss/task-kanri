// Formal task deletion. Read the required scoped collections once, then commit
// the complete single or bulk cleanup as one RTDB update.
import {
  captureScopedDeleteBase,
  classifyDeleteConflict,
  prepareScopedDelete,
  prepareScopedSeriesDelete
} from './task-delete-v134.js';
import {captureRecurringDelete} from './recurrence-series-v354.js';

const READ_COLLECTIONS = Object.freeze([
  'tasks',
  'schedules',
  'knowledge',
  'taskStarts',
  'workflowSharedV1',
  'taskRefsV1',
  'taskRefsV1Meta',
  'taskDeletionV1',
  'knowledgeDeletionV1'
]);

const PATCH_COLLECTIONS = new Set([
  'tasks',
  'schedules',
  'knowledge',
  'taskStarts',
  'taskRefsV1',
  'taskDeletionV1',
  'knowledgeDeletionV1'
]);

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const isSafeId = value => typeof value === 'string'
  && /^[A-Za-z0-9_-]{1,128}$/.test(value)
  && !['__proto__', 'constructor', 'prototype'].includes(value);
const fail = (error, extra = {}) => ({ ok: false, error, affectedPaths: [], ...extra });

function readErrorCode(error) {
  const code = String(error?.code || error?.message || '').toLowerCase();
  if (code.includes('permission') || code.includes('unauthorized')) return 'permission-denied';
  if (code.includes('network') || code.includes('disconnected') || code.includes('unavailable')
      || code.includes('timeout')) return 'network-or-read-failure';
  return 'network-or-read-failure';
}

function plannerError(reason) {
  if (reason === 'incomplete-or-invalid-shared-projection' || reason === 'task-reference-index-incomplete') {
    return 'task-reference-index-incomplete';
  }
  if (reason === 'scope-or-id') return 'permission-denied';
  if (reason === 'missing-task' || reason === 'task-fenced') return 'already-deleted';
  if (reason === 'workflow-protected' || reason === 'series-protected'
      || reason === 'duplicate-protected' || reason === 'knowledge-ownership'
      || reason === 'confirmation-changed') return reason;
  if (reason === 'invalid-confirmation') return 'confirmation-changed';
  return reason || 'transaction-aborted-or-invariant-failure';
}

async function readScopedRoot({ ref, get, db, roomId }) {
  const entries = await Promise.all(READ_COLLECTIONS.map(async collection => {
    const snapshot = await get(ref(db, 'rooms/' + roomId + '/' + collection));
    if (!snapshot || typeof snapshot.val !== 'function') throw new Error('network-or-read-failure');
    return [collection, snapshot.val() ?? null];
  }));
  return Object.fromEntries(entries);
}

function cloneJson(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value));
}

function applyPlannedUpdates(root, updates) {
  const snapshot = cloneJson(root);
  for (const [path, value] of Object.entries(updates)) {
    const parts = path.split('/');
    if (parts.length < 2 || !PATCH_COLLECTIONS.has(parts[0])
        || parts.slice(1).some(part => !isSafeId(part))) {
      throw new Error('invalid-delete-plan');
    }
    let parent = snapshot;
    for (const part of parts.slice(0, -1)) {
      if (!isRecord(parent[part])) parent[part] = {};
      parent = parent[part];
    }
    const leaf = parts[parts.length - 1];
    if (value === null) delete parent[leaf];
    else parent[leaf] = cloneJson(value);
  }
  return snapshot;
}

function absolutePatch(roomId, updates) {
  return Object.fromEntries(Object.entries(updates).map(([path, value]) => [
    'rooms/' + roomId + '/' + path,
    value
  ]));
}

export function commitFormalTaskDelete({ confirmationBase, ...args } = {}) {
  return commitFormalTaskBulkDelete({ ...args, confirmationBases: [confirmationBase] });
}

// Single, bulk and closed-series deletion share one scoped read and writer.
// Only the explicitly confirmed all-series route can remove recurrence edges.
export function commitFormalTaskBulkDelete(args={}) {
  return commitFormalTaskDeletion(args);
}

export async function commitFormalTaskSeriesDelete({selection,...args}={}) {
  if (!isRecord(selection) || selection.kind !== 'task' || !isSafeId(selection.selectedId)
      || !Array.isArray(selection.memberIds) || !selection.memberIds.includes(selection.selectedId)
      || !Array.from(selection.memberIds).every(isSafeId) || !isRecord(selection.deleteBases)) {
    return fail('invalid-input');
  }
  const confirmationBases=selection.memberIds.map(id=>Object.hasOwn(selection.deleteBases,id)?selection.deleteBases[id]:null);
  if (confirmationBases.some((entry,index)=>entry?.id!==selection.memberIds[index])) return fail('invalid-input');
  return commitFormalTaskDeletion({...args,confirmationBases},selection);
}

async function commitFormalTaskDeletion({
  scope,
  roomId,
  db,
  available,
  confirmationBases,
  now,
  firebaseModules
} = {}, seriesSelection=null) {
  if (typeof available !== 'function' || !db || !available()) return fail('write-not-available');
  if (scope?.status !== 'bound' || scope.roomId !== roomId || !isSafeId(roomId)
      || !isSafeId(scope.uid) || !['editor', 'admin'].includes(scope.role)
      || typeof scope.displayName !== 'string' || !scope.displayName || scope.displayName.length > 64) {
    return fail('permission-denied');
  }
  if (!Array.isArray(confirmationBases) || confirmationBases.length < 1 || confirmationBases.length > (seriesSelection ? 20000 : 200)
      || !Array.from(confirmationBases).every(base => isRecord(base) && isSafeId(base.id) && isRecord(base.task))
      || new Set(confirmationBases.map(base => base.id)).size !== confirmationBases.length
      || !Number.isSafeInteger(now) || now < 1) {
    return fail('invalid-input');
  }

  const { ref, get, update } = firebaseModules || {};
  if (typeof ref !== 'function' || typeof get !== 'function' || typeof update !== 'function') {
    return fail('invalid-input');
  }

  let root;
  try {
    root = await readScopedRoot({ ref, get, db, roomId });
  } catch (error) {
    return fail(readErrorCode(error));
  }
  if (!available()) return fail('write-not-available');

  // Plan every selected task against the same authoritative projection, before
  // dispatching anything. A failed or stale member must abort the entire batch.
  const updates = {};
  if (seriesSelection) {
    const latest=captureRecurringDelete('task',root,seriesSelection.selectedId);
    if (!latest || latest.memberIds.join('\n')!==seriesSelection.memberIds.join('\n')) {
      return fail('revision-or-relation-mismatch',{latestRoot:root});
    }
    const prepared=prepareScopedSeriesDelete({scope,roomId,root,confirmationBases,now});
    if (!prepared.ok) return fail(plannerError(prepared.reason),{latestRoot:root});
    Object.assign(updates,prepared.updates);
  } else for (const confirmationBase of confirmationBases) {
    // Preserve the user's original confirmation. A revision-only or content
    // change requires a fresh confirmation; it must not silently widen the plan.
    const conflict = classifyDeleteConflict(confirmationBase, root);
    if (conflict.kind === 'already-deleted') {
      return fail('already-deleted', { latestRoot: root, changes: ['task'] });
    }
    if (conflict.kind !== 'ready-to-delete') {
      return fail(conflict.kind === 'stale-local-state' ? 'remote-content-changed' : conflict.kind,
        { latestRoot: root, changes: conflict.changes || [] });
    }

    const captured = captureScopedDeleteBase({ scope, roomId, id: confirmationBase.id, root });
    if (!captured.ok) {
      return fail(plannerError(captured.reason), { latestRoot: root, changes: [] });
    }
    const prepared = prepareScopedDelete({ scope, roomId, root, base: captured.base, now });
    if (!prepared.ok) {
      return fail(plannerError(prepared.reason), { latestRoot: root, changes: [] });
    }
    for (const [path, value] of Object.entries(prepared.updates)) {
      if (Object.hasOwn(updates, path)) return fail('transaction-aborted-or-invariant-failure', { latestRoot: root });
      updates[path] = value;
    }
  }

  let snapshot;
  let patch;
  try {
    snapshot = applyPlannedUpdates(root, updates);
    patch = absolutePatch(roomId, updates);
  } catch {
    return fail('transaction-aborted-or-invariant-failure', { latestRoot: root });
  }
  if (!Object.keys(patch).length || !available()) return fail('write-not-available');

  try {
    // No per-record fallback: task, schedules, knowledge, references, starts,
    // and immutable deletion receipts must either commit together or not at all.
    await update(ref(db), patch);
    if (!available()) return fail('write-not-available');
  } catch (error) {
    return fail(readErrorCode(error), { latestRoot: root });
  }

  const affectedPaths = Object.keys(updates)
    .filter(path => /^(tasks|schedules|knowledge)\//.test(path))
    .map(path => 'rooms/' + roomId + '/' + path);

  return {
    ok: true,
    action: 'commit',
    kind: 'committed',
    committed: true,
    snapshot,
    affectedPaths,
    cleanupWarnings: [],
    ...(seriesSelection?{deletedIds:confirmationBases.map(base=>base.id),createdTaskId:''}:{})
  };
}