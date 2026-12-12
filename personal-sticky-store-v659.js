/*
 * Origin's existing personal sticky store.
 * Legacy selection is a view filter, never an identity proof. An explicitly
 * authenticated store binds to one board account and never falls back to the
 * legacy display-name or writable local-note paths. Firebase Rules remain the
 * authority for every remote access.
 */
import {
  newSticky, updateSticky, canDeleteSticky, isStickyNote, isStickyId, isStickyRoomId,
  stickyList, planStickyPlacement, planMobileMove
} from './personal-sticky-core-v659.js';

const COMMAND_FIELDS=Object.freeze({
  'sticky.content':'content','sticky.appearance':'appearance',
  'sticky.layout':'layout','sticky.mobile':'mobile'
});
const COMMANDS=new Set(['sticky.create','sticky.delete','sticky.mobileMove',...Object.keys(COMMAND_FIELDS)]);

export function userKeyFromDisplayName(value) {
  // Reuse the application's normalized 12-character user labels, not Auth UIDs.
  const label=String(value??'').normalize('NFKC').replace(/\s+/g,'').slice(0,12);
  if(!label)return '';
  const bytes=new TextEncoder().encode(label);
  const key='u_'+Array.from(bytes,byte=>byte.toString(16).padStart(2,'0')).join('');
  return isStickyId(key)?key:'';
}

/**
 * Single board-owned store. The existing editor and canonical mutation model
 * are shared. The login boundary will pass an approved accountScope to both
 * construction and setContext; absent/revoked/different scope locks that store.
 * Legacy mode remains only for the current unsigned board until cutover.
 */
