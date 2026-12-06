// Browser-safe mention syntax. Actual recipient authorization is server-only.
export const taskMentionNameV1=value=>typeof value==='string'&&value.length>0&&value.length<=64&&value===value.trim()&&!/[{}\u0000-\u001f\u007f\u2028\u2029\uD800-\uDFFF]/u.test(value);
export const taskMentionNameKeyV1=value=>value.normalize('NFKC').toLowerCase().replace(/\s+/gu,'');
export function parseTaskMentionNamesV1(text){
  if(typeof text!=='string'||text.length>2000)return null;
  const names=new Set();let cursor=0;
  while((cursor=text.indexOf('@{',cursor))!==-1){
    const end=text.indexOf('}',cursor+2);if(end===-1)return null;
    const name=text.slice(cursor+2,end);if(!taskMentionNameV1(name))return null;
    names.add(name);if(names.size>20)return null;cursor=end+1;
  }
  return [...names];
}
export function validTaskMentionOptionsV1(value){
  if(!value||typeof value!=='object'||Array.isArray(value)||Reflect.ownKeys(value).length!==1||!Object.hasOwn(value,'names'))return false;
  const names=value.names;
  return Array.isArray(names)&&names.length<=500&&Reflect.ownKeys(names).length===names.length+1&&Array.from({length:names.length},(_,i)=>Object.hasOwn(names,i)&&taskMentionNameV1(names[i])&&(!i||names[i-1]<names[i])).every(Boolean)&&new Set(names.map(taskMentionNameKeyV1)).size===names.length;
}
