// 自分が入っている会話を、期間を区切ってまとめて探す。1つの会話を、書き出すために最後まで読む。
// 読むのは、会話を開いたときと同じ履歴の要求だけ。見られるかどうかは、そのたびにサーバーが確かめる。
import {decodeHistoryPage} from './workspace-messaging-store.js';
// 1日に使える量を1回の検索で使い切らないための上限。会話ごとの上限は、1つの会話だけで使い切らないため。
const MAX_PAGES=40,PAGES_PER_CONVERSATION=10,PARALLEL=3,MAX_HITS=100;
const latest=row=>row.lastMessageAt??row.updatedAt??0;
/**
 * matches(message) は、その発言が当てはまるかを返す。current() が false になったら止める。
 * complete が false のときは、期間の途中までしか探せていない。
 */
export async function searchConversations({conversations,readHistory,roomId,since,matches,current=()=>true,onProgress=()=>{}}){
  const targets=conversations.filter(row=>latest(row)>=since).sort((a,b)=>latest(b)-latest(a));
  const hits=[];let pages=0,checked=0,complete=true,failed=0,next=0;
  async function search(row){
    let before=null;
    for(let page=0;;page+=1){
      if(page>=PAGES_PER_CONVERSATION||pages>=MAX_PAGES||hits.length>=MAX_HITS){complete=false;return;}
      pages+=1;
      let result;
      try{const raw=await readHistory({roomId,conversationId:row.id,before,limit:50});if(!current())return;result=decodeHistoryPage(raw,roomId,{before});}
      catch(_){failed+=1;return;}
      for(const message of result.messages)if(message.createdAt>=since&&message.deletedAt==null&&matches(message))hits.push({conversationId:row.id,title:row.title,message});
      if(!result.hasMore||result.messages[0].createdAt<since)return;
      before=result.nextCursor;
    }
  }
  async function worker(){
    while(current()&&next<targets.length){await search(targets[next++]);checked+=1;if(current())onProgress({checked,total:targets.length});}
  }
  await Promise.all(Array.from({length:Math.min(PARALLEL,targets.length)},worker));
  if(!current())return {status:'locked'};
  if(failed&&failed===targets.length)return {status:'unavailable'};
  hits.sort((a,b)=>b.message.createdAt-a.message.createdAt);
  return {status:'ok',hits:hits.slice(0,MAX_HITS),conversations:targets.length,complete:complete&&!failed};
}
/** 1つの会話を、入った日から今まで読む。書き出しに使う。古い順に返す。 */
const EXPORT_PAGES=400;
export async function readWholeConversation({roomId,conversationId,readHistory,current=()=>true,onProgress=()=>{}}){
  const pages=[];let before=null,count=0;
  while(pages.length<EXPORT_PAGES){
    let page;
    try{const raw=await readHistory({roomId,conversationId,before,limit:50});if(!current())return {status:'locked'};page=decodeHistoryPage(raw,roomId,{before});}
    catch(_){return {status:'unavailable'};}
    pages.push(page.messages);count+=page.messages.length;onProgress(count);
    if(!page.hasMore)return {status:'ok',messages:pages.reverse().flat(),complete:true};
    before=page.nextCursor;
  }
  return {status:'ok',messages:pages.reverse().flat(),complete:false};
}
