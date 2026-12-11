import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(process.env.APP_DELETE_SOURCE||new URL('../app.js',import.meta.url),'utf8');
// Exercise the exact entry prefix before either legacy path can run. No DOM,
// network, or existing full-script startup is required for this narrow check.
function entry(name,firstLegacyStatement,accountScope){
  const start=source.indexOf('async function '+name+'(');
  assert.ok(start>=0);const end=source.indexOf(firstLegacyStatement,start);
  assert.ok(end>start&&end-start<1000);
  const context=vm.createContext({accountScope});
  vm.runInContext(source.slice(start,end)+"throw Error('legacy-route-reached');\n}\nthis.entry="+name+';',context);
  return context.entry;
}
for(const [name,first,args] of [['deleteTaskV134','  const controller = beginDeleteController(id);',['a',{}]],['commitRecurringDelete','  const kind = selection.kind;',[{kind:'task'},'all']]]){
  test(name+' refuses formal legacy execution before touching any legacy state',async()=>{
    const result=await entry(name,first,{uid:'alice'})(...args);
    assert.deepEqual(JSON.parse(JSON.stringify(result)),{ok:false,error:'write-not-available',affectedPaths:[]});
  });
  test(name+' still reaches the original unsigned entry',async()=>{
    await assert.rejects(entry(name,first,null)(...args),/legacy-route-reached/);
  });
}
