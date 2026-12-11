import test from 'node:test';
import assert from 'node:assert/strict';
import {createBoardLoginSessionV1} from '../board-login-session-v1.mjs';
import {createAuthenticatedBoardStartupV1} from '../board-startup-v1.mjs';

const turn=()=>new Promise(resolve=>setImmediate(resolve));
const user=()=>({uid:'alice',isAnonymous:false});
const profile={approved:true,role:'editor',displayName:'Alice'};
function fixture(){
  const app={},auth={app,currentUser:null,authStateReady:async()=>{}},database={app};
  let observe,authStops=0,tokenReads=0;
  const subscriptions=[],states=[],retirements=[],launches=[];
  let cache;
  const authSdk={onIdTokenChanged(_auth,receive){observe=receive;return()=>{authStops++;};},getIdTokenResult:async u=>{tokenReads++;return {signInProvider:'password',claims:{sub:u.uid,email_verified:true}};},setPersistence:async()=>{},signInWithEmailAndPassword:async()=>{},signOut:async()=>{},sendPasswordResetEmail:async()=>{},browserLocalPersistence:{},browserSessionPersistence:{}};
  const databaseSdk={ref(_db,path){return path;},onValue(path,receive){const s={path,receive,stopped:false};subscriptions.push(s);return()=>{s.stopped=true;};}};
  const options={auth,database,authSdk,databaseSdk,roomId:'room-a',onState:s=>states.push(s)};
  const startupOptions={...options,prepare(scope,store){cache=store;cache.setItem('draft','private text');launches.push('prepare');},startAssets(){launches.push('assets');},loadCore(){launches.push('core');},onRetire:reason=>retirements.push(reason)};
  const signal=async u=>{auth.currentUser=u;await observe(u);await turn();};
  const emit=(subscription,value=profile)=>subscription.receive({val:()=>value});
  return {auth,options,startupOptions,subscriptions,states,retirements,launches,signal,emit,cache:()=>cache,authStops:()=>authStops,tokenReads:()=>tokenReads};
}

test('same UID replacement checks the new authentication session and releases the old membership observer',async()=>{
  const f=fixture(),session=createBoardLoginSessionV1(f.options),first=user();
  await f.signal(first);const old=f.subscriptions[0];f.emit(old);assert.equal(f.states.at(-1).status,'bound');
  await f.signal(user());
  assert.equal(old.stopped,true);assert.equal(f.states.at(-1).status,'checking');assert.equal(f.subscriptions.length,2);
  f.emit(old);assert.equal(f.states.at(-1).status,'checking');
  f.emit(f.subscriptions[1]);assert.equal(f.states.at(-1).status,'bound');
  session.dispose();
});
test('a late membership callback from a replaced same-UID user cannot bind a new document',async()=>{
  const f=fixture(),session=createBoardLoginSessionV1(f.options);
  await f.signal(user());const old=f.subscriptions[0];f.auth.currentUser=user();
  f.emit(old);assert.equal(f.states.at(-1).status,'checking');
  session.dispose();
});
test('same-UID replacement locks the document and clears the scoped cache before the token callback arrives',async()=>{
  const f=fixture(),startup=createAuthenticatedBoardStartupV1(f.startupOptions);
  await f.signal(user());f.emit(f.subscriptions[0]);await turn();
  assert.deepEqual(f.launches,['prepare','assets','core']);assert.equal(f.cache().getItem('draft'),'private text');
  const next=user();f.auth.currentUser=next;assert.equal(startup.readScope(),null);assert.equal(f.cache().getItem('draft'),null);
  assert.throws(()=>f.cache().setItem('draft','new text'),/retired/);
  await f.signal(next);assert.equal(f.retirements.length,1);assert.equal(f.authStops(),1);assert.equal(f.subscriptions.length,1);assert.equal(f.subscriptions[0].stopped,true);
  assert.deepEqual(f.launches,['prepare','assets','core']);
});
test('replacement while preparing the board cannot launch protected assets or core',async()=>{
  const f=fixture();const prepare=f.startupOptions.prepare;
  f.startupOptions.prepare=(scope,cache)=>{prepare(scope,cache);f.auth.currentUser=user();};
  const startup=createAuthenticatedBoardStartupV1(f.startupOptions);
  await f.signal(user());f.emit(f.subscriptions[0]);await turn();
  assert.deepEqual(f.launches,['prepare']);assert.equal(startup.readScope(),null);assert.equal(f.retirements.length,1);assert.equal(f.cache().getItem('draft'),null);
});
test('routine token refresh with the same user object keeps one observer and one running board',async()=>{
  const f=fixture(),startup=createAuthenticatedBoardStartupV1(f.startupOptions),first=user();
  await f.signal(first);f.emit(f.subscriptions[0]);await turn();const scope=startup.readScope();
  await f.signal(first);f.emit(f.subscriptions[0]);await turn();
  assert.equal(startup.readScope(),scope);assert.equal(f.tokenReads(),2);assert.equal(f.subscriptions.length,1);assert.equal(f.retirements.length,0);assert.deepEqual(f.launches,['prepare','assets','core']);
  startup.dispose();
});
