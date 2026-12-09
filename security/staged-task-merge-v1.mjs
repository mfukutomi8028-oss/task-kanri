// One reviewed room transaction: retain the archived source, append reviewed
// content and move shared relations. Never copy private state or truncate data.
import {createHash} from 'node:crypto';
import {mergeTaskCommentThreadsV1} from './task-activity-v1.mjs';
import {record,own,safeKey,deny,isActiveApprovedIdentity} from './staged-personal-write-scope.mjs';
import {scanStagedRoom} from './staged-room-capacity.mjs';
import {readTaskArchiveStateV1} from './task-archive-wire-v1.mjs';
import {readTaskLinkGraphV1} from './task-link-wire-v1.mjs';
import {isExplicitNonrecurringTask} from './staged-recurrence-guard.mjs';
import {projectTaskCollectionsV1,validTaskCollectionsV1} from './task-collection-fields-v1.mjs';
import {validTaskMergeQueryV1,validTaskMergeReviewV1,validTaskMergeIntentV1} from './task-merge-wire-v1.mjs';
const map=(v,k)=>record(v)?own(v,k)?record(v[k])?v[k]:null:{}:null;
const exact=(v,keys)=>record(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>own(v,k));
const stamp=v=>Number.isSafeInteger(v)&&v>=0&&v<=8640000000000000;
const cleanText=(v,max)=>typeof v==='string'&&v.length<=max&&!/[\u0000-\u0008\u000b-\u001f\u007f\uD800-\uDFFF]/u.test(v);
const label=(v,max)=>cleanText(v,max)&&!!v.trim()&&v===v.trim()&&!/[\t\r\n\u2028\u2029]/u.test(v);
const dense=(v,max)=>Array.isArray(v)&&v.length<=max&&Reflect.ownKeys(v).length===v.length+1&&Array.from({length:v.length},(_,i)=>own(v,i)).every(Boolean);
const hash=v=>createHash('sha256').update(JSON.stringify(v,(_,value)=>record(value)?Object.fromEntries(Object.keys(value).sort().map(k=>[k,value[k]])):value)).digest('hex');
const complete='\u5b8c\u4e86';
function actorName(room,trusted){
  if(!record(trusted)||!safeKey(trusted.uid)||!safeKey(trusted.roomId)||!stamp(trusted.now)||trusted.now===0)return null;
  const members=room.access?.members,identities=room.internal?.identities,uid=trusted.uid;
  if(!record(members)||!own(members,uid)||!['editor','admin'].includes(members[uid])||!record(identities)||!own(identities,uid)||!isActiveApprovedIdentity(identities[uid]))return null;
  const name=identities[uid].displayName;return label(name,64)?name:null;
}
function taskReady(task,id,revision,tasks){
  return record(task)&&(!own(task,'id')||task.id===id)&&task.revision===revision&&label(task.title,120)&&label(task.status,20)&&cleanText(task.description??'',2000)&&(!own(task,'duplicateOf')||task.duplicateOf==='')&&isExplicitNonrecurringTask(task,id,tasks)&&['updatedAt','completedAt'].every(k=>!own(task,k)||stamp(task[k]))&&(!own(task,'completedMemo')||cleanText(task.completedMemo,2000))&&(!own(task,'history')||dense(task.history,100000)&&task.history.every(record));
}
function mergedContent(source,target,sourceKey,targetKey){
  const s=projectTaskCollectionsV1(source),t=projectTaskCollectionsV1(target),thread=mergeTaskCommentThreadsV1(source,target,sourceKey,targetKey);
  if(!s||!t||!thread)return null;
  const src=source.description??'',dst=target.description??'',addsDescription=!!src.trim()&&!dst.includes(src.trim());
  const description=addsDescription?dst+(dst?'\n\n':'')+'---\n\u3010\u91cd\u8907\u30bf\u30b9\u30af\u300c'+source.title+'\u300d\u304b\u3089\u7d71\u5408\u3011\n'+src:dst;
  const tags=[...t.tags],tagSet=new Set(tags);for(const tag of s.tags)if(!tagSet.has(tag)){tags.push(tag);tagSet.add(tag);}
  const checklist=[...t.checklist],byId=new Map(checklist.map(v=>[v.id,v])),byText=new Set(checklist.map(v=>v.text.normalize('NFKC').trim()));
  for(const item of s.checklist){const text=item.text.normalize('NFKC').trim(),previous=byId.get(item.id);if(previous&&previous.text.normalize('NFKC').trim()!==text)return null;if(!byText.has(text)){checklist.push(item);byId.set(item.id,item);byText.add(text);}}
  if(!cleanText(description,2000)||!validTaskCollectionsV1({tags,checklist}))return null;
  return {description,tags,checklist,...thread,addsDescription,addedTags:tags.length-t.tags.length,addedChecklist:checklist.length-t.checklist.length};
}
function prepare(room,query,trusted){
  if(!validTaskMergeQueryV1(query)||!actorName(room,trusted)||scanStagedRoom(room).status!=='ok')return null;
  const {taskKey:id,targetKey:target,expectedRevision,expectedTargetRevision}=query;
  const tasks=room.shared?.tasks,internal=room.internal,w148=map(internal,'workflowV148Rest'),w152=map(internal,'workflowV152Rest');
  const graph=readTaskLinkGraphV1(room),state=w152&&readTaskArchiveStateV1(w152);
  if(!record(tasks)||Object.keys(tasks).length>500||!w148||!graph||!state||!own(tasks,id)||!own(tasks,target))return null;
  const source=tasks[id],dest=tasks[target],{archives,duplicates}=state,{dependencies,relations}=graph;
  if(!taskReady(source,id,expectedRevision,tasks)||!taskReady(dest,target,expectedTargetRevision,tasks)||[id,target].some(k=>own(archives,k)||own(duplicates,k))||Object.values(duplicates).some(v=>v.targetId===id)||Object.keys(dependencies[id]??{}).length||Object.values(dependencies).some(row=>own(row,id)))return null;
  if(Object.keys(archives).length>=500||Object.keys(duplicates).length>=500)return null;
  const content=mergedContent(source,dest,id,target);if(!content)return null;
  const peers=new Set([...Object.keys(relations[id]??{}),...Object.keys(relations).filter(k=>own(relations[k],id))]);peers.delete(id);peers.delete(target);
  if(peers.size>2000||[...peers].some(k=>!own(tasks,k)||own(duplicates,k)))return null;
  const nextRelations={...relations};delete nextRelations[id];
  for(const [k,links] of Object.entries(relations)){if(k===id||!own(links,id))continue;const row={...links};delete row[id];if(Object.keys(row).length)nextRelations[k]=row;else delete nextRelations[k];}
  for(const peer of peers){nextRelations[target]={...nextRelations[target],[peer]:true};nextRelations[peer]={...nextRelations[peer],[target]:true};}
  const nextWorkflow={...w148};if(Object.keys(nextRelations).length)nextWorkflow.relations=nextRelations;else delete nextWorkflow.relations;
  if(!readTaskLinkGraphV1({...room,internal:{...internal,workflowV148Rest:nextWorkflow}}))return null;
  const {addsDescription,addedTags,addedChecklist,addedComments}=content;
  const approval=hash(['task-merge-review-v1',trusted.roomId,trusted.uid,query,source,dest,graph,archives,duplicates,[...peers].sort().map(peer=>[peer,tasks[peer]])]);
  const review={...query,approval,addsDescription,addedTags,addedChecklist,addedComments,movedRelations:peers.size};
  return validTaskMergeReviewV1(query,review)?{review,source,dest,content,nextWorkflow,w152,archives,duplicates}:null;
}
export function reviewTaskMergeV1(room,query,trusted){try{return prepare(room,query,trusted)?.review??null;}catch{return null;}}
export function planRoomTaskMergeV1(room,intent,trusted){
  try{
    if(!record(room))return deny('room-unavailable');
    if(!validTaskMergeIntentV1(intent))return deny('invalid-intent');
    const name=actorName(room,trusted);if(!name)return deny('not-authorized');
    if(scanStagedRoom(room).status!=='ok')return deny('unreviewed-room');
    const {uid,roomId,now}=trusted,{kind,requestId,approval,...query}=intent,{taskKey:id,targetKey:target,expectedRevision,expectedTargetRevision}=query;
    const operations=map(room,'operations'),allWrites=operations&&map(operations,'taskMergeWrites'),writes=allWrites&&map(allWrites,uid);
    if(!writes)return deny('unreviewed-room');
    const digest=hash(['task-merge-write-v1',roomId,uid,requestId,query,approval]),ack={taskKey:id,targetKey:target,revision:expectedRevision+1,targetRevision:expectedTargetRevision+1,requestId};
    if(own(writes,requestId)){const prior=writes[requestId];return exact(prior,['digest','committedAt'])&&prior.digest===digest&&stamp(prior.committedAt)&&prior.committedAt>0?{action:'replayed',...ack}:deny('request-id-reused');}
    const prepared=prepare(room,query,trusted);if(!prepared||prepared.review.approval!==approval)return deny('stale-or-unreviewed-merge');
    const {source,dest,content,nextWorkflow,w152,archives,duplicates}=prepared;
    const memo=source.completedMemo||'\u91cd\u8907\u3068\u3057\u3066\u300c'+dest.title+'\u300d\u3078\u7d71\u5408';
    const event=(direction,text)=>({id:'taskMerge_'+hash([roomId,uid,requestId,direction]),author:name,text,createdAt:now});
    const sEvent=event('source','\u300c'+dest.title+'\u300d\u3078\u91cd\u8907\u3068\u3057\u3066\u7d71\u5408\u3057\u307e\u3057\u305f\u3002'),tEvent=event('target','\u300c'+source.title+'\u300d\u3092\u91cd\u8907\u30bf\u30b9\u30af\u3068\u3057\u3066\u7d71\u5408\u3057\u307e\u3057\u305f\u3002');
    if((source.history??[]).some(v=>v.id===sEvent.id)||(dest.history??[]).some(v=>v.id===tEvent.id))return deny('history-conflict');
    const sourceNext={...source,status:complete,pinned:false,completedAt:source.completedAt||now,completedMemo:memo,duplicateOf:target,revision:ack.revision,updatedAt:Math.max(now,source.updatedAt??0),updatedBy:name,history:[...(source.history??[]),sEvent]};
    const targetNext={...dest,description:content.description,tags:content.tags,checklist:content.checklist,comments:content.comments,revision:ack.targetRevision,updatedAt:Math.max(now,dest.updatedAt??0),updatedBy:name,history:[...(dest.history??[]),tEvent]};
    const next152={...w152,archives:{...archives,[id]:{archivedAt:now,archivedBy:name,reason:'duplicate'}},duplicates:{...duplicates,[id]:{targetId:target,mergedAt:now,mergedBy:name}}};
    const internal={...room.internal,workflowV152Rest:next152};if(Object.keys(nextWorkflow).length)internal.workflowV148Rest=nextWorkflow;else delete internal.workflowV148Rest;
    const candidate={...room,internal,shared:{...room.shared,tasks:{...room.shared.tasks,[id]:sourceNext,[target]:targetNext}},operations:{...operations,taskMergeWrites:{...allWrites,[uid]:{...writes,[requestId]:{digest,committedAt:now}}}}};
    return readTaskArchiveStateV1(next152)&&scanStagedRoom(candidate).status==='ok'?{action:'commit',...ack,room:candidate}:deny('unreviewed-room');
  }catch{return deny('invalid-room-or-intent');}
}
