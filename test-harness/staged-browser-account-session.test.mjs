import test from 'node:test';
import assert from 'node:assert/strict';
import {createStagedBrowserAccountSession} from '../security/staged-browser-account-session.mjs';
const deferred = () => { let resolve, reject; const promise = new Promise((a,b) => { resolve=a; reject=b; }); return {promise,resolve,reject}; };
const tick = () => new Promise(resolve => setImmediate(resolve));
const user = (uid='alice', options={}) => ({uid,isAnonymous:false,...options});
const token = (uid='alice', options={}) => ({token:'synthetic-token',signInProvider:'password',claims:{sub:uid,email_verified:true},...options});
const access = (uid='alice',roomId='room-a',role='editor') => ({uid,roomId,role,displayName:'Member',approved:true});
function fixture({initial=null,failClear=false}={}) {
  const auth={currentUser:initial};
  let authObserver, connectionObserver, accessObserver, accessError, reads=[], watchStops=0, clears=0, authStops=0, connectionStops=0;
  let read=async ({uid,roomId})=>access(uid,roomId), credential=async u=>token(u.uid), signIn=async()=>{auth.currentUser=user();authObserver(auth.currentUser);}, signOut=async()=>{auth.currentUser=null;authObserver(null);}, persistence=async()=>{};
  const calls=[];
  const sdk={browserSessionPersistence:Symbol('session'),browserLocalPersistence:Symbol('local'),
    onIdTokenChanged(a,next){assert.equal(a,auth);authObserver=next;return ()=>authStops++;},
    async getIdTokenResult(u,force){calls.push(['token',u.uid,force]);return credential(u,force);},
    async setPersistence(a,p){assert.equal(a,auth);calls.push(['persistence',p]);await persistence(p);},
    async signInWithEmailAndPassword(a,email,password){assert.equal(a,auth);calls.push(['sign-in',email]);return (await signIn(email,password))??{user:auth.currentUser};},
    async signOut(a){assert.equal(a,auth);calls.push(['sign-out']);await signOut();}
  };
  const session=createStagedBrowserAccountSession({auth,sdk,
    async readAccess(scope){reads.push({...scope});return read(scope);},
    watchAccess(scope,next,error){accessObserver=next;accessError=error;return ()=>watchStops++;},
    watchConnection(next,error){connectionObserver=next;return ()=>connectionStops++;},
    clearPrivateState(){clears++;if(failClear)throw Error('cleanup failed');}
  });
  return {session,auth,sdk,calls,reads,get clears(){return clears;},get stops(){return [authStops,connectionStops,watchStops];},
    authEvent(u){auth.currentUser=u;authObserver(u);},connection(v){connectionObserver(v);},
    change(){accessObserver?.();},accessFailure(){accessError?.();},
    setRead(fn){read=fn;},setCredential(fn){credential=fn;},setSignIn(fn){signIn=fn;},setSignOut(fn){signOut=fn;},setPersistence(fn){persistence=fn;},
    async ready(u=initial){session.setRoom('room-a');this.authEvent(u);this.connection(true);await tick();}
  };
}
test('restored session waits for both auth initialization and connection and fresh access',async()=>{
  const f=fixture({initial:user()});f.session.setRoom('room-a');assert.equal(f.session.getSnapshot().status,'locked');
  f.connection(true);await tick();assert.equal(f.reads.length,0);assert.equal(f.session.getSnapshot().status,'locked');
  f.authEvent(f.auth.currentUser);await tick();assert.deepEqual(f.session.getSnapshot(),{status:'bound',uid:'alice',roomId:'room-a',role:'editor',displayName:'Member',canWriteShared:true});
  assert.ok(!JSON.stringify(f.session.getSnapshot()).includes('synthetic-token'));await f.session.dispose();
});
test('password sign-in uses session persistence by default and local only on explicit request',async()=>{
  for(const remember of [undefined,true]){
    const f=fixture();await f.ready();await f.session.signIn({email:'alice@example.invalid',password:'fake',remember});
    const calls=f.calls.filter(c=>c[0]==='persistence'||c[0]==='sign-in');
    assert.deepEqual(calls,[['persistence',remember===true?f.sdk.browserLocalPersistence:f.sdk.browserSessionPersistence],['sign-in','alice@example.invalid']]);
    assert.equal(f.session.getSnapshot().status,'bound');await f.session.dispose();
  }
});
test('does not sign in before auth initialization or replace existing anonymous or formal identity',async()=>{
  const f=fixture({initial:user()});f.connection(true);assert.equal((await f.session.signIn({email:'a@b.invalid',password:'fake'})).status,'not-ready');await f.ready();
  assert.equal((await f.session.signIn({email:'b@b.invalid',password:'fake'})).status,'sign-out-required');
  f.authEvent(user('anonymous',{isAnonymous:true}));await tick();assert.equal((await f.session.signIn({email:'b@b.invalid',password:'fake'})).status,'sign-out-required');
  assert.equal(f.calls.filter(c=>c[0]==='sign-in').length,0);await f.session.dispose();
});
test('anonymous, unverified, wrong provider and wrong token subject never read protected access',async()=>{
  for(const [u,t] of [[user('alice',{isAnonymous:true}),token()],[user(),token('alice',{signInProvider:'anonymous'})],[user(),token('alice',{claims:{sub:'alice',email_verified:false}})],[user(),token('bob')],[user(),token('alice',{signInProvider:'google.com'})]]){
    const f=fixture();f.setCredential(async()=>t);await f.ready(u);assert.equal(f.session.getSnapshot().status,'locked');assert.equal(f.reads.length,0);await f.session.dispose();
  }
});
test('access requires exact UID, room, approval, valid role and display name',async()=>{
  for(const invalid of [null,{...access(),approved:false},{...access(),uid:'bob'},{...access(),roomId:'room-b'},{...access(),role:'owner'},{...access(),displayName:''}]){
    const f=fixture();f.setRead(async()=>invalid);await f.ready(user());assert.equal(f.session.getSnapshot().status,'locked');await f.session.dispose();
  }
});
test('revalidation preserves same-user private state, but downgrades and revocation clear it',async()=>{
  const f=fixture();await f.ready(user());const baseline=f.clears;await f.session.refresh();assert.equal(f.clears,baseline);
  f.setRead(async()=>access('alice','room-a','viewer'));f.change();assert.equal(f.session.getSnapshot().status,'locked');await tick();assert.equal(f.session.getSnapshot().canWriteShared,false);assert.ok(f.clears>baseline);
  const down=f.clears;f.setRead(async()=>null);f.change();await tick();assert.equal(f.session.getSnapshot().status,'locked');assert.ok(f.clears>down);await f.session.dispose();
});
test('late access response after room switch or account switch cannot restore old identity',async()=>{
  const f=fixture();await f.ready(user());const old=deferred();f.setRead(async({uid,roomId})=>roomId==='room-a'&&uid==='alice'?old.promise:access(uid,roomId));
  const pending=f.session.refresh();await tick();f.session.setRoom('room-b');f.authEvent(user('bob'));await tick();assert.equal(f.session.getSnapshot().uid,'bob');assert.equal(f.session.getSnapshot().roomId,'room-b');
  old.resolve(access());await pending;assert.equal(f.session.getSnapshot().uid,'bob');assert.equal(f.session.getSnapshot().roomId,'room-b');await f.session.dispose();
});
test('disconnect invalidates pending read and reconnect requires fresh access',async()=>{
  const f=fixture();await f.ready(user());const old=deferred();f.setRead(async()=>old.promise);const pending=f.session.refresh();await tick();f.connection(false);assert.equal(f.session.getSnapshot().status,'locked');old.resolve(access());await pending;assert.equal(f.session.getSnapshot().status,'locked');
  f.setRead(async()=>null);f.connection(true);await tick();assert.equal(f.session.getSnapshot().status,'locked');await f.session.dispose();
});
test('failed logout remains locked across token events and reconnect until explicit retry succeeds',async()=>{
  const f=fixture();await f.ready(user());f.setSignOut(async()=>{throw Error('network');});assert.equal((await f.session.signOut()).status,'logout-pending');
  f.authEvent(f.auth.currentUser);f.connection(false);f.connection(true);await f.session.refresh();assert.equal(f.session.getSnapshot().status,'locked');
  assert.equal((await f.session.signIn({email:'a@b.invalid',password:'fake'})).status,'logout-pending');
  f.setSignOut(async()=>f.authEvent(null));assert.equal((await f.session.signOut()).status,'signed-out');assert.equal(f.auth.currentUser,null);await f.session.dispose();
});
test('logout requested during sign-in waits for it and never publishes the pending user',async()=>{
  const f=fixture();await f.ready();const slow=deferred();f.setSignIn(async()=>{await slow.promise;f.authEvent(user());});const seen=[];f.session.subscribe(s=>seen.push(s));const signing=f.session.signIn({email:'a@b.invalid',password:'fake'});await tick();const logout=f.session.signOut();assert.equal(f.session.getSnapshot().status,'locked');slow.resolve();await signing;assert.equal((await logout).status,'signed-out');assert.equal(f.auth.currentUser,null);assert.ok(seen.every(s=>s.status!=='bound'));await f.session.dispose();
});
test('observer error rejects pending authorization and dispose removes subscriptions',async()=>{
  const f=fixture();await f.ready(user());const old=deferred();f.setRead(async()=>old.promise);const pending=f.session.refresh();await tick();f.accessFailure();old.resolve(access());await pending;assert.equal(f.session.getSnapshot().status,'locked');await f.session.dispose();assert.equal(f.stops[0],1);assert.equal(f.stops[1],1);assert.ok(f.stops[2]>=1);f.authEvent(user('bob'));await tick();assert.equal(f.session.getSnapshot().status,'locked');
});

