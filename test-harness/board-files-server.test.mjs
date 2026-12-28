// タスクと文書への添付のサーバー側。本物の代わりに、記憶だけのFirebaseとSupabaseで通しの動きを確かめる。
// 台帳のSQLそのものは messaging-postgres-regression.sh が本物のPostgreSQLで確かめる。
import test from 'node:test';
import assert from 'node:assert/strict';
import {createBoardFilesAdapters,createBoardFilesRuntime} from '../security/board-files-runtime.mjs';
import {createBoardFilesHandler} from '../security/board-files.mjs';

const origin='https://board.example.test',request1='q_'+'1'.repeat(32),request2='q_'+'2'.repeat(32);
const bytes=new TextEncoder().encode('合成の覚え書き');
const clone=value=>value===undefined?undefined:structuredClone(value);
function fixture(){
  const users={'token-admin':'uidAdmin','token-viewer':'uidViewer','token-other':'uidOther','token-anon':'uidAnon'};
  const data={roomsV2:{alpha:{access:{members:{uidAdmin:{role:'admin',name:'合成管理'},uidViewer:{role:'viewer',name:'合成閲覧'},uidAnon:{role:'editor',name:'合成匿名'}}},shared:{tasks:{t1:{title:'台数を確認する'}}},documents:{index:{doc1:{title:'手順書'}}}},
    beta:{access:{members:{uidOther:{role:'admin',name:'別の人'}}},shared:{tasks:{t1:{title:'別のボード'}}}}},
    messagingAccessV1:{alpha:{uidAdmin:{uid:'uidAdmin',roomId:'alpha',active:true,approved:true,personId:'p_'+'a'.repeat(32)}}}};
  const at=path=>path.split('/').reduce((node,key)=>node?.[key],data);
  const rows=new Map(),objects=new Map(),state={budget:{status:'ok'},downloads:0,failWrite:0,failAttach:0,failRemove:0,afterPut:null,uploaders:[]};
  const auth={verifyIdToken:async(token,revoked)=>{assert.equal(revoked,true);const uid=users[token];if(!uid)throw Error('bad token');return {uid,firebase:{sign_in_provider:uid==='uidAnon'?'anonymous':'password'}};}};
  const database={ref:(path='')=>({get:async()=>({val:()=>clone(at(path))??null}),
    update:async values=>{if(state.failWrite-->0)throw Error('write');for(const [key,value] of Object.entries(values)){const parts=key.split('/'),last=parts.pop();let node=data;for(const part of parts)node=node[part]??={};if(value===null)delete node[last];else node[last]=clone(value);}}})};
  const rpc={
    workboard_reserve_messaging_request_v2:args=>{assert.ok(args.p_units>=1);return state.budget;},
    workboard_reserve_attachment_download_v1:()=>{state.downloads++;return {status:'ok'};},
    workboard_reserve_attachment_v1(args){
      assert.equal(args.p_conversation_id,'board_files');state.uploaders.push(args.p_uploader_id);
      const found=[...rows.values()].find(row=>row.room_id===args.p_room_id&&row.uploader_id===args.p_uploader_id&&row.request_id===args.p_request_id);
      if(found)return ['deleting','deleted'].includes(found.state)||found.filename!==args.p_filename?{status:'conflict'}:{status:'ok',attachmentId:found.attachment_id};
      const id=`00000000-0000-4000-8000-${String(rows.size+1).padStart(12,'0')}`;
      rows.set(id,{attachment_id:id,room_id:args.p_room_id,conversation_id:args.p_conversation_id,uploader_id:args.p_uploader_id,membership_joined_at:args.p_joined_at,request_id:args.p_request_id,request_slot:0,filename:args.p_filename,mime:args.p_mime,declared_bytes:args.p_bytes,state:'reserved',expires_at:new Date(Date.now()+60000).toISOString(),actual_bytes:null,sha256:null,message_id:null});
      return {status:'ok',attachmentId:id};
    },
    workboard_finalize_attachment_v1(args){Object.assign(rows.get(args.p_attachment_id),{state:'ready',actual_bytes:args.p_actual_bytes,sha256:args.p_sha256});return {status:'ok'};},
    workboard_attach_board_file_v1(args){if(state.failAttach-->0)return {status:'unavailable'};const row=rows.get(args.p_attachment_id);if(row.state==='attached')return {status:row.message_id==='board:'+args.p_target?'ok':'conflict'};Object.assign(row,{state:'attached',message_id:'board:'+args.p_target});return {status:'ok'};},
    workboard_remove_board_file_v1(args){const row=rows.get(args.p_attachment_id);if(row.room_id!==args.p_room_id)return {status:'missing'};if(args.p_stage==='start')row.state='deleting';else{if(objects.has(args.p_attachment_id))return {status:'object-present'};row.state='deleted';}return {status:'ok'};},
    workboard_attachment_usage_v1:()=>({status:'ok',globalBytes:30,personBytes:9,conversationBytes:20,dailyBytes:10,limitBytes:800000000,warnBytes:600000000,cleanupBytes:720000000,dailyLimitBytes:20000000})
  };
  const supabase={rpc:async(name,args)=>({data:rpc[name](args),error:null}),from:()=>({select:()=>({eq:(_field,id)=>({maybeSingle:async()=>({data:clone(rows.get(id))??null,error:null})})})}),
    storage:{from:()=>({upload:async(id,value,options)=>{assert.equal(options.upsert,false);if(objects.has(id))return {error:Error('exists')};objects.set(id,value.slice());state.afterPut?.();return {data:{path:id}};},download:async id=>objects.has(id)?{data:new Blob([objects.get(id)])}:{error:Error('missing')},remove:async([id])=>{if(state.failRemove-->0)return {error:Error('remove')};objects.delete(id);return {data:[]};}})}};
  const handle=createBoardFilesHandler({allowedOrigins:[origin],service:createBoardFilesAdapters({auth,database,supabase})});
  const headers=token=>({Origin:origin,Authorization:'Bearer '+token});
  const call=async(token,action,payload)=>{const response=await handle(new Request('https://files.example.test/',{method:'POST',headers:{...headers(token),'Content-Type':'application/json'},body:JSON.stringify({action,payload})}));return response.headers.get('Content-Type')==='application/octet-stream'?{http:response.status,status:'ok',name:decodeURIComponent(response.headers.get('X-Workboard-Filename')),mime:response.headers.get('X-Workboard-Mime'),bytes:new Uint8Array(await response.arrayBuffer())}:{http:response.status,...await response.json()};};
  const upload=async(token,change={},body=bytes)=>{const response=await handle(new Request('https://files.example.test/',{method:'POST',duplex:'half',headers:{...headers(token),'Content-Type':'application/octet-stream','X-Workboard-Upload':encodeURIComponent(JSON.stringify({board:'alpha',kind:'task',target:'t1',requestId:request1,filename:'覚え書き.txt',mime:'text/plain',declaredBytes:body.byteLength,...change}))},body}));return {http:response.status,...await response.json()};};
  return {data,rows,objects,state,handle,call,upload,files:()=>data.roomsV2.alpha.files??{}};
}

