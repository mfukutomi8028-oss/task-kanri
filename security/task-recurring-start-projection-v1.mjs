// Read-only start projection from already scoped shared task records.
// Structural consistency here is not a historical proof or write authority.
import {reviewedTaskRecurrenceV1} from './task-recurrence-rule-v1.mjs';
const key=v=>typeof v==='string'&&v.length>0&&Buffer.byteLength(v,'utf8')<=768&&!/[.#$\/\[\]\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(v)&&!['constructor','prototype','__proto__'].includes(v);

// A single original-root deletion retains the generated IDs and their
// counts, while clearing the first surviving row's parent. Do not infer
// from a lone parentless row without the complete scoped collection.
function isRootlessHead(row,r,tasks){
  if(row.recurringParentId!==''||!/^formalTask_[a-f0-9]{64}$/.test(r.seriesId)||!Array.isArray(tasks)||tasks.length>500||!tasks.includes(row)||tasks.some(t=>t?.id===r.seriesId))return false;
  const members=tasks.filter(t=>t?.recurrenceRule?.seriesId===r.seriesId),byId=new Map(members.map(t=>[t.id,t]));
  if(byId.size!==members.length)return false;
  const seen=new Set();let current=row,parent='',prior='';
  while(current){
    const next=current.nextRecurringTaskId,rule=reviewedTaskRecurrenceV1(current);
    if(!rule||rule.seriesId!==r.seriesId||!rule.occurrenceDate||rule.occurrenceDate<=prior||current.id!=='rec-'+r.seriesId+'-'+rule.occurrenceDate||current.operationId!==current.id||current.recurringParentId!==parent||!(next===''||key(next))||seen.has(current.id)||rule.generatedCount!==seen.size+1+Number(Boolean(next)))return false;
    seen.add(current.id);prior=rule.occurrenceDate;parent=current.id;
    if(next==='')break;
    current=byId.get(next);if(!current)return false;
  }
  return seen.size===members.length&&!tasks.some(t=>!seen.has(t?.id)&&(seen.has(t?.recurringParentId)||seen.has(t?.nextRecurringTaskId)));
}
// Do not persist a duplicate start-date record. Explicit start entries,
// including an intentionally cleared date, always override this inference.
export function inferRecurringTaskStartV1(row,tasks){
  const r=reviewedTaskRecurrenceV1(row);
  return r&&r.occurrenceDate&&(key(row.recurringParentId)||isRootlessHead(row,r,tasks))?r.occurrenceDate:'';
}
export function appendRecurringTaskStartsV1(explicit,tasks){
  const known=new Set(explicit.map(row=>row.id)),out=[...explicit];
  for(const row of tasks){const date=inferRecurringTaskStartV1(row,tasks);if(date&&!known.has(row.id)){out.push({id:row.id,date});known.add(row.id);}}
  return out.length<=500?out:null;
}
