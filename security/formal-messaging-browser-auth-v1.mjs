// Browser adapter for the EXISTING verified board session. It never signs in,
// creates a user/person/device binding, or authorizes a Firebase database read.
const reserved=new Set(['constructor','prototype','__proto__']);
const key=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(v)&&!reserved.has(v);
const label=v=>typeof v==='string'&&v.length>=1&&v.length<=64&&v.trim()===v&&!/[\u0000-\u001f\u007f]/.test(v);
const roles=new Set(['viewer','editor','admin']);
const markers=['workboardFormalAccountV1','workboardConversationMutationV1','workboardMessageMutationV1'];
export function createFormalMessagingAuthV1(options){
  return createMessagingAuth(options,auth=>auth.emulatorConfig===null);
}
function createMessagingAuth({auth,sdk,session,logoutGuard,projectId,roomId}={},validHost){
  if(!key(projectId)||!key(roomId)||!auth||auth.app?.options?.projectId!==projectId||!validHost(auth)||
    typeof sdk?.getIdTokenResult!=='function'||typeof session?.getSnapshot!=='function'||typeof session?.subscribe!=='function'||typeof logoutGuard?.isPending!=='function')throw new TypeError('Verified formal messaging host required');
  let owner=null,ownerUser=null,authorized=null,lastSnapshot,serial=0,generation=0,disposed=false;
  const listeners=new Set();
  function retire(){owner=null;ownerUser=null;authorized=null;generation++;}
  function sync(){
    if(disposed)return null;
    let snapshot,user,allowed=false;
    try{snapshot=session.getSnapshot();user=auth.currentUser;allowed=validHost(auth)&&logoutGuard.isPending()===false&&key(user?.uid)&&user.isAnonymous===false;}catch{retire();return null;}
    const fresh=snapshot!==lastSnapshot;lastSnapshot=snapshot;
    if(fresh){authorized=null;generation++;}
    if(!allowed){retire();return null;}
    if(ownerUser&&ownerUser!==user){retire();if(!fresh)return null;}
    if(snapshot?.status==='locked'&&snapshot.reason==='checking')return null;
    if(snapshot?.status!=='bound'||snapshot.roomId!==roomId||snapshot.uid!==user.uid||!label(snapshot.displayName)||!roles.has(snapshot.role)||snapshot.canWriteShared!==(snapshot.role!=='viewer')){retire();return null;}
    if(!fresh)return authorized;
    if(!owner||owner.uid!==user.uid||owner.roomId!==roomId||owner.displayName!==snapshot.displayName||owner.role!==snapshot.role){
      owner=Object.freeze({key:JSON.stringify([roomId,user.uid,++serial]),uid:user.uid,roomId,displayName:snapshot.displayName,role:snapshot.role});
      ownerUser=user;
    }
    authorized={snapshot,user};return authorized;
  }
  function notify(){sync();for(const listener of [...listeners])if(!disposed&&listeners.has(listener))try{listener();}catch{/* One consumer must not block locking another. */}}
  const stop=session.subscribe(notify);
  if(typeof stop!=='function'){retire();throw new TypeError('Disposable verified session required');}
  sync();
  return Object.freeze({
    getUid:()=>sync()?.user.uid??null,
    getScope:()=>sync()?.snapshot??null,
    // Draft ownership only. A checking owner is never a read/write capability.
    getOwner(){sync();return owner;},
    async getToken(){
      const current=sync(),ticket=generation;if(!current)return null;
      try{
        const result=await sdk.getIdTokenResult(current.user,false);
        if(sync()!==current||ticket!==generation||result?.signInProvider!=='password'||result.claims?.sub!==current.user.uid||result.claims.email_verified!==true||markers.some(k=>result.claims[k]===true)||typeof result.token!=='string'||!result.token||result.token.length>16384)return null;
        return result.token;
      }catch{return null;}
    },
    observeAuth(listener){
      if(typeof listener!=='function')throw new TypeError('Listener required');
      if(disposed){listener();return ()=>{};}
      listeners.add(listener);try{listener();}catch{listeners.delete(listener);throw new Error('Messaging observer failed');}
      return ()=>listeners.delete(listener);
    },
    dispose(){if(disposed)return;disposed=true;retire();try{stop();}finally{listeners.clear();}}
  });
}