test('付けたファイルは一覧に載り、同じボードの人だけが開ける',async()=>{
  const f=fixture(),sent=await f.upload('token-admin');
  assert.equal(sent.status,'ok');assert.equal(sent.by,'合成管理');
  assert.deepEqual(Object.keys(f.files().t_t1),[sent.id]);
  assert.equal(f.rows.get(sent.id).message_id,'board:task:t1');
  assert.deepEqual(f.state.uploaders,['p_'+'a'.repeat(32)],'メッセージと同じ番号で数え、1日の上限を合わせる');
  const place={board:'alpha',kind:'task',target:'t1',id:sent.id};
  const opened=await f.call('token-viewer','download',place);
  assert.equal(opened.name,'覚え書き.txt');assert.deepEqual(opened.bytes,bytes);
  for(const [token,change,http] of [['token-other',{},403],['token-anon',{},403],['wrong',{},403],['token-other',{board:'beta'},404],['token-admin',{target:'t2'},404]])
    assert.equal((await f.call(token,'download',{...place,...change})).http,http,token+JSON.stringify(change));
  assert.equal(f.state.downloads,1,'断った要求では中身を読まない');
});

test('閲覧だけの人は付けることも消すこともできず、無いタスクには付けられない',async()=>{
  const f=fixture(),sent=await f.upload('token-admin'),place={board:'alpha',kind:'task',target:'t1',id:sent.id};
  assert.equal((await f.upload('token-viewer',{requestId:request2})).http,403);
  assert.equal((await f.call('token-viewer','remove',place)).http,403);
  // 別のボードからは、消えたファイルと同じ答えになり、実物には触れない。
  assert.equal((await f.call('token-other','remove',{...place,board:'beta'})).status,'ok');
  assert.equal(f.rows.get(sent.id).state,'attached');
  assert.equal((await f.upload('token-admin',{requestId:request2,target:'gone'})).http,404);
  assert.equal(f.objects.size,1);
  assert.equal((await f.upload('token-admin',{requestId:request2,kind:'document',target:'doc1'})).status,'ok');
  assert.equal(Object.keys(f.files().d_doc1).length,1);
});

