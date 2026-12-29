import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = relative => fs.readFileSync(path.join(ROOT, relative), 'utf8');

test('user registration keeps the proven shared-meta transaction boundary', () => {
  const source = read('user-registration-v191.js');

  assert.match(source, /roomsV2\/\$\{roomId\(\)\}\/shared\/meta/);
  assert.match(source, /runTransaction\(metaRef,current=>/);
  assert.match(source, /const users=Array\.isArray\(meta\.users\)\?\[\.\.\.meta\.users\]/,
    'each transaction retry must derive the user list from the latest server meta');
  assert.match(source, /if\(hasUser\(users,name\)\)\{duplicate=true;return\}/,
    'same-name additions must abort inside the transaction');
  assert.match(source, /for\(const field of \['users','userColors','usersUpdatedAt'\]\)revisions\[field\]=Number\(revisions\[field\]\|\|0\)\+1/,
    'all three user meta revisions must advance atomically');
});

test('Ver.235 reply notifications include the replied-to author and strip local compatibility markers from notification text', () => {
  const inbox = read('inbox-events-v183.js');

  assert.match(inbox, /function replyInfo\(comment\)/);
  assert.match(inbox, /comment\?\.replyTo/);
  assert.match(inbox, /wb-reply:/);
  assert.match(inbox, /const replyAuthor=String\(parent\?\.author\|\|''\)/);
  assert.match(inbox, /if\(replyAuthor\)recipients\.add\(replyAuthor\)/);
  assert.match(inbox, /コメントに返信がありました/);
  assert.match(inbox, /short\(reply\.text,100\)/,
    'notification body must use marker-free reply text');
});
