// 管理者ボードのサーバー側。記憶だけのFirebaseとSupabaseで、測定、だれが使えるか、解約した企業の削除を確かめる。
import test from 'node:test';
import assert from 'node:assert/strict';
import {createBoardSiteAdapters,createBoardSiteRuntime} from '../security/board-site-runtime.mjs';
import {createBoardSiteHandler,messageCutoff} from '../security/board-site.mjs';
import {daysWithin} from '../security/board-backup-job.mjs';
import {assemble} from '../security/restore-backup.mjs';
import {createFakeSiteStore} from './fake-site-store.mjs';

const origin='https://board.example.test',DAY=86400000,HOUR=3600000,A='b-ended',D='d-dept',P='p-secret',OTHER='b-other';
const member=(role,name)=>({role,name});
function fixture(change={}){
  const state={now:Date.parse('2027-03-31T23:50:00+09:00'),metrics:true,shallow:true},paused=state.now-40*DAY;
  const data={siteAdmins:{uidSite:true},siteAudit:{},
    companies:{[A]:{plan:{name:'合成株式会社',seats:5,departments:2},paused:{at:paused},closing:{at:paused-DAY,lastDay:'2027-02-18',armedAt:state.now-25*HOUR},...change},[OTHER]:{plan:{name:'別の会社',seats:3,departments:0}}},
    roomsV2:{[A]:{access:{seats:{s1:'uidBoss',s2:'uidStaff'},departmentSlots:{s1:D},members:{uidBoss:member('admin','社長'),uidStaff:member('viewer','社員')}},shared:{intakeForm:{token:'form1'},tasks:{t1:{title:'秘密'}}}},
      [D]:{access:{origin:{from:A,company:A},members:{uidBoss:member('admin','社長')}}},[P]:{access:{origin:{from:D,company:A},members:{uidBoss:member('admin','社長')}}},
      [OTHER]:{access:{seats:['uidStaff'],members:{uidStaff:member('admin','社員')}}},'p-other':{access:{origin:{from:OTHER,company:OTHER},members:{uidStaff:member('admin','社員')}}}},
    userBoards:{uidBoss:{[A]:true,[D]:true,[P]:true},uidStaff:{[A]:true,[OTHER]:true}},intakeForms:{form1:{board:A},form2:{board:OTHER}},intakeStatus:{[A]:{x:1},[OTHER]:{y:1}},
    siteInquiries:{q1:{company:A,text:'困った'},q2:{company:OTHER,text:'別'}},messagingAccessV1:{[A]:{uidBoss:1},[OTHER]:{uidStaff:1}},messagingRosterV1:{[A]:1},messagingV1:{[A]:{messages:1},[OTHER]:{messages:1}}};
  const at=path=>path?path.split('/').reduce((node,key)=>node?.[key],data):data;
  function put(path,value){const keys=path.split('/'),last=keys.pop();let node=data;for(const key of keys)node=node[key]??={};if(value===null)delete node[last];else node[last]=value;
    for(let depth=keys.length;value===null&&depth;depth--){const parent=keys.slice(0,depth-1).reduce((n,key)=>n[key],data),key=keys[depth-1];if(!Object.keys(parent[key]).length)delete parent[key];else break;}}
  let pushed=0;const removed=[],store=createFakeSiteStore({clock:()=>state.now}),deleted=[],cleared=[];
  store.tables.workboard_attachments_v1.push({attachment_id:'f1',room_id:A},{attachment_id:'f2',room_id:P},{attachment_id:'f3',room_id:OTHER});['f1','f2','f3'].forEach(id=>store.stored.add(id));
  const ref=(path='')=>({key:path.split('/').pop(),get:async()=>({val:()=>structuredClone(at(path))??null}),push:()=>({key:'log'+(++pushed)}),remove:async()=>{if(state.stopAt===path)throw new Error('stopped');removed.push(path);put(path,null);},
    update:async changes=>{for(const [key,value] of Object.entries(changes))put(path?`${path}/${key}`:key,value);},
    orderByChild:field=>({endAt:value=>({limitToFirst:count=>({get:async()=>({val:()=>Object.fromEntries(Object.entries(at(path)||{}).filter(([,item])=>item[field]<=value).slice(0,count))})})}),equalTo:value=>({get:async()=>({val:()=>Object.fromEntries(Object.entries(at(path)||{}).filter(([,item])=>item[field]===value))})})})});
  const fetchImpl=async(url,options)=>{
    assert.equal(options.headers.Authorization,'Bearer server-token');
    if(url.startsWith('https://demo.firebaseio.com/roomsV2.json?shallow=true'))return state.shallow?Response.json(Object.fromEntries(Object.keys(data.roomsV2).map(key=>[key,true]))):new Response('',{status:500});
    // 自動の控え：最上位の一覧と、1か所ずつの中身。
    const tree=/^https:\/\/demo\.firebaseio\.com\/([^?]*)\.json(\?shallow=true)?$/.exec(url);
    if(tree){const value=at(tree[1].split('/').map(decodeURIComponent).join('/'))??null;state.reads?.push(tree[1]);if(state.unreadable&&tree[1].includes(state.unreadable))return new Response('',{status:500});return Response.json(tree[2]&&value?Object.fromEntries(Object.keys(value).map(key=>[key,true])):value);}
    if(!state.metrics)return new Response('{}',{status:403});
    const name=/firebaseio|total_bytes|monthly_sent|active_connections/.exec(decodeURIComponent(url))[0];
    return Response.json({timeSeries:[{points:{total_bytes:[{value:{int64Value:'5000000'}}],monthly_sent:[{value:{int64Value:'900000000'}},{value:{int64Value:'1'}}],active_connections:[{value:{int64Value:'2'}},{value:{int64Value:'7'}}]}[name]}]});
  };
  const users={site:'uidSite',boss:'uidBoss',staff:'uidStaff'};
  const service=createBoardSiteAdapters({auth:{deleteUsers:async ids=>{deleted.push(...ids);return {failureCount:0};},updateUser:async(uid,change)=>{assert.deepEqual(change,{multiFactor:{enrolledFactors:null}});cleared.push(uid);},
      getUserByEmail:async email=>{if(email!=='boss@example.com')throw Object.assign(new Error('none'),{code:'auth/user-not-found'});return {uid:'uidBoss'};},projectConfigManager:()=>({getProjectConfig:async()=>{if(state.refuseProject)throw Object.assign(new Error('秘密の番号'),{code:'auth/insufficient-permission'});return state.project||{};},updateProjectConfig:async change=>{state.project=change;state.updates=(state.updates||0)+1;}})},verifyToken:async value=>{if(!users[value])throw Error('bad');return {uid:users[value],firebase:{sign_in_provider:'password'}};},
    database:{ref},supabase:store.supabase,projectId:'demo',databaseURL:'https://demo.firebaseio.com',getAccessToken:async()=>({access_token:'server-token'}),fetchImpl,clock:()=>state.now});
  const handle=createBoardSiteHandler({allowedOrigins:[origin],service});
  const call=async(token,action,payload={})=>{const response=await handle(new Request('https://site.example.test/',{method:'POST',headers:{Origin:origin,Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({action,payload})}));return {http:response.status,...await response.json()};};
  const tick=()=>handle(new Request('https://site.example.test/',{method:'POST',body:'{"action": "tick"}'}));
  return {...store,store,state,data,call,tick,handle,removed,deleted,cleared};
}
const ended={company:A,name:'合成株式会社'};

test('1日1回だけ測り、月の最後の値が月末の人数になる',async()=>{
  const f=fixture();
  assert.equal((await f.tick()).status,204);
  assert.deepEqual({...f.tables.workboard_site_usage_v1[0],measured_at:0},{day:'2027-03-31',firebase_bytes:5000000,firebase_sent:900000000,firebase_connections:7,database_bytes:21000000,file_bytes:3000000,measured_at:0});
  const rows=()=>f.tables.workboard_site_billing_v1.map(row=>[row.month,row.company_id,row.people,row.departments,row.state]);
  assert.deepEqual(rows(),[['2027-03',A,2,1,'paused'],['2027-03',OTHER,1,0,'active']]);
  f.data.roomsV2[OTHER].access.seats=['uidStaff','more'];f.state.now+=HOUR;await f.tick();
  assert.equal(f.tables.workboard_site_usage_v1.length,1,'続けて呼ばれても測り直さない');
  f.state.now+=DAY-HOUR;await f.tick();
  assert.deepEqual(rows().map(row=>row[0]+row[2]),['2027-032','2027-031','2027-042','2027-042']);
  const seen=await f.call('site','usage');
  assert.deepEqual([seen.http,seen.days.length,seen.days[0].day,seen.months],[200,2,'2027-04-01',['2027-04','2027-03']]);
  assert.deepEqual((await f.call('site','billing',{month:'2027-03'})).rows.map(row=>[row.name,row.people]).sort((a,b)=>a[1]-b[1]),[['別の会社',1],['合成株式会社',2]]);
  assert.equal((await f.call('site','billing',{month:'2027-13'})).http,400);
});

test('計測を読む許可が無いときは、0ではなく空にする',async()=>{
  const f=fixture();f.state.metrics=false;await f.tick();
  const [row]=f.tables.workboard_site_usage_v1;
  assert.deepEqual([row.firebase_bytes,row.firebase_sent,row.firebase_connections,row.file_bytes],[null,null,null,3000000]);
});

test('1つの作業が止まっても、残りは進み、種類だけが記録に残る',async t=>{
  const f=fixture(),logged=t.mock.method(console,'error',()=>{});
  f.state.refuseProject=true;await f.tick();
  assert.equal(f.tables.workboard_site_usage_v1.length,1);
  assert.deepEqual(logged.mock.calls.map(call=>call.arguments),[['board-site allowSecondFactor: auth/insufficient-permission']]);
});

test('全体の管理者だけが使える',async()=>{
  const f=fixture();
  for(const [token,action,payload] of [['boss','usage',{}],['boss','billing',{month:'2027-03'}],['boss','remove',ended],['nobody','remove',ended]])assert.equal((await f.call(token,action,payload)).http,403,`${token} ${action}`);
  assert.deepEqual([f.removed,f.deleted],[[],[]]);
  f.store.state.budget={status:'limit',retryAfter:10};assert.equal((await f.call('site','usage')).http,429);
});

test('停止から30日、予約から24時間、名前の一致がそろうまで消さない',async()=>{
  const now=fixture().state.now,plan={name:'合成株式会社',seats:5,departments:2},cases=[
    ['停止していない',{paused:undefined},409],['停止から日が浅い',{paused:{at:now-29*DAY}},409],['予約していない',{closing:{at:1,lastDay:'2027-02-18'}},409],['予約したばかり',{closing:{at:1,lastDay:'2027-02-18',armedAt:now-23*HOUR}},409],
    ['停止より前の予約',{closing:{at:1,lastDay:'2027-02-18',armedAt:now-41*DAY}},409],['登録がない',{plan:undefined},404],['名前が違う',{plan:{...plan,name:'似た会社'}},400]];
  for(const [label,change,http] of cases){const f=fixture(change);assert.equal((await f.call('site','remove',ended)).http,http,label);assert.deepEqual([f.removed,f.deleted,f.stored.size],[[],[],3],label);}
  const f=fixture();
  for(const payload of [{company:D,name:'x'},{company:P,name:'x'},{company:A},{...ended,extra:1},{company:'../x',name:'x'}])assert.equal((await f.call('site','remove',payload)).http,400);
  f.data.roomsV2[A].access.members.uidSite=member('admin','運営');
  assert.equal((await f.call('site','remove',ended)).http,403,'自分が入っている企業は消せない');
});

test('企業と、その部署と限定プロジェクトだけを消し、ほかの企業は変えない',async()=>{
  const f=fixture(),other=structuredClone([f.data.roomsV2[OTHER],f.data.roomsV2['p-other'],f.data.companies[OTHER],f.data.messagingV1[OTHER]]);
  const result=await f.call('site','remove',ended);
  assert.deepEqual(result,{http:200,status:'ok',places:3,accounts:1,files:2});
  assert.deepEqual(Object.keys(f.data.roomsV2),[OTHER,'p-other']);assert.deepEqual([f.data.roomsV2[OTHER],f.data.roomsV2['p-other'],f.data.companies[OTHER],f.data.messagingV1[OTHER]],other);
  assert.deepEqual(f.data.userBoards,{uidStaff:{[OTHER]:true}});assert.deepEqual(f.deleted,['uidBoss'],'ほかの企業でも使っている人のアカウントは残す');
  assert.deepEqual([Object.keys(f.data.intakeForms),Object.keys(f.data.intakeStatus),Object.keys(f.data.siteInquiries),Object.keys(f.data.messagingV1),Object.keys(f.data.messagingAccessV1),f.data.messagingRosterV1],[['form2'],[OTHER],['q2'],[OTHER],[OTHER],undefined]);
  assert.deepEqual([[...f.stored],f.forgotten.sort(),f.data.companies[A]],[['f3'],[A,D,P].sort(),undefined]);
  const [log]=Object.values(f.data.siteAudit);assert.deepEqual([log.action,log.uid,log.target],['company.remove','uidSite',A]);assert.match(log.detail,/合成株式会社：3か所・1人・添付2件/);
  assert.equal((await f.call('site','remove',ended)).http,404,'消した後にもう一度は動かない');
});

test('途中で止まったときは、企業の登録を残し、続きから消せる',async()=>{
  const f=fixture();f.state.stopAt=`roomsV2/${A}`;
  assert.equal((await f.call('site','remove',ended)).http,503);
  assert.ok(f.data.companies[A]&&f.data.roomsV2[A]);assert.equal(Object.keys(f.data.siteAudit).length,0);
  f.state.stopAt='';f.deleted.length=0;
  assert.equal((await f.call('site','remove',ended)).status,'ok');
  assert.deepEqual([f.data.roomsV2[A],f.data.companies[A],f.deleted],[undefined,undefined,['uidBoss']]);
  const g=fixture();g.state.shallow=false;assert.equal((await g.call('site','remove',ended)).http,503,'場所の一覧を読めないときは始めない');assert.deepEqual([g.removed,g.stored.size],[[],3]);
});

test('認証アプリのコードを使えるようにする設定は、1回だけ整える',async()=>{
  const f=fixture();await f.tick();
  assert.deepEqual(f.state.project,{multiFactorConfig:{state:'ENABLED',providerConfigs:[{state:'ENABLED',totpProviderConfig:{adjacentIntervals:1}}]}});
  f.state.now+=DAY;await f.tick();assert.equal(f.state.updates,1);
});

test('企業の管理者は、自分の企業だけを使うメンバーの2段階認証を外せる',async()=>{
  const f=fixture({paused:undefined,closing:undefined}),ask=(token,uid,company=A)=>f.call(token,'releaseMember',{company,uid});
  f.data.roomsV2[A].access.members.uidNew=member('editor','新人');f.data.userBoards.uidNew={[A]:true,[D]:true,[P]:true};
  assert.equal((await ask('boss','uidNew')).http,200);assert.deepEqual(f.cleared,['uidNew']);
  for(const [token,uid,company,http,label] of [['boss','uidStaff',A,409,'ほかの企業でも使う人'],['boss','uidBoss',A,403,'自分'],['staff','uidNew',A,403,'管理者でない'],['boss','uidStaff',OTHER,403,'ほかの企業'],['boss','uidGone',A,404,'いない人'],['boss','uidNew',D,400,'部署'],['nobody','uidNew',A,403,'知らない人']])
    assert.equal((await ask(token,uid,company)).http,http,label);
  f.data.roomsV2[A].access.secondFactor=true;assert.equal((await ask('boss','uidNew')).http,403,'求めている企業では、本人も使っていること');
  delete f.data.roomsV2[A].access.secondFactor;f.data.siteAdmins.uidNew=true;assert.equal((await ask('boss','uidNew')).http,409,'全体の管理者');
  assert.deepEqual(f.cleared,['uidNew']);
});

test('全体の管理者は、メールアドレスを指定して外し、記録が残る',async()=>{
  const f=fixture(),ask=(token,email)=>f.call(token,'release',{email});
  assert.equal((await ask('boss','boss@example.com')).http,403);assert.equal((await ask('site','none@example.com')).http,404);assert.equal((await ask('site','x')).http,400);assert.deepEqual(f.cleared,[]);
  assert.equal((await ask('site','boss@example.com')).http,200);assert.deepEqual(f.cleared,['uidBoss']);
  const [log]=Object.values(f.data.siteAudit);assert.deepEqual([log.action,log.uid,log.target],['site.release','uidSite','uidBoss']);
});

test('設定がないときは動かない',async()=>{
  const never=()=>{throw new Error('must not run');};
  for(const env of [{},{WORKBOARD_MESSAGING_ENABLED:'true'}]){
    const response=await createBoardSiteRuntime({getEnv:name=>env[name],cert:never,initializeApp:never,getAuth:never,getDatabase:never,deleteApp:never,createSupabase:never,createVerifier:never})(new Request('https://site.example.test/'));
    assert.deepEqual([response.status,await response.json()],[503,{status:'unavailable'}]);
  }
});

test('予約した異動を前の日の夜に入れ替え、期間が終わった権限を外す。企業の管理者と、まだ先の予約は変えない',async()=>{
  const f=fixture(),room=f.data.roomsV2[A],now=f.state.now;
  room.access.departments={[D]:{name:'総務課',slot:1},'d-new':{name:'経理課',slot:2},'d-old':{name:'旧部署',archivedAt:1}};
  room.access.members.uidLate={role:'viewer',name:'監査'};
  for(const id of ['d-new','d-old'])f.data.roomsV2[id]={access:{origin:{from:A,company:A},members:{uidBoss:member('admin','社長')}},shared:{meta:{users:['社長']}}};
  Object.assign(f.data.roomsV2[D].access.members,{uidStaff:member('editor','社員'),uidLate:{role:'viewer',name:'監査',until:now-1},uidOpen:{role:'viewer',name:'他',until:now+DAY}});
  Object.assign(f.data.roomsV2[P].access.members,{uidStaff:member('editor','社員')});
  const move=change=>({uid:'uidStaff',name:'社員',date:'2027-04-01',roles:{[D]:'none','d-new':'editor','d-old':'editor'},by:'社長',byUid:'uidBoss',at:1,...change});
  room.access.moves={m1:move(),m2:move({date:'2027-04-02',roles:{[D]:'viewer'}}),m3:move({uid:'uidBoss',name:'社長',roles:{[D]:'none'}}),m4:move({uid:'uidGone',name:'退職'})};
  await f.tick();
  assert.deepEqual(Object.keys(f.data.roomsV2[D].access.members),['uidBoss','uidOpen']);
  assert.deepEqual(f.data.roomsV2[P].access.members,{uidBoss:member('admin','社長')},'部署の中の限定プロジェクトからも外れる');
  assert.deepEqual([f.data.roomsV2['d-new'].access.members.uidStaff,f.data.roomsV2['d-new'].shared.meta.users],[member('editor','社員'),['社長','社員']]);
  assert.equal(f.data.roomsV2['d-old'].access.members.uidStaff,undefined);
  assert.deepEqual([Object.keys(room.access.moves),f.data.userBoards.uidStaff],[['m2'],{[A]:true,[OTHER]:true,'d-new':true}]);
  assert.deepEqual(Object.values(room.audit).map(item=>[item.action,item.name,item.target,item.detail]),[['member.expire','監査','監査','総務課'],['member.move','社長','社員','総務課：なし'],['member.move','社長','社員','経理課：編集者']]);
  assert.equal(f.tables.workboard_site_usage_v1.length,1);
});

test('会話の保存期間は、決めてから30日たつまで何も消さない',()=>{
  const now=Date.parse('2027-03-31T00:00:00Z'),keep=change=>({months:12,at:now-31*DAY,...change});
  assert.equal(messageCutoff(keep(),now),Date.parse('2026-03-31T00:00:00Z'));
  assert.equal(messageCutoff(keep({months:36}),now),Date.parse('2024-03-31T00:00:00Z'));
  for(const value of [null,undefined,keep({at:now-29*DAY}),keep({months:1}),keep({months:0}),keep({at:0}),keep({at:undefined}),{months:12}])assert.equal(messageCutoff(value,now),0);
});

test('保存期間を過ぎたメッセージだけを、付いていた添付とリアクションごと消す',async()=>{
  const f=fixture(),now=f.state.now,G='group_g_1',old=now-400*DAY,recent=now-300*DAY;
  const tree=()=>({control:{[G]:{id:G}},messages:{[G]:{m1:{createdAt:old,attachmentIds:['f3']},m2:{createdAt:recent}}},reactions:{[G]:{m1:{x:'like'},m2:{x:'like'}}},confirmationReceipts:{[G]:{m1:{1:{x:1}}}}});
  f.data.messagingV1[OTHER]=tree();f.data.messagingV1[A]=tree();
  f.data.roomsV2[OTHER].access.messageKeep={months:12,at:now-10*DAY};
  await f.tick();assert.deepEqual([Object.keys(f.data.messagingV1[OTHER].messages[G]),f.stored.size],[['m1','m2'],3],'30日のうちは消さない');
  f.data.roomsV2[OTHER].access.messageKeep.at=now-31*DAY;f.state.now+=DAY;await f.tick();
  const left=f.data.messagingV1[OTHER];
  assert.deepEqual([Object.keys(left.messages[G]),Object.keys(left.reactions[G]),left.confirmationReceipts,[...f.stored],f.tables.workboard_attachments_v1.map(row=>row.attachment_id)],[['m2'],['m2'],undefined,['f1','f2'],['f1','f2']]);
  assert.deepEqual(Object.keys(f.data.messagingV1[A].messages[G]),['m1','m2'],'期間を決めていない企業は変えない');
});

test('利用を停止した人だけの記録を消す。仕事の記録と、ほかの企業の分は残す',async()=>{
  const f=fixture(),person='p_'+'a'.repeat(32),room=f.data.roomsV2[A];
  delete f.data.companies[A].paused;delete f.data.companies[A].closing;
  assert.equal((await f.call('boss','forgetPerson',{company:A,uid:'uidStaff'})).status,'conflict','使っている人');
  delete room.access.members.uidStaff;
  assert.equal((await f.call('boss','forgetPerson',{company:A,uid:'uidStaff'})).status,'missing','使った跡がない人');
  Object.assign(room,{personal:{uidStaff:{todos:1},uidBoss:{todos:1}},people:{uidStaff:{title:'主任'}},absences:{uidStaff:{from:1}},audit:{x:{uid:'uidStaff',name:'社員'}}});room.shared.tasks.t1.assignee='社員';
  room.access.logins={uidStaff:{s1:{seen:1}},uidBoss:{s1:{seen:1}}};f.data.roomsV2[D].personal={uidStaff:{inbox:1}};
  f.data.messagingAccessV1[A]={uidStaff:{personId:person}};f.data.messagingV1[A]={personal:{[person]:{g:1}},messages:{g:{m:{senderId:person}}}};
  f.tables.workboard_push_devices_v1.push({room_id:A,uid:'uidStaff'},{room_id:OTHER,uid:'uidStaff'},{room_id:A,uid:'uidBoss'});
  for(const [token,uid] of [['staff','uidStaff'],['site','uidStaff'],['boss','uidBoss']])assert.equal((await f.call(token,'forgetPerson',{company:A,uid})).http,403,token);
  const done=await f.call('boss','forgetPerson',{company:A,uid:'uidStaff'});
  assert.deepEqual([done.status,done.account,f.deleted],['ok',false,[]],'ほかの企業でも使う人のアカウントは残す');
  assert.deepEqual([room.personal,room.people,room.absences,room.access.logins,f.data.roomsV2[D].personal,f.data.messagingAccessV1[A]],[{uidBoss:{todos:1}},undefined,undefined,{uidBoss:{s1:{seen:1}}},undefined,undefined]);
  assert.deepEqual([room.shared.tasks.t1.assignee,room.audit.x.name,f.data.messagingV1[A]],['社員','社員',{messages:{g:{m:{senderId:person}}}}]);
  assert.deepEqual([f.data.userBoards.uidStaff,f.tables.workboard_push_devices_v1],[{[OTHER]:true},[{room_id:OTHER,uid:'uidStaff'},{room_id:A,uid:'uidBoss'}]]);
  room.access.logins.uidGone={s1:{seen:1}};
  assert.equal((await f.call('boss','forgetPerson',{company:A,uid:'uidGone'})).account,true);assert.deepEqual(f.deleted,['uidGone']);
});

test('稼働状況のお知らせは、全体の管理者だけが載せ、だれでも読める',async()=>{
  const f=fixture(),from=(headers={Origin:origin})=>f.handle(new Request('https://site.example.test/',{headers})),read=async()=>(await (await from()).json()).incidents;
  const first={id:null,title:'添付が開けません',body:'原因を調べています。',state:'checking'};
  assert.deepEqual(await read(),[]);
  assert.equal((await from({Origin:'https://other.example.test'})).status,403);
  assert.equal((await f.call('boss','incident',first)).http,403);
  for(const wrong of [{title:''},{title:' 空白'},{title:'長'.repeat(61)},{body:'長'.repeat(501)},{state:'gone'},{id:'1'},{more:1}])assert.equal((await f.call('site','incident',{...first,...wrong})).http,400,JSON.stringify(wrong));
  assert.equal((await f.call('site','incident',first)).status,'ok');
  const [row]=await read();
  assert.deepEqual([row.title,row.state,row.started_at===row.updated_at],['添付が開けません','checking',true]);
  f.state.now+=HOUR;
  assert.equal((await f.call('site','incident',{...first,id:row.id,body:'直りました。',state:'done'})).status,'ok');
  const [next]=await read();
  assert.deepEqual([next.state,next.body,next.started_at,next.updated_at>row.updated_at],['done','直りました。',row.started_at,true]);
  assert.equal((await f.call('site','incident',{...first,id:'00000000-0000-4000-8000-000000000000'})).http,404);
  assert.deepEqual(Object.values(f.data.siteAudit).map(item=>[item.action,item.detail,item.uid]),[['site.incident',first.title,'uidSite'],['site.incident',first.title,'uidSite']]);
  f.state.now+=32*DAY;assert.deepEqual(await read(),[],'古いお知らせは出さない');
});

const NIGHT=Date.parse('2027-04-05T00:10:00+09:00');
const unzip=async blob=>JSON.parse(await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).text());
const backups=f=>f.tables.workboard_backups_v1,jobOf=(f,job)=>f.tables.workboard_jobs_v1.find(row=>row.job===job);
async function night(f,at=NIGHT){f.state.now=at;await f.tick();}

