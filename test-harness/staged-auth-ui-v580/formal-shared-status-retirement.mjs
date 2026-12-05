// Generation-fenced UI coordinator for reviewed shared-status retirement.
// The server owns the complete impact scan and atomic transaction. This module
// only retains a minimal review handle and never accepts caller-supplied task IDs.
import {validStatusSettingsList,stagedTaskDefaultStatuses,validStagedTaskTransitionStatus,sameStagedTaskStatus} from '../../security/staged-status-settings-contract.mjs';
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
  !/[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u.test(value);
const requestId = value => typeof value === 'string' &&
  /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(value) &&
  !['constructor','prototype','__proto__'].includes(value);
const digest = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
const unknown = () => ({status:'indeterminate', retrySameRequestId:true});
const terminal = new Set(['not-in-use','conflict','forbidden','unauthenticated','invalid-request','unavailable','unreviewed','over-limit']);
const customStatus = value => validStagedTaskTransitionStatus(value) && !stagedTaskDefaultStatuses.includes(value);
function commandValid(command, statuses) {
  if (!command || typeof command !== 'object' || !validStatusSettingsList(statuses) || !exact(command, command.kind === 'rename-shared'
    ? ['kind','requestId','baseline','status','nextStatus']
    : ['kind','requestId','baseline','status','replacementStatus'])) return false;
  if (!['rename-shared','delete-shared'].includes(command.kind) || !requestId(command.requestId) ||
      !validStatusSettingsList(command.baseline) || !customStatus(command.status) ||
      !command.baseline.includes(command.status)) return false;
  const target = command.kind === 'rename-shared' ? command.nextStatus : command.replacementStatus;
  if (!validStagedTaskTransitionStatus(target) || target === '完了' || target === command.status) return false;
  return command.kind === 'rename-shared'
    ? customStatus(target) && !command.baseline.some(value => sameStagedTaskStatus(value,target))
    : command.baseline.includes(target);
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
      statuses:ready()?[...statuses]:[],selected:ready()?selected:'',busy:Boolean(pending||activeReview),
      replacement:ready()?replacement:'',replacementOptions:ready()?statuses.filter(value=>value!==selected&&value!=='完了'):[],
      canReview:ready()&&!pending&&customStatus(selected),
      canDelete:ready()&&!pending&&customStatus(selected)&&statuses.some(value=>value===replacement&&value!==selected&&value!=='完了'),
      canConfirm:ready()&&!pending&&activeReview!==null,
      canRetry:ready()&&phase==='uncertain'&&pending!==null,
      canDiscard:ready()&&phase==='uncertain'&&pending!==null});
  }
  function invalidate() { generation++; activeReview=null; }
  function clear() { invalidate(); scope=null; statuses=null; selected=''; replacement=''; pending=null; phase='idle'; render(); }
  function setScope(next) {
    if (!bound(next)) {
      invalidate();scope=null;statuses=null;selected='';replacement='';pending=null;phase='idle';
    } else if (!sameScope(scope,next)) {
      invalidate();scope=Object.freeze(Object.fromEntries(scopeKeys.map(k=>[k,next[k]])));
      statuses=null;selected='';replacement='';pending=null;phase='idle';
    }
    render();
  }
  function setStatuses(values) {
    const keepPending=Boolean(pending&&['saving','uncertain'].includes(phase));
    const keepNotice=phase==='confirmed'||phase==='discarded';
    if(!keepPending){invalidate();pending=null;if(!keepNotice)phase='idle';}
    statuses=visible()&&validStatusSettingsList(values)?Object.freeze([...values]):null;
    if (statuses) {
      if (!customStatus(selected)||!statuses.includes(selected)) selected=statuses.find(customStatus)??'';
      if (!statuses.includes(replacement)||replacement===selected||replacement==='完了') replacement=statuses.find(value=>value!==selected&&value!=='完了')??'';
    } else { selected='';replacement=''; }
    render();
  }
  function select(value) {
    if(ready()&&!pending&&statuses.includes(value)&&customStatus(value)){
      invalidate();selected=value;phase='idle';
      if(replacement===selected||!statuses.includes(replacement)||replacement==='完了')replacement=statuses.find(item=>item!==selected&&item!=='完了')??'';
      render();
    }
  }
  function setReplacement(value) { if(ready()&&!pending&&typeof value==='string'){invalidate();replacement=value;phase='idle';render();} }
  async function begin(kind) {
    if(!ready()||pending||!label(selected))return {status:'invalid-request'};
    const target=replacement;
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
       result.targetStatus!==target||!label(result.targetStatus)||!digest(result.confirmation)) {
      pending=null;phase=terminal.has(result?.status)?result.status:'unavailable';render();
      if(result?.status==='forbidden'||result?.status==='unauthenticated')refreshAuthority?.();
      return {status:phase};
    }
    entry.confirmation=result.confirmation;entry.count=result.count;
    activeReview=entry;pending=null;phase='reviewed';render();
    return {status:'reviewed',count:result.count,targetStatus:result.targetStatus};
  }
  async function confirm(accepted) {
    const entry=activeReview;
    if(!entry||!ready()||scope!==entry.scope)return {status:'cancelled'};
    if(accepted!==true){activeReview=null;phase='cancelled';render();return {status:'cancelled'};}
    const ticket=++generation;entry.ticket=ticket;pending=entry;activeReview=null;phase='saving';render();
    const intent=Object.freeze({...entry.command,confirmation:entry.confirmation});
    const isCurrent=()=>current(ticket)&&pending===entry&&scope===entry.scope;
    let result;
    try { result=await write(entry.scope,intent,isCurrent); } catch { result=null; }
    if(!isCurrent())return {status:'stale'};
    if(exact(result,['status','requestId','count'])&&
       ['applied','already-applied'].includes(result.status)&&
       result.requestId===entry.command.requestId&&result.count===entry.count) {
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
       result.requestId===entry.command.requestId&&result.count===entry.count) {
      pending=null;phase='confirmed';statuses=null;render();reload?.();return {status:'confirmed'};
    }
    if(exact(result,['status'])&&terminal.has(result.status)&&result.status!=='unavailable'){
      pending=null;phase=result.status;render();reload?.();
      if(result.status==='forbidden'||result.status==='unauthenticated')refreshAuthority?.();
      return {status:phase};
    }
    phase='uncertain';render();return {status:'uncertain',retrySameRequestId:true};
  }
  function discard() { if(pending&&phase==='uncertain'){invalidate();pending=null;phase='discarded';statuses=null;render();reload?.();} }
  return Object.freeze({setScope,setStatuses,select,setReplacement,beginRename:()=>begin('rename-shared'),
    beginDelete:()=>begin('delete-shared'),confirm,retry,discard,clear,
    hasPending:()=>Boolean(pending||activeReview),isBusy:()=>Boolean(pending||activeReview),
    canRetry:()=>phase==='uncertain'&&pending!==null,canDiscard:()=>phase==='uncertain'&&pending!==null});
}
