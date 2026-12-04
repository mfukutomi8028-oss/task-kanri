// Isolated, pure candidate planner for ordinary staged-task knowledge creation
// editing and unlink. No database call, HTTP route, UI or legacy migration.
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
// The live chain has a separate terminal slot; an edit cannot consume it.
const MAX_LIVE_KNOWLEDGE_RECEIPTS=500;
const MAX_TERMINAL_KNOWLEDGE_RECEIPTS=MAX_LIVE_KNOWLEDGE_RECEIPTS+1;
const MAX_ROOM_KNOWLEDGE_ROWS=500;
const taskStatuses=new Set(['未着手','対応中','確認待ち','保留','完了']);
const rowProof=row=>hash(['knowledge-row-v1',row.id,row.taskId,row.author,row.revision,row.createdAt,...contentKeys.map(k=>row[k])]);
const receiptKeys=['kind','taskKey','taskRevision','knowledgeId','knowledgeRevision','digest','rowDigest','authorUid','committedAt'];
const editReceiptKeys=[...receiptKeys,'previousRowDigest','authorName'];
const unlinkReceiptKeys=[...receiptKeys,'authorName','chainDigest'];
const historyText=kind=>kind==='create'?'タスクをナレッジ化しました。':kind==='edit'?'ナレッジを更新しました。':'ナレッジ化を解除しました。';
const historyId=(kind,uid,requestId)=>'knowledgeAction_'+hash(['knowledge-'+kind+'-history-v1',uid,requestId]);
const createKey=(roomId,uid,requestId)=>'formalKnowledge_'+hash(['knowledge-create-key-v1',roomId,uid,requestId]);
function commandDigest(kind,roomId,uid,requestId,taskKey,taskRevision,knowledgeId,knowledgeRevision,values){
 const prefix=['knowledge-'+kind+'-v1',roomId,uid,requestId,taskKey,taskRevision,knowledgeId];
 // The original create digest deliberately omits knowledgeRevision (always 1).
 if(kind!=='create')prefix.push(knowledgeRevision);
 return hash(kind==='unlink'?prefix:[...prefix,...contentKeys.map(k=>values[k])]);
}

