import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(process.env.ORIGIN_VIEW_SOURCE||new URL('../origin-modern-v372.js',import.meta.url),'utf8');
const start=source.indexOf("let taskLayoutMode='list',");
const end=source.indexOf('function renderTasks(){',start);
assert.ok(start>=0);
const code=source.slice(start,end<0?source.length:end);
const plain=v=>JSON.parse(JSON.stringify(v));
const scope=uid=>Object.freeze({roomId:'room-a',displayName:'Alice',uid,status:'bound',role:'viewer'});
const pref=(layout,group='deadline')=>({taskLayout:layout,taskGrouping:group,columnSort:{key:'due',direction:'asc',secondaryKey:'priority',secondaryDirection:'asc'},updatedAt:10});
const settle=async()=>{for(let i=0;i<12;i++)await Promise.resolve();};
function fixture({ready=true}={}){
 let active=scope('uid-a'),seq=0;const timers=new Map(),calls=[],notices=[],stages=[];
 const storage={readScope:()=>active};
 const window={WorkBoardStorageV1:storage};
 const ctx=vm.createContext({window,snapshot:{roomId:'room-a',currentUser:'Alice'},ORIGIN_SORT_FIELDS:['due','priority','updated','assignee','title'].map(k=>[k,k]),busy:false,taskGrouping:'deadline',taskSortMode:'due',taskSortDirection:'asc',taskSortSecondary:'priority',taskSecondaryDirection:'asc',console:{warn(){}},$:()=>null,notify:x=>notices.push(x),setTimeout:fn=>{timers.set(++seq,fn);return seq;},clearTimeout:id=>timers.delete(id)});
 function writer(owner,view,readyNow){
  const w={ready:readyNow,workflow:{savedViews:{['origin-'+owner.uid]:view}},scopeCurrent:()=>active===owner,userKey:()=>owner.uid,dependencyStateReady:()=>w.ready,stageSavedView:(...args)=>{stages.push(plain(args));return false;},writeSavedView:(...args)=>{calls.push({uid:owner.uid,args:plain(args)});return w.reply?w.reply():Promise.resolve({ok:true});}};
  return w;
 }
 window.WorkBoardWorkflowV152=writer(active,pref('board','status'),ready);
 vm.runInContext(code+`\nthis.api={restore:restoreOriginTaskView,queue:queueOriginTaskViewSave,view:originCurrentTaskView,state:originTaskViewSaveState,choose(layout){taskLayoutMode=layout;taskGrouping=layout==='board'?'status':'deadline';queueOriginTaskViewSave();}};`,ctx);
 const api=ctx.api;api.restore();
 return {api,ctx,calls,notices,stages,timers,get writer(){return window.WorkBoardWorkflowV152;},switchTo(uid,{ready=true,view=pref('list')}={}){active=scope(uid);window.WorkBoardWorkflowV152=writer(active,view,ready);api.restore();},retire(){active=null;api.restore();},runTimers(){const old=[...timers.values()];timers.clear();for(const fn of old)fn();}};
}
test('queued view is retired when a different UID has the same display name',async()=>{
 const f=fixture();f.ctx.busy=true;f.api.choose('timeline');assert.equal(f.timers.size,1);
 f.switchTo('uid-b');f.ctx.busy=false;f.runTimers();await settle();
 assert.equal(f.calls.length,0);assert.equal(f.api.view().taskLayout,'list');assert.equal(f.api.state().key,'saved');assert.equal(f.timers.size,0);
});
test('an old in-flight conflict cannot retry or publish failure after account replacement',async()=>{
 const f=fixture();let resolve;f.writer.reply=()=>new Promise(r=>{resolve=r;});f.api.choose('timeline');assert.equal(f.calls.length,1);
 f.switchTo('uid-b');resolve({ok:false,conflict:true});await settle();
 assert.equal(f.calls.length,1);assert.equal(f.notices.length,0);assert.equal(f.api.state().key,'saved');
});
test('new owner may save independently while previous request is unresolved',async()=>{
 const f=fixture();let resolve;f.writer.reply=()=>new Promise(r=>{resolve=r;});f.api.choose('timeline');f.switchTo('uid-b');
 let resolveNew;f.writer.reply=()=>new Promise(r=>{resolveNew=r;});f.api.choose('board');assert.equal(f.calls.length,2);assert.equal(f.calls[1].args[0],'origin-uid-b');
 resolve({ok:false,conflict:true});await settle();assert.equal(f.api.state().key,'saving');assert.equal(f.calls.length,2);
 resolveNew({ok:true});await settle();assert.equal(f.api.state().key,'saved');
});
test('new account loading state clears old presentation and then restores its own choice',()=>{
 const f=fixture();assert.equal(f.api.view().taskLayout,'board');f.switchTo('uid-b',{ready:false,view:pref('timeline')});assert.equal(f.api.view().taskLayout,'list');
 f.writer.ready=true;f.api.restore();assert.equal(f.api.view().taskLayout,'timeline');
});
test('an explicit queued choice retains its captured values until the owner is ready',async()=>{
 const f=fixture({ready:false});f.api.choose('timeline');f.writer.ready=true;f.api.restore();f.runTimers();await settle();
 assert.equal(f.calls.length,1);assert.equal(f.calls[0].args[1].taskLayout,'timeline');assert.equal(f.api.view().taskLayout,'timeline');
});
test('same UID with a replacement session cannot replay old queued choice',async()=>{
 const f=fixture();f.ctx.busy=true;f.api.choose('timeline');f.switchTo('uid-a');f.ctx.busy=false;f.runTimers();await settle();assert.equal(f.calls.length,0);assert.equal(f.api.view().taskLayout,'list');
});
test('current owner queues the latest explicit choice without additional storage owner',async()=>{
 const f=fixture();f.ctx.busy=true;f.api.choose('timeline');f.api.choose('list');f.ctx.busy=false;f.runTimers();await settle();assert.equal(f.calls.length,1);assert.equal(f.calls[0].args[1].taskLayout,'list');assert.equal(f.stages.length,0);assert.equal(f.api.state().key,'saved');
});
