// Field binding for the existing isolated board editor, not a second writer.
import {scheduleUtcToJapanInput,scheduleJapanInputToUtc} from './formal-schedule-time.mjs';
const exact=(value,keys)=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
const text=(value,max)=>typeof value==='string'&&value.length<=max;
const label=value=>text(value,64)&&value.trim()===value&&value.length>0&&!/[\u0000-\u001f\u007f]/.test(value);
const key=value=>typeof value==='string'&&value.length>0&&new TextEncoder().encode(value).length<=768&&!/[.#$\/\[\]\u0000-\u001f\u007f]/.test(value)&&!['constructor','prototype','__proto__'].includes(value);
export function scheduleEditorValues(input){
  if(!input||!text(input.title,80)||!input.title.trim()||/[\r\n]/.test(input.title)||
    !text(input.location,60)||/[\r\n]/.test(input.location)||!text(input.memo,1000)||/\r/.test(input.memo))return null;
  const startAt=scheduleJapanInputToUtc(input.startLocal),endAt=scheduleJapanInputToUtc(input.endLocal);
  if(!startAt||!endAt||startAt>=endAt)return null;
  return {title:input.title.trim(),startAt,endAt,location:input.location.trim(),memo:input.memo.trim()};
}
// Reject loss from native single-line/textarea normalization or the trusted
// planner's trimming. Such legacy records remain visible, not silently edited.
export function scheduleEditorDraft(row){
  const metadata=row?.editor;
  if(!key(row?.id)||!exact(metadata,['revision','assignee','category','location','memo'])||
    !Number.isSafeInteger(metadata.revision)||metadata.revision<0||metadata.revision>=Number.MAX_SAFE_INTEGER||!label(metadata.assignee)||!label(metadata.category))return null;
  const input={title:row.title,startLocal:scheduleUtcToJapanInput(row.startAt),endLocal:scheduleUtcToJapanInput(row.endAt),location:metadata.location,memo:metadata.memo};
  const values=scheduleEditorValues(input);
  if(!values||values.title!==row.title||values.startAt!==row.startAt||values.endAt!==row.endAt||values.location!==metadata.location||values.memo!==metadata.memo)return null;
  return {...input,...values,revision:metadata.revision,assignee:metadata.assignee,category:metadata.category};
}
export function createScheduleFields({group,title,start,end,location,memo,assignee,category,summaryGroup,assigneeLabel,assigneeSelect,categoryLabel,categorySelect}){
  let baseline=null,choices=null,visible=false,enabled=false;
  const choiceControls=assigneeLabel&&assigneeSelect&&categoryLabel&&categorySelect;
  function render(show,editable){
    visible=show;enabled=editable;group.hidden=!show;
    for(const control of [start,end,location])control.disabled=!show||!editable;
    if(summaryGroup)summaryGroup.hidden=Boolean(choices);
    if(choiceControls){
      for(const [labelNode,select,summary] of [[assigneeLabel,assigneeSelect,assignee],[categoryLabel,categorySelect,category]]){
        labelNode.hidden=!choices;select.disabled=!show||!editable||!choices;summary.hidden=Boolean(choices);
      }
    }
  }
  function setOptions(value){
    choices=null;
    if(choiceControls){
      const valid=list=>Array.isArray(list)&&list.length>0&&list.length<=501&&list.every(label)&&new Set(list).size===list.length;
      if(baseline&&exact(value,['assignees','categories'])&&valid(value.assignees)&&valid(value.categories)&&value.categories.length<=500){
        choices={assignees:[...value.assignees],categories:[...value.categories]};
        if(Number.isSafeInteger(baseline.revision)){
          if(!choices.assignees.includes(baseline.assignee))choices.assignees.push(baseline.assignee);
          if(!choices.categories.includes(baseline.category))choices.categories.push(baseline.category);
        }
      }
      for(const [select,items,initial] of [[assigneeSelect,choices?.assignees,baseline?.assignee],[categorySelect,choices?.categories,baseline?.category]]){
        select.replaceChildren();
        if(!items)continue;
        for(const name of ['',...items]){
          const option=select.ownerDocument.createElement('option');option.value=name;option.textContent=name||'\u9078\u629e\u3057\u3066\u304f\u3060\u3055\u3044';select.append(option);
        }
        select.value=items.includes(initial)?initial:'';
      }
    }
    render(visible,enabled);return Boolean(choices);
  }
  function fill(draft){
    baseline={...draft};
    title.value=draft.title;start.value=draft.startLocal;end.value=draft.endLocal;location.value=draft.location;memo.value=draft.memo;
    assignee.textContent=draft.assignee;category.textContent=draft.category;setOptions(null);
  }
  function clear(){
    baseline=null;start.value='';end.value='';location.value='';assignee.textContent='';category.textContent='';setOptions(null);render(false,false);
  }
  function read(){
    const values=scheduleEditorValues({title:title.value,startLocal:start.value,endLocal:end.value,location:location.value,memo:memo.value});
    if(!values||!choices)return values;
    const selected={assignee:assigneeSelect.value,category:categorySelect.value};
    if(!choices.assignees.includes(selected.assignee)||!choices.categories.includes(selected.category))return null;
    if(!Number.isSafeInteger(baseline.revision)||selected.assignee!==baseline.assignee||selected.category!==baseline.category)values.assignment=selected;
    return values;
  }
  return Object.freeze({render,fill,clear,read,setOptions});
}

// Review is read-only. A declined, stale or failed preflight must never be
// mistaken for an uncertain write. Keep the exact command and request ID.
export async function prepareScheduleSubmission({scope,intent,isCurrent,reviewSchedule,confirmOverlap}){
  try{
    if(!intent||!['create','update'].includes(intent.kind)||Object.hasOwn(intent,'overlapApproval'))return {status:'invalid-request'};
    if(typeof isCurrent!=='function'||!isCurrent())return {status:'stale'};
    if(typeof reviewSchedule!=='function')return {status:'unavailable'};
    const command=JSON.parse(JSON.stringify(intent));
    if(command.assignment)Object.freeze(command.assignment);
    Object.freeze(command);
    const response=await reviewSchedule(scope,command,isCurrent);
    if(!isCurrent())return {status:'stale'};
    if(response?.status!=='ok')return {status:['conflict','unreviewed','forbidden','unauthenticated','unavailable','invalid-request'].includes(response?.status)?response.status:'unavailable'};
    const review=response.review;
    if(exact(review,['status','conflicts'])&&review.status==='clear'&&Array.isArray(review.conflicts)&&review.conflicts.length===0)return {status:'ready',intent:command};
    // Native confirmation has limited space. Never show a truncated list and
    // accept all conflicts: exceptionally large sets require a revised draft.
    if(!exact(review,['status','conflicts','confirmation'])||review.status!=='overlap'||typeof review.confirmation!=='string'||! /^[0-9a-f]{64}$/.test(review.confirmation)||!Array.isArray(review.conflicts)||review.conflicts.length<1||review.conflicts.length>20)return {status:'unreviewed'};
    const lines=[];
    for(const row of review.conflicts){
      const from=scheduleUtcToJapanInput(row?.startAt),to=scheduleUtcToJapanInput(row?.endAt);
      if(!from||!to||!text(row.title,80)||!label(row.assignee))return {status:'unreviewed'};
      lines.push(row.title+' / '+row.assignee+'\n'+from.replace('T',' ')+' - '+to.replace('T',' ')+' JST');
    }
    if(typeof confirmOverlap!=='function')return {status:'unreviewed'};
    const accepted=confirmOverlap('\u4e88\u5b9a\u304c\u91cd\u8907\u3057\u3066\u3044\u307e\u3059\u3002\u4ee5\u4e0b\u306e\u5168\u4ef6\u3092\u78ba\u8a8d\u3057\u3066\u4fdd\u5b58\u3057\u307e\u3059\u304b\uff1f\n\n'+lines.join('\n\n'));
    if(!isCurrent())return {status:'stale'};
    return accepted===true?{status:'ready',intent:Object.freeze({...command,overlapApproval:review.confirmation})}:{status:'cancelled'};
  }catch{return {status:'unavailable'};}
}

// A staged ID is a UI filter, not proof of provenance or delete eligibility.
export const mayRequestScheduleDelete=row=>typeof row?.id==='string'&&/^formalSchedule_[0-9a-f]{64}$/.test(row.id)&&Boolean(scheduleEditorDraft(row));
export async function prepareScheduleDeletion({scope,intent,row,isCurrent,reviewScheduleDeletion,confirmDeletion}){
  try{
    if(scope?.status!=='bound'||scope.canWriteShared!==true||!['editor','admin'].includes(scope.role))return {status:'forbidden'};
    if(typeof isCurrent!=='function'||!isCurrent())return {status:'stale'};
    const draft=scheduleEditorDraft(row);
    if(!mayRequestScheduleDelete(row)||!exact(intent,['kind','requestId','scheduleId','expectedRevision'])||intent.kind!=='delete'||intent.scheduleId!==row.id||intent.expectedRevision!==draft.revision||typeof intent.requestId!=='string'||! /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(intent.requestId)||['constructor','prototype','__proto__'].includes(intent.requestId))return {status:'invalid-request'};
    if(typeof reviewScheduleDeletion!=='function'||typeof confirmDeletion!=='function')return {status:'unavailable'};
    const command=Object.freeze({...intent});
    const message='\u4ee5\u4e0b\u306e\u4fdd\u5b58\u6e08\u307f\u306e\u4e88\u5b9a\u3092\u524a\u9664\u3057\u307e\u3059\u304b\uff1f\n\n'+draft.title+' / '+draft.assignee+'\n'+draft.startLocal.replace('T',' ')+' - '+draft.endLocal.replace('T',' ')+' JST\n\n\u672a\u4fdd\u5b58\u306e\u7de8\u96c6\u5185\u5bb9\u306f\u53cd\u6620\u3055\u308c\u307e\u305b\u3093\u3002';
    const response=await reviewScheduleDeletion(scope,command,isCurrent);
    if(!isCurrent())return {status:'stale'};
    if(response?.status!=='ok')return exact(response,['status'])&&['conflict','forbidden','unauthenticated','unavailable','invalid-request'].includes(response.status)?{status:response.status}:{status:'unavailable'};
    if(!exact(response,['status','review'])||!exact(response.review,['status'])||response.review.status!=='eligible')return {status:'unavailable'};
    const accepted=confirmDeletion(message);
    if(!isCurrent())return {status:'stale'};
    return accepted===true?{status:'ready',intent:command}:{status:'cancelled'};
  }catch{return {status:'unavailable'};}
}
