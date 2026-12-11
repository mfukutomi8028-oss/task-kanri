// Browser-safe command, exact legacy baseline and historical ACK. The server
// supplies verified UID, room and time; no client-selected owner is accepted.
const record=v=>v!==null&&typeof v==='object'&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
const own=(v,k)=>Object.hasOwn(v,k);
const exact=(v,keys)=>record(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>own(v,k));
const reserved=v=>['constructor','prototype','__proto__'].includes(v);
const scopeKey=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(v)&&!reserved(v);
const taskKey=v=>typeof v==='string'&&v.length>0&&new TextEncoder().encode(v).length<=768&&!/[.#$/\[\]\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(v)&&!reserved(v);
const stamp=v=>Number.isSafeInteger(v)&&v>=0&&v<=8640000000000000;
const note=(v,max)=>typeof v==='string'&&v.length<=max&&!/[\uD800-\uDFFF]/u.test(v);
const baseline=v=>exact(v,['at','note','updatedAt'])&&stamp(v.at)&&v.at>0&&note(v.note,240)&&(v.updatedAt===null||stamp(v.updatedAt));
const revision=v=>Number.isSafeInteger(v)&&v>=0&&v<Number.MAX_SAFE_INTEGER;
export function validPersonalReminderIntentV1(v){
  if(!record(v)||!scopeKey(v.requestId)||!taskKey(v.taskKey))return false;
  if(v.kind==='reminder-set')return exact(v,['kind','requestId','taskKey','expected','at','note'])&&(v.expected===null||baseline(v.expected))&&stamp(v.at)&&v.at>0&&note(v.note,120);
  if(v.kind==='reminder-completed-clear')return exact(v,['kind','requestId','taskKey','expected','expectedTaskRevision'])&&baseline(v.expected)&&revision(v.expectedTaskRevision);
  return v.kind==='reminder-clear'&&exact(v,['kind','requestId','taskKey','expected'])&&baseline(v.expected);
}
// Unknown stored metadata is read-only, not normalized or discarded. Missing
// legacy timestamps are distinct from an explicitly persisted zero.
export function projectPersonalReminderBaselineV1(item,id,scope){
  if(!record(item)||!taskKey(id)||!scopeKey(scope?.uid)||!scopeKey(scope?.roomId)||!Reflect.ownKeys(item).every(k=>['id','ownerUid','roomId','at','note','updatedAt'].includes(k))||(own(item,'id')&&item.id!==id)||(own(item,'ownerUid')&&item.ownerUid!==scope.uid)||(own(item,'roomId')&&item.roomId!==scope.roomId)||(own(item,'updatedAt')&&!stamp(item.updatedAt)))return null;
  const result={at:item.at,note:item.note,updatedAt:own(item,'updatedAt')?item.updatedAt:null};
  return baseline(result)?result:null;
}
export function personalReminderAckV1(intent,result){
  return validPersonalReminderIntentV1(intent)&&exact(result,['status','taskKey','requestId','cleared'])&&['applied','already-applied'].includes(result.status)&&result.taskKey===intent.taskKey&&result.requestId===intent.requestId&&result.cleared===(intent.kind!=='reminder-set')?{...result}:null;
}

// The same task predicate is used for the optional read capability and the
// authoritative write planner. It is not an authorization decision.
export function canSetPersonalReminderForTaskV1(item,id){
  return taskKey(id)&&record(item)&&(!own(item,'id')||item.id===id)&&typeof item.status==='string'&&!!item.status.trim()&&item.status.normalize('NFKC').replace(/\s+/g,'')!=='\u5b8c\u4e86';
}
// Automatic deletion requires a known, exact completion state and revision.
export function isCompletedPersonalReminderTaskV1(item,id){
  return taskKey(id)&&record(item)&&(!own(item,'id')||item.id===id)&&item.status==='\u5b8c\u4e86'&&revision(item.revision);
}
export function projectPersonalReminderRowV1(item,id,scope,editable=false){
  if(!record(item)||!taskKey(id)||!scopeKey(scope?.uid)||!scopeKey(scope?.roomId)||(own(item,'id')&&item.id!==id)||(own(item,'ownerUid')&&item.ownerUid!==scope.uid)||(own(item,'roomId')&&item.roomId!==scope.roomId)||!stamp(item.at)||item.at===0||typeof item.note!=='string'||item.note.length>240)return null;
  const row={id,at:item.at,note:item.note};
  const expected=editable===true?projectPersonalReminderBaselineV1(item,id,scope):null;
  return expected?{...row,updatedAt:expected.updatedAt}:row;
}
const dense=v=>Array.isArray(v)&&v.length<=500&&Reflect.ownKeys(v).length===v.length+1&&Array.from({length:v.length},(_,i)=>own(v,i)).every(Boolean);
const rowBaseline=row=>own(row,'updatedAt')?{at:row.at,note:row.note,updatedAt:row.updatedAt}:null;
const validRow=(row,enabled)=>record(row)&&taskKey(row.id)&&stamp(row.at)&&row.at>0&&typeof row.note==='string'&&row.note.length<=240&&(exact(row,['id','at','note'])||enabled&&exact(row,['id','at','note','updatedAt'])&&baseline(rowBaseline(row)));
export function validPersonalReminderBoardV1(board){
  if(!record(board)||!dense(board.tasks)||!dense(board.reminders))return false;
  const enabled=own(board,'personalReminderTaskIds');
  if(!board.reminders.every(row=>validRow(row,enabled))||new Set(board.reminders.map(row=>row.id)).size!==board.reminders.length)return false;
  const completed=own(board,'personalReminderCompletedTaskIds');
  if(!enabled)return !completed;
  const ids=board.personalReminderTaskIds,tasks=new Map(board.tasks.map(row=>[row?.id,row]));
  if(!dense(ids)||new Set(ids).size!==ids.length||!ids.every(id=>taskKey(id)&&tasks.has(id)))return false;
  if(!completed)return true;
  const done=board.personalReminderCompletedTaskIds,active=new Set(ids);
  return dense(done)&&new Set(done).size===done.length&&done.every(id=>taskKey(id)&&!active.has(id)&&tasks.has(id)&&revision(tasks.get(id).revision));
}
// null means unavailable, not an empty baseline. An editable existing reminder
// can be acknowledged even if the related task no longer exists.
export function personalReminderTargetV1(board,id,clear){
  if(!validPersonalReminderBoardV1(board)||!own(board,'personalReminderTaskIds')||!taskKey(id)||typeof clear!=='boolean')return null;
  const row=board.reminders.find(item=>item.id===id),expected=row?rowBaseline(row):null;
  if(row&&!expected||clear&&!row||!clear&&!board.personalReminderTaskIds.includes(id))return null;
  return {expected};
}
