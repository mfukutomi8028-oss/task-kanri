import { scopedWorkflowMutationTargets } from './board-workflow-scope-v1.mjs';
import { planFormalRecurringCompletion } from './board-recurring-task-v1.mjs';
import { verifyHistoricalTaskReferenceIndex, projectRecurringDeleteReferences, sourceSeries } from './task-reference-index-v1.mjs';
// Ver.134 deletion protocol.  This file has no Firebase or DOM dependency so the
// non-production harness can exercise exactly the conflict decisions used by app.js.

export function normalizeRevision(value) {
  const revision = typeof value === 'number'
    ? value
    : (typeof value === 'string' && /^(?:0|[1-9]\d*)$/.test(value) ? Number(value) : NaN);
  return Number.isSafeInteger(revision) && revision >= 0 ? revision : 0;
}

export function isValidRevision(value) {
  return (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0)
    || (typeof value === 'string' && /^(?:0|[1-9]\d*)$/.test(value) && Number.isSafeInteger(Number(value)));
}

// Ver.133 data did not always persist revision.  Missing is the legacy zero;
// malformed values are still rejected rather than being silently repaired.
export function isCanonicalRevision(value) {
  return typeof value === 'undefined' || isValidRevision(value);
}

export function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export function semanticProjection(record) {
  const internal = new Set(['revision', 'createdAt', 'updatedAt', 'createdBy', 'updatedBy', 'operationId', 'history', 'lastChange', 'id']);
  const source = record && typeof record === 'object' ? record : {};
  const projection = {};
  for (const key of Object.keys(source).sort()) {
    if (!internal.has(key)) projection[key] = source[key];
  }
  return stableJson(projection);
}

function taskDescriptor(id, value) {
  return { id, revision: normalizeRevision(value?.revision), projection: semanticProjection(value) };
}

function relatedDescriptor(id, value, relationName) {
  return {
    id,
    revision: normalizeRevision(value?.revision),
    relation: String(value?.[relationName] || ''),
    projection: semanticProjection(value)
  };
}

function sameDescriptors(left, right, includeRevision) {
  const fields = includeRevision ? ['id', 'revision', 'relation', 'projection'] : ['id', 'relation', 'projection'];
  return left.length === right.length && left.every(item => right.some(other => fields.every(field => item[field] === other[field])));
}

export function captureDeleteBaseFromRoot(id, root) {
  const task = root?.tasks?.[id];
  if (!task) return { id, task: null, schedules: [], knowledge: [] };
  return {
    id,
    task: taskDescriptor(id, task),
    schedules: Object.entries(root?.schedules || {})
      .filter(([, value]) => value?.relatedTaskId === id)
      .map(([scheduleId, value]) => relatedDescriptor(scheduleId, value, 'relatedTaskId')),
    knowledge: Object.entries(root?.knowledge || {})
      .filter(([, value]) => value?.taskId === id)
      .map(([knowledgeId, value]) => relatedDescriptor(knowledgeId, value, 'taskId'))
  };
}

function hasKnowledgeOwnershipMismatch(taskId, task, knowledge) {
  const knowledgeId = String(task?.knowledgeId || '');
  if (!knowledgeId) return false;
  const linked = knowledge?.[knowledgeId];
  return Boolean(linked && String(linked.taskId || '') !== taskId);
}

