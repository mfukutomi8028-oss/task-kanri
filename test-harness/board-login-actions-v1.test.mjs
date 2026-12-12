import test from 'node:test';
import assert from 'node:assert/strict';
import * as login from '../board-login-session-v1.mjs';

function fixture(){
  const calls=[], local={type:'LOCAL'}, session={type:'SESSION'};
  const auth={app:{},currentUser:null,async authStateReady(){calls.push(['ready']);}};
  const sdk={browserLocalPersistence:local,browserSessionPersistence:session,
    async setPersistence(a,p){assert.equal(a,auth);calls.push(['persistence',p]);},
    async signInWithEmailAndPassword(a,email,password){assert.equal(a,auth);calls.push(['sign-in',email,password]);a.currentUser={uid:'synthetic'};return {user:a.currentUser};},
    async signOut(a){assert.equal(a,auth);calls.push(['sign-out']);a.currentUser=null;},
    async sendPasswordResetEmail(a,email){assert.equal(a,auth);calls.push(['reset',email]);},
    async sendEmailVerification(user){calls.push(['send-verification',user.uid]);},
    async reload(user){calls.push(['reload',user.uid]);user.emailVerified=true;},
    async getIdTokenResult(user,force){calls.push(['refresh-token',user.uid,force]);return {claims:{email_verified:user.emailVerified===true}};}
  };
  assert.equal(typeof login.createBoardLoginActionsV1,'function');
  const actions=login.createBoardLoginActionsV1({auth,authSdk:sdk});
  return {auth,sdk,actions,calls,local,session};
}

test('trusted device sign-in selects local persistence before sending credentials',async()=>{
  const f=fixture();await f.actions.signIn({email:' demo@example.invalid ',password:' p@ss ',remember:true});
  assert.deepEqual(f.calls,[['ready'],['persistence',f.local],['sign-in','demo@example.invalid',' p@ss ']]);
});
test('shared device defaults to session persistence and explicit logout uses the same Auth',async()=>{
  const f=fixture();await f.actions.signIn({email:'demo@example.invalid',password:'secret'});await f.actions.signOut();
  assert.deepEqual(f.calls,[['ready'],['persistence',f.session],['sign-in','demo@example.invalid','secret'],['ready'],['sign-out']]);
  assert.equal(f.auth.currentUser,null);
});
test('a restored account or anonymous messaging identity is not silently replaced',async()=>{
  const f=fixture();f.auth.authStateReady=async()=>{f.auth.currentUser={uid:'existing',isAnonymous:true};};
  await assert.rejects(f.actions.signIn({email:'demo@example.invalid',password:'secret',remember:true}),/existing-session/);
  assert.deepEqual(f.calls,[]);assert.equal(f.auth.currentUser.uid,'existing');
});
test('legacy anonymous Auth can be retired only through an explicit sign-out action',async()=>{
  const f=fixture(),legacy={uid:'legacy-anonymous',isAnonymous:true};f.auth.currentUser=legacy;
  await f.actions.signOutAnonymous();
  assert.deepEqual(f.calls,[['ready'],['sign-out']]);assert.equal(f.auth.currentUser,null);
});
test('anonymous retirement refuses a signed-out or formal account',async()=>{
  for(const user of [null,{uid:'formal-user',isAnonymous:false}]){
    const f=fixture();f.auth.currentUser=user;
    await assert.rejects(f.actions.signOutAnonymous(),/anonymous-session-not-found/);
    assert.deepEqual(f.calls,[['ready']]);assert.equal(f.auth.currentUser,user);
  }
});
test('an identity arriving during the persistence change blocks the sign-in',async()=>{
  const f=fixture();f.sdk.setPersistence=async()=>{f.auth.currentUser={uid:'other-tab'};};
  await assert.rejects(f.actions.signIn({email:'demo@example.invalid',password:'secret'}),/existing-session/);
  assert.deepEqual(f.calls,[['ready']]);
});
test('a failed persistence selection never falls back to a different persistence or signs in',async()=>{
  const f=fixture();f.sdk.setPersistence=async()=>{throw Error('storage unavailable');};
  await assert.rejects(f.actions.signIn({email:'demo@example.invalid',password:'secret',remember:true}),/storage unavailable/);
  assert.deepEqual(f.calls,[['ready']]);
});
test('concurrent credential operations are blocked and failure releases the operation lock',async()=>{
  const f=fixture();let reject;
  f.sdk.setPersistence=()=>new Promise((_,r)=>{reject=r;});
  const first=f.actions.signIn({email:'demo@example.invalid',password:'secret'});
  await new Promise(resolve=>setImmediate(resolve));
  await assert.rejects(f.actions.signOut(),/auth-operation-in-progress/);
  await assert.rejects(f.actions.signIn({email:'demo@example.invalid',password:'secret'}),/auth-operation-in-progress/);
  reject(Error('storage unavailable'));await assert.rejects(first,/storage unavailable/);
  await f.actions.signOut();assert.deepEqual(f.calls,[['ready'],['ready'],['sign-out']]);
});
test('email verification can be resent and explicitly refreshed for a formal account',async()=>{
  const f=fixture(),user={uid:'formal-user',isAnonymous:false,emailVerified:false};f.auth.currentUser=user;
  assert.equal(await f.actions.sendVerificationEmail(),true);
  assert.equal(await f.actions.refreshVerification(),true);
  assert.deepEqual(f.calls,[
    ['ready'],['send-verification','formal-user'],
    ['ready'],['reload','formal-user'],['refresh-token','formal-user',true]
  ]);
});
test('verification actions reject anonymous or absent sessions and preserve an unverified result',async()=>{
  for(const user of [null,{uid:'legacy-anonymous',isAnonymous:true}]){
    const f=fixture();f.auth.currentUser=user;
    await assert.rejects(f.actions.sendVerificationEmail(),/verification-session-not-found/);
    await assert.rejects(f.actions.refreshVerification(),/verification-session-not-found/);
  }
  const f=fixture(),user={uid:'formal-user',isAnonymous:false,emailVerified:false};f.auth.currentUser=user;
  f.sdk.reload=async current=>{f.calls.push(['reload',current.uid]);};
  assert.equal(await f.actions.refreshVerification(),false);
  assert.deepEqual(f.calls,[['ready'],['reload','formal-user']]);
});
test('reset sends only the normalized email and does not change the session',async()=>{
  const f=fixture();await f.actions.resetPassword(' demo@example.invalid ');
  assert.deepEqual(f.calls,[['reset','demo@example.invalid']]);assert.equal(f.auth.currentUser,null);
});
test('invalid inputs cannot reach SDK operations',async()=>{
  const f=fixture();for(const params of [{email:'',password:'secret'},{email:'a@example.invalid',password:''},{email:'a@example.invalid',password:'secret',remember:'true'}])await assert.rejects(f.actions.signIn(params),/invalid-login-input/);
  await assert.rejects(f.actions.resetPassword('  '),/invalid-login-input/);assert.deepEqual(f.calls,[]);
});
