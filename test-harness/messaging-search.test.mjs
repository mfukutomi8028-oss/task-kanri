// すべての会話から探すときと、1つの会話を書き出すときの、読む量と順番を確かめる。
import test from 'node:test';
import assert from 'node:assert/strict';
import {messageIdFor} from '../workspace-messaging-core.js';
import {readWholeConversation,searchConversations} from '../workspace-messaging-search.js';
const p='p_'+'a'.repeat(32),roomId='roomA',idOf=n=>'group_g_'+String(n).repeat(32);
const message=(n,body,extra={})=>({id:messageIdFor(p,'q_'+n.toString(16).padStart(32,'0')),senderId:p,body,createdAt:1000+n,revision:1,refs:[],replyTo:null,attachmentIds:[],confirmationRequested:false,...extra});
function server(rooms){
  const calls=[];
  return {calls,async readHistory({conversationId,before,limit}){
    calls.push(conversationId);const all=rooms[conversationId];if(!all)return {status:'forbidden'};
    const messages=all.filter(m=>!before||m.createdAt<before.createdAt).slice(-limit),hasMore=messages.length===limit;
    return {status:'ok',joinedAt:1,messages,hasMore,nextCursor:hasMore?{createdAt:messages[0].createdAt,id:messages[0].id}:null};
  }};
}
const row=(n,at)=>({id:idOf(n),title:'会話'+n,lastMessageAt:at,updatedAt:at});
const long=Array.from({length:120},(_,i)=>message(i,i%60===0?'見積もりの件':'連絡'));

test('期間の中だけを、新しい順に返す。動きのない会話は読まない',async()=>{
  const f=server({[idOf(1)]:long,[idOf(2)]:[message(200,'見積もりを送りました'),message(201,'見積もり',{deletedAt:1300,body:undefined})],[idOf(3)]:[message(1,'見積もり')]});
  const found=await searchConversations({conversations:[row(1,1119),row(2,1201),row(3,1001)],readHistory:f.readHistory,roomId,since:1050,matches:m=>m.body.includes('見積もり')});
  assert.deepEqual([found.status,found.complete,found.conversations],['ok',true,2]);
  assert.deepEqual(found.hits.map(hit=>[hit.title,hit.message.createdAt]),[['会話2',1200],['会話1',1060]]);
  assert.deepEqual(f.calls.filter(id=>id===idOf(1)).length,2,'期間より前のページは読まない');assert.equal(f.calls.includes(idOf(3)),false);
});
test('読めない会話があれば、全部は探せていないと伝える。1つも読めなければ失敗とする',async()=>{
  const f=server({[idOf(1)]:[message(5,'見積もり')]}),ask=conversations=>searchConversations({conversations,readHistory:f.readHistory,roomId,since:0,matches:()=>true});
  assert.deepEqual((({status,complete,hits})=>[status,complete,hits.length])(await ask([row(1,9),row(2,9)])),['ok',false,1]);
  assert.deepEqual(await ask([row(2,9)]),{status:'unavailable'});
});
test('とても長い会話は途中で止め、そのことを伝える',async()=>{
  const f=server({[idOf(1)]:Array.from({length:900},(_,i)=>message(i,'連絡'))});
  const found=await searchConversations({conversations:[row(1,9999)],readHistory:f.readHistory,roomId,since:0,matches:()=>false});
  assert.deepEqual([found.complete,f.calls.length],[false,10]);
});
test('利用者が替わったら止める',async()=>{
  const f=server({[idOf(1)]:long});let reads=0;
  assert.deepEqual(await searchConversations({conversations:[row(1,9999)],readHistory:f.readHistory,roomId,since:0,matches:()=>true,current:()=>reads++<1}),{status:'locked'});
});
test('1つの会話を、古い順に最後まで読む',async()=>{
  const f=server({[idOf(1)]:long}),whole=await readWholeConversation({roomId,conversationId:idOf(1),readHistory:f.readHistory});
  assert.deepEqual([whole.status,whole.complete,whole.messages.length,whole.messages[0].createdAt,whole.messages.at(-1).createdAt],['ok',true,120,1000,1119]);
  assert.deepEqual(await readWholeConversation({roomId,conversationId:idOf(2),readHistory:f.readHistory}),{status:'unavailable'});
});
