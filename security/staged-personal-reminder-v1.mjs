// Trusted room transaction candidate. Preserve the migrated personal reminder
// owner and original record shape; only a verified UID may edit its own leaf.
import {createHash} from 'node:crypto';
import {record,own,safeKey,deny,resolvePersonalWriteScope} from './staged-personal-write-scope.mjs';
import {scanStagedRoom} from './staged-room-capacity.mjs';
import {validPersonalReminderIntentV1,projectPersonalReminderBaselineV1,canSetPersonalReminderForTaskV1,isCompletedPersonalReminderTaskV1} from './personal-reminder-wire-v1.mjs';
const maxStamp=8640000000000000;
const stamp=v=>Number.isSafeInteger(v)&&v>0&&v<=maxStamp;
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const tuple=v=>v===null?null:[v.at,v.note,v.updatedAt];
const receipt=v=>record(v)&&Reflect.ownKeys(v).length===2&&own(v,'digest')&&own(v,'committedAt')&&typeof v.digest==='string'&&/^[0-9a-f]{64}$/.test(v.digest)&&stamp(v.committedAt);
const sharedTask=(room,id)=>{const tasks=room.shared?.tasks;return record(tasks)&&own(tasks,id)?tasks[id]:null;};
const activeTask=(room,id)=>canSetPersonalReminderForTaskV1(sharedTask(room,id),id);
export function planPersonalReminderWriteV1(room,intent,trusted){
  try{
    if(!validPersonalReminderIntentV1(intent)||!record(trusted)||!safeKey(trusted.uid)||!safeKey(trusted.roomId)||!stamp(trusted.now))return deny('invalid-intent');
    if(!record(room)||scanStagedRoom(room).status!=='ok')return deny('room-unavailable');
    const {uid,roomId,now}=trusted,{kind,requestId,taskKey,expected}=intent,cleared=kind!=='reminder-set',automatic=kind==='reminder-completed-clear';
    const scope=resolvePersonalWriteScope(room,uid,'reminders','reminderWrites','deletedReminders');
    if(scope.action==='deny')return scope;
    const {personal,operations,person,allWrites,writes,records}=scope;
    const digest=hash(['personal-reminder-v1',roomId,uid,requestId,kind,taskKey,tuple(expected),automatic?[intent.expectedTaskRevision]:cleared?null:[intent.at,intent.note]]),ack={taskKey,requestId,cleared};
    if(own(writes,requestId))return receipt(writes[requestId])&&writes[requestId].digest===digest?{action:'replayed',...ack}:deny('request-id-reused');
    const exists=own(records,taskKey),before=exists?records[taskKey]:null,current=exists?projectPersonalReminderBaselineV1(before,taskKey,trusted):null;
    if(Object.keys(records).length>500||exists&&!current||JSON.stringify(tuple(current))!==JSON.stringify(tuple(expected)))return deny('stale-or-unreviewed-reminder');
    if(cleared&&!exists||!cleared&&(!activeTask(room,taskKey)||intent.at<=now+30000||!exists&&Object.keys(records).length>=500))return deny('invalid-update');
    if(automatic){const task=sharedTask(room,taskKey);if(!isCompletedPersonalReminderTaskV1(task,taskKey)||task.revision!==intent.expectedTaskRevision)return deny('stale-or-unreviewed-task');}
    // Keep the legacy updatedAt monotonic even if a reminder is cleared and
    // recreated within the same clock tick. Receipts never store raw task IDs.
    let latest=current?.updatedAt??0;
    for(const prior of Object.values(writes)){if(!receipt(prior))return deny('room-unavailable');latest=Math.max(latest,prior.committedAt);}
    const committedAt=Math.max(now,latest+1);
    if(!stamp(committedAt))return deny('room-unavailable');
    const nextRecords={...records};
    if(cleared)delete nextRecords[taskKey];else nextRecords[taskKey]={...before,at:intent.at,note:intent.note,updatedAt:committedAt};
    const nextPerson={...person};if(Object.keys(nextRecords).length)nextPerson.reminders=nextRecords;else delete nextPerson.reminders;
    const nextPersonal={...personal};if(Object.keys(nextPerson).length)nextPersonal[uid]=nextPerson;else delete nextPersonal[uid];
    const candidate={...room,operations:{...operations,reminderWrites:{...allWrites,[uid]:{...writes,[requestId]:{digest,committedAt}}}}};
    if(Object.keys(nextPersonal).length)candidate.personal=nextPersonal;else delete candidate.personal;
    return scanStagedRoom(candidate).status==='ok'?{action:'commit',...ack,room:candidate}:deny('room-capacity');
  }catch{return deny('invalid-room-or-intent');}
}
