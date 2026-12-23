import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import assert from 'node:assert/strict';
import {test} from 'node:test';

const source=readFileSync(new URL('../reminders-v152.js',import.meta.url),'utf8');
function setup({formal=true,due=true,completed=false,write}={}){
  let current=true,taskVisible=false,clicks=0,nextId=0;
  const window=new EventTarget(),document=new EventTarget();
  const timers=new Map(),frames=new Map(),observers=[],notices=[],messages=[];
  const task={id:'a',title:'synthetic task',status:completed?'done':'open'};
  const item={at:Date.now()+(due?-1000:60000),note:'synthetic note'};
  const roots={mainContent:{},detailBody:{classList:{contains:()=>true}}};
  document.hidden=false;
  document.getElementById=id=>roots[id]||null;
  document.querySelector=selector=>taskVisible&&selector.startsWith('[data-task-id=')?{click(){clicks++}}:null;
  const removed=[];
  document.querySelectorAll=()=>[{remove(){removed.push(true)}}];
  const W={currentUser:()=>current?'alice':'',scopeCurrent:()=>current,taskMap:()=>new Map([[task.id,task]]),
    isCompleted:t=>t.status==='done',remindersFor:()=>({a:item}),reminderFor:()=>item,
    writeReminder:write|| (async()=>({ok:false})),notify:message=>messages.push(message)};
  window.WorkBoardWorkflowV152=W;
  if(formal)window.WorkBoardStorageV1={readScope:()=>current?{}:null};
  class Notice{static permission='granted';constructor(title,options){this.title=title;this.options=options;this.closed=false;notices.push(this)}close(){this.closed=true;this.onclose?.()}}
  window.Notification=Notice;
  class Observer{constructor(callback){this.callback=callback;this.disconnected=false;observers.push(this)}observe(){}disconnect(){this.disconnected=true}}
  const add=(map,fn,delay)=>{const id=++nextId;map.set(id,{fn,delay});return id};
  const env={window,document,Notification:Notice,MutationObserver:Observer,Event,CSS:{escape:String},console,
    setTimeout:(fn,delay)=>add(timers,fn,delay),clearTimeout:id=>timers.delete(id),
    requestAnimationFrame:fn=>add(frames,fn),cancelAnimationFrame:id=>frames.delete(id)};
  // Test access only: run the real script and expose existing private handlers.
  const end=source.lastIndexOf('})();');assert.ok(end>0);
  runInNewContext(source.slice(0,end)+'window.__test={openTask,clearOne};\n'+source.slice(end),env);
  return {window,document,timers,frames,observers,notices,messages,removed,item,
    expire(){current=false},retire(){current=false;window.dispatchEvent(new Event('workboard:account-retired'))},
    showTask(){taskVisible=true},get clicks(){return clicks},handlers:window.__test};
}

test('active formal reminder delivers once and retains one boundary timer',()=>{
  const x=setup();assert.equal(x.notices.length,1);assert.equal(x.messages.length,1);
  assert.equal(x.timers.size,1);x.window.dispatchEvent(new Event('focus'));
  assert.equal(x.frames.size,1);const [{fn}]=x.frames.values();x.frames.clear();fn();
  assert.equal(x.notices.length,1);assert.equal(x.timers.size,1);
});
test('formal retirement closes notices and releases queued work and observers',()=>{
  const x=setup();x.window.dispatchEvent(new Event('focus'));x.retire();
  assert.equal(x.notices[0].closed,true);assert.equal(x.timers.size,0);assert.equal(x.frames.size,0);
  assert.ok(x.observers.length>0&&x.observers.every(o=>o.disconnected));
  assert.ok(x.removed.length>0);x.window.dispatchEvent(new Event('pageshow'));
  x.document.dispatchEvent(new Event('visibilitychange'));assert.equal(x.frames.size,0);
});
test('scope loss before retirement event prevents late reminder wakeup from rearming or notifying',()=>{
  const x=setup({due:false});const [{fn}]=x.timers.values();x.timers.clear();x.item.at=Date.now()-1;
  x.expire();fn();assert.equal(x.notices.length,0);assert.equal(x.timers.size,0);
});
test('retired navigation callback cannot click a task even if already queued',()=>{
  const x=setup({due:false});x.handlers.openTask('a');const nav=[...x.timers.values()].find(t=>t.delay===120);assert.ok(nav);
  x.retire();x.showTask();nav.fn();assert.equal(x.clicks,0);assert.equal(x.timers.size,0);
});
test('retirement during acknowledgement suppresses late success and rendering',async()=>{
  let finish;const x=setup({due:false,write:()=>new Promise(resolve=>{finish=resolve})});
  const button={textContent:'Confirm',disabled:false};const pending=x.handlers.clearOne('a',button,x.item);
  assert.equal(button.disabled,true);x.retire();finish({ok:true});await pending;
  assert.equal(x.messages.length,0);assert.equal(x.frames.size,0);
});
test('unsigned mode preserves existing reminder delivery and wakeup ownership',()=>{
  const x=setup({formal:false});x.retire();assert.equal(x.notices[0].closed,false);
  assert.equal(x.timers.size,1);x.window.dispatchEvent(new Event('focus'));assert.equal(x.frames.size,1);
});
test('automatic completed clearing is quiet, stops after a refusal and waits out an unavailable connection',async()=>{
  for(const [error,expected] of [['permission-denied',1],['write-not-available',3]]){
    const calls=[],x=setup({completed:true,due:false,write:async(...args)=>{calls.push(args);return {ok:false,error}}});
    for(let i=0;i<2;i++){
      await new Promise(setImmediate);x.window.dispatchEvent(new Event('focus'));
      const [{fn}]=x.frames.values();x.frames.clear();fn();
    }
    await new Promise(setImmediate);
    assert.equal(calls.length,expected,error);assert.equal(calls[0][4].silent,true);assert.deepEqual(x.messages,[]);
  }
});
