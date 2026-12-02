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

export function createStagedBrowserAccountSession({auth,sdk,readAccess,watchAccess,watchConnection,clearPrivateState}={}) {
  if (!auth || ['onIdTokenChanged','getIdTokenResult','setPersistence','signInWithEmailAndPassword','signOut'].some(k=>typeof sdk?.[k]!=='function')
    || !sdk.browserSessionPersistence || !sdk.browserLocalPersistence
    || [readAccess,watchAccess,watchConnection,clearPrivateState].some(fn=>typeof fn!=='function')) throw new TypeError('Trusted session adapters required');
  let ready=false, online=false, disposed=false, cleanupFailed=false, logoutPending=false;
  let roomId=null, generation=0, snapshot=locked('initializing'), lastBound=null;
  let authStop, connectionStop, watched=null, signing=null, leaving=null;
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
    const user=auth.currentUser, room=roomId;
    const changed=lastBound && (lastBound.uid!==user?.uid || lastBound.roomId!==room);
    const permitted=ready&&online&&!signing&&!logoutPending&&!cleanupFailed&&key(room)&&key(user?.uid)&&user.isAnonymous===false;
    const ticket=invalidate(permitted?'checking':logoutPending?'logout-pending':'unavailable',Boolean(changed||!permitted&&lastBound));
    if (ticket!==generation) return snapshot;
    if (!permitted || (watched && (watched.uid!==user?.uid || watched.roomId!==room))) stopWatch();
    if (!permitted) return snapshot;
    const current=()=>!disposed&&ticket===generation&&online&&!logoutPending&&!signing&&!cleanupFailed&&auth.currentUser===user&&roomId===room;
    const deny=reason=>{if(current()){stopWatch();invalidate(reason,true);}return snapshot;};
    try {
      const credential=await sdk.getIdTokenResult(user,force===true);
      if(!current())return snapshot;
      if(credential?.signInProvider!=='password'||credential.claims?.email_verified!==true
        ||credential.claims?.sub!==user.uid||typeof credential.token!=='string'||!credential.token) return deny('not-authenticated');
      const scope=Object.freeze({uid:user.uid,roomId:room});
      if(!watch(scope)||!current())return snapshot;
      const binding=await readAccess({...scope,token:credential.token});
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
    if(!online){stopWatch();invalidate('offline',true);}
    else void refresh();
  }
  try {
    authStop=sdk.onIdTokenChanged(auth,authChanged,()=>{ready=false;stopWatch();invalidate('auth-unavailable',true);});
    connectionStop=watchConnection(connectionChanged,()=>connectionChanged(false));
    if(typeof authStop!=='function'||typeof connectionStop!=='function')throw new Error('Invalid subscription');
  } catch { disposed=true;stopWatch();disposeSafely(authStop);disposeSafely(connectionStop);throw new Error('Session observation unavailable'); }
  async function signIn({email,password,remember=false}={}) {
    if(disposed||cleanupFailed)return result('unavailable');
    if(logoutPending)return result('logout-pending');
    if(!ready||!online)return result('not-ready');
    if(signing)return result('busy');
    if(auth.currentUser)return result('sign-out-required');
    if(typeof email!=='string'||!email.trim()||typeof password!=='string'||!password||typeof remember!=='boolean')return result('invalid');
    // Promise microtask ensures the mutation guard is installed before SDK callbacks.
    let attempted=false, signedInUid=null;
    signing=Promise.resolve().then(async()=>{
      if(disposed||logoutPending||cleanupFailed)return;
      await sdk.setPersistence(auth,remember?sdk.browserLocalPersistence:sdk.browserSessionPersistence);
      if(disposed||logoutPending||cleanupFailed||auth.currentUser)return;
      attempted=true;
      const signedIn=await sdk.signInWithEmailAndPassword(auth,email.trim(),password);
      signedInUid=signedIn?.user?.uid;
    });
    stopWatch();invalidate('signing-in',true);
    let failed=false;
    try{await signing;}catch{failed=true;}finally{signing=null;}
    if(disposed||cleanupFailed)return result('unavailable');
    if(logoutPending)return result('logout-pending');
    if(!attempted&&!failed)return result(auth.currentUser?'sign-out-required':'unavailable');
    if(failed){invalidate('sign-in-failed',true);return result('sign-in-failed');}
    if(!key(signedInUid)||auth.currentUser?.uid!==signedInUid){invalidate('sign-in-changed',true);return result('sign-out-required');}
    const state=await refresh();
    return result(state.status==='bound'&&state.uid===signedInUid?'signed-in':'locked');
  }
  function signOut() {
    if(disposed)return Promise.resolve(result('unavailable'));
    if(leaving)return leaving;
    logoutPending=true;
    const pending=signing;
    leaving=Promise.resolve().then(async()=>{
      try{await pending;}catch{ /* logout still required */ }
      try{
        await sdk.signOut(auth);
        if(auth.currentUser!==null)throw new Error('Logout not confirmed');
        logoutPending=false;invalidate('signed-out',true);return result('signed-out');
      }catch{invalidate('logout-pending',true);return result('logout-pending');}
      finally{leaving=null;}
    });
    stopWatch();invalidate('logout-pending',true);
    return leaving;
  }
  return Object.freeze({
    getSnapshot:()=>snapshot,
    setRoom(value){if(disposed)return Promise.resolve(snapshot);roomId=key(value)?value:null;return refresh();},
    refresh,signIn,signOut,
    subscribe(fn){if(typeof fn!=='function')throw new TypeError('Listener required');if(!disposed)listeners.add(fn);disposeSafely(()=>fn(snapshot));return()=>listeners.delete(fn);},
    async dispose(){if(!disposed){disposed=true;stopWatch();invalidate('disposed',true);disposeSafely(authStop);disposeSafely(connectionStop);listeners.clear();}await Promise.allSettled([signing,leaving]);}
  });
}
