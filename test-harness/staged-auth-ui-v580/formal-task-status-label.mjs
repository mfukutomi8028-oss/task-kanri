// Shared, display-only contract for the isolated formal preview. A label is
// never an authorization decision or an editable custom status option.
export const taskStates=Object.freeze(['\u672a\u7740\u624b','\u5bfe\u5fdc\u4e2d','\u78ba\u8a8d\u5f85\u3061','\u4fdd\u7559','\u5b8c\u4e86']);
// Classic sanitizeStatus uses NFKC, trim, control removal and a 20-unit cap.
// Display the exact stored name only; never normalize or invent a value.
// Malformed UTF-16 and bidi controls are not reviewed display labels.
const readOnlyLabel=value=>typeof value==='string'&&value.length>0&&value.length<=20&&
  value===value.normalize('NFKC')&&value===value.trim()&&
  !/[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u.test(value)&&!taskStates.includes(value);
export const lifecycleReady=row=>taskStates.includes(row?.lifecycleStatus)&&!Object.hasOwn(row,'readOnlyStatus');
export const validTaskStatusFields=row=>!Object.hasOwn(row,'readOnlyStatus')?
  !Object.hasOwn(row,'lifecycleStatus')||lifecycleReady(row):
  !Object.hasOwn(row,'lifecycleStatus')&&readOnlyLabel(row.readOnlyStatus);
export function projectTaskStatusFields(status,lifecycleStatus){
  if(lifecycleStatus!==null)return lifecycleStatus===status&&taskStates.includes(lifecycleStatus)?{lifecycleStatus}:{};
  return readOnlyLabel(status)?{readOnlyStatus:status}:{};
}
// The caller renders this with textContent, never as HTML.
export const taskLabel=row=>row.title+(lifecycleReady(row)?' / '+row.lifecycleStatus:
  !Object.hasOwn(row,'lifecycleStatus')&&readOnlyLabel(row.readOnlyStatus)?' / '+row.readOnlyStatus+'\uff08\u53c2\u7167\u306e\u307f\uff09':'');