// ready-to-delete: the complete observed record set is unchanged.
// stale-local-state: only revision metadata changed, so a single refreshed retry is safe.
// remote-content-changed: a user-visible field, relation, unknown field, or record set changed.
export function classifyDeleteConflict(base, root) {
  const current = captureDeleteBaseFromRoot(base.id, root);
  if (!current.task) return { kind: 'already-deleted', changes: ['task'] };
  if (!base.task || !isCanonicalRevision(root?.tasks?.[base.id]?.revision)) {
    return { kind: 'transaction-aborted-or-invariant-failure', changes: ['invalid task revision'] };
  }
  if (hasKnowledgeOwnershipMismatch(base.id, root?.tasks?.[base.id], root?.knowledge)) {
    return { kind: 'transaction-aborted-or-invariant-failure', changes: ['knowledge ownership mismatch'] };
  }
  const invalidRelatedRevision = [
    ...Object.entries(root?.schedules || {}).filter(([, value]) => value?.relatedTaskId === base.id),
    ...Object.entries(root?.knowledge || {}).filter(([, value]) => value?.taskId === base.id)
  ].some(([, value]) => !isCanonicalRevision(value?.revision));
  if (invalidRelatedRevision) return { kind: 'transaction-aborted-or-invariant-failure', changes: ['invalid related revision'] };

  const sameTaskSemantic = current.task.projection === base.task?.projection;
  const sameScheduleSemantic = sameDescriptors(base.schedules || [], current.schedules, false);
  const sameKnowledgeSemantic = sameDescriptors(base.knowledge || [], current.knowledge, false);
  if (!sameTaskSemantic || !sameScheduleSemantic || !sameKnowledgeSemantic) {
    const changes = [];
    if (!sameTaskSemantic) changes.push('task');
    if (!sameScheduleSemantic) changes.push('related schedules');
    if (!sameKnowledgeSemantic) changes.push('linked knowledge');
    return { kind: 'remote-content-changed', changes };
  }

  const sameTaskRevision = current.task.revision === base.task?.revision;
  const sameScheduleRevision = sameDescriptors(base.schedules || [], current.schedules, true);
  const sameKnowledgeRevision = sameDescriptors(base.knowledge || [], current.knowledge, true);
  return sameTaskRevision && sameScheduleRevision && sameKnowledgeRevision
    ? { kind: 'ready-to-delete', changes: [], current }
    : { kind: 'stale-local-state', changes: [], current };
}

export function planDeleteMutation(base, root) {
  const source = root && typeof root === 'object' ? root : {};
  const classification = classifyDeleteConflict(base, source);
  if (classification.kind !== 'ready-to-delete') return { action: 'abort', ...classification, latestRoot: source };

  const task = source.tasks?.[base.id];
  const nextRoot = {
    ...source,
    tasks: { ...(source.tasks || {}) },
    schedules: { ...(source.schedules || {}) },
    knowledge: { ...(source.knowledge || {}) }
  };
  delete nextRoot.tasks[base.id];

  const affectedPaths = [`tasks/${base.id}`];
  for (const [scheduleId, schedule] of Object.entries(source.schedules || {})) {
    if (schedule?.relatedTaskId !== base.id) continue;
    nextRoot.schedules[scheduleId] = {
      ...schedule,
      relatedTaskId: '',
      revision: normalizeRevision(schedule.revision) + 1
    };
    affectedPaths.push(`schedules/${scheduleId}`);
  }
  for (const [knowledgeId, knowledge] of Object.entries(source.knowledge || {})) {
    if (knowledge?.taskId !== base.id) continue;
    delete nextRoot.knowledge[knowledgeId];
    affectedPaths.push(`knowledge/${knowledgeId}`);
  }
  return { action: 'commit', kind: 'committed', nextRoot, affectedPaths, latestRoot: source };
}

