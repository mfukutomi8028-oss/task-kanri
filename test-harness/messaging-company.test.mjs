// メンバー表から、名簿・本人の対応・部署の会話を作る処理。合成データだけを使う。
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createMessagingCompanySync,nextRoster} from '../security/messaging-company.mjs';
import {createChannelGate,createCompanyBindingReader,createWriteGate} from '../security/messaging-authorization.mjs';

const roomId='company-a',dept='d-'+'a'.repeat(20),empty='d-'+'b'.repeat(20);
const personOf=uid=>'p_'+createHash('sha256').update(uid).digest('hex').slice(0,32);
const [A,B,C]=['uidA','uidB','uidC'].map(personOf);
function memory(tree){
  const parts=path=>path.split('/').filter(Boolean);
  const read=path=>{let at=tree;for(const key of parts(path))at=at?.[key];return at===undefined?null:structuredClone(at);};
  const write=(path,value)=>{const keys=parts(path),last=keys.pop();let at=tree;for(const key of keys)at=at[key]??={};if(value===null)delete at[last];else at[last]=structuredClone(value);};
  return {read,write};
}
function setup({now=1000,...extra}={}){
  const db=memory({roomsV2:{
    [roomId]:{access:{members:{uidA:{role:'admin',name:'管理者'},uidB:{role:'editor',name:'営業さん'},uidC:{role:'viewer',name:'見る人'}},
      departments:{[dept]:{name:'営業部',createdAt:1},[empty]:{name:'昔の部',createdAt:1,archivedAt:2}}}},
    [dept]:{access:{members:{uidA:{role:'admin',name:'管理者'},uidB:{role:'editor',name:'営業さん'}}}},
    [empty]:{access:{members:{uidA:{role:'admin',name:'管理者'}}}}},...extra});
  const state={now,indexed:[]};
  const sync=createMessagingCompanySync({digestKey:new Uint8Array(32).fill(7),clock:()=>state.now,
    verifyToken:async token=>token==='anonymous'?{uid:'uidA',firebase:{sign_in_provider:'anonymous'}}:{uid:token,firebase:{sign_in_provider:'password'}},
    read:async path=>db.read(path),update:async changes=>{for(const [path,value] of Object.entries(changes))db.write(path,value);},
    transact:async(path,decide)=>{const next=decide(db.read(path));if(next===undefined)return false;db.write(path,next);return true;},
    reconcileIndex:async scope=>{state.indexed.push(scope.conversationId);return {status:'ok'};}});
  const database={ref:path=>({get:async()=>({val:()=>db.read(path)})})};
  const control=channel=>db.read(`messagingV1/${roomId}/control/${sync.channelId(roomId,channel)}`);
  return {db,state,sync,database,control};
}

test('全員と部署の会話ができ、参加者と役割は企業と部署のメンバー表と同じになる',async()=>{
  const f=setup();
  assert.deepEqual(await f.sync.sync({roomId}),{status:'ok',changed:true});
  const all=f.control(roomId),sales=f.control(dept);
  assert.deepEqual([all.title,all.channel,all.kind,all.ownerId],['全社',roomId,'group',A]);
  assert.deepEqual(Object.keys(all.members).sort(),[A,B,C].sort());
  assert.deepEqual([sales.title,sales.channel],['営業部',dept]);
  assert.deepEqual(Object.keys(sales.members).sort(),[A,B].sort());
  assert.equal(sales.members[B].role,'member');
  assert.equal(f.control(empty),null,'使わなくなった部署の会話は、新しく作らない');
  assert.deepEqual(f.db.read(`messagingRosterV1/${roomId}`).people[C],{displayName:'見る人'});
  assert.equal(f.db.read(`messagingAccessV1/${roomId}/uidC`).approved,true);
  assert.equal(f.state.indexed.length,2);
});

test('変わったことがなければ、何も書かない',async()=>{
  const f=setup();await f.sync.sync({roomId});const before=JSON.stringify(f.db.read('messagingV1'));
  assert.deepEqual(await f.sync.sync({roomId}),{status:'ok',changed:false});
  assert.equal(JSON.stringify(f.db.read('messagingV1')),before);
});

