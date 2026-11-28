import test from 'node:test';
import assert from 'node:assert/strict';
import {createMessagingStore} from '../workspace-messaging-store.js';

// Review 6: one consistency checker for every path that updates the shown
// history. A seeded model drives page adds, jumps, the latest page, re-opening,
// conversation switches, sends, own edits and deletions, other members' edits,
// deletions and new messages with activity (sometimes lost), failed reads, a
// new join time and a revoked access, while the synthetic server's responses
// are answered from the data at request or delivery time and delivered late
// and in a shuffled order. Synthetic data only.
//
// Model assumption: the server assigns createdAt in commit order (a message
// never appears later inside an already shown range).
const me='p_'+'a'.repeat(32),peer='p_'+'b'.repeat(32),room='roomA';
const conv='dm_'+me+'_'+peer,other='self_'+me;
const req=i=>'q_'+i.toString(16).padStart(32,'0');
const cursor=m=>({id:m.id,createdAt:m.createdAt});
const cmp=(m,c)=>m.createdAt-c.createdAt||(m.id<c.id?-1:m.id>c.id?1:0);
const SHOWN_MAX=150;
const prefs={favorite:false,muted:false,archived:false,pinned:false};
function rng(seed){let s=(seed*2654435761)>>>0||1;return ()=>{s^=s<<13;s>>>=0;s^=s>>>17;s^=s<<5;s>>>=0;return s/4294967296;};}
const flush=async(n=12)=>{for(let i=0;i<n;i++)await Promise.resolve();};
const drain=()=>new Promise(resolve=>setImmediate(resolve));

function world(seed=1,{total=300,joinedAt=1000}={}){
  const random=rng(seed);
  let clock=10_000,serial=0,failAt=0,forbidAt=0,membership=joinedAt;
  const make=(sender,request)=>({id:'msg_'+sender+'_'+request,senderId:sender,createdAt:++clock,revision:1,body:'note '+clock,refs:[],replyTo:null,attachmentIds:[],confirmationRequested:false});
  const server=Array.from({length:total},(_,i)=>make(i%3===0?peer:me,req(++serial)));
  const pending=[],reads=[],personal=[],markReads=[],watches=[],errors=[],denials=[];let started=0,finished=0,denialCount=0;
  // Review 7: epoch counts the (conversation, join time) pairs the store has
  // shown; a request remembers the epoch it was issued in. An explicit denial
  // of a request of the epoch still shown must clear it at once (the epoch then
  // moves on), whatever happened to the shown range meanwhile.
  let epoch=0,epochKey;
  const visible=(at=membership)=>server.filter(m=>m.createdAt>at);
  const page=(list,ends)=>({status:'ok',joinedAt:membership,messages:structuredClone(list),...ends});
  function history(q){
    if(q.conversationId===other)return page([],{hasMore:false,nextCursor:null});
    const rows=visible();
    if(q.around){
      const i=rows.findIndex(m=>m.id===q.around);if(i<0||rows[i].deletedAt)return {status:'missing'};
      const older=rows.slice(Math.max(0,i-25),i),newer=rows.slice(i+1,i+27),list=[...older.slice(-24),rows[i],...newer.slice(0,25)];
      return page(list,{hasMore:older.length>24,nextCursor:older.length>24?cursor(list[0]):null,hasNewer:newer.length>25,newerCursor:newer.length>25?cursor(list.at(-1)):null});
    }
    const start=q.from??q.after;
    if(start){
      if(start.createdAt<=membership)return {status:'missing'};
      const next=rows.filter(m=>q.from?cmp(m,start)>=0:cmp(m,start)>0).slice(0,q.limit+1),list=next.slice(0,q.limit);
      return page(list,{hasNewer:next.length>q.limit,newerCursor:next.length>q.limit?cursor(list.at(-1)):null});
    }
    const list=rows.filter(m=>!q.before||cmp(m,q.before)<0).slice(-q.limit);
    return page(list,{hasMore:list.length===q.limit,nextCursor:list.length===q.limit?cursor(list[0]):null});
  }
  const activity=()=>pending.push({kind:'activity'});
  // Reads are answered from the data at request time or, by seed, at delivery time.
  const hold=(kind,q,compute)=>new Promise((resolve,reject)=>{
    let fail=false,forbid=false;
    if(kind==='read'&&failAt>0){failAt--;fail=failAt===0;}
    if(kind==='read'&&forbidAt>0){forbidAt--;forbid=forbidAt===0;}
    const late=kind==='read'&&random()<0.4;
    // A denial answers forbidden or locked in turn (no random draw, so the seeded trails stay as they were).
    pending.push({kind,q,resolve,reject,fail,forbid,denial:forbid?(++denialCount%2?'forbidden':'locked'):null,epoch,compute:late?compute:null,value:fail||forbid||late?null:compute()});
  });
  function writeRow(q,change){
    const i=server.findIndex(m=>m.id===q.messageId),old=server[i];
    if(!old||old.senderId!==me)return {status:'forbidden'};
    if(old.revision!==q.expectedRevision||old.deletedAt)return {status:'conflict'};
    server[i]=change(old);activity();return {status:'ok',message:structuredClone(server[i])};
  }
  const transport={
    readHistory(q){reads.push(q);return hold('read',q,()=>history(q));},
    readPersonalState(q){personal.push(q);return hold('personal',q,()=>q.joinedAt===membership||q.conversationId===other?{status:'ok',preferences:prefs,cursor:null}:{status:'forbidden'});},
    observeActivity(target,changed){const watch={target,changed,closed:false};watches.push(watch);return ()=>{watch.closed=true;};},
    send(q){return hold('send',q,()=>{const row={...make(me,q.requestId),...q.input};server.push(row);activity();return {status:'sent',id:row.id};});},
    edit(q){return hold('edit',q,()=>writeRow(q,old=>({...old,...q.input,revision:old.revision+1,editedAt:++clock})));},
    remove(q){return hold('remove',q,()=>writeRow(q,old=>({id:old.id,senderId:old.senderId,createdAt:old.createdAt,revision:old.revision+1,deletedAt:++clock})));},
    async markRead(q){markReads.push(q);return {status:'ok'};}
  };
  let identityChanged=null;
  const session={subscribe(fn){identityChanged=fn;fn({status:'bound',roomId:room,personId:me});return ()=>{};}};
  const store=createMessagingStore({session,transport});
  store.subscribe(s=>{const key=s.conversationId+'/'+s.joinedAt;if(key!==epochKey){epochKey=key;epoch++;}});
  function deliver(entry,{lose=false}={}){
    pending.splice(pending.indexOf(entry),1);
    if(entry.kind==='activity'){if(!lose)for(const w of watches)if(!w.closed)w.changed();return;}
    if(entry.forbid){entry.resolve({status:entry.denial??'forbidden'});if(entry.kind==='read')denials.push(entry);return;}
    if(entry.fail){if(random()<0.5)entry.reject(new Error('offline'));else entry.resolve({status:'unavailable'});return;}
    entry.resolve(entry.compute?entry.compute():entry.value);
  }
  const deliverWhere=async pred=>{const entry=pending.find(pred);assert.ok(entry,'no pending response matched');deliver(entry);await flush(40);await drain();};
  // Every delivered denial of a read issued in the epoch still shown has cleared it.
  async function checkDenials(label){
    if(!denials.length)return;
    await flush(40);await drain();
    for(const entry of denials.splice(0))assert.notEqual(epoch,entry.epoch,label+': an explicit '+entry.denial+' of the shown conversation and join time was ignored');
  }
  async function settle(){
    for(let round=0;round<400;round++){
      await flush();await drain();await checkDenials('settle');
      if(!pending.length){await drain();await drain();if(!pending.length)return round;}
      while(pending.length)deliver(pending[Math.floor(random()*pending.length)]);
    }
    assert.fail('requests never settled (unbounded refresh)');
  }
  const run=promise=>{started++;Promise.resolve(promise).then(()=>{finished++;},error=>{finished++;errors.push(error);});};
  const remote={
    edit(i){const m=server[i];if(m&&!m.deletedAt&&m.senderId===peer){server[i]={...m,revision:m.revision+1,body:'remote edit '+(++clock),editedAt:clock};}activity();},
    remove(i){const m=server[i];if(m&&!m.deletedAt&&m.senderId===peer){server[i]={id:m.id,senderId:m.senderId,createdAt:m.createdAt,revision:m.revision+1,deletedAt:++clock};}activity();},
    add(){server.push(make(peer,req(++serial)));activity();},
    rejoin(at=++clock){membership=at;activity();}
  };
  return {random,server,pending,reads,personal,markReads,errors,watches,store,deliver,deliverWhere,settle,checkDenials,run,remote,visible,
    get membership(){return membership;},promises:()=>({started,finished}),
    bind(personId){identityChanged({status:'bound',roomId:room,personId});},
    failNextRead(k=1){failAt=k;},forbidNextRead(k=1){forbidAt=k;},nextRequest:()=>req(++serial),
    indexOf:id=>server.findIndex(m=>m.id===id)};
}

