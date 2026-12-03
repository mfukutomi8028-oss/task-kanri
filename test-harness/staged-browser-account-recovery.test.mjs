import test from 'node:test';
import assert from 'node:assert/strict';
import * as sessionModule from '../security/staged-browser-account-session.mjs';

const tick=()=>new Promise(resolve=>setImmediate(resolve));
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};};
const user=(uid='alice')=>({uid,isAnonymous:false});
const token=(u,verified=true,provider='password')=>({token:'synthetic-token',signInProvider:provider,claims:{sub:u.uid,email_verified:verified}});
function storage(){const data=new Map();return {data,getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};}
function guard(store){assert.equal(typeof sessionModule.createTabLogoutGuard,'function');return sessionModule.createTabLogoutGuard(store,'demo-task-kanri-v568');}
function fixture({initial=null,logoutGuard,verified=true,provider='password'}={}){
  const auth={currentUser:initial};let authEvent,connectionEvent,credential=u=>token(u,verified,provider),logout=async()=>{auth.currentUser=null;authEvent(null);},reset=async()=>{},send=async()=>{},reload=async()=>{};
  const calls=[],reads=[];
  const sdk={browserSessionPersistence:Symbol('session'),browserLocalPersistence:Symbol('local'),onIdTokenChanged(a,next){authEvent=next;return ()=>{};},getIdTokenResult:async(u,force)=>{calls.push(['token',u.uid,force]);return credential(u);},setPersistence:async(a,p)=>{calls.push(['persistence',p]);},signInWithEmailAndPassword:async(a,email)=>{calls.push(['login',email]);auth.currentUser=user();authEvent(auth.currentUser);return {user:auth.currentUser};},signOut:async()=>{calls.push(['logout']);await logout();},sendPasswordResetEmail:async(a,email)=>{assert.equal(a,auth);calls.push(['reset',email]);await reset();},sendEmailVerification:async u=>{calls.push(['verify',u.uid]);await send();},reload:async u=>{calls.push(['reload',u.uid]);await reload();}};
  const session=sessionModule.createStagedBrowserAccountSession({auth,sdk,logoutGuard,readAccess:async({uid,roomId})=>{reads.push(uid);return {uid,roomId,approved:true,role:'editor',displayName:'Member'};},watchAccess:()=>()=>{},watchConnection:next=>{connectionEvent=next;return ()=>{};},clearPrivateState:()=>{}});
  return {session,auth,calls,reads,sdk,setCredential:fn=>{credential=fn;},setLogout:fn=>{logout=fn;},setReset:fn=>{reset=fn;},setSend:fn=>{send=fn;},setReload:fn=>{reload=fn;},change:u=>{auth.currentUser=u;authEvent(u);},connect:v=>connectionEvent(v),async ready(){await session.setRoom('room-a');authEvent(auth.currentUser);connectionEvent(true);await tick();}};
}
const request=(f,email='alice@example.invalid')=>f.session.requestPasswordReset(email);
const verify=f=>f.session.requestEmailVerification();
test('failed logout intent is durable before SDK invocation and prevents restored identity after reload',async()=>{
 const store=storage(),g=guard(store),f=fixture({initial:user(),logoutGuard:g});await f.ready();assert.equal(f.session.getSnapshot().status,'bound');
 f.setLogout(async()=>{assert.equal(g.isPending(),true);throw Error('SDK failure');});assert.equal((await f.session.signOut()).status,'logout-pending');assert.equal(g.isPending(),true);await f.session.dispose();
 const restored=fixture({initial:user(),logoutGuard:guard(store)});await restored.ready();assert.deepEqual(restored.session.getSnapshot(),{status:'locked',reason:'logout-pending'});assert.deepEqual(restored.reads,[]);assert.equal((await restored.session.signIn({email:'a@b.invalid',password:'synthetic'})).status,'logout-pending');
 assert.equal((await restored.session.signOut()).status,'signed-out');assert.equal(g.isPending(),false);await restored.session.dispose();
});
test('unavailable marker storage blocks automatic restoration; retry confirms deletion before clearing lock',async()=>{
 const store=storage(),g=guard(store);g.markPending();const remove=store.removeItem;store.removeItem=()=>{throw Error('storage denied');};
 const f=fixture({initial:user(),logoutGuard:g});await f.ready();assert.equal(f.session.getSnapshot().reason,'logout-pending');assert.equal((await f.session.signOut()).status,'logout-pending');assert.equal(f.auth.currentUser,null);assert.equal(g.isPending(),true);store.removeItem=remove;assert.equal((await f.session.signOut()).status,'signed-out');assert.equal(g.isPending(),false);await f.session.dispose();
});
test('unreadable guard at startup fails closed without protected reads',async()=>{
 const store=storage();store.getItem=()=>{throw Error('storage denied');};const f=fixture({initial:user(),logoutGuard:guard(store)});await f.ready();assert.equal(f.session.getSnapshot().reason,'logout-pending');assert.deepEqual(f.reads,[]);await f.session.dispose();
});
test('guard stores only a fixed noncredential marker and does not affect other scopes',()=>{
 const store=storage(),g=guard(store);g.markPending();assert.equal(g.isPending(),true);assert.deepEqual([...store.data.values()],['1']);assert.equal(sessionModule.createTabLogoutGuard(store,'other-demo').isPending(),false);g.clearPending();assert.equal(g.isPending(),false);assert.equal(store.data.size,0);
});
test('reset uses SDK and neutral response for missing account, rejects invalid email and signed-in identity',async()=>{
 const f=fixture();await f.ready();assert.equal((await request(f,' alice@example.invalid ')).status,'reset-requested');f.setReset(async()=>{throw Object.assign(Error('missing'),{code:'auth/user-not-found'});});assert.equal((await request(f,'nobody@example.invalid')).status,'reset-requested');assert.equal((await request(f,'bad')).status,'invalid');f.change(user());await tick();assert.equal((await request(f)).status,'sign-out-required');assert.deepEqual(f.calls.filter(c=>c[0]==='reset'),[['reset','alice@example.invalid'],['reset','nobody@example.invalid']]);await f.session.dispose();
});
test('reset transport failure is not reported as sent and a second request is blocked',async()=>{
 const f=fixture();await f.ready();const slow=deferred();f.setReset(()=>slow.promise);const p=request(f);await tick();assert.equal((await request(f)).status,'busy');slow.resolve();assert.equal((await p).status,'reset-requested');f.setReset(async()=>{throw Error('offline');});assert.equal((await request(f)).status,'unavailable');await f.session.dispose();
});
test('unverified password identity can request verification but never reads protected access',async()=>{
 const f=fixture({initial:user(),verified:false});await f.ready();assert.equal(f.session.getSnapshot().reason,'email-unverified');assert.deepEqual(f.reads,[]);assert.equal((await verify(f)).status,'verification-requested');assert.deepEqual(f.calls.filter(c=>c[0]==='verify'),[['verify','alice']]);assert.deepEqual(f.reads,[]);assert.equal(f.session.getSnapshot().status,'locked');await f.session.dispose();
});
test('verification refuses anonymous, wrong token subject, verified or stopped logout-pending session',async()=>{
 for(const opts of [{initial:{uid:'alice',isAnonymous:true},verified:false},{initial:user(),verified:false,provider:'google.com'},{initial:user(),verified:true}]){const f=fixture(opts);await f.ready();assert.notEqual((await verify(f)).status,'verification-requested');assert.equal(f.calls.filter(c=>c[0]==='verify').length,0);await f.session.dispose();}
 const f=fixture({initial:user(),verified:false});f.setCredential(()=>token(user('bob'),false));await f.ready();assert.notEqual((await verify(f)).status,'verification-requested');assert.equal(f.calls.filter(c=>c[0]==='verify').length,0);await f.session.dispose();
});
test('email verification check reloads current user and refreshes token before binding',async()=>{
 const f=fixture({initial:user(),verified:false});await f.ready();f.setReload(async()=>f.setCredential(u=>token(u,true)));await f.session.checkEmailVerification();await tick();assert.deepEqual(f.calls.filter(c=>c[0]==='reload'),[['reload','alice']]);assert.ok(f.calls.some(c=>c[0]==='token'&&c[2]===true));assert.equal(f.session.getSnapshot().status,'bound');assert.deepEqual(f.reads,['alice']);await f.session.dispose();
});
test('late verification request completion after logout never reports success or rebinds the old user',async()=>{
 const f=fixture({initial:user(),verified:false});await f.ready();const slow=deferred();f.setSend(()=>slow.promise);const p=verify(f);await tick();const leaving=f.session.signOut();assert.equal(f.session.getSnapshot().status,'locked');slow.resolve();assert.notEqual((await p).status,'verification-requested');assert.equal((await leaving).status,'signed-out');assert.equal(f.auth.currentUser,null);assert.equal(f.session.getSnapshot().status,'locked');await f.session.dispose();
});
