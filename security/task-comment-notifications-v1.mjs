// Trusted notification side-effect planner. Never resolves legacy authors by
// display name, never writes through a separate asynchronous notification path.
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {record,own,safeKey,isActiveApprovedIdentity} from './staged-personal-write-scope.mjs';
import {verifiedTaskCommentOwnerV1} from './task-comment-owner-v1.mjs';
import {parseTaskMentionNamesV1,taskMentionNameV1,taskMentionNameKeyV1,validTaskMentionOptionsV1} from './task-mention-wire-v1.mjs';
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const roles=new Set(['viewer','editor','admin']);
const writable=new Set(['editor','admin']);
const key=v=>typeof v==='string'&&v.length>0&&Buffer.byteLength(v,'utf8')<=768&&!/[.#$\/\[\]\u0000-\u001f\u007f]/.test(v)&&!['constructor','prototype','__proto__'].includes(v);
const stamp=v=>Number.isSafeInteger(v)&&v>0&&v<=8640000000000000;
const senderLabel=v=>typeof v==='string'&&v.length>0&&v.length<=64&&v===v.trim()&&!/[\u0000-\u001f\u007f\u2028\u2029\uD800-\uDFFF]/u.test(v);
const ok=(patch={})=>({status:'ok',patch});
const deny=reason=>({status:'deny',reason});
const map=(parent,k)=>!own(parent,k)?{}:record(parent[k])?parent[k]:null;
function directory(room,uid){
  const members=room?.access?.members,identities=room?.internal?.identities;
  if(!record(members)||!record(identities)||!safeKey(uid)||!own(members,uid)||!writable.has(members[uid])||!own(identities,uid)||!isActiveApprovedIdentity(identities[uid])||!senderLabel(identities[uid].displayName))return null;
  const counts=new Map(),byName=new Map(),active=new Map();
  // Even a suspended or unapproved duplicate makes a display name ambiguous.
  for(const profile of Object.values(identities))if(record(profile)&&taskMentionNameV1(profile.displayName)){
    const name=taskMentionNameKeyV1(profile.displayName);counts.set(name,(counts.get(name)??0)+1);
  }
  for(const [member,role] of Object.entries(members)){
    if(!safeKey(member)||!roles.has(role)||!own(identities,member)||!isActiveApprovedIdentity(identities[member]))continue;
    const name=identities[member].displayName;
    if(!taskMentionNameV1(name)||counts.get(taskMentionNameKeyV1(name))!==1)continue;
    byName.set(name,member);active.set(member,name);
  }
  return {byName,active,author:identities[uid].displayName};
}
export function projectTaskMentionOptionsV1(room,uid){
  const d=directory(room,uid);if(!d)return null;
  const options={names:[...d.active].filter(([member])=>member!==uid).map(([,name])=>name).sort()};
  return validTaskMentionOptionsV1(options)?options:null;
}
const labels={mention:'メンション',reply:'返信',reaction:'リアクション',comment:'コメント'};
export function planTaskCommentNotificationsV1(room,{uid,roomId,taskKey,requestId,now,activity}={}){
  try{
    if(!record(room)||!safeKey(roomId)||!safeKey(requestId)||!key(taskKey)||!stamp(now)||!record(activity))return deny('invalid-notification');
    const post=activity.kind==='comment-add',reply=activity.kind==='comment-reply',reaction=activity.kind==='comment-reaction-set'&&activity.enabled===true;
    if(!post&&!reply&&!reaction)return ok();
    const d=directory(room,uid),tasks=room.shared?.tasks;
    if(!d||!record(tasks)||!own(tasks,taskKey)||!record(tasks[taskKey]))return deny('notification-scope');
    const task=tasks[taskKey],author=d.author,recipients=new Map();
    if(typeof task.title!=='string'||!task.title.trim())return deny('notification-task');
    if(post){const assigned=d.byName.get(task.assignee);if(assigned&&assigned!==uid)recipients.set(assigned,'comment');}
    if(post||reply){
      const names=parseTaskMentionNamesV1(activity.text);
      if(names===null)return deny('invalid-mentions');
      for(const name of names){
        const member=d.byName.get(name);if(!member)return deny('unreviewed-mention');
        if(member!==uid)recipients.set(member,'mention');
      }
    }
    if(reply||reaction){
      const id=reply?activity.replyTo:activity.commentId,original=Array.isArray(task.comments)?task.comments.find(c=>c?.id===id):null,member=original?.authorUid;
      if(member!==uid&&d.active.has(member)&&verifiedTaskCommentOwnerV1(room,{uid:member,roomId,taskKey,comment:original}))recipients.set(member,reply?'reply':'reaction');
    }
    if(!recipients.size)return ok();
    const personal=map(room,'personal');if(!personal)return deny('notification-store');
    let next=null;
    for(const [recipient,type] of recipients){
      const person=map(personal,recipient),inbox=person&&map(person,'inbox');if(!inbox)return deny('notification-store');
      const id='taskNotice_'+hash([roomId,uid,taskKey,requestId,recipient]);
      // Do not copy comment text into notifications: the current task remains
      // the only authoritative source, including edits and logical deletion.
      const title=(labels[type]+'：'+task.title.trim()).slice(0,120).replace(/[\uD800-\uDBFF]$/u,'');
      const item={id,ownerUid:recipient,roomId,taskId:taskKey,type,title,body:'対象タスクをご確認ください。',actor:author,createdAt:now,readAt:0};
      if(own(inbox,id)){
        const existing=inbox[id];
        if(!record(existing)||!Number.isSafeInteger(existing.readAt)||existing.readAt<0||!isDeepStrictEqual({...existing,readAt:0},item))return deny('notification-collision');
        continue;
      }
      if(Object.keys(inbox).length>=500)return deny('notification-capacity');
      if(!next)next={...personal};
      next[recipient]={...person,inbox:{...inbox,[id]:item}};
    }
    return next?ok({personal:next}):ok();
  }catch{return deny('invalid-notification-store');}
}
