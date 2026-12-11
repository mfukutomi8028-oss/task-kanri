// Compose the existing ordinary creation and related-link planners inside
// one trusted room transaction. Only the final candidate can be committed.
import {createHash} from 'node:crypto';
import {record,own,safeKey,deny,isActiveApprovedIdentity} from './staged-personal-write-scope.mjs';
import {scanStagedRoom} from './staged-room-capacity.mjs';
import {planRoomTaskLinkV1} from './staged-task-link-v1.mjs';
import {taskCreationFieldsV1,normalizedTaskCreationValuesV1} from './task-creation-fields-v1.mjs';
import {validTaskFollowupIntentV1} from './task-followup-wire-v1.mjs';
const map=(v,k)=>record(v)?!own(v,k)?{}:record(v[k])?v[k]:null:null;
const stamp=v=>Number.isSafeInteger(v)&&v>0&&v<=8640000000000000;
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const receipt=(v,digest)=>record(v)&&Reflect.ownKeys(v).length===2&&own(v,'digest')&&own(v,'committedAt')&&v.digest===digest&&stamp(v.committedAt);
export function planRoomTaskFollowupV1(room,intent,trusted,createDetailed){
  try{
    if(!record(room))return deny('room-unavailable');
    if(!validTaskFollowupIntentV1(intent)||!record(trusted)||!safeKey(trusted.uid)||!safeKey(trusted.roomId)||!stamp(trusted.now)||typeof createDetailed!=='function')return deny('invalid-intent');
    const {uid,roomId,now}=trusted,{requestId,sourceTaskKey,expectedSourceRevision}=intent;
    const members=room.access?.members,identities=room.internal?.identities;
    if(!record(members)||!own(members,uid)||!['editor','admin'].includes(members[uid])||!record(identities)||!own(identities,uid)||!isActiveApprovedIdentity(identities[uid]))return deny('not-authorized');
    if(scanStagedRoom(room).status!=='ok')return deny('room-unavailable');
    const operations=map(room,'operations'),all=operations&&map(operations,'taskFollowupWrites'),writes=all&&map(all,uid);
    if(!writes)return deny('room-unavailable');
    const taskKey='formalTask_'+hash([uid,requestId]),ack={taskKey,sourceTaskKey,revision:1};
    if(taskKey===sourceTaskKey)return deny('invalid-intent');
    const normalized=normalizedTaskCreationValuesV1(intent.values);
    const digest=hash(['task-followup-v1',roomId,uid,requestId,sourceTaskKey,expectedSourceRevision,...taskCreationFieldsV1.map(k=>normalized[k])]);
    const creation={kind:'create',requestId,values:intent.values};
    const link={kind:'related',requestId:'followLink_'+hash([roomId,uid,requestId]),taskKey,peerKey:sourceTaskKey,expectedRevision:1,expected:{forward:false,reverse:false},linked:true};
    // Verify both historical receipts through the original planners. Later
    // edits/deletions are legitimate; a replay never repairs or recreates data.
    function paired(state,time){
      const create=state.operations?.taskLifecycleWrites?.[uid]?.[requestId],related=state.operations?.taskLinkWrites?.[uid]?.[link.requestId];
      return create?.kind==='create'&&create.taskKey===taskKey&&create.authorUid===uid&&create.revision===1&&create.committedAt===time&&related?.committedAt===time;
    }
    if(own(writes,requestId)){
      const marker=writes[requestId];
      if(!receipt(marker,digest)||!paired(room,marker.committedAt))return deny('request-id-reused');
      const created=createDetailed(room,creation,trusted),related=planRoomTaskLinkV1(room,link,trusted);
      return created.action==='replayed'&&created.taskKey===taskKey&&created.revision===1&&related.action==='replayed'?{action:'replayed',...ack}:deny('request-id-reused');
    }
    const tasks=map(room.shared,'tasks'),source=tasks&&own(tasks,sourceTaskKey)?tasks[sourceTaskKey]:null;
    if(!record(source)||source.revision!==expectedSourceRevision||own(source,'id')&&source.id!==sourceTaskKey)return deny('stale-or-missing-task');
    const created=createDetailed(room,creation,trusted);
    if(created.action!=='commit')return created.action==='deny'?created:deny('request-id-reused');
    if(created.taskKey!==taskKey||created.revision!==1||!record(created.room)||created.room.shared?.tasks?.[taskKey]?.revision!==1)return deny('room-unavailable');
    const related=planRoomTaskLinkV1(created.room,link,trusted);
    if(related.action!=='commit')return related.action==='deny'?related:deny('request-id-reused');
    if(!paired(related.room,now))return deny('room-unavailable');
    const candidate={...related.room,operations:{...related.room.operations,taskFollowupWrites:{...all,[uid]:{...writes,[requestId]:{digest,committedAt:now}}}}};
    return scanStagedRoom(candidate).status==='ok'?{action:'commit',...ack,room:candidate}:deny('room-capacity');
  }catch{return deny('invalid-room-or-intent');}
}
