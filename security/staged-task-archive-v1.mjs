// Manual archive / restore changes only the migrated workflow sidecar.
// Keep task revisions, history, links and recurrence proofs untouched.
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {record,own,safeKey,deny,isActiveApprovedIdentity} from './staged-personal-write-scope.mjs';
import {scanStagedRoom} from './staged-room-capacity.mjs';
import {validTaskArchiveIntentV1,validTaskArchiveMarkerV1,readTaskArchiveStateV1} from './task-archive-wire-v1.mjs';
const map=(v,k)=>!own(v,k)?{}:record(v[k])?v[k]:null;
const exact=(v,keys)=>record(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>own(v,k));
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const markerTuple=v=>v===null?null:[v.archivedAt,v.archivedBy,v.reason];
export function planRoomTaskArchiveV1(room,intent,trusted){
  try{
    if(!record(room))return deny('room-unavailable');
    if(!validTaskArchiveIntentV1(intent)||!record(trusted)||!safeKey(trusted.uid)||!safeKey(trusted.roomId)||!Number.isSafeInteger(trusted.now)||trusted.now<=0||trusted.now>8640000000000000)return deny('invalid-intent');
    const {uid,roomId,now}=trusted,{kind,requestId,taskKey,expectedRevision,expectedArchive}=intent;
    const members=room.access?.members,identities=room.internal?.identities;
    if(!record(members)||!own(members,uid)||!['editor','admin'].includes(members[uid])||!record(identities)||!own(identities,uid)||!isActiveApprovedIdentity(identities[uid]))return deny('not-authorized');
    if(scanStagedRoom(room).status!=='ok')return deny('unreviewed-room');
    const internal=room.internal,workflow=map(internal,'workflowV152Rest'),shared=map(room,'shared'),operations=map(room,'operations');
    const tasks=shared&&map(shared,'tasks'),allWrites=operations&&map(operations,'taskArchiveWrites'),writes=allWrites&&map(allWrites,uid);
    const state=workflow&&readTaskArchiveStateV1(workflow);
    if(!tasks||Object.keys(tasks).length>500||!writes||!state)return deny('unreviewed-room');
    const {archives,duplicates}=state,archived=kind==='task-archive',ack={taskKey,revision:expectedRevision,archived};
    const digest=hash(['task-archive-v1',roomId,uid,requestId,kind,taskKey,expectedRevision,markerTuple(expectedArchive)]);
    if(own(writes,requestId)){
      const prior=writes[requestId];
      return exact(prior,['digest','committedAt'])&&prior.digest===digest&&Number.isSafeInteger(prior.committedAt)&&prior.committedAt>0?{action:'replayed',...ack}:deny('request-id-reused');
    }
    const task=own(tasks,taskKey)?tasks[taskKey]:null;
    const current=own(archives,taskKey)?archives[taskKey]:null;
    if(!record(task)||own(task,'id')&&task.id!==taskKey||task.revision!==expectedRevision||own(duplicates,taskKey)||!isDeepStrictEqual(markerTuple(current),markerTuple(expectedArchive))||archived&&task.status!=='\u5b8c\u4e86')return deny('stale-or-unreviewed-task');
    const next={...archives};
    if(archived){
      const name=identities[uid].displayName,marker={archivedAt:now,archivedBy:name,reason:'manual'};
      if(!validTaskArchiveMarkerV1(marker)||!name.trim()||Object.keys(archives).length>=500)return deny('unreviewed-archive');
      next[taskKey]=marker;
    }else delete next[taskKey];
    const nextWorkflow={...workflow};if(Object.keys(next).length)nextWorkflow.archives=next;else delete nextWorkflow.archives;
    const nextInternal={...internal};if(Object.keys(nextWorkflow).length)nextInternal.workflowV152Rest=nextWorkflow;else delete nextInternal.workflowV152Rest;
    const candidate={...room,internal:nextInternal,operations:{...operations,taskArchiveWrites:{...allWrites,[uid]:{...writes,[requestId]:{digest,committedAt:now}}}}};
    return scanStagedRoom(candidate).status==='ok'?{action:'commit',...ack,room:candidate}:deny('unreviewed-room');
  }catch{return deny('invalid-room-or-intent');}
}
