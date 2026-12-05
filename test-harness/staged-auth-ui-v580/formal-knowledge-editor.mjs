// Formal preview only. Reuse the transport's exact command and ACK contracts.
import {validKnowledgeCommand,knowledgeWriteResult} from './formal-board-transport.mjs';
const fields=Object.freeze([
  ['title','タイトル',120,0],['summary','概要',2000,3],['symptom','症状・事象',2000,3],['action','対応内容',2000,4],['checkpoint','確認事項',8192,4]
]);
export function knowledgeEditorDraft(detail){
  return Object.fromEntries(fields.map(([key])=>[key,detail?.knowledge?.values?.[key]??'']));
}
export function prepareKnowledgeSubmission(detail,kind,requestId,values){
  try{
    if(!detail?.actions?.includes(kind)||!['create','edit','unlink'].includes(kind)||((kind==='create')!==(detail.knowledge===null)))return {status:'unavailable'};
    const intent={kind,requestId,taskKey:detail.taskKey,expectedTaskRevision:detail.taskRevision,...(kind==='create'?{}:{knowledgeId:detail.knowledge.id,expectedKnowledgeRevision:detail.knowledge.revision}),...(kind==='unlink'?{}:{values})};
    if(!validKnowledgeCommand(intent))return {status:'invalid'};
    if(kind==='edit'&&fields.every(([key])=>values[key]===detail.knowledge.values[key]))return {status:'unchanged'};
    if(kind!=='unlink')intent.values=Object.freeze({...values});
    return {status:'ready',intent:Object.freeze(intent)};
  }catch{return {status:'invalid'};}
}
export async function knowledgeEditorOutcome(scope,intent,result,retrying=false){
  try{
    const checked=await knowledgeWriteResult(scope,intent,result);
    if(['applied','already-applied'].includes(checked.status))return 'confirmed';
    if(['forbidden','unauthenticated'].includes(checked.status))return 'authority-lost';
    if(!retrying&&checked.status==='conflict')return 'conflict';
    if(!retrying&&checked.status==='invalid-request')return 'invalid';
  }catch{/* Unknown result is never a confirmed save. */}
  return 'uncertain';
}
// Reuse the existing editor form and styles. Scrub all DOM values while the
// authenticated view is unavailable; the owning UI holds only the active draft.
export function createKnowledgeFields({group,document}){
  const inputs=new Map();
  for(const [key,label,max,rows] of fields){
    const input=document.createElement(rows?'textarea':'input');
    input.id='formalKnowledge'+key[0].toUpperCase()+key.slice(1);input.maxLength=max;input.required=key==='title';
    if(rows)input.rows=rows;else input.type='text';
    input.autocomplete='off';
    const title=document.createElement('label');title.htmlFor=input.id;title.textContent=label;
    group.append(title,input);inputs.set(key,input);
  }
  const read=()=>Object.fromEntries([...inputs].map(([key,input])=>[key,input.value]));
  function sync(visible,editable,draft){
    group.hidden=!visible;group.disabled=!visible||!editable;
    for(const [key,input] of inputs){
      const value=visible?draft?.[key]??'':'';
      if(input.value!==value)input.value=value;
      input.disabled=!visible||!editable;
    }
  }
  sync(false,false);
  return Object.freeze({read,sync,clear:()=>sync(false,false),focus:()=>inputs.get('title').focus()});
}
