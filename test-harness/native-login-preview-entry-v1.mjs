// Isolated browser entry; the public index never imports this module.
import {createAuthenticatedBoardStartupV1} from '../board-startup-v1.mjs?v=683';
const ROOM='test-native-login-preview-v1',PROJECT='demo-task-kanri-native-login';
const AUTH='http://127.0.0.1:9097',DB='http://127.0.0.1:9017/?ns='+PROJECT;
const emails=new Set(['editor@example.invalid','viewer@example.invalid']);
const demoUsers=new Set(['demo-editor','demo-viewer']);
const messages={checking:'認証状態を確認しています。', 'signed-out':'デモアカウントでログインしてください。',unauthenticated:'この認証方式は利用できません。', 'email-unverified':'メール確認済みのデモアカウントが必要です。',forbidden:'このルームの利用が承認されていません。',unavailable:'認証情報を取得できません。再確認してください。',starting:'承認を確認しました。業務画面を準備しています。',bound:'業務画面を起動しました。'};
const connectDefault=async args=>(await import('../board-firebase-connection-v1.mjs?v=683')).connectBoardFirebaseV1(args);
const loadAuthDefault=()=>import('https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js');
const loadCoreDefault=()=>import('../app.js?v=683');
function requireBoundary(win){
  const c=win?.firebaseConfig,t=win?.WORK_BOARD_TEST,p=win?.WORK_BOARD_NATIVE_LOGIN_PREVIEW,m=win?.WORK_BOARD_MESSAGING;
  if(win?.location?.protocol!=='http:'||win.location.hostname!=='127.0.0.1'||c?.projectId!==PROJECT||c.databaseURL!==DB||c.apiKey!=='demo-api-key'||c.authDomain!==PROJECT+'.firebaseapp.com'||c.appId!=='1:000000000000:web:demo-native-login'||t?.emulator!==true||t.host!=='127.0.0.1'||t.port!==9017||p?.roomId!==ROOM||p.authUrl!==AUTH||m?.enabled!==false||m.attachmentsEnabled!==false||m.recordLinksEnabled!==false)throw Error('Dedicated demo browser boundary required');
}
export async function mountNativeLoginPreview({win=globalThis.window,connect=connectDefault,loadAuth=loadAuthDefault,loadCore=loadCoreDefault}={}){
  requireBoundary(win);
  const ids=['wbBootMessage','wbBootRetry','wbNativeLoginForm','wbNativeEmail','wbNativePassword','wbNativeRemember','wbNativeSignIn','wbNativeSignOutAnonymous','wbNativeSignOut'];
  const nodes=Object.fromEntries(ids.map(id=>[id,win.document.getElementById(id)]));
  if(Object.values(nodes).some(v=>!v)||typeof win.WorkBoardStartup?.prepare!=='function'||typeof win.WorkBoardStartup.retire!=='function'||typeof win.WorkBoardStartAssetsV1!=='function'||Object.hasOwn(win,'WorkBoardStorageV1'))throw Error('Preview entry not ready');
  const {wbBootMessage:message,wbBootRetry:retry,wbNativeLoginForm:form,wbNativeEmail:email,wbNativePassword:password,wbNativeRemember:remember,wbNativeSignIn:submit,wbNativeSignOutAnonymous:clear,wbNativeSignOut:logout}=nodes;
  if(retry.dataset.wbLoginRetryBound!=='true'){retry.dataset.wbLoginRetryBound='true';retry.addEventListener('click',()=>win.location.reload());}
  const {app,db,sdk}=await connect({config:win.firebaseConfig,roomId:ROOM,test:win.WORK_BOARD_TEST});
  const authSdk=await loadAuth(),auth=authSdk.getAuth(app);
  if(auth?.app!==app||db?.app!==app)throw Error('Shared Firebase app required');
  // Connect before registering observers or invoking any credential action.
  authSdk.connectAuthEmulator(auth,AUTH,{disableWarnings:true});
  let state='checking',busy=false,retired=false,startup;
  function paint(text=messages[state]||'ログイン状態を再確認してください。'){
    message.textContent=text;
    form.hidden=retired||state!=='signed-out'||auth.currentUser!==null;
    clear.hidden=!retired&&(auth.currentUser===null||state==='bound'||state==='starting'||state==='checking');
    logout.hidden=retired||state!=='bound';
    retry.hidden=!retired&&state!=='unavailable';
    submit.disabled=clear.disabled=logout.disabled=busy;
  }
  function lock(){
    retired=true;password.value='';win.WorkBoardStartup.retire();paint('業務画面を閉じました。ログアウトまたは再読み込みしてください。');
  }
  startup=createAuthenticatedBoardStartupV1({auth,database:db,authSdk,databaseSdk:sdk,roomId:ROOM,persistentStorage:win.localStorage,
    prepare(scope,cache){
      if(!demoUsers.has(scope.uid)||cache.readScope()!==scope)throw Error('Synthetic account required');
      Object.defineProperty(win,'WorkBoardStorageV1',{value:cache});
      win.WorkBoardStartup.prepare(scope);
    },
    startAssets:()=>win.WorkBoardStartAssetsV1(),loadCore,
    onState(next){if(retired)return;state=next.status;paint();},onRetire:lock
  });
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if(busy||retired||state!=='signed-out')return;
    const address=email.value,secret=password.value;password.value='';
    if(!emails.has(address)||typeof secret!=='string'||!secret||secret.length>128){paint('架空のデモアカウントとパスワードを確認してください。');return;}
    busy=true;paint();
    try{await startup.actions.signIn({email:address,password:secret,remember:remember.checked===true});}
    catch{paint('ログインできませんでした。入力内容とデモ環境を確認してください。');return;}
    finally{busy=false;submit.disabled=clear.disabled=logout.disabled=false;}
  });
  async function signOut(){
    if(busy)return;
    busy=true;startup.dispose();if(!retired)lock();paint('ログアウトしています。');
    try{await startup.actions.signOut();win.location.reload();}
    catch{busy=false;paint('ログアウトできませんでした。業務画面を閉じたまま再試行してください。');}
  }
  clear.addEventListener('click',signOut);logout.addEventListener('click',signOut);
  return startup;
}
if(typeof window!=='undefined')mountNativeLoginPreview().catch(()=>{
  const message=document.getElementById('wbBootMessage'),retry=document.getElementById('wbBootRetry');
  if(message)message.textContent='隔離ログイン検証を起動できません。デモ環境を確認してください。';
  if(retry)retry.hidden=false;
});