test('夜の間に、使い終えた枝を除くすべての場所を1つずつ取り、読み直して同じ中身と確かめる',async()=>{
  const f=fixture();f.data.rooms={old:{x:1}};f.data.roomsV2[A].shared.tasks['日本語']={title:'漢字 🎍'};
  await night(f);
  const names=backups(f).map(row=>`${row.kind}/${row.place}`).sort();
  assert.ok(names.includes('branch/companies')&&names.includes('branch/userBoards')&&names.includes(`room/${P}`)&&names.includes(`messages/${A}`));
  assert.ok(!names.some(name=>name.startsWith('branch/rooms')||name==='branch/messagingV1'));
  assert.deepEqual(await unzip(f.blobs.get(backups(f).find(row=>row.place===A&&row.kind==='room').path)),f.data.roomsV2[A]);
  assert.equal(backups(f).find(row=>row.place===P).company,A,'限定プロジェクトも、解約のときに消せるよう企業を残す');
  assert.match(jobOf(f,'backup').note,/^\d+か所・0\.0MB・1日分$/);assert.ok(jobOf(f,'backup').ok_at);
  const count=f.blobs.size;f.state.reads=[];await night(f,NIGHT+10*60000);
  assert.equal(f.blobs.size,count);assert.ok(f.state.reads.every(path=>['','messagingV1'].includes(path)),'取り終えた後は、中身を読まない');
});

