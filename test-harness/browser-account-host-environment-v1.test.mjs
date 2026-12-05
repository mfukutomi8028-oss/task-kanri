import test from 'node:test';
import assert from 'node:assert/strict';
import {createBrowserAccountHostEnvironmentV1} from '../security/browser-account-host-environment-v1.mjs';
function fixture(){
  const window=new EventTarget(),document=new EventTarget(),timers=new Map();
  let next=0;
  Object.assign(window,{isSecureContext:true,location:{protocol:'https:'},localStorage:{},sessionStorage:{},
    navigator:{onLine:true,locks:{request:(name,options,run)=>run()}},crypto:{randomUUID:()=> '00000000-0000-4000-8000-000000000000'},
    setInterval:(fn,ms)=>{assert.equal(ms,5000);timers.set(++next,fn);return next;},clearInterval:id=>timers.delete(id)});
  Object.assign(document,{defaultView:window,hidden:false});
  return {window,document,timers,projectId:'task-kanri-example'};
}
test('requires HTTPS and Web Locks before producing adapters',()=>{
  const f=fixture();f.window.location.protocol='http:';
  assert.throws(()=>createBrowserAccountHostEnvironmentV1(f),/Secure browser/);
  f.window.location.protocol='https:';delete f.window.navigator.locks;
  assert.throws(()=>createBrowserAccountHostEnvironmentV1(f),/Secure browser/);
});
test('polls only when visible and cleans up all access listeners',()=>{
  const f=fixture(),a=createBrowserAccountHostEnvironmentV1(f);let calls=0;
  const stop=a.watchAccess({},()=>calls++);
  const tick=[...f.timers.values()][0];tick();assert.equal(calls,1);
  f.document.hidden=true;tick();f.window.dispatchEvent(new Event('focus'));assert.equal(calls,1);
  f.document.hidden=false;f.document.dispatchEvent(new Event('visibilitychange'));f.window.dispatchEvent(new Event('pageshow'));assert.equal(calls,3);
  stop();stop();tick();f.window.dispatchEvent(new Event('focus'));assert.equal(calls,3);assert.equal(f.timers.size,0);
});
test('connection hint is initialized and removed on disposal',()=>{
  const f=fixture(),a=createBrowserAccountHostEnvironmentV1(f),seen=[];
  const stop=a.watchConnection(v=>seen.push(v));f.window.navigator.onLine=false;
  f.window.dispatchEvent(new Event('offline'));stop();f.window.navigator.onLine=true;f.window.dispatchEvent(new Event('online'));
  assert.deepEqual(seen,[true,false]);
});
test('logout guard options share project scope and observe only relevant storage events',async()=>{
  const f=fixture(),a=createBrowserAccountHostEnvironmentV1(f),o=a.guardOptions;let changed=0,lock;
  f.window.navigator.locks.request=(name,opts,run)=>{lock=[name,opts.mode];return run();};
  assert.equal(o.scope,f.projectId);assert.equal(o.sharedStorage,f.window.localStorage);assert.equal(o.tabStorage,f.window.sessionStorage);
  assert.equal(await o.runExclusive(()=>42),42);assert.deepEqual(lock,['wb-formal-auth:'+f.projectId,'exclusive']);
  const stop=o.watchChanges(['key'],()=>changed++);
  const event=(storageArea,key)=>Object.assign(new Event('storage'),{storageArea,key});
  f.window.dispatchEvent(event(f.window.sessionStorage,'key'));f.window.dispatchEvent(event(f.window.localStorage,'other'));assert.equal(changed,0);
  f.window.dispatchEvent(event(f.window.localStorage,'key'));f.window.dispatchEvent(event(f.window.localStorage,null));stop();f.window.dispatchEvent(event(f.window.localStorage,'key'));assert.equal(changed,2);
});
