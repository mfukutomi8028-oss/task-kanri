// Formal workflow reads replace the two mixed legacy subscriptions with two
// strictly separated subtrees. This is a client boundary, not a Rules grant.
const map=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const safeSegment=value=>typeof value==='string'&&value.length>0&&!/[.#$/\[\]\x00-\x1f\x7f]/.test(value)&&!['__proto__','constructor','prototype'].includes(value);
const allowed={shared:new Set(['dependencies','relations','archives','duplicates']),personal:new Set(['reminders','inbox','savedView'])};
function partition(value,kind){
  if(value===null)return {};
  if(!map(value)||Object.keys(value).some(key=>!allowed[kind].has(key))||Object.values(value).some(item=>!map(item)))throw Error('invalid-workflow-partition');
  return value;
}
export function createScopedWorkflowReader({scope,readScope,db,sdk,onChange}={}){
  if(scope?.status!=='bound'||!safeSegment(scope.roomId)||scope.roomId.length>60||!safeSegment(scope.uid)||!/^[A-Za-z0-9_-]{1,128}$/.test(scope.uid)||typeof readScope!=='function'||!db||typeof sdk?.ref!=='function'||typeof sdk?.onValue!=='function'||typeof onChange!=='function')throw Error('invalid-workflow-scope');
  const paths={shared:`rooms/${scope.roomId}/workflowSharedV1`,personal:`boardPrivateV1/${scope.roomId}/${scope.uid}/workflowV1`};
  const values={shared:{},personal:{}},states={shared:'loading',personal:'loading'},stops=[];
  let started=false,disposed=false;
  function dispose(){
    if(disposed)return;
    disposed=true;values.shared={};values.personal={};states.shared='error';states.personal='error';
    for(const stop of stops.splice(0))try{stop();}catch{}
  }
  function active(){
    if(!disposed&&readScope()!==scope)dispose();
    return !disposed;
  }
  function read(){
    active();const statesNow=Object.values(states);
    return {state:statesNow.includes('error')?'error':statesNow.every(value=>value==='ready')?'ready':'loading',shared:values.shared,personal:values.personal};
  }
  function receive(kind,value,failed=false){
    if(!active())return;
    try{if(failed)throw Error('workflow-read-failed');values[kind]=partition(value,kind);states[kind]='ready';}
    catch{values[kind]={};states[kind]='error';}
    onChange(read());
  }
  function start(){
    if(started||!active())return;
    started=true;
    for(const kind of ['shared','personal']){
      if(!active())break;
      try{
        const stop=sdk.onValue(sdk.ref(db,paths[kind]),snapshot=>receive(kind,snapshot.val()),()=>receive(kind,null,true));
        if(typeof stop==='function'){if(active())stops.push(stop);else stop();}
      }catch{receive(kind,null,true);}
    }
  }
  return Object.freeze({start,read,dispose});
}