// The trusted ledger contains digests, never historical knowledge bodies.
// Canonical receipt encoding makes the terminal seal independent of JSON key order.
const canonicalReceipt=r=>Object.keys(r).sort().map(k=>[k,r[k]]);
const chainDigest=chain=>hash(['knowledge-chain-v1',chain.map(({uid,requestId,r,author})=>[uid,requestId,canonicalReceipt(r),author])]);
const terminalDigest=({uid,requestId,r})=>hash(['knowledge-terminal-v1',uid,requestId,canonicalReceipt(r)]);
// Index the bounded snapshot once for all selected knowledge IDs. Keep receipts
// with the selected ID even if their task key is different: proof must reject
// cross-task collisions rather than silently filter them out.
function indexKnowledgeEvidence(task,ledger,selected){
 const activity=new Map(),receipts=new Map();
 for(const [index,item] of task.history.entries()){
  if(!record(item)||typeof item.id!=='string')continue;
  if(activity.has(item.id))activity.set(item.id,null);else activity.set(item.id,{item,index});
 }
 for(const [uid,entries] of Object.entries(ledger)){
  if(!safeKey(uid)||!record(entries))return null;
  for(const [requestId,r] of Object.entries(entries)){
   if(!record(r)||!selected.has(r.knowledgeId))continue;
   if(!receipts.has(r.knowledgeId))receipts.set(r.knowledgeId,[]);
   receipts.get(r.knowledgeId).push({uid,requestId,r});
  }
 }
 return {activity,receipts};
}
function knowledgeProof(row,tomb,knowledgeId,taskKey,task,ledger,roomId,indexed=null){
 const deleted=tomb!==null;
 if(deleted?row!==null||!exact(tomb,['taskKey','taskRevision','knowledgeRevision','receiptDigest'])||tomb.taskKey!==taskKey||!positive(tomb.taskRevision)||!positive(tomb.knowledgeRevision)||!hex(tomb.receiptDigest):!validStagedKnowledgeRecord(row,knowledgeId,taskKey))return null;
 const revision=deleted?tomb.knowledgeRevision:row.revision;
 const maxReceipts=deleted?MAX_TERMINAL_KNOWLEDGE_RECEIPTS:MAX_LIVE_KNOWLEDGE_RECEIPTS;
 if(revision>maxReceipts)return null;
 const evidence=indexed??indexKnowledgeEvidence(task,ledger,new Set([knowledgeId]));if(!evidence)return null;
 const {activity,receipts}=evidence,chain=[];
 for(const {uid,requestId,r} of receipts.get(knowledgeId)??[]){
  if(!safeKey(requestId)||!['create','edit','unlink'].includes(r.kind)||!exact(r,r.kind==='create'?receiptKeys:r.kind==='edit'?editReceiptKeys:unlinkReceiptKeys)||r.taskKey!==taskKey||r.authorUid!==uid||!positive(r.taskRevision)||r.taskRevision>task.revision||!positive(r.knowledgeRevision)||!positive(r.committedAt)||!hex(r.digest)||!hex(r.rowDigest))return null;
  if(r.kind!=='create'&&!label(r.authorName)||r.kind==='edit'&&!hex(r.previousRowDigest)||r.kind==='unlink'&&!hex(r.chainDigest))return null;
  const hit=activity.get(historyId(r.kind,uid,requestId)),item=hit?.item;
  if(!exact(item,['id','author','text','createdAt'])||!label(item.author)||(r.kind!=='create'&&item.author!==r.authorName)||item.text!==historyText(r.kind)||item.createdAt!==r.committedAt)return null;
  chain.push({uid,requestId,r,index:hit.index,author:item.author});if(chain.length>maxReceipts)return null;
 }
 chain.sort((a,b)=>a.r.knowledgeRevision-b.r.knowledgeRevision);
 if(chain.length!==revision||!chain.length)return null;
 const first=chain[0],metadata={id:knowledgeId,taskId:taskKey,author:first.author,createdAt:first.r.committedAt};
 for(let i=0;i<chain.length;i++){
  const {uid,requestId,r,index}=chain[i],prev=chain[i-1]?.r;
  if(r.knowledgeRevision!==i+1||index<1||i>0&&index<=chain[i-1].index)return null;
  if(i===0){if(r.kind!=='create'||createKey(roomId,uid,requestId)!==knowledgeId||r.taskRevision<2)return null;}
  else {
   if(r.taskRevision<=prev.taskRevision||r.committedAt<prev.committedAt)return null;
   if(r.kind==='unlink'){
    if(!deleted||i!==chain.length-1||r.rowDigest!==prev.rowDigest||r.chainDigest!==chainDigest(chain.slice(0,-1)))return null;
   }else if(r.kind!=='edit'||r.previousRowDigest!==prev.rowDigest)return null;
  }
 }
 const last=chain.at(-1);
 if(deleted){
  if(last.r.kind!=='unlink'||tomb.taskRevision!==last.r.taskRevision||tomb.receiptDigest!==terminalDigest(last)||last.r.digest!==commandDigest('unlink',roomId,last.uid,last.requestId,taskKey,last.r.taskRevision,knowledgeId,revision))return null;
 }else if(last.r.kind==='unlink'||metadata.author!==row.author||metadata.createdAt!==row.createdAt||last.r.rowDigest!==rowProof(row)||last.r.digest!==commandDigest(last.r.kind,roomId,last.uid,last.requestId,taskKey,last.r.taskRevision,knowledgeId,revision,row))return null;
 return {chain,metadata};
}

// Permit only exact proven ledger reference fields and the selected tombstone
// key; do not skip whole collections or any contents within those records.
function residualReferencePaths(id,proof){
 const allowed=new Set(proof.chain.map(({uid,requestId})=>JSON.stringify(['operations','knowledgeWrites',uid,requestId,'knowledgeId'])));
 allowed.add(JSON.stringify(['operations','knowledgeTombstones',id]));
 return allowed;
}
function residualReference(room,id,proof){
 const result=inspectRoom(room,id,residualReferencePaths(id,proof));return !result||result.found;
}

