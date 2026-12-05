// Shared pure row construction for trusted ordinary and reviewed bulk status
// changes. The caller must establish scope, allowed status and recurrence.
import {createHash} from 'node:crypto';
import {record,own} from './staged-personal-write-scope.mjs';
import {inspectTaskEditContractV577} from './staged-task-edit-contract-v577.mjs';

const completed='\u5b8c\u4e86';
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const stagedTaskStatusReceiptDigest=(taskKey,revision,status,completedMemo)=>hash(['task-lifecycle-v1','status',taskKey,revision,status,completedMemo]);
export const stagedTaskHistoryId=(uid,requestId)=>'taskAction_'+hash([uid,requestId]);
export const stagedTaskHistoryEntry=(uid,requestId,author,now,message)=>({id:stagedTaskHistoryId(uid,requestId),author,text:message,createdAt:now});
export const stagedTaskStatusMessage=(beforeStatus,status,completedMemo)=>'\u72b6\u614b\u3092\u300c'+beforeStatus+'\u300d\u304b\u3089\u300c'+status+'\u300d\u3078\u5909\u66f4\u3057\u307e\u3057\u305f\u3002'+(completedMemo?' \u5b8c\u4e86\u30e1\u30e2\uff1a'+completedMemo:'');
export function buildStagedTaskStatusRow(before,{taskKey,expectedRevision,status,completedMemo,uid,requestId,author,now}){
  if(!record(before)||before.revision!==expectedRevision||own(before,'history')&&!Array.isArray(before.history))return null;
  const message=stagedTaskStatusMessage(before.status,status,completedMemo);
  const after={...before,status,revision:expectedRevision+1,updatedBy:author,updatedAt:Math.max(now,Number.isSafeInteger(before.updatedAt)?before.updatedAt:0),completedAt:status===completed?now:0,completedMemo,history:[...(before.history??[]),stagedTaskHistoryEntry(uid,requestId,author,now,message)],lastChange:{label:'\u72b6\u614b\u5909\u66f4',summary:before.status+' \u2192 '+status,details:['\u72b6\u614b: '+before.status+' \u2192 '+status],historyText:message}};
  return inspectTaskEditContractV577(before,after,{taskKey,expectedRevision}).candidateCompatible?after:null;
}
