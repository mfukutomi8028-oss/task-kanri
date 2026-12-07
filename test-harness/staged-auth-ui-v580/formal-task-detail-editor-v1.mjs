import {validTaskDetailFieldsV1,validTaskDetailEditCommandV1,validTaskCollectionEditCommandV1,taskDetailAssignmentAllowedV1} from '../../security/task-detail-fields-v1.mjs';
import {validTaskCollectionsV1,snapshotTaskCollectionDraftV1,taskCollectionChangeAllowedV1} from '../../security/task-collection-fields-v1.mjs';
import {validTaskStartDateV1} from '../../security/task-start-date-v1.mjs';

const label=v=>typeof v==='string'&&v.length>0&&v.length<=64&&v.trim()===v&&!/[\u0000-\u001f\u007f\u2028\u2029\uD800-\uDFFF]/u.test(v);
const normalized=v=>v.normalize('NFKC').toLowerCase().replace(/\s+/g,'');
function validChoices(items,max){
  return Array.isArray(items)&&items.length>0&&items.length<=max&&Reflect.ownKeys(items).length===items.length+1&&
    Array.from({length:items.length},(_,i)=>Object.hasOwn(items,i)&&label(items[i])).every(Boolean)&&new Set(items.map(normalized)).size===items.length;
}
export function taskDetailEditorChoices(before,options){
  if(!validTaskDetailFieldsV1(before)||!options||typeof options!=='object'||Reflect.ownKeys(options).length!==2||
    !Object.hasOwn(options,'assignees')||!Object.hasOwn(options,'categories')||!validChoices(options.assignees,501)||!validChoices(options.categories,500))return null;
  const assignees=[...options.assignees],categories=[...options.categories];
  if(!assignees.includes(before.assignee))assignees.push(before.assignee);
  if(!categories.includes(before.category))categories.push(before.category);
  return {assignees,categories};
}
export function prepareTaskDetailEdit({row,options,title,description,details,collections,startDate,requestId}={}){
  if(!taskDetailEditorChoices(row?.details,options)||!taskDetailAssignmentAllowedV1(details,row.details,options))return {status:'invalid'};
  const intent={taskKey:row.id,expectedRevision:row.revision,requestId,title,description,details:Object.freeze({...details}),...(startDate===undefined?{}:{startDate})};
  if(Object.hasOwn(row,'collections')){
    if(!taskCollectionChangeAllowedV1(collections,row.collections))return {status:'invalid'};
    const extended={...intent,collections:snapshotTaskCollectionDraftV1(collections)};
    return validTaskCollectionEditCommandV1(extended)?{status:'ready',intent:Object.freeze(extended)}:{status:'invalid'};
  }
  if(collections!==undefined&&collections!==null)return {status:'invalid'};
  return validTaskDetailEditCommandV1(intent)?{status:'ready',intent:Object.freeze(intent)}:{status:'invalid'};
}

