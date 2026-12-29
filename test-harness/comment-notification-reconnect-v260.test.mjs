import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = relative => fs.readFileSync(path.join(ROOT, relative), 'utf8');
const observer = read('inbox-events-v183.js');
const workflow = read('workflow-v152.js');
const eventWriter = read('workspace-inbox-event-v543.js');

test('failed observer deliveries are persisted per event before write and removed only after ok:true', () => {
  assert.match(observer, /legacyPendingStorageKey=`work-board-inbox-pending-v253:\$\{W\.ROOM_ID\}`/);
  assert.match(observer, /pendingStoragePrefix=`work-board-inbox-pending-v254:\$\{W\.ROOM_ID\}:/);
  assert.match(observer, /function pendingEventStorageKey\(recipient,id\)/);
  const deliverStart = observer.indexOf('async function deliver(recipient,id,event)');
  const deliverEnd = observer.indexOf('\n  async function flushPending()', deliverStart);
  assert.ok(deliverStart >= 0 && deliverEnd > deliverStart, 'deliver block must exist');
  const block = observer.slice(deliverStart, deliverEnd);
  const queue = block.indexOf('queuePending(recipient,id,event)');
  const write = block.indexOf('await W.writeInboxEvent(recipient,id,event)');
  const clear = block.indexOf('if(result?.ok)clearPending(recipient,id)');
  assert.ok(queue >= 0 && write > queue && clear > write,
    'fallback event must be durable before delivery and cleared only after a confirmed successful write');
});

test('pending fallback queue remains bounded, expires old entries, migrates legacy storage, and does not flush without a remote connection', () => {
  assert.match(observer, /PENDING_LIMIT=200,PENDING_MAX_AGE=14\*24\*60\*60\*1000/);
  assert.match(observer, /Date\.now\(\)-queuedAt>PENDING_MAX_AGE/);
  assert.match(observer, /entries\.splice\(0,Math\.max\(0,entries\.length-PENDING_LIMIT\)\)/);
  assert.match(observer, /function migrateLegacyPending\(\)/);
  assert.match(observer, /localStorage\.removeItem\(legacyPendingStorageKey\)/);
  assert.match(observer, /if\(!remoteReady\)return\{ok:false,offline:true\}/);
});

test('remote startup and later task snapshots retry retained events through the same inbox writer', () => {
  assert.match(observer, /if\(remoteReady\)void flushPending\(\)/);
  assert.match(observer, /if\(r\)\{remoteReady=true;await flushPending\(\);const ref=/);
  assert.match(observer, /await W\.writeInboxEvent\(entry\.recipient,entry\.id,entry\.event\)/);
});

test('deterministic reply and reaction event ids remain unchanged and server inbox writes stay idempotent', () => {
  assert.match(observer, /eventId\(kind,id,cid,recipient\)/);
  assert.match(observer, /eventId\('reaction',taskId,cid,emoji,reactor,nextRevision\)/);
  assert.match(eventWriter, /runTransaction\(target,current=>current\|\|item,\{applyLocally:false\}\)/);
});

// Ver.499: The original Ver.259 notification fallback assertions remain unchanged.
{
test('observer fallback and inbox storage remain idempotent across retries and reconnects', () => {
  assert.match(observer, /previous=current;[\s\S]*?Promise\.allSettled\(jobs\)/,
    'observer may advance its task baseline because failed events are retained independently');
  assert.match(observer, /queuePending\(recipient,id,event\)[\s\S]*?W\.writeInboxEvent\(recipient,id,event\)[\s\S]*?if\(result\?\.ok\)clearPending\(recipient,id\)/,
    'observer fallback must retain failed deterministic events until a confirmed successful write');
  assert.match(workflow, /if\(!data\.inbox\[user\]\[id\]\)data\.inbox\[user\]\[id\]=item/,
    'local inbox cache must preserve one record per deterministic id');
  assert.match(eventWriter, /runTransaction\(target,current=>current\|\|item,\{applyLocally:false\}\)/,
    'remote inbox writer must preserve the first event at the shared deterministic id');
  assert.match(eventWriter, /catch \(error\) \{[\s\S]*?log\('Ver\.152 inbox write failed', error\);[\s\S]*?return \{ ok: false \};/,
    'transient inbox failure must be reported without throwing into the already-committed task writer');
});
}
