// Shared, bounded projection for the authenticated board. The room writer
// remains authoritative for the exact edge pair, revision and cycle check.
import {projectTaskLinksV1,readTaskLinkGraphV1} from './task-link-wire-v1.mjs';
const own=(v,k)=>Object.hasOwn(v,k);
const record=v=>v!==null&&typeof v==='object'&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
const exact=(v,keys)=>record(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>own(v,k));
const map=(v,k)=>record(v)?own(v,k)?record(v[k])?v[k]:null:{}:null;
const key=v=>typeof v==='string'&&v.length>0&&new TextEncoder().encode(v).length<=768&&!/[.#$/\[\]\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(v)&&!['constructor','prototype','__proto__'].includes(v);
const revision=v=>Number.isSafeInteger(v)&&v>=0&&v<Number.MAX_SAFE_INTEGER;
const dense=(v,max)=>Array.isArray(v)&&v.length<=max&&Reflect.ownKeys(v).length===v.length+1&&Array.from({length:v.length},(_,i)=>own(v,i)).every(Boolean);
const complete='\u5b8c\u4e86';
const edge=(rows,a,b)=>own(rows,a)&&own(rows[a],b);
export function projectTaskLinkBoardV1(room){
  const rows=projectTaskLinksV1(room),graph=readTaskLinkGraphV1(room),workflow=map(room?.internal,'workflowV152Rest'),duplicates=workflow&&map(workflow,'duplicates');
  if(!rows||!graph||!duplicates)return null;
  const tasks=room.shared?.tasks??{};
  const result=rows.map(row=>{
    const id=row.taskKey,task=tasks[id],completed=task.status===complete;
    return {taskKey:id,completed,canBePrerequisite:typeof task.status==='string'&&!!task.status.trim()&&!completed,canBeRelated:!own(duplicates,id),
      prerequisites:row.prerequisites.map(peer=>({taskKey:peer,reverse:edge(graph.dependencies,peer,id)})),related:row.related};
  });
  return taskLinkBoardIndexV1({tasks:Object.entries(tasks).map(([id,row])=>({id,revision:row.revision})),taskLinks:result})?result:null;
}
export function taskLinkBoardIndexV1(board){
  if(!record(board)||!dense(board.tasks,500)||!dense(board.taskLinks,500)||board.taskLinks.length!==board.tasks.length)return null;
  const tasks=new Map(),rows=new Map(),prerequisites=new Map(),related=new Map(),incoming=new Map();
  for(const task of board.tasks){if(!record(task)||!key(task.id)||!revision(task.revision)||tasks.has(task.id))return null;tasks.set(task.id,task);}
  let total=0;
  for(const row of board.taskLinks){
    if(!exact(row,['taskKey','completed','canBePrerequisite','canBeRelated','prerequisites','related'])||!tasks.has(row.taskKey)||rows.has(row.taskKey)||['completed','canBePrerequisite','canBeRelated'].some(k=>typeof row[k]!=='boolean')||row.completed&&row.canBePrerequisite||!dense(row.prerequisites,1000)||!dense(row.related,2000)||(total+=row.prerequisites.length+row.related.length)>60000)return null;
    const id=row.taskKey,p=new Map(),r=new Map();
    for(const peer of row.prerequisites){
      if(!exact(peer,['taskKey','reverse'])||!key(peer.taskKey)||typeof peer.reverse!=='boolean'||peer.taskKey===id&&!peer.reverse||p.has(peer.taskKey))return null;
      p.set(peer.taskKey,peer);if(!incoming.has(peer.taskKey))incoming.set(peer.taskKey,new Set());incoming.get(peer.taskKey).add(id);
    }
    for(const peer of row.related){
      if(!exact(peer,['taskKey','forward','reverse'])||!key(peer.taskKey)||typeof peer.forward!=='boolean'||typeof peer.reverse!=='boolean'||!peer.forward&&!peer.reverse||peer.taskKey===id&&peer.forward!==peer.reverse||r.has(peer.taskKey))return null;
      r.set(peer.taskKey,peer);
    }
    rows.set(id,row);prerequisites.set(id,p);related.set(id,r);
  }
  for(const [id,peers] of prerequisites)for(const [peer,item] of peers)if(tasks.has(peer)&&item.reverse!==prerequisites.get(peer).has(id))return null;
  for(const [id,peers] of related)for(const [peer,item] of peers)if(tasks.has(peer)){
    const other=related.get(peer).get(id);if(!other||item.forward!==other.reverse||item.reverse!==other.forward)return null;
  }
  return {tasks,rows,prerequisites,related,incoming};
}
export function validTaskLinkBoardV1(board){
  return record(board)&&(!own(board,'taskLinks')||board.taskLinks===null||taskLinkBoardIndexV1(board)!==null);
}
export function taskLinkCompletionV1(index,id){
  if(!index?.rows.has(id))return null;
  const peers=[...index.prerequisites.get(id).keys()];
  return {blockers:peers.filter(peer=>index.rows.has(peer)&&!index.rows.get(peer).completed),missing:peers.filter(peer=>!index.rows.has(peer))};
}
export function taskLinkCandidatesV1(index,id,kind){
  if(!index?.rows.has(id)||!['prerequisite','related'].includes(kind))return [];
  const forbidden=new Set([id]);
  if(kind==='prerequisite'){
    // Known reverse reachability filters obvious cycles. The trusted writer
    // also checks edges through historical nodes not present in this view.
    const pending=[id];while(pending.length){for(const parent of index.incoming.get(pending.pop())??[])if(!forbidden.has(parent)){forbidden.add(parent);pending.push(parent);}}
  }
  return [...index.rows.keys()].filter(peer=>{
    if(forbidden.has(peer))return false;
    const row=index.rows.get(peer);
    if(kind==='prerequisite')return row.canBePrerequisite&&!index.prerequisites.get(id).has(peer);
    const pair=index.related.get(id).get(peer);return row.canBeRelated&&!(pair?.forward&&pair?.reverse);
  }).sort();
}
export function taskLinkTargetV1(index,id,peer,kind,linked){
  if(!index?.rows.has(id)||!key(peer)||!['prerequisite','related'].includes(kind)||typeof linked!=='boolean')return null;
  if(linked&&!taskLinkCandidatesV1(index,id,kind).includes(peer))return null;
  let expected;
  if(kind==='prerequisite'){
    const current=index.prerequisites.get(id).get(peer);
    if(!linked&&!current)return null;
    expected={forward:Boolean(current),reverse:current?current.reverse:Boolean(index.prerequisites.get(peer)?.has(id))};
  }else{
    const current=index.related.get(id).get(peer);
    if(!linked&&!current)return null;
    expected={forward:current?.forward??false,reverse:current?.reverse??false};
  }
  return {expectedRevision:index.tasks.get(id).revision,expected};
}
