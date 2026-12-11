// Display only: never changes a schedule or grants permission to edit it.
const dayMs=86400000,japanOffset=9*3600000;
const dateValue=v=>typeof v==='string'&&/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
const dayString=ms=>{const d=new Date(ms);return Number.isFinite(d.getTime())?d.toISOString().split('T')[0]:null;};
const scopeKey=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(v)&&!['constructor','prototype','__proto__'].includes(v);
const validId=v=>typeof v==='string'&&v.length>0&&new TextEncoder().encode(v).length<=768&&!/[.#$/\[\]\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(v)&&!['constructor','prototype','__proto__'].includes(v);
const fallback=()=>({range:'today',mode:'list',anchor:null});
function validPreference(p){
 return p&&typeof p==='object'&&!Array.isArray(p)&&Object.keys(p).length===3&&['range','mode','anchor'].every(k=>Object.hasOwn(p,k))&&['today','week','month'].includes(p.range)&&['list','calendar','timegrid'].includes(p.mode)&&(p.mode!=='calendar'||p.range==='month')&&(p.mode!=='timegrid'||p.range!=='month')&&(p.range==='today'?p.anchor===null:dateValue(p.anchor)&&(p.range!=='month'||p.anchor.endsWith('-01')));
}
export function scheduleDisplayPeriodV1(p,today){
 if(!validPreference(p)||!dateValue(today))return null;
 const start=p.range==='today'?today:p.anchor,base=Date.parse(start+'T00:00:00Z'),next=new Date(base);
 if(p.range==='month')next.setUTCMonth(next.getUTCMonth()+1);else next.setUTCDate(next.getUTCDate()+(p.range==='week'?7:1));
 const end=dayString(next.getTime()),days=(next.getTime()-base)/dayMs;
 return dateValue(end)&&Number.isInteger(days)&&days>=1&&days<=31?{range:p.range,mode:p.mode,start,end,days}:null;
}
export function shiftScheduleDisplayV1(p,today,direction){
 const current=scheduleDisplayPeriodV1(p,today);if(!current||p.range==='today'||![-1,1].includes(direction))return null;
 const next=new Date(current.start+'T00:00:00Z');
 if(p.range==='month')next.setUTCMonth(next.getUTCMonth()+direction);else next.setUTCDate(next.getUTCDate()+7*direction);
 const value={range:p.range,mode:p.mode,anchor:dayString(next.getTime())};return scheduleDisplayPeriodV1(value,today)?value:null;
}
function utcMs(value){
 if(typeof value!=='string'||! /^(?!0000)\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value))return null;
 const ms=Date.parse(value);if(!Number.isFinite(ms))return null;
 const normalized=value.length===20?value.slice(0,-1)+'.000Z':value;
 return new Date(ms).toISOString()===normalized?ms:null;
}
// Validate and sort once for both start-date and interval-based presentations.
function readScheduleDisplayRows(rows){
 if(!Array.isArray(rows)||rows.length>500)return null;
 const unknown=[],seen=new Set(),ordered=[];
 for(const row of rows){
   if(!row||!validId(row.id)||seen.has(row.id))return null;seen.add(row.id);
   const start=utcMs(row.startAt),end=utcMs(row.endAt),day=start===null?null:dayString(start+japanOffset);
   if(start===null||end===null||end<=start||!dateValue(day)){unknown.push(row.id);continue;}
   ordered.push({id:row.id,start,end,day});
 }
 ordered.sort((a,b)=>a.start-b.start||a.id.localeCompare(b.id));
 return {ordered,unknown};
}
export function groupScheduleDisplayV1(rows,p,today){
 const period=scheduleDisplayPeriodV1(p,today),validated=readScheduleDisplayRows(rows);if(!period||!validated)return null;
 const {ordered,unknown}=validated,byDay=new Map(),outside=[];
 for(const row of ordered){if(row.day<period.start||row.day>=period.end){outside.push(row.id);continue;}if(!byDay.has(row.day))byDay.set(row.day,[]);byDay.get(row.day).push(row.id);}
 const days=[];
 for(let i=0;i<period.days;i++){const date=dayString(Date.parse(period.start+'T00:00:00Z')+i*dayMs);if(p.mode!=='list'||byDay.has(date))days.push({date,ids:byDay.get(date)??[]});}
 return {days,outside,unknown};
}
// Half-open intervals [start,end) are clipped to each visible Japan day.
// A record owns one primary card on its first visible day; later segments
// are presentation references only. All segments compete for visual lanes.
export function buildScheduleTimeGridV1(rows,p,today){
 if(p?.mode!=='timegrid')return null;
 const period=scheduleDisplayPeriodV1(p,today),validated=readScheduleDisplayRows(rows);if(!period||!validated)return null;
 const {ordered,unknown}=validated,slotMs=30*60000;
 const start=Date.parse(period.start+'T00:00:00Z')-japanOffset,end=Date.parse(period.end+'T00:00:00Z')-japanOffset;
 const outside=[],active=[];
 for(const row of ordered){if(row.start>=end||row.end<=start)outside.push(row.id);else active.push(row);}
 const assigned=new Set(),days=[];
 for(let i=0;i<period.days;i++){
   const midnight=start+i*dayMs,next=midnight+dayMs,laneEnds=[],ids=[],items=[];
   for(const row of active){
     if(row.start>=next||row.end<=midnight)continue;
     const startSlot=Math.floor((Math.max(row.start,midnight)-midnight)/slotMs),endSlot=Math.ceil((Math.min(row.end,next)-midnight)/slotMs);
     let lane=laneEnds.findIndex(until=>until<=startSlot);
     if(lane<0)lane=laneEnds.length;laneEnds[lane]=endSlot;
     const primary=!assigned.has(row.id);
     if(primary){assigned.add(row.id);ids.push(row.id);}
     items.push({id:row.id,startSlot,endSlot,lane,continues:row.end>next,carryIn:row.start<midnight,primary});
   }
   days.push({date:dayString(midnight+japanOffset),ids,items,lanes:Math.max(1,laneEnds.length),dense:laneEnds.length>4});
 }
 return {days,outside,unknown};
}
export function scheduleDisplayKeyV1(scope){return scope?.status==='bound'&&['viewer','editor','admin'].includes(scope.role)&&scopeKey(scope.roomId)&&scopeKey(scope.uid)?'formal-schedule-display-v1:'+scope.roomId+':'+scope.uid:null;}
function decode(stored,today){try{const p=JSON.parse(stored);return scheduleDisplayPeriodV1(p,today)?p:null;}catch{return null;}}
export function readScheduleDisplayV1(storage,scope,today){
 const key=scheduleDisplayKeyV1(scope);if(!key||!dateValue(today))return {status:'invalid'};
 try{const stored=storage.getItem(key),preference=stored===null?fallback():decode(stored,today);return preference?{status:'ok',preference,stored}:{status:'unavailable'};}catch{return {status:'unavailable'};}
}
export function setScheduleDisplayV1(storage,scope,today,expected,preference){
 const key=scheduleDisplayKeyV1(scope);if(!key||!scheduleDisplayPeriodV1(preference,today)||!(expected===null||typeof expected==='string'&&decode(expected,today)))return {status:'invalid'};
 const current=readScheduleDisplayV1(storage,scope,today);if(current.status!=='ok')return current;if(current.stored!==expected)return {status:'conflict'};
 const value=JSON.stringify({range:preference.range,mode:preference.mode,anchor:preference.anchor});
 try{storage.setItem(key,value);}catch{return {status:'unavailable'};}
 const saved=readScheduleDisplayV1(storage,scope,today);return saved.status==='ok'&&saved.stored===value?saved:{status:'unavailable'};
}