test('identity restored during persistence setup cannot be mistaken for successful explicit sign-in',async()=>{
  const f=fixture();await f.ready();const hold=deferred();f.setPersistence(()=>hold.promise);
  const pending=f.session.signIn({email:'a@b.invalid',password:'fake'});await tick();f.authEvent(user('bob'));hold.resolve();
  assert.equal((await pending).status,'sign-out-required');assert.equal(f.calls.filter(c=>c[0]==='sign-in').length,0);assert.equal(f.session.getSnapshot().status,'locked');await f.session.dispose();
});
test('persistence failure never falls back to a less restrictive mode or invokes password sign-in',async()=>{
  const f=fixture();await f.ready();f.setPersistence(async()=>{throw Error('storage unavailable');});
  assert.equal((await f.session.signIn({email:'a@b.invalid',password:'fake'})).status,'sign-in-failed');assert.equal(f.calls.filter(c=>c[0]==='sign-in').length,0);assert.equal(f.session.getSnapshot().status,'locked');await f.session.dispose();
});
test('logout requested during persistence setup skips password sign-in',async()=>{
  const f=fixture();await f.ready();const hold=deferred();f.setPersistence(()=>hold.promise);
  const pending=f.session.signIn({email:'a@b.invalid',password:'fake'});await tick();const logout=f.session.signOut();hold.resolve();await pending;
  assert.equal((await logout).status,'signed-out');assert.equal(f.calls.filter(c=>c[0]==='sign-in').length,0);await f.session.dispose();
});
test('private state cleanup failure prevents login and remains fail closed',async()=>{
  const f=fixture({failClear:true});await f.ready();
  assert.equal((await f.session.signIn({email:'a@b.invalid',password:'fake'})).status,'unavailable');assert.equal(f.calls.filter(c=>c[0]==='sign-in').length,0);assert.equal(f.session.getSnapshot().status,'locked');await f.session.dispose();
});

test('explicit sign-in cannot report success for a different SDK user returned by cross-tab change',async()=>{
  const f=fixture();await f.ready();f.setSignIn(async()=>{f.authEvent(user('bob'));return {user:user('alice')};});
  assert.equal((await f.session.signIn({email:'a@b.invalid',password:'fake'})).status,'sign-out-required');assert.equal(f.session.getSnapshot().status,'locked');await f.session.dispose();
});
test('room changes unsubscribe the old access watcher before pending token revalidation',async()=>{
  const f=fixture();await f.ready(user());const slow=deferred(),before=f.stops[2];f.setCredential(()=>slow.promise);
  const pending=f.session.setRoom('room-b');assert.equal(f.stops[2],before+1);assert.equal(f.session.getSnapshot().status,'locked');slow.resolve(token());await pending;await f.session.dispose();
});
