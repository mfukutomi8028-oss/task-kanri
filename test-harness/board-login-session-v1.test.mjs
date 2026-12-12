import test from 'node:test';
import assert from 'node:assert/strict';
import {createBoardLoginSessionV1} from '../board-login-session-v1.mjs';

const tick=()=>new Promise(resolve=>setImmediate(resolve));
const user=uid=>({uid,isAnonymous:false});
const profile=(displayName='Alice',role='editor')=>({displayName,role,approved:true});
function fixture(){
  const app={},auth={app,currentUser:null},database={app},states=[],watches=[],tokens=[];
  let notify,authError,authStopped=false,readToken=u=>Promise.resolve({signInProvider:'password',claims:{sub:u.uid,email_verified:true}});
  const authSdk={onIdTokenChanged(a,next,error){assert.equal(a,auth);notify=next;authError=error;return()=>{authStopped=true;};},getIdTokenResult(u){tokens.push(u.uid);return readToken(u);}};
  const databaseSdk={ref(db,path){assert.equal(db,database);return path;},onValue(path,next,error){const watch={path,next:value=>next({val:()=>value}),error,stopped:false};watches.push(watch);return()=>{watch.stopped=true;};}};
  const session=createBoardLoginSessionV1({auth,database,authSdk,databaseSdk,roomId:'room-a',onState:s=>states.push(s)});
  return {session,states,watches,tokens,latest:()=>states.at(-1),emit:u=>{auth.currentUser=u;notify(u);},fail:()=>authError(Error('synthetic auth error')),readToken:fn=>{readToken=fn;},authStopped:()=>authStopped};
}

test('same-account token refresh and unchanged membership do not remount or resubscribe',async()=>{
  const f=fixture();const alice=user('alice');f.emit(alice);await tick();
  assert.equal(f.watches.length,1);assert.equal(f.watches[0].path,'boardAccessV1/room-a/alice');
  f.watches[0].next(profile());assert.deepEqual(f.latest(),{status:'bound',uid:'alice',roomId:'room-a',displayName:'Alice',role:'editor',canWriteShared:true});
  const count=f.states.length;
  f.emit(alice);await tick();f.watches[0].next(profile());
  assert.equal(f.states.length,count);assert.equal(f.watches.length,1);assert.deepEqual(f.tokens,['alice','alice']);
  f.session.dispose();assert.equal(f.authStopped(),true);assert.equal(f.watches[0].stopped,true);
});

test('account switch locks before new membership arrives and ignores stale callbacks',async()=>{
  const f=fixture();f.emit(user('alice'));await tick();f.watches[0].next(profile());
  f.emit(user('bob'));assert.equal(f.latest().status,'checking');assert.equal(f.watches[0].stopped,true);
  await tick();assert.equal(f.watches[1].path,'boardAccessV1/room-a/bob');
  f.watches[0].next(profile());assert.equal(f.latest().status,'checking');
  f.watches[1].next(profile('Bob','viewer'));assert.equal(f.latest().uid,'bob');assert.equal(f.latest().canWriteShared,false);
  f.emit(null);assert.equal(f.latest().status,'signed-out');assert.equal(f.watches[1].stopped,true);
  f.watches[1].next(profile('Bob'));assert.equal(f.latest().status,'signed-out');f.session.dispose();
});

test('membership changes lock an unapproved account without waiting for a timer',async()=>{
  const f=fixture();f.emit(user('alice'));await tick();const watch=f.watches[0];
  watch.next(profile());watch.next(profile('Alice','viewer'));assert.equal(f.latest().canWriteShared,false);
  watch.next({...profile(),approved:false});assert.equal(f.latest().status,'forbidden');
  watch.next(null);assert.equal(f.latest().status,'forbidden');watch.next(profile());assert.equal(f.latest().status,'bound');
  watch.error(Error('permission denied'));assert.equal(f.latest().status,'unavailable');assert.equal(watch.stopped,true);
  watch.next(profile());assert.equal(f.latest().status,'unavailable');f.session.dispose();
});

test('membership labels must satisfy the same canonical bounds as account-scoped storage',async()=>{
  for(const displayName of ['Alice Smith','abcdefghijklmnop','Ａlice','Alice\n']){
    const f=fixture();f.emit(user('alice'));await tick();
    f.watches[0].next(profile(displayName));
    assert.equal(f.latest().status,'forbidden',displayName);
    assert.equal(f.watches.length,1);
    f.session.dispose();
  }
});
test('only verified password credentials subscribe to protected membership',async()=>{
  const f=fixture();f.emit({uid:'anonymous',isAnonymous:true});assert.equal(f.latest().status,'unauthenticated');
  f.readToken(async u=>({signInProvider:'password',claims:{sub:u.uid,email_verified:false}}));
  f.emit(user('alice'));await tick();assert.equal(f.latest().status,'email-unverified');assert.equal(f.watches.length,0);
  for(const signInProvider of ['anonymous','google.com']){
    f.readToken(async u=>({signInProvider,claims:{sub:u.uid,email_verified:true}}));
    f.emit(user('alice'));await tick();
    assert.equal(f.latest().status,'unauthenticated',signInProvider);
    assert.equal(f.watches.length,0,signInProvider);
  }
  f.readToken(async u=>({signInProvider:'password',claims:{sub:u.uid,email_verified:true}}));
  f.emit(user('alice'));await tick();
  assert.equal(f.latest().status,'checking');
  assert.equal(f.watches.length,1);
  f.session.dispose();
});

test('late credential results cannot open a signed-out or different-account session',async()=>{
  const f=fixture();let resolve;f.readToken(()=>new Promise(r=>{resolve=r;}));f.emit(user('alice'));
  f.emit(null);resolve({signInProvider:'password',claims:{sub:'alice',email_verified:true}});await tick();
  assert.equal(f.latest().status,'signed-out');assert.equal(f.watches.length,0);f.session.dispose();
});

test('token and auth observer failures remove active membership and lock the board',async()=>{
  const f=fixture();const alice=user('alice');f.emit(alice);await tick();f.watches[0].next(profile());
  f.readToken(async()=>{throw Error('synthetic token error');});f.emit(alice);await tick();assert.equal(f.latest().status,'unavailable');assert.equal(f.watches[0].stopped,true);
  f.readToken(async u=>({signInProvider:'password',claims:{sub:u.uid,email_verified:true}}));f.emit(alice);await tick();f.watches[1].next(profile());
  f.fail();assert.equal(f.latest().status,'unavailable');assert.equal(f.watches[1].stopped,true);f.session.dispose();
});

test('invalid room keys and mismatched Firebase apps are rejected before observation',()=>{
  const app={},auth={app},database={app};const authSdk={onIdTokenChanged(){assert.fail('Unexpected subscription');},getIdTokenResult(){}};const databaseSdk={ref(){},onValue(){}};
  const config={auth,database,authSdk,databaseSdk,roomId:'room-a',onState(){}};
  assert.throws(()=>createBoardLoginSessionV1({...config,roomId:'../other'}),/Invalid board login configuration/);
  assert.throws(()=>createBoardLoginSessionV1({...config,database:{app:{}}}),/Invalid board login configuration/);
});