// Keep only the same-scope draft in memory during a transient authority check.
// The session owner must call clear on logout, role change or editor disposal.
export function createTaskDetailFields({group}){
  const document=group.ownerDocument;
  let original=null,draft=null,options=null,choices=null,controls=null,collectionDraft=null,listControls=null,startDraft=undefined,startControl=null;
  const make=(tag,text)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;return node;};
  function input(key,type,value){const node=make('input');node.type=type;node.id='formalTaskDetail_'+key;if(type==='checkbox')node.checked=value;else node.value=value;return node;}
  function select(key,items,value){const node=make('select');node.id='formalTaskDetail_'+key;node.required=true;
    for(const item of items){const option=make('option',item);option.value=item;node.append(option);}node.value=value;return node;}
  function read(){return controls?Object.fromEntries(Object.entries(controls).map(([key,node])=>[key,key==='pinned'?node.checked:node.value])):null;}
  function readCollections(){
    if(!listControls)return null;
    return {tags:Array.from(listControls.tags.children,row=>row.querySelector('[data-task-collection-text]').value),
      checklist:Array.from(listControls.checklist.children,row=>({id:row.dataset.checklistId,text:row.querySelector('[data-task-collection-text]').value,done:row.querySelector('[data-task-collection-done]').checked}))};
  }
  function unmount(capture){
    if(controls&&capture){draft=read();if(listControls)collectionDraft=readCollections();if(startControl)startDraft=startControl.value;}
    controls=null;listControls=null;startControl=null;group.replaceChildren();group.hidden=true;group.disabled=true;
  }
  function list(kind,items,limit){
    const checklist=kind==='checklist',name=checklist?'チェックリスト':'タグ';
    const heading=make('p',name),rows=make('div'),add=make('button',name+'を追加');
    rows.dataset.taskCollection=kind;add.type='button';add.className='text-button';add.id='formalTaskDetail_'+kind+'Add';
    function refresh(){
      add.disabled=rows.children.length>=limit;
      Array.from(rows.children).forEach((row,i)=>{
        row.querySelector('[data-task-collection-up]').disabled=i===0;
        row.querySelector('[data-task-collection-down]').disabled=i===rows.children.length-1;
      });
    }
    function insert(item){
      if(rows.children.length>=limit)return;
      const row=make('div');row.className='editor-actions';
      const field=make('input');field.type='text';field.required=true;field.maxLength=checklist?200:64;field.dataset.taskCollectionText='';field.value=checklist?item.text:item;field.setAttribute('aria-label',name+'の内容');
      if(checklist){
        row.dataset.checklistId=item.id;
        const done=make('input');done.type='checkbox';done.checked=item.done;done.dataset.taskCollectionDone='';done.setAttribute('aria-label','チェックリストの完了');row.append(done);
      }
      row.append(field);
      const button=(label,action)=>{
        const node=make('button',label);node.type='button';node.className='text-button';node.setAttribute('aria-label',name+'の項目を'+label);
        node.addEventListener('click',()=>{action(node);refresh();});row.append(node);return node;
      };
      button('上へ',()=>{if(row.previousElementSibling)rows.insertBefore(row,row.previousElementSibling);}).dataset.taskCollectionUp='';
      button('下へ',()=>{if(row.nextElementSibling)rows.insertBefore(row.nextElementSibling,row);}).dataset.taskCollectionDown='';
      button('削除',()=>{row.remove();add.focus();});
      rows.append(row);refresh();return field;
    }
    for(const item of items)insert(item);
    add.addEventListener('click',()=>insert(checklist?{id:'',text:'',done:false}:'')?.focus());
    group.append(heading,rows,add);refresh();return rows;
  }
  function mount(){
    const legend=make('legend','タスクの詳細');group.append(legend);
    controls={assignee:select('assignee',choices.assignees,draft.assignee),category:select('category',choices.categories,draft.category),
      priority:select('priority',['緊急','高','中','低'],draft.priority),requester:input('requester','text',draft.requester),
      dueDate:input('dueDate','date',draft.dueDate),dueTime:input('dueTime','time',draft.dueTime),pinned:input('pinned','checkbox',draft.pinned)};
    controls.requester.maxLength=120;controls.dueTime.step='60';
    for(const [key,name] of Object.entries({assignee:'担当者',category:'分類',priority:'優先度',requester:'依頼者',dueDate:'期限日（日本時間）',dueTime:'期限時刻（日本時間）'})){
      const label=make('label',name);label.htmlFor=controls[key].id;group.append(label,controls[key]);
    }
    if(startDraft!==undefined){startControl=input('startDate','date',startDraft);const label=make('label','開始日（日本時間）');label.htmlFor=startControl.id;group.append(label,startControl);}
    const pin=make('label',' 固定表示');pin.className='editor-check';pin.prepend(controls.pinned);group.append(pin);
    if(collectionDraft)listControls={tags:list('tags',collectionDraft.tags,20),checklist:list('checklist',collectionDraft.checklist,40)};
    else group.append(make('p','このタスクのタグ・チェックリストは、この編集画面では変更できません。'));
  }
  function render(show,editable,ready){
    if(!show||!ready||!draft||!choices){unmount(true);return;}
    if(!controls)mount();group.hidden=false;group.disabled=!editable;
  }
  function clear(){unmount(false);original=null;draft=null;options=null;choices=null;collectionDraft=null;startDraft=undefined;}
  function fill(value,collections=null,startDate=undefined){clear();if(validTaskDetailFieldsV1(value)){startDraft=validTaskStartDateV1(startDate)?startDate:undefined;original={...value};draft={...value};collectionDraft=validTaskCollectionsV1(collections)?structuredClone(collections):null;}}
  function setOptions(value){unmount(true);choices=taskDetailEditorChoices(original,value);options=choices?{assignees:[...value.assignees],categories:[...value.categories]}:null;return Boolean(choices);}
  return Object.freeze({fill,setOptions,render,read,readCollections,readStartDate:()=>startControl?startControl.value:startDraft,clear,hasOptions:()=>Boolean(choices),options:()=>options?{assignees:[...options.assignees],categories:[...options.categories]}:null});
}