test('部署から外れた人は会話からも外れ、入り直すと新しいメッセージだけが見える',async()=>{
  const f=setup();await f.sync.sync({roomId});
  f.db.write(`roomsV2/${dept}/access/members/uidB`,null);f.state.now=2000;await f.sync.sync({roomId});
  assert.deepEqual(f.control(dept).members[B],{active:false,joinedAt:1000,role:'member',leftAt:2000});
  assert.equal(f.control(roomId).members[B].active,true);
  f.db.write(`roomsV2/${dept}/access/members/uidB`,{role:'admin',name:'営業さん'});f.state.now=3000;await f.sync.sync({roomId});
  assert.deepEqual(f.control(dept).members[B],{active:true,joinedAt:3000,role:'admin'});
});

test('企業から外れた人は、名前だけを残して使えなくなる',async()=>{
  const f=setup();await f.sync.sync({roomId});
  f.db.write(`roomsV2/${roomId}/access/members/uidB`,null);f.state.now=2000;await f.sync.sync({roomId});
  assert.equal(f.db.read(`messagingAccessV1/${roomId}/uidB`).active,false);
  assert.deepEqual(f.db.read(`messagingRosterV1/${roomId}`).people[B],{displayName:'営業さん',left:true});
  assert.equal(f.control(roomId).members[B].active,false);
  assert.equal(f.control(dept).members[B].active,false,'部署の表に残っていても、企業にいない人は入れない');
});

test('部署の名前を変える、使わなくすると、会話にも反映される',async()=>{
  const f=setup();await f.sync.sync({roomId});
  f.db.write(`roomsV2/${roomId}/access/departments/${dept}`,{name:'営業一部',createdAt:1,archivedAt:5});f.state.now=2000;await f.sync.sync({roomId});
  assert.deepEqual([f.control(dept).title,f.control(dept).status],['営業一部','archived']);
});

test('同じ番号に別の会話があれば上書きせず、使えないと答える',async()=>{
  const f=setup();const id=f.sync.channelId(roomId,dept);
  f.db.write(`messagingV1/${roomId}/control/${id}`,{id,roomId,kind:'group',status:'active',title:'偽物',ownerId:C,revision:1,createdAt:1,updatedAt:1,members:{[C]:{active:true,joinedAt:1,role:'owner'}}});
  assert.equal((await f.sync.sync({roomId})).status,'unavailable');
  assert.equal(f.control(dept).title,'偽物');
  assert.equal(f.control(roomId).title,'全社');
});

test('呼び出せるのは、停止していない企業のメンバーだけ',async()=>{
  const f=setup();
  assert.equal((await f.sync.authorize({token:'uidB',roomId})).personId,B);
  for(const [token,room] of [['stranger',roomId],['anonymous',roomId],['uidA',dept],['uidA','company-b']])assert.equal(await f.sync.authorize({token,roomId:room}),null);
  f.db.write(`companies/${roomId}`,{name:'合成',paused:{at:1}});
  assert.equal(await f.sync.authorize({token:'uidB',roomId}),null);
});

test('外した端末と、企業が求める2段階認証を使っていないログインからは、呼び出しも本人の確認も断る',async()=>{
  const f=setup();await f.sync.sync({roomId});
  const readBinding=createCompanyBindingReader(f.database),out=login=>`roomsV2/${roomId}/access/logins/uidB/s${login}`;
  f.db.write(out(1766990000),{seen:1,device:'Windows・Edge',out:2});f.db.write(out(1766990001),{seen:1,device:'iPhone・Safari'});
  assert.equal(await readBinding({roomId,uid:'uidB',login:{at:1766990000}}),null);
  assert.equal((await readBinding({roomId,uid:'uidB',login:{at:1766990001}})).personId,B);
  assert.equal(await f.sync.authorize({token:'uidB',roomId}).then(actor=>actor.personId),B);
  f.db.write(`roomsV2/${roomId}/access/secondFactor`,true);
  assert.equal(await readBinding({roomId,uid:'uidB',login:{at:1766990001,strong:false}}),null);
  assert.equal((await readBinding({roomId,uid:'uidB',login:{at:1766990001,strong:true}})).personId,B);
  f.db.write(`roomsV2/${roomId}/access/secondFactor`,null);
  f.db.write(`roomsV2/${roomId}/access/loginDays`,7);
  const ago=days=>({at:Math.floor(Date.now()/1000)-days*86400});
  assert.equal(await readBinding({roomId,uid:'uidB',login:ago(8)}),null,'企業が決めた日数を過ぎたログイン');
  assert.equal((await readBinding({roomId,uid:'uidB',login:ago(6)})).personId,B);
  f.db.write(`roomsV2/${roomId}/access/loginDays`,null);
  f.db.write(out(undefined),{out:2});
  assert.equal(await f.sync.authorize({token:'uidB',roomId}),null);
});

