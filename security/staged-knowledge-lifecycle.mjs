// Isolated, pure candidate planner for ordinary staged-task knowledge creation
// and editing. No database call, HTTP route, UI or legacy migration.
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
const editReceiptKeys=[...receiptKeys,'previousRowDigest','authorName'];
const historyText=kind=>kind==='create'?'タスクをナレッジ化しました。':'ナレッジを更新しました。';
const historyId=(kind,uid,requestId)=>'knowledgeAction_'+hash(['knowledge-'+kind+'-history-v1',uid,requestId]);
const createKey=(roomId,uid,requestId)=>'formalKnowledge_'+hash(['knowledge-create-key-v1',roomId,uid,requestId]);
function commandDigest(kind,roomId,uid,requestId,taskKey,taskRevision,knowledgeId,knowledgeRevision,values){
 const prefix=['knowledge-'+kind+'-v1',roomId,uid,requestId,taskKey,taskRevision,knowledgeId];
 // The original create digest deliberately omits knowledgeRevision (always 1).
 if(kind==='edit')prefix.push(knowledgeRevision);
 return hash([...prefix,...contentKeys.map(k=>values[k])]);
}

// Validate the complete live history for this exact knowledge record. Historic
// content stays out of receipts; each receipt binds its row digest and the edit
// also binds the preceding row. Only the latest row can be reconstructed until
// the original command is submitted for replay.
function liveKnowledgeProof(row,knowledgeId,taskKey,task,ledger,roomId){
 if(!validStagedKnowledgeRecord(row,knowledgeId,taskKey)||row.revision>500)return null;
 const chain=[],activity=new Map();
 for(const [index,item] of task.history.entries()){
  if(!record(item)||typeof item.id!=='string')continue;
  if(activity.has(item.id))activity.set(item.id,null);else activity.set(item.id,{item,index});
 }
 for(const [uid,entries] of Object.entries(ledger)){
  if(!safeKey(uid)||!record(entries))return null;
  for(const [requestId,r] of Object.entries(entries)){
   if(!record(r)||r.knowledgeId!==knowledgeId)continue;
   if(!safeKey(requestId)||!['create','edit'].includes(r.kind)||!exact(r,r.kind==='create'?receiptKeys:editReceiptKeys)||r.taskKey!==taskKey||r.authorUid!==uid||!positive(r.taskRevision)||r.taskRevision>task.revision||!positive(r.knowledgeRevision)||!positive(r.committedAt)||!hex(r.digest)||!hex(r.rowDigest))return null;
   if(r.kind==='edit'&&(!hex(r.previousRowDigest)||!label(r.authorName)))return null;
   const hit=activity.get(historyId(r.kind,uid,requestId)),item=hit?.item;
   if(!exact(item,['id','author','text','createdAt'])||item.author!==(r.kind==='create'?row.author:r.authorName)||item.text!==historyText(r.kind)||item.createdAt!==r.committedAt)return null;
   chain.push({uid,requestId,r,index:hit.index});if(chain.length>500)return null;
  }
 }
 chain.sort((a,b)=>a.r.knowledgeRevision-b.r.knowledgeRevision);
 if(chain.length!==row.revision)return null;
 for(let i=0;i<chain.length;i++){
  const {uid,requestId,r,index}=chain[i],prev=chain[i-1]?.r;
  if(r.knowledgeRevision!==i+1||index<1||i>0&&index<=chain[i-1].index)return null;
  if(i===0){if(r.kind!=='create'||createKey(roomId,uid,requestId)!==knowledgeId||r.committedAt!==row.createdAt||r.taskRevision<2)return null;}
  else if(r.kind!=='edit'||r.previousRowDigest!==prev.rowDigest||r.taskRevision<=prev.taskRevision||r.committedAt<prev.committedAt)return null;
 }
 const last=chain.at(-1);if(!last||last.r.rowDigest!==rowProof(row)||last.r.digest!==commandDigest(last.r.kind,roomId,last.uid,last.requestId,taskKey,last.r.taskRevision,knowledgeId,row.revision,row))return null;
 return chain;
}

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
  if(!record(room)||!validStagedKnowledgeIntent(intent)||!['create','edit'].includes(intent.kind)||!record(trusted)||!safeKey(trusted.uid)||!safeKey(trusted.roomId)||!positive(trusted.now))return deny('invalid-intent');
  const {uid,roomId,now}=trusted,{kind,taskKey,requestId,expectedTaskRevision,values}=intent;
  const creating=kind==='create',knowledgeId=creating?createKey(roomId,uid,requestId):intent.knowledgeId;
  const inspection=inspectRoom(room,knowledgeId);if(!inspection)return deny('unreviewed-room');
  const members=room.access?.members,identities=room.internal?.identities;
  if(!record(members)||!own(members,uid)||!['editor','admin'].includes(members[uid])||!record(identities)||!own(identities,uid)||!isActiveApprovedIdentity(identities[uid]))return deny('not-authorized');
  const author=identities[uid].displayName;if(!label(author))return deny('not-authorized');
  const shared=map(room,'shared'),operations=map(room,'operations');if(!shared||!operations)return deny('room-unavailable');
  const tasks=map(shared,'tasks'),knowledge=map(shared,'knowledge'),taskWrites=map(operations,'taskLifecycleWrites'),taskTombstones=map(operations,'taskLifecycleTombstones'),allWrites=map(operations,'knowledgeWrites'),tombstones=map(operations,'knowledgeTombstones');
  const writes=allWrites&&map(allWrites,uid);if(!tasks||!knowledge||!taskWrites||!taskTombstones||!writes||!tombstones)return deny('room-unavailable');
  const before=own(tasks,taskKey)?tasks[taskKey]:null,taskRevision=expectedTaskRevision+1,knowledgeRevision=creating?1:intent.expectedKnowledgeRevision+1;
  if(own(taskTombstones,taskKey)||own(tombstones,knowledgeId)||!ordinaryTaskProof(before,taskKey,taskWrites))return deny('unreviewed-task');
  const link=inspectStagedKnowledgeLink(room,taskKey),digest=commandDigest(kind,roomId,uid,requestId,taskKey,taskRevision,knowledgeId,knowledgeRevision,values);
  const ack={taskKey,taskRevision,knowledgeId,knowledgeRevision};
  const current=own(knowledge,knowledgeId)?knowledge[knowledgeId]:null;
  const replay=own(writes,requestId);
  const chain=(!creating||replay)&&link.status==='linked'&&link.knowledgeId===knowledgeId?liveKnowledgeProof(current,knowledgeId,taskKey,before,allWrites,roomId):null;
  if(replay){
   const r=writes[requestId];
   if(!chain||!chain.some(entry=>entry.uid===uid&&entry.requestId===requestId)||r.kind!==kind||r.taskRevision!==taskRevision||r.knowledgeRevision!==knowledgeRevision||r.digest!==digest||rowProof({...current,...values,revision:knowledgeRevision})!==r.rowDigest)return deny('request-id-reused');
   return {action:'replayed',...ack};
  }
  if(before.revision!==expectedTaskRevision||now<before.createdAt||before.history.some(h=>record(h)&&h.id===historyId(kind,uid,requestId)))return deny('unreviewed-task');
  if(creating){
   if(link.status!=='unlinked'||inspection.found||Object.keys(knowledge).length>=500)return deny('unreviewed-task');
  }else if(!chain||current.revision!==intent.expectedKnowledgeRevision||chain.length>=500||now<chain.at(-1).r.committedAt||contentKeys.every(k=>current[k]===values[k]))return deny('unreviewed-knowledge');
  const row=creating?{...values,id:knowledgeId,taskId:taskKey,author,revision:1,createdAt:now}:{...current,...values,revision:knowledgeRevision};
  if(!validStagedKnowledgeRecord(row,knowledgeId,taskKey))return deny('unreviewed-knowledge');
  const after={...before,knowledgeId,revision:taskRevision,updatedBy:author,updatedAt:Math.max(now,Number.isSafeInteger(before.updatedAt)?before.updatedAt:0),history:[...before.history,{id:historyId(kind,uid,requestId),author,text:historyText(kind),createdAt:now}]};
  if(!inspectTaskEditContractV577(before,after,{taskKey,expectedRevision:expectedTaskRevision}).candidateCompatible)return deny('unreviewed-task');
  const receipt={kind,...ack,digest,rowDigest:rowProof(row),authorUid:uid,committedAt:now,...(creating?{}:{previousRowDigest:rowProof(current),authorName:author})};
  const candidate={...room,shared:{...shared,tasks:{...tasks,[taskKey]:after},knowledge:{...knowledge,[knowledgeId]:row}},operations:{...operations,knowledgeWrites:{...allWrites,[uid]:{...writes,[requestId]:receipt}}}};
  if(!inspectRoom(candidate,knowledgeId)||!liveKnowledgeProof(row,knowledgeId,taskKey,after,candidate.operations.knowledgeWrites,roomId))return deny('unreviewed-room');
  return {action:'commit',...ack,room:candidate};
 }catch{return deny('invalid-room-or-intent');}
}