// Formal single-task deletion preparation. The Firebase Rules validate every
// leaf of the atomic multi-location commit. This planner only prepares a narrow
// patch from complete, authoritative collection reads.
const scopedDeleteCollections=['tasks','schedules','knowledge','taskStarts','workflowSharedV1','taskRefsV1','taskRefsV1Meta','taskDeletionV1','knowledgeDeletionV1'];
const scopedDeleteMap=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const scopedDeleteOwn=(value,key)=>Object.hasOwn(value,key);
const scopedDeleteKey=value=>typeof value==='string'&&value.length>0&&!/[.#$/\[\]\x00-\x1f\x7f]/.test(value)&&!['__proto__','constructor','prototype'].includes(value)&&new TextEncoder().encode(value).length<=768;
const scopedDeleteId=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(value)&&!['__proto__','constructor','prototype'].includes(value);
const scopedDeleteInteger=value=>Number.isSafeInteger(value)&&value>=0;
const scopedDeleteRevision=value=>Number.isSafeInteger(value)&&value>=1&&value<Number.MAX_SAFE_INTEGER;
const scopedDeleteFail=reason=>({ok:false,reason});
function scopedDeleteScope(scope,roomId){
  return scope?.status==='bound'&&['editor','admin'].includes(scope.role)&&scopedDeleteKey(roomId)&&roomId===scope.roomId&&scopedDeleteId(scope.uid)&&typeof scope.displayName==='string'&&scope.displayName.length>0&&scope.displayName.length<=64;
}
function scopedDeleteRecordMap(value){
  return scopedDeleteMap(value)&&Object.entries(value).every(([id,record])=>scopedDeleteId(id)&&scopedDeleteMap(record));
}
function scopedDeleteProjection(root){
  // The guard is optional only when there is no shared workflow to protect.
  // It is a scalar, not a collection; the graph may also have a revision mirror.
  if(!scopedDeleteMap(root)||Object.keys(root).some(key=>!scopedDeleteCollections.includes(key)&&key!=='workflowRelationGuardV1')
    ||!scopedDeleteCollections.every(key=>scopedDeleteOwn(root,key)
      &&(root[key]===null||(['taskRefsV1Meta','workflowSharedV1'].includes(key)?scopedDeleteMap(root[key]):scopedDeleteRecordMap(root[key])))))return null;
  const projection=Object.fromEntries(scopedDeleteCollections.map(key=>[key,root[key]??{}]));
  projection.workflowRelationGuardV1=root.workflowRelationGuardV1??null;
  projection.workflowMutationTargets=scopedWorkflowMutationTargets(root.workflowSharedV1,root.workflowRelationGuardV1,projection.tasks);
  const meta=projection.taskRefsV1Meta;
  const metaFields=['version','complete','initialTaskCount','initialScheduleCount','initialLinkedSchedules','initialLinkedTaskReferences'];
  if(Object.keys(meta).length!==metaFields.length||!metaFields.every(key=>scopedDeleteOwn(meta,key))
    ||meta.version!==1||meta.complete!==true
    ||!['initialTaskCount','initialScheduleCount','initialLinkedSchedules','initialLinkedTaskReferences'].every(key=>scopedDeleteInteger(meta[key])))return null;
  return projection;
}
// The series context is private and may only be supplied after checking the
// complete reference index. Each edge must remain inside the deletion set.
function recurringDeleteLinks(task,id){
  const recurrence=task.recurrence??'none',seriesId=task.recurrenceRule?.seriesId??'';
  if(typeof recurrence!=='string'||typeof seriesId!=='string')return null;
  const links=[['nextRecurringTaskId',task.nextRecurringTaskId??''],['recurringParentId',task.recurringParentId??''],
    ['recurrenceSeriesId',seriesId||(recurrence&&recurrence!=='none'?id:'')]];
  if(links.some(([,target])=>target!==''&&!scopedDeleteId(target)))return null;
  return links.filter(([,target])=>target!=='');
}
function scopedDeleteCapture({scope,roomId,id,root}={},series=null){
  if(!scopedDeleteScope(scope,roomId)||!scopedDeleteId(id))return scopedDeleteFail('scope-or-id');
  const shared=series?.shared??scopedDeleteProjection(root);
  if(!shared)return scopedDeleteFail('incomplete-or-invalid-shared-projection');
  const {tasks,schedules,knowledge,taskStarts,workflowMutationTargets,taskRefsV1,taskRefsV1Meta,taskDeletionV1,knowledgeDeletionV1}=shared;
  if(!scopedDeleteOwn(tasks,id))return scopedDeleteFail('missing-task');
  if(scopedDeleteOwn(taskDeletionV1,id))return scopedDeleteFail('task-fenced');
  if(workflowMutationTargets===null||workflowMutationTargets.has(id))return scopedDeleteFail('workflow-protected');
  if(!series&&!verifyHistoricalTaskReferenceIndex({tasks,schedules,taskRefsV1,taskDeletionV1}).ok)return scopedDeleteFail('task-reference-index-incomplete');
  const task=tasks[id];
  if(task.id!==id||!scopedDeleteRevision(task.revision))return scopedDeleteFail('invalid-task');
  const recurrence=task.recurrence??'none';
  const seriesId=task.recurrenceRule?.seriesId??'';
  const outgoing=series?recurringDeleteLinks(task,id):null;
  if(series?(!series.ids.has(id)||!outgoing||(!series.partial&&outgoing.some(([,target])=>!series.ids.has(target))))
    :(typeof recurrence!=='string'||typeof seriesId!=='string'
    ||recurrence!=='none'||seriesId!==''||(task.nextRecurringTaskId??'')!==''||(task.recurringParentId??'')!==''))return scopedDeleteFail('series-protected');
  if(typeof (task.duplicateOf??'')!=='string')return scopedDeleteFail('invalid-task');
  if(task.duplicateOf)return scopedDeleteFail('duplicate-protected');
  const incoming=taskRefsV1[id]?.tasks??{};
  if(Object.keys(incoming).length){
    const duplicate=Object.values(incoming).some(fields=>scopedDeleteMap(fields)&&scopedDeleteOwn(fields,'duplicateOf'));
    if(duplicate||!series||(!series.partial&&Object.keys(incoming).some(source=>!series.ids.has(source))))
      return scopedDeleteFail(duplicate?'duplicate-protected':'series-protected');
  }
  if(typeof (task.knowledgeId??'')!=='string')return scopedDeleteFail('invalid-task');
  const knowledgeId=task.knowledgeId??'';
  const relatedSchedules=Object.fromEntries(Object.entries(schedules).filter(([,record])=>record.relatedTaskId===id));
  const relatedKnowledge=Object.fromEntries(Object.entries(knowledge).filter(([,record])=>record.taskId===id));
  let linkedKnowledge=null;
  if(knowledgeId){
    linkedKnowledge=knowledge[knowledgeId]??null;
    if(!scopedDeleteMap(linkedKnowledge)||linkedKnowledge.id!==knowledgeId||linkedKnowledge.taskId!==id
      ||!scopedDeleteRevision(linkedKnowledge.revision)||!scopedDeleteOwn(relatedKnowledge,knowledgeId)
      ||Object.keys(relatedKnowledge).length!==1)return scopedDeleteFail('knowledge-ownership');
    if(scopedDeleteOwn(knowledgeDeletionV1,knowledgeId))return scopedDeleteFail('knowledge-fenced');
  }else if(Object.keys(relatedKnowledge).length)return scopedDeleteFail('knowledge-ownership');
  if(Object.entries(relatedSchedules).some(([key,value])=>value.id!==key||!scopedDeleteRevision(value.revision))
    ||Object.entries(relatedKnowledge).some(([key,value])=>value.id!==key||!scopedDeleteRevision(value.revision)))return scopedDeleteFail('invalid-related-record');
  const start=scopedDeleteOwn(taskStarts,id)?taskStarts[id]:null;
  if(start!==null&&(!scopedDeleteMap(start)||!scopedDeleteRevision(start.revision)||typeof start.date!=='string'))return scopedDeleteFail('invalid-start');
  const taskRefs=scopedDeleteOwn(taskRefsV1,id)?taskRefsV1[id]:null;
  const fingerprint=stableJson({task,schedules:relatedSchedules,knowledge:relatedKnowledge,start,taskRefs,taskRefsV1Meta});
  const base={roomId,uid:scope.uid,displayName:scope.displayName,id,fingerprint};
  return {ok:true,base,shared,start,relatedSchedules,linkedKnowledge,knowledgeId,taskRefs,outgoing};
}
export function captureScopedDeleteBase(args={}){
  const result=scopedDeleteCapture(args);
  return result.ok?{ok:true,base:result.base}:result;
}
export function prepareScopedDelete({scope,roomId,root,base,now}={}){
  if(!scopedDeleteMap(base)||!scopedDeleteInteger(now)||now===0)return scopedDeleteFail('invalid-confirmation');
  const current=scopedDeleteCapture({scope,roomId,id:base.id,root});
  if(!current.ok)return current;
  if(stableJson(base)!==stableJson(current.base))return scopedDeleteFail('confirmation-changed');
  return buildScopedDeleteUpdates(current,scope,now);
}
function buildScopedDeleteUpdates(current,scope,now){
  const {base,shared,start,relatedSchedules,linkedKnowledge,knowledgeId,outgoing}=current,id=base.id,task=shared.tasks[id];
  const legacy=planDeleteMutation(captureDeleteBaseFromRoot(id,shared),shared);
  if(legacy.action!=='commit')return scopedDeleteFail(legacy.kind);
  const updates={};
  for(const path of legacy.affectedPaths){
    const [collection,key]=path.split('/');
    const next=legacy.nextRoot[collection][key];
    updates[path]=collection==='schedules'?{...next,updatedAt:now,updatedBy:scope.displayName}:null;
  }
  for(const scheduleId of Object.keys(relatedSchedules))updates['taskRefsV1/'+id+'/schedules/'+scheduleId]=null;
  for(const [kind,target] of outgoing??[])updates['taskRefsV1/'+target+'/tasks/'+id+'/'+kind]=null;
  if(start!==null)updates['taskStarts/'+id]=null;
  const knowledgeRevision=linkedKnowledge?.revision??0;
  updates['taskDeletionV1/'+id]={actorUid:scope.uid,deletedBy:scope.displayName,deletedAt:now,
    taskRevision:task.revision,startRevision:start?.revision??0,knowledgeId,knowledgeRevision};
  if(linkedKnowledge)updates['knowledgeDeletionV1/'+knowledgeId]={knowledgeRevision,taskId:id,
    taskRevision:task.revision,deletedBy:scope.displayName,deletedAt:now};
  return {ok:true,requiresAtomicRulesCommit:true,updates};
}

// Prepare deletion of a closed recurrence component. Keep the existing
// per-task cleanup/receipt protocol, and remove every outgoing task edge.
// Partial components cannot use this path; Rules independently enforce closure.
export function prepareScopedSeriesDelete({scope,roomId,root,confirmationBases,now}={}){
  if(!scopedDeleteScope(scope,roomId))return scopedDeleteFail('scope-or-id');
  if(!scopedDeleteInteger(now)||now===0||!Array.isArray(confirmationBases)
    ||confirmationBases.length<1||confirmationBases.length>20000
    ||!Array.from(confirmationBases).every(base=>scopedDeleteMap(base)&&scopedDeleteId(base.id)&&scopedDeleteMap(base.task)))return scopedDeleteFail('invalid-confirmation');
  const ids=new Set(confirmationBases.map(base=>base.id));
  if(ids.size!==confirmationBases.length)return scopedDeleteFail('invalid-confirmation');
  const shared=scopedDeleteProjection(root);
  if(!shared)return scopedDeleteFail('incomplete-or-invalid-shared-projection');
  if(!verifyHistoricalTaskReferenceIndex(shared).ok)return scopedDeleteFail('task-reference-index-incomplete');
  const updates={};
  for(const base of confirmationBases){
    const conflict=classifyDeleteConflict(base,shared);
    if(conflict.kind!=='ready-to-delete')return scopedDeleteFail(conflict.kind==='stale-local-state'?'confirmation-changed':conflict.kind);
    const current=scopedDeleteCapture({scope,roomId,id:base.id,root},{ids,shared});
    if(!current.ok)return current;
    const result=buildScopedDeleteUpdates(current,scope,now);
    if(!result.ok)return result;
    for(const [path,value] of Object.entries(result.updates)){
      if(Object.hasOwn(updates,path))return scopedDeleteFail('invalid-confirmation');
      updates[path]=value;
    }
  }
  return {ok:true,requiresAtomicRulesCommit:true,updates};
}

// Candidate for a confirmed partial series deletion without creating a new
// occurrence. No authorization is inferred from this client projection:
// the Rules independently check the immutable migration guard and receipts.
export function prepareScopedPartialSeriesDelete({scope,roomId,root,confirmationBases,selectedId,now,successor=null}={}){
  if(!scopedDeleteScope(scope,roomId))return scopedDeleteFail('scope-or-id');
  if(!scopedDeleteInteger(now)||now===0||!scopedDeleteId(selectedId)
    ||!Array.isArray(confirmationBases)||confirmationBases.length<1||confirmationBases.length>20000
    ||!Array.from(confirmationBases).every(base=>scopedDeleteMap(base)&&scopedDeleteId(base.id)&&scopedDeleteMap(base.task)))return scopedDeleteFail('invalid-confirmation');
  const ids=new Set(confirmationBases.map(base=>base.id));
  if(ids.size!==confirmationBases.length||!ids.has(selectedId))return scopedDeleteFail('invalid-confirmation');
  const shared=scopedDeleteProjection(root);
  if(!shared)return scopedDeleteFail('incomplete-or-invalid-shared-projection');
  if(!verifyHistoricalTaskReferenceIndex(shared).ok)return scopedDeleteFail('task-reference-index-incomplete');
  const seriesId=sourceSeries(shared.tasks[selectedId],selectedId);
  if(!seriesId||[...ids].some(id=>sourceSeries(shared.tasks[id],id)!==seriesId))return scopedDeleteFail('series-protected');
  const updates={};
  let after=shared;
  for(const base of confirmationBases){
    const conflict=classifyDeleteConflict(base,shared);
    if(conflict.kind!=='ready-to-delete')return scopedDeleteFail(conflict.kind==='stale-local-state'?'confirmation-changed':conflict.kind);
    const current=scopedDeleteCapture({scope,roomId,id:base.id,root},{ids,shared,partial:true});
    if(!current.ok)return current;
    const result=buildScopedDeleteUpdates(current,scope,now);
    if(!result.ok)return result;
    result.updates['taskDeletionV1/'+base.id].recurrenceSeriesId=seriesId;
    for(const [path,value] of Object.entries(result.updates)){
      if(Object.hasOwn(updates,path))return scopedDeleteFail('invalid-confirmation');
      updates[path]=value;
    }
    const legacy=planDeleteMutation(base,after);
    if(legacy.action!=='commit')return scopedDeleteFail(legacy.kind);
    after=legacy.nextRoot;
  }
  // Reuse the completion authority for the successor, but never persist a
  // fictitious completed parent or its outgoing edge: that parent is deleted.
  if(successor!==null){
    if(ids.size!==1||!scopedDeleteMap(successor)||Object.hasOwn(shared.tasks,successor.id))return scopedDeleteFail('invalid-successor');
    const parent=shared.tasks[selectedId];
    const completedParent={...parent,status:'完了',completedAt:now,updatedAt:now,
      updatedBy:scope.displayName,revision:parent.revision+1,nextRecurringTaskId:successor.id,
      recurrenceRule:{...parent.recurrenceRule,generatedCount:(parent.recurrenceRule?.generatedCount??0)+1}};
    const planned=planFormalRecurringCompletion({scope,roomId,currentParent:parent,completedParent,child:successor});
    if(!planned.ok)return scopedDeleteFail(planned.error);
    const prefix='rooms/'+roomId+'/';
    for(const [absolute,value] of Object.entries(planned.patch)){
      const path=absolute.slice(prefix.length);
      if(path==='tasks/'+selectedId||path==='taskRefsV1/'+successor.id+'/tasks/'+selectedId+'/nextRecurringTaskId')continue;
      if(Object.hasOwn(updates,path))return scopedDeleteFail('invalid-successor');
      updates[path]=value;
    }
    updates['taskDeletionV1/'+selectedId].successorId=successor.id;
    after={...after,tasks:{...after.tasks,[successor.id]:successor}};
  }
  const projected=projectRecurringDeleteReferences({before:shared,after,deletedIds:[...ids],selectedId,
    createdTaskId:successor?.id??'',historicalBaseline:true});
  if(!projected.ok)return scopedDeleteFail(projected.reason);
  return {ok:true,requiresAtomicRulesCommit:true,updates};
}

const DELETE_COLLECTIONS = ['tasks', 'schedules', 'knowledge'];

function cloneCollections(collections = {}) {
  return Object.fromEntries(DELETE_COLLECTIONS.map(collection => [collection, { ...(collections[collection] || {}) }]));
}

function pathParts(path) {
  const parts = String(path || '').split('/');
  const collectionIndex = parts.findIndex(part => DELETE_COLLECTIONS.includes(part));
  return collectionIndex < 0 ? null : { collection: parts[collectionIndex], id: parts[collectionIndex + 1] || '' };
}

function barrierKey(collection, id) {
  return `${collection}/${id}`;
}

function isAcknowledged(entry, value) {
  if (entry.expected == null) return typeof value === 'undefined';
  // A related schedule is acknowledged by the committed link-clear, or by a
  // causally later revision.  The latter may legitimately relink or delete
  // the schedule before this client observes the committed value.
  if (entry.collection === 'schedules') {
    if (typeof value === 'undefined') return true;
    if (!value) return false;
    const expectedRevision = normalizeRevision(entry.expected.revision);
    const receivedRevision = normalizeRevision(value.revision);
    return (String(value.relatedTaskId || '') === '' && receivedRevision >= expectedRevision)
      || receivedRevision > expectedRevision;
  }
  // An atomic skip creates a deterministic successor with an immutable
  // operation ID. RTDB elides empty fields and may deliver a later revision
  // before the first listener acknowledgement; do not pin the local snapshot.
  if (entry.collection === 'tasks' && entry.expected.operationId === entry.id) {
    return Boolean(value) && value.id === entry.id && value.operationId === entry.id
      && normalizeRevision(value.revision) >= normalizeRevision(entry.expected.revision);
  }
  return Boolean(value) && stableJson(value) === stableJson(entry.expected);
}

function withCollections(state, collections, barrier) {
  return {
    ...state,
    collections,
    deleteBaseRoot: cloneCollections(collections),
    barrier
  };
}

// This reducer is intentionally Firebase/DOM-free.  A commit may update only
// affected paths.  Until each such path is observed by its own collection
// listener, an old, partial, or empty listener value cannot remove unrelated
// display/cache/raw-base records or resurrect the committed deletion.
export function reduceDeleteSync(state, action) {
  const current = state && typeof state === 'object' ? state : {};
  const type = action?.type;
  if (type === 'abort-delete') return current;
  if (type === 'reset-room') {
    return action.roomId === current.roomId ? current : { ...current, roomId: action.roomId, barrier: null };
  }

  if (type === 'apply-delete-commit' || type === 'apply-already-deleted' || type === 'apply-delete-target') {
    const collections = cloneCollections(current.collections || current.deleteBaseRoot);
    const root = action.snapshot && typeof action.snapshot === 'object' ? action.snapshot : {};
    const affected = { ...(current.barrier?.affected || {}) };
    for (const path of action.affectedPaths || []) {
      const parsed = pathParts(path);
      if (!parsed?.id) continue;
      const source = root?.[parsed.collection]?.[parsed.id];
      if (source == null) delete collections[parsed.collection][parsed.id];
      else collections[parsed.collection][parsed.id] = source;
      if (type !== 'apply-delete-target') {
        affected[barrierKey(parsed.collection, parsed.id)] = {
          collection: parsed.collection,
          id: parsed.id,
          expected: source == null ? null : source,
          acknowledged: false
        };
      }
    }
    const barrier = type !== 'apply-delete-target'
      ? { roomId: action.roomId || current.roomId, phase: 'committed-awaiting-ack', affected }
      : current.barrier || null;
    return withCollections(current, collections, barrier);
  }

  if (type !== 'receive-subscription' || action.roomId !== current.roomId || !DELETE_COLLECTIONS.includes(action.collection)) return current;
  const collection = action.collection;
  const incoming = action.value && typeof action.value === 'object' ? action.value : {};
  const collections = cloneCollections(current.collections || current.deleteBaseRoot);
  const next = { ...collections[collection] };
  const barrier = current.barrier?.roomId === current.roomId && current.barrier.phase === 'committed-awaiting-ack'
    ? { ...current.barrier, affected: { ...current.barrier.affected } }
    : null;
  const hasBarrier = Boolean(barrier);

  for (const [id, value] of Object.entries(incoming)) {
    const entry = barrier?.affected[barrierKey(collection, id)];
    if (entry && !isAcknowledged(entry, value)) continue;
    next[id] = value;
    if (entry) barrier.affected[barrierKey(collection, id)] = { ...entry, acknowledged: true };
  }
  for (const id of Object.keys(next)) {
    if (Object.prototype.hasOwnProperty.call(incoming, id)) continue;
    const key = barrierKey(collection, id);
    const entry = barrier?.affected[key];
    if (entry && action.complete !== false && isAcknowledged(entry, undefined)) {
      delete next[id];
      barrier.affected[key] = { ...entry, acknowledged: true };
    } else if (!hasBarrier && action.complete !== false) {
      delete next[id];
    }
  }
  if (barrier && action.complete !== false) {
    for (const [key, entry] of Object.entries(barrier.affected)) {
      if (entry.collection !== collection || Object.prototype.hasOwnProperty.call(incoming, entry.id)) continue;
      if (isAcknowledged(entry, undefined)) {
        delete next[entry.id];
        barrier.affected[key] = { ...entry, acknowledged: true };
      }
    }
  }

  collections[collection] = next;
  let nextBarrier = barrier;
  if (barrier && Object.values(barrier.affected).every(entry => entry.acknowledged)) {
    nextBarrier = { ...barrier, phase: 'acknowledged', affected: {} };
  }
  return withCollections(current, collections, nextBarrier);
}
