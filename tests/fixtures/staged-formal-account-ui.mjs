import {mountFormalAccountUi} from '../../test-harness/staged-auth-ui-v580/formal-ui.mjs';

export function installFormalUiFixture(win=window){
  const auth={currentUser:null};
  let authChanged,connectionChanged,changed,approval=true,verified=true,failLogout=false,failReset=false,held=null,provider='password';
  const calls=[],boardReads=[];let boardHeld=null,boardFailure=false;
  const sdk={browserSessionPersistence:'session',browserLocalPersistence:'local',
    onIdTokenChanged(a,callback){authChanged=callback;return()=>{};},
    async getIdTokenResult(u){return {token:'synthetic-token',signInProvider:provider,claims:{sub:u.uid,email_verified:verified}};},
    async setPersistence(a,p){calls.push(['persistence',p]);},
    async signInWithEmailAndPassword(a,email,password){calls.push(['login',email]);if(password!=='synthetic')throw Error('bad');auth.currentUser={uid:email.startsWith('bob')?'bob':'alice',isAnonymous:false};authChanged(auth.currentUser);return {user:auth.currentUser};},
    async signOut(){calls.push(['logout']);if(failLogout)throw Error('offline');auth.currentUser=null;authChanged(null);},
    async sendPasswordResetEmail(a,email){calls.push(['reset',email]);if(failReset)throw Error('offline');},
    async sendEmailVerification(u){calls.push(['verify',u.uid]);},
    async reload(){calls.push(['reload']);verified=true;}
  };
  const view=mountFormalAccountUi({document:win.document,window:win,auth,sdk,roomId:'room-a',logoutGuard:{isPending:()=>false,markPending(){},clearPending(){}},
    async readAccess({uid,roomId}){if(held)await held.promise;return approval?{uid,roomId,approved:true,role:uid==='bob'?'viewer':'editor',displayName:'Member'}:null;},
    async readBoard(scope){
      boardReads.push(scope.uid);const held=boardHeld;if(held)await held.promise;
      if(boardFailure)throw Error('board unavailable');
      return {...scope,tasks:[{id:'task-a',title:'Shared task'}],todos:[{id:'todo-'+scope.uid,text:scope.uid==='alice'?'Alice only':'Bob only',completed:false}]};
    },
    watchAccess(scope,next){changed=next;return()=>{};},watchConnection(next){connectionChanged=next;return()=>{};}
  });
  authChanged(null);connectionChanged(true);
  return {calls,boardReads,view,setBoardFailure(v){boardFailure=v;},pauseBoard(){let release;const promise=new Promise(r=>release=r);boardHeld={promise,release};},resumeBoard(){boardHeld?.release();boardHeld=null;},setVerified(v){verified=v;},setApproval(v){approval=v;changed?.();},setFailLogout(v){failLogout=v;},setFailReset(v){failReset=v;},disconnect(){connectionChanged(false);},
    pauseRead(){let release;const promise=new Promise(r=>release=r);held={promise,release};},resumeRead(){held?.release();held=null;},refresh(){return view.refresh();},changeUser(uid){auth.currentUser={uid,isAnonymous:false};authChanged(auth.currentUser);},setProvider(v){provider=v;}
  };
}