test('形の違う要求、中身と種類の合わないファイルは受け付けない',async()=>{
  const f=fixture();
  for(const change of [{kind:'memo'},{target:'a/b'},{target:''},{board:'../x'},{requestId:'x'},{mime:'text/html',filename:'a.html'},{mime:'image/png',filename:'a.png'},{filename:'a/b.txt'},{declaredBytes:1},{extra:1}])
    assert.equal((await f.upload('token-admin',change)).http,400,JSON.stringify(change));
  assert.equal(f.rows.size,0);
  assert.equal((await f.call('token-admin','usage',{board:'alpha',token:'x'})).http,400);
  assert.equal((await f.call('token-admin','constructor',{board:'alpha'})).http,400);
  const post=(headers,method='POST')=>f.handle(new Request('https://files.example.test/',{method,headers,...(method==='POST'?{body:'{}'}:{})}));
  assert.equal((await post({Origin:'https://evil.example.test',Authorization:'Bearer token-admin'})).status,403);
  assert.equal((await post({Origin:origin})).status,401);
  const preflight=await post({Origin:origin},'OPTIONS');
  assert.equal(preflight.status,204);assert.equal(preflight.headers.get('Access-Control-Allow-Origin'),origin);
});

test('途中で切れても、同じ要求を送り直せば1つだけ残る',async()=>{
  const f=fixture();
  f.state.failWrite=1;assert.equal((await f.upload('token-admin')).http,503);
  assert.deepEqual(f.files(),{});
  f.state.failWrite=0;f.state.failAttach=1;assert.equal((await f.upload('token-admin')).http,503);
  const at=Object.values(f.files().t_t1)[0].at;
  f.state.failAttach=0;const sent=await f.upload('token-admin');
  assert.equal(sent.status,'ok');assert.equal(sent.at,at);
  assert.equal(f.rows.size,1);assert.equal(f.objects.size,1);
  // 同じ番号で中身だけを差し替えることはできない。
  assert.equal((await f.upload('token-admin',{},new TextEncoder().encode('別の中身だよ、これは'))).http,409);
});

test('送っている間に権限が外れたら、一覧に載せない',async()=>{
  const f=fixture();f.state.afterPut=()=>{delete f.data.roomsV2.alpha.access.members.uidAdmin;};
  assert.equal((await f.upload('token-admin')).http,403);assert.deepEqual(f.files(),{});
});

test('消すと実物・容量・一覧の順に無くなり、失敗しても消し直せる',async()=>{
  const f=fixture(),sent=await f.upload('token-admin'),place={board:'alpha',kind:'task',target:'t1',id:sent.id};
  f.state.failRemove=1;assert.equal((await f.call('token-admin','remove',place)).http,503);
  assert.ok(f.files().t_t1[sent.id],'失敗したら一覧に残り、もう一度消せる');
  assert.equal((await f.call('token-admin','download',place)).http,404,'消している途中のファイルは開けない');
  f.state.failRemove=0;assert.equal((await f.call('token-admin','remove',place)).status,'ok');
  assert.equal(f.objects.size,0);assert.equal(f.rows.get(sent.id).state,'deleted');assert.deepEqual(f.files().t_t1,{});
  assert.equal((await f.call('token-admin','remove',place)).status,'ok','2回目も失敗にしない');
});

test('使用量は合計だけを返し、回数の上限では再開までの秒数を伝える',async()=>{
  const f=fixture();
  assert.deepEqual(await f.call('token-viewer','usage',{board:'alpha'}),{http:200,status:'ok',usedBytes:30,boardBytes:20,todayBytes:10,limitBytes:800000000,warnBytes:600000000,dailyLimitBytes:20000000});
  f.state.budget={status:'limit',retryAfter:60};
  assert.deepEqual(await f.call('token-viewer','usage',{board:'alpha'}),{http:429,status:'limit',retryAfter:60});
});

test('設定が無い、または添付が止まっているときは何も開かない',async()=>{
  const never=()=>assert.fail('設定が整うまで接続しない');
  const boot=env=>createBoardFilesRuntime({getEnv:name=>env[name],cert:never,initializeApp:never,getAuth:never,getDatabase:never,deleteApp:never,createSupabase:never})(new Request('https://files.example.test/',{method:'POST',headers:{Origin:origin}}));
  for(const env of [{},{WORKBOARD_MESSAGING_ENABLED:'true'},{WORKBOARD_MESSAGING_ENABLED:'true',WORKBOARD_MESSAGING_ATTACHMENTS_ENABLED:'true'}]){
    const response=await boot(env);assert.equal(response.status,503);assert.deepEqual(await response.json(),{status:'unavailable'});
  }
});
