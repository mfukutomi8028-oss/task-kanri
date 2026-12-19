// New schedule integration only. Real app entry and candidate Rules, demo data.
import test from 'node:test';
import assert from 'node:assert/strict';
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
async function runScheduleIntegration({linkedOnly=false,taskDeleteOnly=false,taskBulkDeleteOnly=false,recurringOnly=false,nativeCreationOnly=false,nativeEditOnly=false,seriesAllDeleteOnly=false,seriesPartialDeleteOnly=false,seriesSkipOnly=false,establishedEditOnly=false}={}){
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
  if(recurringOnly||seriesAllDeleteOnly||seriesPartialDeleteOnly||seriesSkipOnly||establishedEditOnly){
   const root=(id,offset,implicit=false)=>{
    const occurrence=day(offset),weekday=new Date(occurrence+'T00:00:00Z').getUTCDay();
    return {...task,id,title:'Synthetic '+id,description:'',requester:'',dueDate:occurrence,dueTime:'',
     recurrence:'daily',recurrenceRule:{interval:2,weekdays:[weekday],nth:'1',weekday,monthDay:Number(occurrence.slice(-2)),
      anchorDate:occurrence,occurrenceDate:occurrence,seriesId:implicit?'':id,endMode:'count',count:1,endDate:'',generatedCount:0},
     pinned:false,completedAt:0,completedMemo:'',knowledgeId:'',nextRecurringTaskId:'',recurringParentId:'',operationId:''};
   };
   tasks['classic-root']=root('classic-root',3);
   tasks['origin-root']=root('origin-root',7,true);
   for(const id of ['classic-root','origin-root'])taskRefsV1[id]={tasks:{[id]:{recurrenceSeriesId:true}}};
   extra.taskRefsV1Meta={version:1,complete:true,initialTaskCount:3,initialScheduleCount:3,initialLinkedSchedules:1,initialLinkedTaskReferences:2};
   extra.taskStarts={'classic-root':{date:day(0),revision:1,updatedAt:10,updatedBy:name}};
   if(seriesSkipOnly){
    const id='native-task-v1-0123456789abcdef0123456789abcdef';
    tasks[id]=root(id,3);delete tasks['classic-root'];
    taskRefsV1[id]={tasks:{[id]:{recurrenceSeriesId:true}}};delete taskRefsV1['classic-root'];
    extra.taskStarts={[id]:extra.taskStarts['classic-root']};
    extra.taskRecurrenceHistoryV1={version:1,complete:false,partialDeleteGuardComplete:true,
     protected:{'demo-task':true,'origin-root':true},nativeRoots:{[id]:'unused'}};
   }
   if(seriesPartialDeleteOnly)extra.taskRecurrenceHistoryV1={version:1,complete:false,partialDeleteGuardComplete:true,protected:{'demo-task':true,'classic-root':true,'origin-root':true}};
   if(establishedEditOnly){
    tasks['classic-root'].recurrenceRule.seriesId='';
    const parent=tasks['origin-root'],childId='rec-origin-root-'+day(9);
    parent.status='完了';parent.completedAt=10;parent.nextRecurringTaskId=childId;
    parent.recurrenceRule={...parent.recurrenceRule,count:4,generatedCount:1};
    tasks[childId]={...root(childId,9),recurringParentId:parent.id,operationId:childId,
     recurrenceRule:{...parent.recurrenceRule,seriesId:parent.id,occurrenceDate:day(9)}};
    taskRefsV1[parent.id].tasks[childId]={recurringParentId:true,recurrenceSeriesId:true};
    taskRefsV1[childId]={tasks:{[parent.id]:{nextRecurringTaskId:true}}};
    extra.taskRefsV1Meta={...extra.taskRefsV1Meta,initialTaskCount:4,initialLinkedTaskReferences:5};
    extra.taskRecurrenceHistoryV1={version:1,complete:false,partialDeleteGuardComplete:true,
     protected:Object.fromEntries(Object.keys(tasks).map(id=>[id,true]))};
   }
  }
  if(nativeCreationOnly){
   schedules.free=row('free',day(0));
   extra.taskRefsV1Meta={version:1,complete:true,initialTaskCount:1,initialScheduleCount:4,initialLinkedSchedules:1,initialLinkedTaskReferences:0};
   extra.taskRecurrenceHistoryV1={version:1,complete:false,protected:{'demo-task':true}};
  }
  const nativeEditId='native-task-v1-0123456789abcdef0123456789abcdef';
  if(nativeEditOnly){
   tasks[nativeEditId]={...task,id:nativeEditId,title:'Synthetic editable root',description:'',requester:'',dueDate:day(10),dueTime:'',
    recurrence:'none',recurrenceRule:{interval:1,weekdays:[1],nth:'1',weekday:1,monthDay:14,anchorDate:'',occurrenceDate:'',seriesId:'',endMode:'count',count:4,endDate:'',generatedCount:0},
    pinned:false,completedAt:0,completedMemo:'',knowledgeId:'',nextRecurringTaskId:'',recurringParentId:'',operationId:''};
   schedules['native-linked']=row('native-linked',day(3),'',nativeEditId);
   taskRefsV1[nativeEditId]={schedules:{'native-linked':true}};
   extra.taskRefsV1Meta={version:1,complete:true,initialTaskCount:2,initialScheduleCount:4,initialLinkedSchedules:2,initialLinkedTaskReferences:0};
   extra.taskRecurrenceHistoryV1={version:1,complete:false,protected:{'demo-task':true},nativeRoots:{[nativeEditId]:'unused'}};
   extra.taskStarts={[nativeEditId]:{date:day(0),revision:1,updatedAt:10,updatedBy:name}};
  }
  const inventory=planLegacyScheduleSeries({meta:{users:[name]},schedules});assert.equal(inventory.status,'CLEAR');
  await db.ref().update({[access]:{[uid]:{approved:true,role:'editor',displayName:name}},[room]:{meta:{sharedV1:{users:encodeSharedLabels([name],'users'),categories:encodeSharedLabels(['IT'],'categories'),roomName:'Synthetic schedule integration'}},tasks,schedules,scheduleLegacySeriesV1:inventory.manifests,taskRefsV1,...extra},
   ...(nativeCreationOnly?{[privatePath]:{[uid]:{todos:{'todo-native':{id:'todo-native',owner:name,text:'Synthetic native promotion',memo:'',completed:false,completedAt:0,order:0,revision:1,createdAt:10,updatedAt:10}}}}}:{})});
  seeded=true;
  server=await startNativeLoginPreviewServer({port:0,enableFormalWrites:true});
  const context=await browser.newContext({serviceWorkers:'block',viewport:{width:1366,height:900},timezoneId:'Asia/Tokyo'}),page=await context.newPage(),unexpected=[];
  await context.route('**/*',route=>{
   const u=new URL(route.request().url());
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
  if(seriesSkipOnly){
   const classicId='native-task-v1-0123456789abcdef0123456789abcdef',originId='origin-root';
   const classicChild='rec-'+classicId+'-'+day(5),originChild='rec-'+originId+'-'+day(9);
   const readRoom=async()=>(await db.ref(room).get()).val();
   const waitSkip=(id,childId)=>page.waitForFunction(({id,childId})=>{
    const rows=window.WorkBoardPaletteBridge?.readSnapshot()?.tasks;
    return rows&&!rows.some(t=>t.id===id)&&rows.some(t=>t.id===childId&&t.revision===1);
   },{id,childId},{timeout:30000});
   const assertSkip=(before,after,id,childId,occurrence,native)=>{
    const old=before.tasks[id],child=after.tasks[childId],receipt=after.taskDeletionV1[id];
    assert.ok(child);assert.equal(child.id,childId);assert.equal(child.title,old.title);
    assert.equal(child.status,old.status);assert.equal(child.createdBy,name);assert.equal(child.updatedBy,name);
    assert.equal(child.revision,1);assert.equal(child.recurringParentId,id);assert.equal(child.operationId,childId);
    assert.equal(child.nextRecurringTaskId,'');assert.equal(child.dueDate,occurrence);assert.equal(child.completedAt,0);
    assert.deepEqual(child.recurrenceRule,{...old.recurrenceRule,seriesId:id,occurrenceDate:occurrence,generatedCount:1});
    assert.ok(Number.isSafeInteger(receipt.deletedAt)&&receipt.deletedAt>0);
    assert.deepEqual(receipt,{actorUid:uid,deletedBy:name,deletedAt:receipt.deletedAt,taskRevision:old.revision,
     startRevision:before.taskStarts?.[id]?.revision??0,knowledgeId:'',knowledgeRevision:0,recurrenceSeriesId:id,successorId:childId});
    const expected=structuredClone(before);
    delete expected.tasks[id];expected.tasks[childId]=child;
    expected.taskDeletionV1??={};expected.taskDeletionV1[id]=receipt;
    expected.taskRefsV1[id]={tasks:{[childId]:{recurringParentId:true,recurrenceSeriesId:true}}};
    if(expected.taskStarts){delete expected.taskStarts[id];if(!Object.keys(expected.taskStarts).length)delete expected.taskStarts;}
    if(native)expected.taskRecurrenceHistoryV1.nativeRoots[id]='generated';
    assert.deepEqual(after,expected,'Only skipped task, successor, references, proof, start and receipt may change');
   };
   await page.waitForFunction(id=>window.WorkBoardPaletteBridge?.readSnapshot()?.tasks?.some(t=>t.id===id),classicId,{timeout:30000});
   await page.evaluate(()=>document.querySelector('.nav-item[data-layout="tasks"]')?.click());
   await page.locator('[data-task-layout="list"]:visible').first().click();
   await page.locator('tr[data-task-id="'+classicId+'"]:visible').first().dblclick();
   await waitVisible('#taskDialog');await expect(page.locator('#taskId')).toHaveValue(classicId);
   await page.locator('#deleteTask').click();
   await waitVisible('#recurringDeleteDialog');
   await page.locator('input[name="recurringDeleteScope"][value="one"]').check();
   await expect(page.locator('#recurringDeleteNote')).toContainText(day(5));
   await expect(page.locator('#confirmRecurringDelete')).toBeEnabled();
   const before=await readRoom();
   await page.locator('#confirmRecurringDelete').click();
   await expect(page.locator('#recurringDeleteDialog')).toBeHidden({timeout:30000});
   await waitSkip(classicId,classicChild);
   const classic=await readRoom();assertSkip(before,classic,classicId,classicChild,day(5),true);
   console.log('Classic pending native root skip and successor proof verified');
   await page.locator('.sidebar').hover({position:{x:20,y:20}});
   const originChoice=page.locator('#wbDisplayChoiceV356 [data-wb-display-choice="modern"]');
   await expect(originChoice).toBeVisible({timeout:30000});await originChoice.click();
   await expect(page.locator('html')).toHaveAttribute('data-wb-display','modern',{timeout:30000});await waitVisible('#originSettingsToggle');
   const originBefore=await readRoom(),record=originBefore.tasks[originId];
   const preview=await dispatch({type:'series.preview-delete',kind:'tasks',id:originId,revision:record.revision});
   assert.equal(preview.ok,true,JSON.stringify(preview));assert.deepEqual(preview.counts,{one:1,following:1,all:1});
   const command={type:'series.delete',kind:'tasks',token:preview.token,scope:'one'};
   const result=await dispatch(command);
   assert.equal(result.ok,true,JSON.stringify(result));assert.deepEqual(result.deletedIds,[originId]);assert.equal(result.createdTaskId,originChild);
   await waitSkip(originId,originChild);
   const final=await readRoom();assertSkip(originBefore,final,originId,originChild,day(9),false);
   assert.equal((await dispatch(command)).ok,false,'Consumed token must reject replay');
   assert.deepEqual(await readRoom(),final);assert.deepEqual(unexpected,[]);
   console.log('Origin pending implicit root skip and replay prevention verified');
   return;
  }
  if(seriesAllDeleteOnly||seriesPartialDeleteOnly){
   const readRoom=async()=>(await db.ref(room).get()).val();
   const waitRows=(ids,present)=>page.waitForFunction(({ids,present})=>{
    const tasks=window.WorkBoardPaletteBridge?.readSnapshot()?.tasks;
    return tasks&&ids.every(id=>tasks.some(t=>t.id===id)===present);
   },{ids,present},{timeout:30000});
   const completeRoot=async id=>{
    await waitRows([id],true);
    const record=(await readRoom()).tasks[id];
    const result=await dispatch({type:'task.update',id,revision:record.revision,title:record.title,assignee:record.assignee,
     status:'\u5b8c\u4e86',priority:record.priority,category:record.category,dueDate:record.dueDate,description:record.description??'',requester:record.requester??''});
    assert.equal(result.ok,true,JSON.stringify(result));
    const current=await readRoom(),child=current.tasks[id].nextRecurringTaskId;
    assert.ok(child);await waitRows([id,child],true);return [id,child];
   };
   const assertDeletion=(before,after,ids)=>{
    const expected=structuredClone(before),deletedAt=after.taskDeletionV1[ids[0]].deletedAt;
    assert.ok(Number.isSafeInteger(deletedAt)&&deletedAt>0);expected.taskDeletionV1??={};
    for(const id of ids){
     expected.taskDeletionV1[id]={actorUid:uid,deletedBy:name,deletedAt,taskRevision:before.tasks[id].revision,
      startRevision:before.taskStarts?.[id]?.revision??0,knowledgeId:'',knowledgeRevision:0};
     delete expected.tasks[id];delete expected.taskRefsV1[id];
     if(expected.taskStarts)delete expected.taskStarts[id];
    }
    if(expected.taskStarts&&!Object.keys(expected.taskStarts).length)delete expected.taskStarts;
    assert.deepEqual(after,expected);
   };
   const assertPartial=(before,after,ids,series)=>{
    const expected=structuredClone(before),deletedAt=after.taskDeletionV1[ids[0]].deletedAt;
    assert.ok(Number.isSafeInteger(deletedAt)&&deletedAt>0);expected.taskDeletionV1??={};
    for(const id of ids){
     expected.taskDeletionV1[id]={actorUid:uid,deletedBy:name,deletedAt,taskRevision:before.tasks[id].revision,
      startRevision:before.taskStarts?.[id]?.revision??0,knowledgeId:'',knowledgeRevision:0,recurrenceSeriesId:series};
     delete expected.tasks[id];if(expected.taskStarts)delete expected.taskStarts[id];
     for(const [target,group] of Object.entries(expected.taskRefsV1)){
      if(group.tasks){delete group.tasks[id];if(!Object.keys(group.tasks).length)delete group.tasks;}
      if(!Object.keys(group).length)delete expected.taskRefsV1[target];
     }
    }
    if(expected.taskStarts&&!Object.keys(expected.taskStarts).length)delete expected.taskStarts;
    assert.deepEqual(after,expected);
   };
   const classicIds=await completeRoot('classic-root');
   await page.evaluate(()=>document.querySelector('.nav-item[data-layout="tasks"]')?.click());
   await page.locator('[data-task-layout="list"]:visible').first().click();
   // The normal task list intentionally excludes completed occurrences.
   // Select the existing completed scope before selecting the completed root.
   const doneFilter=page.locator('.nav-item[data-filter="done"]');
   await doneFilter.evaluate(button=>{if(button.getAttribute('aria-pressed')!=='true')button.click();});
   await expect(doneFilter).toHaveAttribute('aria-pressed','true');
   try{
    await page.locator('[data-bulk-id="classic-root"]:visible').first().check();
   }catch(error){
    const details=await page.evaluate(()=>{
     const snapshot=window.WorkBoardPaletteBridge?.readSnapshot();
     return {doneScope:document.querySelector('.nav-item[data-filter="done"]')?.getAttribute('aria-pressed'),
      rootStatus:snapshot?.tasks?.find(task=>task.id==='classic-root')?.status,
      visibleBulkIds:[...document.querySelectorAll('#listView [data-bulk-id]')].filter(input=>input.getClientRects().length>0).map(input=>input.dataset.bulkId)};
    }).catch(()=>null);
    console.error('Classic whole-series selection failed: '+JSON.stringify(details));
    throw error;
   }
   assert.deepEqual(await page.locator('#listView [data-bulk-id]:checked').evaluateAll(nodes=>nodes.map(node=>node.dataset.bulkId)),['classic-root']);
   await page.locator('[data-bulk-action]:visible').first().selectOption('delete');
   await page.locator('[data-bulk-apply]:visible').first().click();
   await waitVisible('#recurringDeleteDialog');
   await page.locator('input[name="recurringDeleteScope"][value="'+(seriesPartialDeleteOnly?'one':'all')+'"]').check();
   const before=await readRoom();
   await page.locator('#confirmRecurringDelete').click();
   await expect(page.locator('#recurringDeleteDialog')).toBeHidden({timeout:30000});
   if(seriesPartialDeleteOnly){
    await waitRows([classicIds[0]],false);await waitRows([classicIds[1]],true);
    assertPartial(before,await readRoom(),[classicIds[0]],classicIds[0]);
    console.log('Classic single occurrence deletion preserved generated successor');
   }else{
    await waitRows(classicIds,false);assertDeletion(before,await readRoom(),classicIds);
    console.log('Classic whole series deletion preserved unrelated data');
   }
   await doneFilter.evaluate(button=>{if(button.getAttribute('aria-pressed')==='true')button.click();});
   await expect(doneFilter).toHaveAttribute('aria-pressed','false');
   await page.locator('.sidebar').hover({position:{x:20,y:20}});
   const originChoice=page.locator('#wbDisplayChoiceV356 [data-wb-display-choice="modern"]');
   await expect(originChoice).toBeVisible({timeout:30000});await originChoice.click();
   await expect(page.locator('html')).toHaveAttribute('data-wb-display','modern',{timeout:30000});await waitVisible('#originSettingsToggle');
   const originIds=await completeRoot('origin-root'),originBefore=await readRoom(),selected=originBefore.tasks[originIds[1]];
   const preview=await dispatch({type:'series.preview-delete',kind:'tasks',id:selected.id,revision:selected.revision});
   assert.equal(preview.ok,true,JSON.stringify(preview));assert.deepEqual(preview.counts,{one:1,following:1,all:2});
   const removed=await dispatch({type:'series.delete',kind:'tasks',token:preview.token,scope:seriesPartialDeleteOnly?'following':'all'});
   assert.equal(removed.ok,true,JSON.stringify(removed));
   if(seriesPartialDeleteOnly){
    assert.deepEqual(removed.deletedIds,[originIds[1]]);await waitRows([originIds[1]],false);await waitRows([originIds[0]],true);
    assertPartial(originBefore,await readRoom(),[originIds[1]],originIds[0]);
    const historyBefore=await readRoom(),history=historyBefore.tasks[classicIds[1]];
    const historyPreview=await dispatch({type:'series.preview-delete',kind:'tasks',id:history.id,revision:history.revision});
    assert.equal(historyPreview.ok,true,JSON.stringify(historyPreview));
    assert.deepEqual(historyPreview.counts,{one:1,following:1,all:1});
    const historyDelete=await dispatch({type:'series.delete',kind:'tasks',token:historyPreview.token,scope:'all'});
    assert.equal(historyDelete.ok,true,JSON.stringify(historyDelete));await waitRows([history.id],false);
    assertPartial(historyBefore,await readRoom(),[history.id],classicIds[0]);
    const normalBefore=await readRoom();
    page.once('dialog',dialog=>dialog.accept());
    const normal=await dispatch({type:'task.delete',id:'demo-task',revision:normalBefore.tasks['demo-task'].revision});
    assert.equal(normal.ok,true,JSON.stringify(normal));await waitRows(['demo-task'],false);
    const final=await readRoom();
    assert.deepEqual(final.tasks[originIds[0]],normalBefore.tasks[originIds[0]]);
    assert.equal(final.schedules.source.relatedTaskId,'');assert.equal(final.taskRefsV1['demo-task'],undefined);
    for(const id of [...classicIds,originIds[1]])assert.deepEqual(final.taskDeletionV1[id],normalBefore.taskDeletionV1[id]);
    console.log('Origin following, remaining historical series and ordinary deletion verified');
   }else{
    assert.deepEqual(removed.deletedIds,originIds);await waitRows(originIds,false);assertDeletion(originBefore,await readRoom(),originIds);
   }
   assert.deepEqual(unexpected,[]);
   if(!seriesPartialDeleteOnly)console.log('Origin whole series deletion from an implicit-root descendant verified');
   return;
  }
  if(establishedEditOnly){
   const classicId='classic-root',childId='rec-origin-root-'+day(9);
   const readRoom=async()=>(await db.ref(room).get()).val();
   const waitTask=(id,revision)=>page.waitForFunction(({id,revision})=>window.WorkBoardPaletteBridge?.readSnapshot()?.tasks?.some(t=>t.id===id&&t.revision===revision),{id,revision},{timeout:30000});
   const check=async(before,id,mode)=>{
    const old=before.tasks[id];await waitTask(id,old.revision+1);
    const after=await readRoom(),saved=after.tasks[id];
    assert.equal(saved.recurrence,mode);assert.equal(saved.revision,old.revision+1);
    for(const key of ['seriesId','generatedCount','occurrenceDate'])assert.equal(saved.recurrenceRule[key],old.recurrenceRule[key]);
    for(const key of ['status','createdAt','createdBy','nextRecurringTaskId','recurringParentId','operationId','dueDate'])assert.equal(saved[key],old[key]);
    const expected=structuredClone(before);expected.tasks[id]=saved;
    assert.deepEqual(after,expected,'Only the selected task may change, not historical tasks, proof, starts, or references');
    return after;
   };
   await waitTask(classicId,1);await waitTask(childId,1);
   await page.evaluate(()=>document.querySelector('.nav-item[data-layout="tasks"]')?.click());
   await page.locator('[data-task-layout="list"]:visible').first().click();
   await page.locator('tr[data-task-id="'+classicId+'"]:visible').first().dblclick();
   await waitVisible('#taskDialog');await expect(page.locator('#taskId')).toHaveValue(classicId);
   await page.locator('#taskRecurrence').selectOption('weekly');
   const before=await readRoom();
   await page.locator('#taskForm [type="submit"]').click();
   await expect(page.locator('#taskDialog')).toBeHidden({timeout:30000});
   let current=await check(before,classicId,'weekly');
   console.log('Classic legacy implicit root mode changed without resetting historical identity');
   await page.locator('.sidebar').hover({position:{x:20,y:20}});
   const originChoice=page.locator('#wbDisplayChoiceV356 [data-wb-display-choice="modern"]');
   await expect(originChoice).toBeVisible({timeout:30000});await originChoice.click();
   await expect(page.locator('html')).toHaveAttribute('data-wb-display','modern',{timeout:30000});await waitVisible('#originSettingsToggle');
   const record=current.tasks[childId];
   const command={type:'task.update',id:record.id,revision:record.revision,title:record.title,
    assignee:record.assignee,status:record.status,priority:record.priority,category:record.category,dueDate:record.dueDate,dueTime:record.dueTime??'',
    description:record.description??'',requester:record.requester??'',recurrence:'monthlyDay',
    recurrenceRule:{...record.recurrenceRule,monthDay:Number(day(7).slice(-2)),interval:2,selectedDates:[]}};
   const changed=await dispatch(command);assert.equal(changed.ok,true,JSON.stringify(changed));
   current=await check(current,childId,'monthlyDay');
   assert.equal(current.tasks[childId].recurrenceRule.interval,2);
   const stale=await dispatch(command);assert.equal(stale.ok,false);assert.equal(stale.error,'revision-or-relation-mismatch');
   assert.deepEqual(await readRoom(),current);
   assert.deepEqual(unexpected,[]);
   console.log('Origin descendant mode changed; parent, generated count, current occurrence, and replay protection verified');
   return;
  }
  if(nativeEditOnly){
   const id=nativeEditId,readRoom=async()=>(await db.ref(room).get()).val();
   const waitTask=revision=>page.waitForFunction(({id,revision})=>window.WorkBoardPaletteBridge?.readSnapshot()?.tasks?.some(t=>t.id===id&&t.revision===revision),{id,revision},{timeout:30000});
   const check=async(before,revision,mode,title,edge,startDate)=>{
    await waitTask(revision);
    const current=await readRoom(),saved=current.tasks[id];
    assert.equal(saved.revision,revision);assert.equal(saved.recurrence,mode);assert.equal(saved.title,title);
    assert.equal(saved.status,before.tasks[id].status);assert.equal(saved.createdAt,before.tasks[id].createdAt);
    assert.equal(saved.recurrenceRule.seriesId,mode==='none'?'':id);assert.equal(saved.recurrenceRule.generatedCount,0);
    assert.equal(saved.recurrenceRule.occurrenceDate,'');
    const expected=structuredClone(before);expected.tasks[id]=saved;
    if(edge===true)expected.taskRefsV1[id].tasks={[id]:{recurrenceSeriesId:true}};
    if(edge===null)delete expected.taskRefsV1[id].tasks;
    if(startDate!==undefined){
     const start=current.taskStarts[id];
     assert.equal(start.date,startDate);assert.equal(start.revision,before.taskStarts[id].revision+1);assert.equal(start.updatedBy,name);
     expected.taskStarts[id]=start;
    }
    assert.deepEqual(current,expected,'Only the selected task, its self edge and optional start may change');
    return current;
   };
   let step='Classic enable recurrence';
   try{
    await waitTask(1);
    await page.evaluate(()=>document.querySelector('.nav-item[data-layout="tasks"]')?.click());
    await page.locator('[data-task-layout="list"]:visible').first().click();
    await page.locator('tr[data-task-id="'+id+'"]:visible').first().dblclick();
    await waitVisible('#taskDialog');await expect(page.locator('#taskId')).toHaveValue(id);
    await page.locator('#taskTitle').fill('Synthetic enabled root');
    await page.locator('#taskRecurrence').selectOption('daily');
    const startInput=page.locator('#taskStartDateV167'),startGroup=startInput.locator('..'),nextStart=day(1);
    await expect(startInput).toBeEnabled();await expect(startInput).toHaveValue(day(0));
    if(await startGroup.locator('.date-segment-year-v127').count()){
     for(const [index,suffix] of ['\u5e74','\u6708','\u65e5'].entries())
      await startGroup.getByRole('textbox',{name:'\u958b\u59cb\u65e5 '+suffix,exact:true}).fill(nextStart.split('-')[index]);
     await startGroup.getByRole('textbox',{name:'\u958b\u59cb\u65e5 \u65e5',exact:true}).press('Tab');
    }else await startInput.fill(nextStart);
    await expect(startInput).toHaveValue(nextStart);
    const before=await readRoom();
    await page.locator('#taskForm [type="submit"]').click();
    await expect(page.locator('#taskDialog')).toBeHidden({timeout:30000});
    let current=await check(before,2,'daily','Synthetic enabled root',true,nextStart);
    console.log('Classic enabled recurrence, changed title and start in one commit');
    step='Origin change mode';
    await page.locator('.sidebar').hover({position:{x:20,y:20}});
    const originChoice=page.locator('#wbDisplayChoiceV356 [data-wb-display-choice="modern"]');
    await expect(originChoice).toBeVisible({timeout:30000});await originChoice.click();
    await expect(page.locator('html')).toHaveAttribute('data-wb-display','modern',{timeout:30000});await waitVisible('#originSettingsToggle');
    const commandFor=(record,mode,title,rule)=>({type:'task.update',id:record.id,revision:record.revision,title,
     assignee:record.assignee,status:record.status,priority:record.priority,category:record.category,dueDate:record.dueDate??'',dueTime:record.dueTime??'',
     description:record.description??'',requester:record.requester??'',recurrence:mode,recurrenceRule:rule});
    const weekly={anchorDate:day(5),interval:2,weekdays:[new Date(day(5)+'T00:00:00Z').getUTCDay()],endMode:'count',count:3,selectedDates:[]};
    const changed=await dispatch(commandFor(current.tasks[id],'weekly','Synthetic weekly root',weekly));
    assert.equal(changed.ok,true,JSON.stringify(changed));
    current=await check(current,3,'weekly','Synthetic weekly root',undefined);
    assert.equal(current.tasks[id].recurrenceRule.interval,2);assert.equal(current.tasks[id].recurrenceRule.count,3);
    step='Origin disable recurrence';
    const disabled=await dispatch(commandFor(current.tasks[id],'none','Synthetic disabled root',{}));
    assert.equal(disabled.ok,true,JSON.stringify(disabled));
    current=await check(current,4,'none','Synthetic disabled root',null);
    assert.equal(current.taskRecurrenceHistoryV1.nativeRoots[id],'unused');
    assert.equal(current.taskRecurrenceHistoryV1.complete,false);
    assert.deepEqual(current.schedules,schedules);
    assert.deepEqual(current.tasks['demo-task'],task);
    assert.deepEqual(unexpected,[]);
    console.log('Origin changed and disabled recurrence; linked schedule, proof and unrelated data preserved');
   }catch(error){
    console.error('Native recurrence mode edit integration failed at: '+step);
    throw error;
   }
   return;
  }
  if(nativeCreationOnly){
   const readRoom=async()=>(await db.ref(room).get()).val();
   const waitTask=async(title,revision=1)=>{
    await page.waitForFunction(({title,revision})=>window.WorkBoardPaletteBridge?.readSnapshot()?.tasks?.some(t=>t.title===title&&t.revision===revision),{title,revision},{timeout:30000});
    const current=await readRoom();
    const matches=Object.values(current.tasks).filter(t=>t.title===title);
    assert.equal(matches.length,1,'Unique synthetic task: '+title);
    assert.equal(matches[0].revision,revision);
    return matches[0];
   };
   const assertCreated=async(task,active=false)=>{
    assert.match(task.id,/^native-task-v1-[0-9a-f]{32}$/);
    const current=await readRoom();
    assert.equal(current.taskRecurrenceHistoryV1.nativeRoots[task.id],'unused');
    assert.equal(current.taskRecurrenceHistoryV1.complete,false);
    assert.equal(current.taskRecurrenceHistoryV1.protected['demo-task'],true);
    assert.equal(current.taskRefsV1?.[task.id]?.tasks?.[task.id]?.recurrenceSeriesId,active?true:undefined);
    assert.equal(task.recurrenceRule.generatedCount,0);
    assert.equal(task.recurrenceRule.seriesId,active?task.id:'');
   };
   const saveForm=async title=>{
    await waitVisible('#taskDialog');
    await page.locator('#taskTitle').fill(title);
    await expect(page.locator('#taskStartDateV167')).toBeEnabled();
    await page.locator('#taskForm [type="submit"]').click();
    await expect(page.locator('#taskDialog')).toBeHidden({timeout:30000});
    return waitTask(title);
   };
   const submit=async command=>{const result=await dispatch(command);assert.equal(result.ok,true,JSON.stringify(result));return result;};
   let step='Classic creation';
   try{
    await page.evaluate(()=>document.querySelector('.nav-item[data-layout="tasks"]')?.click());
    await page.locator('#newTask').click();
    const classic=await saveForm('Synthetic native Classic');
    await assertCreated(classic);
    step='ToDo promotion';
    await page.evaluate(()=>document.querySelector('.nav-item[data-layout="todos"]')?.click());
    await page.locator('[data-todo-id="todo-native"] .todo-promote-button').click({timeout:30000});
    const promoted=await saveForm('Synthetic native promotion');
    await assertCreated(promoted);
    const privateRows=(await db.ref(privatePath+'/'+uid).get()).val();
    assert.equal(privateRows.todos['todo-native'].completed,true);
    assert.equal(privateRows.todos['todo-native'].revision,2);
    assert.equal(privateRows.todoPromotions['todo-native']['1'].taskId,promoted.id);
    assert.equal(privateRows.todoPromotions['todo-native']['1'].sourceRevision,1);
    step='Schedule to task';
    await page.evaluate(()=>document.querySelector('.nav-item[data-layout="schedule"]')?.click());
    await waitVisible('#scheduleView');
    await page.locator('[data-schedule-id="free"]:visible').first().click();
    await waitVisible('#scheduleDialog');
    await page.locator('#createTaskFromSchedule').click();
    const linked=await saveForm('Synthetic native linked');
    await assertCreated(linked);
    let current=await readRoom();
    assert.equal(current.schedules.free.relatedTaskId,linked.id);
    assert.equal(current.schedules.free.revision,2);
    assert.equal(current.taskRefsV1[linked.id].schedules.free,true);
    step='Origin recurring root with start';
    await page.locator('.sidebar').hover({position:{x:20,y:20}});
    const originChoice=page.locator('#wbDisplayChoiceV356 [data-wb-display-choice="modern"]');
    await expect(originChoice).toBeVisible({timeout:30000});await originChoice.click();
    await expect(page.locator('html')).toHaveAttribute('data-wb-display','modern',{timeout:30000});await waitVisible('#originSettingsToggle');
    const title='Synthetic native Origin';
    const open='\u672a\u7740\u624b',complete='\u5b8c\u4e86',priority='\u4e2d';
    const created=await submit({type:'task.create',revision:0,title,assignee:name,status:open,priority,category:'IT',dueDate:day(8),
     startDate:day(1),startRevision:0,recurrence:'daily',recurrenceRule:{anchorDate:day(8),interval:2,weekdays:[new Date(day(8)+'T00:00:00Z').getUTCDay()],endMode:'count',count:2,selectedDates:[]}});
    const origin=await waitTask(title);assert.equal(created.id,origin.id);await assertCreated(origin,true);
    current=await readRoom();assert.equal(current.taskStarts[origin.id].date,day(1));assert.equal(current.taskStarts[origin.id].revision,1);
    step='Independent duplicate';
    const copied=await submit({type:'task.duplicate',id:origin.id,revision:1});
    const copy=await waitTask('\u30b3\u30d4\u30fc\uff1a'+title);assert.equal(copy.id,copied.id);assert.notEqual(copy.id,origin.id);await assertCreated(copy,true);
    step='Complete new native root';
    const beforeCompletion=await readRoom();
    await submit({type:'task.update',id:origin.id,revision:1,title,assignee:name,status:complete,priority,category:'IT',dueDate:origin.dueDate,
     dueTime:origin.dueTime??'',description:origin.description??'',requester:origin.requester??''});
    // Recurring successors intentionally inherit their parent's title.
    // Wait for the known parent identity, not a unique title.
    await page.waitForFunction(({id,revision})=>window.WorkBoardPaletteBridge?.readSnapshot()?.tasks?.some(t=>t.id===id&&t.revision===revision),{id:origin.id,revision:2},{timeout:30000});
    current=await readRoom();
    const completed=current.tasks[origin.id];
    assert.ok(completed);assert.equal(completed.revision,2);
    assert.equal(completed.status,complete);assert.equal(current.taskRecurrenceHistoryV1.nativeRoots[origin.id],'generated');
    const child=current.tasks[completed.nextRecurringTaskId];
    assert.ok(child);assert.equal(child.recurringParentId,origin.id);assert.equal(child.recurrenceRule.seriesId,origin.id);
    assert.equal(child.id,completed.nextRecurringTaskId);assert.equal(child.id,'rec-'+origin.id+'-'+child.recurrenceRule.occurrenceDate);
    assert.equal(child.title,title);assert.equal(child.status,open);
    assert.equal(child.revision,1);assert.equal(child.recurrenceRule.generatedCount,1);
    assert.deepEqual(Object.values(current.tasks).filter(t=>t.title===title).map(t=>t.id).sort(),[origin.id,child.id].sort());
    const expected=structuredClone(beforeCompletion);
    expected.tasks[origin.id]=completed;expected.tasks[child.id]=child;
    expected.taskRecurrenceHistoryV1.nativeRoots[origin.id]='generated';
    expected.taskRefsV1[child.id]={tasks:{[origin.id]:{nextRecurringTaskId:true}}};
    expected.taskRefsV1[origin.id].tasks[child.id]={recurringParentId:true,recurrenceSeriesId:true};
    assert.deepEqual(current,expected,'Only the parent, successor, three inverse edges and native proof may change');
    assert.equal(current.taskRecurrenceHistoryV1.nativeRoots[copy.id],'unused');
    assert.deepEqual(current.tasks['demo-task'],task);
    for(const id of ['source','legacy-a','legacy-b'])assert.deepEqual(current.schedules[id],schedules[id]);
    assert.equal(Object.keys(current.tasks).length,7);
    assert.deepEqual(unexpected,[]);
    console.log('Native root creation, ToDo receipt, schedule backlink, start date, independent duplicate and first successor verified');
   }catch(error){
    console.error('Native creation integration failed at: '+step);
    throw error;
   }
   return;
  }
  if(recurringOnly){
   const readRoom=async()=>(await db.ref(room).get()).val();
   const complete='\u5b8c\u4e86',open='\u672a\u7740\u624b';
   const classicId='classic-root',originId='origin-root';
   const classicChild='rec-'+classicId+'-'+day(5),originChild='rec-'+originId+'-'+day(9);
   const waitTask=(id,revision,status)=>page.waitForFunction(({id,revision,status})=>{
    const task=window.WorkBoardPaletteBridge?.readSnapshot()?.tasks?.find(t=>t.id===id);
    return task?.revision===revision&&(status===undefined||task.status===status);
   },{id,revision,status},{timeout:30000});
   const notices=[];
   page.on('pageerror',error=>notices.push({kind:'pageerror',message:String(error.message).slice(0,240)}));
   page.on('console',message=>{if(/Write failed:|permission_denied|PERMISSION_DENIED|render failed/.test(message.text()))notices.push({kind:message.type(),message:message.text().slice(0,240)});});
   const assertSuccessor=(before,after,id,childId,occurrence,startDate)=>{
    const old=before.tasks[id],parent=after.tasks[id],child=after.tasks[childId];
    assert.ok(child,'Missing successor '+childId);
    assert.equal(parent.status,complete);assert.equal(parent.revision,old.revision+1);
    assert.ok(parent.completedAt>0);assert.equal(parent.nextRecurringTaskId,childId);
    assert.equal(parent.recurrenceRule.seriesId,old.recurrenceRule.seriesId,'Preserve raw explicit/implicit identity');
    assert.equal(parent.recurrenceRule.generatedCount,1);
    assert.equal(parent.recurrenceRule.occurrenceDate,old.recurrenceRule.occurrenceDate);
    assert.equal(parent.recurrenceRule.anchorDate,old.recurrenceRule.anchorDate);
    assert.equal(child.id,childId);assert.equal(child.status,open);assert.equal(child.revision,1);
    assert.equal(child.recurringParentId,id);assert.equal(child.operationId,childId);
    assert.equal(child.nextRecurringTaskId,'');assert.equal(child.recurrenceRule.seriesId,id);
    assert.equal(child.recurrenceRule.generatedCount,1);assert.equal(child.recurrenceRule.occurrenceDate,occurrence);
    assert.equal(child.recurrenceRule.interval,2);assert.equal(child.dueDate,occurrence);
    assert.equal(child.completedAt,0);assert.equal(child.knowledgeId,'');
    const expected=structuredClone(before);
    expected.tasks[id]=parent;expected.tasks[childId]=child;
    expected.taskRefsV1[childId]={tasks:{[id]:{nextRecurringTaskId:true}}};
    expected.taskRefsV1[id].tasks[childId]={recurringParentId:true,recurrenceSeriesId:true};
    const start=after.taskStarts?.[id];
    assert.deepEqual(start,{date:startDate,revision:(before.taskStarts?.[id]?.revision??0)+1,updatedAt:start?.updatedAt,updatedBy:name});
    assert.ok(Number.isSafeInteger(start.updatedAt)&&start.updatedAt>0);
    expected.taskStarts??={};expected.taskStarts[id]=start;
    assert.deepEqual(after,expected,'Only the parent, successor, three edges and start row may change');
   };
   const assertLeaf=(before,after,id,status,revision)=>{
    const old=before.tasks[id],saved=after.tasks[id];
    assert.equal(saved.status,status);assert.equal(saved.revision,revision);
    assert.equal(saved.nextRecurringTaskId,old.nextRecurringTaskId);
    assert.equal(saved.recurrenceRule.generatedCount,old.recurrenceRule.generatedCount);
    assert.equal(saved.recurrenceRule.seriesId,old.recurrenceRule.seriesId);
    const expected=structuredClone(before);expected.tasks[id]=saved;
    assert.deepEqual(after,expected,'No additional occurrence, start row or relationship may change');
   };
   const commandFor=(record,status,start)=>({type:'task.update',id:record.id,revision:record.revision,
    title:record.title,assignee:record.assignee,status,priority:record.priority,category:record.category,
    dueDate:record.dueDate,dueTime:record.dueTime??'',description:record.description??'',requester:record.requester??'',
    ...(start??{})});
   const submit=async command=>{const result=await dispatch(command);assert.equal(result.ok,true,JSON.stringify(result));return result;};
   let step='fixture';
   try{
    for(const id of Object.keys(tasks))await waitTask(id,1,open);
    step='Classic completion with changed start date';
    await page.evaluate(()=>document.querySelector('.nav-item[data-layout="tasks"]')?.click());
    await page.locator('[data-task-layout="list"]:visible').first().click();
    await page.locator('tr[data-task-id="'+classicId+'"]:visible').first().dblclick();
    await waitVisible('#taskDialog');await expect(page.locator('#taskId')).toHaveValue(classicId);
    const startInput=page.locator('#taskStartDateV167');
    await expect(startInput).toBeEnabled();await expect(startInput).toHaveValue(day(0));
    // Use the visible segmented control if installed, otherwise the native date input.
    const nextStart=day(1),parts=nextStart.split('-');
    const startGroup=page.locator('#taskStartDateV167').locator('..');
    if(await startGroup.locator('.date-segment-year-v127').count()){
     for(const [index,suffix] of ['\u5e74','\u6708','\u65e5'].entries())
      await startGroup.getByRole('textbox',{name:'\u958b\u59cb\u65e5 '+suffix,exact:true}).fill(parts[index]);
     await startGroup.getByRole('textbox',{name:'\u958b\u59cb\u65e5 \u65e5',exact:true}).press('Tab');
    }else await startInput.fill(nextStart);
    await expect(startInput).toHaveValue(nextStart);
    await page.locator('#taskStatus').selectOption(complete);
    const before=await readRoom();
    await page.locator('#taskForm [type="submit"]').click();
    await expect(page.locator('#taskDialog')).toBeHidden({timeout:30000});
    await waitTask(classicId,2,complete);await waitTask(classicChild,1,open);
    let saved=await readRoom();assertSuccessor(before,saved,classicId,classicChild,day(5),nextStart);
    console.log('Classic recurring completion, changed start date and all inverse edges verified');
    step='Origin completion of implicit root';
    await page.locator('.sidebar').hover({position:{x:20,y:20}});
    const originChoice=page.locator('#wbDisplayChoiceV356 [data-wb-display-choice="modern"]');
    await expect(originChoice).toBeVisible({timeout:30000});await originChoice.click();
    await expect(page.locator('html')).toHaveAttribute('data-wb-display','modern',{timeout:30000});await waitVisible('#originSettingsToggle');
    const originBefore=saved,originCommand=commandFor(saved.tasks[originId],complete,{startDate:day(2),startRevision:0});
    const origin=await submit(originCommand);assert.equal(origin.startHandled,true);
    await waitTask(originId,2,complete);await waitTask(originChild,1,open);
    saved=await readRoom();assertSuccessor(originBefore,saved,originId,originChild,day(9),day(2));
    const stale=await dispatch(originCommand);assert.equal(stale.ok,false);assert.equal(stale.error,'revision-or-relation-mismatch');
    assert.deepEqual(await readRoom(),saved,'Repeated stale completion must be rejected without writes');
    console.log('Origin recurring completion, implicit series identity and stale replay rejection verified');
    step='Reopen and recomplete explicit root';
    let previous=saved;
    await submit(commandFor(saved.tasks[classicId],open));await waitTask(classicId,3,open);
    saved=await readRoom();assertLeaf(previous,saved,classicId,open,3);
    previous=saved;
    await submit(commandFor(saved.tasks[classicId],complete));await waitTask(classicId,4,complete);
    saved=await readRoom();assertLeaf(previous,saved,classicId,complete,4);
    step='Reopen and recomplete implicit root with changed start date';
    previous=saved;
    const changedStart=day(3);
    const reopened=await submit(commandFor(saved.tasks[originId],open,{startDate:changedStart,startRevision:1}));
    assert.equal(reopened.startHandled,true);await waitTask(originId,3,open);
    saved=await readRoom();
    const reopenedStart=saved.taskStarts[originId];
    assert.deepEqual(reopenedStart,{date:changedStart,revision:2,updatedAt:reopenedStart.updatedAt,updatedBy:name});
    assert.ok(Number.isSafeInteger(reopenedStart.updatedAt)&&reopenedStart.updatedAt>0);
    const expectedReopen=structuredClone(previous);expectedReopen.taskStarts[originId]=reopenedStart;
    assertLeaf(expectedReopen,saved,originId,open,3);
    previous=saved;
    await submit(commandFor(saved.tasks[originId],complete));await waitTask(originId,4,complete);
    saved=await readRoom();assertLeaf(previous,saved,originId,complete,4);
    console.log('Implicit root reopened with changed start date and recompleted without changing series identity or generating a duplicate');
    step='Complete ended series child';
    previous=saved;
    await submit(commandFor(saved.tasks[originChild],complete));await waitTask(originChild,2,complete);
    saved=await readRoom();assertLeaf(previous,saved,originChild,complete,2);
    assert.deepEqual(unexpected,[]);
    console.log('Reopened task did not duplicate its successor; ended series stopped at its committed count');
   }catch(error){
    const current=await readRoom().catch(()=>null);
    const ui=await page.evaluate(()=>({dialogOpen:document.getElementById('taskDialog')?.open??null,
     taskId:document.getElementById('taskId')?.value??null,status:document.getElementById('taskStatus')?.value??null,
     startDate:document.getElementById('taskStartDateV167')?.value??null,toast:document.getElementById('toast')?.textContent??null})).catch(()=>null);
    console.error('Recurring browser diagnostic: '+JSON.stringify({step,ui,notices:notices.slice(-8),tasks:Object.values(current?.tasks??{}).map(t=>({id:t.id,status:t.status,revision:t.revision,next:t.nextRecurringTaskId??'',generated:t.recurrenceRule?.generatedCount??null})),taskStarts:current?.taskStarts??{}}));
    throw error;
   }
   return;
  }
  if(taskBulkDeleteOnly){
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
      notices:window.__bulkDeleteTestNotices??[]};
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
test('formal recurring completion uses Classic form and Origin shared writer',{timeout:240000},()=>runScheduleIntegration({recurringOnly:true}));
test('formal native root creation uses all existing board writers',{timeout:240000},()=>runScheduleIntegration({nativeCreationOnly:true}));
test('formal native root mode edit uses Classic form and Origin shared writer',{timeout:240000},()=>runScheduleIntegration({nativeEditOnly:true}));
test('whole series deletion uses Classic scope dialog and Origin shared writer',{timeout:240000},()=>runScheduleIntegration({seriesAllDeleteOnly:true}));

test('partial series deletion uses Classic scope dialog and Origin shared writer',{timeout:240000},()=>runScheduleIntegration({seriesPartialDeleteOnly:true}));

test('skip series deletion generates the next task through Classic and Origin',{timeout:240000},()=>runScheduleIntegration({seriesSkipOnly:true}));

test('established recurrence mode edit uses Classic form and Origin shared writer',{timeout:240000},()=>runScheduleIntegration({establishedEditOnly:true}));
