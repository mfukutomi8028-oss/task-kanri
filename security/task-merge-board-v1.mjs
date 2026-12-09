// Candidate selection is a convenience only. The trusted merge review and
// transaction remain authoritative, including unprojected legacy relations.
import {validTaskArchiveBoardV1} from './task-archive-wire-v1.mjs';
import {taskLinkBoardIndexV1} from './task-link-board-v1.mjs';
import {validTaskMergeQueryV1,validTaskMergeReviewV1,validTaskMergeIntentV1} from './task-merge-wire-v1.mjs';
const ordinary=row=>typeof row?.lifecycleStatus==='string'&&Boolean(row.lifecycleStatus.trim());
const denied=issue=>({issue,candidates:[]});
const scopeReady=scope=>scope?.status==='bound'&&scope.canWriteShared===true&&['editor','admin'].includes(scope.role);
export function taskMergeSelectionV1(board,source,scope){
  if(!scopeReady(scope)||board?.taskCreationDetailsAvailable!==true||!Array.isArray(board.taskArchives)||!validTaskArchiveBoardV1(board))return denied('unavailable');
  const index=taskLinkBoardIndexV1(board);if(!index)return denied('unavailable');
  const archives=new Map(board.taskArchives.map(row=>[row.id,row])),row=index.rows.get(source);
  if(archives.has(source)||row?.canBeRelated===false)return denied('archived');
  if(!row||!ordinary(index.tasks.get(source)))return denied('unsupported-task');
  if(board.taskArchives.some(item=>item.duplicateTargetId===source))return denied('duplicate-target');
  if(index.prerequisites.get(source).size||index.incoming.get(source)?.size)return denied('dependency');
  if(row.related.some(peer=>peer.taskKey!==source&&(!index.rows.has(peer.taskKey)||index.rows.get(peer.taskKey).canBeRelated!==true)))return denied('related');
  const candidates=[...index.tasks.values()].filter(peer=>peer.id!==source&&!archives.has(peer.id)&&index.rows.get(peer.id).canBeRelated&&ordinary(peer)&&validTaskMergeQueryV1({taskKey:source,targetKey:peer.id,expectedRevision:index.tasks.get(source).revision,expectedTargetRevision:peer.revision})).map(peer=>peer.id);
  return {issue:candidates.length?null:'no-target',candidates};
}
export function taskMergeQueryV1(board,source,target,scope){
  if(!taskMergeSelectionV1(board,source,scope).candidates.includes(target))return null;
  const query={taskKey:source,targetKey:target,expectedRevision:board.tasks.find(row=>row.id===source).revision,expectedTargetRevision:board.tasks.find(row=>row.id===target).revision};
  return validTaskMergeQueryV1(query)?query:null;
}
export function prepareReviewedTaskMergeV1(board,scope,query,review,requestId){
  if(!validTaskMergeReviewV1(query,review))return null;
  const current=taskMergeQueryV1(board,query.taskKey,query.targetKey,scope);
  if(!current||current.expectedRevision!==query.expectedRevision||current.expectedTargetRevision!==query.expectedTargetRevision)return null;
  const command={...query,kind:'task-merge',requestId,approval:review.approval};
  return validTaskMergeIntentV1(command)?Object.freeze(command):null;
}
