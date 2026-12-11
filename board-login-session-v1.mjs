// One Firebase session observer for the existing board. No timer, API proxy,
// board refresh, independent token store, or data-write authorization here.
// Security Rules must independently enforce every database access.
const key=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(value)&&!['constructor','prototype','__proto__'].includes(value);
const roles=new Set(['viewer','editor','admin']);
const label=value=>typeof value==='string'&&value.length>0&&value.length<=64&&value===value.trim()&&!/[\u0000-\u001f\u007f]/.test(value);

export function createBoardLoginSessionV1({auth,database,authSdk,databaseSdk,roomId,onState}={}){
  if(!auth?.app||database?.app!==auth.app||!key(roomId)||typeof onState!=='function'||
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
    if(active?.uid!==uid)lock('checking');
    const current=()=>!disposed&&ticket===epoch&&auth.currentUser===user&&user.uid===uid;
    try{
      // The SDK returns its cached token or refreshes it when needed. Never
      // force a refresh for normal operations or rebuild an unchanged session.
      const token=await authSdk.getIdTokenResult(user);
      if(!current())return;
      if(token?.signInProvider!=='password'||token.claims?.sub!==uid){lock('unauthenticated');return;}
      if(token.claims.email_verified!==true){lock('email-unverified');return;}
      if(active?.uid===uid)return;
      const entry={uid,stop:null};active=entry;
      const live=()=>!disposed&&active===entry&&auth.currentUser?.uid===uid&&auth.currentUser.isAnonymous===false;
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
