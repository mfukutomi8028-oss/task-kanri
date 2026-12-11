// Synthetic integration only: actual browser UI, host, transport, HTTP routes
// and trusted planners. Auth SDK and database are the two external doubles.
// Every browser request is intercepted; no Firebase or other network access.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,realpath} from 'node:fs/promises';
import {resolve,relative,sep,extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Readable} from 'node:stream';
import {createProductionSharedStatusHttpHandlerV1} from '../security/room-shared-status-http-v1.mjs';
import {projectBoardConfigV1} from '../security/board-config-wire-v1.mjs';
import {projectTaskTemplatesV1,taskTemplateDraftV1} from '../security/task-template-wire-v1.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const origin='https://board.example.invalid',api='https://api.example.invalid';
const project='example-board',roomId='room-a';
const prefix='/test-harness/staged-auth-ui-v580/';
const token=uid=>'synthetic-token-'+uid+'-123456789';
function fixture({admin=false,templates=false,recurrence=false,archive=false,reminders=false,taskLinks=false,taskMerge=false}={}){
  let room={access:{members:{alice:admin?'admin':'editor',bob:'viewer'}},internal:{identities:{alice:{approved:true,displayName:'Alice'},bob:{approved:true,displayName:'Bob'}},meta:{users:['Alice','Bob'],categories:['IT']}},shared:{},personal:{alice:{todos:{ownA:{id:'ownA',ownerUid:'alice',text:'Alice only',memo:'',completed:false,revision:1,order:1}}},bob:{todos:{ownB:{id:'ownB',ownerUid:'bob',text:'Bob only',memo:'',completed:false,revision:1,order:1}}}}};
  const copy=v=>structuredClone(v);
  let transactions=0;
  const service={expectedProjectId:project,now:()=>1796428800000,
    async verifyIdToken(value,revoked){assert.equal(revoked,true);const uid=['alice','bob'].find(id=>token(id)===value);if(!uid)throw Error('Synthetic token denied');return {uid,aud:project,iss:'https://securetoken.google.com/'+project,email_verified:true,firebase:{sign_in_provider:'password'}};},
    async readIdentityBinding(id,uid){assert.equal(id,roomId);return room.internal.identities[uid]?{role:room.access.members[uid],...copy(room.internal.identities[uid])}:null;},
    async readBoardCollection(path,scope){const parts=path.split('/');assert.equal(parts[0],'roomsV2');assert.equal(parts[1],roomId);assert.equal(scope.roomId,roomId);assert.ok(parts[2]==='shared'&&parts.length===4||parts[2]==='personal'&&parts[3]===scope.uid&&parts.length===5);return copy(parts.slice(2).reduce((v,k)=>v?.[k],room)??null);},
    async readScheduleSettings(scope){assert.equal(scope.roomId,roomId);return copy(room.internal.meta);},
    async readBoardConfig(scope){assert.equal(scope.roomId,roomId);assert.equal(scope.role,'admin');return projectBoardConfigV1(copy(room.internal.meta));},
    ...(templates?{async readTaskTemplates(scope){assert.equal(scope.roomId,roomId);assert.ok(['admin','editor'].includes(scope.role));return projectTaskTemplatesV1(copy(room.internal.meta));}}:{}),
    async readOwnInboxSnapshot(scope){assert.equal(scope.roomId,roomId);return copy({inbox:room.personal[scope.uid]?.inbox??null,inboxArchive:room.personal[scope.uid]?.inboxArchive??null});},
    async readRoom(id){assert.equal(id,roomId);return copy(room);},
    async transactRoom(id,update){assert.equal(id,roomId);transactions++;const next=update(copy(room));if(next!==undefined)room=copy(next);return {committed:next!==undefined,snapshot:{val:()=>copy(room)}};}
  };
  const handler=createProductionSharedStatusHttpHandlerV1({service,allowedOrigins:[origin],enableBoardReads:true,enableBoardWrites:true,enableBoardReviews:true,enableBoardTaskDetails:true,enableBoardRecurrence:recurrence,enableBoardTaskArchive:archive,enableBoardPersonalReminders:reminders,enableBoardTaskLinks:taskLinks,enableBoardTaskMerge:taskMerge});
  async function dispatch(method,path,headers,body){const request=Readable.from(body?[Buffer.from(body)]:[]);Object.assign(request,{method,url:path,headers});let response;await handler(request,{writeHead(status,headers){response={status,headers};},end(body){response.body=body??'';}});assert.ok(response);return response;}
  async function send(uid,path,intent){const body=JSON.stringify({roomId,...(intent===undefined?{}:{intent})});const res=await dispatch('POST','/api/v1/board/'+path,{origin,authorization:'Bearer '+token(uid),'content-type':'application/json'},body);return {code:res.status,body:JSON.parse(res.body)};}
  return {dispatch,send,state:()=>copy(room),transactions:()=>transactions};
}
// Explicit fake SDK: no real Auth initialization or credentials. Real browser
// session/guard, UI and transport consume this exact SDK interface.
const boot=`import {mountProductionFormalAccountUiV1} from './formal-production-entry-v1.mjs';
const auth={app:{options:{projectId:'example-board'}},emulatorConfig:null,currentUser:null};
const listeners=new Set();const emit=()=>{for(const fn of listeners)queueMicrotask(()=>{if(listeners.has(fn))fn(auth.currentUser);});};
const sdk={browserSessionPersistence:{},browserLocalPersistence:{},onIdTokenChanged(_auth,fn){listeners.add(fn);queueMicrotask(()=>{if(listeners.has(fn))fn(auth.currentUser);});return()=>listeners.delete(fn);},async getIdTokenResult(user){if(auth.currentUser!==user)throw Error('Stale synthetic user');return {token:'synthetic-token-'+user.uid+'-123456789',signInProvider:'password',claims:{sub:user.uid,email_verified:true}};},async setPersistence(){},async signInWithEmailAndPassword(_auth,email,password){const uid=['alice','bob'].find(id=>email===id+'@example.invalid');if(!uid||password!=='Synthetic-Only!')throw Error('Synthetic credentials only');auth.currentUser={uid,isAnonymous:false};emit();return {user:auth.currentUser};},async signOut(){auth.currentUser=null;emit();}};
const config={window,document,auth,sdk,projectId:'example-board',roomId:'room-a',apiBaseUrl:'https://api.example.invalid'};
const mounted=mountProductionFormalAccountUiV1(config);
let duplicateRejected=false;try{mountProductionFormalAccountUiV1(config);}catch{duplicateRejected=true;}
window.syntheticSlice={duplicateRejected,dispose:()=>mounted.dispose()};`;
const title='Synthetic vertical slice',edited='Synthetic edited slice';
const create={kind:'create',requestId:'create-slice',title,description:'Keep body'};
test('production API routes share one verified room through create, read, edit, status, delete and replay',async()=>{
  const f=fixture(),access=await f.send('alice','access');assert.equal(access.code,200);assert.equal(access.body.session.role,'editor');
  const made=await f.send('alice','task-lifecycle',create);assert.equal(made.code,200);const id=made.body.taskKey;assert.match(id,/^formalTask_[a-f0-9]{64}$/);assert.equal(made.body.revision,1);
  const first=f.state();assert.deepEqual(await f.send('alice','task-lifecycle',create),{code:200,body:{status:'already-applied',taskKey:id,revision:1}});assert.deepEqual(f.state(),first);
  const initial=await f.send('alice','read');assert.equal(initial.code,200);assert.equal(initial.body.board.tasks.find(row=>row.id===id)?.title,title);assert.deepEqual(initial.body.board.todos.map(row=>row.text),['Alice only']);
  const edit={taskKey:id,expectedRevision:1,requestId:'edit-slice',title:edited,description:'Keep body'};
  assert.equal((await f.send('bob','task-edit',edit)).code,403);assert.deepEqual(f.state(),first);
  assert.deepEqual(await f.send('alice','task-edit',edit),{code:200,body:{status:'updated',taskKey:id,revision:2}});
  assert.equal((await f.send('alice','task-edit',{...edit,requestId:'stale-slice',title:'Wrong'})).code,409);
  assert.equal(f.state().shared.tasks[id].title,edited);
  assert.equal((await f.send('alice','task-lifecycle',{kind:'status',requestId:'status-slice',taskKey:id,expectedRevision:2,status:'\u5b8c\u4e86',completedMemo:'Done'})).code,200);
  assert.equal(f.state().shared.tasks[id].revision,3);assert.equal(f.state().shared.tasks[id].completedMemo,'Done');
  const deletion={kind:'delete',requestId:'delete-slice',taskKey:id,expectedRevision:3};
  const reviewed=await f.send('alice','task-delete-review',deletion);assert.equal(reviewed.code,200);assert.equal(reviewed.body.review.task.id,id);
  assert.equal((await f.send('alice','task-lifecycle',deletion)).code,200);assert.equal(Object.hasOwn(f.state().shared.tasks??{},id),false);
  const final=await f.send('bob','read');assert.equal(final.code,200);assert.equal(final.body.board.canWriteShared,false);assert.deepEqual(final.body.board.todos.map(row=>row.text),['Bob only']);assert.equal(final.body.board.tasks.some(row=>row.id===id),false);
});
// The sole HTML document comes from the existing preview, with only its boot
// module swapped. Serve repository source inside the intercepted browser, not
// via a listening server or arbitrary filesystem/network proxy.
// Static imports of the existing messaging host must resolve even when the
// candidate messaging capability is disabled. Keep the root asset list exact.
const messagingBrowserAssets=new Set(['activity','api','business-draft','confirmations','core','directory-sync','file-draft','inline-editor','inline-refs','live-commands','notifications','personal','record-links','reference-picker','refs','session','shared','store','unread-sync'].map(name=>'/workspace-messaging-'+name+'.js'));
async function browserAsset(path,bootSource=boot){
  if(path===prefix+'slice-boot.mjs')return {body:bootSource,contentType:'text/javascript'};
  if(path===prefix+'index.html'){
    const html=await readFile(resolve(root,path.slice(1)),'utf8');const old='<script type="module" src="./client.js"></script>';assert.equal(html.split(old).length,2);return {body:html.replace(old,'<script type="module" src="./slice-boot.mjs"></script>'),contentType:'text/html'};
  }
  if(!messagingBrowserAssets.has(path)&&!/^\/(?:security\/|test-harness\/staged-auth-ui-v580\/)[A-Za-z0-9_.-]+\.(?:mjs|js|css)$/.test(path)&&!/^\/(?:origin-[A-Za-z0-9_-]+|note-text-format-v671)\.(?:mjs|js)$/.test(path))return null;
  const file=await realpath(resolve(root,path.slice(1))),base=await realpath(root);const rel=relative(base,file);if(rel.startsWith('..'+sep)||rel==='..'||resolve(base,rel)!==file)throw Error('Asset outside repository');
  return {body:await readFile(file),contentType:extname(file)==='.css'?'text/css':'text/javascript'};
}
test('intercepted production browser resolves required messaging imports and no unrelated root file',async()=>{
  const required=['activity','api','business-draft','confirmations','core','directory-sync','file-draft','inline-editor','inline-refs','live-commands','notifications','personal','record-links','reference-picker','refs','session','shared','store','unread-sync'];
  for(const name of required){
    const path='/workspace-messaging-'+name+'.js',asset=await browserAsset(path);
    assert.ok(asset,path);
    assert.equal(asset.contentType,'text/javascript');
    assert.deepEqual(asset.body,await readFile(resolve(root,path.slice(1))));
  }
  for(const path of ['/app.js','/workspace-messaging-unreviewed.js','/../app.js'])assert.equal(await browserAsset(path),null);
});
test('existing authenticated UI uses production transport for task lifecycle and purges private state on switch',async()=>{
  const {chromium,expect}=await import('@playwright/test');const f=fixture(),browser=await chromium.launch({headless:true});
  try{
    const context=await browser.newContext({serviceWorkers:'block'}),blocked=[],errors=[];
    await context.route('**/*',async route=>{
      try{const req=route.request(),url=new URL(req.url());
        if(url.origin===api&&url.pathname.startsWith('/api/v1/')&&!url.search){const res=await f.dispatch(req.method(),url.pathname,await req.allHeaders(),req.postDataBuffer());return await route.fulfill(res);}
        if(url.origin===origin&&req.method()==='GET'&&!url.search){const asset=await browserAsset(url.pathname);if(asset)return await route.fulfill({status:200,...asset});if(url.pathname==='/favicon.ico')return await route.fulfill({status:204});}
        blocked.push(url.origin+url.pathname);await route.abort();
      }catch(e){errors.push(e.message);await route.abort();}
    });
    const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));const el=id=>page.locator('#'+id);
    const login=async uid=>{await expect(el('authPanel')).toBeVisible();await el('formalEmail').fill(uid+'@example.invalid');await el('password').fill('Synthetic-Only!');await el('signIn').click();await expect(el('privatePanel')).toBeVisible();};
    await page.goto(origin+prefix+'index.html');await expect.poll(()=>page.evaluate(()=>window.syntheticSlice?.duplicateRejected)).toBe(true);
    await login('alice');await expect(el('formalTodos')).toContainText('Alice only');
    await el('formalTaskAdd').click();await el('formalTaskFromScheduleAssignee').selectOption('Alice');await el('formalTaskFromScheduleCategory').selectOption('IT');await el('formalTaskFromScheduleStatus').selectOption('\u672a\u7740\u624b');await el('formalTaskFromSchedulePriority').selectOption('\u4e2d');await el('formalEditText').fill(title);await el('formalEditDetail').fill('Keep body');await el('formalEditSave').click();await expect(el('formalTasks')).toContainText(title);
    const row=Object.values(f.state().shared.tasks).find(r=>r.title===title);assert.ok(row);assert.equal(row.revision,1);
    await el('formalTaskSelect').selectOption(row.id);await el('formalTaskEdit').click();await expect(el('formalEditSave')).toBeEnabled();await el('formalEditText').fill(edited);await el('formalTaskDetail_startDate').fill('2027-01-02');await el('formalEditSave').click();await expect(el('formalTasks')).toContainText(edited);assert.equal(f.state().shared.tasks[row.id].revision,2);assert.equal(f.state().shared.taskStarts[row.id].date,'2027-01-02');
    await el('formalTaskSelect').selectOption(row.id);await el('formalTaskStatus').click();await el('formalEditTaskState').selectOption('\u5b8c\u4e86');await el('formalEditDetail').fill('Done');await el('formalEditSave').click();await expect(el('formalTasks')).toContainText(edited+' / \u5b8c\u4e86');assert.equal(f.state().shared.tasks[row.id].revision,3);
    await el('formalTaskSelect').selectOption(row.id);await el('formalTaskStatus').click();await el('formalEditDelete').click();await el('formalTaskDeleteAccept').click();await expect(el('formalEditForm')).toBeHidden();await expect(el('formalTaskAdd')).toBeEnabled();await expect(el('formalTasks')).not.toContainText(edited);assert.equal(Object.hasOwn(f.state().shared.tasks??{},row.id),false);assert.equal(Object.hasOwn(f.state().shared.taskStarts??{},row.id),false);
    await el('draft').fill('Alice unsaved draft');page.once('dialog',d=>d.accept());await el('switchAccount').click();await login('bob');await expect(el('formalTodos')).toContainText('Bob only');await expect(el('formalTodos')).not.toContainText('Alice only');await expect(el('draft')).toHaveValue('');await expect(el('formalTaskAdd')).toBeHidden();
    await page.evaluate(()=>window.syntheticSlice.dispose());await expect(el('privatePanel')).toBeHidden();assert.deepEqual(blocked,[]);assert.deepEqual(errors,[]);
  }finally{await browser.close();}
});

