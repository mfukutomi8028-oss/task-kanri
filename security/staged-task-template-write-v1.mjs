// Shared presets are managed by approved admins, independently of assignment
// metadata revisions. No task, account, or identity is created by this planner.
import {createHash} from 'node:crypto';
import {record,own,safeKey,deny,isActiveApprovedIdentity} from './staged-personal-write-scope.mjs';
import {scanStagedRoom} from './staged-room-capacity.mjs';
import {projectTaskTemplatesV1,validTaskTemplatesV1,validTaskTemplateIntentV1} from './task-template-wire-v1.mjs';
const canonical=v=>Array.isArray(v)?v.map(canonical):record(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const hash=v=>createHash('sha256').update(JSON.stringify(canonical(v))).digest('hex');
const exact=(v,keys)=>record(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>own(v,k));
const map=(v,k)=>!own(v,k)?{}:record(v[k])?v[k]:null;
const stamp=v=>Number.isSafeInteger(v)&&v>0&&v<=8640000000000000;
export function planStagedTaskTemplateWriteV1(room,intent,trusted){
  try{
    if(!validTaskTemplateIntentV1(intent)||!safeKey(trusted?.uid)||!safeKey(trusted?.roomId)||!stamp(trusted?.now))return deny('invalid-intent');
    if(!record(room)||scanStagedRoom(room).status!=='ok')return deny('room-unavailable');
    const {uid,now}=trusted,members=room.access?.members,identities=room.internal?.identities;
    if(!record(members)||!own(members,uid)||members[uid]!=='admin'||!record(identities)||!own(identities,uid)||!isActiveApprovedIdentity(identities[uid]))return deny('not-authorized');
    const meta=room.internal.meta,before=projectTaskTemplatesV1(meta),ops=map(room,'operations'),allWrites=ops&&map(ops,'taskTemplateWritesV1'),writes=allWrites&&map(allWrites,uid);
    if(!before||!writes)return deny('room-unavailable');
    const {requestId,expectedRevision,change:c}=intent,revision=expectedRevision+1,digest=hash(['task-template-write-v1',trusted.roomId,uid,intent]);
    if(own(writes,requestId)){
      const p=writes[requestId];return exact(p,['kind','authorUid','revision','digest','committedAt','templatesDigest'])&&p.kind==='task-template-update'&&p.authorUid===uid&&p.revision===revision&&p.digest===digest&&stamp(p.committedAt)&&/^[a-f0-9]{64}$/.test(p.templatesDigest)&&before.revision>=revision&&(before.revision!==revision||p.templatesDigest===hash(before))?{action:'replayed',requestId,revision}:deny('request-id-reused');
    }
    if(before.revision!==expectedRevision)return deny('stale-templates');
    const templates=[...before.templates],index=templates.findIndex(t=>t.id===c.templateId);
    if(c.action==='template-add'){
      const id='formalTemplate_'+hash([uid,requestId]);if(templates.length>=500||templates.some(t=>t.id===id)||!Array.isArray(meta.categories)||!meta.categories.includes(c.values.category))return deny('template-conflict');templates.push({id,...c.values});
    }else{
      if(index<0)return deny('template-not-found');
      if(c.action==='template-edit'){
        const prior=templates[index],next={id:prior.id,...c.values};if(hash(prior)===hash(next))return deny('no-change');if(prior.category!==next.category&&(!Array.isArray(meta.categories)||!meta.categories.includes(next.category)))return deny('unknown-category');templates[index]=next;
      }else templates.splice(index,1);
    }
    // The legacy manager restores its default presets when deleting the last.
    const next={revision,templates:templates.length?templates:projectTaskTemplatesV1({}).templates};if(!validTaskTemplatesV1(next))return deny('invalid-update');
    const receipt={kind:'task-template-update',authorUid:uid,revision,digest,committedAt:now,templatesDigest:hash(next)},candidate={...room,internal:{...room.internal,meta:{...meta,taskTemplates:next.templates,taskTemplatesRevisionV1:revision,taskTemplatesUpdatedAt:Math.max(now,Number.isSafeInteger(meta.taskTemplatesUpdatedAt)?meta.taskTemplatesUpdatedAt:0)}},operations:{...ops,taskTemplateWritesV1:{...allWrites,[uid]:{...writes,[requestId]:receipt}}}};
    return scanStagedRoom(candidate).status==='ok'?{action:'commit',requestId,revision,room:candidate}:deny('room-unavailable');
  }catch{return deny('invalid-room-or-intent');}
}
