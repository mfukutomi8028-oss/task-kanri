// Ver.152 personal reminders: reliable acknowledgement + quick presets.
(function installRemindersV152(){
  const W=window.WorkBoardWorkflowV152||window.WorkBoardWorkflowV150;if(!W)return;
  const formal=typeof window.WorkBoardStorageV1?.readScope==='function';
  let frame=0,retired=false,lastUser=W.currentUser?.()||'',notified=new Set(),clearing=new Set(),refusedClears=new Set();
  const observers=[],navigationTimers=new Set(),notices=new Set();
  function scopeCurrent(){
    if(!formal)return true;
    if(!retired&&W.scopeCurrent?.()===true&&!retired)return true;
    retire();return false;
  }
  function retire(){
    if(!formal||retired)return;
    retired=true;
    window.removeEventListener('workboard:account-retired',retire);
    ['workflow-v152-update','workflow-v150-update'].forEach(name=>window.removeEventListener(name,onWorkflowUpdate));
    window.removeEventListener('focus',schedule);
    window.removeEventListener('pageshow',schedule);
    document.removeEventListener('visibilitychange',onVisibilityChange);
    if(frame){cancelAnimationFrame(frame);frame=0}
    if(reminderTimeoutV363){clearTimeout(reminderTimeoutV363);reminderTimeoutV363=0}
    navigationTimers.forEach(id=>clearTimeout(id));navigationTimers.clear();
    observers.forEach(observer=>observer.disconnect());observers.length=0;
    for(const notice of notices){try{notice.onclose=null;notice.close()}catch(_){}}
    notices.clear();notified.clear();clearing.clear();refusedClears.clear();lastUser='';
    document.querySelectorAll('.workflow-reminder-v152,.today-reminders-v152').forEach(node=>node.remove());
  }
  const esc=v=>String(v||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
  function detailId(detail){const key=detail?.querySelector?.('[data-action="delete"]')?.dataset?.operationKey||'';return key.startsWith('task-delete:')?key.slice(12):''}
  function inputValue(ms){if(!ms)return'';const d=new Date(ms),p=n=>String(n).padStart(2,'0');return`${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`}
  function formatAt(ms){const d=new Date(ms),now=new Date(),p=n=>String(n).padStart(2,'0');const same=d.toDateString()===now.toDateString();return`${same?'今日':`${d.getMonth()+1}/${d.getDate()}`} ${p(d.getHours())}:${p(d.getMinutes())}`}
  function openTask(id){if(!scopeCurrent())return;let node=document.querySelector(`[data-task-id="${CSS.escape(String(id))}"]`);if(node){node.click();return}document.querySelector('.nav-item[data-layout="tasks"]')?.click();document.querySelector('[data-task-layout="list"]')?.click();document.getElementById('resetFilters')?.click();const task=W.taskMap().get(String(id)),q=document.getElementById('searchInput');if(task&&q){q.value=task.title||'';q.dispatchEvent(new Event('input',{bubbles:true}))}const timer=setTimeout(()=>{navigationTimers.delete(timer);if(scopeCurrent())document.querySelector(`[data-task-id="${CSS.escape(String(id))}"]`)?.click()},120);if(formal)navigationTimers.add(timer)}
  function presetAt(name){const d=new Date();if(name==='30m')return d.getTime()+30*60000;if(name==='1h')return d.getTime()+60*60000;if(name==='tomorrow9'){d.setDate(d.getDate()+1);d.setHours(9,0,0,0);return d.getTime()}return 0}
  async function clearOne(id,button,expectedReminder,options){if(!scopeCurrent()||clearing.has(id))return;clearing.add(id);const old=button?.textContent,expected=expectedReminder===undefined?(W.reminderFor?.(id)||null):expectedReminder;if(button){button.disabled=true;button.textContent='処理中…'}try{const r=await W.writeReminder(id,null,undefined,expected,options);if(!scopeCurrent())return;if(r?.ok){W.notify('リマインダーを確認済みにしました。');schedule()}else if(button){button.disabled=false;button.textContent=old||'確認済み'}return r}finally{clearing.delete(id)}}
  // Formal automatic clearing is quiet. A server refusal is not resent for the
  // same record on every repaint; an unavailable connection sends nothing and may retry.
  async function clearCompleted(){if(!scopeCurrent())return;const map=W.taskMap(),items=W.remindersFor?.()||{};for(const [id,item] of Object.entries(items)){if(!scopeCurrent())return;const task=map.get(id);if(!task||!W.isCompleted(task)||clearing.has(id))continue;const key=`${id}:${item.updatedAt}`;if(refusedClears.has(key))continue;const r=await clearOne(id,null,item,{silent:true});if(formal&&r&&!r.ok&&r.error!=='write-not-available')refusedClears.add(key)}}
  function stateLabel(item){if(!item)return['未設定','is-none'];const diff=Number(item.at)-Date.now();if(diff<=0)return['🔔 確認時刻','is-due'];if(diff<=86400000)return[formatAt(item.at),'is-soon'];return[formatAt(item.at),'is-future']}
  function patchDetail(){const detail=document.getElementById('detailBody');if(!detail||detail.classList.contains('empty'))return;const id=detailId(detail),task=W.taskMap().get(id);if(!task)return;detail.querySelector('.workflow-reminder-v150')?.remove();const item=W.reminderFor?.(id)||null,[label,klass]=stateLabel(item),sig=`${id}|${task.status||''}|${item?.at||0}|${item?.note||''}`;let existing=detail.querySelector('.workflow-reminder-v152');if(existing?.dataset.signature===sig){const badge=existing.querySelector('.workflow-reminder-state-v152');if(badge){badge.className='workflow-reminder-state-v152 '+klass;if(badge.textContent!==label)badge.textContent=label}return}existing?.remove();const section=document.createElement('section');section.className='detail-section workflow-reminder-v152';section.dataset.signature=sig;if(W.isCompleted(task))section.innerHTML='<div class="workflow-reminder-head-v152"><div><h4>確認リマインダー</h4><p>完了済みタスクにはリマインダーを設定しません。</p></div></div>';else section.innerHTML=`<div class="workflow-reminder-head-v152"><div><h4>確認リマインダー</h4><p>期限とは別に、自分だけの「あとで確認」を設定できます。</p></div><span class="workflow-reminder-state-v152 ${klass}">${esc(label)}</span></div><div class="workflow-reminder-presets-v152"><button type="button" data-reminder-preset-v152="30m">30分後</button><button type="button" data-reminder-preset-v152="1h">1時間後</button><button type="button" data-reminder-preset-v152="tomorrow9">明日9:00</button></div><div class="workflow-reminder-form-v152"><label><span>再確認日時</span><input type="datetime-local" data-reminder-at-v152 value="${esc(inputValue(item?.at||0))}"></label><label><span>メモ（任意）</span><input type="text" maxlength="120" data-reminder-note-v152 value="${esc(item?.note||'')}" placeholder="例：業者からの回答を確認"></label><div class="workflow-reminder-actions-v152"><button type="button" class="primary-button" data-save-reminder-v152>保存</button>${item?'<button type="button" class="ghost-button" data-clear-reminder-v152>解除</button>':''}</div></div>`;const panel=detail.querySelector('.task-detail-panel-v149[data-tab-panel="details"]')||detail,anchor=panel.querySelector('.workflow-relations-v152')||panel.querySelector('.workflow-dependencies-v149')||panel.querySelector('.detail-section');anchor?anchor.insertAdjacentElement('afterend',section):panel.appendChild(section);section.querySelectorAll('[data-reminder-preset-v152]').forEach(b=>b.addEventListener('click',()=>{if(!scopeCurrent())return;const input=section.querySelector('[data-reminder-at-v152]'),at=presetAt(b.dataset.reminderPresetV152);if(input&&at){input.value=inputValue(at);input.focus()}}));section.querySelector('[data-save-reminder-v152]')?.addEventListener('click',async e=>{if(!scopeCurrent())return;const button=e.currentTarget,raw=section.querySelector('[data-reminder-at-v152]')?.value||'',at=new Date(raw).getTime(),note=section.querySelector('[data-reminder-note-v152]')?.value.trim()||'';if(!raw||!Number.isFinite(at))return W.notify('再確認日時を入力してください。',true);if(at<=Date.now()+30000)return W.notify('現在より後の日時を設定してください。',true);button.disabled=true;button.textContent='保存中…';const r=await W.writeReminder(id,{at,note},undefined,item);if(!scopeCurrent())return;if(r?.ok){notified.delete(`${id}:${at}`);W.notify('確認リマインダーを設定しました。');schedule()}else{button.disabled=false;button.textContent='保存'}});section.querySelector('[data-clear-reminder-v152]')?.addEventListener('click',e=>clearOne(id,e.currentTarget,item))}
  function dueItems(){const map=W.taskMap(),items=W.remindersFor?.()||{},end=new Date();end.setHours(23,59,59,999);return Object.entries(items).map(([id,item])=>({id,item,task:map.get(id)})).filter(x=>x.task&&!W.isCompleted(x.task)&&Number(x.item.at)<=end.getTime()).sort((a,b)=>Number(a.item.at)-Number(b.item.at))}
  function patchToday(){const root=document.getElementById('todayView');if(!root||root.hidden)return;root.querySelector('.today-reminders-v150')?.remove();const items=dueItems(),sig=items.map(x=>`${x.id}:${x.item.at}:${x.item.note||''}`).join('|');let existing=root.querySelector('.today-reminders-v152');if(!items.length){existing?.remove();return}if(existing?.dataset.signature===sig){existing.querySelectorAll('.today-reminder-item-v152').forEach((article,index)=>{const entry=items[index];if(!entry)return;article.classList.toggle('is-due',Number(entry.item.at)<=Date.now());const time=article.querySelector('time'),label=formatAt(entry.item.at);if(time&&time.textContent!==label)time.textContent=label});return}existing?.remove();const section=document.createElement('section');section.className='today-reminders-v152';section.dataset.signature=sig;section.innerHTML=`<div class="today-reminders-head-v152"><div><span>PERSONAL REMINDER</span><h4>確認リマインダー</h4></div><strong>${items.length}件</strong></div><div class="today-reminder-list-v152">${items.slice(0,6).map(({id,item,task})=>`<article class="today-reminder-item-v152 ${Number(item.at)<=Date.now()?'is-due':''}"><button type="button" data-open-reminder-v152="${esc(id)}"><strong>${esc(task.title||'名称未設定')}</strong><span>${esc(item.note||'再確認する')}</span></button><div><time>${esc(formatAt(item.at))}</time><button type="button" class="ghost-button" data-clear-today-reminder-v152="${esc(id)}">確認済み</button></div></article>`).join('')}</div>`;const anchor=root.querySelector('.today-head-after-activity');anchor?anchor.insertAdjacentElement('afterend',section):root.prepend(section);section.querySelectorAll('[data-open-reminder-v152]').forEach(b=>b.addEventListener('click',()=>openTask(b.dataset.openReminderV152)));section.querySelectorAll('[data-clear-today-reminder-v152]').forEach(b=>b.addEventListener('click',e=>{const id=b.dataset.clearTodayReminderV152,expected=items.find(x=>x.id===id)?.item||null;clearOne(id,e.currentTarget,expected)}))}
  function notifyDue(){if(!scopeCurrent())return;const now=Date.now(),map=W.taskMap();for(const [id,item] of Object.entries(W.remindersFor?.()||{})){if(!scopeCurrent())return;const task=map.get(id);if(!task||W.isCompleted(task)||Number(item.at)>now)continue;const key=`${id}:${item.at}`;if(notified.has(key))continue;notified.add(key);W.notify(`🔔 ${task.title}${item.note?`：${item.note}`:''}`);try{if(scopeCurrent()&&'Notification'in window&&Notification.permission==='granted'){const notice=new Notification(`確認リマインダー：${task.title}`,{body:item.note||'確認時刻になりました。'});if(formal){notices.add(notice);notice.onclose=()=>notices.delete(notice)}}}catch(_){}}}
  // Ver.363: one owned wakeup at the next notification, state-label or local-day boundary.
  let reminderTimeoutV363=0;
  function nextPersonalReminderBoundaryV363(now=Date.now()){
    const midnight=new Date(now);midnight.setHours(24,0,0,0);
    let next=midnight.getTime();
    const map=W.taskMap();
    for(const [id,item] of Object.entries(W.remindersFor?.()||{})){
      const task=map.get(id);
      if(!task||W.isCompleted(task))continue;
      const at=Number(item?.at);
      if(!Number.isFinite(at)||at<=now)continue;
      if(at<next)next=at;
      const soon=at-86400000;
      if(soon>now&&soon<next)next=soon;
    }
    return next;
  }
  function armPersonalReminderV363(){
    if(!scopeCurrent())return;
    if(reminderTimeoutV363){clearTimeout(reminderTimeoutV363);reminderTimeoutV363=0}
    const now=Date.now(),next=nextPersonalReminderBoundaryV363(now);
    if(!Number.isFinite(next)||next<=now)return;
    const delay=Math.min(Math.max(1,next-now),2147483647);
    reminderTimeoutV363=setTimeout(()=>{reminderTimeoutV363=0;patch()},delay);
  }
  function patch(){if(!scopeCurrent())return;const user=W.currentUser?.()||'';if(user!==lastUser){lastUser=user;notified=new Set()}clearCompleted();if(!scopeCurrent())return;patchDetail();patchToday();notifyDue();armPersonalReminderV363()}
  function schedule(){if(!scopeCurrent()||frame)return;frame=requestAnimationFrame(()=>{frame=0;patch()})}
  function observe(target){if(!target)return;const observer=new MutationObserver(m=>{if(m.some(x=>x.addedNodes.length||x.removedNodes.length||x.type==='characterData'))schedule()});observer.observe(target,{childList:true,subtree:true,characterData:true});if(formal)observers.push(observer)}
  function onWorkflowUpdate(){if(document.hidden)patch();else schedule()}
  function onVisibilityChange(){if(!document.hidden)schedule()}
  if(formal){if(!scopeCurrent())return;window.addEventListener('workboard:account-retired',retire,{once:true})}
  ['workflow-v152-update','workflow-v150-update'].forEach(name=>window.addEventListener(name,onWorkflowUpdate));
  window.addEventListener('focus',schedule);
  window.addEventListener('pageshow',schedule);
  document.addEventListener('visibilitychange',onVisibilityChange);
  observe(document.getElementById('mainContent'));observe(document.getElementById('detailBody'));patch();
})();