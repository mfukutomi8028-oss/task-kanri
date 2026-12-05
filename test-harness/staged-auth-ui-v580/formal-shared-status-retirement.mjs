// Generation-fenced UI coordinator for reviewed shared-status retirement.
// The server owns the complete impact scan and atomic transaction. This module
// only retains a minimal review handle and never accepts caller-supplied task IDs.
const scopeKeys = ['uid','roomId','displayName','role','canWriteShared'];
const exact = (value, keys) => value !== null && typeof value === 'object' &&
  !Array.isArray(value) && Reflect.ownKeys(value).length === keys.length &&
  keys.every(key => Object.hasOwn(value, key));
const bound = scope => scope?.status === 'bound' &&
  ['editor','admin'].includes(scope.role) && scope.canWriteShared === true &&
  scopeKeys.every(key => Object.hasOwn(scope, key));
const sameScope = (a,b) => Boolean(a && b && scopeKeys.every(key => a[key] === b[key]));
const label = value => typeof value === 'string' && value.length > 0 &&
  value.length <= 20 && value === value.normalize('NFKC') && value === value.trim() &&
  !/[\\u0000-\\u001f\\u007f-\\u009f\\u061c\\u200e\\u200f\\u202a-\\u202e\\u2066-\\u2069\\ud800-\\udfff]/u.test(value);
const requestId = value => typeof value === 'string' &&
  /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(value) &&
  !['constructor','prototype','__proto__'].includes(value);
