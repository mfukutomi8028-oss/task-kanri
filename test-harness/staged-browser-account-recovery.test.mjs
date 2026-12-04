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
  const calls=[],reads=[];let holdRead=async()=>{},clears=0;
  const sdk={browserSessionPersistence:Symbol('session'),browserLocalPersistence:Symbol('local'),onIdTokenChanged(a,next){authEvent=next;return ()=>{};},getIdTokenResult:async(u,force)=>{calls.push(['token',u.uid,force]);return credential(u);},setPersistence:async(a,p)=>{calls.push(['persistence',p]);},signInWithEmailAndPassword:async(a,email)=>{calls.push(['login',email]);auth.currentUser=user();authEvent(auth.currentUser);return {user:auth.currentUser};},signOut:async()=>{calls.push(['logout']);await logout();},sendPasswordResetEmail:async(a,email)=>{assert.equal(a,auth);calls.push(['reset',email]);await reset();},sendEmailVerification:async u=>{calls.push(['verify',u.uid]);await send();},reload:async u=>{calls.push(['reload',u.uid]);await reload();}};
  const session=sessionModule.createStagedBrowserAccountSession({auth,sdk,logoutGuard,readAccess:async({uid,roomId})=>{reads.push(uid);await holdRead();return {uid,roomId,approved:true,role:'editor',displayName:'Member'};},watchAccess:()=>()=>{},watchConnection:next=>{connectionEvent=next;return ()=>{};},clearPrivateState:()=>{clears++;}});
  return {session,auth,calls,reads,sdk,clears:()=>clears,holdRead:fn=>{holdRead=fn;},setCredential:fn=>{credential=fn;},setLogout:fn=>{logout=fn;},setReset:fn=>{reset=fn;},setSend:fn=>{send=fn;},setReload:fn=>{reload=fn;},change:u=>{auth.currentUser=u;authEvent(u);},connect:v=>connectionEvent(v),async ready(){await session.setRoom('room-a');authEvent(auth.currentUser);connectionEvent(true);await tick();}};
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

