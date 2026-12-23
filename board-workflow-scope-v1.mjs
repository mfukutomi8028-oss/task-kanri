// Formal workflow reads replace the two mixed legacy subscriptions with two
// strictly separated subtrees. This is a client boundary, not a Rules grant.
const map=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const safeSegment=value=>typeof value==='string'&&value.length>0&&!/[.#$/\[\]\x00-\x1f\x7f]/.test(value)&&!['__proto__','constructor','prototype'].includes(value);
const allowed={shared:new Set(['dependencies','dependencyRevision','relations','relationRevision','archives','duplicates']),personal:new Set(['reminders','inbox','savedView'])};
function partition(value,kind){
  if(value===null)return {};
  if(!map(value)||Object.entries(value).some(([key,item])=>!allowed[kind].has(key)||
    (key==='relationRevision'?(!Number.isSafeInteger(item)||item<1||!map(value.relations)||!Object.keys(value.relations).length):key==='dependencyRevision'?(!Number.isSafeInteger(item)||item<0||!map(value.dependencies)||!Object.keys(value.dependencies).length):!map(item))))throw Error('invalid-workflow-partition');
  return value;
}
// This invariant is shared by the relation writer, frozen migration review
// and deletion planning. A null graph is the canonical empty RTDB value.
const relationId=value=>safeSegment(value)&&/^[A-Za-z0-9_-]{1,128}$/.test(value);
const validArchive=value=>map(value)&&Object.keys(value).length===3&&Number.isSafeInteger(value.archivedAt)&&value.archivedAt>0&&typeof value.archivedBy==='string'&&value.archivedBy.length>0&&value.archivedBy.length<=64&&['manual','auto','duplicate'].includes(value.reason);
export function validReciprocalWorkflowRelations(graph,taskExists=()=>true){
  return graph===null||map(graph)&&Object.keys(graph).length>0&&Object.entries(graph).every(([from,row])=>
    relationId(from)&&taskExists(from)&&map(row)&&Object.keys(row).length>0&&Object.entries(row).every(([to,flag])=>
      relationId(to)&&from!==to&&flag===true&&taskExists(to)&&Object.hasOwn(graph,to)&&map(graph[to])&&Object.hasOwn(graph[to],from)&&graph[to][from]===true));
}

// A merged source has exactly one shared row, one duplicate archive and one
// immutable task link. Targets are never sources, so no chain can hide the
// surviving record. Used by migration and by every scoped task planner.
export function validWorkflowDuplicates(shared,tasks){
  if(!map(tasks)||['duplicates','archives'].some(key=>Object.hasOwn(shared,key)&&!map(shared[key])))return false;
  const duplicates=shared.duplicates??{},archives=shared.archives??{};
  const live=id=>relationId(id)&&Object.hasOwn(tasks,id)&&tasks[id]?.id===id;
  return Object.entries(duplicates).every(([id,row])=>live(id)&&map(row)&&Object.keys(row).length===3&&row.targetId!==id&&live(row.targetId)
      &&Number.isSafeInteger(row.mergedAt)&&row.mergedAt>0&&typeof row.mergedBy==='string'&&row.mergedBy.length>0&&row.mergedBy.length<=64
      &&tasks[id].duplicateOf===row.targetId&&!Object.hasOwn(duplicates,row.targetId)&&!tasks[row.targetId].duplicateOf
      &&Object.hasOwn(archives,id)&&archives[id]?.reason==='duplicate')
    &&Object.entries(archives).every(([id,row])=>row?.reason!=='duplicate'||Object.hasOwn(duplicates,id))
    &&Object.entries(tasks).every(([id,row])=>!row?.duplicateOf||Object.hasOwn(duplicates,id));
}

// Canonical topological certificate for a directed dependency graph. A
// forward edge means that the source has the target as a prerequisite. Any
// strict order along these edges excludes a cycle, regardless of UI ordering.
// Derive both rank and inverse edge from one graph, without recursive walks.
export function buildWorkflowDependencyOrder(graph,taskExists=()=>true){
  const record=value=>map(value)&&[Object.prototype,null].includes(Object.getPrototypeOf(value));
  if(graph!==null&&!record(graph))throw Error('invalid-workflow-graph');
  const incoming={},adjacent=new Map(),degree=new Map();
  for(const [from,row] of Object.entries(graph??{})){
    if(!relationId(from)||!taskExists(from)||!record(row)||!Object.keys(row).length)throw Error('invalid-workflow-graph');
    for(const [to,flag] of Object.entries(row)){
      if(!relationId(to)||from===to||flag!==true||!taskExists(to))throw Error('invalid-workflow-graph');
      if(!adjacent.has(from))adjacent.set(from,[]);
      if(!adjacent.has(to))adjacent.set(to,[]);
      adjacent.get(from).push(to);
      if(!degree.has(from))degree.set(from,0);
      degree.set(to,(degree.get(to)??0)+1);
      if(!Object.hasOwn(incoming,to))incoming[to]={};
      incoming[to][from]=true;
    }
  }
  const queue=[...degree.keys()].filter(id=>degree.get(id)===0).sort(),ranks={};
  for(let i=0;i<queue.length;i++){
    const id=queue[i];ranks[id]=i;
    for(const to of adjacent.get(id).sort()){
      const next=degree.get(to)-1;degree.set(to,next);if(next===0)queue.push(to);
    }
  }
  if(queue.length!==degree.size)throw Error('dependency-cycle');
  return {incoming,ranks};
}

// Construct the entire next certificate and the exact selected-row delta
// from one coherent graph revision. The server independently checks every
// changed edge and retires the old slot; no parent/whole-room write is granted.
export function planWorkflowDependencyUpdate({roomId,graph,revision,id,ids,taskExists=()=>true}){
  if(!safeSegment(roomId)||roomId.length>60||!Number.isSafeInteger(revision)||revision<0||revision===Number.MAX_SAFE_INTEGER||
    !relationId(id)||!taskExists(id)||!Array.isArray(ids)||ids.some(peer=>!relationId(peer)||peer===id||!taskExists(peer))||new Set(ids).size!==ids.length)throw Error('invalid-workflow-graph');
  const before=buildWorkflowDependencyOrder(graph,taskExists);
  const previous=Object.hasOwn(graph??{},id)?Object.keys(graph[id]):[],desired=new Set(ids),old=new Set(previous);
  const changed=[...new Set([...previous,...ids])].filter(peer=>old.has(peer)!==desired.has(peer));
  if(!changed.length)return {patch:{},graph:graph??{}};
  const next=Object.fromEntries(Object.entries(graph??{}).map(([key,row])=>[key,{...row}]));
  if(ids.length)next[id]=Object.fromEntries(ids.map(peer=>[peer,true]));else delete next[id];
  const after=buildWorkflowDependencyOrder(next,taskExists),version=revision+1,slot=version%2?'a':'b',prior=slot==='a'?'b':'a';
  const root='rooms/'+roomId+'/',shared=root+'workflowSharedV1/',order=root+'workflowDependencyOrderV1/',patch={};
  for(const [to,row] of Object.entries(before.incoming))for(const from of Object.keys(row))patch[order+prior+'/incoming/'+to+'/'+from]=null;
  for(const key of Object.keys(before.ranks))patch[order+prior+'/ranks/'+key]=null;
  for(const [to,row] of Object.entries(after.incoming))for(const from of Object.keys(row))patch[order+slot+'/incoming/'+to+'/'+from]=true;
  for(const [key,rank] of Object.entries(after.ranks))patch[order+slot+'/ranks/'+key]=rank;
  for(const peer of changed)patch[shared+'dependencies/'+id+'/'+peer]=desired.has(peer)?true:null;
  patch[root+'workflowDependencyRevisionV1']={revision:version,slot,taskId:id,peerId:changed[0],linked:desired.has(changed[0])};
  patch[shared+'dependencyRevision']=Object.keys(next).length?version:null;
  return {patch,graph:next};
}

// Prepare one complete merge from two raw task records and one coherent shared
// snapshot. The caller supplies the existing canonical record builder. This
// is not authorization: Rules independently bind both revisions, the forward
// and reverse duplicate rows, the archive and every moved relation pair.
export function planWorkflowDuplicateMerge({scope,roomId,source,target,sourceTask,targetTask,expectedSourceRevision,expectedTargetRevision,shared,relationVersion=0,taskExists=()=>false,buildMergedRecords,now}={}){
  const fail=error=>({ok:false,error}),integer=value=>Number.isSafeInteger(value)&&value>=0,has=(value,key)=>Object.hasOwn(value,key);
  if(scope?.status!=='bound'||scope.roomId!==roomId||!safeSegment(roomId)||roomId.length>60||!['editor','admin'].includes(scope.role)||typeof scope.displayName!=='string'||!scope.displayName||scope.displayName.length>12)return fail('permission-denied');
  if(!relationId(source)||!relationId(target)||source===target||!integer(now)||now===0||typeof buildMergedRecords!=='function')return fail('invalid-duplicate-merge');
  for(const [id,row] of [[source,sourceTask],[target,targetTask]])if(!map(row)||row.id!==id)return fail('unknown-task-reference');
  if(![expectedSourceRevision,expectedTargetRevision].every(value=>integer(value)&&value>0&&value<Number.MAX_SAFE_INTEGER)||sourceTask.revision!==expectedSourceRevision||targetTask.revision!==expectedTargetRevision)return fail('revision-or-relation-mismatch');
  if(!map(shared))return fail('invalid-workflow-graph');
  const {duplicates={},archives={},dependencies={}}=shared,relations=shared.relations??null;
  if(![duplicates,archives].every(map)||sourceTask.duplicateOf||targetTask.duplicateOf||[source,target].some(id=>has(duplicates,id))
    ||Object.values(duplicates).some(row=>row?.targetId===source))return fail('duplicate-chain');
  if([source,target].some(id=>has(archives,id)))return fail('duplicate-archived');
  // Finishing a pending occurrence here would end its series without the
  // existing successor or skip decision. Only its own writer may do that.
  if((sourceTask.recurrence??'none')!=='none'&&sourceTask.status!=='\u5b8c\u4e86')return fail('duplicate-pending-recurrence');
  let order;
  try{order=buildWorkflowDependencyOrder(Object.keys(dependencies).length?dependencies:null,taskExists);}catch{return fail('invalid-workflow-graph');}
  if(has(order.ranks,source))return fail('duplicate-source-dependency');
  if(!validReciprocalWorkflowRelations(relations,taskExists))return fail('invalid-workflow-graph');
  // The builder keeps the newest comments/history and first checklist rows.
  // Refuse a merge that would exceed retention instead of dropping records.
  const list=(row,key)=>row[key]??[];
  if([sourceTask,targetTask].some(row=>['tags','comments','checklist','history'].some(key=>!Array.isArray(list(row,key)))))return fail('duplicate-unsupported-record');
  if([sourceTask,targetTask].some(row=>list(row,'history').length>=80)||list(sourceTask,'comments').length+list(targetTask,'comments').length>300||list(sourceTask,'checklist').length+list(targetTask,'checklist').length>120)return fail('duplicate-over-capacity');
  const {sourceNext,targetNext}=buildMergedRecords(sourceTask,targetTask,source,target,now,scope.displayName);
  const root='rooms/'+roomId+'/',base=root+'workflowSharedV1/',patch={
    [root+'tasks/'+source]:sourceNext,
    [root+'tasks/'+target]:targetNext,
    [root+'taskRefsV1/'+target+'/duplicates/'+source]:true,
    [base+'duplicates/'+source]:{targetId:target,mergedAt:now,mergedBy:scope.displayName},
    [base+'archives/'+source]:{archivedAt:now,archivedBy:scope.displayName,reason:'duplicate'}
  };
  // Move every source pair in the same relation revision, without rewriting
  // unrelated pairs or a pair that the target already has.
  const peers=relations!==null&&has(relations,source)?Object.keys(relations[source]):[];
  if(peers.length){
    if(!integer(relationVersion)||relationVersion===Number.MAX_SAFE_INTEGER)return fail('invalid-workflow-revision');
    const revision=relationVersion+1;let edges=Object.values(relations).reduce((sum,row)=>sum+Object.keys(row).length,0);
    const pair=(from,to,value)=>{patch[base+'relations/'+from+'/'+to]=value;patch[base+'relations/'+to+'/'+from]=value;edges+=value?2:-2;};
    for(const peer of peers){
      pair(source,peer,null);
      if(peer!==target&&!(has(relations,target)&&has(relations[target],peer)))pair(target,peer,true);
    }
    patch[root+'workflowRelationRevisionV1']={revision,taskId:source,peerId:peers[0],linked:false,empty:edges===0};
    patch[base+'relationRevision']=edges===0?null:revision;
  }
  return {ok:true,patch};
}

// Return all incident task IDs only from an inspected shared snapshot.
// The immutable migration guard and the coherent dependency revision are
// required for nonempty graphs. Server Rules independently check the actual
// active inverse index and endpoints, including races after this read.
export function scopedWorkflowMutationTargets(shared,guard,tasks){
  if(shared===null||map(shared)&&Object.keys(shared).length===0)return new Set();
  if(guard!==true||!map(shared)||!map(tasks)||Object.keys(shared).some(k=>!['relations','relationRevision','dependencies','dependencyRevision','archives','duplicates'].includes(k)))return null;
  const live=id=>Object.hasOwn(tasks,id)&&tasks[id]?.id===id,targets=new Set();
  if(Object.hasOwn(shared,'relations')){
    if(!map(shared.relations)||!validReciprocalWorkflowRelations(shared.relations,live))return null;
    for(const id of Object.keys(shared.relations))targets.add(id);
  }else if(Object.hasOwn(shared,'relationRevision'))return null;
  if(Object.hasOwn(shared,'relationRevision')&&(!Number.isSafeInteger(shared.relationRevision)||shared.relationRevision<1))return null;
  if(Object.hasOwn(shared,'dependencies')){
    if(!map(shared.dependencies)||!Object.keys(shared.dependencies).length||!Number.isSafeInteger(shared.dependencyRevision)||shared.dependencyRevision<0)return null;
    try{for(const id of Object.keys(buildWorkflowDependencyOrder(shared.dependencies,live).ranks))targets.add(id);}
    catch{return null;}
  }else if(Object.hasOwn(shared,'dependencyRevision'))return null;
  if(!validWorkflowDuplicates(shared,tasks))return null;
  if(Object.hasOwn(shared,'archives')){
    if(!Object.keys(shared.archives).length)return null;
    for(const [id,row] of Object.entries(shared.archives)){
      if(!relationId(id)||!live(id)||!validArchive(row))return null;
      targets.add(id);
    }
  }
  if(Object.hasOwn(shared,'duplicates')){
    if(!Object.keys(shared.duplicates).length)return null;
    // Both endpoints stay fenced: the source row and the surviving target.
    for(const [id,row] of Object.entries(shared.duplicates)){targets.add(id);targets.add(row.targetId);}
  }
  return targets.size?targets:null;
}

export function createScopedWorkflowReader({scope,readScope,db,sdk,onChange,canWrite=()=>false,canWriteRelations=canWrite,canWriteDependencies=canWrite,canWriteArchives=canWrite,canWriteDuplicates=canWrite,buildMergedRecords=null,readTaskIds=()=>null,readTaskRecord=()=>null}={}){
  if(scope?.status!=='bound'||!safeSegment(scope.roomId)||scope.roomId.length>60||!safeSegment(scope.uid)||!/^[A-Za-z0-9_-]{1,128}$/.test(scope.uid)||typeof readScope!=='function'||!db||typeof sdk?.ref!=='function'||typeof sdk?.onValue!=='function'||typeof onChange!=='function')throw Error('invalid-workflow-scope');
  const paths={shared:`rooms/${scope.roomId}/workflowSharedV1`,personal:`boardPrivateV1/${scope.roomId}/${scope.uid}/workflowV1`};
  const values={shared:{},personal:{}},states={shared:'loading',personal:'loading'},stops=[];
  let started=false,disposed=false;
  function dispose(){
    if(disposed)return;
    disposed=true;values.shared={};values.personal={};states.shared='error';states.personal='error';
    for(const stop of stops.splice(0))try{stop();}catch{}
  }
  function active(){
    if(!disposed&&readScope()!==scope)dispose();
    return !disposed;
  }
  function read(){
    active();const statesNow=Object.values(states);
    return {state:statesNow.includes('error')?'error':statesNow.every(value=>value==='ready')?'ready':'loading',shared:values.shared,personal:values.personal};
  }
  function receive(kind,value,failed=false){
    if(!active())return;
    try{if(failed)throw Error('workflow-read-failed');values[kind]=partition(value,kind);states[kind]='ready';}
    catch{values[kind]={};states[kind]='error';}
    onChange(read());
  }
  function start(){
    if(started||!active())return;
    started=true;
    for(const kind of ['shared','personal']){
      if(!active())break;
      try{
        const stop=sdk.onValue(sdk.ref(db,paths[kind]),snapshot=>receive(kind,snapshot.val()),()=>receive(kind,null,true));
        if(typeof stop==='function'){if(active())stops.push(stop);else stop();}
      }catch{receive(kind,null,true);}
    }
  }
  // Keep the existing subscriptions as the only presentation/cache owner.
  // The readiness adapter defaults to false until actual Rules are proven.
  const fail=(error,conflict=false)=>({ok:false,error,...(conflict?{conflict:true}:{})});
  const integer=value=>Number.isSafeInteger(value)&&value>=0;
  const key=value=>safeSegment(value)&&new TextEncoder().encode(value).length<=768;
  const reminder=value=>map(value)&&Object.keys(value).length===3&&integer(value.at)&&value.at>0&&typeof value.note==='string'&&value.note.length<=240&&integer(value.updatedAt);
  const sameReminder=(a,b)=>a===null||b===null?a===b:reminder(a)&&reminder(b)&&a.at===b.at&&a.note===b.note&&a.updatedAt===b.updatedAt;
  const available=()=>active()&&canWrite()===true&&read().state==='ready'&&typeof sdk.runTransaction==='function';
  const archivesAvailable=()=>active()&&canWriteArchives()===true&&read().state==='ready'&&typeof sdk.runTransaction==='function';
  async function transact(path,expected,next,same,ready=available){
    if(!ready())return fail('write-not-available');
    let matched=false,cold=false;
    try{
      const result=await sdk.runTransaction(sdk.ref(db,path),current=>{
        matched=false;
        if(!ready())return;
        // A cold null may precede the actual server value. A null probe can
        // only acknowledge success if the expected value was also null.
        if(current===null&&expected!==null&&!cold){cold=true;return null;}
        if(!same(current,expected))return;
        matched=true;return next;
      },{applyLocally:false});
      if(!ready())return fail('write-not-available');
      if(!result.committed||!matched||!same(result.snapshot?.val(),next))return fail('revision-or-relation-mismatch',true);
      return {ok:true};
    }catch(error){return fail(active()?String(error?.code||error?.message||'write-failed'):'write-not-available');}
  }
  async function writeReminder(id,item,user=scope.displayName,expected){
    if(!available()||user!==scope.displayName)return fail('write-not-available');
    if(!key(id))return fail('invalid-reminder');
    const previous=values.personal.reminders?.[id]??null;
    if(previous!==null&&!reminder(previous))return fail('invalid-reminder');
    const base=expected===undefined?previous:expected;
    if(base!==null&&!reminder(base))return fail('invalid-reminder');
    if(!sameReminder(previous,base))return fail('revision-or-relation-mismatch',true);
    const next=item===null?null:{at:item?.at,note:item?.note??'',updatedAt:Date.now()};
    if(next!==null&&(!map(item)||!reminder(next)))return fail('invalid-reminder');
    return transact(paths.personal+'/reminders/'+id,base===null?null:{...base},next,sameReminder);
  }
  async function markInboxRead(id,isRead,user=scope.displayName,expected){
    if(!available()||user!==scope.displayName)return fail('write-not-available');
    if(!key(id)||typeof isRead!=='boolean')return fail('invalid-inbox-read');
    const item=values.personal.inbox?.[id];
    if(!map(item)||typeof item.taskId!=='string'||!item.taskId||!integer(item.readAt))return fail('invalid-inbox-read');
    const base=expected===undefined?item.readAt:expected;
    if(!integer(base))return fail('invalid-inbox-read');
    if(base!==item.readAt)return fail('revision-or-relation-mismatch',true);
    return transact(paths.personal+'/inbox/'+id+'/readAt',base,isRead?Date.now():0,(a,b)=>a===b);
  }
  // Create-only: an existing notice, including its read state, always wins.
  const inboxTypes=['assign','status','comment','mention','reply','reaction'];
  const sameInboxEvent=(a,b)=>a===null||b===null?a===b:map(a)&&map(b)&&Object.keys(b).every(k=>a[k]===b[k]);
  async function createInboxEvent(id,event,user=scope.displayName){
    if(!available()||user!==scope.displayName)return fail('write-not-available');
    const text=(value,max)=>typeof value==='string'?value.slice(0,max):'';
    const item={taskId:event?.taskId,type:event?.type,title:text(event?.title,120),body:text(event?.body,300),actor:text(event?.actor,64),createdAt:Math.min(event?.createdAt,Date.now()),readAt:0};
    if(!key(id)||id.length>180||!relationId(item.taskId)||!inboxTypes.includes(item.type)||!item.title||!item.actor||!integer(item.createdAt)||item.createdAt===0)return fail('invalid-inbox-event');
    if(Object.hasOwn(values.personal.inbox??{},id))return fail('revision-or-relation-mismatch',true);
    return transact(paths.personal+'/inbox/'+id,null,item,sameInboxEvent);
  }
  // The UID-owned view is a single complete preference, never a shared map.
  const sortKeys=['due','priority','updated','assignee','title'];
  const directions=['asc','desc'];
  function validSavedView(value){
    if(!map(value)||Object.keys(value).length!==4||!['list','board','timeline'].includes(value.taskLayout)||!['deadline','status','assignee'].includes(value.taskGrouping)||!integer(value.updatedAt))return false;
    const sort=value.columnSort;
    return map(sort)&&Object.keys(sort).length===4&&sortKeys.includes(sort.key)&&directions.includes(sort.direction)&&['none',...sortKeys].includes(sort.secondaryKey)&&sort.secondaryKey!==sort.key&&directions.includes(sort.secondaryDirection);
  }
  function sameSavedView(a,b){
    if(a===null||b===null)return a===b;
    return validSavedView(a)&&validSavedView(b)&&a.taskLayout===b.taskLayout&&a.taskGrouping===b.taskGrouping&&a.updatedAt===b.updatedAt&&['key','direction','secondaryKey','secondaryDirection'].every(k=>a.columnSort[k]===b.columnSort[k]);
  }
  const copySavedView=value=>value===null?null:{...value,columnSort:{...value.columnSort}};
  async function writeSavedView(view,user=scope.displayName,expected){
    if(!available()||user!==scope.displayName)return fail('write-not-available');
    const previous=values.personal.savedView??null,base=expected===undefined?previous:expected;
    if(!validSavedView(view)||(previous!==null&&!validSavedView(previous))||(base!==null&&!validSavedView(base)))return fail('invalid-saved-view');
    if(!sameSavedView(previous,base))return fail('revision-or-relation-mismatch',true);
    return transact(paths.personal+'/savedView',copySavedView(base),copySavedView(view),sameSavedView);
  }
  // Both shared graph writers use coherent subscription revisions and
  // acknowledged atomic updates, with independent server witnesses.
  const ownRow=(graph,id)=>graph&&Object.hasOwn(graph,id)?graph[id]:{};
  const idList=(ids,self)=>Array.isArray(ids)&&ids.every(id=>key(id)&&id!==self)&&new Set(ids).size===ids.length;
  const sameList=(left,right)=>left.length===right.length&&left.every(id=>right.includes(id));
  function validGraph(graph){
    return graph===null||map(graph)&&Object.keys(graph).length>0&&Object.entries(graph).every(([id,row])=>key(id)&&map(row)&&Object.keys(row).length>0&&Object.entries(row).every(([peer,flag])=>key(peer)&&peer!==id&&flag===true));
  }
  function sameGraph(a,b){
    if(a===null||b===null)return a===b;
    return validGraph(a)&&validGraph(b)&&Object.keys(a).length===Object.keys(b).length&&Object.entries(a).every(([id,row])=>Object.hasOwn(b,id)&&sameList(Object.keys(row),Object.keys(b[id])));
  }
  const dependencyMarkerPath='rooms/'+scope.roomId+'/workflowDependencyRevisionV1';
  const validDependencyMarker=value=>map(value)&&Object.keys(value).length===5&&integer(value.revision)&&value.revision>0&&value.slot===(value.revision%2?'a':'b')&&relationId(value.taskId)&&relationId(value.peerId)&&value.taskId!==value.peerId&&typeof value.linked==='boolean';
  const dependenciesAvailable=()=>active()&&canWriteDependencies()===true&&read().state==='ready';
  async function writeDependencies(id,ids,expected){
    if(!dependenciesAvailable()||!['editor','admin'].includes(scope.role)||typeof sdk.get!=='function'||typeof sdk.update!=='function')return fail('write-not-available');
    if(!relationId(id)||!idList(ids,id)||!ids.every(relationId))return fail('invalid-workflow-graph');
    const current=values.shared.dependencies??null,mirror=values.shared.dependencyRevision??null;
    if(!validGraph(current))return fail('invalid-workflow-graph');
    const previous=Object.keys(ownRow(current,id)),base=expected===undefined?previous:expected;
    if(!idList(base,id)||!base.every(relationId))return fail('invalid-workflow-graph');
    if(!sameList(previous,base))return fail('revision-or-relation-mismatch',true);
    if(sameList(previous,ids))return {ok:true,noChange:true};
    let known;
    try{known=readTaskIds();}catch{return fail('task-inventory-unavailable');}
    if(!(known instanceof Set)||!known.has(id)||[...previous,...ids].some(peer=>!known.has(peer)))return fail('unknown-task-reference');
    // A nonempty graph with no revision is not a certified migrated graph.
    if(current!==null&&!integer(mirror))return fail('invalid-workflow-revision');
    let version=mirror;
    try{
      if(version===null){
        const marker=(await sdk.get(sdk.ref(db,dependencyMarkerPath))).val();
        if(!dependenciesAvailable())return fail('write-not-available');
        if(marker!==null&&!validDependencyMarker(marker))return fail('invalid-workflow-revision');
        version=marker?.revision??0;
      }
      if(!integer(version)||version===Number.MAX_SAFE_INTEGER)return fail('invalid-workflow-revision');
      if(!dependenciesAvailable())return fail('write-not-available');
      if((values.shared.dependencyRevision??null)!==mirror||!sameGraph(values.shared.dependencies??null,current))return fail('revision-or-relation-mismatch',true);
      let plan;
      try{plan=planWorkflowDependencyUpdate({roomId:scope.roomId,graph:current,revision:version,id,ids,taskExists:key=>known.has(key)});}
      catch(error){return fail(error?.message==='dependency-cycle'?'dependency-cycle':'invalid-workflow-graph');}
      await sdk.update(sdk.ref(db),plan.patch);
      if(!dependenciesAvailable())return fail('write-not-available');
      return {ok:true};
    }catch(error){
      if(!dependenciesAvailable())return fail('write-not-available');
      // For a cached empty graph a newer nonempty marker is not enough to
      // commit: server Rules require the actual previous slot to disappear.
      // On denial read the marker once; never silently retry.
      if(integer(version))try{
        const marker=(await sdk.get(sdk.ref(db,dependencyMarkerPath))).val();
        if(!dependenciesAvailable())return fail('write-not-available');
        if(validDependencyMarker(marker)&&marker.revision!==version)return fail('revision-or-relation-mismatch',true);
      }catch{/* Keep the original failure. */}
      return fail(active()?String(error?.code||error?.message||'write-failed'):'write-not-available');
    }
  }
  // The revision mirrored inside a nonempty shared graph is delivered in the
  // same onValue snapshot as the graph. Do not bind an old cached graph to a
  // newly fetched revision. Only an initial/empty graph needs one marker read;
  // its durable emptiness flag and the server CAS prevent stale writes.
  const markerPath=`rooms/${scope.roomId}/workflowRelationRevisionV1`;
  const validMarker=value=>map(value)&&Object.keys(value).length===5&&integer(value.revision)&&value.revision>0&&relationId(value.taskId)&&relationId(value.peerId)&&value.taskId!==value.peerId&&typeof value.linked==='boolean'&&typeof value.empty==='boolean';
  const relationsAvailable=()=>active()&&canWriteRelations()===true&&read().state==='ready';
  async function writeRelations(id,ids,expected){
    if(!relationsAvailable()||!['editor','admin'].includes(scope.role)||typeof sdk.get!=='function'||typeof sdk.update!=='function')return fail('write-not-available');
    if(!relationId(id)||!idList(ids,id)||!ids.every(relationId))return fail('invalid-workflow-graph');
    const current=values.shared.relations??null,mirror=values.shared.relationRevision??null;
    if(!validReciprocalWorkflowRelations(current))return fail('invalid-workflow-graph');
    const previous=Object.keys(ownRow(current,id)),base=expected===undefined?previous:expected;
    if(!idList(base,id)||!base.every(relationId))return fail('invalid-workflow-graph');
    if(!sameList(previous,base))return fail('revision-or-relation-mismatch',true);
    const desired=new Set(ids),old=new Set(previous);
    const changed=[...new Set([...previous,...ids])].filter(peer=>old.has(peer)!==desired.has(peer));
    if(!changed.length)return {ok:true,noChange:true};
    let known;
    try{known=readTaskIds();}catch{return fail('task-inventory-unavailable');}
    if(!(known instanceof Set)||!known.has(id)||changed.some(peer=>!known.has(peer)))return fail('unknown-task-reference');
    let version=mirror;
    try{
      if(version===null){
        const marker=(await sdk.get(sdk.ref(db,markerPath))).val();
        if(!relationsAvailable())return fail('write-not-available');
        if(marker!==null&&!validMarker(marker))return fail('invalid-workflow-revision');
        if(marker!==null&&(current!==null||!marker.empty))return fail('revision-or-relation-mismatch',true);
        version=marker?.revision??0;
      }
      if(!integer(version)||version===Number.MAX_SAFE_INTEGER)return fail('invalid-workflow-revision');
      if(!relationsAvailable())return fail('write-not-available');
      // An atomic shared subscription update after the capture invalidates the
      // intent before sending. The server revision still guards later races.
      if((values.shared.relationRevision??null)!==mirror||!sameGraph(values.shared.relations??null,current))return fail('revision-or-relation-mismatch',true);
      const revision=version+1,empty=Object.values(current??{}).reduce((count,row)=>count+Object.keys(row).length,0)+changed.reduce((count,peer)=>count+(desired.has(peer)?2:-2),0)===0;
      const patch={};
      for(const peer of changed){
        const value=desired.has(peer)?true:null;
        patch[paths.shared+'/relations/'+id+'/'+peer]=value;
        patch[paths.shared+'/relations/'+peer+'/'+id]=value;
      }
      patch[markerPath]={revision,taskId:id,peerId:changed[0],linked:desired.has(changed[0]),empty};
      patch[paths.shared+'/relationRevision']=empty?null:revision;
      await sdk.update(sdk.ref(db),patch);
      if(!relationsAvailable())return fail('write-not-available');
      return {ok:true};
    }catch(error){
      if(!relationsAvailable())return fail('write-not-available');
      // Resolve a rejected stale CAS as a conflict, without automatic retry.
      if(integer(version))try{
        const marker=(await sdk.get(sdk.ref(db,markerPath))).val();
        if(!relationsAvailable())return fail('write-not-available');
        if(validMarker(marker)&&marker.revision!==version)return fail('revision-or-relation-mismatch',true);
      }catch{/* Keep the original failure if the scope no longer permits a read. */}
      return fail(active()?String(error?.code||error?.message||'write-failed'):'write-not-available');
    }
  }
  // Merge two existing tasks in one acknowledged update. The subscribed view is
  // normalized, so read both raw records once per explicit command; ordinary
  // editing gains no read, listener or retry.
  const duplicatesAvailable=()=>active()&&canWriteDuplicates()===true&&read().state==='ready';
  async function mergeDuplicate(source,target,expectedSourceRevision,expectedTargetRevision){
    if(!duplicatesAvailable()||!['editor','admin'].includes(scope.role)||typeof buildMergedRecords!=='function'||typeof sdk.get!=='function'||typeof sdk.update!=='function')return fail('write-not-available');
    if(!relationId(source)||!relationId(target)||source===target)return fail('invalid-duplicate-merge');
    const shared=values.shared,tasksPath='rooms/'+scope.roomId+'/tasks/';
    const value=async path=>(await sdk.get(sdk.ref(db,path))).val();
    // An initial migrated graph has no mirror; its durable marker is absent too.
    const needsMarker=Object.hasOwn(shared.relations??{},source)&&!Object.hasOwn(shared,'relationRevision');
    try{
      const [sourceTask,targetTask,marker]=await Promise.all([value(tasksPath+source),value(tasksPath+target),needsMarker?value(markerPath):null]);
      if(!duplicatesAvailable())return fail('write-not-available');
      if(marker!==null||values.shared!==shared)return fail('revision-or-relation-mismatch',true);
      let known;
      try{known=readTaskIds();}catch{return fail('task-inventory-unavailable');}
      if(!(known instanceof Set))return fail('task-inventory-unavailable');
      const plan=planWorkflowDuplicateMerge({scope,roomId:scope.roomId,source,target,sourceTask,targetTask,expectedSourceRevision,expectedTargetRevision,shared,relationVersion:shared.relationRevision??0,taskExists:id=>known.has(id),buildMergedRecords,now:Date.now()});
      if(!plan.ok)return fail(plan.error,plan.error==='revision-or-relation-mismatch');
      await sdk.update(sdk.ref(db),plan.patch);
      if(!duplicatesAvailable())return fail('write-not-available');
      return {ok:true};
    }catch(error){
      if(!duplicatesAvailable())return fail('write-not-available');
      // Distinguish a competing edit from a refusal; never resend the merge.
      try{
        const revisions=await Promise.all([value(tasksPath+source+'/revision'),value(tasksPath+target+'/revision')]);
        if(!duplicatesAvailable())return fail('write-not-available');
        if(revisions[0]!==expectedSourceRevision||revisions[1]!==expectedTargetRevision||values.shared!==shared)return fail('revision-or-relation-mismatch',true);
      }catch{/* Keep the original failure. */}
      return fail(String(error?.code||error?.message||'write-failed'));
    }
  }
  // Ordinary archives only modify their own leaf. Duplicate archives belong
  // to the atomic merge, never this independent writer. The candidate Rules
  // independently check eligibility and concurrent task changes.
  const sameArchive=(a,b)=>a===null||b===null?a===b:validArchive(a)&&validArchive(b)&&a.archivedAt===b.archivedAt&&a.archivedBy===b.archivedBy&&a.reason===b.reason;
  async function writeArchive(id,reason,expected,restore){
    if(!archivesAvailable()||!['editor','admin'].includes(scope.role))return fail('write-not-available');
    if(!key(id)||(!restore&&!['manual','auto'].includes(reason)))return fail('invalid-archive');
    let task;
    try{task=readTaskRecord(id);}catch{return fail('task-inventory-unavailable');}
    if(!map(task)||task.id!==id)return fail('unknown-task-reference');
    const archives=values.shared.archives??{},duplicates=values.shared.duplicates??{};
    if(task.duplicateOf||Object.hasOwn(duplicates,id))return fail('duplicate-archive-protected');
    const previous=Object.hasOwn(archives,id)?archives[id]:null,base=expected===undefined?previous:expected;
    if((previous!==null&&!validArchive(previous))||(base!==null&&!validArchive(base)))return fail('invalid-archive');
    if(!sameArchive(previous,base))return fail('revision-or-relation-mismatch',true);
    if(previous?.reason==='duplicate')return fail('duplicate-archive-protected');
    if(restore){
      if(previous===null)return fail('archive-missing',true);
      return transact(paths.shared+'/archives/'+id,{...base},null,sameArchive,archivesAvailable);
    }
    if(previous!==null)return fail('already-archived',true);
    const now=Date.now();
    if(task.status!=='\u5b8c\u4e86'||(reason==='auto'&&(!integer(task.completedAt)||task.completedAt===0||task.completedAt>=now-90*86400000)))return fail('archive-task-not-eligible');
    const next={archivedAt:now,archivedBy:scope.displayName,reason};
    if(!validArchive(next))return fail('invalid-archive');
    return transact(paths.shared+'/archives/'+id,null,next,sameArchive,archivesAvailable);
  }
  const archiveTask=(id,reason='manual',expected)=>writeArchive(id,reason,expected,false);
  const unarchiveTask=(id,expected)=>writeArchive(id,null,expected,true);
  return Object.freeze({start,read,dispose,writeReminder,markInboxRead,createInboxEvent,writeSavedView,writeDependencies,writeRelations,mergeDuplicate,archiveTask,unarchiveTask});
}
