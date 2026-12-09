// Browser-safe review/commit contract; the trusted room owns all effects.
const record=v=>v!==null&&typeof v==='object'&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
const exact=(v,keys)=>record(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const reserved=v=>['constructor','prototype','__proto__'].includes(v);
const key=v=>typeof v==='string'&&v.length>0&&new TextEncoder().encode(v).length<=768&&!/[.#$/\[\]\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(v)&&!reserved(v);
const requestKey=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(v)&&!reserved(v);
const revision=v=>Number.isSafeInteger(v)&&v>=0&&v<Number.MAX_SAFE_INTEGER-1;
const digest=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
const fields=['taskKey','targetKey','expectedRevision','expectedTargetRevision'];
const same=(a,b)=>fields.every(k=>a[k]===b[k]);
export function validTaskMergeQueryV1(v){return exact(v,fields)&&key(v.taskKey)&&key(v.targetKey)&&v.taskKey!==v.targetKey&&revision(v.expectedRevision)&&revision(v.expectedTargetRevision);}
export function validTaskMergeIntentV1(v){return exact(v,[...fields,'kind','requestId','approval'])&&v.kind==='task-merge'&&requestKey(v.requestId)&&digest(v.approval)&&validTaskMergeQueryV1(Object.fromEntries(fields.map(k=>[k,v[k]])));}
const count=(v,max)=>Number.isSafeInteger(v)&&v>=0&&v<=max;
export function validTaskMergeReviewV1(query,result){return validTaskMergeQueryV1(query)&&exact(result,[...fields,'approval','addsDescription','addedTags','addedChecklist','addedComments','movedRelations'])&&same(query,result)&&digest(result.approval)&&typeof result.addsDescription==='boolean'&&count(result.addedTags,20)&&count(result.addedChecklist,40)&&count(result.addedComments,200)&&count(result.movedRelations,2000);}
export function taskMergeAckV1(intent,result){return validTaskMergeIntentV1(intent)&&exact(result,['status','taskKey','targetKey','revision','targetRevision','requestId'])&&['applied','already-applied'].includes(result.status)&&result.taskKey===intent.taskKey&&result.targetKey===intent.targetKey&&result.revision===intent.expectedRevision+1&&result.targetRevision===intent.expectedTargetRevision+1&&result.requestId===intent.requestId?{...result}:null;}