test('production detailed task edit saves and clears start dates with the task revision and deletes the reviewed sidecar',async()=>{
  const f=fixture(),details={assignee:'Alice',category:'IT',priority:'\u4e2d',requester:'',dueDate:'2027-02-01',dueTime:'',pinned:false};
  const created=await f.send('alice','task-lifecycle',{kind:'create',requestId:'start-create',values:{title:'Scheduled task',description:'Keep',...details,status:'\u672a\u7740\u624b',tags:[],checklist:[],recurrence:'none'}});
  assert.equal(created.code,200);const id=created.body.taskKey;
  const command={taskKey:id,expectedRevision:1,requestId:'start-set',title:'Scheduled task',description:'Keep',details,startDate:'2027-01-02',collections:{tags:['IT'],checklist:[]}};
  const before=f.state();assert.equal((await f.send('bob','task-edit',command)).code,403);assert.deepEqual(f.state(),before);
  assert.equal((await f.send('alice','task-edit',{...command,startDate:'2027-02-02'})).code,400);
  assert.deepEqual(await f.send('alice','task-edit',command),{code:200,body:{status:'updated',taskKey:id,revision:2}});
  const saved=f.state();assert.equal(saved.shared.taskStarts[id].date,'2027-01-02');assert.equal(saved.shared.taskStarts[id].revision,1);
  assert.deepEqual(saved.shared.tasks[id].tags,['IT']);
  assert.deepEqual(await f.send('alice','task-edit',command),{code:200,body:{status:'already-applied',taskKey:id,revision:2}});assert.deepEqual(f.state(),saved);
  assert.equal((await f.send('alice','task-edit',{...command,requestId:'stale-start'})).code,409);
  const board=await f.send('alice','read');assert.equal(board.code,200);assert.deepEqual(board.body.board.taskStarts.find(row=>row.id===id),{id,date:'2027-01-02'});
  const {startDate,collections,...scalar}=command;assert.equal((await f.send('alice','task-edit',{...scalar,requestId:'invalid-due',expectedRevision:2,details:{...details,dueDate:'2027-01-01'}})).code,409);
  const clear={...command,requestId:'start-clear',expectedRevision:2,startDate:''};assert.equal((await f.send('alice','task-edit',clear)).code,200);assert.equal(f.state().shared.taskStarts[id].date,'');
  const remove={kind:'delete',requestId:'start-delete',taskKey:id,expectedRevision:3};
  assert.equal((await f.send('alice','task-delete-review',remove)).code,200);assert.equal((await f.send('alice','task-lifecycle',remove)).code,200);assert.equal(Object.hasOwn(f.state().shared.taskStarts??{},id),false);assert.equal(Object.hasOwn(f.state().shared.tasks??{},id),false);
  assert.equal((await f.send('alice','task-lifecycle',remove)).body.status,'already-applied');
});

