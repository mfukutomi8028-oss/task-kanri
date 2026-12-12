import test from 'node:test';
import assert from 'node:assert/strict';
import * as entry from './native-login-preview-entry-v1.mjs';
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(){
  const app={},auth={app,currentUser:null,authStateReady:async()=>{}},db={app};
  const events=[],launches=[],nodes=new Map(),subs=[];
  const ids=['wbBootMessage','wbBootRetry','wbNativeLoginForm','wbNativeEmail','wbNativePassword','wbNativeRemember','wbNativeSignIn',
    'wbNativeResetPassword','wbNativeVerifyPanel','wbNativeSendVerification','wbNativeRefreshVerification','wbNativeSessionActions',
    'wbNativeSignOutPending','wbNativeSignOutAnonymous','wbNativeAnonymousNote','wbNativeSignOut'];
  for(const id of ids){
    const handlers={};
    nodes.set(id,{hidden:true,value:'',checked:false,disabled:false,textContent:'',dataset:{},
      addEventListener(type,fn){handlers[type]=fn;},async fire(type){return handlers[type]?.({preventDefault(){}});}});
  }
  const node=id=>nodes.get(id);
  const win={location:{protocol:'http:',hostname:'127.0.0.1',reload(){events.push('reload');}},document:{getElementById:node},
    localStorage:{getItem(){return null;},setItem(){},removeItem(){}},
    firebaseConfig:{apiKey:'demo-api-key',authDomain:'demo-task-kanri-native-login.firebaseapp.com',databaseURL:'http://127.0.0.1:9017/?ns=demo-task-kanri-native-login',projectId:'demo-task-kanri-native-login',appId:'1:000000000000:web:demo-native-login'},
    WORK_BOARD_TEST:{emulator:true,host:'127.0.0.1',port:9017},WORK_BOARD_MESSAGING:{enabled:false,attachmentsEnabled:false,recordLinksEnabled:false},
    WORK_BOARD_NATIVE_LOGIN_PREVIEW:{roomId:'test-native-login-preview-v1',authUrl:'http://127.0.0.1:9097'},
    WorkBoardStartup:{prepare(scope){launches.push(['prepare',scope.uid]);},retire(){events.push('retire');}},
    WorkBoardStartAssetsV1(){launches.push(['assets']);}};
  let observe,failSignIn=false,failSignOut=false;
  const sdk={ref(_db,path){return path;},onValue(path,receive){const s={path,receive,stopped:false};subs.push(s);return()=>{s.stopped=true;};}};
  const authSdk={
    getAuth(a){assert.equal(a,app);events.push('getAuth');return auth;},
    connectAuthEmulator(a,url){assert.equal(a,auth);events.push(['authEmulator',url]);},
    onIdTokenChanged(_a,receive){events.push('observe');observe=receive;return()=>{events.push('stopAuth');};},
    async getIdTokenResult(user,force){
      if(force===true&&user.emailVerified===true)await observe?.(user);
      return {signInProvider:'password',claims:{sub:user.uid,email_verified:user.emailVerified!==false}};
    },
    browserLocalPersistence:{kind:'local'},browserSessionPersistence:{kind:'session'},
    async setPersistence(a,mode){events.push(['persistence',mode.kind]);},
    async signInWithEmailAndPassword(a,email,password){
      events.push(['signin',email,password]);if(failSignIn)throw Error('private raw error');
      auth.currentUser={uid:'demo-editor',isAnonymous:false,emailVerified:true};await observe(auth.currentUser);
    },
    async signOut(){events.push('signout');if(failSignOut)throw Error('private raw error');auth.currentUser=null;await observe?.(null);},
    async sendPasswordResetEmail(){events.push('reset');},
    async sendEmailVerification(user){events.push(['send-verification',user.uid]);},
    async reload(user){events.push(['reload',user.uid]);user.emailVerified=true;}
  };
  const options={win,connect:async args=>{
    assert.equal(args.config,win.firebaseConfig);assert.equal(args.roomId,'test-native-login-preview-v1');events.push('connect');return {app,db,sdk};
  },loadAuth:async()=>authSdk,loadCore:async()=>{launches.push(['core']);}};
  const mount=async()=>{assert.equal(typeof entry.mountNativeLoginPreview,'function','preview entry missing');return entry.mountNativeLoginPreview(options);};
  const signal=async user=>{auth.currentUser=user;await observe(user);await tick();};
  const submit=async(email='editor@example.invalid',password='synthetic-only')=>{
    node('wbNativeEmail').value=email;node('wbNativePassword').value=password;
    await node('wbNativeLoginForm').fire('submit');await tick();
  };
  const approve=async(approved=true)=>{subs.at(-1).receive({val:()=>({approved,displayName:'DemoEditor',role:'editor'})});await tick();};
  return {win,node,events,launches,subs,auth,mount,signal,submit,approve,
    failSignIn:()=>failSignIn=true,failSignOut:()=>failSignOut=true};
}
test('emulator connection precedes auth observation and no board starts before membership approval',async()=>{
  const f=fixture();await f.mount();
  assert.deepEqual(f.events,['connect','getAuth',['authEmulator','http://127.0.0.1:9097'],'observe']);
  assert.deepEqual(f.launches,[]);
  await f.signal(null);assert.equal(f.node('wbNativeLoginForm').hidden,false);
  await f.submit();assert.equal(f.node('wbNativePassword').value,'');assert.deepEqual(f.launches,[]);
  assert.ok(f.events.some(e=>Array.isArray(e)&&e[0]==='persistence'&&e[1]==='session'));
  await f.approve();
  assert.deepEqual(f.launches,[['prepare','demo-editor'],['assets'],['core']]);
  assert.equal(f.win.WorkBoardStorageV1.readScope().uid,'demo-editor');
  assert.equal(f.node('wbNativeSignOut').hidden,false);
  assert.equal(f.node('wbNativeSignOutPending').hidden,true);
  assert.equal(f.node('wbNativeSignOutAnonymous').hidden,true);
});
test('real endpoint, external host or messaging enabled fails before connecting',async()=>{
  for(const change of [f=>f.win.firebaseConfig.databaseURL='https://production.invalid',f=>f.win.location.hostname='example.org',
    f=>f.win.WORK_BOARD_MESSAGING.enabled=true,f=>f.win.WORK_BOARD_NATIVE_LOGIN_PREVIEW.authUrl='https://production.invalid']){
    const f=fixture();change(f);await assert.rejects(f.mount());assert.deepEqual(f.events,[]);
  }
});
test('only synthetic demo email is submitted and credential failure shows fixed text',async()=>{
  const f=fixture();await f.mount();await f.signal(null);
  await f.submit('actual@example.org');assert.ok(!f.events.some(e=>Array.isArray(e)&&e[0]==='signin'));
  assert.equal(f.node('wbNativePassword').value,'');
  f.failSignIn();await f.submit();assert.equal(f.node('wbNativeLoginForm').hidden,false);
  assert.ok(!f.node('wbBootMessage').textContent.includes('private raw error'));assert.deepEqual(f.launches,[]);
});
test('revocation retires the board, clears scoped cache and preserves an explicit logout action',async()=>{
  const f=fixture();await f.mount();await f.signal(null);await f.submit();await f.approve();
  const cache=f.win.WorkBoardStorageV1;cache.setItem('draft','synthetic private text');
  await f.approve(false);
  assert.equal(cache.getItem('draft'),null);
  assert.equal(f.node('wbNativeSignOut').hidden,true);
  assert.equal(f.node('wbNativeSessionActions').hidden,false);
  assert.equal(f.node('wbNativeSignOutPending').hidden,false);
  assert.equal(f.node('wbNativeSignOutAnonymous').hidden,true);
  assert.ok(f.events.includes('retire'));
  await f.node('wbNativeSignOutPending').fire('click');
  await tick();await tick();
  assert.ok(f.events.indexOf('retire')<f.events.indexOf('signout'));
  assert.equal(f.events.at(-1),'reload');
});
test('failed signout remains locked, exposes a retryable signout and never reloads',async()=>{
  const f=fixture();await f.mount();await f.signal(null);await f.submit();await f.approve();
  f.failSignOut();await f.node('wbNativeSignOut').fire('click');
  assert.equal(f.win.WorkBoardStorageV1.readScope(),null);
  assert.equal(f.node('wbNativeSignOut').hidden,true);
  assert.equal(f.node('wbNativeSignOutPending').hidden,false);
  assert.ok(!f.events.includes('reload'));
  assert.ok(!f.node('wbBootMessage').textContent.includes('private raw error'));
});
test('legacy anonymous identity exposes only the explicit anonymous-session action',async()=>{
  const f=fixture();await f.mount();
  await f.signal({uid:'legacy-anonymous',isAnonymous:true,emailVerified:false});
  assert.equal(f.node('wbNativeSessionActions').hidden,false);
  assert.equal(f.node('wbNativeSignOutPending').hidden,true);
  assert.equal(f.node('wbNativeSignOutAnonymous').hidden,false);
  assert.equal(f.node('wbNativeAnonymousNote').hidden,false);
  await f.node('wbNativeSignOutAnonymous').fire('click');
  await tick();await tick();
  assert.ok(f.events.includes('signout'));assert.equal(f.events.at(-1),'reload');
});
test('unverified demo user can request verification and refresh the Auth claim',async()=>{
  const f=fixture();await f.mount();
  await f.signal({uid:'demo-editor',isAnonymous:false,emailVerified:false});
  assert.equal(f.node('wbNativeVerifyPanel').hidden,false);
  await f.node('wbNativeSendVerification').fire('click');
  assert.ok(f.events.some(e=>Array.isArray(e)&&e[0]==='send-verification'));
  await f.node('wbNativeRefreshVerification').fire('click');
  await tick();await tick();
  assert.ok(f.events.some(e=>Array.isArray(e)&&e[0]==='reload'));
  assert.ok(f.subs.some(s=>s.path==='boardAccessV1/test-native-login-preview-v1/demo-editor'));
});
