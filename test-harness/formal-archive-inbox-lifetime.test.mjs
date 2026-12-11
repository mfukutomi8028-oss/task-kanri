import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import assert from 'node:assert/strict';
import {test} from 'node:test';

function setup(kind,formal=true){
  const archive=kind==='archive';
  const source=readFileSync(new URL(archive?'../archive-ui-v182.js':'../inbox-ui-v183.js',import.meta.url),'utf8');
  const take=(start,end)=>{const a=source.indexOf(start),b=end?source.indexOf(end,a+1):source.length;assert.ok(a>=0&&b>a);return source.slice(a,b)};
  const fragments=[take('  const W=','  const esc='),take('  function openTask(','  function removeLegacyNav('),archive?take('  function openModal(','  function renderModal('):take('  function openDrawer(','  function formatAge('),take(archive?'  async function autoArchive(':'  function renderAll(')];
  let current=true,visible=false,clicks=0,renders=0,writes=0,focuses=0,id=0;
  const window=new EventTarget(),document=new EventTarget(),status=new EventTarget(),frames=new Map(),timers=new Map(),intervals=new Map(),observers=[];
  const classes=new Set();document.body={classList:{add:s=>classes.add(s),remove:s=>classes.delete(s)}};
  const shell={hidden:true,removed:false,remove(){this.removed=true},querySelector(){return {focus(){focuses++}}}};
  const contextNode={hidden:true,removed:false,remove(){this.removed=true}};
  const sensitiveNode={removed:false,remove(){this.removed=true}};
  const background={inert:false};
  document.getElementById=k=>k==='statusFilter'?status:['mainContent','detailBody','todayView'].includes(k)?{}:null;
  document.querySelector=s=>visible&&s.startsWith('[data-task-id=')?{click(){clicks++}}:null;
  document.querySelectorAll=()=>[sensitiveNode];
  window.WorkBoardWorkflowV152={scopeCurrent:()=>current,taskMap:()=>new Map([['a',{id:'a',completedAt:Date.now()-100*86400000}]]),isCompleted:()=>true,archiveTask:async()=>{writes++;return {ok:true}},unreadCount:()=>1};
  if(formal)window.WorkBoardStorageV1={readScope:()=>current?{}:null};
  class Observer{constructor(fn){this.fn=fn;this.disconnected=false;observers.push(this)}observe(){}disconnect(){this.disconnected=true}}
  const add=(map,fn,delay)=>{const key=++id;map.set(key,{fn,delay});return key};
  const stubs=`
    const esc=String,detailId=()=>'';
    function removeLegacyNav(){}
    function ensureContext(){context=contextNode}
    function ensureModal(){modal=shell}
    function patchVisibility(){rendered()}
    function patchDetail(){}
    function archivedIds(){return []}
    function isCompletedTaskContext(){return true}
    function renderModal(){rendered()}
    function ensureDrawer(){drawer=shell}
    function patchTodayActivity(){rendered()}
    function patchMentions(){}
    function renderDrawer(){rendered()}
    function syncInboxBackground(){background.inert=true;inboxInertRoots.add(background)}
    function handleInboxKeydown(){}
    function handleInboxFocus(){}
    function focusInboxStart(){}
    function nativeDialogOpen(){return false}
    function canFocusInboxNode(){return false}
  `;
  const tail=fragments[3],end=tail.lastIndexOf('})();');
  runInNewContext('(function(){\n'+fragments.slice(0,3).join('\n')+stubs+tail.slice(0,end)+'window.__test={openTask,open:'+ (archive?'openModal,autoArchive':'openDrawer')+'};\n'+tail.slice(end),{window,document,Event,HTMLElement:class{},CSS:{escape:String},MutationObserver:Observer,shell,contextNode,background,rendered:()=>renders++,setTimeout:(fn,delay)=>add(timers,fn,delay),clearTimeout:k=>timers.delete(k),setInterval:(fn,delay)=>add(intervals,fn,delay),clearInterval:k=>intervals.delete(k),requestAnimationFrame:fn=>add(frames,fn),cancelAnimationFrame:k=>frames.delete(k)});
  return {window,document,status,frames,timers,intervals,observers,shell,contextNode,sensitiveNode,background,classes,handlers:window.__test,expire(){current=false},retire(){current=false;window.dispatchEvent(new Event('workboard:account-retired'))},showTask(){visible=true},get clicks(){return clicks},get renders(){return renders},get writes(){return writes},get focuses(){return focuses}};
}
test('formal archive preview does not schedule or execute legacy automatic mutations',async()=>{const x=setup('archive');assert.equal(x.timers.size,0);assert.equal(x.intervals.size,0);await x.handlers.autoArchive();assert.equal(x.writes,0)});
test('archive retirement removes its modal and stops queued rendering and delayed focus',()=>{const x=setup('archive');x.handlers.open();const focus=[...x.timers.values()].find(t=>t.delay===0);x.window.dispatchEvent(new Event('workflow-v152-update'));const [{fn}]=x.frames.values();x.retire();assert.equal(x.shell.removed,true);assert.equal(x.contextNode.removed,true);assert.equal(x.frames.size,0);assert.equal(x.timers.size,0);assert.ok(x.observers.every(o=>o.disconnected));const renders=x.renders;fn();focus.fn();assert.equal(x.renders,renders);assert.equal(x.focuses,0);x.status.dispatchEvent(new Event('change'));assert.equal(x.frames.size,0)});
test('archive delayed navigation cannot click after scope loss before retirement event',()=>{const x=setup('archive');x.handlers.openTask('a');const nav=[...x.timers.values()].find(t=>t.delay===140);x.expire();x.showTask();nav.fn();assert.equal(x.clicks,0)});
test('inbox retirement removes its drawer, releases owned inert roots, and rejects reopening',()=>{const x=setup('inbox');assert.equal(x.window.WorkBoardInboxUiV317.open(),true);assert.equal(x.background.inert,true);x.window.dispatchEvent(new Event('workflow-v152-update'));const [{fn}]=x.frames.values();x.retire();assert.equal(x.background.inert,false);assert.equal(x.shell.removed,true);assert.equal(x.sensitiveNode.removed,true);assert.equal(x.classes.has('workflow-drawer-open-v152'),false);assert.equal(x.frames.size,0);assert.ok(x.observers.every(o=>o.disconnected));const n=x.renders;fn();assert.equal(x.renders,n);assert.equal(x.window.WorkBoardInboxUiV317.open(),false)});
test('inbox delayed navigation cannot click after scope loss before retirement event',()=>{const x=setup('inbox');x.handlers.openTask('a');const nav=[...x.timers.values()].find(t=>t.delay===140);x.expire();x.showTask();nav.fn();assert.equal(x.clicks,0)});
test('unsigned archive keeps existing automatic schedule and mutation',async()=>{const x=setup('archive',false);assert.equal(x.timers.size,1);assert.equal(x.intervals.size,1);await x.handlers.autoArchive();assert.equal(x.writes,1)});
test('unsigned inbox remains available on ordinary updates',()=>{const x=setup('inbox',false);assert.equal(x.window.WorkBoardInboxUiV317.open(),true);x.window.dispatchEvent(new Event('workflow-v152-update'));assert.equal(x.frames.size,1);x.window.WorkBoardInboxUiV317.close();assert.equal(x.background.inert,false)});
