// 閉じていても届くお知らせのサーバー側。記憶だけのFirebaseとSupabaseと配信サービスで、だれに何が届くかを確かめる。
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createBoardPushAdapters,createBoardPushRuntime} from '../security/board-push-runtime.mjs';
import {createBoardPushHandler,localTime,scheduleReceivers} from '../security/board-push.mjs';
import {createFakePushStore} from './fake-push-store.mjs';

const origin='https://board.example.test',JST=540,MINUTE=60000;
const {subtle}=globalThis.crypto,b64=bytes=>Buffer.from(bytes).toString('base64url'),raw=value=>new Uint8Array(Buffer.from(value,'base64url'));
// 端末の代わり。届いた暗号文を、端末の鍵で開く。
async function phone(name){
  const pair=await subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']),auth=globalThis.crypto.getRandomValues(new Uint8Array(16)),own=new Uint8Array(await subtle.exportKey('raw',pair.publicKey));
  const hkdf=async(salt,secret,info,size)=>new Uint8Array(await subtle.deriveBits({name:'HKDF',hash:'SHA-256',salt,info},await subtle.importKey('raw',secret,'HKDF',false,['deriveBits']),size*8)),text=value=>Buffer.from(value);
  return {endpoint:`https://fcm.googleapis.com/fcm/send/${name}`,p256dh:b64(own),auth:b64(auth),async open(body){
    const salt=body.slice(0,16),server=body.slice(21,86);
    const shared=new Uint8Array(await subtle.deriveBits({name:'ECDH',public:await subtle.importKey('raw',server,{name:'ECDH',namedCurve:'P-256'},false,[])},pair.privateKey,256));
    const secret=await hkdf(auth,shared,Buffer.concat([text('WebPush: info\0'),own,server]),32),key=await subtle.importKey('raw',await hkdf(salt,secret,text('Content-Encoding: aes128gcm\0'),16),'AES-GCM',false,['decrypt']);
    const plain=Buffer.from(await subtle.decrypt({name:'AES-GCM',iv:await hkdf(salt,secret,text('Content-Encoding: nonce\0'),12)},key,body.slice(86)));
    return JSON.parse(plain.subarray(0,-1).toString());
  }};
}
async function fixture(now='2026-12-28T10:00:00+09:00'){
  const state={now:Date.parse(now),status:201},users={admin:'uidAdmin',viewer:'uidViewer',helper:'uidHelper',other:'uidOther',anon:'uidAnon'},pushes=[];
  const data={roomsV2:{alpha:{access:{members:{uidAdmin:{role:'admin',name:'合成管理'},uidViewer:{role:'viewer',name:'合成閲覧'},uidEdit:{role:'editor',name:'合成編集'},uidHelper:{role:'contributor',name:'合成登録'},uidAnon:{role:'editor',name:'匿名'}}},
    personal:{uidEdit:{inbox:{}},uidViewer:{inbox:{}}},shared:{meta:{roomName:'システム課'},schedules:{s1:{title:'合成の予定',startAt:'2026-12-28T11:00',assignee:''},s2:{title:'編集だけ',startAt:'2026-12-28T11:00',assignee:'合成編集'}}}},
    beta:{access:{members:{uidOther:{role:'admin',name:'別の人'}}}}}};
  const at=path=>path.split('/').reduce((node,key)=>node?.[key],data),store=createFakePushStore({clock:()=>state.now});
  const phones={edit:await phone('edit'),view:await phone('view'),admin:await phone('admin')};
  const fetchImpl=async(url,options)=>{const target=Object.entries(phones).find(([,item])=>item.endpoint===url);pushes.push({to:target[0],message:await target[1].open(options.body),ttl:Number(options.headers.TTL)});return new Response(null,{status:state.status});};
  const service=()=>createBoardPushAdapters({auth:{verifyIdToken:async(value,revoked)=>{assert.equal(revoked,true);const uid={...users,edit:'uidEdit'}[value];if(!uid)throw Error('bad');return {uid,firebase:{sign_in_provider:uid==='uidAnon'?'anonymous':'password'}};}},
    database:{ref:path=>({get:async()=>({val:()=>structuredClone(at(path))??null})})},supabase:store.supabase,subject:origin,fetchImpl,clock:()=>state.now});
  const handle=createBoardPushHandler({allowedOrigins:[origin],service:service()});
  const call=async(token,action,payload={})=>{const response=await handle(new Request('https://push.example.test/',{method:'POST',headers:{Origin:origin,Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({action,payload:{board:'alpha',...payload}})}));return {http:response.status,...await response.json()};};
  const join=(token,device,change={})=>call(token,'subscribe',{endpoint:device.endpoint,p256dh:device.p256dh,auth:device.auth,tzOffset:JST,...change});
  const inbox=(uid,id,value)=>{data.roomsV2.alpha.personal[uid]??={inbox:{}};data.roomsV2.alpha.personal[uid].inbox[id]={taskId:'t1',type:'assign',title:'秘密の件名',body:'秘密の本文',actor:'合成管理',from:'uidAdmin',createdAt:state.now,readAt:0,...value};};
  const tick=()=>handle(new Request('https://push.example.test/',{method:'POST',body:'{"action": "tick"}'}));
  return {...store,data,pushes,phones,handle,call,join,inbox,tick,service,clock:state};
}

test('鍵はサーバーの中で1度だけ作られ、公開の側だけを渡す',async()=>{
  const f=await fixture(),first=await f.call('edit','key');
  assert.match(first.publicKey,/^[A-Za-z0-9_-]{87}$/);assert.deepEqual(Object.keys(first).sort(),['http','publicKey','status']);
  assert.equal((await f.call('admin','key')).publicKey,first.publicKey);assert.equal(f.state.keyWrites,1);
  assert.equal(await f.service().key({token:'edit',board:'alpha'}).then(value=>value.publicKey),first.publicKey,'動かし直しても同じ鍵を使う');
});

test('担当とメンションが届き、件名・名前・本文は送らない',async()=>{
  const f=await fixture();
  assert.equal((await f.join('edit',f.phones.edit)).status,'ok');
  f.inbox('uidEdit','e1',{});f.inbox('uidEdit','e2',{type:'reply'});
  assert.equal((await f.call('admin','event',{uid:'uidEdit',eventId:'e1'})).status,'ok');
  assert.equal((await f.call('admin','event',{uid:'uidEdit',eventId:'e2'})).status,'ok');
  assert.deepEqual(f.pushes,[{to:'edit',ttl:86400,message:{kind:'assign',board:'alpha',item:'t1',tag:'inbox:e1'}},{to:'edit',ttl:86400,message:{kind:'mention',board:'alpha',item:'t1',tag:'inbox:e2'}}]);
  await f.call('admin','event',{uid:'uidEdit',eventId:'e1'});
  assert.equal(f.pushes.length,2,'同じお知らせは2回送らない');
});

test('受信箱に本人が書いた新しいものだけを送り、他人のお知らせや古いものは送らない',async()=>{
  const f=await fixture();await f.join('edit',f.phones.edit);
  f.inbox('uidEdit','mine',{from:'uidViewer'});f.inbox('uidEdit','old',{createdAt:f.clock.now-11*MINUTE});f.inbox('uidEdit','read',{readAt:1});f.inbox('uidEdit','comment',{type:'comment'});
  assert.equal((await f.call('admin','event',{uid:'uidEdit',eventId:'mine'})).http,403);
  assert.equal((await f.call('admin','event',{uid:'uidEdit',eventId:'none'})).http,403);
  for(const eventId of ['old','read','comment'])assert.equal((await f.call('admin','event',{uid:'uidEdit',eventId})).status,'ok');
  for(const [token,change,http] of [['viewer',{},403],['other',{},403],['anon',{},403],['wrong',{},403],['admin',{uid:'a/b'},400],['admin',{board:'../x'},400]])
    assert.equal((await f.call(token,'event',{uid:'uidEdit',eventId:'old',...change})).http,http);
  assert.equal(f.pushes.length,0);
  // 登録のみの人は、自分が書いたお知らせを送れるが、予定は預けられない。
  await f.join('edit',f.phones.edit);f.inbox('uidEdit','helped',{from:'uidHelper',type:'mention'});
  assert.equal((await f.call('helper','event',{uid:'uidEdit',eventId:'helped'})).status,'ok');assert.equal(f.pushes.length,1);
  assert.equal((await f.call('helper','schedules',{items:[]})).http,403);
});

test('予定は、送る直前の内容で相手を決める。消えた・動いた予定は送らない',async()=>{
  const f=await fixture(),send=f.clock.now+45*MINUTE,item=(id,startAt='2026-12-28T11:00')=>({id,startAt,sendAt:send});
  await f.join('edit',f.phones.edit);await f.join('viewer',f.phones.view);
  assert.equal((await f.call('edit','schedules',{items:[item('s1'),item('s2'),item('gone'),{...item('past'),sendAt:f.clock.now-15*MINUTE}]})).status,'ok');
  assert.equal(f.jobs.has('alpha/past'),false,'過ぎた時刻は受け付けない');
  await f.tick();assert.equal(f.pushes.length,0);
  f.clock.now=send+MINUTE;
  const response=await f.tick();assert.equal(response.status,204);assert.equal(await response.text(),'');
  assert.deepEqual(f.pushes.map(push=>[push.to,push.message.item,push.message.kind]).sort(),[['edit','s1','schedule'],['edit','s2','schedule'],['view','s1','schedule']]);
  assert.equal(f.pushes[0].message.tag,`${f.pushes[0].message.item}:2026-12-28T11:00`,'画面側のお知らせと同じ印で、二重に並ばない');
  await f.tick();assert.equal(f.pushes.length,3);
  // 時刻が変わった予定
  await f.call('edit','schedules',{items:[{id:'s1',startAt:'2026-12-28T15:00',sendAt:f.clock.now+MINUTE}]});f.clock.now+=2*MINUTE;await f.tick();
  assert.equal(f.pushes.length,3);
  // 10分より遅れたもの
  f.data.roomsV2.alpha.shared.schedules.s1.startAt='x';await f.call('edit','schedules',{items:[{id:'s1',startAt:'x',sendAt:f.clock.now+MINUTE}]});f.clock.now+=20*MINUTE;await f.tick();
  assert.equal(f.pushes.length,3);
});

test('始まる直前に登録した予定も、次の回で1回だけ送る',async()=>{
  const f=await fixture('2026-12-28T10:50:00+09:00'),items=[{id:'s2',startAt:'2026-12-28T11:00',sendAt:Date.parse('2026-12-28T10:45:00+09:00')}];
  await f.join('edit',f.phones.edit);
  assert.equal((await f.call('edit','schedules',{items})).status,'ok');
  f.clock.now+=MINUTE;await f.tick();
  assert.deepEqual(f.pushes.map(push=>push.message),[{kind:'schedule',board:'alpha',item:'s2',tag:'s2:2026-12-28T11:00'}]);
  await f.call('edit','schedules',{items:[...items,{id:'s4',startAt:'2026-12-28T11:01',sendAt:f.clock.now}]});await f.tick();
  assert.equal(f.pushes.length,1,'同じ1分のうちに続けて呼ばれても、動かすのは1回だけ');await f.call('edit','schedules',{items});
  await f.call('admin','schedules',{items});f.clock.now+=MINUTE;await f.tick();
  assert.equal(f.pushes.length,1,'別の端末が同じ予定を預けても、2回は送らない');
});

test('確認リマインダーは、本人の端末だけに時刻どおり送り、件名とメモは送らない',async()=>{
  const f=await fixture(),at=f.clock.now+2*MINUTE,mine=f.data.roomsV2.alpha.personal.uidEdit,tasks=f.data.roomsV2.alpha.shared.tasks={t1:{title:'秘密の件名',status:'未対応'},t2:{title:'秘密の件名',status:'完了'},t3:{title:'秘密の件名',status:'未対応'}};
  const pass=async()=>{f.clock.now+=2*MINUTE;await f.tick();return f.pushes.length;},set=async(ids,time)=>{for(const id of ids)mine.reminders[id]={at:time,note:'秘密のメモ',updatedAt:1};return f.call('edit','reminders',{items:ids.map(id=>({id,at:time}))});};
  mine.reminders={};await f.join('edit',f.phones.edit);await f.join('viewer',f.phones.view);
  assert.equal((await set(['t1','t2','t3'],at)).status,'ok');
  mine.reminders.t3.at=at+60*MINUTE;
  await f.tick();assert.equal(f.pushes.length,0);
  assert.equal(await pass(),1,'終わったタスクと、時刻を変えたものは送らない');
  assert.deepEqual(f.pushes[0],{to:'edit',ttl:86400,message:{kind:'reminder',board:'alpha',item:'t1',tag:`task:t1:${at}`}});
  // 時刻になる前に確認したもの、予定・確認リマインダーを受け取らない設定
  await set(['t1'],f.clock.now+MINUTE);delete mine.reminders.t1;assert.equal(await pass(),1);
  mine.noticeSettings={kinds:{schedule:{on:false}}};await set(['t1'],f.clock.now+MINUTE);assert.equal(await pass(),1);
  delete mine.noticeSettings;await set(['t1'],f.clock.now-1000);assert.equal(await pass(),2,'時刻が過ぎた直後に届いたもの');
  // 他人のリマインダーは預けられず、予定のふりもできない。閲覧のみの人は、自分の分を使える。
  await set([],0);await f.call('viewer','reminders',{items:[{id:'t1',at:f.clock.now+MINUTE}]});assert.equal(await pass(),2);
  assert.equal((await f.call('edit','schedules',{items:[{id:'reminder:uidViewer:t1',startAt:'1',sendAt:f.clock.now+MINUTE}]})).http,400);
  assert.equal((await f.call('other','reminders',{items:[]})).http,403);
  for(const items of [null,[{id:'a/b',at:1}],[{id:'t1',at:0}],[{id:'t1',at:1.5}],[{id:'t1',at:1,uid:'uidViewer'}],[{id:'x'.repeat(115),at:1}],Array.from({length:201},(_,i)=>({id:'x'+i,at:1}))])assert.equal((await f.call('edit','reminders',{items})).http,400);
  assert.equal(tasks.t1.title,'秘密の件名');
});

test('期限は、手元の時刻で夕方に翌日分、朝に当日分を1回だけ送り、件名は送らない',async()=>{
  const f=await fixture('2026-12-28T16:55:00+09:00'),edit=f.data.roomsV2.alpha.personal.uidEdit,old=Date.parse('2026-12-20T09:00:00+09:00');
  const task=(assignee,dueDate,more={})=>({title:'秘密の件名',assignee,dueDate,status:'未着手',createdAt:old,...more});
  f.data.roomsV2.alpha.shared.tasks={a:task('合成編集','2026-12-29'),b:task('合成編集','2026-12-28'),c:task('合成閲覧','2026-12-29',{status:'完了'}),d:task('合成閲覧','2026-12-29',{createdAt:Date.parse('2026-12-28T17:01:00+09:00')})};
  await f.join('edit',f.phones.edit);await f.join('viewer',f.phones.view);
  const until=async time=>{const end=Date.parse(time);for(;f.clock.now<=end;f.clock.now+=MINUTE)await f.tick();return f.pushes.length;};
  assert.equal(await until('2026-12-28T16:59:00+09:00'),0);
  assert.equal(await until('2026-12-28T18:00:00+09:00'),1);
  assert.deepEqual(f.pushes[0],{to:'edit',ttl:21600,message:{kind:'due',board:'alpha',item:'2026-12-29',tag:'due:evening:2026-12-28'}});
  assert.equal(await until('2026-12-29T08:29:00+09:00'),1);
  assert.equal(await until('2026-12-29T09:00:00+09:00'),3,'夕方の後に作ったタスクは、翌朝に知らせる');
  assert.deepEqual(f.pushes.slice(1).map(push=>[push.to,push.message.tag]).sort(),[['edit','due:morning:2026-12-29'],['view','due:morning:2026-12-29']]);
  edit.noticeSettings={kinds:{due:{on:false}}};f.data.roomsV2.alpha.shared.tasks.a.dueDate='2026-12-30';
  assert.equal(await until('2026-12-29T18:00:00+09:00'),3,'受け取らない設定');
  edit.noticeSettings={due:{evening:'20:00',morning:'08:30'}};
  assert.equal(await until('2026-12-29T19:59:00+09:00'),3);assert.equal(await until('2026-12-29T20:10:00+09:00'),4,'本人が選んだ時刻');
});

test('期限を知らせる間隔ごとに、受け取る端末があれば定期処理が呼ぶ',async()=>{
  const [cron,push]=await Promise.all(['supabase/workboard-push-cron-v1.sql','board-push.mjs'].map(file=>readFile(new URL(`../security/${file}`,import.meta.url),'utf8')));
  const every=push.match(/DUE_EVERY=(\d+)/)[1];
  assert.ok(cron.includes(`or (extract(minute from now())::int%${every}=0 and exists(select 1 from public.workboard_push_devices_v1))`));
});

test('受け取らない種類と、止める時間には送らない',async()=>{
  const f=await fixture('2026-12-28T23:00:00+09:00');await f.join('edit',f.phones.edit);
  const personal=f.data.roomsV2.alpha.personal.uidEdit,tell=async id=>{f.inbox('uidEdit',id,{});await f.call('admin','event',{uid:'uidEdit',eventId:id});return f.pushes.length;};
  personal.noticeSettings={kinds:{assign:{on:false}}};assert.equal(await tell('a'),0);
  personal.noticeSettings={quiet:{on:true,from:'22:00',to:'07:00'}};assert.equal(await tell('b'),0);
  await f.join('edit',f.phones.edit,{tzOffset:0});assert.equal(await tell('c'),1,'時差のある端末では、手元の時刻で決める');
  await f.join('edit',f.phones.edit);personal.noticeSettings={quiet:{holidays:true}};assert.equal(await tell('d'),2);
  f.clock.now=Date.parse('2027-01-01T10:00:00+09:00');assert.equal(await tell('e'),2,'祝日');
});

test('利用を停止された人、使われなくなった端末、登録を消した端末には送らず、届け先を消す',async()=>{
  const f=await fixture(),members=f.data.roomsV2.alpha.access.members;
  await f.join('edit',f.phones.edit);await f.join('viewer',f.phones.view);
  delete members.uidEdit;f.inbox('uidEdit','e1',{});await f.call('admin','event',{uid:'uidEdit',eventId:'e1'});
  assert.equal(f.pushes.length,0);assert.deepEqual(f.devices.map(row=>row.uid),['uidViewer']);
  f.clock.status=410;f.inbox('uidViewer','e2',{});await f.call('admin','event',{uid:'uidViewer',eventId:'e2'});
  assert.equal(f.pushes.length,1);assert.equal(f.devices.length,0);
  f.clock.status=201;await f.join('admin',f.phones.admin);
  assert.equal((await f.call('admin','test',{endpoint:f.phones.admin.endpoint})).status,'ok');assert.equal(f.pushes.at(-1).message.kind,'test');
  assert.equal((await f.call('viewer','unsubscribe',{endpoint:f.phones.admin.endpoint})).status,'ok');assert.equal(f.devices.length,1,'他人の端末は消せない');
  await f.call('admin','unsubscribe',{endpoint:f.phones.admin.endpoint});assert.equal(f.devices.length,0);
  assert.equal((await f.call('admin','test',{endpoint:f.phones.admin.endpoint})).http,404);
});

test('同じ端末は最後に使った人のものになり、形の違う登録は受け付けない',async()=>{
  const f=await fixture();await f.join('edit',f.phones.edit);await f.join('viewer',f.phones.edit);
  assert.deepEqual(f.devices.map(row=>row.uid),['uidViewer']);
  for(const change of [{endpoint:'https://example.test/x'},{p256dh:'x'},{auth:'x'},{tzOffset:9999},{extra:1}])assert.equal((await f.join('edit',f.phones.edit,change)).http,400,JSON.stringify(change));
  assert.equal((await f.call('viewer','schedules',{items:[]})).http,403);
  assert.equal((await f.call('edit','schedules',{items:Array.from({length:201},(_,i)=>({id:'x'+i,startAt:'a',sendAt:1}))})).http,400);
  assert.equal((await f.call('edit','tick')).http,400,'画面からは時刻の処理を呼べない');
  f.state.budget={status:'limit',retryAfter:9};assert.equal((await f.join('edit',f.phones.edit)).http,429);
});

test('知らせる相手の決まりは画面と同じで、祝日と時刻は手元のもので決める',async()=>{
  const members={a:{role:'admin',name:'田中'},b:{role:'viewer',name:'佐藤'},c:{role:'none',name:'停止'}};
  for(const assignee of ['','システム','全員','共通','システム 課'])assert.deepEqual(scheduleReceivers({assignee},members,'システム課'),['a','b'],assignee);
  assert.deepEqual(scheduleReceivers({assignee:'佐 藤'},members,'システム課'),['b']);assert.deepEqual(scheduleReceivers({assignee:'別人'},members,''),[]);
  const at=localTime(Date.parse('2026-12-31T15:30:00Z'),JST);assert.deepEqual([at.getFullYear(),at.getMonth(),at.getDate(),at.getHours(),at.getMinutes()],[2027,0,1,0,30]);
});

test('設定がそろわないときと停止の印があるときは、何もせず閉じる',async()=>{
  const none=()=>{throw Error('must not start');},adapters={cert:none,initializeApp:none,getAuth:none,getDatabase:none,deleteApp:none,createSupabase:none};
  for(const env of [{},{WORKBOARD_MESSAGING_ENABLED:'true'}]){const response=await createBoardPushRuntime({...adapters,getEnv:name=>env[name]})(new Request('https://push.example.test/',{method:'POST',body:'{"action": "tick"}'}));assert.equal(response.status,503);}
});
