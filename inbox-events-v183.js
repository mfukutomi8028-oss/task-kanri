// Ver.254 inbox event generation. Directed notifications keep deterministic ids and failed fallback deliveries survive reconnect/reload without cross-tab aggregate overwrites.
(function installInboxEventsV183(){
  const W=window.WorkBoardWorkflowV152;if(!W)return;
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
    const entries=[];
    for(const storageKey of storageKeys){
      let value=null;try{value=JSON.parse(localStorage.getItem(storageKey)||'null')}catch(_){}
      const entry=normalizePendingEntry(value);
      if(!entry){try{localStorage.removeItem(storageKey)}catch(_){};continue}
      entries.push({storageKey,key:pendingId(entry.recipient,entry.id),entry});
    }
    // 起きた順に送る。端末の保存領域が返す順は決まっていないため、同じ時刻のものは番号順にする。
    entries.sort((a,b)=>a.entry.queuedAt-b.entry.queuedAt||String(a.entry.id).localeCompare(String(b.entry.id)));
    for(const dropped of entries.splice(0,Math.max(0,entries.length-PENDING_LIMIT))){
      try{localStorage.removeItem(dropped.storageKey)}catch(_){}
    }
    return Object.fromEntries(entries.map(item=>[item.key,item.entry]));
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
          const bodyText=short(replyInfo(comment).text,72);
          jobs.push(deliver(recipient,eventId('reaction',taskId,cid,emoji,reactor,nextRevision),{
            taskId,type:'reaction',title:'コメントにリアクションがありました',
            body:`${reactor}：${emoji}${bodyText?`「${bodyText}」`:''}`,
            actor:reactor,createdAt:Date.now()
          }));
        }
      }
    }
  }
  async function processSnapshot(raw){
    if(remoteReady)void flushPending();
    const current=raw&&typeof raw==='object'?raw:{};
    if(previous===null){previous=current;return}
    const jobs=[],assigned=new Map();
    for(const [id,next] of Object.entries(current)){
      if(!next||typeof next!=='object')continue;
      const before=previous[id]||null,actor=String(next.updatedBy||next.createdBy||'');
      // ファイルや表から取り込んだタスクは、件数分の通知で受信箱を埋めないよう知らせない。
      if(!before&&next.importedAs===id)continue;
      const createdAt=Number(next.updatedAt||next.createdAt||Date.now()),revision=next.revision||next.createdAt;
      const assignee=String(next.assignee||'');
      const newAssignee=assignee&&(!before||String(before.assignee||'')!==assignee);
      // 1回の保存につき、1人に届けるお知らせは1通。コメントがあれば、変更の内容もその1通に含める。
      const reached=new Set(),told=commentJobs(jobs,id,before,next,newAssignee?assignee:'',reached);
      if(newAssignee&&!told.has(assignee)&&assignee!==actor){
        told.add(assignee);
        const key=JSON.stringify([assignee,actor]);
        if(!assigned.has(key))assigned.set(key,[]);
        assigned.get(key).push({id,revision,title:String(next.title||''),createdAt});
      }
      if(before&&String(before.status||'')!==String(next.status||'')&&assignee&&!told.has(assignee)&&assignee!==actor){
        told.add(assignee);
        jobs.push(deliver(assignee,eventId('status',id,next.revision),{taskId:id,type:'status',title:'状態が変更されました',body:`${before.status||'--'} → ${next.status||'--'}｜${next.title||''}`,actor,createdAt}));
      }
      const notice=next.notice;
      if(notice?.id&&notice.id!==before?.notice?.id)for(const recipient of listOf(notice.to)){
        if(told.has(recipient)||recipient===actor)continue;
        told.add(recipient);
        jobs.push(deliver(recipient,eventId('notice',id,notice.id,recipient),{taskId:id,type:'mention',title:before?'タスクの更新のお知らせです':'タスクの登録のお知らせです',body:next.title||'',actor,createdAt}));
      }
      // 管理者が決めた自動のきまり。状態の変更と新しい登録を、決めた人へ知らせる。
      for(const rule of window.WorkBoardRoutineCore?.triggered(window.WorkBoardRoutine?.rules()||[],before,next)||[])for(const uid of rule.tell){
        const recipient=window.WorkBoardSession.current().nameOf?.(uid);
        if(!recipient||told.has(recipient)||recipient===actor)continue;
        told.add(recipient);
        jobs.push(deliver(recipient,eventId('rule',rule.id,id,next.revision,recipient),{taskId:id,type:'rule',title:before?`「${next.status}」になりました`:'新しいタスクが登録されました',body:next.title||'',actor,createdAt}));
      }
      // 見守っている人には、ほかの理由で知らせていないときだけ、1回の保存につき1通を届ける。
      if(before)watchJobs(jobs,id,before,next,new Set([...told,...reached,...(newAssignee?[assignee]:[])]),actor,createdAt);
      if(before)queueReactionAdditions(jobs,id,before,next,Number(next.revision||0));
    }
    // まとめて担当を変えたときは、件数分ではなく1通にする。
    for(const [key,items] of assigned){
      const [recipient,actor]=JSON.parse(key),groups=items.length>ASSIGN_DIGEST?[items]:items.map(item=>[item]);
      for(const group of groups){
        const first=group[0],rest=group.length-1;
        jobs.push(deliver(recipient,eventId('assign',first.id,first.revision),{taskId:first.id,type:'assign',title:'担当になりました',body:rest?`${short(first.title,60)} ほか${rest}件`:first.title,actor,createdAt:first.createdAt}));
      }
    }
    previous=current;
    if(jobs.length)await Promise.allSettled(jobs);
  }
  const ASSIGN_DIGEST=3;
  const listOf=value=>Object.values(value&&typeof value==='object'?value:{}).map(String).filter(Boolean);
  // 新しいコメントのお知らせを追加し、変更も含めて知らせた相手を返す。
  function commentJobs(jobs,id,before,next,newAssignee,reached){
    const told=new Set();
    if(!before)return told;
    const oldIds=new Set((Array.isArray(before.comments)?before.comments:[]).map(c=>String(c?.id||'')));
    const nextComments=Array.isArray(next.comments)?next.comments:[];
    const commentMap=new Map(nextComments.map(c=>[String(c?.id||''),c]));
    for(const comment of nextComments){
      const cid=String(comment?.id||'');if(!cid||oldIds.has(cid)||comment.deletedAt)continue;
      const author=String(comment.author||next.updatedBy||''),reply=replyInfo(comment),mentioned=mentions(reply.text),chosen=listOf(comment.notify),assignee=String(next.assignee||'');
      const changes=(Array.isArray(comment.changes)?comment.changes:[]).map(c=>`${c.label}：${c.from} → ${c.to}`);
      const recipients=new Set([...mentioned,...chosen]);
      if((!reply.replyTo||changes.length)&&assignee)recipients.add(assignee);
      const parent=reply.replyTo?commentMap.get(reply.replyTo):null;
      const replyAuthor=String(parent?.author||'');
      if(replyAuthor)recipients.add(replyAuthor);
      for(const recipient of recipients){
        if(!recipient||recipient===author)continue;
        const isReply=Boolean(reply.replyTo&&recipient===replyAuthor),isMention=mentioned.includes(recipient)||chosen.includes(recipient);
        const kind=isReply?'reply':isMention?'mention':'comment';
        const title=isReply?'コメントに返信がありました':mentioned.includes(recipient)?'@メンションされました':isMention?'コメントのお知らせです':'コメントが追加されました';
        reached.add(recipient);
        if(changes.length)told.add(recipient);
        const lead=changes.length&&recipient===newAssignee?'担当になりました。':'';
        jobs.push(deliver(recipient,eventId(kind,id,cid,recipient),{taskId:id,type:kind,title,body:`${author||'ユーザー'}：${lead}${short(reply.text,100)}${changes.length?`（${changes.join('、')}）`:''}`,actor:author,createdAt:Number(comment.createdAt||next.updatedAt||Date.now())}));
      }
    }
    return told;
  }
  const WATCHED=[['title','件名'],['status','状態'],['assignee','担当'],['dueDate','期限'],['dueTime','期限の時刻'],['priority','優先度'],['category','分類'],['requester','依頼者']];
  // 見守りの1通に書く内容。長い本文や一覧は、変わったことだけを知らせる。
  function watchText(before,next){
    const oldIds=new Set((Array.isArray(before.comments)?before.comments:[]).map(c=>String(c?.id||'')));
    const comment=(Array.isArray(next.comments)?next.comments:[]).filter(c=>c?.id&&!oldIds.has(String(c.id))&&!c.deletedAt).at(-1);
    if(comment)return{title:'見守っているタスクにコメントがありました',body:`${comment.author||'ユーザー'}：${short(replyInfo(comment).text,100)}`};
    const parts=WATCHED.filter(([key])=>String(before[key]||'')!==String(next[key]||'')).map(([key,label])=>`${label}：${before[key]||'なし'} → ${next[key]||'なし'}`);
    if(String(before.description||'')!==String(next.description||''))parts.push('説明を変更');
    const checks=task=>JSON.stringify((Array.isArray(task.checklist)?task.checklist:[]).map(item=>[item?.text,Boolean(item?.done)]));
    if(checks(before)!==checks(next))parts.push('チェックリストを変更');
    return parts.length?{title:'見守っているタスクが変更されました',body:`${short(parts.join('、'),160)}｜${short(next.title,60)}`}:null;
  }
  function watchJobs(jobs,id,before,next,known,actor,createdAt){
    const recipients=(window.WorkBoardTaskWatch?.recipients(id)||[]).filter(name=>name!==actor&&!known.has(name));
    const text=recipients.length&&watchText(before,next);
    if(text)for(const recipient of recipients)jobs.push(deliver(recipient,eventId('watch',id,next.revision,recipient),{taskId:id,type:'watch',...text,actor,createdAt}));
  }
  async function bindRemote(){
    const r=await W.ensureRemote?.();
    if(r){remoteReady=true;await flushPending();const ref=r.ref(r.db,`roomsV2/${W.ROOM_ID}/shared/tasks`);r.onValue(ref,s=>{remoteReady=true;processSnapshot(s.val()||{})},e=>{remoteReady=false;console.warn('Ver.183 inbox watcher failed',e)});return}
    remoteReady=false;let prevSig='';pollTimer=setInterval(()=>{const map=Object.fromEntries([...W.taskMap().entries()]),sig=JSON.stringify([...W.taskMap().values()].map(t=>[t.id,t.revision]));if(sig!==prevSig){prevSig=sig;processSnapshot(map)}},1500);
  }
  bindRemote();
})();