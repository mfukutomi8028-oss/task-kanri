// STAGED browser projection, not an authorization boundary or a public asset.
// One controller per Auth instance. All protected reads/writes require server
// enforcement. readAccess must check fresh server authority, never local cache.
const key = v => typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(v)
  && !['constructor','prototype','__proto__'].includes(v);
const label = v => typeof v === 'string' && v.length > 0 && v.length <= 64
  && v.trim() === v && !/[\u0000-\u001f\u007f]/.test(v);
const roles = new Set(['viewer','editor','admin']);
const result = status => Object.freeze({status});
const locked = reason => Object.freeze({status:'locked',reason});
const disposeSafely = fn => { try { fn?.(); } catch { /* cleanup remains independent */ } };

// Use a dedicated sessionStorage namespace in the browser host. Never store
// a credential or identity in this marker. It protects same-tab reloads only.
export function createTabLogoutGuard(storage,scope) {
  if(!key(scope)||['getItem','setItem','removeItem'].some(k=>typeof storage?.[k]!=='function'))throw new TypeError('Logout storage required');
  const marker='wb-formal-logout-v1:'+scope;
  return Object.freeze({
    isPending:()=>storage.getItem(marker)!==null,
    markPending(){storage.setItem(marker,'1');if(storage.getItem(marker)!=='1')throw Error('Logout marker not persisted');},
    clearPending(){storage.removeItem(marker);if(storage.getItem(marker)!==null)throw Error('Logout marker not cleared');}
  });
}

// Shared browser fence plus the existing tab-local latch. Two distinct shared
// keys prevent a delayed completion from overwriting a newer logout intent.
// No UID, email or token is stored. This is UI safety, not token revocation.
export function createBrowserLogoutGuard({sharedStorage,tabStorage,scope,randomId,watchChanges,runExclusive}={}) {
  const tab=createTabLogoutGuard(tabStorage,scope);
  if(['getItem','setItem'].some(k=>typeof sharedStorage?.[k]!=='function')
    ||typeof randomId!=='function'||typeof watchChanges!=='function'
    ||(runExclusive!==undefined&&typeof runExclusive!=='function'))throw new TypeError('Browser logout storage required');
  const prefix='wb-formal-logout-v2:'+scope+':';
  const intentKey=prefix+'intent',doneKey=prefix+'done',observedKey=prefix+'observed';
  const validEpoch=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{16,80}$/.test(v);
  let owned=null;
  function write(store,k,value){
    store.setItem(k,value);if(store.getItem(k)!==value)throw Error('Logout fence not persisted');
  }
  function shared(){
    const epoch=sharedStorage.getItem(intentKey),done=sharedStorage.getItem(doneKey);
    if((epoch!==null&&!validEpoch(epoch))||(done!==null&&!validEpoch(done))
      ||sharedStorage.getItem(intentKey)!==epoch)throw Error('Invalid or changing logout fence');
    return {epoch,pending:epoch!==done};
  }
  function isPending(){
    const state=shared(),observed=tabStorage.getItem(observedKey),epoch=state.epoch??'none';
    if(state.pending||(observed!==null&&observed!==epoch)){tab.markPending();return true;}
    if(tab.isPending())return true;
    if(observed===null)write(tabStorage,observedKey,epoch);
    return false;
  }
  return Object.freeze({
    isPending,
    ...(runExclusive?{runExclusive}:{}),
    markPending(){
      const epoch=randomId();if(!validEpoch(epoch))throw Error('Invalid logout epoch');
      owned=null;
      // Attempt the durable shared intent even if tab storage is unavailable.
      let tabError=false;try{tab.markPending();}catch{tabError=true;}
      write(sharedStorage,intentKey,epoch);owned=epoch;
      if(tabError)throw Error('Tab logout marker unavailable');
    },
    clearPending(){
      const epoch=owned;
      if(!validEpoch(epoch)||sharedStorage.getItem(intentKey)!==epoch)throw Error('Logout superseded');
      // Only the completion key is written. If another tab starts a newer
      // logout during this write, the distinct intent key remains pending.
      write(tabStorage,observedKey,epoch);
      tab.clearPending();
      if(sharedStorage.getItem(intentKey)!==epoch)throw Error('Logout superseded');
      write(sharedStorage,doneKey,epoch);
      if(isPending())throw Error('Logout completion superseded');
      owned=null;
    },
    // Only the controller may acknowledge a peer completion, and only after
    // the SDK has independently confirmed that this tab has no current user.
    acknowledgeCompleted(){
      const state=shared();if(state.pending||!validEpoch(state.epoch))return false;
      write(tabStorage,observedKey,state.epoch);tab.clearPending();
      return !isPending();
    },
    watch(listener){
      return watchChanges([intentKey,doneKey],listener);
    }
  });
}

