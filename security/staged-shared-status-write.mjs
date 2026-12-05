// Internal atomic candidate only. No HTTP route or database I/O. The trusted
// caller must apply the returned room as a single current-room transaction.
import {createHash} from 'node:crypto';
import {record,own,safeKey,deny} from './staged-personal-write-scope.mjs';
import {resolveStagedStatusSettingsScope} from './staged-status-settings-write.mjs';
import {maxSharedStatusAffected,parseStagedSharedStatusRetirement,resolveStagedSharedStatusActor,reviewStagedSharedStatusRetirement} from './staged-shared-status-review.mjs';
import {reviewStagedTaskStatusTransition} from './staged-task-status-transition.mjs';
import {admitStagedRoomWrite} from './staged-room-capacity.mjs';
import {buildStagedTaskStatusRow,stagedTaskHistoryId,stagedTaskStatusMessage,stagedTaskStatusReceiptDigest} from './staged-task-status-change.mjs';

const exact=(value,keys)=>record(value)&&Reflect.ownKeys(value).length===keys.length&&keys.every(key=>own(value,key));
const map=(parent,key)=>!own(parent,key)?{}:record(parent[key])?parent[key]:null;
const hex=value=>typeof value==='string'&&/^[0-9a-f]{64}$/.test(value);
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const childId=(roomId,uid,requestId,taskKey)=>'statusRetire_'+hash(['shared-status-child-v1',roomId,uid,requestId,taskKey]);
const parentDigest=(roomId,uid,intent,targetStatus)=>hash(['shared-status-write-v1',roomId,uid,intent.kind,intent.requestId,intent.baseline,intent.status,targetStatus,intent.confirmation]);
function parseWrite(intent){
  if(!record(intent)||!own(intent,'confirmation')||!hex(intent.confirmation))return null;
  const {confirmation,...plain}=intent;
  const parsed=parseStagedSharedStatusRetirement(plain);
  return parsed?{...parsed,plain}:null;
}
export function validStagedSharedStatusWriteIntent(intent){try{return parseWrite(intent)!==null;}catch{return false;}}
const receiptKeys=['kind','taskKey','revision','digest','authorUid','committedAt'];
const parentKeys=['kind','authorUid','committedAt','digest','count','effectsDigest'];
// Child receipts live in the existing historical task ledger; the new
// parent receipt has no raw task keys that would become live dependencies.
function relatedReceipts(writes,roomId,uid,requestId){
  return Object.entries(writes).filter(([id,row])=>record(row)&&typeof row.taskKey==='string'&&id===childId(roomId,uid,requestId,row.taskKey)).sort(([a],[b])=>a<b?-1:a>b?1:0);
}
const effectsDigest=entries=>hash(['shared-status-child-receipts-v1',entries.map(([id,r])=>[id,r.kind,r.taskKey,r.revision,r.digest,r.authorUid,r.committedAt])]);
function historicalChild(tasks,tombstones,id,receipt,uid,committedAt,source,target){
  if(!exact(receipt,receiptKeys)||receipt.kind!=='status'||receipt.authorUid!==uid||receipt.committedAt!==committedAt||!Number.isSafeInteger(receipt.revision)||receipt.revision<1||receipt.digest!==stagedTaskStatusReceiptDigest(receipt.taskKey,receipt.revision,target,''))return false;
  const key=receipt.taskKey;
  if(own(tombstones,key))return !own(tasks,key)&&Number.isSafeInteger(tombstones[key])&&tombstones[key]>receipt.revision;
  const row=own(tasks,key)?tasks[key]:null;
  if(!record(row)||own(row,'id')&&row.id!==key||!Number.isSafeInteger(row.revision)||row.revision<receipt.revision||!Array.isArray(row.history))return false;
  const matching=row.history.filter(entry=>record(entry)&&entry.id===stagedTaskHistoryId(uid,id));
  if(matching.length!==1||matching[0].createdAt!==committedAt||matching[0].text!==stagedTaskStatusMessage(source,target,'')||typeof matching[0].author!=='string'||!matching[0].author)return false;
  return row.revision>receipt.revision||(row.status===target&&row.completedAt===0&&row.completedMemo===''&&row.updatedBy===matching[0].author);
}
export function planStagedSharedStatusRetirement(room,intent,trusted){
  try{
    const parsed=parseWrite(intent);
    if(!parsed||!record(trusted)||!safeKey(trusted.uid)||!safeKey(trusted.roomId)||!Number.isSafeInteger(trusted.now)||trusted.now<=0)return deny('invalid-intent');
    if(!record(room))return deny('room-unavailable');
    const author=resolveStagedSharedStatusActor(room,trusted);
    if(!author)return deny('not-authorized');
    const {uid,roomId,now}=trusted,{kind,requestId}=intent;
    const scope=resolveStagedStatusSettingsScope(room,uid);
    if(scope.action==='deny')return scope;
    const shared=map(room,'shared'),tasks=shared&&map(shared,'tasks'),allTaskWrites=map(scope.operations,'taskLifecycleWrites'),tombstones=map(scope.operations,'taskLifecycleTombstones');
    const writes=allTaskWrites&&map(allTaskWrites,uid);
    if(!tasks||!writes||!tombstones)return deny('room-unavailable');
    const digest=parentDigest(roomId,uid,intent,parsed.targetStatus),priorChildren=relatedReceipts(writes,roomId,uid,requestId);
    if(own(scope.writes,requestId)){
      const marker=scope.writes[requestId];
      if(!exact(marker,parentKeys)||marker.kind!==kind||marker.authorUid!==uid||marker.digest!==digest||!Number.isSafeInteger(marker.committedAt)||marker.committedAt<=0||!Number.isSafeInteger(marker.count)||marker.count<1||marker.count>maxSharedStatusAffected||marker.count!==priorChildren.length||marker.effectsDigest!==effectsDigest(priorChildren)||!priorChildren.every(([id,r])=>historicalChild(tasks,tombstones,id,r,uid,marker.committedAt,intent.status,parsed.targetStatus)))return deny('request-id-reused');
      return {action:'replayed',count:marker.count};
    }
    if(priorChildren.length)return deny('request-id-reused');
    const review=reviewStagedSharedStatusRetirement(room,parsed.plain,trusted);
    if(review.status!=='ready')return deny(review.status==='forbidden'?'not-authorized':'stale-status-review');
    if(review.confirmation!==intent.confirmation)return deny('stale-status-review');
    const personal={...scope.personal,[uid]:{...scope.person,statusSettings:{ownerUid:uid,statuses:parsed.desired}}};
    // Use the desired own list to authorize the new label in the same
    // candidate, without changing the trusted source room or any peer list.
    const staged={...room,personal};
    const nextTasks={...tasks},nextWrites={...writes};
    for(const {taskKey,expectedRevision} of review.affected){
      const before=tasks[taskKey],id=childId(roomId,uid,requestId,taskKey);
      if(own(nextWrites,id)||before.history?.some(entry=>record(entry)&&entry.id===stagedTaskHistoryId(uid,id)))return deny('request-id-reused');
      if(own(tombstones,taskKey)||reviewStagedTaskStatusTransition(staged,uid,before.status,parsed.targetStatus))return deny('unreviewed-task');
      const after=buildStagedTaskStatusRow(before,{taskKey,expectedRevision,status:parsed.targetStatus,completedMemo:'',uid,requestId:id,author,now});
      if(!after)return deny('unreviewed-task');
      nextTasks[taskKey]=after;
      nextWrites[id]={kind:'status',taskKey,revision:after.revision,digest:stagedTaskStatusReceiptDigest(taskKey,after.revision,parsed.targetStatus,''),authorUid:uid,committedAt:now};
    }
    const children=relatedReceipts(nextWrites,roomId,uid,requestId);
    if(children.length!==review.count||!children.every(([id,r])=>historicalChild(nextTasks,tombstones,id,r,uid,now,intent.status,parsed.targetStatus)))return deny('unreviewed-task');
    const marker={kind,authorUid:uid,committedAt:now,digest,count:review.count,effectsDigest:effectsDigest(children)};
    const candidate={...staged,shared:{...shared,tasks:nextTasks},operations:{...scope.operations,taskLifecycleWrites:{...allTaskWrites,[uid]:nextWrites},personalStatusSettingsWrites:{...scope.allWrites,[uid]:{...scope.writes,[requestId]:marker}}}};
    if(!admitStagedRoomWrite(room,candidate,false))return deny('unreviewed-room');
    return {action:'commit',count:review.count,room:candidate};
  }catch{return deny('invalid-room-or-intent');}
}
