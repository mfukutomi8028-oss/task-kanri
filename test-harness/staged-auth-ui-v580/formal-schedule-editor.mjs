// Field binding for the existing isolated board editor, not a second writer.
import {scheduleUtcToJapanInput,scheduleJapanInputToUtc} from './formal-schedule-time.mjs';
import {isScheduleBatchV1,validScheduleBatchIntentV1,validScheduleBatchReviewV1} from '../../security/schedule-batch-wire-v1.mjs';
const exact=(value,keys)=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
const text=(value,max)=>typeof value==='string'&&value.length<=max;
const label=value=>text(value,64)&&value.trim()===value&&value.length>0&&!/[\u0000-\u001f\u007f]/.test(value);
const key=value=>typeof value==='string'&&value.length>0&&new TextEncoder().encode(value).length<=768&&!/[.#$\/\[\]\u0000-\u001f\u007f]/.test(value)&&!['constructor','prototype','__proto__'].includes(value);
const revision=value=>Number.isSafeInteger(value)&&value>=0&&value<Number.MAX_SAFE_INTEGER;
export function scheduleRelationChoices(tasks){
  if(!Array.isArray(tasks)||tasks.length>500)return null;
  const seen=new Set(),choices=[];
  for(const task of tasks){
    if(!key(task?.id)||!text(task.title,512)||!task.title.trim()||!revision(task.revision)||seen.has(task.id))return null;
    seen.add(task.id);choices.push(Object.freeze({id:task.id,title:task.title,revision:task.revision}));
  }
  return Object.freeze(choices);
}
// Capture the selected task revision once. Never silently rebase a changed
// association after a board refresh; unchanged links need only still exist.
export function scheduleRelationChange(original,selected,choices,tasks){
  if((original!==''&&!key(original))||(selected!==''&&!key(selected))||!Array.isArray(choices))return null;
  const current=scheduleRelationChoices(tasks);if(!current)return null;
  if(original&&(!choices.some(row=>row.id===original)||!current.some(row=>row.id===original)))return null;
  if(selected===original)return {};
  if(selected==='')return {relation:{taskId:'',expectedTaskRevision:null}};
  const target=choices.find(row=>row.id===selected),latest=current.find(row=>row.id===selected);
  return target&&latest&&target.revision===latest.revision?{relation:{taskId:selected,expectedTaskRevision:target.revision}}:null;
}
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
  const linked=metadata&&Object.hasOwn(metadata,'relatedTaskId');
  if(!key(row?.id)||!exact(metadata,['revision','assignee','category','location','memo',...(linked?['relatedTaskId']:[])])||(linked&&!key(metadata.relatedTaskId))||
    !Number.isSafeInteger(metadata.revision)||metadata.revision<0||metadata.revision>=Number.MAX_SAFE_INTEGER||!label(metadata.assignee)||!label(metadata.category))return null;
  const input={title:row.title,startLocal:scheduleUtcToJapanInput(row.startAt),endLocal:scheduleUtcToJapanInput(row.endAt),location:metadata.location,memo:metadata.memo};
  const values=scheduleEditorValues(input);
  if(!values||values.title!==row.title||values.startAt!==row.startAt||values.endAt!==row.endAt||values.location!==metadata.location||values.memo!==metadata.memo)return null;
  return {...input,...values,revision:metadata.revision,assignee:metadata.assignee,category:metadata.category,...(linked?{relatedTaskId:metadata.relatedTaskId}:{})};
}
// Seed a task form from the saved schedule only. The captured source is a
// revision fence, not permission to create or link a task. A future trusted
// transaction must recheck the source and save both records atomically.
export function scheduleTaskCreationSeed(row){
  const draft=scheduleEditorDraft(row);
  if(!draft||draft.relatedTaskId)return null;
  const local=value=>(value.endsWith(':00.000')?value.slice(0,-7):value.endsWith('.000')?value.slice(0,-4):value).replace('T',' ');
  return {source:Object.freeze({scheduleId:row.id,expectedRevision:draft.revision}),draft:{
    title:draft.title+'の準備',description:[
      '関連予定：'+draft.title,'日時：'+local(draft.startLocal)+' ～ '+local(draft.endLocal)+' JST',
      draft.location?'場所：'+draft.location:'',draft.memo?'メモ：'+draft.memo:''
    ].filter(Boolean).join('\n'),assignee:draft.assignee,category:draft.category,status:'未着手',priority:'中',
    dueDate:draft.startLocal.slice(0,10),dueTime:draft.startLocal.slice(11,16),requester:'',tags:['予定関連'],
    checklist:['準備内容確認','関係者へ連絡','当日対応','完了確認'].map(text=>({text,done:false})),pinned:false,recurrence:'none'
  }};
}
// Validate and snapshot the existing task form before any credential lookup.
// This is a presentation fence; the trusted room transaction independently
// rechecks the actor, settings and captured schedule revision.
export function prepareScheduleTaskCreation({scope,source,row,options,values,requestId}={}){
  try{
    if(scope?.status!=='bound'||scope.canWriteShared!==true||!['editor','admin'].includes(scope.role)||!key(scope.uid)||!key(scope.roomId))return {status:'forbidden'};
    const shape=(value,keys)=>exact(value,keys)&&Reflect.ownKeys(value).length===keys.length;
    const invalid=()=>({status:'invalid-request'});
    if(!shape(source,['scheduleId','expectedRevision'])||!key(source.scheduleId)||!revision(source.expectedRevision)||typeof requestId!=='string'||! /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(requestId)||['constructor','prototype','__proto__'].includes(requestId))return invalid();
    const latest=scheduleTaskCreationSeed(row);
    if(!latest||latest.source.scheduleId!==source.scheduleId||latest.source.expectedRevision!==source.expectedRevision)return {status:'stale'};
    const dense=(list,max)=>Array.isArray(list)&&list.length<=max&&Reflect.ownKeys(list).length===list.length+1&&Array.from({length:list.length},(_,i)=>Object.hasOwn(list,i)).every(Boolean);
    const choices=(list,max)=>dense(list,max)&&list.length>0&&list.every(label)&&new Set(list).size===list.length;
    const fields=['title','description','assignee','category','status','priority','dueDate','dueTime','requester','tags','checklist','pinned','recurrence'];
    if(!shape(options,['assignees','categories'])||!choices(options.assignees,501)||!choices(options.categories,500)||!shape(values,fields))return invalid();
    const v=values,required=(s,max)=>text(s,max)&&Boolean(s.trim());
    const date=s=>s===''||typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&!s.startsWith('0000-')&&Number.isFinite(Date.parse(s+'T00:00:00.000Z'))&&new Date(s+'T00:00:00.000Z').toISOString().slice(0,10)===s;
    const time=s=>s===''||typeof s==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(s);
    if(!required(v.title,120)||!text(v.description,2000)||!options.assignees.includes(v.assignee)||!options.categories.includes(v.category)||
      !['未着手','対応中','確認待ち','保留'].includes(v.status)||!['緊急','高','中','低'].includes(v.priority)||!date(v.dueDate)||!time(v.dueTime)||v.dueTime&&!v.dueDate||!text(v.requester,120)||
      !dense(v.tags,20)||!v.tags.every(tag=>required(tag,64))||!dense(v.checklist,40)||!v.checklist.every(item=>shape(item,['text','done'])&&required(item.text,200)&&typeof item.done==='boolean')||typeof v.pinned!=='boolean'||v.recurrence!=='none')return invalid();
    // Keep all submitted fields, including intentionally empty lists. Freeze
    // nested values so an uncertain retry cannot pick up later DOM edits.
    const captured=Object.freeze({...Object.fromEntries(fields.map(k=>[k,v[k]])),tags:Object.freeze([...v.tags]),checklist:Object.freeze(v.checklist.map(({text,done})=>Object.freeze({text,done})))});
    const intent=Object.freeze({kind:'create-from-schedule',requestId,scheduleId:source.scheduleId,expectedScheduleRevision:source.expectedRevision,values:captured});
    if(new TextEncoder().encode(JSON.stringify(intent)).length>131072)return invalid();
    return {status:'ready',intent};
  }catch{return {status:'invalid-request'};}
}
// Bind the extra task fields inside the existing editor form. Only the
// captured composite command can write; this binding owns transient DOM.
export function createScheduleTaskFields({group,title,description}){
  let draft=null,choices=null,controls=null,shown=false,editable=false,ready=false,standalone=false;
  const doc=group.ownerDocument;
  const prefix='formalTaskFromSchedule';
  const make=(tag,text)=>{const node=doc.createElement(tag);if(text!==undefined)node.textContent=text;return node;};
  function input(name,type,value,maxLength){
    const node=make('input');node.id=prefix+name;node.type=type;
    if(type==='checkbox')node.checked=value;else node.value=value;
    if(maxLength)node.maxLength=maxLength;return node;
  }
  function select(name,items,value){
    const node=make('select');node.id=prefix+name;node.required=true;
    for(const item of ['',...items]){const option=make('option',item||'選択してください');option.value=item;node.append(option);}
    node.value=items.includes(value)?value:'';return node;
  }
  function labeled(parent,name,node){const label=make('label',name);label.htmlFor=node.id;parent.append(label,node);}
  function read(){
    if(!controls)return null;
    const c=controls;
    return {title:title.value,description:description.value,assignee:c.assignee.value,category:c.category.value,status:c.status.value,priority:c.priority.value,
      dueDate:c.dueDate.value,dueTime:c.dueTime.value,requester:c.requester.value,tags:Array.from(c.tags.querySelectorAll('[data-task-seed-tag]'),node=>node.value),
      checklist:Array.from(c.checklist.children,row=>({text:row.querySelector('[data-task-seed-check-text]').value,done:row.querySelector('[data-task-seed-check-done]').checked})),pinned:c.pinned.checked,recurrence:'none'};
  }
  function unmount(capture){
    if(controls){if(capture)draft=read();controls=null;title.value='';description.value='';}
    group.replaceChildren();group.hidden=true;group.disabled=true;
  }
  function list(parent,kind,items,limit){
    const heading=kind==='tag'?'タグ':'チェックリスト',rows=make('div'),add=make('button',heading+'を追加');
    add.type='button';add.id=prefix+(kind==='tag'?'TagAdd':'ChecklistAdd');add.className='text-button';
    const refresh=()=>{add.disabled=rows.children.length>=limit;};
    const insert=item=>{
      if(rows.children.length>=limit)return;
      const row=make('div');row.className='editor-actions';
      const field=make('input');field.type='text';field.required=true;field.maxLength=kind==='tag'?64:200;
      field.value=kind==='tag'?item:item.text;field.setAttribute('aria-label',heading+'の内容');
      if(kind==='tag')field.dataset.taskSeedTag='';else{
        const done=make('input');done.type='checkbox';done.checked=item.done;done.dataset.taskSeedCheckDone='';done.setAttribute('aria-label','チェックリストの完了');row.append(done);field.dataset.taskSeedCheckText='';
      }
      const remove=make('button','削除');remove.type='button';remove.className='text-button';remove.setAttribute('aria-label',heading+'の項目を削除');
      remove.addEventListener('click',()=>{row.remove();refresh();add.focus();});row.append(field,remove);rows.append(row);refresh();return field;
    };
    for(const item of items)insert(item);
    add.addEventListener('click',()=>insert(kind==='tag'?'':{text:'',done:false})?.focus());
    parent.append(make('p',heading),rows,add);refresh();return rows;
  }
  function mount(){
    const legend=make('legend',standalone?'タスクの詳細':'関連タスクの詳細');group.append(legend);
    const assignee=select('Assignee',choices.assignees,draft.assignee),category=select('Category',choices.categories,draft.category),
      status=select('Status',['未着手','対応中','確認待ち','保留'],draft.status),priority=select('Priority',['緊急','高','中','低'],draft.priority),
      dueDate=input('DueDate','date',draft.dueDate),dueTime=input('DueTime','time',draft.dueTime),requester=input('Requester','text',draft.requester,120),pinned=input('Pinned','checkbox',draft.pinned);
    for(const [name,node] of [['担当者',assignee],['分類',category],['状態',status],['優先度',priority],['期限日（日本時間）',dueDate],['期限時刻（日本時間）',dueTime],['依頼者',requester]])labeled(group,name,node);
    const tags=list(group,'tag',draft.tags,20),checklist=list(group,'checklist',draft.checklist,40);
    const pinLabel=make('label',' 固定表示');pinLabel.className='editor-check';pinLabel.prepend(pinned);group.append(pinLabel,make('p','繰り返し：なし'));
    title.value=draft.title;description.value=draft.description;
    controls={assignee,category,status,priority,dueDate,dueTime,requester,pinned,tags,checklist};
  }
  function render(show,enabled,verified){
    shown=show;editable=enabled;ready=verified;
    if(!shown||!ready||!draft||!choices){unmount(true);return;}
    if(!controls)mount();group.hidden=false;group.disabled=!editable;
  }
  function fill(value,{standalone:ordinary=false}={}){unmount(false);draft=structuredClone(value);choices=null;standalone=ordinary;}
  function setOptions(value){
    unmount(true);
    const valid=(items,max)=>Array.isArray(items)&&items.length>0&&items.length<=max&&Object.keys(items).length===items.length&&items.every(label)&&new Set(items).size===items.length;
    choices=exact(value,['assignees','categories'])&&valid(value.assignees,501)&&valid(value.categories,500)?{assignees:[...value.assignees],categories:[...value.categories]}:null;
    render(shown,editable,ready);return Boolean(choices);
  }
  function clear(){unmount(false);draft=null;choices=null;shown=false;editable=false;ready=false;standalone=false;}
  return Object.freeze({fill,setOptions,render,read,clear,hasOptions:()=>Boolean(choices),options:()=>choices?{assignees:[...choices.assignees],categories:[...choices.categories]}:null});
}

