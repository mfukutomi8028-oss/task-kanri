// Browser-safe review/write contract. The trusted transaction must independently
// verify authority, topology, current revisions and the confirmation digest.
import {validTaskRecurrenceV1} from './task-recurrence-rule-v1.mjs';
import {recurringDeleteKindV1} from './task-recurring-delete-dispatch-v1.mjs';
import {validTaskStartDateV1} from './task-start-date-v1.mjs';
const record=v=>v!==null&&typeof v==='object'&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
const exact=(v,keys)=>record(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const reserved=v=>['constructor','prototype','__proto__'].includes(v);
const key=v=>typeof v==='string'&&v.length>0&&new TextEncoder().encode(v).length<=768&&!/[.#$/\[\]\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(v)&&!reserved(v);
const requestKey=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(v)&&!reserved(v);
const revision=v=>Number.isSafeInteger(v)&&v>=1&&v<Number.MAX_SAFE_INTEGER-1;
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const count=v=>Number.isSafeInteger(v)&&v>=0&&v<=500;
const title=v=>typeof v==='string'&&v.trim().length>0&&v.length<=512&&!/[\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(v);
const core=['kind','taskKey','expectedRevision','requestId'];
export function validRecurringScopeIntentV1(v,confirmed=false){
  if(typeof confirmed!=='boolean'||!record(v)||!['recurring-delete','recurring-rule-update'].includes(v.kind))return false;
  const deletion=v.kind==='recurring-delete';
  return exact(v,[...core,deletion?'scope':'repeat',...(confirmed?['confirmation',...(deletion?['mode']:[])]:[])])&&key(v.taskKey)&&revision(v.expectedRevision)&&requestKey(v.requestId)&&(!confirmed||digest(v.confirmation))&&(deletion?['one','following','all'].includes(v.scope)&&(!confirmed||!!recurringDeleteKindV1(v.scope,v.mode)):validTaskRecurrenceV1(v.repeat));
}
function rows(v,intent){
  return Array.isArray(v)&&v.length>=1&&v.length<=500&&Reflect.ownKeys(v).length===v.length+1&&Array.from({length:v.length},(_,i)=>Object.hasOwn(v,i)).every(Boolean)&&v.every(row=>exact(row,['id','title','revision'])&&key(row.id)&&title(row.title)&&revision(row.revision))&&new Set(v.map(row=>row.id)).size===v.length&&v.some(row=>row.id===intent.taskKey&&row.revision===intent.expectedRevision);
}
export function validRecurringScopeReviewV1(intent,v){
  if(!validRecurringScopeIntentV1(intent)||v?.status!=='ready'||!digest(v.confirmation))return false;
  if(intent.kind==='recurring-rule-update')return exact(v,['status','changeKind','affected','nextDate','confirmation'])&&['cadence','termination'].includes(v.changeKind)&&rows(v.affected,intent)&&v.affected.at(-1).id===intent.taskKey&&validTaskStartDateV1(v.nextDate)&&(v.changeKind!=='cadence'||v.affected.length===1&&!!v.nextDate);
  if(!exact(v,['status','scope','targets','mode','canApply','continuationMode','continuationDate','survivorCount','startCount','confirmation'])||v.canApply!==true||v.scope!==intent.scope||!recurringDeleteKindV1(v.scope,v.mode)||!rows(v.targets,intent)||!count(v.survivorCount)||!count(v.startCount)||v.startCount>v.targets.length||v.targets.length+v.survivorCount>500||!validTaskStartDateV1(v.continuationDate)||(v.continuationMode==='replace-tail')!==Boolean(v.continuationDate))return false;
  if(v.scope==='one'&&v.targets.length!==1||v.scope==='following'&&v.targets[0].id!==intent.taskKey)return false;
  if(v.mode==='whole')return v.survivorCount===0&&v.continuationMode===(v.scope==='one'?'exhausted':'stop');
  if(v.startCount!==0)return false;
  if(v.mode==='stop')return v.survivorCount>=1&&v.continuationMode==='stop';
  if(v.mode==='middle'||v.mode==='repeated-middle')return v.survivorCount>=2&&v.continuationMode==='keep-existing';
  if(v.mode==='tail')return v.survivorCount>=1&&['replace-tail','exhausted'].includes(v.continuationMode);
  return v.mode==='root'&&(v.continuationMode==='keep-existing'&&v.survivorCount>=1||v.continuationMode==='replace-tail'&&v.survivorCount===0);
}
// Project only explicitly reviewed shared effects; blocked plans carry neither
// a confirmation nor private dependency details. Repeated-middle review has
// no new start sidecar or generated replacement by its existing proof contract.
export function projectRecurringScopeReviewV1(intent,result){
  const blocked=()=>({status:'unreviewed'});
  try{
    if(!validRecurringScopeIntentV1(intent)||!record(result))return blocked();
    if(exact(result,['status'])&&['forbidden','conflict','unreviewed'].includes(result.status))return {status:result.status};
    if(result.status!=='ready')return blocked();
    let v;
    if(intent.kind==='recurring-rule-update'){
      const {status,changeKind,affected,nextDate,confirmation}=result;v={status,changeKind,affected,nextDate,confirmation};
    }else{
      const {status,scope,targets,mode,canApply,continuationMode,survivorCount,confirmation}=result;
      const repeated=mode==='repeated-middle';
      if(repeated?(result.scheduleCount!==undefined||result.otherReferenceCount!==undefined||result.startCount!==undefined||result.continuationDate!==undefined):(result.scheduleCount!==0||result.otherReferenceCount!==0))return blocked();
      v={status,scope,targets,mode,canApply,continuationMode,continuationDate:repeated?'':result.continuationDate,survivorCount,startCount:repeated?0:result.startCount,confirmation};
    }
    return validRecurringScopeReviewV1(intent,v)?v:blocked();
  }catch{return blocked();}
}
export function prepareRecurringScopeWriteV1(intent,review){
  if(!validRecurringScopeReviewV1(intent,review))return null;
  return {...JSON.parse(JSON.stringify(intent)),confirmation:review.confirmation,...(intent.kind==='recurring-delete'?{mode:review.mode}:{})};
}
