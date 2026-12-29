// Theme-neutral client state. The transport must enforce authorization and
// atomic persistence on the server. A bound UI session is not authorization.
import {isPersonId,isMessagingRoomId,compareCursor,advanceReadCursor,messageIdFor,isConversationId,isMessageId,isMessagingTimestamp,validateRoomMessageInput,projectMessagingMessage} from './workspace-messaging-core.js';

const PAGE_SIZE=50;
// At most three pages are kept, so re-verifying the shown rows is always bounded.
const SHOWN_MAX=150;
const sameIdentity=(a,b)=>a?.roomId===b?.roomId&&a?.personId===b?.personId;
const result=status=>({status});
const emptyMessages=Object.freeze([]);
const cursorOf=item=>({createdAt:item.createdAt,id:item.id});
const sameCursor=(a,b)=>a!=null&&b!=null&&a.createdAt===b.createdAt&&a.id===b.id;
const validMemberCursor=(value,joinedAt)=>isMessageId(value?.id)&&isMessagingTimestamp(value.createdAt)&&value.createdAt>joinedAt;
const preferenceKeys=['favorite','muted','archived','pinned'];
function decodePersonalState(value,joinedAt){
  if(value?.status!=='ok'||!value.preferences||Object.keys(value.preferences).length!==preferenceKeys.length||preferenceKeys.some(key=>typeof value.preferences[key]!=='boolean')||value.cursor!==null&&!validMemberCursor(value.cursor,joinedAt))throw new TypeError('Invalid personal state');
  return {preferences:Object.fromEntries(preferenceKeys.map(key=>[key,value.preferences[key]])),cursor:value.cursor===null?null:cursorOf(value.cursor)};
}
const immutable=value=>{
  if(value!==null&&typeof value==='object'&&!Object.isFrozen(value)){
    Object.values(value).forEach(immutable);Object.freeze(value);
  }return value;
};
const safeMessage=(raw,roomId,joinedAt)=>immutable(projectMessagingMessage(raw,{roomId,joinedAt}));
// Pages are 'page' (latest/older), 'around' (a window centred on a target) or
// 'after' (newer messages following a window). Every kind is at most one page.
export function decodeHistoryPage(page,roomId,{before=null,around=null,after=null,from=null}={}){
  const windowed=around!==null,following=after!==null||from!==null;
  if(!page||page.status!=='ok'||!isMessagingTimestamp(page.joinedAt)||!Array.isArray(page.messages)||page.messages.length>PAGE_SIZE
      ||(windowed?page.messages.length<1||typeof page.hasMore!=='boolean'||typeof page.hasNewer!=='boolean'||!page.messages.some(m=>m?.id===around)
        :following?typeof page.hasNewer!=='boolean'||page.hasNewer&&!page.messages.length
        :page.hasMore!==(page.messages.length===PAGE_SIZE)))throw new TypeError('Invalid history page');
  const messages=page.messages.map(item=>safeMessage(item,roomId,page.joinedAt));
  for(let i=0;i<messages.length;i++){
    if(i&&compareCursor(messages[i-1],messages[i])>=0||before&&compareCursor(messages[i],before)>=0||after&&compareCursor(messages[i],after)<=0||from&&compareCursor(messages[i],from)<0)throw new TypeError('Invalid history ordering');
  }
  if(new Set(messages.map(m=>m.id)).size!==messages.length)throw new TypeError('Duplicate history');
  const newerCursor=(windowed||following)&&page.hasNewer?cursorOf(messages.at(-1)):null;
  if((windowed||following)&&(newerCursor?!sameCursor(newerCursor,page.newerCursor):page.newerCursor!==null))throw new TypeError('Invalid history cursor');
  if(following)return {joinedAt:page.joinedAt,messages,hasNewer:page.hasNewer,newerCursor};
  const nextCursor=page.hasMore?cursorOf(messages[0]):null;
  if(nextCursor?!sameCursor(nextCursor,page.nextCursor):page.nextCursor!==null)throw new TypeError('Invalid history cursor');
  return {joinedAt:page.joinedAt,messages,hasMore:page.hasMore,nextCursor,hasNewer:windowed?page.hasNewer:false,newerCursor};
}
// Keeps the previous array when nothing changed, so an unchanged refresh does
// not redraw the screen (and close an open attachment preview).
const sameRows=(a,b)=>a.length===b.length&&a.every((m,i)=>m===b[i]);
// The single rule for a shown range built from a page: at most SHOWN_MAX rows
// (trimming the far end: an older page keeps the oldest rows, everything else
// keeps the newest), and both cursors derived from the shown ends, so the
// cursors and the unloaded gap can never disagree with the rows.
function shapeRange(messages,hasMore,hasNewer,keep){
  if(messages.length>SHOWN_MAX){
    if(keep==='oldest'){messages=messages.slice(0,SHOWN_MAX);hasNewer=true;}
    else{messages=messages.slice(-SHOWN_MAX);hasMore=true;}
  }
  hasMore=hasMore&&messages.length>0;hasNewer=hasNewer&&messages.length>0;
  return {messages,hasMore,nextCursor:hasMore?cursorOf(messages[0]):null,hasNewer,newerCursor:hasNewer?cursorOf(messages.at(-1)):null};
}
function mergeMessages(current,incoming){
  const map=new Map(current.map(m=>[m.id,m]));
  for(const item of incoming){
    const old=map.get(item.id);
    if(old&&(old.createdAt!==item.createdAt||old.senderId!==item.senderId))throw new TypeError('Immutable message identity changed');
    // Revisions only move forward; an equal revision is the same content.
    if(!old||item.revision>old.revision)map.set(item.id,item);
  }
  return [...map.values()].sort(compareCursor);
}