// The invariants every history update path must keep, at any moment.
function checkShown(w,label){
  const s=w.store.getSnapshot(),rows=s.messages,where=label+' ['+s.status+']';
  if(s.conversationId!==conv||s.status!=='ready'&&s.status!=='loading'){assert.equal(rows.length,0,where+' no rows outside the open conversation');return s;}
  assert.ok(rows.length<=SHOWN_MAX,where+' at most 150 rows, got '+rows.length);
  assert.equal(new Set(rows.map(m=>m.id)).size,rows.length,where+' unique rows');
  for(let i=1;i<rows.length;i++)assert.ok(cmp(rows[i-1],rows[i])<0,where+' ordered rows');
  // Both cursors are exactly the shown ends.
  assert.deepEqual(s.nextCursor,s.hasMore&&rows.length?cursor(rows[0]):null,where+' older cursor matches the first shown row');
  assert.deepEqual(s.newerCursor,s.hasNewer&&rows.length?cursor(rows.at(-1)):null,where+' newer cursor matches the last shown row');
  if(!rows.length)return s;
  assert.ok(s.joinedAt!==null&&rows.every(m=>m.createdAt>s.joinedAt),where+' every row is after the shown join time');
  // No hole: the shown rows are one contiguous run of the history of the
  // membership they belong to, so a trimmed row never comes back next to a gap.
  const history=w.visible(s.joinedAt),index=rows.map(m=>history.findIndex(v=>v.id===m.id));
  assert.ok(index.every(i=>i>=0),where+' every shown row exists');
  for(let i=1;i<index.length;i++)assert.equal(index[i],index[i-1]+1,where+' contiguous rows (hole after '+rows[i-1].id.slice(-6)+')');
  if(!s.hasMore)assert.equal(index[0],0,where+' no older rows hidden when hasMore is false');
  return s;
}
// After everything settled: nothing is stuck and no read keeps running.
async function checkSettled(w,label){
  const s=checkShown(w,label);
  assert.notEqual(s.status,'loading',label+' not stuck in loading');assert.equal(s.busy,false,label+' not busy');
  const reads=w.reads.length;await w.settle();assert.equal(w.reads.length,reads,label+' no reads while idle');
  const {started,finished}=w.promises();assert.equal(finished,started,label+' every store promise settled');
  return s;
}
// After a recovery action with no failure injected: every shown row is current.
function checkFresh(w,label){
  const s=checkShown(w,label),history=w.visible();
  assert.equal(s.status,'ready',label+' ready');assert.equal(s.joinedAt,w.membership,label+' current join time');
  if(!s.hasNewer)assert.equal(s.messages.at(-1)?.id,history.at(-1)?.id,label+' the newest row is shown when no gap is shown');
  for(const m of s.messages){
    const v=history.find(x=>x.id===m.id);
    assert.equal(m.revision,v.revision,label+' shown row '+m.id.slice(-6)+' is current (revision)');
    assert.equal(m.deletedAt??null,v.deletedAt??null,label+' shown row '+m.id.slice(-6)+' deletion state');
  }
}

