import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = relative => fs.readFileSync(path.join(ROOT, relative), 'utf8');

test('Ver.244 product: memo and start-date user writes remain child transactions while task body remains app-owned', () => {
  const core = read('work-features-v167.js');

  const writer = read('workspace-memo-v539.js');
  assert.match(core, /window\.WorkBoardMemoPersistenceV539\.create\(/);
  assert.match(core, /return memoRepository\.commit\(next, expectedRevision\)/);
  assert.match(core, /memoRepository\.remove\(id, expectedRevision\)/);
  assert.ok(writer.includes('roomsV2/${state.roomId}/shared/businessMemos/${next.id}'));
  assert.match(writer, /runTransaction\(ref\(state\.db/);
  assert.match(writer, /finiteRevision\(current\.revision\) !== finiteRevision\(expectedRevision\)/);
  const startWriter = read('workspace-start-date-v548.js');
  assert.match(core, /window\.WorkBoardStartDatePersistenceV548\.create\(/);
  assert.match(core, /startDateRepository\.save\(id, nextDate, expected\)/);
  assert.ok(startWriter.includes('roomsV2/${state.roomId}/shared/taskStarts/${id}'));
  assert.match(startWriter, /runTransaction\(ref\(state\.db,/);
  assert.match(startWriter, /finiteRevision\(current\?\.revision\) !== expected/);
  assert.ok(!core.includes('runTransaction(ref(featureState.db, `roomsV2/${featureState.roomId}/shared/taskStarts/${id}`)'), 'only the shared writer owns the start-date save');
  assert.doesNotMatch(core, /runTransaction\(ref\(featureState\.db, `roomsV2\/\$\{featureState\.roomId\}\/shared\/tasks\/\$\{id\}`\)/,
    'work-feature core must not become a second owner of canonical task-body writes');
});

test('Ver.244/549 product: orphan cleanup delegates to shared owner and retains double-check and child revision guard', () => {
  const core = read('work-features-v167.js');
  const writer = read('workspace-start-date-v548.js');
  const cleanup = core.match(/async function cleanupOrphanStarts\(\) \{([\s\S]*?)\n  \}/)?.[1] || '';

  assert.ok(cleanup, 'cleanupOrphanStarts must remain inspectable');
  assert.match(cleanup, /return startDateRepository\.cleanupOrphans\(\)/);
  assert.match(writer, /if \(!state\.tasksLoaded \|\| !state\.startsLoaded\) return/);
  assert.match(writer, /const orphanIds = Object\.keys\(state\.taskStarts \|\| \{\}\)\.filter\(id => !state\.tasks\[id\]\)/);
  assert.match(writer, /const \{ ref, get, runTransaction \} = firebaseModules/);
  assert.ok(writer.includes('roomsV2/${state.roomId}/shared/tasks/${id}'));
  assert.ok(writer.includes('roomsV2/${state.roomId}/shared/taskStarts/${id}'));
  assert.match(writer, /const taskSnapshot = await get\(taskRef\)/);
  assert.match(writer, /const startSnapshot = await get\(startRef\)/);
  assert.match(writer, /const taskRecheck = await get\(taskRef\)/);
  assert.match(writer, /runTransaction\(startRef, current =>/);
  assert.match(writer, /finiteRevision\(current\.revision\) !== expectedRevision/);
  assert.doesNotMatch(writer, /\bset\(/,
    'remote orphan cleanup must not perform an unguarded set(null) delete');
  assert.doesNotMatch(cleanup, /runTransaction|firebaseModules|localStorage/,
    'the caller must delegate deletion without creating another writer');
});

// Ver.525: original Ver.190 CSS, presentation and cached URL assertions consolidated under current work-feature owner.
