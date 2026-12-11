import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(process.env.BOARD_SOURCE||new URL('../app.js',import.meta.url),'utf8');
const registration=readFileSync(process.env.REGISTRATION_SOURCE||new URL('../user-registration-v191.js',import.meta.url),'utf8');
function slice(source,start,end){const a=source.indexOf(start),b=source.indexOf(end,a+start.length);assert.ok(a>=0&&b>a);return source.slice(a,b);}
const room=slice(source,'  let roomTimer = null;','  // Only search needs');
const color=slice(source,'  elements.userList.querySelectorAll("[data-user-color]")','  bindReorder(elements.userList');
const plain=value=>JSON.parse(JSON.stringify(value));
test('formal input schedules detached room name and revision pair without changing canonical state',()=>{
  let handler,callback;const calls=[];const state={roomName:'Original',metaRevisions:{roomName:4,roomNameUpdatedAt:7}};
  const input={value:' Draft ',addEventListener:(_,fn)=>{handler=fn;}};
  vm.runInNewContext(room,{accountScope:{uid:'alice'},state,elements:{roomNameInput:input},syncRoomUi:()=>{},clearTimeout:()=>{},setTimeout:fn=>{callback=fn;return 1;},saveRoomName:(...args)=>calls.push(plain(args))});
  handler();assert.equal(state.roomName,'Original');state.metaRevisions.roomName=5;state.roomName='Remote';callback();assert.deepEqual(calls,[['Draft',[4,7]]]);
});
test('formal color edit sends a detached roster draft and failed save does not undo newer colors',async()=>{
  let handler;const calls=[],legacy=[],cache=[];const state={users:['Alice','Bob'],userColors:{Alice:'#111111',Bob:'#222222'}};
  const input={value:'#333333',dataset:{userColor:'Alice'},addEventListener:(_,fn)=>{handler=fn;}};
  vm.runInNewContext(color,{accountScope:{uid:'alice'},state,elements:{userList:{querySelectorAll:()=>[input]}},boardScopeCurrent:()=>true,submitSharedMetaDraft:async draft=>{calls.push(plain(draft));state.userColors={Alice:'#444444',Bob:'#555555'};return {ok:false};},saveUserSettings:async()=>{legacy.push(true);return {ok:false};},userColor:name=>state.userColors[name],boardStorage:{setItem:(...args)=>cache.push(args)},colorsKey:()=> 'colors',showWriteFailure:()=>{},syncUserUi:()=>{},render:()=>{}});
  await handler();assert.equal(calls.length,1);assert.deepEqual(calls[0].userColors,{Alice:'#333333',Bob:'#222222'});assert.deepEqual(state.userColors,{Alice:'#444444',Bob:'#555555'});assert.equal(input.value,'#444444');assert.deepEqual(legacy,[]);assert.deepEqual(cache,[]);
});
function install(formal){
  const form={dataset:{},addEventListener:(_,fn)=>{form.handler=fn;}};let prevented=0,legacy=0;
  const window=formal?{WorkBoardStorageV1:{readScope:()=>null}}:{};
  // Execute the exact registration entry and capture-handler prefix; the
  // omitted legacy network body is represented by a single boundary counter.
  const prefix=slice(registration,'(function installUserAddFixV155(){','  let pending=false;');
  const event=slice(registration,"  form.addEventListener('submit',async event=>{",'    const nameInput=');
  vm.runInNewContext(prefix+'  let pending=false;\n'+event+'    legacy();\n  },true);\n})();',{window,localStorage:{},document:{getElementById:()=>form},legacy:()=>{legacy++;}});
  return {form,window,submit:async()=>{await form.handler?.({preventDefault:()=>{prevented++;},stopImmediatePropagation:()=>{prevented++;},stopPropagation:()=>{prevented++;}});},counts:()=>[prevented,legacy]};
}
test('formal registration does not install the legacy capture handler',()=>{
  const f=install(true);assert.equal(f.form.handler,undefined);assert.equal(f.form.dataset.userAddFixV155,undefined);
});
test('an installed legacy capture handler yields to a later formal scope, including retired scope',async()=>{
  const f=install(false);f.window.WorkBoardStorageV1={readScope:()=>null};await f.submit();assert.deepEqual(f.counts(),[0,0]);
});
