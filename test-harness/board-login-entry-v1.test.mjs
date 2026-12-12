import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveBoardRoomId,startBoardLoginEntryV1} from '../board-login-entry-v1.mjs';

const tick=()=>new Promise(resolve=>setImmediate(resolve));
function node(){
  const listeners=new Map();
  return {hidden:true,disabled:false,value:'',checked:false,textContent:'',dataset:{},addEventListener(type,fn){listeners.set(type,fn);},async fire(type,event={}){return listeners.get(type)?.(event);}};
}
function fixture(){
  const ids=['wbBootMessage','wbBootRetry','wbNativeLoginForm','wbNativeEmail','wbNativePassword',
    'wbNativeRemember','wbNativeSignIn','wbNativeResetPassword','wbNativeVerifyPanel',
    'wbNativeSendVerification','wbNativeRefreshVerification','wbNativeSessionActions',
    'wbNativeSignOutPending','wbNativeSignOutAnonymous','wbNativeAnonymousNote','wbNativeSignOut'];
  const nodes=Object.fromEntries(ids.map(id=>[id,node()]));
  const calls=[],storage=new Map(),app={},database={app};
  let authObserver=null,membershipObserver=null,membershipPath=null;
  const auth={app,currentUser:null,async authStateReady(){}};
  const authSdk={
    browserLocalPersistence:{type:'LOCAL'},browserSessionPersistence:{type:'SESSION'},
    getAuth(value){assert.equal(value,app);return auth;},
    onIdTokenChanged(value,changed){assert.equal(value,auth);authObserver=changed;changed(auth.currentUser);return()=>{authObserver=null;};},
    async getIdTokenResult(user,force){return {signInProvider:'password',claims:{sub:user.uid,email_verified:user.emailVerified===true}};},
    async setPersistence(value,persistence){calls.push(['persistence',persistence.type]);},
    async signInWithEmailAndPassword(value,email,password){calls.push(['sign-in',email,password]);auth.currentUser={uid:'alice',isAnonymous:false,emailVerified:true};authObserver?.(auth.currentUser);},
    async signOut(){calls.push(['sign-out']);auth.currentUser=null;authObserver?.(null);},
    async sendPasswordResetEmail(){calls.push(['reset']);},
    async sendEmailVerification(){calls.push(['send-verification']);},
    async reload(user){user.emailVerified=true;}
  };
  const sdk={
    ref(value,path){assert.equal(value,database);return path;},
    onValue(path,changed){membershipPath=path;membershipObserver=changed;return()=>{membershipObserver=null;};}
  };
  let prepared=null,retired=0,reloads=0;
  const win={
    location:{search:'?room=room-a',pathname:'/index.html',reload(){reloads++;}},
    history:{replaceState(){}},
    localStorage:{getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,value),removeItem:key=>storage.delete(key)},
    firebaseConfig:{apiKey:'synthetic',databaseURL:'https://synthetic.invalid'},
    document:{getElementById:id=>nodes[id],querySelector:()=>node()},
    WorkBoardStartup:{prepare(scope){prepared=scope;},retire(){retired++;}},
    WorkBoardStartAssetsV1(){calls.push(['assets']);return Promise.resolve();}
  };
  return {win,nodes,calls,app,auth,authSdk,sdk,database,get prepared(){return prepared;},get retired(){return retired;},get reloads(){return reloads;},get membershipPath(){return membershipPath;},approve(value){membershipObserver?.({val:()=>value});}};
}

