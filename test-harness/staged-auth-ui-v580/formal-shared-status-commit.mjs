// Only the loopback preview dispatcher supplies the verified authority and
// trusted writer. No public command can contain an internal confirmation.
import {captureSharedStatusCommitRequest,projectSharedStatusCommitResult} from '../../security/staged-status-settings-contract.mjs';
const keys=['uid','roomId','displayName','role','canWriteShared'];
const unknown=()=>({status:'indeterminate',retrySameRequestId:true});
const unavailable=()=>({status:'unavailable'});
const denied=authority=>({status:['unauthenticated','forbidden','unavailable'].includes(authority?.status)?authority.status:'forbidden'});

export async function executeFormalSharedStatusCommit(body,authorizationHeader,{store,checkAuthority,write}={}){
  const command=captureSharedStatusCommitRequest(body);
  if(!command)return {status:'invalid-request'};
  if(typeof store?.resolve!=='function'||typeof checkAuthority!=='function'||typeof write!=='function')return unavailable();
  let scope,entry;
  try{
    const authority=await checkAuthority(authorizationHeader);
    if(authority?.status!=='bound'||!authority.scope)return denied(authority);
    if(authority.scope.canWriteShared!==true||!['editor','admin'].includes(authority.scope.role))return {status:'forbidden'};
    scope=Object.freeze(Object.fromEntries(keys.map(key=>[key,authority.scope[key]])));
    entry=store.resolve(scope,command.intent,command.reviewId);
    // Expiry/restart/mismatch is not evidence that a previous attempt failed.
    // Never obtain a replacement ticket or new operation ID automatically.
    if(!entry)return {status:'review-unavailable'};
  }catch{return unavailable();}
  try{
    const result=await write({authorizationHeader,roomId:scope.roomId,intent:entry.intent});
    const projected=projectSharedStatusCommitResult(command.intent,entry.count,result);
    if(!projected)return unknown();
    const current=await checkAuthority(authorizationHeader);
    if(current?.status!=='bound'||!current.scope||keys.some(key=>current.scope[key]!==scope[key]))return unknown();
    return projected;
  }catch{return unknown();}
}
