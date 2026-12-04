// Isolated, pure candidate planner. Only ordinary staged-task knowledge creation
// is enabled here. No database call, HTTP route, UI or legacy migration.
import {createHash} from 'node:crypto';
import {record,own,safeKey,deny,isActiveApprovedIdentity} from './staged-personal-write-scope.mjs';
import {validStagedKnowledgeIntent,validStagedKnowledgeRecord,inspectStagedKnowledgeLink} from './staged-knowledge-contract.mjs';
import {inspectTaskEditContractV577} from './staged-task-edit-contract-v577.mjs';

const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const hex=value=>typeof value==='string'&&/^[0-9a-f]{64}$/.test(value);
const positive=value=>Number.isSafeInteger(value)&&value>0;
const label=value=>typeof value==='string'&&value.length>0&&value.length<=64&&value===value.trim()&&!/[\u0000-\u001f\u007f\u2028\u2029\uD800-\uDFFF]/u.test(value);
const map=(parent,key)=>!own(parent,key)?{}:record(parent[key])?parent[key]:null;
const exact=(value,keys)=>record(value)&&Reflect.ownKeys(value).length===keys.length&&keys.every(k=>own(value,k));
const contentKeys=['title','summary','symptom','action','checkpoint'];
const taskStatuses=new Set(['未着手','対応中','確認待ち','保留','完了']);
const rowProof=row=>hash(['knowledge-row-v1',row.id,row.taskId,row.author,row.revision,row.createdAt,...contentKeys.map(k=>row[k])]);
const receiptKeys=['kind','taskKey','taskRevision','knowledgeId','knowledgeRevision','digest','rowDigest','authorUid','committedAt'];
const historyText='タスクをナレッジ化しました。';
const historyId=(uid,requestId)=>'knowledgeAction_'+hash(['knowledge-create-history-v1',uid,requestId]);

// Bounded JSON traversal also detects any preexisting exact key/value reference
// to a newly generated knowledge ID, including private and unknown collections.
// The limit is post-read, not a network allocation or external-reference proof.
function inspectRoom(room,id){
 const stack=[[room,0]],maxNodes=100000,maxBytes=2097152;let nodes=0,bytes=0,found=false;
 const charge=s=>{bytes+=Buffer.byteLength(s,'utf8');return bytes<=maxBytes;};
 while(stack.length){
  const [value,depth]=stack.pop();if(++nodes>maxNodes||depth>64)return null;
  if(value===id)found=true;
  if(value===null||typeof value==='boolean'||typeof value==='number'&&Number.isFinite(value)||typeof value==='string'){
   if(typeof value==='string'&&value.length>maxBytes||!charge(JSON.stringify(value)))return null;
   continue;
  }
  const array=Array.isArray(value);if(!array&&!record(value))return null;
  const keys=Object.keys(value);if(keys.length>maxNodes-nodes-stack.length||Reflect.ownKeys(value).length!==keys.length+(array?1:0)||array&&keys.length!==value.length)return null;
  bytes+=2+Math.max(0,keys.length-1);if(bytes>maxBytes)return null;
  for(let i=0;i<keys.length;i++){
   const k=keys[i],p=Object.getOwnPropertyDescriptor(value,k);
   if(!p||!own(p,'value')||array&&k!==String(i))return null;
   if(k===id)found=true;
   if(!array&&(k.length>maxBytes||!charge(JSON.stringify(k)+':')))return null;
   stack.push([p.value,depth+1]);
  }
 }
 return {found};
}

// Deliberately narrower than the existing deletion provenance predicate:
// only ordinary create receipts with exact shape and matching creation history.
// Composite creation and imported legacy records require separate proof.
function ordinaryTaskProof(task,key,ledger){
 if(!record(task)||task.id!==key||!/^formalTask_[0-9a-f]{64}$/.test(key)||!positive(task.revision)||task.recurrence!=='none'||!taskStatuses.has(task.status)||(own(task,'recurringParentId')&&task.recurringParentId!=='')||(own(task,'nextRecurringTaskId')&&task.nextRecurringTaskId!=='')||!Array.isArray(task.history)||!task.history.length)return false;
 if(own(task,'recurrenceRule')&&(!record(task.recurrenceRule)||(own(task.recurrenceRule,'seriesId')&&!['',key].includes(task.recurrenceRule.seriesId))||(own(task.recurrenceRule,'occurrenceDate')&&task.recurrenceRule.occurrenceDate!=='')))return false;
 let matches=0;
 for(const [uid,entries] of Object.entries(ledger)){
  if(!safeKey(uid)||!record(entries))return false;
  for(const [requestId,r] of Object.entries(entries)){
   if(!record(r)||r.taskKey!==key||r.kind!=='create')continue;
   if(!safeKey(requestId)||key!=='formalTask_'+hash([uid,requestId])||!exact(r,['kind','taskKey','revision','digest','authorUid','committedAt'])||r.revision!==1||r.authorUid!==uid||!hex(r.digest)||!positive(r.committedAt)||r.committedAt!==task.createdAt)return false;
   const first=task.history[0];if(!exact(first,['id','author','text','createdAt'])||first.id!=='taskAction_'+hash([uid,requestId])||first.author!==task.createdBy||first.text!=='タスクを作成しました。'||first.createdAt!==r.committedAt)return false;
   if(task.revision===1&&r.digest!==hash(['task-lifecycle-v1','create',key,1,task.title,task.description]))return false;
   matches++;
  }
 }
 return matches===1;
}

