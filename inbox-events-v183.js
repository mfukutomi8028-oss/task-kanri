// Ver.254 inbox event generation. Directed notifications keep deterministic ids and failed fallback deliveries survive reconnect/reload without cross-tab aggregate overwrites.
(function installInboxEventsV183(){
  const W=window.WorkBoardWorkflowV152;if(!W)return;
  // Formal accounts use startOwnInbox below. They never enter the old observer,
  // which writes to other users, its room-wide localStorage queue or its polling.
  const formal=typeof window.WorkBoardStorageV1?.readScope==='function';
  let previous=null,pollTimer=0,flushPromise=null,remoteReady=false;
  const legacyPendingStorageKey=`work-board-inbox-pending-v253:${W.ROOM_ID}`;
  const pendingStoragePrefix=`work-board-inbox-pending-v254:${W.ROOM_ID}:`;
  const PENDING_LIMIT=200,PENDING_MAX_AGE=14*24*60*60*1000;
  const short=(v,n=90)=>{const s=String(v||'').replace(/\s+/g,' ').trim();return s.length>n?`${s.slice(0,n-1)}…`:s};
  const cleanId=v=>String(v||'').replace(/[.#$/\[\]]/g,'-').slice(0,180);
  function users(){return W.users?.()||[]}
  function mentions(text){const s=String(text||'');return users().filter(name=>name&&s.includes(`@${name}`))}
  function eventId(...parts){return cleanId(parts.filter(value=>value!==''&&value!==null&&value!==undefined).join('_'))}
  function normalizePendingEvent(event){
    const taskId=String(event?.taskId||'');if(!taskId)return null;
    return{taskId,type:String(event?.type||'update'),title:String(event?.title||'更新があります').slice(0,120),body:String(event?.body||'').slice(0,300),actor:String(event?.actor||''),createdAt:Number(event?.createdAt||Date.now())};
  }
  function pendingId(recipient,id){return JSON.stringify([String(recipient||''),cleanId(id)])}
  function pendingEventStorageKey(recipient,id){return`${pendingStoragePrefix}${encodeURIComponent(pendingId(recipient,id))}`}
  function normalizePendingEntry(value){
    if(!value||typeof value!=='object')return null;
    const recipient=String(value.recipient||''),id=cleanId(value.id),event=normalizePendingEvent(value.event),queuedAt=Number(value.queuedAt||0);
    if(!recipient||!id||!event||!Number.isFinite(queuedAt)||queuedAt<=0||Date.now()-queuedAt>PENDING_MAX_AGE)return null;
    return{recipient,id,event,queuedAt};
  }
  function migrateLegacyPending(){
    let raw={};
    try{raw=JSON.parse(localStorage.getItem(legacyPendingStorageKey)||'{}')}catch(_){raw={}}
    for(const value of Object.values(raw&&typeof raw==='object'?raw:{})){
      const entry=normalizePendingEntry(value);if(!entry)continue;
      const storageKey=pendingEventStorageKey(entry.recipient,entry.id);
      try{if(!localStorage.getItem(storageKey))localStorage.setItem(storageKey,JSON.stringify(entry))}catch(_){}
    }
    try{localStorage.removeItem(legacyPendingStorageKey)}catch(_){}
  }
  function readPending(){
    migrateLegacyPending();
    const storageKeys=[];
    try{for(let i=0;i<localStorage.length;i+=1){const key=localStorage.key(i);if(key?.startsWith(pendingStoragePrefix))storageKeys.push(key)}}catch(_){}
    const out={},entries=[];
    for(const storageKey of storageKeys){
      let value=null;try{value=JSON.parse(localStorage.getItem(storageKey)||'null')}catch(_){}
      const entry=normalizePendingEntry(value);
      if(!entry){try{localStorage.removeItem(storageKey)}catch(_){};continue}
      const key=pendingId(entry.recipient,entry.id);out[key]=entry;entries.push({storageKey,key,entry});
    }
    entries.sort((a,b)=>a.entry.queuedAt-b.entry.queuedAt);
    for(const dropped of entries.slice(0,Math.max(0,entries.length-PENDING_LIMIT))){
      delete out[dropped.key];try{localStorage.removeItem(dropped.storageKey)}catch(_){}
    }
    return out;
  }
  function queuePending(recipient,id,event){
    const normalized=normalizePendingEvent(event);if(!recipient||!id||!normalized)return;
    migrateLegacyPending();
    const storageKey=pendingEventStorageKey(recipient,id);let existing=null;
    try{existing=normalizePendingEntry(JSON.parse(localStorage.getItem(storageKey)||'null'))}catch(_){}
    const entry={recipient:String(recipient),id:cleanId(id),event:normalized,queuedAt:Number(existing?.queuedAt||Date.now())};
    try{localStorage.setItem(storageKey,JSON.stringify(entry))}catch(_){}
    readPending();
  }
  function clearPending(recipient,id){migrateLegacyPending();try{localStorage.removeItem(pendingEventStorageKey(recipient,id))}catch(_){}}
  async function deliver(recipient,id,event){
    if(!recipient||recipient===event.actor)return{ok:true,skipped:true};
    queuePending(recipient,id,event);
    try{const result=await W.writeInboxEvent(recipient,id,event);if(result?.ok)clearPending(recipient,id);return result||{ok:false}}
    catch(error){console.warn('Ver.254 inbox fallback delivery failed',error);return{ok:false,error}}
  }
  async function flushPending(){
    if(!remoteReady)return{ok:false,offline:true};
    if(flushPromise)return flushPromise;
    const entries=Object.values(readPending());if(!entries.length)return{ok:true,count:0};
    const pending=(async()=>{let delivered=0;for(const entry of entries){try{const result=await W.writeInboxEvent(entry.recipient,entry.id,entry.event);if(result?.ok){clearPending(entry.recipient,entry.id);delivered+=1}}catch(error){console.warn('Ver.254 pending inbox retry failed',error)}}return{ok:true,count:delivered}})();
    flushPromise=pending;try{return await pending}finally{if(flushPromise===pending)flushPromise=null}
  }
  function replyInfo(comment){
    const text=String(comment?.text||'');
    const direct=String(comment?.replyTo||'').trim();
    if(direct)return{replyTo:direct,text};
    const match=text.match(/^\[\[wb-reply:([A-Za-z0-9_-]{1,120})\]\]\s*/);
    return match?{replyTo:match[1],text:text.slice(match[0].length)}:{replyTo:'',text};
  }
  function reactionUsers(comment,emoji){
    const raw=comment?.reactions&&typeof comment.reactions==='object'?comment.reactions[emoji]:null;
    const source=Array.isArray(raw)?raw:Object.values(raw&&typeof raw==='object'?raw:{}),out=[];
    source.forEach(value=>{const user=String(value||'').normalize('NFKC').replace(/\s+/g,'').slice(0,12);if(user&&!out.includes(user))out.push(user)});
    return out;
  }
  // Shared wording and recipients for one comment, used by both observers.
  function commentNotices(task,comment,commentMap,author){
    const id=String(task?.id||''),cid=String(comment?.id||'');
    const reply=replyInfo(comment),mentioned=mentions(reply.text),recipients=new Set(mentioned),assignee=String(task?.assignee||'');
    if(!reply.replyTo&&assignee)recipients.add(assignee);
    const replyAuthor=String((reply.replyTo?commentMap.get(reply.replyTo):null)?.author||'');
    if(replyAuthor)recipients.add(replyAuthor);
    const out=[];
    for(const recipient of recipients){
      if(!recipient||recipient===author)continue;
      const kind=reply.replyTo&&recipient===replyAuthor?'reply':mentioned.includes(recipient)?'mention':'comment';
      const title=kind==='reply'?'コメントに返信がありました':kind==='mention'?'@メンションされました':'コメントが追加されました';
      out.push({recipient,id:eventId(kind,id,cid,recipient),event:{taskId:id,type:kind,title,body:`${author||'ユーザー'}：${short(reply.text,100)}`,actor:author,createdAt:Number(comment.createdAt||task.updatedAt||Date.now())}});
    }
    return out;
  }
  function reactionNotice(task,comment,emoji,reactor,id){
    const text=short(replyInfo(comment).text,72);
    return{recipient:String(comment?.author||''),id,event:{taskId:String(task?.id||''),type:'reaction',title:'コメントにリアクションがありました',body:`${reactor}：${emoji}${text?`「${text}」`:''}`,actor:reactor,createdAt:Date.now()}};
  }
  function queueReactionAdditions(jobs,taskId,before,next,nextRevision){
    const beforeComments=new Map((Array.isArray(before?.comments)?before.comments:[]).map(comment=>[String(comment?.id||''),comment]));
    for(const comment of Array.isArray(next?.comments)?next.comments:[]){
      const cid=String(comment?.id||''),old=beforeComments.get(cid);if(!cid||!old)continue;
      const recipient=String(comment?.author||'');if(!recipient)continue;
      const reactions=comment?.reactions&&typeof comment.reactions==='object'?comment.reactions:{};
      for(const emoji of Object.keys(reactions)){
        const oldUsers=new Set(reactionUsers(old,emoji));
        for(const reactor of reactionUsers(comment,emoji)){
          if(oldUsers.has(reactor)||reactor===recipient)continue;
          const notice=reactionNotice({id:taskId},comment,emoji,reactor,eventId('reaction',taskId,cid,emoji,reactor,nextRevision));
          jobs.push(deliver(notice.recipient,notice.id,notice.event));
        }
      }
    }
  }
  async function processSnapshot(raw){
    if(remoteReady)void flushPending();
    const current=raw&&typeof raw==='object'?raw:{};
    if(previous===null){previous=current;return}
    const jobs=[];
    for(const [id,next] of Object.entries(current)){
      if(!next||typeof next!=='object')continue;
      const before=previous[id]||null,actor=String(next.updatedBy||next.createdBy||'');
      if(!before){
        const assignee=String(next.assignee||'');
        if(assignee&&assignee!==actor)jobs.push(deliver(assignee,eventId('assign',id,next.revision||next.createdAt),{taskId:id,type:'assign',title:'担当になりました',body:next.title||'',actor,createdAt:Number(next.updatedAt||next.createdAt||Date.now())}));
        continue;
      }
      if(String(before.assignee||'')!==String(next.assignee||'')){
        const assignee=String(next.assignee||'');
        if(assignee&&assignee!==actor)jobs.push(deliver(assignee,eventId('assign',id,next.revision),{taskId:id,type:'assign',title:'担当になりました',body:next.title||'',actor,createdAt:Number(next.updatedAt||Date.now())}));
      }
      if(String(before.status||'')!==String(next.status||'')){
        const assignee=String(next.assignee||'');
        if(assignee&&assignee!==actor)jobs.push(deliver(assignee,eventId('status',id,next.revision),{taskId:id,type:'status',title:'状態が変更されました',body:`${before.status||'--'} → ${next.status||'--'}｜${next.title||''}`,actor,createdAt:Number(next.updatedAt||Date.now())}));
      }
      const oldIds=new Set((Array.isArray(before.comments)?before.comments:[]).map(c=>String(c?.id||'')));
      const nextComments=Array.isArray(next.comments)?next.comments:[];
      const commentMap=new Map(nextComments.map(c=>[String(c?.id||''),c]));
      for(const comment of nextComments){
        const cid=String(comment?.id||'');if(!cid||oldIds.has(cid))continue;
        for(const notice of commentNotices({...next,id},comment,commentMap,String(comment.author||actor||'')))jobs.push(deliver(notice.recipient,notice.id,notice.event));
      }
      queueReactionAdditions(jobs,id,before,next,Number(next.revision||0));
    }
    previous=current;
    if(jobs.length)await Promise.allSettled(jobs);
  }
  async function bindRemote(){
    const r=await W.ensureRemote?.();
    if(r){remoteReady=true;await flushPending();const ref=r.ref(r.db,`rooms/${W.ROOM_ID}/tasks`);r.onValue(ref,s=>{remoteReady=true;processSnapshot(s.val()||{})},e=>{remoteReady=false;console.warn('Ver.183 inbox watcher failed',e)});return}
    remoteReady=false;let prevSig='';pollTimer=setInterval(()=>{const map=Object.fromEntries([...W.taskMap().entries()]),sig=JSON.stringify([...W.taskMap().values()].map(t=>[t.id,t.revision]));if(sig!==prevSig){prevSig=sig;processSnapshot(map)}},1500);
  }
  // Formal login: every account derives only its own notices, from the task
  // records it already receives, and stores them only under its own UID. Nobody
  // needs a UID roster or a grant on another inbox. Missed changes are found
  // again from the timestamped comments and history after a reload or on another
  // device; fixed ids and create-only writes keep one record and its read state.
  const ASSIGNED=/^(?:タスクを作成しました。|「.*」を複製して作成しました。|定期タスクとして「.*」から作成されました|一括操作で担当者を変更しました。|タスクを編集しました（(?:期限: [^、]* → [^、]*、)?担当: )/;
  const STATUS_FROM_TO=/^(?:タスクを編集しました（(?:期限: [^、]* → [^、]*、)?|(?:ドラッグ操作|タイムライン移動ボタン)で)状態: (.+?) → (.+?)(?:、|）。|しました。)|^状態を「([^」]*)」から「([^」]*)」へ変更しました。/;
  const STATUS_ONLY=/^一括操作で(?:状態を変更|完了)しました。/;
  function ownNotices(task,me,inbox,since,seenReactions){
    const id=String(task?.id||''),out=[];if(!id)return out;
    const ids=Object.keys(inbox),recent=item=>Number(item?.createdAt)>=since;
    if(String(task.assignee||'')===me){
      const history=(Array.isArray(task.history)?task.history:[]).filter(item=>item?.id&&typeof item.text==='string');
      // Only the latest assignment explains why this task is mine now. Earlier
      // status changes belonged to the previous assignee.
      const assigned=history.findLastIndex(item=>ASSIGNED.test(item.text));
      const changes=history.slice(assigned+1).map(item=>[item,item.text.match(STATUS_FROM_TO),STATUS_ONLY.test(item.text)]).filter(([,match,bulk])=>match||bulk);
      const rows=changes.map(([item,match])=>['status','状態が変更されました',item,match?`${match[1]??match[3]} → ${match[2]??match[4]}｜${task.title||''}`:`${task.status||'--'}｜${task.title||''}`]);
      if(assigned>=0)rows.unshift(['assign','担当になりました',history[assigned],task.title||'']);
      for(const [type,title,item,body] of rows){
        const actor=String(item.author||'');if(!actor||actor===me||!recent(item))continue;
        // A migrated notice of the same change carries a task revision instead of a history id.
        const migrated=ids.some(key=>key.startsWith(`${eventId(type,id)}_`)&&/_\d{1,13}$/.test(key)&&Math.abs(Number(inbox[key]?.createdAt)-Number(item.createdAt))<5000);
        if(!migrated)out.push({recipient:me,id:eventId(type,id,item.id),event:{taskId:id,type,title,body,actor,createdAt:Number(item.createdAt)}});
      }
    }
    const comments=(Array.isArray(task.comments)?task.comments:[]).filter(comment=>comment?.id),commentMap=new Map(comments.map(comment=>[String(comment.id),comment]));
    for(const comment of comments){
      const cid=String(comment.id),author=String(comment.author||'');
      if(author===me){
        for(const emoji of Object.keys(comment.reactions&&typeof comment.reactions==='object'?comment.reactions:{}))for(const reactor of reactionUsers(comment,emoji)){
          const mark=cleanId(`_${cid}_${emoji}_${reactor}`);
          // Reactions have no timestamp: accept one that appeared while open, or one on a recent comment.
          if(reactor===me||ids.some(key=>key.startsWith('reaction_')&&key.includes(mark))||!(recent(comment)||seenReactions&&!seenReactions.has(mark)))continue;
          out.push(reactionNotice(task,comment,emoji,reactor,eventId('reaction',id,cid,emoji,reactor)));
        }
      }else if(author&&recent(comment)&&!ids.some(key=>key.endsWith(cleanId(`_${cid}_${me}`))))out.push(...commentNotices(task,comment,commentMap,author).filter(notice=>notice.recipient===me));
    }
    return out;
  }
  function startOwnInbox(){
    const settled=new Set(),revisions=new Map();
    let timer=0,running=false,again=false,received=false,retired=false,seenReactions=null;
    function retire(){
      if(retired)return;retired=true;clearTimeout(timer);settled.clear();revisions.clear();seenReactions=null;
      window.removeEventListener('workboard:tasks-received',receive);window.removeEventListener('workflow-v152-update',schedule);window.removeEventListener('workboard:account-retired',retire);
    }
    const current=()=>{if(!retired&&W.scopeCurrent?.()!==true)retire();return!retired};
    function schedule(){if(current()&&received&&!timer)timer=setTimeout(()=>{timer=0;void run()},300)}
    function receive(){received=true;schedule()}
    async function run(){
      if(!current()||W.v152State!=='ready')return;
      if(running){again=true;return}
      running=true;
      try{
        const me=W.currentUser(),inbox=W.inboxFor(me),since=Date.now()-PENDING_MAX_AGE,reactions=new Set(),pending=[],tasks=W.tasks();
        for(const task of tasks){
          for(const comment of Array.isArray(task?.comments)?task.comments:[])if(String(comment?.author||'')===me)for(const emoji of Object.keys(comment.reactions||{}))for(const reactor of reactionUsers(comment,emoji))reactions.add(cleanId(`_${comment.id}_${emoji}_${reactor}`));
          if(revisions.get(task?.id)===task?.revision)continue;
          pending.push(...ownNotices(task,me,inbox,since,seenReactions).filter(notice=>!Object.hasOwn(inbox,notice.id)&&!settled.has(notice.id)));
        }
        // As with the old queue, only the newest 200 notices are kept.
        pending.sort((a,b)=>b.event.createdAt-a.event.createdAt);
        for(const {id,event} of pending.slice(0,PENDING_LIMIT)){
          const result=await W.writeInboxEvent(me,id,event);
          if(!current())return;
          // Not writable yet: keep every task pending until the next snapshot.
          if(result?.error==='write-not-available')return;
          // Created, already created by another device, or refused by Rules.
          settled.add(id);
        }
        for(const task of tasks)revisions.set(task?.id,task?.revision);
        seenReactions=reactions;
      }finally{running=false;if(again){again=false;schedule()}}
    }
    window.addEventListener('workboard:tasks-received',receive);window.addEventListener('workflow-v152-update',schedule);window.addEventListener('workboard:account-retired',retire,{once:true});
  }
  if(formal)startOwnInbox();else bindRemote();
})();