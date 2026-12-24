// New isolated visible UI proof. Never run against a live room or Auth project.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {requireNativeLoginPreviewEnvironment,startNativeLoginPreviewServer} from './native-login-preview-server-v1.mjs';
import {encodeSharedLabels} from '../board-shared-labels-v1.mjs';
import {composeFormalMessagingRules} from '../security/compose-formal-messaging-rules.mjs';
import {createFirebaseMessagingConversationService} from '../security/messaging-conversation-service.mjs';
import {createFirebaseMessagingMutationService} from '../security/messaging-mutation-service.mjs';
import {createFirebaseMessagingHistoryService} from '../security/messaging-history-service.mjs';
import {createFirebaseMessagingDirectoryServices} from '../security/messaging-directory-service.mjs';
import {createMessagingApiHandler} from '../security/messaging-api-handler.mjs';
import {buildWorkflowDependencyOrder,planWorkflowDuplicateMerge,validWorkflowDuplicates} from '../board-workflow-scope-v1.mjs';

requireNativeLoginPreviewEnvironment();
const project='demo-task-kanri-native-login',roomId='test-native-login-preview-v1';
const uid='demo-editor',name='DemoEditor',email='editor@example.invalid',password='DemoOnly-Editor!1';
const task=(id,extra={})=>({id,title:'Synthetic '+id,assignee:name,status:'未着手',priority:'中',category:'IT',
 revision:1,createdAt:10,updatedAt:10,createdBy:name,updatedBy:name,recurrence:'none',...extra});