test('room resolution preserves query and saved room IDs, sanitizing only the legacy separators',()=>{
  const base={storage:{getItem:()=>null,setItem(){}},history:{replaceState(){}},random:()=>0.5,now:()=>123456};
  assert.equal(resolveBoardRoomId({...base,location:{search:'?room=ward.a%2Fwest',pathname:'/'} }),'ward-a-west');
  assert.equal(resolveBoardRoomId({...base,location:{search:'',pathname:'/'},storage:{getItem:()=> 'existing.room/1',setItem(){}}}),'existing-room-1');
});
test('new room ID is generated once and written back to the existing URL and storage key',()=>{
  const values=new Map(),calls=[];
  const id=resolveBoardRoomId({
    location:{search:'',pathname:'/index.html'},
    storage:{getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)},
    history:{replaceState(...args){calls.push(args);}},
    random:()=>0.5,now:()=>123456
  });
  assert.match(id,/^sys-[a-z0-9]+-[a-z0-9]+$/);
  assert.equal(values.get('systemTaskRoomId'),id);
  assert.deepEqual(calls,[[null,'', '/index.html?room='+encodeURIComponent(id)]]);
});
test('production login entry keeps the existing board dormant until Auth and room membership are approved',async()=>{
  const f=fixture(),gate=await startBoardLoginEntryV1({
    win:f.win,
    connect:async()=>({app:f.app,db:f.database,sdk:f.sdk}),
    loadAuth:async()=>f.authSdk,
    loadCore:async()=>{f.calls.push(['core']);}
  });
  await tick();
  assert.equal(f.nodes.wbNativeLoginForm.hidden,false);
  assert.equal(f.membershipPath,null);
  assert.deepEqual(f.calls,[]);
  f.nodes.wbNativeEmail.value='alice@example.invalid';
  f.nodes.wbNativePassword.value='synthetic-password';
  f.nodes.wbNativeRemember.checked=true;
  await f.nodes.wbNativeLoginForm.fire('submit',{preventDefault(){}});
  await tick();
  assert.deepEqual(f.calls.slice(0,2),[['persistence','LOCAL'],['sign-in','alice@example.invalid','synthetic-password']]);
  assert.equal(f.membershipPath,'boardAccessV1/room-a/alice');
  assert.equal(f.nodes.wbNativeLoginForm.hidden,true);
  assert.deepEqual(f.calls.filter(([kind])=>kind==='assets'||kind==='core'),[]);
  f.approve({approved:true,role:'editor',displayName:'Alice'});
  await tick();await tick();
  assert.deepEqual(f.prepared,{status:'bound',uid:'alice',roomId:'room-a',displayName:'Alice',role:'editor',canWriteShared:true});
  assert.equal(f.nodes.wbNativeSignOut.hidden,false);
  assert.deepEqual(f.calls.filter(([kind])=>kind==='assets'||kind==='core').map(([kind])=>kind),['assets','core']);
  await f.nodes.wbNativeSignOut.fire('click');
  await tick();
  assert.equal(f.retired,1);
  assert.equal(f.reloads,1);
  assert.equal(gate.readScope(),null);
});
test('a revoked user can still explicitly log out after the board cache is retired',async()=>{
  const f=fixture(),gate=await startBoardLoginEntryV1({
    win:f.win,connect:async()=>({app:f.app,db:f.database,sdk:f.sdk}),
    loadAuth:async()=>f.authSdk,loadCore:async()=>{f.calls.push(['core']);}
  });
  await tick();
  f.nodes.wbNativeEmail.value='alice@example.invalid';
  f.nodes.wbNativePassword.value='synthetic-password';
  await f.nodes.wbNativeLoginForm.fire('submit',{preventDefault(){}});
  await tick();
  f.approve({approved:true,role:'editor',displayName:'Alice'});
  await tick();await tick();
  f.approve({approved:false,role:'editor',displayName:'Alice'});
  await tick();
  assert.equal(gate.readScope(),null);
  assert.equal(f.nodes.wbNativeSessionActions.hidden,false);
  assert.equal(f.nodes.wbNativeSignOutPending.hidden,false);
  assert.equal(f.nodes.wbNativeSignOutAnonymous.hidden,true);
  assert.equal(f.nodes.wbNativeSignOut.hidden,true);
  await f.nodes.wbNativeSignOutPending.fire('click');
  await tick();
  assert.equal(f.reloads,1);
});

