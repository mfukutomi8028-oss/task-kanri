// Shared bounded JSON traversal for staged deletion/knowledge planners.
// Post-read safety limits only: not database quotas or write reservations.
import {record,own} from './staged-personal-write-scope.mjs';

const limits=Object.freeze({bytes:2097152,nodes:100000,depth:64});
const invalid=()=>({status:'invalid'});
const over=dimension=>({status:'over-limit',dimension});

// The optional trusted callback receives both keys and values at their exact
// paths. Finding a reference never bypasses validation of the rest of the room.
export function scanStagedRoom(room,reference=null){
 try{
  if(reference!==null&&typeof reference!=='function')return invalid();
  const stack=[[room,0,reference?[]:null]];
  let nodes=0,bytes=0,maxDepth=0,found=false;
  const charge=s=>{bytes+=Buffer.byteLength(s,'utf8');return bytes<=limits.bytes;};
  while(stack.length){
   const [value,depth,path]=stack.pop();
   if(++nodes>limits.nodes)return over('nodes');
   if(depth>limits.depth)return over('depth');
   maxDepth=Math.max(maxDepth,depth);
   if(reference&&reference(value,path))found=true;
   if(value===null||typeof value==='boolean'||typeof value==='number'&&Number.isFinite(value)||typeof value==='string'){
    if(typeof value==='string'&&value.length>limits.bytes||!charge(JSON.stringify(value)))return over('bytes');
    continue;
   }
   const array=Array.isArray(value);if(!array&&!record(value))return invalid();
   const keys=Object.keys(value);
   if(keys.length>limits.nodes-nodes-stack.length)return over('nodes');
   if(Reflect.ownKeys(value).length!==keys.length+(array?1:0)||array&&keys.length!==value.length)return invalid();
   bytes+=2+Math.max(0,keys.length-1);if(bytes>limits.bytes)return over('bytes');
   for(let i=0;i<keys.length;i++){
    const key=keys[i],p=Object.getOwnPropertyDescriptor(value,key);
    if(!p||!own(p,'value')||array&&key!==String(i))return invalid();
    const childPath=reference?[...path,key]:null;
    if(reference&&reference(key,childPath))found=true;
    if(!array&&(key.length>limits.bytes||!charge(JSON.stringify(key)+':')))return over('bytes');
    stack.push([p.value,depth+1,childPath]);
   }
  }
  return {status:'ok',bytes,nodes,depth:maxDepth,found};
 }catch{return invalid();}
}

// Operator-only aggregate snapshot assessment. No data, identifiers, paths,
// receipts or authorization hints are returned. 80% is advisory, not reserved
// terminal-write headroom; every actual operation must still prove its bounds.
export function assessStagedRoomCapacity(room){
 try{
  if(!record(room))return invalid();
  const scan=scanStagedRoom(room);if(scan.status!=='ok')return scan;
  const metrics=Object.fromEntries(Object.entries(limits).map(([key,limit])=>[key,{used:scan[key],limit}]));
  const warnings=Object.keys(metrics).filter(key=>metrics[key].used*5>=metrics[key].limit*4);
  const status=Object.values(metrics).some(x=>x.used===x.limit)?'limit-reached':warnings.length?'warning':'normal';
  return {status,metrics,warnings};
 }catch{return invalid();}
}

// Preview policy: protect the advisory headroom in every dimension. Existing
// pressure may be reduced (or left unchanged); do not require a room to be
// below the warning threshold before permitting a size-reducing operation.
// Terminal commands can use the full hard budget, never exceed it.
export function admitStagedRoomWrite(before,after,terminal){
 try{
  if(typeof terminal!=='boolean'||!record(before)||!record(after))return false;
  const prior=scanStagedRoom(before),next=scanStagedRoom(after);
  if(prior.status!=='ok'||next.status!=='ok')return false;
  return terminal||Object.keys(limits).every(key=>next[key]<=prior[key]||next[key]*5<limits[key]*4);
 }catch{return false;}
}
