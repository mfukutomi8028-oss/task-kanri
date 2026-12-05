import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectStagedIdentityV579, planStagedUserSwitchV579, planStagedAuthChangeV579 }
  from '../security/staged-identity-session-v579.mjs';

const token = 'T'.repeat(50); // synthetic credential, not a real Firebase token
const service = () => ({
  expectedProjectId: 'demo-task-kanri-v568',
  async verifyIdToken(value, checkRevoked) {
    assert.equal(checkRevoked, true);
    if (value !== token) throw Error('invalid');
    return {
      uid: 'alice', aud: 'demo-task-kanri-v568',
      iss: 'https://securetoken.google.com/demo-task-kanri-v568'
    };
  },
  async readIdentityBinding(roomId, uid) {
    if (roomId === 'room-a' && uid === 'alice')
      return { role: 'editor', displayName: '職員A', approved: true };
    return null;
  }
});
const auth = (overrides = {}) => ({
  authorizationHeader: 'Bearer ' + token, roomId: 'room-a', ...overrides
});

test('Ver.579 binds a verified UID to an approved server-side legacy display name', async () => {
  const s = await inspectStagedIdentityV579(auth(), service());
  assert.equal(s.status, 'bound');
  assert.deepEqual(s.session, {
    uid: 'alice', roomId: 'room-a', displayName: '職員A',
    role: 'editor', canWriteShared: true
  });
  assert.equal(s.productionReady, false);
  assert.equal(JSON.stringify(s).includes(token), false);
  assert.equal(Object.isFrozen(s.session), true);
});

test('Ver.579 cannot impersonate another person using a legacy user picker', async () => {
  const s = service();
  for (const targetDisplayName of ['職員B', '職員Ａ', '管理者']) {
    const r = await inspectStagedIdentityV579(auth({targetDisplayName}), s);
    assert.equal(r.status, 'reauthentication-required');
    assert.equal(r.session, undefined);
  }
  assert.equal((await inspectStagedIdentityV579(auth({targetDisplayName:'職員A'}),s)).status,
    'bound');
  for (const rejected of [
    {uid:'bob'}, {role:'admin'}, {authorized:true},
    {targetDisplayName:''}, {targetDisplayName:null},
    {targetDisplayName:'職員A\n'}, {roomId:'../room-b'}
  ]) assert.equal((await inspectStagedIdentityV579(auth(rejected),s)).status,
    'invalid-request');
});

test('Ver.579 fails closed for wrong-room, revoked, unapproved or unavailable identity', async () => {
  assert.deepEqual(await inspectStagedIdentityV579(auth({authorizationHeader:''}),service()),
    {status:'unauthenticated',clearPrivateState:true,productionReady:false});
  assert.equal((await inspectStagedIdentityV579(auth({roomId:'room-b'}),service())).status,
    'forbidden');
  const disabled=service();disabled.verifyIdToken=async()=>{throw Error('revoked');};
  assert.equal((await inspectStagedIdentityV579(auth(),disabled)).status,'unauthenticated');
  const unavailable=service();unavailable.readIdentityBinding=async()=>{throw Error('offline');};
  const r=await inspectStagedIdentityV579(auth(),unavailable);
  assert.equal(r.status,'unavailable');assert.equal(r.clearPrivateState,true);
  for(const membership of [
    null, {displayName:'職員A',role:'editor',approved:false},
    {displayName:'職員A',role:'admin'}, {displayName:'職員A',role:'owner',approved:true},
    {displayName:'',role:'editor',approved:true}
  ]){
    const sample=service();sample.readIdentityBinding=async()=>membership;
    assert.equal((await inspectStagedIdentityV579(auth(),sample)).status,'forbidden');
  }
});

test('Ver.579 UI switch preflight protects edits and enforces reauthentication', () => {
  const session={uid:'alice',roomId:'room-a',displayName:'職員A'};
  assert.equal(planStagedUserSwitchV579({session,targetDisplayName:'職員B',pendingWrites:true}).status,
    'wait-for-pending-writes');
  assert.equal(planStagedUserSwitchV579({session,targetDisplayName:'職員B',dirtyDraft:true}).status,
    'confirm-discard-before-reauthentication');
  assert.equal(planStagedUserSwitchV579({session,targetDisplayName:'職員B'}).status,
    'reauthentication-required');
  assert.equal(planStagedUserSwitchV579({session,targetDisplayName:'職員A'}).status,
    'same-account');
  assert.equal(planStagedUserSwitchV579({targetDisplayName:'職員A'}).status,
    'sign-in-required');
});

test('Ver.579 signout or UID/room changes clear private state; refresh revalidates', () => {
  const session={uid:'alice',roomId:'room-a'};
  for(const next of [
    {nextUid:'bob',nextRoomId:'room-a'},
    {nextUid:'alice',nextRoomId:'room-b'},
    {nextUid:null,nextRoomId:'room-a'},
    {nextUid:'alice',nextRoomId:null}
  ]){
    const r=planStagedAuthChangeV579({previousSession:session,dirtyDraft:true,...next});
    assert.equal(r.status,'lock-and-clear');
    assert.equal(r.clearPrivateState,true);
    assert.equal(r.warnAboutUnsavedDraft,true);
  }
  assert.equal(planStagedAuthChangeV579({
    previousSession:session,nextUid:'alice',nextRoomId:'room-a'
  }).status,'revalidate-same-identity');
});