const pickIndex=(w,list)=>Math.floor(w.random()*list.length);
const ops={
  older:w=>w.run(w.store.loadOlder()),
  newer:w=>w.run(w.store.loadNewer()),
  around:w=>{const v=w.visible();if(v.length)w.run(w.store.loadAround(v[pickIndex(w,v)].id));},
  latest:w=>w.run(w.store.refreshLatest()),
  reopen:w=>w.run(w.store.setActiveConversation(conv)),
  switch:w=>{w.run(w.store.setActiveConversation(other));w.run(w.store.setActiveConversation(conv));},
  ownEdit:w=>{const own=w.store.getSnapshot().messages.filter(m=>m.senderId===me&&m.deletedAt==null);if(own.length){const m=own[pickIndex(w,own)];w.run(w.store.edit({conversationId:conv,messageId:m.id,expectedRevision:m.revision,input:{body:'own edit'}}));}},
  ownRemove:w=>{const own=w.store.getSnapshot().messages.filter(m=>m.senderId===me&&m.deletedAt==null);if(own.length){const m=own[pickIndex(w,own)];w.run(w.store.remove({conversationId:conv,messageId:m.id,expectedRevision:m.revision}));}},
  // As the screen does: a send from a window with a gap also goes to the latest page.
  send:w=>{w.run(w.store.send({conversationId:conv,requestId:w.nextRequest(),input:{body:'sent now'}}).then(r=>{if(r?.status==='sent'&&w.store.getSnapshot().hasNewer)return w.store.refreshLatest();}));},
  remoteEdit:w=>w.remote.edit(pickIndex(w,w.server)),
  remoteRemove:w=>w.remote.remove(pickIndex(w,w.server)),
  remoteShown:w=>{const rows=w.store.getSnapshot().messages.filter(m=>m.senderId===peer);if(rows.length){const i=w.indexOf(rows[pickIndex(w,rows)].id);if(w.random()<0.5)w.remote.edit(i);else w.remote.remove(i);}},
  remoteAdd:w=>w.remote.add(),
  lostNotice:w=>{const i=w.pending.findIndex(e=>e.kind==='activity');if(i>=0)w.deliver(w.pending[i],{lose:true});},
  fail:w=>w.failNextRead(1+Math.floor(w.random()*2)),
  rejoin:w=>w.remote.rejoin(),
  revoke:w=>w.forbidNextRead(),
  markRead:w=>{const s=w.store.getSnapshot();if(s.status==='ready'&&s.messages.length){const before=w.markReads.length,gap=s.hasNewer;w.run(w.store.markRead({conversationId:conv,cursor:cursor(s.messages.at(-1)),visible:true}).then(()=>{if(gap)assert.equal(w.markReads.length,before,'no read cursor across an unloaded gap');}));}}
};
const weighted=Object.entries({older:5,newer:2,around:2,latest:1,reopen:2,switch:1,ownEdit:3,ownRemove:2,send:2,remoteEdit:1,remoteRemove:1,remoteShown:3,remoteAdd:3,lostNotice:1,fail:2,rejoin:0.3,revoke:0.3,markRead:1});
const totalWeight=weighted.reduce((sum,[,n])=>sum+n,0);
function choose(random){let x=random()*totalWeight;for(const [name,n] of weighted){if((x-=n)<0)return name;}return weighted[0][0];}

async function scenario(seed,steps){
  const w=world(seed,{total:100+Math.floor(rng(seed+7)()*300)}),trail=[];
  w.run(w.store.setActiveConversation(conv));await w.settle();
  const seen=new Map();let epoch=null;
  try{
    for(let step=0;step<steps;step++){
      const name=choose(w.random);trail.push(name);
      ops[name](w);await flush();
      // Deliver a random part of the outstanding responses, in a random order.
      for(let n=Math.floor(w.random()*4);n>0&&w.pending.length;n--)w.deliver(w.pending[pickIndex(w,w.pending)]);
      await flush();
      await w.checkDenials('seed '+seed+' step '+step+' '+name);
      const s=checkShown(w,'seed '+seed+' step '+step+' '+name);
      // A row's revision never goes back within one membership.
      const key=s.conversationId+'/'+s.joinedAt;if(key!==epoch){seen.clear();epoch=key;}
      for(const m of s.messages){assert.ok(m.revision>=(seen.get(m.id)??0),'seed '+seed+' step '+step+' revision went back for '+m.id.slice(-6));seen.set(m.id,m.revision);}
    }
    await w.settle();await checkSettled(w,'seed '+seed+' settled');
    w.failNextRead(0);w.forbidNextRead(0);
    // Recovery: re-opening the same conversation re-reads every shown row
    // (latest page, personal state, at most two older pages).
    const reads=w.reads.length,personal=w.personal.length;
    w.run(w.store.setActiveConversation(conv));await w.settle();
    assert.ok(w.reads.length-reads<=3,'seed '+seed+' re-open history reads: '+(w.reads.length-reads));
    assert.ok(w.personal.length-personal<=1,'seed '+seed+' re-open personal reads: '+(w.personal.length-personal));
    checkFresh(w,'seed '+seed+' after re-open');await checkSettled(w,'seed '+seed+' after re-open');
    // One notification after another member's change re-verifies within three reads.
    const row=w.store.getSnapshot().messages.find(m=>m.senderId===peer&&m.deletedAt==null);
    if(row){w.remote.edit(w.indexOf(row.id));const r2=w.reads.length;await w.settle();assert.ok(w.reads.length-r2<=3,'seed '+seed+' activity reads: '+(w.reads.length-r2));checkFresh(w,'seed '+seed+' after activity');}
    assert.deepEqual(w.errors,[],'no rejected store promise');
  }catch(error){error.message+='\n  seed '+seed+' (node '+process.version+') trail: '+trail.join(' ');throw error;}
  finally{w.store.dispose();}
}

test('review6 model: every history update path keeps the shown range consistent under shuffled responses',async()=>{
  for(let seed=1;seed<=200;seed++)await scenario(seed,30);
});

// Targeted reproductions of the round 6 findings and the orderings around them.
async function openAt(total=300){const w=world(3,{total});w.run(w.store.setActiveConversation(conv));await w.settle();return w;}
const ownLast=w=>w.server.filter(m=>m.senderId===me).at(-1);
const dropActivity=w=>{for(let i=w.pending.length-1;i>=0;i--)if(w.pending[i].kind==='activity')w.pending.splice(i,1);};