// Resolve only a UI draft-opening action from the current authorized board.
// The existing editor and trusted server still validate every actual write.
export function resolveScheduleDisplayActionV1(context,preference,today,action){
 const scope=context?.scope,board=context?.board,data=board?.data,rows=data?.schedules;
 if(scope?.status!=='bound'||!['editor','admin'].includes(scope.role)||scope.canWriteShared!==true||!scopeKey(scope.uid)||!scopeKey(scope.roomId)||context.blocked!==false||context.canWrite!==true||board?.status!=='ready'||!data||!['uid','roomId','role','displayName','canWriteShared'].every(k=>data[k]===scope[k]))return null;
 const period=scheduleDisplayPeriodV1(preference,today);
 if(!period||!Array.isArray(rows)||rows.length>500||rows.some(row=>!validId(row?.id))||new Set(rows.map(row=>row.id)).size!==rows.length)return null;
 const exact=keys=>action&&typeof action==='object'&&!Array.isArray(action)&&Reflect.ownKeys(action).length===keys.length&&keys.every(k=>Object.hasOwn(action,k));
 if(action?.kind==='edit')return exact(['kind','id'])&&validId(action.id)&&rows.some(row=>row.id===action.id)?{kind:'edit',id:action.id}:null;
 if(action?.kind!=='create'||!exact(['kind','date','slot'])||rows.length>=500||!dateValue(action.date)||action.date<period.start||action.date>=period.end||!Number.isInteger(action.slot)||action.slot<0||action.slot>=48||preference.mode!=='timegrid'&&action.slot!==18)return null;
 const start=Date.parse(action.date+'T00:00:00Z')+action.slot*30*60000,end=start+3600000;
 if(!dateValue(dayString(end))||utcMs(new Date(start-japanOffset).toISOString())===null||utcMs(new Date(end-japanOffset).toISOString())===null)return null;
 return {kind:'create',seed:{startLocal:new Date(start).toISOString().slice(0,16),endLocal:new Date(end).toISOString().slice(0,16)}};
}
