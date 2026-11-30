// Optional Edge region pin: routing only. JSON requests carry the pin, file
// bytes keep the default route, unknown regions are rejected. Synthetic data.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createMessagingApiTransport,MESSAGING_FUNCTION_REGIONS} from '../workspace-messaging-api.js';
import {resolveMessagingLaunchConfig} from '../origin-messaging-launcher.js';

const endpoint='https://abcdefghijklmnopqrst.supabase.co/functions/v1/workboard-messaging';
const roomId='roomA',personId='p_'+'a'.repeat(32),conversationId='self_'+personId;
const session={getSnapshot:()=>({status:'bound',roomId,personId}),subscribe(fn){fn(this.getSnapshot());return ()=>{};}};

function transport(region){
  const urls=[];
  const fetchImpl=async(url,init)=>{
    urls.push(url);
    const body=init.headers['Content-Type']==='application/json'?JSON.parse(init.body):null;
    if(body?.action==='attachmentDownload')return new Response(new Uint8Array([1,2,3]),{status:200,headers:{'Content-Type':'application/octet-stream','Content-Length':'3','X-Workboard-Mime':'text/plain','X-Workboard-Filename':'a.txt'}});
    return new Response(JSON.stringify({status:'forbidden'}),{status:403,headers:{'Content-Type':'application/json'}});
  };
  return {api:createMessagingApiTransport({endpoint,session,getToken:async()=>'synthetic-token',fetchImpl,...(region===undefined?{}:{region})}),urls};
}

test('without a region every request uses the configured endpoint unchanged',async()=>{
  const {api,urls}=transport();
  await api.readHistory({roomId,conversationId});await api.send({roomId,conversationId,requestId:'q_'+'b'.repeat(32),input:{body:'x'}});
  assert.deepEqual(urls,[endpoint,endpoint]);
});

test('a region pins JSON requests and leaves file uploads and downloads on the default route',async()=>{
  const {api,urls}=transport('us-east-1');
  await api.readHistory({roomId,conversationId});
  await api.readUnread({roomId,conversationId});
  await api.send({roomId,conversationId,requestId:'q_'+'b'.repeat(32),input:{body:'x'}});
  await api.uploadAttachment({roomId,conversationId,requestId:'q_'+'b'.repeat(32),slot:0,filename:'a.txt',mime:'text/plain',file:new Blob(['abc'])});
  const download=await api.downloadAttachment({roomId,conversationId,messageId:'msg_'+personId+'_q_'+'b'.repeat(32),attachmentId:'00000000-0000-4000-8000-000000000001'});
  assert.equal(download.status,'ok');
  const pinned=endpoint+'?forceFunctionRegion=us-east-1';
  assert.deepEqual(urls,[pinned,pinned,pinned,endpoint,endpoint]);
});

test('an unknown or malformed region is rejected instead of being sent',()=>{
  for(const region of ['us-east-9','US-EAST-1','us-east-1&x=1','',' us-east-1',1,{},'eu-west-1','sa-east-1','ap-southeast-1'])
    assert.throws(()=>createMessagingApiTransport({endpoint,session,getToken:async()=>'t',fetchImpl:async()=>{},region}),TypeError);
  assert.deepEqual([...MESSAGING_FUNCTION_REGIONS].sort(),['ap-northeast-1','us-east-1','us-west-1','us-west-2']);
  assert.ok(Object.isFrozen(MESSAGING_FUNCTION_REGIONS));
});

test('launch config keeps its previous shape without a region and disables messaging for an unknown region',()=>{
  const base={enabled:true,endpoint,attachmentsEnabled:true};
  assert.deepEqual(resolveMessagingLaunchConfig(base),{endpoint,attachmentsEnabled:true});
  for(const empty of [undefined,null,''])assert.deepEqual(resolveMessagingLaunchConfig({...base,region:empty}),{endpoint,attachmentsEnabled:true});
  assert.deepEqual(resolveMessagingLaunchConfig({...base,region:'us-east-1'}),{endpoint,attachmentsEnabled:true,region:'us-east-1'});
  for(const region of ['us-east-9','us-east-1?','x',7])assert.equal(resolveMessagingLaunchConfig({...base,region}),null);
});
