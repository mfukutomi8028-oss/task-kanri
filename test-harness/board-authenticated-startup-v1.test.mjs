import test from 'node:test';
import assert from 'node:assert/strict';
import * as entry from '../board-startup-v1.mjs';

const tick=()=>new Promise(resolve=>setImmediate(resolve));
const member=(displayName='Alice',role='editor')=>({approved:true,displayName,role});
const account=uid=>({uid,isAnonymous:false});
function fixture({roomId='room-a',prepareHook,assetsHook,coreHook}={}){
  const app={},auth={app,currentUser:null,async authStateReady(){}},database={app};
  const states=[],launches=[],retired=[],watches=[],tokens=[],calls=[];
  let notify,authError,authStopped=false;
  const authSdk={browserLocalPersistence:{type:'LOCAL'},browserSessionPersistence:{type:'SESSION'},
    onIdTokenChanged(a,next,error){assert.equal(a,auth);notify=next;authError=error;return()=>{authStopped=true;};},
    async getIdTokenResult(user){tokens.push(user.uid);return {signInProvider:'password',claims:{sub:user.uid,email_verified:true}};},
    async setPersistence(a,p){assert.equal(a,auth);calls.push(['persistence',p.type]);},
    async signInWithEmailAndPassword(a,email,password){assert.equal(a,auth);calls.push(['sign-in',email,password]);emit(account('alice'));},
    async signOut(a){assert.equal(a,auth);calls.push(['sign-out']);emit(null);},
    async sendPasswordResetEmail(a,email){assert.equal(a,auth);calls.push(['reset',email]);}
  };
  const databaseSdk={ref(db,path){assert.equal(db,database);return path;},onValue(path,next,error){const watch={path,emit:val=>next({val:()=>val}),error,stopped:false};watches.push(watch);return()=>{watch.stopped=true;};}};
  function emit(user){auth.currentUser=user;notify(user);}
  assert.equal(typeof entry.createAuthenticatedBoardStartupV1,'function');
  const gate=entry.createAuthenticatedBoardStartupV1({auth,database,authSdk,databaseSdk,roomId,
    onState:s=>states.push(s),onRetire:reason=>retired.push(reason),
    prepare:scope=>{launches.push(['prepare',scope.uid,scope.roomId]);return prepareHook?.(scope);},
    startAssets:scope=>{launches.push(['assets',scope.uid,scope.roomId]);return assetsHook?.(scope);},
    loadCore:scope=>{launches.push(['core',scope.uid,scope.roomId]);return coreHook?.(scope);}
  });
  return {gate,auth,authSdk,states,launches,retired,watches,tokens,calls,emit,failAuth:()=>authError(Error('synthetic auth error')),authStopped:()=>authStopped};
}

async function approve(f,uid='alice',profile=member()){
  const u=account(uid);f.emit(u);await tick();f.watches.at(-1).emit(profile);await tick();return u;
}

test('actual session observer and startup wait for approved membership, then load once with the same scope',async()=>{
  const f=fixture({roomId:'システム 課'});
  assert.deepEqual(f.launches,[]);assert.equal(f.gate.readScope(),null);
  f.emit(null);assert.equal(f.states.at(-1).status,'signed-out');
  const user=account('alice');f.emit(user);await tick();
  assert.equal(f.watches[0].path,'boardAccessV1/システム 課/alice');
  assert.deepEqual(f.launches,[]);assert.equal(f.gate.readScope(),null);
  f.watches[0].emit(member('Alice','editor'));await tick();
  assert.deepEqual(f.launches,[['prepare','alice','システム 課'],['assets','alice','システム 課'],['core','alice','システム 課']]);
  assert.deepEqual(f.gate.readScope(),{status:'bound',uid:'alice',roomId:'システム 課',displayName:'Alice',role:'editor',canWriteShared:true});
  assert.equal(f.states.at(-1).status,'bound');
  const count=f.states.length;
  f.emit(user);await tick();f.watches[0].emit(member());await tick();
  assert.equal(f.states.length,count);assert.equal(f.launches.length,3);assert.equal(f.watches.length,1);assert.deepEqual(f.retired,[]);
  f.gate.dispose();assert.equal(f.gate.readScope(),null);assert.equal(f.authStopped(),true);
});