test('review6: an edit or delete answered after an older page trimmed its row does not bring it back',async()=>{
  for(const kind of ['edit','remove']){
    const w=await openAt();
    w.run(w.store.loadOlder());await w.settle();w.run(w.store.loadOlder());await w.settle();
    let s=w.store.getSnapshot();assert.equal(s.messages.length,150);assert.equal(s.hasNewer,false);
    const target=ownLast(w),shown=s.messages.find(m=>m.id===target.id);assert.ok(shown);
    w.run(kind==='edit'?w.store.edit({conversationId:conv,messageId:target.id,expectedRevision:shown.revision,input:{body:'edited late'}})
      :w.store.remove({conversationId:conv,messageId:target.id,expectedRevision:shown.revision}));
    await flush();
    // The older page is answered first; the newest rows are trimmed and a gap shown.
    w.run(w.store.loadOlder());await flush();await w.deliverWhere(e=>e.kind==='read');
    s=checkShown(w,kind+' after the older page');assert.equal(s.hasNewer,true);assert.equal(s.messages.some(m=>m.id===target.id),false);
    await w.deliverWhere(e=>e.kind===kind);
    s=checkShown(w,kind+' after the late response');
    assert.equal(s.messages.length,150);assert.equal(s.messages.some(m=>m.id===target.id),false,'trimmed row stays out');
    dropActivity(w);
    // Loading newer pages later reads the changed row normally.
    for(let i=0;i<4&&w.store.getSnapshot().hasNewer;i++){w.run(w.store.loadNewer());await w.settle();checkShown(w,kind+' newer '+i);}
    const row=w.store.getSnapshot().messages.find(m=>m.id===target.id);
    if(kind==='edit')assert.equal(row.body,'edited late');else assert.ok(row.deletedAt);
    w.store.dispose();
  }
});

test('review6: after a failed refresh, re-opening the conversation re-reads the older shown page too',async()=>{
  const w=await openAt(120);
  w.run(w.store.loadOlder());await w.settle();
  assert.equal(w.store.getSnapshot().messages.length,100);
  const old=w.store.getSnapshot().messages.find(m=>m.senderId===peer);
  w.remote.remove(w.indexOf(old.id));
  // The notification's pass reads the latest page, then the older page read fails.
  w.failNextRead(2);await w.settle();
  assert.equal(w.store.getSnapshot().messages.find(m=>m.id===old.id).deletedAt??null,null,'stale after the failure (no automatic retry)');
  const start=w.reads.length;
  w.run(w.store.setActiveConversation(conv));await w.settle();
  assert.ok(w.reads.length-start<=3,'bounded re-open: '+(w.reads.length-start));
  assert.ok(w.store.getSnapshot().messages.find(m=>m.id===old.id).deletedAt,'deleted row shows as deleted');
  checkFresh(w,'after re-open');
  w.store.dispose();
});

test('review6: a failed refresh of a window with a gap recovers on re-open; the latest button recovers too',async()=>{
  const w=await openAt(300);
  w.run(w.store.loadAround(w.server[120].id));await w.settle();
  w.run(w.store.loadOlder());await w.settle();
  assert.equal(w.store.getSnapshot().hasNewer,true);
  const old=w.store.getSnapshot().messages.slice(0,50).find(m=>m.senderId===peer);
  w.remote.edit(w.indexOf(old.id));w.failNextRead();await w.settle();
  assert.equal(w.store.getSnapshot().messages.find(m=>m.id===old.id).revision,1,'stale after the failure');
  w.run(w.store.setActiveConversation(conv));await w.settle();checkFresh(w,'re-open from a window');
  // The same through the latest button after another failure.
  w.run(w.store.loadOlder());await w.settle();
  const victim=w.store.getSnapshot().messages.slice(0,40).find(m=>m.senderId===peer);
  w.remote.remove(w.indexOf(victim.id));w.failNextRead(2);await w.settle();
  assert.equal(w.store.getSnapshot().messages.find(m=>m.id===victim.id).deletedAt??null,null,'stale after the second failure');
  w.run(w.store.refreshLatest());await w.settle();checkFresh(w,'latest button');
  w.store.dispose();
});

test('review6: a failed first read of a re-open does not retry; the next re-open recovers',async()=>{
  const w=await openAt(120);
  w.run(w.store.loadOlder());await w.settle();
  const old=w.store.getSnapshot().messages.find(m=>m.senderId===peer);w.remote.remove(w.indexOf(old.id));dropActivity(w);
  w.failNextRead();const start=w.reads.length;w.run(w.store.setActiveConversation(conv));await w.settle();
  assert.equal(w.reads.length-start,1,'one failed read, no retry');
  w.run(w.store.setActiveConversation(conv));await w.settle();checkFresh(w,'second re-open');
  w.store.dispose();
});

test('review6: re-opening while a page is loading re-reads the shown range once it is done',async()=>{
  const w=await openAt(300);
  w.run(w.store.loadOlder());await flush();
  const old=w.store.getSnapshot().messages.find(m=>m.senderId===peer);w.remote.edit(w.indexOf(old.id));dropActivity(w);
  w.run(w.store.setActiveConversation(conv));w.run(w.store.setActiveConversation(conv));await flush();
  await w.settle();checkFresh(w,'after a busy re-open');await checkSettled(w,'after a busy re-open');
  w.store.dispose();
});

test('review6: ten quick re-opens cost a bounded number of reads',async()=>{
  const w=await openAt(300);
  w.run(w.store.loadOlder());await w.settle();w.run(w.store.loadOlder());await w.settle();
  const start=w.reads.length;
  for(let i=0;i<10;i++){w.run(w.store.setActiveConversation(conv));await flush(2);}
  await w.settle();
  assert.ok(w.reads.length-start<=6,'reads: '+(w.reads.length-start));
  checkFresh(w,'after ten re-opens');
  w.store.dispose();
});

test('review6: a join time change found by an older page reloads the latest page instead of staying in loading',async()=>{
  const w=await openAt(200);
  const s=w.store.getSnapshot();
  w.remote.rejoin(s.messages[10].createdAt);dropActivity(w);
  w.run(w.store.loadOlder());await w.settle();
  const after=w.store.getSnapshot();
  assert.equal(after.status,'ready','not stuck in loading');
  assert.equal(after.historyReset,true);
  checkFresh(w,'after the new join time');
  assert.ok(after.messages.every(m=>m.createdAt>s.messages[10].createdAt),'no row from before the new join time');
  w.store.dispose();
});

test('review6: a join time change found by a refresh while an older page is loading drops the old page and reloads once',async()=>{
  const w=await openAt(300);
  w.run(w.store.loadAround(w.server[150].id));await w.settle();w.run(w.store.loadOlder());await w.settle();
  // The older page is requested under the old membership and held.
  w.run(w.store.loadOlder());await flush();
  const olderRead=w.pending.find(e=>e.kind==='read');
  const joinAt=w.store.getSnapshot().messages[80].createdAt;w.remote.rejoin(joinAt);
  // The refresh meets the new join time first.
  await w.deliverWhere(e=>e.kind==='activity');await w.deliverWhere(e=>e.kind==='read'&&e!==olderRead);
  w.deliver(olderRead);await w.settle();
  const s=await checkSettled(w,'after the membership change');
  assert.equal(s.status,'ready');assert.equal(s.joinedAt,joinAt);
  assert.ok(s.messages.every(m=>m.createdAt>joinAt),'no row from the previous membership');
  checkFresh(w,'new membership');
  w.store.dispose();
});

