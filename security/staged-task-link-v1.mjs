// Trusted shared link writer. Keep both directions and the historical receipt
// in one room transaction; do not rewrite shared tasks or private collections.
import {createHash} from 'node:crypto';
import {record,own,safeKey,deny,isActiveApprovedIdentity} from './staged-personal-write-scope.mjs';
import {scanStagedRoom} from './staged-room-capacity.mjs';
import {validTaskLinkIntentV1,planTaskLinkGraphV1} from './task-link-wire-v1.mjs';
const map=(v,k)=>!own(v,k)?{}:record(v[k])?v[k]:null;
const stamp=v=>Number.isSafeInteger(v)&&v>0&&v<=8640000000000000;
const receipt=v=>record(v)&&Reflect.ownKeys(v).length===2&&own(v,'digest')&&own(v,'committedAt')&&typeof v.digest==='string'&&/^[0-9a-f]{64}$/.test(v.digest)&&stamp(v.committedAt);
export function planRoomTaskLinkV1(room,intent,trusted){
  try{
    if(!record(room))return deny('room-unavailable');
    if(!validTaskLinkIntentV1(intent)||!record(trusted)||!safeKey(trusted.uid)||!safeKey(trusted.roomId)||!stamp(trusted.now))return deny('invalid-intent');
    const {uid,roomId,now}=trusted,{kind,requestId,taskKey,peerKey,expectedRevision,expected,linked}=intent;
    const members=room.access?.members,identities=room.internal?.identities;
    if(!record(members)||!own(members,uid)||!['editor','admin'].includes(members[uid])||!record(identities)||!own(identities,uid)||!isActiveApprovedIdentity(identities[uid]))return deny('not-authorized');
    if(scanStagedRoom(room).status!=='ok')return deny('room-unavailable');
    const operations=map(room,'operations'),allWrites=operations&&map(operations,'taskLinkWrites'),writes=allWrites&&map(allWrites,uid);
    if(!writes)return deny('room-unavailable');
    const digest=createHash('sha256').update(JSON.stringify(['task-link-v1',roomId,uid,requestId,kind,taskKey,peerKey,expectedRevision,expected.forward,expected.reverse,linked])).digest('hex');
    const ack={taskKey,peerKey,requestId,kind,linked};
    if(own(writes,requestId))return receipt(writes[requestId])&&writes[requestId].digest===digest?{action:'replayed',...ack}:deny('request-id-reused');
    const workflow=planTaskLinkGraphV1(room,intent);if(!workflow)return deny('stale-or-unreviewed-link');
    const internal={...room.internal};if(Object.keys(workflow).length)internal.workflowV148Rest=workflow;else delete internal.workflowV148Rest;
    const candidate={...room,internal,operations:{...operations,taskLinkWrites:{...allWrites,[uid]:{...writes,[requestId]:{digest,committedAt:now}}}}};
    return scanStagedRoom(candidate).status==='ok'?{action:'commit',...ack,room:candidate}:deny('room-capacity');
  }catch{return deny('invalid-room-or-intent');}
}
