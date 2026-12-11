import test from 'node:test';
import assert from 'node:assert/strict';
const model=await import('../security/formal-theme-v1.mjs').catch(e=>{if(e.code!=='ERR_MODULE_NOT_FOUND')throw e;return {};});
const scope={status:'bound',role:'viewer',uid:'alice',roomId:'room'};
const key='formal-theme-v1:room:alice';
const storage=()=>{const data=new Map();return {data,getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)};};
test('all 27 legacy theme IDs are selectable with their original groups',()=>{
  assert.deepEqual(model.formalThemeGroupsV1.map(g=>[g.id,g.themes.map(t=>t.id)]),[
    ['light',['default','sky','lavender','mint','rose','peach','amber','slate']],
    ['pure',['pure-blue','pure-red','pure-green','pure-yellow','pure-orange','pure-purple','pure-cyan','pure-pink']],
    ['pastel',['pastel-blue','pastel-lilac','pastel-mint','pastel-rose','pastel-peach','pastel-lemon']],
    ['dark',['night-navy','night-charcoal','night-forest','night-plum','night-mocha']]
  ]);
  assert.equal(model.validFormalThemeV1('night-navy'),true);assert.equal(model.validFormalThemeV1('constructor'),false);
});
test('default read does not access legacy display-name keys; chosen preference is room and account specific',()=>{
  const s=storage();s.data.set('workBoardColorThemeV329:room:Alice','rose');
  assert.deepEqual(model.readFormalThemeV1(s,scope),{status:'ok',theme:'default',stored:null});
  assert.deepEqual(model.setFormalThemeV1(s,scope,null,'night-forest'),{status:'ok',theme:'night-forest',stored:'night-forest'});
  assert.equal(s.data.get(key),'night-forest');assert.equal(s.data.get('workBoardColorThemeV329:room:Alice'),'rose');
  assert.equal(model.readFormalThemeV1(s,{...scope,uid:'bob'}).theme,'default');assert.equal(model.readFormalThemeV1(s,{...scope,roomId:'other'}).theme,'default');
});
test('unbound and malformed scopes cannot read or write theme settings',()=>{
  let accesses=0;const s={getItem(){accesses++;return null;},setItem(){accesses++;}};
  for(const actor of [{...scope,status:'checking'},{...scope,uid:'__proto__'},{...scope,roomId:'a:b'},{...scope,role:'unknown'}]){
    assert.equal(model.readFormalThemeV1(s,actor).status,'invalid');assert.equal(model.setFormalThemeV1(s,actor,null,'rose').status,'invalid');
  }
  assert.equal(accesses,0);
});
test('stale selection is rejected and an explicit default is remembered',()=>{
  const s=storage();assert.equal(model.setFormalThemeV1(s,scope,null,'rose').status,'ok');
  assert.equal(model.setFormalThemeV1(s,scope,null,'mint').status,'conflict');assert.equal(s.data.get(key),'rose');
  assert.deepEqual(model.setFormalThemeV1(s,scope,'rose','default'),{status:'ok',theme:'default',stored:'default'});
});
test('unknown stored values, invalid choices and failed readback are not overwritten or reported saved',()=>{
  const s=storage();s.data.set(key,'future-theme');assert.equal(model.readFormalThemeV1(s,scope).status,'unavailable');
  assert.equal(model.setFormalThemeV1(s,scope,null,'mint').status,'unavailable');assert.equal(s.data.get(key),'future-theme');
  s.data.delete(key);assert.equal(model.setFormalThemeV1(s,scope,null,'invalid').status,'invalid');s.setItem=()=>{};assert.equal(model.setFormalThemeV1(s,scope,null,'mint').status,'unavailable');assert.equal(model.readFormalThemeV1(null,scope).status,'unavailable');
});
test('presentation defaults to neutral when scope is not bound or theme unavailable',()=>{
  assert.equal(model.formalThemeAttributeV1(scope,{status:'ok',theme:'night-navy'}),'night-navy');
  assert.equal(model.formalThemeAttributeV1(scope,{status:'ok',theme:'default'}),null);
  assert.equal(model.formalThemeAttributeV1({...scope,status:'checking'},{status:'ok',theme:'night-navy'}),null);
  assert.equal(model.formalThemeAttributeV1(scope,{status:'unavailable',theme:'night-navy'}),null);
  assert.equal(model.formalThemeAttributeV1(scope,{status:'ok',theme:'arbitrary'}),null);
});
