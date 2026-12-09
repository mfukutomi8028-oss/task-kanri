import test from 'node:test';
import assert from 'node:assert/strict';
const model=await import('../security/formal-task-layout-v1.mjs').catch(error=>{if(error.code!=='ERR_MODULE_NOT_FOUND')throw error;return {};});
const scope={status:'bound',role:'viewer',uid:'alice',roomId:'room'};
const key='formal-task-layout-v1:room:alice',legacy='system-task-layout:room';
const storage=()=>{const data=new Map();return {data,getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)};};
const rows=[{id:'a',lifecycleStatus:'\u5bfe\u5fdc\u4e2d'},{id:'b',lifecycleStatus:'\u672a\u7740\u624b'},{id:'c',lifecycleStatus:'\u5bfe\u5fdc\u4e2d'},{id:'d',customLifecycleStatus:'\u5be9\u67fb'},{id:'e',lifecycleStatus:'\u5b8c\u4e86'},{id:'f'},{id:'g',readOnlyStatus:'\u65e7\u72b6\u614b'},{id:'reserved',lifecycleStatus:'\u672a\u7740\u624b'}];
test('status board groups only selected active cards, retains their supplied sort order, and keeps unknown status separate',()=>{
  const before=structuredClone(rows);
  const result=model.groupFormalTaskLayoutV1(rows,['c','b','a','d','e','f','g']);
  assert.deepEqual(result.map(g=>[g.label,g.ids]),[['\u672a\u7740\u624b',['b']],['\u5bfe\u5fdc\u4e2d',['c','a']],['\u65e7\u72b6\u614b',['g']],['\u5be9\u67fb',['d']],['\u5b8c\u4e86',['e']],['\u72b6\u614b\u672a\u78ba\u8a8d',['f']]]);
  assert.equal(new Set(result.map(g=>g.key)).size,result.length);assert.deepEqual(rows,before);
});
test('unknown, duplicate, or malformed card IDs cannot produce an incomplete board plan',()=>{
  assert.deepEqual(model.groupFormalTaskLayoutV1(rows,[]),[]);
  for(const ids of [['missing'],['a','a'],['a/b'],[null]])assert.equal(model.groupFormalTaskLayoutV1(rows,ids),null);
  assert.equal(model.groupFormalTaskLayoutV1([...rows,rows[0]],['a']),null);
});
test('ambiguous status evidence is displayed as unconfirmed rather than guessed',()=>{
  const result=model.groupFormalTaskLayoutV1([{id:'x',lifecycleStatus:'\u5b8c\u4e86',customLifecycleStatus:'other'},{id:'y',readOnlyStatus:'bad\nstatus'}],['x','y']);
  assert.deepEqual(result.map(g=>[g.label,g.ids]),[['\u72b6\u614b\u672a\u78ba\u8a8d',['x','y']]]);
});
test('new layout is isolated by bound account and room and never reads the old room-wide key automatically',()=>{
  const s=storage();s.data.set(legacy,'board');assert.deepEqual(model.readFormalTaskLayoutV1(s,scope),{status:'ok',mode:'list',stored:null});
  assert.deepEqual(model.setFormalTaskLayoutV1(s,scope,null,'board'),{status:'ok',mode:'board',stored:'board'});
  assert.equal(s.data.get(key),'board');assert.equal(model.readFormalTaskLayoutV1(s,{...scope,uid:'bob'}).mode,'list');assert.equal(model.readFormalTaskLayoutV1(s,{...scope,roomId:'other'}).mode,'list');
  assert.equal(model.readFormalTaskLayoutV1(s,{...scope,status:'locked'}).status,'invalid');assert.equal(s.data.get(legacy),'board');
});
test('explicit legacy import never overwrites an existing value or imports an unsupported timeline',()=>{
  const s=storage();s.data.set(legacy,'timeline');assert.deepEqual(model.reviewLegacyTaskLayoutV1(s,scope),{status:'unsupported'});assert.equal(model.importLegacyTaskLayoutV1(s,scope,'timeline').status,'invalid');assert.equal(s.data.has(key),false);
  s.data.set(legacy,'board');assert.deepEqual(model.reviewLegacyTaskLayoutV1(s,scope),{status:'available',mode:'board'});s.data.set(legacy,'list');assert.equal(model.importLegacyTaskLayoutV1(s,scope,'board').status,'conflict');
  assert.deepEqual(model.importLegacyTaskLayoutV1(s,scope,'list'),{status:'ok',mode:'list',stored:'list'});assert.equal(model.reviewLegacyTaskLayoutV1(s,scope).status,'existing');assert.equal(model.importLegacyTaskLayoutV1(s,scope,'board').status,'conflict');assert.equal(s.data.get(legacy),'list');
});
test('stale, unavailable, and unknown preferences cannot claim successful saving',()=>{
  const s=storage();s.data.set(key,'unknown');assert.equal(model.setFormalTaskLayoutV1(s,scope,null,'board').status,'unavailable');assert.equal(s.data.get(key),'unknown');s.data.delete(key);
  assert.equal(model.setFormalTaskLayoutV1(s,scope,null,'board').status,'ok');assert.equal(model.setFormalTaskLayoutV1(s,scope,null,'list').status,'conflict');assert.equal(s.data.get(key),'board');
  s.setItem=()=>{};assert.equal(model.setFormalTaskLayoutV1(s,scope,'board','list').status,'unavailable');assert.equal(model.readFormalTaskLayoutV1(null,scope).status,'unavailable');
});