// Bounded JSON traversal also detects any preexisting exact key/value reference
// to a newly generated knowledge ID, including private and unknown collections.
// The limit is post-read, not a network allocation or external-reference proof.
function inspectRoom(room,id,allowed=null,historical=null){
 const stack=[[room,0,[]]],maxNodes=100000,maxBytes=2097152;let nodes=0,bytes=0,found=false;
 const charge=s=>{bytes+=Buffer.byteLength(s,'utf8');return bytes<=maxBytes;};
 const referenced=(value,path)=>{
  if(historical){
   if(typeof value!=='string'||!value.includes('formalKnowledge_'))return false;
   // Every canonical ID has a fixed non-hex prefix and 64 lower-case hex
   // digits. Scan each string once, then check the exact allowed field path
   // for that ID; embedded references must never receive an exemption.
   for(const [match] of value.matchAll(/formalKnowledge_[0-9a-f]{64}/g)){
    if(historical.has(match)&&!(value===match&&historical.get(match).has(JSON.stringify(path))))return true;
   }
   return false;
  }
  const matches=allowed?typeof value==='string'&&value.includes(id):value===id;
  return matches&&!(allowed&&value===id&&allowed.has(JSON.stringify(path)));
 };
 while(stack.length){
  const [value,depth,path]=stack.pop();if(++nodes>maxNodes||depth>64)return null;
  if(referenced(value,path))found=true;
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
   const childPath=[...path,k];
   if(referenced(k,childPath))found=true;
   if(!array&&(k.length>maxBytes||!charge(JSON.stringify(k)+':')))return null;
   stack.push([p.value,depth+1,childPath]);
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
  if(!record(room)||!validStagedKnowledgeIntent(intent)||!record(trusted)||!safeKey(trusted.uid)||!safeKey(trusted.roomId)||!positive(trusted.now))return deny('invalid-intent');
  const {uid,roomId,now}=trusted,{kind,taskKey,requestId,expectedTaskRevision,values}=intent;
  const creating=kind==='create',unlinking=kind==='unlink',knowledgeId=creating?createKey(roomId,uid,requestId):intent.knowledgeId;
  const inspection=inspectRoom(room,knowledgeId);if(!inspection)return deny('unreviewed-room');
  const members=room.access?.members,identities=room.internal?.identities;
  if(!record(members)||!own(members,uid)||!['editor','admin'].includes(members[uid])||!record(identities)||!own(identities,uid)||!isActiveApprovedIdentity(identities[uid]))return deny('not-authorized');
  const author=identities[uid].displayName;if(!label(author))return deny('not-authorized');
  const shared=map(room,'shared'),operations=map(room,'operations');if(!shared||!operations)return deny('room-unavailable');
  const tasks=map(shared,'tasks'),knowledge=map(shared,'knowledge'),taskWrites=map(operations,'taskLifecycleWrites'),taskTombstones=map(operations,'taskLifecycleTombstones'),allWrites=map(operations,'knowledgeWrites'),tombstones=map(operations,'knowledgeTombstones');
  const writes=allWrites&&map(allWrites,uid);if(!tasks||!knowledge||!taskWrites||!taskTombstones||!writes||!tombstones)return deny('room-unavailable');
  const before=own(tasks,taskKey)?tasks[taskKey]:null,taskRevision=expectedTaskRevision+1,knowledgeRevision=creating?1:intent.expectedKnowledgeRevision+1;
  const archives=map(operations,'taskKnowledgeArchives');if(!archives)return deny('room-unavailable');
  const deletedTask=own(taskTombstones,taskKey);
  const archived=deletedTask&&own(writes,requestId)?archivedTaskKnowledgeProof(room,taskKey,roomId):null;
  if(deletedTask?!archived:own(archives,taskKey)||!ordinaryTaskProof(before,taskKey,taskWrites))return deny('unreviewed-task');
  const link=deletedTask?{status:'unlinked'}:inspectStagedKnowledgeLink(room,taskKey),digest=commandDigest(kind,roomId,uid,requestId,taskKey,taskRevision,knowledgeId,knowledgeRevision,values);
  const ack={taskKey,taskRevision,knowledgeId,knowledgeRevision};
  const current=own(knowledge,knowledgeId)?knowledge[knowledgeId]:null;
  const deleted=own(tombstones,knowledgeId),tomb=deleted?tombstones[knowledgeId]:null,replay=own(writes,requestId);
  if(deleted&&(tomb===null||!replay||current!==null||link.status==='unreviewed'||link.knowledgeId===knowledgeId))return deny('unreviewed-knowledge');
  const proof=deletedTask?(deleted?archived.proofs.get(knowledgeId):null):deleted||(!creating||replay)&&link.status==='linked'&&link.knowledgeId===knowledgeId?knowledgeProof(current,tomb,knowledgeId,taskKey,before,allWrites,roomId):null;
  if(replay){
   const r=writes[requestId];
   if(!proof||!proof.chain.some(entry=>entry.uid===uid&&entry.requestId===requestId)||r.kind!==kind||r.taskRevision!==taskRevision||r.knowledgeRevision!==knowledgeRevision||r.digest!==digest||!unlinking&&rowProof({...proof.metadata,...values,revision:knowledgeRevision})!==r.rowDigest||deleted&&residualReference(room,knowledgeId,proof))return deny('request-id-reused');
   return {action:'replayed',...ack};
  }
  if(before.revision!==expectedTaskRevision||now<before.createdAt||before.history.some(h=>record(h)&&h.id===historyId(kind,uid,requestId)))return deny('unreviewed-task');
  if(creating){
   if(link.status!=='unlinked'||inspection.found||Object.keys(knowledge).length>=MAX_ROOM_KNOWLEDGE_ROWS)return deny('unreviewed-task');
  }else if(!proof||current.revision!==intent.expectedKnowledgeRevision||(!unlinking&&proof.chain.length>=MAX_LIVE_KNOWLEDGE_RECEIPTS)||now<proof.chain.at(-1).r.committedAt||!unlinking&&contentKeys.every(k=>current[k]===values[k]))return deny('unreviewed-knowledge');
  const row=unlinking?null:creating?{...values,id:knowledgeId,taskId:taskKey,author,revision:1,createdAt:now}:{...current,...values,revision:knowledgeRevision};
  if(!unlinking&&!validStagedKnowledgeRecord(row,knowledgeId,taskKey))return deny('unreviewed-knowledge');
  const after={...before,knowledgeId:unlinking?'':knowledgeId,revision:taskRevision,updatedBy:author,updatedAt:Math.max(now,Number.isSafeInteger(before.updatedAt)?before.updatedAt:0),history:[...before.history,{id:historyId(kind,uid,requestId),author,text:historyText(kind),createdAt:now}]};
  if(!inspectTaskEditContractV577(before,after,{taskKey,expectedRevision:expectedTaskRevision}).candidateCompatible)return deny('unreviewed-task');
  const receipt={kind,...ack,digest,rowDigest:rowProof(unlinking?current:row),authorUid:uid,committedAt:now,...(creating?{}:unlinking?{authorName:author,chainDigest:chainDigest(proof.chain)}:{previousRowDigest:rowProof(current),authorName:author})};
  const rows={...knowledge};if(unlinking)delete rows[knowledgeId];else rows[knowledgeId]=row;
  const nextTomb=unlinking?{taskKey,taskRevision,knowledgeRevision,receiptDigest:terminalDigest({uid,requestId,r:receipt})}:null;
  const candidate={...room,shared:{...shared,tasks:{...tasks,[taskKey]:after},knowledge:rows},operations:{...operations,knowledgeWrites:{...allWrites,[uid]:{...writes,[requestId]:receipt}},...(unlinking?{knowledgeTombstones:{...tombstones,[knowledgeId]:nextTomb}}:{})}};
  const nextProof=knowledgeProof(row,nextTomb,knowledgeId,taskKey,after,candidate.operations.knowledgeWrites,roomId);
  if(!nextProof||!inspectRoom(candidate,knowledgeId)||unlinking&&residualReference(candidate,knowledgeId,nextProof))return deny('unreviewed-room');
  return {action:'commit',...ack,room:candidate};
 }catch{return deny('invalid-room-or-intent');}
}

