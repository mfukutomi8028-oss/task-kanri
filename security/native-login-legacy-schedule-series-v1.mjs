// Offline initial-cutover inventory. The caller must supply the complete room
// snapshot during a write freeze. Never create live data, rename a record, or
// infer members from titles or dates alone.
import {isDeepStrictEqual} from 'node:util';
import {FORMAL_SCHEDULE_SERIES_PREFIX} from '../board-schedule-batch-v1.mjs';
const own=(o,k)=>Object.hasOwn(o,k);
const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&[Object.prototype,null].includes(Object.getPrototypeOf(v));
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v)&&!['__proto__','constructor','prototype'].includes(v)&&!v.startsWith(FORMAL_SCHEDULE_SERIES_PREFIX);
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00.000Z'))&&new Date(v+'T00:00:00.000Z').toISOString().slice(0,10)===v;
const revision=v=>Number.isSafeInteger(v)&&v>=1&&v<Number.MAX_SAFE_INTEGER;
const initialPaths=['scheduleBatchV1','scheduleLegacySeriesV1','scheduleSeriesDeleteV1','scheduleDeletionV1'];
const invalid=()=>({status:'INVALID_INPUT',counts:{series:0,occurrences:0},issues:{}});

export function planLegacyScheduleSeries(room){
 if(!record(room)||!record(room.meta)||!Array.isArray(room.meta.users)||(own(room,'schedules')&&!record(room.schedules))||Object.keys(room.schedules??{}).length>20000)return invalid();
 const issues={},groups=new Map(),add=k=>{issues[k]=(issues[k]??0)+1;};
 for(const k of initialPaths)if(own(room,k))add('initializedSchedulePaths');
 let occurrences=0;
 for(const [key,row] of Object.entries(room.schedules??{})){
  if(!record(row)||!id(key)||row.id!==key){add('invalidScheduleId');continue;}
  const series=own(row,'recurrenceSeriesId')?row.recurrenceSeriesId:'',date=own(row,'recurrenceDate')?row.recurrenceDate:'';
  if(series===''&&date==='')continue;
  if(!id(series)||!day(date)||!revision(row.revision)){add('invalidSeriesMember');continue;}
  let group=groups.get(series);if(!group)groups.set(series,group={rows:[],dates:new Set()});
  if(group.dates.has(date))add('duplicateSeriesDate');
  group.dates.add(date);group.rows.push({id:key,date});occurrences++;
 }
 for(const group of groups.values())if(group.rows.length>200)add('oversizedSeries');
 const counts={series:groups.size,occurrences};
 if(Object.keys(issues).length)return {status:'REVIEW',counts,issues};
 const manifests={};
 for(const [seriesId,group] of groups){
  const rows=group.rows.sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));
  manifests[seriesId]={seriesId,firstId:rows[0].id,secondId:rows[1]?.id??'',items:Object.fromEntries(rows.map((r,i)=>[r.id,{slot:'s'+i,date:r.date}])),slots:Object.fromEntries(rows.map((r,i)=>['s'+i,r.id])),days:Object.fromEntries(rows.map(r=>[r.date,r.id]))};
 }
 return {status:'CLEAR',counts,issues,manifests};
}

// Compare both the original schedule records and the exact derived index.
// The public review result contains only counts, never raw IDs or data.
export function verifyLegacyScheduleSeriesStage(before,staged){
 const plan=planLegacyScheduleSeries(before);
 if(plan.status!=='CLEAR')return {status:plan.status,counts:plan.counts,issues:plan.issues};
 if(!record(staged)||!record(staged.meta))return invalid();
 const issues={};
 if(!isDeepStrictEqual(before.schedules,staged.schedules))issues.scheduleContentChanged=1;
 const expected=plan.counts.series?plan.manifests:undefined;
 if(expected===undefined?own(staged,'scheduleLegacySeriesV1'):!own(staged,'scheduleLegacySeriesV1')||!isDeepStrictEqual(staged.scheduleLegacySeriesV1,expected))issues.manifestMismatch=1;
 for(const k of initialPaths.filter(k=>k!=='scheduleLegacySeriesV1'))if(own(staged,k))issues.initializedSchedulePaths=(issues.initializedSchedulePaths??0)+1;
 return {status:Object.keys(issues).length?'DIFFERENT':'MATCH',counts:plan.counts,issues};
}