test('denied membership never starts the board; explicit SDK login selects the requested persistence',async()=>{
  const f=fixture();f.emit(null);
  await f.gate.actions.signIn({email:'alice@example.invalid',password:'synthetic',remember:true});await tick();
  assert.deepEqual(f.calls,[['persistence','LOCAL'],['sign-in','alice@example.invalid','synthetic']]);
  f.watches[0].emit({...member(),approved:false});await tick();
  assert.equal(f.states.at(-1).status,'forbidden');assert.equal(f.gate.readScope(),null);assert.deepEqual(f.launches,[]);
  f.watches[0].emit(member());await tick();assert.equal(f.launches.length,3);
  await f.gate.actions.signOut();assert.equal(f.gate.readScope(),null);assert.deepEqual(f.retired,['signed-out']);
  assert.equal(f.watches[0].stopped,true);assert.equal(f.authStopped(),true);
  f.gate.dispose();assert.deepEqual(f.retired,['signed-out']);
});

test('approval revoked before queued startup prevents all asset and core execution',async()=>{
  const f=fixture();f.emit(account('alice'));await tick();const watch=f.watches[0];
  watch.emit(member());watch.emit({...member(),approved:false});
  assert.equal(f.gate.readScope(),null);assert.deepEqual(f.retired,['forbidden']);
  await tick();assert.deepEqual(f.launches,[]);assert.equal(watch.stopped,true);
  watch.emit(member());await tick();assert.deepEqual(f.launches,[]);
});

test('switch while asset loading is pending retires the old document once and ignores late completion',async()=>{
  let finishAssets;
  const f=fixture({assetsHook:()=>new Promise(resolve=>{finishAssets=resolve;})});
  await approve(f);assert.equal(f.states.at(-1).status,'starting');assert.equal(f.launches.length,3);
  const before=f.states.length;f.emit(account('bob'));
  assert.equal(f.gate.readScope(),null);assert.deepEqual(f.retired,['checking']);
  finishAssets();await tick();assert.equal(f.states.length,before);assert.equal(f.launches.length,3);assert.equal(f.watches.length,1);
});

test('actual role or display-name change retires the fixed document scope rather than mounting twice',async()=>{
  for(const profile of [member('Alice','viewer'),member('Alice renamed','editor')]){
    const f=fixture();await approve(f);const watch=f.watches[0];watch.emit(profile);
    assert.equal(f.gate.readScope(),null);assert.deepEqual(f.retired,['scope-changed']);assert.equal(f.authStopped(),true);
    watch.emit(member());await tick();assert.equal(f.launches.length,3);
  }
});

test('a synchronous authority change during asset start prevents deferred core execution',async()=>{
  let f;f=fixture({assetsHook:()=>f.emit(null)});await approve(f);
  assert.deepEqual(f.launches,[['prepare','alice','room-a'],['assets','alice','room-a']]);
  assert.equal(f.gate.readScope(),null);assert.deepEqual(f.retired,['signed-out']);
});

test('failed preparation or asset loading retires once and cannot accidentally retry the board',async()=>{
  for(const hooks of [{prepareHook(){throw Error('scope storage failed');}},{assetsHook(){return Promise.reject(Error('asset unavailable'));}}]){
    const f=fixture(hooks);await approve(f);assert.equal(f.gate.readScope(),null);assert.deepEqual(f.retired,['startup-failed']);
    assert.equal(f.authStopped(),true);f.emit(account('bob'));await tick();
    assert.equal(f.launches.filter(([kind])=>kind==='prepare').length,1);
    if(hooks.prepareHook)assert.deepEqual(f.launches,[['prepare','alice','room-a']]);
  }
});

test('invalid room path is rejected before any login observation',()=>{
  for(const roomId of ['../other','room/other','__proto__','a'.repeat(61)])assert.throws(()=>fixture({roomId}),/Invalid board login configuration/);
});
