import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = relative => fs.readFileSync(path.join(ROOT, relative), 'utf8');
const observer = read('inbox-events-v183.js');
const workflow = read('workflow-v152.js');
const inboxWriter = read('workspace-inbox-event-v543.js');

test('legacy v253 migration never overwrites an existing v254 event and removes only the aggregate after scanning it', () => {
  const migrate = observer.match(/function migrateLegacyPending\(\)\{([\s\S]*?)\n  \}/)?.[1] || '';
  assert.match(migrate, /Object\.values\(raw&&typeof raw==='object'\?raw:\{\}\)/);
  assert.match(migrate, /if\(!localStorage\.getItem\(storageKey\)\)localStorage\.setItem\(storageKey,JSON\.stringify\(entry\)\)/);
  assert.match(migrate, /localStorage\.removeItem\(legacyPendingStorageKey\)/);
  assert.ok(migrate.indexOf('if(!localStorage.getItem(storageKey))') < migrate.indexOf('localStorage.removeItem(legacyPendingStorageKey)'));
});

test('queue and clear remain event-key scoped so one tab cannot erase an unrelated pending event', () => {
  const queue = observer.match(/function queuePending\(recipient,id,event\)\{([\s\S]*?)\n  \}/)?.[1] || '';
  const clear = observer.match(/function clearPending\(recipient,id\)\{([^\n]*)\}/)?.[1] || '';
  assert.match(queue, /pendingEventStorageKey\(recipient,id\)/);
  assert.match(queue, /localStorage\.setItem\(storageKey,JSON\.stringify\(entry\)\)/);
  assert.match(clear, /localStorage\.removeItem\(pendingEventStorageKey\(recipient,id\)\)/);
  assert.doesNotMatch(queue, /localStorage\.setItem\(legacyPendingStorageKey/);
  assert.doesNotMatch(clear, /pendingStoragePrefix|legacyPendingStorageKey/);
});

test('flush uses a snapshot but clears only successful event keys; later events remain eligible for retry', () => {
  const flush = observer.match(/async function flushPending\(\)\{([\s\S]*?)\n  \}/)?.[1] || '';
  assert.match(flush, /const entries=Object\.values\(readPending\(\)\)/);
  assert.match(flush, /await W\.writeInboxEvent\(entry\.recipient,entry\.id,entry\.event\)/);
  assert.match(flush, /if\(result\?\.ok\)\{clearPending\(entry\.recipient,entry\.id\);delivered\+=1\}/);
  assert.doesNotMatch(flush, /localStorage\.clear|removeItem\(legacyPendingStorageKey\)/);
});

test('server writer keeps deterministic event ids idempotent when two tabs flush the same key', () => {
  assert.match(inboxWriter, /\/personal\/' \+ recipientUid \+ '\/inbox\//);
  assert.match(inboxWriter, /runTransaction\(target,current=>current\|\|item,\{applyLocally:false\}\)/);
});


// Ver.503: retain Ver.261 per-event pending contracts with their original assertions.
{
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = relative => fs.readFileSync(path.join(ROOT, relative), 'utf8');
const observer = read('inbox-events-v183.js');
const workflow = read('workflow-v152.js');
const inboxWriter = read('workspace-inbox-event-v543.js');

test('pending events remain room-shared through per-event keys while flush single-flight stays per runtime', () => {
  assert.match(observer, /legacyPendingStorageKey=`work-board-inbox-pending-v253:\$\{W\.ROOM_ID\}`/);
  assert.match(observer, /pendingStoragePrefix=`work-board-inbox-pending-v254:\$\{W\.ROOM_ID\}:/);
  assert.match(observer, /function pendingEventStorageKey\(recipient,id\)/);
  assert.match(observer, /let previous=null,pollTimer=0,flushPromise=null,remoteReady=false/);
  assert.match(observer, /if\(flushPromise\)return flushPromise/);
  assert.doesNotMatch(observer, /BroadcastChannel|navigator\.locks|storage\s*event/i);
});

test('each successful pending event clears only its own storage key while failed events remain durable', () => {
  assert.match(observer, /if\(result\?\.ok\)\{clearPending\(entry\.recipient,entry\.id\);delivered\+=1\}/);
  assert.match(observer, /function clearPending\(recipient,id\)\{migrateLegacyPending\(\);try\{localStorage\.removeItem\(pendingEventStorageKey\(recipient,id\)\)\}catch\(_\)\{\}\}/);
  assert.doesNotMatch(observer, /function writePending\(map\)/);
});

test('server inbox writer remains deterministic-id idempotent for concurrent tab retries', () => {
  assert.match(inboxWriter, /runTransaction\(target,current=>current\|\|item,\{applyLocally:false\}\)/);
});

test('local-only inbox writes report ok:true so transient queue entries can be cleared', () => {
  assert.match(inboxWriter, /const localOnly = getRemoteState\(\) === 'local-only'/);
  assert.match(inboxWriter, /return \{ ok: localOnly, localOnly \}/);
  assert.match(observer, /if\(result\?\.ok\)clearPending\(recipient,id\)/);
});
}

// Ver.503: retain Ver.262 enqueue contracts with their original assertions.
{
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = relative => fs.readFileSync(path.join(ROOT, relative), 'utf8');

test('Ver.254 product: pending enqueue writes one event key and legacy aggregate is migration-only', () => {
  const source = read('inbox-events-v183.js');

  assert.match(source, /const legacyPendingStorageKey=`work-board-inbox-pending-v253:\$\{W\.ROOM_ID\}`/);
  assert.match(source, /const pendingStoragePrefix=`work-board-inbox-pending-v254:\$\{W\.ROOM_ID\}:/);
  assert.match(source, /function pendingEventStorageKey\(recipient,id\)/);
  assert.match(source, /function migrateLegacyPending\(\)/);
  assert.match(source, /localStorage\.removeItem\(legacyPendingStorageKey\)/);

  const queue = source.match(/function queuePending\(recipient,id,event\)\{([\s\S]*?)\n  \}/)?.[1] || '';
  assert.match(queue, /pendingEventStorageKey\(recipient,id\)/);
  assert.match(queue, /localStorage\.setItem\(storageKey,JSON\.stringify\(entry\)\)/);
  assert.doesNotMatch(queue, /writePending|Object\.fromEntries/);

  const clear = source.match(/function clearPending\(recipient,id\)\{([^\n]*)\}/)?.[1] || '';
  assert.match(clear, /localStorage\.removeItem\(pendingEventStorageKey\(recipient,id\)\)/);
  assert.doesNotMatch(source, /function writePending\(map\)/);
});

test('Ver.254 product: delivery still persists before remote write and clears only on success', () => {
  const source = read('inbox-events-v183.js');
  const deliver = source.match(/async function deliver\(recipient,id,event\)\{([\s\S]*?)\n  \}/)?.[1] || '';

  assert.match(deliver, /queuePending\(recipient,id,event\)/);
  assert.match(deliver, /await W\.writeInboxEvent\(recipient,id,event\)/);
  assert.ok(deliver.indexOf('queuePending(recipient,id,event)') < deliver.indexOf('await W.writeInboxEvent(recipient,id,event)'));
  assert.match(deliver, /if\(result\?\.ok\)clearPending\(recipient,id\)/);
});

test('Ver.254 product: per-event scan keeps the 200 item and 14 day queue boundaries', () => {
  const source = read('inbox-events-v183.js');
  assert.match(source, /PENDING_LIMIT=200,PENDING_MAX_AGE=14\*24\*60\*60\*1000/);
  assert.match(source, /key\?\.startsWith\(pendingStoragePrefix\)/);
  assert.match(source, /entries\.splice\(0,Math\.max\(0,entries\.length-PENDING_LIMIT\)\)/);
  assert.match(source, /Date\.now\(\)-queuedAt>PENDING_MAX_AGE/);
});
}