test('authenticated HTTP schedule copy and multiple-date creation share the existing write and review routes',async()=>{
  const f=fixture(),values={title:'Night meeting',startAt:'2026-12-07T14:30:00.000Z',endAt:'2026-12-07T16:30:00.000Z',location:'Room',memo:'Keep',assignment:{assignee:'Alice',category:'IT'}};
  const source=await f.send('alice','schedule-write',{kind:'create',requestId:'batch-source',...values});assert.equal(source.code,200);
  const intent={kind:'copy',requestId:'batch-copy',scheduleId:source.body.scheduleId,expectedRevision:1,dates:['2027-01-02','2027-01-05']};
  const preview=await f.send('alice','schedule-review',intent);assert.equal(preview.code,200);assert.equal(preview.body.review.count,2);assert.deepEqual(preview.body.review.conflictDates,[]);
  const command={...intent,confirmation:preview.body.review.confirmation},before=f.state();
  assert.equal((await f.send('bob','schedule-write',command)).code,403);assert.deepEqual(f.state(),before);
  assert.equal((await f.send('alice','schedule-write',intent)).code,400);
  assert.deepEqual(await f.send('alice','schedule-write',command),{code:200,body:{status:'applied',requestId:'batch-copy',count:2}});
  const saved=f.state();assert.equal(Object.keys(saved.shared.schedules).length,3);assert.deepEqual(saved.shared.schedules[source.body.scheduleId],before.shared.schedules[source.body.scheduleId]);
  assert.deepEqual(await f.send('alice','schedule-write',command),{code:200,body:{status:'already-applied',requestId:'batch-copy',count:2}});assert.deepEqual(f.state(),saved);
  const draft={kind:'create-many',requestId:'draft-batch',dates:['2027-02-03','2027-02-04'],values};
  const draftReview=await f.send('alice','schedule-review',draft);assert.equal(draftReview.code,200);
  assert.equal((await f.send('alice','schedule-write',{...draft,confirmation:draftReview.body.review.confirmation})).body.count,2);
  const board=await f.send('alice','read');assert.equal(board.code,200);assert.equal(board.body.board.schedules.length,5);
});

test('authenticated business memo route saves rich content and permits viewer read but not write',async()=>{
  const f=fixture(),values={title:'Procedure',body:'Check equipment',category:'\u624b\u9806',tags:['IT'],pinned:true,paperColor:'mint',bodyFormat:{text:'Check equipment',runs:[{start:0,end:5,flags:3,color:'blue'}]}};
  const create={kind:'create',requestId:'memo-create',values};
  const created=await f.send('alice','memo-write',create);assert.equal(created.code,200);const id=created.body.memoId;
  const board=await f.send('alice','read');assert.equal(board.code,200);assert.equal(board.body.board.businessMemoWriteAvailable,true);assert.deepEqual(board.body.board.businessMemos[0],{id,title:values.title,revision:1,values});
  const viewer=await f.send('bob','read');assert.equal(viewer.code,200);assert.equal(Object.hasOwn(viewer.body.board,'businessMemoWriteAvailable'),false);assert.deepEqual(viewer.body.board.businessMemos[0],{id,title:values.title,revision:1,values});
  const edit={kind:'update',requestId:'memo-edit',memoId:id,expectedRevision:1,values:{...values,paperColor:'sky'}},before=f.state();
  assert.equal((await f.send('bob','memo-write',edit)).code,403);assert.deepEqual(f.state(),before);
  assert.equal((await f.send('alice','memo-write',edit)).code,200);const saved=f.state();assert.equal(saved.shared.businessMemos[id].updatedAt,before.shared.businessMemos[id].updatedAt);assert.deepEqual(saved.shared.businessMemos[id].bodyFormat,values.bodyFormat);
  assert.equal((await f.send('alice','memo-write',edit)).body.status,'already-applied');assert.deepEqual(f.state(),saved);
  assert.equal((await f.send('alice','memo-write',{...edit,requestId:'stale'})).code,409);
  const remove={kind:'delete',requestId:'memo-delete',memoId:id,expectedRevision:2};
  assert.equal((await f.send('alice','memo-write',remove)).code,200);assert.equal(Object.hasOwn(f.state().shared.businessMemos??{},id),false);
  assert.equal((await f.send('alice','memo-write',remove)).body.status,'already-applied');
});

test('admin-only configuration uses scoped read, same-request receipt and existing assignment choices',async()=>{
  const f=fixture({admin:true}),before=f.state();
  const board=await f.send('alice','read');assert.equal(board.code,200);assert.deepEqual(board.body.board.boardConfig,{revision:0,users:['Alice','Bob'],categories:['IT'],userColors:{}});
  const viewer=await f.send('bob','read');assert.equal(viewer.code,200);assert.equal(Object.hasOwn(viewer.body.board,'boardConfig'),false);
  const intent={kind:'update',requestId:'add-user',expectedRevision:0,change:{action:'add-user',name:'Dave',color:'#334455'}};
  assert.equal((await f.send('bob','config-write',intent)).code,403);assert.deepEqual(f.state(),before);
  const ordinary=fixture();assert.equal((await ordinary.send('alice','config-write',intent)).code,403);
  const result=await f.send('alice','config-write',intent);assert.deepEqual(result,{code:200,body:{status:'applied',requestId:'add-user',revision:1}});
  const saved=f.state();assert.deepEqual(saved.access,before.access);assert.deepEqual(saved.internal.identities,before.internal.identities);assert.deepEqual(saved.shared,before.shared);assert.deepEqual(saved.personal,before.personal);
  assert.deepEqual((await f.send('alice','read')).body.board.boardConfig,{revision:1,users:['Alice','Bob','Dave'],categories:['IT'],userColors:{Dave:'#334455'}});
  assert.deepEqual(await f.send('alice','config-write',intent),{code:200,body:{status:'already-applied',requestId:'add-user',revision:1}});assert.deepEqual(f.state(),saved);
  assert.equal((await f.send('alice','config-write',{...intent,requestId:'stale',change:{action:'add-category',name:'Other'}})).code,409);
});

