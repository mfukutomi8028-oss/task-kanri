// Search the current authorized schedule projection only; never fetch or persist metadata.
const roles=new Set(['viewer','editor','admin']);
const key=v=>typeof v==='string'&&v.length>0&&new TextEncoder().encode(v).length<=768&&!/[.#$/\[\]\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(v)&&!['constructor','prototype','__proto__'].includes(v);
const scopeKey=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(v)&&!['constructor','prototype','__proto__'].includes(v);
const text=(v,max)=>typeof v==='string'&&v.length<=max;
const label=v=>text(v,64)&&v.length>0&&v===v.trim()&&!/[\u0000-\u001f\u007f]/.test(v);
const shape=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const normalize=v=>v.normalize('NFKC').toLowerCase().replace(/\s+/gu,'');
const sorted=values=>[...values].sort((a,b)=>a.localeCompare(b,'ja'));
export function emptyScheduleFilterV1(){return {query:'',assignee:'',category:''};}
function editorMetadata(row,scope){
 if(!scope.canWriteShared||!['editor','admin'].includes(scope.role))return null;
 const e=row.editor,linked=e&&Object.hasOwn(e,'relatedTaskId');
 return shape(e,['revision','assignee','category','location','memo',...(linked?['relatedTaskId']:[])])&&Number.isSafeInteger(e.revision)&&e.revision>=0&&e.revision<Number.MAX_SAFE_INTEGER&&label(e.assignee)&&label(e.category)&&text(e.location,60)&&text(e.memo,1000)&&(!linked||key(e.relatedTaskId))?e:null;
}
export function buildScheduleFilterV1(board,scope){
 if(scope?.status!=='bound'||!roles.has(scope.role)||!scopeKey(scope.uid)||!scopeKey(scope.roomId)||typeof scope.canWriteShared!=='boolean'||!board||!['roomId','uid','role','displayName','canWriteShared'].every(k=>board[k]===scope[k])||!Array.isArray(board.schedules)||board.schedules.length>500||!Array.isArray(board.tasks)||board.tasks.length>500)return null;
 const taskTitles=new Map(),ids=new Set(),entries=[],assignees=new Set(),categories=new Set();
 for(const task of board.tasks){if(!key(task?.id)||!text(task.title,512)||taskTitles.has(task.id))return null;taskTitles.set(task.id,task.title);}
 for(const row of board.schedules){
   if(!key(row?.id)||!text(row.title,512)||ids.has(row.id))return null;
   ids.add(row.id);const e=editorMetadata(row,scope),assignee=e?.assignee??null,category=e?.category??null;
   if(assignee)assignees.add(assignee);if(category)categories.add(category);
   const terms=[row.title,assignee,category,e?.location,e?.memo,e?.relatedTaskId?taskTitles.get(e.relatedTaskId):null];
   entries.push({id:row.id,assignee,category,haystack:normalize(terms.filter(v=>typeof v==='string').join(' '))});
 }
 return {entries,assignees:sorted(assignees),categories:sorted(categories)};
}
export function filterScheduleIdsV1(index,filter){
 if(!Array.isArray(index?.entries)||!shape(filter,['query','assignee','category'])||!text(filter.query,200)||!['assignee','category'].every(k=>filter[k]===''||label(filter[k])))return null;
 const q=normalize(filter.query);
 return index.entries.filter(row=>(!filter.assignee||row.assignee===filter.assignee)&&(!filter.category||row.category===filter.category)&&(!q||row.haystack.includes(q))).map(row=>row.id);
}
