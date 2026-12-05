// Local preview only. The existing scoped reader supplies the latest list;
// the trusted write endpoint remains the only authority. No persistent drafts.
import {validStatusSettingsList,validPersonalStatusSettingsIntent,projectPersonalStatusSettingsWriteAck} from '../../security/staged-status-settings-contract.mjs';

const scopeKeys=['uid','roomId','role','displayName','canWriteShared'];
const sameScope=(a,b)=>Boolean(a&&b&&scopeKeys.every(key=>a[key]===b[key]));
const bound=scope=>scope?.status==='bound'&&['viewer','editor','admin'].includes(scope.role)&&scope.canWriteShared===(scope.role!=='viewer');
const immutable=command=>Object.freeze({...command,baseline:Object.freeze([...command.baseline]),...(command.kind==='reorder'?{statuses:Object.freeze([...command.statuses])}:{})});
const definiteDenial=result=>result&&Object.keys(result).length===1&&['conflict','invalid-request'].includes(result.status);

export function createFormalStatusSettingsEditor({writeStatusSettings,makeRequestId,publish,reload,refreshAuthority}={}){
  const enabled=typeof writeStatusSettings==='function'&&typeof makeRequestId==='function';
  let scope=null,owner=null,list=null,draft='',renameDraft='',selected='',pending=null,phase='idle';
  const visible=()=>enabled&&bound(scope);
  const ready=()=>visible()&&list!==null;
  const editable=()=>ready()&&!pending;
  const validAdd=()=>editable()&&validPersonalStatusSettingsIntent({kind:'add',requestId:'draft',baseline:list,status:draft});
  const index=()=>list?.indexOf(selected)??-1;
  // Syntax/selection only; the full shared-use check belongs to the server.
  const canRetire=()=>editable()&&validPersonalStatusSettingsIntent({kind:'delete',requestId:'draft',baseline:list,status:selected});
  const validRename=()=>canRetire()&&validPersonalStatusSettingsIntent({kind:'rename',requestId:'draft',baseline:list,status:selected,nextStatus:renameDraft});
  function render(){
    const show=visible(),hasList=ready(),edit=editable(),i=index();
    publish({visible:show,ready:hasList,phase:show?phase:'idle',draft:hasList?draft:'',selected:hasList?selected:'',options:hasList?[...list]:[],
      renameDraft:hasList?renameDraft:'',canRetire:canRetire(),canRename:validRename(),canDelete:canRetire(),
      canEdit:edit,canAdd:validAdd(),canUp:edit&&i>0,canDown:edit&&i>=0&&i<list.length-1,
      canRetry:show&&phase==='uncertain'&&!!pending,canDiscard:show&&phase==='uncertain'&&!!pending});
  }
  function reset(){owner=null;list=null;draft='';renameDraft='';selected='';pending=null;phase='idle';}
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
    if(list&&!list.includes(selected)){selected=list[0]??'';renameDraft='';}
    render();
  }
  function setDraft(value){if(editable()&&typeof value==='string'){draft=value;phase='idle';render();}}
  function setRenameDraft(value){if(canRetire()&&typeof value==='string'){renameDraft=value;phase='idle';render();}}
  function select(value){if(editable()&&list.includes(value)){if(value!==selected)renameDraft='';selected=value;render();}}
  function refreshList(){list=null;render();reload?.();}
  async function attempt(entry,retrying){
    phase='saving';render();const attemptScope=scope;
    const current=()=>pending===entry&&scope===attemptScope&&visible()&&sameScope(entry.owner,scope);
    let result;
    try{result=await writeStatusSettings(attemptScope,entry.command,current);}catch{result=null;}
    if(pending!==entry)return;
    if(!current())result=null;
    if(projectPersonalStatusSettingsWriteAck(entry.command,result)){
      pending=null;phase='confirmed';
      if(entry.command.kind==='add')draft='';
      if(entry.command.kind==='rename'){selected=entry.command.nextStatus;renameDraft='';}
      if(entry.command.kind==='delete'){selected='';renameDraft='';}
      refreshList();return;
    }
    if(!retrying&&definiteDenial(result)){
      pending=null;phase=['rename','delete'].includes(entry.command.kind)?'retirement-conflict':'conflict';refreshList();return;
    }
    phase='uncertain';render();
    if(result?.status==='forbidden'||result?.status==='unauthenticated')refreshAuthority?.();
  }
  function begin(values){
    if(!editable())return;
    const command={...values,requestId:makeRequestId(),baseline:[...list]};
    if(!validPersonalStatusSettingsIntent(command))return;
    const entry={owner,command:immutable(command)};pending=entry;return attempt(entry,false);
  }
  function add(){if(validAdd())return begin({kind:'add',status:draft});}
  function move(direction){
    if(!editable()||!['up','down'].includes(direction))return;
    const from=index(),to=from+(direction==='up'?-1:1);
    if(from<0||to<0||to>=list.length)return;
    const statuses=[...list];[statuses[from],statuses[to]]=[statuses[to],statuses[from]];
    return begin({kind:'reorder',statuses});
  }
  function rename(){if(validRename())return begin({kind:'rename',status:selected,nextStatus:renameDraft});}
  // The caller must first confirm the exact selected label. Never infer it
  // again from a changed UI selection or send a shared-task fallback.
  function deleteSelected(confirmedLabel){if(canRetire()&&confirmedLabel===selected)return begin({kind:'delete',status:selected});}
  function retry(){if(visible()&&pending&&phase==='uncertain')return attempt(pending,true);}
  function discard(){if(visible()&&pending&&phase==='uncertain'){pending=null;draft='';renameDraft='';phase='discarded';refreshList();}}
  return Object.freeze({setScope,setRead,setDraft,setRenameDraft,select,add,move,rename,deleteSelected,retry,discard,clear,hasChanges:()=>Boolean(pending||draft||renameDraft)});
}
