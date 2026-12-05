// Shared preview contract. Status hints and options never authorize writes.
import {stagedTaskDefaultStatuses,validStagedTaskTransitionStatus,validStatusSettingsList,sameStagedTaskStatus} from '../../security/staged-status-settings-contract.mjs';
export const taskStates=stagedTaskDefaultStatuses;
// Preserve exact legacy display labels, even when not valid transition sources.
const readOnlyLabel=value=>typeof value==='string'&&value.length>0&&value.length<=20&&
  value===value.normalize('NFKC')&&value===value.trim()&&
  !/[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u.test(value)&&!taskStates.includes(value);
const customLabel=value=>validStagedTaskTransitionStatus(value)&&!taskStates.includes(value);
const fields=['lifecycleStatus','customLifecycleStatus','readOnlyStatus'];
const hasOnly=(row,key)=>row!=null&&Object.hasOwn(row,key)&&fields.every(field=>field===key||!Object.hasOwn(row,field));
export const lifecycleReady=row=>hasOnly(row,'lifecycleStatus')&&taskStates.includes(row.lifecycleStatus);
const customReady=row=>hasOnly(row,'customLifecycleStatus')&&customLabel(row.customLifecycleStatus);
export const statusTransitionReady=row=>lifecycleReady(row)||customReady(row);
export const currentTaskStatus=row=>lifecycleReady(row)?row.lifecycleStatus:customReady(row)?row.customLifecycleStatus:null;
export const validTaskStatusFields=row=>row!=null&&(!Object.hasOwn(row,'recurrenceCompletionBlocked')||typeof row.recurrenceCompletionBlocked==='boolean')&&(fields.every(key=>!Object.hasOwn(row,key))||statusTransitionReady(row)||(hasOnly(row,'readOnlyStatus')&&readOnlyLabel(row.readOnlyStatus)));
export function projectTaskStatusFields(status,lifecycleStatus){
  if(lifecycleStatus!==null){
    if(lifecycleStatus!==status)return {};
    if(taskStates.includes(status))return {lifecycleStatus:status};
    return customLabel(status)?{customLifecycleStatus:status}:{};
  }
  return readOnlyLabel(status)?{readOnlyStatus:status}:{};
}
export function taskTransitionOptions(row,settings){
  const current=currentTaskStatus(row);
  if(current===null)return [];
  const options=[...(customReady(row)?[current]:[]),...taskStates.filter(value=>row?.recurrenceCompletionBlocked!==true||value===current||value!=='完了')];
  if(validStatusSettingsList(settings))for(const label of settings){
    if(customLabel(label)&&!options.some(value=>sameStagedTaskStatus(value,label)))options.push(label);
  }
  return options;
}
export function canSelectTaskTransition(row,target,settings){
  const current=currentTaskStatus(row);
  return current!==null&&validStagedTaskTransitionStatus(target)&&!sameStagedTaskStatus(current,target)&&taskTransitionOptions(row,settings).includes(target);
}
// The caller renders this with textContent, never as HTML.
export const taskLabel=row=>row.title+(statusTransitionReady(row)?' / '+currentTaskStatus(row):
  hasOnly(row,'readOnlyStatus')&&readOnlyLabel(row.readOnlyStatus)?' / '+row.readOnlyStatus+'\uff08\u53c2\u7167\u306e\u307f\uff09':'');
