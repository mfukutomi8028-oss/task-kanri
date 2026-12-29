import {test,expect} from '@playwright/test';

// Real Origin host, session, unread synchronization, view and inbox; only
// Firebase and the authenticated Edge transport are synthetic.
test('restored device receives unread messages before its first dialog open',async({page})=>{
 test.setTimeout(90000);
 await page.setViewportSize({width:1366,height:900});
 const endpoint='https://abcdefghijklmnopqrst.supabase.co/functions/v1/workboard-messaging',room='origin-message-receive-v679';
 await page.route('**/*',route=>new URL(route.request().url()).origin==='http://127.0.0.1:4173'?route.continue():route.abort('blockedbyclient'));
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(({endpoint,room})=>{
  Object.defineProperty(window,'firebaseConfig',{configurable:true,get(){return null;},set(){}});
  Object.defineProperty(window,'WORK_BOARD_MESSAGING',{configurable:true,get(){return Object.freeze({enabled:true,endpoint,attachmentsEnabled:true});},set(){}});
  localStorage.setItem('systemTaskUser','Synthetic Receiver');
  localStorage.setItem('systemTaskRoomId',room);
  localStorage.setItem('system-task-users:'+room,JSON.stringify(['Synthetic Receiver','Synthetic Peer']));
  localStorage.setItem('workBoardFallbackDisplay','classic');
 },{endpoint,room});
 await page.goto('/?room='+room,{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>window.WORK_BOARD_ASSETS_READY===true,undefined,{timeout:30000});
 await page.evaluate(endpoint=>{
  const base=window.WorkBoardPaletteBridge,roomId=base.readSnapshot().roomId,name=base.readSnapshot().currentUser;
  const personId='p_'+'a'.repeat(32),peerId='p_'+'b'.repeat(32),uid='synthetic-receiver',id='dm_'+personId+'_'+peerId;
  const memberPath='messagingV1/'+roomId+'/control/'+id+'/members/'+personId;
  const activityPath='messagingV1/'+roomId+'/activity/'+id;
  const cursorPath='messagingV1/'+roomId+'/personal/'+personId+'/'+id+'/1000/readCursor';
  const bindingPath='messagingAccessV1/'+roomId+'/'+uid;
  let enabled=true,approved=true,cursor=null,serial=0;
  const messages=[],calls=[],watchers=new Map();
  const token=()=> '00000000-0000-4000-8000-'+String(serial).padStart(12,'0');
  const value=path=>path==='.info/connected'?true:path==='messagingControlV1/enabled'?enabled:
   path===bindingPath?{uid,roomId,personId,displayName:name,approved,active:true}:
   path===memberPath?{active:true,joinedAt:1000,role:'member'}:path===activityPath?token():path===cursorPath?cursor:null;
  const snap=path=>({val:()=>value(path)});
  const signal=path=>{for(const cb of [...(watchers.get(path)??[])])cb(snap(path));};
  const sdk={db:{},ref:(_,path)=>path,get:async path=>snap(path),onValue(path,cb){const set=watchers.get(path)??new Set();watchers.set(path,set);set.add(cb);queueMicrotask(()=>{if(set.has(cb))cb(snap(path));});return ()=>set.delete(cb);},
   async set(){throw Error('Unexpected write');},async update(){throw Error('Unexpected write');},
   async runTransaction(path,update){if(path!==cursorPath||!approved||!enabled)throw Error('Unexpected transaction');const next=update(cursor);if(next?.id!==cursor?.id||next?.createdAt!==cursor?.createdAt){cursor=next;queueMicrotask(()=>signal(path));}return {committed:true,snapshot:snap(path)};},
   serverTimestamp:()=>({'.sv':'timestamp'})};
  const user={uid,getIdToken:async()=> 'synthetic-token'};
  const auth={currentUser:user,authStateReady:async()=>{}};
  let connections=0,signIns=0;
  window.WorkBoardPaletteBridge={...base,readSnapshot:()=>({...base.readSnapshot(),connectionMode:'remote-online'}),subscribe:fn=>base.subscribe(s=>fn({...s,connectionMode:'remote-online'})),
   async getMessagingConnection(){connections++;return {app:{},sdk,authSdk:{getAuth:()=>auth,signInAnonymously(){signIns++;throw Error('Unexpected account creation');},onAuthStateChanged(_a,fn){queueMicrotask(()=>fn(user));return ()=>{};}}};}};
  const fetch=window.fetch;
  window.fetch=async(url,options)=>{
   if(url!==endpoint)return fetch.call(window,url,options);
   const {action,payload,expectedPersonId}=JSON.parse(options.body);
   if(payload.roomId!==roomId||expectedPersonId!==personId||options.headers.Authorization!=='Bearer synthetic-token'||!approved||!enabled)throw Error('Invalid scope');
   calls.push(action);const scope={status:'ok',roomId,personId};
   if(action==='sync')return Response.json({status:'ok',changed:false});
   if(action==='people')return Response.json({...scope,people:[{personId,displayName:name},{personId:peerId,displayName:'Synthetic Peer'}]});
   if(action==='directory')return Response.json({...scope,conversations:[{id,kind:'direct',peerId,status:'active',role:'member',memberCount:2,joinedAt:1000,revision:1,controlUpdatedAt:1000,preferences:{favorite:false,muted:false,pinned:false,archived:false}}],invites:[],hasMore:false,nextCursor:null});
   if(payload.conversationId!==id)throw Error('Invalid conversation');
   if(action==='unread'){
    const unread=messages.filter(m=>m.createdAt>(cursor?.createdAt??1000));
    const latest=messages.at(-1);
    return Response.json({...scope,conversationId:id,joinedAt:1000,unread:unread.length,complete:true,muted:false,latestIncoming:latest?{id:latest.id,createdAt:latest.createdAt}:null});
   }
   if(action==='history')return Response.json({status:'ok',joinedAt:1000,messages,nextCursor:null,hasMore:false});
   throw Error('Unexpected action '+action);
  };
  window.__receiveTest={
   calls,stats:()=>({connections,signIns}),
   incoming(){serial++;messages.push({id:'msg_'+peerId+'_q_'+String(serial).padStart(32,'0'),senderId:peerId,createdAt:2000+serial,revision:1,body:'Synthetic message '+serial,refs:[],replyTo:null,attachmentIds:[],confirmationRequested:false});signal(activityPath);},
   stop(){enabled=false;signal('messagingControlV1/enabled');},
   revoke(){approved=false;signal(bindingPath);}
  };
 },endpoint);
 await page.locator('[data-wb-display-choice="modern"]').evaluate(el=>el.click());
 const root=page.locator('#modernOriginRoot'),trigger=root.locator('.origin-message-trigger'),badge=root.locator('.origin-message-badge'),dialog=root.locator('dialog.origin-message-host');
 await expect(trigger).toHaveAttribute('aria-label',/未読 0件/);
 await expect(dialog).not.toHaveAttribute('open','');
 expect(await page.evaluate(()=>window.__receiveTest.stats())).toEqual({connections:1,signIns:0});
 expect(await page.evaluate(()=>window.__receiveTest.calls.includes('history'))).toBe(false);
 await page.evaluate(()=>window.__receiveTest.incoming());
 await expect(badge).toHaveText('1');
 await expect(root.locator('#originInboxBadge')).toHaveText('1');
 await expect(dialog).not.toHaveAttribute('open','');
 const requests=()=>page.evaluate(()=>window.__receiveTest.calls.filter(a=>a==='directory'||a==='people').length);
 const before=await requests();
 await root.locator('#originInboxButton').click();
 const inbox=root.locator('#originInboxDialog');
 const row=inbox.locator('[data-inbox-id="messaging:unread-summary"]');
 await expect(row).toContainText('未読メッセージ 1件');
 await expect(row.getByRole('button',{name:'既読にする',exact:true})).toHaveCount(0);
 await expect(inbox.locator('[data-action="origin-inbox-read-all"]')).toBeDisabled();
 await row.getByRole('button',{name:'メッセージを開く',exact:true}).click();
 await expect(dialog).toHaveAttribute('open','');
 const peer=dialog.getByRole('button',{name:'Synthetic Peer',exact:true});
 await expect(peer).toBeVisible();
 await expect(dialog.getByText('会話を開始する',{exact:true})).toHaveCount(0);
 expect(await requests()).toBe(before);
 expect(await page.evaluate(()=>window.__receiveTest.calls.includes('history'))).toBe(false);
 await peer.click();
 await expect(dialog.getByText('Synthetic message 1',{exact:true})).toBeVisible();
 await expect(trigger).toHaveAttribute('aria-label',/未読 0件/);
 await expect(badge).toBeHidden();
 await expect(root.locator('#originInboxBadge')).toBeHidden();
 await dialog.getByRole('button',{name:'メッセージを閉じる',exact:true}).click();
 await page.evaluate(()=>window.__receiveTest.incoming());
 await expect(badge).toHaveText('1');
 await page.evaluate(()=>window.__receiveTest.revoke());
 await expect(badge).toBeHidden();
 await expect(root.locator('#originInboxBadge')).toBeHidden();
 await root.locator('#originInboxButton').click();
 await expect(row).toHaveCount(0);
 expect(errors).toEqual([]);
});
