// Shared read-only survivor history proof. The caller verifies topology,
// authorization and the original snapshot. No storage or permission here.
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {record,own,safeKey} from './staged-personal-write-scope.mjs';
import {validStagedTaskTransitionStatus,sameStagedTaskStatus} from './staged-status-settings-contract.mjs';
const revision=v=>Number.isSafeInteger(v)&&v>=1&&v<Number.MAX_SAFE_INTEGER-1;
const stamp=v=>Number.isSafeInteger(v)&&v>0&&v<=8640000000000000;
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const canonical=v=>Array.isArray(v)?v.map(canonical):record(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const hash=v=>createHash('sha256').update(JSON.stringify(canonical(v))).digest('hex');
const historyId=(uid,op)=>'taskAction_'+hash([uid,op]);
const exact=(v,keys)=>record(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>own(v,k));
const statusFields=new Set(['status','revision','updatedBy','updatedAt','completedAt','completedMemo','history','lastChange']);
const staticDigest=row=>hash(Object.fromEntries(Object.entries(row).filter(([k])=>!statusFields.has(k))));
export const survivorProof=row=>({id:row.id,rowDigest:hash(row),revision:row.revision,historyLength:row.history.length,historyDigest:hash(row.history),staticDigest:staticDigest(row),status:row.status??'',updatedAt:row.updatedAt??0});
const completed='\u5b8c\u4e86';
// Validate later status receipts and derive the only possible new successor
// from the original tail snapshot. Non-status edits remain unsupported.
// A null tailCount explicitly forbids generation (including stopped tails).
export function reviewStatusHistory(row,s,writes,roomId,committedAt,tailCount=null,buildSuccessor=null){
  if(!revision(s.revision)||!Number.isSafeInteger(s.historyLength)||s.historyLength<0||!stamp(s.updatedAt)||!validStagedTaskTransitionStatus(s.status)||!digest(s.historyDigest)||!digest(s.staticDigest)||!revision(row.revision)||row.revision<s.revision||!Array.isArray(row.history)||row.history.length!==s.historyLength+row.revision-s.revision||row.history.length>2000||hash(row.history.slice(0,s.historyLength))!==s.historyDigest)return null;
  const before=tailCount===null?row:{...row,nextRecurringTaskId:'',recurrenceRule:{...row.recurrenceRule,generatedCount:tailCount}};
  if(staticDigest(before)!==s.staticDigest)return null;
  const receipts=new Map();
  for(const [uid,entries] of Object.entries(writes)){
    if(!safeKey(uid)||!record(entries))return null;
    for(const [op,r] of Object.entries(entries)){
      if(!record(r))return null;
      if(r.taskKey!==row.id||r.kind!=='recurring-status'||r.revision<=s.revision)continue;
      if(!safeKey(op)||!exact(r,['kind','taskKey','revision','digest','authorUid','committedAt','successorId','successorDate'])||r.authorUid!==uid||!revision(r.revision)||r.revision>row.revision||!digest(r.digest)||!stamp(r.committedAt)||r.committedAt<committedAt||typeof r.successorId!=='string'||typeof r.successorDate!=='string'||Boolean(r.successorId)!==Boolean(r.successorDate)||receipts.has(r.revision))return null;
      receipts.set(r.revision,{uid,op,r});
    }
  }
  if(receipts.size!==row.revision-s.revision)return null;
  if(!receipts.size)return hash(row)===s.rowDigest?{child:null}:null;
  let previous=s.status,updatedAt=s.updatedAt,latest=null,child=null;
  const ids=new Set(row.history.map(e=>e?.id));if(ids.size!==row.history.length)return null;
  for(let rev=s.revision+1;rev<=row.revision;rev++){
    const evidence=receipts.get(rev),event=row.history[s.historyLength+rev-s.revision-1];
    if(!evidence||!exact(event,['id','author','text','createdAt']))return null;
    const {uid,op,r}=evidence;
    if(event.id!==historyId(uid,op)||event.createdAt!==r.committedAt||typeof event.author!=='string'||!event.author||event.author.length>64||typeof event.text!=='string')return null;
    const prefix='\u72b6\u614b\u3092\u300c'+previous+'\u300d\u304b\u3089\u300c',suffix='\u300d\u3078\u5909\u66f4\u3057\u307e\u3057\u305f\u3002',memoPrefix=' \u5b8c\u4e86\u30e1\u30e2\uff1a';
    if(!event.text.startsWith(prefix)||event.text.length>2200)return null;
    const rest=event.text.slice(prefix.length),choices=[];
    for(let n=rest.indexOf(suffix);n>=0&&n<=20;n=rest.indexOf(suffix,n+1)){
      const status=rest.slice(0,n),tail=rest.slice(n+suffix.length),memo=tail.startsWith(memoPrefix)?tail.slice(memoPrefix.length):'';
      if(!validStagedTaskTransitionStatus(status)||sameStagedTaskStatus(status,previous)||tail!==''&&(!memo||status!==completed)||memo.length>2000||memo!==memo.trim()||/[\u0000-\u0008\u000b-\u001f\u007f\uD800-\uDFFF]/u.test(memo)||hash(['task-recurring-status-v1',roomId,uid,row.id,rev-1,status,memo])!==r.digest)continue;
      if(tail!==''&&!tail.startsWith(memoPrefix))continue;
      choices.push({status,memo});
    }
    if(choices.length!==1)return null;
    const {status,memo}=choices[0];updatedAt=Math.max(updatedAt,r.committedAt);
    let expected=null;
    if(tailCount!==null&&!child&&status===completed){
      if(typeof buildSuccessor!=='function')return null;
      const result=buildSuccessor(before,{uid,requestId:op,author:event.author,now:r.committedAt});
      if(!result)return null;expected=result.child;
    }
    if(r.successorId!==(expected?.id??'')||r.successorDate!==(expected?.recurrenceRule.occurrenceDate??''))return null;
    if(expected)child=expected;
    latest={status,completedMemo:memo,completedAt:status===completed?r.committedAt:0,updatedAt,updatedBy:event.author,lastChange:{label:'\u72b6\u614b\u5909\u66f4',summary:previous+' \u2192 '+status,details:['\u72b6\u614b: '+previous+' \u2192 '+status],historyText:event.text}};previous=status;
  }
  if(tailCount!==null&&(row.nextRecurringTaskId!==(child?.id??'')||row.recurrenceRule.generatedCount!==(child?.recurrenceRule.generatedCount??tailCount)))return null;
  return Object.entries(latest).every(([k,v])=>isDeepStrictEqual(row[k],v))?{child}:null;
}
