// Civil-date recurrence for the authenticated candidate. The legacy browser
// generator remains unchanged until the reviewed series transaction is ready.
const methods=new Set(['dates','daily','weekdays','weekly','monthlyDay','monthlyNth','monthEnd','lastWeekday','yearly']);
const keys=['anchorDate','interval','weekdays','nth','weekday','monthDay','endMode','count','endDate','selectedDates'];
const record=v=>v!==null&&typeof v==='object'&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
const own=(v,k)=>Object.hasOwn(v,k);
const exact=(v,fields)=>record(v)&&Reflect.ownKeys(v).length===fields.length&&fields.every(k=>own(v,k));
const int=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
const dense=(v,max)=>Array.isArray(v)&&v.length<=max&&Reflect.ownKeys(v).length===v.length+1&&Array.from({length:v.length},(_,i)=>own(v,i)).every(Boolean);
const DAY=86400000;
function serial(year,month,day){const d=new Date(0);d.setUTCFullYear(year,month,day);return d.getTime()/DAY;}
function iso(n){const d=new Date(n*DAY),year=d.getUTCFullYear();return Number.isFinite(year)&&year>=1&&year<=9999?d.toISOString().slice(0,10):'';}
function parse(value){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||value.startsWith('0000-'))return null;
  const [y,m,d]=value.split('-').map(Number),n=serial(y,m-1,d);
  return iso(n)===value?n:null;
}
const day=v=>parse(v)!==null;
const weekday=n=>((n+4)%7+7)%7;
const monday=n=>n-(weekday(n)+6)%7;
export function validTaskRecurrenceV1(value){
  if(!exact(value,['method','rule'])||!methods.has(value.method)||!exact(value.rule,keys))return false;
  const {method,rule:r}=value;
  if(!day(r.anchorDate)||!int(r.interval,1,36)||!dense(r.weekdays,7)||!r.weekdays.length||!r.weekdays.every(v=>int(v,0,6))||new Set(r.weekdays).size!==r.weekdays.length||!['1','2','3','4','5','last'].includes(r.nth)||!int(r.weekday,0,6)||!int(r.monthDay,1,31)||!int(r.count,1,200)||!dense(r.selectedDates,200))return false;
  if(method==='dates')return r.endMode==='dates'&&r.endDate===''&&r.selectedDates.length>0&&r.selectedDates.every((v,i)=>day(v)&&(!i||v>r.selectedDates[i-1]));
  return !r.selectedDates.length&&['count','date','unlimited'].includes(r.endMode)&&(r.endMode==='date'?day(r.endDate)&&r.endDate>=r.anchorDate:r.endDate==='');
}
// Null means invalid input; [] means a reviewed series has no further date.
// Count is a quota of committed successors, not elapsed calendar cycles.
export function previewTaskRecurrenceV1(value,afterDate,limit=1,used=0){
  if(!validTaskRecurrenceV1(value)||!day(afterDate)||!int(limit,1,20)||!int(used,0,Number.MAX_SAFE_INTEGER-1))return null;
  const {method,rule:r}=value,after=parse(afterDate),anchor=parse(r.anchorDate),max=serial(9999,11,31);
  const count=Math.min(limit,r.endMode==='count'?Math.max(0,r.count-used):limit);
  if(!count)return [];
  if(method==='dates')return r.selectedDates.filter(d=>d>afterDate).slice(0,count);
  const end=r.endMode==='date'?parse(r.endDate):max,lower=Math.max(anchor,after+1),out=[];
  if(lower>end)return out;
  const add=n=>{if(n>=lower&&n<=end)out.push(iso(n));return out.length>=count;};
  if(method==='daily'){
    for(let n=anchor+Math.ceil((lower-anchor)/r.interval)*r.interval;n<=end;n+=r.interval)if(add(n))break;
  }else if(method==='weekdays'){
    for(let n=lower;n<=end;n++)if(weekday(n)>=1&&weekday(n)<=5&&add(n))break;
  }else if(method==='weekly'){
    const start=monday(anchor),offsets=r.weekdays.map(w=>(w+6)%7).sort((a,b)=>a-b);
    const first=start+Math.ceil((monday(lower)-start)/(7*r.interval))*7*r.interval;
    for(let w=first;w<=end;w+=7*r.interval){for(const d of offsets)if(add(w+d))break;if(out.length>=count)break;}
  }else{
    const start=new Date(anchor*DAY),from=new Date(lower*DAY),aY=start.getUTCFullYear(),aM=start.getUTCMonth(),aD=start.getUTCDate();
    if(method==='yearly'){
      for(let y=aY+Math.ceil((from.getUTCFullYear()-aY)/r.interval)*r.interval;y<=9999;y+=r.interval){
        const n=serial(y,aM,aD),d=new Date(n*DAY);if(serial(y,0,1)>end)break;
        if(d.getUTCMonth()===aM&&d.getUTCDate()===aD&&add(n))break;
      }
    }else{
      const a=aY*12+aM,b=from.getUTCFullYear()*12+from.getUTCMonth();
      for(let i=a+Math.ceil((b-a)/r.interval)*r.interval;i<120000;i+=r.interval){
        const y=Math.floor(i/12),m=i%12,first=serial(y,m,1),last=serial(y,m+1,0);if(first>end)break;
        let n;
        if(method==='monthlyDay')n=r.monthDay<=last-first+1?first+r.monthDay-1:null;
        else if(method==='monthEnd')n=last;
        else if(method==='lastWeekday')n=last-(weekday(last)===0?2:weekday(last)===6?1:0);
        else if(r.nth==='last')n=last-((weekday(last)-r.weekday+7)%7);
        else{const candidate=first+(r.weekday-weekday(first)+7)%7+(Number(r.nth)-1)*7;n=candidate<=last?candidate:null;}
        if(n!==null&&add(n))break;
      }
    }
  }
  return out;
}
// Japan's civil day is explicit; never use the host or browser timezone.
export function taskRecurrenceJapanDayV1(now){
  return int(now,1,8640000000000000)?iso(Math.floor((now+9*3600000)/DAY)):'';
}
const taskKey=v=>typeof v==='string'&&v.length>0&&new TextEncoder().encode(v).length<=768&&!/[.#$\/\[\]\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(v)&&!['constructor','prototype','__proto__'].includes(v);
export function reviewedTaskRecurrenceV1(row){
  const r=row?.recurrenceRule,method=row?.recurrence;
  if(!record(row)||!taskKey(row.id)||!record(r)||!taskKey(r.seriesId)||!int(r.generatedCount,0,Number.MAX_SAFE_INTEGER-1)||(r.occurrenceDate!==''&&!day(r.occurrenceDate)))return null;
  const config=Object.fromEntries(keys.map(k=>[k,k==='selectedDates'&&!own(r,k)?[]:r[k]]));
  if(!Reflect.ownKeys(r).every(k=>[...keys,'seriesId','occurrenceDate','generatedCount'].includes(k))||!validTaskRecurrenceV1({method,rule:config}))return null;
  // A reviewed termination edit may lower the quota below the historical
  // consumed count. The full series proof still validates that count; the
  // preview clamps remaining successors to zero rather than resetting it.
  return {method,rule:config,seriesId:r.seriesId,occurrenceDate:r.occurrenceDate,generatedCount:r.generatedCount};
}
// Review and calculate a single candidate, not a write. The caller must check
// reciprocal parent/child links, receipt, role and current room revision.
export function nextTaskRecurrenceV1(row,now){
  const source=reviewedTaskRecurrenceV1(row),today=taskRecurrenceJapanDayV1(now);
  if(!source||!today||!(row.dueDate===''||day(row.dueDate))||!(row.dueTime===''||typeof row.dueTime==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(row.dueTime))||row.dueTime&&!row.dueDate)return null;
  const {method,rule,occurrenceDate,generatedCount}=source;
  const next=previewTaskRecurrenceV1({method,rule},occurrenceDate>today?occurrenceDate:today,1,generatedCount);
  if(!next)return null;
  if(!next.length)return {date:'',dueDate:'',dueTime:'',generatedCount};
  const date=next[0],dueDate=row.dueDate?iso(parse(date)+parse(row.dueDate)-parse(occurrenceDate||rule.anchorDate)):'';
  if(row.dueDate&&!dueDate)return null;
  return {date,dueDate,dueTime:dueDate?row.dueTime:'',generatedCount:generatedCount+1};
}
