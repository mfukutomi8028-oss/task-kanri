import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(process.env.INBOX_OBSERVER_SOURCE||new URL('../inbox-events-v183.js',import.meta.url),'utf8');
const marker='  let previous=null,pollTimer=0,flushPromise=null,remoteReady=false;';
const end=source.indexOf(marker);assert.ok(end>0);
const prefix=source.slice(0,end);
function run(storage,workflow={}){
  const window={WorkBoardStorageV1:storage,WorkBoardWorkflowV152:workflow};
  vm.runInNewContext(prefix+"  throw Error('legacy-observer-reached');\n})();",{window});
}
test('formal storage blocks the old inbox observer before accessing global queue or timers',()=>{assert.doesNotThrow(()=>run({readScope:()=>({uid:'alice'})}));});
test('even retired formal storage must not fall back to the legacy observer',()=>{assert.doesNotThrow(()=>run({readScope:()=>null}));});
test('unsigned board still enters its original notification observer',()=>{assert.throws(()=>run(undefined),/legacy-observer-reached/);});
