// Shared sort hints are read-only. Device preferences are not authority and
// never write business data. No legacy key is read during normal preference load.
const modes=['smart','due','updated','priority'];
const priorities=['\u7dca\u6025','\u9ad8','\u4e2d','\u4f4e'];
const record=v=>v!==null&&typeof v==='object'&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
const own=(v,k)=>Object.hasOwn(v,k);
const reserved=v=>['constructor','prototype','__proto__'].includes(v);
const scopeKey=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(v)&&!reserved(v);
const taskKey=v=>typeof v==='string'&&v.length>0&&new TextEncoder().encode(v).length<=768&&!/[.#$/\[\]\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(v)&&!reserved(v);
const date=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
const time=v=>typeof v==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v);
const timestamp=v=>Number.isSafeInteger(v)&&v>=0&&v<=8640000000000000;
const dueValue=v=>v===''||typeof v==='string'&&v.length===16&&v[10]==='T'&&date(v.slice(0,10))&&time(v.slice(11));
function due(row){const d=row.dueDate??'',t=row.dueTime??'';return d===''&&t===''?'':date(d)&&(t===''||time(t))?d+'T'+(t||'23:59'):null;}
export function projectTaskSortHintsV1(raw){
  if(!record(raw)||Object.keys(raw).length>500||Object.entries(raw).some(([id,row])=>!taskKey(id)||!record(row)))return null;
  return Object.entries(raw).map(([id,row])=>({id,pinned:typeof row.pinned==='boolean'?row.pinned:row.pinned===undefined?false:null,priority:priorities.includes(row.priority)?priorities.indexOf(row.priority):null,due:due(row),updatedAt:timestamp(row.updatedAt)?row.updatedAt:null}));
}
function hintIndex(tasks,hints){
  if(!Array.isArray(tasks)||!Array.isArray(hints)||tasks.length>500||hints.length!==tasks.length)return null;
  const ids=new Set(tasks.map(row=>row?.id)),index=new Map();if(ids.size!==tasks.length||[...ids].some(id=>!taskKey(id)))return null;
  for(const row of hints){if(!record(row)||Reflect.ownKeys(row).length!==5||!['id','pinned','priority','due','updatedAt'].every(k=>own(row,k))||!ids.has(row.id)||index.has(row.id)||![true,false,null].includes(row.pinned)||![0,1,2,3,null].includes(row.priority)||row.due!==null&&!dueValue(row.due)||row.updatedAt!==null&&!timestamp(row.updatedAt))return null;index.set(row.id,row);}
  return index;
}
export function validTaskSortBoardV1(board){return record(board)&&(!own(board,'taskSortHints')||board.taskSortHints===null||hintIndex(board.tasks,board.taskSortHints)!==null);}
export function sortFormalTasksV1(tasks,hints,mode,today){
  const index=hintIndex(tasks,hints);if(!index||!modes.includes(mode)||!date(today))return [...tasks];
  const pin=h=>h.pinned===true?0:h.pinned===false?1:2;
  const priority=h=>h.priority??9;
  const rank=h=>h.due===null?4:h.due===''?3:h.due.slice(0,10)<today?0:h.due.slice(0,10)===today?1:2;
  const dueRank=h=>h.due===null?'~unknown':h.due===''?'~none':h.due;
  const updated=h=>h.updatedAt===null?Number.MAX_SAFE_INTEGER:-h.updatedAt;
  const cmp=(a,b)=>a<b?-1:a>b?1:0;
  const tuple=h=>mode==='smart'?[pin(h),rank(h),priority(h),dueRank(h),updated(h)]:mode==='due'?[pin(h),dueRank(h)]:mode==='updated'?[pin(h),updated(h)]:[pin(h),priority(h),dueRank(h)];
  return [...tasks].sort((a,b)=>{const l=tuple(index.get(a.id)),r=tuple(index.get(b.id));for(let i=0;i<l.length;i++){const d=cmp(l[i],r[i]);if(d)return d;}return mode==='smart'?String(a.title??'').localeCompare(String(b.title??''),'ja'):0;});
}
export function formalTaskSortKeyV1(scope){return scope?.status==='bound'&&['viewer','editor','admin'].includes(scope.role)&&scopeKey(scope.roomId)&&scopeKey(scope.uid)?'formal-task-sort-v1:'+scope.roomId+':'+scope.uid:null;}
export function readFormalTaskSortV1(storage,scope){
  const key=formalTaskSortKeyV1(scope);if(!key)return {status:'invalid'};
  try{const stored=storage.getItem(key);return stored===null||modes.includes(stored)?{status:'ok',mode:stored??'smart',stored}:{status:'unavailable'};}catch{return {status:'unavailable'};}
}
export function setFormalTaskSortV1(storage,scope,expected,mode){
  const key=formalTaskSortKeyV1(scope);if(!key||!(expected===null||modes.includes(expected))||!modes.includes(mode))return {status:'invalid'};
  const current=readFormalTaskSortV1(storage,scope);if(current.status!=='ok')return current;
  if(current.stored!==expected)return {status:'conflict'};
  try{storage.setItem(key,mode);}catch{return {status:'unavailable'};}
  const saved=readFormalTaskSortV1(storage,scope);return saved.status==='ok'&&saved.stored===mode?saved:{status:'unavailable'};
}
// The old sort was room-wide, not a private user's preference. Import it only
// on explicit selection; do not infer ownership or touch the original key.
export function reviewLegacyTaskSortV1(storage,scope){
  const current=readFormalTaskSortV1(storage,scope);if(current.status!=='ok')return current;if(current.stored!==null)return {status:'existing'};
  try{const mode=storage.getItem('work-board-base-sort:'+scope.roomId);return mode===null?{status:'missing'}:modes.includes(mode)?{status:'available',mode}:{status:'unavailable'};}catch{return {status:'unavailable'};}
}
export function importLegacyTaskSortV1(storage,scope,reviewedMode){
  if(!modes.includes(reviewedMode))return {status:'invalid'};
  const review=reviewLegacyTaskSortV1(storage,scope);if(review.status==='invalid'||review.status==='unavailable')return review;
  if(review.status!=='available'||review.mode!==reviewedMode)return {status:'conflict'};
  return setFormalTaskSortV1(storage,scope,null,reviewedMode);
}
