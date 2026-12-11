// One explicit entry for the existing board. Constructing it starts no work.
// The future login boundary will invoke it only after approved scope and safe
// storage are established. This is not the database authorization boundary.
import {createBoardLoginSessionV1,createBoardLoginActionsV1} from './board-login-session-v1.mjs?v=683';
import {createBoardStorageV1} from './board-storage-v1.mjs?v=683';

export function createBoardStartupV1({prepare,startAssets,loadCore}={}){
  if([prepare,startAssets,loadCore].some(fn=>typeof fn!=='function'))throw new TypeError('Board startup adapters required');
  let boot;
  return function start(){
    // A failed or partial boot cannot be retried in the same document. Reload
    // deliberately rather than re-executing scripts or attaching listeners twice.
    if(!boot)boot=Promise.resolve().then(()=>{
      prepare();
      const assets=startAssets();
      // Retain parallel loading of the old asset chain and core module.
      return Promise.all([assets,Promise.resolve().then(loadCore)]).then(()=>undefined);
    });
    return boot;
  };
}

// The formal entry owns exactly one document's authenticated lifetime. It
// reuses the original parallel startup instead of introducing a second board.
// The caller must synchronously hide/disable the old board in onRetire, clear
// its scoped storage/state, and reload deliberately; imports already started
// cannot be cancelled. The database's Rules remain the access boundary.
export function createAuthenticatedBoardStartupV1({auth,database,authSdk,databaseSdk,roomId,
  prepare,startAssets,loadCore,onState,onRetire,persistentStorage}={}){
  if([prepare,startAssets,loadCore,onState,onRetire].some(fn=>typeof fn!=='function'))throw new TypeError('Authenticated board startup adapters required');
  const actions=createBoardLoginActionsV1({auth,authSdk});
  let session,cache,scope=null,boundUser=null,retired=false;
  // UID equality alone cannot keep a document alive across replacement
  // sessions. The current Firebase User must be the one that bound it.
  const current=()=>!retired&&scope!==null&&auth.currentUser===boundUser&&boundUser?.uid===scope.uid&&boundUser.isAnonymous===false;
  function requireScope(){
    if(!current())throw Error('Board account scope expired');
    return scope;
  }
  function retire(reason){
    if(retired)return;
    const hadScope=scope!==null;
    retired=true;scope=null;boundUser=null;cache?.retire();
    try{session?.dispose();}finally{if(hadScope)onRetire(reason);}
  }
  const start=createBoardStartupV1({
    prepare:()=>{
      const approved=requireScope();
      cache=createBoardStorageV1({scope:approved,readScope:()=>current()?scope:null,persistentStorage});
      return prepare(approved,cache);
    },
    startAssets:()=>startAssets(requireScope(),cache),
    loadCore:()=>loadCore(requireScope(),cache)
  });
  function receive(next){
    if(retired)return;
    if(scope){
      // A routine token refresh is not a change of document identity. Only
      // genuine scope/authority loss retires the board; do not remount it.
      if(next.status!=='bound')retire(next.status);
      else if(['uid','roomId','displayName','role'].some(k=>next[k]!==scope[k]))retire('scope-changed');
      return;
    }
    if(next.status!=='bound'){onState(next);return;}
    scope=next;boundUser=auth.currentUser;
    if(!current()){retire('scope-changed');return;}
    try{onState(Object.freeze({...next,status:'starting'}));}
    catch{retire('startup-failed');return;}
    start().then(()=>{
      if(retired)return;
      if(!current()){retire('scope-changed');return;}
      // The existing entry has launched, not necessarily finished loading data.
      onState(scope);
    }).catch(()=>retire('startup-failed'));
  }
  try{session=createBoardLoginSessionV1({auth,database,authSdk,databaseSdk,roomId,onState:receive});}
  catch(error){retire('startup-failed');throw error;}
  if(retired)session.dispose();
  return Object.freeze({actions,readScope:()=>current()?scope:null,dispose:()=>retire('disposed')});
}
