// Local Auth SDK preview only. The server serves the locked npm browser assets.
import {initializeApp} from './vendor/firebase-app.js';
import * as sdk from './vendor/firebase-auth.js';
import {createBrowserLogoutGuard} from '../../security/staged-browser-account-session.mjs';
import {mountFormalAccountUi} from './formal-ui.mjs';
const projectId='demo-task-kanri-v568',roomId='room-a';
if(location.protocol!=='http:'||location.hostname!=='127.0.0.1'||location.pathname!=='/formal/')throw Error('Local formal preview only');
try{
  const app=initializeApp({projectId,apiKey:'demo',authDomain:projectId+'.firebaseapp.com'},'workboard-formal-preview');
  // Check both storage locations for previously selected persistence. Explicit
  // sign-in always chooses session unless the user opts into local persistence.
  const auth=sdk.initializeAuth(app,{persistence:[sdk.browserSessionPersistence,sdk.browserLocalPersistence]});
  sdk.connectAuthEmulator(auth,'http://127.0.0.1:9099',{disableWarnings:true});
  // Logout intents survive a closed tab; only this loopback origin participates.
  // Do not silently fall back to unsynchronized mutations if Web Locks is absent.
  if(typeof navigator.locks?.request!=='function')throw Error('Browser lock unavailable');
  const guard=createBrowserLogoutGuard({sharedStorage:window.localStorage,tabStorage:window.sessionStorage,scope:projectId,
    randomId:()=>crypto.randomUUID(),
    watchChanges(keys,listener){
      const changed=event=>{if(event.storageArea===window.localStorage&&(event.key===null||keys.includes(event.key)))listener();};
      window.addEventListener('storage',changed);return()=>window.removeEventListener('storage',changed);
    },
    runExclusive:operation=>navigator.locks.request('wb-formal-auth:'+projectId,{mode:'exclusive'},()=>operation())
  });
  // Both endpoints use the same local bearer transport and timeout. No
  // display-name lookup, client-supplied path, persistent data cache or cookie.
  async function formalRead(path,token){
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),6000);
    try{
      const response=await fetch(path,{method:'POST',credentials:'omit',cache:'no-store',headers:{authorization:'Bearer '+token},signal:controller.signal});
      if(response.status===401||response.status===403)return null;
      if(!response.ok)throw Error('Formal read unavailable');
      return await response.json();
    }finally{clearTimeout(timer);}
  }
  mountFormalAccountUi({document,window,roomId,auth,sdk,logoutGuard:guard,
    async readAccess({uid,roomId:scope,token}){
      if(scope!==roomId)return null;
      const body=await formalRead('/formal/access',token);
      return body?.status==='bound'&&body.session?.uid===uid&&body.session.roomId===scope?body.session:null;
    },
    async readBoard(scope){
      const user=auth.currentUser;
      if(scope.roomId!==roomId||user?.uid!==scope.uid||guard.isPending())return null;
      const credential=await sdk.getIdTokenResult(user,false);
      if(auth.currentUser!==user||guard.isPending()||credential.signInProvider!=='password'||credential.claims?.sub!==scope.uid||credential.claims?.email_verified!==true)return null;
      const body=await formalRead('/formal/board',credential.token);
      return auth.currentUser===user&&!guard.isPending()&&body?.status==='ok'?body.board:null;
    },
    // Bounded fresh server checks, not permission inferred from RTDB cache.
    // Browser online/offline events are hints; server failures still lock.
    watchAccess(scope,changed){
      const visible=()=>{if(!document.hidden)changed();};
      const timer=setInterval(visible,5000);
      window.addEventListener('focus',visible);document.addEventListener('visibilitychange',visible);
      return()=>{clearInterval(timer);window.removeEventListener('focus',visible);document.removeEventListener('visibilitychange',visible);};
    },
    watchConnection(changed){
      const update=()=>changed(navigator.onLine===true);
      window.addEventListener('online',update);window.addEventListener('offline',update);update();
      return()=>{window.removeEventListener('online',update);window.removeEventListener('offline',update);};
    }
  });
}catch{
  // Boot failure must not reveal protected panels or silently use demo login.
  const status=document.getElementById('status');status.textContent='正式認証プレビューを開始できません。検証環境を確認してください。';status.dataset.level='error';
}
