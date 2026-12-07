// Shared start-date contract and sidecar preparation. The trusted caller
// must verify the current task revision, membership and recurrence state.
const record=v=>v!==null&&typeof v==='object'&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
const own=(v,k)=>Object.hasOwn(v,k);
const key=v=>typeof v==='string'&&v.length>0&&new TextEncoder().encode(v).length<=768&&!/[.#$\/\[\]\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(v)&&!['constructor','prototype','__proto__'].includes(v);
const revision=v=>Number.isSafeInteger(v)&&v>=0&&v<Number.MAX_SAFE_INTEGER;
const stamp=v=>Number.isSafeInteger(v)&&v>0&&v<=8640000000000000;
const label=v=>typeof v==='string'&&v.length>0&&v.length<=64&&v.trim()===v&&!/[\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(v);
export function validTaskStartDateV1(v){
  return v===''||typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!v.startsWith('0000-')&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
}
export function reviewTaskStartV1(shared,id){
  if(!record(shared)||!key(id))return null;
  const starts=own(shared,'taskStarts')?shared.taskStarts:{};
  if(!record(starts)||Object.keys(starts).length>500)return null;
  if(!own(starts,id))return {date:'',revision:0,record:null};
  const row=starts[id];
  if(!record(row)||!own(row,'date')||!own(row,'revision')||!validTaskStartDateV1(row.date)||!revision(row.revision)||!Reflect.ownKeys(row).every(k=>['date','revision','updatedAt','updatedBy'].includes(k)))return null;
  if(own(row,'updatedAt')!==own(row,'updatedBy')||own(row,'updatedAt')&&(!stamp(row.updatedAt)||!label(row.updatedBy)))return null;
  return {date:row.date,revision:row.revision,record:row};
}
export function prepareTaskStartV1(shared,id,requested,dueDate,actor){
  const prior=reviewTaskStartV1(shared,id);if(!prior)return null;
  const date=requested===undefined?prior.date:requested;
  if(!validTaskStartDateV1(date)||!validTaskStartDateV1(dueDate)||date&&dueDate&&date>dueDate)return null;
  if(date===prior.date)return {shared,changed:false};
  if(!record(actor)||!label(actor.displayName)||!stamp(actor.now)||actor.now<(prior.record?.updatedAt??0)||!revision(prior.revision+1)||!prior.record&&Object.keys(shared.taskStarts??{}).length>=500)return null;
  return {shared:{...shared,taskStarts:{...shared.taskStarts,[id]:{date,revision:prior.revision+1,updatedAt:actor.now,updatedBy:actor.displayName}}},changed:true};
}
// Remove only a reviewed sidecar belonging to the selected ordinary task.
// Other references must still pass the existing deletion dependency scan.
export function removeTaskStartV1(shared,id){
  const prior=reviewTaskStartV1(shared,id);if(!prior)return null;
  if(!prior.record)return shared;
  const taskStarts={...shared.taskStarts};delete taskStarts[id];
  const next={...shared};if(Object.keys(taskStarts).length)next.taskStarts=taskStarts;else delete next.taskStarts;
  return next;
}