export function createStagedBrowserAccountSession({auth,sdk,readAccess,watchAccess,watchConnection,clearPrivateState,logoutGuard}={}) {
  if (!auth || ['onIdTokenChanged','getIdTokenResult','setPersistence','signInWithEmailAndPassword','signOut'].some(k=>typeof sdk?.[k]!=='function')
    || !sdk.browserSessionPersistence || !sdk.browserLocalPersistence
    || [readAccess,watchAccess,watchConnection,clearPrivateState].some(fn=>typeof fn!=='function')) throw new TypeError('Trusted session adapters required');
  if(logoutGuard!==undefined&&['isPending','markPending','clearPending'].some(k=>typeof logoutGuard?.[k]!=='function'))throw new TypeError('Invalid logout guard');
  let ready=false, online=false, disposed=false, cleanupFailed=false, logoutPending=false, paused=false;
  // Existing isolated callers may omit the guard; a real browser host must
  // supply one. Storage failure never authorizes automatic restoration.
  try{logoutPending=logoutGuard!==undefined&&logoutGuard.isPending()!==false;}catch{logoutPending=true;}
  let roomId=null, generation=0, snapshot=locked('initializing'), lastBound=null;
  let authStop, connectionStop, guardStop, watched=null, signing=null, leaving=null, recovery=null;
  const listeners=new Set();
  function publish(next) {
    snapshot=next;
    for (const fn of [...listeners]) {
      if (snapshot!==next) break;
      if (listeners.has(fn)) disposeSafely(()=>fn(next));
    }
  }
  function clear() {
    lastBound=null;
    try { clearPrivateState(); } catch { cleanupFailed=true; }
  }
  function invalidate(reason, purge=false) {
    const ticket=++generation;
    if (purge) clear();
    if (ticket===generation) publish(locked(reason));
    return ticket;
  }
  function stopWatch() {
    const old=watched; watched=null;
    disposeSafely(old?.stop);
  }
  function checkLogoutGuard(){
    if(!logoutGuard)return logoutPending;
    let blocked=true;
    try{blocked=logoutGuard.isPending()!==false;}catch{ /* storage denial is not authorization */ }
    if(blocked&&!logoutPending){logoutPending=true;stopWatch();invalidate('logout-pending',true);}
    // No ping-pong: an already signed-out peer need not start another shared
    // logout. Never acknowledge during a local SDK operation or with a user.
    if(logoutPending&&ready&&auth.currentUser===null&&!signing&&!leaving&&!recovery
      &&typeof logoutGuard.acknowledgeCompleted==='function'){
      try{if(logoutGuard.acknowledgeCompleted()===true){logoutPending=false;invalidate(paused?'checking':online?'signed-out':'offline',true);}}catch{ /* explicit retry remains required */ }
    }
    return logoutPending;
  }
  const exclusive=operation=>logoutGuard?.runExclusive?logoutGuard.runExclusive(operation):operation();
  function watch(scope) {
    if (watched?.uid===scope.uid && watched.roomId===scope.roomId) return true;
    stopWatch();
    const entry={...scope,stop:null}; watched=entry;
    const fail=()=>{
      if (watched!==entry || disposed) return;
      stopWatch(); invalidate('access-unavailable',true);
    };
    try {
      const stop=watchAccess(scope,()=>{if(watched===entry&&!disposed)void refresh();},fail);
      if (typeof stop!=='function') throw new Error('Invalid access subscription');
      if (watched!==entry) { disposeSafely(stop); return false; }
      entry.stop=stop;
      return true;
    } catch { fail(); return false; }
  }
  async function refresh({force=false}={}) {
    if (disposed) return snapshot;
    checkLogoutGuard();
    if(paused)return snapshot;
    const user=auth.currentUser, room=roomId;
    const changed=lastBound && (lastBound.uid!==user?.uid || lastBound.roomId!==room);
    const permitted=ready&&online&&!signing&&!logoutPending&&!cleanupFailed&&key(room)&&key(user?.uid)&&user.isAnonymous===false;
    const ticket=invalidate(permitted?'checking':logoutPending?'logout-pending':ready&&online&&!user?'signed-out':'unavailable',Boolean(changed||!permitted&&lastBound));
    if (ticket!==generation) return snapshot;
    if (!permitted || (watched && (watched.uid!==user?.uid || watched.roomId!==room))) stopWatch();
    if (!permitted) return snapshot;
    const current=()=>!disposed&&!paused&&!checkLogoutGuard()&&ticket===generation&&online&&!signing&&!cleanupFailed&&auth.currentUser===user&&roomId===room;
    const deny=reason=>{if(current()){stopWatch();invalidate(reason,true);}return snapshot;};
    try {
      const credential=await sdk.getIdTokenResult(user,force===true);
      if(!current())return snapshot;
      if(credential?.signInProvider!=='password'||credential.claims?.sub!==user.uid||typeof credential.token!=='string'||!credential.token) return deny('not-authenticated');
      if(credential.claims.email_verified!==true)return deny(credential.claims.email_verified===false?'email-unverified':'not-authenticated');
      const scope=Object.freeze({uid:user.uid,roomId:room});
      if(!watch(scope)||!current())return snapshot;
      const binding=await readAccess({...scope,token:credential.token},current);
      if(!current())return snapshot;
      if(!binding||binding.uid!==scope.uid||binding.roomId!==room||binding.approved!==true||!roles.has(binding.role)||!label(binding.displayName))return deny('not-authorized');
      if(lastBound&&(lastBound.role!==binding.role||lastBound.displayName!==binding.displayName))clear();
      if(!current())return snapshot;
      const next=Object.freeze({status:'bound',...scope,role:binding.role,displayName:binding.displayName,canWriteShared:binding.role!=='viewer'});
      lastBound=next; publish(next); return snapshot;
    } catch { return deny('access-unavailable'); }
  }
  function authChanged() { if(disposed)return;ready=true;void refresh(); }
  function connectionChanged(value) {
    if(disposed)return;
    online=value===true;
    if(!online){stopWatch();invalidate(checkLogoutGuard()?'logout-pending':'offline',true);}
    else void refresh();
  }
  try {
    authStop=sdk.onIdTokenChanged(auth,authChanged,()=>{ready=false;stopWatch();invalidate('auth-unavailable',true);});
    connectionStop=watchConnection(connectionChanged,()=>connectionChanged(false));
    if(logoutGuard?.watch!==undefined){
      if(typeof logoutGuard.watch!=='function')throw new Error('Invalid logout observation');
      guardStop=logoutGuard.watch(()=>{if(!disposed)checkLogoutGuard();});
      if(typeof guardStop!=='function')throw new Error('Invalid logout subscription');
    }
    if(typeof authStop!=='function'||typeof connectionStop!=='function')throw new Error('Invalid subscription');
    // Close the startup read-to-subscribe window.
    checkLogoutGuard();
  } catch { disposed=true;stopWatch();disposeSafely(authStop);disposeSafely(connectionStop);disposeSafely(guardStop);throw new Error('Session observation unavailable'); }
  async function signIn({email,password,remember=false}={}) {
    if(disposed||cleanupFailed)return result('unavailable');
    if(checkLogoutGuard())return result('logout-pending');
    if(!ready||!online||paused)return result('not-ready');
    if(signing||recovery)return result('busy');
    if(auth.currentUser)return result('sign-out-required');
    if(typeof email!=='string'||!email.trim()||typeof password!=='string'||!password||typeof remember!=='boolean')return result('invalid');
    // Promise microtask ensures the mutation guard is installed before SDK callbacks.
    let attempted=false, signedInUid=null;
    signing=Promise.resolve().then(()=>exclusive(async()=>{
      if(disposed||paused||checkLogoutGuard()||cleanupFailed)return;
      await sdk.setPersistence(auth,remember?sdk.browserLocalPersistence:sdk.browserSessionPersistence);
      if(disposed||paused||checkLogoutGuard()||cleanupFailed||auth.currentUser)return;
      attempted=true;
      try{
        const signedIn=await sdk.signInWithEmailAndPassword(auth,email.trim(),password);
        signedInUid=signedIn?.user?.uid;
      }finally{
        // A shared logout may have started while the SDK was persisting the
        // credential. Remove that late credential inside the same browser lock.
        if(logoutGuard?.runExclusive&&checkLogoutGuard()&&auth.currentUser){
          try{
            await sdk.signOut(auth);
            if(auth.currentUser!==null)throw Error('Late credential not cleared');
          }catch{
            // Keep a new durable intent if cleanup is not confirmed. An older
            // queued logout must not be able to acknowledge this newer failure.
            try{logoutGuard.markPending();}catch{ /* local latch remains */ }
          }
        }
      }
    }));
    stopWatch();invalidate('signing-in',true);
    let failed=false;
    try{await signing;}catch{failed=true;}finally{signing=null;}
    if(disposed||cleanupFailed)return result('unavailable');
    const interrupted=logoutPending;
    if(checkLogoutGuard()||interrupted)return result('logout-pending');
    if(!attempted&&!failed)return result(auth.currentUser?'sign-out-required':'unavailable');
    if(failed){invalidate('sign-in-failed',true);return result('sign-in-failed');}
    if(!key(signedInUid)||auth.currentUser?.uid!==signedInUid){invalidate('sign-in-changed',true);return result('sign-out-required');}
    const state=await refresh();
    return result(state.status==='bound'&&state.uid===signedInUid?'signed-in':'locked');
  }
  const recoveryReady=()=>!disposed&&!paused&&!cleanupFailed&&ready&&online&&!checkLogoutGuard()&&!signing&&!leaving;
  function runRecovery(operation){
    if(recovery)return Promise.resolve(result('busy'));
    const pending=Promise.resolve().then(operation);
    recovery=pending;
    return pending.catch(()=>result('unavailable')).finally(()=>{if(recovery===pending)recovery=null;});
  }
  function requestPasswordReset(email){
    if(!recoveryReady()||typeof sdk.sendPasswordResetEmail!=='function')return Promise.resolve(result('unavailable'));
    if(auth.currentUser)return Promise.resolve(result('sign-out-required'));
    const address=typeof email==='string'?email.trim():'';
    if(address.length>254||!/^\S+@[^\s@]+\.[^\s@]+$/.test(address)||address.split('@').length!==2)return Promise.resolve(result('invalid'));
    return runRecovery(async()=>{
      if(!recoveryReady()||auth.currentUser)return result('unavailable');
      try{await sdk.sendPasswordResetEmail(auth,address);}catch(error){
        // Legacy SDK/backends can return user-not-found. Never expose it as
        // a distinct user-facing outcome; server enumeration protection is separate.
        if(error?.code!=='auth/user-not-found')return result('unavailable');
      }
      return result(recoveryReady()&&!auth.currentUser?'reset-requested':'unavailable');
    });
  }
  function recoverEmail(check){
    if(!recoveryReady()||typeof sdk[check?'reload':'sendEmailVerification']!=='function')return Promise.resolve(result('unavailable'));
    const user=auth.currentUser;
    if(!key(user?.uid)||user.isAnonymous!==false||snapshot.reason!=='email-unverified')return Promise.resolve(result('not-authenticated'));
    const current=()=>recoveryReady()&&auth.currentUser===user;
    return runRecovery(async()=>{
      if(!current())return result('unavailable');
      const credential=await sdk.getIdTokenResult(user,false);
      if(!current()||credential?.signInProvider!=='password'||credential.claims?.sub!==user.uid||credential.claims?.email_verified!==false
        ||typeof credential.token!=='string'||!credential.token)return result('not-authenticated');
      if(check){
        await sdk.reload(user);
        if(!current())return result('unavailable');
        // Reload/force-refresh can trigger the ordinary Auth observer too.
        // Consumers subscribe to the authoritative snapshot, not this ACK.
        await refresh({force:true});
        return result(current()?'verification-checked':'unavailable');
      }
      await sdk.sendEmailVerification(user);
      return result(current()?'verification-requested':'unavailable');
    });
  }
  function signOut() {
    if(disposed)return Promise.resolve(result('unavailable'));
    if(leaving)return leaving;
    logoutPending=true;
    // Synchronous marker write before SDK invocation. If storage is broken,
    // still attempt to sign out, but retain the in-memory lock on failure.
    try{logoutGuard?.markPending();}catch{ /* sign-out is still required */ }
    const pending=signing;
    leaving=Promise.resolve().then(async()=>{
      try{await pending;}catch{ /* logout still required */ }
      try{
        return await exclusive(async()=>{
          await sdk.signOut(auth);
          if(auth.currentUser!==null)throw new Error('Logout not confirmed');
          logoutGuard?.clearPending();
          logoutPending=false;invalidate(paused?'checking':'signed-out',true);return result('signed-out');
        });
      }catch{invalidate('logout-pending',true);return result('logout-pending');}
      finally{leaving=null;}
    });
    stopWatch();invalidate('logout-pending',true);
    return leaving;
  }
  return Object.freeze({
    getSnapshot:()=>snapshot,
    setRoom(value){if(disposed)return Promise.resolve(snapshot);roomId=key(value)?value:null;return refresh();},
    refresh,signIn,signOut,requestPasswordReset,
    pause(){if(!disposed){paused=true;stopWatch();invalidate(checkLogoutGuard()?'logout-pending':'checking',true);}},
    resume(){if(!disposed)paused=false;return refresh({force:true});},
    requestEmailVerification:()=>recoverEmail(false),checkEmailVerification:()=>recoverEmail(true),
    subscribe(fn){if(typeof fn!=='function')throw new TypeError('Listener required');if(!disposed)listeners.add(fn);disposeSafely(()=>fn(snapshot));return()=>listeners.delete(fn);},
    async dispose(){if(!disposed){disposed=true;stopWatch();invalidate('disposed',true);disposeSafely(authStop);disposeSafely(connectionStop);disposeSafely(guardStop);listeners.clear();}await Promise.allSettled([signing,leaving,recovery]);}
  });
}