test('shared task templates are read by editors, managed by admins, and seed the ordinary task creation route',async()=>{
  const f=fixture({admin:true,templates:true}),initial=await f.send('alice','read');assert.equal(initial.code,200);assert.equal(initial.body.board.taskTemplates.templates.length,6);
  const viewer=await f.send('bob','read');assert.equal(viewer.code,200);assert.equal(Object.hasOwn(viewer.body.board,'taskTemplates'),false);
  const values={name:'Inspection',title:'PC check',priority:'中',category:'IT',tags:'PC, Check',description:'Details',checklist:'Inspect'};
  const intent={kind:'update',requestId:'template-add',expectedRevision:0,change:{action:'template-add',values}},before=f.state();
  assert.equal((await f.send('bob','template-write',intent)).code,403);assert.deepEqual(f.state(),before);
  const ordinary=fixture({templates:true});assert.equal((await ordinary.send('alice','read')).body.board.taskTemplates.templates.length,6);assert.equal((await ordinary.send('alice','template-write',intent)).code,403);
  assert.deepEqual(await f.send('alice','template-write',intent),{code:200,body:{status:'applied',requestId:'template-add',revision:1}});
  const saved=f.state();assert.deepEqual(await f.send('alice','template-write',intent),{code:200,body:{status:'already-applied',requestId:'template-add',revision:1}});assert.deepEqual(f.state(),saved);
  const projected=(await f.send('alice','read')).body.board.taskTemplates,selected=projected.templates.find(row=>row.name==='Inspection');
  assert.equal(projected.revision,1);const draft=taskTemplateDraftV1(selected,'Alice');
  const task=await f.send('alice','task-lifecycle',{kind:'create',requestId:'from-template',values:draft});assert.equal(task.code,200);assert.equal(f.state().shared.tasks[task.body.taskKey].title,'PC check');
  assert.equal((await f.send('alice','template-write',{...intent,requestId:'stale'})).code,409);
});

test('authenticated ordinary duplication binds source revision, preserves content and replays independently',async()=>{
  const f=fixture(),values={title:'Printer',description:'Inspect',assignee:'Alice',category:'IT',status:'未着手',priority:'高',dueDate:'2027-01-02',dueTime:'10:30',requester:'Bob',tags:['IT'],checklist:[{text:'Inspect',done:true}],pinned:true,recurrence:'none'};
  const made=await f.send('alice','task-lifecycle',{kind:'create',requestId:'copy-source',values});assert.equal(made.code,200);const source=made.body.taskKey;
  assert.equal((await f.send('alice','task-lifecycle',{kind:'status',requestId:'copy-complete',taskKey:source,expectedRevision:1,status:'完了',completedMemo:'Done'})).code,200);
  const before=f.state(),intent={kind:'duplicate',requestId:'duplicate-source',taskKey:source,expectedRevision:2};
  assert.equal((await f.send('bob','task-lifecycle',intent)).code,403);
  assert.equal((await f.send('alice','task-lifecycle',{...intent,expectedRevision:1})).code,409);assert.deepEqual(f.state(),before);
  const result=await f.send('alice','task-lifecycle',intent);assert.equal(result.code,200);assert.equal(result.body.revision,1);assert.notEqual(result.body.taskKey,source);
  const id=result.body.taskKey,saved=f.state(),copy=saved.shared.tasks[id],original=before.shared.tasks[source];
  assert.deepEqual(saved.shared.tasks[source],original);assert.equal(copy.title,'コピー：Printer');assert.equal(copy.description,'Inspect');assert.equal(copy.assignee,'Alice');assert.equal(copy.category,'IT');assert.equal(copy.dueDate,'2027-01-02');assert.equal(copy.dueTime,'10:30');assert.equal(copy.status,'未着手');assert.equal(copy.completedAt,0);assert.equal(copy.completedMemo,'');assert.equal(copy.pinned,false);assert.equal(copy.recurrence,'none');
  assert.deepEqual(copy.tags,['IT']);assert.equal(copy.checklist[0].done,true);assert.notEqual(copy.checklist[0].id,original.checklist[0].id);assert.equal(copy.history.length,1);assert.equal(Object.hasOwn(copy,'comments'),false);
  assert.equal((await f.send('alice','task-edit',{taskKey:source,expectedRevision:2,requestId:'edit-copy-source',title:'Updated source',description:'Inspect'})).code,200);
  const afterEdit=f.state();assert.deepEqual(await f.send('alice','task-lifecycle',intent),{code:200,body:{status:'already-applied',taskKey:id,revision:1}});assert.deepEqual(f.state(),afterEdit);
  assert.equal((await f.send('alice','task-lifecycle',{...intent,expectedRevision:3})).code,409);
  assert.equal((await f.send('alice','task-lifecycle',{kind:'delete',requestId:'delete-copy',taskKey:id,expectedRevision:1})).code,200);
  const afterDelete=f.state();assert.deepEqual(await f.send('alice','task-lifecycle',intent),{code:200,body:{status:'already-applied',taskKey:id,revision:1}});assert.deepEqual(f.state(),afterDelete);
});

test('authenticated bulk completion/status is atomic, revision-bound and historically idempotent',async()=>{
  const f=fixture(),createTask=async(requestId,title)=>{
    const result=await f.send('alice','task-lifecycle',{kind:'create',requestId,title,description:'Keep content'});
    assert.equal(result.code,200);return result.body.taskKey;
  };
  const a=await createTask('bulk-a','Bulk A'),b=await createTask('bulk-b','Bulk B'),c=await createTask('bulk-c','Already completed');
  assert.equal((await f.send('alice','task-lifecycle',{kind:'status',requestId:'bulk-c-complete',taskKey:c,expectedRevision:1,status:'完了',completedMemo:'Retain original memo'})).code,200);
  const before=f.state(),items=[{taskKey:a,expectedRevision:1,expectedStatus:'未着手'},{taskKey:b,expectedRevision:1,expectedStatus:'未着手'},{taskKey:c,expectedRevision:2,expectedStatus:'完了'}];
  const command={kind:'bulk-status',requestId:'bulk-complete',status:'完了',items};
  assert.equal((await f.send('bob','task-lifecycle',command)).code,403);
  assert.equal((await f.send('alice','task-lifecycle',{...command,items:[items[0],{...items[1],expectedRevision:0},items[2]]})).code,409);
  assert.equal((await f.send('alice','task-lifecycle',{...command,items:[items[0],{...items[1],expectedStatus:'対応中'},items[2]]})).code,409);
  assert.equal((await f.send('alice','task-lifecycle',{...command,items:[items[2]]})).code,400);
  assert.equal((await f.send('alice','task-lifecycle',{...command,status:'Unapproved custom'})).code,409);
  assert.deepEqual(f.state(),before);
  assert.deepEqual(await f.send('alice','task-lifecycle',command),{code:200,body:{status:'applied',requestId:'bulk-complete',count:2}});
  const saved=f.state();
  for(const id of [a,b]){
    assert.equal(saved.shared.tasks[id].status,'完了');assert.equal(saved.shared.tasks[id].revision,2);assert.equal(saved.shared.tasks[id].description,'Keep content');
    assert.ok(saved.shared.tasks[id].completedAt>0);assert.equal(saved.shared.tasks[id].history.length,2);
    assert.deepEqual(saved.shared.tasks[id].history[0],before.shared.tasks[id].history[0]);
  }
  assert.deepEqual(saved.shared.tasks[c],before.shared.tasks[c]);assert.deepEqual(saved.personal,before.personal);assert.deepEqual(saved.internal,before.internal);
  assert.deepEqual(await f.send('alice','task-lifecycle',command),{code:200,body:{status:'already-applied',requestId:'bulk-complete',count:2}});assert.deepEqual(f.state(),saved);
  assert.equal((await f.send('alice','task-lifecycle',{...command,items:[items[1],items[0],items[2]]})).code,409);
  const reopen={kind:'bulk-status',requestId:'bulk-reopen',status:'対応中',items:[{taskKey:a,expectedRevision:2,expectedStatus:'完了'},{taskKey:b,expectedRevision:2,expectedStatus:'完了'}]};
  assert.deepEqual(await f.send('alice','task-lifecycle',reopen),{code:200,body:{status:'applied',requestId:'bulk-reopen',count:2}});
  const reopened=f.state();for(const id of [a,b]){assert.equal(reopened.shared.tasks[id].revision,3);assert.equal(reopened.shared.tasks[id].status,'対応中');assert.equal(reopened.shared.tasks[id].completedAt,0);assert.equal(reopened.shared.tasks[id].completedMemo,'');}
  assert.equal((await f.send('alice','task-lifecycle',{kind:'delete',requestId:'bulk-delete-a',taskKey:a,expectedRevision:3})).code,200);
  const later=f.state();
  assert.deepEqual(await f.send('alice','task-lifecycle',command),{code:200,body:{status:'already-applied',requestId:'bulk-complete',count:2}});
  assert.deepEqual(await f.send('alice','task-lifecycle',reopen),{code:200,body:{status:'already-applied',requestId:'bulk-reopen',count:2}});
  assert.equal((await f.send('bob','task-lifecycle',command)).code,403);assert.deepEqual(f.state(),later);
});

