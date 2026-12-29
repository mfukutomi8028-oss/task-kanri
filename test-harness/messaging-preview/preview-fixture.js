// Isolated fixture only. No real user data, cloud access or release asset.
import {createMessagingStore} from '../../workspace-messaging-store.js';
import {createMessagingSession} from '../../workspace-messaging-session.js';
import {createMessagingReferenceResolver} from '../../workspace-messaging-refs.js';
import {conversationIdFor,messageIdFor,compareCursor} from '../../workspace-messaging-core.js';
import {mountOriginMessaging} from '../../origin-messaging.js';
import {createMessagingPersonalStateTransport} from '../../workspace-messaging-personal.js';
import {createMessagingSharedTransport} from '../../workspace-messaging-shared.js';
if(new URLSearchParams(location.search).get('theme')==='dark'||document.documentElement.dataset.theme==='dark')document.documentElement.dataset.theme='dark';
const p='p_'+'a'.repeat(32),b='p_'+'b'.repeat(32),c='p_'+'c'.repeat(32),roomId='preview-room',self='self_'+p,direct='dm_'+p+'_'+b,group='group_g_'+'d'.repeat(32),project='group_g_'+'e'.repeat(32),now=Date.now(),joinedAt=now-86400000*3;
const users=[{personId:b,displayName:'担当者B'},{personId:c,displayName:'担当者C'}];const label=id=>id===p?'自分':users.find(u=>u.personId===id)?.displayName||'利用者';
const tasks=[{id:'task1',title:'外来PC初期設定',assignee:'自分',completed:true,status:'完了',completedAt:now-30000},{id:'task2',title:'ネットワーク障害調査',assignee:'自分',completed:false,status:'進行中'}];
const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tokyo'}).format(new Date()); // 予定は、試験を走らせる時刻に関係なく「終わっていない」状態にする。
const schedules=[{id:'schedule1',title:'外来PC設置作業',assignee:'自分',startAt:today+'T10:00:00+09:00',endAt:today+'T23:59:59+09:00'}];const memos=[{id:'memo1',title:'PC初期設定手順書',body:'架空の手順書です。'}];
// Large, isolated dataset exercises pagination without relying on real records.
if(new URLSearchParams(location.search).get('largePicker')==='1'){
  for(let i=1;i<=125;i++)tasks.push({id:'bulk'+i,title:'大量候補'+String(i).padStart(3,'0'),assignee:i===125?'':i%2?'自分':'担当者B',status:'完了',completed:true,completedAt:now-86400000*7,createdAt:now-86400000*60,updatedAt:now-86400000*30});
}
const ref=(type,recordId)=>({roomId,type,recordId});
const message=(sender,index,body,createdAt,extra={})=>({id:messageIdFor(sender,'q_'+index.toString(16).padStart(32,'0')),senderId:sender,body,createdAt,revision:1,refs:[],replyTo:null,attachmentIds:[],confirmationRequested:false,...extra});
const conversations=new Map([[self,{id:self,kind:'self',title:'自分宛てメッセージ',unread:0,preview:'後で確認する項目'}],[direct,{id:direct,kind:'direct',title:'担当者B',unread:0,preview:'明日の作業について'}],[group,{id:group,kind:'group',title:'システム課',role:'owner',unread:2,memberCount:3,updatedAt:now-300000,preview:'本日の作業を共有します。'}],[project,{id:project,kind:'group',title:'院内PC更新プロジェクト',role:'member',memberCount:3,unread:0,preview:'スケジュールを確認しました。'}]]);
// ?announce=1 は、全社をお知らせ専用にする。&chief=1 なら、自分は管理者。
const announce=new URLSearchParams(location.search).get('announce')==='1',chief=new URLSearchParams(location.search).get('chief')==='1';
// 部署の会話（全社と、入っている部署）。?channels=1 のときだけ足す。
const channelRows=new URLSearchParams(location.search).get('channels')==='1'?[['group_g_'+'1'.repeat(32),'営業部','d-'+'a'.repeat(20)],['group_g_'+'2'.repeat(32),'全社',roomId],['group_g_'+'3'.repeat(32),'経理部','d-'+'b'.repeat(20)]]:[];
for(const [id,title,channel] of channelRows)conversations.set(id,{id,kind:'group',title,channel,role:chief?'admin':'member',...(announce&&title==='全社'?{adminsOnly:true}:{}),memberCount:2,unread:0,updatedAt:now-600000,preview:'連絡事項です。'});
const records=new Map([[self,[message(p,1,'後で手順書を確認する。',now-3600000)]],[direct,[message(b,2,'明日の作業について確認です。',now-1200000)]],[group,[message(b,3,'外来PCの設定が完了しました。',now-1800000,{refs:[ref('task','task1')]}),message(p,4,'ありがとうございます。明日の設置作業も確認をお願いします。',now-1200000,{refs:[ref('schedule','schedule1')],confirmationRequested:true,confirmation:{round:1,targets:{[b]:joinedAt,[c]:joinedAt}}}),message(c,5,'作業内容を確認しました。追加があれば共有します。',now-300000,{confirmationRequested:true,confirmation:{round:1,targets:{[p]:joinedAt,[b]:joinedAt}}})]],[project,[message(b,6,'更新計画を確認してください。',now-600000)]]]);
// Opt-in stored-format fixture, independent of the production encoder.
if(new URLSearchParams(location.search).get('inlineLinks')==='1'){
  const references=[ref('memo','memo1'),ref('task','task1'),ref('task','missing-record'),ref('schedule','schedule1')];
  records.get(group).push(message(b,71,'［業務リンク形式:1］\n業務報告：［業務リンク:task:task1］は完了しました。\n電話対応も実施しました。\n手順：［業務リンク:memo:memo1］\n参照不可：［業務リンク:task:missing-record］',now-200000,{refs:references}));
  records.get(group).push(message(c,72,'確認しました。',now-100000,{replyTo:messageIdFor(b,'q_'+(71).toString(16).padStart(32,'0'))}));
}
// Stored rich-format samples are written independently of the production codec.
if(new URLSearchParams(location.search).get('richFormatting')==='1'){
  records.get(group).push(message(b,73,'［業務リンク形式:2］\n通常文：［書式:7,red,large,serif］強調書式［書式:0,,,］通常に戻る。\n［業務リンク:task:task1］\n［書式:8,blue,small,mono］取消書式［書式:0,,,］',now-200000,{refs:[ref('task','task1')]}));
  records.get(group).push(message(c,74,'［業務リンク形式:2］\n［書式:1,red,large,sans］安全な強調［書式:15,url(https://invalid.example),huge,serif］<img src=x onerror=alert(1)>',now-100000));
}
const listeners=new Set(),watches=new Map(),sent=new Map();const notify=id=>{for(const fn of watches.get(id)||[])fn();for(const fn of listeners)fn();};
const binding={uid:'preview-uid',roomId,personId:p,displayName:'自分',approved:true,active:true};const session=createMessagingSession({getAuthUid:()=>binding.uid,readBinding:async()=>binding,observeAuth:()=>()=>{},observeBinding:()=>()=>{},onLock:()=>{}});await session.setContext({roomId,selectedDisplayName:'自分'});globalThis.__previewSession=session;globalThis.__previewContext={roomId,selectedDisplayName:'自分'};
const membersFor=id=>Object.fromEntries((id===group||id===project?[p,b,c]:id.startsWith('dm_')?id.slice(3).match(/p_[0-9a-f]{32}/g):[p]).map(personId=>[personId,{active:true,joinedAt}]));
function confirmationFor(input,old,conversationId,revision){
  if(!input.confirmationRequested)return null;
  const targets=old?.confirmation?.targets??Object.fromEntries(Object.entries(membersFor(conversationId)).filter(([id])=>id!==p).map(([id,m])=>[id,m.joinedAt]));
  if(!Object.keys(targets).length)return false;
  return {round:revision,targets};
}
const receiptRows=new Map(),receiptKey=scope=>JSON.stringify([scope.conversationId,scope.messageId,scope.round]);
const currentConfirmation=scope=>{const m=records.get(scope.conversationId)?.find(m=>m.id===scope.messageId);return scope.personId===p&&m?.deletedAt==null&&m?.confirmation?.round===scope.round?m:null;};
// Optional isolated fixture control: a remote recipient confirms without
// modifying the message or notifying the history store.
if(new URLSearchParams(location.search).get('confirmationControls')==='1'){
  globalThis.__previewConfirmation={setCount(count){
    if(!Number.isInteger(count)||count<0||count>2)throw new TypeError('Invalid fixture count');
    const m=records.get(group).find(row=>row.senderId===p&&row.confirmation);
    const ids=[b,c].slice(0,count),key=receiptKey({conversationId:group,messageId:m.id,round:m.confirmation.round});
    receiptRows.set(key,Object.fromEntries(ids.map(id=>[id,Date.now()])));
  }};
}
const confirmations={
  async readOwnConfirmation(scope){const m=currentConfirmation(scope);return m?.confirmation.targets[p]===joinedAt?{status:'ok',confirmedAt:receiptRows.get(receiptKey(scope))?.[p]??null}:{status:'forbidden'};},
  async confirm(scope){const m=currentConfirmation(scope);if(m?.confirmation.targets[p]!==joinedAt)return {status:'forbidden'};const k=receiptKey(scope),row=receiptRows.get(k)??{};row[p]??=Date.now();receiptRows.set(k,row);return {status:'ok',confirmedAt:row[p]};},
  async readReceipts(scope){return currentConfirmation(scope)?.senderId===p?{status:'ok',receipts:structuredClone(receiptRows.get(receiptKey(scope))??{})}:{status:'forbidden'};},
  async readMembers(scope){return currentConfirmation(scope)?{status:'ok',members:membersFor(scope.conversationId)}:{status:'forbidden'};}
};
// Synthetic SDK boundary: real personal/shared transports run against this fixture only.
const fixtureDb={};
const readPath=path=>path.split('/').reduce((node,key)=>node?.[key],fixtureDb)??null;
const reactionWatches=new Set();
const fixtureSnapshot=path=>({val:()=>structuredClone(readPath(path))});
const writePath=(path,value)=>{const keys=path.split('/'),last=keys.pop();let node=fixtureDb;for(const key of keys)node=node[key]??={};if(value===null)delete node[last];else node[last]=structuredClone(value);
  for(const row of reactionWatches)if(path===row.path||path.startsWith(row.path+'/')||row.path.startsWith(path+'/'))queueMicrotask(()=>{if(reactionWatches.has(row))row.changed(fixtureSnapshot(row.path));});
};
if(new URLSearchParams(location.search).get('reactionControls')==='1'){
  const own=records.get(group).find(row=>row.senderId===p),path='messagingV1/'+roomId+'/reactions/'+group+'/'+own.id;
  writePath(path+'/'+b,'like');
  globalThis.__previewReactions={
    setPeer(value){writePath(path+'/'+b,value);},
    watches(){return [...reactionWatches].map(row=>row.path);},
    deny(){for(const row of [...reactionWatches])if(row.path===path)row.error({code:'PERMISSION_DENIED'});}
  };
}
const sdk={db:fixtureDb,ref:(_,path)=>path,get:async path=>fixtureSnapshot(path),onValue(path,changed,error){const row={path,changed,error};reactionWatches.add(row);queueMicrotask(()=>{if(reactionWatches.has(row))changed(fixtureSnapshot(path));});return()=>reactionWatches.delete(row);},set:async(path,value)=>writePath(path,value),update:async(path,patch)=>writePath(path,{...readPath(path),...patch}),runTransaction:async(path,fn)=>{const value=fn(structuredClone(readPath(path)));if(value!==undefined)writePath(path,value);return {committed:value!==undefined,snapshot:{val:()=>structuredClone(readPath(path))}};}};
const personal=createMessagingPersonalStateTransport(sdk),decorations=createMessagingSharedTransport(sdk);
const transport={readPersonalState:scope=>personal.readPersonalState(scope),async readHistory({conversationId,before,limit}){const rows=(records.get(conversationId)||[]).filter(m=>!before||compareCursor(m,before)<0).sort(compareCursor).slice(-limit);return {status:'ok',joinedAt,messages:structuredClone(rows),hasMore:rows.length===limit,nextCursor:rows.length===limit?{id:rows[0].id,createdAt:rows[0].createdAt}:null};},observeActivity({conversationId},changed){if(!watches.has(conversationId))watches.set(conversationId,new Set());watches.get(conversationId).add(changed);return()=>watches.get(conversationId)?.delete(changed);},async send({conversationId,requestId,input}){const id=messageIdFor(p,requestId),fingerprint=JSON.stringify(input);if(sent.has(id))return sent.get(id)===fingerprint?{status:'sent',id}:{status:'conflict'};const rows=records.get(conversationId);if(!rows)return {status:'failed'};const confirmation=confirmationFor(input,null,conversationId,1);if(confirmation===false)return {status:'invalid'};rows.push({id,senderId:p,createdAt:Date.now(),revision:1,...structuredClone(input),...(confirmation?{confirmation}:{})});sent.set(id,fingerprint);conversations.get(conversationId).preview=input.body||'業務データを共有';conversations.get(conversationId).updatedAt=Date.now();queueMicrotask(()=>notify(conversationId));return {status:'sent',id};},async edit({conversationId,messageId,expectedRevision,input}){const rows=records.get(conversationId),i=rows.findIndex(m=>m.id===messageId),old=rows[i];if(!old||old.revision!==expectedRevision)return {status:'conflict'};const confirmation=confirmationFor(input,old,conversationId,old.revision+1);if(confirmation===false)return {status:'invalid'};rows[i]={...old,...structuredClone(input),revision:old.revision+1,editedAt:Date.now()};if(confirmation)rows[i].confirmation=confirmation;else delete rows[i].confirmation;queueMicrotask(()=>notify(conversationId));return {status:'ok',message:structuredClone(rows[i])};},async remove({conversationId,messageId,expectedRevision}){const rows=records.get(conversationId),i=rows.findIndex(m=>m.id===messageId),old=rows[i];if(!old||old.revision!==expectedRevision)return {status:'conflict'};rows[i]={id:old.id,senderId:old.senderId,createdAt:old.createdAt,revision:old.revision+1,deletedAt:Date.now()};queueMicrotask(()=>notify(conversationId));return {status:'ok',message:structuredClone(rows[i])};},async markRead(scope){const result=await personal.markRead(scope);if(result.status==='ok'){const row=conversations.get(scope.conversationId);if(row){const unread=(records.get(scope.conversationId)||[]).filter(m=>m.senderId!==p&&m.deletedAt==null&&compareCursor(m,result.cursor)>0).length;if(row.unread!==unread){row.unread=unread;for(const fn of listeners)fn();}}}return result;}};
for(const [id] of channelRows)records.set(id,announce?[message(b,81,'年末年始の窓口は、1月4日から開きます。',now-86400000*2),message(p,82,'電話の当番表を更新しました。',now-86400000)]:[]);
const store=createMessagingStore({session,transport});
function addConversation(id,kind,title,memberCount=1){if(!conversations.has(id)){conversations.set(id,{id,kind,title,memberCount,...(kind==='group'?{role:'owner'}:{}),unread:0,preview:''});records.set(id,[]);for(const fn of listeners)fn();}return {status:'ok',conversationId:id};}
const liveControls=new URLSearchParams(location.search).get('liveControls')==='1',invites=liveControls?[{conversationId:'group_g_'+'f'.repeat(32),title:'新規プロジェクト',invitedBy:b,invitedAt:now,revision:1}]:[];
const commands={async list(){const rows=await Promise.all([...conversations.values()].map(async c=>{const value=await personal.readPersonalState({roomId,personId:p,conversationId:c.id,joinedAt});const latest=(records.get(c.id)||[]).filter(m=>m.senderId!==p&&m.deletedAt==null).sort(compareCursor).at(-1);return {...c,...value.preferences,joinedAt,latestIncoming:latest?{id:latest.id,createdAt:latest.createdAt}:null};}));return {roomId,personId:p,conversations:liveControls?rows.map(row=>row.id===group?row:{...row,unread:null,latestIncoming:null}):rows,invites:structuredClone(invites),complete:!liveControls,...(liveControls?{directoryComplete:true}:{})};},subscribe(fn){listeners.add(fn);return()=>listeners.delete(fn);},async users(){return structuredClone(users);},async openSelf(){return addConversation(self,'self','自分宛てメッセージ');},async openDirect(personId){if(!users.some(u=>u.personId===personId))return {status:'forbidden'};return addConversation(conversationIdFor({roomId,kind:'direct',personIds:[p,personId]}),'direct',label(personId),2);},async createGroup({title,invitees}){const groupId='g_'+Array.from(crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,'0')).join('');return addConversation(conversationIdFor({roomId,kind:'group',personIds:[p,...invitees],groupId}),'group',title,1);}};
if(liveControls)commands.respondInvite=async(id,accept)=>{const index=invites.findIndex(x=>x.conversationId===id);if(index<0)return {status:'conflict'};const [invite]=invites.splice(index,1);if(accept)addConversation(id,'group',invite.title);else for(const fn of listeners)fn();return {status:'ok',conversationId:id};};
const uploaded=new Map();globalThis.__usageReads=0;const attachments=liveControls?{async readAttachmentUsage(){globalThis.__usageReads++;return {status:'ok',globalBytes:650000000,personBytes:3000000,conversationBytes:9000000,dailyBytes:1000000,limitBytes:800000000,warnBytes:600000000,cleanupBytes:720000000,dailyLimitBytes:20000000};},async uploadAttachment({requestId,slot,filename,mime,file}){const sent=new Uint8Array(await file.arrayBuffer());(globalThis.__uploads??=[]).push({requestId,slot,filename,bytes:Array.from(sent)});if(globalThis.__failUploads>0){globalThis.__failUploads--;return {status:'unavailable'};}const key=requestId+'/'+slot;let item=uploaded.get(key);if(!item){const attachmentId='00000000-0000-4000-8000-'+String(uploaded.size+1).padStart(12,'0');item={attachmentId,filename,mime,bytes:new Uint8Array(await file.arrayBuffer())};uploaded.set(key,item);}return {status:'ok',attachmentId:item.attachmentId,filename:item.filename,mime:item.mime,bytes:item.bytes.length};},async downloadAttachment({conversationId,messageId,attachmentId}){if(!records.get(conversationId)?.some(m=>m.id===messageId&&m.deletedAt==null&&m.attachmentIds?.includes(attachmentId)))return {status:'forbidden'};const file=[...uploaded.values()].find(x=>x.attachmentId===attachmentId);return file?{status:'ok',filename:file.filename,mime:file.mime,bytes:file.bytes}:{status:'unavailable'};}}:null;
const readBusinessData=()=>({roomId,currentUser:'自分',tasks,schedules,memos});
const detail=document.querySelector('.preview-detail');
const deniedReferences=new Set();
if(new URLSearchParams(location.search).get('referenceControls')==='1')globalThis.__previewReferences={deny(type,recordId){deniedReferences.add(JSON.stringify([type,recordId]));}};
const resolver=createMessagingReferenceResolver({readSnapshot:readBusinessData,readMemos:()=>memos,canRead:async(request,ctx)=>ctx.roomId===roomId&&ctx.personId===p&&store.getSnapshot().conversationId===ctx.conversationId&&!(request.kind==='record'&&deniedReferences.has(JSON.stringify([request.ref.type,request.ref.recordId]))),readMessage:async({conversationId,messageId})=>records.get(conversationId)?.find(m=>m.id===messageId),openRecord:async r=>{const rows=r.type==='task'?tasks:r.type==='schedule'?schedules:memos;const found=rows.find(x=>x.id===r.recordId);if(!found)return false;detail.querySelector('h2').textContent=found.title;detail.showModal();return true;},restoreConversation:async loc=>{const timeline=document.querySelector('.om-timeline');if(timeline)timeline.scrollTop=loc.scrollTop;return true;}});
detail.querySelector('button').addEventListener('click',()=>{detail.close();const s=store.getSnapshot();void resolver.restore({roomId,personId:p,conversationId:s.conversationId,joinedAt:s.joinedAt});});
const readGroup=channelRows.length?async({conversationId:id})=>{const row=conversations.get(id);return {status:'ok',title:row.title,...(row.channel?{channel:row.channel}:{}),adminsOnly:row.adminsOnly===true,archived:false,role:row.role,revision:1,members:[{id:p,role:'admin'},{id:b,role:'member'}],invitations:[]};}:undefined;
if(readGroup)commands.manageGroup=async(id,command)=>{if(command.type==='setPosting'){const row={...conversations.get(id)};delete row.adminsOnly;if(command.adminsOnly)row.adminsOnly=true;conversations.set(id,row);for(const fn of listeners)fn();}return {status:'ok'};};
mountOriginMessaging({root:document.getElementById('app'),readGroup,readHistory:transport.readHistory,readKeep:async()=>announce?{months:12,at:now-86400000}:null,store,session,commands,resolver,readBusinessData,resolvePerson:label,confirmations,personal,decorations,attachments,onClose:()=>{void store.setActiveConversation(null);}});