// Validate every knowledge chain using the live or compact historical task activity.
// The compact activity is only used after the actual parent receipt is verified.
function collectTaskKnowledgeProofs(room,taskKey,task,roomId,liveId){
  const shared=map(room,'shared'),operations=map(room,'operations');if(!shared||!operations)return null;
  const tasks=map(shared,'tasks'),rows=map(shared,'knowledge'),ledger=map(operations,'knowledgeWrites'),tombstones=map(operations,'knowledgeTombstones');
  if(!tasks||!rows||!ledger||!tombstones||Object.keys(rows).length>MAX_ROOM_KNOWLEDGE_ROWS||Object.entries(rows).some(([id,row])=>!record(row)||row.taskId===taskKey&&id!==liveId))return null;
  const ids=new Set(liveId?[liveId]:[]);
  // The bounded room and per-chain proof limits remain. A fixed number of
  // prior lifecycles must not make an otherwise valid task undeletable.
  const addId=id=>{if(typeof id!=='string'||!/^formalKnowledge_[0-9a-f]{64}$/.test(id))return false;ids.add(id);return true;};
  for(const [actor,entries] of Object.entries(ledger)){
   if(!safeKey(actor)||!record(entries))return null;
   for(const r of Object.values(entries))if(!record(r)||r.taskKey===taskKey&&!addId(r.knowledgeId))return null;
  }
  for(const [id,tomb] of Object.entries(tombstones))if(!record(tomb)||tomb.taskKey===taskKey&&!addId(id))return null;
  if(liveId&&!addId(liveId))return null;
  const indexed=indexKnowledgeEvidence(task,ledger,ids);if(!indexed)return null;
  const effects=[],evidence=[],activity=[],proofs=new Map(),allowedTaskReferencePaths=[],historical=new Map();
  for(const id of [...ids].sort()){
   const live=id===liveId;
   if(live?own(tombstones,id):own(rows,id)||!own(tombstones,id))return null;
   const row=live?rows[id]:null,tomb=live?null:tombstones[id];
   const proof=knowledgeProof(row,tomb,id,taskKey,task,ledger,roomId,indexed);if(!proof)return null;
   // For a live row simulate only its removal and forward unlink in a discarded
   // snapshot. Historical chains must already be free of residual references.
   if(live){
    const remaining={...rows};delete remaining[id];
    const scan={...room,shared:{...shared,knowledge:remaining,tasks:{...tasks,[taskKey]:{...task,knowledgeId:''}}}};
    if(residualReference(scan,id,proof))return null;
    effects.push({id,title:row.title,revision:row.revision});
   }else historical.set(id,residualReferencePaths(id,proof));
   proofs.set(id,proof);
   for(const {uid,requestId} of proof.chain)allowedTaskReferencePaths.push(['operations','knowledgeWrites',uid,requestId,'taskKey']);
   if(!live)allowedTaskReferencePaths.push(['operations','knowledgeTombstones',id,'taskKey']);
   evidence.push([id,live?'delete':'historical',live?rowProof(row):tomb.receiptDigest,chainDigest(proof.chain)]);
   for(const entry of proof.chain)activity.push({...entry,id});
  }
  // Check historical references in the ORIGINAL room, including the live row
  // that the separate live-ID check temporarily removed.
  if(historical.size){const scan=inspectRoom(room,null,null,historical);if(!scan||scan.found)return null;}
  // Every knowledge activity on this task must be accounted for, and distinct
  // lifecycles must not overlap or have non-increasing task revisions.
  const indexes=new Set(activity.map(entry=>entry.index));
  if(indexes.size!==activity.length)return null;
  for(const [index,item] of task.history.entries())if(record(item)&&((typeof item.id==='string'&&item.id.startsWith('knowledgeAction_'))||['create','edit','unlink'].some(k=>item.text===historyText(k)))&&!indexes.has(index))return null;
  activity.sort((a,b)=>a.index-b.index);
  let active=null,previousRevision=0;
  for(const {id,r} of activity){
   if(r.taskRevision<=previousRevision)return null;
   previousRevision=r.taskRevision;
   if(r.kind==='create'){if(active!==null)return null;active=id;}
   else if(active!==id)return null;
   else if(r.kind==='unlink')active=null;
  }
  if(active!==liveId)return null;
  return {effects,evidence,activity,proofs,allowedTaskReferencePaths};
}