import {partitionTaskReservationsV1} from '../security/task-reservation-view-v1.mjs';
test('opt-in recurring lifecycle uses the existing verified room transaction and projects a reserved successor',async()=>{
  const intent={kind:'create',requestId:'series-create',values:{title:'Inspection',description:'Memo',assignee:'Alice',category:'IT',status:'未着手',priority:'中',dueDate:'2027-01-03',dueTime:'09:00',requester:'Bob',tags:['IT'],checklist:[{text:'Check',done:true}],pinned:false,recurrence:'none'},repeat:{method:'monthlyDay',rule:{anchorDate:'2027-01-01',interval:1,weekdays:[5],nth:'1',weekday:5,monthDay:25,endMode:'count',count:4,endDate:'',selectedDates:[]}}};
  const disabled=fixture();assert.equal((await disabled.send('alice','task-lifecycle',intent)).code,400);assert.equal(disabled.transactions(),0);
  const f=fixture({recurrence:true});assert.equal((await f.send('bob','task-lifecycle',intent)).code,403);assert.equal(f.transactions(),0);
  const made=await f.send('alice','task-lifecycle',intent);assert.equal(made.code,200);const id=made.body.taskKey;assert.equal(made.body.revision,1);
  const created=f.state();assert.deepEqual(await f.send('alice','task-lifecycle',intent),{code:200,body:{status:'already-applied',taskKey:id,revision:1}});assert.deepEqual(f.state(),created);
  const done={kind:'recurring-status',requestId:'series-complete',taskKey:id,expectedRevision:1,status:'完了',completedMemo:'Done'};
  assert.equal((await f.send('alice','task-lifecycle',{...done,mode:'root'})).code,400);
  assert.equal((await f.send('bob','task-lifecycle',done)).code,403);
  assert.equal((await disabled.send('alice','task-lifecycle',done)).code,400);
  assert.deepEqual(await f.send('alice','task-lifecycle',done),{code:200,body:{status:'applied',taskKey:id,revision:2}});
  const completed=f.state(),child=completed.shared.tasks[id].nextRecurringTaskId;assert.ok(child);assert.equal(completed.shared.tasks[child].recurrenceRule.occurrenceDate,'2027-01-25');
  assert.deepEqual(await f.send('alice','task-lifecycle',done),{code:200,body:{status:'already-applied',taskKey:id,revision:2}});assert.deepEqual(f.state(),completed);
  const read=await f.send('alice','read');assert.equal(read.code,200);const board=read.body.board;
  assert.equal(board.taskStarts.find(row=>row.id===child)?.date,'2027-01-25');
  const lists=partitionTaskReservationsV1(board.tasks,board.taskStarts,Date.parse('2026-12-08T12:00:00Z'));assert.deepEqual(lists.active.map(row=>row.id),[id]);assert.deepEqual(lists.reserved.map(row=>row.id),[child]);
  const reopen={...done,requestId:'series-reopen',expectedRevision:2,status:'未着手',completedMemo:''};
  assert.deepEqual(await f.send('alice','task-lifecycle',reopen),{code:200,body:{status:'applied',taskKey:id,revision:3}});
  assert.deepEqual(await f.send('alice','task-lifecycle',{...done,requestId:'series-complete-again',expectedRevision:3}),{code:200,body:{status:'applied',taskKey:id,revision:4}});
  assert.deepEqual(Object.keys(f.state().shared.tasks).sort(),[id,child].sort());
});


import {prepareRecurringScopeWriteV1} from '../security/task-recurring-scope-wire-v1.mjs';
const reviewedSeriesRepeat={method:'monthlyDay',rule:{anchorDate:'2027-01-01',interval:1,weekdays:[5],nth:'1',weekday:5,monthDay:25,endMode:'count',count:4,endDate:'',selectedDates:[]}};
async function makeReviewedSeries(){
  const f=fixture({recurrence:true});
  const create={kind:'create',requestId:'scope-create',values:{title:'Inspection',description:'Memo',assignee:'Alice',category:'IT',status:'未着手',priority:'中',dueDate:'2027-01-03',dueTime:'09:00',requester:'Bob',tags:['IT'],checklist:[{text:'Check',done:false}],pinned:false,recurrence:'none'},repeat:reviewedSeriesRepeat};
  const made=await f.send('alice','task-lifecycle',create);assert.equal(made.code,200);
  const first=made.body.taskKey;
  const complete=async(id,requestId)=>{const result=await f.send('alice','task-lifecycle',{kind:'recurring-status',requestId,taskKey:id,expectedRevision:1,status:'完了',completedMemo:''});assert.equal(result.code,200);return f.state().shared.tasks[id].nextRecurringTaskId;};
  const second=await complete(first,'scope-complete-a'),third=await complete(second,'scope-complete-b');
  assert.ok(second&&third);return {f,first,second,third};
}
test('opt-in recurring deletion reviews all three scopes and commits only the confirmed selection',async()=>{
  const disabled=fixture(),unknown={kind:'recurring-delete',taskKey:'missing',expectedRevision:1,requestId:'scope-off',scope:'all'};
  assert.equal((await disabled.send('alice','task-recurring-review',unknown)).code,404);
  assert.equal((await disabled.send('alice','task-lifecycle',{...unknown,mode:'whole',confirmation:'a'.repeat(64)})).code,400);
  assert.equal(disabled.transactions(),0);
  for(const scope of ['one','following','all']){
    const {f,first,second,third}=await makeReviewedSeries();
    const query={kind:'recurring-delete',taskKey:second,expectedRevision:2,requestId:'scope-delete',scope};
    const before=f.state(),transactions=f.transactions();
    assert.equal((await f.send('bob','task-recurring-review',query)).code,403);
    const response=await f.send('alice','task-recurring-review',query);
    assert.equal(response.code,200);assert.equal(response.body.status,'ok');
    const review=response.body.review;
    const removed=scope==='one'?[second]:scope==='following'?[second,third]:[first,second,third];
    assert.deepEqual(review.targets.map(row=>row.id),removed);
    assert.equal(review.mode,scope==='one'?'middle':scope==='following'?'stop':'whole');
    assert.equal(review.survivorCount,3-removed.length);
    assert.deepEqual(f.state(),before);assert.equal(f.transactions(),transactions);
    const command=prepareRecurringScopeWriteV1(query,review);assert.ok(command);
    assert.equal((await f.send('alice','task-lifecycle',query)).code,400);
    assert.equal((await f.send('bob','task-lifecycle',command)).code,403);
    assert.equal((await f.send('alice','task-lifecycle',{...command,confirmation:'b'.repeat(64)})).code,409);
    assert.deepEqual(f.state(),before);
    assert.deepEqual(await f.send('alice','task-lifecycle',command),{code:200,body:{status:'applied',taskKey:second,revision:3}});
    const saved=f.state();assert.deepEqual(Object.keys(saved.shared.tasks??{}).sort(),[first,second,third].filter(id=>!removed.includes(id)).sort());
    assert.deepEqual(saved.personal,before.personal);
    assert.deepEqual(await f.send('alice','task-lifecycle',command),{code:200,body:{status:'already-applied',taskKey:second,revision:3}});
    assert.deepEqual(f.state(),saved);
  }
});
test('recurring rule review refuses unsupported cadence changes and binds the exact termination update',async()=>{
  const {f,first,second,third}=await makeReviewedSeries();
  const repeat={...reviewedSeriesRepeat,rule:{...reviewedSeriesRepeat.rule,count:1}};
  const query={kind:'recurring-rule-update',taskKey:third,expectedRevision:1,requestId:'scope-rule',repeat};
  const before=f.state(),transactions=f.transactions();
  assert.equal((await f.send('bob','task-recurring-review',query)).code,403);
  const blocked=await f.send('alice','task-recurring-review',{...query,repeat:{...repeat,rule:{...repeat.rule,monthDay:26}}});
  assert.deepEqual(blocked,{code:409,body:{status:'unreviewed'}});
  const response=await f.send('alice','task-recurring-review',query);assert.equal(response.code,200);
  const review=response.body.review;assert.equal(review.changeKind,'termination');assert.equal(review.nextDate,'');
  assert.deepEqual(review.affected.map(row=>row.id),[first,second,third]);assert.deepEqual(f.state(),before);assert.equal(f.transactions(),transactions);
  const command=prepareRecurringScopeWriteV1(query,review);assert.ok(command);
  assert.equal((await f.send('alice','task-lifecycle',{...command,repeat:{...repeat,rule:{...repeat.rule,count:2}}})).code,409);assert.deepEqual(f.state(),before);
  assert.deepEqual(await f.send('alice','task-lifecycle',command),{code:200,body:{status:'applied',taskKey:third,revision:2}});
  const saved=f.state();for(const id of [first,second,third]){assert.equal(saved.shared.tasks[id].recurrenceRule.count,1);assert.equal(saved.shared.tasks[id].recurrenceRule.generatedCount,before.shared.tasks[id].recurrenceRule.generatedCount);assert.equal(saved.shared.tasks[id].revision,before.shared.tasks[id].revision+1);}
  assert.deepEqual(await f.send('alice','task-lifecycle',command),{code:200,body:{status:'already-applied',taskKey:third,revision:2}});assert.deepEqual(f.state(),saved);
});


