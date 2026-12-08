// The legacy workflow sidecar remains the only archive metadata owner.
// This module is browser-safe; permissions are checked by the server.
const record=v=>v!==null&&typeof v==='object'&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
const own=(v,k)=>Object.hasOwn(v,k);
const exact=(v,keys)=>record(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>own(v,k));
const reserved=v=>['constructor','prototype','__proto__'].includes(v);
const key=v=>typeof v==='string'&&v.length>0&&new TextEncoder().encode(v).length<=768&&!/[.#$/\[\]\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(v)&&!reserved(v);
const requestKey=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(v)&&!reserved(v);
const revision=v=>Number.isSafeInteger(v)&&v>=0&&v<Number.MAX_SAFE_INTEGER;
const timestamp=v=>Number.isSafeInteger(v)&&v>=0&&v<=8640000000000000;
const label=v=>typeof v==='string'&&v.length<=64&&!/[\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(v);
export const validTaskArchiveMarkerV1=v=>exact(v,['archivedAt','archivedBy','reason'])&&timestamp(v.archivedAt)&&label(v.archivedBy)&&['manual','auto','duplicate'].includes(v.reason);
const validDuplicate=v=>exact(v,['targetId','mergedAt','mergedBy'])&&key(v.targetId)&&timestamp(v.mergedAt)&&label(v.mergedBy);
export function validTaskArchiveIntentV1(v){
  return exact(v,['kind','requestId','taskKey','expectedRevision','expectedArchive'])&&key(v.taskKey)&&requestKey(v.requestId)&&revision(v.expectedRevision)&&(v.kind==='task-archive'?v.expectedArchive===null:v.kind==='task-restore'&&validTaskArchiveMarkerV1(v.expectedArchive)&&v.expectedArchive.reason!=='duplicate');
}
const map=(v,k)=>!own(v,k)?{}:record(v[k])?v[k]:null;
export function readTaskArchiveStateV1(workflow={}){
  if(!record(workflow))return null;
  const archives=map(workflow,'archives'),duplicates=map(workflow,'duplicates');
  if(!archives||!duplicates||Object.keys(archives).length>500||Object.keys(duplicates).length>500)return null;
  if(!Object.entries(archives).every(([id,v])=>key(id)&&validTaskArchiveMarkerV1(v))||!Object.entries(duplicates).every(([id,v])=>key(id)&&validDuplicate(v)&&v.targetId!==id))return null;
  return {archives,duplicates};
}
export function projectTaskArchivesV1(tasks,workflow){
  const state=readTaskArchiveStateV1(workflow);
  if(!state||!record(tasks)||Object.keys(tasks).length>500)return null;
  const {archives,duplicates}=state;
  return Object.keys(tasks).filter(id=>own(archives,id)||own(duplicates,id)).map(id=>({id,archive:own(archives,id)?{...archives[id]}:null,duplicateTargetId:own(duplicates,id)?duplicates[id].targetId:''}));
}
export function validTaskArchiveBoardV1(board){
  if(!record(board)||!Array.isArray(board.tasks))return false;
  if(!own(board,'taskArchives'))return true;
  const rows=board.taskArchives,ids=new Set(board.tasks.map(r=>r?.id));
  return Array.isArray(rows)&&rows.length<=500&&Reflect.ownKeys(rows).length===rows.length+1&&Array.from({length:rows.length},(_,i)=>own(rows,i)).every(Boolean)&&new Set(rows.map(r=>r?.id)).size===rows.length&&rows.every(r=>exact(r,['id','archive','duplicateTargetId'])&&key(r.id)&&ids.has(r.id)&&(r.archive===null||validTaskArchiveMarkerV1(r.archive))&&(r.duplicateTargetId===''||key(r.duplicateTargetId)&&r.duplicateTargetId!==r.id)&&(r.archive!==null||r.duplicateTargetId!==''));
}
export function taskArchiveAckV1(intent,result){
  return validTaskArchiveIntentV1(intent)&&exact(result,['status','taskKey','revision','archived'])&&['applied','already-applied'].includes(result.status)&&result.taskKey===intent.taskKey&&result.revision===intent.expectedRevision&&result.archived===(intent.kind==='task-archive')?{...result}:null;
}
