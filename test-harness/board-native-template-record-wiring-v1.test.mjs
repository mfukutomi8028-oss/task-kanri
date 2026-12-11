import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {encodeSharedTemplates,decodeSharedTemplates} from '../board-shared-templates-v1.mjs';
import {decodeSharedLabels,encodeSharedColors,decodeSharedColors,planSharedLabelPatch} from '../board-shared-labels-v1.mjs';

const source=readFileSync(process.env.BOARD_SOURCE||new URL('../app.js',import.meta.url),'utf8');
function extract(name){
  const match=new RegExp(`^(?:async )?function ${name}\\(`,'m').exec(source);
  if(!match)throw Error('Missing function '+name);
  const next=source.slice(match.index+1).search(/\n(?:async )?function \w+\(/);
  return source.slice(match.index,next<0?source.length:match.index+1+next).trimEnd();
}
const code=['applyBoardMetaSnapshot','planSharedMetaWrite'].map(extract).join('\n');
const plain=value=>JSON.parse(JSON.stringify(value));
const a={id:'z',name:'Template A',title:'Title A',category:'IT',priority:'\u4e2d',tags:'',description:'A\nB',checklist:''};
const b={...a,id:'a',name:'Template B'};
const record={users:{n_alice:{name:'Alice',position:0}},categories:{n_it:{name:'IT',position:0}},roomName:'Room',_revisions:{taskTemplates:3,taskTemplatesUpdatedAt:2}};
const stored={t_a:{...b,position:1},t_z:{...a,position:0}};
function fixture(formal=true){
  const state={users:['Alice'],categories:['IT'],taskTemplates:[a],metaRevisions:{},roomName:'Before'};
  const applied=[];
  const context=vm.createContext({accountScope:formal?{displayName:'Alice'}:null,state,DEFAULT_COLORS:{},encodeSharedTemplates,decodeSharedTemplates,decodeSharedLabels,encodeSharedColors,decodeSharedColors,planSharedLabelPatch,
    setUsers:v=>{applied.push('users');state.users=plain(v);},setUserColors:()=>{},setCategories:v=>{state.categories=plain(v);},setTaskTemplates:v=>{state.taskTemplates=plain(v);},setStatusesByUser:()=>{},setStatuses:()=>{},boardStorage:{setItem:()=>{}},roomNameKey:()=> 'room',syncRoomUi:()=>{},scheduleSubscribedRender:()=>{},
    sanitizeUser:v=>v,sanitizeCategory:v=>v,normalizeText:v=>String(v).toLowerCase(),isSafeColor:()=>true});
  vm.runInContext(code,context);
  return {state,applied,read:context.applyBoardMetaSnapshot,plan:context.planSharedMetaWrite};
}
test('formal write retains group revisions and sends one stable-ID map',()=>{
  const f=fixture();const result=f.plan({taskTemplates:[a,b],taskTemplatesUpdatedAt:12},{users:['Alice'],categories:['IT']},record._revisions,'editor');
  assert.deepEqual(plain(result.patch),{taskTemplates:{t_z:{...a,position:0},t_a:{...b,position:1}},taskTemplatesUpdatedAt:12,'_revisions/taskTemplates':4,'_revisions/taskTemplatesUpdatedAt':3});
  assert.equal(result.group,'taskTemplates');
});
test('formal shared read decodes stable records back to ordered existing editor array',()=>{
  const f=fixture();f.read({...record,taskTemplates:stored});assert.deepEqual(f.state.taskTemplates,[a,b]);assert.equal(f.state.metaRevisions.taskTemplates,3);
});
test('formal read refuses legacy arrays and malformed maps before applying any shared metadata',()=>{
  const f=fixture();for(const bad of [[a,b],{t_z:{...a,position:0,unknown:'x'}}])assert.throws(()=>f.read({...record,taskTemplates:bad}));
  assert.deepEqual(f.applied,[]);assert.equal(f.state.roomName,'Before');assert.deepEqual(f.state.taskTemplates,[a]);
});
test('unsigned reader still accepts existing template array without converting it',()=>{
  const f=fixture(false);f.read({...record,users:['Alice'],categories:['IT'],taskTemplates:[b,a]});assert.deepEqual(f.state.taskTemplates,[b,a]);
});
