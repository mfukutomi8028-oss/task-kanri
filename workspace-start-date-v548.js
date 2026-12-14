// Ver.548: canonical task-start-date persistence shared by future presentations.
// The Classic sidecar remains the only cache, subscription, UI and task-submit owner.
// This adapter does not initialize Firebase, subscribe or persist another state copy.
(function installStartDatePersistenceV548(root) {
  'use strict';
  if (root.WorkBoardStartDatePersistenceV548) return;

  // The ordinary task writer supplies its canonical, revision-checked task
  // payload. Start-date edits and schedule-to-task creation share one atomic
  // write; the candidate Rules check revisions, links and post-write dates.
  async function commitFormalTaskStart({ scope, roomId, currentTask, currentStart,
    nextTask, create, date, expectedStartRevision, now, db, available, firebaseModules, scheduleLink, planTaskCreation }) {
    if (typeof available !== 'function' || !available() || !db) throw new Error('write-not-available');
    if (scope?.status !== 'bound' || scope.roomId !== roomId
      || !['admin', 'editor'].includes(scope.role) || !scope.displayName
      || nextTask?.updatedBy !== scope.displayName || (create && nextTask?.createdBy !== scope.displayName))
      throw new Error('permission-denied');
    const revision = value => Number.isSafeInteger(value) && value >= 0 && value < Number.MAX_SAFE_INTEGER;
    const id = nextTask?.id;
    const conflict = () => { throw new Error('revision-or-relation-mismatch'); };
    const safeId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value)
      && !['__proto__', 'constructor', 'prototype'].includes(value);
    if (!safeId(id)
      || typeof create !== 'boolean' || !revision(expectedStartRevision)
      || !Number.isSafeInteger(now) || now < 1) conflict();
    if (create ? currentTask !== null || currentStart !== null || nextTask.revision !== 1
      : !currentTask || currentTask.id !== id || !revision(currentTask.revision) || currentTask.revision < 1
        || nextTask.revision !== currentTask.revision + 1) conflict();
    if (currentStart === null ? expectedStartRevision !== 0
      : !currentStart || !revision(currentStart.revision) || currentStart.revision < 1
        || currentStart.revision !== expectedStartRevision) conflict();
    if (!create && ['createdBy', 'createdAt'].some(key => Object.hasOwn(currentTask, key) && nextTask[key] !== currentTask[key])) conflict();
    if (['knowledgeId', 'nextRecurringTaskId', 'recurringParentId', 'operationId', 'duplicateOf'].some(key =>
      typeof (nextTask[key] ?? '') !== 'string' || (nextTask[key] ?? '') !== (currentTask?.[key] ?? ''))) conflict();
    const recurrence = value => value?.recurrence ?? 'none';
    const seriesId = value => value?.recurrenceRule?.seriesId ?? '';
    if (!create && (recurrence(nextTask) !== recurrence(currentTask) || seriesId(nextTask) !== seriesId(currentTask))) conflict();
    if (create && (seriesId(nextTask) && seriesId(nextTask) !== id
      || (recurrence(nextTask) === 'none' && seriesId(nextTask)))) conflict();
    const validDate = value => {
      if (value === '') return true;
      if (typeof value !== 'string' || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value)) return false;
      const time = Date.parse(value + 'T00:00:00.000Z');
      return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
    };
    const due = nextTask.dueDate ?? '';
    const previous = currentStart !== null ? currentStart.date
      : (nextTask.recurringParentId ? nextTask.recurrenceRule?.occurrenceDate ?? '' : '');
    if (!validDate(date) || !validDate(due) || !validDate(previous) || (date && due && date > due))
      throw new Error('invalid-input');
    const hasScheduleLink = scheduleLink !== undefined;
    if (date === previous && !hasScheduleLink) return null;
    const taskPath = `rooms/${roomId}/tasks/${id}`;
    const startPath = `rooms/${roomId}/taskStarts/${id}`;
    // The existing form owns the shared native root creation plan. Historical
    // callers retain the previous legacy-ID behavior and never issue native proofs.
    const creation = create && typeof planTaskCreation === 'function'
      ? planTaskCreation({ scope, roomId, task: nextTask }) : null;
    if (creation && !creation.ok) throw new Error(creation.error);
    if (create && id.startsWith('native-task-v1-') && !creation) conflict();
    const patch = creation ? creation.patch : { [taskPath]: JSON.parse(JSON.stringify(nextTask)) };
    if (!creation && create && recurrence(nextTask) !== 'none')
      patch[`rooms/${roomId}/taskRefsV1/${id}/tasks/${id}/recurrenceSeriesId`] = true;
    if (date !== previous) patch[startPath] = { date, revision: expectedStartRevision + 1,
      updatedBy: scope.displayName, updatedAt: now };
    if (hasScheduleLink) {
      // Only a new task may be linked to a previously unlinked source schedule.
      const source = scheduleLink?.currentSchedule;
      const expected = scheduleLink?.expectedRevision;
      if (!create || !source || !safeId(source.id) || !revision(expected) || expected < 1
        || source.revision !== expected
        || (Object.hasOwn(source, 'relatedTaskId') && source.relatedTaskId !== '')) conflict();
      const validInstant = value => typeof value === 'string'
        && /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{3}Z$/.test(value)
        && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
      if (!validInstant(source.startAt) || !validInstant(source.endAt) || source.endAt <= source.startAt)
        throw new Error('invalid-input');
      // Copy the raw subscribed record, not its normalized presentation model.
      patch[`rooms/${roomId}/schedules/${source.id}`] = { ...JSON.parse(JSON.stringify(source)),
        relatedTaskId: id, revision: expected + 1, updatedBy: scope.displayName, updatedAt: now };
      // The new task, source schedule and inverse edge share one SDK update.
      if (!safeId(roomId)) conflict();
      patch[`rooms/${roomId}/taskRefsV1/${id}/schedules/${source.id}`] = true;
    }
    const { ref, update } = firebaseModules;
    if (!available()) throw new Error('write-not-available');
    // No root read, transaction or retry on an unknown acknowledgement.
    await update(ref(db), patch);
    if (!available()) throw new Error('write-not-available');
    return { committed: true, affectedPaths: Object.keys(patch) };
  }

  function create({
    getFeatureState, ensureFirebase, firebaseModules, finiteRevision,
    currentUser, loadLocalStarts, persistLocalStarts, reportCleanupError = () => {}
  }) {
    if ([getFeatureState, ensureFirebase, finiteRevision, currentUser,
      loadLocalStarts, persistLocalStarts].some(fn => typeof fn !== 'function')
      || !firebaseModules || typeof firebaseModules !== 'object') {
      throw new TypeError('Canonical start-date owner and persistence dependencies are required');
    }

    async function save(id, date, expectedRevision) {
      if (!id) throw new TypeError('A task id is required');
      await ensureFirebase();
      const state = getFeatureState();
      const expected = finiteRevision(expectedRevision);
      const nextDate = String(date || '');
      const now = Date.now();
      const next = {
        date: nextDate,
        updatedAt: now,
        updatedBy: currentUser(),
        revision: expected + 1
      };

      if (!state.online) {
        const starts = loadLocalStarts();
        const current = starts[id] || {};
        if (finiteRevision(current.revision) !== expected) {
          return { ok: false, conflict: true, localOnly: true };
        }
        starts[id] = next;
        state.taskStarts = starts;
        persistLocalStarts(starts);
        return { ok: true, conflict: false, localOnly: true };
      }

      const { ref, runTransaction } = firebaseModules;
      let conflict = false;
      const result = await runTransaction(ref(state.db, `rooms/${state.roomId}/taskStarts/${id}`), current => {
        if (finiteRevision(current?.revision) !== expected) {
          conflict = true;
          return;
        }
        return { ...next };
      });
      return { ok: Boolean(result.committed && !conflict), conflict: Boolean(conflict || !result.committed), localOnly: false };
    }


    // Ver.549: keep the existing two authoritative task reads and child-revision
    // transaction. This is best-effort cleanup, not an atomic task+start delete.
    // The Classic sidecar still owns the subscription and lifecycle.
    async function cleanupOrphans() {
      const state = getFeatureState();
      if (!state.tasksLoaded || !state.startsLoaded) return;
      const orphanIds = Object.keys(state.taskStarts || {}).filter(id => !state.tasks[id]);
      if (!orphanIds.length) return;
      if (!state.online) {
        orphanIds.forEach(id => delete state.taskStarts[id]);
        persistLocalStarts(state.taskStarts);
        return;
      }
      const { ref, get, runTransaction } = firebaseModules;
      await Promise.all(orphanIds.map(async id => {
        try {
          const taskRef = ref(state.db, `rooms/${state.roomId}/tasks/${id}`);
          const startRef = ref(state.db, `rooms/${state.roomId}/taskStarts/${id}`);
          const taskSnapshot = await get(taskRef);
          if (taskSnapshot.exists()) return;
          const startSnapshot = await get(startRef);
          if (!startSnapshot.exists()) return;
          const expectedRevision = finiteRevision(startSnapshot.val()?.revision);
          const taskRecheck = await get(taskRef);
          if (taskRecheck.exists()) return;
          await runTransaction(startRef, current => {
            if (!current || finiteRevision(current.revision) !== expectedRevision) return;
            return null;
          });
        } catch (error) {
          reportCleanupError(error);
        }
      }));
    }

    return Object.freeze({ save, cleanupOrphans });
  }

  root.WorkBoardStartDatePersistenceV548 = Object.freeze({ create, commitFormalTaskStart });
})(window);