async function runWorkflowIntegration({deletionOnly=false,modeOnly=false,dependencyOnly=false,dependencyScoped=false,archiveScoped=false,archiveOnly=false,duplicateScoped=false,mergeOnly=false,personalOnly=false,messageLinkOnly=false}={}){
 const {initializeApp,deleteApp}=await import('firebase-admin/app');
 const {getAuth}=await import('firebase-admin/auth');
 const {getDatabase}=await import('firebase-admin/database');
 const {chromium,expect}=await import('@playwright/test');
 const {initializeTestEnvironment,assertFails}=await import('@firebase/rules-unit-testing');
 const {ref,get}=await import('firebase/database');
 const channel=process.env.TASK_KANRI_TEST_BROWSER_CHANNEL??'chromium';
 if(!['chromium','chrome','msedge'].includes(channel))throw Error('Unsupported browser channel');
 const executablePath=process.env.TASK_KANRI_TEST_CHROMIUM_EXECUTABLE;
 const sdkDir=process.env.TASK_KANRI_TEST_PINNED_SDK_DIR;
 const sdkFiles=new Set(['firebase-app.js','firebase-auth.js','firebase-database.js']);
 const app=initializeApp({projectId:project,databaseURL:'https://'+project+'.firebaseio.com'},'native-login-workflow-browser');
 const auth=getAuth(app),db=getDatabase(app),access='boardAccessV1/'+roomId,room='rooms/'+roomId,privatePath='boardPrivateV1/'+roomId;
 const candidate=name=>JSON.parse(readFileSync(new URL('../security/database.rules.'+name+'.candidate.json',import.meta.url),'utf8'));
 const messagingRoots=['messagingControlV1','messagingAccessV1','messagingRosterV1','messagingV1'];
 let created=false,seeded=false,browser,server,rulesEnv;
 try{
  // The CLI default instance may differ from the preview's explicit namespace.
  // Load the actual candidate into that exact demo namespace before any app access.
  rulesEnv=await initializeTestEnvironment({projectId:project,database:{host:'127.0.0.1',port:9017,
   rules:JSON.stringify(messageLinkOnly?composeFormalMessagingRules(candidate('firebase-native-login-v1'),candidate('messaging')):candidate('firebase-native-login-v1'))}});
  browser=await chromium.launch({headless:true,...(executablePath?{executablePath}:{channel})});
  for(const path of [access,room,privatePath,...messagingRoots])assert.equal((await db.ref(path).get()).exists(),false,'Dedicated demo fixture must be empty');
  await auth.createUser({uid,email,password,emailVerified:true});created=true;
  // Exercise an active occurrence; future-start tasks intentionally stay
  // out of both ordinary task lists until their start date.
  const tokyoClock=Date.now()+9*3600000;
  const dateAt=offset=>new Date(tokyoClock+offset*86400000).toISOString().slice(0,10);
  const day=dateAt(0),anchorDate=dateAt(-2),weekday=new Date(anchorDate+'T00:00:00Z').getUTCDay();
  const rootId='root-task',childId='rec-'+rootId+'-'+day,peer='peer-task';
  const rule={interval:2,weekdays:[weekday],nth:'1',weekday,monthDay:Number(anchorDate.slice(-2)),anchorDate,
   occurrenceDate:anchorDate,seriesId:rootId,endMode:'count',count:4,endDate:'',generatedCount:1};
  const initial={
   meta:{sharedV1:{users:encodeSharedLabels([name],'users'),categories:encodeSharedLabels(['IT'],'categories'),roomName:'Synthetic workflow integration'}},
   tasks:{
    [rootId]:task(rootId,{status:'完了',completedAt:20,recurrence:'daily',dueDate:rule.occurrenceDate,recurrenceRule:rule,nextRecurringTaskId:childId}),
    [childId]:task(childId,{recurrence:'daily',dueDate:day,recurrenceRule:{...rule,occurrenceDate:day},recurringParentId:rootId,operationId:childId}),
    [peer]:task(peer),other:task('other')
   },
   taskRefsV1:{[rootId]:{tasks:{[rootId]:{recurrenceSeriesId:true},[childId]:{recurringParentId:true,recurrenceSeriesId:true}}},
    [childId]:{tasks:{[rootId]:{nextRecurringTaskId:true}}}},
   taskRefsV1Meta:{version:1,complete:true,initialTaskCount:4,initialScheduleCount:0,initialLinkedSchedules:0,initialLinkedTaskReferences:4},
   taskRecurrenceHistoryV1:{version:1,complete:false,partialDeleteGuardComplete:true,protected:{[rootId]:true,[childId]:true,[peer]:true,other:true}},
   taskStarts:{[childId]:{date:dateAt(-1),revision:1,updatedAt:10,updatedBy:name}}
  };
  const originRoot='origin-root',originChild='rec-'+originRoot+'-'+day;
  if(deletionOnly||modeOnly){
   for(const [source,id] of [[rootId,originRoot],[childId,originChild]]){
    const row=structuredClone(initial.tasks[source]);row.id=id;row.title='Synthetic '+id;
    row.recurrenceRule.seriesId=originRoot;
    if(source===rootId)row.nextRecurringTaskId=originChild;
    else{row.recurringParentId=originRoot;row.operationId=originChild;}
    initial.tasks[id]=row;initial.taskRecurrenceHistoryV1.protected[id]=true;
   }
   initial.taskRefsV1[originRoot]={tasks:{[originRoot]:{recurrenceSeriesId:true},[originChild]:{recurringParentId:true,recurrenceSeriesId:true}}};
   initial.taskRefsV1[originChild]={tasks:{[originRoot]:{nextRecurringTaskId:true}}};
   initial.taskRefsV1Meta.initialTaskCount+=2;initial.taskRefsV1Meta.initialLinkedTaskReferences+=4;
   initial.workflowSharedV1={relations:{[peer]:{other:true},other:{[peer]:true}},relationRevision:1};
   initial.workflowRelationRevisionV1={revision:1,taskId:peer,peerId:'other',linked:true,empty:false};
   initial.workflowRelationGuardV1=true;
   if(dependencyScoped){
    const graph={[peer]:{other:true}};
    initial.workflowSharedV1.dependencies=graph;
    initial.workflowSharedV1.dependencyRevision=0;
    initial.workflowDependencyRevisionV1={revision:0,slot:'b',taskId:'',peerId:'',linked:false};
    initial.workflowDependencyOrderV1={b:buildWorkflowDependencyOrder(graph)};
   }
   if(archiveScoped){
    initial.tasks[peer].status='完了';initial.tasks[peer].completedAt=20;
    initial.workflowSharedV1.archives={[peer]:{archivedAt:30,archivedBy:name,reason:'manual'}};
   }
   // Actual form saves carry the canonical ordinary fields. Seed them only
   // for the new mode-edit scenario, not the accepted deletion fixture.
   if(modeOnly)for(const id of [rootId,childId,originRoot,originChild]){
    const row=initial.tasks[id];
    Object.assign(row,{description:'',requester:'',dueTime:'',pinned:false,completedAt:row.completedAt??0,completedMemo:'',knowledgeId:'',nextRecurringTaskId:row.nextRecurringTaskId??'',recurringParentId:row.recurringParentId??'',operationId:row.operationId??''});
   }
  }
  if(dependencyOnly||archiveOnly||mergeOnly){
   const graph={[peer]:{other:true}};
   initial.workflowSharedV1={dependencies:graph,dependencyRevision:0,relations:{[peer]:{other:true},other:{[peer]:true}},relationRevision:1};
   initial.workflowDependencyRevisionV1={revision:0,slot:'b',taskId:'',peerId:'',linked:false};
   initial.workflowDependencyOrderV1={b:buildWorkflowDependencyOrder(graph)};
   initial.workflowRelationRevisionV1={revision:1,taskId:peer,peerId:'other',linked:true,empty:false};
   initial.workflowRelationGuardV1=true;
  }
  if(duplicateScoped){
   // One completed merge between two ordinary tasks, outside every series.
   Object.assign(initial.tasks,{'old-source':task('old-source',{status:'完了',completedAt:20,duplicateOf:'old-target'}),'old-target':task('old-target')});
   initial.taskRefsV1['old-target']={duplicates:{'old-source':true}};
   initial.taskRefsV1Meta.initialTaskCount+=2;initial.taskRefsV1Meta.initialLinkedTaskReferences+=1;
   Object.assign(initial.taskRecurrenceHistoryV1.protected,{'old-source':true,'old-target':true});
   initial.workflowSharedV1.duplicates={'old-source':{targetId:'old-target',mergedAt:30,mergedBy:name}};
   initial.workflowSharedV1.archives={...initial.workflowSharedV1.archives,'old-source':{archivedAt:30,archivedBy:name,reason:'duplicate'}};
  }
  if(mergeOnly)for(const [source,target] of [['classic-source','classic-target'],['origin-source','origin-target']]){
   initial.tasks[source]=task(source,{description:'Source text',tags:['source'],comments:[{id:'c1',author:name,text:'Source comment',createdAt:11}]});
   initial.tasks[target]=task(target,{description:'Target text',tags:['target']});
   for(const id of [source,target])initial.taskRecurrenceHistoryV1.protected[id]=true;
   initial.taskRefsV1Meta.initialTaskCount+=2;
   // The source is related to a live recurring occurrence, which must survive.
   for(const [a,b] of [[source,childId],[childId,source]])(initial.workflowSharedV1.relations[a]??={})[b]=true;
  }
  // Personal records must work for the least-privileged approved role.
  const own=privatePath+'/'+uid,inboxEvent={taskId:peer,type:'assign',title:'Synthetic notice',body:'Synthetic body',actor:'Other',createdAt:Date.now()-60000,readAt:0};
  const colleague={workflowV1:{reminders:{[peer]:{at:1000,note:'Other user',updatedAt:10}}}};
  await db.ref().update({[access]:{[uid]:{approved:true,role:personalOnly?'viewer':'editor',displayName:name}},[room]:initial,
   ...(personalOnly?{[privatePath]:{[uid]:{workflowV1:{inbox:{notice:inboxEvent}}},'other-uid':colleague}}:{})});seeded=true;
  await assertFails(get(ref(rulesEnv.unauthenticatedContext().database(),room+'/tasks')));
  server=await startNativeLoginPreviewServer({port:0,enableFormalWrites:true});
  const context=await browser.newContext({serviceWorkers:'block',viewport:{width:1366,height:900},timezoneId:'Asia/Tokyo',
   // The preview's own policy has no messaging endpoint; that request is answered below, never sent.
   ...(messageLinkOnly?{bypassCSP:true}:{})});
  const page=await context.newPage(),unexpected=[];
  await context.route('**/*',route=>{
   const u=new URL(route.request().url());
   if(u.origin===new URL(server.url).origin||['http://127.0.0.1:9097','http://127.0.0.1:9017'].includes(u.origin))return route.continue();
   if(u.origin==='https://www.gstatic.com'&&u.pathname.startsWith('/firebasejs/10.12.5/')){
    const file=u.pathname.split('/').pop();
    if(sdkDir&&sdkFiles.has(file))return route.fulfill({status:200,contentType:'text/javascript',body:readFileSync(resolve(sdkDir,file))});
    return route.continue();
   }
   unexpected.push(u.origin);return route.abort();
  });
  const waitVisible=selector=>page.locator(selector).waitFor({state:'visible',timeout:30000});
  const roomRead=async()=>(await db.ref(room).get()).val();
  const assertState=async(revision,from,to,linked)=>{
   const expected=structuredClone(initial);
   expected.workflowRelationRevisionV1={revision,taskId:from,peerId:to,linked,empty:!linked};
   if(linked)expected.workflowSharedV1={relations:{[from]:{[to]:true},[to]:{[from]:true}},relationRevision:revision};
   // Wait for the actual acknowledged server state, not merely optimistically painted UI.
   await expect.poll(async()=>await roomRead(),{timeout:15000}).toEqual(expected);
   assert.deepEqual(await roomRead(),expected,'Recurrence, references, starts and unrelated tasks must remain unchanged');
   assert.equal((await db.ref(privatePath).get()).exists(),false);
  };
  const endpoint='https://abcdefghijklmnopqrst.supabase.co/functions/v1/workboard-messaging';
  const person='p_'+'1'.repeat(32),selfId='self_'+person,sourceTitle='Synthetic task from a message';let sourceId;
  if(messageLinkOnly){
   await db.ref().update({'messagingControlV1/enabled':true,['messagingRosterV1/'+roomId]:{revision:1,people:{[person]:{displayName:name}}},
    ['messagingAccessV1/'+roomId+'/'+uid]:{uid,roomId,personId:person,displayName:name,approved:true,active:true}});
   // The real server services run in this process against the demo emulator,
   // with the same scoped Admin override as the Edge Function.
   let serial=0;
   const withActorDatabase=async(override,operation)=>{
    const actor=initializeApp({projectId:project,databaseURL:'https://'+project+'.firebaseio.com',databaseAuthVariableOverride:override},'message-link-'+ ++serial);
    try{return await operation(getDatabase(actor));}finally{await deleteApp(actor);}
   };
   const services=auth=>({history:createFirebaseMessagingHistoryService({auth,database:db}),mutation:createFirebaseMessagingMutationService({auth,database:db,withActorDatabase,digestKey:new Uint8Array(32).fill(7)}),
    directory:createFirebaseMessagingDirectoryServices({auth,database:db}).directory,conversations:createFirebaseMessagingConversationService({auth,database:db,withActorDatabase})});
   const seed=services({verifyIdToken:async()=>({uid})}),request={token:'synthetic',roomId,conversationId:selfId,expectedPersonId:person};
   assert.equal((await seed.conversations.execute({...request,command:{type:'openSelf'}})).status,'ok');
   const sent=await seed.mutation.mutate({...request,command:{type:'send',requestId:'q_'+'a'.repeat(32),input:{body:sourceTitle+'\nReview summary',refs:[],attachmentIds:[],replyTo:null}}});
   assert.equal(sent.status,'sent');sourceId=sent.id;
   const handler=createMessagingApiHandler({allowedOrigins:['https://origin.example'],...services(auth)}),pageOrigin=new URL(server.url).origin;
   await context.route(endpoint,async route=>{
    const incoming=route.request(),cors={'access-control-allow-origin':pageOrigin,'access-control-allow-headers':'authorization,content-type,x-region','access-control-allow-methods':'POST'};
    if(incoming.method()==='OPTIONS')return route.fulfill({status:204,headers:cors});
    const answer=await handler(new Request(endpoint,{method:'POST',headers:{Origin:'https://origin.example',Authorization:incoming.headers().authorization??'','Content-Type':'application/json'},body:incoming.postData()}));
    return route.fulfill({status:answer.status,headers:{...cors,'content-type':'application/json'},body:await answer.text()});
   });
  }
  await page.goto(server.url);await waitVisible('#wbNativeLoginForm');
  // The preview starts with messaging off; this case turns it on before sign-in.
  if(messageLinkOnly)await page.evaluate(endpoint=>{window.WORK_BOARD_MESSAGING=Object.freeze({enabled:true,endpoint,attachmentsEnabled:false,recordLinksEnabled:true});},endpoint);
  await page.fill('#wbNativeEmail',email);await page.fill('#wbNativePassword',password);await page.click('#wbNativeSignIn');
  await page.waitForFunction(uid=>window.WorkBoardStorageV1?.readScope()?.uid===uid&&window.WORK_BOARD_CORE_READY===true&&window.WORK_BOARD_ASSETS_READY===true&&window.WorkBoardPaletteBridge?.readSnapshot()?.connectionMode==='remote-online'&&window.WorkBoardWorkflowV152?.dependencyStateReady(),uid,{timeout:60000});
  await page.waitForFunction(id=>window.WorkBoardPaletteBridge?.readSnapshot()?.tasks?.some(t=>t.id===id),childId,{timeout:30000});
  assert.deepEqual(await roomRead(),initial);
  await expect(page.locator('html')).toHaveAttribute('data-wb-display','classic');
  // Use the existing navigation activation (as in the isolated schedule
  // harness), not the unrelated animated sidebar pointer transition.
  await page.evaluate(()=>document.querySelector('.nav-item[data-layout="tasks"]')?.click());
  await expect(page.locator('.nav-item[data-layout="tasks"]')).toHaveAttribute('aria-current','page');
  await page.locator('[data-task-layout="list"]').press('Enter');
  await expect(page.locator('[data-task-layout="list"]')).toHaveAttribute('aria-pressed','true');
  if(messageLinkOnly){
   // The product refuses messaging on an emulator board; lift that only here.
   await page.evaluate(()=>{const base=window.WorkBoardPaletteBridge;window.WorkBoardPaletteBridge={...base,getMessagingConnection(){
    const test=window.WORK_BOARD_TEST;window.WORK_BOARD_TEST=undefined;try{return base.getMessagingConnection();}finally{window.WORK_BOARD_TEST=test;}}};});
   await page.locator('.sidebar').hover({position:{x:20,y:20}});
   await page.locator('#wbDisplayChoiceV356 [data-wb-display-choice="modern"]').click();
   await expect(page.locator('html')).toHaveAttribute('data-wb-display','modern',{timeout:30000});
   const root=page.locator('#modernOriginRoot'),dialog=root.locator('dialog.origin-message-host'),submit=root.locator('#sheet button[form=editForm]');
   const source=dialog.locator('.om-message[data-message-id="'+sourceId+'"]');
   const startDraft=async kind=>{
    if(!await dialog.evaluate(el=>el.open))await root.locator('.origin-message-trigger').click();
    await dialog.getByRole('button',{name:/^自分宛てメッセージ/}).first().click();
    await source.locator('.om-message-body').click({button:'right'});
    await page.getByRole('group',{name:'メッセージの操作',exact:true}).getByRole('button',{name:'その他',exact:true}).click();
    await dialog.getByRole('button',{name:kind==='tasks'?'タスクを作成':'予定を作成',exact:true}).click();
    const form=root.locator('#editForm[data-kind="'+kind+'"]');await expect(form.locator('[name=title]')).toHaveValue(sourceTitle);return form;
   };
   const rows=async collection=>Object.values((await db.ref(room+'/'+collection).get()).val()??{}).filter(row=>row.title===sourceTitle);
   const count=(collection,n)=>expect.poll(async()=>(await rows(collection)).length,{timeout:15000}).toBe(n);
   const links=async type=>(await db.ref('messagingV1/'+roomId+'/recordLinks/'+type).get()).val()??{};
   const assertLinked=async(type,collection)=>{
    const stored=await links(type);assert.deepEqual(Object.keys(stored).sort(),(await rows(collection)).map(row=>row.id).sort());
    for(const row of Object.values(stored))assert.deepEqual({...row,createdAt:Number.isSafeInteger(row.createdAt)},{conversationId:selfId,messageId:sourceId,createdBy:person,createdAt:true});
   };
   const prompts=[];let answer=true;page.on('dialog',d=>{prompts.push(d.message());void (answer?d.accept():d.dismiss());});
   // A plain task, a task with a start date, one schedule and a three-day batch.
   await startDraft('tasks');await submit.click();await count('tasks',1);await assertLinked('task','tasks');
   await (await startDraft('tasks')).locator('[name=startDate]').fill(dateAt(0));await submit.click();await count('tasks',2);await assertLinked('task','tasks');
   const started=(await rows('tasks')).map(row=>row.id);
   assert.equal(Object.keys((await db.ref(room+'/taskStarts').get()).val()).filter(id=>started.includes(id)).length,1);
   await startDraft('events');await submit.click();await count('schedules',1);await assertLinked('schedule','schedules');
   const batch=await startDraft('events');
   await batch.locator('.origin-batch-options summary').click();await batch.locator('[name=batchEnabled]').check();await batch.locator('[name=batchCount]').fill('3');
   await batch.getByRole('button',{name:'作成日を確認'}).click();await expect(batch.locator('#originBatchReview')).toContainText('3件の作成日');
   await submit.click();await count('schedules',4);await assertLinked('schedule','schedules');
   assert.equal(prompts.some(text=>text.includes('リンク')),false);
   // The detail opens the source message.
   if(await dialog.evaluate(el=>el.open))await dialog.getByRole('button',{name:'メッセージを閉じる',exact:true}).click();
   await root.locator('#desktopNav [data-route=tasks]').click();
   await root.locator('.origin-task-collection .item-name',{hasText:sourceTitle}).first().click();
   await root.locator('#sheet .origin-message-link').click();await expect(source).toBeFocused();
   // The source disappears while the editor is open: nothing is half-saved.
   await startDraft('tasks');const message='messagingV1/'+roomId+'/messages/'+selfId+'/'+sourceId,stored=(await db.ref(message).get()).val();
   await db.ref(message).set({id:stored.id,senderId:stored.senderId,createdAt:stored.createdAt,revision:stored.revision+1,deletedAt:Date.now()});
   answer=false;await submit.click();
   await expect(root.getByText('元メッセージへのリンクを付けられないため、保存を中止しました。',{exact:false}).first()).toBeVisible();
   assert.ok(prompts.at(-1).includes('リンクなしで保存しますか'));assert.equal((await rows('tasks')).length,2);
   await expect(root.locator('#editForm [name=title]')).toHaveValue(sourceTitle);
   answer=true;await submit.click();await count('tasks',3);
   await expect(root.getByText('元メッセージへのリンクは付けずに保存しました。',{exact:false}).first()).toBeVisible();
   assert.equal(Object.keys(await links('task')).length,2);
   // Losing board approval ends messaging together with the board.
   await db.ref(access+'/'+uid+'/approved').set(false);
   await expect(page.locator('dialog.origin-message-host')).toHaveCount(0,{timeout:15000});
   await expect(page.locator('.origin-message-trigger')).toHaveCount(0);
   assert.deepEqual(unexpected,[]);
   console.log('Records and their source links are saved together from visible messaging controls');
   return;
  }
  if(personalOnly){
   const ownRead=async()=>(await db.ref(own).get()).val()??{};
   const ownFlow=async()=>(await ownRead()).workflowV1??{};
   const openDetail=id=>page.locator('tr[data-task-id="'+id+'"]:visible').first().press('Enter');
   const waitReady=()=>page.waitForFunction(uid=>window.WorkBoardStorageV1?.readScope()?.uid===uid&&window.WORK_BOARD_CORE_READY===true&&window.WORK_BOARD_ASSETS_READY===true&&window.WorkBoardPaletteBridge?.readSnapshot()?.connectionMode==='remote-online'&&window.WorkBoardWorkflowV152?.dependencyStateReady(),uid,{timeout:60000});
   // Nothing outside the signed-in user's own subtree may ever change.
   const assertIsolated=async()=>{
    assert.deepEqual(await roomRead(),initial,'Shared room records must stay unchanged');
    assert.deepEqual((await db.ref(privatePath+'/other-uid').get()).val(),colleague,'Another user\'s records must stay unchanged');
   };
   // Classic reminder: create, then clear.
   await openDetail(childId);
   await page.locator('#detailBody .task-detail-tab-v149[data-tab="tools"]').press('Enter');
   const reminder=page.locator('#detailBody .workflow-reminder-v152');
   await expect(reminder).toBeVisible();
   await reminder.locator('[data-reminder-at-v152]').fill(dateAt(1)+'T10:30');
   await reminder.locator('[data-reminder-note-v152]').fill('Classic note');
   await reminder.locator('[data-save-reminder-v152]').click();
   await expect.poll(async()=>(await ownFlow()).reminders?.[childId]?.note,{timeout:15000}).toBe('Classic note');
   assert.equal((await ownFlow()).reminders[childId].at,Date.parse(dateAt(1)+'T10:30:00+09:00'));
   await reminder.locator('[data-clear-reminder-v152]').click();
   await expect.poll(async()=>(await ownFlow()).reminders??null,{timeout:15000}).toBe(null);
   await assertIsolated();
   console.log('Classic visible reminder create/clear persisted for the viewer only');
   // Classic inbox: read, then unread.
   await page.evaluate(()=>document.querySelector('.nav-item[data-layout="today"]')?.click());
   await page.locator('#todayView [data-open-personal-inbox-v153]').click();
   const drawer=page.locator('.workflow-inbox-shell-v153');await expect(drawer).toBeVisible();
   await drawer.locator('[data-inbox-filter-v153="all"]').click();
   for(const read of [true,false]){
    await drawer.locator('[data-inbox-read-v153="notice"]').click();
    await expect.poll(async()=>(await ownFlow()).inbox.notice.readAt>0,{timeout:15000}).toBe(read);
    await expect(drawer.locator('.workflow-inbox-item-v152')).toHaveClass(read?/is-read/:/is-unread/);
   }
   assert.deepEqual((await ownFlow()).inbox.notice,inboxEvent);
   await drawer.locator('button[data-close-inbox-v153]').click();
   console.log('Classic visible inbox read state persisted');
   // A colleague's change arrives through the existing task subscription. This
   // viewer alone derives and stores the notices; no colleague writes here.
   const notices=async()=>Object.entries((await ownFlow()).inbox).filter(([id])=>id!=='notice').map(([id,e])=>[id,e.actor,e.body,e.readAt>0]).sort();
   const colleagueChange=async patch=>{initial.tasks[peer]={...initial.tasks[peer],...patch,revision:initial.tasks[peer].revision+1};await db.ref(room+'/tasks/'+peer).set(initial.tasks[peer]);};
   const at=Date.now(),statusRow={id:'h-status',author:'Other',text:'状態を「未着手」から「対応中」へ変更しました。',createdAt:at},commentRow={id:'c-other',author:'Other',type:'作業メモ',text:'@'+name+' 確認をお願いします',createdAt:at+1};
   await colleagueChange({status:'対応中',updatedAt:at,history:[statusRow],comments:[commentRow]});
   const first=[['mention_'+peer+'_c-other_'+name,'Other','Other：'+commentRow.text,false],['status_'+peer+'_h-status','Other','未着手 → 対応中｜Synthetic '+peer,false]];
   await expect.poll(notices,{timeout:15000}).toEqual(first);
   await page.locator('#todayView [data-open-personal-inbox-v153]').click();
   await drawer.locator('[data-inbox-read-v153="'+first[0][0]+'"]').click();
   await expect.poll(notices,{timeout:15000}).toEqual([[...first[0].slice(0,3),true],first[1]]);
   await drawer.locator('[data-inbox-read-v153="'+first[1][0]+'"]').click();
   const bothRead=first.map(row=>[...row.slice(0,3),true]);await expect.poll(notices,{timeout:15000}).toEqual(bothRead);
   await drawer.locator('button[data-close-inbox-v153]').click();
   // An unrelated later change must not recreate or reopen a read notice.
   await colleagueChange({priority:'高'});await page.waitForTimeout(1500);assert.deepEqual(await notices(),bothRead);
   await assertIsolated();
   console.log('Own notices were derived once from a colleague change and kept their read state');
   // Classic ToDo.
   await page.evaluate(()=>document.querySelector('.nav-item[data-layout="todos"]')?.click());
   const todoForm=page.locator('#todoView [data-todo-form]');
   await todoForm.locator('input').first().fill('Synthetic own todo');await todoForm.locator('button[type="submit"]').click();
   await expect.poll(async()=>Object.values((await ownRead()).todos??{}).map(t=>[t.text,t.owner,t.revision]),{timeout:15000}).toEqual([['Synthetic own todo',name,1]]);
   await page.evaluate(()=>document.querySelector('.nav-item[data-layout="tasks"]')?.click());
   // Classic personal status list.
   await page.locator('[data-task-layout="board"]').press('Enter');
   await page.locator('#boardView [data-add-status]').click({timeout:10000});
   await page.locator('#newStatusName').fill('返信待ち');
   await page.locator('#statusManageDialog button[type="submit"]').click();
   await expect.poll(async()=>(await ownRead()).statusSettings?.statuses?.includes('返信待ち'),{timeout:15000}).toBe(true);
   await page.locator('#closeStatusManage').click();
   await assertIsolated();
   console.log('Classic visible personal status saved');
   // The personal gate must not open any shared command for a viewer.
   assert.deepEqual(await page.evaluate(async([id,other])=>{
    const w=window.WorkBoardWorkflowV152;
    return [await w.writeDependencies(id,[other],[]),await w.writeRelations(id,[other],[]),await w.archiveTask(other)].map(r=>r.error);
   },[childId,peer]),Array(3).fill('write-not-available'));
   await assertIsolated();
   // Origin reminder, inbox and task view.
   await page.locator('.sidebar').hover({position:{x:20,y:20}});
   await page.locator('#wbDisplayChoiceV356 [data-wb-display-choice="modern"]').click();
   await expect(page.locator('html')).toHaveAttribute('data-wb-display','modern',{timeout:30000});
   await waitVisible('#originSettingsToggle');
   await page.locator('#originInboxButton').click();
   const row=page.locator('[data-inbox-id="notice"]');
   await row.locator('[data-action="origin-inbox-read"]').click();
   await expect.poll(async()=>(await ownFlow()).inbox.notice.readAt>0,{timeout:15000}).toBe(true);
   await page.keyboard.press('Escape');
   await page.locator('#desktopNav [data-route="tasks"]').click();
   await page.locator('#groupSelect').selectOption('assignee');
   await page.locator('#originTaskSort').selectOption('priority');
   await expect.poll(async()=>{const v=(await ownFlow()).savedView;return [v?.taskGrouping,v?.columnSort?.key];},{timeout:15000}).toEqual(['assignee','priority']);
   await page.locator('.origin-task-collection .item-name[data-action="open"][data-id="'+childId+'"]').click();
   const workflow=page.locator('#originWorkflow');await workflow.locator('summary').click();
   const section=workflow.locator('[data-origin-workflow-kind="reminder"]');
   await section.locator('[name="reminderAt"]').fill(dateAt(2)+'T09:15');
   await section.locator('[name="reminderNote"]').fill('Origin note');
   await section.locator('[data-action="workflow-reminder"]').click();
   await expect.poll(async()=>(await ownFlow()).reminders?.[childId]?.note,{timeout:15000}).toBe('Origin note');
   await assertIsolated();
   const saved=await ownRead();
   console.log('Origin visible reminder, inbox and task view persisted');
   // A reload must restore the stored choices and must not write anything.
   await page.reload();await waitReady();await waitVisible('#originSettingsToggle');
   await page.locator('#desktopNav [data-route="tasks"]').click();
   await expect(page.locator('#groupSelect')).toHaveValue('assignee');
   await expect(page.locator('#originTaskSort')).toHaveValue('priority');
   const restored=await page.evaluate(id=>({note:window.WorkBoardWorkflowV152.reminderFor(id)?.note,unread:window.WorkBoardWorkflowV152.unreadCount(),statuses:window.WorkBoardPaletteBridge.readSnapshot().statuses}),childId);
   assert.equal(restored.note,'Origin note');assert.equal(restored.unread,0);
   assert.deepEqual(await ownRead(),saved,'Reloading must not rewrite personal records');
   // A change made while this user is away is announced on return, exactly once.
   await page.goto('about:blank');
   await colleagueChange({comments:[commentRow,{id:'c-away',author:'Other',type:'作業メモ',text:'不在中の連絡',createdAt:Date.now()}]});
   await page.goto(server.url);await waitReady();
   await expect.poll(notices,{timeout:15000}).toEqual([['comment_'+peer+'_c-away_'+name,'Other','Other：不在中の連絡',false],...bothRead]);
   console.log('A change made while away was announced on return');
   // Completing the task elsewhere clears this user's own reminder automatically.
   await db.ref(room+'/tasks/'+childId).update({status:'完了',completedAt:Date.now()});
   await expect.poll(async()=>(await ownFlow()).reminders??null,{timeout:15000}).toBe(null);
   assert.deepEqual((await db.ref(privatePath+'/other-uid').get()).val(),colleague);
   assert.deepEqual(unexpected,[]);
   console.log('Reload restored personal choices; completion cleared only the own reminder');
   return;
  }
  if(mergeOnly){
   globalThis.window??={};await import('../workspace-duplicate-atomic-v544.js');
   const buildMergedRecords=globalThis.window.WorkBoardDuplicateAtomicV544.buildMergedRecords,dialogs=[];
   page.on('dialog',dialog=>{dialogs.push(dialog.message());return dialog.accept();});
   let before=structuredClone(initial);
   const canonical=v=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).map(([k,x])=>[k,canonical(x)]).filter(([,x])=>x!==null&&!(Array.isArray(x)&&!x.length)&&!(typeof x==='object'&&!Array.isArray(x)&&!Object.keys(x).length))):v;
   const assertMerged=async(source,target)=>{
    await expect.poll(async()=>(await roomRead()).workflowSharedV1.duplicates?.[source]?.targetId,{timeout:15000}).toBe(target);
    const saved=await roomRead(),row=saved.workflowSharedV1.duplicates[source];
    const plan=planWorkflowDuplicateMerge({scope:{status:'bound',uid,roomId,role:'editor',displayName:name},roomId,source,target,sourceTask:before.tasks[source],targetTask:before.tasks[target],expectedSourceRevision:1,expectedTargetRevision:1,
     shared:before.workflowSharedV1,relationVersion:before.workflowSharedV1.relationRevision,taskExists:id=>Object.hasOwn(before.tasks,id),buildMergedRecords,now:row.mergedAt});
    assert.equal(plan.ok,true,JSON.stringify(plan));
    const expected=structuredClone(before);
    for(const [path,value] of Object.entries(plan.patch)){const parts=path.slice(room.length+1).split('/');let at=expected;for(const key of parts.slice(0,-1))at=at[key]??={};at[parts.at(-1)]=value;}
    assert.deepEqual(saved,canonical(expected),'Only the two records, their merge rows and moved relations may change');
    assert.equal(validWorkflowDuplicates(saved.workflowSharedV1,saved.tasks),true);
    assert.deepEqual(saved.workflowSharedV1.relations[target],{[childId]:true});assert.equal(saved.workflowSharedV1.relations[source],undefined);
    assert.equal(saved.tasks[target].comments[0].text,'Source comment');assert.deepEqual(saved.tasks[childId],initial.tasks[childId]);
    await page.waitForFunction(id=>window.WorkBoardWorkflowV152?.isArchived(id)===true,source);
    before=saved;
   };
   // A pending occurrence is refused before confirmation and before any write.
   await page.locator('tr[data-task-id="'+childId+'"]:visible').first().press('Enter');
   await page.locator('#detailBody .task-detail-tab-v149[data-tab="tools"]').press('Enter');
   await page.locator('#detailBody [data-duplicate-target-v153]').selectOption('classic-target');
   await page.locator('#detailBody [data-merge-duplicate-v153]').click();
   await expect(page.getByText('未完了の繰り返しタスクは統合できません',{exact:false}).first()).toBeVisible();
   assert.equal(dialogs.length,0);assert.deepEqual(await roomRead(),initial);
   await page.locator('tr[data-task-id="classic-source"]:visible').first().press('Enter');
   await page.locator('#detailBody .task-detail-tab-v149[data-tab="tools"]').press('Enter');
   await page.locator('#detailBody [data-duplicate-target-v153]').selectOption('classic-target');
   await page.locator('#detailBody [data-merge-duplicate-v153]').click();
   await assertMerged('classic-source','classic-target');assert.equal(dialogs.length,1);
   console.log('Classic visible merge preserved both records and recurring history');
   await page.locator('.sidebar').hover({position:{x:20,y:20}});
   await page.locator('#wbDisplayChoiceV356 [data-wb-display-choice="modern"]').click();
   await expect(page.locator('html')).toHaveAttribute('data-wb-display','modern',{timeout:30000});
   await waitVisible('#originSettingsToggle');
   await page.locator('#desktopNav [data-route="tasks"]').click();
   await page.locator('.origin-task-collection .item-name[data-action="open"][data-id="origin-source"]').click();
   const workflow=page.locator('#sheet #originWorkflow');
   if(!await workflow.locator('.origin-duplicate select').isVisible())await workflow.locator('summary').first().click();
   const options=await workflow.locator('.origin-duplicate select option').evaluateAll(rows=>rows.map(x=>x.value));
   assert.equal(options.includes('classic-source'),false,'A merged source is not offered as a target');
   await workflow.locator('.origin-duplicate select').selectOption('origin-target');
   await workflow.locator('[data-action="duplicate-merge"]').click();
   await assertMerged('origin-source','origin-target');assert.equal(dialogs.length,2);
   assert.equal((await db.ref(privatePath).get()).exists(),false);assert.deepEqual(unexpected,[]);
   console.log('Origin visible merge preserved both records and recurring history');
   return;
  }
  if(archiveOnly){
   const assertArchived=async()=>{
    await expect.poll(async()=>(await roomRead()).workflowSharedV1.archives?.[rootId]?.reason,{timeout:15000}).toBe('manual');
    const saved=await roomRead(),row=saved.workflowSharedV1.archives[rootId],expected=structuredClone(initial);
    assert.equal(row.archivedBy,name);assert.ok(row.archivedAt>0);
    expected.workflowSharedV1.archives={[rootId]:row};
    assert.deepEqual(saved,expected);
    await page.waitForFunction(id=>window.WorkBoardWorkflowV152?.isArchived(id)===true,rootId);
   };
   const assertRestored=async()=>{
    await expect.poll(async()=>(await roomRead()).workflowSharedV1.archives??null,{timeout:15000}).toBe(null);
    assert.deepEqual(await roomRead(),initial);
    await page.waitForFunction(id=>window.WorkBoardWorkflowV152?.isArchived(id)===false,rootId);
   };
   await page.evaluate(()=>document.querySelector('.nav-filter[data-filter="done"]')?.click());
   await page.locator('tr[data-task-id="'+rootId+'"]:visible').first().press('Enter');
   await page.locator('#detailBody .task-detail-tab-v149[data-tab="tools"]').press('Enter');
   await page.locator('#detailBody .workflow-archive-task-v152').click();
   await assertArchived();
   await page.locator('[data-open-archive-v153]').click();
   await expect(page.locator('.workflow-archive-modal-v153')).toBeVisible();
   await page.locator('[data-restore-archive-v153="'+rootId+'"]').click();
   await assertRestored();
   await page.locator('.workflow-archive-modal-v153 [data-close-archive-v153]').click();
   console.log('Classic visible archive and restore preserved recurring history');
   await page.locator('.sidebar').hover({position:{x:20,y:20}});
   await page.locator('#wbDisplayChoiceV356 [data-wb-display-choice="modern"]').click();
   await expect(page.locator('html')).toHaveAttribute('data-wb-display','modern',{timeout:30000});
   await waitVisible('#originSettingsToggle');
   await page.locator('#desktopNav [data-route="tasks"]').click();
   await page.locator('[data-action="task-filter"][data-value="done"]').click();
   await page.locator('.origin-task-collection .item-name[data-action="open"][data-id="'+rootId+'"]').click();
   await page.locator('#sheet .origin-task-more-actions summary').click();
   await page.locator('#sheet [data-action="task-archive"][data-id="'+rootId+'"]').click();
   await assertArchived();
   await page.locator('#desktopNav [data-route="tools"]').click();
   await page.locator('[data-action="tool-tab"][data-value="archive"]').click();
   await page.locator('[data-action="archive-restore"][data-id="'+rootId+'"]').click();
   await assertRestored();
   assert.equal((await db.ref(privatePath).get()).exists(),false);
   assert.deepEqual(unexpected,[]);
   console.log('Origin visible archive and restore preserved recurring history');
   return;
  }
  if(dependencyOnly){
   const assertDependency=async(revision,linked)=>{
    const expected=structuredClone(initial),graph=expected.workflowSharedV1.dependencies,slot=revision%2?'a':'b';
    if(linked)graph[childId]={[peer]:true};
    expected.workflowSharedV1.dependencyRevision=revision;
    expected.workflowDependencyRevisionV1={revision,slot,taskId:childId,peerId:peer,linked};
    expected.workflowDependencyOrderV1={[slot]:buildWorkflowDependencyOrder(graph)};
    await expect.poll(async()=>await roomRead(),{timeout:15000}).toEqual(expected);
    assert.deepEqual(await roomRead(),expected);
    assert.equal((await db.ref(privatePath).get()).exists(),false);
   };
   await page.locator('tr[data-task-id="'+childId+'"]:visible').first().press('Enter');
   await page.locator('#detailBody .task-detail-tab-v149[data-tab="tools"]').press('Enter');
   const classic=page.locator('#detailBody .workflow-dependencies-v149');
   await expect(classic).toBeVisible();
   await classic.locator('[data-dependency-select-v149]').selectOption(peer);
   await classic.locator('[data-add-dependency-v149]').click();
   await assertDependency(1,true);
   await expect(classic.locator('[data-remove-dependency-v149="'+peer+'"]')).toBeVisible();
   // The existing completion guard must remain active for the pending occurrence.
   await expect(page.locator('#detailBody [data-action="done"]')).toHaveAttribute('aria-disabled','true');
   await classic.locator('[data-remove-dependency-v149="'+peer+'"]').click();
   await assertDependency(2,false);
   await expect(classic.locator('[data-remove-dependency-v149="'+peer+'"]')).toHaveCount(0);
   console.log('Classic visible dependency add/remove preserved recurrence and unrelated graphs');
   await page.locator('.sidebar').hover({position:{x:20,y:20}});
   await page.locator('#wbDisplayChoiceV356 [data-wb-display-choice="modern"]').click();
   await expect(page.locator('html')).toHaveAttribute('data-wb-display','modern',{timeout:30000});
   await waitVisible('#originSettingsToggle');
   await page.locator('#desktopNav [data-route="tasks"]').click();
   await page.locator('.origin-task-collection .item-name[data-action="open"][data-id="'+childId+'"]').click();
   const workflow=page.locator('#originWorkflow');await workflow.locator('summary').click();
   const section=workflow.locator('[data-origin-workflow-kind="dependencies"]');
   await expect(section).toBeVisible();
   await section.locator('select').selectOption(peer);
   await section.locator('[data-action="workflow-add"]').click();
   await assertDependency(3,true);
   await expect(section.locator('[data-action="related-open"][data-id="'+peer+'"]')).toBeVisible();
   await section.locator('[data-action="workflow-remove"][data-value="'+peer+'"]').click();
   await assertDependency(4,false);
   await expect(section.locator('[data-action="workflow-remove"]')).toHaveCount(0);
   assert.deepEqual(unexpected,[]);
   console.log('Origin visible dependency add/remove preserved recurrence and unrelated graphs');
   return;
  }
  if(modeOnly){
   const assertMode=async(before,id,mode)=>{
    const old=before.tasks[id];
    await expect.poll(async()=>(await roomRead()).tasks[id]?.revision,{timeout:15000}).toBe(old.revision+1);
    const savedRoom=await roomRead(),saved=savedRoom.tasks[id];
    assert.equal(saved.recurrence,mode);
    for(const key of ['seriesId','generatedCount','occurrenceDate'])assert.equal(saved.recurrenceRule[key],old.recurrenceRule[key]);
    for(const key of ['id','title','status','createdAt','createdBy','nextRecurringTaskId','recurringParentId','operationId','dueDate','knowledgeId'])assert.equal(saved[key],old[key]);
    const expected=structuredClone(before);expected.tasks[id]=saved;
    assert.deepEqual(savedRoom,expected,'Only the selected task may change');
    assert.equal((await db.ref(privatePath).get()).exists(),false);
    await page.waitForFunction(({id,revision})=>window.WorkBoardPaletteBridge?.readSnapshot()?.tasks?.some(t=>t.id===id&&t.revision===revision),{id,revision:saved.revision});
    return savedRoom;
   };
   await page.locator('tr[data-task-id="'+childId+'"]:visible').first().dblclick();
   await waitVisible('#taskDialog');
   await expect(page.locator('#taskId')).toHaveValue(childId);
   await page.locator('#taskRecurrence').selectOption('weekly');
   const beforeClassic=await roomRead();
   await page.locator('#taskForm [type="submit"]').click();
   await expect(page.locator('#taskDialog')).toBeHidden({timeout:30000});
   const beforeOrigin=await assertMode(beforeClassic,childId,'weekly');
   console.log('Classic visible mode edit preserved unrelated relations and established occurrence');
   await page.locator('.sidebar').hover({position:{x:20,y:20}});
   await page.locator('#wbDisplayChoiceV356 [data-wb-display-choice="modern"]').click();
   await expect(page.locator('html')).toHaveAttribute('data-wb-display','modern',{timeout:30000});
   await waitVisible('#originSettingsToggle');
   await page.locator('#desktopNav [data-route="tasks"]').click();
   await page.locator('.origin-task-collection .item-name[data-action="open"][data-id="'+originChild+'"]').click();
   await page.locator('#sheet [data-action="edit"][data-id="'+originChild+'"]').click();
   await page.locator('#editForm select[name="recurrence"]').selectOption('weekly');
   await page.locator('#sheet button[type="submit"][form="editForm"]').click();
   await assertMode(beforeOrigin,originChild,'weekly');
   assert.deepEqual(unexpected,[]);
   console.log('Origin visible mode edit preserved unrelated relations and established occurrence');
   return;
  }
  if(deletionOnly){
   const assertDeletion=async(before,ids,seriesId='')=>{
    await expect.poll(async()=>Boolean((await roomRead()).taskDeletionV1?.[ids[0]]),{timeout:15000}).toBe(true);
    const saved=await roomRead(),expected=structuredClone(before),deletedAt=saved.taskDeletionV1[ids[0]].deletedAt;
    expected.taskDeletionV1??={};
    for(const id of ids){
     expected.taskDeletionV1[id]={actorUid:uid,deletedBy:name,deletedAt,taskRevision:before.tasks[id].revision,
      startRevision:before.taskStarts?.[id]?.revision??0,knowledgeId:'',knowledgeRevision:0,...(seriesId?{recurrenceSeriesId:seriesId}:{})};
     delete expected.tasks[id];
     if(expected.taskStarts)delete expected.taskStarts[id];
     for(const [target,group] of Object.entries(expected.taskRefsV1)){
      if(group.tasks){delete group.tasks[id];if(!Object.keys(group.tasks).length)delete group.tasks;}
      if(!Object.keys(group).length)delete expected.taskRefsV1[target];
     }
    }
    if(expected.taskStarts&&!Object.keys(expected.taskStarts).length)delete expected.taskStarts;
    assert.deepEqual(saved,expected);
    await page.waitForFunction(ids=>!window.WorkBoardPaletteBridge?.readSnapshot()?.tasks?.some(t=>ids.includes(t.id)),ids);
    assert.equal((await db.ref(privatePath).get()).exists(),false);
   };
   const beforeClassic=await roomRead();
   await page.locator('#listView [data-bulk-id="'+childId+'"]:visible').first().check();
   await page.locator('[data-bulk-action]:visible').first().selectOption('delete');
   await page.locator('[data-bulk-apply]:visible').first().click();
   await waitVisible('#recurringDeleteDialog');
   await page.locator('input[name="recurringDeleteScope"][value="all"]').check();
   await page.locator('#confirmRecurringDelete').click();
   await expect(page.locator('#recurringDeleteDialog')).toBeHidden({timeout:30000});
   await assertDeletion(beforeClassic,[rootId,childId]);
   console.log('Classic visible whole-series deletion preserved unrelated relations');
   await page.locator('.sidebar').hover({position:{x:20,y:20}});
   await page.locator('#wbDisplayChoiceV356 [data-wb-display-choice="modern"]').click();
   await expect(page.locator('html')).toHaveAttribute('data-wb-display','modern',{timeout:30000});
   await waitVisible('#originSettingsToggle');
   await page.locator('#desktopNav [data-route="tasks"]').click();
   await page.locator('.origin-task-collection .item-name[data-action="open"][data-id="'+originChild+'"]').click();
   await page.locator('#sheet [data-action="edit"][data-id="'+originChild+'"]').click();
   await page.locator('#sheet [data-action="delete"][data-id="'+originChild+'"]').click();
   const section=page.locator('.origin-series-delete');await expect(section).toBeVisible();
   await section.locator('input[name="deleteScope"][value="following"]').check();
   const beforeOrigin=await roomRead();
   await section.locator('[data-action="series-delete-confirm"]').click();
   await assertDeletion(beforeOrigin,[originChild],originRoot);
   assert.deepEqual(unexpected,[]);
   console.log('Origin visible suffix deletion preserved preceding occurrence and unrelated relations');
   return;
  }
  await page.locator('tr[data-task-id="'+childId+'"]:visible').first().press('Enter');
  await page.locator('#detailBody .task-detail-tab-v149[data-tab="tools"]').press('Enter');
  const classic=page.locator('#detailBody .workflow-relations-v152');
  await expect(classic).toBeVisible();
  await classic.locator('[data-related-select-v152]').selectOption(peer);
  await classic.locator('[data-add-related-v152]').click();
  await assertState(1,childId,peer,true);
  await expect(classic.locator('[data-open-related-v152="'+peer+'"]')).toBeVisible();
  // Open the reciprocal side through its visible related-task link, then remove.
  await classic.locator('[data-open-related-v152="'+peer+'"]').click();
  await page.locator('#detailBody .task-detail-tab-v149[data-tab="tools"]').press('Enter');
  await expect(classic.locator('[data-open-related-v152="'+childId+'"]')).toBeVisible();
  await classic.locator('[data-remove-related-v152="'+childId+'"]').click();
  await assertState(2,peer,childId,false);
  await expect(classic.locator('[data-open-related-v152="'+childId+'"]')).toHaveCount(0);
  console.log('Classic visible creation and reciprocal removal verified');
  await page.locator('.sidebar').hover({position:{x:20,y:20}});
  await page.locator('#wbDisplayChoiceV356 [data-wb-display-choice="modern"]').click();
  await expect(page.locator('html')).toHaveAttribute('data-wb-display','modern',{timeout:30000});
  await waitVisible('#originSettingsToggle');
  await page.locator('#desktopNav [data-route="tasks"]').click();
  await page.locator('.origin-task-collection .item-name[data-action="open"][data-id="'+childId+'"]').click();
  const workflow=page.locator('#originWorkflow');
  await workflow.locator('summary').click();
  const related=workflow.locator('[data-origin-workflow-kind="relations"]');
  await expect(related).toBeVisible();
  await related.locator('select').selectOption(peer);
  await related.locator('[data-action="workflow-add"]').click();
  await assertState(3,childId,peer,true);
  await expect(related.locator('[data-action="related-open"][data-id="'+peer+'"]')).toBeVisible();
  await related.locator('[data-action="related-open"][data-id="'+peer+'"]').click();
  await expect(workflow).toHaveAttribute('data-id',peer);
  // Returning to the source must keep its workflow section expanded.
  await page.locator('[data-action="related-back"]').click();
  await expect(workflow).toHaveAttribute('data-id',childId);
  await expect(related.locator('[data-action="related-open"][data-id="'+peer+'"]')).toBeVisible();
  await related.locator('[data-action="related-open"][data-id="'+peer+'"]').click();
  await expect(workflow).toHaveAttribute('data-id',peer);
  if(!await related.isVisible())await workflow.locator('summary').click();
  await expect(related.locator('[data-action="related-open"][data-id="'+childId+'"]')).toBeVisible();
  await related.locator('[data-action="workflow-remove"][data-value="'+childId+'"]').click();
  await assertState(4,peer,childId,false);
  await expect(related.locator('[data-action="workflow-remove"]')).toHaveCount(0);
  assert.deepEqual(unexpected,[]);
  console.log('Origin visible creation and reciprocal removal verified; recurrence records unchanged');
 }finally{
  await browser?.close();await server?.close();
  if(seeded)await db.ref().update({[access]:null,[room]:null,[privatePath]:null,...(messageLinkOnly?Object.fromEntries(messagingRoots.map(key=>[key,null])):{})});
  if(created)await auth.deleteUser(uid);
  await rulesEnv?.cleanup();
  await deleteApp(app);
 }
}
test('formal relations use visible Classic and Origin controls without changing recurrence history',{timeout:180000},()=>runWorkflowIntegration());
test('formal scoped recurrence deletion uses visible Classic and Origin controls while preserving unrelated relations',{timeout:180000},()=>runWorkflowIntegration({deletionOnly:true}));
test('formal scoped recurrence mode edit uses visible Classic and Origin controls while preserving unrelated relations',{timeout:180000},()=>runWorkflowIntegration({modeOnly:true}));

