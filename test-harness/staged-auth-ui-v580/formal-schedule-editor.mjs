// Field binding for the existing isolated board editor, not a second writer.
import {scheduleUtcToJapanInput,scheduleJapanInputToUtc} from './formal-schedule-time.mjs';
const exact=(value,keys)=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
const text=(value,max)=>typeof value==='string'&&value.length<=max;
const label=value=>text(value,64)&&value.trim()===value&&value.length>0&&!/[\u0000-\u001f\u007f]/.test(value);
const key=value=>typeof value==='string'&&value.length>0&&new TextEncoder().encode(value).length<=768&&!/[.#$\/\[\]\u0000-\u001f\u007f]/.test(value)&&!['constructor','prototype','__proto__'].includes(value);
export function scheduleEditorValues(input){
  if(!input||!text(input.title,80)||!input.title.trim()||/[\r\n]/.test(input.title)||
    !text(input.location,60)||/[\r\n]/.test(input.location)||!text(input.memo,1000)||/\r/.test(input.memo))return null;
  const startAt=scheduleJapanInputToUtc(input.startLocal),endAt=scheduleJapanInputToUtc(input.endLocal);
  if(!startAt||!endAt||startAt>=endAt)return null;
  return {title:input.title.trim(),startAt,endAt,location:input.location.trim(),memo:input.memo.trim()};
}
// Reject loss from native single-line/textarea normalization or the trusted
// planner's trimming. Such legacy records remain visible, not silently edited.
export function scheduleEditorDraft(row){
  const metadata=row?.editor;
  if(!key(row?.id)||!exact(metadata,['revision','assignee','category','location','memo'])||
    !Number.isSafeInteger(metadata.revision)||metadata.revision<0||metadata.revision>=Number.MAX_SAFE_INTEGER||!label(metadata.assignee)||!label(metadata.category))return null;
  const input={title:row.title,startLocal:scheduleUtcToJapanInput(row.startAt),endLocal:scheduleUtcToJapanInput(row.endAt),location:metadata.location,memo:metadata.memo};
  const values=scheduleEditorValues(input);
  if(!values||values.title!==row.title||values.startAt!==row.startAt||values.endAt!==row.endAt||values.location!==metadata.location||values.memo!==metadata.memo)return null;
  return {...input,...values,revision:metadata.revision,assignee:metadata.assignee,category:metadata.category};
}
export function createScheduleFields({group,title,start,end,location,memo,assignee,category}){
  function render(visible,enabled){
    group.hidden=!visible;
    for(const control of [start,end,location])control.disabled=!visible||!enabled;
  }
  function fill(draft){
    title.value=draft.title;start.value=draft.startLocal;end.value=draft.endLocal;location.value=draft.location;memo.value=draft.memo;
    assignee.textContent=draft.assignee;category.textContent=draft.category;
  }
  function clear(){
    start.value='';end.value='';location.value='';assignee.textContent='';category.textContent='';render(false,false);
  }
  const read=()=>scheduleEditorValues({title:title.value,startLocal:start.value,endLocal:end.value,location:location.value,memo:memo.value});
  return Object.freeze({render,fill,clear,read});
}