export function createScheduleFields({group,title,start,end,location,memo,assignee,category,summaryGroup,assigneeLabel,assigneeSelect,categoryLabel,categorySelect,relationLabel,relationSelect}){
  let baseline=null,choices=null,visible=false,enabled=false,taskChoices=null,selectedTask=null,relationReady=false;
  const relationControls=relationLabel&&relationSelect;
  const choiceControls=assigneeLabel&&assigneeSelect&&categoryLabel&&categorySelect;
  function renderRelation(){
    if(!relationControls)return;
    const available=visible&&relationReady&&Array.isArray(taskChoices);
    if(!available){
      if(relationSelect.options.length)selectedTask=relationSelect.selectedIndex<0?null:relationSelect.value;
      relationSelect.replaceChildren();
    }else if(!relationSelect.options.length){
      for(const row of [{id:'',title:'\u95a2\u9023\u306a\u3057'},...taskChoices]){
        const option=relationSelect.ownerDocument.createElement('option');option.value=row.id;option.textContent=row.title;relationSelect.append(option);
      }
      if(selectedTask===null)relationSelect.selectedIndex=-1;else relationSelect.value=selectedTask;
    }
    relationLabel.hidden=!available;relationSelect.disabled=!available||!enabled;
  }
  function setTasks(tasks){
    if(!relationControls)return false;
    taskChoices=scheduleRelationChoices(tasks);selectedTask=baseline?.relatedTaskId??'';
    if(selectedTask&&!taskChoices?.some(row=>row.id===selectedTask))selectedTask=null;
    relationSelect.replaceChildren();renderRelation();return Boolean(taskChoices);
  }
  function render(show,editable,ready=true){
    visible=show;enabled=editable;relationReady=ready;group.hidden=!show;renderRelation();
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
    render(visible,enabled,relationReady);return Boolean(choices);
  }
  function fill(draft){
    baseline={...draft};taskChoices=null;selectedTask=draft.relatedTaskId??'';if(relationControls)relationSelect.replaceChildren();
    title.value=draft.title;start.value=draft.startLocal;end.value=draft.endLocal;location.value=draft.location;memo.value=draft.memo;
    assignee.textContent=draft.assignee;category.textContent=draft.category;setOptions(null);
  }
  function clear(){
    baseline=null;taskChoices=null;selectedTask=null;if(relationControls)relationSelect.replaceChildren();start.value='';end.value='';location.value='';assignee.textContent='';category.textContent='';setOptions(null);render(false,false);
  }
  function read(tasks){
    const values=scheduleEditorValues({title:title.value,startLocal:start.value,endLocal:end.value,location:location.value,memo:memo.value});
    if(!values)return null;
    const original=baseline?.relatedTaskId??'';
    if(relationControls&&taskChoices){
      if(!relationSelect.options.length||relationSelect.selectedIndex<0)return null;
      const relation=scheduleRelationChange(original,relationSelect.value,taskChoices,tasks);if(!relation)return null;
      Object.assign(values,relation);
    }else if(original)return null;
    if(!choices)return values;
    const selected={assignee:assigneeSelect.value,category:categorySelect.value};
    if(!choices.assignees.includes(selected.assignee)||!choices.categories.includes(selected.category))return null;
    if(!Number.isSafeInteger(baseline.revision)||selected.assignee!==baseline.assignee||selected.category!==baseline.category)values.assignment=selected;
    return values;
  }
  return Object.freeze({render,fill,clear,read,setOptions,setTasks});
}