test('続けて呼ばれても10分に1回だけ動き、昼は控えを取らない',async()=>{
  const f=fixture();await night(f);const made=backups(f).length;f.data.roomsV2.later={shared:{}};
  await night(f,NIGHT+60000);assert.equal(backups(f).length,made);
  await night(f,NIGHT+11*60000);assert.equal(backups(f).length,made+1,'夜の間に増えた場所も取る');
  const noon=Date.parse('2027-04-05T12:00:00+09:00'),day=fixture();await night(day,noon);assert.equal(backups(day).length,made,'まだ1つも無ければ昼でも取る');
  day.data.roomsV2.later={shared:{}};await night(day,noon+HOUR);assert.equal(backups(day).length,made,'新しい控えがあれば、昼は取らない');
  await night(day,noon+31*HOUR);assert.equal(backups(day).length,2*made+1,'夜に取れないまま日がたてば、昼でも取る');
});

test('取れない場所があれば「終わった」としない。次の回に残りだけを続ける',async t=>{
  t.mock.method(console,'error',()=>{});
  const f=fixture();f.state.unreadable=`roomsV2/${D}`;await night(f);
  assert.equal(jobOf(f,'backup').ok_at,null);assert.match(jobOf(f,'backup').note,/^残り1か所（1か所は取れませんでした）$/);
  f.state.unreadable='';await night(f,NIGHT+10*60000);assert.ok(jobOf(f,'backup').ok_at);
  const g=fixture();g.store.state.broken='upload';await night(g);assert.equal(backups(g).length,0);assert.equal(jobOf(g,'backup').ok_at,null);
});