test('recurring editor hints are derived from the verified series, not an ordinary status or a viewer grant',async()=>{
  const {f,first,second,third}=await makeReviewedSeries();
  const before=f.state(),transactions=f.transactions();
  const result=await f.send('alice','read');assert.equal(result.code,200);
  const board=result.body.board;assert.equal(board.taskRecurrenceAvailable,true);
  for(const id of [first,second,third]){
    const row=board.tasks.find(task=>task.id===id);assert.ok(row);
    assert.deepEqual(row.recurrenceEditor,{status:id===third?'未着手':'完了',repeat:reviewedSeriesRepeat,canEditRule:id===third,canEditCadence:false,deleteScopes:['one','following','all']});
    assert.equal(Object.hasOwn(row,'lifecycleStatus'),false);assert.equal(Object.hasOwn(row,'customLifecycleStatus'),false);assert.equal(Object.hasOwn(row,'details'),false);
  }
  const viewer=await f.send('bob','read');assert.equal(viewer.code,200);
  assert.equal(Object.hasOwn(viewer.body.board,'taskRecurrenceAvailable'),false);
  assert.ok(viewer.body.board.tasks.every(row=>!Object.hasOwn(row,'recurrenceEditor')));
  assert.deepEqual(f.state(),before);assert.equal(f.transactions(),transactions);
  const disabled=await fixture().send('alice','read');assert.equal(disabled.code,200);
  assert.equal(Object.hasOwn(disabled.body.board,'taskRecurrenceAvailable'),false);
  const deletion={kind:'recurring-delete',taskKey:second,expectedRevision:2,requestId:'editor-middle',scope:'one'};
  const review=await f.send('alice','task-recurring-review',deletion);assert.equal(review.code,200);
  const applied=await f.send('alice','task-lifecycle',prepareRecurringScopeWriteV1(deletion,review.body.review));assert.equal(applied.code,200);
  const updated=await f.send('alice','read');assert.equal(updated.code,200);
  assert.deepEqual(updated.body.board.tasks.map(row=>row.id).sort(),[first,third].sort());
  for(const row of updated.body.board.tasks){
    assert.ok(row.recurrenceEditor);assert.deepEqual(row.recurrenceEditor.deleteScopes,[]);assert.equal(row.recurrenceEditor.canEditRule,false);assert.equal(row.recurrenceEditor.canEditCadence,false);
  }
});


test('authenticated ToDo promotion creates a detailed shared task and completes only the owned private source',async()=>{
  const f=fixture();
  const cmd={kind:'create-from-todo',requestId:'promote-own',todoId:'ownA',expectedTodoRevision:1,values:{title:'Shared approved text',description:'Shared approved memo',assignee:'Alice',category:'IT',status:'未着手',priority:'中',dueDate:'2026-12-09',dueTime:'09:00',requester:'Bob',tags:['IT'],checklist:[{text:'Check',done:false}],pinned:false,recurrence:'none'}};
  const original=f.state();
  assert.equal((await f.send('bob','task-lifecycle',{...cmd,todoId:'ownB'})).code,403);
  assert.equal((await f.send('alice','task-lifecycle',{...cmd,todoId:'ownB'})).code,409);
  assert.equal((await f.send('alice','task-lifecycle',{...cmd,expectedTodoRevision:0})).code,409);
  assert.equal((await f.send('alice','task-lifecycle',{...cmd,values:{...cmd.values,category:'Invalid category'}})).code,409);
  assert.deepEqual(f.state(),original);
  const saved=await f.send('alice','task-lifecycle',cmd);assert.equal(saved.code,200);
  const id=saved.body.taskKey;
  assert.deepEqual(saved.body,{status:'applied',taskKey:id,revision:1,todoId:'ownA',todoRevision:2});
  const state=f.state(),task=state.shared.tasks[id];
  assert.equal(task.title,cmd.values.title);assert.equal(task.assignee,'Alice');assert.equal(task.category,'IT');assert.equal(task.dueDate,'2026-12-09');assert.equal(task.recurrence,'none');
  assert.equal(state.personal.alice.todos.ownA.completed,true);assert.equal(state.personal.alice.todos.ownA.text,original.personal.alice.todos.ownA.text);
  assert.equal(state.personal.alice.todos.ownA.memo,original.personal.alice.todos.ownA.memo);assert.equal(state.personal.alice.todos.ownA.revision,2);
  assert.deepEqual(state.personal.bob,original.personal.bob);
  assert.deepEqual(await f.send('alice','task-lifecycle',cmd),{code:200,body:{...saved.body,status:'already-applied'}});
  assert.equal((await f.send('alice','task-lifecycle',{...cmd,values:{...cmd.values,title:'Changed'}})).code,409);
  assert.equal((await f.send('alice','task-lifecycle',{...cmd,requestId:'promote-again',expectedTodoRevision:2})).code,409);
  assert.deepEqual(f.state(),state);
  const deletion={kind:'delete',requestId:'remove-promoted',taskKey:id,expectedRevision:1};
  const reviewed=await f.send('alice','task-delete-review',deletion);assert.equal(reviewed.code,200);
  assert.equal((await f.send('alice','task-lifecycle',deletion)).code,200);
  assert.equal(Object.hasOwn(f.state().shared.tasks??{},id),false);
  assert.equal(f.state().personal.alice.todos.ownA.completed,true);
  assert.deepEqual(await f.send('alice','task-lifecycle',cmd),{code:200,body:{...saved.body,status:'already-applied'}});
  assert.equal(Object.hasOwn(f.state().shared.tasks??{},id),false);
});

test('opt-in shared task archive keeps the exact task and related data, projects history to viewers, and restores without revision change',async()=>{
  const f=fixture({archive:true});
  const made=await f.send('alice','task-lifecycle',{kind:'create',requestId:'archive-create',title:'Completed task',description:'Keep history'});
  assert.equal(made.code,200);const id=made.body.taskKey;
  assert.equal((await f.send('alice','task-lifecycle',{kind:'status',taskKey:id,expectedRevision:1,requestId:'archive-complete',status:'完了',completedMemo:'Keep memo'})).code,200);
  const before=f.state(),command={kind:'task-archive',requestId:'archive-save',taskKey:id,expectedRevision:2,expectedArchive:null};
  const disabled=fixture();assert.equal((await disabled.send('alice','task-lifecycle',command)).code,400);
  assert.equal(Object.hasOwn((await disabled.send('alice','read')).body.board,'taskArchives'),false);
  assert.equal((await f.send('bob','task-lifecycle',command)).code,403);
  assert.equal((await f.send('alice','task-lifecycle',{...command,expectedRevision:1})).code,409);
  assert.deepEqual(f.state(),before);
  const saved=await f.send('alice','task-lifecycle',command);
  assert.deepEqual(saved,{code:200,body:{status:'applied',taskKey:id,revision:2,archived:true}});
  const archived=f.state();assert.deepEqual(archived.shared,before.shared);assert.deepEqual(archived.personal,before.personal);
  const marker=archived.internal.workflowV152Rest.archives[id];
  for(const uid of ['alice','bob']){
    const response=await f.send(uid,'read');assert.equal(response.code,200);
    assert.deepEqual(response.body.board.taskArchives,[{id,archive:marker,duplicateTargetId:''}]);
    assert.ok(response.body.board.tasks.some(row=>row.id===id&&row.revision===2));
  }
  const restore={kind:'task-restore',requestId:'archive-restore',taskKey:id,expectedRevision:2,expectedArchive:marker};
  assert.equal((await f.send('alice','task-lifecycle',{...restore,expectedArchive:{...marker,archivedAt:marker.archivedAt-1}})).code,409);
  assert.deepEqual(f.state(),archived);
  assert.deepEqual(await f.send('alice','task-lifecycle',restore),{code:200,body:{status:'applied',taskKey:id,revision:2,archived:false}});
  const restored=f.state();assert.deepEqual(restored.shared,before.shared);assert.deepEqual(restored.personal,before.personal);
  assert.deepEqual((await f.send('alice','read')).body.board.taskArchives,[]);
  assert.deepEqual(await f.send('alice','task-lifecycle',command),{code:200,body:{status:'already-applied',taskKey:id,revision:2,archived:true}});
  assert.deepEqual(f.state(),restored);
});

