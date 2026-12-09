// Migrated workflowV148 semantics. Never normalize away existing edges or
// private/unknown workflow metadata during a shared task link operation.
const record=v=>v!==null&&typeof v==='object'&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
const own=(v,k)=>Object.hasOwn(v,k);
const exact=(v,keys)=>record(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>own(v,k));
const reserved=v=>['constructor','prototype','__proto__'].includes(v);
const taskKey=v=>typeof v==='string'&&v.length>0&&new TextEncoder().encode(v).length<=768&&!/[.#$/\[\]\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(v)&&!reserved(v);
const requestKey=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(v)&&!reserved(v);
const revision=v=>Number.isSafeInteger(v)&&v>=0&&v<Number.MAX_SAFE_INTEGER;
const map=(parent,key)=>record(parent)?own(parent,key)?record(parent[key])?parent[key]:null:{}:null;
const rowKeys=v=>Reflect.ownKeys(v).length===Object.keys(v).length;
const completed='\u5b8c\u4e86';
export function validTaskLinkIntentV1(v){
  return exact(v,['kind','requestId','taskKey','peerKey','expectedRevision','expected','linked'])&&['prerequisite','related'].includes(v.kind)&&requestKey(v.requestId)&&taskKey(v.taskKey)&&taskKey(v.peerKey)&&revision(v.expectedRevision)&&typeof v.linked==='boolean'&&(!v.linked||v.taskKey!==v.peerKey)&&exact(v.expected,['forward','reverse'])&&typeof v.expected.forward==='boolean'&&typeof v.expected.reverse==='boolean'&&(v.taskKey!==v.peerKey||v.expected.forward===v.expected.reverse);
}
function readLinkMap(workflow,key){
  const rows=map(workflow,key);if(!rows||!rowKeys(rows)||Object.keys(rows).length>1000)return null;
  let edges=0;
  for(const [id,links] of Object.entries(rows)){
    if(!taskKey(id)||!record(links)||!rowKeys(links)||Object.keys(links).length>1000)return null;
    for(const [peer,flag] of Object.entries(links))if(!taskKey(peer)||flag!==true||++edges>20000)return null;
  }
  return rows;
}
function readWorkflow(room){return map(room?.internal,'workflowV148Rest');}
function readTasks(room){const shared=map(room,'shared'),tasks=shared&&map(shared,'tasks');return tasks&&rowKeys(tasks)&&Object.keys(tasks).length<=500&&Object.entries(tasks).every(([id,row])=>taskKey(id)&&record(row)&&(!own(row,'id')||row.id===id))?tasks:null;}
export function readTaskLinkGraphV1(room){
  const workflow=readWorkflow(room);if(!workflow)return null;
  const dependencies=readLinkMap(workflow,'dependencies'),relations=readLinkMap(workflow,'relations');
  return dependencies&&relations?{dependencies,relations}:null;
}
const outgoing=(rows,id)=>own(rows,id)?Object.keys(rows[id]).sort():[];
const edge=(rows,a,b)=>own(rows,a)&&own(rows[a],b);
const pair=(rows,a,b)=>({forward:edge(rows,a,b),reverse:edge(rows,b,a)});
// Incoming-only historical related edges are visible, not silently repaired.
export function projectTaskLinksV1(room){
  const tasks=readTasks(room),graph=readTaskLinkGraphV1(room);if(!tasks||!graph)return null;
  const incoming=new Map();for(const [from,links] of Object.entries(graph.relations))for(const to of Object.keys(links)){if(!incoming.has(to))incoming.set(to,[]);incoming.get(to).push(from);}
  return Object.keys(tasks).sort().map(id=>({taskKey:id,prerequisites:outgoing(graph.dependencies,id),related:[...new Set([...outgoing(graph.relations,id),...(incoming.get(id)??[])])].sort().map(peer=>({taskKey:peer,...pair(graph.relations,id,peer)}))}));
}
// Match the existing completion guard: missing/deleted prerequisites do not
// block; existing tasks with any state other than exact completion do block.
export function reviewTaskCompletionLinksV1(room,id){
  const tasks=readTasks(room),workflow=readWorkflow(room),dependencies=workflow&&readLinkMap(workflow,'dependencies');
  if(!taskKey(id)||!tasks||!own(tasks,id)||!dependencies)return null;
  const ids=outgoing(dependencies,id);
  return {blockers:ids.filter(peer=>own(tasks,peer)&&tasks[peer].status!==completed),missing:ids.filter(peer=>!own(tasks,peer))};
}
function reaches(rows,start,target){
  const pending=[start],seen=new Set();while(pending.length){const id=pending.pop();if(id===target)return true;if(seen.has(id))continue;seen.add(id);for(const next of outgoing(rows,id))if(!seen.has(next))pending.push(next);}return false;
}
function setEdge(rows,from,to,linked){
  const next=own(rows,from)?{...rows[from]}:{};if(linked)next[to]=true;else delete next[to];
  if(Object.keys(next).length)rows[from]=next;else delete rows[from];
}
// Only produce a replacement for the migrated sidecar. The trusted caller
// performs authorization, room-capacity, historical receipt and transaction checks.
export function planTaskLinkGraphV1(room,intent){
  if(!validTaskLinkIntentV1(intent))return null;
  const tasks=readTasks(room),workflow=readWorkflow(room),graph=readTaskLinkGraphV1(room);
  if(!tasks||!workflow||!graph)return null;
  const {kind,taskKey:id,peerKey:peer,expectedRevision,expected,linked}=intent;
  if(!own(tasks,id)||tasks[id].revision!==expectedRevision)return null;
  const key=kind==='prerequisite'?'dependencies':'relations',rows=graph[key],current=pair(rows,id,peer);
  if(current.forward!==expected.forward||current.reverse!==expected.reverse)return null;
  if(kind==='prerequisite'?current.forward===linked:current.forward===linked&&current.reverse===linked)return null;
  if(linked){
    if(!own(tasks,peer))return null;
    if(kind==='prerequisite'){
      if(typeof tasks[peer].status!=='string'||!tasks[peer].status.trim()||tasks[peer].status===completed||reaches(rows,peer,id))return null;
    }else{
      const workflow152=map(room.internal,'workflowV152Rest'),duplicates=workflow152&&map(workflow152,'duplicates');
      if(!duplicates||own(duplicates,peer))return null;
    }
  }
  const next={...rows};setEdge(next,id,peer,linked);if(kind==='related'&&peer!==id)setEdge(next,peer,id,linked);
  const result={...workflow};if(Object.keys(next).length)result[key]=next;else delete result[key];
  return readLinkMap(result,key)?result:null;
}
export function taskLinkAckV1(intent,result){
  return validTaskLinkIntentV1(intent)&&exact(result,['status','taskKey','peerKey','requestId','kind','linked'])&&['applied','already-applied'].includes(result.status)&&['taskKey','peerKey','requestId','kind','linked'].every(key=>result[key]===intent[key])?{...result}:null;
}
