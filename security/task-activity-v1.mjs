// Browser-safe reviewed activity shapes. Authorization is a server decision.
import {projectTaskCollectionsV1,validTaskCollectionsV1} from './task-collection-fields-v1.mjs';
export const taskCommentTypesV1=Object.freeze(['\u4f5c\u696d\u30e1\u30e2','\u696d\u8005\u56de\u7b54','\u78ba\u8a8d\u4f9d\u983c','\u7533\u3057\u9001\u308a']);
const maxComments=200,recentLimit=3;
export const taskCommentPageSizeV1=25;
const record=v=>v!==null&&typeof v==='object'&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
const own=(v,k)=>Object.hasOwn(v,k);
const exact=(v,keys)=>record(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>own(v,k));
const dense=(v,max)=>Array.isArray(v)&&v.length<=max&&Reflect.ownKeys(v).length===v.length+1&&Array.from({length:v.length},(_,i)=>own(v,i)).every(Boolean);
const safe=v=>!['constructor','prototype','__proto__'].includes(v);
const key=(v,max)=>typeof v==='string'&&v.length>0&&new TextEncoder().encode(v).length<=max&&!/[.#$\/\[\]\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(v)&&safe(v);
const requestId=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(v)&&safe(v);
const revision=v=>Number.isSafeInteger(v)&&v>=0&&v<Number.MAX_SAFE_INTEGER-1;
const stamp=v=>Number.isSafeInteger(v)&&v>0&&v<=8640000000000000;
const author=v=>typeof v==='string'&&v.length>0&&v.length<=64&&v.trim()===v&&!/[\u0000-\u001f\u007f\u2028\u2029\uD800-\uDFFF]/u.test(v);
const body=v=>typeof v==='string'&&v.length<=2000&&Boolean(v.trim())&&!/[\u0000-\u0008\u000b-\u001f\u007f\uD800-\uDFFF]/u.test(v);
function validActivity(v){
  return (exact(v,['kind','itemId','done'])&&v.kind==='checklist-set'&&key(v.itemId,120)&&typeof v.done==='boolean')||
    (exact(v,['kind','type','text'])&&v.kind==='comment-add'&&taskCommentTypesV1.includes(v.type)&&body(v.text))||
    (exact(v,['kind','type','text','replyTo'])&&v.kind==='comment-reply'&&taskCommentTypesV1.includes(v.type)&&body(v.text)&&key(v.replyTo,120));
}
export function validTaskActivityCommandV1(v){
  return exact(v,['taskKey','expectedRevision','requestId','activity'])&&key(v.taskKey,768)&&revision(v.expectedRevision)&&requestId(v.requestId)&&validActivity(v.activity);
}
const commentKeys=['id','text','author','type','createdAt'];
const validComment=v=>record(v)&&commentKeys.every(k=>own(v,k))&&key(v.id,120)&&body(v.text)&&author(v.author)&&taskCommentTypesV1.includes(v.type)&&stamp(v.createdAt);
const commentCopy=v=>Object.fromEntries(commentKeys.map(k=>[k,v[k]]));
function reviewedComments(row){
  if(!record(row))return null;
  const comments=own(row,'comments')?row.comments:[];
  return dense(comments,maxComments)&&comments.every(validComment)&&new Set(comments.map(v=>v.id)).size===comments.length?comments:null;
}
export function projectTaskCommentPreviewV1(row,writable){
  const comments=reviewedComments(row);
  if(!comments)return null;
  return {total:comments.length,recent:comments.slice(-recentLimit).map(commentCopy),canAppend:writable===true&&comments.length<maxComments};
}
export function validTaskCommentPreviewV1(v){
  return exact(v,['total','recent','canAppend'])&&Number.isSafeInteger(v.total)&&v.total>=0&&v.total<=maxComments&&typeof v.canAppend==='boolean'&&(!v.canAppend||v.total<maxComments)&&
    dense(v.recent,recentLimit)&&v.recent.length===Math.min(v.total,recentLimit)&&v.recent.every(row=>exact(row,commentKeys)&&validComment(row))&&new Set(v.recent.map(row=>row.id)).size===v.recent.length;
}
function reviewedThread(row){
  const comments=reviewedComments(row);
  if(!comments)return null;
  const seen=new Set();
  for(const comment of comments){
    if(own(comment,'replyTo')&&comment.replyTo!==''&&(!key(comment.replyTo,120)||!seen.has(comment.replyTo)))return null;
    seen.add(comment.id);
  }
  return comments;
}
export function validTaskCommentThreadQueryV1(v){
  return exact(v,['taskKey','expectedRevision','offset'])&&key(v.taskKey,768)&&revision(v.expectedRevision)&&Number.isSafeInteger(v.offset)&&v.offset>=0&&v.offset<maxComments&&v.offset%taskCommentPageSizeV1===0;
}
export function projectTaskCommentThreadV1(row,query,writable){
  if(!validTaskCommentThreadQueryV1(query)||!record(row)||(own(row,'id')&&row.id!==query.taskKey)||row.revision!==query.expectedRevision)return null;
  const comments=reviewedThread(row);
  if(!comments||(query.offset!==0&&query.offset>=comments.length))return null;
  return {taskKey:query.taskKey,revision:row.revision,offset:query.offset,total:comments.length,
    comments:comments.slice(query.offset,query.offset+taskCommentPageSizeV1).map(comment=>({...commentCopy(comment),replyTo:comment.replyTo??''})),
    canAppend:writable===true&&comments.length<maxComments};
}
export function validTaskCommentThreadV1(v,query,scope){
  if(!validTaskCommentThreadQueryV1(query)||!exact(v,['taskKey','revision','offset','total','comments','canAppend'])||v.taskKey!==query.taskKey||v.revision!==query.expectedRevision||v.offset!==query.offset||!Number.isSafeInteger(v.total)||v.total<0||v.total>maxComments||(v.offset!==0&&v.offset>=v.total)||typeof v.canAppend!=='boolean'||(v.canAppend&&(scope?.canWriteShared!==true||v.total>=maxComments))||!dense(v.comments,taskCommentPageSizeV1)||v.comments.length!==Math.min(v.total-v.offset,taskCommentPageSizeV1))return false;
  const ids=new Set(v.comments.map(comment=>comment?.id)),seen=new Set();
  if(ids.size!==v.comments.length)return false;
  for(const comment of v.comments){
    if(!exact(comment,[...commentKeys,'replyTo'])||!validComment(comment)||(comment.replyTo!==''&&(!key(comment.replyTo,120)||(!seen.has(comment.replyTo)&&(v.offset===0||ids.has(comment.replyTo))))))return false;
    seen.add(comment.id);
  }
  return true;
}
export function prepareTaskActivityV1({scope,row,thread,expectedRevision,requestId:opId,activity}={}){
  if(scope?.status!=='bound'||scope.canWriteShared!==true||!['editor','admin'].includes(scope.role)||!requestId(scope.uid)||!requestId(scope.roomId))return {status:'forbidden'};
  if(row?.revision!==expectedRevision)return {status:'stale'};
  const intent={taskKey:row?.id,expectedRevision,requestId:opId,activity};
  if(!validTaskActivityCommandV1(intent))return {status:'invalid-request'};
  const eligible=activity.kind==='checklist-set'?validTaskCollectionsV1(row.collections)&&row.collections.checklist.some(item=>item.id===activity.itemId&&item.done!==activity.done):validTaskCommentPreviewV1(row.commentPreview)&&row.commentPreview.canAppend&&(activity.kind!=='comment-reply'||validTaskCommentThreadV1(thread,{taskKey:row.id,expectedRevision,offset:thread?.offset},scope)&&thread.canAppend&&thread.comments.some(comment=>comment.id===activity.replyTo));
  if(!eligible)return {status:'invalid-request'};
  return {status:'ready',intent:Object.freeze({...intent,activity:Object.freeze({...activity})})};
}
// Build a narrow patch without changing the source. The caller must derive
// actor/time/new ID from a verified room transaction and append audit history.
export function buildTaskActivityPatchV1(row,activity,actor){
  if(!record(row)||!validActivity(activity)||!author(actor?.author)||!stamp(actor?.now))return null;
  if(activity.kind==='checklist-set'){
    const lists=projectTaskCollectionsV1(row),item=lists?.checklist.find(value=>value.id===activity.itemId);
    if(!item||item.done===activity.done)return null;
    const checklist=lists.checklist.map(value=>value.id===item.id?{...value,done:activity.done}:value);
    const message='\u30c1\u30a7\u30c3\u30af\u30ea\u30b9\u30c8\u300c'+item.text+'\u300d\u3092'+(activity.done?'\u5b8c\u4e86':'\u672a\u5b8c\u4e86')+'\u306b\u3057\u307e\u3057\u305f\u3002';
    return {patch:{checklist},message};
  }
  const comments=reviewedComments(row);
  if(!comments||comments.length>=maxComments||!key(actor.commentId,120)||comments.some(item=>item.id===actor.commentId))return null;
  const reply=activity.kind==='comment-reply';
  if((own(actor,'uid')&&!requestId(actor.uid))||(reply&&(!requestId(actor.uid)||!reviewedThread(row)?.some(comment=>comment.id===activity.replyTo))))return null;
  const comment={id:actor.commentId,author:actor.author,...(own(actor,'uid')?{authorUid:actor.uid}:{}),type:activity.type,text:activity.text.trim(),createdAt:actor.now,...(reply?{replyTo:activity.replyTo}:{})};
  return {patch:{comments:[...comments,comment]},message:activity.type+(reply?'\u3067\u8fd4\u4fe1\u3057\u307e\u3057\u305f\u3002':'\u3092\u8ffd\u52a0\u3057\u307e\u3057\u305f\u3002')};
}
