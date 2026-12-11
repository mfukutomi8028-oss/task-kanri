// Admin-only assignment metadata. The trusted transaction persists one room
// candidate. Never changes authentication identities, roles or task owners.
import {createHash} from 'node:crypto';
import {record,own,safeKey,deny,isActiveApprovedIdentity} from './staged-personal-write-scope.mjs';
import {scanStagedRoom} from './staged-room-capacity.mjs';
import {projectStagedScheduleOptions} from './staged-schedule-write.mjs';
import {projectBoardConfigV1,validBoardConfigIntentV1,validBoardConfigV1,normalizedConfigLabelV1 as normalize} from './board-config-wire-v1.mjs';
const canonical=v=>Array.isArray(v)?v.map(canonical):record(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const hash=v=>createHash('sha256').update(JSON.stringify(canonical(v))).digest('hex');
const exact=(v,keys)=>record(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>own(v,k));
const stamp=v=>Number.isSafeInteger(v)&&v>0&&v<=8640000000000000;
const map=(v,k)=>!own(v,k)?{}:record(v[k])?v[k]:null;
const duplicate=(list,name,except)=>list.some(x=>x!==except&&normalize(x)===normalize(name));
function referencedCategory(room,name){
  // Conservative for this slice: do not modify a referenced category until
  // the coordinated task/template/schedule/recurrence rewrite is reviewed.
  const scan=scanStagedRoom(room,(v,path)=>typeof v==='string'&&normalize(v)===normalize(name)&&!(path[0]==='internal'&&path[1]==='meta'&&path[2]==='categories')&&!(path[0]==='operations'&&path[1]==='boardConfigWritesV1'));
  return scan.status!=='ok'||scan.found;
}
export function planStagedBoardConfigWriteV1(room,intent,trusted){
  try{
    if(!validBoardConfigIntentV1(intent)||!safeKey(trusted?.uid)||!safeKey(trusted?.roomId)||!stamp(trusted?.now))return deny('invalid-intent');
    if(!record(room)||scanStagedRoom(room).status!=='ok')return deny('room-unavailable');
    const {uid,now}=trusted,members=room.access?.members,identities=room.internal?.identities;
    if(!record(members)||!own(members,uid)||members[uid]!=='admin'||!record(identities)||!own(identities,uid)||!isActiveApprovedIdentity(identities[uid]))return deny('not-authorized');
    const meta=room.internal.meta,before=projectBoardConfigV1(meta),options=projectStagedScheduleOptions(meta),ops=map(room,'operations'),allWrites=ops&&map(ops,'boardConfigWritesV1'),writes=allWrites&&map(allWrites,uid);
    if(!before||!options||!writes)return deny('room-unavailable');
    const {requestId,expectedRevision,change:c}=intent,revision=expectedRevision+1,digest=hash(['board-config-write-v1',trusted.roomId,uid,intent]);
    if(own(writes,requestId)){
      const r=writes[requestId];
      return exact(r,['kind','authorUid','revision','digest','committedAt','configDigest'])&&r.kind==='board-config-update'&&r.authorUid===uid&&r.revision===revision&&r.digest===digest&&stamp(r.committedAt)&&/^[a-f0-9]{64}$/.test(r.configDigest)&&before.revision>=revision&&(before.revision!==revision||r.configDigest===hash(before))?{action:'replayed',requestId,revision}:deny('request-id-reused');
    }
    if(before.revision!==expectedRevision)return deny('stale-config');
    const next={...before,revision,users:[...before.users],categories:[...before.categories],userColors:{...before.userColors}},users=c.action.endsWith('-user')||c.action==='user-color',list=users?next.users:next.categories,index=list.indexOf(c.name);
    if(c.action==='add-user'||c.action==='add-category'){
      if(list.length>=500||duplicate(list,c.name)||users&&duplicate(options.assignees,c.name))return deny('label-conflict');
      list.push(c.name);if(users)next.userColors[c.name]=c.color;
    }else{
      if(index<0)return deny('label-not-found');
      if(c.action==='user-color'){if(next.userColors[c.name]===c.color)return deny('no-change');next.userColors[c.name]=c.color;}
      else if(c.action.startsWith('move-')){const target=index+(c.direction==='up'?-1:1);if(target<0||target>=list.length)return deny('invalid-move');[list[index],list[target]]=[list[target],list[index]];}
      else if(c.action==='rename-category'){if(duplicate(list,c.newName,c.name)||referencedCategory(room,c.name))return deny('referenced-or-conflicting-category');list[index]=c.newName;}
      else if(c.action.startsWith('remove-')){if(list.length<=1||!users&&referencedCategory(room,c.name))return deny('last-or-referenced-label');list.splice(index,1);if(users)delete next.userColors[c.name];}
      else return deny('invalid-intent');
    }
    if(!validBoardConfigV1(next))return deny('invalid-update');
    const nextMeta={...meta,users:next.users,categories:next.categories,userColors:next.userColors,boardConfigRevisionV1:revision,...(users?{usersUpdatedAt:Math.max(now,Number.isSafeInteger(meta.usersUpdatedAt)?meta.usersUpdatedAt:0)}:{categoriesUpdatedAt:Math.max(now,Number.isSafeInteger(meta.categoriesUpdatedAt)?meta.categoriesUpdatedAt:0)})};
    if(!Object.keys(next.userColors).length)delete nextMeta.userColors;
    if(!projectStagedScheduleOptions(nextMeta))return deny('invalid-update');
    const receipt={kind:'board-config-update',authorUid:uid,revision,digest,committedAt:now,configDigest:hash(next)},candidate={...room,internal:{...room.internal,meta:nextMeta},operations:{...ops,boardConfigWritesV1:{...allWrites,[uid]:{...writes,[requestId]:receipt}}}};
    if(scanStagedRoom(candidate).status!=='ok')return deny('room-unavailable');
    return {action:'commit',requestId,revision,room:candidate};
  }catch{return deny('invalid-room-or-intent');}
}
