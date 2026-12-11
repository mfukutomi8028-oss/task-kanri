// Server-side receipt preparation only. No database access or authorization.
// The trusted caller must derive scope from current authenticated membership,
// read the receipt authoritatively, and recompute the canonical mutation inside
// the SAME proven atomic commit boundary. Never persist a candidate separately
// from its mutation or use a missing recovery receipt to repeat an operation.
import {createHash} from 'node:crypto';

const map=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&[Object.prototype,null].includes(Object.getPrototypeOf(v));
const shape=(v,keys)=>map(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const reserved=new Set(['__proto__','constructor','prototype']);
const key=v=>typeof v==='string'&&v.length>0&&!/[.#$/\[\]\x00-\x1f\x7f]/.test(v)&&!reserved.has(v)&&Buffer.byteLength(v,'utf8')<=768;
const uid=v=>key(v)&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const revision=v=>Number.isSafeInteger(v)&&v>=0;
const timestamp=v=>revision(v)&&v>0;
const label=v=>typeof v==='string'&&v.length>0&&v.length<=64&&v.trim()===v&&!/[\x00-\x1f\x7f]/.test(v);
const fail=reason=>({ok:false,reason});

function describe(request,scope){
  if(request?.kind==='delete-task'){
    if(!shape(request,['kind','base']))return null;
    const b=request.base;
    if(!shape(b,['roomId','uid','displayName','id','fingerprint'])||b.roomId!==scope.roomId||b.uid!==scope.uid||b.displayName!==scope.displayName||!key(b.id)||typeof b.fingerprint!=='string'||Buffer.byteLength(b.fingerprint,'utf8')>8*1024*1024)return null;
    let confirmation;
    try{confirmation=JSON.parse(b.fingerprint)}catch{return null;}
    if(!shape(confirmation,['task','schedules','knowledge','start','archive','edges'])||!map(confirmation.task)||confirmation.task.id!==b.id||!revision(confirmation.task.revision))return null;
    // The existing delete planner compares the full stableJson fingerprint.
    // Parsing here extracts only the confirmed revision; it is not validation
    // of the authoritative related records or of deletion eligibility.
    return {fields:{kind:request.kind,taskId:b.id,expectedRevision:confirmation.task.revision},confirmation:b.fingerprint};
  }
  if(request?.kind==='merge-duplicate'){
    if(!shape(request,['kind','source','target','expectedSourceRevision','expectedTargetRevision'])||!key(request.source)||!key(request.target)||request.source===request.target||![request.expectedSourceRevision,request.expectedTargetRevision].every(v=>revision(v)&&v<Number.MAX_SAFE_INTEGER))return null;
    return {fields:{kind:request.kind,taskId:request.source,expectedRevision:request.expectedSourceRevision,targetId:request.target,expectedTargetRevision:request.expectedTargetRevision},confirmation:null};
  }
  return null;
}

export function prepareSharedMutationReceipt({scope,operationId,mode,request,existingReceipt,now}={}){
  if(!map(scope)||scope.status!=='bound'||!['editor','admin'].includes(scope.role)||!key(scope.roomId)||scope.roomId.length>60||!uid(scope.uid)||!label(scope.displayName))return fail('invalid-scope');
  if(!uid(operationId)||operationId.length>96||!['submit','recover'].includes(mode))return fail('invalid-request');
  const description=describe(request,scope);
  if(!description)return fail('invalid-request');
  const {fields,confirmation}=description;
  const {kind,taskId,expectedRevision,targetId,expectedTargetRevision}=fields;
  // Fixed field order and a version domain bind the exact confirmed intent,
  // independent of incoming object property order. Do not persist task content.
  const requestDigest=createHash('sha256').update(JSON.stringify(['shared-mutation-v1',scope.roomId,scope.uid,scope.displayName,operationId,kind,taskId,expectedRevision,targetId??null,expectedTargetRevision??null,confirmation]),'utf8').digest('hex');
  const identity={version:1,roomId:scope.roomId,uid:scope.uid,operationId,...fields,requestDigest};
  const path=`boardPrivateV1/${scope.roomId}/${scope.uid}/sharedMutationReceiptsV1/${operationId}`;
  if(existingReceipt===undefined)return fail('outcome-unknown');
  if(existingReceipt!==null){
    if(!shape(existingReceipt,[...Object.keys(identity),'committedAt'])||!timestamp(existingReceipt.committedAt)||!Object.entries(identity).every(([k,v])=>existingReceipt[k]===v))return fail('receipt-conflict');
    // Only an authoritative receipt read under current scope can support this
    // status. The adapter must enforce that precondition, not trust a cache.
    return {ok:true,status:'committed',path,record:Object.freeze({...identity,committedAt:existingReceipt.committedAt})};
  }
  if(mode==='recover')return fail('outcome-unknown');
  if(!timestamp(now))return fail('invalid-request');
  return {ok:true,status:'candidate',path,record:Object.freeze({...identity,committedAt:now})};
}
