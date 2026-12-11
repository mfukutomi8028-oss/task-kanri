// Authenticated shared memo CAS. Candidate only; the existing trusted room
// transaction owns persistence, capacity admission and durable readback.
import {createHash} from 'node:crypto';
import {record,own,safeKey,deny,isActiveApprovedIdentity} from './staged-personal-write-scope.mjs';
import {scanStagedRoom} from './staged-room-capacity.mjs';
import {validBusinessMemoIntentV1,projectBusinessMemoV1,equalMemoV1} from './business-memo-wire-v1.mjs';
const canonical=v=>Array.isArray(v)?v.map(canonical):record(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const hash=v=>createHash('sha256').update(JSON.stringify(canonical(v))).digest('hex');
const map=(v,k)=>!own(v,k)?{}:record(v[k])?v[k]:null;
const stamp=v=>Number.isSafeInteger(v)&&v>0&&v<=8640000000000000;
const rev=v=>Number.isSafeInteger(v)&&v>=0&&v<Number.MAX_SAFE_INTEGER;
const known=new Set(['id','title','body','category','tags','pinned','paperColor','bodyFormat','revision','createdBy','createdAt','updatedBy','updatedAt']);
function hasDependency(room,id){
  const scan=scanStagedRoom(room,(v,path)=>v===id&&!(path[0]==='shared'&&path[1]==='businessMemos'&&path[2]===id)&&!(path[0]==='operations'&&['businessMemoWrites','businessMemoTombstones'].includes(path[1])));
  return scan.status!=='ok'||scan.found;
}
export function planStagedBusinessMemoWriteV1(room,intent,trusted){
  try{
    if(!validBusinessMemoIntentV1(intent)||!safeKey(trusted?.uid)||!safeKey(trusted?.roomId)||!stamp(trusted?.now))return deny('invalid-intent');
    if(!record(room)||scanStagedRoom(room).status!=='ok')return deny('room-unavailable');
    const {uid,now}=trusted,{kind,requestId}=intent,members=room.access?.members,identities=room.internal?.identities;
    const identity=record(identities)&&own(identities,uid)?identities[uid]:null;
    if(!record(members)||!own(members,uid)||!['editor','admin'].includes(members[uid])||!isActiveApprovedIdentity(identity)||typeof identity.displayName!=='string'||!identity.displayName||identity.displayName.length>64||identity.displayName.trim()!==identity.displayName||/[\u0000-\u001f\u007f]/.test(identity.displayName))return deny('not-authorized');
    const shared=map(room,'shared'),ops=map(room,'operations');if(!shared||!ops)return deny('room-unavailable');
    const rows=map(shared,'businessMemos'),allWrites=map(ops,'businessMemoWrites'),tombstones=map(ops,'businessMemoTombstones'),writes=allWrites&&map(allWrites,uid);if(!rows||!writes||!tombstones||Object.keys(rows).length>500)return deny('room-unavailable');
    const id=kind==='create'?'formalMemo_'+hash([uid,requestId]):intent.memoId,revision=kind==='create'?1:intent.expectedRevision+1,digest=hash(['business-memo-write-v1',trusted.roomId,uid,intent]);
    if(own(writes,requestId)){
      const p=writes[requestId],row=own(rows,id)?rows[id]:null,deleted=own(tombstones,id);
      if(!record(p)||!equalMemoV1(p,{kind,memoId:id,revision,digest,authorUid:uid,committedAt:p.committedAt})||!stamp(p.committedAt))return deny('request-id-reused');
      const state=deleted?row===null&&rev(tombstones[id])&&(kind==='delete'?tombstones[id]===revision:tombstones[id]>revision):kind!=='delete'&&projectBusinessMemoV1(row,id)&&row.revision>=revision&&(row.revision!==revision||equalMemoV1(projectBusinessMemoV1(row,id).values,intent.values));
      return state?{action:'replayed',memoId:id,revision}:deny('request-id-reused');
    }
    if(own(tombstones,id))return deny('deleted-id');
    const before=own(rows,id)?rows[id]:null,prior=before&&projectBusinessMemoV1(before,id),nextRows={...rows};
    if(kind==='create'){if(own(rows,id)||Object.keys(rows).length>=500)return deny('record-conflict');}
    else if(!prior||prior.revision!==intent.expectedRevision)return deny('stale-or-unreviewed-memo');
    if(kind==='delete'){
      if(!Reflect.ownKeys(before).every(k=>known.has(k))||hasDependency(room,id))return deny('dependent-or-unreviewed-memo');
      delete nextRows[id];
    }else{
      const v=intent.values;
      if(prior&&equalMemoV1(prior.values,v))return deny('no-change');
      const colorOnly=prior&&equalMemoV1({...prior.values,paperColor:v.paperColor},v);
      const after={...before,id,...v,revision,createdBy:before?.createdBy??identity.displayName,createdAt:before?.createdAt??now,updatedBy:colorOnly?before.updatedBy:identity.displayName,updatedAt:colorOnly?before.updatedAt:Math.max(now,before?.updatedAt??0)};
      if(!v.bodyFormat)delete after.bodyFormat;
      if(!v.tags.length)delete after.tags;
      if(!projectBusinessMemoV1(after,id))return deny('invalid-update');
      nextRows[id]=after;
    }
    const nextShared={...shared,businessMemos:nextRows};if(!Object.keys(nextRows).length)delete nextShared.businessMemos;
    const receipt={kind,memoId:id,revision,digest,authorUid:uid,committedAt:now},candidate={...room,shared:nextShared,operations:{...ops,businessMemoWrites:{...allWrites,[uid]:{...writes,[requestId]:receipt}},...(kind==='delete'?{businessMemoTombstones:{...tombstones,[id]:revision}}:{})}};
    if(scanStagedRoom(candidate).status!=='ok')return deny('room-unavailable');
    return {action:'commit',memoId:id,revision,room:candidate};
  }catch{return deny('invalid-room-or-intent');}
}
