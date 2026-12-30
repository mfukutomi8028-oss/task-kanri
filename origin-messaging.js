// Origin messaging view. Storage and authorization belong to injected services.
import {isConversationId,isMessageId,isReferenceRoom,messagingRoomOf,summarizeMessageConfirmation,validateRoomMessageInput} from './workspace-messaging-core.js';
import {searchLoadedMessages,selectSharedData} from './workspace-messaging-refs.js';
import {decodeInlineBody,inlineBodyPreview,readInlineDraft,serializeInlineDraft} from './workspace-messaging-inline-refs.js';
import {readWholeConversation,searchConversations} from './workspace-messaging-search.js';
import {createInlineComposer,createInlineTextNode,mountInlineFormatControls} from './workspace-messaging-inline-editor.js';
import {projectPickerRow,filterSortPickerRows,createPickerSelection,pickerPeriod} from './workspace-messaging-reference-picker.js';
import {messagingReactionTypes} from './workspace-messaging-shared.js';
import {createMessagingNotificationAdapter} from './workspace-messaging-notifications.js';
import {messagingFileAccept,prepareMessagingFiles,selectMessagingFiles,uploadMessagingFiles} from './workspace-messaging-file-draft.js';
const labels={task:'タスク',schedule:'予定',memo:'業務メモ',url:'リンク',image:'画像',file:'ファイル'};
const el=(tag,cls='',text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e;};
const button=(text,fn,cls='')=>{const b=el('button',cls,text);b.type='button';if(fn)b.addEventListener('click',fn);return b;};
const dateText=ms=>new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',month:'numeric',day:'numeric',weekday:'short'}).format(ms);
// The list shows when the newest message was exchanged; a bare time would be ambiguous on other days.
export function messagingListTime(ms,now=Date.now()){
  const day=value=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tokyo'}).format(value),then=day(ms);
  if(then===day(now))return timeText(ms);
  if(then===day(now-86400000))return '昨日';
  const [year,month,date]=then.split('-').map(Number);
  return (year===Number(day(now).slice(0,4))?'':year+'/')+month+'/'+date;
}
const dateTimeText=ms=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tokyo',dateStyle:'short',timeStyle:'short'}).format(ms);
const timeText=ms=>new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(ms);
// 別の部署にある業務データは、件名を読まずに、場所と種類だけを出す。
const elsewhereName=(ref,result)=>result.place+'の'+labels[ref.type];
const key=ref=>JSON.stringify([ref.type,ref.recordId]);
const newRequest=()=> 'q_'+Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
export function mountOriginMessaging({root,store,session,commands,resolver,readBusinessData,resolvePerson,confirmations=null,personal=null,decorations=null,attachments=null,canShareRecord=null,readGroup=null,readHistory=null,readKeep=null,summaryOwner=null,onClose=()=>{}}){
  if(!root||!store||!session||!commands||!resolver||typeof readBusinessData!=='function'||typeof resolvePerson!=='function')throw new TypeError('Messaging view adapters required');
  const shell=el('section','om-shell');shell.setAttribute('aria-label','メッセージワークスペース');
  shell.innerHTML=`<aside class="om-list" aria-label="会話一覧"><div class="om-list-head"><h1>メッセージ</h1><button type="button" class="om-primary" data-om="new">新規</button><button type="button" class="om-list-close om-close" data-om="list-close" aria-label="メッセージを閉じる">閉じる</button></div><p class="om-unread-total" aria-label="メッセージの未読件数" aria-live="polite"></p><p class="om-list-notice" role="status" hidden></p><p class="om-keep-notice om-coverage" hidden></p><label class="om-label" for="om-list-search">会話を検索</label><input id="om-list-search" type="search" autocomplete="off" placeholder="名前・グループ名"><button type="button" class="om-outline om-search-all" data-om="search-all" hidden>メッセージの本文から探す</button><div class="om-filters" aria-label="会話の絞り込み"></div><div class="om-conversations" aria-live="polite"></div></aside><main class="om-chat" aria-label="会話"><header class="om-chat-head"><button type="button" data-om="back" class="om-back">一覧</button><div class="om-chat-title"><h2>会話を選択</h2><p></p></div><button type="button" data-om="search-toggle" class="om-outline" aria-expanded="false" aria-controls="om-history-search">検索</button><button type="button" data-om="shared" class="om-outline">共有データ</button><button type="button" data-om="close" class="om-close" aria-label="メッセージを閉じる">閉じる</button></header><div class="om-search-bar" id="om-history-search" hidden><label for="om-message-search" class="om-label">読み込んだ履歴を検索</label><input id="om-message-search" type="search" autocomplete="off" placeholder="本文・件名"><button type="button" class="om-outline om-settings" data-om="settings" hidden>会話設定</button></div><div class="om-timeline" role="log" aria-label="メッセージ履歴" tabindex="0"></div><div class="om-newer" hidden><button type="button">新着メッセージへ</button></div><p class="om-post-note" hidden></p><footer class="om-composer" hidden><div class="om-compose-context"></div><button type="button" data-om="compose-toggle" class="om-mobile-only om-outline" aria-label="入力オプション" aria-expanded="false" aria-controls="om-compose-tools">＋</button><label id="om-body-label" class="om-label">メッセージ本文</label><div id="om-body" role="textbox" aria-labelledby="om-body-label" aria-multiline="true" contenteditable="false" data-placeholder="メッセージを入力"></div><div class="om-compose-actions"><div id="om-compose-tools" class="om-compose-tools"><button type="button" data-om="refs" class="om-outline">業務リンク挿入</button><button type="button" data-om="format-toggle" class="om-outline om-format-toggle" aria-expanded="false" aria-controls="om-format-panel">書式</button><label class="om-confirm"><input type="checkbox" data-om="confirm">確認依頼</label><div id="om-format-panel" class="om-format-panel" hidden></div></div><span class="om-spacer"></span><button type="button" class="om-primary" data-om="send">送信</button></div><p class="om-feedback" role="status"></p></footer></main><aside class="om-shared" aria-label="共有データ" hidden><div class="om-shared-head"><h2>共有データ</h2><button type="button" class="om-outline" data-om="hide-shared" aria-label="共有データを閉じる">閉じる</button></div><label for="om-shared-filter" class="om-label">種類</label><select id="om-shared-filter"><option value="">すべて</option><option value="task">タスク</option><option value="schedule">予定</option><option value="memo">業務メモ</option><option value="url">リンク</option></select><div class="om-shared-list"></div></aside><dialog class="om-dialog" aria-labelledby="om-dialog-title"><div class="om-dialog-content"></div></dialog>`;
  root.append(shell);
  const fileEnabled=typeof attachments?.uploadAttachment==='function'&&typeof attachments?.downloadAttachment==='function';
  const $=s=>shell.querySelector(s),timeline=$('.om-timeline'),composer=$('.om-composer'),body=$('#om-body'),dialog=$('.om-dialog'),dialogContent=$('.om-dialog-content');
  // One transient menu per workspace. Manual popover avoids the right-button
  // release being interpreted as an outside click immediately after opening.
  const actionMenu=el('div','om-context-menu');actionMenu.setAttribute('popover','manual');actionMenu.setAttribute('role','dialog');actionMenu.setAttribute('aria-label','メッセージの操作');actionMenu.hidden=true;shell.append(actionMenu);
  let menuAnchor=null,menuScrollTop=0;
  function dismissMessageMenu(restore=false){
    const anchor=menuAnchor;menuAnchor=null;
    if(typeof actionMenu.hidePopover==='function'&&actionMenu.matches(':popover-open'))actionMenu.hidePopover();
    actionMenu.hidden=true;actionMenu.replaceChildren();
    if(restore&&anchor?.isConnected)anchor.focus({preventScroll:true});
  }
  const outsideMessageMenu=event=>{if(!actionMenu.hidden&&!event.composedPath().includes(actionMenu))dismissMessageMenu();};
  const escapeMessageMenu=event=>{if(event.key==='Escape'&&!actionMenu.hidden){event.preventDefault();event.stopPropagation();dismissMessageMenu(true);}};
  const resizeMessageMenu=()=>dismissMessageMenu();
  document.addEventListener('pointerdown',outsideMessageMenu,true);
  document.addEventListener('keydown',escapeMessageMenu,true);
  window.addEventListener('resize',resizeMessageMenu);
  actionMenu.addEventListener('toggle',event=>{if(event.newState==='closed'&&typeof actionMenu.showPopover==='function'&&!actionMenu.matches(':popover-open')){menuAnchor=null;actionMenu.hidden=true;actionMenu.replaceChildren();}});
  function dateFields(prefix){
    const box=el('div','om-date-fields');
    const fields=['開始日','終了日'].map(label=>{
      const field=el('label','',label),input=el('input');input.type='date';input.setAttribute('aria-label',prefix+label);field.append(input);box.append(field);return input;
    });
    return {box,fields,read(){
      const parse=input=>input.value?Date.parse(input.value+'T00:00:00+09:00'):null;
      const from=parse(fields[0]),end=parse(fields[1]);
      return {from,to:end===null?null:end+86400000};
    }};
  }
  const historyDates=dateFields('検索の'),sharedDates=dateFields('共有の'),searchCoverage=el('small','om-coverage'),sharedCoverage=el('p','om-coverage');
  const filters=el('details','om-search-options');filters.append(el('summary','','検索期間'),historyDates.box);
  const historyBar=$('.om-search-bar');
  historyBar.append(filters,searchCoverage);
  const sharedFilter=$('#om-shared-filter');
  for(const type of ['image','file']){const option=el('option','',labels[type]);option.value=type;sharedFilter.append(option);}
  sharedFilter.after(sharedDates.box,sharedCoverage);
  const list=$('.om-conversations'),feedback=$('.om-feedback'),sendButton=$('[data-om=send]'),shared=$('.om-shared'),search=$('#om-message-search');
  const searchToggle=$('[data-om=search-toggle]'),composeToggle=$('[data-om=compose-toggle]');
  const composeTools=$('.om-compose-tools');
  function disclosure(toggle,name,open){shell.dataset[name]=String(open);toggle.setAttribute('aria-expanded',String(open));}
  function expandHistory(open){disclosure(searchToggle,'historyOpen',open);historyBar.hidden=!open;searchToggle.textContent=open?'検索を閉じる':'検索';}
  let formatControls=null;
  const expandTools=open=>{disclosure(composeToggle,'toolsOpen',open);if(!open)formatControls?.close();};
  expandHistory(false);expandTools(false);
  let conversations=[],invites=[],listLoading=false,filter='all',disposed=false,listGeneration=0,renderGeneration=0,state=store.getSnapshot(),lastMessages=null,lastId=null,sendPending=false,query='',focusBeforeDialog=null,sharedGeneration=0,sharedAttachmentOffset=0,listScope=null,pendingShare=null,outgoing=null;
  // Latency: the person's own new message is shown at once as a pending row,
  // kept until the verified history contains it (no flicker between the send
  // reply and the refresh). It is display only and never treated as stored.
  const OUTGOING_LIMIT_MS=30000;
  function outgoingRow(c){
    if(!outgoing||outgoing.roomId!==c.roomId||outgoing.personId!==c.personId||outgoing.conversationId!==c.conversationId||outgoing.joinedAt!==c.joinedAt||Date.now()-outgoing.at>OUTGOING_LIMIT_MS||outgoing.id&&state.messages.some(m=>m.id===outgoing.id)){outgoing=null;return null;}
    const article=el('article','om-message om-own om-pending'),meta=el('div','om-message-meta'),content=el('div','om-message-body');
    article.setAttribute('aria-busy','true');meta.append(el('span','',outgoing.id?'送信済み・表示を更新中…':'送信中…'));
    if(outgoing.text)content.append(el('p','om-message-text',outgoing.text));
    if(outgoing.files)content.append(el('p','om-deleted','添付 '+outgoing.files+'件'));
    article.append(meta,content);return article;
  }
  const inviteArea=el('section','om-invites');inviteArea.setAttribute('aria-label','グループ招待');inviteArea.hidden=true;list.before(inviteArea);
  const refreshButton=button('更新',()=>void reloadList({retryUnread:true}),'om-outline');refreshButton.hidden=typeof commands.respondInvite!=='function';$('.om-list-head').append(refreshButton);
  const fileInput=el('input','om-file-input');fileInput.type='file';fileInput.multiple=true;fileInput.accept=messagingFileAccept;fileInput.hidden=true;composer.append(fileInput);
  const fileButton=button('ファイルを添付',()=>{if(!sendPending&&!compose()?.editing){void warnAboutCapacity();fileInput.click();}},'om-outline');fileButton.hidden=!fileEnabled;composeTools.prepend(fileButton);
  const originalLabel=el('label','om-original'),keepOriginal=el('input','');keepOriginal.type='checkbox';const originalNote=el('small','om-original-note','原本には位置情報などのメタデータが残る場合があります。');originalNote.hidden=true;originalLabel.append(keepOriginal,el('span','','原本のまま送る'),originalNote);originalLabel.hidden=!fileEnabled;fileButton.after(originalLabel);keepOriginal.addEventListener('change',()=>{originalNote.hidden=!keepOriginal.checked;});
  // The original choice covers one attach action only; it never carries over.
  const resetOriginal=()=>{keepOriginal.checked=false;originalNote.hidden=true;};
  const context=()=>{const identity=session.getSnapshot();return state.status==='ready'&&identity?.status==='bound'&&state.conversationId&&Number.isSafeInteger(state.joinedAt)?{...identity,conversationId:state.conversationId,joinedAt:state.joinedAt}:null;};
  const selected=()=>conversations.find(c=>c.id===state.conversationId);
  const archivedGroup=()=>selected()?.status==='archived';
  // お知らせ専用の会話では、所有者と管理者だけが送れる。読む、確認する、リアクションは全員ができる。
  const readOnlyGroup=()=>selected()?.adminsOnly===true&&selected().role==='member';
  const cannotPost=()=>archivedGroup()||readOnlyGroup();
  const compose=()=>store.getComposer();
  const discard=button('下書きを破棄',()=>{
    const draft=compose();
    if(!draft||!window.confirm('編集中の下書きを破棄しますか？'))return;
    clearComposer(draft,{retainAttempt:Boolean(draft.attempt?.payload)});
    store.setDraft('');
    expandTools(false);
  },'om-outline');
  discard.hidden=true;
  composeTools.append(discard);
  const messageContextValid=(c)=>{const now=context();return !disposed&&now&&c.roomId===now.roomId&&c.personId===now.personId&&c.conversationId===now.conversationId&&c.joinedAt===now.joinedAt;};
  const notice=text=>{feedback.textContent=text||'';};
  // Draft owner + encoded body/refs remain the single persistence contract.
  function commitDraftPayload(next,owner){
    const c=context();
    if(!c||compose()!==owner||sendPending||cannotPost())return false;
    const previous=owner.refs;owner.refs=next.refs;
    if(store.setDraft(next.body))return true;
    owner.refs=previous;return false;
  }
  const editor=createInlineComposer({surface:body,onCommit:commitDraftPayload,onError:notice,
    async resolveTitle(ref,owner){
      const c=context();if(!c||!isReferenceRoom(ref.roomId,c.roomId)||compose()!==owner)return null;
      const result=await resolver.resolve(ref,c);
      return messageContextValid(c)&&compose()===owner?result?.status==='available'?result.title:result?.status==='elsewhere'?elsewhereName(ref,result):null:null;
    }
  });
  formatControls=mountInlineFormatControls({editor,toggle:$('[data-om=format-toggle]'),panel:$('#om-format-panel')});
  let previewUrl=null;
  function clearPreview(){
    if(previewUrl){URL.revokeObjectURL(previewUrl);previewUrl=null;}
  }
  const closeDialog=()=>{dismissMessageMenu();clearPreview();if(dialog.open)dialog.close();};
  function attachmentStillVisible(c,messageId,attachmentId){
    return messageContextValid(c)&&state.messages.some(row=>row.id===messageId&&row.deletedAt==null&&row.attachmentIds?.includes(attachmentId));
  }
  async function previewImage(row,c){
    if(!fileEnabled||!attachmentStillVisible(c,row.messageId,row.attachmentId))return;
    const panel=openDialog('画像プレビュー'),status=el('p','om-feedback','読み込み中…');
    panel.append(status);
    try{
      const result=await attachments.downloadAttachment({roomId:c.roomId,conversationId:c.conversationId,messageId:row.messageId,attachmentId:row.attachmentId});
      if(!dialog.open||!status.isConnected||!attachmentStillVisible(c,row.messageId,row.attachmentId))return;
      if(result.status!=='ok'||!(result.bytes instanceof Uint8Array)||!['image/png','image/jpeg','image/webp'].includes(result.mime)){status.textContent='画像を取得できません。';return;}
      const image=el('img','om-image-preview');image.alt=row.title;
      previewUrl=URL.createObjectURL(new Blob([result.bytes],{type:result.mime}));
      image.src=previewUrl;status.replaceWith(image);
    }catch(_){if(status.isConnected)status.textContent='画像を取得できません。';}
  }
  dialog.addEventListener('close',()=>{clearPreview();if(focusBeforeDialog?.isConnected)focusBeforeDialog.focus({preventScroll:true});focusBeforeDialog=null;});
  function openDialog(title){dismissMessageMenu(true);clearPreview();const alreadyOpen=dialog.open;if(!alreadyOpen)focusBeforeDialog=shell.getRootNode().activeElement||document.activeElement;dialogContent.replaceChildren();const head=el('div','om-dialog-head'),h=el('h2','',title);h.id='om-dialog-title';head.append(h,button('閉じる',closeDialog,'om-outline'));dialogContent.append(head);if(alreadyOpen)head.querySelector('button').focus();else dialog.showModal();return dialogContent;}
  const listIdentity=()=>{const value=session.getSnapshot();return value?.status==='bound'?{roomId:value.roomId,personId:value.personId}:null;};
  const sameScope=(a,b)=>a===null&&b===null||a&&b&&a.roomId===b.roomId&&a.personId===b.personId;
  function announce(event){if(disposed)return;const node=$('.om-list-notice');node.hidden=false;node.textContent=event.kind==='invite'?'新しいグループ招待があります。':'新着メッセージがあります。';}
  const notifications=summaryOwner??createMessagingNotificationAdapter({notify:announce});
  function syncListIdentity(){const current=listIdentity();if(sameScope(current,listScope))return false;listScope=current;listGeneration++;listLoading=Boolean(current);resetOriginal();conversations=[];invites=[];inviteArea.replaceChildren();inviteArea.hidden=true;fileInput.value='';expandTools(false);expandHistory(false);if(!summaryOwner)notifications.bind(current);$('.om-unread-total').textContent='';$('.om-list-notice').hidden=true;$('.om-list-notice').textContent='';closeDialog();shared.hidden=true;shell.dataset.shared='false';shell.dataset.mobileView='list';renderList();void loadKeep();return true;}
  const filterNames=[['all','すべて'],['unread','未読'],['favorite','お気に入り'],['archived','アーカイブ']];
  function renderList(){
    const matches=globalThis.WorkBoardSearchText.matcher($('#om-list-search').value);
    $('.om-filters').replaceChildren(...filterNames.map(([v,name])=>{const b=button(name,()=>{filter=v;renderList();});b.setAttribute('aria-pressed',String(filter===v));return b;}));
    const visible=conversations.filter(c=>(filter==='archived'?c.archived:!c.archived)&&(filter!=='unread'||c.unread>0)&&(filter!=='favorite'||c.favorite)&&(matches(c.title)||c.participantIds?.some(id=>matches(resolvePerson(id)))));
    // Teamsと同じ2つの並び。チャットは新しい順、部署は決まった順（全社が先頭）に置く。
    const pinnedFirst=(a,b)=>Number(Boolean(b.pinned))-Number(Boolean(a.pinned));
    const groups=[['チャット',c=>!c.channel,(a,b)=>pinnedFirst(a,b)||(b.updatedAt||0)-(a.updatedAt||0)],
      ['部署',c=>c.channel,(a,b)=>pinnedFirst(a,b)||Number(b.channel===listScope?.roomId)-Number(a.channel===listScope?.roomId)||a.title.localeCompare(b.title,'ja')]];list.replaceChildren();
    if(!visible.length){list.append(el('p','om-empty-small',listLoading?'会話を読み込み中…':'一致する会話がありません。'));return;}
    for(const [title,belongs,order] of groups){const rows=visible.filter(belongs).sort(order);if(!rows.length)continue;list.append(el('h3','om-group-label',title));for(const c of rows){const b=button('',()=>void openConversation(c.id),'om-conversation');b.setAttribute('aria-label',c.title+(c.adminsOnly?'、お知らせ専用':''));b.setAttribute('aria-current',String(c.id===state.conversationId));const avatar=el('span','om-avatar',Array.from(c.title).slice(0,2).join(''));avatar.setAttribute('aria-hidden','true');const info=el('span','om-conv-copy');info.append(el('strong','',c.title));if(c.preview&&c.preview!=='会話を開始する')info.append(el('span','om-conv-preview',c.preview));b.append(avatar,info);const meta=el('span','om-conv-meta');if(c.adminsOnly)meta.append(el('span','om-list-state','お知らせ専用'));if(c.pinned)meta.append(el('span','om-list-state','固定'));if(c.muted)meta.append(el('span','om-list-state','ミュート'));if(c.preferencesUnavailable)meta.append(el('span','om-list-state','会話設定を未取得'));if(c.lastMessageAt){const time=el('time','',messagingListTime(c.lastMessageAt));time.title='最新のメッセージ '+dateText(c.lastMessageAt)+' '+timeText(c.lastMessageAt);meta.append(time);}if(c.unread>0)meta.append(el('span','om-unread',c.unread>99?'99+':String(c.unread)));b.append(meta);list.append(b);}}
  }
  function renderInvites(){
    inviteArea.replaceChildren();inviteArea.hidden=!invites.length||typeof commands.respondInvite!=='function';if(inviteArea.hidden)return;
    inviteArea.append(el('h3','om-group-label','グループ招待'));
    const scope=listScope;
    for(const invite of invites){
      const row=el('div','om-invite-row'),copy=el('div','om-invite-copy'),actions=el('div','om-invite-actions'),status=el('small','om-feedback');status.setAttribute('role','status');
      copy.append(el('strong','',invite.title),el('small','',(resolvePerson(invite.invitedBy)||'メンバー')+' からの招待'));
      let pending=false;
      async function respond(accept){if(pending||disposed||!sameScope(scope,listIdentity())||!row.isConnected)return;pending=true;yes.disabled=no.disabled=true;
        try{const result=await commands.respondInvite(invite.conversationId,accept);if(disposed||!sameScope(scope,listIdentity())||!row.isConnected)return;if(result?.status!=='ok'){status.textContent='招待を更新できません。再取得してください。';yes.disabled=no.disabled=false;}else void reloadList();}catch(_){if(row.isConnected&&sameScope(scope,listIdentity())){status.textContent='通信に失敗しました。';yes.disabled=no.disabled=false;}}finally{pending=false;}}
      const yes=button('承諾',()=>void respond(true),'om-primary'),no=button('辞退',()=>void respond(false),'om-outline');actions.append(yes,no);row.append(copy,actions,status);inviteArea.append(row);
    }
  }
  // すべての会話から探す。探した言葉と期間は、開き直しても残す。
  const everywhere={text:'',days:'90'};
  function searchEverywhere(){
    const scope=listScope;if(!scope||typeof readHistory!=='function')return;
    if($('#om-list-search').value.trim())everywhere.text=$('#om-list-search').value.trim();
    const panel=openDialog('すべての会話から探す'),form=el('form','om-everywhere'),results=el('div','om-everywhere-results'),status=el('p','om-coverage');status.setAttribute('role','status');
    const input=el('input');input.type='search';input.value=everywhere.text;input.maxLength=100;input.setAttribute('aria-label','探す言葉');input.placeholder='メッセージの本文';
    const period=el('select');period.setAttribute('aria-label','探す期間');
    for(const [days,name] of [['30','過去1か月'],['90','過去3か月'],['365','過去1年']]){const option=el('option','',name);option.value=days;period.append(option);}
    period.value=everywhere.days;
    const go=el('button','om-primary','探す');go.type='submit';form.append(input,period,go);panel.append(form,status,results);
    let round=0;
    form.addEventListener('submit',async event=>{
      event.preventDefault();
      const text=input.value.trim(),turn=++round;results.replaceChildren();
      if(!text){status.textContent='探す言葉を入れてください。';input.focus();return;}
      everywhere.text=text;everywhere.days=period.value;status.textContent='探しています…';
      const matcher=globalThis.WorkBoardSearchText.matcher(text),current=()=>turn===round&&dialog.open&&form.isConnected&&!disposed&&sameScope(scope,listIdentity());
      const found=await searchConversations({conversations,readHistory,roomId:scope.roomId,since:Date.now()-Number(period.value)*86400000,current,
        matches:message=>matcher(inlineBodyPreview(message.body,message.refs)),onProgress:({checked,total})=>{status.textContent='探しています…（'+checked+' / '+total+'件の会話）';}});
      if(!current())return;
      if(found.status!=='ok'){status.textContent='探せませんでした。少し待ってから、もう一度お試しください。';return;}
      status.textContent=(found.hits.length?found.hits.length+'件見つかりました。':'見つかりませんでした。')+(found.complete?'':'量が多いため、途中までしか探せていません。期間を短くするか、会話を開いて探してください。');
      for(const {conversationId,title,message} of found.hits){
        const row=button('',()=>{closeDialog();void openMessage(conversationId,message.id);},'om-everywhere-hit'),head=el('span','om-everywhere-head');
        const time=el('time','',dateText(message.createdAt)+' '+timeText(message.createdAt));
        head.append(el('strong','',title),el('span','',resolvePerson(message.senderId)||'メンバー'),time);
        row.append(head,el('span','om-everywhere-text',Array.from(inlineBodyPreview(message.body,message.refs)).slice(0,160).join('')));results.append(row);
      }
    });
    input.focus();if(everywhere.text)form.requestSubmit();
  }
  $('[data-om=search-all]').hidden=typeof readHistory!=='function';
  $('[data-om=search-all]').addEventListener('click',searchEverywhere);
  async function reloadList(options){syncListIdentity();const scope=listScope;if(!scope||disposed)return;const token=++listGeneration;listLoading=true;if(!conversations.length)renderList();try{const result=await commands.list(options);if(disposed||token!==listGeneration||!sameScope(scope,listIdentity()))return;if(!Array.isArray(result?.conversations)||result.conversations.some(c=>typeof c?.title!=='string'))throw Error('Unavailable');const known=result.conversations.filter(row=>Number.isSafeInteger(row.unread));const summary=notifications.sync({...result,conversations:known,complete:result.complete===true&&known.length===result.conversations.length},{activeConversationId:state.conversationId,foreground:state.status==='ready'&&document.visibilityState==='visible'&&timeline.clientHeight>0&&!query});if(summary.status!=='ok')throw Error('Unavailable');listLoading=false;conversations=result.conversations;invites=Array.isArray(result.invites)?result.invites:[];const badge=$('.om-unread-total');badge.textContent=(!summary.complete&&!known.length?'未読件数は未取得':(summary.complete?'未読 ':'取得済みの未読 ')+summary.unreadLabel+(summary.unread<100?'件':''))+(summary.invites?' / 招待 '+summary.invites+'件':'');if(result.directoryComplete!==undefined&&!summary.complete)badge.textContent+='（一部の未読件数は取得中または取得できません）';renderInvites();renderList();renderHeader();void showPendingShare();}catch(_){if(token===listGeneration){listLoading=false;summaryOwner?.unavailable();conversations=[];invites=[];renderInvites();$('.om-unread-total').textContent='未読件数を取得できません';$('.om-list-notice').hidden=true;list.replaceChildren(el('p','om-empty-small','会話を取得できません。再読み込みしてください。'));}}}
  function clearHistoryQuery(){query='';search.value='';for(const field of historyDates.fields)field.value='';filters.open=false;}
  async function openConversation(id){closeDialog();clearHistoryQuery();expandHistory(false);expandTools(false);shell.dataset.mobileView='chat';shared.hidden=true;shell.dataset.shared='false';notice('');await store.setActiveConversation(id);if(typeof commands.respondInvite==='function'&&!disposed)void reloadList();}
  async function showPendingShare(){
    const ref=pendingShare,scope=listScope;
    if(!ref||!scope||disposed)return;
    pendingShare=null;
    if(!isReferenceRoom(ref.roomId,scope.roomId)||await canShareRecord(ref,scope)!==true||disposed||!sameScope(listIdentity(),scope))return;
    const panel=openDialog('共有先の会話');
    const rows=conversations.filter(row=>row.status==='active'&&!(row.adminsOnly&&row.role==='member'));
    if(!rows.length)panel.append(el('p','','共有できる会話がありません。'));
    for(const row of rows){
      panel.append(button(row.title,async()=>{
        if(!dialog.open||!sameScope(listIdentity(),scope))return;
        await openConversation(row.id);
        const c=context(),draft=compose();
        if(!c||c.conversationId!==row.id||!draft)return;
        const validated=await resolver.shareRecord(ref,c);
        if(!validated||!messageContextValid(c)||compose()!==draft){notice('業務データを参照できません。');return;}
        if(draft.refs.some(item=>key(item)===key(validated)))return;
        if(draft.refs.length>=20){notice('業務データは20件まで添付できます。');return;}
        draft.refs=[...draft.refs,validated];renderComposeContext();body.focus();
      },'om-outline'));
    }
  }
  function share(ref){
    if(disposed||typeof canShareRecord!=='function')return false;
    pendingShare=ref;
    if(listScope)void reloadList();
    return true;
  }
  function renderHeader(){const c=selected();$('.om-chat-title h2').textContent=c?.title||'会話を選択';$('.om-chat-title p').textContent=c?.channel?(c.channel===listScope?.roomId?'企業の全員':'部署の全員')+'・'+(c.memberCount||0)+'人':c?.kind==='group'?(c.memberCount||0)+'人のグループ':c?.kind==='self'?'自分だけのメッセージ':c?'個人メッセージ':'';$('[data-om=shared]').disabled=!c;searchToggle.disabled=!c;historyBar.hidden=!c||shell.dataset.historyOpen!=='true';const settings=$('[data-om=settings]');settings.hidden=!personal;settings.disabled=!c||state.status!=='ready';composer.hidden=!context()||cannotPost();renderPostNote();}
  function renderPostNote(){
    const node=$('.om-post-note');node.hidden=!context()||!readOnlyGroup();
    if(!node.hidden)node.textContent='お知らせ専用の会話です。書き込めるのは'+(selected().channel?'':'所有者と')+'管理者だけです。';
  }
  // Cards and inline links use the same authorized record resolver. Inline
  // positions do not create another attachment card for the same reference.
  function refButton(ref,c,location,{inline=false,message=null}={}){
    const stamp=renderGeneration;
    const current=()=>b.isConnected&&stamp===renderGeneration&&messageContextValid(c)&&(!message||currentMessage(message,c));
    const unavailable=()=>{b.textContent='参照できない業務データ';b.disabled=true;};
    let opening=false;
    const b=button(inline?'業務リンクを確認中…':labels[ref.type]||'業務データ',async()=>{
      if(!current()||opening||b.disabled)return;
      if(b.dataset.href){window.open(b.dataset.href,'_blank','noopener');return;}
      opening=true;
      try{
        const opened=await resolver.open(ref,c,{...location,scrollTop:timeline.scrollTop,query,dates:historyDates.fields.map(field=>field.value)});
        if(!opened&&current()){
          unavailable();
          // An open may fail for a reason other than denial. A fresh authorized
          // read can restore the title; never leave an unverified title visible.
          const result=await resolver.resolve(ref,c);
          if(current())show(result);
        }
      }catch(_){if(current())unavailable();}
      finally{opening=false;}
    },inline?'om-inline-reference':'om-reference');
    b.disabled=true;
    function show(result){
      if(result?.status==='elsewhere'){
        const name=elsewhereName(ref,result);
        if(inline)b.textContent=name;else b.replaceChildren(el('span','om-reference-type',labels[ref.type]),el('strong','',name),el('small','','別の部署にあります。新しいタブで開きます'));
        b.dataset.href=result.href;b.disabled=false;return;
      }
      if(result?.status!=='available'||typeof result.title!=='string'||!result.title.trim()){unavailable();return;}
      if(inline)b.textContent=result.title;
      else b.replaceChildren(el('span','om-reference-type',labels[ref.type]),el('strong','',result.title),el('small','',result.currentState||''));
      b.disabled=false;
    }
    void resolver.resolve(ref,c).then(result=>{if(current())show(result);}).catch(()=>{if(current())unavailable();});
    return b;
  }
  function renderComposeContext(){
    const c=context(),node=$('.om-compose-context');node.replaceChildren();
    if(!c){editor.setEnabled(false);editor.sync();return;}
    const draft=compose();
    editor.setEnabled(Boolean(draft)&&!sendPending&&!cannotPost());
    editor.sync(draft?{owner:draft,roomId:c.roomId,body:state.draft||'',refs:draft.refs}:undefined);
    // Formatting controls derive their disabled state from the editor's
    // selection, composition and undo/redo history, not just draft presence.
    for(const action of composer.querySelectorAll('button,input,textarea'))if(!action.closest('.om-format-panel,[data-om=format-toggle]'))action.disabled=!draft||sendPending;
    if(!draft){notice('下書きの保持上限に達しました。別の下書きを送信または削除してください。');return;}
    if(draft.attempt?.payload){
      const retry=button('前回の送信を確認・再試行',()=>void submit(true),'om-outline');
      retry.disabled=sendPending;
      node.append(retry);
    }
    discard.hidden=!Boolean(state.draft||draft.replyTo||draft.refs.length||draft.files.length||draft.editing||draft.confirmationRequested);
    if(draft.replyTo){const tag=el('div','om-draft-ref');tag.append(el('span','','返信を作成中'),button('解除',()=>{draft.replyTo=null;renderComposeContext();}));node.append(tag);}if(draft.editing){const tag=el('div','om-draft-ref');tag.append(el('span','','メッセージを編集中'),button('取消',()=>{draft.editing=null;draft.attachmentIds=[];store.setDraft('');renderComposeContext();}));node.append(tag);}
    fileButton.disabled=sendPending||Boolean(draft.editing);if(fileEnabled){for(const [i,item] of draft.files.entries()){const tag=el('div','om-draft-ref');const remove=button('解除',()=>{if(sendPending)return;draft.files.splice(i,1);draft.fileVersion++;renderComposeContext();});remove.disabled=sendPending;tag.append(el('span','',item.filename),remove);node.append(tag);}}if(draft.editing&&draft.attachmentIds.length)node.append(el('div','om-draft-ref','添付ファイル '+draft.attachmentIds.length+'件を維持'));
    for(const ref of readInlineDraft({body:state.draft||'',refs:draft.refs}).legacyRefs){const tag=el('div','om-draft-ref');const name=el('span','',labels[ref.type]);tag.append(name,button('解除',()=>{draft.refs=draft.refs.filter(r=>key(r)!==key(ref));renderComposeContext();}));node.append(tag);void resolver.resolve(ref,c).then(value=>{if(tag.isConnected&&messageContextValid(c)&&['available','elsewhere'].includes(value.status))name.textContent=value.title??elsewhereName(ref,value);});}const confirm=$('[data-om=confirm]');confirm.disabled=!confirmations||selected()?.kind==='self';if(confirm.disabled)draft.confirmationRequested=false;confirm.checked=draft.confirmationRequested;sendButton.textContent=draft.editing?'更新':'送信';}
  // Only the active conversation's visible confirmation requests are refreshed.
  // Reuse the authorized reads, one membership snapshot per cycle, without
  // rebuilding the timeline or issuing a write/read-receipt on behalf of anyone.
  const confirmationRows=new Map();
  let confirmationTimer=null,confirmationRefreshing=false,confirmationGeneration=0;
  function clearConfirmationRows(){
    clearTimeout(confirmationTimer);confirmationTimer=null;confirmationGeneration++;confirmationRows.clear();
  }
  function scheduleConfirmationRefresh(delay=10000){
    if(disposed||!confirmationRows.size)return;
    clearTimeout(confirmationTimer);
    confirmationTimer=setTimeout(()=>{confirmationTimer=null;void refreshConfirmationRows();},delay);
  }
  async function refreshConfirmationRows(){
    if(disposed||!confirmationRows.size||confirmationRefreshing)return;
    if(document.visibilityState!=='visible'||!context()||state.status!=='ready'||!timeline.clientHeight){scheduleConfirmationRefresh();return;}
    const frame=timeline.getBoundingClientRect(),margin=timeline.clientHeight;
    const rows=[...confirmationRows.entries()].filter(([node,entry])=>{
      if(!node.isConnected||!entry.current())return false;
      const rect=node.getBoundingClientRect();
      return rect.bottom>frame.top-margin&&rect.top<frame.bottom+margin;
    }).map(([,entry])=>entry);
    if(!rows.length){scheduleConfirmationRefresh();return;}
    confirmationRefreshing=true;
    const generation=confirmationGeneration;
    try{
      const members=Promise.resolve().then(()=>confirmations.readMembers(rows[0].scope)).catch(()=>({status:'unavailable'}));
      // Bound concurrent requests, even on a very tall screen.
      for(let i=0;i<rows.length;i+=4){
        if(disposed||generation!==confirmationGeneration)break;
        await Promise.all(rows.slice(i,i+4).filter(entry=>entry.current()).map(entry=>entry.refresh(members)));
      }
    }finally{
      confirmationRefreshing=false;
      scheduleConfirmationRefresh(generation===confirmationGeneration?10000:0);
    }
  }
  function confirmationVisibilityChanged(){if(document.visibilityState==='visible')scheduleConfirmationRefresh(0);reactionVisibilityChanged();}
  document.addEventListener('visibilitychange',confirmationVisibilityChanged);
  function renderConfirmation(m,c,content){
    const row=el('div','om-confirm-action');row.append(el('span','om-confirm-request','確認依頼'));content.append(row);
    if(!confirmations||!m.confirmation)return;
    const scope={roomId:c.roomId,conversationId:c.conversationId,messageId:m.id,round:m.confirmation.round,personId:c.personId};
    const current=()=>messageContextValid(c)&&state.messages.some(x=>x.id===m.id&&x.revision===m.revision&&x.deletedAt==null);
    if(m.senderId===c.personId){
      const summary=el('span','om-confirm-summary','取得中…');summary.setAttribute('role','status');
      let lastRows=null,detailProgress=null,requestVersion=0;
      const isCurrent=()=>row.isConnected&&current()&&state.status==='ready';
      const detailCurrent=()=>detailProgress?.isConnected&&dialog.open&&isCurrent();
      function showDetail(rows){
        if(!detailCurrent())return;
        detailProgress.replaceChildren(...rows.map(r=>{const item=el('div','om-confirm-person');item.append(el('strong','',resolvePerson(r.personId)||'メンバー'),el('span','',r.status==='left'?'退会':r.status==='confirmed'?'確認済み':'未確認'));if(r.confirmedAt!==null)item.append(el('time','',dateText(r.confirmedAt)+' '+timeText(r.confirmedAt)));return item;}));
      }
      async function refresh(membersPromise){
        if(!isCurrent())return;
        const version=++requestVersion;
        try{
          const [response,members]=await Promise.all([confirmations.readReceipts(scope),membersPromise??confirmations.readMembers(scope)]);
          if(!isCurrent()||version!==requestVersion)return;
          if(response?.status!=='ok'||members?.status!=='ok')throw Error('Unavailable');
          const rows=summarizeMessageConfirmation(m,members.members,response.receipts);
          lastRows=rows;
          const count=rows.filter(r=>r.status==='confirmed').length,total=rows.length;
          summary.dataset.status=count===0?'pending':count===total?'confirmed':'partial';
          const text=count+' / '+total+'人 '+(count===0?'未確認':'確認済み');
          if(summary.textContent!==text)summary.textContent=text;
          showDetail(rows);
        }catch(_){
          if(!isCurrent()||version!==requestVersion)return;
          lastRows=null;summary.dataset.status='unavailable';summary.textContent='取得できません';
          if(detailCurrent())detailProgress.replaceChildren(el('p','om-empty-small','確認状況を取得できません。再取得します。'));
        }
      }
      row.append(summary,button('詳細',()=>{
        if(!isCurrent())return;
        const panel=openDialog('確認状況');detailProgress=el('div','om-confirm-progress');panel.append(detailProgress);
        if(lastRows)showDetail(lastRows);else detailProgress.append(el('p','om-empty-small','読み込み中…'));
        void refresh();
      },'om-outline om-confirm-detail'));
      confirmationRows.set(row,{scope,current:isCurrent,refresh});
      return;
    }
    if(m.confirmation.targets[c.personId]!==c.joinedAt)return;
    const status=el('span','om-confirmed');status.setAttribute('role','status');
    const action=button('確認しました',async()=>{
      if(!current()||!row.isConnected)return;action.disabled=true;
      try{const response=await confirmations.confirm(scope);if(!current()||!row.isConnected)return;if(response?.status!=='ok'||!Number.isSafeInteger(response.confirmedAt))throw Error('Unavailable');showReceipt(response.confirmedAt);}
      catch(_){if(current()&&row.isConnected){status.textContent='確認を保存できません。再試行してください。';action.disabled=false;}}
    },'om-outline');action.disabled=true;row.append(action,status);
    function showReceipt(stamp){action.hidden=true;status.textContent='確認済み '+dateText(stamp)+' '+timeText(stamp);}
    async function load(){
      try{const result=await confirmations.readOwnConfirmation(scope);if(!current()||!row.isConnected)return;if(result?.status!=='ok')throw Error('Unavailable');if(result.confirmedAt!==null){if(!Number.isSafeInteger(result.confirmedAt))throw Error('Invalid');showReceipt(result.confirmedAt);}else action.disabled=false;}
      catch(_){if(current()&&row.isConnected){status.textContent='確認状態を取得できません。';action.disabled=true;const retry=button('再試行',()=>{retry.remove();status.textContent='';void load();},'om-outline');row.append(retry);}}
    }
    void load();
  }
  // 会話の保存期間。消し始めるまでの30日は、一覧の上で全員に知らせる。
  let keep=null;
  const keepStart=()=>keep.at+30*86400000,keepText=(from='会話設定')=>keep.months/12+'年を過ぎたメッセージと添付は、'+(keepStart()>Date.now()?dateText(keepStart())+'から':'')+'自動で消えます。残したい会話は、'+from+'から書き出してください。';
  async function loadKeep(){
    const scope=listScope;let value=null;
    try{value=scope&&typeof readKeep==='function'?await readKeep():null;}catch(_){value=null;}
    if(disposed||!sameScope(scope,listScope))return;
    keep=Number.isInteger(value?.months)&&Number.isSafeInteger(value.at)?value:null;
    const node=$('.om-keep-notice');node.hidden=!keep||keepStart()<=Date.now();if(!node.hidden)node.textContent=keepText();
  }
  async function exportConversation(c,title,status,action){
    const current=()=>dialog.open&&action.isConnected&&messageContextValid(c);
    if(globalThis.WorkBoardPolicy?.refuseExport())return;
    action.disabled=true;status.textContent='読み込んでいます…';
    try{
      const result=await readWholeConversation({...c,readHistory,current,onProgress:count=>{status.textContent='読み込んでいます…（'+count+'件）';}});
      if(!current())return;
      if(result.status!=='ok')throw Error('Unavailable');
      if(await globalThis.WorkBoardAudit.around('export.file','会話',async()=>true,{refused:false})===false)throw Error('Unrecorded');
      const rows=result.messages.map(m=>[dateTimeText(m.createdAt),resolvePerson(m.senderId)||'メンバー',m.deletedAt==null?inlineBodyPreview(m.body,m.refs):'（削除したメッセージ）',m.attachmentIds?.length||'']);
      const url=URL.createObjectURL(new Blob([globalThis.WorkBoardTaskCsv.stringify([['日時','名前','本文','添付の数'],...rows])],{type:'text/csv;charset=utf-8'})),anchor=el('a');
      anchor.href=url;anchor.download='Matoria_会話_'+title.replace(/[\\/:*?"<>|]/g,'_')+'.csv';anchor.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
      if(current())status.textContent=rows.length+'件を書き出しました。'+(result.complete?'':'量が多いため、新しいほうから'+rows.length+'件までです。')+'添付ファイルは含まれません。';
    }catch(_){if(current())status.textContent='書き出せませんでした。通信を確認して、もう一度お試しください。';}
    finally{action.disabled=false;}
  }
  const preferenceLabels=[['favorite','お気に入り','お気に入りの会話一覧に表示'],['muted','通知をミュート','新着通知の対象から除外する設定'],['pinned','会話を固定','「チャット」「部署」それぞれの先頭に表示'],['archived','アーカイブ','通常の一覧から移動']];
  function conversationSettings(){
    const c=context();if(!personal||!c||state.status!=='ready')return;
    const panel=openDialog('会話設定'),content=el('div','om-settings-content'),status=el('p','om-feedback','読み込み中…');status.setAttribute('role','status');panel.append(content,status);
    const current=()=>dialog.open&&content.isConnected&&state.status==='ready'&&messageContextValid(c);
    async function load(){
      try{
        const result=await personal.readPersonalState(c);if(!current())return;
        if(result?.status!=='ok'||!result.preferences||preferenceLabels.some(([key])=>typeof result.preferences[key]!=='boolean'))throw Error('Unavailable');
        const prefs={...result.preferences};status.textContent='';content.replaceChildren();
        if(selected()?.kind==='group'&&readGroup&&commands.manageGroup)content.append(button(selected().channel?'参加者を見る':'グループ管理',groupSettings,'om-outline'));
        if(readHistory){if(keep)content.append(el('p','om-coverage',keepText('ここ')));const save=button('この会話を書き出す',()=>void exportConversation(c,selected()?.title||'会話',status,save),'om-outline');content.append(save);}
        const controls=[];
        for(const [key,name,description] of preferenceLabels){
          const label=el('label','om-setting-row'),text=el('span','om-setting-copy'),input=el('input');input.type='checkbox';input.checked=prefs[key];input.setAttribute('aria-label',name);controls.push(input);text.append(el('strong','',name),el('small','',description));label.append(text,input);content.append(label);
          input.addEventListener('change',async()=>{
            if(!current())return;const desired=input.checked;controls.forEach(x=>x.disabled=true);status.textContent='保存しています…';
            try{const saved=await personal.setPersonalState({...c,patch:{[key]:desired}});if(saved?.status!=='ok')throw Error('Unavailable');prefs[key]=desired;if(!disposed)void reloadList();if(current())status.textContent='保存しました。';}
            catch(_){if(current()){input.checked=prefs[key];status.textContent='保存できませんでした。再試行してください。';}}
            finally{if(current())controls.forEach(x=>x.disabled=false);}
          });
        }
      }catch(_){if(current()){status.textContent='設定を取得できません。';content.replaceChildren(button('再試行',()=>{content.replaceChildren();status.textContent='読み込み中…';void load();},'om-outline'));}}
    }
    void load();
  }
  function groupSettings(){
    const c=context();if(!c)return;
    const panel=openDialog(selected()?.channel?'参加者':'グループ管理'),content=el('div','om-settings-content'),status=el('p','om-feedback','読み込み中…');
    status.setAttribute('role','status');panel.append(content,status);
    const current=()=>dialog.open&&content.isConnected&&messageContextValid(c);
    async function load(){
      try{
        const group=await readGroup(c);if(!current())return;
        if(group.status!=='ok')throw Error('Group unavailable');
        const roster=group.channel||group.archived||group.role==='member'?[]:await commands.users();
        if(!current())return;
        status.textContent='';content.replaceChildren();
        if(!group.channel)content.append(el('h3','','参加者'));
        const roleLabels=group.channel?{owner:'管理者',admin:'管理者',member:'メンバー'}:{owner:'所有者',admin:'管理者',member:'参加者'},names=el('ul');
        for(const row of group.members)names.append(el('li','',(resolvePerson(row.id)||'メンバー')+'（'+roleLabels[row.role]+'）'));
        content.append(names);
        if(group.invitations.length)content.append(el('p','','招待中 '+group.invitations.length+'人'));
        if(group.channel){content.append(el('p','','参加者は、'+(group.channel===c.roomId?'企業のメンバー':'部署のメンバー')+'と同じになります。変えるときは、「部署と権限」かアカウントの画面を使います。'));}
        let pending=false;
        async function save(change){
          if(!current()||pending)return;
          pending=true;status.textContent='保存しています…';
          try{
            const result=await commands.manageGroup(c.conversationId,{...change,expectedRevision:group.revision});
            if(!current())return;
            if(result.status==='ok'){
              if(change.type==='leave'){closeDialog();await store.setActiveConversation(null);shell.dataset.mobileView='list';return;}
              await load();
            }else if(result.status==='conflict'){
              await load();if(current())status.textContent='ほかの端末で更新されました。内容を確認してください。';
            }else status.textContent='グループ設定を保存できません。';
          }finally{pending=false;}
        }
        function picker(label,people,onSelect){
          const select=el('select');select.setAttribute('aria-label',label+'の対象');
          for(const person of people){const option=el('option','',person.displayName);option.value=person.personId;select.append(option);}
          const row=el('div','om-group-operation');row.append(select,button(label,()=>{if(select.value)onSelect(select.value);},'om-outline'));content.append(row);
        }
        if(group.role!=='member'&&!group.archived){
          const label=el('label','om-setting-row'),text=el('span','om-setting-copy'),input=el('input');input.type='checkbox';input.checked=group.adminsOnly===true;input.setAttribute('aria-label','お知らせ専用');
          text.append(el('strong','','お知らせ専用'),el('small','',(group.channel?'':'所有者と')+'管理者だけが書き込めます。ほかの人は、読む、確認する、リアクションができます。'));
          label.append(text,input);content.append(label);
          input.addEventListener('change',()=>void save({type:'setPosting',adminsOnly:input.checked}));
        }else if(group.adminsOnly)content.append(el('p','','お知らせ専用です。書き込めるのは'+(group.channel?'':'所有者と')+'管理者だけです。'));
        if(group.channel)return;
        if(group.role!=='member'){
          if(!group.archived){
            const title=el('input');title.type='text';title.maxLength=80;title.value=group.title;title.setAttribute('aria-label','グループ名');
            const rename=el('div','om-group-operation');rename.append(title,button('名前を変更',()=>void save({type:'rename',title:title.value}),'om-outline'));content.append(rename);
            const invites=roster.filter(person=>!group.members.some(member=>member.id===person.personId)&&!group.invitations.includes(person.personId));
            if(invites.length)picker('招待',invites,personId=>void save({type:'invite',personIds:[personId]}));
            const others=group.members.filter(member=>member.id!==c.personId&&member.role!=='owner').map(member=>({personId:member.id,displayName:resolvePerson(member.id)||'利用者',role:member.role}));
            const removable=others.filter(member=>group.role==='owner'||member.role!=='admin');
            if(removable.length)picker('グループから除外',removable,personId=>{if(window.confirm('選んだ参加者をグループから除外しますか？'))void save({type:'removeMember',personId});});
            if(group.role==='owner'&&others.length)picker('所有者を移譲',others,personId=>{if(window.confirm('選んだ参加者に所有者を移譲しますか？'))void save({type:'transferOwner',personId});});
          }
          content.append(button(group.archived?'会話を再開':'グループをアーカイブ',()=>void save({type:'setArchived',archived:!group.archived}),'om-outline'));
        }
        if(group.role!=='owner')content.append(button('グループから退出',()=>{if(window.confirm('退出するとこの会話を閲覧できなくなります。退出しますか？'))void save({type:'leave'});},'om-outline'));
      }catch(_){if(current())status.textContent='グループ情報を取得できません。';}
    }
    void load();
  }
  const reactionLabels={like:'いいね',thanks:'ありがとう',agree:'賛成',checking:'確認中',question:'質問'};
  function currentMessage(m,c){return state.status==='ready'&&messageContextValid(c)&&state.messages.some(row=>row.id===m.id&&row.revision===m.revision&&row.deletedAt==null);}
  const reactionIcons={like:'\ud83d\udc4d',thanks:'\ud83d\ude4f',agree:'\u2705',checking:'\ud83d\udc40',question:'\u2753'};
  const reactionRows=new Map();
  function paintReactionSummary(entry,response){
    if(!entry.article.isConnected||!currentMessage(entry.message,entry.context))return;
    const {node,context:c}=entry,values=response?.status==='ok'&&response.reactions?response.reactions:{};
    const chips=[];
    for(const type of messagingReactionTypes){
      const count=Object.values(values).filter(value=>value===type).length;
      if(!count)continue;
      const own=values[c.personId]===type,caption=reactionLabels[type]+' '+count+'\u4ef6'+(own?'\uff08\u81ea\u5206\u3082\u30ea\u30a2\u30af\u30b7\u30e7\u30f3\u6e08\u307f\uff09':'');
      const chip=el('span','om-reaction-chip');chip.dataset.own=String(own);chip.title=caption;chip.setAttribute('role','img');chip.setAttribute('aria-label',caption);
      const icon=el('span','',reactionIcons[type]),number=el('span','',String(count));icon.setAttribute('aria-hidden','true');number.setAttribute('aria-hidden','true');chip.append(icon,number);
      if(own){const mark=el('span','om-reaction-own','\u2713');mark.setAttribute('aria-hidden','true');chip.append(mark);}
      chips.push(chip);
    }
    node.replaceChildren(...chips);node.hidden=!chips.length;
  }
  function stopReaction(entry){const watch=entry.watch;entry.watch=null;watch?.stop?.();}
  function startReaction(entry){
    if(entry.watch||!entry.article.isConnected||!currentMessage(entry.message,entry.context))return;
    const watch={stop:null};entry.watch=watch;
    try{
      const stop=decorations.observeReactions({...entry.context,messageId:entry.message.id},response=>{
        if(entry.watch===watch)paintReactionSummary(entry,response);
      });
      if(typeof stop!=='function')throw new TypeError('Disposable reaction observer required');
      if(entry.watch===watch)watch.stop=stop;else stop();
    }catch(_){if(entry.watch===watch){stopReaction(entry);paintReactionSummary(entry,null);}}
  }
  // Subscribe only at the existing, authorized per-message boundary while
  // a row intersects the timeline. No room-wide read or polling timer.
  const reactionObserver=typeof decorations?.observeReactions==='function'&&typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{
    for(const record of entries){
      const entry=reactionRows.get(record.target.dataset.messageId);
      if(!entry||entry.article!==record.target)continue;
      if(record.isIntersecting&&record.intersectionRatio>0&&document.visibilityState==='visible')startReaction(entry);else stopReaction(entry);
    }
  },{root:timeline}):null;
  function clearReactionRows(){reactionObserver?.disconnect();for(const entry of reactionRows.values())stopReaction(entry);reactionRows.clear();}
  function reactionVisibilityChanged(){
    for(const entry of reactionRows.values()){
      if(document.visibilityState==='visible'){reactionObserver?.unobserve(entry.article);reactionObserver?.observe(entry.article);}
      else stopReaction(entry);
    }
  }
  function renderReactionSummary(article,content,m,c){
    if(!decorations)return;
    const node=el('div','om-reaction-summary');node.hidden=true;node.setAttribute('role','group');node.setAttribute('aria-label','\u30ea\u30a2\u30af\u30b7\u30e7\u30f3');content.append(node);
    const entry={article,node,message:m,context:c,watch:null};reactionRows.set(m.id,entry);reactionObserver?.observe(article);
  }
  function messageQuickActions(m,c,style,onEdit=()=>{}){
    const choices=[];
    if(!cannotPost())choices.push(button('返信',()=>{
      const draft=compose();if(!draft||!currentMessage(m,c))return;
      onEdit();draft.replyTo=m.id;draft.editing=null;draft.attachmentIds=[];
      renderComposeContext();body.focus();
    },style));
    if(m.senderId===c.personId&&!archivedGroup()){
      if(!cannotPost())choices.push(button('編集',()=>{
        const draft=compose();if(!draft||!currentMessage(m,c))return;
        onEdit();draft.editing={messageId:m.id,expectedRevision:m.revision};
        draft.attachmentIds=[...(m.attachmentIds??[])];draft.files=[];draft.fileVersion++;
        draft.refs=[...(m.refs??[])];draft.replyTo=m.replyTo;draft.confirmationRequested=Boolean(m.confirmationRequested);
        store.setDraft(m.body);renderComposeContext();body.focus();
      },style));
      choices.push(button('削除',()=>{
        if(!currentMessage(m,c))return;
        const panel=openDialog('メッセージを削除');
        panel.append(el('p','','削除すると本文と参照は表示されなくなります。'),
          button('削除する',async()=>{
            const result=await store.remove({conversationId:c.conversationId,messageId:m.id,expectedRevision:m.revision});
            if(result.status==='ok')closeDialog();else notice('削除できませんでした。再読み込みしてください。');
          },'om-danger'));
      },style));
    }
    return choices;
  }
  function messageActions(m,c){
    const panel=openDialog('メッセージの操作'),content=el('div','om-message-options');panel.append(el('p','om-option-excerpt',Array.from(inlineBodyPreview(m.body,m.refs)||'業務データを共有').slice(0,120).join('')),content);
    const scope={...c,messageId:m.id};
    const current=()=>dialog.open&&content.isConnected&&state.status==='ready'&&messageContextValid(c)&&state.messages.some(x=>x.id===m.id&&x.revision===m.revision&&x.deletedAt==null);
    function section(title){const node=el('section','om-option-section'),status=el('p','om-feedback');status.setAttribute('role','status');node.append(el('h3','',title));content.append(node);return {node,status};}
    if(resolver.openDraft&&m.body?.trim()){
      const {node,status}=section('業務を作成');
      for(const [kind,label] of [['task','タスクを作成'],['schedule','予定を作成']]){
        const action=button(label,async()=>{
          if(!current())return;
          action.disabled=true;
          const location={conversationId:c.conversationId,messageId:m.id,scrollTop:timeline.scrollTop,query,dates:historyDates.fields.map(field=>field.value)};
          if(await resolver.openDraft(kind,m.revision,c,location)){closeDialog();return;}
          if(current()){action.disabled=false;status.textContent='元のメッセージを確認できません。';}
        },'om-outline');
        node.append(action);
      }
    }
    function actionSection(title,read,write,field,labels,canWrite=true){
      const {node,status}=section(title),holder=el('div','om-option-controls');node.append(holder,status);
      async function load(){
        if(!current())return;holder.replaceChildren();status.textContent='読み込み中…';
        try{const response=await read(scope);if(!current())return;if(response?.status!=='ok'||typeof response[field]!=='boolean')throw Error('Unavailable');const value=response[field];status.textContent='';
          if(!canWrite){holder.append(el('span','',value?'固定済み':'固定されていません'));status.textContent='共有固定は管理者が変更できます。';return;}
          const action=button(labels[Number(value)],async()=>{if(!current())return;action.disabled=true;status.textContent='保存しています…';try{const saved=await write({...scope,[field]:!value});if(!current())return;if(saved?.status!=='ok')throw Error('Unavailable');await load();}catch(_){if(current()){status.textContent='保存できませんでした。再試行してください。';action.disabled=false;}}},'om-outline');action.setAttribute('aria-pressed',String(value));holder.append(action);
        }catch(_){if(current()){status.textContent='状態を取得できません。';holder.append(button('再試行',()=>void load(),'om-outline'));}}
      }
      void load();
    }
    if(decorations){
      const {node,status}=section('リアクション'),holder=el('div','om-reaction-options');node.append(holder,status);
      async function load(){
        if(!current())return;holder.replaceChildren();status.textContent='読み込み中…';
        try{const response=await decorations.readReactions(scope);if(!current())return;if(response?.status!=='ok'||!response.reactions)throw Error('Unavailable');const reactions=response.reactions;status.textContent='';
          const entry=reactionRows.get(m.id);if(entry&&!entry.watch)paintReactionSummary(entry,response);
          for(const type of messagingReactionTypes){const active=reactions[c.personId]===type,count=Object.values(reactions).filter(v=>v===type).length;
            const choice=button(reactionIcons[type]+' '+reactionLabels[type]+(count?' '+count:''),async()=>{if(!current())return;const controls=[...holder.querySelectorAll('button')];controls.forEach(x=>x.disabled=true);status.textContent='保存しています…';try{const saved=await decorations.setReaction({...scope,reaction:active?null:type});if(!current())return;if(saved?.status!=='ok')throw Error('Unavailable');await load();}catch(_){if(current()){status.textContent='保存できませんでした。再試行してください。';controls.forEach(x=>x.disabled=false);}}},'om-outline');choice.setAttribute('aria-label',reactionLabels[type]);choice.setAttribute('aria-pressed',String(active));holder.append(choice);}
        }catch(_){if(current()){status.textContent='リアクションを取得できません。';holder.append(button('再試行',()=>void load(),'om-outline'));}}
      }
      void load();
    }
    if(personal)actionSection('自分だけの保存',scope=>personal.readBookmark(scope),scope=>personal.setBookmark(scope),'bookmarked',['ブックマークに追加','ブックマークを解除']);
    if(decorations&&selected()?.kind==='group')actionSection('グループで共有',scope=>decorations.readSharedPin(scope),scope=>decorations.setSharedPin(scope),'pinned',['会話に固定','固定を解除'],['owner','admin'].includes(selected()?.role));
  }
  function attachmentButton(label,messageId,attachmentId,c){
    const download=button(label,async()=>{
      if(!fileEnabled||!messageContextValid(c))return;
      download.disabled=true;
      try{
        const result=await attachments.downloadAttachment({roomId:c.roomId,conversationId:c.conversationId,messageId,attachmentId});
        if(!attachmentStillVisible(c,messageId,attachmentId))return;
        if(result?.status!=='ok'||!(result.bytes instanceof Uint8Array)){
          notice(result?.status==='limit'?'ダウンロード上限に達しました。時間をおいて再試行してください。':'添付ファイルを取得できません。');return;
        }
        const url=URL.createObjectURL(new Blob([result.bytes],{type:'application/octet-stream'})),anchor=el('a');
        anchor.href=url;anchor.download=result.filename;document.body.append(anchor);
        try{anchor.click();}finally{anchor.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
      }catch(_){if(messageContextValid(c))notice('添付ファイルを取得できません。');}
      finally{if(download.isConnected)download.disabled=!fileEnabled;}
    },'om-outline');
    download.disabled=!fileEnabled;return download;
  }
  function openMessageMenu(m,c,article,x,y){
    if(!article.isConnected||!currentMessage(m,c)||dialog.open)return;
    dismissMessageMenu();article.focus({preventScroll:true});
    const controls=el('div','om-context-actions');controls.setAttribute('role','group');controls.setAttribute('aria-label','メッセージの操作');
    const quick=messageQuickActions(m,c,'om-context-choice',()=>{if(dialog.open){focusBeforeDialog=null;closeDialog();}else dismissMessageMenu();});
    controls.append(...quick);
    if(personal||decorations||resolver.openDraft&&m.body?.trim())controls.append(button('その他',()=>{if(currentMessage(m,c))messageActions(m,c);else dismissMessageMenu();},'om-context-choice'));
    if(typeof actionMenu.showPopover!=='function'){openDialog('メッセージの操作').append(controls);return;}
    actionMenu.replaceChildren(controls);actionMenu.hidden=false;menuAnchor=article;menuScrollTop=timeline.scrollTop;
    try{actionMenu.showPopover();}catch(_){dismissMessageMenu();openDialog('メッセージの操作').append(controls);return;}
    const size=actionMenu.getBoundingClientRect(),left=Math.max(8,Math.min(x,innerWidth-size.width-8)),top=Math.max(8,Math.min(y,innerHeight-size.height-8));
    actionMenu.style.left=left+'px';actionMenu.style.top=top+'px';controls.querySelector('button')?.focus({preventScroll:true});
  }
  function bindMessageMenu(article,content,header,m,c){
    article.tabIndex=0;article.setAttribute('aria-haspopup','dialog');article.setAttribute('aria-keyshortcuts','Shift+F10 ContextMenu');
    const atBubble=()=>{const r=content.getBoundingClientRect();openMessageMenu(m,c,article,r.left,r.bottom);};
    const trigger=button('',atBubble,'om-message-menu-trigger');trigger.setAttribute('aria-label','メッセージの操作');trigger.setAttribute('aria-haspopup','dialog');
    trigger.innerHTML='<svg viewBox="0 0 20 20" width="18" height="18" fill="currentColor" aria-hidden="true"><circle cx="4" cy="10" r="1.6"/><circle cx="10" cy="10" r="1.6"/><circle cx="16" cy="10" r="1.6"/></svg>';header.append(trigger);
    const interactive=target=>target instanceof Element&&Boolean(target.closest('button,a,input,select,textarea,[contenteditable]'));
    // Right-clicking a button inside a bubble opens message actions too.
    // Left-click and touch retain the attachment/confirmation button behavior.
    content.addEventListener('contextmenu',event=>{if(event.target instanceof Element&&event.target.closest('a,input,select,textarea,[contenteditable]'))return;const selection=document.getSelection();if(selection&&!selection.isCollapsed&&content.contains(selection.anchorNode)&&content.contains(selection.focusNode))return;event.preventDefault();openMessageMenu(m,c,article,event.clientX,event.clientY);});
    article.addEventListener('keydown',event=>{if(event.target!==article)return;if(event.key==='ContextMenu'||event.key==='F10'&&event.shiftKey||event.key==='Enter'){event.preventDefault();event.stopPropagation();atBubble();}});
    // A stationary touch held for at least 500ms opens on release, not while scrolling.
    let press=null;
    content.addEventListener('pointerdown',event=>{press=event.pointerType==='touch'&&event.isPrimary&&!interactive(event.target)?{id:event.pointerId,x:event.clientX,y:event.clientY,at:performance.now()}:null;});
    content.addEventListener('pointermove',event=>{if(press&&event.pointerId===press.id&&Math.hypot(event.clientX-press.x,event.clientY-press.y)>8)press=null;});
    content.addEventListener('pointercancel',()=>{press=null;});content.addEventListener('pointerleave',()=>{press=null;});
    content.addEventListener('pointerup',event=>{const held=press;press=null;if(!held||event.pointerId!==held.id||performance.now()-held.at<500||Math.hypot(event.clientX-held.x,event.clientY-held.y)>8)return;event.preventDefault();openMessageMenu(m,c,article,event.clientX,event.clientY);});
  }
  function renderMessage(m,c){const own=m.senderId===c.personId,article=el('article','om-message'+(own?' om-own':''));article.dataset.messageId=m.id;
    const header=el('div','om-message-meta'),byline=el('div','om-message-byline'),name=el('strong','',resolvePerson(m.senderId)||'メンバー');name.title=name.textContent;
    const stamp=el('div','om-message-stamp');stamp.append(el('time','',timeText(m.createdAt)));if(m.editedAt)stamp.append(el('span','','編集済み'));byline.append(name,stamp);header.append(byline);article.append(header);
    const content=el('div','om-message-body');if(m.deletedAt!=null){content.append(el('p','om-deleted','メッセージは削除されました'));article.append(content);return article;}
    if(m.replyTo){const quote=el('div','om-quote','返信');content.append(quote);void resolver.resolveQuote(m.replyTo,c).then(r=>{if(quote.isConnected&&messageContextValid(c))quote.textContent=r.status==='available'?r.excerpt:'元のメッセージを参照できません';});}
    const references=m.refs??[],used=new Set(),location={conversationId:c.conversationId,messageId:m.id,scrollTop:timeline.scrollTop,query};
    if(m.body){
      const paragraph=el('p','om-message-text');
      for(const part of decodeInlineBody(m.body,references)){
        if(part.type==='text')paragraph.append(createInlineTextNode(document,part));
        else{
          const ref=references[part.index];
          if(!ref){paragraph.append(document.createTextNode('参照できない業務データ'));continue;}
          used.add(key(ref));
          paragraph.append(refButton(ref,c,location,{inline:true,message:m}));
        }
      }
      content.append(paragraph);
    }
    for(const ref of references)if(!used.has(key(ref)))content.append(refButton(ref,c,location,{message:m}));
    for(const [i,attachmentId] of (m.attachmentIds??[]).entries())content.append(attachmentButton('添付ファイル '+(i+1)+' をダウンロード',m.id,attachmentId,c));
    if(m.confirmationRequested)renderConfirmation(m,c,content);renderReactionSummary(article,content,m,c);article.append(content);bindMessageMenu(article,content,header,m,c);return article;
  }
  async function renderTimeline({older=false}={}){
    dismissMessageMenu();
    const generation=++renderGeneration,c=context(),beforeHeight=timeline.scrollHeight,beforeTop=timeline.scrollTop,nearBottom=beforeHeight-beforeTop-timeline.clientHeight<90;
    const viewTop=timeline.getBoundingClientRect().top,pinned=[...timeline.querySelectorAll('[data-message-id]')].find(n=>n.getBoundingClientRect().bottom>viewTop);
    const pin=pinned?{id:pinned.dataset.messageId,offset:pinned.getBoundingClientRect().top-viewTop}:null;
    if(!c){clearConfirmationRows();clearReactionRows();timeline.replaceChildren(el('div','om-empty',state.status==='loading'?'会話を読み込み中…':state.status==='forbidden'||state.status==='locked'?'この会話は利用できません。':'会話を選ぶか、新規メッセージを作成してください。'));return;}
    const dates=historyDates.read(),searching=Boolean(query||dates.from!==null||dates.to!==null);
    const matches=searching?(await searchLoadedMessages(state.messages,{query,context:c,resolver,resolvePerson,...dates})).matches.slice().reverse():state.messages;
    if(disposed||generation!==renderGeneration||!messageContextValid(c))return;clearConfirmationRows();clearReactionRows();timeline.replaceChildren();
    searchCoverage.textContent=searching?'表示中の範囲（最大150件）の '+state.messages.length+'件から表示 '+matches.length+'件。'+(state.hasMore?'以前の履歴を追加できます。':'取得可能な履歴の先頭です。')+(state.hasNewer?'表示中の範囲より新しいメッセージは未取得のため、検索対象外です。':''):'';
    if(state.hasMore)timeline.append(button(searching?'以前の履歴を追加して検索':'以前のメッセージを表示',async()=>{await store.loadOlder();},'om-load-more'));
    if(!matches.length)timeline.append(el('div','om-empty',searching?'読み込んだ履歴に一致するメッセージがありません。':'まだメッセージがありません。最初のメッセージを送信しましょう。'));
    let lastDay='';for(const m of matches){const day=dateText(m.createdAt);if(day!==lastDay){timeline.append(el('div','om-date',day));lastDay=day;}timeline.append(renderMessage(m,c));}
    const pendingRow=!searching&&!state.hasNewer?outgoingRow(c):null;if(pendingRow)timeline.append(pendingRow);
    // An older window shown after a jump: the unloaded span up to the latest
    // message is explicit, and is filled only when the person asks.
    if(state.hasNewer){
      const gap=el('div','om-gap');gap.setAttribute('role','note');
      gap.append(el('p','','ここから最新までのメッセージは未取得です。'),button('新しいメッセージを読み込む',async()=>{await store.loadNewer();},'om-outline'),button('最新に戻る',async()=>{await store.refreshLatest();timeline.scrollTop=timeline.scrollHeight;},'om-outline'));
      timeline.append(gap);
    }
    // Rows can be added or trimmed at either end (at most 150 are kept) and edited
    // in place, so the first visible message is kept where it was on screen.
    const restorePin=()=>{timeline.scrollTop=beforeTop;const again=pin&&timeline.querySelector('[data-message-id="'+pin.id+'"]');if(again)timeline.scrollTop+=again.getBoundingClientRect().top-timeline.getBoundingClientRect().top-pin.offset;return Boolean(again);};
    if(lastId!==state.conversationId||!older&&!state.hasNewer&&(nearBottom||pendingRow))timeline.scrollTop=timeline.scrollHeight;
    else if(older){if(!restorePin())timeline.scrollTop=beforeTop+timeline.scrollHeight-beforeHeight;}
    else{restorePin();if(!state.hasNewer)$('.om-newer').hidden=false;}
    scheduleVisibleRead();scheduleConfirmationRefresh(0);
  }
  // Capacity is fetched on demand (shared panel open / attach click) and cached for 60s.
  const usageNode=el('p','om-usage');usageNode.hidden=true;usageNode.setAttribute('role','status');$('.om-shared-list').before(usageNode);
  // Keyed by room, person, conversation and join epoch so a rejoin or revocation never reuses old totals.
  let usage=null;const usageKey=c=>[c.roomId,c.personId,c.conversationId,c.joinedAt].join('|');
  const mb=v=>(v/1e6).toFixed(v>=1e8?0:1)+'MB';
  const usageLevel=u=>u.globalBytes>=u.cleanupBytes?'cleanup':u.globalBytes>=u.warnBytes?'warn':'ok';
  function renderUsage(){
    const c=context(),u=usage&&c&&state.status==='ready'&&usage.id===usageKey(c)?usage.value:null;if(!u)usage=null;
    usageNode.hidden=!u;if(!u)return;
    const level=usageLevel(u);usageNode.dataset.level=level;
    usageNode.textContent='保存容量 会社全体 '+mb(u.globalBytes)+'/'+mb(u.limitBytes)+'（本人 '+mb(u.personBytes)+'・この会話 '+mb(u.conversationBytes)+'・本日 '+mb(u.dailyBytes)+'/'+mb(u.dailyLimitBytes)+'）'+(level==='cleanup'?'。整理が必要です。不要な添付の削除を検討してください。':level==='warn'?'。残りが少なくなっています。':'');
  }
  async function refreshUsage(){
    const c=context();if(!c||typeof attachments?.readAttachmentUsage!=='function')return null;
    if(!(usage&&usage.id===usageKey(c)&&Date.now()-usage.at<60000)){
      const result=await attachments.readAttachmentUsage({roomId:c.roomId,conversationId:c.conversationId});
      if(!messageContextValid(c))return null;
      usage=result.status==='ok'?{id:usageKey(c),at:Date.now(),value:result}:null;
    }
    renderUsage();return usage?.value??null;
  }
  async function warnAboutCapacity(){
    const u=await refreshUsage().catch(()=>null);if(!u||sendPending)return;
    if(u.dailyBytes>=u.dailyLimitBytes)notice('本日のアップロード上限（'+mb(u.dailyLimitBytes)+'）に達しています。');
    else if(usageLevel(u)==='cleanup')notice('保存容量の整理が必要です。新しい添付は上限に達すると保存できません。');
    else if(usageLevel(u)==='warn')notice('保存容量が少なくなっています。不要な添付の整理をご検討ください。');
  }
  async function renderShared(){
    void refreshUsage().catch(()=>{});
    const c=context(),generation=++sharedGeneration,node=$('.om-shared-list');
    node.replaceChildren(el('p','om-empty-small','読み込み中…'));
    if(!c)return;
    const current=()=>!disposed&&!shared.hidden&&generation===sharedGeneration&&messageContextValid(c);
    const type=sharedFilter.value||null,dates=sharedDates.read();
    sharedCoverage.textContent='取得済み履歴が対象です。共有項目は1ページ最大50件です。';
    try{
      const readAttachmentMetadata=typeof attachments?.readAttachmentMetadata==='function'
        ?items=>attachments.readAttachmentMetadata({...c,items}):null;
      const {rows,attachments:page}=await selectSharedData(state.messages,{context:c,resolver,type,...dates,readAttachmentMetadata,attachmentOffset:sharedAttachmentOffset});
      if(!current())return;
      node.replaceChildren();
      sharedAttachmentOffset=page.offset;
      if(page.total){
        sharedCoverage.textContent+=' 添付候補 '+(page.offset+1)+'〜'+(page.offset+page.checked)+' / '+page.total+'件を確認しました。';
        const pages=el('div','om-shared-pages');
        const openPage=offset=>{sharedAttachmentOffset=offset;void renderShared();};
        if(page.offset>0)pages.append(button('前の添付候補',()=>openPage(page.offset-1),'om-outline'));
        if(page.offset+page.checked<page.total)pages.append(button('次の添付候補',()=>openPage(page.offset+page.checked),'om-outline'));
        if(pages.childElementCount)node.append(pages);
      }
      if(state.hasMore)node.append(button('以前の履歴を追加',async()=>{await store.loadOlder();},'om-load-more'));
      if(!rows.length)node.append(el('p','om-empty-small','このページに一致する共有データはありません。'));
      for(const row of rows){
        const b=button(row.title||row.url,async()=>{
          if(!current())return;
          if(query||historyDates.fields.some(field=>field.value)){
            clearHistoryQuery();expandHistory(false);
            await renderTimeline();
          }
          if(!current())return;
          const message=timeline.querySelector('[data-message-id="'+row.messageId+'"]');
          if(message){shared.hidden=true;shell.dataset.shared='false';message.scrollIntoView({block:'center'});message.classList.add('om-highlight');message.tabIndex=-1;message.focus({preventScroll:true});}
        },'om-shared-row');
        b.prepend(el('small','',labels[row.type]));
        b.setAttribute('aria-label',row.title||row.url);
        node.append(b);
        if(row.type==='image')node.append(button(row.title+' を表示',()=>void previewImage(row,c),'om-outline'));
        if(row.attachmentId)node.append(attachmentButton(row.title+' をダウンロード',row.messageId,row.attachmentId,c));
      }
    }catch(_){if(current())node.replaceChildren(el('p','om-empty-small','共有データを取得できません。もう一度開いてください。'));}
  }
  let readFrame=0;
  function scheduleVisibleRead(){cancelAnimationFrame(readFrame);readFrame=requestAnimationFrame(()=>{const c=context();if(!c||state.status!=='ready'||state.hasNewer||document.visibilityState!=='visible'||timeline.clientHeight===0||query||historyDates.fields.some(field=>field.value))return;const rect=timeline.getBoundingClientRect(),nodes=[...timeline.querySelectorAll('[data-message-id]')];const visible=nodes.filter(n=>{const r=n.getBoundingClientRect();return r.bottom>rect.top&&r.top<rect.bottom;}).at(-1);const m=state.messages.find(x=>x.id===visible?.dataset.messageId);if(m)void store.markRead({conversationId:c.conversationId,cursor:{id:m.id,createdAt:m.createdAt},visible:true});});}
  function renderState(next){const previous=state;state=next;renderUsage();if(previewUrl&&previous.messages!==next.messages)closeDialog();const identityChanged=syncListIdentity();if(previous.conversationId!==state.conversationId||previous.joinedAt!==state.joinedAt&&previous.joinedAt!==null)closeDialog();renderHeader();const ready=state.status==='ready'&&Boolean(context());composer.hidden=!ready||cannotPost();renderPostNote();sendButton.disabled=!ready||sendPending;if(!ready){editor.setEnabled(false);editor.sync();}if(!context()&&(state.status==='locked'||state.status==='forbidden')){closeDialog();dialogContent.replaceChildren();if(state.status==='locked'){conversations=[];listLoading=false;listGeneration++;renderList();}shared.hidden=true;shell.dataset.shared='false';}
    if(state.conversationId!==lastId)renderList();
    if(ready)renderComposeContext();
    if(identityChanged&&listScope)void reloadList({preferCache:true});
    if(state.conversationId!==lastId)resetOriginal();
    if(state.messages!==lastMessages||state.conversationId!==lastId||state.status!==previous.status){const older=state.messages.length>previous.messages.length&&previous.messages[0]&&state.messages[0]?.id!==previous.messages[0].id&&state.messages.at(-1)?.id===previous.messages.at(-1)?.id;void renderTimeline({older:Boolean(older)});lastMessages=state.messages;lastId=state.conversationId;if(!shared.hidden)void renderShared();}
  }
  const rejectedNotice='添付できないファイルがあります。対応形式・1件5MB・最大5件を確認してください。';
  // Images are re-encoded once here (EXIF dropped); the stored File objects are reused by every retry.
  async function addFiles(files){
    if(!fileEnabled||!context()||sendPending)return;
    const c=context(),draft=compose();if(!draft||draft.editing)return;
    const picked=selectMessagingFiles(draft.files,files),fresh=picked.files.slice(draft.files.length),version=draft.fileVersion,keep=keepOriginal.checked;resetOriginal();
    if(!fresh.length){notice(picked.rejected?rejectedNotice:'');return;}
    const valid=()=>messageContextValid(c)&&compose()===draft&&draft.fileVersion===version&&!draft.editing;
    const hasImage=!keep&&fresh.some(item=>item.mime.startsWith('image/'));
    let prepared;
    if(hasImage){sendPending=true;renderComposeContext();notice('画像を準備しています…');}
    try{prepared=await prepareMessagingFiles(fresh,{keepOriginalImages:keep,isCurrent:valid});}
    finally{if(hasImage){sendPending=false;renderComposeContext();}}
    if(!valid())return;
    if(prepared.status!=='ok'){notice('画像を準備できませんでした。もう一度お試しいただくか、「原本のまま送る」を選んでください。');return;}
    const next=[...draft.files,...prepared.files];
    if(!store.canRetainFiles(draft,next)){notice('下書き内の添付ファイルは合計25MBまでです。');return;}
    draft.files=next;draft.fileVersion++;renderComposeContext();notice(picked.rejected?rejectedNotice:'');
  }
  fileInput.addEventListener('change',()=>{addFiles(Array.from(fileInput.files||[]));fileInput.value='';});
  composer.addEventListener('dragover',event=>{if(fileEnabled&&!sendPending&&Array.from(event.dataTransfer?.types||[]).includes('Files'))event.preventDefault();});
  composer.addEventListener('drop',event=>{if(!fileEnabled||!event.dataTransfer?.files?.length)return;event.preventDefault();addFiles(Array.from(event.dataTransfer.files));});
  body.addEventListener('paste',event=>{if(!fileEnabled||!event.clipboardData?.files?.length)return;event.preventDefault();addFiles(Array.from(event.clipboardData.files));});
  function clearComposer(draft,{retainAttempt=false}={}){
    Object.assign(draft,{refs:[],replyTo:null,editing:null,confirmationRequested:false,files:[],attachmentIds:[],fileVersion:draft.fileVersion+1,attempt:retainAttempt?draft.attempt:null});
  }
  async function submit(retry=false){
    const c=context(),d=compose();
    if(!c||!d||sendPending||cannotPost()||editor.isComposing())return;
    const editing=retry?null:d.editing,files=[...d.files];
    let input={body:state.draft||'',replyTo:d.replyTo,refs:d.refs,confirmationRequested:d.confirmationRequested,attachmentIds:editing?[...d.attachmentIds]:[]};
    const fingerprint=JSON.stringify([input,d.fileVersion]);
    if(!retry&&globalThis.WorkBoardPolicy?.mayWrite(input.body)===false)return;
    let attempt=d.attempt;
    if(retry&&!attempt?.payload)return;
    if(!retry&&attempt?.payload&&attempt.fingerprint!==fingerprint){
      notice('ひとつ前の送信結果を確認してから、新しい下書きを送信してください。');return;
    }
    if(!editing&&(!attempt||!retry&&attempt.fingerprint!==fingerprint)){
      attempt={id:newRequest(),fingerprint,uploaded:[],payload:null};
      d.attempt=attempt;
    }
    const preserveDraft=retry&&attempt.fingerprint!==fingerprint;
    sendPending=true;renderComposeContext();notice(files.length&&!attempt?.payload?'ファイルを保存しています…':'保存しています…');
    // A retry sends the stored payload, so the pending row shows that, not the current draft.
    if(!editing){const sending=attempt?.payload??null;outgoing={roomId:c.roomId,personId:c.personId,conversationId:c.conversationId,joinedAt:c.joinedAt,id:null,at:Date.now(),text:inlineBodyPreview((sending??input).body,(sending??input).refs).trim(),files:sending?(sending.attachmentIds?.length??0):files.length+input.attachmentIds.length};void renderTimeline();}
    try{
      const current=()=>messageContextValid(c)&&compose()===d&&(editing||d.attempt===attempt);
      if(!editing&&attempt.payload)input=attempt.payload;
      else if(!editing&&files.length){
        const saved=await uploadMessagingFiles({files,uploaded:attempt.uploaded,transport:attachments,scope:{roomId:c.roomId,conversationId:c.conversationId,requestId:attempt.id},isCurrent:current});
        if(!current())return;
        if(saved.status!=='ok'){
          notice(saved.status==='storage-limit'||saved.status==='daily-limit'?'添付の保存上限に達しました。':saved.status==='invalid'?'ファイルの内容・形式を確認してください。':'添付を保存できません。再試行してください。');
          return;
        }
        input.attachmentIds=saved.attachmentIds;
      }
      if(!current())return;
      if(!editing&&!attempt.payload){
        try{attempt.payload=validateRoomMessageInput(input,c.roomId);}
        catch(_){notice('本文または添付の内容を確認してください。');return;}
        input=attempt.payload;
      }
      const result=editing?await store.edit({conversationId:c.conversationId,...editing,input}):await store.send({conversationId:c.conversationId,requestId:attempt.id,input,preserveDraft});
      if(!editing&&outgoing&&outgoing.conversationId===c.conversationId)outgoing=result?.status==='sent'&&typeof result.id==='string'?{...outgoing,id:result.id}:null;
      // Sending from an older window returns to the latest messages, where the new one appears.
      if(result?.status==='sent'&&store.getSnapshot().hasNewer)void store.refreshLatest();
      if(!current()){
        if(result.status==='locked'&&state.status==='forbidden')notice('利用権限を確認できません。会話を開き直してください。');
        return;
      }
      if(result.status==='sent'||result.status==='ok'){
        if(preserveDraft)d.attempt=null;
        else{clearComposer(d);if(editing)store.setDraft('');}
        expandTools(false);notice('');
      }else if(result.status==='limit'){
        notice('送信回数の上限に達しました。時間をおいて再試行してください。下書きは保持しています。');
      }else if(result.status==='conflict'||result.status==='invalid'){
        if(!editing)d.attempt=null;
        notice('送信内容または更新の競合を確認してください。');
      }else notice(editing?'保存できませんでした。入力内容は保持されています。':'送信結果を確認できません。入力内容を保持しています。'+(retry?' 解消しない場合は管理者へご連絡ください。':''));
    }finally{sendPending=false;renderComposeContext();if(!editing){if(outgoing&&!outgoing.id)outgoing=null;void renderTimeline();}}
  }
  // Remember only harmless display preferences in this mounted identity.
  let pickerPreferences=null;
  // Both the manual picker and the report generator commit through the
  // existing composer. Restore the exact editor selection after a modal closes.
  function finishDraftInsertion(c,draft){
    notice('');
    focusBeforeDialog=body;
    dialog.addEventListener('close',()=>{if(messageContextValid(c)&&compose()===draft)editor.focusRange();},{once:true});
    closeDialog();
  }
  async function chooseReferences(){
    const c=context(),draft=compose();
    if(!c||!draft||sendPending||editor.isComposing())return;
    const insertionRange=editor.range(),originalBody=state.draft,originalRefs=JSON.stringify(draft.refs);
    const snapshot=readBusinessData();
    if(messagingRoomOf(snapshot)!==c.roomId)return;
    const panel=openDialog('業務リンクを選択'),picker=el('section','om-picker'),chosen=createPickerSelection();
    panel.append(picker);
    const valid=()=>dialog.open&&picker.isConnected&&messageContextValid(c)&&compose()===draft&&!sendPending&&state.draft===originalBody&&JSON.stringify(draft.refs)===originalRefs;
    const scope=JSON.stringify([c.roomId,c.personId]);
    const defaults={type:'all',sort:'updated-desc'};
    let {type,sort}=pickerPreferences?.scope===scope?pickerPreferences:defaults;
    let rows=[],loading=true,committing=false,unavailableCount=0,pageSize=60;
    const tabs=el('div','om-picker-tabs');tabs.setAttribute('role','tablist');tabs.setAttribute('aria-label','業務データの種類');
    const kinds=[['all','すべて'],['task','タスク'],['schedule','予定'],['memo','業務メモ']];
    const q=el('input');q.type='search';q.placeholder='件名・担当者で検索';q.setAttribute('aria-label','業務データを検索');
    const filters=el('div','om-picker-filters');
    function selectField(name){
      const label=el('label','om-picker-field');label.append(el('span','om-label',name));
      const node=el('select');node.setAttribute('aria-label',name);label.append(node);filters.append(label);return {node,label};
    }
    const owner=selectField('担当者・更新者'),status=selectField('状態'),period=selectField('期間'),order=selectField('並び替え');
    const completion=completionControl();
    // Finished records stay hidden until they are asked for.
    function completionControl(){
      const group=el('div','om-picker-completion');group.setAttribute('role','group');group.setAttribute('aria-label','完了区分で絞り込む');
      let value='open';
      const buttons=[['open','未完了'],['finished','完了のみ'],['all','全表示']].map(([id,label])=>{
        const node=button(label,()=>{set(id);renderFilters();refresh();},'');node.dataset.completion=id;group.append(node);return node;
      });
      function set(id){value=id;for(const node of buttons)node.setAttribute('aria-pressed',String(node.dataset.completion===id));}
      set(value);
      return {node:group,set,get value(){return value;}};
    }
    const dateRange=el('div','om-picker-dates');
    function dateField(name){
      const label=el('label','om-picker-field');label.append(el('span','om-label',name));
      const node=el('input');node.type='date';node.setAttribute('aria-label',name);label.append(node);dateRange.append(label);return node;
    }
    const from=dateField('開始日'),to=dateField('終了日');
    const dateHelp=el('p','om-picker-muted');
    const resultHead=el('div','om-picker-result-head'),count=el('span','om-picker-muted');
    count.setAttribute('role','status');
    const clear=button('絞り込み解除',()=>{q.value='';owner.node.value='';status.node.value='all';completion.set('open');period.node.value='all';from.value='';to.value='';sort='updated-desc';order.node.value=sort;dateRange.hidden=true;remember();renderFilters();refresh();},'om-outline');
    resultHead.append(count,clear);
    const choices=el('div','om-choice-list om-picker-list');choices.id='om-picker-results';choices.setAttribute('role','tabpanel');
    const more=button('さらに表示',()=>{pageSize+=60;renderResults(false);},'om-outline');
    const selectedSection=el('section','om-picker-selected'),selectedHead=el('div','om-picker-result-head'),selectedTitle=el('strong','','選択中 0件');
    const clearSelection=button('全解除',()=>{if(committing)return;chosen.clear();renderSelected();syncChecks();},'om-outline');
    selectedHead.append(selectedTitle,clearSelection);
    const selectedList=el('ol','om-picker-selected-list');selectedList.setAttribute('role','list');selectedList.setAttribute('aria-label','選択済みの業務データ');
    selectedSection.append(selectedHead,selectedList);
    const feedback=el('p','om-feedback');feedback.setAttribute('role','status');
    const footer=el('div','om-picker-footer');
    const cancel=button('取消',closeDialog,'om-outline');
    const apply=button('本文に挿入',()=>void applySelection(true),'om-primary');
    const attach=button('添付する',()=>void applySelection(false),'om-outline');
    async function applySelection(inline){
      if(!valid()||loading||committing||!chosen.values().length)return;
      committing=true;renderSelected();syncChecks();feedback.textContent='選択した業務データを確認しています…';
      const refs=[];
      try{
        for(const ref of chosen.values()){
          if(!valid())return;
          const value=await resolver.shareRecord(ref,c);
          if(!valid())return;
          if(!value){
            // Remove both the authorized projection and the selection when a
            // fresh read no longer permits the reference. Keep the draft and
            // all other selections intact; require explicit confirmation again.
            const denied=key(ref);
            rows=rows.filter(row=>key(row.ref)!==denied);
            chosen.remove(ref);unavailableCount++;
            renderFilters();renderResults(false);renderSelected();
            feedback.textContent='参照できない業務データを除外しました。選択内容を確認して再試行してください。';
            return;
          }
          refs.push(value);
        }
        if(!valid())return;
        let saved=false;
        if(inline){
          const parts=refs.flatMap((ref,index)=>index?[{type:'text',text:'、'},{type:'reference',ref}]:[{type:'reference',ref}]);
          saved=editor.replace(parts,insertionRange,{focus:false});
        }else{
          const model=readInlineDraft({body:originalBody||'',refs:draft.refs});
          const next=serializeInlineDraft({...model,legacyRefs:[...model.legacyRefs,...refs]},c.roomId);
          saved=commitDraftPayload(next,draft);
        }
        if(!saved){feedback.textContent='本文または業務リンクの上限を確認してください。下書きは保持されています。';return;}
        if(inline)finishDraftInsertion(c,draft);
        else{notice('');closeDialog();}
      }catch(_){if(valid())feedback.textContent='業務データを確認できません。入力内容は保持されています。';}
      finally{committing=false;if(valid()){renderSelected();syncChecks();}}
    }
    footer.append(cancel,attach,apply);
    picker.append(tabs,q,completion.node,filters,dateRange,dateHelp,resultHead,choices,more,selectedSection,feedback,footer);
    function options(node,entries,want){
      node.replaceChildren(...entries.map(([value,label])=>{const option=el('option','',label);option.value=value;return option;}));
      node.value=entries.some(([value])=>value===want)?want:entries[0][0];
    }
    function remember(){pickerPreferences={scope,type,sort};}
    function sortOptions(){
      const base=[['updated-desc','更新が新しい順'],['updated-asc','更新が古い順'],['created-desc','作成が新しい順'],['created-asc','作成が古い順'],['title','件名順']];
      if(type!=='memo')base.push(['date-asc',type==='task'?'期限が近い順':type==='schedule'?'予定日が近い順':'業務日付が近い順'],['date-desc',type==='task'?'期限が遠い順':type==='schedule'?'予定日が遠い順':'業務日付が遠い順']);
      if(type==='task')base.push(['priority','優先度が高い順']);
      return base;
    }
    function renderFilters(){
      const subset=rows.filter(row=>type==='all'||row.ref.type===type);
      const people=[...new Set(subset.map(row=>row.assignee).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ja'));
      const currentUser=snapshot.currentUser;
      const peopleOptions=[['','全員']];
      if(typeof currentUser==='string'&&currentUser.trim())peopleOptions.push(['self','自分'],['others','自分以外']);
      peopleOptions.push(['unassigned','担当者・更新者なし'],...people.filter(name=>name!==currentUser).map(name=>['person:'+name,name]));
      options(owner.node,peopleOptions,owner.node.value);
      owner.label.firstElementChild.textContent=type==='memo'?'更新者':type==='all'?'担当者・更新者':'担当者';
      // Offer only states that can appear with the current 完了区分.
      const statuses=[...new Set(filterSortPickerRows(rows,{type:'task',completion:completion.value}).map(row=>row.status).filter(Boolean))];
      status.label.hidden=type!=='task';
      options(status.node,[['all','全状態'],...statuses.map(v=>[v,v])],type==='task'?status.node.value:'all');
      options(order.node,sortOptions(),sort);sort=order.node.value;
      const periodLabel=type==='task'?'タスクの期限日':type==='schedule'?'予定日（期間が重なる予定を含む）':type==='memo'?'業務メモの更新日':'タスク期限・予定日・メモ更新日';
      dateHelp.textContent='期間の基準：'+periodLabel+'。日付不明の項目は期間指定時のみ対象外です。';
    }
    function changeType(value,focus=false){
      type=value;for(const node of tabs.children){const active=node.dataset.type===type;node.setAttribute('aria-selected',String(active));node.tabIndex=active?0:-1;if(active&&focus)node.focus();}
      status.node.value='all';owner.node.value='';renderFilters();remember();refresh();
    }
    for(const [value,label] of kinds){
      const node=button(label,()=>changeType(value),'om-picker-tab');node.dataset.type=value;node.id='om-picker-tab-'+value;node.setAttribute('role','tab');node.setAttribute('aria-controls',choices.id);node.setAttribute('aria-selected',String(type===value));node.tabIndex=type===value?0:-1;tabs.append(node);
    }
    tabs.addEventListener('keydown',event=>{
      const index=kinds.findIndex(([v])=>v===type);
      let next=event.key==='ArrowRight'?(index+1)%kinds.length:event.key==='ArrowLeft'?(index+kinds.length-1)%kinds.length:event.key==='Home'?0:event.key==='End'?kinds.length-1:null;
      if(next!==null){event.preventDefault();changeType(kinds[next][0],true);}
    });
    function syncChecks(){for(const input of choices.querySelectorAll('input[type=checkbox]')){input.checked=chosen.has(rows.find(row=>key(row.ref)===input.value)?.ref);input.disabled=committing;}}
    function renderSelected(focusRef=null,direction=null){
      selectedTitle.textContent='選択中 '+chosen.values().length+'件 / 20件';
      clearSelection.disabled=committing||!chosen.values().length;
      apply.disabled=attach.disabled=loading||committing||!chosen.values().length;
      selectedList.replaceChildren();
      const values=chosen.values();
      values.forEach((ref,index)=>{
        const row=rows.find(r=>key(r.ref)===key(ref)),name=row?.title||'参照できない業務データ',item=el('li','om-picker-selected-row');
        item.append(el('span','',name));
        for(const [delta,caption,label] of [[-1,'↑','上へ'],[1,'↓','下へ']]){
          const move=button(caption,()=>{if(committing)return;chosen.move(ref,delta);renderSelected(ref,delta);},'om-outline');
          move.setAttribute('aria-label',name+'を'+label);move.disabled=committing||index+delta<0||index+delta>=values.length;item.append(move);
          if(focusRef&&key(focusRef)===key(ref)&&direction===delta&&!move.disabled)queueMicrotask(()=>{if(move.isConnected)move.focus();});
        }
        const remove=button('解除',()=>{if(committing)return;chosen.remove(ref);renderSelected();syncChecks();},'om-outline');
        remove.setAttribute('aria-label',name+'を解除');remove.disabled=committing;item.append(remove);selectedList.append(item);
      });
    }
    function readPeriod(){
      if(period.node.value==='custom')return {from:from.value,to:to.value};
      return pickerPeriod(period.node.value);
    }
    function renderResults(reset=true){
      if(!valid())return;
      if(reset){pageSize=60;choices.scrollTop=0;}
      choices.setAttribute('aria-labelledby','om-picker-tab-'+type);
      choices.replaceChildren();
      const range=readPeriod();
      if(period.node.value==='custom'&&(!range.from||!range.to||range.from>range.to)){
        count.textContent='開始日と終了日を指定してください。';more.hidden=true;return;
      }
      const ownerValue=owner.node.value;
      const conditions={type,query:q.value,
        assignee:ownerValue.startsWith('person:')?ownerValue.slice(7):'',
        assigneeScope:['self','others','unassigned'].includes(ownerValue)?ownerValue:'all',
        currentUser:snapshot.currentUser||'',status:type==='task'?status.node.value:'all',period:range,sort};
      const filtered=filterSortPickerRows(rows,{...conditions,completion:completion.value});
      count.textContent=loading?'業務データを確認中…':filtered.length+'件'+(unavailableCount?'（参照できない項目は除外）':'');
      if(!filtered.length){
        const hidden=loading||completion.value==='all'?0:filterSortPickerRows(rows,{...conditions,completion:'all'}).length;
        choices.append(el('p','om-empty-small',loading?'閲覧権限を確認しています…':hidden
          ?(completion.value==='open'?'未完了':'完了したもの')+'には一致がありません。「全表示」にすると'+hidden+'件あります。':'一致する業務データがありません。'));
      }
      for(const row of filtered.slice(0,pageSize)){
        const label=el('label','om-choice om-picker-choice'),checkbox=el('input');checkbox.type='checkbox';checkbox.value=key(row.ref);checkbox.checked=chosen.has(row.ref);checkbox.disabled=committing;checkbox.setAttribute('aria-label',row.title);
        const copy=el('div','om-picker-copy');copy.append(el('strong','',row.title),el('small','',[labels[row.ref.type],row.assignee,row.status,row.priority?row.priority+'優先度':''].filter(Boolean).join(' · ')));
        label.append(checkbox,copy,el('small','om-picker-date',row.day||'日付なし'));
        checkbox.addEventListener('change',()=>{
          if(!valid()||committing)return;
          if(checkbox.checked&&!chosen.add(row.ref)){checkbox.checked=false;feedback.textContent='業務データは20件まで選択できます。';return;}
          if(!checkbox.checked)chosen.remove(row.ref);feedback.textContent='';renderSelected();
        });choices.append(label);
      }
      more.hidden=filtered.length<=pageSize;more.textContent='さらに表示（残り '+Math.max(0,filtered.length-pageSize)+'件）';
    }
    function refresh(){if(!committing)renderResults();}
    options(period.node,[['all','すべての期間'],['today','今日'],['week','今週'],['month','今月'],['custom','期間指定']],'all');
    dateRange.hidden=true;
    renderFilters();renderSelected();renderResults();
    q.addEventListener('input',refresh);
    for(const node of [owner.node,status.node,from,to])node.addEventListener('change',refresh);
    order.node.addEventListener('change',()=>{sort=order.node.value;remember();refresh();});
    period.node.addEventListener('change',()=>{dateRange.hidden=period.node.value!=='custom';refresh();});
    const candidates=[['task',snapshot.tasks],['schedule',snapshot.schedules],['memo',snapshot.memos]].flatMap(([type,items])=>(Array.isArray(items)?items:[]).filter(item=>item&&typeof item.id==='string').map(item=>({item,ref:{roomId:snapshot.roomId,type,recordId:item.id}})));
    try{
      // Authorization checks are local-bridge reads. Limit fan-out, and discard
      // results if the conversation, identity or draft changes during selection.
      for(let i=0;i<candidates.length;i+=8){
        if(!valid())return;
        const batch=await Promise.all(candidates.slice(i,i+8).map(async ({item,ref})=>projectPickerRow(item,ref,await resolver.resolve(ref,c))));
        if(!valid())return;
        rows.push(...batch.filter(Boolean));unavailableCount+=batch.filter(row=>!row).length;
      }
      if(!valid())return;
      loading=false;renderFilters();renderSelected();renderResults();
    }catch(_){
      if(valid()){rows=[];loading=false;renderSelected();renderResults();count.textContent='業務データを取得できません。';feedback.textContent='画面を閉じて再試行してください。';apply.disabled=attach.disabled=true;}
    }
  }
  async function newConversation(){const scope=listIdentity();if(!scope)return;const panel=openDialog('新規メッセージ'),form=el('form','om-new-form'),kind=el('select'),title=el('input'),people=el('div','om-choice-list');kind.setAttribute('aria-label','会話の種類');for(const [value,text] of [['direct','1対1'],['group','グループ'],['self','自分宛て']]){const o=el('option','',text);o.value=value;kind.append(o);}title.placeholder='グループ名';title.setAttribute('aria-label','グループ名');title.maxLength=80;title.hidden=true;form.append(kind,title,people);const openingHead=panel.firstChild,users=await commands.users();if(disposed||!dialog.open||panel.firstChild!==openingHead||!sameScope(scope,listIdentity()))return;function renderPeople(){title.hidden=kind.value!=='group';people.hidden=kind.value==='self';people.replaceChildren();for(const user of users){const label=el('label','om-choice'),input=el('input');input.type=kind.value==='direct'?'radio':'checkbox';input.name='participants';input.value=user.personId;label.append(input,el('span','',user.displayName));people.append(label);}}kind.addEventListener('change',renderPeople);renderPeople();const submit=el('button','om-primary','作成する');submit.type='submit';form.append(submit);const error=el('p','om-feedback');form.append(error);form.addEventListener('submit',async e=>{e.preventDefault();submit.disabled=true;try{const ids=[...people.querySelectorAll('input:checked')].map(x=>x.value);const result=kind.value==='self'?await commands.openSelf():kind.value==='direct'&&ids.length===1?await commands.openDirect(ids[0]):kind.value==='group'&&title.value.trim()?await commands.createGroup({title:title.value.trim(),invitees:ids}):{status:'invalid'};if(disposed||!sameScope(scope,listIdentity())||!form.isConnected)return;if(result?.status==='ok'){closeDialog();await reloadList();if(sameScope(scope,listIdentity()))await openConversation(result.conversationId);}else error.textContent='会話の種類と参加者を確認してください。';}finally{submit.disabled=false;}});panel.append(form);}
  // A queued scroll notification may arrive after the menu has opened. Close only for movement since opening.
  timeline.addEventListener('scroll',()=>{if(menuAnchor&&timeline.scrollTop!==menuScrollTop)dismissMessageMenu();scheduleVisibleRead();scheduleConfirmationRefresh(150);},{passive:true});$('#om-list-search').addEventListener('input',renderList);search.addEventListener('input',()=>{query=search.value;if(query)expandHistory(true);void renderTimeline();});body.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.ctrlKey&&!e.isComposing&&!editor.isComposing()&&e.keyCode!==229){e.preventDefault();void submit();}});$('[data-om=confirm]').addEventListener('change',e=>{compose().confirmationRequested=e.target.checked;});sendButton.addEventListener('click',()=>void submit());$('[data-om=refs]').addEventListener('click',chooseReferences);$('[data-om=new]').addEventListener('click',()=>void newConversation());$('[data-om=back]').addEventListener('click',()=>{shell.dataset.mobileView='list';});$('[data-om=close]').addEventListener('click',onClose);$('[data-om=list-close]').addEventListener('click',onClose);$('[data-om=settings]').addEventListener('click',conversationSettings);$('[data-om=shared]').addEventListener('click',()=>{sharedAttachmentOffset=0;shared.hidden=false;shell.dataset.shared='true';void renderShared();});$('[data-om=hide-shared]').addEventListener('click',()=>{shared.hidden=true;shell.dataset.shared='false';});$('#om-shared-filter').addEventListener('change',()=>{sharedAttachmentOffset=0;void renderShared();});$('.om-newer button').addEventListener('click',()=>{timeline.scrollTop=timeline.scrollHeight;$('.om-newer').hidden=true;});
  searchToggle.addEventListener('click',()=>{
    const open=shell.dataset.historyOpen!=='true';expandHistory(open);
    if(open)search.focus();else{clearHistoryQuery();void renderTimeline();}
  });
  composeToggle.addEventListener('click',()=>expandTools(shell.dataset.toolsOpen!=='true'));
  for(const field of historyDates.fields)field.addEventListener('change',()=>{expandHistory(true);void renderTimeline();});
  for(const field of sharedDates.fields)field.addEventListener('change',()=>{sharedAttachmentOffset=0;void renderShared();});
  const stopStore=store.subscribe(renderState),stopList=commands.subscribe?.(options=>void reloadList(options));
  // Loads one bounded window centred on the target (however old it is). An
  // unloaded, deleted or forbidden target is never reported as success.
  async function loadWindow(c,messageId){
    let requested=false,waits=0;
    for(;;){
      const snap=store.getSnapshot();
      if(!messageContextValid(c)||snap.status!=='ready'||snap.conversationId!==c.conversationId)return {status:'unavailable'};
      const found=snap.messages.find(m=>m.id===messageId);
      if(found)return found.deletedAt==null?{status:'ok',loaded:requested}:{status:'missing'};
      if(requested)return {status:'unavailable'};
      const loaded=await store.loadAround(messageId);
      if(loaded?.status==='busy'){if(++waits>100)return {status:'unavailable'};await new Promise(resolve=>setTimeout(resolve,50));continue;}
      if(loaded?.status==='missing')return {status:'missing'};
      if(loaded?.status!=='ok')return {status:'unavailable'};
      requested=true;
    }
  }
  let lastJump='unavailable';
  const jumpNotice={missing:'対象のメッセージは削除されたか、閲覧できません。',
    unavailable:'対象のメッセージを読み込めませんでした。最新のメッセージを表示しています。'};
  function focusMessage(messageId){const target=timeline.querySelector('[data-message-id="'+messageId+'"]');if(!target)return false;target.scrollIntoView({block:'center'});target.tabIndex=-1;target.focus({preventScroll:true});return true;}
  async function openMessage(conversationId,messageId){
    if(disposed||!isMessageId(messageId))return false;
    await openConversation(conversationId);
    // History arrives asynchronously; wait (bounded) for this exact conversation to be ready.
    const ready=()=>{const now=context();return now&&now.conversationId===conversationId?now:null;};
    if(!ready())await new Promise(resolve=>{let stop=null;const finish=()=>{clearTimeout(timer);stop?.();resolve();};const timer=setTimeout(finish,10000);stop=store.subscribe(()=>queueMicrotask(()=>{if(ready()||['forbidden','locked'].includes(store.getSnapshot().status)||disposed)finish();}));});
    const c=ready();if(!c){lastJump='unavailable';return false;}
    const jump=await loadWindow(c,messageId);lastJump=jump.status;
    if(jump.status!=='ok'||!messageContextValid(c)){if(messageContextValid(c))notice(jumpNotice[jump.status]||jumpNotice.unavailable);return false;}
    await renderTimeline();return messageContextValid(c)&&focusMessage(messageId);
  }
  return {open:openConversation,openMessage,share,announce,lastJump:()=>lastJump,async restoreLocation(location){if(disposed||!context()||state.conversationId!==location?.conversationId||!isMessageId(location.messageId)||typeof location.query!=='string'||!Number.isFinite(location.scrollTop)||location.scrollTop<0)return false;const c=context();const jump=await loadWindow(c,location.messageId);if(jump.status!=='ok'){if(messageContextValid(c))notice(jumpNotice[jump.status]||jumpNotice.unavailable);return false;}query=location.query;search.value=query;const dates=Array.isArray(location.dates)&&location.dates.length===historyDates.fields.length?location.dates:null;historyDates.fields.forEach((field,i)=>{field.value=dates?.[i]??'';});expandHistory(Boolean(query||dates?.some(Boolean)));shell.dataset.mobileView='chat';await renderTimeline();if(!messageContextValid(c))return false;if(!jump.loaded){timeline.scrollTop=location.scrollTop;const target=timeline.querySelector('[data-message-id="'+location.messageId+'"]');if(!target)return false;target.tabIndex=-1;target.focus({preventScroll:true});return true;}return focusMessage(location.messageId);},dispose(){disposed=true;clearConfirmationRows();clearReactionRows();document.removeEventListener('visibilitychange',confirmationVisibilityChanged);document.removeEventListener('pointerdown',outsideMessageMenu,true);document.removeEventListener('keydown',escapeMessageMenu,true);window.removeEventListener('resize',resizeMessageMenu);dismissMessageMenu();cancelAnimationFrame(readFrame);listGeneration++;renderGeneration++;sharedGeneration++;stopStore?.();stopList?.();formatControls?.dispose();editor.dispose();if(!summaryOwner)notifications.dispose();resolver.clear?.();closeDialog();shell.remove();}};
}
