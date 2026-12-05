// Browser-safe wire shapes; trusted transaction planners retain write authority.
const exact=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const requestId=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(v)&&!['constructor','prototype','__proto__'].includes(v);
const taskId=v=>typeof v==='string'&&/^formalTask_[0-9a-f]{64}$/.test(v);
const knowledgeId=v=>typeof v==='string'&&/^formalKnowledge_[0-9a-f]{64}$/.test(v);
const revision=v=>Number.isSafeInteger(v)&&v>0&&v<Number.MAX_SAFE_INTEGER;
const text=(v,max)=>typeof v==='string'&&v.length<=max&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\uD800-\uDFFF]/u.test(v);
const title=(v,max)=>text(v,max)&&v.length>0&&v.trim()===v&&!/[\t\r\n\u2028\u2029]/u.test(v);
const dense=(v,max)=>Array.isArray(v)&&v.length<=max&&Reflect.ownKeys(v).length===v.length+1&&Array.from({length:v.length},(_,i)=>Object.hasOwn(v,i)).every(Boolean);
const fields=['title','summary','symptom','action','checkpoint'];
const values=v=>exact(v,fields)&&title(v.title,120)&&text(v.summary,2000)&&text(v.symptom,2000)&&text(v.action,2000)&&text(v.checkpoint,8192);
export function validKnowledgeQuery(v){return exact(v,['taskKey','expectedTaskRevision'])&&taskId(v.taskKey)&&revision(v.expectedTaskRevision);}
export function validKnowledgeCommand(v){
  if(!['create','edit','unlink'].includes(v?.kind))return false;
  const creating=v.kind==='create',unlinking=v.kind==='unlink';
  return exact(v,['kind','requestId','taskKey','expectedTaskRevision',...(creating?[]:['knowledgeId','expectedKnowledgeRevision']),...(unlinking?[]:['values'])])&&requestId(v.requestId)&&taskId(v.taskKey)&&revision(v.expectedTaskRevision)&&
    (creating||knowledgeId(v.knowledgeId)&&revision(v.expectedKnowledgeRevision))&&(unlinking||values(v.values));
}
export function validMixedReviewCommand(v){return exact(v,['kind','requestId','taskKey','expectedRevision'])&&v.kind==='delete'&&requestId(v.requestId)&&taskId(v.taskKey)&&revision(v.expectedRevision);}
export function validKnowledgeDetail(v,intent){
  if(!validKnowledgeQuery(intent)||!exact(v,['taskKey','taskRevision','knowledge','actions'])||v.taskKey!==intent.taskKey||v.taskRevision!==intent.expectedTaskRevision||!dense(v.actions,2))return false;
  const k=v.knowledge;
  if(k===null)return v.actions.length===0||v.actions.length===1&&v.actions[0]==='create';
  if(!exact(k,['id','revision','values'])||!knowledgeId(k.id)||!revision(k.revision)||k.revision>500||!values(k.values))return false;
  const allowed=k.revision===500?['unlink']:['edit','unlink'];
  return v.actions.length===allowed.length&&allowed.every((action,i)=>v.actions[i]===action);
}
export function validMixedKnowledgeEffects(v,intent){return validMixedReviewCommand(intent)&&dense(v,1)&&v.every(row=>exact(row,['id','title','revision'])&&knowledgeId(row.id)&&title(row.title,120)&&revision(row.revision))&&Number.isSafeInteger(intent.expectedRevision+1+v.length);}
export function knowledgeAck(intent,result,expectedId){
  return validKnowledgeCommand(intent)&&exact(result,['status','taskKey','taskRevision','knowledgeId','knowledgeRevision'])&&['applied','already-applied'].includes(result.status)&&knowledgeId(expectedId)&&result.knowledgeId===expectedId&&result.taskKey===intent.taskKey&&result.taskRevision===intent.expectedTaskRevision+1&&revision(result.taskRevision)&&result.knowledgeRevision===(intent.kind==='create'?1:intent.expectedKnowledgeRevision+1)&&revision(result.knowledgeRevision)?result:null;
}
export function mixedDeleteAck(intent,result,expectedRevision){
  if(!exact(result,['status','taskKey','revision'])||!['applied','already-applied'].includes(result.status)||result.taskKey!==intent.taskKey||!revision(result.revision)||![intent.expectedRevision+1,intent.expectedRevision+2].includes(result.revision))return null;
  return expectedRevision===undefined||result.revision===expectedRevision?result:null;
}