// Explicit candidate connector. The legacy anonymous connector must not be
// used if this host is selected. Only the exact existing Firebase app is used.
export function createFormalMessagingConnectionV1(options){
  return createConnection(options,createFormalMessagingAuthV1);
}
function createConnection({databaseSdk,board,...options}={},makeAuth){
  if(!options.auth?.app||databaseSdk?.db?.app!==options.auth.app||['ref','get','onValue','set','update','runTransaction','serverTimestamp'].some(k=>typeof databaseSdk?.[k]!=='function')||['readSnapshot','readMemos','canReadRecord','openRecord','subscribe'].some(k=>typeof board?.[k]!=='function'))throw new TypeError('Same-app formal messaging host required');
  const auth=makeAuth(options);
  function authorized(){
    try{
      const scope=auth.getScope();if(!scope)return null;
      const row=board.readSnapshot();
      if(row?.uid!==scope.uid||row.roomId!==scope.roomId||row.currentUser!==scope.displayName||row.connectionMode!=='remote-online'||auth.getScope()!==scope)return null;
      return {scope,row};
    }catch{return null;}
  }
  function readSnapshot(){
    const current=authorized();if(current)return current.row;
    const owner=auth.getOwner();
    // Preserve ownership metadata only during a recheck, never business data.
    return {uid:null,roomId:owner?.roomId??null,currentUser:owner?.displayName??null,connectionMode:'remote-offline',tasks:[],schedules:[]};
  }
  function readMemos(){
    const current=authorized();if(!current)return [];
    try{const rows=board.readMemos();return auth.getScope()===current.scope&&authorized()&&Array.isArray(rows)?rows:[];}catch{return [];}
  }
  function guarded(name,roomOf){return async (...args)=>{
    const current=authorized();if(!current||roomOf(args[0])!==current.scope.roomId||(args[1]?.roomId!==undefined&&args[1].roomId!==current.scope.roomId))return false;
    try{return await board[name](...args)===true&&auth.getScope()===current.scope&&!!authorized();}catch{return false;}
  };}
  const guardedBoard=Object.freeze({
    readSnapshot,readMemos,
    canReadRecord:guarded('canReadRecord',ref=>ref?.roomId),
    openRecord:guarded('openRecord',ref=>ref?.roomId),
    ...(typeof board.openBusinessDraft==='function'?{openBusinessDraft:guarded('openBusinessDraft',draft=>draft?.source?.roomId)}:{}),
    ...(typeof board.closeMessagingDraft==='function'?{closeMessagingDraft:()=>board.closeMessagingDraft()}:{}),
    subscribe(listener){
      if(typeof listener!=='function')throw new TypeError('Listener required');
      const notify=()=>listener(readSnapshot());let stopBoard,stopAuth;
      try{
        stopBoard=board.subscribe(notify);if(typeof stopBoard!=='function')throw new TypeError('Disposable board required');
        stopAuth=auth.observeAuth(notify);
        return ()=>{try{stopAuth();}finally{stopBoard();}};
      }catch(error){try{stopAuth?.();}finally{if(typeof stopBoard==='function')stopBoard();}throw error;}
    }
  });
  return Object.freeze({auth,board:guardedBoard,
    async connect(){
      const scope=auth.getScope();if(!scope||!authorized())return null;
      return await auth.getToken()&&auth.getScope()===scope&&authorized()?Object.freeze({sdk:databaseSdk,auth}):null;
    },dispose:()=>auth.dispose()});
}

// Explicit isolated SDK smoke host. No generic emulator opt-in or caller
// supplied endpoint. The normal formal host above still rejects emulators.
// This host must be used only with a newly initialized synthetic demo app.
const loopbackProject='demo-task-kanri-v568';
const loopbackUrl='https://'+loopbackProject+'-default-rtdb.firebaseio.com';
function loopbackAuth(auth){
  const options=auth?.app?.options,emulator=auth?.emulatorConfig;
  return options?.projectId===loopbackProject&&options.databaseURL===loopbackUrl&&options.apiKey==='demo'&&options.authDomain===loopbackProject+'.firebaseapp.com'&&
    emulator?.protocol==='http'&&emulator.host==='127.0.0.1'&&emulator.port===9099;
}
export function createLoopbackFormalMessagingConnectionV1({databaseSdk,board,...options}={}){
  if(options.projectId!==loopbackProject||!loopbackAuth(options.auth)||databaseSdk?.db!==undefined||
    ['getDatabase','connectDatabaseEmulator','ref','get','onValue','set','update','runTransaction','serverTimestamp'].some(k=>typeof databaseSdk?.[k]!=='function'))throw new TypeError('Dedicated loopback messaging SDK required');
  const db=databaseSdk.getDatabase(options.auth.app);
  if(db?.app!==options.auth.app)throw new TypeError('Same-app loopback database required');
  // Bind the exact emulator before any references are constructed or read.
  databaseSdk.connectDatabaseEmulator(db,'127.0.0.1',9001);
  return createConnection({...options,board,databaseSdk:{...databaseSdk,db}},input=>createMessagingAuth(input,loopbackAuth));
}
