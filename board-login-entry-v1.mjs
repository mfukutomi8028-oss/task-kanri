// Production login entry. The existing board remains the only data/UI runtime.
import {createAuthenticatedBoardStartupV1} from './board-startup-v1.mjs?v=683';
import {connectBoardFirebaseV1} from './board-firebase-connection-v1.mjs?v=683';

const entries=new WeakMap();
const messages=Object.freeze({
  checking:'ログイン状態を確認しています。',
  'signed-out':'メールアドレスとパスワードでログインしてください。',
  unauthenticated:'正式なメール／パスワード認証が必要です。',
  'email-unverified':'メールアドレスの確認が必要です。確認メールを開いてから再確認してください。',
  forbidden:'このルームの利用はまだ承認されていません。管理者に確認してください。',
  unavailable:'認証状態を確認できません。通信状態を確認して再読み込みしてください。',
  starting:'ログインと利用権限を確認しました。業務画面を準備しています。',
  bound:'ログインしました。業務画面を準備しています。'
});
const sanitizeRoomId=value=>String(value||'default').replace(/[.#$\/\[\]]/g,'-').slice(0,60);

export function resolveBoardRoomId({location,storage,history,random=Math.random,now=Date.now}={}){
  if(!location||!storage||!history||typeof random!=='function'||typeof now!=='function')throw new TypeError('Board room resolution adapters required');
  const fromQuery=new URLSearchParams(location.search||'').get('room');
  if(fromQuery)return sanitizeRoomId(fromQuery);
  const saved=storage.getItem('systemTaskRoomId');
  if(saved)return sanitizeRoomId(saved);
  const generated='sys-'+random().toString(36).slice(2,8)+'-'+now().toString(36).slice(-4);
  storage.setItem('systemTaskRoomId',generated);
  history.replaceState(null,'',location.pathname+'?room='+encodeURIComponent(generated));
  return generated;
}

async function initialize({win,connect,loadAuth,loadCore}){
  const ids=[
    'wbBootMessage','wbBootRetry','wbNativeLoginForm','wbNativeEmail','wbNativePassword',
    'wbNativeRemember','wbNativeSignIn','wbNativeResetPassword','wbNativeVerifyPanel',
    'wbNativeSendVerification','wbNativeRefreshVerification','wbNativeSessionActions',
    'wbNativeSignOutPending','wbNativeSignOutAnonymous','wbNativeAnonymousNote','wbNativeSignOut'
  ];
  const nodes=Object.fromEntries(ids.map(id=>[id,win.document.getElementById(id)]));
  if(Object.values(nodes).some(node=>!node)||typeof win.WorkBoardStartup?.prepare!=='function'
    ||typeof win.WorkBoardStartup?.retire!=='function'||typeof win.WorkBoardStartAssetsV1!=='function'
    ||Object.hasOwn(win,'WorkBoardStorageV1'))throw new Error('Board login entry is not ready');
  if(nodes.wbBootRetry.dataset.wbLoginRetryBound!=='true'){
    nodes.wbBootRetry.dataset.wbLoginRetryBound='true';
    nodes.wbBootRetry.addEventListener('click',()=>win.location.reload());
  }

  const roomId=resolveBoardRoomId({location:win.location,storage:win.localStorage,history:win.history});
  const connection=await connect({config:win.firebaseConfig,roomId,test:win.WORK_BOARD_TEST});
  if(!connection?.app||connection.db?.app!==connection.app||!connection.sdk)throw new Error('Shared Firebase connection unavailable');
  const authSdk=await loadAuth();
  if(typeof authSdk?.getAuth!=='function')throw new Error('Firebase Auth SDK unavailable');
  const auth=authSdk.getAuth(connection.app);
  if(auth?.app!==connection.app)throw new Error('Shared Firebase Auth instance required');

  const test=win.WORK_BOARD_TEST;
  if(test?.emulator===true){
    const host=String(test.host||'127.0.0.1'),port=Number(test.authPort??9097);
    if(!['127.0.0.1','localhost'].includes(host)||!Number.isInteger(port)||port<1||port>65535
      ||typeof authSdk.connectAuthEmulator!=='function')throw new Error('Isolated Auth emulator configuration required');
    authSdk.connectAuthEmulator(auth,'http://'+host+':'+port,{disableWarnings:true});
  }

  let gate=null,state='checking',busy=false,retired=false,feedback='';
  const mark=win.document.querySelector('.wb-boot-mark');
  const currentUser=()=>auth.currentUser??null;
  function paint(){
    const user=currentUser(),anonymous=user?.isAnonymous===true;
    const showLogin=!retired&&state==='signed-out'&&user===null;
    const showVerify=!retired&&state==='email-unverified';
    const showSession=!retired&&Boolean(user)&&!['checking','starting','bound'].includes(state);
    nodes.wbBootMessage.textContent=feedback||messages[state]||'ログイン状態を再確認してください。';
    nodes.wbNativeLoginForm.hidden=!showLogin;
    nodes.wbNativeVerifyPanel.hidden=!showVerify;
    nodes.wbNativeSessionActions.hidden=!showSession;
    nodes.wbNativeSignOutPending.hidden=!showSession||anonymous;
    nodes.wbNativeSignOutAnonymous.hidden=!showSession||!anonymous;
    nodes.wbNativeAnonymousNote.hidden=!showSession||!anonymous;
    nodes.wbNativeSignOut.hidden=retired||state!=='bound';
    nodes.wbBootRetry.hidden=!(retired||state==='unavailable');
    if(mark)mark.hidden=showLogin||showVerify||showSession||retired;
    for(const id of ['wbNativeSignIn','wbNativeResetPassword','wbNativeSendVerification',
      'wbNativeRefreshVerification','wbNativeSignOutPending','wbNativeSignOutAnonymous','wbNativeSignOut','wbBootRetry']){
      nodes[id].disabled=busy;
    }
  }
  function setFeedback(value){feedback=value;paint();}
  async function run(action,success,failure){
    if(busy||retired||!gate)return;
    busy=true;paint();
    try{
      const result=await action();
      feedback=typeof success==='function'?success(result):success;
    }catch(_){feedback=failure;}
    finally{busy=false;paint();}
  }
  async function signOut(method){
    if(busy||retired||!gate)return;
    busy=true;paint();
    try{
      await gate.actions[method]();
      win.location.reload();
    }catch(_){
      busy=false;setFeedback('ログアウトできませんでした。通信状態を確認して再試行してください。');
    }
  }

  gate=createAuthenticatedBoardStartupV1({
    auth,database:connection.db,authSdk,databaseSdk:connection.sdk,roomId,
    persistentStorage:win.localStorage,
    prepare(scope,cache){
      if(!cache||cache.readScope?.()!==scope)throw new Error('Approved board storage required');
      Object.defineProperty(win,'WorkBoardStorageV1',{value:cache});
      win.WorkBoardStartup.prepare(scope);
    },
    startAssets:()=>win.WorkBoardStartAssetsV1(),
    loadCore,
    onState(next){if(retired)return;state=next.status;feedback='';paint();},
    onRetire(reason){
      if(retired)return;
      retired=true;
      win.WorkBoardStartup.retire();
      feedback=reason==='signed-out'
        ?'ログアウトしました。ログイン画面を再表示するには再読み込みしてください。'
        :'ログイン状態または利用権限が変更されました。安全のため業務画面を閉じました。';
      paint();
    }
  });

  nodes.wbNativeLoginForm.addEventListener('submit',event=>{
    event.preventDefault();
    if(busy||retired||state!=='signed-out')return;
    const email=nodes.wbNativeEmail.value,password=nodes.wbNativePassword.value;
    const remember=nodes.wbNativeRemember.checked===true;
    nodes.wbNativePassword.value='';
    if(typeof password!=='string'||!password){setFeedback('パスワードを入力してください。');return;}
    void run(()=>gate.actions.signIn({email,password,remember}),'','ログインできませんでした。入力内容とアカウント状態を確認してください。');
  });
  nodes.wbNativeResetPassword.addEventListener('click',()=>{
    const email=String(nodes.wbNativeEmail.value||'').trim();
    if(!email){setFeedback('先にメールアドレスを入力してください。');return;}
    void run(()=>gate.actions.resetPassword(email),'パスワード再設定メールを送信しました。受信メールをご確認ください。','再設定メールを送信できませんでした。メールアドレスをご確認ください。');
  });
  nodes.wbNativeSendVerification.addEventListener('click',()=>{
    void run(()=>gate.actions.sendVerificationEmail(),sent=>sent?'確認メールを送信しました。メール内のリンクを開いてください。':'このアカウントは既に確認済みです。「確認済み・再確認」を押してください。','確認メールを送信できませんでした。時間をおいて再試行してください。');
  });
  nodes.wbNativeRefreshVerification.addEventListener('click',()=>{
    void run(()=>gate.actions.refreshVerification(),
      verified=>verified?'メール確認を認識しました。ログイン状態を確認しています。':'まだメール確認を認識できません。確認リンクを開いてから再試行してください。',
      '確認状態を更新できませんでした。通信状態を確認してください。');
  });
  nodes.wbNativeSignOutPending.addEventListener('click',()=>void signOut('signOut'));
  nodes.wbNativeSignOutAnonymous.addEventListener('click',()=>void signOut('signOutAnonymous'));
  nodes.wbNativeSignOut.addEventListener('click',()=>void signOut('signOut'));
  paint();
  return gate;
}

export function startBoardLoginEntryV1({win=globalThis.window,connect=connectBoardFirebaseV1,
  loadAuth=()=>import('https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js'),
  loadCore=()=>import('./app.js?v=683')}={}){
  if(!win||typeof win!=='object')return Promise.reject(new TypeError('Browser window required'));
  const existing=entries.get(win);
  if(existing)return existing;
  const pending=initialize({win,connect,loadAuth,loadCore}).catch(error=>{
    entries.delete(win);
    const message=win.document?.getElementById?.('wbBootMessage');
    const retry=win.document?.getElementById?.('wbBootRetry');
    if(message)message.textContent='ログイン画面を起動できません。Firebase設定と通信状態を確認してください。';
    if(retry)retry.hidden=false;
    throw error;
  });
  entries.set(win,pending);
  return pending;
}
