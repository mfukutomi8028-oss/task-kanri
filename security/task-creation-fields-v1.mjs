// Browser-safe ordinary task creation contract. Server authorization is separate.
export const taskCreationFieldsV1=Object.freeze(['title','description','assignee','category','status','priority','dueDate','dueTime','requester','tags','checklist','pinned','recurrence']);
const record=v=>v!==null&&typeof v==='object'&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
const exact=(v,keys)=>record(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const text=(v,max,required=false)=>typeof v==='string'&&v.length<=max&&(!required||Boolean(v.trim()));
const label=v=>text(v,64,true)&&v===v.trim()&&!/[\u0000-\u001f\u007f]/.test(v);
const safeKey=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(v)&&!['constructor','prototype','__proto__'].includes(v);
const dense=(v,max)=>Array.isArray(v)&&v.length<=max&&Reflect.ownKeys(v).length===v.length+1&&Array.from({length:v.length},(_,i)=>Object.hasOwn(v,i)).every(Boolean);
const date=v=>v===''||typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!v.startsWith('0000-')&&Number.isFinite(Date.parse(v+'T00:00:00.000Z'))&&new Date(v+'T00:00:00.000Z').toISOString().slice(0,10)===v;
const time=v=>v===''||typeof v==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v);
export function validTaskCreationValuesV1(v){
  return exact(v,taskCreationFieldsV1)&&text(v.title,120,true)&&text(v.description,2000)&&label(v.assignee)&&label(v.category)&&
    ['\u672a\u7740\u624b','\u5bfe\u5fdc\u4e2d','\u78ba\u8a8d\u5f85\u3061','\u4fdd\u7559'].includes(v.status)&&['\u7dca\u6025','\u9ad8','\u4e2d','\u4f4e'].includes(v.priority)&&date(v.dueDate)&&time(v.dueTime)&&(!v.dueTime||Boolean(v.dueDate))&&text(v.requester,120)&&
    dense(v.tags,20)&&v.tags.every(tag=>text(tag,64,true))&&dense(v.checklist,40)&&v.checklist.every(item=>exact(item,['text','done'])&&text(item.text,200,true)&&typeof item.done==='boolean')&&
    typeof v.pinned==='boolean'&&v.recurrence==='none';
}
// Reject control characters and unpaired surrogates before native input or
// the JSON/RTDB boundary can silently alter a newly created record.
const plainText=v=>!/[\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(v);
const bodyText=v=>!/[\u0000-\u0008\u000b-\u001f\u007f\uD800-\uDFFF]/u.test(v);
export function validDetailedTaskCreationV1(v){
  return exact(v,['kind','requestId','values'])&&v.kind==='create'&&safeKey(v.requestId)&&validTaskCreationValuesV1(v.values)&&
    [v.values.title,v.values.assignee,v.values.category,v.values.requester,...v.values.tags,...v.values.checklist.map(item=>item.text)].every(plainText)&&bodyText(v.values.description);
}
export function normalizedTaskCreationValuesV1(v){
  return {...v,title:v.title.trim(),description:v.description.trim(),requester:v.requester.trim(),tags:v.tags.map(tag=>tag.trim()),checklist:v.checklist.map(item=>({text:item.text.trim(),done:item.done}))};
}
const choices=(v,max)=>dense(v,max)&&v.length>0&&v.every(label)&&new Set(v).size===v.length;
export function prepareDetailedTaskCreationV1({scope,options,values,requestId}={}){
  if(scope?.status!=='bound'||scope.canWriteShared!==true||!['editor','admin'].includes(scope.role)||!safeKey(scope.uid)||!safeKey(scope.roomId))return {status:'forbidden'};
  const intent={kind:'create',requestId,values};
  if(!validDetailedTaskCreationV1(intent)||!exact(options,['assignees','categories'])||!choices(options.assignees,501)||!choices(options.categories,500)||!options.assignees.includes(values.assignee)||!options.categories.includes(values.category))return {status:'invalid-request'};
  const captured=Object.freeze({...Object.fromEntries(taskCreationFieldsV1.map(k=>[k,values[k]])),tags:Object.freeze([...values.tags]),checklist:Object.freeze(values.checklist.map(({text,done})=>Object.freeze({text,done})))});
  return {status:'ready',intent:Object.freeze({...intent,values:captured})};
}

// The promotion command uses the same full task form, but the source is an
// owned private ToDo. Neither the client nor a receipt may choose its UID.
const todoPromotionKey=v=>typeof v==='string'&&v.length>0&&new TextEncoder().encode(v).length<=768&&!/[.#$\/\[\]\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(v)&&!['constructor','prototype','__proto__'].includes(v);
const todoPromotionRevision=v=>Number.isSafeInteger(v)&&v>=0&&v<Number.MAX_SAFE_INTEGER-1;
export function validTodoPromotionIntentV1(v){
  return exact(v,['kind','requestId','todoId','expectedTodoRevision','values'])&&v.kind==='create-from-todo'&&todoPromotionKey(v.todoId)&&todoPromotionRevision(v.expectedTodoRevision)&&validDetailedTaskCreationV1({kind:'create',requestId:v.requestId,values:v.values});
}
export function validTodoPromotionSourceV1(v){
  return record(v)&&todoPromotionKey(v.id)&&todoPromotionRevision(v.revision)&&v.completed===false&&text(v.text,100,true)&&v.text===v.text.trim()&&bodyText(v.text)&&(v.memo===undefined||text(v.memo,1000)&&v.memo===v.memo.trim()&&bodyText(v.memo));
}
export function todoPromotionAckV1(intent,result,expectedTaskId){
  return validTodoPromotionIntentV1(intent)&&typeof expectedTaskId==='string'&&/^formalTask_[0-9a-f]{64}$/.test(expectedTaskId)&&exact(result,['status','taskKey','revision','todoId','todoRevision'])&&['applied','already-applied'].includes(result.status)&&result.taskKey===expectedTaskId&&result.revision===1&&result.todoId===intent.todoId&&result.todoRevision===intent.expectedTodoRevision+1?{status:result.status,taskKey:expectedTaskId,revision:1,todoId:intent.todoId,todoRevision:result.todoRevision}:null;
}