const digest = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
const unknown = () => ({status:'indeterminate', retrySameRequestId:true});
const terminal = new Set(['conflict','forbidden','unauthenticated','invalid-request','unavailable','unreviewed','over-limit']);
function commandValid(command, statuses) {
  if (!Array.isArray(statuses) || !exact(command, command.kind === 'rename-shared'
    ? ['kind','requestId','baseline','status','nextStatus']
    : ['kind','requestId','baseline','status','replacementStatus'])) return false;
  if (!['rename-shared','delete-shared'].includes(command.kind) || !requestId(command.requestId) ||
      !Array.isArray(command.baseline) || command.baseline.length < 1 || command.baseline.length > 500 ||
      !command.baseline.every(label) || !command.baseline.includes(command.status) || !label(command.status)) return false;
  const target = command.kind === 'rename-shared' ? command.nextStatus : command.replacementStatus;
  return label(target) && target !== '完了' && target !== command.status &&
    (command.kind === 'rename-shared'
      ? !statuses.some(value => value.normalize('NFKC').toLowerCase().replace(/\\s+/g,'') === target.normalize('NFKC').toLowerCase().replace(/\\s+/g,''))
      : statuses.includes(target));
}
export function createFormalSharedStatusRetirement({review, write, makeRequestId, publish, reload, refreshAuthority} = {}) {
  const enabled = typeof review === 'function' && typeof write === 'function' &&
    typeof makeRequestId === 'function' && typeof publish === 'function';
  let generation = 0, scope = null, statuses = null, selected = '', replacement = '',
    pending = null, phase = 'idle', activeReview = null;
  const visible = () => enabled && bound(scope);
  const ready = () => visible() && Array.isArray(statuses);
  const current = ticket => ticket === generation;
  function render() {
    publish({visible:visible(),ready:ready(),phase:visible()?phase:'idle',
      statuses:ready()?[...statuses]:[],selected:ready()?selected:'',
      replacement:ready()?replacement:'',canReview:ready()&&!pending&&label(selected),
      canConfirm:ready()&&!pending&&activeReview!==null,
      canRetry:ready()&&phase==='uncertain'&&pending!==null,
      canDiscard:ready()&&phase==='uncertain'&&pending!==null});
  }
  function invalidate() { generation++; activeReview=null; }
  function clear() { invalidate(); scope=null; statuses=null; selected=''; replacement=''; pending=null; phase='idle'; render(); }
  function setScope(next) {
    if (!sameScope(scope,next) || !bound(next)) invalidate();
    scope=bound(next)?Object.freeze(Object.fromEntries(scopeKeys.map(k=>[k,next[k]]))):null;
    if (!scope) { statuses=null; selected=''; replacement=''; pending=null; phase='idle'; }
    render();
  }
  function setStatuses(values) {
    invalidate();pending=null;phase='idle';
    statuses=visible()&&Array.isArray(values)&&values.length<=500&&values.every(label)&&
      values.includes('完了')?Object.freeze([...values]):null;
    if (statuses && !statuses.includes(selected)) selected=statuses.find(v=>v!=='完了')??'';
    render();
  }
  function select(value) { if(ready()&&!pending&&statuses.includes(value)&&value!=='完了'){invalidate();selected=value;render();} }
  function setReplacement(value) { if(ready()&&!pending&&typeof value==='string'){invalidate();replacement=value;render();} }
  async function begin(kind) {
    if(!ready()||pending||!label(selected))return {status:'invalid-request'};
    const target=kind==='rename-shared'?replacement:replacement;
    const command={kind,requestId:makeRequestId(),baseline:[...statuses],status:selected,
      ...(kind==='rename-shared'?{nextStatus:target}:{replacementStatus:target})};
    if(!commandValid(command,statuses))return {status:'invalid-request'};
    const ticket=++generation, capturedScope=scope;
    const entry={ticket,scope:capturedScope,command:Object.freeze({...command,baseline:Object.freeze([...command.baseline])}),confirmation:null};
    phase='reviewing';pending=entry;activeReview=null;render();
    let result;
    try { result=await review(capturedScope,entry.command,()=>current(ticket)&&scope===capturedScope); }
    catch { result=null; }
    if(!current(ticket)||pending!==entry||scope!==capturedScope)return {status:'stale'};
    if(result?.status!=='ready'||!Number.isSafeInteger(result.count)||result.count<1||result.count>50||
       !label(result.targetStatus)||!digest(result.confirmation)) {
      pending=null;phase=terminal.has(result?.status)?result.status:'unavailable';render();
      if(result?.status==='forbidden'||result?.status==='unauthenticated')refreshAuthority?.();
      return {status:phase};
    }
    entry.confirmation=result.confirmation;
    activeReview=entry;pending=null;phase='reviewed';render();
    return {status:'reviewed',count:result.count,targetStatus:result.targetStatus};
  }
  async function confirm(accepted) {
    const entry=activeReview;
    if(accepted!==true||!entry||!ready()||scope!==entry.scope)return {status:'cancelled'};
    const ticket=++generation;entry.ticket=ticket;pending=entry;activeReview=null;phase='saving';render();
    const intent=Object.freeze({...entry.command,confirmation:entry.confirmation});
    const isCurrent=()=>current(ticket)&&pending===entry&&scope===entry.scope;
    let result;
    try { result=await write(entry.scope,intent,isCurrent); } catch { result=null; }
    if(!isCurrent())return {status:'stale'};
    if(exact(result,['status','requestId','count'])&&
       ['applied','already-applied'].includes(result.status)&&
       result.requestId===entry.command.requestId&&result.count>=1&&result.count<=50) {
      pending=null;phase='confirmed';statuses=null;render();reload?.();return {status:'confirmed'};
    }
    if(exact(result,['status'])&&terminal.has(result.status)&&result.status!=='unavailable') {
      pending=null;phase=result.status;render();reload?.();
      if(result.status==='forbidden'||result.status==='unauthenticated')refreshAuthority?.();
      return {status:phase};
    }
    phase='uncertain';render();return {status:'uncertain',retrySameRequestId:true};
  }
  async function retry() {
    const entry=pending;
    if(!entry||phase!=='uncertain'||!ready()||scope!==entry.scope)return {status:'unavailable'};
    const ticket=++generation;entry.ticket=ticket;phase='saving';render();
    const intent=Object.freeze({...entry.command,confirmation:entry.confirmation});
    const isCurrent=()=>current(ticket)&&pending===entry&&scope===entry.scope;
    let result;
    try { result=await write(entry.scope,intent,isCurrent); } catch { result=null; }
    if(!isCurrent())return {status:'stale'};
    if(exact(result,['status','requestId','count'])&&['applied','already-applied'].includes(result.status)&&
       result.requestId===entry.command.requestId&&result.count>=1&&result.count<=50) {
      pending=null;phase='confirmed';statuses=null;render();reload?.();return {status:'confirmed'};
    }
    phase='uncertain';render();return {status:'uncertain',retrySameRequestId:true};
  }
  function discard() { if(pending&&phase==='uncertain'){invalidate();pending=null;phase='discarded';statuses=null;render();reload?.();} }
  return Object.freeze({setScope,setStatuses,select,setReplacement,beginRename:()=>begin('rename-shared'),
    beginDelete:()=>begin('delete-shared'),confirm,retry,discard,clear});
}
