// Isolated browser transport. The server still owns authorization and paths.
// No cookies, client-selected room paths, or persistent record/draft cache.
const unknown=()=>({status:'indeterminate',retrySameRequestId:true});
const statuses=new Map([['updated',200],['applied',200],['already-applied',200],['invalid-request',400],['unauthenticated',401],['forbidden',403],['conflict',409],['unavailable',503],['indeterminate',503]]);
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
        if(!['task-edit','todo-write'].includes(route)||typeof isCurrent!=='function'||!isCurrent())return {status:'unavailable'};
        const user=userFor(scope);if(!user)return {status:'unavailable'};
        const token=await credentialFor(user,scope);
        if(!token||!isCurrent()||userFor(scope)!==user)return {status:'unavailable'};
        const result=await request('/formal/'+route,token,intent);
        return isCurrent()&&userFor(scope)===user?result:unknown();
      }catch{return unknown();}
    }
  });
}
