// Formal workflow reads replace the two mixed legacy subscriptions with two
// strictly separated subtrees. This is a client boundary, not a Rules grant.
const map=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const safeSegment=value=>typeof value==='string'&&value.length>0&&!/[.#$/\[\]\x00-\x1f\x7f]/.test(value)&&!['__proto__','constructor','prototype'].includes(value);
const allowed={shared:new Set(['dependencies','relations','archives','duplicates']),personal:new Set(['reminders','inbox','savedView'])};
function partition(value,kind){
  if(value===null)return {};
  if(!map(value)||Object.keys(value).some(key=>!allowed[kind].has(key))||Object.values(value).some(item=>!map(item)))throw Error('invalid-workflow-partition');
  return value;
}
export function createScopedWorkflowReader({scope,readScope,db,sdk,onChange,canWrite=()=>false,readTaskIds=()=>null}={}){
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
  // Both graph mutations use a whole-subtree CAS. An unrelated graph change
  // can require retry, but two individually valid edits cannot create a cycle
  // or overwrite reciprocal edges by racing this candidate writer.
  // This is client-side consistency, not server authorization.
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
  async function writeGraph(kind,id,ids,expected){
    if(!available()||!['editor','admin'].includes(scope.role))return fail('write-not-available');
    if(!key(id)||!idList(ids,id))return fail('invalid-workflow-graph');
    const current=values.shared[kind]??null;
    if(!validGraph(current))return fail('invalid-workflow-graph');
    const previous=Object.keys(ownRow(current,id)),base=expected===undefined?previous:expected;
    if(!idList(base,id))return fail('invalid-workflow-graph');
    if(!sameList(previous,base))return fail('revision-or-relation-mismatch',true);
    const desired=[...ids],next=graphCopy(current),old=graphCopy(current);
    setRow(next,id,desired);
    const added=desired.filter(peer=>!previous.includes(peer)||(kind==='relations'&&!Object.hasOwn(ownRow(current,peer),id)));
    if(added.length){
      let known;
      try{known=readTaskIds();}catch{return fail('task-inventory-unavailable');}
      if(!(known instanceof Set)||!known.has(id)||added.some(peer=>!known.has(peer)))return fail('unknown-task-reference');
    }
    if(kind==='dependencies'){
      if(added.some(peer=>reaches(next,peer,id)))return fail('dependency-cycle');
    }else{
      // Repair/remove the edited task's reverse-only legacy edges as well.
      const peers=new Set([...previous,...desired,...Object.keys(old).filter(peer=>Object.hasOwn(ownRow(old,peer),id))]);
      for(const peer of peers){
        const row=new Set(Object.keys(ownRow(next,peer)));
        if(desired.includes(peer))row.add(id);else row.delete(id);
        setRow(next,peer,[...row]);
      }
    }
    return transact(paths.shared+'/'+kind,current===null?null:old,Object.keys(next).length?next:null,sameGraph);
  }
  const writeDependencies=(id,ids,expected)=>writeGraph('dependencies',id,ids,expected);
  const writeRelations=(id,ids,expected)=>writeGraph('relations',id,ids,expected);
  return Object.freeze({start,read,dispose,writeReminder,markInboxRead,writeSavedView,writeDependencies,writeRelations});
}
