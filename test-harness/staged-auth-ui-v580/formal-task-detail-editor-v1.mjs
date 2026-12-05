import {validTaskDetailFieldsV1,validTaskDetailEditCommandV1,taskDetailAssignmentAllowedV1} from '../../security/task-detail-fields-v1.mjs';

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
export function prepareTaskDetailEdit({row,options,title,description,details,requestId}={}){
  if(!taskDetailEditorChoices(row?.details,options)||!taskDetailAssignmentAllowedV1(details,row.details,options))return {status:'invalid'};
  const intent={taskKey:row.id,expectedRevision:row.revision,requestId,title,description,details:Object.freeze({...details})};
  return validTaskDetailEditCommandV1(intent)?{status:'ready',intent:Object.freeze(intent)}:{status:'invalid'};
}

// Keep only the same-scope draft in memory during a transient authority check.
// The session owner must call clear on logout, role change or editor disposal.
export function createTaskDetailFields({group}){
  const document=group.ownerDocument;
  let original=null,draft=null,options=null,choices=null,controls=null;
  const make=(tag,text)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;return node;};
  function input(key,type,value){const node=make('input');node.type=type;node.id='formalTaskDetail_'+key;if(type==='checkbox')node.checked=value;else node.value=value;return node;}
  function select(key,items,value){const node=make('select');node.id='formalTaskDetail_'+key;node.required=true;
    for(const item of items){const option=make('option',item);option.value=item;node.append(option);}node.value=value;return node;}
  function read(){return controls?Object.fromEntries(Object.entries(controls).map(([key,node])=>[key,key==='pinned'?node.checked:node.value])):null;}
  function unmount(capture){if(controls&&capture)draft=read();controls=null;group.replaceChildren();group.hidden=true;group.disabled=true;}
  function mount(){
    const legend=make('legend','タスクの詳細');group.append(legend);
    controls={assignee:select('assignee',choices.assignees,draft.assignee),category:select('category',choices.categories,draft.category),
      priority:select('priority',['緊急','高','中','低'],draft.priority),requester:input('requester','text',draft.requester),
      dueDate:input('dueDate','date',draft.dueDate),dueTime:input('dueTime','time',draft.dueTime),pinned:input('pinned','checkbox',draft.pinned)};
    controls.requester.maxLength=120;controls.dueTime.step='60';
    for(const [key,name] of Object.entries({assignee:'担当者',category:'分類',priority:'優先度',requester:'依頼者',dueDate:'期限日（日本時間）',dueTime:'期限時刻（日本時間）'})){
      const label=make('label',name);label.htmlFor=controls[key].id;group.append(label,controls[key]);
    }
    const pin=make('label',' 固定表示');pin.className='editor-check';pin.prepend(controls.pinned);group.append(pin);
  }
  function render(show,editable,ready){
    if(!show||!ready||!draft||!choices){unmount(true);return;}
    if(!controls)mount();group.hidden=false;group.disabled=!editable;
  }
  function clear(){unmount(false);original=null;draft=null;options=null;choices=null;}
  function fill(value){clear();if(validTaskDetailFieldsV1(value)){original={...value};draft={...value};}}
  function setOptions(value){unmount(true);choices=taskDetailEditorChoices(original,value);options=choices?{assignees:[...value.assignees],categories:[...value.categories]}:null;return Boolean(choices);}
  return Object.freeze({fill,setOptions,render,read,clear,hasOptions:()=>Boolean(choices),options:()=>options?{assignees:[...options.assignees],categories:[...options.categories]}:null});
}