export function planStagedKnowledgeLifecycle(room,intent,trusted){
 try{
  if(!record(room)||!validStagedKnowledgeIntent(intent)||intent.kind!=='create'||!record(trusted)||!safeKey(trusted.uid)||!safeKey(trusted.roomId)||!positive(trusted.now))return deny('invalid-intent');
  const {uid,roomId,now}=trusted,{taskKey,requestId,expectedTaskRevision,values}=intent;
  const knowledgeId='formalKnowledge_'+hash(['knowledge-create-key-v1',roomId,uid,requestId]);
  const inspection=inspectRoom(room,knowledgeId);if(!inspection)return deny('unreviewed-room');
  const members=room.access?.members,identities=room.internal?.identities;
  if(!record(members)||!own(members,uid)||!['editor','admin'].includes(members[uid])||!record(identities)||!own(identities,uid)||!isActiveApprovedIdentity(identities[uid]))return deny('not-authorized');
  const author=identities[uid].displayName;if(!label(author))return deny('not-authorized');
  const shared=map(room,'shared'),operations=map(room,'operations');if(!shared||!operations)return deny('room-unavailable');
  const tasks=map(shared,'tasks'),knowledge=map(shared,'knowledge'),taskWrites=map(operations,'taskLifecycleWrites'),taskTombstones=map(operations,'taskLifecycleTombstones'),allWrites=map(operations,'knowledgeWrites'),tombstones=map(operations,'knowledgeTombstones');
  const writes=allWrites&&map(allWrites,uid);if(!tasks||!knowledge||!taskWrites||!taskTombstones||!writes||!tombstones)return deny('room-unavailable');
  const before=own(tasks,taskKey)?tasks[taskKey]:null,taskRevision=expectedTaskRevision+1;
  if(own(taskTombstones,taskKey)||own(tombstones,knowledgeId)||!ordinaryTaskProof(before,taskKey,taskWrites))return deny('unreviewed-task');
  const link=inspectStagedKnowledgeLink(room,taskKey),digest=hash(['knowledge-create-v1',roomId,uid,requestId,taskKey,taskRevision,knowledgeId,...contentKeys.map(k=>values[k])]);
  const ack={taskKey,taskRevision,knowledgeId,knowledgeRevision:1};
  if(own(writes,requestId)){
   const r=writes[requestId],row=knowledge[knowledgeId];
   if(!exact(r,receiptKeys)||r.kind!=='create'||r.taskKey!==taskKey||r.taskRevision!==taskRevision||r.knowledgeId!==knowledgeId||r.knowledgeRevision!==1||r.digest!==digest||r.authorUid!==uid||!positive(r.committedAt)||!hex(r.rowDigest)||before.revision<taskRevision||link.status!=='linked'||link.knowledgeId!==knowledgeId||!validStagedKnowledgeRecord(row,knowledgeId,taskKey)||row.revision!==1||row.createdAt!==r.committedAt||rowProof(row)!==r.rowDigest||contentKeys.some(k=>row[k]!==values[k]))return deny('request-id-reused');
   const entries=before.history.filter(h=>record(h)&&h.id===historyId(uid,requestId));
   if(entries.length!==1||!exact(entries[0],['id','author','text','createdAt'])||entries[0].author!==row.author||entries[0].text!==historyText||entries[0].createdAt!==r.committedAt)return deny('request-id-reused');
   return {action:'replayed',...ack};
  }
  if(before.revision!==expectedTaskRevision||link.status!=='unlinked'||inspection.found||Object.keys(knowledge).length>=500||now<before.createdAt||before.history.some(h=>record(h)&&h.id===historyId(uid,requestId)))return deny('unreviewed-task');
  const row={...values,id:knowledgeId,taskId:taskKey,author,revision:1,createdAt:now};
  if(!validStagedKnowledgeRecord(row,knowledgeId,taskKey))return deny('unreviewed-knowledge');
  const after={...before,knowledgeId,revision:taskRevision,updatedBy:author,updatedAt:Math.max(now,Number.isSafeInteger(before.updatedAt)?before.updatedAt:0),history:[...before.history,{id:historyId(uid,requestId),author,text:historyText,createdAt:now}]};
  if(!inspectTaskEditContractV577(before,after,{taskKey,expectedRevision:expectedTaskRevision}).candidateCompatible)return deny('unreviewed-task');
  const receipt={kind:'create',...ack,digest,rowDigest:rowProof(row),authorUid:uid,committedAt:now};
  const candidate={...room,shared:{...shared,tasks:{...tasks,[taskKey]:after},knowledge:{...knowledge,[knowledgeId]:row}},operations:{...operations,knowledgeWrites:{...allWrites,[uid]:{...writes,[requestId]:receipt}}}};
  if(!inspectRoom(candidate,knowledgeId))return deny('unreviewed-room');
  return {action:'commit',...ack,room:candidate};
 }catch{return deny('invalid-room-or-intent');}
}
