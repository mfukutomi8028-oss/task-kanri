// Ver.568–569: isolated future-schema Auth/Rules proof. Never connects to live Firebase.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { get, ref, set, update, runTransaction, onValue } from 'firebase/database';
import assert from 'node:assert/strict';
import { planRoomTodoPromotionV570 } from '../security/room-atomic-promotion.mjs';
import { handleRoomTodoPromotionV572 } from '../security/room-promotion-request-v572.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rules = fs.readFileSync(path.join(root, 'security/database.rules.v568.candidate.json'), 'utf8');
const env = await initializeTestEnvironment({
  projectId: 'demo-task-kanri-v568',
  database: { host: '127.0.0.1', port: 9001, rules }
});
const dbRef = (ctx, location) => ref(ctx.database(), location);

try {
  // Test fixtures are written only with emulator rules disabled.
  await env.withSecurityRulesDisabled(async admin => {
    await set(dbRef(admin, '/'), {
      roomsV2: {
        'room-a': {
          access: { members: { alice: 'editor', bob: 'viewer', chief: 'admin' } },
          internal: { identities: { alice: { approved: true, displayName: 'Synthetic Alice' } } },
          shared: { tasks: { task1: { title: '共有業務', revision: 1 } } },
          personal: {
            alice: {
              todos: { todo1: { id: 'todo1', ownerUid: 'alice', text: '提出', revision: 3, completed: false } },
              inbox: { event1: { body: '連絡' } }
            },
            bob: { todos: { todo2: { id: 'todo2', ownerUid: 'bob', text: '閲覧', revision: 4, completed: false } } }
          }
        },
        'room-b': {
          access: { members: { bob: 'editor' } },
          shared: { tasks: { task2: { title: '別ルーム', revision: 1 } } }
        }
      }
    });
  });

  const anonymous = env.unauthenticatedContext();
  const alice = env.authenticatedContext('alice');
  const bob = env.authenticatedContext('bob');
  const outsider = env.authenticatedContext('charlie');
  const chief = env.authenticatedContext('chief');

  // Neither a known room ID nor an authenticated but unrelated UID grants access.
  await assertFails(get(dbRef(anonymous, 'roomsV2/room-a/shared/tasks')));
  await assertFails(set(dbRef(anonymous, 'roomsV2/room-a/shared/tasks/new'), { title: '侵入', revision: 1 }));
  await assertFails(get(dbRef(outsider, 'roomsV2/room-a/shared/tasks')));
  await assertFails(set(dbRef(outsider, 'roomsV2/room-a/shared/tasks/new'), { title: '侵入', revision: 1 }));
  await assertFails(get(dbRef(alice, 'roomsV2/room-b/shared/tasks')));
  await assertFails(get(dbRef(alice, 'rooms/room-a/tasks'))); // legacy tree is never granted
  await assertFails(set(dbRef(alice, 'rooms/room-a/tasks/legacy-write'), { title: '旧クライアント', revision: 1 }));
  await assertFails(get(dbRef(alice, 'roomsV2/room-a'))); // no room-wide read
  await assertFails(get(dbRef(chief, 'roomsV2/room-a'))); // admin cannot read the room root
  await assertFails(set(dbRef(alice, 'roomsV2/room-a'), { shared: {} })); // no room-wide write
  await assertFails(set(dbRef(alice, 'roomsV2/room-a/shared/tasks'), {})); // no collection-wide write
  await assertFails(get(dbRef(alice, 'roomsV2/room-a/operations')));
  await assertFails(set(dbRef(alice, 'roomsV2/room-a/operations/promotions/alice/fake'), { taskId: 'forged' }));

  // Room viewer can read shared records, but only editor/admin may mutate.
  await assertSucceeds(get(dbRef(bob, 'roomsV2/room-a/shared/tasks')));
  await assertFails(set(dbRef(bob, 'roomsV2/room-a/shared/tasks/viewer-edit'), { title: '拒否', revision: 1 }));
  await assertSucceeds(get(dbRef(alice, 'roomsV2/room-a/shared/tasks')));
  await assertSucceeds(set(dbRef(alice, 'roomsV2/room-a/shared/tasks/editor-edit'), { title: '許可', revision: 1 }));
  await assertSucceeds(set(dbRef(bob, 'roomsV2/room-b/shared/tasks/editor-edit'), { title: '許可', revision: 1 }));
  await assertFails(set(dbRef(alice, 'roomsV2/room-b/shared/tasks/task2'), { title: '越境', revision: 2 }));


  // Ver.569: candidate task records have one minimum schema and a monotonic revision.
  // These are *future* minimal records; current Classic tasks have a richer schema.
  await assertFails(set(dbRef(alice, 'roomsV2/room-a/shared/tasks/missing-revision'), { title: '改訂番号なし' }));
  await assertFails(set(dbRef(alice, 'roomsV2/room-a/shared/tasks/blank-title'), { title: '', revision: 1 }));
  await assertFails(set(dbRef(alice, 'roomsV2/room-a/shared/tasks/long-title'), { title: 'あ'.repeat(121), revision: 1 }));
  await assertFails(set(dbRef(alice, 'roomsV2/room-a/shared/tasks/decimal-revision'), { title: '少数', revision: 1.5 }));
  await assertFails(set(dbRef(alice, 'roomsV2/room-a/shared/tasks/client-role'), { title: '不正フィールド', revision: 1, role: 'admin' }));
  await assertFails(set(dbRef(alice, 'roomsV2/room-a/shared/tasks/task1'), { title: '古い上書き', revision: 1 }));
  await assertSucceeds(set(dbRef(alice, 'roomsV2/room-a/shared/tasks/task1'), { title: '更新', revision: 2 }));
  await assertFails(set(dbRef(alice, 'roomsV2/room-a/shared/tasks/task1/title'), '改訂番号を変えない変更'));
  await assertFails(set(dbRef(alice, 'roomsV2/room-a/shared/tasks/task1'), { title: '同じ改訂番号', revision: 2 }));
  await assertSucceeds(set(dbRef(alice, 'roomsV2/room-a/shared/tasks/task1'), { title: '更新2', revision: 3 }));
  await assertFails(set(dbRef(alice, 'roomsV2/room-a/shared/tasks/task1'), null)); // linked deletes need future trusted path
  await assertSucceeds(set(dbRef(chief, 'roomsV2/room-a/shared/tasks/admin-edit'), { title: '管理者', revision: 1 }));
  await assertFails(set(dbRef(chief, 'roomsV2/room-a/access/members/bob'), 'admin')); // admin role is not membership issuer

  // Personal ToDo and inbox are UID-scoped even among members of the same room.
  await assertSucceeds(get(dbRef(alice, 'roomsV2/room-a/personal/alice/todos')));
  await assertFails(set(dbRef(alice, 'roomsV2/room-a/personal/alice/todos/todo3'), { title: '不正形式' }));
  const ownTodo = { id: 'todo3', ownerUid: 'alice', text: '自身の追加', revision: 1, completed: false };
  await assertSucceeds(set(dbRef(alice, 'roomsV2/room-a/personal/alice/todos/todo3'), ownTodo));
  await assertFails(set(dbRef(alice, 'roomsV2/room-a/personal/alice/todos/todo4'),
    { ...ownTodo, id: 'todo4', ownerUid: 'bob' }));
  await assertFails(set(dbRef(alice, 'roomsV2/room-a/personal/alice/todos/todo4'),
    { ...ownTodo, id: 'todo4', text: 'あ'.repeat(101) }));
  await assertFails(set(dbRef(alice, 'roomsV2/room-a/personal/alice/todos/todo3'),
    { ...ownTodo, revision: 1, text: '同じ改訂番号' }));
  await assertFails(set(dbRef(alice, 'roomsV2/room-a/personal/alice/todos/todo3'),
    { ...ownTodo, revision: 2, completed: 'yes' }));
  await assertFails(set(dbRef(alice, 'roomsV2/room-a/personal/alice/todos/todo3'),
    { ...ownTodo, revision: 2, isAdmin: true }));
  await assertSucceeds(set(dbRef(alice, 'roomsV2/room-a/personal/alice/todos/todo3'),
    { ...ownTodo, revision: 2, text: '更新できたToDo' }));
  await assertFails(set(dbRef(bob, 'roomsV2/room-a/personal/alice/todos/todo3'),
    { ...ownTodo, revision: 3, text: '他人の上書き' }));
  await assertFails(get(dbRef(bob, 'roomsV2/room-a/personal/alice/todos')));
  await assertFails(get(dbRef(chief, 'roomsV2/room-a/personal/alice/todos'))); // admin is not the private owner
  await assertFails(get(dbRef(alice, 'roomsV2/room-a/personal/bob/todos')));
  await assertFails(get(dbRef(alice, 'roomsV2/room-b/personal/alice/todos')));
  await assertFails(get(dbRef(alice, 'roomsV2/room-a/personal/alice'))); // no private-root read
  await assertSucceeds(get(dbRef(alice, 'roomsV2/room-a/personal/alice/inbox')));
  await assertFails(get(dbRef(bob, 'roomsV2/room-a/personal/alice/inbox')));
  await assertFails(set(dbRef(alice, 'roomsV2/room-a/personal/alice/inbox/event2'), { body: '偽通知' }));
  await assertSucceeds(set(dbRef(alice, 'roomsV2/room-a/personal/alice/inboxRead/event1'), true));
  await assertFails(set(dbRef(alice, 'roomsV2/room-a/personal/alice/inboxRead/event1'), 'incorrect-type'));

  // A client cannot grant itself membership or escalate another member.
  await assertSucceeds(get(dbRef(alice, 'roomsV2/room-a/access/members/alice')));
  await assertFails(get(dbRef(alice, 'roomsV2/room-a/access/members/bob')));
  await assertFails(set(dbRef(outsider, 'roomsV2/room-a/access/members/charlie'), 'admin'));
  await assertFails(set(dbRef(alice, 'roomsV2/room-a/access/members/alice'), 'admin'));
  await assertFails(set(dbRef(alice, 'roomsV2/room-a/access/members/bob'), 'editor'));

  // Ver.570: a browser cannot add the trusted replay marker, even with a
  // multi-location update of its otherwise writable personal and shared paths.
  await assertFails(update(dbRef(alice, 'roomsV2/room-a'), {
    'shared/tasks/forged-promotion': { title: '偽一括更新', revision: 1 },
    'personal/alice/todos/todo1': { id: 'todo1', ownerUid: 'alice', text: '提出', revision: 4, completed: true },
    'operations/promotions/alice/fake': { taskId: 'forged-promotion' }
  }));
  const intent = {
    todoId: 'todo1', expectedRevision: 3, requestId: 'operationA',
    title: 'タスク化', description: '本文'
  };
  const trusted = { uid: 'alice', generatedTaskId: 'promotedTask', now: 1761876000000 };
  // The SDK may first call a transaction with an uncached null room even when
  // the Emulator has data. Unlike get(), the live listener keeps the room cache
  // populated for the whole transaction, mirroring Classic's canonical writer.
  await env.withSecurityRulesDisabled(async admin => {
    const roomRef = dbRef(admin, 'roomsV2/room-a');
    let stopRoomRead = null;
    try {
      const initial = await new Promise((resolve, reject) => {
        stopRoomRead = onValue(roomRef, snapshot => resolve(snapshot.val()), reject);
      });
      assert.equal(initial?.personal?.alice?.todos?.todo1?.revision, 3,
        'The authoritative private ToDo must be loaded before transaction');
      assert.equal(initial?.access?.members?.alice, 'editor',
        'The authoritative membership must be loaded before transaction');
      let lastAction = 'none';
      const tx = await runTransaction(roomRef, current => {
        const planned = planRoomTodoPromotionV570(current, intent, trusted);
        lastAction = planned.action;
        return planned.action === 'commit' ? planned.room : undefined;
      }, { applyLocally: false });
      assert.equal(tx.committed, true,
        'Room atomic commit was aborted; last candidate action: ' + lastAction);
      assert.equal(lastAction, 'commit');
      const replay = planRoomTodoPromotionV570(tx.snapshot.val(), intent, {
        ...trusted, generatedTaskId: 'differentTask', now: trusted.now + 1
      });
      assert.equal(replay.action, 'replayed');
      assert.equal(replay.taskId, 'promotedTask');
      const stale = planRoomTodoPromotionV570(tx.snapshot.val(), {
        ...intent, requestId: 'operationB'
      }, { ...trusted, generatedTaskId: 'differentTask' });
      assert.equal(stale.action, 'deny');
      assert.equal(stale.reason, 'stale-or-foreign-todo');

      // The same request in a new transaction must NOT create a second task.
      let repeatedAction = 'none';
      const repeated = await runTransaction(roomRef, current => {
        const planned = planRoomTodoPromotionV570(current, intent, {
          ...trusted, generatedTaskId: 'differentTask', now: trusted.now + 2
        });
        repeatedAction = planned.action;
        return planned.action === 'commit' ? planned.room : undefined;
      }, { applyLocally: false });
      assert.equal(repeated.committed, false, 'Idempotent replay must not write');
      assert.equal(repeatedAction, 'replayed');

      const current = (await get(roomRef)).val();
      assert.equal(current.shared.tasks.promotedTask.revision, 1);
      assert.equal(current.shared.tasks.differentTask, undefined);
      assert.equal(current.personal.alice.todos.todo1.revision, 4);
      assert.equal(current.personal.alice.todos.todo1.completed, true);
      assert.equal(Object.keys(current.operations.promotions.alice).length, 1);
    } finally {
      stopRoomRead?.();
    }
  });
  const promotedTask = await get(dbRef(alice, 'roomsV2/room-a/shared/tasks/promotedTask'));
  const promotedTodo = await get(dbRef(alice, 'roomsV2/room-a/personal/alice/todos/todo1'));
  assert.deepEqual(promotedTask.val(), { title: 'タスク化', description: '本文', revision: 1 });
  assert.equal(promotedTodo.val().revision, 4);
  assert.equal(promotedTodo.val().completed, true);
  await assertFails(get(dbRef(alice, 'roomsV2/room-a/operations/promotions/alice/operationA')));
  await assertFails(get(dbRef(bob, 'roomsV2/room-a/personal/alice/todos/todo1')));

  // Ver.572: the request boundary is exercised with a TEST DOUBLE for
  // Firebase token verification and a privileged RTDB transaction in Emulator.
  // No real ID token or public Cloud Function is created here.
  await env.withSecurityRulesDisabled(async admin => {
    await set(dbRef(admin, 'roomsV2/room-a/personal/alice/todos/apiTodo'), {
      id: 'apiTodo', ownerUid: 'alice', text: '受付の検証', revision: 1, completed: false
    });
  });
  const demoToken = 'demo-id-token-alice-1234567';
  let emailVerified = true;
  const service = {
    expectedProjectId: 'demo-task-kanri-v568',
    async verifyIdToken(token, checkRevoked) {
      assert.equal(checkRevoked, true);
      if (token !== demoToken) throw new Error('test-token-rejected');
      return { uid: 'alice', aud: this.expectedProjectId,
        iss: 'https://securetoken.google.com/' + this.expectedProjectId,
        email_verified: emailVerified, firebase: { sign_in_provider: 'password' } };
    },
    makeTaskId: () => 'apiPromotedTask',
    now: () => 1761876000001,
    async transactRoom(roomId, updateRoom) {
      // RulesTestEnvironment.withSecurityRulesDisabled returns Promise<void>,
      // NOT the callback's TransactionResult. Capture it before context cleanup.
      let committedTransaction;
      await env.withSecurityRulesDisabled(async admin => {
        const roomRef = dbRef(admin, 'roomsV2/' + roomId);
        let stop = null;
        try {
          await new Promise((resolve, reject) => {
            stop = onValue(roomRef, snapshot => resolve(snapshot.val()), reject);
          });
          committedTransaction = await runTransaction(roomRef, updateRoom, { applyLocally: false });
        } finally {
          stop?.();
        }
      });
      return committedTransaction;
    }
  };
  const request = {
    authorizationHeader: 'Bearer ' + demoToken, roomId: 'room-a',
    intent: { todoId: 'apiTodo', expectedRevision: 1, requestId: 'apiRequest',
      title: '安全な受付', description: 'トランザクションの検証' }
  };
  // The historical Rules proof now exercises the current formal writer contract.
  // Neither the old Rules fixture nor the browser may provide approval.
  emailVerified = false;
  assert.deepEqual(await handleRoomTodoPromotionV572(request, service),
    { status: 'unauthenticated' });
  emailVerified = true;
  await env.withSecurityRulesDisabled(async admin => {
    await set(dbRef(admin, 'roomsV2/room-a/internal/identities/alice/approved'), false);
  });
  assert.deepEqual(await handleRoomTodoPromotionV572(request, service),
    { status: 'forbidden' });
  await env.withSecurityRulesDisabled(async admin => {
    await set(dbRef(admin, 'roomsV2/room-a/internal/identities/alice/approved'), true);
    const pending = await get(dbRef(admin, 'roomsV2/room-a/personal/alice/todos/apiTodo'));
    assert.equal(pending.val().revision, 1);
    assert.equal(pending.val().completed, false);
    assert.equal((await get(dbRef(admin, 'roomsV2/room-a/shared/tasks/apiPromotedTask'))).exists(), false);
  });
  assert.deepEqual(await handleRoomTodoPromotionV572(request, service),
    { status: 'created', taskId: 'apiPromotedTask' });
  assert.deepEqual(await handleRoomTodoPromotionV572(request, service),
    { status: 'already-applied', taskId: 'apiPromotedTask' });
  const actualTask = await get(dbRef(alice, 'roomsV2/room-a/shared/tasks/apiPromotedTask'));
  const actualTodo = await get(dbRef(alice, 'roomsV2/room-a/personal/alice/todos/apiTodo'));
  assert.equal(actualTask.val().revision, 1);
  assert.equal(actualTodo.val().revision, 2);
  assert.equal(actualTodo.val().completed, true);
  await assertFails(get(dbRef(alice, 'roomsV2/room-a/operations/promotions/alice/apiRequest')));

  // Revocation is enforced on the next rules-checked read/write.
  await env.withSecurityRulesDisabled(async admin => {
    await set(dbRef(admin, 'roomsV2/room-a/access/members/alice'), null);
  });
  await assertFails(get(dbRef(alice, 'roomsV2/room-a/shared/tasks')));
  await assertFails(set(dbRef(alice, 'roomsV2/room-a/shared/tasks/after-revoke'), { title: '拒否', revision: 1 }));
  await assertFails(get(dbRef(alice, 'roomsV2/room-a/personal/alice/todos')));
  assert.deepEqual(await handleRoomTodoPromotionV572(request, service), { status: 'forbidden' });

  console.log('VER572_CANDIDATE_RULES_AUTH_BOUNDARY_PASSED: mock token and isolated demo Emulator only');
} finally {
  await env.cleanup();
}
