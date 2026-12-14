// New schedule integration only. Real app entry and candidate Rules, demo data.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {requireNativeLoginPreviewEnvironment,startNativeLoginPreviewServer} from './native-login-preview-server-v1.mjs';
import {planLegacyScheduleSeries} from '../security/native-login-legacy-schedule-series-v1.mjs';
import {encodeSharedLabels} from '../board-shared-labels-v1.mjs';
requireNativeLoginPreviewEnvironment();
const project='demo-task-kanri-native-login',roomId='test-native-login-preview-v1';
// Reuse the synthetic editor explicitly accepted by the isolated preview entry.
const uid='demo-editor',name='DemoEditor',email='editor@example.invalid',password='DemoOnly-Editor!1';
const tokyoClock=Date.now()+9*3600000;
const day=offset=>new Date(tokyoClock+offset*86400000).toISOString().slice(0,10);
const row=(id,date,series='',link='')=>({id,title:'Synthetic '+id,startAt:new Date(date+'T09:00:00+09:00').toISOString(),endAt:new Date(date+'T10:00:00+09:00').toISOString(),assignee:name,category:'IT',location:'',memo:'',relatedTaskId:link,recurrenceSeriesId:series,recurrenceDate:series?date:'',createdBy:name,updatedBy:name,createdAt:10,updatedAt:10,revision:1});
// Diagnostic instrumentation is served only inside the isolated bulk browser test.
function traceBulkDeleteSource(name,source){
 source=source.replace(/\r\n/g,'\n');
 const event=expression=>`globalThis.__wbBulkDeleteTrace?.push([${expression},Math.round(performance.now())]);`;
 const stage=name=>event(JSON.stringify(name));
 const replace=(text,anchor,replacement)=>{
  if(text.split(anchor).length!==2)throw Error('Unexpected bulk trace anchor: '+name+' '+anchor.slice(0,80));
  return text.replace(anchor,()=>replacement);
 };
 const before=(text,anchor,expression)=>replace(text,anchor,expression+'\n'+anchor);
 const after=(text,anchor,expression)=>replace(text,anchor,anchor+'\n'+expression);
 if(name==='app.js'){
  const start=source.indexOf('async function applyBulkAction(options = null) {');
  const end=source.indexOf('  const affectedBulkPaths = snapshot => [',start);
  if(start<0||end<=start)throw Error('Missing canonical bulk UI branch');
  let bulk=source.slice(start,end);
  bulk=before(bulk,"  if (action === 'delete' && !confirm(",stage('ui:before-confirm'));
  bulk=after(bulk,"  if (accountScope && action === 'delete') {",stage('ui:confirmed'));
  bulk=before(bulk,"    const result = await executeWrite('bulk',",stage('ui:coordinator-start'));
  bulk=before(bulk,"      return commitFormalTaskBulkDelete({",stage('ui:writer-start'));
  bulk=before(bulk,'    if (!result.ok || !result.committed) {',event("'ui:coordinator-result:'+String(result.error||result.committed)"));
  bulk=before(bulk,'    applyCommittedResult({ snapshot: result.snapshot,',stage('ui:apply-commit'));
  return source.slice(0,start)+bulk+source.slice(end);
 }
 if(name!=='board-task-delete-v1.mjs')throw Error('Unknown bulk trace module');
 let result=source;
 result=replace(result,'const fail = (error, extra = {}) => ({ ok: false, error, affectedPaths: [], ...extra });',
  'const fail = (error, extra = {}) => {'+event("'writer:fail:'+String(error)")+'return { ok: false, error, affectedPaths: [], ...extra };};');
 result=before(result,"    const snapshot = await get(ref(db, 'rooms/' + roomId + '/' + collection));",event("'read:start:'+collection"));
 result=after(result,"    const snapshot = await get(ref(db, 'rooms/' + roomId + '/' + collection));",event("'read:done:'+collection"));
 result=before(result,'  let root;\n  try {',stage('writer:read-start'));
 result=after(result,'    root = await readScopedRoot({ ref, get, db, roomId });',stage('writer:read-done'));
 result=after(result,'  for (const confirmationBase of confirmationBases) {',stage('writer:plan-start'));
 result=after(result,'    const prepared = prepareScopedDelete({ scope, roomId, root, base: captured.base, now });',event("'writer:plan-result:'+String(prepared.ok)"));
 result=before(result,'    await update(ref(db), patch);',event("'writer:update-start:'+Object.keys(patch).length"));
 result=after(result,'    await update(ref(db), patch);',stage('writer:update-ack'));
 return result;
}
function prepareBulkTraceModules(){
 const sources=new Map();
 for(const name of ['app.js','board-task-delete-v1.mjs']){
  const source=readFileSync(new URL('../'+name,import.meta.url),'utf8');
  const body=traceBulkDeleteSource(name,source);
  const check=spawnSync(process.execPath,['--input-type=module','--check'],{input:body,encoding:'utf8',timeout:15000});
  if(check.error)throw check.error;
  assert.equal(check.status,0,'Bulk trace module syntax check: '+name+'\n'+(check.stderr||''));
  sources.set('/'+name,body);
 }
 console.log('Bulk trace preflight passed: app.js and board-task-delete-v1.mjs');
 return sources;
}
async function runScheduleIntegration({linkedOnly=false,taskDeleteOnly=false,taskBulkDeleteOnly=false}={}){
 // Prepare and parse both diagnostic modules before creating any emulator fixture.
 const traceSources=taskBulkDeleteOnly?prepareBulkTraceModules():new Map();
 const {initializeApp,deleteApp}=await import('firebase-admin/app');
 const {getAuth}=await import('firebase-admin/auth');
 const {getDatabase}=await import('firebase-admin/database');
 const {chromium,expect}=await import('@playwright/test');
 const channel=process.env.TASK_KANRI_TEST_BROWSER_CHANNEL??'chromium';
 if(!['chromium','chrome','msedge'].includes(channel))throw Error('Unsupported browser channel');
 const app=initializeApp({projectId:project,databaseURL:'https://'+project+'.firebaseio.com'},'native-login-schedule-integration');
 const auth=getAuth(app),db=getDatabase(app),access='boardAccessV1/'+roomId,room='rooms/'+roomId,privatePath='boardPrivateV1/'+roomId;
 let created=false,seeded=false,browser,server;
 try{
  browser=await chromium.launch({headless:true,channel});
  for(const path of [access,room,privatePath])assert.equal((await db.ref(path).get()).exists(),false,'Dedicated demo fixture must be empty');
  await auth.createUser({uid,email,password,emailVerified:true});created=true;
  const source=row('source',day(0),'','demo-task'),legacyA=row('legacy-a',day(5),'copy-old'),legacyB=row('legacy-b',day(6),'copy-old');
  const task={id:'demo-task',title:'Synthetic task',assignee:name,status:'\u672a\u7740\u624b',priority:'\u4e2d',category:'IT',revision:1,createdAt:10,updatedAt:10,createdBy:name,updatedBy:name};
  const schedules={source,'legacy-a':legacyA,'legacy-b':legacyB};
  const tasks={'demo-task':task},taskRefsV1={'demo-task':{schedules:{source:true}}};
  const extra={};
  if(taskDeleteOnly||taskBulkDeleteOnly){
   tasks['demo-task']={...task,knowledgeId:'demo-guide',recurrence:'none'};
   tasks['origin-task']={...task,id:'origin-task',title:'Synthetic Origin task',knowledgeId:'',recurrence:'none'};
   tasks['keep-task']={...task,id:'keep-task',title:'Unrelated task',knowledgeId:'',recurrence:'none'};
   schedules['origin-source']=row('origin-source',day(1),'','origin-task');
   taskRefsV1['origin-task']={schedules:{'origin-source':true}};
   extra.taskRefsV1Meta={version:1,complete:true,initialTaskCount:3,initialScheduleCount:4,initialLinkedSchedules:2,initialLinkedTaskReferences:0};
   extra.knowledge={'demo-guide':{id:'demo-guide',taskId:'demo-task',title:'Synthetic guide',summary:'Summary',symptom:'Symptom',action:'Procedure',checkpoint:'Check',author:name,createdAt:10,revision:1}};
   extra.taskStarts={'demo-task':{date:day(0),revision:1,updatedAt:10,updatedBy:name}};
   if(taskBulkDeleteOnly){
    tasks['classic-extra']={...task,id:'classic-extra',title:'Synthetic Classic extra',knowledgeId:'',recurrence:'none'};
    tasks['origin-extra']={...task,id:'origin-extra',title:'Synthetic Origin extra',knowledgeId:'',recurrence:'none'};
    extra.taskRefsV1Meta.initialTaskCount=5;
   }
  }
  const inventory=planLegacyScheduleSeries({meta:{users:[name]},schedules});assert.equal(inventory.status,'CLEAR');
  await db.ref().update({[access]:{[uid]:{approved:true,role:'editor',displayName:name}},[room]:{meta:{sharedV1:{users:encodeSharedLabels([name],'users'),categories:encodeSharedLabels(['IT'],'categories'),roomName:'Synthetic schedule integration'}},tasks,schedules,scheduleLegacySeriesV1:inventory.manifests,taskRefsV1,...extra}});
  seeded=true;
  server=await startNativeLoginPreviewServer({port:0,enableFormalWrites:true});
  const context=await browser.newContext({serviceWorkers:'block',viewport:{width:1366,height:900},timezoneId:'Asia/Tokyo'}),page=await context.newPage(),unexpected=[];
  const traceRoutes=new Set();
  if(taskBulkDeleteOnly)await context.addInitScript(()=>{globalThis.__wbBulkDeleteTrace=[];});
  await context.route('**/*',async route=>{
   const u=new URL(route.request().url());
   if(taskBulkDeleteOnly&&u.origin===new URL(server.url).origin&&traceSources.has(u.pathname)){
    // Serve the same local files used by the preview server, transformed and
    // syntax-checked above. No fall-through to uninstrumented code.
    await route.fulfill({status:200,contentType:'text/javascript; charset=utf-8',
     headers:{'cache-control':'no-store','x-content-type-options':'nosniff'},body:traceSources.get(u.pathname)});
    traceRoutes.add(u.pathname);
    return;
   }
   if(u.origin===new URL(server.url).origin||['http://127.0.0.1:9097','http://127.0.0.1:9017'].includes(u.origin)||(u.origin==='https://www.gstatic.com'&&u.pathname.startsWith('/firebasejs/10.12.5/')))return route.continue();
   unexpected.push(u.origin);return route.abort();
  });
  const waitVisible=selector=>page.locator(selector).waitFor({state:'visible',timeout:60000});
  const data=async()=>((await db.ref(room+'/schedules').get()).val()||{});
  const dispatch=command=>page.evaluate(async command=>{
   const bridge=window.WorkBoardPaletteBridge,snapshot=bridge.readSnapshot();
   return bridge.dispatch({...command,ownerRoom:snapshot.roomId,ownerUser:snapshot.currentUser});
  },command);
  const waitScheduleIds=ids=>page.waitForFunction(ids=>{
   const rows=window.WorkBoardPaletteBridge?.readSnapshot().schedules??[];
   return ids.every(id=>rows.some(row=>row.id===id));
  },ids,{timeout:30000});
  await page.goto(server.url);await waitVisible('#wbNativeLoginForm');
  await page.fill('#wbNativeEmail',email);await page.fill('#wbNativePassword',password);await page.click('#wbNativeSignIn');
  try{
  await page.waitForFunction(uid=>window.WorkBoardStorageV1?.readScope()?.uid===uid&&window.WORK_BOARD_CORE_READY===true&&window.WORK_BOARD_ASSETS_READY===true&&window.WorkBoardPaletteBridge?.readSnapshot().connectionMode==='remote-online',uid,{timeout:60000});
  }catch(error){
   // Emit only synthetic preview readiness indicators, never tokens or record contents.
   const details=await page.evaluate(uid=>{
    const scope=window.WorkBoardStorageV1?.readScope();
    let connectionMode=null;
    try{connectionMode=window.WorkBoardPaletteBridge?.readSnapshot()?.connectionMode??null;}catch{}
    return {hasScope:Boolean(scope),expectedScope:scope?.uid===uid,
      coreReady:window.WORK_BOARD_CORE_READY===true,assetsReady:window.WORK_BOARD_ASSETS_READY===true,
      firstPaintVersion:document.documentElement.dataset.firstPaintVersion??null,
      connectionMode,connectionLabel:document.getElementById('connectionPill')?.textContent??null,
      loginFormHidden:document.getElementById('wbNativeLoginForm')?.hidden??null,
      bootMessage:document.getElementById('wbBootMessage')?.textContent??null};
   },uid).catch(()=>null);
   console.error('Schedule preview startup failed: '+JSON.stringify(details));
   throw error;
  }
  await waitScheduleIds(Object.keys(schedules));
  if(taskBulkDeleteOnly){
   assert.deepEqual([...traceRoutes].sort(),['/app.js','/board-task-delete-v1.mjs'],'Both real runtime modules must carry test-only diagnostics');
   const classicIds=['demo-task','classic-extra'],originIds=['origin-task','origin-extra'];
   await page.waitForFunction(ids=>{
    const s=window.WorkBoardPaletteBridge?.readSnapshot();
    return ids.every(id=>s?.tasks?.some(t=>t.id===id))&&s.knowledge.some(k=>k.id==='demo-guide');
   },Object.keys(tasks),{timeout:30000});
   const readRoom=async()=>(await db.ref(room).get()).val();
   // Keep the real writer and assertion untouched. Collect only synthetic
   // fixture IDs, revisions and UI outcomes before emulator teardown.
   const errors=[],confirmations=[];
   page.on('pageerror',error=>errors.push({kind:'pageerror',name:error.name,message:String(error.message).slice(0,240)}));
   page.on('console',message=>{
    const text=message.text();
    if(/Write failed: bulk:|permission_denied|PERMISSION_DENIED|render failed/.test(text)){
     errors.push({kind:message.type(),message:text.slice(0,240)});
    }
   });
   await page.evaluate(()=>{
    const notices=[];
    const toast=document.getElementById('toast');
    if(!toast)throw Error('Missing shared toast element');
    const capture=()=>{
     if(toast.hidden)return;
     const item={error:toast.classList.contains('is-error'),message:toast.textContent.trim()};
     if(item.message&&JSON.stringify(item)!==JSON.stringify(notices.at(-1)))notices.push(item);
    };
    new MutationObserver(capture).observe(toast,{attributes:true,childList:true,subtree:true,characterData:true});
    window.__bulkDeleteTestNotices=notices;
   });
   const checkedIds=()=>page.locator('#listView [data-bulk-id]:checked').evaluateAll(nodes=>nodes.map(node=>node.dataset.bulkId).sort());
   const assertClassicSelection=async()=>assert.deepEqual(await checkedIds(),[...classicIds].sort(),'Classic selection before confirmation');
   const diagnostics=async(ids,scheduleId)=>{
    const persisted=await readRoom();
    const stored=persisted?.schedules?.[scheduleId];
    const ui=await page.evaluate(({ids,scheduleId})=>{
     const s=window.WorkBoardPaletteBridge?.readSnapshot();
     const schedule=s?.schedules?.find(row=>row.id===scheduleId);
     return {connectionMode:s?.connectionMode??null,taskPresence:ids.map(id=>[id,Boolean(s?.tasks?.some(t=>t.id===id))]),
      schedule:schedule?{relatedTaskId:schedule.relatedTaskId,revision:schedule.revision}:null,
      checkedIds:[...document.querySelectorAll('#listView [data-bulk-id]:checked')].map(node=>node.dataset.bulkId).sort(),
      notices:window.__bulkDeleteTestNotices??[],trace:globalThis.__wbBulkDeleteTrace??[]};
    },{ids,scheduleId}).catch(()=>null);
    console.error('Bulk delete diagnostic: '+JSON.stringify({confirmations,errors:errors.slice(-10),ui,db:{
     taskPresence:ids.map(id=>[id,Boolean(persisted?.tasks?.[id])]),
     receiptPresence:ids.map(id=>[id,Boolean(persisted?.taskDeletionV1?.[id])]),
     schedule:stored?{relatedTaskId:stored.relatedTaskId,revision:stored.revision}:null,
     guidePresent:Boolean(persisted?.knowledge?.['demo-guide']),
     startPresent:Boolean(persisted?.taskStarts?.['demo-task'])
    }}));
   };
   const waitDeleted=async(ids,scheduleId)=>{
    try{
     await page.waitForFunction(({ids,scheduleId})=>{
      const s=window.WorkBoardPaletteBridge?.readSnapshot();
      return s&&ids.every(id=>!s.tasks.some(t=>t.id===id))&&s.schedules.some(r=>r.id===scheduleId&&r.relatedTaskId===''&&r.revision===2);
     },{ids,scheduleId},{timeout:30000});
    }catch(error){
     await diagnostics(ids,scheduleId).catch(e=>console.error('Bulk diagnostic failed: '+e.name));
     throw error;
    }
   };
   const answerConfirm=accept=>page.waitForEvent('dialog',{timeout:15000}).then(async dialog=>{
    const item={type:dialog.type(),message:dialog.message(),accept};
    confirmations.push(item);
    const expected=item.type==='confirm'&&item.message==='2\u4ef6\u306e\u30bf\u30b9\u30af\u3092\u524a\u9664\u3057\u307e\u3059\u304b\uff1f';
    // Never approve a different selection or an unexpected prompt.
    if(accept&&expected)await dialog.accept();else await dialog.dismiss();
    assert.ok(expected,'Expected a two-task confirmation: '+JSON.stringify(item));
   });
   // Independent expected state: retain every non-selected record, unlink only
   // its schedule, remove owned knowledge/start date and require both receipts.
   const assertBatch=(before,after,ids,scheduleId,knowledgeId='')=>{
    const expected=structuredClone(before);
    const deletedAt=after.taskDeletionV1?.[ids[0]]?.deletedAt;
    assert.ok(Number.isSafeInteger(deletedAt)&&deletedAt>0);
    expected.taskDeletionV1??={};
    for(const id of ids){
     delete expected.tasks[id];
     const ownsKnowledge=Boolean(knowledgeId&&id===ids[0]);
     expected.taskDeletionV1[id]={actorUid:uid,deletedBy:name,deletedAt,taskRevision:1,
      startRevision:ownsKnowledge?1:0,knowledgeId:ownsKnowledge?knowledgeId:'',knowledgeRevision:ownsKnowledge?1:0};
    }
    delete expected.taskRefsV1[ids[0]];
    if(!Object.keys(expected.taskRefsV1).length)delete expected.taskRefsV1;
    expected.schedules[scheduleId]={...before.schedules[scheduleId],relatedTaskId:'',revision:2,updatedBy:name,updatedAt:deletedAt};
    if(knowledgeId){
     delete expected.knowledge;
     delete expected.taskStarts;
     expected.knowledgeDeletionV1={...expected.knowledgeDeletionV1,[knowledgeId]:{
      knowledgeRevision:1,taskId:ids[0],taskRevision:1,deletedBy:name,deletedAt}};
    }
    assert.deepEqual(after,expected);
   };
   await page.evaluate(()=>document.querySelector('.nav-item[data-layout="tasks"]')?.click());
   await page.locator('[data-task-layout="list"]:visible').first().click();
   for(const id of classicIds)await page.locator('[data-bulk-id="'+id+'"]:visible').first().check();
   const action=page.locator('[data-bulk-action]:visible').first(),apply=page.locator('[data-bulk-apply]:visible').first();
   await action.selectOption('delete');
   await assertClassicSelection();
   const before=await readRoom();
   await Promise.all([answerConfirm(false),apply.click()]);
   assert.deepEqual(await readRoom(),before,'cancelled Classic batch must not modify the room');
   for(const id of classicIds)await page.locator('[data-bulk-id="'+id+'"]:visible').first().check();
   await action.selectOption('delete');
   await assertClassicSelection();
   await Promise.all([answerConfirm(true),apply.click()]);
   await waitDeleted(classicIds,'source');
   const classic=await readRoom();assertBatch(before,classic,classicIds,'source','demo-guide');
   console.log('Classic bulk task deletion and cancellation verified');
   await page.locator('.sidebar').hover({position:{x:20,y:20}});
   const originChoice=page.locator('#wbDisplayChoiceV356 [data-wb-display-choice="modern"]');
   await expect(originChoice).toBeVisible({timeout:30000});await originChoice.click();
   await expect(page.locator('html')).toHaveAttribute('data-wb-display','modern',{timeout:30000});
   await waitVisible('#originSettingsToggle');
   const command={type:'task.bulk.update',action:'delete',items:originIds.map(id=>({id,revision:1}))};
   const stale=await dispatch({...command,items:[command.items[0],{id:originIds[1],revision:0}]});
   assert.equal(stale.ok,false);assert.equal(stale.error,'revision-or-relation-mismatch');
   assert.deepEqual(await readRoom(),classic,'stale Origin selection must leave the room unchanged');
   const [,result]=await Promise.all([answerConfirm(true),dispatch(command)]);
   assert.equal(result.ok,true,JSON.stringify(result));
   await waitDeleted(originIds,'origin-source');
   const final=await readRoom();assertBatch(classic,final,originIds,'origin-source');
   assert.deepEqual(final.tasks,{'keep-task':tasks['keep-task']});
   assert.deepEqual(unexpected,[]);
   console.log('Origin bulk task deletion, stale revision rejection and preserved receipts verified');
   return;
  }
  if(taskDeleteOnly){
   await page.waitForFunction(()=>{const s=window.WorkBoardPaletteBridge?.readSnapshot();
    return ['demo-task','origin-task','keep-task'].every(id=>s?.tasks?.some(t=>t.id===id))&&s.knowledge.some(k=>k.id==='demo-guide');
   },undefined,{timeout:30000});
   const waitDeleted=async(id,scheduleId)=>{
    await page.waitForFunction(({id,scheduleId})=>{
     const s=window.WorkBoardPaletteBridge?.readSnapshot();
     return s&&!s.tasks.some(t=>t.id===id)&&s.schedules.some(r=>r.id===scheduleId&&r.relatedTaskId===''&&r.revision===2);
    },{id,scheduleId},{timeout:30000});
   };
   const state=async()=>(await db.ref(room).get()).val();
   const assertDeleted=(data,id,scheduleId,knowledgeId='',startRevision=0)=>{
    assert.equal(data.tasks[id],undefined);assert.equal(data.taskRefsV1?.[id],undefined);
    const receipt=data.taskDeletionV1?.[id];
    assert.ok(receipt?.deletedAt>0);
    assert.deepEqual(receipt,{actorUid:uid,deletedBy:name,deletedAt:receipt.deletedAt,taskRevision:1,startRevision,knowledgeId,knowledgeRevision:knowledgeId?1:0});
    assert.deepEqual(data.schedules[scheduleId],{...schedules[scheduleId],relatedTaskId:'',revision:2,updatedBy:name,updatedAt:receipt.deletedAt});
    assert.deepEqual(data.tasks['keep-task'],tasks['keep-task']);
    assert.deepEqual(data.schedules['legacy-a'],legacyA);assert.deepEqual(data.schedules['legacy-b'],legacyB);
    assert.deepEqual(data.scheduleLegacySeriesV1,inventory.manifests);
    assert.deepEqual(data.taskRefsV1Meta,extra.taskRefsV1Meta);
   };
   await page.evaluate(()=>document.querySelector('.nav-item[data-layout="tasks"]')?.click());
   await page.locator('[data-task-layout="list"]:visible').first().click();
   await page.locator('tr[data-task-id="demo-task"]:visible').first().dblclick();
   await waitVisible('#taskDialog');
   await expect(page.locator('#taskId')).toHaveValue('demo-task');
   page.once('dialog',dialog=>dialog.accept());
   await page.locator('#deleteTask').click();
   await expect(page.locator('#taskDialog')).toBeHidden({timeout:30000});
   await waitDeleted('demo-task','source');
   const classic=await state();assertDeleted(classic,'demo-task','source','demo-guide',1);
   assert.equal(classic.knowledge?.['demo-guide'],undefined);
   assert.equal(classic.taskStarts?.['demo-task'],undefined);
   assert.deepEqual(classic.knowledgeDeletionV1['demo-guide'],{knowledgeRevision:1,taskId:'demo-task',taskRevision:1,deletedBy:name,deletedAt:classic.taskDeletionV1['demo-task'].deletedAt});
   assert.deepEqual(classic.tasks['origin-task'],tasks['origin-task']);
   assert.deepEqual(classic.schedules['origin-source'],schedules['origin-source']);
   console.log('Classic task deletion and database integrity verified');
   // Classic collapses the side-cards when the pointer leaves the sidebar.
   // Reopen it through the same user interaction as the native-login smoke test.
   await page.locator('.sidebar').hover({position:{x:20,y:20}});
   const originChoice=page.locator('#wbDisplayChoiceV356 [data-wb-display-choice="modern"]');
   await expect(originChoice).toBeVisible({timeout:30000});
   await originChoice.click();
   await expect(page.locator('html')).toHaveAttribute('data-wb-display','modern',{timeout:30000});
   await waitVisible('#originSettingsToggle');
   page.once('dialog',dialog=>dialog.accept());
   const origin=await dispatch({type:'task.delete',id:'origin-task',revision:1});
   assert.equal(origin.ok,true,JSON.stringify(origin));
   await waitDeleted('origin-task','origin-source');
   const final=await state();assertDeleted(final,'origin-task','origin-source');
   assertDeleted(final,'demo-task','source','demo-guide',1);
   assert.deepEqual(final.taskDeletionV1['demo-task'],classic.taskDeletionV1['demo-task']);
   assert.deepEqual(final.knowledgeDeletionV1,classic.knowledgeDeletionV1);
   assert.deepEqual(Object.keys(final.tasks),['keep-task']);
   assert.deepEqual(unexpected,[]);
   console.log('Origin task deletion command, preserved schedules and immutable receipts verified');
   return;
  }
  if(linkedOnly){
   // Exercise only new linked creation, using the same reviewed demo setup.
   await page.evaluate(()=>document.querySelector('.nav-item[data-layout="schedule"]')?.click());
   await waitVisible('#scheduleView');
   async function openDraft(title,offset){
    await page.locator('#scheduleView [data-new-schedule]').click();await waitVisible('#scheduleDialog');
    await page.locator('#scheduleTitle').fill(title);
    await page.locator('#scheduleStart').fill(day(offset)+'T11:00');
    await page.locator('#scheduleEnd').fill(day(offset)+'T12:00');
    await page.locator('#scheduleAssignee').selectOption(name);
    await page.locator('#scheduleCategory').selectOption('IT');
    await page.locator('#scheduleRelatedTask').selectOption('demo-task');
   }
   await openDraft('Linked Classic single',9);
   await page.locator('#scheduleForm [type="submit"]').click();
   await expect(page.locator('#scheduleDialog')).toBeHidden({timeout:30000});
   let saved=Object.values(await data()).filter(r=>r.title==='Linked Classic single');
   assert.equal(saved.length,1);assert.equal(saved[0].relatedTaskId,'demo-task');assert.equal(saved[0].revision,1);assert.equal(saved[0].recurrenceSeriesId,'');assert.equal(saved[0].recurrenceDate,'');
   await openDraft('Linked Classic batch',10);
   await page.locator('#copySchedule').click();await waitVisible('#scheduleCopyDialog');
   await page.locator('#scheduleCopyMethod').selectOption('daily');
   await page.locator('#scheduleCopyStartDate').fill(day(10));
   await page.locator('#scheduleCopyCount').fill('2');
   await page.locator('#scheduleCopySubmit').click();
   await expect(page.locator('#scheduleCopyDialog')).toBeHidden({timeout:30000});
   saved=Object.values(await data()).filter(r=>r.title==='Linked Classic batch');
   assert.equal(saved.length,2);assert.deepEqual(saved.map(r=>r.recurrenceDate).sort(),[day(10),day(11)]);assert.ok(saved.every(r=>r.relatedTaskId==='demo-task'&&r.revision===1));assert.equal(new Set(saved.map(r=>r.recurrenceSeriesId)).size,1);assert.match(saved[0].recurrenceSeriesId,/^native-batch-v1-/);
   const values=(title,offset)=>({title,startAt:day(offset)+'T11:00:00+09:00',endAt:day(offset)+'T12:00:00+09:00',assignee:name,category:'IT',location:'',memo:'',relatedTaskId:'demo-task'});
   const one=await dispatch({type:'schedule.create',revision:0,values:values('Linked Origin single',12)});
   assert.equal(one.ok,true,JSON.stringify(one));await waitScheduleIds([one.id]);
   const origin=await dispatch({type:'schedule.batch',revision:0,values:values('Linked Origin batch',13),copyConfig:{method:'daily',startDate:day(13),count:2,endMode:'count'}});
   assert.equal(origin.ok,true,JSON.stringify(origin));assert.equal(origin.ids.length,2);await waitScheduleIds(origin.ids);
   const final=await data();
   assert.equal(final[one.id].relatedTaskId,'demo-task');assert.equal(final[one.id].revision,1);assert.equal(final[one.id].recurrenceSeriesId,'');
   assert.deepEqual(origin.ids.map(id=>final[id].recurrenceDate).sort(),[day(13),day(14)]);
   assert.ok(origin.ids.every(id=>final[id].relatedTaskId==='demo-task'&&final[id].revision===1));
   assert.equal(new Set(origin.ids.map(id=>final[id].recurrenceSeriesId)).size,1);assert.match(final[origin.ids[0]].recurrenceSeriesId,/^native-batch-v1-/);
   for(const [id,record] of Object.entries(schedules))assert.deepEqual(final[id],record);
   assert.equal(Object.keys(final).length,Object.keys(schedules).length+6);
   assert.deepEqual((await db.ref(room+'/tasks/demo-task').get()).val(),task);
   const expectedRefs={'demo-task':{schedules:Object.fromEntries(Object.entries(final).filter(([,r])=>r.relatedTaskId==='demo-task').map(([id])=>[id,true]))}};
   assert.deepEqual((await db.ref(room+'/taskRefsV1').get()).val(),expectedRefs);
   assert.deepEqual(unexpected,[]);console.log('Classic and Origin linked single and batch creation and backlinks verified');
   return;
  }
  // Actual Classic dialog: copy today's linked source to two different dates.
  await page.evaluate(()=>document.querySelector('.nav-item[data-layout="schedule"]')?.click());
  await waitVisible('#scheduleView');
  await page.locator('[data-schedule-id="source"]:visible').first().click();
  await waitVisible('#scheduleDialog');await page.locator('#copySchedule').click();await waitVisible('#scheduleCopyDialog');
  await page.locator('#scheduleCopyMethod').selectOption('daily');
  await page.locator('#scheduleCopyStartDate').fill(day(1));
  await page.locator('#scheduleCopyCount').fill('2');
  await page.locator('#scheduleCopySubmit').click();
  await expect(page.locator('#scheduleCopyDialog')).toBeHidden({timeout:30000});
  const afterClassic=await data(),classic=Object.values(afterClassic).filter(r=>!Object.hasOwn(schedules,r.id));
  assert.equal(classic.length,2);assert.deepEqual(classic.map(r=>r.recurrenceDate).sort(),[day(1),day(2)]);assert.ok(classic.every(r=>r.relatedTaskId==='demo-task'&&r.revision===1));
  assert.equal(new Set(classic.map(r=>r.recurrenceSeriesId)).size,1);
  assert.match(classic[0].recurrenceSeriesId,/^native-batch-v1-/);
  assert.deepEqual(afterClassic.source,source);assert.deepEqual((await db.ref(room+'/tasks/demo-task').get()).val(),task);
  console.log('Classic schedule copy verified');
  // Exercise the exact command bridge used by Origin, not a second writer.
  const copied=await dispatch({type:'schedule.copy',id:'source',revision:1,copyConfig:{method:'daily',startDate:day(3),count:2,endMode:'count'}});
  assert.equal(copied.ok,true,JSON.stringify(copied));assert.equal(copied.ids.length,2);
  await waitScheduleIds(copied.ids);
  const afterOrigin=await data(),targets=copied.ids.map(id=>afterOrigin[id]).sort((a,b)=>a.recurrenceDate.localeCompare(b.recurrenceDate));
  assert.deepEqual(targets.map(r=>r.recurrenceDate),[day(3),day(4)]);
  const selected=targets[1],preview=await dispatch({type:'series.preview-delete',kind:'events',id:selected.id,revision:selected.revision});
  assert.equal(preview.ok,true,JSON.stringify(preview));assert.deepEqual(preview.counts,{one:1,following:1,all:2});
  const deleted=await dispatch({type:'series.delete',kind:'events',token:preview.token,scope:'following'});
  assert.equal(deleted.ok,true,JSON.stringify(deleted));assert.deepEqual(deleted.deletedIds,[selected.id]);
  const legacy=await dispatch({type:'series.preview-delete',kind:'events',id:'legacy-a',revision:1});
  assert.equal(legacy.ok,true,JSON.stringify(legacy));assert.deepEqual(legacy.counts,{one:1,following:2,all:2});
  const removed=await dispatch({type:'series.delete',kind:'events',token:legacy.token,scope:'all'});
  assert.equal(removed.ok,true,JSON.stringify(removed));assert.deepEqual(removed.deletedIds,['legacy-a','legacy-b']);
  const drafted=await dispatch({type:'schedule.batch',revision:0,values:{
   title:'Synthetic draft batch',startAt:day(7)+'T11:00:00+09:00',endAt:day(7)+'T12:00:00+09:00',assignee:name,category:'IT',location:'',memo:'',relatedTaskId:''
  },copyConfig:{method:'daily',startDate:day(7),count:2,endMode:'count'}});
  assert.equal(drafted.ok,true,JSON.stringify(drafted));assert.equal(drafted.ids.length,2);
  const final=await data();
  assert.deepEqual(Object.keys(final).sort(),['source',...classic.map(r=>r.id),targets[0].id,...drafted.ids].sort());
  assert.deepEqual(drafted.ids.map(id=>final[id].recurrenceDate).sort(),[day(7),day(8)]);
  assert.ok(drafted.ids.every(id=>final[id].title==='Synthetic draft batch'&&final[id].revision===1));
  assert.deepEqual(final.source,source);assert.deepEqual((await db.ref(room+'/tasks/demo-task').get()).val(),task);
  assert.deepEqual((await db.ref(room+'/scheduleLegacySeriesV1').get()).val(),inventory.manifests);
  assert.deepEqual(unexpected,[]);console.log('Origin schedule copy, draft batch and native/legacy series deletion verified');
 }finally{
  await browser?.close();await server?.close();
  if(seeded)await db.ref().update({[access]:null,[room]:null,[privatePath]:null});
  if(created)await auth.deleteUser(uid);
  await deleteApp(app);
 }
}
test('formal schedule copy and series delete use the actual Classic and Origin shared writers',{timeout:180000},()=>runScheduleIntegration());
test('formal linked schedule creation uses Classic and Origin shared writers',{timeout:180000},()=>runScheduleIntegration({linkedOnly:true}));

test('formal task deletion uses Classic and Origin shared writer',{timeout:180000},()=>runScheduleIntegration({taskDeleteOnly:true}));

test('formal bulk task deletion uses Classic and Origin shared writer',{timeout:180000},()=>runScheduleIntegration({taskBulkDeleteOnly:true}));
