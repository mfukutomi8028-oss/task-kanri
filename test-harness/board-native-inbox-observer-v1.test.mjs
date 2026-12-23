import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../inbox-events-v183.js',import.meta.url),'utf8');
const plain=value=>JSON.parse(JSON.stringify(value));
const day=86400000,now=Date.now(),recent=now-3600000;
const history=(id,author,text,createdAt=recent)=>({id,author,text,createdAt});
const comment=(id,author,text,extra={})=>({id,author,text,createdAt:recent,...extra});
const task=(id,extra={})=>({id,title:'件名'+id,assignee:'Alice',status:'未着手',revision:2,updatedAt:recent,history:[],comments:[],...extra});

// Runs the complete script. Any legacy entry point throws in formal mode.
function formal(initial,{inbox={},answer=()=>({ok:true})}={}){
  const listeners=new Map(),timers=[],writes=[],state={tasks:initial,inbox:{...inbox},ready:'ready',scope:true};
  const legacy=name=>()=>{throw Error('legacy '+name+' used');};
  const window={WorkBoardStorageV1:{readScope:()=>({uid:'alice'})},addEventListener:(name,fn)=>listeners.set(name,fn),removeEventListener:(name,fn)=>{if(listeners.get(name)===fn)listeners.delete(name);}};
  window.WorkBoardWorkflowV152={ROOM_ID:'room-a',ensureRemote:legacy('remote'),taskMap:legacy('map'),scopeCurrent:()=>state.scope,currentUser:()=>'Alice',
    users:()=>['Alice','Bob','Carol'],get v152State(){return state.ready;},tasks:()=>plain(state.tasks),inboxFor:()=>state.inbox,
    async writeInboxEvent(recipient,id,event){assert.equal(recipient,'Alice','only the own inbox may be written');const result=answer(id,event);writes.push([id,plain(event)]);if(result.ok)state.inbox[id]={...plain(event),readAt:0};return result;}};
  const localStorage=new Proxy({},{get(){throw Error('room-wide queue used');}});
  vm.runInNewContext(source,{window,localStorage,console,Date,setInterval:legacy('polling'),clearTimeout:()=>{timers.length=0;},setTimeout:fn=>timers.push(fn)});
  const settle=async()=>{while(timers.length){timers.shift()();for(let i=0;i<60;i++)await null;await new Promise(setImmediate);}};
  return {state,writes,listeners,async receive(tasks){if(tasks)state.tasks=tasks;listeners.get('workboard:tasks-received')?.();await settle();return writes.splice(0);},
    async emit(name){listeners.get(name)?.();await settle();return writes.splice(0);}};
}