// Internal read-only preflight for the future combined task deletion review.
// This does NOT authorize or prepare the task deletion, exclude task references,
// or replace the existing schedule-only confirmation protocol.
function inspectTaskKnowledgeEffects(room,intent,scope){
 const conflict=()=>({status:'conflict'}),unreviewed=()=>({status:'unreviewed'});
 try{
  if(!record(room)||!exact(intent,['kind','requestId','taskKey','expectedRevision'])||intent.kind!=='delete'||!safeKey(intent.requestId)||typeof intent.taskKey!=='string'||!/^formalTask_[0-9a-f]{64}$/.test(intent.taskKey)||!positive(intent.expectedRevision)||intent.expectedRevision>=Number.MAX_SAFE_INTEGER||!record(scope)||!safeKey(scope.uid)||!safeKey(scope.roomId))return unreviewed();
  const {uid,roomId,role,displayName,canWriteShared}=scope,{taskKey,requestId,expectedRevision}=intent;
  if(!inspectRoom(room,taskKey))return unreviewed();
  const members=room.access?.members,identities=room.internal?.identities;
  if(canWriteShared!==true||!['editor','admin'].includes(role)||!label(displayName)||!record(members)||!own(members,uid)||members[uid]!==role||!record(identities)||!own(identities,uid)||!isActiveApprovedIdentity(identities[uid])||identities[uid].displayName!==displayName)return {status:'forbidden'};
  const shared=map(room,'shared'),operations=map(room,'operations');if(!shared||!operations)return unreviewed();
  const tasks=map(shared,'tasks'),rows=map(shared,'knowledge'),taskWrites=map(operations,'taskLifecycleWrites'),taskTombstones=map(operations,'taskLifecycleTombstones'),ledger=map(operations,'knowledgeWrites'),tombstones=map(operations,'knowledgeTombstones');
  if(!tasks||!rows||!taskWrites||!taskTombstones||!ledger||!tombstones)return unreviewed();
  const archives=map(operations,'taskKnowledgeArchives');
  if(!archives||own(archives,taskKey))return conflict();
  const task=own(tasks,taskKey)?tasks[taskKey]:null;
  if(own(taskTombstones,taskKey)||!ordinaryTaskProof(task,taskKey,taskWrites)||task.revision!==expectedRevision||!inspectTaskEditContractV577(task,{...task,revision:expectedRevision+1},{taskKey,expectedRevision}).candidateCompatible)return conflict();
  const link=inspectStagedKnowledgeLink(room,taskKey);if(link.status==='unreviewed')return conflict();
  const liveId=link.status==='linked'?link.knowledgeId:null;
  const collected=collectTaskKnowledgeProofs(room,taskKey,task,roomId,liveId);if(!collected)return conflict();
  const {effects,evidence}=collected;
  return {status:'reviewed',knowledge:effects,evidenceDigest:hash(['task-knowledge-effects-v1',roomId,uid,role,displayName,requestId,taskKey,expectedRevision,evidence]),collected};
 }catch{return unreviewed();}
}