test('直近7日と、日曜の分を5回残し、古い控えは中身ごと消す',async()=>{
  const f=fixture();for(let day=0;day<50;day++)await night(f,NIGHT+day*DAY);
  const days=[...new Set(backups(f).map(row=>row.day))].sort(),last='2027-05-24';
  assert.equal(days.at(-1),last);assert.equal(days.filter(day=>Date.parse(last)-Date.parse(day)<7*DAY).length,7);
  assert.ok(days.slice(0,-7).every(day=>new Date(day).getUTCDay()===0));assert.ok(Date.parse(last)-Date.parse(days[0])<=35*DAY);
  assert.equal(f.blobs.size,backups(f).length);
});

test('量が上限を超えたら古い日から減らし、直近3日は残す',()=>{
  assert.deepEqual(daysWithin(new Map([['2027-04-01',60],['2027-04-02',60],['2027-04-03',10]]),100),['2027-04-03','2027-04-02','2027-04-01']);
  assert.deepEqual(daysWithin(new Map([['2027-04-01',60],['2027-04-02',60],['2027-04-03',10],['2027-04-04',10],['2027-04-05',10]]),100),['2027-04-05','2027-04-04','2027-04-03','2027-04-02']);
});

test('企業の管理者だけが、自分が入っている場所の自動の控えを受け取れ、記録に残る',async()=>{
  const f=fixture({paused:undefined,closing:undefined});f.data.companies[A].paused=null;delete f.data.companies[A].paused;
  f.data.roomsV2[P].access.members={uidStaff:member('admin','社員')};await night(f);
  const seen=await f.call('boss','backups',{company:A});
  assert.deepEqual(seen.days.map(day=>[day.day,day.places.map(place=>place.id).sort()]),[['2027-04-05',[A,D].sort()]],'入っていない限定プロジェクトは名前も出さない');
  const {file}=await f.call('boss','backup',{company:A,day:'2027-04-05',place:A});
  assert.equal(file.format,'work-board-backup');assert.deepEqual(file.data.shared.tasks,f.data.roomsV2[A].shared.tasks);
  assert.ok(!JSON.stringify(file).includes('access')&&!file.data.shared.intakeForm);
  assert.deepEqual(Object.values(f.data.roomsV2[A].audit).map(item=>[item.action,item.target,item.uid]),[['backup.open','全社','uidBoss']]);
  for(const [who,company,place,http] of [['staff',A,A,403],['staff',OTHER,A,404],['boss',OTHER,OTHER,403],['boss',A,P,404],['boss',A,OTHER,404]])
    assert.equal((await f.call(who,'backup',{company,day:'2027-04-05',place})).http,http,`${who} ${company} ${place}`);
  assert.equal((await f.call('staff','backups',{company:A})).http,403);
});

