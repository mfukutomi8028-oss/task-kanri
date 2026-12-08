// Read-only capability contract and typed recurrence form conversion. Neither
// a client hint nor a valid draft replaces the trusted transaction review.
import {validTaskRecurrenceV1} from './task-recurrence-rule-v1.mjs';
import {validStagedTaskTransitionStatus,projectTaskStatusFields} from './staged-status-settings-contract.mjs';
const record=v=>v!==null&&typeof v==='object'&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
const exact=(v,keys)=>record(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const scopes=v=>Array.isArray(v)&&Reflect.ownKeys(v).length===v.length+1&&([[],['one'],['one','following','all']].some(a=>a.length===v.length&&a.every((s,i)=>Object.hasOwn(v,i)&&v[i]===s)));
export function validRecurringTaskEditorHintV1(v){
  return exact(v,['status','repeat','deleteScopes','canEditRule','canEditCadence'])&&validStagedTaskTransitionStatus(v.status)&&validTaskRecurrenceV1(v.repeat)&&scopes(v.deleteScopes)&&typeof v.canEditRule==='boolean'&&typeof v.canEditCadence==='boolean'&&(!v.canEditRule||v.deleteScopes.length===3)&&(!v.canEditCadence||v.canEditRule)&&(!v.canEditRule||v.canEditCadence||v.repeat.method!=='dates');
}
export function validRecurringBoardHintsV1(board,scope){
  if(!record(board)||!Array.isArray(board.tasks))return false;
  const enabled=Object.hasOwn(board,'taskRecurrenceAvailable');
  if(enabled&&(board.taskRecurrenceAvailable!==true||board.taskCreationDetailsAvailable!==true||scope?.canWriteShared!==true))return false;
  return board.tasks.every(row=>record(row)&&(!Object.hasOwn(row,'recurrenceEditor')||enabled&&validRecurringTaskEditorHintV1(row.recurrenceEditor)&&Number.isSafeInteger(row.revision)&&row.revision>=1&&row.revision<Number.MAX_SAFE_INTEGER-1&&!['lifecycleStatus','customLifecycleStatus','details','collections','commentPreview'].some(k=>Object.hasOwn(row,k))&&(!Object.hasOwn(row,'readOnlyStatus')||row.readOnlyStatus===row.recurrenceEditor.status)));
}
export function recurringTaskEditorStatusRowV1(row){
  const hint=row?.recurrenceEditor;
  return validRecurringTaskEditorHintV1(hint)?projectTaskStatusFields(hint.status,hint.status):null;
}
const number=v=>typeof v==='string'&&/^\d{1,3}$/.test(v)?Number(v):NaN;
export function buildRecurringEditorRepeatV1(draft,baseline=null,canEditCadence=true){
  try{
    if(!record(draft)||typeof canEditCadence!=='boolean'||baseline!==null&&!validTaskRecurrenceV1(baseline)||!canEditCadence&&(!baseline||baseline.method==='dates'))return null;
    const method=canEditCadence?draft.method:baseline.method;
    const endMode=method==='dates'?'dates':draft.endMode;
    const end={endMode,count:endMode==='count'?number(draft.count):baseline?.rule.count??number(draft.count),endDate:endMode==='date'?draft.endDate:''};
    const cadence=canEditCadence?{anchorDate:draft.anchorDate,interval:number(draft.interval),weekdays:Array.isArray(draft.weekdays)?draft.weekdays.map(number).sort((a,b)=>a-b):[],nth:draft.nth,weekday:number(draft.weekday),monthDay:number(draft.monthDay),selectedDates:method==='dates'&&typeof draft.selectedDates==='string'?draft.selectedDates.trim().split(/[,\s]+/).filter(Boolean).sort():[]}:structuredClone(baseline.rule);
    const value={method,rule:{...cadence,...end}};
    return validTaskRecurrenceV1(value)?value:null;
  }catch{return null;}
}