test('formal scoped dependency editing uses visible Classic and Origin controls and preserves recurrence',{timeout:180000},()=>runWorkflowIntegration({dependencyOnly:true}));

test('formal dependency scoped recurrence deletion preserves certified unrelated dependencies in Classic and Origin',{timeout:180000},()=>runWorkflowIntegration({deletionOnly:true,dependencyScoped:true}));
test('formal dependency scoped recurrence mode edit preserves certified unrelated dependencies in Classic and Origin',{timeout:180000},()=>runWorkflowIntegration({modeOnly:true,dependencyScoped:true}));

test('formal archive scoped authority uses Classic and Origin archive restore controls without changing recurring history',{timeout:180000},()=>runWorkflowIntegration({archiveOnly:true}));
test('formal archive scoped authority allows visible series deletion with unrelated archive present',{timeout:180000},()=>runWorkflowIntegration({deletionOnly:true,dependencyScoped:true,archiveScoped:true}));
test('formal archive scoped authority allows visible mode changes with unrelated archive present',{timeout:180000},()=>runWorkflowIntegration({modeOnly:true,dependencyScoped:true,archiveScoped:true}));

test('formal duplicate scoped authority uses Classic and Origin merge controls and preserves recurring history',{timeout:180000},()=>runWorkflowIntegration({mergeOnly:true}));
test('formal duplicate scoped authority allows visible series deletion with an unrelated merge present',{timeout:180000},()=>runWorkflowIntegration({deletionOnly:true,dependencyScoped:true,duplicateScoped:true}));
test('formal duplicate scoped authority allows visible mode changes with an unrelated merge present',{timeout:180000},()=>runWorkflowIntegration({modeOnly:true,dependencyScoped:true,duplicateScoped:true}));
// Viewer role: UID-owned records only; shared records and other users stay byte-identical.
test('formal personal settings persist through visible Classic and Origin controls for a viewer',{timeout:180000},()=>runWorkflowIntegration({personalOnly:true}));
test('formal message link saves a record and its source together from visible Origin controls',{timeout:180000},()=>runWorkflowIntegration({messageLinkOnly:true}));
