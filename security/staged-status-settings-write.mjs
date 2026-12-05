// Isolated trusted room planner, not an HTTP endpoint or a client writer.
// trusted.uid must be derived from verified room authority by the caller.
// Existing public write path permits append/permutation only. The separately
// exported retirement candidate is internal-only until transport review.
import {createHash} from 'node:crypto';
import {record,own,safeKey,deny,resolvePersonalWriteScope} from './staged-personal-write-scope.mjs';
import {projectOwnStatusSettings} from './legacy-status-settings.mjs';
import {validPersonalStatusSettingsIntent,validStatusSettingsList,validStagedTaskTransitionStatus,stagedTaskDefaultStatuses,sameStagedTaskStatus} from './staged-status-settings-contract.mjs';
export {validPersonalStatusSettingsIntent} from './staged-status-settings-contract.mjs';
import {scanStagedRoom,admitStagedRoomWrite} from './staged-room-capacity.mjs';

const exact=(value,keys)=>record(value)&&Reflect.ownKeys(value).length===keys.length&&keys.every(key=>own(value,key));
const sameList=(a,b)=>a.length===b.length&&a.every((value,i)=>value===b[i]);
const ledger='personalStatusSettingsWrites';

// Do not add these commands to the existing browser/HTTP allowlist yet.
const custom=value=>validStagedTaskTransitionStatus(value)&&!stagedTaskDefaultStatuses.includes(value);
function retirementList(intent){
  if(!record(intent)||!['rename','delete'].includes(intent.kind)||!exact(intent,intent.kind==='rename'?['kind','requestId','baseline','status','nextStatus']:['kind','requestId','baseline','status'])||!safeKey(intent.requestId)||!validStatusSettingsList(intent.baseline)||!custom(intent.status)||!intent.baseline.includes(intent.status))return null;
  if(intent.kind==='rename'&&(!custom(intent.nextStatus)||intent.baseline.some(value=>sameStagedTaskStatus(value,intent.nextStatus))))return null;
  const desired=intent.kind==='rename'?intent.baseline.map(value=>value===intent.status?intent.nextStatus:value):intent.baseline.filter(value=>value!==intent.status);
  return validStatusSettingsList(desired)?desired:null;
}
function settingsScope(room,uid){
  const scope=resolvePersonalWriteScope(room,uid,'statusSettings',ledger,'personalStatusSettingsTombstones');
  if(scope.action==='deny')return scope;
  if(scanStagedRoom(room).status!=='ok')return deny('unreviewed-room');
  const current=projectOwnStatusSettings(scope.records,uid);
  if(!current||Object.keys(scope.deleted).length)return deny('unreviewed-settings');
  return {...scope,current};
}
// Internal aggregate review, not an authorization lease. Check every live
// task (not the 500-row board projection) and conservatively flag exact or
// normalized whole-string/key matches elsewhere in shared data. Archived
// meta, private lists, free-text history and operation receipts are never
// rewritten. This does not prove semantics of arbitrary encoded extensions.
function inspectSharedStatusImpact(room,status){
  const shared=own(room,'shared')?room.shared:{};
  if(!record(shared))return {status:'unreviewed'};
  const tasks=own(shared,'tasks')?shared.tasks:{};
  if(!record(tasks))return {status:'unreviewed'};
  let exactTasks=0,aliasTasks=0;
  const matches=value=>typeof value==='string'&&sameStagedTaskStatus(value,status);
  for(const task of Object.values(tasks)){
    if(!record(task)||!own(task,'status')||typeof task.status!=='string')return {status:'unreviewed'};
    if(task.status===status)exactTasks++;
    else if(matches(task.status))aliasTasks++;
    else if(!validStagedTaskTransitionStatus(task.status))return {status:'unreviewed'};
  }
  const scanned=scanStagedRoom(shared,(value,path)=>!(path.length===3&&path[0]==='tasks'&&path[2]==='status')&&matches(value));
  if(scanned.status!=='ok')return {status:'unreviewed'};
  return {status:exactTasks||aliasTasks||scanned.found?'shared-review-required':'eligible',exactTasks,aliasTasks,otherSharedReference:scanned.found};
}
export function reviewPersonalStatusSettingsRetirement(room,intent,trusted){
  try{
    if(!retirementList(intent)||!record(trusted)||!safeKey(trusted.uid))return {status:'invalid-request'};
    const scope=settingsScope(room,trusted.uid);
    if(scope.action==='deny')return {status:scope.reason==='not-authorized'?'forbidden':scope.reason==='unreviewed-settings'?'conflict':'unreviewed'};
    if(!sameList(scope.current.statuses,intent.baseline))return {status:'conflict'};
    return inspectSharedStatusImpact(room,intent.status);
  }catch{return {status:'unreviewed'};}
}
export function planPersonalStatusSettingsWrite(room,intent,trusted){
  return planStatusSettingsWrite(room,intent,trusted,false);
}
export function planReviewedPersonalStatusSettingsRetirement(room,intent,trusted){
  return planStatusSettingsWrite(room,intent,trusted,true);
}
function planStatusSettingsWrite(room,intent,trusted,retirement){
  try{
    if(!record(room))return deny('room-unavailable');
    const retired=retirement?retirementList(intent):null;
    if(!(retirement?retired:validPersonalStatusSettingsIntent(intent))||!record(trusted)||!safeKey(trusted.uid)||!Number.isSafeInteger(trusted.now)||trusted.now<=0)return deny('invalid-intent');
    const {uid,now}=trusted,{kind,requestId,baseline}=intent;
    const scope=settingsScope(room,uid);
    if(scope.action==='deny')return scope;
    const {current}=scope;
    const desired=retirement?retired:kind==='add'?[...baseline,intent.status]:[...intent.statuses];
    const digest=createHash('sha256').update(JSON.stringify(['personal-status-settings-v1',uid,kind,baseline,desired])).digest('hex');
    if(own(scope.writes,requestId)){
      const receipt=scope.writes[requestId];
      if(!exact(receipt,['kind','authorUid','committedAt','digest'])||receipt.kind!==kind||receipt.authorUid!==uid||receipt.digest!==digest||!Number.isSafeInteger(receipt.committedAt)||receipt.committedAt<=0)return deny('request-id-reused');
      // A historical acknowledgement is not a command to restore the list.
      return {action:'replayed'};
    }
    if(!sameList(current.statuses,baseline))return deny('stale-settings');
    if(sameList(current.statuses,desired))return deny('no-change');
    if(retirement){
      const impact=inspectSharedStatusImpact(room,intent.status);
      if(impact.status!=='eligible')return deny(impact.status==='shared-review-required'?'shared-status-in-use':'unreviewed-shared-status');
    }
    const next={...room,personal:{...scope.personal,[uid]:{...scope.person,statusSettings:{ownerUid:uid,statuses:desired}}},operations:{...scope.operations,[ledger]:{...scope.allWrites,[uid]:{...scope.writes,[requestId]:{kind,authorUid:uid,committedAt:now,digest}}}}};
    if(!admitStagedRoomWrite(room,next,false))return deny('unreviewed-room');
    return {action:'commit',room:next};
  }catch{return deny('invalid-room-or-intent');}
}
