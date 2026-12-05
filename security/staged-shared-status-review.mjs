// Internal, read-only shared status retirement review. This does not authorize
// a database write or expose a client route. A future trusted transaction must
// recompute the confirmation against its current snapshot before any change.
import {createHash} from 'node:crypto';
import {record,own,safeKey,isActiveApprovedIdentity} from './staged-personal-write-scope.mjs';
import {parseStagedSharedStatusRetirement,maxSharedStatusAffected} from './staged-status-settings-contract.mjs';
export {parseStagedSharedStatusRetirement,maxSharedStatusAffected} from './staged-status-settings-contract.mjs';
import {reviewPersonalStatusSettingsRetirement} from './staged-status-settings-write.mjs';
import {scanStagedRoom} from './staged-room-capacity.mjs';
import {isExplicitNonrecurringTask} from './staged-recurrence-guard.mjs';
import {inspectTaskEditContractV577} from './staged-task-edit-contract-v577.mjs';

const map=(parent,key)=>!own(parent,key)?{}:record(parent[key])?parent[key]:null;
const blocked=status=>({status});
const canonical=value=>Array.isArray(value)?value.map(canonical):record(value)?Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])):value;
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const actorLabel=value=>typeof value==='string'&&value.length>0&&value.length<=64&&value===value.trim()&&!/[\u0000-\u001f\u007f]/.test(value);
// Knowledge effects require a distinct, reviewed migration. Never infer that
// an absent link field is sufficient; look at known current and archive maps.
function knowledgeClear(room,ids){
  const operations=map(room,'operations'),shared=map(room,'shared');
  if(!operations||!shared)return false;
  const references=[map(shared,'knowledge'),...['knowledgeWrites','knowledgeTombstones','taskKnowledgeArchives','taskLifecycleTombstones'].map(key=>map(operations,key))];
  if(references.some(value=>!value))return false;
  const scanned=scanStagedRoom(references,value=>typeof value==='string'&&ids.has(value));
  return scanned.status==='ok'&&!scanned.found;
}
// The writer and the reviewer use the same current shared authority check.
export function resolveStagedSharedStatusActor(room,trusted){
  if(!record(room)||!record(trusted)||!safeKey(trusted.uid)||!safeKey(trusted.roomId))return null;
  const {uid}=trusted,members=room.access?.members,identities=room.internal?.identities;
  if(!record(members)||!own(members,uid)||!['editor','admin'].includes(members[uid])||!record(identities)||!own(identities,uid)||!isActiveApprovedIdentity(identities[uid])||!actorLabel(identities[uid].displayName))return null;
  return identities[uid].displayName;
}
export function reviewStagedSharedStatusRetirement(room,intent,trusted){
  try{
    const parsed=parseStagedSharedStatusRetirement(intent);
    if(!parsed||!record(trusted)||!safeKey(trusted.uid)||!safeKey(trusted.roomId))return blocked('invalid-request');
    if(!record(room))return blocked('unreviewed');
    const {uid,roomId}=trusted;
    if(!resolveStagedSharedStatusActor(room,trusted))return blocked('forbidden');
    // The existing private review validates the bounded room, current own
    // baseline and complete shared scan. Do not duplicate its label policy.
    const impact=reviewPersonalStatusSettingsRetirement(room,parsed.privateIntent,trusted);
    if(impact.status==='eligible')return blocked('not-in-use');
    if(impact.status!=='shared-review-required')return blocked(['conflict','forbidden','invalid-request'].includes(impact.status)?impact.status:'unreviewed');
    if(impact.aliasTasks||impact.otherSharedReference||!impact.exactTasks)return blocked('unreviewed');
    if(impact.exactTasks>maxSharedStatusAffected)return blocked('over-limit');
    const tasks=room.shared.tasks;
    const entries=Object.entries(tasks).filter(([,row])=>row.status===intent.status).sort(([a],[b])=>a<b?-1:a>b?1:0);
    if(entries.length!==impact.exactTasks||!knowledgeClear(room,new Set(entries.map(([key])=>key))))return blocked('unreviewed');
    const affected=[];
    for(const [taskKey,row] of entries){
      // Keep this deliberately narrower than a normal single-task mutation.
      // Imported completion contradictions and active/reverse recurrence
      // must not be silently erased by a bulk operation.
      if(!Number.isSafeInteger(row.revision)||row.revision<0||row.revision>=Number.MAX_SAFE_INTEGER||!isExplicitNonrecurringTask(row,taskKey,tasks)||
        (own(row,'completedAt')&&row.completedAt!==0)||(own(row,'completedMemo')&&row.completedMemo!=='')||(own(row,'knowledgeId')&&row.knowledgeId!==''))return blocked('unreviewed');
      const expectedRevision=row.revision;
      const candidate={...row,status:parsed.targetStatus,revision:expectedRevision+1};
      if(!inspectTaskEditContractV577(row,candidate,{taskKey,expectedRevision}).candidateCompatible)return blocked('unreviewed');
      affected.push({taskKey,expectedRevision});
    }
    // Deliberately bind the full bounded room to catch new usages, same-
    // revision changes, role changes and references introduced after review.
    // This conservative internal proof is not a capability or a client token.
    const confirmation=hash(['shared-status-retirement-review-v1',roomId,uid,canonical(intent),canonical(room)]);
    return {status:'ready',count:affected.length,targetStatus:parsed.targetStatus,affected,confirmation};
  }catch{return blocked('unreviewed');}
}
export function verifyStagedSharedStatusReview(room,intent,trusted,confirmation){
  if(typeof confirmation!=='string'||! /^[0-9a-f]{64}$/.test(confirmation))return false;
  const review=reviewStagedSharedStatusRetirement(room,intent,trusted);
  return review.status==='ready'&&review.confirmation===confirmation;
}

// Local to one trusted transaction invocation. A fresh SDK callback must
// replace (or clear) the proof, never reuse an earlier proposed commit.
// Compare bounded canonical JSON, not the SDK committed flag alone.
function commitRoomDigest(room){
  try{return record(room)&&scanStagedRoom(room).status==='ok'?hash(['shared-status-committed-room-v1',canonical(room)]):null;}catch{return null;}
}
export function createStagedSharedStatusCommitEvidence(){
  let expected=null;
  return Object.freeze({
    capture(proposed){expected=proposed?.action==='commit'?commitRoomDigest(proposed.room):null;return expected!==null;},
    matches(snapshot){return expected!==null&&commitRoomDigest(snapshot)===expected;}
  });
}