test('review6: a jump that replaces the rows never brings back an older revision than one already shown',async()=>{
  const w=await openAt(300);
  // Rows 251-300 are shown; a jump to row 240 returns a window that includes shown rows.
  const target=w.server.slice(250,262).find(m=>m.senderId===me),shown=w.store.getSnapshot().messages.find(m=>m.id===target.id);
  assert.ok(shown);
  // The jump is read before the edit is stored, and answered after the edit result.
  w.run(w.store.loadAround(w.server[239].id));await flush();
  const jump=w.pending.find(e=>e.kind==='read');jump.value=jump.compute?jump.compute():jump.value;jump.compute=null;
  w.run(w.store.edit({conversationId:conv,messageId:target.id,expectedRevision:shown.revision,input:{body:'edited first'}}));await flush();
  await w.deliverWhere(e=>e.kind==='edit');
  assert.equal(w.store.getSnapshot().messages.find(m=>m.id===target.id).revision,2);
  w.deliver(jump);await flush(40);await drain();
  const row=w.store.getSnapshot().messages.find(m=>m.id===target.id);
  assert.equal(row.revision,2,'the jump keeps the newer revision');assert.equal(row.body,'edited first');
  w.store.dispose();
});

test('review6: switching conversations during a pass lets the new conversation refresh at once',async()=>{
  const w=await openAt(300);
  w.remote.add();await w.deliverWhere(e=>e.kind==='activity');
  assert.ok(w.pending.some(e=>e.kind==='read'),'a pass is waiting for a read');
  w.run(w.store.setActiveConversation(other));await flush(40);await w.settle();
  w.run(w.store.setActiveConversation(conv));await flush(40);
  // Settle the opening reads of the returned conversation only.
  for(let i=0;i<20&&w.pending.length;i++){await w.deliverWhere(()=>true);}
  const start=w.reads.length;w.remote.add();await w.deliverWhere(e=>e.kind==='activity');
  assert.equal(w.reads.length-start,1,'activity on the returned conversation reads at once');
  await w.settle();checkFresh(w,'returned');
  w.store.dispose();
});

test('review6: re-opening during a pass and then jumping keeps the jump target on screen',async()=>{
  const w=await openAt(300);
  w.run(w.store.loadOlder());await w.settle();
  w.remote.add();await w.deliverWhere(e=>e.kind==='activity');
  // As the record link does: open the same conversation, then jump to a message.
  w.run(w.store.setActiveConversation(conv));await flush(40);
  for(let i=0;i<10&&w.pending.length;i++){await w.deliverWhere(()=>true);}
  const target=w.server[60];
  w.run(w.store.loadAround(target.id));await w.settle();
  const s=checkShown(w,'after the jump');
  assert.ok(s.messages.some(m=>m.id===target.id),'the jump target stays shown');assert.equal(s.hasNewer,true);
  w.store.dispose();
});

test('review6: the latest button from a window answers without waiting for a running pass',async()=>{
  const w=await openAt(300);
  w.run(w.store.loadAround(w.server[100].id));await w.settle();w.run(w.store.loadOlder());await w.settle();
  w.remote.add();await w.deliverWhere(e=>e.kind==='activity');
  const before=w.reads.length;
  w.run(w.store.refreshLatest());await flush(40);
  assert.ok(w.reads.slice(before).some(q=>!q.before&&!q.from&&!q.after&&!q.around),'the latest page is requested at once');
  await w.settle();checkFresh(w,'latest');
  w.store.dispose();
});

test('review6: page ends: an empty older page closes the older end; a latest page reaching past a window takes its older end',async()=>{
  const w=await openAt(100);
  w.run(w.store.loadOlder());await w.settle();
  let s=checkShown(w,'two full pages');assert.equal(s.messages.length,100);assert.equal(s.hasMore,true);
  w.run(w.store.loadOlder());await w.settle();
  s=checkShown(w,'empty older page');assert.equal(s.hasMore,false);assert.equal(s.nextCursor,null);assert.equal(s.messages.length,100);
  // A window near the end (no gap, few rows), then the latest page starts before it.
  const v=await openAt(300);
  v.run(v.store.loadAround(v.server[100].id));await v.settle();
  v.run(v.store.loadAround(v.server[297].id));await v.settle();
  s=checkShown(v,'window at the end');assert.equal(s.hasNewer,false);assert.ok(s.messages.length<50);
  v.run(v.store.refreshLatest());await v.settle();
  s=checkShown(v,'latest over the window');assert.equal(s.hasMore,true);
  w.store.dispose();v.store.dispose();
});

test('review6: a verification that changes nothing does not publish a new state',async()=>{
  const w=await openAt(300);
  w.run(w.store.loadOlder());await w.settle();
  let publishes=0;const stop=w.store.subscribe(()=>{publishes++;});publishes=0;
  w.remote.add();w.server.pop();await w.settle();
  // The latest page itself republishes ready state once; the older-row read changes nothing.
  assert.ok(publishes<=2,'publishes: '+publishes);
  const snap=w.store.getSnapshot();
  w.pending.push({kind:'activity'});await w.settle();
  assert.equal(w.store.getSnapshot().messages,snap.messages,'unchanged rows keep the same array');
  stop();w.store.dispose();
});

test('review6: revoked access during any read clears the rows; re-opening after access returns shows current history',async()=>{
  const w=await openAt(300);
  w.run(w.store.loadOlder());await w.settle();
  w.forbidNextRead(2);w.remote.add();await w.settle();
  let s=w.store.getSnapshot();assert.equal(s.status,'forbidden');assert.equal(s.messages.length,0);
  w.run(w.store.setActiveConversation(conv));await w.settle();checkFresh(w,'after access returns');
  w.store.dispose();
});

