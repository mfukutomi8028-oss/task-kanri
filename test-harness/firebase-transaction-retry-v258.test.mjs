import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = relative => fs.readFileSync(path.join(ROOT, relative), 'utf8');

function block(source, startToken, endToken) {
  const start = source.indexOf(startToken);
  const end = source.indexOf(endToken, start + startToken.length);
  assert.ok(start >= 0 && end > start, `${startToken} block must exist`);
  return source.slice(start, end);
}

test('Ver.258 audit remains valid in Ver.252 or later product releases', () => {
  const match = read('release-manifest.js').match(/const VERSION = '(\d+)'/);
  assert.ok(match && Number(match[1]) >= 252);
});

test('comment writers reuse the one logged-in connection owned by board-session', () => {
  const source = read('comment-reactions-v191.js');
  const firebase = block(source, 'async function firebase()', '\n  function showMessage');
  assert.match(firebase, /await window\.WorkBoardSession\.ready/);
  assert.match(firebase, /if \(!session\.account\) throw new Error/);
  assert.doesNotMatch(source, /initializeApp|getDatabase|firebase-app\.js|firebase-database\.js/);
  const reaction = block(source, 'async function toggleReaction', '\n  function openReply');
  const reply = block(source, 'async function saveRemoteReply', '\n  async function handleReplySubmit');
  for (const writer of [reaction, reply]) assert.equal((writer.match(/await firebase\(\)/g) || []).length, 1);
});

test('reaction transaction failure stays non-optimistic and always releases the operation busy state', () => {
  const source = read('comment-reactions-v191.js');
  const reaction = block(source, 'async function toggleReaction', '\n  function openReply');
  const acquire = reaction.indexOf('const api = await firebase()');
  const transaction = reaction.indexOf('await api.runTransaction');
  const cacheWrite = reaction.indexOf('writeCachedTask(taskId, saved)');
  const finallyIndex = reaction.indexOf('} finally {');
  assert.ok(acquire >= 0 && transaction > acquire && cacheWrite > transaction && finallyIndex > transaction);
  assert.match(reaction.slice(finallyIndex), /busy\.delete\(operation\)/);
  assert.doesNotMatch(reaction.slice(0, transaction), /writeCachedTask\(/);
});

test('reply transaction failure preserves draft and reply target until a committed retry succeeds', () => {
  const source = read('comment-reactions-v191.js');
  const submit = block(source, 'async function handleReplySubmit', '\n  function closePickers');
  const save = submit.indexOf('await saveRemoteReply');
  const clear = submit.indexOf("textarea.value = ''");
  const cancel = submit.indexOf('cancelReply()', save);
  const catchIndex = submit.indexOf('} catch (error) {');
  assert.ok(save >= 0 && clear > save && cancel > save && catchIndex > cancel,
    'reply draft and reply target must clear only after saveRemoteReply succeeds');
  const catchBody = submit.slice(catchIndex);
  assert.doesNotMatch(catchBody, /textarea\.value\s*=\s*''/);
  assert.doesNotMatch(catchBody, /cancelReply\(\)/);
  assert.match(catchBody, /if \(submit\) submit\.disabled = false/);
});

test('reaction import failure is contained by catch/finally without optimistic cache mutation before Firebase resolves', () => {
  const source = read('comment-reactions-v191.js');
  const toggle = block(source, 'async function toggleReaction', '\n  function openReply');
  const firebaseAwait = toggle.indexOf('const api = await firebase()');
  const firstCacheWrite = toggle.indexOf('writeCachedTask(taskId, saved)');
  const catchIndex = toggle.indexOf('} catch (error) {');
  const finallyIndex = toggle.indexOf('} finally {');
  const busyClear = toggle.indexOf('busy.delete(operation)');
  const enableButtons = toggle.indexOf('button.disabled = false');

  assert.ok(firebaseAwait >= 0, 'reaction writer must await Firebase module initialization');
  assert.ok(firstCacheWrite > firebaseAwait, 'local cache must not mutate before Firebase resolves and transaction returns');
  assert.ok(catchIndex > firebaseAwait && finallyIndex > catchIndex,
    'Firebase initialization failure must flow through writer catch/finally');
  assert.ok(busyClear > finallyIndex && enableButtons > busyClear,
    'failed writer must clear busy state and re-enable reaction controls');
});

test('Ver.505 retired Ver.255-257 Firebase retry Protocol suites stay absent', () => {
  assert.equal(fs.existsSync(path.join(ROOT, 'test-harness', 'firebase-module-retry-v255.test.mjs')), false,
    'retired Firebase retry Protocol must not reappear: firebase-module-retry-v255.test.mjs');
  assert.equal(fs.existsSync(path.join(ROOT, 'test-harness', 'firebase-singleflight-v256.test.mjs')), false,
    'retired Firebase retry Protocol must not reappear: firebase-singleflight-v256.test.mjs');
  assert.equal(fs.existsSync(path.join(ROOT, 'test-harness', 'firebase-init-retry-v257.test.mjs')), false,
    'retired Firebase retry Protocol must not reappear: firebase-init-retry-v257.test.mjs');
});