// Separate tab storages, shared browser storage. Events are delivered explicitly
// so missed, late and out-of-order notification cases can be tested independently.
function browserGuards({exclusive}={}){
 const shared=storage(),listeners=new Set();let count=0;
 const open=(tab=storage(),scope='demo-task-kanri-v568')=>{
  assert.equal(typeof sessionModule.createBrowserLogoutGuard,'function','browser logout fence absent');
  const guard=sessionModule.createBrowserLogoutGuard({sharedStorage:shared,tabStorage:tab,scope,randomId:()=>('epoch_'+(++count)).padEnd(24,'x'),runExclusive:exclusive,watchChanges:(marker,listener)=>{
    const entry={marker,listener};listeners.add(entry);return()=>listeners.delete(entry);
  }});
  return {tab,guard};
 };
 return {shared,open,notify(){for(const {listener} of [...listeners])listener();},subscriptions:()=>listeners.size};
}
test('failed logout stays pending across closed tabs; independent scope is not blocked',async()=>{
 const b=browserGuards(),a=b.open(),f=fixture({initial:user(),logoutGuard:a.guard});await f.ready();assert.equal(f.session.getSnapshot().status,'bound');
 f.setLogout(async()=>{throw Error('SDK failure');});assert.equal((await f.session.signOut()).status,'logout-pending');await f.session.dispose();
 const reopened=b.open(),g=fixture({initial:user(),logoutGuard:reopened.guard});await g.ready();assert.equal(g.session.getSnapshot().reason,'logout-pending');assert.deepEqual(g.reads,[]);
 const unrelated=fixture({initial:user(),logoutGuard:b.open(storage(),'other-demo').guard});await unrelated.ready();assert.equal(unrelated.session.getSnapshot().status,'bound');
 assert.equal((await g.session.signOut()).status,'signed-out');assert.equal(reopened.guard.isPending(),false);await g.session.dispose();await unrelated.session.dispose();assert.equal(b.subscriptions(),0);
});
test('peer logout event purges current identity and cannot be cleared by another tab success',async()=>{
 const b=browserGuards(),a=b.open(),c=b.open(),f=fixture({initial:user(),logoutGuard:a.guard}),g=fixture({initial:user(),logoutGuard:c.guard});await f.ready();await g.ready();const before=g.clears();
 const hold=deferred();f.setLogout(async()=>{await hold.promise;f.change(null);});const leaving=f.session.signOut();b.notify();assert.equal(g.session.getSnapshot().reason,'logout-pending');assert.ok(g.clears()>before);hold.resolve();assert.equal((await leaving).status,'signed-out');b.notify();
 await g.session.refresh();assert.equal(g.session.getSnapshot().reason,'logout-pending');assert.equal((await g.session.signIn({email:'bob@example.invalid',password:'fake'})).status,'logout-pending');
 assert.equal((await g.session.signOut()).status,'signed-out');await f.session.dispose();await g.session.dispose();assert.equal(b.subscriptions(),0);
});
test('missed storage event cannot rebind a stale in-flight protected read',async()=>{
 const b=browserGuards(),a=b.open(),c=b.open(),f=fixture({initial:user(),logoutGuard:a.guard}),g=fixture({initial:user(),logoutGuard:c.guard});await f.ready();await g.ready();
 const held=deferred();g.holdRead(()=>held.promise);const pending=g.session.refresh();await tick();await f.session.signOut(); // intentionally omit notify
 held.resolve();await pending;assert.equal(g.session.getSnapshot().reason,'logout-pending');await f.session.dispose();await g.session.dispose();
});
test('same-tab reload detects an entire peer logout cycle even when notification was missed',async()=>{
 const b=browserGuards(),a=b.open(),c=b.open(),f=fixture({initial:user(),logoutGuard:a.guard}),g=fixture({initial:user(),logoutGuard:c.guard});await f.ready();await g.ready();await g.session.dispose();await f.session.signOut();
 const reload=fixture({initial:user(),logoutGuard:b.open(c.tab).guard});await reload.ready();assert.equal(reload.session.getSnapshot().reason,'logout-pending');assert.deepEqual(reload.reads,[]);await reload.session.dispose();await f.session.dispose();
});
test('late logout completion cannot clear a newer pending browser logout',async()=>{
 const b=browserGuards(),a=b.open(),c=b.open(),f=fixture({initial:user(),logoutGuard:a.guard}),g=fixture({initial:user(),logoutGuard:c.guard});await f.ready();await g.ready();const held=deferred();f.setLogout(async()=>{await held.promise;f.change(null);});const pending=f.session.signOut();
 g.setLogout(async()=>{throw Error('failure');});assert.equal((await g.session.signOut()).status,'logout-pending');const newer=[...b.shared.data.values()];held.resolve();assert.equal((await pending).status,'logout-pending');assert.deepEqual([...b.shared.data.values()],newer);assert.equal(b.open().guard.isPending(),true);await f.session.dispose();await g.session.dispose();
});
test('unreadable or corrupt shared marker fails closed and explicit confirmed logout recovers corruption',async()=>{
 const b=browserGuards(),a=b.open();const f=fixture({initial:user(),logoutGuard:a.guard});await f.ready();assert.equal(f.session.getSnapshot().status,'bound');
 a.guard.markPending();const marker=[...b.shared.data.keys()][0];b.shared.setItem(marker,'invalid-marker');await f.session.refresh();assert.equal(f.session.getSnapshot().reason,'logout-pending');assert.equal((await f.session.signOut()).status,'signed-out');assert.equal(b.open().guard.isPending(),false);
 b.shared.getItem=()=>{throw Error('denied');};const g=fixture({initial:user(),logoutGuard:b.open().guard});await g.ready();assert.equal(g.session.getSnapshot().reason,'logout-pending');assert.deepEqual(g.reads,[]);await f.session.dispose();await g.session.dispose();
});
test('browser marker has no account or credential and confirmed logout permits a fresh tab',async()=>{
 const b=browserGuards(),a=b.open(),f=fixture({initial:user(),logoutGuard:a.guard});await f.ready();await f.session.signOut();assert.equal(a.guard.isPending(),false);assert.equal(b.open().guard.isPending(),false);
 const serialized=JSON.stringify([...b.shared.data,...a.tab.data]);assert.doesNotMatch(serialized,/alice|synthetic-token|Member|@/);assert.equal(b.shared.data.size,2);await f.session.dispose();
});
test('missed peer logout during persistence setup prevents a password sign-in',async()=>{
 const b=browserGuards(),a=b.open(),c=b.open(),f=fixture({initial:user(),logoutGuard:a.guard}),g=fixture({logoutGuard:c.guard});await f.ready();await g.ready();
 const held=deferred();g.sdk.setPersistence=()=>held.promise;const pending=g.session.signIn({email:'bob@example.invalid',password:'fake'});await tick();await f.session.signOut();held.resolve();assert.equal((await pending).status,'logout-pending');assert.equal(g.calls.filter(c=>c[0]==='login').length,0);await f.session.dispose();await g.session.dispose();
});
test('a peer logout invalidates delayed credential login even if SDK returns a user',async()=>{
 const b=browserGuards(),a=b.open(),c=b.open(),f=fixture({initial:user(),logoutGuard:a.guard}),g=fixture({logoutGuard:c.guard});await f.ready();await g.ready();
 const held=deferred(),login=g.sdk.signInWithEmailAndPassword;g.sdk.signInWithEmailAndPassword=async(...args)=>{await held.promise;return login(...args);};
 const pending=g.session.signIn({email:'bob@example.invalid',password:'fake'});await tick();await f.session.signOut();held.resolve();assert.equal((await pending).status,'logout-pending');assert.equal(g.session.getSnapshot().status,'locked');assert.deepEqual(g.reads,[]);await f.session.dispose();await g.session.dispose();
});
function serializedOperations(){let tail=Promise.resolve();return operation=>{const next=tail.then(operation);tail=next.catch(()=>{});return next;};}
test('serialized logout waits for a peer login to finish and removes its late credential',async()=>{
 const b=browserGuards({exclusive:serializedOperations()}),a=b.open(),c=b.open(),f=fixture({initial:user(),logoutGuard:a.guard}),g=fixture({logoutGuard:c.guard});await f.ready();await g.ready();const held=deferred(),login=g.sdk.signInWithEmailAndPassword;g.sdk.signInWithEmailAndPassword=async(...args)=>{await held.promise;return login(...args);};
 const pending=g.session.signIn({email:'bob@example.invalid',password:'fake',remember:true});await tick();const leaving=f.session.signOut();b.notify();await tick();assert.equal(f.calls.filter(c=>c[0]==='logout').length,0);assert.equal(b.open().guard.isPending(),true);
 held.resolve();assert.equal((await pending).status,'logout-pending');assert.equal(g.auth.currentUser,null);assert.equal((await leaving).status,'signed-out');assert.equal(f.auth.currentUser,null);assert.equal(b.open().guard.isPending(),false);await f.session.dispose();await g.session.dispose();
});
test('failed cleanup of a late peer login keeps a newer durable intent and blocks reopening',async()=>{
 const b=browserGuards({exclusive:serializedOperations()}),a=b.open(),c=b.open(),f=fixture({initial:user(),logoutGuard:a.guard}),g=fixture({logoutGuard:c.guard});await f.ready();await g.ready();const held=deferred(),login=g.sdk.signInWithEmailAndPassword;g.sdk.signInWithEmailAndPassword=async(...args)=>{await held.promise;return login(...args);};g.setLogout(async()=>{throw Error('cleanup unavailable');});
 const pending=g.session.signIn({email:'bob@example.invalid',password:'fake',remember:true});await tick();const leaving=f.session.signOut();held.resolve();assert.equal((await pending).status,'logout-pending');assert.equal((await leaving).status,'logout-pending');assert.equal(b.open().guard.isPending(),true);await f.session.dispose();await g.session.dispose();
});
test('unavailable browser lock fails closed without invoking SDK mutation',async()=>{
 const b=browserGuards({exclusive:async()=>{throw Error('lock unavailable');}}),f=fixture({logoutGuard:b.open().guard});await f.ready();assert.equal((await f.session.signIn({email:'alice@example.invalid',password:'fake'})).status,'sign-in-failed');assert.equal(f.calls.filter(c=>c[0]==='login').length,0);assert.equal((await f.session.signOut()).status,'logout-pending');assert.equal(f.calls.filter(c=>c[0]==='logout').length,0);assert.equal(b.open().guard.isPending(),true);await f.session.dispose();
});
test('page suspension purges private state and invalidates an in-flight read until explicit resume',async()=>{
 const f=fixture({initial:user()});await f.ready();const before=f.clears(),held=deferred();f.holdRead(()=>held.promise);const pending=f.session.refresh();await tick();assert.equal(typeof f.session.pause,'function');f.session.pause();assert.equal(f.session.getSnapshot().status,'locked');assert.ok(f.clears()>before);held.resolve();await pending;assert.equal(f.session.getSnapshot().status,'locked');const readCount=f.reads.length;await f.session.refresh();assert.equal(f.reads.length,readCount);await f.session.resume();assert.equal(f.session.getSnapshot().status,'bound');await f.session.dispose();
});
test('a peer with confirmed null SDK user returns to login after the shared logout finishes',async()=>{
 const b=browserGuards(),a=b.open(),c=b.open(),f=fixture({initial:user(),logoutGuard:a.guard}),g=fixture({initial:user(),logoutGuard:c.guard});await f.ready();await g.ready();const held=deferred();f.setLogout(async()=>{await held.promise;f.change(null);});const leaving=f.session.signOut();b.notify();g.change(null);await tick();assert.equal(g.session.getSnapshot().reason,'logout-pending');
 held.resolve();assert.equal((await leaving).status,'signed-out');b.notify();await tick();assert.equal(g.session.getSnapshot().reason,'signed-out');assert.equal(c.guard.isPending(),false);assert.equal(g.calls.filter(c=>c[0]==='logout').length,0);await f.session.dispose();await g.session.dispose();
});
