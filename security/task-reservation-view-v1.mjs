// Read-only partition of the existing task/start projection. No derived dates
// are stored and every task is retained in exactly one list.
import {validTaskStartDateV1} from './task-start-date-v1.mjs';
export function partitionTaskReservationsV1(tasks,starts,now){
  if(!Array.isArray(tasks)||!Array.isArray(starts)||tasks.length>500||starts.length>500||!Number.isSafeInteger(now))return null;
  const shifted=new Date(now+9*3600000);
  if(!Number.isFinite(shifted.getTime()))return null;
  const today=shifted.toISOString().slice(0,10);
  if(!validTaskStartDateV1(today))return null;
  const dates=new Map(),seen=new Set(),active=[],reserved=[];
  for(const row of starts){
    if(typeof row?.id!=='string'||!row.id||dates.has(row.id)||!validTaskStartDateV1(row.date))return null;
    dates.set(row.id,row.date);
  }
  for(const row of tasks){
    if(typeof row?.id!=='string'||!row.id||seen.has(row.id))return null;
    seen.add(row.id);
    (dates.has(row.id)&&dates.get(row.id)>today?reserved:active).push(row);
  }
  return {active,reserved};
}
