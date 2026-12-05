// Exact, bounded status-list contract shared by migration, preview read and
// browser transport. A valid list is a preference, never write authority.
const completed='\u5b8c\u4e86';
const statusKey=value=>value.normalize('NFKC').toLowerCase().replace(/\s+/g,'');
const label=value=>typeof value==='string'&&value.length>0&&value.length<=20&&value===value.normalize('NFKC')&&value===value.trim()&&!/[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u.test(value);
export function validStatusSettingsList(value){
  return Array.isArray(value)&&value.length<=500&&Reflect.ownKeys(value).length===value.length+1&&
    Array.from({length:value.length},(_,i)=>Object.hasOwn(value,i)).every(Boolean)&&value.every(label)&&
    value.includes(completed)&&new Set(value.map(statusKey)).size===value.length;
}

// Canonical status syntax only. Membership and shared write authority are
// evaluated against the current trusted room by the lifecycle planner.
export const stagedTaskDefaultStatuses=Object.freeze(['\u672a\u7740\u624b','\u5bfe\u5fdc\u4e2d','\u78ba\u8a8d\u5f85\u3061','\u4fdd\u7559',completed]);
export function validStagedTaskTransitionStatus(value){
  if(!label(value))return false;
  const key=statusKey(value);
  return Boolean(key)&&(stagedTaskDefaultStatuses.includes(value)||!stagedTaskDefaultStatuses.some(item=>statusKey(item)===key));
}
export const sameStagedTaskStatus=(a,b)=>statusKey(a)===statusKey(b);
