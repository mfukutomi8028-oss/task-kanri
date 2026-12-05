// Isolated trusted room planner, not an HTTP endpoint or a client writer.
// trusted.uid must be derived from verified room authority by the caller.
// Only append and exact permutation of an already migrated private list.
import {createHash} from 'node:crypto';
import {record,own,safeKey,deny,resolvePersonalWriteScope} from './staged-personal-write-scope.mjs';
import {projectOwnStatusSettings} from './legacy-status-settings.mjs';
import {validStatusSettingsList,validStagedTaskTransitionStatus,stagedTaskDefaultStatuses} from './staged-status-settings-contract.mjs';
import {scanStagedRoom,admitStagedRoomWrite} from './staged-room-capacity.mjs';

const exact=(value,keys)=>record(value)&&Reflect.ownKeys(value).length===keys.length&&keys.every(key=>own(value,key));
const sameList=(a,b)=>a.length===b.length&&a.every((value,i)=>value===b[i]);
const ledger='personalStatusSettingsWrites';
const fields={add:['kind','requestId','baseline','status'],reorder:['kind','requestId','baseline','statuses']};

export function validPersonalStatusSettingsIntent(intent){
  try{
    if(!record(intent)||typeof intent.kind!=='string'||!own(fields,intent.kind)||!exact(intent,fields[intent.kind])||!safeKey(intent.requestId)||!validStatusSettingsList(intent.baseline))return false;
    if(intent.kind==='add')return validStagedTaskTransitionStatus(intent.status)&&!stagedTaskDefaultStatuses.includes(intent.status)&&validStatusSettingsList([...intent.baseline,intent.status]);
    return validStatusSettingsList(intent.statuses)&&intent.statuses.length===intent.baseline.length&&intent.statuses.every(status=>intent.baseline.includes(status));
  }catch{return false;}
}

export function planPersonalStatusSettingsWrite(room,intent,trusted){
  try{
    if(!record(room))return deny('room-unavailable');
    if(!validPersonalStatusSettingsIntent(intent)||!record(trusted)||!safeKey(trusted.uid)||!Number.isSafeInteger(trusted.now)||trusted.now<=0)return deny('invalid-intent');
    const {uid,now}=trusted,{kind,requestId,baseline}=intent;
    const scope=resolvePersonalWriteScope(room,uid,'statusSettings',ledger,'personalStatusSettingsTombstones');
    if(scope.action==='deny')return scope;
    if(scanStagedRoom(room).status!=='ok')return deny('unreviewed-room');
    const current=projectOwnStatusSettings(scope.records,uid);
    if(!current||Object.keys(scope.deleted).length)return deny('unreviewed-settings');
    const desired=kind==='add'?[...baseline,intent.status]:[...intent.statuses];
    const digest=createHash('sha256').update(JSON.stringify(['personal-status-settings-v1',uid,kind,baseline,desired])).digest('hex');
    if(own(scope.writes,requestId)){
      const receipt=scope.writes[requestId];
      if(!exact(receipt,['kind','authorUid','committedAt','digest'])||receipt.kind!==kind||receipt.authorUid!==uid||receipt.digest!==digest||!Number.isSafeInteger(receipt.committedAt)||receipt.committedAt<=0)return deny('request-id-reused');
      // A historical acknowledgement is not a command to restore the list.
      return {action:'replayed'};
    }
    if(!sameList(current.statuses,baseline))return deny('stale-settings');
    if(sameList(current.statuses,desired))return deny('no-change');
    const next={...room,personal:{...scope.personal,[uid]:{...scope.person,statusSettings:{ownerUid:uid,statuses:desired}}},operations:{...scope.operations,[ledger]:{...scope.allWrites,[uid]:{...scope.writes,[requestId]:{kind,authorUid:uid,committedAt:now,digest}}}}};
    if(!admitStagedRoomWrite(room,next,false))return deny('unreviewed-room');
    return {action:'commit',room:next};
  }catch{return deny('invalid-room-or-intent');}
}
