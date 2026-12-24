// Full rehearsal of the cutover runbook on the isolated demo emulators, with
// the real operator CLIs, the composed candidate Rules and the visible board.
// Synthetic data only. Never run against a live project.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {requireNativeLoginPreviewEnvironment,startNativeLoginPreviewServer} from './native-login-preview-server-v1.mjs';
import {legacyFixtureNames as names,legacyFixturePeople as people,legacyRoomSnapshot} from './native-login-legacy-room-fixture-v1.mjs';
import {composeFormalMessagingRules} from '../security/compose-formal-messaging-rules.mjs';
import {createFirebaseMessagingDeviceAdmin} from '../security/messaging-device-admin.mjs';
import {snapshotBranches} from '../security/native-login-backup-verify-v1.mjs';

requireNativeLoginPreviewEnvironment();
const project='demo-task-kanri-native-login',roomId='test-native-login-preview-v1';
const uid='demo-editor',peerUid='demo-colleague',email='editor@example.invalid',password='DemoOnly-Editor!1';
const root=fileURLToPath(new URL('..',import.meta.url));
const candidate=name=>JSON.parse(readFileSync(new URL('../security/database.rules.'+name+'.candidate.json',import.meta.url),'utf8'));

test('a room of the published board moves to formal login, is restored from its backup and stays usable',{timeout:240000},async()=>{
 const {initializeApp,deleteApp}=await import('firebase-admin/app');
 const {getAuth}=await import('firebase-admin/auth');
 const {getDatabase}=await import('firebase-admin/database');
 const {chromium,expect}=await import('@playwright/test');
 const {initializeTestEnvironment,assertFails,assertSucceeds}=await import('@firebase/rules-unit-testing');
 const {ref,get,set}=await import('firebase/database');
 const executablePath=process.env.TASK_KANRI_TEST_CHROMIUM_EXECUTABLE,sdkDir=process.env.TASK_KANRI_TEST_PINNED_SDK_DIR;
 const sdkFiles=new Set(['firebase-app.js','firebase-auth.js','firebase-database.js']);
 const app=initializeApp({projectId:project,databaseURL:'http://127.0.0.1:9017/?ns='+project},'native-login-migration-rehearsal');
 const auth=getAuth(app),db=getDatabase(app),dir=mkdtempSync(join(tmpdir(),'native-login-rehearsal-'));
 const file=name=>join(dir,name+'.json'),load=name=>JSON.parse(readFileSync(file(name),'utf8'));
 const clear=()=>db.ref().update(Object.fromEntries(Object.values(snapshotBranches).map(path=>[path+'/'+roomId,null])));
 const cli=(script,...args)=>{const r=spawnSync(process.execPath,[resolve(root,'security',script),...args],{encoding:'utf8',env:process.env});assert.equal(r.stderr,'',script+' '+args[0]);assert.doesNotMatch(r.stdout,/検証太郎|確認花子|退職次郎|合成/);return {code:r.status,...JSON.parse(r.stdout)};};
 const target=['--project',project,'--room',roomId,'--emulator'],migrate=(action,...args)=>cli('native-login-migration-admin.mjs',action,...args,...target);
 const review=(...args)=>cli('native-login-migration-review-v1.mjs',...args);
 const {snapshot:legacy,ids}=legacyRoomSnapshot({roomId,today:new Date(Date.now()+9*3600000).toISOString().slice(0,10)});
 let rulesEnv,browser,server,seeded=false;const created=[];
 try{
  rulesEnv=await initializeTestEnvironment({projectId:project,database:{host:'127.0.0.1',port:9017,rules:JSON.stringify(composeFormalMessagingRules(candidate('firebase-native-login-v1'),candidate('messaging')))}});
  for(const path of Object.values(snapshotBranches))assert.equal((await db.ref(path).get()).exists(),false,'Dedicated demo fixture must be empty');
  seeded=true;await db.ref().update(Object.fromEntries(Object.entries(snapshotBranches).filter(([key])=>legacy[key]!==null).map(([key,path])=>[path+'/'+roomId,legacy[key]])));
  // 1. The candidate Rules are the write freeze: nobody is approved yet.
  const oldClients=[rulesEnv.unauthenticatedContext(),rulesEnv.authenticatedContext('anonymous-device',{firebase:{sign_in_provider:'anonymous'}})];
  const oldWrites=async()=>{for(const client of oldClients){const d=client.database();await assertFails(get(ref(d,'rooms/'+roomId+'/tasks')));await assertFails(set(ref(d,'rooms/'+roomId+'/tasks/open/title'),'old client'));await assertFails(set(ref(d,'rooms/'+roomId+'/todos/mine/text'),'old client'));}};
  await oldWrites();
  // 2. Snapshot, preflight, owner mapping.
  assert.equal(migrate('snapshot','--output',file('before')).status,'ok');assert.deepEqual(load('before'),legacy);
  assert.equal(review('--preflight',file('before')).status,'CLEAR');
  assert.equal(review('--owner-template',file('before'),file('owners')).status,'CLEAR');
  const owners=load('owners');assert.deepEqual(owners.map(row=>row.displayName).sort(),Object.values(names).sort());
  for(const row of owners)row.uid={[names.member]:uid,[names.colleague]:peerUid}[row.displayName]??null;
  writeFileSync(file('mappings'),JSON.stringify(owners));
  // 3. Stage, undo it, and stage again.
  const inputs=['--before',file('before'),'--mappings',file('mappings')];
  assert.equal(migrate('stage',...inputs).mode,'dry-run');assert.equal((await db.ref('boardPrivateV1/'+roomId).get()).exists(),false);
  assert.equal(migrate('stage',...inputs,'--apply').status,'ok');
  assert.equal(migrate('unstage',...inputs,'--apply').status,'ok');
  assert.equal(migrate('snapshot','--output',file('undone')).status,'ok');assert.deepEqual(load('undone'),legacy);
  assert.equal(migrate('stage',...inputs,'--apply').status,'ok');
  // 4. Approve the accounts and link them to their existing messaging person.
  const messaging=createFirebaseMessagingDeviceAdmin({auth,database:db});
  for(const [id,address,name,personId] of [[uid,email,names.member,people.member],[peerUid,'colleague@example.invalid',names.colleague,people.colleague]]){
   await auth.createUser({uid:id,email:address,password,emailVerified:true});created.push(id);
   assert.equal(cli('board-access-admin.mjs','grant-access',...target,'--uid',id,'--name',name,'--role','editor','--apply').status,'ok');
   assert.equal((await messaging.run({action:'approve-device',roomId,personId,uid:id,displayName:name},{apply:true})).status,'ok');
  }
  // 5. Back up the staged room, lose it, restore it and compare everything.
  assert.equal(migrate('snapshot','--output',file('staged')).status,'ok');
  assert.equal(migrate('restore','--snapshot',file('staged'),'--apply').status,'destination-not-empty');
  await clear();assert.equal(migrate('restore','--snapshot',file('staged'),'--apply').status,'ok');
  assert.equal(migrate('snapshot','--output',file('restored')).status,'ok');assert.deepEqual(load('restored'),load('staged'));
  const verdict=review('--verify',file('before'),file('staged'),file('restored'),file('mappings'));
  assert.equal(verdict.status,'CLEAR',JSON.stringify(verdict));assert.equal(verdict.productionReady,false);
  assert.deepEqual(verdict.checks.messagingIdentity.counts,{people:2,linked:2,withoutMessagingIdentity:0});
  await oldWrites();
  // 6. Each account reads its own records only.
  const signedIn=id=>rulesEnv.authenticatedContext(id,{email_verified:true,firebase:{sign_in_provider:'password'}}).database();
  await assertSucceeds(get(ref(signedIn(uid),'boardPrivateV1/'+roomId+'/'+uid+'/todos')));
  await assertFails(get(ref(signedIn(peerUid),'boardPrivateV1/'+roomId+'/'+uid+'/todos')));
  for(const path of ['todos','personalStickyNotes','workflowV148/reminders'])await assertFails(get(ref(signedIn(uid),'rooms/'+roomId+'/'+path)));
  // 7. The visible board on the restored room.
  browser=await chromium.launch({headless:true,...(executablePath?{executablePath}:{})});
  server=await startNativeLoginPreviewServer({port:0,enableFormalWrites:true});
  // A wrong selector should fail soon, not after the default 30 seconds.
  const context=await browser.newContext({serviceWorkers:'block',viewport:{width:1366,height:900},timezoneId:'Asia/Tokyo'}),page=await context.newPage(),unexpected=[];context.setDefaultTimeout(15000);
  await context.route('**/*',route=>{
   const u=new URL(route.request().url());
   if(u.origin===new URL(server.url).origin||['http://127.0.0.1:9097','http://127.0.0.1:9017'].includes(u.origin))return route.continue();
   const name=u.pathname.split('/').pop();
   if(u.origin==='https://www.gstatic.com'&&u.pathname.startsWith('/firebasejs/10.12.5/'))return sdkDir&&sdkFiles.has(name)?route.fulfill({status:200,contentType:'text/javascript',body:readFileSync(resolve(sdkDir,name))}):route.continue();
   unexpected.push(u.origin);return route.abort();
  });
  await page.goto(server.url);await page.locator('#wbNativeLoginForm').waitFor({state:'visible',timeout:30000});
  await page.fill('#wbNativeEmail',email);await page.fill('#wbNativePassword',password);await page.click('#wbNativeSignIn');
  await page.waitForFunction(id=>window.WorkBoardStorageV1?.readScope()?.uid===id&&window.WORK_BOARD_CORE_READY===true&&window.WORK_BOARD_ASSETS_READY===true&&window.WorkBoardPaletteBridge?.readSnapshot()?.connectionMode==='remote-online'&&window.WorkBoardWorkflowV152?.dependencyStateReady(),uid,{timeout:60000});
  await page.waitForFunction(id=>window.WorkBoardPaletteBridge?.readSnapshot()?.tasks?.some(t=>t.id===id),ids.last,{timeout:30000});
  const own='boardPrivateV1/'+roomId+'/'+uid,read=async path=>(await db.ref(path).get()).val();
  const others=async()=>[await read('boardPrivateV1/'+roomId+'/'+peerUid),...await Promise.all(['todos','personalStickyNotes','workflowV148','workflowV152'].map(k=>read('rooms/'+roomId+'/'+k)))];
  const untouched=await others();
  // ToDos: own two are listed, including the early one without a memo field.
  await page.evaluate(()=>document.querySelector('.nav-item[data-layout="todos"]')?.click());
  await expect(page.locator('#todoView')).toContainText('合成ToDo mine');await expect(page.locator('#todoView')).toContainText('合成ToDo early');
  await expect(page.locator('#todoView')).not.toContainText('合成ToDo theirs');await expect(page.locator('#todoView')).not.toContainText('合成ToDo left');
  // Own status list, not the room-wide copy of the last editor.
  await page.evaluate(()=>document.querySelector('.nav-item[data-layout="tasks"]')?.click());
  await page.locator('[data-task-layout="board"]').press('Enter');await expect(page.locator('#boardView')).toContainText('返信待ち');
  await page.locator('[data-task-layout="list"]').press('Enter');
  // Origin: the migrated view, inbox, sticky note, and an edit of that note.
  await page.locator('.sidebar').hover({position:{x:20,y:20}});await page.locator('#wbDisplayChoiceV356 [data-wb-display-choice="modern"]').click();
  await expect(page.locator('html')).toHaveAttribute('data-wb-display','modern',{timeout:30000});await page.locator('#originSettingsToggle').waitFor({state:'visible',timeout:30000});
  await page.locator('#originInboxButton').click();await expect(page.locator('[data-inbox-id="mention_open_c1_'+names.member+'"]')).toBeVisible();await page.keyboard.press('Escape');
  await page.locator('#desktopNav [data-route="tasks"]').click();await expect(page.locator('#originTaskSort')).toHaveValue('priority');
  await page.locator('#desktopNav .origin-memo-nav').hover();await page.locator('#desktopNav [data-memo-nav-mode="personal"]').click();
  const note=page.locator('.sticky-origin-card[data-id="note"]');await expect(note).toBeVisible();await expect(page.locator('[data-sticky-text="old"]')).toHaveCount(0);
  await note.locator('[data-sticky-text="note"]').click();await page.keyboard.press('End');await page.keyboard.type(' 追記');
  await expect.poll(async()=>(await read(own+'/stickyNotes/note/content')).text,{timeout:15000}).toContain('追記');
  // The series whose middle occurrence was deleted before the cutover.
  await page.locator('#desktopNav [data-route="tasks"]').click();
  await page.locator('.origin-task-collection .item-name[data-action="open"][data-id="'+ids.last+'"]').click();
  await page.locator('#sheet [data-action="edit"][data-id="'+ids.last+'"]').click();await page.locator('#sheet [data-action="delete"][data-id="'+ids.last+'"]').click();
  const section=page.locator('.origin-series-delete');await expect(section).toBeVisible();await section.locator('input[name="deleteScope"][value="following"]').check();
  await section.locator('[data-action="series-delete-confirm"]').click();
  await expect.poll(()=>read('rooms/'+roomId+'/tasks/'+ids.last),{timeout:15000}).toBe(null);
  const receipts=await read('rooms/'+roomId+'/taskDeletionV1');assert.deepEqual(Object.keys(receipts).sort(),[ids.gone,ids.last].sort());assert.equal(receipts[ids.gone].actorUid,'pre-cutover');assert.equal(receipts[ids.last].actorUid,uid);
  assert.equal((await read('rooms/'+roomId+'/tasks/'+ids.first)).id,ids.first);
  // Neither another person's records nor any frozen legacy record moved.
  assert.deepEqual(await others(),untouched);assert.deepEqual(unexpected,[]);
  // 8. Undo is no longer offered, and a backup of the room in use restores exactly.
  assert.equal(migrate('unstage',...inputs,'--apply').status,'formal-data-changed');
  assert.equal(migrate('snapshot','--output',file('used')).status,'ok');await page.close();await clear();
  assert.equal(migrate('restore','--snapshot',file('used'),'--apply').status,'ok');assert.equal(migrate('snapshot','--output',file('used-restored')).status,'ok');
  assert.equal(cli('native-login-backup-verify-v1.mjs','--compare-backup',file('used'),file('used-restored')).status,'MATCH');
 }finally{
  await browser?.close();await server?.close();if(seeded)await clear();
  for(const id of created)await auth.deleteUser(id);
  await rulesEnv?.cleanup();await deleteApp(app);rmSync(dir,{recursive:true,force:true});
 }
});
