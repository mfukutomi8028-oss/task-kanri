// Reference-picker projection from the existing verified board read. It is
// not a new data source, and never grants access to messaging or board writes.
const scopeFields=['uid','roomId','displayName','role','canWriteShared'];
const reserved=new Set(['constructor','prototype','__proto__']);
const key=v=>typeof v==='string'&&v.length>0&&new TextEncoder().encode(v).length<=768&&!/[.#$/\[\]\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(v)&&!reserved.has(v);
const label=(v,max)=>typeof v==='string'&&v.trim().length>0&&v.length<=max&&!v.includes('\u0000');
const bound=v=>v?.status==='bound'&&key(v.uid)&&key(v.roomId)&&v.roomId.length<=60&&label(v.displayName,64)&&['viewer','editor','admin'].includes(v.role)&&v.canWriteShared===(v.role!=='viewer');
const types=Object.freeze({task:'tasks',schedule:'schedules',memo:'businessMemos'});
const copyText=(target,source,fields)=>{for(const field of fields)if(typeof source?.[field]==='string')target[field]=source[field];return target;};
function rows(value,kind){
  if(!Array.isArray(value)||value.length>500)return [];
  const seen=new Set(),result=[];
  for(const row of value){
    if(!key(row?.id)||!label(row.title,512)||seen.has(row.id))return [];
    seen.add(row.id);const item={id:row.id,title:row.title};
    if(kind==='task'){
      const status=row.lifecycleStatus??row.customLifecycleStatus??row.readOnlyStatus;
      if(label(status,20)){item.status=status;item.completed=status==='\u5b8c\u4e86';}
      copyText(item,row.details,['assignee','priority','dueDate']);
    }else if(kind==='schedule'){
      copyText(item,row,['startAt','endAt']);copyText(item,row.editor,['assignee']);
    }
    result.push(Object.freeze(item));
  }
  return Object.freeze(result);
}
export function createFormalMessagingBoardBridgeV1({readScope,readProjection,focusRecord,onReturnInvalidated=()=>{}}={}){
  if([readScope,readProjection,focusRecord,onReturnInvalidated].some(fn=>typeof fn!=='function'))throw new TypeError('Verified board adapters required');
  let disposed=false,blockedScope=null;
  const listeners=new Set();
  function state(){
    try{
      const scope=readScope();if(disposed||scope===blockedScope||!bound(scope))return null;
      const data=readProjection();
      if(readScope()!==scope)return null;
      return {scope,data:data&&scopeFields.every(k=>data[k]===scope[k])?data:null};
    }catch{return null;}
  }
  function readSnapshot(){
    const current=state();
    if(!current)return {uid:null,roomId:null,currentUser:null,connectionMode:'remote-offline',tasks:[],schedules:[]};
    return {uid:current.scope.uid,roomId:current.scope.roomId,currentUser:current.scope.displayName,connectionMode:'remote-online',tasks:rows(current.data?.tasks,'task'),schedules:rows(current.data?.schedules,'schedule')};
  }
  function readMemos(){return rows(state()?.data?.businessMemos,'memo');}
  function selected(ref,context){
    if(!ref||typeof ref!=='object'||Object.keys(ref).length!==3||!['roomId','type','recordId'].every(k=>Object.hasOwn(ref,k))||!Object.hasOwn(types,ref.type)||!key(ref.recordId))return null;
    const current=state();if(!current?.data||ref.roomId!==current.scope.roomId||(context?.roomId!==undefined&&context.roomId!==ref.roomId))return null;
    return rows(current.data[types[ref.type]],ref.type).some(row=>row.id===ref.recordId)?current:null;
  }
  function publish(){if(disposed)return;for(const listener of [...listeners])if(listeners.has(listener))try{listener(readSnapshot());}catch{/* Keep scope invalidation independent of view errors. */}}
  function closeMessagingDraft(){try{onReturnInvalidated();}catch{/* Scope fencing must still complete. */}}
  function purge(){try{blockedScope=readScope();}catch{blockedScope=null;}closeMessagingDraft();publish();}
  const board=Object.freeze({readSnapshot,readMemos,canReadRecord:(ref,context)=>!!selected(ref,context),
    openRecord(ref,context){
      const current=selected(ref,context);if(!current)return false;
      try{if(focusRecord({roomId:ref.roomId,type:ref.type,recordId:ref.recordId})!==true)return false;const latest=selected(ref,context);return latest?.scope===current.scope&&latest.data===current.data;}catch{return false;}
    },closeMessagingDraft,
    subscribe(listener){if(typeof listener!=='function')throw new TypeError('Board observer required');if(!disposed)listeners.add(listener);return ()=>listeners.delete(listener);}
  });
  return Object.freeze({board,publish,purge,dispose(){if(disposed)return;disposed=true;closeMessagingDraft();listeners.clear();}});
}