// Browser-memory only. The owner can survive a hidden view without retaining history.
export function createMessagingDraftOwner(){
  let scope=null;
  const rows=new Map();
  const occupied=({body,composer:c})=>Boolean(body||c&&(c.replyTo||c.refs.length||c.editing||c.files.length||c.confirmationRequested||c.attempt?.payload));
  const clear=()=>{scope=null;rows.clear();};
  return Object.freeze({
    bind(uid,actor){
      const next=JSON.stringify([uid,actor.roomId,actor.personId]);
      if(scope!==next){rows.clear();scope=next;}
    },
    clear,
    hasDrafts:()=>[...rows.values()].some(occupied),
    forget(id){rows.delete(id);},
    row(id,epoch,create=false){
      if(scope===null)return null;
      const entry=rows.get(id);
      if(entry?.epoch===epoch)return entry;
      if(entry)rows.delete(id);
      if(!create)return null;
      if(rows.size>=50){
        for(const [key,value] of rows){
          if(!occupied(value)){rows.delete(key);break;}
        }
      }
      if(rows.size>=50)return null;
      const row={epoch,body:'',version:0,composer:null};
      rows.set(id,row);
      return row;
    },
    canRetainFiles(current,files){
      let bytes=files.reduce((sum,item)=>sum+item.file.size,0);
      for(const row of rows.values())if(row.composer&&row.composer!==current){
        for(const item of row.composer.files)bytes+=item.file.size;
      }
      return bytes<=25_000_000;
    }
  });
}