test('opt-in personal reminder API preserves private ownership, exact baseline and historical retry',async()=>{
  const off=fixture();
  const made=await off.send('alice','task-lifecycle',{kind:'create',requestId:'reminder-off-task',title:'Task',description:''});
  assert.equal(made.code,200);
  const cmd={kind:'reminder-set',requestId:'reminder-off',taskKey:made.body.taskKey,expected:null,at:1796428860000,note:'check'};
  assert.equal((await off.send('bob','reminder-write',cmd)).code,404);
  assert.equal(Object.hasOwn((await off.send('bob','read')).body.board,'personalReminderTaskIds'),false);
  const f=fixture({reminders:true});
  const task=await f.send('alice','task-lifecycle',{kind:'create',requestId:'reminder-task',title:'Task',description:''});
  assert.equal(task.code,200);
  const id=task.body.taskKey,command={...cmd,taskKey:id,requestId:'reminder-set'};
  const initial=await f.send('bob','read');
  assert.equal(initial.code,200);assert.ok(initial.body.board.personalReminderTaskIds.includes(id));
  assert.equal((await f.send('bob','reminder-write',{...command,uid:'alice'})).code,400);
  assert.deepEqual(await f.send('bob','reminder-write',command),{code:200,body:{status:'applied',taskKey:id,requestId:'reminder-set',cleared:false}});
  assert.deepEqual((await f.send('alice','read')).body.board.reminders,[]);
  const saved=(await f.send('bob','read')).body.board.reminders;
  assert.deepEqual(saved,[{id,at:command.at,note:'check',updatedAt:1796428800000}]);
  assert.equal((await f.send('bob','reminder-write',{...command,requestId:'stale-reminder'})).code,409);
  const done=await f.send('alice','task-lifecycle',{kind:'status',requestId:'reminder-complete',taskKey:id,expectedRevision:1,status:'\u5b8c\u4e86',completedMemo:''});
  assert.equal(done.code,200);
  assert.equal((await f.send('bob','read')).body.board.personalReminderTaskIds.includes(id),false);
  const {id:_,...expected}=saved[0],clear={kind:'reminder-clear',requestId:'reminder-clear',taskKey:id,expected};
  assert.deepEqual(await f.send('bob','reminder-write',clear),{code:200,body:{status:'applied',taskKey:id,requestId:'reminder-clear',cleared:true}});
  const after=f.state();
  assert.deepEqual(await f.send('bob','reminder-write',command),{code:200,body:{status:'already-applied',taskKey:id,requestId:'reminder-set',cleared:false}});
  assert.deepEqual(f.state(),after);assert.deepEqual((await f.send('bob','read')).body.board.reminders,[]);
});

test('formal viewer can set, acknowledge and automatically clear an own completed reminder without shared edit access',async()=>{
  const {chromium,expect}=await import('@playwright/test'),f=fixture({reminders:true});
  const made=await f.send('alice','task-lifecycle',{kind:'create',requestId:'reminder-browser-task',title:'Reminder task',description:''});
  assert.equal(made.code,200);const id=made.body.taskKey;
  const bootSource=boot.replace("apiBaseUrl:'https://api.example.invalid'","apiBaseUrl:'https://api.example.invalid',enablePersonalReminders:true");
  assert.notEqual(bootSource,boot);
  const browser=await chromium.launch({headless:true});
  try{
    const context=await browser.newContext({serviceWorkers:'block'}),errors=[],blocked=[];
    await context.route('**/*',async route=>{
      try{
        const req=route.request(),url=new URL(req.url());
        if(url.origin===api&&url.pathname.startsWith('/api/v1/')&&!url.search)return await route.fulfill(await f.dispatch(req.method(),url.pathname,await req.allHeaders(),req.postDataBuffer()));
        if(url.origin===origin&&req.method()==='GET'&&!url.search){const asset=await browserAsset(url.pathname,bootSource);if(asset)return await route.fulfill({status:200,...asset});if(url.pathname==='/favicon.ico')return await route.fulfill({status:204});}
        blocked.push(url.origin+url.pathname);await route.abort();
      }catch(error){errors.push(error.message);await route.abort();}
    });
    const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));const el=id=>page.locator('#'+id);
    await page.goto(origin+prefix+'index.html');
    await el('formalEmail').fill('bob@example.invalid');await el('password').fill('Synthetic-Only!');await el('signIn').click();
    await expect(el('formalReminderControls')).toBeVisible();await expect(el('formalTaskAdd')).toBeHidden();
    await el('formalReminderTaskSelect').selectOption(id);await el('formalReminderSet').click();
    await el('formalReminderAt').fill('2099-01-02T09:00');
    await el('formalReminderNote').fill('Bob private reminder');await el('formalEditSave').click();
    await expect(el('formalReminders')).toContainText('Bob private reminder');
    assert.equal(f.state().personal.bob.reminders[id].at,Date.parse('2099-01-02T00:00:00.000Z'));
    assert.equal(f.state().personal.alice.reminders,undefined);
    await expect(el('formalReminderClear')).toBeEnabled();
    await expect(el('formalReminderTodaySummary')).toContainText('確認時刻到来 0件');
    await el('formalReminderClear').click();await el('formalEditSave').click();
    await expect.poll(()=>f.state().personal.bob.reminders?.[id]).toBeUndefined();
    await expect(el('formalReminderSet')).toBeEnabled();
    await el('formalReminderSet').click();await el('formalReminderAt').fill('2099-01-02T09:00');
    await el('formalReminderNote').fill('Bob private reminder');await el('formalEditSave').click();
    await expect(el('formalReminders')).toContainText('Bob private reminder');
    const done=await f.send('alice','task-lifecycle',{kind:'status',requestId:'reminder-browser-done',taskKey:id,expectedRevision:1,status:'\u5b8c\u4e86',completedMemo:''});assert.equal(done.code,200);
    await el('formalBoardReload').click();
    await expect.poll(()=>f.state().personal.bob.reminders?.[id]).toBeUndefined();
    await expect(el('formalReminderControls')).toBeVisible();
    await expect(el('formalReminderSet')).toBeDisabled();await expect(el('formalReminderClear')).toBeDisabled();
    await expect(el('formalReminders')).not.toContainText('Bob private reminder');
    assert.equal(f.state().personal.bob.reminders,undefined);
    await page.evaluate(()=>window.syntheticSlice.dispose());await expect(el('privatePanel')).toBeHidden();
    await expect(el('formalReminderTaskSelect')).toHaveText('');await expect(el('formalReminderNote')).toHaveValue('');
    await expect(el('formalReminderTodaySection')).toBeHidden();await expect(el('formalReminderToday')).toHaveText('');
    assert.deepEqual(blocked,[]);assert.deepEqual(errors,[]);
  }finally{await browser.close();}
});

