// Browser-safe command and acknowledgement for an explicit batch of dates.
// The server independently verifies identity, source revision and overlap.
const record=v=>v!==null&&typeof v==='object'&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
const exact=(v,keys)=>record(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const text=(v,max)=>typeof v==='string'&&v.length<=max&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\uD800-\uDFFF]/u.test(v);
const label=v=>text(v,64)&&v.length>0&&v.trim()===v&&!/[\t\r\n]/.test(v);
const id=v=>typeof v==='string'&&v.length>0&&new TextEncoder().encode(v).length<=768&&!/[.#$\/\[\]\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(v)&&!['constructor','prototype','__proto__'].includes(v);
const op=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(v)&&id(v);
const rev=v=>Number.isSafeInteger(v)&&v>=0&&v<Number.MAX_SAFE_INTEGER;
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!v.startsWith('0000-')&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const instant=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const dates=v=>Array.isArray(v)&&v.length<=200&&Reflect.ownKeys(v).length===v.length+1&&Array.from({length:v.length},(_,i)=>Object.hasOwn(v,i)&&day(v[i])&&(!i||v[i-1]<v[i])).every(Boolean);
export const isScheduleBatchV1=v=>v?.kind==='copy'||v?.kind==='create-many';
export function validScheduleBatchIntentV1(v,{confirmed}={}){
  if(!record(v)||!isScheduleBatchV1(v)||!op(v.requestId)||!dates(v.dates)||!v.dates.length)return false;
  const approval=Object.hasOwn(v,'confirmation');
  if(confirmed!==undefined&&approval!==confirmed||approval&&!digest(v.confirmation))return false;
  const keys=['kind','requestId','dates',...(approval?['confirmation']:[])];
  if(v.kind==='copy')return exact(v,[...keys,'scheduleId','expectedRevision'])&&id(v.scheduleId)&&rev(v.expectedRevision);
  if(!exact(v,[...keys,'values'])||!record(v.values))return false;
  const x=v.values,relation=Object.hasOwn(x,'relation');
  return exact(x,['title','startAt','endAt','location','memo','assignment',...(relation?['relation']:[])])&&text(x.title,80)&&Boolean(x.title.trim())&&instant(x.startAt)&&instant(x.endAt)&&x.startAt<x.endAt&&text(x.location,60)&&text(x.memo,1000)&&exact(x.assignment,['assignee','category'])&&label(x.assignment.assignee)&&label(x.assignment.category)&&(!relation||exact(x.relation,['taskId','expectedTaskRevision'])&&(x.relation.taskId===''?x.relation.expectedTaskRevision===null:id(x.relation.taskId)&&rev(x.relation.expectedTaskRevision)));
}
// Fixed JST calendar days; independent of the runtime's local timezone.
export function shiftScheduleDateV1(source,date){
  if(!day(date)||!instant(source?.startAt)||!instant(source?.endAt)||source.startAt>=source.endAt)return null;
  try{
    const offset=9*3600000,start=Date.parse(source.startAt),local=new Date(start+offset).toISOString();
    const next=Date.parse(date+'T'+local.slice(11))-offset,end=next+Date.parse(source.endAt)-start;
    const value={startAt:new Date(next).toISOString(),endAt:new Date(end).toISOString()};
    return instant(value.startAt)&&instant(value.endAt)&&value.startAt<value.endAt?value:null;
  }catch{return null;}
}
export function validScheduleBatchReviewV1(v,intent){
  return validScheduleBatchIntentV1(intent,{confirmed:false})&&exact(v,['status','count','conflictDates','confirmation'])&&v.status==='ready'&&v.count===intent.dates.length&&dates(v.conflictDates)&&v.conflictDates.every(date=>intent.dates.includes(date))&&digest(v.confirmation);
}
export function scheduleBatchAckV1(intent,result){
  return validScheduleBatchIntentV1(intent,{confirmed:true})&&exact(result,['status','requestId','count'])&&['applied','already-applied'].includes(result.status)&&result.requestId===intent.requestId&&result.count===intent.dates.length?{status:result.status,requestId:result.requestId,count:result.count}:null;
}
// The date-list editor preserves the legacy sorted, deduplicated date list.
export function parseScheduleBatchDatesV1(value){
  if(typeof value!=='string'||value.length>6000)return null;
  const result=[...new Set(value.trim().split(/[\s,\u3001]+/).filter(Boolean))].sort();
  return result.length&&dates(result)?result:null;
}
