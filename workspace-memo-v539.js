// Ver.539: canonical business-memo write adapter shared by future presentations.
// Registered before the existing work-features sidecar; this module never starts
// Firebase, subscribes to data, owns a second cache, or creates Classic UI.
(function installMemoPersistenceV539(root) {
  'use strict';
  if (root.WorkBoardMemoPersistenceV539) return;

  function create({
    getFeatureState, ensureFirebase, firebaseModules,
    finiteRevision, persistLocalMemos, renderMemoView, formalScope, canWriteFormal
  }) {
    if ([getFeatureState, ensureFirebase, finiteRevision, persistLocalMemos, renderMemoView]
      .some(fn => typeof fn !== 'function') || !firebaseModules || typeof firebaseModules !== 'object') {
      throw new TypeError('Canonical memo owner and persistence dependencies are required');
    }

    const formal = formalScope !== undefined;
    function formalAvailable(state, db) {
      return formalScope?.status === 'bound' && ['admin', 'editor'].includes(formalScope.role)
        && state === getFeatureState() && state.roomId === formalScope.roomId
        && state.online && state.memosLoaded && Boolean(db) && state.db === db
        && typeof canWriteFormal === 'function' && canWriteFormal(formalScope, db);
    }

    async function commit(next, expectedRevision, { create = false, colorOnly = false } = {}) {
      if (formal) {
        const state = getFeatureState(), db = state.db;
        const available = () => formalAvailable(state, db);
        if (!available() || !next || typeof next.id !== 'string'
          || !/^[A-Za-z0-9_-]{1,128}$/.test(next.id)
          || ['__proto__', 'constructor', 'prototype'].includes(next.id)
          || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0
          || expectedRevision === Number.MAX_SAFE_INTEGER || next.revision !== expectedRevision
          || typeof create !== 'boolean' || typeof colorOnly !== 'boolean'
          || (create && (expectedRevision !== 0 || colorOnly))) return false;
        try {
          const intent = JSON.parse(JSON.stringify(next));
          const { ref, runTransaction, update } = firebaseModules;
          const target = ref(db, `rooms/${state.roomId}/businessMemos/${intent.id}`);
          if (colorOnly) {
            // Paper color is not a content edit. The Rules must check the
            // paired revision and grant only these two fields for this route.
            const current = state.memos[intent.id];
            if (!current || current.id !== intent.id || current.revision !== expectedRevision
              || !['ivory', 'lemon', 'peach', 'mint', 'sky', 'lavender'].includes(intent.paperColor)
              || (current.paperColor || 'ivory') === intent.paperColor || !available()) return false;
            await update(target, { paperColor: intent.paperColor, revision: expectedRevision + 1 });
            return available();
          }
          if (intent.updatedBy !== formalScope.displayName
            || (create && intent.createdBy !== formalScope.displayName)) return false;
          const result = await runTransaction(target, current => {
            if (!available()) return;
            if (create ? current !== null : (!current || current.id !== intent.id
              || current.revision !== expectedRevision || current.createdBy !== intent.createdBy
              || current.createdAt !== intent.createdAt)) return;
            return { ...intent, revision: expectedRevision + 1 };
          }, { applyLocally: false });
          return Boolean(available() && result.committed);
        } catch { return false; }
      }
      await ensureFirebase();
      const state = getFeatureState();
      if (!state.online) {
        const current = state.memos[next.id];
        if ((!current && finiteRevision(expectedRevision) !== 0)
          || (current && finiteRevision(current.revision) !== finiteRevision(expectedRevision))) return false;
        state.memos[next.id] = { ...next, revision: finiteRevision(current?.revision) + 1 };
        persistLocalMemos();
        renderMemoView();
        return true;
      }

      const { ref, runTransaction } = firebaseModules;
      let conflict = false;
      const result = await runTransaction(ref(state.db, `rooms/${state.roomId}/businessMemos/${next.id}`), current => {
        if ((!current && finiteRevision(expectedRevision) !== 0)
          || (current && finiteRevision(current.revision) !== finiteRevision(expectedRevision))) {
          conflict = true;
          return;
        }
        return { ...next, revision: finiteRevision(current?.revision) + 1 };
      });
      return Boolean(result.committed && !conflict);
    }

    async function remove(id, expectedRevision) {
      if (formal) {
        const state = getFeatureState(), db = state.db;
        const available = () => formalAvailable(state, db);
        if (!available() || typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(id)
          || ['__proto__', 'constructor', 'prototype'].includes(id)
          || !Number.isSafeInteger(expectedRevision) || expectedRevision < 1) return false;
        const current = Object.hasOwn(state.memos, id) ? state.memos[id] : null;
        if (!current || current.id !== id || current.revision !== expectedRevision) return false;
        try {
          const { ref, update } = firebaseModules;
          const room = `rooms/${state.roomId}`;
          // Rules check this immutable revision fence even when null skips validation.
          const patch = {
            [`${room}/businessMemos/${id}`]: null,
            [`${room}/memoDeletionV1/${id}`]: {
              memoRevision: expectedRevision, deletedBy: formalScope.displayName, deletedAt: Date.now()
            }
          };
          if (!available()) return false;
          await update(ref(db), patch);
          return available();
        } catch { return false; }
      }
      await ensureFirebase();
      const state = getFeatureState();
      if (!state.online) {
        // Match the remote CAS: an old form must not delete a newer local record.
        const current = state.memos[id];
        if (!current || finiteRevision(current.revision) !== finiteRevision(expectedRevision)) return false;
        delete state.memos[id];
        persistLocalMemos();
        renderMemoView();
        return true;
      }

      const { ref, runTransaction } = firebaseModules;
      const result = await runTransaction(ref(state.db, `rooms/${state.roomId}/businessMemos/${id}`), current => {
        if (!current || finiteRevision(current.revision) !== expectedRevision) return;
        return null;
      });
      return Boolean(result.committed);
    }

    return Object.freeze({ commit, remove });
  }

  root.WorkBoardMemoPersistenceV539 = Object.freeze({ create });
})(window);