test('review6: an edit answered after switching conversations or jumping elsewhere never lands on the screen',async()=>{
  const w=await openAt(300);
  const target=ownLast(w),shown=w.store.getSnapshot().messages.find(m=>m.id===target.id);
  w.run(w.store.edit({conversationId:conv,messageId:target.id,expectedRevision:shown.revision,input:{body:'late'}}));await flush();
  w.run(w.store.loadAround(w.server[40].id));await flush();await w.deliverWhere(e=>e.kind==='read');
  await w.deliverWhere(e=>e.kind==='edit');
  let s=checkShown(w,'after the jump');assert.equal(s.messages.some(m=>m.id===target.id),false);
  w.run(w.store.setActiveConversation(conv));await w.settle();checkFresh(w,'back to latest');
  // Switching away and back while an edit is outstanding.
  const t2=ownLast(w),row=w.store.getSnapshot().messages.find(m=>m.id===t2.id);
  w.run(w.store.edit({conversationId:conv,messageId:t2.id,expectedRevision:row.revision,input:{body:'later'}}));await flush();
  w.run(w.store.setActiveConversation(other));await w.settle();
  s=checkShown(w,'other conversation');assert.equal(s.messages.length,0);
  w.run(w.store.setActiveConversation(conv));await w.settle();checkFresh(w,'returned');
  w.store.dispose();
});

// Round 7 (R7-I1): an explicit denial (forbidden or locked) of a request of the
// conversation, person and join time still shown clears the shown rows at once,
// even when the shown range changed while it was outstanding. A denial of a
// request from before a conversation switch, a person change or a new join
// time is dropped. A failed read (offline, unavailable) keeps the rows.
const isLatestRead=e=>e.kind==='read'&&!e.q.before&&!e.q.from&&!e.q.after&&!e.q.around;
const park=(w,entry)=>{w.pending.splice(w.pending.indexOf(entry),1);return entry;};
// A notification's pass, held on its read of the older shown rows (normal view)
// or of the shown range from a fixed row (a window with a gap).
async function heldVerifyRead(w){
  w.remote.add();await w.deliverWhere(e=>e.kind==='activity');
  if(!w.store.getSnapshot().hasNewer){await w.deliverWhere(isLatestRead);await w.deliverWhere(e=>e.kind==='personal');}
  const verify=w.pending.find(e=>e.kind==='read'&&(e.q.before||e.q.from));
  assert.ok(verify,'the pass re-reads the shown rows');return park(w,verify);
}
function assertCleared(w,label,readsBefore){
  const s=w.store.getSnapshot();
  assert.equal(s.status,'forbidden',label+': status');assert.equal(s.messages.length,0,label+': no rows');
  assert.equal(s.conversationId,null,label+': conversation closed');assert.equal(s.draft,'',label+': no draft');assert.equal(s.readCursor,null,label+': no read cursor');
  assert.ok(w.watches.every(x=>x.closed),label+': activity subscription closed');
  if(readsBefore!==undefined)assert.equal(w.reads.length,readsBefore,label+': cleared without another read or notification');
}
const rangeChanges={
  older:async w=>{w.run(w.store.loadOlder());await flush();await w.deliverWhere(e=>e.kind==='read'&&e.q.before);},
  around:async w=>{w.run(w.store.loadAround(w.server[40].id));await flush();await w.deliverWhere(e=>e.kind==='read'&&e.q.around);},
  // A new row (its notification not yet delivered) so that the latest page moves the range.
  latest:async w=>{w.remote.add();dropActivity(w);w.run(w.store.refreshLatest());await flush();await w.deliverWhere(isLatestRead);await w.deliverWhere(e=>e.kind==='personal');}
};

test('round7: an explicit denial answered right after the shown range changed clears the rows at once',async()=>{
  for(const status of ['forbidden','locked'])for(const [change,apply] of Object.entries(rangeChanges)){
    const label=status+' after '+change,w=await openAt(300);
    w.run(w.store.loadOlder());await w.settle();
    const verify=await heldVerifyRead(w);
    const before=w.store.getSnapshot();await apply(w);
    const changed=checkShown(w,label+' range changed');assert.notEqual(changed.messages,before.messages,label+': the range did change');
    const reads=w.reads.length;verify.resolve({status});await flush(40);await drain();
    assertCleared(w,label,reads);
    await w.settle();assertCleared(w,label+' settled');
    w.store.dispose();
  }
  // A window with a gap: the pass reads from fixed rows; a newer page moves the range.
  for(const status of ['forbidden','locked']){
    const w=await openAt(300);
    w.run(w.store.loadAround(w.server[120].id));await w.settle();w.run(w.store.loadOlder());await w.settle();
    assert.equal(w.store.getSnapshot().hasNewer,true);
    const verify=await heldVerifyRead(w);
    w.run(w.store.loadNewer());await flush();await w.deliverWhere(e=>e.kind==='read'&&e.q.after);
    const reads=w.reads.length;verify.resolve({status});await flush(40);await drain();
    assertCleared(w,status+' after a newer page',reads);
    w.store.dispose();
  }
});

test('round7: a denial of a request from before a conversation switch, a person change or a new join time keeps the current history',async()=>{
  for(const status of ['forbidden','locked']){
    // Conversation switch and back.
    let w=await openAt(300);w.run(w.store.loadOlder());await w.settle();
    let verify=await heldVerifyRead(w);
    w.run(w.store.setActiveConversation(other));await w.settle();
    w.run(w.store.setActiveConversation(conv));await w.settle();
    checkFresh(w,status+' returned');let shown=w.store.getSnapshot();
    verify.resolve({status});await flush(40);await drain();
    assert.equal(w.store.getSnapshot(),shown,status+': the late denial of the previous opening changes nothing');
    assert.equal(w.watches.at(-1).closed,false,status+': the current subscription stays');
    await checkSettled(w,status+' after the switch');w.store.dispose();
    // A person change (another person signs in, then the first one again).
    w=await openAt(300);w.run(w.store.loadOlder());await w.settle();
    verify=await heldVerifyRead(w);
    w.bind(peer);await w.settle();w.bind(me);await w.settle();
    w.run(w.store.setActiveConversation(conv));await w.settle();shown=w.store.getSnapshot();assert.equal(shown.status,'ready');
    verify.resolve({status});await flush(40);await drain();
    assert.equal(w.store.getSnapshot(),shown,status+': a denial for the previous person changes nothing');
    await checkSettled(w,status+' after the person change');w.store.dispose();
    // A new join time found by re-opening while the old pass waits.
    w=await openAt(300);w.run(w.store.loadOlder());await w.settle();
    verify=await heldVerifyRead(w);
    const joinAt=w.store.getSnapshot().messages[60].createdAt;w.remote.rejoin(joinAt);dropActivity(w);
    w.run(w.store.setActiveConversation(conv));await w.settle();
    shown=w.store.getSnapshot();assert.equal(shown.joinedAt,joinAt,status+': the new join time is shown');
    verify.resolve({status});await flush(40);await drain();
    assert.equal(w.store.getSnapshot(),shown,status+': a denial for the previous join time changes nothing');
    checkFresh(w,status+' new membership');await checkSettled(w,status+' after the new join time');w.store.dispose();
  }
});