export function reviewStagedTaskKnowledgeEffects(room,intent,scope){
 const {collected,...result}=inspectTaskKnowledgeEffects(room,intent,scope);return result;
}

const archiveKeys=['version','authorUid','requestId','expectedRevision','taskRevision','committedAt','confirmation','history','chainDigest'];
const parentReceiptKeys=['kind','taskKey','revision','digest','authorUid','committedAt','unlinkReceiptDigest','knowledgeArchiveDigest'];
const archiveHash=(roomId,taskKey,a)=>hash(['task-knowledge-archive-v1',roomId,taskKey,a.version,a.authorUid,a.requestId,a.expectedRevision,a.taskRevision,a.committedAt,a.confirmation,a.history.map(canonicalReceipt),a.chainDigest]);
const archiveChainHash=collected=>hash(['task-knowledge-archive-chain-v1',collected.evidence]);
const knowledgeDeleteChildId=(roomId,uid,requestId,id)=>'knowledgeDelete_'+hash(['task-knowledge-unlink-v1',roomId,uid,requestId,id]);
function matchesParentKnowledgeChild(a,collected,roomId){
 const children=collected.activity.filter(e=>e.uid===a.authorUid&&e.requestId===knowledgeDeleteChildId(roomId,a.authorUid,a.requestId,e.id));
 if(a.taskRevision===a.expectedRevision)return children.length===0;
 return children.length===1&&children[0]===collected.activity.at(-1)&&children[0].r.kind==='unlink'&&children[0].r.taskRevision===a.taskRevision&&children[0].r.committedAt===a.committedAt;
}

