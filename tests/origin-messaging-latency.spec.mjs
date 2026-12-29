import {test, expect} from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
// Latency: the person's own new message is shown at once as a display-only
// pending row while the send is in flight, and the new-message composer shows
// the roster loaded with the conversation list without waiting for the server.
// Synthetic data on a synthetic backend (fetchImpl) only; no network.
//
// OM_LATENCY_BASELINE_DIR (optional, QA only): a folder holding the pre-change
// origin-messaging.js / origin-messaging.css / workspace-messaging-live-commands.js
// served instead of the working tree, to confirm these tests fail without the change.
const baselineDir=process.env.OM_LATENCY_BASELINE_DIR||'';
const baselineFiles=['origin-messaging.js','origin-messaging.css','workspace-messaging-live-commands.js'];

async function mount(page,{width=1366,height=900,count=5}={}){
  await page.setViewportSize({width,height});
  await page.route('**/*',r=>{
    const url=new URL(r.request().url());
    if(url.origin!=='http://127.0.0.1:4173')return r.abort('blockedbyclient');
    const name=url.pathname.replace(/^\//,'');
    if(baselineDir&&baselineFiles.includes(name))return r.fulfill({status:200,contentType:name.endsWith('.css')?'text/css; charset=utf-8':'text/javascript; charset=utf-8',body:fs.readFileSync(path.join(baselineDir,name))});
    return r.continue();
  });
  const errors=[];page.on('pageerror',e=>errors.push(String(e)));
  await page.goto('/test-harness/messaging-preview/index.html');
  await page.evaluate(async count=>{
    const {mountCloudOriginMessaging}=await import('/origin-messaging-live.js');
    const root=document.createElement('div');root.id='liveCloud';document.body.append(root);
    const roomId='live-room',personId='p_'+'1'.repeat(32),uid='synthetic-uid',peerId='p_'+'2'.repeat(32);
    const directId='dm_'+personId+'_'+peerId;
    const binding={uid,roomId,personId,displayName:'Synthetic',approved:true,active:true};
    const boardSnapshot={roomId,currentUser:'Synthetic',connectionMode:'remote-online',tasks:[],schedules:[]};
    const make=i=>({id:'msg_'+(i%2?personId:peerId)+'_q_'+i.toString(16).padStart(32,'0'),senderId:i%2?personId:peerId,createdAt:2000+i,body:'History note '+i,refs:[],replyTo:null,revision:1,attachmentIds:[],confirmationRequested:false});
    const records=Array.from({length:count},(_,i)=>make(i+1));
    const subscriptions=new Set(),history=[],sends=[],edits=[],people=[];
    const gates={send:null,history:null,people:null,edit:null};
    let marker='00000000-0000-4000-8000-000000000001',sendReply='sent',sentAt=9000;
    const hold=name=>{let resolve;gates[name]={promise:new Promise(r=>{resolve=r;}),resolve:()=>resolve()};};
    const release=name=>{const g=gates[name];gates[name]=null;g?.resolve();};
    const wait=async name=>{if(gates[name])await gates[name].promise;};
    const bindingKey='messagingAccessV1/'+roomId+'/'+uid;
    const value=path=>path==='.info/connected'?true:path==='messagingControlV1/enabled'?true:path===bindingKey?binding:
      path==='messagingV1/'+roomId+'/control/'+directId+'/members/'+personId?{active:true,joinedAt:1000,role:'member'}:
      path==='messagingV1/'+roomId+'/activity/'+directId?marker:null;
    const snapshot=path=>({val:()=>value(path)});
    const sdk={db:{},ref:(_,path)=>path,get:async path=>snapshot(path),
      onValue(path,fn){const row={path,fn};subscriptions.add(row);queueMicrotask(()=>{if(subscriptions.has(row))fn(snapshot(path));});return ()=>subscriptions.delete(row);},
      async set(){},async update(){},async runTransaction(){return {committed:false,snapshot:{val:()=>null}};},serverTimestamp:()=>({'.sv':'timestamp'})};
    const auth={getUid:()=>uid,getToken:async()=>'synthetic-token',observeAuth(fn){queueMicrotask(fn);return ()=>{};}};
    const board={readSnapshot:()=>boardSnapshot,readMemos:()=>[],canReadRecord:async()=>false,openRecord:()=>false,restoreConversation:()=>false,subscribe(fn){fn(boardSnapshot);return ()=>{};}};
    const cmp=(m,c)=>m.createdAt-c.createdAt||(m.id<c.id?-1:m.id>c.id?1:0);
    const cursorOf=m=>({id:m.id,createdAt:m.createdAt});
    const fetchImpl=async(url,options)=>{
      const {action,payload}=JSON.parse(options.body);const scope={status:'ok',roomId,personId};
      if(action==='sync')return Response.json({status:'ok',changed:false});
      if(action==='people'){people.push(Date.now());await wait('people');return Response.json({...scope,people:[{personId,displayName:'Synthetic'},{personId:peerId,displayName:'Peer'}]});}
      if(action==='directory')return Response.json({...scope,conversations:[{id:directId,kind:'direct',peerId,status:'active',role:'member',memberCount:2,joinedAt:1000,revision:1,controlUpdatedAt:1000}],invites:[],hasMore:false,nextCursor:null});
      if(action==='unread')return Response.json({...scope,conversationId:payload.conversationId,joinedAt:1000,unread:0,complete:true,muted:false,latestIncoming:null});
      if(action==='message'&&payload.command?.type==='edit'){
        const {messageId,expectedRevision,input}=payload.command,i=records.findIndex(m=>m.id===messageId);edits.push(messageId);
        await wait('edit');
        if(i<0||records[i].revision!==expectedRevision)return Response.json({status:'conflict'},{status:409});
        records[i]={...records[i],...input,revision:records[i].revision+1,editedAt:9000};
        return Response.json({status:'ok',message:structuredClone(records[i])});
      }
      if(action==='message'){
        const {requestId,input}=payload.command,id='msg_'+personId+'_'+requestId;
        sends.push({requestId,body:input.body});
        await wait('send');
        if(sendReply==='limit')return Response.json({status:'limit',retryAfter:30},{status:429});
        if(sendReply==='conflict')return Response.json({status:'conflict'},{status:409});
        if(sendReply==='unavailable')return Response.json({status:'unavailable'},{status:503});
        if(!records.some(m=>m.id===id))records.push({id,senderId:personId,createdAt:++sentAt,body:input.body,refs:input.refs??[],replyTo:input.replyTo??null,revision:1,attachmentIds:input.attachmentIds??[],confirmationRequested:Boolean(input.confirmationRequested)});
        return Response.json({status:'sent',id});
      }
      if(action==='history'){
        history.push(payload);await wait('history');
        if(payload.from||payload.after){const start=payload.from??payload.after,next=records.filter(m=>payload.from?cmp(m,start)>=0:cmp(m,start)>0).slice(0,payload.limit+1),list=next.slice(0,payload.limit);
          return Response.json({status:'ok',joinedAt:1000,messages:list,hasNewer:next.length>payload.limit,newerCursor:next.length>payload.limit?cursorOf(list.at(-1)):null});}
        const list=records.filter(m=>!payload.before||cmp(m,payload.before)<0).slice(-payload.limit);
        return Response.json({status:'ok',joinedAt:1000,messages:list,hasMore:list.length===payload.limit,nextCursor:list.length===payload.limit?cursorOf(list[0]):null});
      }
      throw Error('Unexpected request '+action);
    };
    const handle=mountCloudOriginMessaging({root,endpoint:'https://example.invalid/messaging',sdk,auth,board,fetchImpl,keepNotificationSession:true});
    window.__lat={handle,records,sends,edits,history,people,hold,release,reply(v){sendReply=v;},
      idOf:i=>records[i-1].id,sentId:n=>'msg_'+personId+'_'+sends[n].requestId};
  },count);
  const root=page.locator('#liveCloud');
  await expect.poll(()=>page.evaluate(()=>window.__lat.handle.getSnapshot().status)).toBe('bound');
  await root.getByRole('button',{name:/Peer/}).first().click();
  await expect(root.locator('.om-message:not(.om-pending)').last()).toContainText('History note '+count);
  return {root,errors};
}
const pending=root=>root.locator('.om-timeline .om-pending');
const send=async(root,text)=>{await root.locator('#om-body').fill(text);await root.locator('[data-om="send"]').click();};

for(const [width,height] of [[1366,900],[390,844]]){
  test('a new message shows a pending row at once and is replaced, not duplicated, by the stored one '+width,async({page},testInfo)=>{
    const {root,errors}=await mount(page,{width,height,count:40});
    const text='Latency check '+width;
    await page.evaluate(()=>{window.__lat.hold('send');});
    await send(root,text);
    // Shown while the send request is still unanswered.
    await expect(pending(root)).toHaveCount(1,{timeout:1500});
    expect(await page.evaluate(()=>window.__lat.sends.length)).toBe(1);
    await expect(pending(root)).toContainText(text);
    await expect(pending(root)).toContainText('送信中…');
    await expect(pending(root)).toHaveAttribute('aria-busy','true');
    // It is the last row and scrolled into the visible timeline.
    expect(await root.locator('.om-timeline').evaluate(t=>{const rows=t.querySelectorAll('article.om-message');return rows[rows.length-1].classList.contains('om-pending');})).toBe(true);
    const box=await root.locator('.om-timeline').evaluate(t=>{const p=t.querySelector('.om-pending').getBoundingClientRect(),f=t.getBoundingClientRect();return {top:p.top-f.top,bottom:f.bottom-p.bottom,frame:f.height};});
    console.log('PENDING_BOX '+width+' '+JSON.stringify(box));
    expect(box.top).toBeGreaterThanOrEqual(-1);expect(box.bottom).toBeGreaterThanOrEqual(-1);
    expect(await page.locator('html').evaluate(e=>e.scrollWidth<=innerWidth)).toBe(true);
    await page.screenshot({path:testInfo.outputPath('pending-'+width+'.png')});
    // Send answered; the history refresh is held: the row says it is sent and updating.
    await page.evaluate(()=>{window.__lat.hold('history');window.__lat.release('send');});
    await expect(pending(root)).toContainText('送信済み・表示を更新中…');
    await expect(pending(root)).toHaveCount(1);
    await page.screenshot({path:testInfo.outputPath('pending-sent-'+width+'.png')});
    await page.evaluate(()=>window.__lat.release('history'));
    const id=await page.evaluate(()=>window.__lat.sentId(0));
    await expect(root.locator('.om-message[data-message-id="'+id+'"]')).toContainText(text);
    await expect(pending(root)).toHaveCount(0);
    await expect(root.locator('.om-timeline .om-message').filter({hasText:text})).toHaveCount(1);
    await page.waitForTimeout(300);
    await expect(root.locator('.om-timeline .om-message').filter({hasText:text})).toHaveCount(1);
    await expect(root.locator('#om-body')).toHaveText('');
    expect(errors).toEqual([]);
  });
}

for(const [reply,message] of [['limit','送信回数の上限に達しました'],['conflict','送信内容または更新の競合を確認してください。'],['unavailable','送信結果を確認できません。入力内容を保持しています。']]){
  test('a failed send ('+reply+') removes the pending row and keeps the draft',async({page})=>{
    const {root,errors}=await mount(page);
    const text='Will fail with '+reply;
    await page.evaluate(r=>{window.__lat.reply(r);window.__lat.hold('send');},reply);
    await send(root,text);
    await expect(pending(root)).toHaveCount(1,{timeout:1500});
    await page.evaluate(()=>window.__lat.release('send'));
    await expect(root.getByText(message)).toBeVisible();
    await expect(pending(root)).toHaveCount(0);
    await expect(root.locator('.om-timeline .om-message').filter({hasText:text})).toHaveCount(0);
    await expect(root.locator('#om-body')).toHaveText(text);
    expect(errors).toEqual([]);
  });
}

test('editing an existing message never shows a pending row',async({page})=>{
  const {root,errors}=await mount(page);
  const id=await page.evaluate(()=>window.__lat.idOf(5));
  const row=root.locator('.om-message[data-message-id="'+id+'"]');
  await page.evaluate(()=>window.__lat.hold('edit'));
  await row.hover();
  await row.locator('.om-message-body').click({button:'right'});
  await page.getByRole('group',{name:'メッセージの操作',exact:true}).getByRole('button',{name:'編集',exact:true}).click();
  await root.locator('#om-body').fill('Edited without a pending row');
  await root.locator('[data-om="send"]').click();
  await expect.poll(()=>page.evaluate(()=>window.__lat.edits.length)).toBe(1);
  await page.waitForTimeout(300);
  await expect(pending(root)).toHaveCount(0);
  await page.evaluate(()=>window.__lat.release('edit'));
  await expect(row).toContainText('Edited without a pending row');
  await expect(pending(root)).toHaveCount(0);
  await expect(root.locator('.om-timeline .om-message').filter({hasText:'Edited without a pending row'})).toHaveCount(1);
  expect(await page.evaluate(()=>window.__lat.sends.length)).toBe(0);
  expect(errors).toEqual([]);
});

test('no pending row is shown while searching; it is shown again when the search closes',async({page})=>{
  const {root}=await mount(page);
  await root.getByRole('button',{name:'検索',exact:true}).click();
  await root.locator('#om-message-search').fill('History note');
  await page.evaluate(()=>window.__lat.hold('send'));
  await send(root,'Sent while searching');
  await expect.poll(()=>page.evaluate(()=>window.__lat.sends.length)).toBe(1);
  await page.waitForTimeout(200);
  await expect(pending(root)).toHaveCount(0);
  await root.locator('#om-message-search').fill('');
  await expect(pending(root)).toHaveCount(1);
  await page.evaluate(()=>window.__lat.release('send'));
  await expect(root.locator('.om-timeline .om-message').filter({hasText:'Sent while searching'})).toHaveCount(1);
  await expect(pending(root)).toHaveCount(0);
});

test('the new-message composer lists people at once from the loaded roster while a people request would be slow',async({page})=>{
  const {root,errors}=await mount(page);
  const before=await page.evaluate(()=>window.__lat.people.length);
  expect(before).toBeGreaterThanOrEqual(1);
  // Any further people request is held for the rest of the test.
  await page.evaluate(()=>window.__lat.hold('people'));
  await root.locator('[data-om="new"]').click();
  const dialog=page.getByRole('dialog');
  await expect(dialog.getByRole('radio',{name:'Peer'})).toBeVisible({timeout:1500});
  await expect(dialog.getByRole('radio',{name:'Synthetic'})).toHaveCount(0);
  expect(await page.evaluate(()=>window.__lat.people.length)).toBe(before);
  await page.evaluate(()=>window.__lat.release('people'));
  expect(errors).toEqual([]);
});
