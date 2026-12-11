// Ver.235 personal inbox presentation: keep actionable notifications separate from lightweight reactions.
(function installInboxUiV183(){
  const W=window.WorkBoardWorkflowV152;if(!W)return;
  let frame=0,retired=false,filter='unread',category='important',drawer=null,badge=null,drawerSignature='';
  const inboxBusy=new Set();
  let inboxReturnFocus=null,inboxLastFocus=null;
  const inboxInertRoots=new Set();
  const formal=typeof window.WorkBoardStorageV1?.readScope==='function';
  const observers=[],pendingTimers=new Set();
  function scopeCurrent(){
    if(!formal)return true;
    if(!retired&&W.scopeCurrent?.()===true&&!retired)return true;
    retire();return false;
  }
  function defer(fn,delay){
    if(!scopeCurrent())return;
    const id=setTimeout(()=>{pendingTimers.delete(id);if(scopeCurrent())fn()},delay);
    if(formal)pendingTimers.add(id);
  }
  function retire(){
    if(!formal||retired)return;
    retired=true;
    window.removeEventListener('workboard:account-retired',retire);
    window.removeEventListener('workflow-v152-update',schedule);
    if(frame){cancelAnimationFrame(frame);frame=0}
    pendingTimers.forEach(id=>clearTimeout(id));pendingTimers.clear();
    observers.forEach(observer=>observer.disconnect());observers.length=0;
    document.removeEventListener('keydown',handleInboxKeydown,true);
    document.removeEventListener('focusin',handleInboxFocus,true);
    inboxInertRoots.forEach(node=>{node.inert=false});inboxInertRoots.clear();
    document.body.classList.remove('workflow-drawer-open-v152');
    drawer?.remove();drawer=badge=null;drawerSignature='';inboxBusy.clear();
    inboxReturnFocus=inboxLastFocus=null;
    document.querySelectorAll('[data-open-personal-inbox-v153],.workflow-mention-helper-v153').forEach(node=>node.remove());
  }
  const esc=v=>String(v||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
  function users(){return W.users?.()||[]}
  function isReaction(item){return String(item?.type||'')==='reaction'}
  function openTask(id){if(!scopeCurrent())return;
    const target=String(id||'');if(!target)return;
    // Existing Classic task navigation may run after the drawer is closed.
    closeDrawer();
    let node=document.querySelector(`[data-task-id="${CSS.escape(target)}"]`);
    if(node){node.click();return}
    document.querySelector('.nav-item[data-layout="tasks"]')?.click();
    document.querySelector('[data-task-layout="list"]')?.click();
    document.getElementById('resetFilters')?.click();
    const task=W.taskMap().get(target),q=document.getElementById('searchInput');
    if(task&&q){q.value=task.title||'';q.dispatchEvent(new Event('input',{bubbles:true}))}
    defer(()=>document.querySelector(`[data-task-id="${CSS.escape(target)}"]`)?.click(),140);
  }
  function removeLegacyNav(){document.querySelectorAll('.workflow-inbox-nav-v152').forEach(node=>node.remove())}
  function inboxItems(){
    return Object.entries(W.inboxFor?.()||{})
      .map(([id,item])=>({id,...item}))
      .sort((a,b)=>(a.readAt?1:0)-(b.readAt?1:0)||Number(b.createdAt)-Number(a.createdAt));
  }
  function categoryItems(items,hasReaction){
    if(!hasReaction)return items;
    return category==='reaction'?items.filter(isReaction):items.filter(item=>!isReaction(item));
  }
  function ensureDrawer(){
    if(drawer?.isConnected)return;
    drawer=document.createElement('div');
    drawer.className='workflow-inbox-shell-v152 workflow-inbox-shell-v153';
    drawer.hidden=true;
    drawer.innerHTML=`<div class="workflow-drawer-backdrop-v152" data-close-inbox-v153></div><aside class="workflow-drawer-v152" role="dialog" aria-modal="true" aria-label="自分への通知"><header><div><small>PERSONAL INBOX</small><h3>自分への通知</h3></div><button type="button" class="icon-button" data-close-inbox-v153 aria-label="閉じる">×</button></header><p class="workflow-inbox-help-v153">あなた宛ての担当変更、コメント、@メンション、状態変更だけを表示します。共有ルーム全体の更新履歴は、今日ビューの「全体のお知らせ」で確認できます。</p><div class="workflow-inbox-category-tabs-v235" data-inbox-category-tabs-v235 hidden><button type="button" data-inbox-category-v235="important" class="active">要確認 <strong data-inbox-category-count-v235="important" hidden>0</strong></button><button type="button" data-inbox-category-v235="reaction">リアクション <strong data-inbox-category-count-v235="reaction" hidden>0</strong></button></div><div class="workflow-inbox-tabs-v152"><button type="button" data-inbox-filter-v153="unread" class="active">未読</button><button type="button" data-inbox-filter-v153="all">すべて</button><button type="button" class="workflow-mark-all-v152" data-mark-all-v153>すべて既読</button></div><div class="workflow-inbox-list-v152" data-inbox-list-v153></div></aside>`;
    document.body.appendChild(drawer);drawerSignature='';
    drawer.querySelectorAll('[data-close-inbox-v153]').forEach(x=>x.addEventListener('click',closeDrawer));
    drawer.querySelectorAll('[data-inbox-filter-v153]').forEach(x=>x.addEventListener('click',()=>{filter=x.dataset.inboxFilterV153;renderDrawer()}));
    drawer.querySelectorAll('[data-inbox-category-v235]').forEach(x=>x.addEventListener('click',()=>{category=x.dataset.inboxCategoryV235;renderDrawer()}));
    drawer.querySelector('[data-mark-all-v153]')?.addEventListener('click',async()=>{
      if(!scopeCurrent())return;
      const items=inboxItems(),hasReaction=items.some(isReaction);
      if(!hasReaction){await W.markAllInboxRead();renderAll();return}
      const targets=categoryItems(items,true).filter(item=>!item.readAt);
      await Promise.allSettled(targets.map(item=>W.markInboxRead(item.id,true,undefined,item.readAt)));
      renderAll();
    });
    drawer.querySelector('[data-inbox-list-v153]')?.addEventListener('click',async event=>{
      if(!scopeCurrent())return;
      const readButton=event.target.closest?.('[data-inbox-read-v153]');
      if(readButton){
        event.preventDefault();
        const id=String(readButton.dataset.inboxReadV153||'');
        if(!id||inboxBusy.has(id))return;
        const item=(W.inboxFor?.()||{})[id];if(!item)return;
        inboxBusy.add(id);readButton.disabled=true;readButton.setAttribute('aria-busy','true');
        try{await W.markInboxRead(id,!Boolean(item.readAt),undefined,item.readAt);}
        catch(error){if(!scopeCurrent())return;console.warn('Inbox read action failed',error);W.notify?.('通知の既読状態を更新できませんでした。通信状態を確認して再試行してください。',true)}
        finally{inboxBusy.delete(id);renderAll()}
        return;
      }
      const openButton=event.target.closest?.('[data-inbox-open-v153]');
      if(!openButton)return;
      const id=String(openButton.dataset.inboxOpenV153||'');
      if(!id)return;
      const before=(W.inboxFor?.()||{})[id];
      await W.markInboxRead(id,true,undefined,before?.readAt);if(!scopeCurrent())return;const item=(W.inboxFor?.()||{})[id];if(item)openTask(item.taskId);
    });
  }
  // Keep the existing drawer and toast layer; own modal focus only while open.
  function inboxPanel(){return drawer?.querySelector('.workflow-drawer-v152')}
  function canFocusInboxNode(node){
    return node instanceof HTMLElement&&node.isConnected&&!node.closest('[hidden],[inert]')&&
      !node.matches(':disabled')&&node.getClientRects().length>0&&getComputedStyle(node).visibility!=='hidden';
  }
  function nativeDialogOpen(){return Boolean(document.querySelector('dialog[open]'))}
  function focusInboxStart(){inboxPanel()?.querySelector('button[data-close-inbox-v153]')?.focus({preventScroll:true})}
  function syncInboxBackground(){
    document.querySelectorAll('.app-shell,#workMobileHeader,.work-mobile-overlay').forEach(node=>{
      if(!node.inert){node.inert=true;inboxInertRoots.add(node)}
    });
  }
  function restoreInboxFocus(previous){
    if(!drawer||drawer.hidden||nativeDialogOpen())return;
    const panel=inboxPanel();if(!panel)return;
    if(panel.contains(document.activeElement)&&canFocusInboxNode(document.activeElement))return;
    const prior=previous?.hasAttribute?.('data-inbox-read-v153')||previous?.hasAttribute?.('data-inbox-open-v153')?previous:inboxLastFocus;
    const attribute=prior?.hasAttribute?.('data-inbox-read-v153')?'data-inbox-read-v153':'data-inbox-open-v153';
    const id=prior?.getAttribute?.(attribute);
    const replacement=id?panel.querySelector(`[${attribute}="${CSS.escape(id)}"]`):null;
    if(canFocusInboxNode(replacement)){replacement.focus({preventScroll:true});return}
    const fallback=id?panel.querySelector(`[data-inbox-filter-v153="${filter}"]`):null;
    if(canFocusInboxNode(fallback))fallback.focus({preventScroll:true});else focusInboxStart();
  }
  function handleInboxFocus(event){
    if(!drawer||drawer.hidden||nativeDialogOpen())return;
    if(inboxPanel()?.contains(event.target)){inboxLastFocus=event.target;return}
    syncInboxBackground();focusInboxStart();
  }
  function handleInboxKeydown(event){
    if(!drawer||drawer.hidden||event.defaultPrevented||nativeDialogOpen())return;
    if(event.key==='Escape'){
      event.preventDefault();event.stopPropagation();closeDrawer();return;
    }
    if(event.key!=='Tab')return;
    syncInboxBackground();
    const controls=[...inboxPanel().querySelectorAll('button,[href],input,select,textarea,[tabindex]')]
      .filter(node=>node.tabIndex>=0&&canFocusInboxNode(node));
    const index=controls.indexOf(document.activeElement);
    if(!controls.length){event.preventDefault();focusInboxStart();return}
    if(index<0||(event.shiftKey?index===0:index===controls.length-1)){
      event.preventDefault();controls[event.shiftKey?controls.length-1:0].focus();
    }
  }
  function openDrawer(event){
    if(!scopeCurrent())return;
    ensureDrawer();if(!drawer.hidden){renderDrawer();return}
    inboxReturnFocus=event?.currentTarget instanceof HTMLElement?event.currentTarget:document.activeElement;
    inboxLastFocus=null;drawer.hidden=false;document.body.classList.add('workflow-drawer-open-v152');
    syncInboxBackground();renderDrawer();
    document.addEventListener('keydown',handleInboxKeydown,true);
    document.addEventListener('focusin',handleInboxFocus,true);
    focusInboxStart();
  }
  function closeDrawer(){
    if(!drawer||drawer.hidden)return;
    document.removeEventListener('keydown',handleInboxKeydown,true);
    document.removeEventListener('focusin',handleInboxFocus,true);
    drawer.hidden=true;document.body.classList.remove('workflow-drawer-open-v152');
    inboxInertRoots.forEach(node=>{node.inert=false});inboxInertRoots.clear();
    const candidates=[inboxReturnFocus,document.querySelector('[data-open-personal-inbox-v153]'),
      document.querySelector('.nav-item[data-layout="today"]'),document.querySelector('#workMobileHeader button')];
    inboxReturnFocus=null;inboxLastFocus=null;
    if(!nativeDialogOpen())candidates.find(canFocusInboxNode)?.focus({preventScroll:true});
  }
  function formatAge(ms){const d=Date.now()-Number(ms||0);if(d<60000)return'たった今';if(d<3600000)return`${Math.floor(d/60000)}分前`;if(d<86400000)return`${Math.floor(d/3600000)}時間前`;return`${Math.floor(d/86400000)}日前`}
  function iconFor(item){
    const type=String(item?.type||'');
    if(type==='mention')return'@';
    if(type==='comment'||type==='reply')return'💬';
    if(type==='reaction')return'♡';
    if(type==='assign')return'👤';
    return'↻';
  }
  // Busy state is transient UI state, independent of the notification content signature.
  function syncInboxBusy(){
    drawer?.querySelectorAll('[data-inbox-read-v153]').forEach(button=>{
      const busy=inboxBusy.has(String(button.dataset.inboxReadV153||''));
      if(button.disabled!==busy)button.disabled=busy;
      if(busy){if(button.getAttribute('aria-busy')!=='true')button.setAttribute('aria-busy','true')}
      else if(button.hasAttribute('aria-busy'))button.removeAttribute('aria-busy');
    });
  }
  function renderDrawer(){
    if(!scopeCurrent())return;
    ensureDrawer();
    const previousFocus=document.activeElement;
    const list=drawer.querySelector('[data-inbox-list-v153]'),items=inboxItems(),hasReaction=items.some(isReaction);
    if(!hasReaction)category='important';
    const scoped=categoryItems(items,hasReaction),shown=filter==='unread'?scoped.filter(x=>!x.readAt):scoped,limited=shown.slice(0,120);
    const importantUnread=items.filter(item=>!isReaction(item)&&!item.readAt).length;
    const reactionUnread=items.filter(item=>isReaction(item)&&!item.readAt).length;
    const categoryTabs=drawer.querySelector('[data-inbox-category-tabs-v235]');
    if(categoryTabs)categoryTabs.hidden=!hasReaction;
    drawer.querySelectorAll('[data-inbox-category-v235]').forEach(x=>x.classList.toggle('active',x.dataset.inboxCategoryV235===category));
    drawer.querySelectorAll('[data-inbox-filter-v153]').forEach(x=>x.classList.toggle('active',x.dataset.inboxFilterV153===filter));
    for(const [kind,count] of [['important',importantUnread],['reaction',reactionUnread]]){
      const node=drawer.querySelector(`[data-inbox-category-count-v235="${kind}"]`);if(!node)continue;
      node.textContent=String(count);node.hidden=count===0;
    }
    const help=drawer.querySelector('.workflow-inbox-help-v153');
    if(help)help.textContent=hasReaction
      ?'返信・担当変更・@メンションなどの要確認通知と、リアクションを分けて表示します。共有ルーム全体の更新履歴は、今日ビューの「全体のお知らせ」で確認できます。'
      :'あなた宛ての担当変更、コメント、@メンション、状態変更だけを表示します。共有ルーム全体の更新履歴は、今日ビューの「全体のお知らせ」で確認できます。';
    const markAll=drawer.querySelector('[data-mark-all-v153]');if(markAll)markAll.textContent=hasReaction?'このタブを既読':'すべて既読';
    const signature=JSON.stringify([filter,category,hasReaction,importantUnread,reactionUnread,limited.map(item=>[item.id,item.type,item.title,item.body,item.actor,item.createdAt,item.readAt,formatAge(item.createdAt)])]);
    if(signature===drawerSignature){syncInboxBusy();restoreInboxFocus(previousFocus);return}drawerSignature=signature;
    if(!shown.length){
      const label=hasReaction?(category==='reaction'?'リアクション':'要確認の通知'):'通知';
      list.innerHTML=`<div class="workflow-inbox-empty-v152"><strong>${filter==='unread'?`未読の${label}はありません`:`${label}はありません`}</strong><span>${category==='reaction'&&hasReaction?'コメントへのリアクションが届くとここに表示されます。':'自分宛ての担当変更、返信、コメント、@メンションなどがここに届きます。'}</span></div>`;
      restoreInboxFocus(previousFocus);return;
    }
    list.innerHTML=limited.map(item=>`<article class="workflow-inbox-item-v152 ${item.readAt?'is-read':'is-unread'}" data-inbox-type-v235="${esc(item.type)}"><button type="button" class="workflow-inbox-open-v152" data-inbox-open-v153="${esc(item.id)}"><span class="workflow-inbox-type-v152">${iconFor(item)}</span><span><strong>${esc(item.title)}</strong><em>${esc(item.body)}</em><small>${esc(item.actor||'')} ${formatAge(item.createdAt)}</small></span></button><button type="button" class="workflow-inbox-read-v152" data-inbox-read-v153="${esc(item.id)}">${item.readAt?'未読に戻す':'既読'}</button></article>`).join('');
    syncInboxBusy();restoreInboxFocus(previousFocus);
  }
  function patchTodayActivity(){
    const panel=document.querySelector('#todayView .activity-panel');if(!panel)return;
    const title=panel.querySelector('.activity-title-text');if(title&&title.textContent!=='全体のお知らせ')title.textContent='全体のお知らせ';
    const description=panel.querySelector('.activity-head>div:first-child>p');
    if(description&&description.dataset.workflowV153!=='1'){description.textContent='共有ルーム全体の新規追加・重要更新です。自分宛ての連絡は「自分への通知」で確認できます。';description.dataset.workflowV153='1'}
    const actions=panel.querySelector('.activity-actions');if(!actions)return;
    let entry=actions.querySelector('[data-open-personal-inbox-v153]');
    if(!entry){entry=document.createElement('button');entry.type='button';entry.className='ghost-button workflow-inbox-entry-v153';entry.dataset.openPersonalInboxV153='';entry.innerHTML='<span class="workflow-inbox-entry-icon-v153" aria-hidden="true">✉</span><span>自分への通知</span><strong class="workflow-inbox-entry-badge-v153" hidden>0</strong>';entry.title='担当変更・返信・@メンション・リアクションなど、自分宛ての通知を開く';entry.addEventListener('click',openDrawer);actions.prepend(entry)}
    badge=entry.querySelector('.workflow-inbox-entry-badge-v153');
  }
  function patchMentions(){
    const form=document.querySelector('#detailBody .task-comments-panel-v149 .comment-form, #detailBody #commentForm');if(!form||form.querySelector('.workflow-mention-helper-v153,.workflow-mention-helper-v152'))return;
    const textarea=form.querySelector('textarea');if(!textarea)return;
    const others=users().filter(x=>x&&x!==W.currentUser?.());if(!others.length)return;
    const helper=document.createElement('div');helper.className='workflow-mention-helper-v152 workflow-mention-helper-v153';helper.innerHTML=`<span>メンション</span>${others.map(name=>`<button type="button" data-mention-v153="${esc(name)}">@${esc(name)}</button>`).join('')}`;textarea.insertAdjacentElement('beforebegin',helper);
    helper.querySelectorAll('[data-mention-v153]').forEach(b=>b.addEventListener('click',()=>{if(!scopeCurrent())return;const token=`@${b.dataset.mentionV153} `,start=textarea.selectionStart??textarea.value.length,end=textarea.selectionEnd??start;textarea.value=textarea.value.slice(0,start)+token+textarea.value.slice(end);textarea.focus();textarea.setSelectionRange(start+token.length,start+token.length)}));
  }
  function renderAll(){
    if(!scopeCurrent())return;
    removeLegacyNav();ensureDrawer();patchTodayActivity();patchMentions();
    const n=W.unreadCount?.()||0;
    const entry=document.querySelector('[data-open-personal-inbox-v153]');badge=entry?.querySelector('.workflow-inbox-entry-badge-v153')||badge;
    if(badge){badge.textContent=String(n);badge.hidden=n===0}
    entry?.classList.toggle('has-unread',n>0);
    if(drawer&&!drawer.hidden){syncInboxBackground();renderDrawer()}
  }
  function schedule(){if(!scopeCurrent()||frame)return;frame=requestAnimationFrame(()=>{frame=0;renderAll()})}
  if(formal)window.addEventListener('workboard:account-retired',retire,{once:true});
  window.addEventListener('workflow-v152-update',schedule);
  const todayRoot=document.getElementById('todayView'),detailRoot=document.getElementById('detailBody');
  [todayRoot,detailRoot].filter(Boolean).forEach(root=>{const observer=new MutationObserver(m=>{if(m.some(x=>x.addedNodes.length||x.removedNodes.length))schedule()});observer.observe(root,{childList:true,subtree:true});if(formal)observers.push(observer)});
  // Narrow entry to the original drawer. No duplicate inbox data, writer,
  // Keep a single Classic inbox owner and subscription.
  if(!window.WorkBoardInboxUiV317){
    Object.defineProperty(window,'WorkBoardInboxUiV317',{
      value:Object.freeze({
        open(){openDrawer();return Boolean(drawer&&!drawer.hidden)},
        close(){closeDrawer()}
      }),writable:false,configurable:false
    });
  }
  renderAll();
})();
