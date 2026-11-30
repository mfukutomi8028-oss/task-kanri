import test from 'node:test';
import assert from 'node:assert/strict';
import {createMessagingStore} from '../workspace-messaging-store.js';
import {createFirebaseMessagingActivityTransport} from '../workspace-messaging-activity.js';

const roomId='roomA',personId='p_'+'a'.repeat(32),peer='p_'+'b'.repeat(32),conversationId='dm_'+personId+'_'+peer,other='self_'+personId;
const actor={status:'bound',roomId,personId};
const marker='00000000-0000-4000-8000-000000000001',nextMarker='00000000-0000-4000-8000-000000000002';
const root='messagingV1/'+roomId,memberPath=root+'/control/'+conversationId+'/members/'+personId,signalPath=root+'/activity/'+conversationId,personalPath=root+'/personal/'+personId+'/'+conversationId+'/1000';
const message=i=>({id:'msg_'+peer+'_q_'+i.toString(16).padStart(32,'0'),senderId:peer,createdAt:1000+i,revision:1,body:'test '+i,refs:[],replyTo:null,attachmentIds:[],confirmationRequested:false});
const cursor=m=>({id:m.id,createdAt:m.createdAt});
const defaults={favorite:false,muted:false,archived:false,pinned:false};
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function deferred(){let resolve;const promise=new Promise(r=>{resolve=r});return {promise,resolve};}
function fixture(){
  let identity=actor,listener,records=[message(1)],prefs={...defaults},readCursor=null,hook=null;
  const watches=new Map(),histories=[],personalReads=[],reasons=[];
  const session={getSnapshot:()=>identity,subscribe(fn){listener=fn;fn(identity);return ()=>{listener=null;};}};
  const activity=createFirebaseMessagingActivityTransport({db:{},session,ref:(_db,path)=>path,onValue(path,onData,onError){const watch={onData,onError};watches.set(path,watch);return ()=>{if(watches.get(path)===watch)watches.delete(path);};}});
  const store=createMessagingStore({session,transport:{
    async readHistory(q){histories.push(q);return {status:'ok',joinedAt:1000,messages:q.conversationId===conversationId?structuredClone(records):[],hasMore:false,nextCursor:null};},
    readPersonalState:async q=>{personalReads.push(q);if(hook)return hook(q);return {status:'ok',preferences:{...prefs},cursor:readCursor};},
    observeActivity(target,onChange,onError){return activity.observeActivity(target,reason=>{reasons.push(reason);onChange(reason);},onError);},
    async markRead(q){return {status:'ok',cursor:q.cursor};},async send(){return {status:'conflict'};},async edit(){return {status:'conflict'};},async remove(){return {status:'conflict'};}
  }});
  function emit(path,value){const watch=watches.get(path);assert.ok(watch,path);watch.onData({val:()=>value});}
  return {store,watches,histories,personalReads,reasons,emit,
    setCursor(value){readCursor=value;emit(personalPath+'/readCursor',value);},
    setPrefs(value){prefs={...defaults,...value};emit(personalPath+'/preferences',prefs);},
    append(){records.push(message(records.length+1));},
    hook(fn){hook=fn;},getPersonal(){return {status:'ok',preferences:{...prefs},cursor:readCursor};},
    setIdentity(next){identity=next;listener?.(next);},
    async open(){await store.setActiveConversation(conversationId);emit(memberPath,{active:true,joinedAt:1000});emit(signalPath,marker);emit(personalPath+'/readCursor',null);emit(personalPath+'/preferences',null);await tick();assert.equal(store.getSnapshot().status,'ready');},
    dispose(){store.dispose();}
  };
}

