// Trusted, ordinary-task activity planner. No client identity or direct DB write.
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {verifiedTaskCommentOwnerV1} from './task-comment-owner-v1.mjs';
import {planTaskCommentNotificationsV1} from './task-comment-notifications-v1.mjs';
import {record,own,safeKey,deny,isActiveApprovedIdentity} from './staged-personal-write-scope.mjs';
import {inspectTaskEditContractV577} from './staged-task-edit-contract-v577.mjs';
import {projectStagedTaskLifecycleStatus} from './staged-task-lifecycle.mjs';
import {projectTaskCollectionsV1} from './task-collection-fields-v1.mjs';
import {validTaskActivityCommandV1,buildTaskActivityPatchV1,isTaskCommentMutationV1,canonicalTaskCommentMutationV1,buildTaskCommentMutationV1,projectTaskCommentPreviewV1} from './task-activity-v1.mjs';
import {scanStagedRoom} from './staged-room-capacity.mjs';
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const map=(parent,key)=>!own(parent,key)?{}:record(parent[key])?parent[key]:null;
const label=v=>typeof v==='string'&&v.length>0&&v.length<=64&&v===v.trim()&&!/[\u0000-\u001f\u007f\u2028\u2029\uD800-\uDFFF]/u.test(v);
const stamp=v=>Number.isSafeInteger(v)&&v>0&&v<=8640000000000000;
const historyText=(row,activity,commentId)=>{
  if(activity.kind==='comment-add')return activity.type+'\u3092\u8ffd\u52a0\u3057\u307e\u3057\u305f\u3002';
  if(activity.kind==='comment-reply')return activity.type+'\u3067\u8fd4\u4fe1\u3057\u307e\u3057\u305f\u3002';
  const item=projectTaskCollectionsV1(row)?.checklist.find(value=>value.id===activity.itemId);
  return item&&item.done===activity.done?'\u30c1\u30a7\u30c3\u30af\u30ea\u30b9\u30c8\u300c'+item.text+'\u300d\u3092'+(activity.done?'\u5b8c\u4e86':'\u672a\u5b8c\u4e86')+'\u306b\u3057\u307e\u3057\u305f\u3002':null;
};
export function planRoomTaskActivityV1(room,intent,trusted){
  try{
    if(!validTaskActivityCommandV1(intent)||!record(trusted)||!safeKey(trusted.uid)||!safeKey(trusted.roomId)||!stamp(trusted.now))return deny('invalid-intent');
    if(!record(room)||scanStagedRoom(room).status!=='ok')return deny('room-unavailable');
    const {uid,roomId,now}=trusted,{taskKey,requestId,expectedRevision,activity}=intent;
    const members=room.access?.members,identities=room.internal?.identities;
    if(!record(members)||!own(members,uid)||!['editor','admin'].includes(members[uid])||!record(identities)||!own(identities,uid)||!isActiveApprovedIdentity(identities[uid])||!label(identities[uid].displayName))return deny('not-authorized');
    const author=identities[uid].displayName,shared=room.shared;
    if(!record(shared)||!record(shared.tasks)||!own(shared.tasks,taskKey))return deny('stale-or-missing-task');
    const tasks=shared.tasks,before=tasks[taskKey],operations=map(room,'operations'),allEdits=operations&&map(operations,'taskEdits'),edits=allEdits&&map(allEdits,uid);
    if(!edits)return deny('room-unavailable');
    if(!record(before)||projectStagedTaskLifecycleStatus(before,taskKey,tasks,{includeCustom:true})===null)return deny('unreviewed-task');
    const revision=expectedRevision+1;
    const mutation=isTaskCommentMutationV1(activity),canonical=mutation?canonicalTaskCommentMutationV1(activity):null;
    const original=mutation&&Array.isArray(before.comments)?before.comments.find(comment=>comment?.id===activity.commentId):null;
    const owns=mutation&&activity.kind!=='comment-reaction-set'&&verifiedTaskCommentOwnerV1(room,{uid,roomId,taskKey,comment:original});
    if(mutation&&(!original||activity.kind!=='comment-reaction-set'&&!owns))return deny('not-authorized');
    const digest=mutation?hash(['task-comment-mutation-v1',roomId,uid,taskKey,expectedRevision,canonical]):hash(['task-activity-v1',roomId,uid,taskKey,expectedRevision,activity.kind,...(activity.kind==='checklist-set'?[activity.itemId,activity.done]:[activity.type,activity.text.trim(),...(activity.kind==='comment-reply'?[activity.replyTo]:[])])]);
    const eventId='taskActivity_'+hash([roomId,uid,taskKey,requestId]),commentId='taskComment_'+hash([roomId,uid,taskKey,requestId]);
    if(own(edits,requestId)){
      const previous=edits[requestId];
      if(!record(previous)||Reflect.ownKeys(previous).length!==5||previous.digest!==digest||previous.taskKey!==taskKey||previous.revision!==revision||previous.authorUid!==uid||!stamp(previous.committedAt)||before.revision<revision)return deny('request-id-reused');
      const events=Array.isArray(before.history)?before.history.filter(item=>item?.id===eventId):[];
      const event=events[0];
      if(events.length!==1||!record(event)||!label(event.author)||event.createdAt!==previous.committedAt||typeof event.text!=='string'||!event.text)return deny('request-id-reused');
      if(activity.kind==='comment-add'||activity.kind==='comment-reply'){
        const comments=Array.isArray(before.comments)?before.comments.filter(item=>item?.id===commentId):[];
        const saved=comments[0];
        if(comments.length!==1||!record(saved)||saved.author!==event.author||saved.createdAt!==previous.committedAt||saved.type!==activity.type||saved.text!==activity.text.trim()||(own(saved,'authorUid')&&saved.authorUid!==uid)||(activity.kind==='comment-reply'&&(saved.authorUid!==uid||saved.replyTo!==activity.replyTo))||(activity.kind==='comment-add'&&own(saved,'replyTo'))||event.text!==historyText(before,activity,commentId))return deny('request-id-reused');
      }
      if(mutation&&(!isDeepStrictEqual(event.commentMutationV1,{actorUid:uid,revision,activity:canonical})||!projectTaskCommentPreviewV1(before,false)))return deny('request-id-reused');
      if(before.revision===revision&&(before.updatedBy!==event.author||!stamp(before.updatedAt)||before.updatedAt<previous.committedAt||!mutation&&event.text!==historyText(before,activity,commentId)))return deny('request-id-reused');
      return {action:'replayed',taskKey,revision,room};
    }
    if(before.revision!==expectedRevision)return deny('stale-or-missing-task');
    if(own(before,'history')&&!Array.isArray(before.history)||(before.history??[]).some(item=>item?.id===eventId))return deny('unreviewed-history');
    const change=mutation?buildTaskCommentMutationV1(before,activity,{author,uid,now,eventId,revision,owns}):buildTaskActivityPatchV1(before,activity,{author,uid,now,commentId});
    if(!change)return deny('unreviewed-task-activity');
    const {patch,message}=change,changeLabel=mutation?message:activity.kind==='checklist-set'?'\u30c1\u30a7\u30c3\u30af\u30ea\u30b9\u30c8\u66f4\u65b0':activity.type+(activity.kind==='comment-reply'?'\u8fd4\u4fe1':'\u8ffd\u52a0');
    const after={...before,...patch,revision,updatedBy:author,updatedAt:Math.max(now,stamp(before.updatedAt)?before.updatedAt:0),history:[...(before.history??[]),mutation?change.event:{id:eventId,author,text:message,createdAt:now}],lastChange:{label:changeLabel,summary:message.slice(0,140),details:[message],historyText:message}};
    if(!inspectTaskEditContractV577(before,after,{taskKey,expectedRevision}).candidateCompatible)return deny('unreviewed-task');
    // Notification routing and the task mutation share the same atomic room commit.
    // Historical retries above never re-resolve names or reset an inbox entry.
    const notices=planTaskCommentNotificationsV1(room,{uid,roomId,taskKey,requestId,now,activity});
    if(notices.status!=='ok')return deny(notices.reason);
    const candidate={...room,...notices.patch,shared:{...shared,tasks:{...tasks,[taskKey]:after}},operations:{...operations,taskEdits:{...allEdits,[uid]:{...edits,[requestId]:{taskKey,revision,digest,authorUid:uid,committedAt:now}}}}};
    if(scanStagedRoom(candidate).status!=='ok')return deny('room-capacity');
    return {action:'commit',taskKey,revision,room:candidate};
  }catch{return deny('invalid-room-or-intent');}
}