test('解約した企業を消すと、その企業の控えも消える',async()=>{
  const f=fixture();await night(f);assert.ok(backups(f).some(row=>row.company===A));
  assert.equal((await f.call('site','remove',ended)).status,'ok');
  assert.ok(!backups(f).some(row=>row.company===A)&&backups(f).some(row=>row.company===OTHER));assert.equal(f.blobs.size,backups(f).length);
});

test('外からの見張りには、動いているかどうかだけを返す',async()=>{
  const f=fixture(),open=async()=>(await f.handle(new Request('https://site.example.test/',{headers:{Origin:origin}}))).json();
  assert.deepEqual((await open()).fresh,{site:false,backup:false});
  await f.tick();await night(f);f.state.now+=60000;assert.deepEqual((await open()).fresh,{site:true,backup:true});
  f.state.now+=31*HOUR;const stopped=await open();assert.deepEqual(stopped.fresh,{site:false,backup:false});
  assert.deepEqual(Object.keys(stopped).sort(),['fresh','incidents','status']);
  assert.deepEqual((await f.call('site','usage')).jobs.map(row=>row.job).sort(),['backup','site']);
});

test('1日分の控えから、データベース全体を組み立て直せる',async()=>{
  const f=fixture();f.data.rooms={old:{x:1}};await night(f);
  const files=await Promise.all([...f.blobs].map(async([path,blob])=>({name:path.split('/')[1],bytes:Buffer.from(await blob.arrayBuffer())}))),{rooms,...rest}=structuredClone(f.data);
  assert.deepEqual(assemble(files),rest);
  assert.throws(()=>assemble(files.slice(0,1)),/そろっていません/);
});
