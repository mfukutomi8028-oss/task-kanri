// Browser-safe reviewed activity shapes. Authorization is a server decision.
import {projectTaskCollectionsV1,validTaskCollectionsV1} from './task-collection-fields-v1.mjs';
export const taskCommentTypesV1=Object.freeze(['\u4f5c\u696d\u30e1\u30e2','\u696d\u8005\u56de\u7b54','\u78ba\u8a8d\u4f9d\u983c','\u7533\u3057\u9001\u308a']);
const maxComments=200,recentLimit=3;
export const taskCommentPageSizeV1=25;
export const taskCommentReactionsV1=Object.freeze(['👍','✅','👀','🙏','🎉']);
const deletedCommentText='削除されたコメント';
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
export function isTaskCommentMutationV1(v){
  return ['comment-edit','comment-delete','comment-reaction-set'].includes(v?.kind);
}
function validCommentMutation(v){
  return (exact(v,['kind','commentId','type','text'])&&v.kind==='comment-edit'&&key(v.commentId,120)&&taskCommentTypesV1.includes(v.type)&&body(v.text))||
    (exact(v,['kind','commentId'])&&v.kind==='comment-delete'&&key(v.commentId,120))||
    (exact(v,['kind','commentId','reaction','enabled'])&&v.kind==='comment-reaction-set'&&key(v.commentId,120)&&taskCommentReactionsV1.includes(v.reaction)&&typeof v.enabled==='boolean');
}
export function canonicalTaskCommentMutationV1(v){
  if(!validCommentMutation(v))return null;
  const base={kind:v.kind,commentId:v.commentId};
  return v.kind==='comment-edit'?{...base,type:v.type,text:v.text.trim()}:v.kind==='comment-reaction-set'?{...base,reaction:v.reaction,enabled:v.enabled}:base;
}
function validActivity(v){
  return (exact(v,['kind','itemId','done'])&&v.kind==='checklist-set'&&key(v.itemId,120)&&typeof v.done==='boolean')||
    (exact(v,['kind','type','text'])&&v.kind==='comment-add'&&taskCommentTypesV1.includes(v.type)&&body(v.text))||
    (exact(v,['kind','type','text','replyTo'])&&v.kind==='comment-reply'&&taskCommentTypesV1.includes(v.type)&&body(v.text)&&key(v.replyTo,120))||validCommentMutation(v);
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
// Keep the original append-only comment and its receipt unchanged. Derive the
// displayed body and UID-scoped reactions from immutable, reviewed events.
const legacyReactionData=comment=>own(comment,'reactions')&&(!record(comment.reactions)||Reflect.ownKeys(comment.reactions).length>0);
const eventId=v=>typeof v==='string'&&/^taskActivity_[a-f0-9]{64}$/.test(v);
const mutationMessage=v=>v.kind==='comment-edit'?'コメントを編集しました。':v.kind==='comment-delete'?'コメントを削除しました。':'リアクションを更新しました。';
// A merged comment is an immutable snapshot of the visible state, not a
// new author-owned comment. Keep raw original text/events on the archived task.
// Omit empty reaction maps/arrays so the snapshot survives RTDB serialization.
function initialCommentState(comment){
  const state={original:comment,text:comment.text,type:comment.type,edited:false,deleted:false,legacyReactions:legacyReactionData(comment),touched:false,reactions:new Map(taskCommentReactionsV1.map(reaction=>[reaction,new Set()]))};
  if(!own(comment,'mergedCommentV1'))return state;
  const snapshot=comment.mergedCommentV1,hasReactions=record(snapshot)&&own(snapshot,'reactions');
  if(!exact(snapshot,['sourceTaskKey','edited','deleted',...(hasReactions?['reactions']:[])])||!key(snapshot.sourceTaskKey,768)||typeof snapshot.edited!=='boolean'||typeof snapshot.deleted!=='boolean'||own(comment,'authorUid')||own(comment,'reactions')||snapshot.deleted&&(comment.text!==deletedCommentText||hasReactions))return null;
  if(hasReactions){
    if(!record(snapshot.reactions)||!Object.keys(snapshot.reactions).length||Reflect.ownKeys(snapshot.reactions).length!==Object.keys(snapshot.reactions).length)return null;
    for(const [reaction,users] of Object.entries(snapshot.reactions)){
      if(!state.reactions.has(reaction)||!dense(users,1000)||!users.length||!users.every(requestId)||new Set(users).size!==users.length)return null;
      state.reactions.set(reaction,new Set(users));
    }
  }
  return {...state,edited:snapshot.edited,deleted:snapshot.deleted,touched:true};
}
function foldCommentMutation(state,activity,uid){
  if(!state||state.deleted)return false;
  if(activity.kind==='comment-reaction-set'){
    if(state.legacyReactions)return false;
    const users=state.reactions.get(activity.reaction);
    if(users.has(uid)===activity.enabled)return false;
    if(activity.enabled)users.add(uid);else users.delete(uid);
  }else{
    if(own(state.original,'mergedCommentV1')||state.original.authorUid!==uid)return false;
    if(activity.kind==='comment-delete')state.deleted=true;
    else{
      if(state.text===activity.text&&state.type===activity.type)return false;
      state.text=activity.text;state.type=activity.type;state.edited=true;
    }
  }
  state.touched=true;
  return true;
}
function commentStates(row,comments){
  if(!comments||(own(row,'history')&&!Array.isArray(row.history)))return null;
  const states=new Map();
  for(const comment of comments){const state=initialCommentState(comment);if(!state||own(comment,'mergedCommentV1')&&comment.mergedCommentV1.sourceTaskKey===row.id)return null;states.set(comment.id,state);}
  const history=row.history??[],ids=new Set();let lastRevision=0;
  for(const entry of history){
    if(!record(entry)||!own(entry,'commentMutationV1'))continue;
    const event=entry.commentMutationV1,activity=canonicalTaskCommentMutationV1(event?.activity);
    if(!exact(entry,['id','author','text','createdAt','commentMutationV1'])||!eventId(entry.id)||ids.has(entry.id)||!author(entry.author)||!stamp(entry.createdAt)||!exact(event,['actorUid','revision','activity'])||!requestId(event.actorUid)||!revision(event.revision)||event.revision<=lastRevision||!Number.isSafeInteger(row.revision)||event.revision>row.revision||!activity||entry.text!==mutationMessage(activity)||!foldCommentMutation(states.get(activity.commentId),activity,event.actorUid))return null;
    ids.add(entry.id);lastRevision=event.revision;
  }
  return states;
}
function effectiveComment(state){
  return {...commentCopy(state.original),type:state.type,text:state.deleted?deletedCommentText:state.text};
}
function interactionProjection(state,writable,options){
  const canEdit=writable===true&&!state.deleted&&!own(state.original,'mergedCommentV1')&&state.original.authorUid===options.uid&&options.owns(state.original)===true;
  return {edited:state.edited,deleted:state.deleted,canEdit,canDelete:canEdit,canReact:writable===true&&!state.deleted&&!state.legacyReactions,legacyReactions:state.legacyReactions,
    reactions:taskCommentReactionsV1.map(reaction=>({reaction,count:state.deleted?0:state.reactions.get(reaction).size,mine:!state.deleted&&state.reactions.get(reaction).has(options.uid)}))};
}
function validInteraction(v,scope,comment){
  if(!exact(v,['edited','deleted','canEdit','canDelete','canReact','legacyReactions','reactions'])||!['edited','deleted','canEdit','canDelete','canReact','legacyReactions'].every(k=>typeof v[k]==='boolean')||v.canEdit!==v.canDelete||(v.deleted&&(comment.text!==deletedCommentText||v.canEdit||v.canReact))||(v.legacyReactions&&v.canReact)||(!scope?.canWriteShared&&(v.canEdit||v.canReact))||!dense(v.reactions,taskCommentReactionsV1.length)||v.reactions.length!==taskCommentReactionsV1.length)return false;
  return v.reactions.every((r,i)=>exact(r,['reaction','count','mine'])&&r.reaction===taskCommentReactionsV1[i]&&Number.isSafeInteger(r.count)&&r.count>=0&&typeof r.mine==='boolean'&&(!r.mine||r.count>0)&&(!v.deleted||r.count===0));
}
export function buildTaskCommentMutationV1(row,activity,actor){
  const canonical=canonicalTaskCommentMutationV1(activity),comments=reviewedThread(row),states=commentStates(row,comments);
  if(!canonical||!states||!requestId(actor?.uid)||!author(actor.author)||!stamp(actor.now)||!eventId(actor.eventId)||!revision(actor.revision)||actor.revision!==row.revision+1||(row.history??[]).some(entry=>entry?.id===actor.eventId))return null;
  if(canonical.kind!=='comment-reaction-set'&&actor.owns!==true)return null;
  if(!foldCommentMutation(states.get(canonical.commentId),canonical,actor.uid))return null;
  const message=mutationMessage(canonical);
  return {event:{id:actor.eventId,author:actor.author,text:message,createdAt:actor.now,commentMutationV1:{actorUid:actor.uid,revision:actor.revision,activity:canonical}},message};
}
export function projectTaskCommentPreviewV1(row,writable){
  const comments=reviewedComments(row),states=commentStates(row,comments);
  if(!states)return null;
  return {total:comments.length,recent:comments.slice(-recentLimit).map(comment=>effectiveComment(states.get(comment.id))),canAppend:writable===true&&comments.length<maxComments};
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
// Use the exact same fold as normal comment display/write. Do not copy
// task-specific mutation events or rewrite their original revisions/receipts.
// Untouched legacy comments retain the previous merge representation.
export function mergeTaskCommentThreadsV1(source,target,sourceKey,targetKey){
  if(!key(sourceKey,768)||!key(targetKey,768)||sourceKey===targetKey)return null;
  const sc=reviewedThread(source),tc=reviewedThread(target);
  const strict=comment=>exact(comment,[...commentKeys,...(own(comment,'authorUid')?['authorUid']:[]),...(own(comment,'replyTo')?['replyTo']:[]),...(own(comment,'mergedCommentV1')?['mergedCommentV1']:[])])&&(!own(comment,'authorUid')||requestId(comment.authorUid));
  if(!sc||!tc||!sc.every(strict)||!tc.every(strict))return null;
  const ss=commentStates(source,sc),ts=commentStates(target,tc);if(!ss||!ts)return null;
  const comments=[...tc],byId=new Map(tc.map(comment=>[comment.id,comment]));
  for(const original of sc){
    const state=ss.get(original.id),previous=byId.get(original.id);
    if(previous){
      // Equal raw records are not equivalent when their event streams differ.
      if(state.touched||ts.get(original.id)?.touched||!exact(previous,Object.keys(original))||Object.keys(original).some(k=>previous[k]!==original[k]))return null;
      continue;
    }
    if(!state.touched){comments.push(original);continue;}
    const snapshot={sourceTaskKey:original.mergedCommentV1?.sourceTaskKey??sourceKey,edited:state.edited,deleted:state.deleted};
    if(snapshot.sourceTaskKey===targetKey)return null;
    if(!state.deleted){
      const reactions=Object.fromEntries([...state.reactions].filter(([,users])=>users.size).map(([reaction,users])=>[reaction,[...users].sort()]));
      if(Object.keys(reactions).length)snapshot.reactions=reactions;
    }
    const comment={...effectiveComment(state),...(own(original,'replyTo')?{replyTo:original.replyTo}:{}),mergedCommentV1:snapshot};
    if(!initialCommentState(comment))return null;
    comments.push(comment);
  }
  const candidate={...target,comments};
  if(comments.length>maxComments||!commentStates(candidate,reviewedThread(candidate)))return null;
  return {comments,addedComments:comments.length-tc.length};
}
export function validTaskCommentThreadQueryV1(v){
  return exact(v,['taskKey','expectedRevision','offset'])&&key(v.taskKey,768)&&revision(v.expectedRevision)&&Number.isSafeInteger(v.offset)&&v.offset>=0&&v.offset<maxComments&&v.offset%taskCommentPageSizeV1===0;
}
export function projectTaskCommentThreadV1(row,query,writable,options=null){
  if(!validTaskCommentThreadQueryV1(query)||!record(row)||(own(row,'id')&&row.id!==query.taskKey)||row.revision!==query.expectedRevision)return null;
  const comments=reviewedThread(row),states=commentStates(row,comments);
  if(!states||(query.offset!==0&&query.offset>=comments.length)||options!==null&&(!requestId(options.uid)||typeof options.owns!=='function'))return null;
  return {taskKey:query.taskKey,revision:row.revision,offset:query.offset,total:comments.length,
    comments:comments.slice(query.offset,query.offset+taskCommentPageSizeV1).map(comment=>{const state=states.get(comment.id);return {...effectiveComment(state),replyTo:comment.replyTo??'',...(options?{interaction:interactionProjection(state,writable,options)}:{})};}),
    canAppend:writable===true&&comments.length<maxComments};
}
export function validTaskCommentThreadV1(v,query,scope){
  if(!validTaskCommentThreadQueryV1(query)||!exact(v,['taskKey','revision','offset','total','comments','canAppend'])||v.taskKey!==query.taskKey||v.revision!==query.expectedRevision||v.offset!==query.offset||!Number.isSafeInteger(v.total)||v.total<0||v.total>maxComments||(v.offset!==0&&v.offset>=v.total)||typeof v.canAppend!=='boolean'||(v.canAppend&&(scope?.canWriteShared!==true||v.total>=maxComments))||!dense(v.comments,taskCommentPageSizeV1)||v.comments.length!==Math.min(v.total-v.offset,taskCommentPageSizeV1))return false;
  const ids=new Set(v.comments.map(comment=>comment?.id)),seen=new Set();
  if(ids.size!==v.comments.length)return false;
  for(const comment of v.comments){
    if(!(exact(comment,[...commentKeys,'replyTo'])||exact(comment,[...commentKeys,'replyTo','interaction'])&&validInteraction(comment.interaction,scope,comment))||!validComment(comment)||(comment.replyTo!==''&&(!key(comment.replyTo,120)||(!seen.has(comment.replyTo)&&(v.offset===0||ids.has(comment.replyTo))))))return false;
    seen.add(comment.id);
  }
  return true;
}
export function prepareTaskActivityV1({scope,row,thread,expectedRevision,requestId:opId,activity}={}){
  if(scope?.status!=='bound'||scope.canWriteShared!==true||!['editor','admin'].includes(scope.role)||!requestId(scope.uid)||!requestId(scope.roomId))return {status:'forbidden'};
  if(row?.revision!==expectedRevision)return {status:'stale'};
  const intent={taskKey:row?.id,expectedRevision,requestId:opId,activity};
  if(!validTaskActivityCommandV1(intent))return {status:'invalid-request'};
  const currentThread=validTaskCommentThreadV1(thread,{taskKey:row.id,expectedRevision,offset:thread?.offset},scope)?thread:null;
  const target=currentThread?.comments.find(comment=>comment.id===activity.commentId),interaction=target?.interaction;
  const mutation=isTaskCommentMutationV1(activity);
  const eligible=activity.kind==='checklist-set'?validTaskCollectionsV1(row.collections)&&row.collections.checklist.some(item=>item.id===activity.itemId&&item.done!==activity.done):mutation?Boolean(interaction&&(activity.kind==='comment-edit'?interaction.canEdit:activity.kind==='comment-delete'?interaction.canDelete:interaction.canReact&&interaction.reactions.some(r=>r.reaction===activity.reaction&&r.mine!==activity.enabled))):validTaskCommentPreviewV1(row.commentPreview)&&row.commentPreview.canAppend&&(activity.kind!=='comment-reply'||currentThread?.canAppend&&currentThread.comments.some(comment=>comment.id===activity.replyTo&&!comment.interaction?.deleted));
  if(!eligible)return {status:'invalid-request'};
  return {status:'ready',intent:Object.freeze({...intent,activity:Object.freeze({...activity})})};
}
// Build a narrow patch without changing the source. The caller must derive
// actor/time/new ID from a verified room transaction and append audit history.
export function buildTaskActivityPatchV1(row,activity,actor){
  if(!record(row)||!validActivity(activity)||isTaskCommentMutationV1(activity)||!author(actor?.author)||!stamp(actor?.now))return null;
  if(activity.kind==='checklist-set'){
    const lists=projectTaskCollectionsV1(row),item=lists?.checklist.find(value=>value.id===activity.itemId);
    if(!item||item.done===activity.done)return null;
    const checklist=lists.checklist.map(value=>value.id===item.id?{...value,done:activity.done}:value);
    const message='\u30c1\u30a7\u30c3\u30af\u30ea\u30b9\u30c8\u300c'+item.text+'\u300d\u3092'+(activity.done?'\u5b8c\u4e86':'\u672a\u5b8c\u4e86')+'\u306b\u3057\u307e\u3057\u305f\u3002';
    return {patch:{checklist},message};
  }
  const comments=reviewedComments(row),states=commentStates(row,comments);
  if(!states||comments.length>=maxComments||!key(actor.commentId,120)||comments.some(item=>item.id===actor.commentId))return null;
  const reply=activity.kind==='comment-reply';
  if((own(actor,'uid')&&!requestId(actor.uid))||(reply&&(!requestId(actor.uid)||!reviewedThread(row)?.some(comment=>comment.id===activity.replyTo&&!states.get(comment.id)?.deleted))))return null;
  const comment={id:actor.commentId,author:actor.author,...(own(actor,'uid')?{authorUid:actor.uid}:{}),type:activity.type,text:activity.text.trim(),createdAt:actor.now,...(reply?{replyTo:activity.replyTo}:{})};
  return {patch:{comments:[...comments,comment]},message:activity.type+(reply?'\u3067\u8fd4\u4fe1\u3057\u307e\u3057\u305f\u3002':'\u3092\u8ffd\u52a0\u3057\u307e\u3057\u305f\u3002')};
}
