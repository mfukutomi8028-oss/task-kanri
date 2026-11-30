import {test,expect} from '@playwright/test';

// Real entry + cloud composition. Only Firebase and HTTP are synthetic; no
// production credentials, board data, identity issuance or writes are used.
for(const width of [1366,390,320])test(`approval information follows locked auth and connection changes at ${width}px`,async({page})=>{
  await page.setViewportSize({width,height:900});
  const errors=[];page.on('pageerror',e=>errors.push(String(e)));
  await page.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:4173'?r.continue():r.abort('blockedbyclient'));
  await page.goto('/test-harness/messaging-preview/index.html');
  await page.evaluate(async()=>{
    const {installOriginMessagingEntry}=await import('/origin-messaging-entry.js');
    const {mountCloudOriginMessaging}=await import('/origin-messaging-live.js');
    const host=document.createElement('div');host.id='approval-test';document.body.prepend(host);
    const root=host.attachShadow({mode:'open'}),anchor=document.createElement('button');root.append(anchor);
    const watches=new Set(),authWatches=new Set(),boardWatches=new Set(),reads=[],writes=[],requests=[];
    let uid='existing-uid',online=false,enabled=false,handle,signIns=0;
    const boardSnapshot={roomId:'approval-room',currentUser:'Synthetic',connectionMode:'remote-online'};
    const value=path=>path==='.info/connected'?online:path==='messagingControlV1/enabled'?enabled:null;
    const snap=path=>({val:()=>value(path)});
    const emit=path=>{for(const row of [...watches])if(row.path===path)row.fn(snap(path));};
    const sdk={db:{},ref:(_,p)=>p,get:async p=>{reads.push(p);return snap(p);},
      onValue(path,fn,error){const row={path,fn,error};watches.add(row);queueMicrotask(()=>{if(watches.has(row))fn(snap(path));});return ()=>watches.delete(row);},
      set:async(...args)=>{writes.push(args);throw Error('Unexpected write');},update:async(...args)=>{writes.push(args);throw Error('Unexpected write');},runTransaction:async(...args)=>{writes.push(args);throw Error('Unexpected write');},serverTimestamp:()=>({'.sv':'timestamp'})};
    const auth={currentUser:{uid,getIdToken:async()=> 'synthetic-token'},authStateReady:async()=>{}};
    const authSdk={getAuth:()=>auth,signInAnonymously:async()=>{signIns++;throw Error('Existing identity must be restored');},onAuthStateChanged(_,fn){authWatches.add(fn);queueMicrotask(()=>{if(authWatches.has(fn))fn(auth.currentUser);});return ()=>authWatches.delete(fn);}};
    const board={readSnapshot:()=>boardSnapshot,readMemos:()=>[],canReadRecord:async()=>false,openRecord:()=>false,subscribe(fn){boardWatches.add(fn);fn(boardSnapshot);return ()=>boardWatches.delete(fn);}};
    const entry=installOriginMessagingEntry({root,anchor,board,readConfig:()=>({enabled:true,endpoint:'https://abcdefghijklmnopqrst.supabase.co/functions/v1/workboard-messaging'}),cssUrl:'/origin-messaging.css',connect:async()=>({app:{},sdk,authSdk}),mountCloud(options){handle=mountCloudOriginMessaging({...options,fetchImpl:async(...args)=>{requests.push(args);throw Error('No unapproved requests');}});return handle;}});
    window.__approval={entry,stats:()=>({reads,writes,requests,signIns,watches:watches.size,authWatches:authWatches.size,status:handle.getSnapshot().status,request:handle.getApprovalRequest()}),
      connect(v){online=v;emit('.info/connected');},control(v){enabled=v;emit('messagingControlV1/enabled');},
      auth(v){uid=v;auth.currentUser=v?{uid:v,getIdToken:async()=> 'synthetic-token'}:null;for(const fn of [...authWatches])fn(auth.currentUser);},
      connectionError(){for(const row of [...watches])if(row.path==='.info/connected')row.error(Error('offline'));},
      context(v){Object.assign(boardSnapshot,v);for(const fn of [...boardWatches])fn(boardSnapshot);}};
  });
  const host=page.locator('#approval-test'),approval=host.locator('.origin-message-approval'),text=host.getByLabel('管理者へ伝える端末承認情報');
  await host.getByRole('button',{name:'メッセージを開く'}).click();
  await expect(host.locator('.origin-message-host-notice')).toHaveText('メッセージ機能を停止中です。');
  await expect(approval).toBeHidden();
  await page.evaluate(()=>window.__approval.connect(true));
  await expect(approval).toBeVisible();
  await approval.locator('summary').click();
  await expect(text).toHaveValue('ルーム: approval-room\n利用者: Synthetic\n端末ID: existing-uid');
  expect(await page.evaluate(()=>window.__approval.stats().status)).toBe('locked');
  expect(await page.evaluate(()=>window.__approval.stats().reads)).toEqual([]);
  await page.evaluate(()=>window.__approval.auth('replacement-uid'));
  await expect(text).toHaveValue(/端末ID: replacement-uid$/);
  await page.evaluate(()=>window.__approval.auth(null));
  await expect(approval).toBeHidden();await expect(text).toHaveValue('');
  await page.evaluate(()=>window.__approval.auth('existing-uid'));
  await expect(approval).toBeVisible();
  await approval.locator('summary').click();await expect(text).toHaveValue(/端末ID: existing-uid$/);
  await page.evaluate(()=>window.__approval.control(true));
  await expect(host.locator('.origin-message-host-notice')).toContainText('未承認');
  await expect(text).toHaveValue(/端末ID: existing-uid$/);
  await page.evaluate(()=>window.__approval.control(false));
  await expect(host.locator('.origin-message-host-notice')).toContainText('停止中');
  await expect(approval).toBeVisible();
  await page.evaluate(()=>window.__approval.connectionError());
  await expect(approval).toBeHidden();await expect(text).toHaveValue('');
  await page.evaluate(()=>window.__approval.connect(true));
  await expect(approval).toBeVisible();
  await approval.locator('summary').click();
  expect(await text.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
  expect(await host.locator('.origin-message-host').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
  const stats=await page.evaluate(()=>window.__approval.stats());
  expect(stats.signIns).toBe(0);expect(stats.writes).toEqual([]);expect(stats.requests).toEqual([]);
  expect(stats.reads.every(p=>p==='messagingAccessV1/approval-room/existing-uid')).toBe(true);
  await expect(host.locator('#om-body')).toBeHidden();
  await page.evaluate(()=>window.__approval.context({currentUser:'Other'}));
  await expect(host.locator('.origin-message-host')).toBeHidden();await expect(text).toHaveValue('');
  expect(await page.evaluate(()=>window.__approval.stats().watches)).toBe(0);
  expect(await page.evaluate(()=>window.__approval.stats().authWatches)).toBe(0);
  expect(errors).toEqual([]);
});
