// One Firebase session observer for the existing board. No timer, API proxy,
// board refresh, independent token store, or data-write authorization here.
// Security Rules must independently enforce every database access.
const key=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(value)&&!['constructor','prototype','__proto__'].includes(value);
// Existing room links support Japanese and spaces (up to 60 characters).
const roomKey=value=>typeof value==='string'&&value.length>0&&value.length<=60&&!/[.#$\/\[\]\x00-\x1f\x7f]/.test(value)&&!['constructor','prototype','__proto__'].includes(value);
const roles=new Set(['viewer','editor','admin']);
const label=value=>typeof value==='string'&&value.length>0&&value.length<=12&&value===value.normalize('NFKC')&&!/[\s\u0000-\u001f\u007f]/.test(value);

export function createBoardLoginSessionV1({auth,database,authSdk,databaseSdk,roomId,onState}={}){
  if(!auth?.app||database?.app!==auth.app||!roomKey(roomId)||typeof onState!=='function'||
    ['onIdTokenChanged','getIdTokenResult'].some(name=>typeof authSdk?.[name]!=='function')||
    ['ref','onValue'].some(name=>typeof databaseSdk?.[name]!=='function'))throw new TypeError('Invalid board login configuration');
  let disposed=false,epoch=0,active=null,stopAuth,previous;
  function publish(next){
    if(disposed||previous&&Object.keys(next).length===Object.keys(previous).length&&Object.keys(next).every(k=>next[k]===previous[k]))return;
    previous=Object.freeze(next);onState(previous);
  }
  function stopMembership(){const old=active;active=null;old?.stop?.();}
  function lock(status){stopMembership();publish({status});}
  async function changed(user){
    if(disposed||auth.currentUser!==user)return;
    const ticket=++epoch;
    if(!user){lock('signed-out');return;}
    if(!key(user.uid)||user.isAnonymous!==false){lock('unauthenticated');return;}
    const uid=user.uid;
    // A replacement Firebase User object is a new authentication lifetime,
    // even when it has the same UID. Keep a normal refresh on the same User.
    if(active?.user!==user||active.uid!==uid)lock('checking');
    if(disposed)return;
    const current=()=>!disposed&&ticket===epoch&&auth.currentUser===user&&user.uid===uid;
    try{
      // The SDK returns its cached token or refreshes it when needed. Never
      // force a refresh for normal operations or rebuild an unchanged session.
      const token=await authSdk.getIdTokenResult(user);
      if(!current())return;
      if(token?.signInProvider!=='password'||token.claims?.sub!==uid){lock('unauthenticated');return;}
      if(token.claims.email_verified!==true){lock('email-unverified');return;}
      if(active?.user===user&&active.uid===uid)return;
      const entry={uid,user,stop:null};active=entry;
      const live=()=>!disposed&&active===entry&&auth.currentUser===user&&user.uid===uid&&user.isAnonymous===false;
      const failed=()=>{if(live())lock('unavailable');};
      const stop=databaseSdk.onValue(databaseSdk.ref(database,'boardAccessV1/'+roomId+'/'+uid),snapshot=>{
        if(!live())return;
        const profile=snapshot.val();
        if(!profile||profile.approved!==true||!roles.has(profile.role)||!label(profile.displayName)){
          publish({status:'forbidden'});return;
        }
        publish({status:'bound',uid,roomId,displayName:profile.displayName,role:profile.role,canWriteShared:profile.role!=='viewer'});
      },failed);
      if(typeof stop!=='function')throw new TypeError('Invalid membership subscription');
      if(active!==entry||disposed)stop();else entry.stop=stop;
    }catch{if(current())lock('unavailable');}
  }
  publish({status:'checking'});
  try{
    stopAuth=authSdk.onIdTokenChanged(auth,changed,()=>{if(!disposed){epoch++;lock('unavailable');}});
    if(typeof stopAuth!=='function')throw new TypeError('Invalid Auth subscription');
  }catch{disposed=true;epoch++;stopMembership();throw new Error('Board login observation unavailable');}
  return Object.freeze({dispose(){if(disposed)return;disposed=true;epoch++;stopMembership();stopAuth();}});
}

// Explicit user actions only. Keep credentials and persistence under Firebase
// Auth; the existing session observer alone decides whether the board may open.
export function createBoardLoginActionsV1({auth,authSdk}={}){
  if(!auth?.app||typeof auth.authStateReady!=='function'||
    ['setPersistence','signInWithEmailAndPassword','signOut','sendPasswordResetEmail'].some(name=>typeof authSdk?.[name]!=='function')||
    !authSdk.browserLocalPersistence||!authSdk.browserSessionPersistence)throw new TypeError('Invalid board login actions configuration');
  let busy=false;
  async function run(action){
    if(busy)throw Error('auth-operation-in-progress');
    busy=true;
    try{return await action();}finally{busy=false;}
  }
  function emailAddress(value){
    if(typeof value!=='string'||!value.trim())throw Error('invalid-login-input');
    return value.trim();
  }
  function requireSignedOut(){
    // Never implicitly replace a restored account, including the old messaging
    // anonymous identity. The caller must handle account transition explicitly.
    if(auth.currentUser!==null)throw Error('existing-session');
  }
  return Object.freeze({
    async signIn({email,password,remember=false}={}){
      const address=emailAddress(email);
      if(typeof password!=='string'||!password||typeof remember!=='boolean')throw Error('invalid-login-input');
      return run(async()=>{
        await auth.authStateReady();
        requireSignedOut();
        await authSdk.setPersistence(auth,remember?authSdk.browserLocalPersistence:authSdk.browserSessionPersistence);
        requireSignedOut();
        // Do not expose or retain the credential result in our own state.
        await authSdk.signInWithEmailAndPassword(auth,address,password);
      });
    },
    async signOut(){return run(async()=>{await auth.authStateReady();await authSdk.signOut(auth);});},
    async signOutAnonymous(){return run(async()=>{
      await auth.authStateReady();
      const user=auth.currentUser;
      if(!user||user.isAnonymous!==true)throw Error('anonymous-session-not-found');
      if(auth.currentUser!==user)throw Error('session-changed');
      await authSdk.signOut(auth);
    });},
    async sendVerificationEmail(){return run(async()=>{
      await auth.authStateReady();
      const user=auth.currentUser;
      if(!user||user.isAnonymous!==false)throw Error('verification-session-not-found');
      if(user.emailVerified===true)return false;
      if(typeof authSdk.sendEmailVerification!=='function')throw Error('verification-unavailable');
      await authSdk.sendEmailVerification(user);
      return true;
    });},
    async refreshVerification(){return run(async()=>{
      await auth.authStateReady();
      const user=auth.currentUser;
      if(!user||user.isAnonymous!==false)throw Error('verification-session-not-found');
      if(typeof authSdk.reload!=='function'||typeof authSdk.getIdTokenResult!=='function')throw Error('verification-unavailable');
      await authSdk.reload(user);
      if(auth.currentUser!==user)throw Error('session-changed');
      if(user.emailVerified!==true)return false;
      await authSdk.getIdTokenResult(user,true);
      return true;
    });},
    async resetPassword(email){const address=emailAddress(email);return run(()=>authSdk.sendPasswordResetEmail(auth,address));}
  });
}
