// Formal knowledge creation shares the existing task and knowledge subscriptions.
// Only the two exact records are written; never read or transact on the room root.
export async function commitFormalKnowledgeLink({scope,roomId,db,available,currentTask,expectedTaskRevision,currentKnowledge,item,now,appendHistory,firebaseModules}) {
  if (typeof available !== 'function' || !available() || !db) throw new Error('write-not-available');
  const safeId=value=>typeof value==='string' && /^[A-Za-z0-9_-]{1,128}$/.test(value)
    && !['__proto__','constructor','prototype'].includes(value);
  const record=value=>value!==null && typeof value==='object' && !Array.isArray(value);
  const timestamp=value=>Number.isSafeInteger(value) && value>=0;
  const conflict=()=>{throw new Error('revision-or-relation-mismatch');};
  if (scope?.status!=='bound' || scope.roomId!==roomId || !safeId(roomId)
      || !['editor','admin'].includes(scope.role) || typeof scope.displayName!=='string'
      || !scope.displayName || scope.displayName.length>64) throw new Error('permission-denied');
  if (!record(currentTask) || !safeId(currentTask.id) || !Number.isSafeInteger(expectedTaskRevision)
      || expectedTaskRevision<1 || expectedTaskRevision>=Number.MAX_SAFE_INTEGER || currentTask.revision!==expectedTaskRevision
      || (Object.hasOwn(currentTask,'knowledgeId') && currentTask.knowledgeId!=='')
      || (Object.hasOwn(currentTask,'history') && !Array.isArray(currentTask.history)) || currentKnowledge!==null
      || !record(item) || !safeId(item.id) || item.taskId!==currentTask.id || item.revision!==0) conflict();
  if (item.author!==scope.displayName) throw new Error('permission-denied');
  const limits={title:80,summary:6000,symptom:6000,action:6000,checkpoint:6000};
  const fields=['id','taskId','author','createdAt','revision',...Object.keys(limits)];
  if (!timestamp(item.createdAt) || !timestamp(now) || now===0
      || Object.keys(item).some(key=>!fields.includes(key))
      || Object.entries(limits).some(([key,limit])=>typeof item[key]!=='string' || item[key].length>limit)
      || !item.title.trim() || !item.action.trim() || typeof appendHistory!=='function') throw new Error('invalid-input');
  const task=JSON.parse(JSON.stringify(currentTask));
  const knowledge=JSON.parse(JSON.stringify(item));
  const history=appendHistory(task.history,'\u30bf\u30b9\u30af\u3092\u30ca\u30ec\u30c3\u30b8\u5316\u3057\u307e\u3057\u305f\u3002');
  if (!Array.isArray(history)) throw new Error('invalid-input');
  const taskPath=`rooms/${roomId}/tasks/${task.id}`,knowledgePath=`rooms/${roomId}/knowledge/${knowledge.id}`;
  const patch={ [taskPath]:{...task,knowledgeId:knowledge.id,history,updatedAt:now,updatedBy:scope.displayName,revision:expectedTaskRevision+1},
    [knowledgePath]:{...knowledge,revision:1} };
  const {ref,update}=firebaseModules;
  if (!available()) throw new Error('write-not-available');
  // A rejection must not fall back to a separate task or knowledge save.
  await update(ref(db),patch);
  if (!available()) throw new Error('write-not-available');
  return {committed:true,affectedPaths:[taskPath,knowledgePath]};
}

// The immutable fence carries the exact revisions the user confirmed. RTDB
// deletes skip .validate, so Rules must check the fence in the same update.
export async function commitFormalKnowledgeDelete({scope,roomId,db,available,knowledgeId,expectedKnowledgeRevision,
  expectedTaskId,expectedTaskRevision,currentKnowledge,currentTask,now,appendHistory,firebaseModules}) {
  if (typeof available !== 'function' || !available() || !db) throw new Error('write-not-available');
  const safeId=value=>typeof value==='string' && /^[A-Za-z0-9_-]{1,128}$/.test(value)
    && !['__proto__','constructor','prototype'].includes(value);
  const record=value=>value!==null && typeof value==='object' && !Array.isArray(value);
  const revision=value=>Number.isSafeInteger(value) && value>=1;
  const conflict=()=>{throw new Error('revision-or-relation-mismatch');};
  if (scope?.status!=='bound' || scope.roomId!==roomId || !safeId(roomId)
      || !['editor','admin'].includes(scope.role) || typeof scope.displayName!=='string'
      || !scope.displayName || scope.displayName.length>64) throw new Error('permission-denied');
  if (!safeId(knowledgeId) || (expectedTaskId!=='' && !safeId(expectedTaskId))
      || !revision(expectedKnowledgeRevision) || !record(currentKnowledge)
      || currentKnowledge.id!==knowledgeId || currentKnowledge.revision!==expectedKnowledgeRevision
      || (Object.hasOwn(currentKnowledge,'taskId') ? currentKnowledge.taskId : '')!==expectedTaskId) conflict();
  if (!Number.isSafeInteger(now) || now<1) throw new Error('invalid-input');
  const roomPath=`rooms/${roomId}`;
  const patch={};
  if (currentTask===null) {
    if (expectedTaskRevision!==0) conflict();
  } else {
    if (!record(currentTask) || !safeId(expectedTaskId) || currentTask.id!==expectedTaskId
        || !revision(expectedTaskRevision) || expectedTaskRevision>=Number.MAX_SAFE_INTEGER
        || currentTask.revision!==expectedTaskRevision || currentTask.knowledgeId!==knowledgeId
        || (Object.hasOwn(currentTask,'history') && !Array.isArray(currentTask.history))) conflict();
    if (typeof appendHistory!=='function') throw new Error('invalid-input');
    const task=JSON.parse(JSON.stringify(currentTask));
    const history=appendHistory(task.history,'\u30ca\u30ec\u30c3\u30b8\u5316\u3092\u89e3\u9664\u3057\u307e\u3057\u305f\u3002');
    if (!Array.isArray(history)) throw new Error('invalid-input');
    patch[`${roomPath}/tasks/${expectedTaskId}`]={...task,knowledgeId:'',history,updatedAt:now,
      updatedBy:scope.displayName,revision:expectedTaskRevision+1};
  }
  patch[`${roomPath}/knowledge/${knowledgeId}`]=null;
  patch[`${roomPath}/knowledgeDeletionV1/${knowledgeId}`]={knowledgeRevision:expectedKnowledgeRevision,
    taskId:expectedTaskId,taskRevision:expectedTaskRevision,deletedBy:scope.displayName,deletedAt:now};
  const {ref,update}=firebaseModules;
  if (!available()) throw new Error('write-not-available');
  await update(ref(db),patch);
  if (!available()) throw new Error('write-not-available');
  return {committed:true,affectedPaths:Object.keys(patch)};
}
