// Display-only status grouping of the existing authorized task cards.
// A layout preference never grants write authority or changes task status.
const modes=new Set(['list','board','timeline']);
const reserved=v=>['constructor','prototype','__proto__'].includes(v);
const scopeKey=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(v)&&!reserved(v);
const taskKey=v=>typeof v==='string'&&v.length>0&&new TextEncoder().encode(v).length<=768&&!/[.#$/\[\]\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(v)&&!reserved(v);
const statuses=['\u672a\u7740\u624b','\u5bfe\u5fdc\u4e2d','\u78ba\u8a8d\u5f85\u3061','\u4fdd\u7559'];
const completed='\u5b8c\u4e86';
const statusLabel=v=>typeof v==='string'&&v.length>0&&v.length<=20&&v===v.trim()&&v===v.normalize('NFKC')&&!/[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u.test(v);
function projectedStatus(row){
  const values=['lifecycleStatus','customLifecycleStatus','readOnlyStatus'].filter(k=>Object.hasOwn(row,k));
  return values.length===1&&statusLabel(row[values[0]])?row[values[0]]:null;
}
export function groupFormalTaskLayoutV1(rows,cardIds){
  if(!Array.isArray(rows)||rows.length>500||!Array.isArray(cardIds)||cardIds.length>rows.length)return null;
  const byId=new Map(),groups=new Map(),seen=new Set();
  for(const row of rows){if(!row||!taskKey(row.id)||byId.has(row.id))return null;byId.set(row.id,row);}
  for(const id of cardIds){
    if(!taskKey(id)||!byId.has(id)||seen.has(id))return null;seen.add(id);
    const status=projectedStatus(byId.get(id)),key=status===null?'unknown':'status:'+status;
    if(!groups.has(key))groups.set(key,{key,label:status??'\u72b6\u614b\u672a\u78ba\u8a8d',ids:[]});groups.get(key).ids.push(id);
  }
  const rank=g=>g.key==='unknown'?statuses.length+2:g.label===completed?statuses.length+1:statuses.includes(g.label)?statuses.indexOf(g.label):statuses.length;
  return [...groups.values()].sort((a,b)=>rank(a)-rank(b)||a.label.localeCompare(b.label,'ja'));
}
export function formalTaskLayoutKeyV1(scope){return scope?.status==='bound'&&['viewer','editor','admin'].includes(scope.role)&&scopeKey(scope.roomId)&&scopeKey(scope.uid)?'formal-task-layout-v1:'+scope.roomId+':'+scope.uid:null;}
export function readFormalTaskLayoutV1(storage,scope){
  const key=formalTaskLayoutKeyV1(scope);if(!key)return {status:'invalid'};
  try{const stored=storage.getItem(key);return stored===null||modes.has(stored)?{status:'ok',mode:stored??'list',stored}:{status:'unavailable'};}catch{return {status:'unavailable'};}
}
export function setFormalTaskLayoutV1(storage,scope,expected,mode){
  const key=formalTaskLayoutKeyV1(scope);if(!key||!(expected===null||modes.has(expected))||!modes.has(mode))return {status:'invalid'};
  const current=readFormalTaskLayoutV1(storage,scope);if(current.status!=='ok')return current;
  if(current.stored!==expected)return {status:'conflict'};
  try{storage.setItem(key,mode);}catch{return {status:'unavailable'};}
  const saved=readFormalTaskLayoutV1(storage,scope);return saved.status==='ok'&&saved.stored===mode?saved:{status:'unavailable'};
}
// The legacy task layout is room-wide; never infer personal ownership.
export function reviewLegacyTaskLayoutV1(storage,scope){
  const current=readFormalTaskLayoutV1(storage,scope);if(current.status!=='ok')return current;if(current.stored!==null)return {status:'existing'};
  try{const mode=storage.getItem('system-task-layout:'+scope.roomId);return mode===null?{status:'missing'}:modes.has(mode)?{status:'available',mode}:{status:'unavailable'};}catch{return {status:'unavailable'};}
}
export function importLegacyTaskLayoutV1(storage,scope,mode){
  if(!modes.has(mode))return {status:'invalid'};
  const review=reviewLegacyTaskLayoutV1(storage,scope);if(review.status==='invalid'||review.status==='unavailable')return review;
  if(review.status!=='available'||review.mode!==mode)return {status:'conflict'};
  return setFormalTaskLayoutV1(storage,scope,null,mode);
}

// Calendar arithmetic uses date-only UTC values, independent of browser DST.
// The caller supplies today's Japan calendar date.
const dayMs=86400000;
const dateValue=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
const isoDay=ms=>{const d=new Date(ms);return Number.isFinite(d.getTime())?d.toISOString().split('T')[0]:null;};
export function formalTimelinePeriodV1(range,anchor){
  if(!['14','month'].includes(range)||!dateValue(anchor))return null;
  const start=range==='month'?anchor.slice(0,7)+'-01':anchor,base=Date.parse(start+'T00:00:00Z');
  const next=new Date(base);
  if(range==='month')next.setUTCMonth(next.getUTCMonth()+1);
  else next.setUTCDate(next.getUTCDate()+14);
  const end=isoDay(next.getTime()-dayMs),days=(next.getTime()-base)/dayMs;
  return dateValue(end)&&Number.isSafeInteger(days)&&days>=14&&days<=31?{range,start,end,days}:null;
}
function exactPeriod(period){
  const current=formalTimelinePeriodV1(period?.range,period?.start);
  return current&&current.start===period.start&&current.end===period.end&&current.days===period.days?current:null;
}
export function shiftFormalTimelineV1(period,direction){
  const current=exactPeriod(period);if(!current||![-1,1].includes(direction))return null;
  const next=new Date(current.start+'T00:00:00Z');
  if(current.range==='month')next.setUTCMonth(next.getUTCMonth()+direction);
  else next.setUTCDate(next.getUTCDate()+7*direction);
  return formalTimelinePeriodV1(current.range,isoDay(next.getTime()));
}
const dueValue=v=>v===null||v===''||typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/.test(v)&&dateValue(v.slice(0,10));
export function groupFormalTaskTimelineV1(rows,cardIds,hints,period){
  const current=exactPeriod(period);if(!current||!groupFormalTaskLayoutV1(rows,cardIds))return null;
  const byId=new Set(rows.map(row=>row.id)),dueById=new Map();
  if(hints!==null&&hints!==undefined){
    if(!Array.isArray(hints)||hints.length!==rows.length)return null;
    for(const hint of hints){if(!hint||!byId.has(hint.id)||dueById.has(hint.id)||!dueValue(hint.due))return null;dueById.set(hint.id,hint.due);}
  }
  const groups=new Map(),labels={before:'\u671f\u9593\u524d',after:'\u671f\u9593\u5f8c',none:'\u671f\u9650\u306a\u3057',unknown:'\u671f\u9650\u672a\u78ba\u8a8d'};
  for(const id of cardIds){
    const due=dueById.get(id),date=typeof due==='string'&&due?due.slice(0,10):null;
    const key=due===''?'none':date===null?'unknown':date<current.start?'before':date>current.end?'after':'date:'+date;
    if(!groups.has(key))groups.set(key,{key,label:labels[key]??date,date:key.startsWith('date:')?date:null,ids:[]});
    groups.get(key).ids.push(id);
  }
  const rank=g=>g.key==='before'?0:g.date?1:g.key==='after'?2:g.key==='none'?3:4;
  return [...groups.values()].sort((a,b)=>rank(a)-rank(b)||(a.date??'').localeCompare(b.date??''));
}
export function formalTimelineKeyV1(scope){return formalTaskLayoutKeyV1(scope)?'formal-task-timeline-v1:'+scope.roomId+':'+scope.uid:null;}
function storedTimeline(value){
  if(typeof value!=='string')return null;
  const [range,anchor,...rest]=value.split(':'),period=rest.length?null:formalTimelinePeriodV1(range,anchor);
  return period&&period.start===anchor?period:null;
}
export function readFormalTimelineV1(storage,scope,today){
  const key=formalTimelineKeyV1(scope),fallback=formalTimelinePeriodV1('14',today);if(!key||!fallback)return {status:'invalid'};
  try{
    const stored=storage.getItem(key),period=stored===null?fallback:storedTimeline(stored);
    return period?{status:'ok',range:period.range,start:period.start,stored}:{status:'unavailable'};
  }catch{return {status:'unavailable'};}
}
export function setFormalTimelineV1(storage,scope,today,expected,range,anchor){
  const key=formalTimelineKeyV1(scope),period=formalTimelinePeriodV1(range,anchor);
  if(!key||!period||!(expected===null||storedTimeline(expected)))return {status:'invalid'};
  const current=readFormalTimelineV1(storage,scope,today);if(current.status!=='ok')return current;
  if(current.stored!==expected)return {status:'conflict'};
  const value=period.range+':'+period.start;
  try{storage.setItem(key,value);}catch{return {status:'unavailable'};}
  const saved=readFormalTimelineV1(storage,scope,today);return saved.status==='ok'&&saved.stored===value?saved:{status:'unavailable'};
}
