// Local preview only. The scoped reader supplies the latest list;
// the trusted review and write endpoints remain the only shared authority.
// No persistent drafts, review tickets or task identifiers.
import {
  validStatusSettingsList,
  validPersonalStatusSettingsIntent,
  projectPersonalStatusSettingsWriteAck,
  parseStagedSharedStatusRetirement,
  projectSharedStatusReview,
  projectSharedStatusCommitResult,
  stagedTaskDefaultStatuses
} from '../../security/staged-status-settings-contract.mjs';

const scopeKeys=['uid','roomId','role','displayName','canWriteShared'];
const sameScope=(a,b)=>Boolean(a&&b&&scopeKeys.every(key=>a[key]===b[key]));
const bound=scope=>scope?.status==='bound'&&['viewer','editor','admin'].includes(scope.role)&&scope.canWriteShared===(scope.role!=='viewer');
const immutable=command=>Object.freeze({...command,baseline:Object.freeze([...command.baseline]),...(command.kind==='reorder'?{statuses:Object.freeze([...command.statuses])}:{})});
const definiteDenial=result=>result&&Object.keys(result).length===1&&['conflict','invalid-request','forbidden','unauthenticated'].includes(result.status);
const completed=stagedTaskDefaultStatuses.at(-1);

export function createFormalStatusSettingsEditor({
  writeStatusSettings,reviewSharedStatus,writeReviewedSharedStatus,
  makeRequestId,publish,reload,refreshBoard,refreshAuthority
}={}){
  const enabled=typeof writeStatusSettings==='function'&&typeof makeRequestId==='function';
  const reviewEnabled=typeof reviewSharedStatus==='function'&&typeof writeReviewedSharedStatus==='function';
  let scope=null,owner=null,list=null,draft='',renameDraft='',replacementDraft='',selected='',pending=null,phase='idle';
  const visible=()=>enabled&&bound(scope);
  const ready=()=>visible()&&list!==null;
  const editable=()=>ready()&&!pending;
  const validAdd=()=>editable()&&validPersonalStatusSettingsIntent({kind:'add',requestId:'draft',baseline:list,status:draft});
  const index=()=>list?.indexOf(selected)??-1;
  const canRetire=()=>editable()&&validPersonalStatusSettingsIntent({kind:'delete',requestId:'draft',baseline:list,status:selected});
  const validRename=()=>canRetire()&&validPersonalStatusSettingsIntent({kind:'rename',requestId:'draft',baseline:list,status:selected,nextStatus:renameDraft});
  const requiresReplacement=()=>reviewEnabled&&scope?.canWriteShared===true;
  const replacementOptions=()=>requiresReplacement()&&list?[
    ...new Set([...list.filter(value=>value!==selected&&value!==completed),...stagedTaskDefaultStatuses.filter(value=>value!==completed)])
  ]:[];
  const validDelete=()=>canRetire()&&(!requiresReplacement()||(
    replacementOptions().includes(replacementDraft)&&
    parseStagedSharedStatusRetirement({kind:'delete-shared',requestId:'draft',baseline:list,status:selected,replacementStatus:replacementDraft})!==null
  ));
  const refreshAll=()=>{list=null;render();reload?.();refreshBoard?.();};
  function render(){
    const show=visible(),hasList=ready(),edit=editable(),i=index();
    const impact=show&&pending?.review&&['review-ready','saving-shared','retrying-shared','uncertain','uncertain-expired','uncertain-blocked'].includes(phase)?{
      kind:pending.sharedIntent.kind,count:pending.review.count,
      sourceStatus:pending.review.sourceStatus,targetStatus:pending.review.targetStatus
    }:null;
    publish({
      visible:show,ready:hasList,phase:show?phase:'idle',
      draft:hasList?draft:'',renameDraft:hasList?renameDraft:'',
      replacementDraft:hasList?replacementDraft:'',
      replacementOptions:hasList?replacementOptions():[],
      requiresReplacement:requiresReplacement(),
      selected:hasList?selected:'',options:hasList?[...list]:[],
      impact,canConfirmShared:show&&phase==='review-ready'&&!!pending?.review,
      canCancelSharedReview:show&&phase==='review-ready'&&!!pending?.review,
      canEdit:edit,canAdd:validAdd(),canUp:edit&&i>0,canDown:edit&&i>=0&&i<list.length-1,
      canRetire:canRetire(),canRename:validRename(),canDelete:validDelete(),
      canRetry:show&&phase==='uncertain'&&!!pending,
      canDiscard:show&&!!pending&&['uncertain','uncertain-expired','uncertain-blocked'].includes(phase)
    });
  }
  function reset(){owner=null;list=null;draft='';renameDraft='';replacementDraft='';selected='';pending=null;phase='idle';}
  function clear(){scope=null;reset();render();}
  function setScope(next){
    scope=next;list=null;
    if(bound(next)){
      if(!sameScope(owner,next))reset();
      owner=next;
    }else if(next?.reason!=='checking')reset();
    render();
  }
  function setRead(state){
    list=visible()&&state?.status==='ready'&&validStatusSettingsList(state.statuses)?Object.freeze([...state.statuses]):null;
    if(list&&!list.includes(selected)){selected=list[0]??'';renameDraft='';replacementDraft='';}
    if(list&&!replacementOptions().includes(replacementDraft))replacementDraft='';
    render();
  }
  function setDraft(value){if(editable()&&typeof value==='string'){draft=value;phase='idle';render();}}
  function setRenameDraft(value){if(canRetire()&&typeof value==='string'){renameDraft=value;phase='idle';render();}}
  function setReplacementDraft(value){if(canRetire()&&replacementOptions().includes(value)){replacementDraft=value;phase='idle';render();}}
  function select(value){
    if(editable()&&list.includes(value)){
      if(value!==selected){renameDraft='';replacementDraft='';}
      selected=value;render();
    }
  }
  function refreshList(){list=null;render();reload?.();}
  async function attemptPrivate(entry,retrying){
    phase='saving';render();const attemptScope=scope;
    const current=()=>pending===entry&&scope===attemptScope&&visible()&&sameScope(entry.owner,scope);
    let result;
    try{result=await writeStatusSettings(attemptScope,entry.privateCommand,current);}catch{result=null;}
    if(pending!==entry)return;
    if(!current())result=null;
    if(projectPersonalStatusSettingsWriteAck(entry.privateCommand,result)){
      pending=null;phase='confirmed';
      if(entry.privateCommand.kind==='add')draft='';
      if(entry.privateCommand.kind==='rename'){selected=entry.privateCommand.nextStatus;renameDraft='';}
      if(entry.privateCommand.kind==='delete'){selected='';replacementDraft='';}
      refreshAll();return;
    }
    if(!retrying&&definiteDenial(result)){
      pending=null;phase=['rename','delete'].includes(entry.privateCommand.kind)?'retirement-conflict':'conflict';
      refreshAll();if(result.status==='forbidden'||result.status==='unauthenticated')refreshAuthority?.();return;
    }
    phase='uncertain';render();
    if(result?.status==='forbidden'||result?.status==='unauthenticated')refreshAuthority?.();
  }
  async function reviewRetirement(entry){
    phase='reviewing';render();const attemptScope=scope;
    const current=()=>pending===entry&&scope===attemptScope&&visible()&&sameScope(entry.owner,scope);
    let result;
    try{result=await reviewSharedStatus(attemptScope,entry.sharedIntent,current);}catch{result=null;}
    if(pending!==entry)return;
    if(!current()){
      // No write has been dispatched, so a late review can be discarded safely.
      pending=null;phase='review-interrupted';render();return;
    }
    if(result?.status==='ok'&&projectSharedStatusReview(entry.sharedIntent,result.review)){
      // Preserve the exact frozen object returned by the transport: its
      // identity is the key for the transport's private WeakMap ticket.
      entry.review=result.review;phase='review-ready';render();return;
    }
    if(result?.status==='not-in-use'){
      // The private writer independently rechecks the current shared room.
      return attemptPrivate(entry,false);
    }
    if(result?.status==='unavailable'){
      // A preview without the optional review route may still safely perform
      // an unused private rename/delete; a used label is rejected by its writer.
      return attemptPrivate(entry,false);
    }
    pending=null;
    phase=['conflict','over-limit','unreviewed','forbidden','unauthenticated'].includes(result?.status)?'retirement-conflict':'review-unavailable';
    refreshAll();
    if(result?.status==='forbidden'||result?.status==='unauthenticated')refreshAuthority?.();
  }
  async function attemptShared(entry,retrying){
    phase=retrying?'retrying-shared':'saving-shared';render();const attemptScope=scope;
    const current=()=>pending===entry&&scope===attemptScope&&visible()&&sameScope(entry.owner,scope);
    let result;
    try{result=await writeReviewedSharedStatus(attemptScope,entry.review,current);}catch{result=null;}
    if(pending!==entry)return;
    if(!current())result=null;
    const projected=projectSharedStatusCommitResult(entry.sharedIntent,entry.review.count,result);
    if(projected&&['applied','already-applied'].includes(projected.status)){
      pending=null;phase='confirmed';
      selected=entry.review.targetStatus;renameDraft='';replacementDraft='';
      refreshAll();return;
    }
    if(projected?.status==='review-unavailable'){
      if(retrying||entry.uncertain){
        phase='uncertain-expired';render();refreshAll();return;
      }
      pending=null;phase='review-expired';refreshAll();return;
    }
    if(projected?.status==='unavailable'){
      if(retrying||entry.uncertain){phase='uncertain-blocked';render();refreshAll();return;}
      pending=null;phase='review-unavailable';refreshAll();return;
    }
    if(projected&&definiteDenial(projected)&&!retrying){
      pending=null;phase='retirement-conflict';refreshAll();
      if(projected.status==='forbidden'||projected.status==='unauthenticated')refreshAuthority?.();
      return;
    }
    if(retrying&&projected?.status==='conflict'){
      phase='uncertain-blocked';render();refreshAll();return;
    }
    if(projected?.status==='forbidden'||projected?.status==='unauthenticated')refreshAuthority?.();
    entry.uncertain=true;phase='uncertain';render();
  }
  function beginPrivate(values){
    if(!editable())return;
    const command={...values,requestId:makeRequestId(),baseline:[...list]};
    if(!validPersonalStatusSettingsIntent(command))return;
    const entry={owner,privateCommand:immutable(command),sharedIntent:null,review:null};
    pending=entry;return attemptPrivate(entry,false);
  }
  function beginRetirement(values){
    if(!editable())return;
    const requestId=makeRequestId(),baseline=[...list];
    const privateValues=values.kind==='rename'
      ?{kind:'rename',status:values.status,nextStatus:values.nextStatus}
      :{kind:'delete',status:values.status};
    const privateCommand={...privateValues,requestId,baseline};
    if(!validPersonalStatusSettingsIntent(privateCommand))return;
    const entry={owner,privateCommand:immutable(privateCommand),sharedIntent:null,review:null};
    if(requiresReplacement()){
      const sharedIntent=values.kind==='rename'
        ?{kind:'rename-shared',requestId,baseline,status:values.status,nextStatus:values.nextStatus}
        :{kind:'delete-shared',requestId,baseline,status:values.status,replacementStatus:values.replacementStatus};
      if(!parseStagedSharedStatusRetirement(sharedIntent))return;
      entry.sharedIntent=Object.freeze({...sharedIntent,baseline:Object.freeze([...baseline])});
    }
    pending=entry;
    if(entry.sharedIntent)return reviewRetirement(entry);
    return attemptPrivate(entry,false);
  }
  function add(){if(validAdd())return beginPrivate({kind:'add',status:draft});}
  function move(direction){
    if(!editable()||!['up','down'].includes(direction))return;
    const from=index(),to=from+(direction==='up'?-1:1);
    if(from<0||to<0||to>=list.length)return;
    const statuses=[...list];[statuses[from],statuses[to]]=[statuses[to],statuses[from]];
    return beginPrivate({kind:'reorder',statuses});
  }
  function rename(){if(validRename())return beginRetirement({kind:'rename',status:selected,nextStatus:renameDraft});}
  // The caller confirms the exact selected source and, for a shared edit,
  // chooses an explicit non-completed replacement before review begins.
  function deleteSelected(confirmedLabel){
    if(!canRetire()||confirmedLabel!==selected)return;
    if(requiresReplacement()&&!validDelete())return;
    return beginRetirement({kind:'delete',status:selected,replacementStatus:requiresReplacement()?replacementDraft:undefined});
  }
  function confirmShared(){if(pending?.review&&phase==='review-ready')return attemptShared(pending,false);}
  function cancelSharedReview(){
    if(pending?.review&&phase==='review-ready'){pending=null;phase='cancelled';render();}
  }
  function retry(){
    if(!visible()||!pending||phase!=='uncertain')return;
    return pending.review?attemptShared(pending,true):attemptPrivate(pending,true);
  }
  function discard(){
    if(visible()&&pending&&['uncertain','uncertain-expired','uncertain-blocked'].includes(phase)){
      pending=null;draft='';renameDraft='';replacementDraft='';phase='discarded';refreshAll();
    }
  }
  return Object.freeze({
    setScope,setRead,setDraft,setRenameDraft,setReplacementDraft,select,add,move,rename,
    deleteSelected,confirmShared,cancelSharedReview,retry,discard,clear,
    hasChanges:()=>Boolean(pending||draft||renameDraft||replacementDraft)
  });
}