test('Ver.579 is isolated from current Classic client and public database rules', () => {
  const app=readFileSync(new URL('../app.js',import.meta.url),'utf8');
  const rules=readFileSync(new URL('../firebase-rules.json',import.meta.url),'utf8');
  const doc=readFileSync(new URL('../docs/AUTH_ROLLOUT_GATE_20261106.md',import.meta.url),'utf8');
  assert.doesNotMatch(app,/staged-identity-session-v579/);
  assert.match(app,/function setCurrentUser\(value\)/);
  assert.match(rules,/"\.read": true/);
  assert.match(doc,/NO_GO/);
});

// Formal board accounts require both trusted Firebase claims and room approval.
import * as stagedIdentity from '../security/staged-identity-session-v579.mjs';
const inspectAccount = (...args) => {
  assert.equal(typeof stagedIdentity.inspectApprovedAccount, 'function', 'formal account inspector must exist');
  return stagedIdentity.inspectApprovedAccount(...args);
};
const formalService = (claims = {}) => {
  const s = service(), verify = s.verifyIdToken;
  s.verifyIdToken = async (...args) => ({
    ...await verify(...args), email_verified: true,
    firebase: {sign_in_provider: 'password'}, ...claims
  });
  return s;
};

test('formal account binds exactly once using verified password claims and approved membership', async () => {
  const s = formalService(), verify = s.verifyIdToken;
  let verified = 0, reads = 0;
  s.verifyIdToken = async (...args) => { verified++; return verify(...args); };
  const read = s.readIdentityBinding;
  s.readIdentityBinding = async (...args) => {
    assert.equal(verified, 1); reads++; return read(...args);
  };
  const r = await inspectAccount(auth(), s);
  assert.deepEqual(r, {status:'bound', session:{uid:'alice',roomId:'room-a',displayName:'\u8077\u54e1A',
    role:'editor',canWriteShared:true},clearPrivateState:false,productionReady:false});
  assert.equal(verified, 1); assert.equal(reads, 1);
  assert.ok(Object.isFrozen(r.session));
  assert.ok(!JSON.stringify(r).includes(token));
});

test('formal account refuses anonymous, unverified or malformed claims before reading membership', async () => {
  for (const claims of [
    {firebase:{sign_in_provider:'anonymous'}}, {firebase:{sign_in_provider:'custom'}},
    {firebase:{sign_in_provider:'google.com'}}, {firebase:{}}, {firebase:null},
    {firebase:[{sign_in_provider:'password'}]}, {firebase:undefined},
    {email_verified:false}, {email_verified:undefined}, {email_verified:'true'},
    {aud:'other-project'}, {iss:'https://securetoken.google.com/other-project'},
    {uid:'../alice'}
  ]) {
    const s = formalService(claims);
    let reads = 0;
    s.readIdentityBinding = async () => { reads++; return {role:'admin',displayName:'A',approved:true}; };
    assert.deepEqual(await inspectAccount(auth(),s),
      {status:'unauthenticated',clearPrivateState:true,productionReady:false});
    assert.equal(reads,0);
  }
  const s = service();
  assert.equal((await inspectAccount(auth(),s)).status,'unauthenticated');
  assert.equal((await inspectStagedIdentityV579(auth(),s)).status,'bound');
});

test('formal account fails closed for revoked or invalid credentials and missing authorization', async () => {
  const s = formalService();
  s.verifyIdToken = async () => { throw Error('revoked-or-disabled'); };
  let reads = 0;
  s.readIdentityBinding = async () => { reads++; return {role:'admin',displayName:'A',approved:true}; };
  assert.equal((await inspectAccount(auth(),s)).status,'unauthenticated');
  assert.equal(reads,0);
  assert.equal((await inspectAccount(auth({authorizationHeader:''}),formalService())).status,'unauthenticated');
  assert.equal((await inspectAccount(auth({authorizationHeader:'Bearer invalid-token-000'}),formalService())).status,'unauthenticated');
});

test('formal account enforces membership, approval, roles and immutable actor identity', async () => {
  for (const binding of [null, {role:'editor',displayName:'A',approved:false},
    {role:'owner',displayName:'A',approved:true}, {role:'admin',displayName:'A'}]) {
    const s = formalService(); s.readIdentityBinding = async () => binding;
    assert.deepEqual(await inspectAccount(auth(),s),
      {status:'forbidden',clearPrivateState:true,productionReady:false});
  }
  const s = formalService();
  assert.equal((await inspectAccount(auth({roomId:'room-b'}),s)).status,'forbidden');
  const impersonation = await inspectAccount(auth({targetDisplayName:'B'}),s);
  assert.equal(impersonation.status,'reauthentication-required');
  assert.equal(impersonation.session,undefined);
  assert.equal((await inspectAccount(auth({role:'admin'}),s)).status,'invalid-request');
  assert.equal((await inspectAccount(auth({email_verified:true}),s)).status,'invalid-request');
  s.readIdentityBinding = async () => ({role:'viewer',displayName:'A',approved:true});
  const viewer = await inspectAccount(auth(),s);
  assert.equal(viewer.status,'bound'); assert.equal(viewer.session.canWriteShared,false);
  s.readIdentityBinding = async () => { throw Error('offline'); };
  assert.deepEqual(await inspectAccount(auth(),s),
    {status:'unavailable',clearPrivateState:true,productionReady:false});
});