test('opt-in shared task links reject cycles, viewers, stale pairs and pending prerequisite completion',async()=>{
  const off=fixture(),f=fixture({taskLinks:true});
  const offRead=await off.send('alice','read');assert.equal(offRead.code,200);assert.equal(Object.hasOwn(offRead.body.board,'taskLinks'),false);
  const make=async(f,requestId)=>{const result=await f.send('alice','task-lifecycle',{kind:'create',requestId,title:'Task '+requestId,description:''});assert.equal(result.code,200);return result.body.taskKey;};
  const a=await make(f,'link-a'),b=await make(f,'link-b'),c=await make(f,'link-c');
  const command={kind:'prerequisite',requestId:'link-set',taskKey:a,peerKey:b,expectedRevision:1,expected:{forward:false,reverse:false},linked:true};
  assert.equal((await off.send('alice','task-link-write',command)).code,404);
  assert.equal((await f.send('bob','task-link-write',command)).code,403);
  assert.equal((await f.send('alice','task-link-write',{...command,uid:'bob'})).code,400);
  const ack={status:'applied',taskKey:a,peerKey:b,requestId:'link-set',kind:'prerequisite',linked:true};
  assert.deepEqual(await f.send('alice','task-link-write',command),{code:200,body:ack});
  assert.equal(f.state().internal.workflowV148Rest.dependencies[a][b],true);
  assert.equal(f.state().shared.tasks[a].revision,1);
  const read=await f.send('bob','read');assert.equal(read.code,200);assert.deepEqual(read.body.board.taskLinks.find(row=>row.taskKey===a),{taskKey:a,completed:false,canBePrerequisite:true,canBeRelated:true,prerequisites:[{taskKey:b,reverse:false}],related:[]});
  assert.equal(read.body.board.taskLinks.find(row=>row.taskKey===b).prerequisites.length,0);
  assert.equal((await f.send('alice','task-link-write',{...command,requestId:'link-cycle',taskKey:b,peerKey:a,expected:{forward:false,reverse:true}})).code,409);
  assert.equal((await f.send('alice','task-link-write',{...command,requestId:'link-stale'})).code,409);
  const complete=(taskKey,requestId)=>({kind:'status',taskKey,requestId,expectedRevision:1,status:'\u5b8c\u4e86',completedMemo:''});
  const before=f.state();
  assert.equal((await f.send('alice','task-lifecycle',complete(a,'link-blocked'))).code,409);assert.deepEqual(f.state(),before);
  const bulk={kind:'bulk-status',requestId:'link-bulk',status:'\u5b8c\u4e86',items:[{taskKey:b,expectedRevision:1,expectedStatus:'\u672a\u7740\u624b'},{taskKey:a,expectedRevision:1,expectedStatus:'\u672a\u7740\u624b'}]};
  assert.equal((await f.send('alice','task-lifecycle',bulk)).code,409);assert.deepEqual(f.state(),before);
  assert.equal((await f.send('alice','task-lifecycle',complete(b,'link-complete-peer'))).code,200);
  assert.equal((await f.send('alice','task-lifecycle',complete(a,'link-complete-source'))).code,200);
  const related={kind:'related',requestId:'link-related',taskKey:a,peerKey:c,expectedRevision:2,expected:{forward:false,reverse:false},linked:true};
  assert.equal((await f.send('alice','task-link-write',related)).code,200);
  assert.equal(f.state().internal.workflowV148Rest.relations[a][c],true);assert.equal(f.state().internal.workflowV148Rest.relations[c][a],true);
  const links=(await f.send('bob','read')).body.board.taskLinks;assert.deepEqual(links.find(row=>row.taskKey===a).related,[{taskKey:c,forward:true,reverse:true}]);assert.deepEqual(links.find(row=>row.taskKey===c).related,[{taskKey:a,forward:true,reverse:true}]);
  const remove={...related,requestId:'link-remove',linked:false,expected:{forward:true,reverse:true}};
  assert.equal((await f.send('alice','task-link-write',remove)).code,200);
  const final=f.state();assert.equal(final.internal.workflowV148Rest.relations,undefined);
  assert.equal((await f.send('alice','task-link-write',related)).body.status,'already-applied');assert.deepEqual(f.state(),final);
});

test('opt-in follow-up creates the task and its symmetric relationship atomically with real planners',async()=>{
  const off=fixture(),f=fixture({taskLinks:true});
  const source=await f.send('alice','task-lifecycle',{kind:'create',requestId:'follow-source',title:'Original',description:''});assert.equal(source.code,200);
  const id=source.body.taskKey;
  const command={kind:'create-followup',requestId:'follow-new',sourceTaskKey:id,expectedSourceRevision:1,values:{title:'Follow-up',description:'Next',assignee:'Alice',category:'IT',status:'未着手',priority:'高',dueDate:'',dueTime:'',requester:'',tags:[],checklist:[],pinned:false,recurrence:'none'}};
  const before=f.state();
  assert.equal((await off.send('alice','task-lifecycle',command)).code,400);
  assert.equal((await f.send('bob','task-lifecycle',command)).code,403);
  assert.equal((await f.send('alice','task-lifecycle',{...command,expectedSourceRevision:0})).code,409);
  assert.deepEqual(f.state(),before);
  const result=await f.send('alice','task-lifecycle',command);
  assert.equal(result.code,200);const key=result.body.taskKey;
  assert.deepEqual(result.body,{status:'applied',taskKey:key,revision:1,sourceTaskKey:id});
  const saved=f.state();assert.equal(saved.shared.tasks[key].title,'Follow-up');assert.deepEqual(saved.shared.tasks[id],before.shared.tasks[id]);
  assert.equal(saved.internal.workflowV148Rest.relations[id][key],true);assert.equal(saved.internal.workflowV148Rest.relations[key][id],true);assert.deepEqual(saved.personal,before.personal);
  assert.deepEqual((await f.send('alice','task-lifecycle',command)).body,{...result.body,status:'already-applied'});assert.deepEqual(f.state(),saved);
  assert.equal((await f.send('alice','task-lifecycle',{...command,values:{...command.values,title:'Changed'}})).code,409);assert.deepEqual(f.state(),saved);
  const unlink={kind:'related',requestId:'follow-unlink',taskKey:id,peerKey:key,expectedRevision:1,expected:{forward:true,reverse:true},linked:false};
  assert.equal((await f.send('alice','task-link-write',unlink)).code,200);
  const after=f.state();assert.equal(after.internal.workflowV148Rest?.relations,undefined);
  assert.equal((await f.send('alice','task-lifecycle',command)).body.status,'already-applied');assert.deepEqual(f.state(),after);
});

test('opt-in duplicate merge review and write use the same scoped atomic candidate',async()=>{
  const off=fixture(),f=fixture({taskLinks:true,archive:true,taskMerge:true});
  const make=async(requestId,description)=>{const result=await f.send('alice','task-lifecycle',{kind:'create',requestId,title:requestId,description});assert.equal(result.code,200);return result.body.taskKey;};
  const a=await make('merge-source','source note'),b=await make('merge-target','target note'),c=await make('merge-peer','');
  const query={taskKey:a,targetKey:b,expectedRevision:1,expectedTargetRevision:1};
  assert.equal((await off.send('alice','task-merge-review',query)).code,404);
  assert.equal((await f.send('bob','task-merge-review',query)).code,403);
  assert.equal((await f.send('alice','task-link-write',{kind:'related',requestId:'merge-peer-link',taskKey:a,peerKey:c,expectedRevision:1,expected:{forward:false,reverse:false},linked:true})).code,200);
  const before=f.state(),count=f.transactions(),review=await f.send('alice','task-merge-review',query);
  assert.equal(review.code,200);assert.equal(review.body.review.movedRelations,1);assert.equal(review.body.review.addsDescription,true);
  assert.equal(f.transactions(),count);assert.deepEqual(f.state(),before);
  const cmd={...query,kind:'task-merge',requestId:'merge-commit',approval:review.body.review.approval};
  assert.equal((await off.send('alice','task-merge-write',cmd)).code,404);
  assert.equal((await f.send('bob','task-merge-write',cmd)).code,403);
  assert.equal((await f.send('alice','task-merge-write',{...cmd,approval:'0'.repeat(64)})).code,409);
  assert.deepEqual(f.state(),before);
  const result=await f.send('alice','task-merge-write',cmd);
  assert.deepEqual(result,{code:200,body:{status:'applied',taskKey:a,targetKey:b,revision:2,targetRevision:2,requestId:'merge-commit'}});
  const saved=f.state();assert.equal(saved.shared.tasks[a].status,'\u5b8c\u4e86');assert.equal(saved.shared.tasks[a].description,'source note');assert.match(saved.shared.tasks[b].description,/source note/);
  assert.equal(saved.internal.workflowV152Rest.duplicates[a].targetId,b);assert.equal(saved.internal.workflowV152Rest.archives[a].reason,'duplicate');
  assert.equal(saved.internal.workflowV148Rest.relations[b][c],true);assert.equal(saved.internal.workflowV148Rest.relations[c][b],true);assert.equal(saved.internal.workflowV148Rest.relations[a],undefined);
  assert.deepEqual(saved.personal,before.personal);
  assert.equal((await f.send('alice','task-merge-write',cmd)).body.status,'already-applied');assert.deepEqual(f.state(),saved);
  const read=await f.send('bob','read');assert.equal(read.code,200);assert.equal(read.body.board.taskArchives.find(row=>row.id===a).duplicateTargetId,b);
});