test('以前の利用者番号は、同じアカウントなら引き継ぐ',async()=>{
  const old='p_'+'9'.repeat(32),f=setup({messagingAccessV1:{[roomId]:{uidB:{uid:'uidB',roomId,personId:old,displayName:'前の名前',approved:true,active:true}}}});
  await f.sync.sync({roomId});
  assert.deepEqual(f.db.read(`messagingAccessV1/${roomId}/uidB`),{uid:'uidB',roomId,personId:old,displayName:'営業さん',approved:true,active:true});
  assert.equal(f.control(dept).members[old].active,true);
});

test('対応表が古いままでも、いまのメンバー表で断る',async()=>{
  const f=setup();await f.sync.sync({roomId});
  const readBinding=createCompanyBindingReader(f.database),mayEnter=createChannelGate(f.database);
  assert.equal((await readBinding({roomId,uid:'uidB'})).personId,B);
  const sales={roomId,uid:'uidB',conversationId:f.sync.channelId(roomId,dept)};
  assert.equal(await mayEnter(sales),true);
  assert.equal(await mayEnter({...sales,uid:'uidC'}),false);
  f.db.write(`roomsV2/${dept}/access/members/uidB`,null);
  assert.equal(await mayEnter(sales),false);
  f.db.write(`roomsV2/${roomId}/access/members/uidB`,null);
  assert.equal(await readBinding({roomId,uid:'uidB'}),null);
});

test('名簿は、変わらなければ書き直さない',()=>{
  const current={revision:4,people:{[A]:{displayName:'管理者'}}};
  assert.equal(nextRoster(current,[[A,'管理者']]),null);
  assert.equal(nextRoster(current,[[A,'新しい名前']]).revision,5);
});

test('お試し期間が終わった企業では、部署でも限定プロジェクトでも、読むことだけができる',async()=>{
  const now=Date.now(),values={'companies/b-open/trialEnd':now+60000,'companies/b-over/trialEnd':now-1,'roomsV2/d-aaaaaaaaaaaaaaaaaaaaaaaa/access/origin':{company:'b-over'}};
  const mayWrite=createWriteGate({ref:path=>({get:async()=>({val:()=>values[path]??null})})});
  const asks=[['b-none','message'],['b-open','message'],['b-over','message'],['b-over','conversation'],['b-over','attachmentUpload'],['b-over','recordReserve'],['d-aaaaaaaaaaaaaaaaaaaaaaaa','message'],['b-over','sync'],['b-over','history']];
  assert.deepEqual(await Promise.all(asks.map(([roomId,action])=>mayWrite({roomId,action}))),[true,true,false,false,false,false,false,true,true]);
});

test('お知らせ専用の設定は、メンバーや名前をそろえ直しても残る',async()=>{
  const f=setup();await f.sync.sync({roomId});
  const at=`messagingV1/${roomId}/control/${f.sync.channelId(roomId,roomId)}`;
  f.db.write(at,{...f.control(roomId),adminsOnly:true});
  f.db.write(`roomsV2/${roomId}/access/members/uidC`,null);
  assert.equal((await f.sync.sync({roomId})).changed,true);
  assert.deepEqual([f.control(roomId).adminsOnly,f.control(roomId).members[C].active,f.control(dept).adminsOnly],[true,false,undefined]);
});
