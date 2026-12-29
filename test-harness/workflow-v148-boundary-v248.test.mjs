import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = relative => fs.readFileSync(path.join(ROOT, relative), 'utf8');

const workflow = read('workflow-core-v150.js');

test('Ver.248 product: dependency write commits only against rendered expected base', () => {
  assert.match(workflow, /async function writeDependencies\(taskId,ids,expectedIds\)/);
  assert.match(workflow, /sameIdList\(current,expected,id\)/);
  assert.match(workflow, /conflict:true/);
});

test('Ver.248 product: relation root transaction protects direct base and repairs reverse-only edges', () => {
  assert.match(workflow, /async function writeRelations\(taskId,ids,expectedIds\)/);
  assert.match(workflow, /const direct=normalizeIdList\(next\[id\],id\)/);
  assert.match(workflow, /sameIdList\(direct,expected,id\)/);
  assert.match(workflow, /Object\.entries\(next\).*map&&typeof map==='object'&&map\[id\]===true/s);
});

test('Ver.245 product: v150 workflow child ownership remains unchanged and canonical tasks stay app-owned', () => {
  const core = read('workflow-core-v150.js');
  assert.match(core, /workflowV148\/dependencies\/\$\{(?:taskId|id)\}/);
  assert.match(core, /workflowV148\/savedViews\/\$\{(?:id|key)\}/);
  assert.match(core, /workflowV148\/relations/);
  assert.doesNotMatch(core, /writeReminder\(/, 'reminders have one writer (workspace-reminder-v541)');
  assert.ok((core.match(/runTransaction\(/g) || []).length >= 3);
  assert.doesNotMatch(core, /shared\/tasks(?:\/|`)/);
  assert.doesNotMatch(core, /MutationObserver/);
  assert.doesNotMatch(core, /addEventListener\(/);
});

test('Ver.245 product: v152 reminder writer commits only when the server value matches the expected base', () => {
  const v152 = read('workflow-v152.js');
  const writer = v152.match(/async function writeReminder\([\s\S]*?\n  \}\n  Base\.writeReminder=writeReminder/)?.[0] || '';

  const sharedWriter = read('workspace-reminder-v541.js');
  assert.ok(writer, 'writeReminder must remain inspectable');
  assert.match(writer, /expectedReminder/);
  assert.match(writer, /arguments\.length >= 4/);
  assert.match(writer, /reminderPersistence\.write\(taskId, item, userKey\(user\), expectedReminder/);
  assert.match(sharedWriter, /runTransaction\(target, current =>/);
  assert.match(sharedWriter, /sameReminderValue\(current, expected\)/);
  assert.match(sharedWriter, /tx\.snapshot/);
  assert.match(sharedWriter, /conflict: true/);
  assert.match(sharedWriter, /最新の内容を反映しました/);
  assert.match(sharedWriter, /\/personal\/' \+ ownerUid \+ '\/reminders\//);
  assert.match(sharedWriter, /applyLocally: false/);
  assert.doesNotMatch(sharedWriter, /r\.set\(target/);
  assert.doesNotMatch(sharedWriter, /r\.remove\(target/);
  assert.doesNotMatch(sharedWriter, /r\.get\(target/);

  const eventWriter = read('workspace-inbox-event-v543.js');
  assert.match(v152, /window\.WorkBoardInboxEventV543\.create\(/);
  assert.match(eventWriter, /\/personal\/' \+ recipientUid \+ '\/inbox\//);
  assert.match(eventWriter, /runTransaction\(target,current=>current\|\|item,\{applyLocally:false\}\)/);
  const archiveOwner = read('workspace-archive-v540.js');
  assert.match(v152, /window\.WorkBoardArchivePersistenceV540\.create\(/);
  assert.match(archiveOwner, /workflowV152\/archives\//);
  assert.match(archiveOwner, /runTransaction\(target/);
  assert.match(archiveOwner, /if \(!same\(current, expected\)\)/);
  const duplicateOwner = read('workspace-duplicate-meta-v545.js');
  assert.match(v152, /window\.WorkBoardDuplicateMetaV545\.create\(/);
  assert.match(duplicateOwner, /workflowV152\/duplicates\//);
  assert.match(duplicateOwner, /runTransaction\(target, current =>/);
  assert.doesNotMatch(v152, /shared\/tasks(?:\/|`)/);
});

test('Ver.245 product: app does not directly own workflowV148 or workflowV152 persistence paths', () => {
  const app = read('app.js');
  assert.doesNotMatch(app, /workflowV148/);
  assert.doesNotMatch(app, /workflowV152/);
  assert.doesNotMatch(app, /WorkBoardWorkflowV(?:148|150|152)/);
});
