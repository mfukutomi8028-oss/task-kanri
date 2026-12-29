import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { discoverProtocolTests } from './run-protocol.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');
const readJson = file => JSON.parse(read(file));

// This is an audit detector, NOT an acceptance test for authorization.
// Literal open rules are recorded as a known HIGH-risk repository baseline;
// production Firebase Console deployment state has not been inspected.
function unconditionalGrants(node, prefix = '') {
  const found = [];
  if (!node || typeof node !== 'object' || Array.isArray(node)) return found;
  for (const [key, value] of Object.entries(node)) {
    if ((key === '.read' || key === '.write') &&
      (value === true || (typeof value === 'string' && value.trim() === 'true'))) {
      found.push(prefix + '/' + key);
    } else if (!key.startsWith('.') && value !== null && typeof value === 'object') {
      found.push(...unconditionalGrants(value, prefix + '/' + key));
    }
  }
  return found.sort();
}

test('Ver.449 risk detector identifies unconditional grants but does not label conditional rules safe', () => {
  const insecure = { rooms: { '$roomId': { '.read': 'true', '.write': true } } };
  assert.deepEqual(unconditionalGrants(insecure), ['/rooms/$roomId/.read', '/rooms/$roomId/.write']);
  const conditional = { rooms: { '$roomId': {
    '.read': 'auth != null && auth.uid === $roomId',
    '.write': 'auth != null && auth.uid === $roomId'
  } } };
  assert.deepEqual(unconditionalGrants(conditional), []);
  // An empty detector result does NOT prove a conditional rule is secure.
});

test('repository rules deny by default; only the lookups by an unguessable code are open', () => {
  const file = readJson('firebase-rules.json');
  // 受付フォームの見出し、送った人が見る状況と返信、招待された人が見る1件だけ。推測できない番号を知らないと読めず、一覧も取れない。
  assert.deepEqual(unconditionalGrants(file.rules), ['/intakeForms/$token/.read', '/intakeStatus/$board/$id/.read', '/roomsV2/$board/access/guestInvites/$token/.read', '/roomsV2/$board/access/invites/$token/.read']);
  for (const kind of ['invites', 'guestInvites']) assert.match(file.rules.roomsV2.$board.access[kind]['.read'], /'admin'/, 'only admins may list invitations');
  for (const open of ['intakeForms', 'intakeStatus']) assert.equal(file.rules[open]['.read'], undefined, `${open} must not be listable`);
  assert.equal(file.rules.intakeStatus.$board['.read'], undefined);
  assert.deepEqual(Object.keys(file.rules.intakeStatus.$board.$id).filter(key => !/^[.$]/.test(key)), ['status', 'updatedAt', 'reply'], 'the public status carries only what the staff publish, never the message');
  assert.equal(file.rules['.read'], false);
  assert.equal(file.rules['.write'], false);
  assert.equal(file.rules.rooms, undefined, 'the former open board path must stay closed');
  // 許可と拒否の実際の結果は account-rules-emulator.mjs が確認する。本番への適用状態は別途確認する。
});

test('emulator checks use the same rules file as the release', () => {
  const firebase = readJson('firebase.json');
  const pkg = readJson('package.json');
  assert.equal(firebase.database?.rules, 'firebase-rules.json');
  assert.equal(firebase.emulators?.database?.host, '127.0.0.1');
  assert.equal(firebase.emulators?.auth?.host, '127.0.0.1');
  assert.equal(fs.existsSync(path.join(ROOT, 'database.rules.test.json')), false);
  assert.match(pkg.scripts?.['test:firebase'] || '', /--only auth,database --project demo-task-kanri/);
});

test('the board, its identity and its storage come from the logged-in session', () => {
  const app = read('app.js'), session = read('board-session.js'), workflow = read('workflow-v152.js');
  assert.match(app, /await window\.WorkBoardSession\.ready/);
  assert.doesNotMatch(app, /initializeApp|firebase-(?:app|auth|database)\.js/, 'one module owns the connection');
  assert.match(session, /signInWithEmailAndPassword/);
  assert.doesNotMatch(session, /signInAnonymously\(/);
  for (const source of [app, workflow]) assert.doesNotMatch(source, /[`'"]rooms\//, 'no client path to the former storage');
  assert.match(app, /HOME_PATH\}\/todos/);
});

test('Ver.449 risk documentation and follow-up are explicit, while production Rules stay unchanged', () => {
  const note = read('docs/FIREBASE_ACCESS_BOUNDARY_AUDIT_V449.md');
  const readme = read('README.md');
  const pkg = readJson('package.json');
  assert.match(note, /Security Issue \[#368\]/);
  assert.match(note, /HIGH_UNVERIFIED_DEPLOYMENT/);
  assert.match(note, /本番適用状態/);
  assert.match(note, /database\.rules\.test\.json/);
  assert.match(note, /個人ToDo/);
  assert.match(note, /Emulator/);
  assert.match(note, /backup|バックアップ|復元テスト/);
  assert.match(note, /old|旧クライアント|旧キャッシュ/);
  assert.match(readme, /患者情報/);
  assert.equal(pkg.scripts['test:protocol'], 'node test-harness/run-protocol.mjs');
  assert.ok(discoverProtocolTests(ROOT).includes(path.join('test-harness', 'firebase-access-boundary-v449.test.mjs')),
    'Ver.449 audit was not registered in standard protocol CI');
  console.log('VER449_FIREBASE_ACCESS_MIGRATION_GATE ' + JSON.stringify({
    issue: 368,
    migrationApproval: 'NOT_GRANTED',
    targetAuthorizationTestsRun: false,
    repositoryAuditOnly: true
  }));
});
