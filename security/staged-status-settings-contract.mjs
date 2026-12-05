// Exact, bounded status-list contract shared by migration, preview read and
// browser transport. A valid list is a preference, never write authority.
const completed='\u5b8c\u4e86';
const statusKey=value=>value.normalize('NFKC').toLowerCase().replace(/\s+/g,'');
const label=value=>typeof value==='string'&&value.length>0&&value.length<=20&&value===value.normalize('NFKC')&&value===value.trim()&&!/[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u.test(value);
export function validStatusSettingsList(value){
  return Array.isArray(value)&&value.length<=500&&Reflect.ownKeys(value).length===value.length+1&&
    Array.from({length:value.length},(_,i)=>Object.hasOwn(value,i)).every(Boolean)&&value.every(label)&&
    value.includes(completed)&&new Set(value.map(statusKey)).size===value.length;
}

// Canonical status syntax only. Membership and shared write authority are
// evaluated against the current trusted room by the lifecycle planner.
export const stagedTaskDefaultStatuses=Object.freeze(['\u672a\u7740\u624b','\u5bfe\u5fdc\u4e2d','\u78ba\u8a8d\u5f85\u3061','\u4fdd\u7559',completed]);
export function validStagedTaskTransitionStatus(value){
  if(!label(value))return false;
  const key=statusKey(value);
  return Boolean(key)&&(stagedTaskDefaultStatuses.includes(value)||!stagedTaskDefaultStatuses.some(item=>statusKey(item)===key));
}
export const sameStagedTaskStatus=(a,b)=>statusKey(a)===statusKey(b);

// Browser-safe command/ACK contract. The server still owns identity, scope,
// the current list, receipt checks and the transaction. No client UID fields.
const commandRecord=value=>value!==null&&typeof value==='object'&&(Object.getPrototypeOf(value)===Object.prototype||Object.getPrototypeOf(value)===null);
const exactCommand=(value,keys)=>commandRecord(value)&&Reflect.ownKeys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
const requestKey=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(value)&&!['constructor','prototype','__proto__'].includes(value);
const writeFields={add:['kind','requestId','baseline','status'],reorder:['kind','requestId','baseline','statuses'],rename:['kind','requestId','baseline','status','nextStatus'],delete:['kind','requestId','baseline','status']};
const custom=value=>validStagedTaskTransitionStatus(value)&&!stagedTaskDefaultStatuses.includes(value);
export const statusSettingsWriteBodyLimit=131072;
// This is command validation and derivation only, never shared-task authorization.
export function derivePersonalStatusSettingsList(intent){
  try{
    if(!commandRecord(intent)||typeof intent.kind!=='string'||!Object.hasOwn(writeFields,intent.kind)||!exactCommand(intent,writeFields[intent.kind])||!requestKey(intent.requestId)||!validStatusSettingsList(intent.baseline))return null;
    const {kind,baseline,status,nextStatus,statuses}=intent;
    let desired;
    if(kind==='add'){
      if(!custom(status))return null;
      desired=[...baseline,status];
    }else if(kind==='reorder'){
      if(!validStatusSettingsList(statuses)||statuses.length!==baseline.length||!statuses.every(value=>baseline.includes(value)))return null;
      desired=[...statuses];
    }else{
      if(!custom(status)||!baseline.includes(status))return null;
      if(kind==='rename'&&(!custom(nextStatus)||baseline.some(value=>sameStagedTaskStatus(value,nextStatus))))return null;
      desired=kind==='rename'?baseline.map(value=>value===status?nextStatus:value):baseline.filter(value=>value!==status);
    }
    return validStatusSettingsList(desired)?desired:null;
  }catch{return null;}
}
export const validPersonalStatusSettingsIntent=intent=>derivePersonalStatusSettingsList(intent)!==null;
export function projectPersonalStatusSettingsWriteAck(intent,result){
  if(!validPersonalStatusSettingsIntent(intent)||!exactCommand(result,['status','requestId'])||!['applied','already-applied'].includes(result.status)||result.requestId!==intent.requestId)return null;
  return {status:result.status,requestId:result.requestId};
}

// Shared review syntax is identical on browser and trusted server; a valid
// command or projected ticket never grants authority or proves persistence.
export const maxSharedStatusAffected=50;
export const sharedStatusReviewLifetimeMs=300000;
export function parseStagedSharedStatusRetirement(intent){
  try{
    if(!commandRecord(intent))return null;
    const rename=intent.kind==='rename-shared';
    if(!rename&&intent.kind!=='delete-shared')return null;
    if(!exactCommand(intent,['kind','requestId','baseline','status',rename?'nextStatus':'replacementStatus']))return null;
    const {requestId,baseline,status}=intent;
    const privateIntent={kind:rename?'rename':'delete',requestId,baseline,status,...(rename?{nextStatus:intent.nextStatus}:{})};
    const desired=derivePersonalStatusSettingsList(privateIntent);
    if(!desired)return null;
    const targetStatus=rename?intent.nextStatus:intent.replacementStatus;
    if(!validStagedTaskTransitionStatus(targetStatus)||targetStatus===completed||!(desired.includes(targetStatus)||stagedTaskDefaultStatuses.includes(targetStatus)))return null;
    return {privateIntent,targetStatus,desired};
  }catch{return null;}
}
export const validSharedStatusReviewId=value=>typeof value==='string'&&/^statusReview_[0-9a-f]{64}$/.test(value);
export const validSharedStatusCount=value=>Number.isSafeInteger(value)&&value>=1&&value<=maxSharedStatusAffected;
export function projectSharedStatusReview(intent,value){
  try{
    const parsed=parseStagedSharedStatusRetirement(intent);
    if(!parsed||!exactCommand(value,['status','requestId','count','sourceStatus','targetStatus','reviewId','expiresAt'])||value.status!=='ready'||value.requestId!==intent.requestId||!validSharedStatusCount(value.count)||value.sourceStatus!==intent.status||value.targetStatus!==parsed.targetStatus||!validSharedStatusReviewId(value.reviewId)||!Number.isSafeInteger(value.expiresAt)||value.expiresAt<=0)return null;
    return Object.freeze({status:value.status,requestId:value.requestId,count:value.count,sourceStatus:value.sourceStatus,targetStatus:value.targetStatus,reviewId:value.reviewId,expiresAt:value.expiresAt});
  }catch{return null;}
}

// Browser sends the opaque review ID, never the internal room digest.
export function captureSharedStatusCommitRequest(value){
  try{
    if(!exactCommand(value,['intent','reviewId'])||!parseStagedSharedStatusRetirement(value.intent)||!validSharedStatusReviewId(value.reviewId))return null;
    const encoded=JSON.stringify(value);
    if(new TextEncoder().encode(encoded).length>statusSettingsWriteBodyLimit)return null;
    const captured=JSON.parse(encoded);
    if(!exactCommand(captured,['intent','reviewId'])||!parseStagedSharedStatusRetirement(captured.intent)||!validSharedStatusReviewId(captured.reviewId))return null;
    return Object.freeze({intent:Object.freeze({...captured.intent,baseline:Object.freeze([...captured.intent.baseline])}),reviewId:captured.reviewId});
  }catch{return null;}
}
// Strict projection for both trusted service ACK and browser response.
export function projectSharedStatusCommitResult(intent,count,result){
  try{
    if(!parseStagedSharedStatusRetirement(intent)||!validSharedStatusCount(count))return null;
    if(exactCommand(result,['status','requestId','count'])&&['applied','already-applied'].includes(result.status)&&result.requestId===intent.requestId&&result.count===count)return {status:result.status,requestId:result.requestId,count};
    if(exactCommand(result,['status'])&&['invalid-request','unauthenticated','forbidden','conflict','unavailable','review-unavailable'].includes(result.status))return {status:result.status};
    if(exactCommand(result,['status','retrySameRequestId'])&&result.status==='indeterminate'&&result.retrySameRequestId===true)return {status:'indeterminate',retrySameRequestId:true};
    return null;
  }catch{return null;}
}
