import test from 'node:test';
import assert from 'node:assert/strict';
import * as model from '../security/formal-task-favorites-v1.mjs';
const scope={status:'bound',role:'viewer',uid:'alice',roomId:'room'};
const format='origin-favorites-import-v1';
const source=(ids=['a','b','gone'],overrides={})=>JSON.stringify({format,uid:'alice',roomId:'room',taskIds:ids,...overrides});
const visible=['a','b','c'];
const storage=()=>{const data=new Map();return {data,getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};};
const key=id=>'formal-task-favorite-v1:room:alice:'+id;
const review=(s,raw=source(),actor=scope,ids=visible)=>model.reviewFormalFavoriteImportV1(s,actor,ids,raw);
const apply=(s,raw,selected,actor=scope,ids=visible)=>model.applyFormalFavoriteImportV1(s,actor,ids,raw,selected);
test('review intersects the supplied package with current visible tasks and leaves all storage unchanged',()=>{
 const s=storage();s.data.set(key('b'),'1');s.data.set('system-task-favorites:room:other','["private"]');const before=[...s.data];
 assert.deepEqual(review(s,source(['a','b','a','gone'])),{status:'ready',candidates:['a'],existingCount:1,unavailableCount:0,missingCount:1});assert.deepEqual([...s.data],before);
});
test('foreign account, room, locked scope and invalid packages are rejected before any storage read',()=>{
 let reads=0;const s={getItem(){reads++;return null;}};
 for(const raw of [source(['a'],{uid:'bob'}),source(['a'],{roomId:'other'}),source(['a'],{extra:true}),source(['__proto__']),source([42]),source(['a/b']),'{',source(['a'],{format:'wrong'})])assert.equal(review(s,raw).status,'invalid');
 assert.equal(review(s,source(),{...scope,status:'locked'}).status,'invalid');assert.equal(reads,0);
});
test('only explicitly selected visible candidates are added; existing and unselected favorites stay unchanged',()=>{
 const s=storage();s.data.set(key('c'),'1');const raw=source();assert.deepEqual(apply(s,raw,['b']),{status:'applied',addedCount:1});assert.deepEqual([...s.data],[[key('c'),'1'],[key('b'),'1']]);
 assert.equal(apply(s,raw,['gone']).status,'conflict');assert.equal(apply(s,raw,['a','a']).status,'invalid');assert.equal(apply(s,raw,[]).status,'invalid');assert.equal(apply(s,raw,['b']).status,'conflict');
});
test('a current visible-list change or new favorite invalidates the selected baseline without other writes',()=>{
 const s=storage(),raw=source();assert.deepEqual(review(s,raw).candidates,['a','b']);s.data.set(key('b'),'1');
 assert.equal(apply(s,raw,['a','b']).status,'conflict');assert.equal(s.data.has(key('a')),false);assert.equal(apply(s,raw,['a'],scope,['b']).status,'conflict');
});
test('unknown existing values are excluded and never overwritten',()=>{
 const s=storage();s.data.set(key('a'),'unknown');assert.deepEqual(review(s),{status:'ready',candidates:['b'],existingCount:0,unavailableCount:1,missingCount:1});assert.equal(apply(s,source(),['a']).status,'conflict');assert.equal(s.data.get(key('a')),'unknown');
});
test('partial storage failure stops remaining writes and reports only confirmed additions',()=>{
 const s=storage();const set=s.setItem;s.setItem=(k,v)=>{if(k===key('b'))throw Error('quota');set(k,v);};
 assert.deepEqual(apply(s,source(['a','b','c']),['a','b','c']),{status:'incomplete',addedCount:1});assert.equal(s.data.get(key('a')),'1');assert.equal(s.data.has(key('b')),false);assert.equal(s.data.has(key('c')),false);
});