test('round7: after a denial cleared the rows, late successful responses never bring them back',async()=>{
  const w=await openAt(300);w.run(w.store.loadOlder());await w.settle();
  const verify=await heldVerifyRead(w);
  await rangeChanges.around(w);
  // Outstanding when the denial arrives: an own edit and an older page.
  const own=w.store.getSnapshot().messages.find(m=>m.senderId===me);
  w.run(w.store.edit({conversationId:conv,messageId:own.id,expectedRevision:own.revision,input:{body:'late edit'}}));
  w.run(w.store.loadOlder());await flush();
  const late=w.pending.filter(e=>e.kind!=='activity').map(e=>park(w,e));
  assert.ok(late.some(e=>e.kind==='edit')&&late.some(e=>e.kind==='read'),'an edit and a page read are outstanding');
  const reads=w.reads.length;verify.resolve({status:'forbidden'});await flush(40);await drain();
  assertCleared(w,'after the denial',reads);
  for(const e of late)e.resolve(e.compute?e.compute():e.value);
  await flush(40);await drain();await w.settle();
  assertCleared(w,'after the late responses',reads);
  assert.deepEqual(w.errors,[],'no rejected store promise');
  // Re-opening after access returns shows current history.
  w.run(w.store.setActiveConversation(conv));await w.settle();checkFresh(w,'after access returns');
  w.store.dispose();
});

test('round7: a failed read after a range change keeps the rows; only an explicit denial clears them',async()=>{
  for(const failure of ['offline','unavailable']){
    const w=await openAt(300);w.run(w.store.loadOlder());await w.settle();
    const verify=await heldVerifyRead(w);
    await rangeChanges.older(w);
    const shown=w.store.getSnapshot(),reads=w.reads.length;
    if(failure==='offline')verify.reject(new Error('offline'));else verify.resolve({status:'unavailable'});
    await flush(40);await drain();
    let s=checkShown(w,failure+' kept');assert.equal(s.status,'ready',failure+': still ready');assert.equal(s.messages,shown.messages,failure+': the rows stay');
    assert.equal(w.watches.at(-1).closed,false,failure+': the subscription stays');
    assert.equal(w.reads.length,reads,failure+': no automatic retry');
    await w.settle();s=await checkSettled(w,failure+' settled');assert.equal(s.status,'ready');
    // Manual recovery still works; an explicit denial on that read then clears.
    w.run(w.store.setActiveConversation(conv));await w.settle();checkFresh(w,failure+' re-open');
    w.forbidNextRead();w.run(w.store.setActiveConversation(conv));await w.settle();
    assertCleared(w,failure+' then denied');
    w.store.dispose();
  }
});

test('round7: a denial of a page read or an edit from before a conversation switch or a person change keeps the current history',async()=>{
  for(const change of ['switch','person'])for(const status of ['forbidden','locked']){
    const label=status+' after '+change,w=await openAt(300);
    const own=w.store.getSnapshot().messages.find(m=>m.senderId===me);
    w.run(w.store.edit({conversationId:conv,messageId:own.id,expectedRevision:own.revision,input:{body:'old edit'}}));
    w.run(w.store.loadOlder());await flush();
    const page=park(w,w.pending.find(e=>e.kind==='read'&&e.q.before)),edit=park(w,w.pending.find(e=>e.kind==='edit'));
    if(change==='switch'){w.run(w.store.setActiveConversation(other));await w.settle();}
    else{w.bind(peer);await w.settle();w.bind(me);await w.settle();}
    w.run(w.store.setActiveConversation(conv));await w.settle();
    const shown=w.store.getSnapshot();assert.equal(shown.status,'ready',label+': reopened');
    page.resolve({status});edit.resolve({status});await flush(40);await drain();
    assert.equal(w.store.getSnapshot(),shown,label+': late denials of the previous page read and edit change nothing');
    assert.equal(w.watches.at(-1).closed,false,label+': the current subscription stays');
    await checkSettled(w,label);w.store.dispose();
  }
});

// Round 8 (R8-I1): a failed read of a refresh pass stops the pass with no
// automatic retry, also when the shown range changed while it was outstanding:
// an exception, `unavailable` or any other answer that is neither a page nor an
// explicit denial. The rows and the subscription stay. A new notification, the
// user's own actions (re-open, the latest button) and a successful reply after
// a range change still read as before.
const failWith=(entry,failure)=>{if(failure==='offline')entry.reject(new Error('offline'));else entry.resolve({status:failure});};
// Each opens a held pass, then changes the shown range without asking for a pass.
const heldThenChanged={
  older:async()=>{const w=await openAt(300);w.run(w.store.loadOlder());await w.settle();const verify=await heldVerifyRead(w);await rangeChanges.older(w);return {w,verify};},
  around:async()=>{const w=await openAt(300);w.run(w.store.loadOlder());await w.settle();const verify=await heldVerifyRead(w);await rangeChanges.around(w);return {w,verify};},
  // A window with a gap: the pass reads from fixed rows; a newer page moves the range.
  newer:async()=>{
    const w=await openAt(300);w.run(w.store.loadAround(w.server[120].id));await w.settle();w.run(w.store.loadOlder());await w.settle();
    assert.equal(w.store.getSnapshot().hasNewer,true);const verify=await heldVerifyRead(w);
    w.run(w.store.loadNewer());await flush();await w.deliverWhere(e=>e.kind==='read'&&e.q.after);return {w,verify};
  }
};