// Internal candidate only: the task stays live. A future mixed-delete parent
// must recompute its full consent, unlink schedules, check remaining references
// and persist the archive and parent receipt in the SAME room transaction.
export function prepareStagedTaskKnowledgeRemoval(room,intent,scope,approval){
 try{
  if(!exact(approval,['now','evidenceDigest','confirmation'])||!positive(approval.now)||!hex(approval.evidenceDigest)||!hex(approval.confirmation))return deny('invalid-intent');
  const reviewed=inspectTaskKnowledgeEffects(room,intent,scope);
  if(reviewed.status!=='reviewed'||reviewed.evidenceDigest!==approval.evidenceDigest)return deny('stale-knowledge-review');
  const {taskKey,requestId,expectedRevision}=intent,{uid,roomId}=scope,{now,confirmation}=approval;
  const parentWrites=map(room.operations?.taskLifecycleWrites??{},uid);
  if(!parentWrites||own(parentWrites,requestId))return deny('request-id-reused');
  const before=room.shared.tasks[taskKey];
  if(now<before.createdAt||reviewed.collected.activity.some(e=>e.r.committedAt>now))return deny('invalid-clock');
  let next=room;
  if(reviewed.knowledge.length){
   const [{id,revision}]=reviewed.knowledge;
   const step=planStagedKnowledgeLifecycle(room,{kind:'unlink',requestId:knowledgeDeleteChildId(roomId,uid,requestId,id),taskKey,expectedTaskRevision:expectedRevision,knowledgeId:id,expectedKnowledgeRevision:revision},{uid,roomId,now});
   if(step.action!=='commit')return deny('unreviewed-knowledge');
   next=step.room;
  }
  const after=next.shared.tasks[taskKey];
  if(!positive(after.revision)||after.revision>=Number.MAX_SAFE_INTEGER)return deny('unreviewed-task');
  const ended=inspectTaskKnowledgeEffects(next,{...intent,expectedRevision:after.revision},scope);
  if(ended.status!=='reviewed'||ended.knowledge.length)return deny('unreviewed-knowledge');
  const collected=ended.collected;
  const archive=collected.activity.length?{version:1,authorUid:uid,requestId,expectedRevision,taskRevision:after.revision,committedAt:now,confirmation,history:[after.history[0],...collected.activity.map(e=>after.history[e.index])].map(h=>({...h})),chainDigest:archiveChainHash(collected)}:null;
  // The archive replaces the task in the parent transaction. Do not charge
  // both copies of its history against the durable room budget. This projected
  // state is only a necessary bound; the parent must still verify the actual
  // final candidate, including its new delete receipt and tombstone.
  if(archive){
   const remainingTasks={...next.shared.tasks};delete remainingTasks[taskKey];
   const projected={...next,shared:{...next.shared,tasks:remainingTasks},operations:{...next.operations,taskKnowledgeArchives:{...next.operations?.taskKnowledgeArchives,[taskKey]:archive}}};
   if(!matchesParentKnowledgeChild(archive,collected,roomId)||!inspectRoom(projected,taskKey))return deny('unreviewed-room');
  }
  return {action:'prepared',room:next,knowledge:reviewed.knowledge,evidenceDigest:reviewed.evidenceDigest,archive,archiveDigest:archive?archiveHash(roomId,taskKey,archive):null,allowedTaskReferencePaths:collected.allowedTaskReferencePaths};
 }catch{return deny('invalid-room-or-intent');}
}

