// HTTP-only shape and acknowledgement checks. Neither a permission decision
// nor a replacement for the trusted transaction's final durable evidence.
import {createHash} from 'node:crypto';
import {safeKey} from '../../security/staged-personal-write-scope.mjs';
import {validStagedKnowledgeIntent} from '../../security/staged-knowledge-contract.mjs';
import {validStagedTaskLifecycleIntent,validStagedTaskDeletionV2Intent} from '../../security/staged-task-lifecycle.mjs';

const plain=value=>value!==null&&typeof value==='object'&&Object.getPrototypeOf(value)===Object.prototype;
const exact=(value,keys)=>plain(value)&&Reflect.ownKeys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
const applied=status=>status==='applied'||status==='already-applied';
const safeRevision=value=>Number.isSafeInteger(value)&&value>0;

export function validFormalMixedReviewIntent(intent){
 return exact(intent,['kind','requestId','taskKey','expectedRevision'])&&intent.kind==='delete'&&safeRevision(intent.expectedRevision)&&validStagedTaskLifecycleIntent(intent);
}
export function projectFormalKnowledgeAck(intent,result,scope){
 if(!validStagedKnowledgeIntent(intent)||!plain(scope)||!safeKey(scope.uid)||!safeKey(scope.roomId)||scope.canWriteShared!==true||!['editor','admin'].includes(scope.role)||!exact(result,['status','taskKey','taskRevision','knowledgeId','knowledgeRevision'])||!applied(result.status))return null;
 const creating=intent.kind==='create';
 const id=creating?'formalKnowledge_'+createHash('sha256').update(JSON.stringify(['knowledge-create-key-v1',scope.roomId,scope.uid,intent.requestId])).digest('hex'):intent.knowledgeId;
 if(result.taskKey!==intent.taskKey||result.knowledgeId!==id||!safeRevision(result.taskRevision)||result.taskRevision!==intent.expectedTaskRevision+1||!safeRevision(result.knowledgeRevision)||result.knowledgeRevision!==(creating?1:intent.expectedKnowledgeRevision+1))return null;
 return {status:result.status,taskKey:result.taskKey,taskRevision:result.taskRevision,knowledgeId:result.knowledgeId,knowledgeRevision:result.knowledgeRevision};
}
export function projectFormalMixedDeleteAck(intent,result){
 if(!validStagedTaskDeletionV2Intent(intent)||!exact(result,['status','taskKey','revision'])||!applied(result.status)||result.taskKey!==intent.taskKey||!safeRevision(result.revision)||![intent.expectedRevision+1,intent.expectedRevision+2].includes(result.revision))return null;
 // A historical-only deletion advances once; deleting a live knowledge row
 // advances twice. The trusted writer proves the exact value. A future client
 // must also compare it to the effect count in its captured review.
 return {status:result.status,taskKey:result.taskKey,revision:result.revision};
}
