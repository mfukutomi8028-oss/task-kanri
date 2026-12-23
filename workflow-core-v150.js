// Ver.150 shared workflow sidecar. Keeps workflowV148 storage path for backward compatibility.
(function installWorkflowCoreV150(){
  const boardStorage = () => window.WorkBoardStorageV1 ?? localStorage;
  const formalStore=window.WorkBoardStorageV1,formal=typeof formalStore?.readScope==='function';
  const accountScope=formal?formalStore.readScope():null;
  if(formal&&!accountScope)throw Error('Board account scope expired');
  let scopedReader=null,scopedRetired=false;
  function sanitize(v){return String(v||'default').replace(/[.#$/\[\]]/g,'-').slice(0,60)}
  function room(){const store=window.WorkBoardStorageV1;if(typeof store?.readScope==='function'){const scope=store.readScope();if(!scope)throw Error('Board account scope expired');return scope.roomId}try{const q=new URLSearchParams(location.search).get('room');if(q)return sanitize(q)}catch(_){}try{return sanitize(boardStorage().getItem('systemTaskRoomId')||'default')}catch(_){return'default'}}
  function retireScopedWorkflow(){
    if(!formal||scopedRetired)return;
    scopedRetired=true;
    window.removeEventListener('workboard:account-retired',retireScopedWorkflow);
    const reader=scopedReader;scopedReader=null;
    workflow=normalize({});remoteState='error';
    reader?.dispose();
    const toast=document.getElementById('workflowToastV148');
    if(toast){clearTimeout(toast._t);toast.textContent='';toast.hidden=true;}
  }
  function scopeCurrent(){
    const active=formal?Boolean(!scopedRetired&&accountScope&&window.WorkBoardStorageV1===formalStore&&formalStore.readScope()===accountScope):typeof boardStorage().readScope!=='function';
    if(formal&&!active)retireScopedWorkflow();
    return active;
  }
  function currentUser(){if(formal)return scopeCurrent()?accountScope.displayName:'';try{return String(boardStorage().getItem('systemTaskUser')||'').normalize('NFKC').trim()||'default'}catch(_){return'default'}}
  function userKey(name=currentUser()){return formal?(scopeCurrent()&&name===accountScope.displayName?accountScope.uid:''):sanitize(name||'default')}
  const ROOM_ID=room(), cacheKey=`work-board-workflow-v148:${ROOM_ID}`, taskKey=`system-task-tasks:${ROOM_ID}`;
  let workflow={dependencies:{},savedViews:{},relations:{},reminders:{}}, remote=null, remoteState='loading', initPromise=null;
  function safeJson(v,f){try{return JSON.parse(v)}catch(_){return f}}
  function trueMap(value){const out={};for(const [id,flag] of Object.entries(value&&typeof value==='object'?value:{})){if(flag===true&&String(id||''))out[String(id)]=true}return out}
  function normalizeIdList(value,self=''){const source=Array.isArray(value)?value:Object.keys(trueMap(value));return[...new Set(source.map(String).filter(id=>id&&id!==String(self||'')))].sort()}
  function sameIdList(left,right,self=''){const a=normalizeIdList(left,self),b=normalizeIdList(right,self);return a.length===b.length&&a.every((id,index)=>id===b[index])}
  function idMap(value,self=''){return Object.fromEntries(normalizeIdList(value,self).map(id=>[id,true]))}
  function normalizeSavedViewValue(item){if(!item||typeof item!=='object')return null;const taskLayout=['board','list','timeline'].includes(item.taskLayout)?item.taskLayout:'';const cs=item.columnSort&&item.columnSort.key&&['asc','desc'].includes(item.columnSort.direction)?{key:String(item.columnSort.key),direction:item.columnSort.direction,...(['none','due','priority','updated','assignee','title'].includes(item.columnSort.secondaryKey)?{secondaryKey:String(item.columnSort.secondaryKey),secondaryDirection:item.columnSort.secondaryDirection==='desc'?'desc':'asc'}:{})}:null;const taskGrouping=['deadline','status','assignee'].includes(item.taskGrouping)?item.taskGrouping:'';return{taskLayout,columnSort:cs,...(taskGrouping?{taskGrouping}:{}),updatedAt:Number(item.updatedAt||0)}}
  function sameSavedViewValue(left,right){const a=normalizeSavedViewValue(left),b=normalizeSavedViewValue(right);if(!a||!b)return !a&&!b;return a.taskLayout===b.taskLayout&&a.taskGrouping===b.taskGrouping&&a.updatedAt===b.updatedAt&&JSON.stringify(a.columnSort)===JSON.stringify(b.columnSort)}
  function normalize(v){
    const s=v&&typeof v==='object'?v:{};
    const dependencies={};for(const [taskId,map] of Object.entries(s.dependencies||{})){const next=trueMap(map);if(Object.keys(next).length)dependencies[String(taskId)]=next}
    const savedViews={};for(const [id,item] of Object.entries(s.savedViews||{})){const next=normalizeSavedViewValue(item);if(next)savedViews[String(id)]=next}
    const relations={};for(const [taskId,map] of Object.entries(s.relations||{})){const next=trueMap(map);delete next[String(taskId)];if(Object.keys(next).length)relations[String(taskId)]=next}
    const reminders={};for(const [u,map] of Object.entries(s.reminders||{})){const user={};for(const [taskId,item] of Object.entries(map&&typeof map==='object'?map:{})){if(!item||typeof item!=='object')continue;const at=Number(item.at||0);if(!Number.isFinite(at)||at<=0)continue;user[String(taskId)]={at,note:String(item.note||'').slice(0,240),updatedAt:Number(item.updatedAt||0)}}if(Object.keys(user).length)reminders[String(u)]=user}
    return{dependencies,savedViews,relations,reminders};
  }
  function persist(){try{boardStorage().setItem(cacheKey,JSON.stringify(workflow))}catch(_){}}
  function load(){if(formal||!scopeCurrent())return;workflow=normalize(safeJson(boardStorage().getItem(cacheKey)||'{}',{}))}
  function tasks(){if(!scopeCurrent())return [];const v=safeJson(boardStorage().getItem(taskKey)||'[]',[]);return Array.isArray(v)?v:[]}
  function taskMap(){return new Map(tasks().map(t=>[String(t?.id||''),t]))}
  function isCompleted(t){return String(t?.status||'')==='完了'}
  function depIds(id){if(!scopeCurrent())return [];return Object.keys(workflow.dependencies?.[String(id)]||{})}
  function activeBlockers(id,map=taskMap()){return depIds(id).map(x=>map.get(x)).filter(t=>t&&!isCompleted(t))}
  function relationIds(id){if(!scopeCurrent())return [];return Object.keys(workflow.relations?.[String(id)]||{})}
  function reminderFor(taskId,user=currentUser()){if(!scopeCurrent()||(formal&&user!==accountScope.displayName))return null;return workflow.reminders?.[userKey(user)]?.[String(taskId)]||null}
  function remindersFor(user=currentUser()){if(!scopeCurrent()||(formal&&user!==accountScope.displayName))return {};return{...(workflow.reminders?.[userKey(user)]||{})}}
  function emit(){if(!scopeCurrent())return;persist();window.dispatchEvent(new CustomEvent('workflow-v148-update'));window.dispatchEvent(new CustomEvent('workflow-v149-update'));window.dispatchEvent(new CustomEvent('workflow-v150-update'))}
  function notify(message,error=false){if(formal&&!scopeCurrent())return;let n=document.getElementById('workflowToastV148');if(!n){n=document.createElement('div');n.id='workflowToastV148';n.className='workflow-toast-v148';document.body.appendChild(n)}n.textContent=message;n.classList.toggle('is-error',!!error);n.hidden=false;clearTimeout(n._t);n._t=setTimeout(()=>n.hidden=true,3800)}
  function hasRemoteConfig(){const c=window.firebaseConfig||{};return Boolean(c.apiKey&&c.databaseURL)}
  function dependencyState(){return scopeCurrent()?remoteState:'error'}
  function dependencyStateReady(){return scopeCurrent()&&(remoteState==='ready'||(!formal&&remoteState==='local-only'))}
  function applyScopedWorkflowSnapshot(value){
    if(!scopeCurrent())return;
    const key=accountScope.uid;
    workflow=normalize({dependencies:value.shared.dependencies,relations:value.shared.relations,
      savedViews:value.personal.savedView?{['origin-'+key]:value.personal.savedView}:{},
      reminders:value.personal.reminders?{[key]:value.personal.reminders}:{}});
    remoteState=value.state;emit();
  }
  function readScopedV152(){
    if(!formal||!scopeCurrent())return {state:'error',data:{}};
    if(!scopedReader)return {state:remoteState,data:{}};
    const value=scopedReader.read();
    return {state:value.state,data:{archives:value.shared.archives||{},duplicates:value.shared.duplicates||{},
      inbox:value.personal.inbox?{[accountScope.uid]:value.personal.inbox}:{}}};
  }
  async function initFirebase(){
    if(!scopeCurrent())return null;
    if(formal)window.addEventListener('workboard:account-retired',retireScopedWorkflow,{once:true});
    if(!hasRemoteConfig()){remoteState=formal?'error':'local-only';emit();return null}
    try{
      const {connectBoardFirebaseV1}=await import('./board-firebase-connection-v1.mjs?v=683');
      const {db,sdk:d}=await connectBoardFirebaseV1({config:window.firebaseConfig,roomId:ROOM_ID,test:window.WORK_BOARD_TEST});
      if(!scopeCurrent())return null;
      if(formal){
        const {createScopedWorkflowReader}=await import('./board-workflow-scope-v1.mjs');
        if(!scopeCurrent())return null;
        // The proven shared commands and the UID-owned personal commands are enabled only in the isolated demo.
        // The bridge checks the same bound account, database and online state;
        // inbox events are created only by their recipient in its own subtree.
        const isolatedDemo=()=>window.WORK_BOARD_TEST?.emulator===true;
        const canWritePersonal=()=>isolatedDemo()&&window.WorkBoardPaletteBridge?.canWritePersonalFeature?.(accountScope,db)===true;
        const canWriteShared=()=>isolatedDemo()&&window.WorkBoardPaletteBridge?.canWriteSharedFeature?.(accountScope,db)===true;
        scopedReader=createScopedWorkflowReader({scope:accountScope,readScope:()=>scopeCurrent()?accountScope:null,db,sdk:d,onChange:applyScopedWorkflowSnapshot,
          canWrite:canWritePersonal,canWriteDependencies:canWriteShared,canWriteRelations:canWriteShared,
          canWriteArchives:canWriteShared,canWriteDuplicates:canWriteShared,
          // One canonical merged-record builder is shared with the legacy transaction.
          buildMergedRecords:(...args)=>window.WorkBoardDuplicateAtomicV544.buildMergedRecords(...args),
          readTaskIds:()=>new Set(taskMap().keys()),readTaskRecord:id=>taskMap().get(id)||null});
        scopedReader.start();
        // Never expose the legacy writer connection to a formal caller.
        return null;
      }
      const rootRef=d.ref(db,`rooms/${ROOM_ID}/workflowV148`);remote={...d,db,rootRef};
      d.onValue(rootRef,s=>{if(!scopeCurrent())return;workflow=normalize(s.val()||{});remoteState='ready';emit()},e=>{if(!scopeCurrent())return;console.warn('Ver.150 workflow subscription failed',e);remoteState='error';emit()});return remote;
    }catch(e){if(!scopeCurrent())return null;console.warn('Ver.150 workflow helper unavailable',e);remoteState='error';emit();return null}
  }
  async function ensureRemote(){if(!initPromise)initPromise=initFirebase();await initPromise;return scopeCurrent()&&!formal?remote:null}
  function applyDependenciesLocal(taskId,value){const id=String(taskId),next=idMap(value,id);if(Object.keys(next).length)workflow.dependencies[id]=next;else delete workflow.dependencies[id];emit()}
  async function writeDependencies(taskId,ids,expectedIds){
    if(!scopeCurrent())return {ok:false,error:'write-not-available'};
    if(formal)return writeScopedShared('dependencies',taskId,ids,expectedIds);
    const id=String(taskId),clean=normalizeIdList(ids,id),previous=normalizeIdList(workflow.dependencies?.[id],id),expected=arguments.length>=3?normalizeIdList(expectedIds,id):previous;
    applyDependenciesLocal(id,clean);const r=await ensureRemote();if(!r){if(remoteState==='local-only')return{ok:true,localOnly:true};applyDependenciesLocal(id,previous);notify('前提タスク設定を共同データへ保存できませんでした。',true);return{ok:false}}
    try{const target=r.ref(r.db,`rooms/${ROOM_ID}/workflowV148/dependencies/${id}`);let conflict=false;const tx=await r.runTransaction(target,current=>{if(!sameIdList(current,expected,id)){conflict=true;return}return clean.length?idMap(clean,id):null},{applyLocally:false});if(!tx.committed){const latest=normalizeIdList(tx.snapshot?.val?.(),id);applyDependenciesLocal(id,latest);if(conflict){notify('別の端末で前提タスク設定が更新されています。最新の内容を反映しました。',true);return{ok:false,conflict:true}}throw new Error('dependency-transaction-aborted')}applyDependenciesLocal(id,tx.snapshot?.val?.());return{ok:true}}catch(e){console.warn('Ver.248 dependency write failed',e);applyDependenciesLocal(id,previous);notify('前提タスク設定を共同データへ保存できませんでした。',true);return{ok:false,error:String(e?.message||e)}}
  }
  function stageSavedView(id,value){
    if(formal||!scopeCurrent())return false;
    // Cache an explicit personal choice synchronously: changing users or
    // reloading during a network write must not discard the latest selection.
    const key=String(id),next=normalizeSavedViewValue(value);
    if(!key.startsWith('origin-')||!next)return false;
    workflow.savedViews[key]=next;
    persist();
    return true;
  }
  function applySavedViewLocal(id,value){const key=String(id),next=normalizeSavedViewValue(value);if(next)workflow.savedViews[key]=next;else delete workflow.savedViews[key];emit()}
  async function writeSavedView(id,view,expectedView){
    if(!scopeCurrent())return {ok:false,error:'write-not-available'};
    if(formal){
      if(id!=='origin-'+accountScope.uid)return {ok:false,error:'write-not-available'};
      return writeScopedPersonal('saved-view',view,accountScope.displayName,expectedView,arguments[3]);
    }
    const options=arguments[3]||{};
    const key=String(id),previous=normalizeSavedViewValue(workflow.savedViews?.[key]),expected=arguments.length>=3?normalizeSavedViewValue(expectedView):previous,next=normalizeSavedViewValue(view);if(!next)return{ok:false};applySavedViewLocal(key,next);const r=await ensureRemote();if(!r){if(remoteState==='local-only')return{ok:true,localOnly:true};applySavedViewLocal(key,previous);notify('表示形式の共有保存に失敗しました。',true);return{ok:false}}
    try{const target=r.ref(r.db,`rooms/${ROOM_ID}/workflowV148/savedViews/${key}`);
      // Origin preferences are per-user presentation choices, not protected task records.
      // The last committed choice wins for this user's key; other users and task CAS stay isolated.
      if(key.startsWith('origin-')){await r.set(target,next);return{ok:true}}
      let conflict=false;const tx=await r.runTransaction(target,current=>{if(!sameSavedViewValue(current,expected)){conflict=true;return}return next},{applyLocally:false});if(!tx.committed){const latest=normalizeSavedViewValue(tx.snapshot?.val?.());applySavedViewLocal(key,latest);if(conflict){if(!options?.silentConflict)notify('別の端末で保存済み表示が更新されています。最新の内容を反映しました。',true);return{ok:false,conflict:true}}throw new Error('saved-view-transaction-aborted')}applySavedViewLocal(key,tx.snapshot?.val?.());return{ok:true}}catch(e){console.warn('Ver.248 saved view write failed',e);applySavedViewLocal(key,previous);notify('表示形式の共有保存に失敗しました。',true);return{ok:false,error:String(e?.message||e)}}
  }
  function applyRelationsLocal(taskId,ids){const id=String(taskId),clean=normalizeIdList(ids,id),before=new Set([...Object.keys(workflow.relations?.[id]||{}),...Object.entries(workflow.relations||{}).filter(([other,map])=>other!==id&&map?.[id]===true).map(([other])=>other),...clean]);for(const other of before){const peer=workflow.relations?.[other]&&typeof workflow.relations[other]==='object'?{...workflow.relations[other]}:{};if(clean.includes(other))peer[id]=true;else delete peer[id];if(Object.keys(peer).length)workflow.relations[other]=peer;else delete workflow.relations[other]}if(clean.length)workflow.relations[id]=idMap(clean,id);else delete workflow.relations[id];emit()}
  async function writeRelations(taskId,ids,expectedIds){
    if(!scopeCurrent())return {ok:false,error:'write-not-available'};
    if(formal)return writeScopedShared('relations',taskId,ids,expectedIds);
    const id=String(taskId),clean=normalizeIdList(ids,id),previous=normalizeIdList(workflow.relations?.[id],id),expected=arguments.length>=3?normalizeIdList(expectedIds,id):previous;applyRelationsLocal(id,clean);const r=await ensureRemote();if(!r){if(remoteState==='local-only')return{ok:true,localOnly:true};applyRelationsLocal(id,previous);notify('関連タスクを共同データへ保存できませんでした。',true);return{ok:false}}
    try{const target=r.ref(r.db,`rooms/${ROOM_ID}/workflowV148/relations`);let conflict=false;const tx=await r.runTransaction(target,current=>{const next=current&&typeof current==='object'?JSON.parse(JSON.stringify(current)):{};const direct=normalizeIdList(next[id],id);if(!sameIdList(direct,expected,id)){conflict=true;return}const all=new Set([...direct,...clean,...Object.entries(next).filter(([other,map])=>other!==id&&map&&typeof map==='object'&&map[id]===true).map(([other])=>String(other))]);for(const other of all){const peer=next[other]&&typeof next[other]==='object'?{...next[other]}:{};if(clean.includes(other))peer[id]=true;else delete peer[id];if(Object.keys(peer).length)next[other]=peer;else delete next[other]}if(clean.length)next[id]=idMap(clean,id);else delete next[id];return next},{applyLocally:false});if(!tx.committed){const latestRoot=tx.snapshot?.val?.()||{},latest=normalizeIdList(latestRoot?.[id],id);applyRelationsLocal(id,latest);if(conflict){notify('別の端末で関連タスク設定が更新されています。最新の内容を反映しました。',true);return{ok:false,conflict:true}}throw new Error('relation-transaction-aborted')}const committed=tx.snapshot?.val?.()||{};applyRelationsLocal(id,normalizeIdList(committed?.[id],id));return{ok:true}}catch(e){console.warn('Ver.248 relation write failed',e);applyRelationsLocal(id,previous);notify('関連タスクを共同データへ保存できませんでした。',true);return{ok:false,error:String(e?.message||e)}}
  }
  // Only the isolated relation command has a readiness gate; other shared writers stay blocked.
  async function writeScopedShared(kind,...args){
    if(!formal||!scopeCurrent()||!scopedReader)return {ok:false,error:'write-not-available'};
    const command=kind==='dependencies'?scopedReader.writeDependencies:kind==='relations'?scopedReader.writeRelations:kind==='archive'?scopedReader.archiveTask:kind==='restore-archive'?scopedReader.unarchiveTask:kind==='merge-duplicate'?scopedReader.mergeDuplicate:null;
    if(!command)return {ok:false,error:'write-not-available'};
    const result=await command(...args);
    if(!scopeCurrent())return {ok:false,error:'write-not-available'};
    // The existing automatic archive pass must not emit a toast per skipped task.
    // The merge owner explains its own refusals.
    if(!result.ok&&kind!=='merge-duplicate'&&!(kind==='archive'&&args[1]==='auto')){
      const archive=kind==='archive'||kind==='restore-archive';
      notify(archive?(result.conflict?'別の端末でアーカイブ状態が更新されています。最新の内容を確認してください。':'アーカイブ設定を保存できませんでした。'):(result.conflict?'別の端末で前提・関連タスク設定が更新されています。最新の内容を確認してください。':result.error==='dependency-cycle'?'循環する前提タスク関係は設定できません。':'前提・関連タスク設定を保存できませんでした。'),true);
    }
    return result;
  }
  // Formal writes reuse the scoped reader's exact leaf transaction command.
  // A trailing options object only selects which refusals the caller explains itself.
  async function writeScopedPersonal(kind,...args){
    if(!formal||!scopeCurrent()||!scopedReader)return {ok:false,error:'write-not-available'};
    const command=kind==='reminder'?scopedReader.writeReminder:kind==='inbox-read'?scopedReader.markInboxRead:kind==='inbox-event'?scopedReader.createInboxEvent:kind==='saved-view'?scopedReader.writeSavedView:null;
    if(!command)return {ok:false,error:'write-not-available'};
    const arity=kind==='saved-view'?3:4,options=args[arity]||{};
    const result=await command(...args.slice(0,arity));
    if(!scopeCurrent())return {ok:false,error:'write-not-available'};
    if(!result.ok&&options.silent!==true&&!(result.conflict&&options.silentConflict===true))notify(result.conflict?'別の端末で更新されています。最新の内容を確認してください。':'個人設定を保存できませんでした。',true);
    return result;
  }
  async function writeReminder(taskId,item,user=currentUser(),expectedReminder,options){
    if(formal)return writeScopedPersonal('reminder',taskId,item,user,expectedReminder,options);
    if(formal||!scopeCurrent())return {ok:false,error:'write-not-available'};const u=userKey(user),id=String(taskId),next=item&&Number(item.at)>0?{at:Number(item.at),note:String(item.note||'').slice(0,240),updatedAt:Date.now()}:null;workflow.reminders[u]||={};if(next)workflow.reminders[u][id]=next;else delete workflow.reminders[u][id];if(!Object.keys(workflow.reminders[u]).length)delete workflow.reminders[u];emit();const r=await ensureRemote();if(!r){if(remoteState==='local-only')return{ok:true,localOnly:true};notify('リマインダーを共同データへ保存できませんでした。',true);return{ok:false}}try{const target=r.ref(r.db,`rooms/${ROOM_ID}/workflowV148/reminders/${u}/${id}`);const tx=await r.runTransaction(target,()=>next,{applyLocally:false});if(!tx.committed&&next)throw new Error('aborted');return{ok:true}}catch(e){console.warn(e);notify('リマインダーを保存できませんでした。',true);return{ok:false}}}
  load();
  const api={ROOM_ID,cacheKey,taskKey,get workflow(){return scopeCurrent()?workflow:normalize({})},scopeCurrent,readScopedV152,writeScopedPersonal,writeScopedShared,tasks,taskMap,isCompleted,depIds,activeBlockers,relationIds,reminderFor,remindersFor,currentUser,userKey,notify,writeDependencies,writeSavedView,writeRelations,writeReminder,stageSavedView,safeJson,dependencyState,dependencyStateReady,ensureRemote};
  window.WorkBoardWorkflowV148=api;window.WorkBoardWorkflowV149=api;window.WorkBoardWorkflowV150=api;document.documentElement.dataset.workflowVersion='150';initPromise=initFirebase();
})();