export function createBoardPersonalStickyStore({roomId,storage=null,accountScope,readScope,readOnly=false,canWriteFormal}={}) {
  if(!isStickyRoomId(roomId))throw new TypeError('Valid board room required');
  const authenticated=accountScope!==undefined;
  // Read-only is an explicit board-owner policy, never a Rules permission.
  const readOnlyMode=authenticated&&readOnly===true;
  if(canWriteFormal!==undefined&&typeof canWriteFormal!=='function')throw new TypeError('Invalid sticky write gate');
  const managedWrite=authenticated&&typeof canWriteFormal==='function';
  const readWhileLoading=readOnlyMode||managedWrite;
  const validAccount=scope=>scope?.status==='bound'&&scope.roomId===roomId&&
    isStickyId(scope.uid)&&!['__proto__','constructor','prototype'].includes(scope.uid)&&
    ['viewer','editor','admin'].includes(scope.role);
  if(authenticated&&!validAccount(accountScope))throw new TypeError('Invalid authenticated sticky scope');
  if(readScope!==undefined&&typeof readScope!=='function')throw new TypeError('Invalid sticky scope reader');
  const accountUid=authenticated?accountScope.uid:'';
  const subscribers=new Set();
  let disposed=false,generation=0,unsubscribeDb=null,selectedKey='',selection='',mode='initializing';
  let database=null,api=null,status='locked',storageMode='none',notes=Object.create(null);
  let publishedReadOnly;

  // The board owner supplies its existing scope reader; no new Auth listener.
  function live(){
    if(!disposed&&authenticated&&readScope){
      try{if(readScope()!==accountScope)destroy();}catch{destroy();}
    }
    return !disposed;
  }
  // The board owns readiness; this is only a synchronous local policy check.
  // RTDB Rules remain authoritative, including after an in-flight request.
  function policyReadOnly(){
    if(readOnlyMode)return true;
    if(!managedWrite)return false;
    if(disposed||status!=='ready'||storageMode!=='shared'||!database
      ||typeof api?.runTransaction!=='function'||selectedKey!==accountUid)return true;
    try{return canWriteFormal(accountScope,database)!==true;}catch{return true;}
  }
  const snapshot=()=>{
    live();
    return Object.freeze({
    status,ownerUid:selectedKey,ownerRoom:roomId,storageMode,
    ...(authenticated?{identityMode:'authenticated'}:{}),
    ...(policyReadOnly()?{readOnly:true}:{}),
    notes:Object.freeze(Object.values(notes).filter(isStickyNote).map(note=>structuredClone(note)))
    });
  };
  const notify=()=>{
    const epoch=generation,current=snapshot();
    publishedReadOnly=current.readOnly===true;
    for(const listener of [...subscribers]) {
      if(authenticated&&generation!==epoch)break;
      try{listener(current)}catch(error){console.error('Sticky subscriber failed',error)}
    }
  };
  const reset=(nextStatus='locked')=>{
    generation++;
    const stop=unsubscribeDb;unsubscribeDb=null;
    notes=Object.create(null);
    selectedKey='';status=nextStatus;storageMode='none';
    if(stop)release(stop);
    notify();
  };
  function release(stop){
    try{stop();}catch{console.warn('Sticky subscription cleanup failed');}
  }
  function destroy(){
    if(disposed)return;
    disposed=true;reset();database=null;api=null;subscribers.clear();
  }
  const localKey=key=>`system-task-sticky-v659:${roomId}:${key}`;
  const remotePath=(key,id='')=>authenticated
    ?`boardPrivateV1/${roomId}/${key}/stickyNotes${id?'/'+id:''}`
    :`rooms/${roomId}/personalStickyNotes/${key}${id?'/'+id:''}`;
  const privatePreferenceKey=kind=>live()&&selectedKey===accountUid&&accountUid
    ?`board-private-v1:${encodeURIComponent(roomId)}:${accountUid}:${kind}`:'';
  // Presentation preferences belong to this storage owner, not Origin's view.
  // These values remain device-local and never enter Firebase note records.
  const memoChoiceKey=user=>{
    if(authenticated)return privatePreferenceKey('origin-memo-choice');
    const key=userKeyFromDisplayName(user);
    return key?`system-task-origin-memo-v660:${roomId}:${key}`:'';
  };
  function readMemoChoice(user){
    const key=memoChoiceKey(user);
    if(!key||!storage)return 'business';
    try{return storage.getItem(key)==='personal'?'personal':'business';}
    catch{return 'business';}
  }
  function saveMemoChoice(user,choice){
    const key=memoChoiceKey(user);
    if(!key||!storage||!['personal','business'].includes(choice))return false;
    try{storage.setItem(key,choice);return true;}
    catch{return false;}
  }
  // Presentation preferences are isolated from the legacy keys in Auth mode.
  const collapsedKey=()=>authenticated?privatePreferenceKey('sticky-collapsed')
    :selectedKey?`system-task-origin-fold-v663:${roomId}:${selectedKey}`:'';
  function readCollapsedNotes(){
    const key=collapsedKey();
    if(!key||!storage)return [];
    try{
      const data=JSON.parse(storage.getItem(key)||'[]');
      return Array.isArray(data)
        ? [...new Set(data.filter(isStickyId))].slice(0,200)
        : [];
    }catch{return [];}
  }
  function saveCollapsedNotes(ids){
    const key=collapsedKey();
    if(!key||!storage||!Array.isArray(ids)||ids.length>200||ids.some(id=>!isStickyId(id)))return false;
    try{storage.setItem(key,JSON.stringify([...new Set(ids)]));return true;}
    catch{return false;}
  }
  const activePageKey=()=>authenticated?privatePreferenceKey('sticky-active-page')
    :selectedKey?`originStickyPageV660:${encodeURIComponent(roomId)}:${encodeURIComponent(selectedKey)}`:'';
  function readActivePage(){
    const key=activePageKey();
    if(!key||!storage)return 1;
    try{const value=Number(storage.getItem(key));return Number.isInteger(value)&&value>=1&&value<=5?value:1;}
    catch{return 1;}
  }
  function saveActivePage(value){
    const key=activePageKey();
    if(!key||!storage||!Number.isInteger(value)||value<1||value>5)return false;
    try{storage.setItem(key,String(value));return true;}catch{return false;}
  }
  const readLocal=key=>{
    const json=storage.getItem(localKey(key));
    if(!json)return Object.create(null);
    const parsed=JSON.parse(json);
    if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))throw new Error('Invalid sticky storage data');
    const safe=Object.create(null);
    for(const [id,note] of Object.entries(parsed)){
      if(!isStickyId(id)||!isStickyNote(note)||note.id!==id||note.ownerUid!==key||note.roomId!==roomId)
        throw new Error('Invalid stored sticky note');
      safe[id]=note;
    }
    return safe;
  };
  function setContext({user='',mode:nextMode='initializing',database:nextDatabase=null,firebase=null,accountScope:currentAccount}={}) {
    if(!live())return;
    // The formal preview can read while the global write gate is closed.
    // Canonicalize the two readable modes to avoid resubscribing on promotion.
    if(readWhileLoading&&nextMode==='remote-loading')nextMode='remote-online';
    const validRemote=nextMode==='remote-online' && nextDatabase
      && firebase && (readWhileLoading?['ref','onValue']:['ref','onValue','runTransaction']).every(name=>typeof firebase[name]==='function');
    const key=authenticated
      ?(validRemote&&validAccount(currentAccount)&&currentAccount.uid===accountUid&&(!readScope||currentAccount===accountScope)?accountUid:'')
      :userKeyFromDisplayName(user);
    const nextSelection=authenticated?key:String(user);
    const nextStorageMode=!authenticated&&nextMode==='local-only'?'local':validRemote&&(!authenticated||key)?'shared':'none';
    const nextApi=nextStorageMode==='shared'?firebase:null;
    if((authenticated||selectedKey===key)&&selection===nextSelection&&mode===nextMode
      && database===nextDatabase&&api===nextApi){
      // Promote or close editor controls without restarting the own-note watch.
      if(managedWrite&&publishedReadOnly!==policyReadOnly())notify();
      return;
    }

    reset();
    if(!live())return;
    selection=nextSelection;mode=nextMode;database=nextDatabase;api=nextApi;
    if(!key){status='locked';notify();return;}
    if(nextStorageMode==='local' && storage){
      try{
        notes=readLocal(key);
        selectedKey=key;storageMode='local';status='ready';notify();
      }catch{
        status='error';notify();
      }
      return;
    }
    if(nextStorageMode==='shared'){
      const activeGeneration=generation;
      selectedKey=key;storageMode='shared';status='loading';notify();
      if(authenticated&&(!live()||activeGeneration!==generation))return;
      const failed=()=>{
        if(!live()||activeGeneration!==generation)return;
        if(authenticated)reset('error');
        else {notes=Object.create(null);status='error';notify();}
      };
      try{
        const stop=api.onValue(api.ref(database,remotePath(key)),snapshotValue=>{
          if(!live()||activeGeneration!==generation)return;
          const incoming=snapshotValue.val()||{},safe=Object.create(null);
          for(const [id,note] of Object.entries(incoming)){
            if(isStickyId(id)&&isStickyNote(note)&&note.id===id
              && note.ownerUid===key&&note.roomId===roomId)safe[id]=note;
          }
          notes=safe;status='ready';notify();
        },failed);
        if(authenticated&&(!live()||activeGeneration!==generation))release(stop);
        else unsubscribeDb=stop;
      }catch{failed();}
      return;
    }
    status=nextMode==='remote-degraded'?'error':'loading';
    notify();
  }
  async function dispatch(command={}) {
    if(!live() || status!=='ready'
      || command.ownerUid!==selectedKey || command.ownerRoom!==roomId)
      return {ok:false,error:'unavailable'};
    if(policyReadOnly())return {ok:false,error:'write-not-available'};
    // The editor may mutate draft objects while the SDK retries a transaction.
    if(authenticated){try{command=structuredClone(command);}catch{return {ok:false,error:'invalid-command'};}}
    const kind=String(command.type||'');
    if(!COMMANDS.has(kind))return {ok:false,error:'unsupported-command'};
    if(kind==='sticky.create'&&Object.keys(notes).length>=200)return {ok:false,error:'limit-reached'};
    const page=Number(command.page??1);
    const placement=kind==='sticky.create'?planStickyPlacement(Object.values(notes),page):null;
    const id=kind==='sticky.create'
      ? (globalThis.crypto?.randomUUID?.()
        ?? 'note_'+Date.now().toString(36)+'_'+Math.random().toString(36).slice(2,14))
      : String(command.id||'');
    if(!isStickyId(id)||(authenticated&&['__proto__','constructor','prototype'].includes(id)))return {ok:false,error:'invalid-id'};
    const move=kind==='sticky.mobileMove'?planMobileMove(Object.values(notes),id,command.direction):null;
    if(kind==='sticky.mobileMove'&&!move)return {ok:false,error:'reorder-unavailable'};
    const capturedGeneration=generation,capturedUser=selectedKey,now=Date.now();
    let reason='';
    const apply=current=>{
      if(!live()||generation!==capturedGeneration||status!=='ready'||selectedKey!==capturedUser){
        reason='user-changed';return undefined;
      }
      if(policyReadOnly()){reason='write-not-available';return undefined;}
      if(kind==='sticky.create'){
        if(current){reason='already-exists';return undefined;}
        const created=newSticky({id,ownerUid:capturedUser,roomId,now,
          x:Number(command.x??placement.x),y:Number(command.y??placement.y),
          zIndex:placement.zIndex,order:placement.order,page});
        if(!created.ok){reason=created.error;return undefined;}
        return created.note;
      }
      if(!isStickyNote(current)||current.id!==id||current.ownerUid!==capturedUser
        ||current.roomId!==roomId){reason='record-not-found';return undefined;}
      if(kind==='sticky.delete'){
        if(!canDeleteSticky(current,{ownerUid:capturedUser,roomId,expectedRevisions:command.expectedRevisions})){
          reason='conflict';return undefined;
        }
        return null;
      }
      const updated=updateSticky(current,{
        field:kind==='sticky.mobileMove'?'mobile':COMMAND_FIELDS[kind],
        expectedRevision:move?.expectedRevision??command.expectedRevision,
        values:move?{order:move.order}:command.values,
        ownerUid:capturedUser,roomId,now
      });
      if(!updated.ok){reason=updated.error;return undefined;}
      return updated.note;
    };
    try{
      if(storageMode==='local'){
        const current=notes[id]||null,next=apply(current);
        if(next===undefined)return {ok:false,error:reason||'conflict'};
        const updated={...notes};
        if(next===null)delete updated[id];else updated[id]=next;
        // Persist before telling the UI that a write succeeded.
        storage.setItem(localKey(capturedUser),JSON.stringify(updated));
        if(disposed||generation!==capturedGeneration)return {ok:false,error:'user-changed'};
        notes=updated;notify();
        return {ok:true,id,note:next};
      }
      if(storageMode!=='shared'||!database||!api)return {ok:false,error:'unavailable'};
      const result=await api.runTransaction(api.ref(database,remotePath(capturedUser,id)),apply,{applyLocally:false});
      if(!live()||generation!==capturedGeneration||selectedKey!==capturedUser||status!=='ready')
        return {ok:false,error:'user-changed'};
      if(policyReadOnly())return {ok:false,error:'write-not-available'};
      return result.committed?{ok:true,id,note:result.snapshot?.val?.()??null}
        :{ok:false,error:reason||'conflict'};
    }catch{return {ok:false,error:'write-failed'}}
  }
  return Object.freeze({
    readSnapshot:snapshot,setContext,dispatch,readMemoChoice,saveMemoChoice,readCollapsedNotes,saveCollapsedNotes,readActivePage,saveActivePage,
    subscribe(listener){
      if(typeof listener!=='function')throw new TypeError('Listener required');
      if(!live())throw new Error('Sticky store destroyed');
      subscribers.add(listener);listener(snapshot());
      return()=>subscribers.delete(listener);
    },
    list:filters=>live()?stickyList(notes,filters):[],
    destroy
  });
}