test('round8: a failed refresh read after a range change keeps the rows and issues no read on its own',async()=>{
  // Every case runs; the failing ones are listed together.
  const failed=[];
  for(const failure of ['offline','unavailable','limit'])for(const [change,open] of Object.entries(heldThenChanged)){
    const label=failure+' after '+change,{w,verify}=await open();
    try{
      const shown=w.store.getSnapshot(),reads=w.reads.length;
      assert.equal(w.pending.length,0,label+': nothing else outstanding');
      failWith(verify,failure);await flush(40);await drain();
      let s=checkShown(w,label);
      assert.equal(w.reads.length,reads,label+': no read without a notification or an action');
      assert.equal(s.status,'ready',label+': still ready');assert.equal(s.messages,shown.messages,label+': the rows stay');
      assert.equal(w.watches.at(-1).closed,false,label+': the subscription stays');
      s=await checkSettled(w,label+' settled');assert.equal(w.reads.length,reads,label+': still no read once settled');
      // A new notification still re-verifies; re-opening recovers.
      w.remote.add();await w.settle();assert.ok(w.reads.length>reads,label+': a new notification reads again');checkFresh(w,label+' after the notification');
      w.run(w.store.setActiveConversation(conv));await w.settle();checkFresh(w,label+' re-open');
    }catch(error){failed.push(error.message);}
    finally{w.store.dispose();}
  }
  assert.deepEqual(failed,[]);
});

test('round8: the R8-I1 case: 100 shown rows, an older page to 150 while the pass waits, then unavailable',async()=>{
  for(const failure of ['offline','unavailable']){
    const w=await openAt(300);w.run(w.store.loadOlder());await w.settle();
    assert.equal(w.store.getSnapshot().messages.length,100);
    const verify=await heldVerifyRead(w),first=w.store.getSnapshot().messages.length;
    await rangeChanges.older(w);
    const s=w.store.getSnapshot();assert.ok(s.messages.length===150&&s.messages.length>first,failure+': the range grew to 150');
    const reads=w.reads.length;failWith(verify,failure);await flush(40);await drain();await w.settle();
    assert.equal(w.reads.length,reads,failure+': the failed read is not sent again');
    w.store.dispose();
  }
});

test('round8: after a range change, a successful reply and a notification during a failed read still re-verify',async()=>{
  // A successful reply after a range change: the pass runs again for the new range.
  for(const change of Object.keys(heldThenChanged)){
    const {w,verify}=await heldThenChanged[change](),reads=w.reads.length;
    verify.resolve(verify.compute?verify.compute():verify.value);await flush(40);await drain();
    assert.ok(w.reads.length>reads,change+': an ok reply after a range change re-runs the pass');
    await w.settle();checkFresh(w,change+' ok then re-run');await checkSettled(w,change+' ok settled');
    w.store.dispose();
  }
  // A notification that arrives while the failed read waits asks for one more pass.
  for(const failure of ['offline','unavailable']){
    const {w,verify}=await heldThenChanged.older();
    w.remote.add();await w.deliverWhere(e=>e.kind==='activity');
    const reads=w.reads.length;failWith(verify,failure);await flush(40);await drain();
    assert.ok(w.reads.length>reads,failure+': the newer notification still reads');
    await w.settle();checkFresh(w,failure+' notification during the failure');await checkSettled(w,failure+' settled');
    w.store.dispose();
  }
});

test('round8: the latest button during a pass asks for its re-read whether the pass read failed by exception or unavailable',async()=>{
  const counts={};
  for(const failure of ['offline','unavailable']){
    const w=await openAt(300);w.run(w.store.loadOlder());await w.settle();
    const verify=await heldVerifyRead(w);await rangeChanges.latest(w);
    const reads=w.reads.length;failWith(verify,failure);await flush(40);await drain();await w.settle();
    counts[failure]=w.reads.length-reads;
    checkFresh(w,failure+' latest button');await checkSettled(w,failure+' latest settled');
    w.store.dispose();
  }
  assert.equal(counts.unavailable,counts.offline,'unavailable reads the same as an exception');
  assert.ok(counts.offline<=2,'the latest button re-reads a bounded number of pages: '+counts.offline);
});

// QA follow-up: the same holds for a later read of the pass (the second older
// read of 150 shown rows, the second fixed-row read of a window with a gap) and
// for answers that carry no status at all. `missing` after a range change keeps
// its earlier handling (the pass runs again for the new range).
async function heldSecondRead(w,gap){
  w.remote.add();await w.deliverWhere(e=>e.kind==='activity');
  if(!gap){await w.deliverWhere(isLatestRead);await w.deliverWhere(e=>e.kind==='personal');}
  const kind=e=>e.kind==='read'&&(gap?e.q.from:e.q.before);
  await w.deliverWhere(kind);
  const second=w.pending.find(kind);assert.ok(second,'the pass issues a second read');return park(w,second);
}
test('round8: a failed later read of a pass after a range change issues no read either; missing still re-runs the pass',async()=>{
  const failed=[];
  for(const gap of [false,true])for(const failure of ['offline','unavailable','limit','no status']){
    const label=failure+(gap?' on the second fixed-row read':' on the second older read');
    const w=await openAt(300);
    try{
      if(gap){w.run(w.store.loadAround(w.server[120].id));await w.settle();w.run(w.store.loadOlder());await w.settle();}
      else{w.run(w.store.loadOlder());await w.settle();w.run(w.store.loadOlder());await w.settle();assert.equal(w.store.getSnapshot().messages.length,150);}
      const verify=await heldSecondRead(w,gap);
      if(gap){w.run(w.store.loadNewer());await flush();await w.deliverWhere(e=>e.kind==='read'&&e.q.after);}
      else{w.run(w.store.loadOlder());await flush();await w.deliverWhere(e=>e.kind==='read'&&e.q.before);}
      const shown=w.store.getSnapshot(),reads=w.reads.length;
      if(failure==='no status')verify.resolve(null);else failWith(verify,failure);
      await flush(40);await drain();
      const s=checkShown(w,label);
      assert.equal(w.reads.length,reads,label+': no read without a notification or an action');
      assert.equal(s.messages,shown.messages,label+': the rows stay');assert.equal(w.watches.at(-1).closed,false,label+': the subscription stays');
      await checkSettled(w,label+' settled');
      w.run(w.store.refreshLatest());await w.settle();checkFresh(w,label+' latest button');
    }catch(error){failed.push(error.message.split('\n')[0]);}
    finally{w.store.dispose();}
  }
  assert.deepEqual(failed,[]);
  // missing after a range change: unchanged handling, the pass runs again at once and settles.
  const {w,verify}=await heldThenChanged.older(),reads=w.reads.length;
  verify.resolve({status:'missing'});await flush(40);await drain();
  assert.equal(w.reads.length,reads+1,'missing after a range change re-runs the pass with one read');
  await w.settle();await checkSettled(w,'missing settled');assert.deepEqual(w.errors,[]);
  w.store.dispose();
});