test('nothing is derived before the authoritative task snapshot and own inbox are ready',async()=>{
  const f=formal([task('a',{history:[history('h1','Bob','タスクを作成しました。')]})]);
  assert.deepEqual(await f.emit('workflow-v152-update'),[]);
  f.state.ready='loading';assert.deepEqual(await f.receive(),[]);
  f.state.ready='ready';assert.equal((await f.emit('workflow-v152-update')).length,1);
});
test('assignment and every visible status format become own notices with stable ids',async()=>{
  const texts=['タスクを編集しました（期限: 期限なし → 2026-12-24、担当: Bob → Alice、状態: 未着手 → 確認待ち）。','タスクを編集しました（期限: 期限なし → 2026-12-24、状態: 未着手 → 対応中、優先度: 中 → 高）。',
    'ドラッグ操作で状態: 対応中 → 保留しました。','タイムライン移動ボタンで状態: 保留 → 対応中、期限: 期限なし → 2026-12-25しました。','状態を「対応中」から「完了」へ変更しました。 完了メモ：済','一括操作で状態を変更しました。','一括操作で完了しました。',
    'チェックリスト「状態: 甲 → 乙」を完了にしました。','作業メモを追加しました。'];
  const f=formal([task('a',{status:'完了',history:texts.map((text,i)=>history('h'+i,'Bob',text,recent+i))})]);
  const rows=(await f.receive()).sort((a,b)=>a[1].createdAt-b[1].createdAt);
  assert.deepEqual(rows.map(([id,event])=>[id,event.body]),[['assign_a_h0','件名a'],['status_a_h1','未着手 → 対応中｜件名a'],['status_a_h2','対応中 → 保留｜件名a'],['status_a_h3','保留 → 対応中｜件名a'],
    ['status_a_h4','対応中 → 完了｜件名a'],['status_a_h5','完了｜件名a'],['status_a_h6','完了｜件名a']]);
  assert.deepEqual(rows[0][1],{taskId:'a',type:'assign',title:'担当になりました',body:'件名a',actor:'Bob',createdAt:recent});
});
test('own actions, other assignees, earlier holders and old changes are not announced',async()=>{
  const changed='状態を「未着手」から「対応中」へ変更しました。',assigned='タスクを編集しました（担当: Bob → Alice）。';
  const f=formal([task('own',{history:[history('h1','Alice','タスクを作成しました。'),history('h2','Alice',changed)]}),
    task('other',{assignee:'Bob',history:[history('h1','Carol','タスクを作成しました。'),history('h2','Carol',changed)]}),
    task('old',{history:[history('h1','Bob','タスクを作成しました。',now-15*day)],comments:[comment('c0','Bob','古い',{createdAt:now-15*day})]}),
    task('handover',{history:[history('h1','Carol',changed),history('h2','Alice',assigned)]})]);
  assert.deepEqual(await f.receive(),[]);
});
test('comment, mention, reply and reaction reach only their recipient',async()=>{
  const f=formal([task('a',{comments:[comment('c1','Bob','確認しました'),comment('c2','Alice','私のメモ',{reactions:{'👍':['Bob','Alice']}}),comment('c3','Alice','自分')]}),
    task('b',{assignee:'Carol',comments:[comment('c4','Bob','@Alice お願いします'),comment('c5','Bob','担当者向け'),comment('c6','Alice','質問'),comment('c7','Carol','回答',{replyTo:'c6'}),comment('c8','Carol','[[wb-reply:c6]] 旧形式')]})]);
  const rows=await f.receive();
  assert.deepEqual(rows.map(([id])=>id).sort(),['comment_a_c1_Alice','mention_b_c4_Alice','reaction_a_c2_👍_Bob','reply_b_c7_Alice','reply_b_c8_Alice'].sort());
  assert.equal(rows.find(([id])=>id==='reply_b_c8_Alice')[1].body,'Carol：旧形式');
});
test('known, migrated and already read notices are never created again',async()=>{
  const inbox={'assign_a_7':{taskId:'a',type:'assign',createdAt:recent+40,readAt:5},'comment_a_c1_Alice':{taskId:'a',type:'comment',createdAt:recent,readAt:5},'reaction_a_c2_👍_Bob_9':{taskId:'a',type:'reaction',createdAt:recent,readAt:0}};
  const source=task('a',{history:[history('h1','Bob','タスクを作成しました。')],comments:[comment('c1','Bob','確認'),comment('c2','Alice','メモ',{reactions:{'👍':['Bob']}})]});
  const f=formal([source],{inbox});assert.deepEqual(await f.receive(),[]);
  // Merging a duplicate copies the same comment to its target task.
  assert.deepEqual(await f.receive([source,task('merged',{comments:[comment('c1','Bob','確認')]})]),[]);
});
test('a later reaction on an old comment is announced, but an old one is not replayed at startup',async()=>{
  const old={createdAt:now-30*day},row=(revision,reactions)=>task('a',{revision,comments:[comment('c1','Alice','古いメモ',{...old,reactions})]});
  const f=formal([row(1,{'👍':['Bob']})]);assert.deepEqual(await f.receive(),[]);
  assert.deepEqual((await f.receive([row(2,{'👍':['Bob','Carol']})])).map(([id])=>id),['reaction_a_c1_👍_Carol']);
});
test('an unavailable save is retried on the next snapshot; a refusal is not repeated',async()=>{
  let available=false;const rows=[task('a',{history:[history('h1','Bob','タスクを作成しました。')]})];
  const f=formal(rows,{answer:()=>available?{ok:true}:{ok:false,error:'write-not-available'}});
  assert.equal((await f.receive()).length,1);available=true;assert.equal((await f.receive()).length,1);assert.deepEqual(await f.receive(),[]);
  const g=formal(rows,{answer:()=>({ok:false,error:'PERMISSION_DENIED'})});
  assert.equal((await g.receive()).length,1);assert.deepEqual(await g.receive([{...rows[0],revision:3}]),[]);
});
test('account retirement removes every listener and stops later work',async()=>{
  const f=formal([task('a',{history:[history('h1','Bob','タスクを作成しました。')]})]);
  await f.emit('workboard:account-retired');assert.equal(f.listeners.size,0);
  const g=formal([task('a',{history:[history('h1','Bob','タスクを作成しました。')]})]);g.state.scope=false;
  assert.deepEqual(await g.receive(),[]);assert.equal(g.listeners.size,0);
});
test('unsigned board keeps its original observer',()=>{
  let bound=0;const window={WorkBoardWorkflowV152:{ROOM_ID:'room-a',ensureRemote:async()=>{bound++;return null;}},addEventListener(){throw Error('formal observer used');}};
  vm.runInNewContext(source,{window,localStorage:{},console,setInterval:()=>0,setTimeout});assert.equal(bound,1);
});
