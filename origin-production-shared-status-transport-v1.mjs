// Browser-safe production transport for authenticated shared-status operations.
// No storage, cookies, automatic retry or client-side shared-task authority.
import {
  validStatusSettingsList,stagedTaskDefaultStatuses,
  validStagedTaskTransitionStatus,sameStagedTaskStatus
} from './security/staged-status-settings-contract.mjs';

const scopeKeys=['uid','roomId','displayName','role','canWriteShared'];
const exact=(value,keys)=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&
  Reflect.ownKeys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
const requestId=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(value)&&
  !['constructor','prototype','__proto__'].includes(value);
const label=value=>typeof value==='string'&&value.length>0&&value.length<=20&&
  value===value.normalize('NFKC')&&value===value.trim()&&!/[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u.test(value);
const custom=value=>validStagedTaskTransitionStatus(value)&&!stagedTaskDefaultStatuses.includes(value);
const unavailable=()=>({status:'unavailable'});
const uncertain=()=>({status:'indeterminate',retrySameRequestId:true});
const readCodes=new Map([[200,new Set(['ready','not-in-use'])],[400,new Set(['invalid-request'])],[401,new Set(['unauthenticated'])],[403,new Set(['forbidden'])],[409,new Set(['conflict','unreviewed','over-limit'])],[503,new Set(['unavailable'])]]);
const writeCodes=new Map([[400,new Set(['invalid-request'])],[401,new Set(['unauthenticated'])],[403,new Set(['forbidden'])],[409,new Set(['conflict'])]]);
function validOrigin(value){
  if(typeof value!=='string')return false;
  try{const url=new URL(value);return url.protocol==='https:'&&url.origin===value&&!url.username&&!url.password&&url.pathname==='/';}
  catch{return false;}
}
function validScope(scope,roomId){
  return (scope?.status===undefined||scope.status==='bound')&&typeof scope.uid==='string'&&requestId(scope.uid)&&
    scope.roomId===roomId&&requestId(scope.roomId)&&typeof scope.displayName==='string'&&
    scope.displayName.length>0&&scope.displayName.length<=64&&scope.displayName===scope.displayName.trim()&&
    ['editor','admin'].includes(scope.role)&&scope.canWriteShared===true;
}
function validCommand(intent,withConfirmation){
  const rename=intent?.kind==='rename-shared';
  const fields=rename?['kind','requestId','baseline','status','nextStatus']:
    intent?.kind==='delete-shared'?['kind','requestId','baseline','status','replacementStatus']:[];
  if(!fields.length)return false;
  if(withConfirmation)fields.push('confirmation');
  if(!exact(intent,fields)||!requestId(intent.requestId)||!validStatusSettingsList(intent.baseline)||
    !custom(intent.status)||!intent.baseline.includes(intent.status))return false;
  const target=rename?intent.nextStatus:intent.replacementStatus;
  if(!validStagedTaskTransitionStatus(target)||target==='完了'||target===intent.status)return false;
  if(rename)return custom(target)&&!intent.baseline.some(value=>sameStagedTaskStatus(value,target));
  return intent.baseline.includes(target);
}
function snapshotIntent(intent,withConfirmation){
  try{
    if(!validCommand(intent,withConfirmation))return null;
    const encoded=JSON.stringify(intent);
    if(typeof encoded!=='string'||new TextEncoder().encode(encoded).length>131072)return null;
    const copy=JSON.parse(encoded);
    return validCommand(copy,withConfirmation)?copy:null;
  }catch{return null;}
}
function checkedRead(responseStatus,body,intent){
  if(!recordBody(body))return unavailable();
  const accepted=readCodes.get(responseStatus);
  if(!accepted?.has(body.status))return unavailable();
  if(body.status==='ready'){
    const target=intent.kind==='rename-shared'?intent.nextStatus:intent.replacementStatus;
    return exact(body,['status','count','targetStatus','confirmation'])&&
      Number.isSafeInteger(body.count)&&body.count>=1&&body.count<=50&&body.targetStatus===target&&
      typeof body.confirmation==='string'&&/^[0-9a-f]{64}$/.test(body.confirmation)
      ?{status:'ready',count:body.count,targetStatus:body.targetStatus,confirmation:body.confirmation}:unavailable();
  }
  return exact(body,['status'])?body:unavailable();
}
function recordBody(value){return value!==null&&typeof value==='object'&&!Array.isArray(value);}
function checkedWrite(responseStatus,body,intent){
  if(responseStatus===200&&exact(body,['status','requestId','count'])&&
    ['applied','already-applied'].includes(body.status)&&body.requestId===intent.requestId&&
    Number.isSafeInteger(body.count)&&body.count>=1&&body.count<=50)return body;
  const accepted=writeCodes.get(responseStatus);
  if(accepted?.has(body?.status)&&exact(body,['status']))return body;
  if(responseStatus===503&&exact(body,['status','retrySameRequestId'])&&
    body.status==='indeterminate'&&body.retrySameRequestId===true)return uncertain();
  return uncertain();
}

export function createProductionSharedStatusTransportV1({
  auth,sdk,guard={isPending:()=>false},roomId,apiBaseUrl,fetcher=globalThis.fetch
}={}){
  let base;
  try{
    const url=new URL(apiBaseUrl);
    const hostname=url.hostname.toLowerCase().replace(/^\\[|\\]$/g,'');
    const ipAddress=/^(?:[0-9]{1,3}\\.){3}[0-9]{1,3}$/.test(hostname)||hostname.includes(':');
    const localHost=hostname==='localhost'||hostname.endsWith('.localhost')||hostname.endsWith('.local')||
      hostname.startsWith('127.')||hostname==='0.0.0.0';
    if(url.protocol!=='https:'||!hostname.includes('.')||ipAddress||localHost||url.username||url.password||
      url.pathname!=='/'||url.search||url.hash)throw Error();
    base=url.origin;
  }catch{throw new TypeError('Exact HTTPS API origin required');}
  if(!requestId(roomId)||!auth||!sdk||typeof sdk.getIdTokenResult!=='function'||
    typeof fetcher!=='function'||typeof guard?.isPending!=='function')
    throw new TypeError('Authenticated browser transport dependencies required');

  const userFor=scope=>validScope(scope,roomId)&&auth.currentUser?.uid===scope.uid&&
    auth.currentUser.isAnonymous===false&&!guard.isPending()?auth.currentUser:null;
  async function credentialFor(user,scope){
    const result=await sdk.getIdTokenResult(user,false);
    return userFor(scope)===user&&result?.signInProvider==='password'&&
      result.claims?.sub===scope.uid&&result.claims?.email_verified===true&&
      typeof result.token==='string'&&result.token?result.token:null;
  }
  async function post(path,token,intent){
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),6000);
    try{
      const response=await fetcher(base+path,{
        method:'POST',credentials:'omit',cache:'no-store',redirect:'error',signal:controller.signal,
        headers:{authorization:'Bearer '+token,'content-type':'application/json'},
        body:JSON.stringify({roomId,intent})
      });
      let body;
      try{body=await response.json();}catch{return {status:response.status,body:null};}
      return {status:response.status,body};
    }finally{clearTimeout(timer);}
  }
  async function review(scope,intent,isCurrent){
    try{
      if(typeof isCurrent!=='function'||!isCurrent()||!validScope(scope,roomId))return unavailable();
      scope=Object.fromEntries(scopeKeys.map(key=>[key,scope[key]]));
      intent=snapshotIntent(intent,false);if(!intent)return unavailable();
      const user=userFor(scope);if(!user)return unavailable();
      const token=await credentialFor(user,scope);
      if(!token||!isCurrent()||userFor(scope)!==user)return unavailable();
      const result=await post('/api/v1/shared-status/review',token,intent);
      if(!isCurrent()||userFor(scope)!==user)return unavailable();
      return checkedRead(result.status,result.body,intent);
    }catch{return unavailable();}
  }
  async function write(scope,intent,isCurrent){
    let dispatched=false;
    try{
      if(typeof isCurrent!=='function'||!isCurrent()||!validScope(scope,roomId))return unavailable();
      scope=Object.fromEntries(scopeKeys.map(key=>[key,scope[key]]));
      intent=snapshotIntent(intent,true);if(!intent)return unavailable();
      const user=userFor(scope);if(!user)return unavailable();
      const token=await credentialFor(user,scope);
      if(!token||!isCurrent()||userFor(scope)!==user)return unavailable();
      dispatched=true;
      const result=await post('/api/v1/shared-status/retire',token,intent);
      if(!isCurrent()||userFor(scope)!==user)return uncertain();
      return checkedWrite(result.status,result.body,intent);
    }catch{return dispatched?uncertain():unavailable();}
  }
  return Object.freeze({review,write});
}