// Historical-only proof. Never use the compact record to authorize a new task
// or a task mutation. The parent writer is not connected in this checkpoint.
function archivedTaskKnowledgeProof(room,taskKey,roomId){
 const shared=map(room,'shared'),operations=map(room,'operations');if(!shared||!operations)return null;
 const tasks=map(shared,'tasks'),archives=map(operations,'taskKnowledgeArchives'),taskWrites=map(operations,'taskLifecycleWrites'),taskTombstones=map(operations,'taskLifecycleTombstones');
 if(!tasks||!archives||!taskWrites||!taskTombstones||own(tasks,taskKey)||!own(archives,taskKey)||!own(taskTombstones,taskKey))return null;
 const a=archives[taskKey];
 if(!exact(a,archiveKeys)||a.version!==1||!safeKey(a.authorUid)||!safeKey(a.requestId)||!positive(a.expectedRevision)||!positive(a.taskRevision)||a.taskRevision>=Number.MAX_SAFE_INTEGER||![a.expectedRevision,a.expectedRevision+1].includes(a.taskRevision)||!positive(a.committedAt)||!hex(a.confirmation)||!hex(a.chainDigest)||!Array.isArray(a.history)||a.history.length<3||a.history.some(h=>!exact(h,['id','author','text','createdAt'])||!positive(h.createdAt)||h.createdAt>a.committedAt))return null;
 const parent=taskWrites[a.authorUid]?.[a.requestId],revision=a.taskRevision+1;
 if(!exact(parent,parentReceiptKeys)||parent.kind!=='delete'||parent.taskKey!==taskKey||parent.revision!==revision||taskTombstones[taskKey]!==revision||parent.authorUid!==a.authorUid||parent.committedAt!==a.committedAt||!hex(parent.unlinkReceiptDigest)||parent.digest!==hash(['task-lifecycle-delete-review-v2',roomId,a.authorUid,a.requestId,taskKey,a.expectedRevision,a.confirmation])||parent.knowledgeArchiveDigest!==archiveHash(roomId,taskKey,a))return null;
 const first=a.history[0],task={id:taskKey,revision:a.taskRevision,recurrence:'none',status:'未着手',createdAt:first.createdAt,createdBy:first.author,history:a.history};
 if(!ordinaryTaskProof(task,taskKey,taskWrites))return null;
 const collected=collectTaskKnowledgeProofs(room,taskKey,task,roomId,null);
 if(!collected||!collected.activity.length||collected.activity.length+1!==a.history.length||archiveChainHash(collected)!==a.chainDigest||!matchesParentKnowledgeChild(a,collected,roomId))return null;
 return collected;
}

// Internal parent replay verifier: no raw record or history is projected.
export function verifyStagedTaskKnowledgeArchive(room,taskKey,roomId){
 try{
  if(!record(room)||typeof taskKey!=='string'||!/^formalTask_[0-9a-f]{64}$/.test(taskKey)||!safeKey(roomId)||!inspectRoom(room,taskKey))return null;
  const proof=archivedTaskKnowledgeProof(room,taskKey,roomId);
  return proof?{allowedTaskReferencePaths:proof.allowedTaskReferencePaths}:null;
 }catch{return null;}
}

// On-demand editor projection for a single selected task. Reuse the strict
// live/historical proof and residual-reference checks; no write, receipt,
// private data or delete approval is returned. Action hints are not authority.
export function validStagedKnowledgeDetailIntent(intent){
 try{return exact(intent,['taskKey','expectedTaskRevision'])&&typeof intent.taskKey==='string'&&/^formalTask_[0-9a-f]{64}$/.test(intent.taskKey)&&positive(intent.expectedTaskRevision)&&intent.expectedTaskRevision<Number.MAX_SAFE_INTEGER;}catch{return false;}
}
export function projectStagedKnowledgeEditor(room,intent,scope){
 try{
  if(!validStagedKnowledgeDetailIntent(intent))return {status:'unreviewed'};
  const {taskKey,expectedTaskRevision}=intent;
  // The request ID is local to this read-only proof, never persisted or sent
  // as a deletion command; no confirmation from it is exposed to the caller.
  const result=inspectTaskKnowledgeEffects(room,{kind:'delete',requestId:'knowledgeDetail',taskKey,expectedRevision:expectedTaskRevision},scope);
  if(result.status!=='reviewed')return {status:result.status};
  const rows=room.shared.knowledge??{};
  const selected=result.knowledge[0];
  const knowledge=selected?{id:selected.id,revision:selected.revision,values:Object.fromEntries(contentKeys.map(key=>[key,rows[selected.id][key]]))}:null;
  const actions=knowledge?(knowledge.revision<MAX_LIVE_KNOWLEDGE_RECEIPTS?['edit','unlink']:['unlink']):Object.keys(rows).length<MAX_ROOM_KNOWLEDGE_ROWS?['create']:[];
  return {status:'ok',detail:{taskKey,taskRevision:expectedTaskRevision,knowledge,actions}};
 }catch{return {status:'unreviewed'};}
}