test('personal-only updates advance read cursor and preferences without reloading message history',async()=>{
  const f=fixture();try{await f.open();const before=f.histories.length,reads=f.personalReads.length,rows=f.store.getSnapshot().messages;
    f.setCursor(cursor(message(1)));f.setPrefs({favorite:true});await tick();
    assert.equal(f.histories.length,before,'personal-only update must not call history');assert.equal(f.personalReads.length,reads+1);
    assert.deepEqual(f.store.getSnapshot().readCursor,cursor(message(1)));assert.equal(f.store.getSnapshot().preferences.favorite,true);assert.equal(f.store.getSnapshot().messages,rows);
    assert.equal(f.reasons.at(-1),'personal');
  }finally{f.dispose();}
});
test('initial observer snapshots conservatively revalidate history; a subsequent signal still loads new messages',async()=>{
  const f=fixture();try{await f.open();assert.equal(f.reasons[0],'history');const before=f.histories.length;
    f.append();f.emit(signalPath,nextMarker);await tick();assert.equal(f.reasons.at(-1),'history');assert.equal(f.histories.length,before+1);assert.equal(f.store.getSnapshot().messages.at(-1).body,'test 2');
  }finally{f.dispose();}
});
test('mixed personal and history signals in one burst keep the full verification',async()=>{
  const f=fixture();try{await f.open();const before=f.histories.length;f.setPrefs({muted:true});f.append();f.emit(signalPath,nextMarker);await tick();
    assert.equal(f.reasons.at(-1),'history');assert.equal(f.histories.length,before+1);assert.equal(f.store.getSnapshot().messages.length,2);assert.equal(f.store.getSnapshot().preferences.muted,true);
  }finally{f.dispose();}
});
test('denied personal-only read immediately locks and purges the visible history',async()=>{
  const f=fixture();try{await f.open();const before=f.histories.length;f.hook(async()=>({status:'forbidden'}));f.setPrefs({pinned:true});await tick();
    assert.equal(f.histories.length,before);assert.equal(f.store.getSnapshot().status,'forbidden');assert.deepEqual(f.store.getSnapshot().messages,[]);assert.equal(f.watches.size,0);
  }finally{f.dispose();}
});
test('unavailable personal-only read falls back to one full verification',async()=>{
  const f=fixture();try{await f.open();const before=f.histories.length,reads=f.personalReads.length;let count=0;f.hook(async()=>++count===1?{status:'unavailable'}:f.getPersonal());
    f.setPrefs({favorite:true});await tick();assert.equal(f.histories.length,before+1);assert.equal(f.personalReads.length,reads+2);assert.equal(f.store.getSnapshot().preferences.favorite,true);
  }finally{f.dispose();}
});
test('a new message signal during the personal read is not swallowed',async()=>{
  const f=fixture();try{await f.open();const before=f.histories.length;const gate=deferred();let count=0;f.hook(async()=>++count===1?gate.promise:f.getPersonal());
    f.setPrefs({favorite:true});await tick();f.append();f.emit(signalPath,nextMarker);await tick();gate.resolve(f.getPersonal());await tick();
    assert.equal(f.histories.length,before+1);assert.equal(f.store.getSnapshot().messages.at(-1).body,'test 2');assert.equal(f.store.getSnapshot().preferences.favorite,true);
  }finally{f.dispose();}
});
test('a late personal-only reply cannot reintroduce old state after switching conversations',async()=>{
  const f=fixture();try{await f.open();const gate=deferred();let count=0;f.hook(async()=>++count===1?gate.promise:{status:'ok',preferences:{...defaults},cursor:null});
    f.setPrefs({favorite:true});await tick();await f.store.setActiveConversation(other);gate.resolve({status:'ok',preferences:{...defaults,favorite:true},cursor:cursor(message(1))});await tick();
    assert.equal(f.store.getSnapshot().conversationId,other);assert.equal(f.store.getSnapshot().preferences.favorite,false);assert.equal(f.store.getSnapshot().readCursor,null);assert.deepEqual(f.store.getSnapshot().messages,[]);
  }finally{f.dispose();}
});
test('membership loss during a personal-only read locks and discards the late successful reply',async()=>{
  const f=fixture();try{await f.open();const gate=deferred();f.hook(async()=>gate.promise);f.setPrefs({muted:true});await tick();f.emit(memberPath,{active:false,joinedAt:1000});gate.resolve(f.getPersonal());await tick();
    assert.equal(f.store.getSnapshot().status,'forbidden');assert.deepEqual(f.store.getSnapshot().messages,[]);assert.equal(f.store.getSnapshot().preferences,null);assert.equal(f.watches.size,0);
  }finally{f.dispose();}
});
test('a personal refresh cannot regress an already committed read cursor',async()=>{
  const f=fixture();try{await f.open();f.append();f.emit(signalPath,nextMarker);await tick();const newer=cursor(message(2));assert.equal((await f.store.markRead({conversationId,cursor:newer,visible:true})).status,'ok');
    const before=f.histories.length;f.setCursor(cursor(message(1)));await tick();assert.equal(f.histories.length,before);assert.deepEqual(f.store.getSnapshot().readCursor,newer);
  }finally{f.dispose();}
});
test('separately arriving initial snapshots and a fresh subscription after identity loss remain conservative',async()=>{
  const f=fixture();try{await f.store.setActiveConversation(conversationId);f.emit(memberPath,{active:true,joinedAt:1000});await tick();
    for(const [path,value] of [[personalPath+'/readCursor',null],[signalPath,marker],[personalPath+'/preferences',null]]){f.emit(path,value);await tick();assert.equal(f.reasons.at(-1),'history');}
    let before=f.histories.length;f.setPrefs({favorite:true});await tick();assert.equal(f.histories.length,before);
    f.setIdentity({status:'locked'});assert.deepEqual(f.store.getSnapshot().messages,[]);assert.equal(f.watches.size,0);
    f.setIdentity(actor);await f.store.setActiveConversation(conversationId);f.emit(memberPath,{active:true,joinedAt:1000});f.emit(signalPath,marker);f.emit(personalPath+'/readCursor',null);f.emit(personalPath+'/preferences',{favorite:true});await tick();
    assert.equal(f.reasons.at(-1),'history');before=f.histories.length;f.setPrefs({muted:true});await tick();assert.equal(f.histories.length,before);assert.equal(f.store.getSnapshot().preferences.muted,true);
  }finally{f.dispose();}
});
test('a failed full fallback stops rather than creating a history retry loop',async()=>{
  const f=fixture();try{await f.open();const before=f.histories.length,reads=f.personalReads.length;f.hook(async()=>({status:'unavailable'}));f.setPrefs({favorite:true});await tick();await tick();
    assert.equal(f.histories.length,before+1);assert.equal(f.personalReads.length,reads+2);assert.equal(f.store.getSnapshot().status,'ready');assert.equal(f.store.getSnapshot().error,'unavailable');
  }finally{f.dispose();}
});
test('manual history refresh wins over a stale personal-only reply',async()=>{
  const f=fixture();try{await f.open();const gate=deferred();let count=0;f.hook(async()=>++count===1?gate.promise:f.getPersonal());f.setPrefs({favorite:true});await tick();
    f.setPrefs({favorite:false,muted:true});await f.store.refreshLatest();gate.resolve({status:'ok',preferences:{...defaults,favorite:true},cursor:null});await tick();
    assert.equal(f.store.getSnapshot().preferences.favorite,false);assert.equal(f.store.getSnapshot().preferences.muted,true);assert.equal(f.store.getSnapshot().status,'ready');
  }finally{f.dispose();}
});
