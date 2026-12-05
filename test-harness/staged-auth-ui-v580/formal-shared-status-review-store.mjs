// Local preview process only. Store no room snapshot, task IDs or bearer
// token. A ticket is not an authority lease: the future writer must recheck
// authentication, current scope and the trusted room confirmation.
import {randomBytes} from 'node:crypto';
import {parseStagedSharedStatusRetirement,projectSharedStatusReview,validSharedStatusCount,validSharedStatusReviewId,sharedStatusReviewLifetimeMs} from '../../security/staged-status-settings-contract.mjs';

const keys=['uid','roomId','displayName','role','canWriteShared'];
const safeKey=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(value)&&!['constructor','prototype','__proto__'].includes(value);
const scopeKey=scope=>scope&&safeKey(scope.uid)&&safeKey(scope.roomId)&&typeof scope.displayName==='string'&&scope.displayName.length>0&&scope.displayName.length<=64&&scope.displayName.trim()===scope.displayName&&!/[\u0000-\u001f\u007f]/.test(scope.displayName)&&['editor','admin'].includes(scope.role)&&scope.canWriteShared===true?JSON.stringify(keys.map(key=>scope[key])):null;
const commandKey=(intent,parsed)=>JSON.stringify([intent.kind,intent.requestId,intent.baseline,intent.status,parsed.targetStatus]);
const exact=(value,fields)=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&Object.getPrototypeOf(value)===Object.prototype&&Reflect.ownKeys(value).length===fields.length&&fields.every(key=>Object.hasOwn(value,key));
const validInternal=(result,parsed)=>exact(result,['status','count','targetStatus','affected','confirmation'])&&result.status==='ready'&&validSharedStatusCount(result.count)&&result.targetStatus===parsed.targetStatus&&Array.isArray(result.affected)&&result.affected.length===result.count&&result.affected.every(row=>exact(row,['taskKey','expectedRevision'])&&typeof row.taskKey==='string'&&row.taskKey.length>0&&Number.isSafeInteger(row.expectedRevision)&&row.expectedRevision>=0)&&new Set(result.affected.map(row=>row.taskKey)).size===result.count&&typeof result.confirmation==='string'&&/^[0-9a-f]{64}$/.test(result.confirmation);
const maxEntries=256,maxPerActor=16;

export function createFormalSharedStatusReviewStore({now=Date.now}={}){
  const entries=new Map();
  function currentTime(){
    const time=now();
    if(!Number.isSafeInteger(time)||time<=0||!Number.isSafeInteger(time+sharedStatusReviewLifetimeMs))return null;
    for(const [id,entry] of entries)if(entry.review.expiresAt<=time)entries.delete(id);
    return time;
  }
  function issue(scope,intent,result){
    try{
      const time=currentTime(),key=scopeKey(scope),parsed=parseStagedSharedStatusRetirement(intent);
      if(time===null||!key||!parsed||!validInternal(result,parsed))return null;
      const command=commandKey(intent,parsed),actor=JSON.stringify([scope.roomId,scope.uid]);
      let used=0;
      for(const entry of entries.values()){
        if(entry.scope===key&&entry.command===command&&entry.intent.confirmation===result.confirmation&&entry.review.count===result.count)return entry.review;
        if(entry.actor===actor)used++;
      }
      if(entries.size>=maxEntries||used>=maxPerActor)return null;
      const reviewId='statusReview_'+randomBytes(32).toString('hex');
      if(entries.has(reviewId))return null;
      const review=projectSharedStatusReview(intent,{status:'ready',requestId:intent.requestId,count:result.count,sourceStatus:intent.status,targetStatus:parsed.targetStatus,reviewId,expiresAt:time+sharedStatusReviewLifetimeMs});
      if(!review)return null;
      const captured=Object.freeze({kind:intent.kind,requestId:intent.requestId,baseline:Object.freeze([...intent.baseline]),status:intent.status,...(intent.kind==='rename-shared'?{nextStatus:parsed.targetStatus}:{replacementStatus:parsed.targetStatus}),confirmation:result.confirmation});
      entries.set(reviewId,{scope:key,actor,command,intent:captured,review});
      return review;
    }catch{return null;}
  }
  function resolve(scope,intent,reviewId){
    try{
      const time=currentTime(),key=scopeKey(scope),parsed=parseStagedSharedStatusRetirement(intent);
      if(time===null||!key||!parsed||!validSharedStatusReviewId(reviewId))return null;
      const entry=entries.get(reviewId);
      if(!entry||entry.scope!==key||entry.command!==commandKey(intent,parsed))return null;
      return Object.freeze({intent:entry.intent,count:entry.review.count});
    }catch{return null;}
  }
  return Object.freeze({issue,resolve});
}
