import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {encodeSharedTemplates,decodeSharedTemplates} from '../board-shared-templates-v1.mjs';
import {encodeSharedLabels,decodeSharedLabels,encodeSharedColors,decodeSharedColors,planSharedLabelPatch} from '../board-shared-labels-v1.mjs';
const source=readFileSync(process.env.BOARD_SOURCE||new URL('../app.js',import.meta.url),'utf8');
function extract(name){
  const match=new RegExp(`^(?:async )?function ${name}\\(`,'m').exec(source);
  if(!match)throw Error('Missing function '+name);
  const next=source.slice(match.index+1).search(/\n(?:async )?function \w+\(/);
  return source.slice(match.index,next<0?source.length:match.index+1+next).trimEnd();
}
const code=['applyBoardMetaSnapshot','planSharedMetaWrite'].map(extract).join('\n');
const plain=value=>JSON.parse(JSON.stringify(value));
const baseline={users:['Alice','Bob'],categories:['PC','Web/HP']};
const stored={users:{n_alice:{name:'Alice',position:0},n_bob:{name:'Bob',position:1}},userColors:{n_alice:{name:'Alice',color:'#123456'}},categories:{'n_web%2Fhp':{name:'Web/HP',position:1},n_pc:{name:'PC',position:0}},roomName:'Room',_revisions:{users:2,userColors:3,usersUpdatedAt:4,categories:5,categoriesUpdatedAt:6}};
function fixture(formal=true){
  const state={users:['Alice'],categories:['PC'],taskTemplates:[],metaRevisions:{},roomName:'Before'};
  const applied=[];
  const context=vm.createContext({accountScope:formal?{displayName:'Alice'}:null,state,DEFAULT_COLORS:{},encodeSharedTemplates,decodeSharedTemplates,encodeSharedLabels,decodeSharedLabels,encodeSharedColors,decodeSharedColors,planSharedLabelPatch,
    setUsers:v=>{applied.push('users');state.users=plain(v);},setUserColors:v=>{state.userColors=plain(v);},setCategories:v=>{state.categories=v.length?plain(v):['PC'];},setTaskTemplates:v=>{state.taskTemplates=plain(v);},setStatusesByUser:()=>{},setStatuses:()=>{},boardStorage:{setItem:()=>{}},roomNameKey:()=> 'room',syncRoomUi:()=>{},scheduleSubscribedRender:()=>{},
    sanitizeUser:v=>String(v).normalize('NFKC').replace(/\s+/g,'').slice(0,12),sanitizeCategory:v=>String(v).normalize('NFKC').trim().slice(0,20),normalizeText:v=>String(v).normalize('NFKC').toLowerCase().replace(/\s+/g,''),isSafeColor:v=>/^#[0-9a-f]{3,8}$/i.test(v)});
  vm.runInContext(code,context);
  return {state,applied,read:context.applyBoardMetaSnapshot,plan:context.planSharedMetaWrite};
}
test('formal snapshot decodes ordered users and categories and exact color names',()=>{
  const f=fixture();f.read(stored);assert.deepEqual(f.state.users,['Alice','Bob']);assert.deepEqual(f.state.categories,['PC','Web/HP']);assert.deepEqual(f.state.userColors,{Alice:'#123456'});assert.deepEqual(plain(f.state.sharedMetaBaseline),baseline);
});
test('formal snapshot refuses wrong label keys and missing approved label before applying any data',()=>{
  const f=fixture();for(const users of [['Alice'],{n_bob:{name:'Alice',position:0}},{n_bob:{name:'Bob',position:0}}])assert.throws(()=>f.read({...stored,users}));assert.deepEqual(f.applied,[]);assert.equal(f.state.roomName,'Before');
});
test('category update is one patch with escaped record keys, never a parent replacement',()=>{
  const f=fixture();const plan=f.plan({categories:['Web/HP','PC','New'],categoriesUpdatedAt:12},baseline,stored._revisions,'editor');assert.deepEqual(plain(plan.patch),{'categories/n_web%2Fhp':{name:'Web/HP',position:0},'categories/n_pc':{name:'PC',position:1},'categories/n_new':{name:'New',position:2},categoriesUpdatedAt:12,'_revisions/categories':6,'_revisions/categoriesUpdatedAt':7});
});
test('admin roster patch preserves existing names and sends exact color and order records',()=>{
  const f=fixture();const fields={users:['Bob','Alice','10'],userColors:{Alice:'#123456','10':'#abc'},usersUpdatedAt:12};
  const result=f.plan(fields,baseline,stored._revisions,'admin');assert.deepEqual(plain(result.patch),{'users/n_bob':{name:'Bob',position:0},'users/n_alice':{name:'Alice',position:1},'users/n_10':{name:'10',position:2},'userColors/n_alice':{name:'Alice',color:'#123456'},'userColors/n_10':{name:'10',color:'#abc'},usersUpdatedAt:12,'_revisions/users':3,'_revisions/userColors':4,'_revisions/usersUpdatedAt':5});
  assert.throws(()=>f.plan(fields,baseline,stored._revisions,'editor'),/permission-denied/);
  assert.throws(()=>f.plan({...fields,users:['Bob','10']},baseline,stored._revisions,'admin'));
});
test('legacy snapshot still consumes arrays and legacy color map without conversion',()=>{
  const f=fixture(false);f.read({users:['Bob','Alice'],categories:['Web/HP','PC'],userColors:{Bob:'#abc'}});assert.deepEqual(f.state.users,['Bob','Alice']);assert.deepEqual(f.state.categories,['Web/HP','PC']);assert.deepEqual(f.state.userColors,{Bob:'#abc'});
});
