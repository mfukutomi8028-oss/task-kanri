// Isolated browser transport. The server still owns authorization and paths.
// No cookies, client-selected room paths, or persistent record/draft cache.
const unknown=()=>({status:'indeterminate',retrySameRequestId:true});
const statuses=new Map([['updated',200],['applied',200],['already-applied',200],['invalid-request',400],['unauthenticated',401],['forbidden',403],['conflict',409],['unavailable',503],['indeterminate',503]]);
// The server validates the deterministic create key against the authenticated UID.
// The browser accepts only the lifecycle ACK contract, not a generic HTTP 200.
function lifecycleResult(intent,result){
  if(['applied','already-applied','updated'].includes(result?.status)){
    const creating=intent.kind==='create';
    if(result.status==='updated'||Object.keys(result).length!==3||
      !Number.isSafeInteger(result.revision)||result.revision!==(creating?1:intent.expectedRevision+1)||
      typeof result.taskKey!=='string'||(creating?!/^formalTask_[0-9a-f]{64}$/.test(result.taskKey):result.taskKey!==intent.taskKey))return unknown();
    return result;
  }
  return result;
}
const stickyRequestId=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(value)&&!['constructor','prototype','__proto__'].includes(value);
const digestHex=async value=>Array.from(new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),b=>b.toString(16).padStart(2,'0')).join('');
async function stickyResult(intent,result){
  if(!['applied','already-applied','updated'].includes(result?.status))return result;
  if(result.status==='updated'||Object.keys(result).length!==2||typeof result.noteId!=='string'||
    !/^[A-Za-z0-9_-]{1,128}$/.test(result.noteId)||['constructor','prototype','__proto__'].includes(result.noteId))return unknown();
  // The server also checks this deterministic identity. No record content,
  // aggregate revision, or client-selected ownership belongs in a sticky ACK.
  const expected=intent.kind==='create'?'formalNote_'+await digestHex(intent.requestId):intent.noteId;
  return result.noteId===expected?result:unknown();
}
async function scheduleResult(uid,intent,result){
  if(!['applied','already-applied','updated'].includes(result?.status))return result;
  const creating=intent.kind==='create';
  if(result.status==='updated'||Object.keys(result).length!==3||
    !Number.isSafeInteger(result.revision)||result.revision!==(creating?1:intent.expectedRevision+1)||typeof result.scheduleId!=='string')return unknown();
  const expected=creating?'formalSchedule_'+await digestHex(JSON.stringify([uid,intent.requestId])):intent.scheduleId;
  return result.scheduleId===expected?result:unknown();
}
export function createFormalBoardTransport({auth,sdk,guard,roomId,fetcher=fetch}={}){
  async function request(path,token,intent){
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),6000);
    try{
      const headers={authorization:'Bearer '+token};
      const options={method:'POST',credentials:'omit',cache:'no-store',headers,signal:controller.signal};
      if(intent!==undefined){headers['content-type']='application/json';options.body=JSON.stringify(intent);}
      const response=await fetcher(path,options);
      if(intent!==undefined){
        const body=await response.json();
        return body&&statuses.get(body.status)===response.status?body:unknown();
      }
      if(response.status===401||response.status===403)return null;
      if(!response.ok)throw Error('Formal read unavailable');
      return await response.json();
    }finally{clearTimeout(timer);}
  }
  const userFor=scope=>scope.roomId===roomId&&auth.currentUser?.uid===scope.uid&&auth.currentUser.isAnonymous===false&&!guard.isPending()?auth.currentUser:null;
  async function credentialFor(user,scope){
    const credential=await sdk.getIdTokenResult(user,false);
    return userFor(scope)===user&&credential.signInProvider==='password'&&credential.claims?.sub===scope.uid&&credential.claims?.email_verified===true&&typeof credential.token==='string'&&credential.token?credential.token:null;
  }
  return Object.freeze({
    async readAccess({uid,roomId:scope,token}){
      if(scope!==roomId)return null;
      const body=await request('/formal/access',token);
      return body?.status==='bound'&&body.session?.uid===uid&&body.session.roomId===scope?body.session:null;
    },
    async readBoard(scope){
      const user=userFor(scope);if(!user)return null;
      const token=await credentialFor(user,scope);if(!token)return null;
      const body=await request('/formal/board',token);
      return userFor(scope)===user&&body?.status==='ok'?body.board:null;
    },
    async writeBoard(scope,route,intent,isCurrent){
      try{
        if(!['task-edit','todo-write','task-lifecycle','sticky-write','schedule-write'].includes(route)||typeof isCurrent!=='function'||!isCurrent())return {status:'unavailable'};
        const lifecycle=route==='task-lifecycle',sticky=route==='sticky-write',schedule=route==='schedule-write';
        // Preserve the exact command across async credential/response checks.
        if(schedule){
          intent=JSON.parse(JSON.stringify(intent));
          if(scope.canWriteShared!==true||!['editor','admin'].includes(scope.role)||!['create','update','delete'].includes(intent?.kind)||!stickyRequestId(intent.requestId)||
            (intent.kind!=='create'&&(typeof intent.scheduleId!=='string'||!intent.scheduleId||!Number.isSafeInteger(intent.expectedRevision)||intent.expectedRevision<0||intent.expectedRevision>=Number.MAX_SAFE_INTEGER)))return {status:'unavailable'};
        }
        if(sticky&&(!['viewer','editor','admin'].includes(scope.role)||!['create','update','move','delete'].includes(intent?.kind)||!stickyRequestId(intent.requestId)))return {status:'unavailable'};
        if(lifecycle&&(scope.canWriteShared!==true||!['editor','admin'].includes(scope.role)||!['create','status','delete'].includes(intent?.kind)))return {status:'unavailable'};
        const user=userFor(scope);if(!user)return {status:'unavailable'};
        const token=await credentialFor(user,scope);
        if(!token||!isCurrent()||userFor(scope)!==user)return {status:'unavailable'};
        const result=await request('/formal/'+route,token,intent);
        if(!isCurrent()||userFor(scope)!==user)return unknown();
        if(sticky){
          const checked=await stickyResult(intent,result);
          return isCurrent()&&userFor(scope)===user?checked:unknown();
        }
        if(schedule){
          const checked=await scheduleResult(user.uid,intent,result);
          return isCurrent()&&userFor(scope)===user?checked:unknown();
        }
        return lifecycle?lifecycleResult(intent,result):result;
      }catch{return unknown();}
    }
  });
}
