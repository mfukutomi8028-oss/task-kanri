import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(process.env.SCHEDULE_SOURCE||new URL('../app.js',import.meta.url),'utf8');
const manifest=readFileSync(process.env.MANIFEST_SOURCE||new URL('../release-manifest.js',import.meta.url),'utf8');
const start=source.indexOf('function clearScheduleReminderTimer()');
const end=source.indexOf('function scheduleCard(',start);
// The fallback EOF is only for an exact locally extracted source excerpt.
assert.ok(start>=0);const code=source.slice(start,end<0?undefined:end);
const mstart=manifest.indexOf('  function retire() {');const mend=manifest.indexOf('})();',mstart);
assert.ok(mstart>=0);const retirement=manifest.slice(mstart,mend<0?undefined:mend);
function fixture({formal=true,notification=true}={}){
  let active=true,clock=Date.now(),seq=0,permission;
  const schedule={id:'demo',title:'Synthetic appointment',startAt:new Date(clock+300000).toISOString(),endAt:new Date(clock+600000).toISOString()};
  const timers=new Map(),shown=[],opened=[],toasts=[],writes=[],events=[];
  const setTimeout=(fn,delay)=>{timers.set(++seq,{fn,delay});return seq;},clearTimeout=id=>timers.delete(id);
  const window=new EventTarget(),document=new EventTarget();
  Object.assign(window,{focus:()=>events.push('focus'),clearTimeout});
  Object.assign(document,{hidden:false,title:'Board',head:{appendChild(){}},getElementById:()=>null});
  class Notification extends EventTarget{
    static permission='granted';static requestPermission(){return new Promise(resolve=>{permission=resolve;});}
    constructor(title,options){super();this.title=title;this.options=options;this.closed=false;shown.push(this);}
    close(){this.closed=true;this.dispatchEvent(new Event('close'));this.onclose?.();}
  }
  if(notification)window.Notification=Notification;
  const state={schedules:[schedule],scheduleReminderTimer:0};let cache=null;
  const boardStorage={getItem:()=>active?cache:null,setItem:(_key,v)=>{if(!active&&formal)throw Error('retired storage');cache=v;writes.push(v);}};
  const ctx=vm.createContext({window,document,state,Notification,Event,Date,accountScope:formal?{uid:'demo'}:null,boardScopeCurrent:()=>!formal||active,boardStorage,scheduleReminderSeenKey:()=> 'seen',isCurrentUserOrGroupAssignee:()=>true,setTimeout,clearTimeout,formatScheduleTime:()=> '00:00',openScheduleDialog:s=>opened.push(s.id),toast:s=>toasts.push(s),render:()=>events.push('render')});
  vm.runInContext(code+'\n'+`let retired=false,scopedDisplayKey='scope',stallTimer=0;const root={classList:{add(){}},dataset:{}},bootClass='boot',guardStyle={};\n`+retirement+'\nthis.api={startScheduleReminderWatcher,syncScheduleReminderWatcher,fireScheduleReminder,requestScheduleNotificationPermission,retire};',ctx);
  return {api:ctx.api,window,document,state,timers,shown,opened,toasts,writes,events,schedule,invalidate(){active=false;},retire(){active=false;ctx.api.retire();},grant(){permission('granted');}};
}
test('retired account before initial callback cannot emit or save a schedule reminder',()=>{
  const f=fixture();f.api.startScheduleReminderWatcher();const callback=[...f.timers.values()][0].fn;f.invalidate();
  assert.doesNotThrow(()=>callback());assert.equal(f.shown.length,0);assert.equal(f.writes.length,0);assert.equal(f.document.title,'Board');
});
test('document retirement closes existing reminder and restores title, cancels timers and disables stale focus',()=>{
  const f=fixture();f.api.startScheduleReminderWatcher();f.api.syncScheduleReminderWatcher();assert.equal(f.shown.length,1);assert.notEqual(f.document.title,'Board');
  f.retire();assert.equal(f.shown[0].closed,true);assert.equal(f.document.title,'Board');assert.equal(f.timers.size,0);
  f.window.dispatchEvent(new Event('focus'));f.window.dispatchEvent(new Event('pageshow'));f.document.dispatchEvent(new Event('visibilitychange'));assert.equal(f.shown.length,1);assert.equal(f.timers.size,0);
});
test('late click after authentication lifetime changes cannot reopen an old schedule',()=>{
  const f=fixture();f.api.startScheduleReminderWatcher();f.api.syncScheduleReminderWatcher();const click=f.shown[0].onclick;f.invalidate();click();
  assert.deepEqual(f.opened,[]);assert.deepEqual(f.events,[]);assert.equal(f.shown[0].closed,true);
});
test('notification permission resolution after retirement has no old-session UI or notification side effect',async()=>{
  const f=fixture();const pending=f.api.requestScheduleNotificationPermission();f.invalidate();f.grant();await pending;
  assert.deepEqual(f.toasts,[]);assert.deepEqual(f.events,[]);assert.equal(f.shown.length,0);assert.equal(f.writes.length,0);
});
test('direct reminder invoked with an expired scope cannot show toast or expose a schedule in the tab title',()=>{
  const f=fixture({notification:false});f.invalidate();f.api.fireScheduleReminder(f.schedule);assert.deepEqual(f.toasts,[]);assert.equal(f.document.title,'Board');
});
test('unsigned reminder behavior remains available with one seen record and clickable notification',()=>{
  const f=fixture({formal:false});f.api.startScheduleReminderWatcher();f.api.syncScheduleReminderWatcher();f.api.syncScheduleReminderWatcher();assert.equal(f.shown.length,1);assert.equal(f.writes.length,1);f.shown[0].onclick();assert.deepEqual(f.opened,['demo']);assert.equal(f.shown[0].closed,true);
});
