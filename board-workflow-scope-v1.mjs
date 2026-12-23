// Formal workflow reads replace the two mixed legacy subscriptions with two
// strictly separated subtrees. This is a client boundary, not a Rules grant.
const map=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const safeSegment=value=>typeof value==='string'&&value.length>0&&!/[.#$/\[\]\x00-\x1f\x7f]/.test(value)&&!['__proto__','constructor','prototype'].includes(value);
const allowed={shared:new Set(['dependencies','relations','relationRevision','archives','duplicates']),personal:new Set(['reminders','inbox','savedView'])};
function partition(value,kind){
  if(value===null)return {};
  if(!map(value)||Object.entries(value).some(([key,item])=>!allowed[kind].has(key)||
    (key==='relationRevision'?(!Number.isSafeInteger(item)||item<1||!map(value.relations)||!Object.keys(value.relations).length):!map(item))))throw Error('invalid-workflow-partition');
  return value;
}
// This invariant is shared by the relation writer, frozen migration review
// and deletion planning. A null graph is the canonical empty RTDB value.
const relationId=value=>safeSegment(value)&&/^[A-Za-z0-9_-]{1,128}$/.test(value);
export function validReciprocalWorkflowRelations(graph,taskExists=()=>true){
  return graph===null||map(graph)&&Object.keys(graph).length>0&&Object.entries(graph).every(([from,row])=>
    relationId(from)&&taskExists(from)&&map(row)&&Object.keys(row).length>0&&Object.entries(row).every(([to,flag])=>
      relationId(to)&&from!==to&&flag===true&&taskExists(to)&&Object.hasOwn(graph,to)&&map(graph[to])&&Object.hasOwn(graph[to],from)&&graph[to][from]===true));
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

// Return the linked target set only when the complete relation-only graph is
// safe to inspect. null means block every mutation. The immutable migration
// witness is read on explicit actions; server Rules independently fence races.
export function scopedWorkflowMutationTargets(shared,guard,tasks){
  if(shared===null||map(shared)&&Object.keys(shared).length===0)return new Set();
  if(guard!==true||!map(shared)||!map(tasks)||Object.keys(shared).some(k=>!['relations','relationRevision'].includes(k)))return null;
  const graph=shared.relations;
  if(!map(graph)||!validReciprocalWorkflowRelations(graph,id=>Object.hasOwn(tasks,id)&&tasks[id]?.id===id))return null;
  if(Object.hasOwn(shared,'relationRevision')&&(!Number.isSafeInteger(shared.relationRevision)||shared.relationRevision<1))return null;
  return new Set(Object.keys(graph));
}

export function createScopedWorkflowReader({scope,readScope,db,sdk,onChange,canWrite=()=>false,canWriteRelations=canWrite,readTaskIds=()=>null,readTaskRecord=()=>null}={}){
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
  async function transact(path,expected,next,same){
    if(!available())return fail('write-not-available');
    let matched=false,cold=false;
    try{
      const result=await sdk.runTransaction(sdk.ref(db,path),current=>{
        matched=false;
        if(!available())return;
        // A cold null may precede the actual server value. A null probe can
        // only acknowledge success if the expected value was also null.
        if(current===null&&expected!==null&&!cold){cold=true;return null;}
        if(!same(current,expected))return;
        matched=true;return next;
      },{applyLocally:false});
      if(!available())return fail('write-not-available');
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
  // Dependency mutations retain their existing whole-subtree CAS pending
  // a separate server cycle proof. Relations use the scoped revision protocol.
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
  function reaches(graph,start,target){
    const pending=[start],seen=new Set();
    while(pending.length){
      const id=pending.pop();if(id===target)return true;
      if(seen.has(id))continue;seen.add(id);
      for(const peer of Object.keys(ownRow(graph,id)))if(!seen.has(peer))pending.push(peer);
    }
    return false;
  }
  const graphCopy=graph=>Object.fromEntries(Object.entries(graph||{}).map(([id,row])=>[id,{...row}]));
  const setRow=(graph,id,ids)=>{if(ids.length)graph[id]=Object.fromEntries(ids.map(peer=>[peer,true]));else delete graph[id];};
  async function writeDependencies(id,ids,expected){
    if(!available()||!['editor','admin'].includes(scope.role))return fail('write-not-available');
    if(!key(id)||!idList(ids,id))return fail('invalid-workflow-graph');
    const current=values.shared.dependencies??null;
    if(!validGraph(current))return fail('invalid-workflow-graph');
    const previous=Object.keys(ownRow(current,id)),base=expected===undefined?previous:expected;
    if(!idList(base,id))return fail('invalid-workflow-graph');
    if(!sameList(previous,base))return fail('revision-or-relation-mismatch',true);
    const desired=[...ids],next=graphCopy(current),old=graphCopy(current);
    setRow(next,id,desired);
    const added=desired.filter(peer=>!previous.includes(peer));
    if(added.length){
      let known;
      try{known=readTaskIds();}catch{return fail('task-inventory-unavailable');}
      if(!(known instanceof Set)||!known.has(id)||added.some(peer=>!known.has(peer)))return fail('unknown-task-reference');
    }
    if(added.some(peer=>reaches(next,peer,id)))return fail('dependency-cycle');
    return transact(paths.shared+'/dependencies',current===null?null:old,Object.keys(next).length?next:null,sameGraph);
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
  // Ordinary archives only modify their own leaf. Duplicate archives belong
  // to the atomic merge, never this independent writer. Server-time checks of
  // task existence, status and duplicate membership remain a release gate.
  const validArchive=value=>map(value)&&Object.keys(value).length===3&&integer(value.archivedAt)&&value.archivedAt>0&&typeof value.archivedBy==='string'&&value.archivedBy.length>0&&value.archivedBy.length<=64&&['manual','auto','duplicate'].includes(value.reason);
  const sameArchive=(a,b)=>a===null||b===null?a===b:validArchive(a)&&validArchive(b)&&a.archivedAt===b.archivedAt&&a.archivedBy===b.archivedBy&&a.reason===b.reason;
  async function writeArchive(id,reason,expected,restore){
    if(!available()||!['editor','admin'].includes(scope.role))return fail('write-not-available');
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
      return transact(paths.shared+'/archives/'+id,{...base},null,sameArchive);
    }
    if(previous!==null)return fail('already-archived',true);
    const now=Date.now();
    if(task.status!=='\u5b8c\u4e86'||(reason==='auto'&&(!integer(task.completedAt)||task.completedAt===0||task.completedAt>=now-90*86400000)))return fail('archive-task-not-eligible');
    const next={archivedAt:now,archivedBy:scope.displayName,reason};
    if(!validArchive(next))return fail('invalid-archive');
    return transact(paths.shared+'/archives/'+id,null,next,sameArchive);
  }
  const archiveTask=(id,reason='manual',expected)=>writeArchive(id,reason,expected,false);
  const unarchiveTask=(id,expected)=>writeArchive(id,null,expected,true);
  return Object.freeze({start,read,dispose,writeReminder,markInboxRead,writeSavedView,writeDependencies,writeRelations,archiveTask,unarchiveTask});
}