// Review is read-only. A declined, stale or failed preflight must never be
// mistaken for an uncertain write. Keep the exact command and request ID.
export async function prepareScheduleSubmission({scope,intent,isCurrent,reviewSchedule,confirmOverlap}){
  try{
    const batch=isScheduleBatchV1(intent);
    if(batch?!validScheduleBatchIntentV1(intent,{confirmed:false}):!intent||!['create','update'].includes(intent.kind)||Object.hasOwn(intent,'overlapApproval'))return {status:'invalid-request'};
    if(typeof isCurrent!=='function'||!isCurrent())return {status:'stale'};
    if(typeof reviewSchedule!=='function')return {status:'unavailable'};
    const command=JSON.parse(JSON.stringify(intent));
    if(command.assignment)Object.freeze(command.assignment);
    if(command.relation)Object.freeze(command.relation);
    if(batch){Object.freeze(command.dates);if(command.values){Object.freeze(command.values.assignment);if(command.values.relation)Object.freeze(command.values.relation);Object.freeze(command.values);}}
    Object.freeze(command);
    const response=await reviewSchedule(scope,command,isCurrent);
    if(!isCurrent())return {status:'stale'};
    if(response?.status!=='ok')return {status:['conflict','unreviewed','forbidden','unauthenticated','unavailable','invalid-request'].includes(response?.status)?response.status:'unavailable'};
    const review=response.review;
    if(batch){
      if(!validScheduleBatchReviewV1(review,command)||typeof confirmOverlap!=='function')return {status:'unreviewed'};
      const message=review.count+'件の予定を指定日に登録します。コピー元は変更しません。\n\n対象日：'+command.dates.join('、')+(review.conflictDates.length?'\n\n重複のある日（同じ担当者）：'+review.conflictDates.join('、')+'\n重複を含めて登録しますか？':'\n\n登録しますか？');
      const accepted=confirmOverlap(message);if(!isCurrent())return {status:'stale'};
      return accepted===true?{status:'ready',intent:Object.freeze({...command,confirmation:review.confirmation})}:{status:'cancelled'};
    }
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
export const mayRequestScheduleDelete=row=>typeof row?.id==='string'&&/^formalSchedule_[0-9a-f]{64}$/.test(row.id)&&Boolean(scheduleEditorDraft(row))&&!Object.hasOwn(row.editor,'relatedTaskId');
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

// The saved record, not the editable text field, identifies this deletion.
// An approval is valid only for the exact reviewed command and active scope.
const taskDeleteScopeKeys=['status','uid','roomId','role','displayName','canWriteShared'];
const knowledgeDeleteTitle=value=>text(value,120)&&value.trim()===value&&value.length>0&&!/[\u0000-\u001f\u007f\u2028\u2029\uD800-\uDFFF]/u.test(value);
export async function readTaskDeletionImpact({scope,intent,row,isCurrent,reviewTaskDeletion,mixed=false}){
  try{
    if(scope?.status!=='bound'||scope.canWriteShared!==true||!['editor','admin'].includes(scope.role)||!key(scope.uid)||!key(scope.roomId))return {status:'forbidden'};
    if(typeof isCurrent!=='function'||!isCurrent())return {status:'stale'};
    const shape=(value,keys)=>exact(value,keys)&&Reflect.ownKeys(value).length===keys.length;
    if(!row||!/^formalTask_[0-9a-f]{64}$/.test(row.id)||!revision(row.revision)||!text(row.title,120)||!row.title.trim()||
      !['未着手','対応中','確認待ち','保留','完了'].includes(row.lifecycleStatus)||!shape(intent,['kind','requestId','taskKey','expectedRevision'])||intent.kind!=='delete'||intent.taskKey!==row.id||intent.expectedRevision!==row.revision||typeof intent.requestId!=='string'||! /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(intent.requestId)||['constructor','prototype','__proto__'].includes(intent.requestId))return {status:'invalid-request'};
    if(typeof reviewTaskDeletion!=='function')return {status:'unavailable'};
    const command=Object.freeze({...intent}),savedTitle=row.title;
    const capturedScope=Object.freeze(Object.fromEntries(taskDeleteScopeKeys.map(k=>[k,scope[k]])));
    const response=await reviewTaskDeletion(scope,command,isCurrent);
    if(!isCurrent())return {status:'stale'};
    if(response?.status!=='ok')return shape(response,['status'])&&['conflict','unreviewed','forbidden','unauthenticated','unavailable','invalid-request'].includes(response.status)?{status:response.status}:{status:'unavailable'};
    const review=response.review;
    if(!shape(response,['status','review'])||!shape(review,['status','task','schedules','confirmation',...(mixed?['knowledge']:[])])||review.status!=='eligible'||!shape(review.task,['id','title','revision'])||review.task.id!==command.taskKey||review.task.revision!==command.expectedRevision||typeof review.confirmation!=='string'||! /^[0-9a-f]{64}$/.test(review.confirmation))return {status:'unavailable'};
    if(review.task.title!==savedTitle)return {status:'conflict'};
    // Match the trusted server's maximum without truncating any review.
    const rows=review.schedules;
    if(!Array.isArray(rows)||rows.length>50||Reflect.ownKeys(rows).length!==rows.length+1)return {status:'unreviewed'};
    const schedules=[];let previous='';
    for(const item of rows){
      if(!shape(item,['id','title','startAt','endAt','revision'])||!key(item.id)||item.id<=previous||!revision(item.revision)||!text(item.title,80)||!item.title.trim())return {status:'unreviewed'};
      const from=scheduleUtcToJapanInput(item.startAt),to=scheduleUtcToJapanInput(item.endAt);
      if(!from||!to||from>=to)return {status:'unreviewed'};
      previous=item.id;
      schedules.push(Object.freeze({title:item.title,startLocal:from,endLocal:to}));
    }
    const knowledge=[];
    if(mixed){
      const effects=review.knowledge;
      if(!Array.isArray(effects)||effects.length>1||Reflect.ownKeys(effects).length!==effects.length+1||!Number.isSafeInteger(command.expectedRevision+1+effects.length))return {status:'unreviewed'};
      for(const item of effects){
        if(!shape(item,['id','title','revision'])||typeof item.id!=='string'||!/^formalKnowledge_[0-9a-f]{64}$/.test(item.id)||!knowledgeDeleteTitle(item.title)||!revision(item.revision)||item.revision<1||item.revision>500)return {status:'unreviewed'};
        knowledge.push(Object.freeze({title:item.title}));
      }
    }
    const impact=Object.freeze({title:savedTitle,schedules:Object.freeze(schedules),...(mixed?{knowledge:Object.freeze(knowledge)}:{})});
    // Keep an immutable independent comparison of identities and revisions;
    // the transport handle itself must retain object identity for the write.
    const evidence=mixed?JSON.stringify([review.task.id,review.task.revision,rows.map(x=>[x.id,x.title,x.startAt,x.endAt,x.revision]),review.knowledge.map(x=>[x.id,x.title,x.revision])]):null;
    return Object.freeze({status:'reviewed',scope:capturedScope,command,confirmation:review.confirmation,impact,...(mixed?{mixedReview:review,evidence}:{})});
  }catch{return {status:'unavailable'};}
}
// A lengthy interactive review can span an ordinary same-account recheck.
// After consent, re-read under the current verified generation and require
// the original digest and display data; never generate a replacement approval.
export async function reconfirmTaskDeletion({reviewed,scope,row,isCurrent,reviewTaskDeletion,reviewTaskDeletionV2,mixedAvailable}){
  try{
    if(reviewed?.status!=='reviewed'||!scope||!taskDeleteScopeKeys.every(k=>scope[k]===reviewed.scope?.[k]))return {status:'stale'};
    const mixed=Object.hasOwn(reviewed,'mixedReview');
    if(mixed&&(typeof mixedAvailable!=='function'||!mixedAvailable()))return {status:'stale'};
    const fresh=await readTaskDeletionImpact({scope,intent:reviewed.command,row,isCurrent,reviewTaskDeletion:mixed?reviewTaskDeletionV2:reviewTaskDeletion,mixed});
    if(fresh.status!=='reviewed')return fresh;
    if(fresh.confirmation!==reviewed.confirmation||JSON.stringify(fresh.impact)!==JSON.stringify(reviewed.impact)||mixed&&fresh.evidence!==reviewed.evidence)return {status:'conflict'};
    if(!isCurrent()||mixed&&!mixedAvailable())return {status:'stale'};
    return mixed?{status:'ready',intent:reviewed.command,mixedReview:fresh.mixedReview}:{status:'ready',intent:Object.freeze({...reviewed.command,scheduleUnlinkApproval:reviewed.confirmation})};
  }catch{return {status:'unavailable'};}
}
// One consent path for both standalone and linked task deletion. The initial
// verified generation may change while the operator reads the scrollable list.
// After explicit consent, acquire a fresh fenced context for the original
// command. Never authorize a write from the previous display generation.
export async function prepareTaskDeletion({scope,intent,row,isCurrent,reviewTaskDeletion,reviewTaskDeletionV2,mixedAvailable,requestConsent,verifiedContext}){
  try{
    if(typeof requestConsent!=='function'||typeof verifiedContext!=='function')return {status:'unavailable'};
    const keys=['kind','requestId','taskKey','expectedRevision'];
    const command=exact(intent,keys)&&Reflect.ownKeys(intent).length===keys.length?Object.freeze({...intent}):intent;
    const originalRow=row&&Object.freeze({...row}),originalScope=scope&&Object.freeze(Object.fromEntries(taskDeleteScopeKeys.map(k=>[k,scope[k]])));
    let definiteConflict=false;
    const readV1=typeof reviewTaskDeletion==='function'?async(...args)=>{
      const response=await reviewTaskDeletion(...args);
      definiteConflict=exact(response,['status'])&&Reflect.ownKeys(response).length===1&&response.status==='conflict';
      return response;
    }:reviewTaskDeletion;
    let reviewed=await readTaskDeletionImpact({scope,intent:command,row:originalRow,isCurrent,reviewTaskDeletion:readV1});
    // A malformed or unavailable V1 review is not permission to change protocols.
    if(reviewed.status==='conflict'&&definiteConflict&&typeof reviewTaskDeletionV2==='function'&&typeof mixedAvailable==='function'&&mixedAvailable()){
      if(!isCurrent()||!taskDeleteScopeKeys.every(k=>scope[k]===originalScope[k]))return {status:'stale'};
      reviewed=await readTaskDeletionImpact({scope,intent:command,row:originalRow,isCurrent,reviewTaskDeletion:reviewTaskDeletionV2,mixed:true});
      if(!mixedAvailable())return {status:'stale'};
    }
    if(reviewed.status!=='reviewed')return reviewed;
    if(!isCurrent())return {status:'stale'};
    const accepted=await requestConsent(reviewed.impact,reviewed.scope);
    if(accepted!==true)return {status:'cancelled'};
    const current=verifiedContext();
    if(!current||typeof current.isCurrent!=='function'||!current.isCurrent())return {status:'stale'};
    return await reconfirmTaskDeletion({reviewed,scope:current.scope,row:current.row,isCurrent:current.isCurrent,reviewTaskDeletion,reviewTaskDeletionV2,mixedAvailable});
  }catch{return {status:'unavailable'};}
}

// The transport's original review predicate must outlive the read generation
// only after a successful fenced read. The owner supplies the current editor
// lifetime/capability fence and invalidates it on replacement or cancellation.
export function bindMixedTaskReview(review,isRetained){
  return async(scope,intent,isCurrent)=>{
    let reading=true,retained=false;
    const current=()=>reading?isCurrent():retained&&isRetained();
    try{
      if(typeof review!=='function'||typeof isCurrent!=='function'||typeof isRetained!=='function'||!current()||!isRetained())return {status:'stale'};
      const result=await review(scope,intent,current);
      if(!isCurrent()||!isRetained())return {status:'stale'};
      retained=result?.status==='ok';return result;
    }catch{return {status:'unavailable'};}
    finally{reading=false;}
  };
}

// A scrollable, native confirmation view. The caller must still renew the
// exact server review before writing. No operation ID or approval is rendered.
export function createTaskDeletionDialog(document){
  let active=null;
  const make=(tag,id,content)=>{const element=document.createElement(tag);if(id)element.id=id;if(content!==undefined)element.textContent=content;return element;};
  const same=(a,b)=>a&&b&&taskDeleteScopeKeys.every(k=>a[k]===b[k]);
  function detach(entry,remember){
    const dialog=entry.dialog;entry.dialog=null;
    if(!dialog)return;
    if(remember){entry.scroll=dialog.querySelector('#formalTaskDeleteList')?.scrollTop??0;entry.outerScroll=dialog.scrollTop;}
    if(dialog.open)dialog.close();
    dialog.replaceChildren();dialog.remove();
  }
  function finish(entry,accepted){
    if(active!==entry)return;
    active=null;detach(entry,false);entry.impact=null;entry.scope=null;entry.resolve(accepted===true);
  }
  function mount(entry){
    try{
      const dialog=make('dialog','formalTaskDeleteDialog');
      if(typeof dialog.showModal!=='function')throw Error('Modal unavailable');
      dialog.className='task-deletion-dialog';dialog.setAttribute('aria-labelledby','formalTaskDeleteTitle');dialog.setAttribute('aria-describedby','formalTaskDeleteWarning');
      const title=make('h1','formalTaskDeleteTitle','タスク削除の確認'),target=make('p','formalTaskDeleteTarget',entry.impact.title);
      target.className='task-deletion-target';
      const count=make('h2','formalTaskDeleteCount','関連付けを解除する予定：'+entry.impact.schedules.length+'件');
      const list=make('ol','formalTaskDeleteList');list.className='task-deletion-list';list.setAttribute('aria-labelledby',count.id);
      if(entry.impact.schedules.length)list.tabIndex=0;else list.hidden=true;
      for(const item of entry.impact.schedules){
        const li=make('li'),name=make('strong',null,item.title),time=make('span',null,item.startLocal.replace('T',' ')+' ～ '+item.endLocal.replace('T',' ')+' JST');
        li.append(name,time);list.append(li);
      }
      const mixed=Object.hasOwn(entry.impact,'knowledge');
      const warning=make('p','formalTaskDeleteWarning',mixed?'タスクと表示されたナレッジを削除します。予定自体は削除しません。未保存の編集内容は反映されません。':'予定自体は削除しません。未保存の編集内容は反映されません。');warning.className='hint';
      const form=make('form');form.method='dialog';form.className='task-deletion-actions';
      const cancel=make('button','formalTaskDeleteCancel','キャンセル'),accept=make('button','formalTaskDeleteAccept','削除する');
      cancel.type=accept.type='submit';cancel.value='cancel';cancel.autofocus=true;accept.value='delete';accept.className='task-deletion-danger';form.append(cancel,accept);
      dialog.append(title,target,count,list);
      if(mixed){
        const heading=make('h2','formalTaskDeleteKnowledgeCount','削除するナレッジ：'+entry.impact.knowledge.length+'件');
        const deleted=make('ol','formalTaskDeleteKnowledgeList');deleted.className='task-deletion-list';deleted.setAttribute('aria-labelledby',heading.id);deleted.hidden=entry.impact.knowledge.length===0;
        for(const item of entry.impact.knowledge)deleted.append(make('li',null,item.title));
        dialog.append(heading,deleted);
      }
      dialog.append(warning,form);entry.dialog=dialog;
      dialog.addEventListener('close',()=>{
        if(active!==entry||entry.dialog!==dialog)return;
        const accepted=dialog.returnValue==='delete';dialog.returnValue='';finish(entry,accepted);
      },{once:true});
      document.body.append(dialog);dialog.showModal();list.scrollTop=entry.scroll;dialog.scrollTop=entry.outerScroll;
    }catch{finish(entry,false);}
  }
  function request(impact,scope){
    try{
      if(active||scope?.status!=='bound'||scope.canWriteShared!==true||!['editor','admin'].includes(scope.role)||!key(scope.uid)||!key(scope.roomId)||!exact(impact,['title','schedules',...(Object.hasOwn(impact??{},'knowledge')?['knowledge']:[])])||!text(impact.title,120)||!impact.title.trim())return Promise.resolve(false);
      const rows=impact.schedules;
      if(!Array.isArray(rows)||rows.length>50||Reflect.ownKeys(rows).length!==rows.length+1)return Promise.resolve(false);
      const schedules=[];
      for(const row of rows){
        if(!exact(row,['title','startLocal','endLocal'])||!text(row.title,80)||!row.title.trim()||!scheduleJapanInputToUtc(row.startLocal)||!scheduleJapanInputToUtc(row.endLocal)||row.startLocal>=row.endLocal)return Promise.resolve(false);
        schedules.push(Object.freeze({title:row.title,startLocal:row.startLocal,endLocal:row.endLocal}));
      }
      const mixed=Object.hasOwn(impact,'knowledge'),knowledge=[];
      if(mixed){
        if(!Array.isArray(impact.knowledge)||impact.knowledge.length>1||Reflect.ownKeys(impact.knowledge).length!==impact.knowledge.length+1)return Promise.resolve(false);
        for(const item of impact.knowledge){if(!exact(item,['title'])||Reflect.ownKeys(item).length!==1||!knowledgeDeleteTitle(item.title))return Promise.resolve(false);knowledge.push(Object.freeze({title:item.title}));}
      }
      const view=Object.freeze({title:impact.title,schedules:Object.freeze(schedules),...(mixed?{knowledge:Object.freeze(knowledge)}:{})}),captured=Object.freeze(Object.fromEntries(taskDeleteScopeKeys.map(k=>[k,scope[k]])));
      return new Promise(resolve=>{const entry={impact:view,scope:captured,resolve,dialog:null,scroll:0,outerScroll:0};active=entry;mount(entry);});
    }catch{return Promise.resolve(false);}
  }
  function sync(scope,ready){
    const entry=active;if(!entry)return;
    if(scope?.status!=='bound'){
      if(scope?.reason==='checking')detach(entry,true);else finish(entry,false);
      return;
    }
    if(!same(entry.scope,scope)){finish(entry,false);return;}
    if(!ready)detach(entry,true);else if(!entry.dialog)mount(entry);
  }
  return Object.freeze({request,sync,cancel:()=>{if(active)finish(active,false);}});
}
