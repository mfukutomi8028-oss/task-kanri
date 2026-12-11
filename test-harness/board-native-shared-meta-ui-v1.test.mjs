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
const code=['submitSharedMetaDraft','addUserFromForm','reorderUsers','addCategoryFromForm','reorderCategories','saveRoomName','saveUserSettings','saveCategorySettings','saveTemplateSettings','reorderValues','sanitizeUser','sanitizeCategory','normalizeText','uniqueUsers','uniqueCategories'].map(extract).join('\n');
const plain=value=>JSON.parse(JSON.stringify(value));
function fixture({formal=true,behavior=()=>({ok:false,error:'permission-denied'})}={}){
  const accountScope=formal?Object.freeze({uid:'alice',role:'admin',displayName:'Alice'}):null;
  let active=true;
  const state={users:['Alice','Bob'],userColors:{Alice:'#123456',Bob:'#234567'},categories:['IT','Network'],roomName:'Original',metaRevisions:{roomName:4,roomNameUpdatedAt:4},taskTemplates:[]};
  const elements={newUserName:{value:'Carol'},newUserColor:{value:'#345678'},newCategoryName:{value:'Security'},roomNameInput:{value:'Draft'}};
  const calls=[],cache=[],errors=[],renders=[];
  const context=vm.createContext({accountScope,state,elements,DEFAULT_USERS:['Alice'],DEFAULT_CATEGORIES:['IT'],boardScopeCurrent:()=>active,
    boardStorage:{setItem:(...args)=>cache.push(args)},usersKey:()=> 'users',colorsKey:()=> 'colors',categoriesKey:()=> 'categories',roomNameKey:()=> 'room',taskTemplatesKey:()=> 'templates',
    persistMetaFields:async fields=>{calls.push(plain(fields));return behavior({state,elements,retire:()=>{active=false;}});},
    showWriteFailure:r=>{errors.push(r?.error);},toast:()=>{},setUsers:()=>{},renderUserManager:()=>renders.push('users'),renderCategoryManager:()=>renders.push('categories'),syncUserUi:()=>{},render:()=>{},$:()=>null,syncCategoryOptions:()=>{},syncStatusOptions:()=>{},syncRoomUi:()=>renders.push('room')});
  vm.runInContext(code,context);
  return {state,elements,calls,cache,errors,renders,addUser:context.addUserFromForm,reorderUser:context.reorderUsers,addCategory:context.addCategoryFromForm,reorderCategory:context.reorderCategories,saveRoom:context.saveRoomName,saveUser:context.saveUserSettings,saveCategory:context.saveCategorySettings,saveTemplate:context.saveTemplateSettings};
}
test('failed roster addition preserves input, never rolls back a newer subscription or writes speculative cache',async()=>{
  const f=fixture({behavior:({state})=>{state.users=['Alice','Bob','Dana'];return {ok:false,error:'permission-denied'};}});
  const result=await f.addUser();assert.equal(result?.ok,false);assert.deepEqual(f.state.users,['Alice','Bob','Dana']);assert.equal(f.elements.newUserName.value,'Carol');assert.deepEqual(f.cache,[]);assert.deepEqual(f.calls[0].users,['Alice','Bob','Carol']);
});
test('successful roster addition clears only the submitted input and leaves canonical roster to subscription',async()=>{
  const f=fixture({behavior:()=>({ok:true})});const result=await f.addUser();assert.equal(result.ok,true);assert.equal(f.elements.newUserName.value,'');assert.deepEqual(f.state.users,['Alice','Bob']);assert.deepEqual(f.cache,[]);assert.deepEqual(f.calls[0].userColors,{Alice:'#123456',Bob:'#234567',Carol:'#345678'});
});
test('a later input edit survives an acknowledged roster addition',async()=>{
  const f=fixture({behavior:({elements})=>{elements.newUserName.value='Dana';return {ok:true};}});await f.addUser();assert.equal(f.elements.newUserName.value,'Dana');
});
test('roster reorder does not apply an unacknowledged or stale list',async()=>{
  const f=fixture({behavior:({state})=>{state.users=['Alice','Bob','Dana'];return {ok:false,error:'revision-or-relation-mismatch'};}});const result=await f.reorderUser('Bob','Alice');assert.equal(result?.ok,false);assert.deepEqual(f.calls[0].users,['Bob','Alice']);assert.deepEqual(f.state.users,['Alice','Bob','Dana']);assert.deepEqual(f.cache,[]);
});
test('category addition and reorder use detached drafts and do not undo newer state',async()=>{
  const f=fixture({behavior:({state})=>{state.categories=['IT','Network','Updated'];return {ok:false,error:'revision-or-relation-mismatch'};}});assert.equal((await f.addCategory())?.ok,false);assert.equal(f.elements.newCategoryName.value,'Security');assert.deepEqual(f.calls[0].categories,['IT','Network','Security']);assert.deepEqual(f.state.categories,['IT','Network','Updated']);assert.equal((await f.reorderCategory('Network','IT'))?.ok,false);assert.deepEqual(f.calls[1].categories,['Network','IT','Updated']);assert.deepEqual(f.state.categories,['IT','Network','Updated']);assert.deepEqual(f.cache,[]);
});
test('room debounce draft uses captured revision and never replaces newer canonical state',async()=>{
  const f=fixture();f.state.metaRevisions.roomName=5;const result=await f.saveRoom('Draft',[4,4]);assert.equal(result?.ok,false);assert.equal(f.calls.length,0);assert.equal(f.state.roomName,'Original');assert.equal(f.elements.roomNameInput.value,'Draft');assert.deepEqual(f.cache,[]);
});
test('valid room draft sends the entered name without a speculative cache write',async()=>{
  const f=fixture({behavior:()=>({ok:true})});const result=await f.saveRoom('Draft',[4,4]);assert.equal(result.ok,true);assert.equal(f.calls[0].roomName,'Draft');assert.equal(f.state.roomName,'Original');assert.deepEqual(f.cache,[]);
});
test('retired account cannot clear a form or render a late successful acknowledgement',async()=>{
  const f=fixture({behavior:({retire})=>{retire();return {ok:true};}});const result=await f.addUser();assert.equal(result?.ok,false);assert.equal(f.elements.newUserName.value,'Carol');assert.deepEqual(f.renders,[]);assert.deepEqual(f.cache,[]);
});
test('implicit legacy metadata save helpers cannot write in formal mode',async()=>{
  const f=fixture();for(const save of [f.saveUser,f.saveCategory,f.saveTemplate])assert.equal((await save(true))?.ok,false);assert.deepEqual(f.calls,[]);assert.deepEqual(f.cache,[]);
});
