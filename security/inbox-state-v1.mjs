// Browser-safe inbox command and projection. UID/room are supplied by verified scope.
const record=v=>v!==null&&typeof v==='object'&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
const own=(v,k)=>Object.hasOwn(v,k);
const exact=(v,keys)=>record(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>own(v,k));
const safe=v=>!['constructor','prototype','__proto__'].includes(v);
const scopeKey=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(v)&&safe(v);
const key=v=>typeof v==='string'&&v.length>0&&new TextEncoder().encode(v).length<=768&&!/[.#$\/\[\]\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(v)&&safe(v);
const revision=v=>Number.isSafeInteger(v)&&v>=0&&v<Number.MAX_SAFE_INTEGER;
const stamp=v=>Number.isSafeInteger(v)&&v>=0&&v<=8640000000000000;
const title=v=>typeof v==='string'&&v.length<=120&&Boolean(v.trim());
export function validInboxStateIntentV1(v){
  return exact(v,['kind','requestId','inboxId','expectedRevision','read','archived'])&&v.kind==='set-state'&&scopeKey(v.requestId)&&key(v.inboxId)&&revision(v.expectedRevision)&&v.expectedRevision<Number.MAX_SAFE_INTEGER-1&&typeof v.read==='boolean'&&typeof v.archived==='boolean';
}
export function validInboxStateRowV1(v){
  return exact(v,['id','taskId','title','read','revision'])&&key(v.id)&&key(v.taskId)&&title(v.title)&&typeof v.read==='boolean'&&revision(v.revision);
}
export function projectInboxStateV1(id,item,scope,archived){
  if(!record(item)||!key(id)||!scopeKey(scope?.uid)||!scopeKey(scope?.roomId)||typeof archived!=='boolean'||(own(item,'id')&&item.id!==id)||(own(item,'ownerUid')&&item.ownerUid!==scope.uid)||(own(item,'roomId')&&item.roomId!==scope.roomId)||!stamp(item.readAt))return null;
  const archivedAt=own(item,'inboxArchivedAt')?item.inboxArchivedAt:0;
  if(!stamp(archivedAt)||(archivedAt>0)!==archived)return null;
  const result={id,taskId:item.taskId,title:item.title,read:item.readAt>0,revision:own(item,'inboxStateRevision')?item.inboxStateRevision:0};
  return validInboxStateRowV1(result)?result:null;
}

// Project only notification data from one atomic, trusted own-person snapshot.
// Neither the parent path nor any other private fields are exposed to clients.
const feedKeys=['inbox','inboxArchive'];
const denseRows=rows=>Array.isArray(rows)&&rows.length<=500&&Reflect.ownKeys(rows).length===rows.length+1&&Array.from({length:rows.length},(_,i)=>own(rows,i)&&validInboxStateRowV1(rows[i])).every(Boolean);
export function validInboxFeedV1(value){
  if(!exact(value,feedKeys)||!feedKeys.every(k=>denseRows(value[k])))return false;
  const rows=[...value.inbox,...value.inboxArchive];
  return new Set(rows.map(row=>row.id)).size===rows.length;
}
export function projectInboxFeedV1(person,scope){
  if(!scopeKey(scope?.uid)||!scopeKey(scope?.roomId)||person!==null&&!record(person))return null;
  const result={inbox:[],inboxArchive:[]};
  for(const field of feedKeys){
    const source=person===null||!own(person,field)?{}:person[field];
    if(!record(source)||Reflect.ownKeys(source).length>500)return null;
    for(const id of Reflect.ownKeys(source)){
      const row=projectInboxStateV1(id,source[id],scope,field==='inboxArchive');
      if(!row)return null;
      result[field].push(row);
    }
  }
  return validInboxFeedV1(result)?result:null;
}
// Use a fresh, complete feed (including legitimate additions/removals), but
// never accept an overlapping record whose state revision has gone backwards.
export function reconcileInboxFeedV1(current,next){
  if(!validInboxFeedV1(current)||!validInboxFeedV1(next))return null;
  const prior=new Map(feedKeys.flatMap(field=>current[field].map(row=>[row.id,{row,field}])));
  for(const field of feedKeys)for(const row of next[field]){
    const old=prior.get(row.id);
    if(old&&(row.revision<old.row.revision||row.revision===old.row.revision&&(row.read!==old.row.read||field!==old.field)))return null;
  }
  const changed=feedKeys.some(field=>current[field].length!==next[field].length||current[field].some((row,index)=>Object.keys(row).some(key=>row[key]!==next[field][index][key])));
  return {changed,feed:next};
}
