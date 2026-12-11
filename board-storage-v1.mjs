// One document-local cache for the existing board and its presentation bridges.
// This is a cache lifetime boundary, not a substitute for Firebase Rules.
const uidKey=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(value)&&!['__proto__','constructor','prototype'].includes(value);
const roomKey=value=>typeof value==='string'&&value.length>0&&value.length<=60&&!/[.#$\/\[\]\x00-\x1f\x7f]/.test(value)&&!['__proto__','constructor','prototype'].includes(value);
// The existing board's identity labels are canonical NFKC, no spaces, max 12.
// Reject incompatible mappings rather than silently truncating or changing them.
const label=value=>typeof value==='string'&&value.length>0&&value.length<=12&&value===value.normalize('NFKC')&&!/[\s\x00-\x1f\x7f]/.test(value);
const choices=(...items)=>value=>items.includes(value);
const date=value=>/^\d{4}-\d{2}-\d{2}$/.test(value);
function columnSort(value){
  try{
    const item=JSON.parse(value);
    return item!==null&&typeof item==='object'&&!Array.isArray(item)&&Object.keys(item).length===2&&
      choices('favorite','title','assignee','status','priority','category','due','updated')(item.key)&&choices('asc','desc')(item.direction);
  }catch{return false;}
}
function preferences(room){
  // Persist only explicit, bounded presentation settings. Data-bearing keys,
  // arbitrary JSON and pending delivery records are never copied into this list.
  return new Map([
    [`system-task-layout:${room}`,['task-layout',choices('board','list','timeline')]],
    [`system-task-schedule-range:${room}`,['schedule-range',choices('today','week','month')]],
    [`system-task-schedule-display-mode:${room}`,['schedule-display',choices('list','calendar')]],
    [`system-task-schedule-anchor:${room}`,['schedule-anchor',date]],
    [`system-task-timeline-range:${room}`,['timeline-range',choices('14','month')]],
    [`system-task-timeline-start:${room}`,['timeline-start',date]],
    [`work-board-base-sort:${room}`,['base-sort',choices('smart','due','updated','priority')]],
    [`work-board-list-column-sort:${room}`,['column-sort',columnSort]],
    ['workBoardTodoCompletedCollapsed',['todo-completed',choices('0','1')]],
    ['workBoardTodoHistoryCollapsedV146',['todo-history',choices('0','1')]],
    ['work-board-desktop-sidebar-pinned-v158',['sidebar-pinned',choices('0','1')]],
    ['workBoardMobileBoardStatusIndex',['mobile-status',value=>/^\d{1,4}$/.test(value)]]
  ]);
}
export function createBoardStorageV1({scope,readScope,persistentStorage}={}){
  // Current unsigned entry continues using the exact existing storage object.
  if(scope===undefined&&readScope===undefined){
    if(!persistentStorage)throw new TypeError('Legacy board storage required');
    return persistentStorage;
  }
  if(scope?.status!=='bound'||!uidKey(scope.uid)||!roomKey(scope.roomId)||!label(scope.displayName)||
    !['viewer','editor','admin'].includes(scope.role)||typeof readScope!=='function'||readScope()!==scope)throw new TypeError('Invalid board account scope');
  const values=new Map(),safe=preferences(scope.roomId),identity=new Map([['systemTaskUser',scope.displayName],['systemTaskRoomId',scope.roomId]]);
  const prefix=`board-private-v1:${encodeURIComponent(scope.roomId)}:${scope.uid}:pref:`;
  let retired=false;
  function retire(){retired=true;values.clear();}
  function active(){if(!retired&&readScope()!==scope)retire();return !retired;}
  function requireActive(){if(!active())throw Error('Board storage retired');}
  function getItem(rawKey){
    if(!active())return null;
    const key=String(rawKey);
    if(identity.has(key))return identity.get(key);
    if(values.has(key))return values.get(key);
    const policy=safe.get(key);
    if(!policy)return null;
    let value=null;
    try{const stored=persistentStorage?.getItem(prefix+policy[0]);if(typeof stored==='string'&&policy[1](stored))value=stored;}catch{}
    values.set(key,value);return value;
  }
  function setItem(rawKey,rawValue){
    requireActive();const key=String(rawKey),value=String(rawValue);
    if(identity.has(key)){if(value!==identity.get(key))throw Error('Board identity is fixed');return;}
    const policy=safe.get(key);
    if(policy&&!policy[1](value))throw Error('Invalid board preference');
    values.set(key,value);
    if(policy)try{persistentStorage?.setItem(prefix+policy[0],value);}catch{}
  }
  function removeItem(rawKey){
    requireActive();const key=String(rawKey);
    if(identity.has(key))throw Error('Board identity is fixed');
    const policy=safe.get(key);
    if(!policy){values.delete(key);return;}
    values.set(key,null);
    try{persistentStorage?.removeItem(prefix+policy[0]);}catch{}
  }
  return Object.freeze({getItem,setItem,removeItem,readScope:()=>active()?scope:null,retire});
}
