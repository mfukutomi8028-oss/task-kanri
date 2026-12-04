// Isolated trusted room planner, not a production writer. Deliberately excludes
// recurrence, custom statuses and linked deletion until those contracts migrate.
import {createHash} from 'node:crypto';
import {record,own,safeKey,deny,isActiveApprovedIdentity} from './staged-personal-write-scope.mjs';
import {inspectTaskEditContractV577} from './staged-task-edit-contract-v577.mjs';

const statuses=new Set(['未着手','対応中','確認待ち','保留','完了']);
const completed='完了';
const fields=Object.freeze({create:['kind','requestId','title','description'],status:['kind','requestId','taskKey','expectedRevision','status','completedMemo'],delete:['kind','requestId','taskKey','expectedRevision']});
const revision=value=>Number.isSafeInteger(value)&&value>=0&&value<Number.MAX_SAFE_INTEGER;
const text=(value,max,required=false)=>typeof value==='string'&&value.length<=max&&(!required||value.trim().length>0);
const label=value=>text(value,64,true)&&value===value.trim()&&!/[\u0000-\u001f\u007f]/.test(value);
const taskKey=value=>typeof value==='string'&&value.length>0&&Buffer.byteLength(value,'utf8')<=768&&!/[.#$\/\[\]\u0000-\u001f\u007f]/.test(value)&&!['constructor','prototype','__proto__'].includes(value);
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const stagedTaskCreateKey=(uid,requestId)=>'formalTask_'+hash([uid,requestId]);
const map=(parent,key)=>!own(parent,key)?{}:record(parent[key])?parent[key]:null;
export function validStagedTaskLifecycleIntent(intent){
  if(!record(intent)||typeof intent.kind!=='string'||!own(fields,intent.kind)||!safeKey(intent.requestId))return false;
  const keys=fields[intent.kind];
  if(Reflect.ownKeys(intent).length!==keys.length||!keys.every(key=>own(intent,key)))return false;
  if(intent.kind==='create')return text(intent.title,120,true)&&text(intent.description,2000);
  if(!taskKey(intent.taskKey)||!revision(intent.expectedRevision))return false;
  return intent.kind==='delete'||(statuses.has(intent.status)&&text(intent.completedMemo,2000)&&(intent.status===completed||intent.completedMemo===''));
}
const standalone=(item,id)=>record(item)&&(!own(item,'id')||item.id===id)&&item.recurrence==='none'&&
  (!own(item,'recurrenceRule')||(record(item.recurrenceRule)&&(!item.recurrenceRule.seriesId||item.recurrenceRule.seriesId===id)&&!item.recurrenceRule.occurrenceDate))&&
  (!own(item,'recurringParentId')||item.recurringParentId==='')&&(!own(item,'nextRecurringTaskId')||item.nextRecurringTaskId==='')&&statuses.has(item.status);
// Read-only UI hint, not permission to write. The trusted transaction still
// checks the current record, authorization, revision and requested mutation.
export function projectStagedTaskLifecycleStatus(item,id){
  if(!taskKey(id)||!standalone(item,id)||!revision(item.revision))return null;
  if(!inspectTaskEditContractV577(item,{...item,revision:item.revision+1},{taskKey:id,expectedRevision:item.revision}).candidateCompatible)return null;
  return item.status;
}
const receiptState=(tasks,tombstones,id,kind,rev)=>{
  if(own(tombstones,id))return !own(tasks,id)&&Number.isSafeInteger(tombstones[id])&&
    (kind==='delete'?tombstones[id]===rev:tombstones[id]>rev);
  return kind!=='delete'&&record(tasks[id])&&(!own(tasks[id],'id')||tasks[id].id===id)&&Number.isSafeInteger(tasks[id].revision)&&tasks[id].revision>=rev;
};
function createdHere(writes,id){
  if(!/^formalTask_[0-9a-f]{64}$/.test(id))return false;
  return Object.entries(writes).some(([uid,entries])=>safeKey(uid)&&record(entries)&&Object.entries(entries).some(([requestId,r])=>
    safeKey(requestId)&&record(r)&&r.kind==='create'&&r.authorUid===uid&&r.taskKey===id&&r.revision===1&&
    id===stagedTaskCreateKey(uid,requestId)));
}
// Only a new isolated task with no detected dependencies is deletable here.
// Known historical receipt collections are not live references. All other
// room data is checked conservatively for an exact task key/value. This is NOT
// a proof about external stores or embedded links; production remains blocked.
function hasDependency(room,tasks,id){
  const item=tasks[id];
  if(item.knowledgeId||item.recurringParentId||item.nextRecurringTaskId)return true;
  const others={...tasks};delete others[id];
  const shared={...room.shared,tasks:others};
  const operations={...room.operations};
  for(const key of ['taskLifecycleWrites','taskLifecycleTombstones','taskEdits'])delete operations[key];
  const stack=[{...room,shared,operations}];let visited=0;
  while(stack.length){
    const value=stack.pop();if(++visited>100000)return true;
    if(value===id)return true;
    if(value!==null&&typeof value==='object')for(const [key,child] of Object.entries(value)){
      if(key===id)return true;stack.push(child);
    }
  }
  return false;
}
export function planStagedTaskLifecycle(room,intent,trusted){
  try{
    if(!record(room))return deny('room-unavailable');
    if(!validStagedTaskLifecycleIntent(intent)||!record(trusted)||!safeKey(trusted.uid)||!Number.isSafeInteger(trusted.now)||trusted.now<=0)return deny('invalid-intent');
    const {uid,now}=trusted,{kind,requestId}=intent;
    const members=room.access?.members,identities=room.internal?.identities;
    if(!record(members)||!own(members,uid)||!['editor','admin'].includes(members[uid])||!record(identities)||!own(identities,uid)||!isActiveApprovedIdentity(identities[uid])||!label(identities[uid].displayName))return deny('not-authorized');
    const author=identities[uid].displayName;
    const shared=map(room,'shared'),operations=map(room,'operations');
    if(!shared||!operations)return deny('room-unavailable');
    const tasks=map(shared,'tasks'),allWrites=map(operations,'taskLifecycleWrites'),tombstones=map(operations,'taskLifecycleTombstones');
    if(!tasks||!allWrites||!tombstones)return deny('room-unavailable');
    const writes=map(allWrites,uid);if(!writes)return deny('room-unavailable');
    const id=kind==='create'?stagedTaskCreateKey(uid,requestId):intent.taskKey;
    const rev=kind==='create'?1:intent.expectedRevision+1;
    const payload=kind==='create'?[intent.title.trim(),intent.description.trim()]:kind==='status'?[intent.status,intent.completedMemo.trim()]:[];
    const digest=hash(['task-lifecycle-v1',kind,id,rev,...payload]);
    if(own(writes,requestId)){
      const previous=writes[requestId];
      if(!record(previous)||previous.digest!==digest||previous.kind!==kind||previous.taskKey!==id||previous.revision!==rev||previous.authorUid!==uid||!receiptState(tasks,tombstones,id,kind,rev))return deny('request-id-reused');
      return {action:'replayed',taskKey:id,revision:rev};
    }
    if(own(tombstones,id))return deny('deleted-id');
    const nextTasks={...tasks},nextTombstones={...tombstones};
    const historyEntry=message=>({id:'taskAction_'+hash([uid,requestId]),author,text:message,createdAt:now});
    if(kind==='create'){
      if(own(tasks,id))return deny('record-conflict');
      const message='タスクを作成しました。';
      nextTasks[id]={id,title:payload[0],description:payload[1],status:'未着手',priority:'中',assignee:author,category:'その他',requester:'',recurrence:'none',revision:1,createdBy:author,createdAt:now,updatedBy:author,updatedAt:now,completedAt:0,completedMemo:'',history:[historyEntry(message)]};
    }else{
      const before=tasks[id];
      if(!record(before)||before.revision!==intent.expectedRevision)return deny('stale-or-missing-task');
      if(!standalone(before,id))return deny('unreviewed-task');
      if(kind==='delete'){
        if(!createdHere(allWrites,id))return deny('unreviewed-task');
        if(hasDependency(room,tasks,id))return deny('dependent-task');
        delete nextTasks[id];nextTombstones[id]=rev;
      }else{
        if(own(before,'history')&&!Array.isArray(before.history))return deny('unreviewed-task');
        if(before.status===intent.status)return deny('no-change');
        const message='状態を「'+before.status+'」から「'+intent.status+'」へ変更しました。'+(payload[1]?' 完了メモ：'+payload[1]:'');
        const after={...before,status:intent.status,revision:rev,updatedBy:author,updatedAt:Math.max(now,Number.isSafeInteger(before.updatedAt)?before.updatedAt:0),completedAt:intent.status===completed?now:0,completedMemo:payload[1],history:[...(before.history??[]),historyEntry(message)],lastChange:{label:'状態変更',summary:before.status+' → '+intent.status,details:['状態: '+before.status+' → '+intent.status],historyText:message}};
        if(!inspectTaskEditContractV577(before,after,{taskKey:id,expectedRevision:intent.expectedRevision}).candidateCompatible)return deny('unreviewed-task');
        nextTasks[id]=after;
      }
    }
    return {action:'commit',taskKey:id,revision:rev,room:{...room,shared:{...shared,tasks:nextTasks},operations:{...operations,taskLifecycleWrites:{...allWrites,[uid]:{...writes,[requestId]:{kind,taskKey:id,revision:rev,digest,authorUid:uid,committedAt:now}}},...(kind==='delete'?{taskLifecycleTombstones:nextTombstones}:{})}}};
  }catch{return deny('invalid-room-or-intent');}
}
