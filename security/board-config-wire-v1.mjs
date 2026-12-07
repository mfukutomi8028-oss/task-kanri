// Browser-safe shared assignment-list contract. Labels are not login identities.
const record=v=>v!==null&&typeof v==='object'&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
const exact=(v,keys)=>record(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const safeOp=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(v)&&!['constructor','prototype','__proto__'].includes(v);
export const configRevisionV1=v=>Number.isSafeInteger(v)&&v>=0&&v<Number.MAX_SAFE_INTEGER-1;
export const normalizedConfigLabelV1=v=>v.normalize('NFKC').toLowerCase().replace(/\s+/g,'');
const label=(v,max)=>typeof v==='string'&&v.length>0&&v.length<=max&&v===v.normalize('NFKC').trim()&&!/[\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(v);
const user=v=>label(v,12)&&!/[\s.#$\/\[\]]/.test(v)&&!['constructor','prototype','__proto__'].includes(v);
const category=v=>label(v,20);
const color=v=>typeof v==='string'&&v.length<=80&&(/^#[0-9a-fA-F]{3,8}$/.test(v)||/^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\)$/.test(v));
const list=(v,validate)=>Array.isArray(v)&&v.length>=1&&v.length<=500&&Reflect.ownKeys(v).length===v.length+1&&Array.from({length:v.length},(_,i)=>Object.hasOwn(v,i)&&validate(v[i])).every(Boolean)&&new Set(v.map(normalizedConfigLabelV1)).size===v.length;
const colors=v=>record(v)&&Reflect.ownKeys(v).length===Object.keys(v).length&&Object.keys(v).length<=500&&Object.entries(v).every(([name,value])=>user(name)&&color(value));
export function validBoardConfigV1(v){return exact(v,['revision','users','categories','userColors'])&&configRevisionV1(v.revision)&&list(v.users,user)&&list(v.categories,category)&&colors(v.userColors);}
export function projectBoardConfigV1(meta){
  if(!record(meta))return null;
  const result={revision:Object.hasOwn(meta,'boardConfigRevisionV1')?meta.boardConfigRevisionV1:0,users:meta.users,categories:meta.categories,userColors:Object.hasOwn(meta,'userColors')?meta.userColors:{}};
  return validBoardConfigV1(result)?structuredClone(result):null;
}
export function validBoardConfigIntentV1(v){
  if(!exact(v,['kind','requestId','expectedRevision','change'])||v.kind!=='update'||!safeOp(v.requestId)||!configRevisionV1(v.expectedRevision)||!record(v.change))return false;
  const c=v.change;
  switch(c.action){
    case 'add-user':case 'user-color':return exact(c,['action','name','color'])&&user(c.name)&&color(c.color);
    case 'remove-user':return exact(c,['action','name'])&&user(c.name);
    case 'move-user':return exact(c,['action','name','direction'])&&user(c.name)&&['up','down'].includes(c.direction);
    case 'add-category':case 'remove-category':return exact(c,['action','name'])&&category(c.name);
    case 'rename-category':return exact(c,['action','name','newName'])&&category(c.name)&&category(c.newName)&&c.name!==c.newName;
    case 'move-category':return exact(c,['action','name','direction'])&&category(c.name)&&['up','down'].includes(c.direction);
    default:return false;
  }
}
