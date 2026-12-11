import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(process.env.BOARD_SOURCE||new URL('../app.js',import.meta.url),'utf8');
function extract(name){
  const match=new RegExp(`^(?:async )?function ${name}\\(`,'m').exec(source);
  if(!match)return '';
  const next=source.slice(match.index+1).search(/\n(?:async )?function \w+\(/);
  return source.slice(match.index,next<0?source.length:match.index+1+next).trimEnd();
}
const code=['submitSharedMetaDraft','captureTemplateEditorBase','templateEditorSignature','submitSharedTemplateDraft','selectTemplateForEdit','clearTemplateEditor','saveTemplateFromForm','deleteSelectedTemplate','saveTemplateSettings','normalizeTemplate','sanitizeTemplate'].map(extract).join('\n');
const plain=value=>JSON.parse(JSON.stringify(value));
const template={id:'t1',name:'Existing',title:'Original',priority:'\u4e2d',category:'IT',tags:'',description:'',checklist:''};
const other={...template,id:'t2',name:'Other'};
function fixture(behavior=()=>({ok:false,error:'permission-denied'})){
  const state={taskTemplates:[{...template},{...other}],metaRevisions:{taskTemplates:4,taskTemplatesUpdatedAt:4}};
  const fields=['templateIdField','templateName','templateTitle','templatePriority','templateCategory','templateTags','templateDescription','templateChecklist'];
  const elements=Object.fromEntries(fields.map(key=>[key,{value:''}]));elements.templateEditTitle={textContent:''};elements.deleteTemplateButton={hidden:true};
  const calls=[],cache=[],errors=[],renders=[];
  const context=vm.createContext({state,elements,accountScope:{uid:'alice',role:'editor'},boardScopeCurrent:()=>true,DEFAULT_TASK_TEMPLATES:[other],generateTemplateId:()=> 'new-id',
    persistMetaFields:async fields=>{calls.push(plain(fields));return behavior({state,elements,calls});},boardStorage:{setItem:(...args)=>cache.push(args)},taskTemplatesKey:()=> 'templates',
    confirm:()=>true,toast:()=>{},showWriteFailure:result=>errors.push(result?.error),syncTemplateOptions:()=>{},renderTemplateManager:id=>renders.push(id)});
  vm.runInContext(code,context);context.selectTemplateForEdit('t1',false);
  return {state,elements,calls,cache,errors,renders,save:context.saveTemplateFromForm,remove:context.deleteSelectedTemplate,select:context.selectTemplateForEdit,clear:context.clearTemplateEditor};
}
test('editing an old template revision cannot overwrite a newer snapshot',async()=>{
  const f=fixture();f.state.metaRevisions.taskTemplates=5;f.state.taskTemplates[0].title='Remote';f.elements.templateTitle.value='My draft';const result=await f.save();assert.equal(result?.ok,false);assert.equal(f.calls.length,0);assert.equal(f.state.taskTemplates[0].title,'Remote');assert.equal(f.elements.templateTitle.value,'My draft');assert.deepEqual(f.cache,[]);
});
test('rejected template save leaves the current subscription and editor draft intact',async()=>{
  const f=fixture(({state})=>{state.taskTemplates=[{...template,title:'Remote'},{...other}];return {ok:false,error:'revision-or-relation-mismatch'};});f.elements.templateTitle.value='My draft';const result=await f.save();assert.equal(result?.ok,false);assert.equal(f.calls[0].taskTemplates[0].title,'My draft');assert.equal(f.state.taskTemplates[0].title,'Remote');assert.equal(f.elements.templateTitle.value,'My draft');assert.deepEqual(f.cache,[]);
});
test('a later form edit is not replaced by successful save acknowledgement',async()=>{
  const f=fixture(({state,elements,calls})=>{state.taskTemplates=calls[0].taskTemplates;state.metaRevisions.taskTemplates=5;elements.templateTitle.value='More edits';return {ok:true};});f.elements.templateTitle.value='Saved';const result=await f.save();assert.equal(result?.ok,true);assert.equal(f.elements.templateTitle.value,'More edits');assert.deepEqual(f.renders,[]);assert.deepEqual(f.cache,[]);
});
test('a rejected template delete does not roll back a newer list or mutate cache',async()=>{
  const f=fixture(({state})=>{state.taskTemplates=[{...template},{...other,name:'Updated'}];return {ok:false,error:'permission-denied'};});const result=await f.remove();assert.equal(result?.ok,false);assert.deepEqual(f.calls[0].taskTemplates,[other]);assert.equal(f.state.taskTemplates[1].name,'Updated');assert.equal(f.elements.templateIdField.value,'t1');assert.deepEqual(f.cache,[]);
});
test('a confirmed new template receives its new id without erasing later typed content',async()=>{
  const f=fixture(({state,elements,calls})=>{state.taskTemplates=calls[0].taskTemplates;state.metaRevisions.taskTemplates=5;elements.templateTitle.value='More edits';return {ok:true};});f.clear(false);f.elements.templateName.value='New';f.elements.templateTitle.value='Draft';f.elements.templateCategory.value='IT';const result=await f.save();assert.equal(result?.ok,true);assert.equal(f.elements.templateIdField.value,'new-id');assert.equal(f.elements.templateTitle.value,'More edits');assert.deepEqual(f.renders,[]);assert.deepEqual(f.cache,[]);
});