export function createMessagingStore({session,transport,draftOwner=null,getUid=()=>null}={}){
  if(typeof session?.subscribe!=='function'||['readHistory','observeActivity','send','edit','remove','markRead'].some(k=>typeof transport?.[k]!=='function'))throw new TypeError('Messaging transport and session required');
  const subscribers=new Set(),drafts=draftOwner??createMessagingDraftOwner(),cursors=new Map(),memberships=new Map(),pendingSends=new Map();
  // generation: requests of one conversation and membership (bumped when either
  // changes, so every late reply of the previous one is dropped). watchSerial:
  // the activity subscription. rangeGeneration: changes of the shown range.
  // activitySerial/latestSerial: whether the shown latest page already reflects
  // every activity notification so far. pass: the one running refresh pass.
  let identity=null,disposed=false,generation=0,watchSerial=0,stopActivity=null,stopSession=null,pageRequest=null,refreshQueued=false,pendingLatest=false,rangeGeneration=0,pass=null,activitySerial=0,latestSerial=-1,latestFirst=null;
  let state=immutable({status:'locked',conversationId:null,messages:emptyMessages,joinedAt:null,hasMore:false,nextCursor:null,hasNewer:false,newerCursor:null,draft:'',readCursor:null,preferences:null,historyReset:false,busy:false,error:null});
  const current=()=>state.conversationId&&identity?{roomId:identity.roomId,conversationId:state.conversationId}:null;
  const stillCurrent=token=>!disposed&&generation===token;
  const stillMember=(token,joinedAt)=>stillCurrent(token)&&state.joinedAt===joinedAt;
  const safeCall=fn=>{try{fn?.();}catch(_){/* Cleanup cannot prevent locking. */}};
  function publish(patch){
    state=immutable({...state,...patch});const next=state;
    for(const fn of [...subscribers]){if(state!==next)break;if(subscribers.has(fn))safeCall(()=>fn(next));}
  }
  function detach(){
    generation++;watchSerial++;rangeGeneration++;const stop=stopActivity;stopActivity=null;pageRequest=null;refreshQueued=false;pendingLatest=false;pass=null;latestSerial=-1;latestFirst=null;safeCall(stop);
  }
  function reset(status,conversationId=null){
    publish({status,conversationId,messages:emptyMessages,joinedAt:null,hasMore:false,nextCursor:null,hasNewer:false,newerCursor:null,
      draft:'',readCursor:null,preferences:null,
      historyReset:false,busy:false,error:null});
  }
  function lockConversation(){
    const id=state.conversationId;detach();if(id){cursors.delete(id);memberships.delete(id);}reset('forbidden');
  }
  // A new membership seen in any reply (a new join time, or a cursor the
  // server reports as before it): every request issued under the previous
  // membership is dropped, its rows, draft and read cursor are purged before
  // anything else is read, and one latest page establishes the new history.
  // The activity subscription stays (same conversation).
  function membershipChanged(joinedAt,keepTicket=null){
    const id=state.conversationId;
    generation++;rangeGeneration++;pageRequest=keepTicket;refreshQueued=false;pendingLatest=false;pass=null;latestSerial=-1;latestFirst=null;
    drafts.forget(id);cursors.delete(id);
    publish({status:'loading',messages:emptyMessages,joinedAt,hasMore:false,nextCursor:null,hasNewer:false,newerCursor:null,draft:'',readCursor:null,preferences:null,historyReset:true,busy:Boolean(keepTicket),error:null});
  }
  function onIdentity(next){
    if(disposed)return;
    const bound=next?.status==='bound'&&isMessagingRoomId(next.roomId)&&isPersonId(next.personId)?{roomId:next.roomId,personId:next.personId}:null;
    if(bound&&identity&&sameIdentity(identity,bound))return;
    detach();identity=bound;if(bound)drafts.bind(getUid(),bound);else if(!draftOwner)drafts.clear();cursors.clear();memberships.clear();pendingSends.clear();reset(bound?'idle':'locked');
  }
  // How the shown history changes. Only two functions write the rows:
  //  - applyPage: a page that changes the range (latest, older, newer, around);
  //  - mergeShown: updates to rows already shown (refresh reads, edit and
  //    delete results). It never adds or removes a row.
  // Pages are requested one at a time (pageRequest). Refreshes run as one pass
  // at a time (pass). A new membership drops every older request.
  //
  // kind 'around' replaces the loaded history with one window centred on a known
  // target (however old), leaving an explicit unloaded gap to the latest page
  // (hasNewer). kind 'newer' fills that gap one page at a time. At most
  // SHOWN_MAX rows are kept: adding pages trims the far end and moves its
  // cursor, so the shown range is always re-verifiable with a few reads.
  function requestPage(kind,around=null){
    const target=current();if(!target||disposed)return Promise.resolve(result('locked'));
    if(kind==='around'&&(!isMessageId(around)||state.status!=='ready'))return Promise.resolve(result('invalid'));
    if(kind==='around'&&state.messages.some(m=>m.id===around))return Promise.resolve(result('ok'));
    if(kind==='older'&&!state.hasMore||kind==='newer'&&!state.hasNewer)return Promise.resolve(result('ignored'));
    if(pageRequest)return pageRequest.kind===kind&&kind!=='around'?pageRequest.promise:Promise.resolve(result('busy'));
    const before=kind==='older'?state.nextCursor:null,after=kind==='newer'?state.newerCursor:null,serial=activitySerial;let token=generation;
    const ticket={kind,promise:null};pageRequest=ticket;
    ticket.promise=Promise.resolve().then(async()=>{
      if(!stillCurrent(token))return result('locked');
      publish({busy:true,error:null,status:state.joinedAt===null?'loading':state.status});
      if(!stillCurrent(token))return result('locked');
      try{
        const windowed=kind==='around';
        const raw=await transport.readHistory(windowed?{...target,around}:kind==='newer'?{...target,after,limit:PAGE_SIZE}:{...target,before,limit:PAGE_SIZE});
        if(!stillCurrent(token))return result('locked');
        if(raw?.status==='forbidden'||raw?.status==='locked'){lockConversation();return result('forbidden');}
        if(raw?.status==='missing'){
          if(windowed){publish({busy:false});return result('missing');}
          // A cursor before a new join time.
          membershipChanged(null);void requestPage('latest');return result('unavailable');
        }
        const page=decodeHistoryPage(raw,target.roomId,{before,around:windowed?around:null,after});
        const previousBoundary=memberships.get(target.conversationId);
        const changedBoundary=previousBoundary!==undefined&&previousBoundary!==page.joinedAt;
        memberships.set(target.conversationId,page.joinedAt);
        if(changedBoundary){
          // Only a latest page can establish a new membership's history.
          if(kind!=='latest'){membershipChanged(page.joinedAt);void requestPage('latest');return result(windowed?'unavailable':'ok');}
          // Purge the prior membership before any asynchronous personal-state read.
          membershipChanged(page.joinedAt,ticket);token=generation;
        }
        let preferences=state.preferences;
        // Only the active conversation needs its two small personal-state reads.
        // Older history pages never trigger another personal-state download.
        if(kind==='latest'&&typeof transport.readPersonalState==='function'){
          const remote=await transport.readPersonalState({...target,personId:identity.personId,joinedAt:page.joinedAt});
          if(!stillCurrent(token))return result('locked');
          if(remote?.status==='forbidden'||remote?.status==='locked'){lockConversation();return result('forbidden');}
          const personal=decodePersonalState(remote,page.joinedAt);preferences=personal.preferences;
          if(personal.cursor!==null)cursors.set(target.conversationId,advanceReadCursor(cursors.get(target.conversationId)??null,personal.cursor));
        }
        const range=applyPage(kind,page,changedBoundary);
        rangeGeneration++;
        if(kind==='latest'){latestFirst=page.messages.length?cursorOf(page.messages[0]):null;latestSerial=serial;}
        publish({status:'ready',...range,joinedAt:page.joinedAt,historyReset:state.historyReset||range.historyReset,
          draft:drafts.row(target.conversationId,page.joinedAt)?.body??'',readCursor:cursors.get(target.conversationId)??null,preferences,busy:false,error:null});
        // Reaching the latest page closes the gap; the shown range is then re-verified once.
        if(kind==='newer'&&!page.hasNewer)refreshQueued=true;
        return result('ok');
      }catch(_){
        if(!stillCurrent(token))return result('locked');
        publish({status:state.status==='loading'||state.joinedAt===null?'unavailable':state.status,error:'unavailable',busy:false});return result('unavailable');
      }
    }).finally(()=>{
      if(pageRequest!==ticket)return;
      pageRequest=null;if(!stillCurrent(token))return;
      if(state.busy)publish({busy:false});
      // A latest page asked for during this page, if no later range change cancelled it.
      if(pendingLatest){pendingLatest=false;refreshQueued=false;void showLatest();}
      else if(refreshQueued){refreshQueued=false;refreshShown();}
    });
    return ticket.promise;
  }
  // A page that changes the range either replaces the shown rows (a jump, a
  // first or new-membership page, or a latest page that no longer meets them)
  // or extends them at the end it continues; each end keeps the flag of the
  // source that now owns it, and shapeRange trims and derives the cursors.
  // A row already shown never goes back to an older revision.
  function applyPage(kind,page,changedBoundary){
    const shown=new Map(state.messages.map(m=>[m.id,m])),overlap=page.messages.some(m=>shown.has(m.id));
    const replace=changedBoundary||state.joinedAt===null||kind==='around'||kind==='latest'&&!overlap;
    const historyReset=changedBoundary||kind==='latest'&&state.messages.length>0&&!overlap;
    if(replace){
      const rows=page.messages.map(m=>{const old=shown.get(m.id);return old&&old.revision>=m.revision?old:m;});
      return {...shapeRange(sameRows(rows,state.messages)?state.messages:rows,page.hasMore,kind==='around'&&page.hasNewer,'newest'),historyReset};
    }
    const merged=mergeMessages(state.messages,page.messages),messages=sameRows(merged,state.messages)?state.messages:merged;
    const ownsOlderEnd=kind==='older'||kind==='latest'&&page.messages.length>0&&compareCursor(page.messages[0],state.messages[0])<0;
    const hasNewer=kind==='older'?state.hasNewer:kind==='newer'?page.hasNewer:false;
    return {...shapeRange(messages,ownsOlderEnd?page.hasMore:state.hasMore,hasNewer,kind==='older'?'oldest':'newest'),historyReset};
  }
  // Updates to rows already shown. A row that left the range meanwhile is not
  // brought back (a later page read shows it in place), and an update that
  // changes nothing publishes nothing.
  function mergeShown(items){
    const shown=new Map(state.messages.map(m=>[m.id,m])),update=items.filter(m=>shown.has(m.id)&&m.revision>shown.get(m.id).revision);
    if(update.length)publish({messages:mergeMessages(state.messages,update)});
  }
  // The user asks for the current state: re-opening the shown conversation or
  // the latest button. The latest page is read at once; then the older shown
  // rows are re-read by a pass (bounded). This is also the manual recovery
  // after a failed refresh. While another page loads it runs right after it,
  // unless a later range change (older, newer, jump) cancels it.
  function showLatest(){
    if(pageRequest&&pageRequest.kind!=='latest'){pendingLatest=true;return Promise.resolve(result('busy'));}
    const fresh=!pageRequest,token=generation,run=requestPage('latest');
    if(fresh)void run.then(r=>{if(r.status==='ok'&&stillCurrent(token))refreshShown();});
    return run;
  }
  // Live activity re-verifies the rows on screen, with no anchor: one pass at a
  // time per conversation; activity during a pass asks for exactly one more
  // pass afterwards. A user action that changes the shown range wins: the pass
  // stops and is simply run again. A failed read stops the pass without
  // retrying (free tier); re-opening the conversation recovers.
  function onActivity(watch,kind){
    if(disposed||watch!==watchSerial)return;
    // Only an idle, current latest range may skip the history API. Initial,
    // unknown, mixed or racing notifications retain the existing full pass.
    if(kind==='personal'&&state.status==='ready'&&!state.hasNewer&&state.error===null
        &&latestSerial===activitySerial&&!pageRequest&&!pass&&typeof transport.readPersonalState==='function'){
      refreshShown(true);return;
    }
    activitySerial++;refreshShown();
  }
  function refreshShown(personalOnly=false){
    if(pass&&pass.generation===generation){pass.again=true;return;}
    const run={generation,again:false};pass=run;
    void (async()=>{
      try{do{
        run.again=false;
        if(personalOnly){personalOnly=false;await verifyPersonal(run);}
        else await verifyShown(run);
      }while(run.again&&pass===run&&run.generation===generation&&!disposed);}
      finally{if(pass===run)pass=null;}
    })();
  }
  async function verifyPersonal(run){
    const target=current();if(!target||disposed||state.status!=='ready')return;
    const token=generation,joinedAt=state.joinedAt,range=rangeGeneration;
    const fallback=()=>{
      if(stillMember(token,joinedAt)&&pass===run){
        if(latestSerial===activitySerial)activitySerial++;
        run.again=true;
      }
    };
    try{
      const remote=await transport.readPersonalState({...target,personId:identity.personId,joinedAt});
      if(!stillMember(token,joinedAt))return;
      // A denial is authoritative even if the visible range changed meanwhile.
      if(remote?.status==='forbidden'||remote?.status==='locked'){lockConversation();return;}
      if(pageRequest||rangeGeneration!==range||run.again){fallback();return;}
      const personal=decodePersonalState(remote,joinedAt);
      const prior=cursors.get(target.conversationId)??null;
      const next=personal.cursor===null?prior:advanceReadCursor(prior,personal.cursor);
      if(next!==null)cursors.set(target.conversationId,next);
      const cursorChanged=state.readCursor===null?next!==null:!sameCursor(state.readCursor,next);
      if(cursorChanged||state.preferences===null||preferenceKeys.some(key=>state.preferences[key]!==personal.preferences[key]))
        publish({readCursor:next,preferences:personal.preferences});
    }catch(_){fallback();}
  }
  async function verifyShown(run){
    const target=current();if(!target||disposed||state.status!=='ready')return;
    const token=generation;
    if(!state.hasNewer&&latestSerial!==activitySerial){
      // Normal view: the latest page brings new rows and re-verifies the newest
      // ones; older shown rows are then re-read backwards from it.
      const latest=await requestPage('latest');
      if(latest.status==='busy'){if(pageRequest)refreshQueued=true;else run.again=true;return;}
      if(latest.status!=='ok'||!stillCurrent(token))return;
      // The page joined a read issued before the latest notification: once more.
      if(latestSerial!==activitySerial){run.again=true;return;}
    }
    if(state.status!=='ready'||!state.hasNewer&&!latestFirst)return;
    const range=rangeGeneration,joinedAt=state.joinedAt,rows=state.messages;
    const requests=state.hasNewer
      // A gap is shown: re-read the whole shown range from fixed starting rows.
      ?[0,PAGE_SIZE,2*PAGE_SIZE].filter(i=>i<rows.length).map(i=>({from:cursorOf(rows[i]),limit:PAGE_SIZE}))
      // No gap: only rows older than the latest page still need a read.
      :rows.some(m=>compareCursor(m,latestFirst)<0)?[{before:latestFirst,limit:PAGE_SIZE}]:[];
    for(let i=0;i<requests.length;i++){
      const query=requests[i];
      if(!stillCurrent(token))return;
      if(rangeGeneration!==range){run.again=true;return;}
      // A failed read keeps the rows (no retry; re-opening recovers).
      let raw;try{raw=await transport.readHistory({...target,...query});}catch(_){return;}
      // Only a reply of another conversation, person or join time is dropped
      // (generation). An explicit denial of the current one clears the rows at
      // once, before the range check: a range changed meanwhile must not defer
      // it to a later notification or read.
      if(!stillCurrent(token))return;
      if(raw?.status==='forbidden'||raw?.status==='locked'){lockConversation();return;}
      // Any other status (unavailable, limit, none, ...) is a failed read like
      // an exception: the rows stay and the pass stops, also after a range
      // change (no automatic retry of the same read; R8-I1).
      if(raw?.status!=='ok'&&raw?.status!=='missing')return;
      if(rangeGeneration!==range){run.again=true;return;}
      // A cursor before a new join time, or a page of another membership.
      if(raw?.status==='missing'){membershipChanged(null);void requestPage('latest');return;}
      let page;try{page=decodeHistoryPage(raw,target.roomId,query);}catch(_){return;}
      if(page.joinedAt!==joinedAt){membershipChanged(null);void requestPage('latest');return;}
      try{mergeShown(page.messages);}catch(_){return;}
      // Walk further back only while older shown rows remain unread.
      if(query.before&&page.hasMore&&state.messages.some(m=>compareCursor(m,page.nextCursor)<0)&&requests.length<3)requests.push({before:page.nextCursor,limit:PAGE_SIZE});
    }
  }
  function setActiveConversation(id){
    if(disposed||!identity)return Promise.resolve(result('locked'));
    if(id===null){detach();reset('idle');return Promise.resolve(result('ok'));}
    if(!isConversationId(id))return Promise.resolve(result('invalid'));
    // Re-opening the shown conversation re-reads the shown range (bounded):
    // the user's way to recover after a failed refresh.
    if(state.conversationId===id)return showLatest();
    detach();const token=generation,watch=watchSerial;reset('loading',id);
    if(!stillCurrent(token))return Promise.resolve(result('locked'));
    try{
      const stop=transport.observeActivity(current(),kind=>onActivity(watch,kind),()=>{if(!disposed&&watch===watchSerial)lockConversation();});
      if(typeof stop!=='function')throw new TypeError('Missing activity disposer');
      if(!stillCurrent(token)){safeCall(stop);return Promise.resolve(result('forbidden'));}stopActivity=stop;
    }catch(_){if(stillCurrent(token))lockConversation();return Promise.resolve(result('unavailable'));}
    return requestPage('latest');
  }
  function setDraft(body){
    if(disposed||!current()||state.status!=='ready'||typeof body!=='string'||body.length>6000)return false;
    const row=drafts.row(state.conversationId,state.joinedAt,true);
    if(!row)return false;
    row.body=body;row.version++;publish({draft:body});return true;
  }
  function send({conversationId,requestId,input,preserveDraft=false}={}){
    const target=current();if(!target||disposed)return Promise.resolve(result('locked'));
    if(conversationId!==target.conversationId||state.status!=='ready')return Promise.resolve(result('invalid'));
    let normalized,expectedId;try{normalized=validateRoomMessageInput(input,target.roomId);expectedId=messageIdFor(identity.personId,requestId);}catch(_){return Promise.resolve(result('invalid'));}
    const token=generation,joinedAt=state.joinedAt,bodyKey=JSON.stringify(normalized),key=conversationId+'/'+requestId;
    const prior=pendingSends.get(key);if(prior)return prior.bodyKey===bodyKey?prior.promise:Promise.resolve(result('conflict'));
    const draft=drafts.row(conversationId,joinedAt),version=draft?.version,entry={bodyKey,promise:null};pendingSends.set(key,entry);
    entry.promise=(async()=>{
      try{
        const response=await transport.send({...target,requestId,input:normalized});
        if(!stillMember(token,joinedAt))return result('locked');
        if(response?.status==='locked'||response?.status==='forbidden'){lockConversation();return result('locked');}
        if(response?.status==='sent'&&response.id===expectedId){
          if(!preserveDraft&&draft&&draft.version===version&&draft===drafts.row(conversationId,joinedAt)&&draft.body===normalized.body){
            draft.body='';draft.version++;publish({draft:''});
          }
          activitySerial++;refreshShown();return {status:'sent',id:response.id};
        }
        if(response?.status==='limit')return {status:'limit',retryAfter:response.retryAfter};
        return result(['conflict','invalid'].includes(response?.status)?response.status:'failed');
      }catch(_){return result(stillMember(token,joinedAt)?'failed':'locked');}
      finally{if(pendingSends.get(key)===entry)pendingSends.delete(key);}
    })();return entry.promise;
  }
  async function mutate(kind,{conversationId,messageId,expectedRevision,input}={}){
    const target=current();if(!target||disposed)return result('locked');
    if(conversationId!==target.conversationId||state.status!=='ready'||!isMessageId(messageId))return result('invalid');
    const old=state.messages.find(m=>m.id===messageId);
    if(!old||old.senderId!==identity.personId||old.deletedAt!=null)return result('forbidden');
    if(old.revision!==expectedRevision)return result('conflict');
    const token=generation,joinedAt=state.joinedAt,request={...target,messageId,expectedRevision};
    if(kind==='edit')try{request.input=validateRoomMessageInput(input,target.roomId);}catch(_){return result('invalid');}
    try{
      const response=await transport[kind](request);
      if(!stillMember(token,joinedAt))return result('locked');
      if(response?.status==='locked'||response?.status==='forbidden'){lockConversation();return result('locked');}
      if(response?.status!=='ok')return result(response?.status==='conflict'?'conflict':'failed');
      const next=safeMessage(response.message,target.roomId,state.joinedAt);
      if(next.id!==old.id||next.revision!==old.revision+1||kind==='remove'&&next.deletedAt==null||kind==='edit'&&next.deletedAt!=null)return result('failed');
      // The row may have left the shown range meanwhile (a page trimmed it or a
      // jump replaced the range); it is then not brought back.
      mergeShown([next]);return result('ok');
    }catch(_){return result(stillMember(token,joinedAt)?'failed':'locked');}
  }
  async function markRead({conversationId,cursor,visible}={}){
    if(visible!==true)return result('ignored');
    // Never mark read across an unloaded gap: newer messages were not seen.
    if(state.hasNewer)return result('ignored');
    const target=current();if(!target||disposed)return result('locked');
    if(conversationId!==target.conversationId||state.status!=='ready'||!state.messages.some(m=>sameCursor(m,cursor)))return result('invalid');
    if(state.readCursor&&compareCursor(state.readCursor,cursor)>=0)return result('ignored');
    const token=generation,joinedAt=state.joinedAt,requested=cursorOf(cursor);try{
      const response=await transport.markRead({...target,personId:identity.personId,joinedAt,cursor:requested});
      if(!stillMember(token,joinedAt))return result('locked');
      if(response?.status==='locked'||response?.status==='forbidden'){lockConversation();return result('locked');}
      if(response?.status!=='ok')return result('failed');
      const committed=response.cursor??requested;
      if(!validMemberCursor(committed,joinedAt)||compareCursor(committed,requested)<0)return result('failed');
      const next=advanceReadCursor(state.readCursor,committed);cursors.set(conversationId,next);publish({readCursor:next});return result('ok');
    }catch(_){return result(stillMember(token,joinedAt)?'failed':'locked');}
  }
  stopSession=session.subscribe(onIdentity);
  if(typeof stopSession!=='function')throw new TypeError('Session subscription must be disposable');
  return Object.freeze({getSnapshot:()=>state,subscribe(fn){if(typeof fn!=='function')throw new TypeError('Listener required');if(disposed){safeCall(()=>fn(state));return ()=>{};}subscribers.add(fn);safeCall(()=>fn(state));return ()=>subscribers.delete(fn);},
    getComposer(){
      if(state.status!=='ready')return null;
      const row=drafts.row(state.conversationId,state.joinedAt,true);
      if(!row)return null;
      return row.composer??={refs:[],replyTo:null,editing:null,confirmationRequested:false,files:[],attachmentIds:[],fileVersion:0,attempt:null};
    },
    canRetainFiles:(current,files)=>drafts.canRetainFiles(current,files),
        // A range change by the user cancels a latest page still waiting for a busy page.
    setActiveConversation,loadOlder:()=>{pendingLatest=false;return requestPage('older');},loadAround:messageId=>{pendingLatest=false;return requestPage('around',messageId);},loadNewer:()=>{pendingLatest=false;return requestPage('newer');},refreshLatest:showLatest,setDraft,send,
    edit:request=>mutate('edit',request),remove:request=>mutate('remove',request),markRead,
    dispose(){if(disposed)return;disposed=true;detach();safeCall(stopSession);stopSession=null;identity=null;if(!draftOwner)drafts.clear();cursors.clear();memberships.clear();pendingSends.clear();reset('locked');subscribers.clear();}
  });
}
