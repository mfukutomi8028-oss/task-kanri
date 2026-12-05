import {test,expect} from '@playwright/test';
const path='/test-harness/staged-auth-ui-v580/index.html';
const el=(page,id)=>page.locator('#'+id);
const login=async(page,{email='alice@example.invalid',remember=false,password='synthetic'}={})=>{
 await el(page,'formalEmail').fill(email);await el(page,'rememberAccount').setChecked(remember);await el(page,'password').fill(password);await el(page,'signIn').click();
};
const bound=page=>expect(el(page,'privatePanel')).toBeVisible();
test.beforeEach(async({page})=>{
 await page.route('**/staged-auth-ui-v580/client.js',route=>route.fulfill({contentType:'text/javascript',body:"import {installFormalUiFixture} from '/tests/fixtures/staged-formal-account-ui.mjs';window.fixture=installFormalUiFixture();"}));
 await page.goto(path);await expect(el(page,'authPanel')).toBeVisible();
});
test('formal login selects shared-device session persistence unless explicitly remembered',async({page})=>{
 await expect(el(page,'rememberAccount')).not.toBeChecked();await login(page);await bound(page);
 expect(await page.evaluate(()=>fixture.calls.slice(0,2))).toEqual([['persistence','session'],['login','alice@example.invalid']]);
 await expect(el(page,'role')).toHaveText('編集者');await expect(el(page,'password')).toHaveValue('');
 await el(page,'signOut').click();await expect(el(page,'authPanel')).toBeVisible();await login(page,{remember:true});await bound(page);
 expect(await page.evaluate(()=>fixture.calls.filter(c=>c[0]==='persistence'))).toEqual([['persistence','session'],['persistence','local']]);
});
test('rejected login clears and masks password without exposing identity',async({page})=>{
 await el(page,'formalEmail').fill('alice@example.invalid');await el(page,'password').fill('wrong');await el(page,'togglePassword').click();await expect(el(page,'password')).toHaveAttribute('type','text');await el(page,'signIn').click();
 await expect(el(page,'status')).toContainText('認証に失敗');await expect(el(page,'password')).toHaveAttribute('type','password');await expect(el(page,'password')).toHaveValue('');await expect(el(page,'privatePanel')).toBeHidden();
});
test('password reset gives a neutral response and does not expose password or private state',async({page})=>{
 await el(page,'formalEmail').fill('alice@example.invalid');await el(page,'password').fill('secret');await el(page,'requestReset').click();await expect(el(page,'status')).toContainText('登録されている場合');
 expect(await page.evaluate(()=>fixture.calls)).toEqual([['reset','alice@example.invalid']]);await expect(el(page,'password')).toHaveValue('');await expect(el(page,'privatePanel')).toBeHidden();
 await page.evaluate(()=>fixture.setFailReset(true));await el(page,'requestReset').click();await expect(el(page,'status')).toContainText('再設定を要求できません');
});
test('unverified email never exposes private state and binds only after verification refresh',async({page})=>{
 await page.evaluate(()=>fixture.setVerified(false));await login(page);await expect(el(page,'verificationPanel')).toBeVisible();await expect(el(page,'privatePanel')).toBeHidden();
 await el(page,'sendVerification').click();await expect(el(page,'status')).toContainText('確認メール');expect(await page.evaluate(()=>fixture.calls)).toContainEqual(['verify','alice']);
 await el(page,'checkVerification').click();await bound(page);await expect(el(page,'verificationPanel')).toBeHidden();
});
test('switch confirms unsaved input then signs out before a different account can bind',async({page})=>{
 await login(page);await bound(page);await el(page,'draft').fill('private synthetic');page.once('dialog',dialog=>dialog.dismiss());await el(page,'switchAccount').click();await bound(page);await expect(el(page,'draft')).toHaveValue('private synthetic');
 page.once('dialog',dialog=>dialog.accept());await el(page,'switchAccount').click();await expect(el(page,'authPanel')).toBeVisible();await expect(el(page,'privatePanel')).toBeHidden();await expect(el(page,'draft')).toHaveValue('');await expect(el(page,'rememberAccount')).not.toBeChecked();
 await login(page,{email:'bob@example.invalid'});await bound(page);await expect(el(page,'role')).toHaveText('閲覧者');expect(await page.evaluate(()=>fixture.calls)).toContainEqual(['logout']);
});
test('approval withdrawal clears identity and a failed logout cannot restore it',async({page})=>{
 await login(page);await bound(page);await el(page,'draft').fill('private synthetic');await page.evaluate(()=>fixture.setApproval(false));await expect(el(page,'offlinePanel')).toBeVisible();await expect(el(page,'privatePanel')).toBeHidden();await expect(el(page,'displayName')).toHaveText('-');await expect(el(page,'draft')).toHaveValue('');
 await page.evaluate(()=>fixture.setFailLogout(true));await el(page,'lockedSignOut').click();await expect(el(page,'status')).toContainText('ログアウトは未確認');await expect(el(page,'privatePanel')).toBeHidden();await page.evaluate(()=>fixture.setFailLogout(false));await el(page,'lockedSignOut').click();await expect(el(page,'authPanel')).toBeVisible();
});
test('late authority response after disconnect does not reveal the previous account',async({page})=>{
 await login(page);await bound(page);await page.evaluate(()=>{fixture.pauseRead();void fixture.refresh();});await expect(el(page,'privatePanel')).toBeHidden();await page.evaluate(()=>fixture.disconnect());await expect(el(page,'offlinePanel')).toBeVisible();await page.evaluate(()=>fixture.resumeRead());await expect(el(page,'privatePanel')).toBeHidden();await expect(el(page,'displayName')).toHaveText('-');
});
test('same UID refresh preserves draft, different UID clears even with the same display name',async({page})=>{
 await login(page);await bound(page);await el(page,'draft').fill('synthetic');await page.evaluate(()=>fixture.refresh());await bound(page);await expect(el(page,'draft')).toHaveValue('synthetic');await page.evaluate(()=>fixture.changeUser('bob'));await expect(el(page,'role')).toHaveText('閲覧者');await expect(el(page,'draft')).toHaveValue('');
});
test('formal controls fit narrow phones and desktop',async({page})=>{
 for(const width of [320,390,1280]){await page.setViewportSize({width,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);for(const id of ['formalEmail','password','togglePassword','requestReset','signIn'])expect((await el(page,id).boundingBox()).height).toBeGreaterThanOrEqual(44);}
});

test('pagehide removes private DOM until pageshow completes a fresh authority check',async({page})=>{
 await login(page);await bound(page);await el(page,'draft').fill('synthetic private draft');
 await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})));
 await expect(el(page,'privatePanel')).toBeHidden();await expect(el(page,'displayName')).toHaveText('-');await expect(el(page,'draft')).toHaveValue('');
 await page.evaluate(()=>fixture.refresh());await expect(el(page,'privatePanel')).toBeHidden();
 await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));await bound(page);await expect(el(page,'draft')).toHaveValue('');
});


test('formal board uses UID rather than equal display names for individual ToDos',async({page})=>{
 await login(page);await bound(page);await expect(el(page,'formalTasks')).toHaveText('Shared task');await expect(el(page,'formalTodos')).toContainText('Alice only');
 await page.evaluate(()=>fixture.changeUser('bob'));await expect(el(page,'formalTodos')).toContainText('Bob only');await expect(el(page,'formalTodos')).not.toContainText('Alice only');
});
test('late board response cannot restore private rows after disconnect',async({page})=>{
 await page.evaluate(()=>fixture.pauseBoard());await login(page);await bound(page);await expect(el(page,'formalBoardPanel')).toBeVisible();
 await page.evaluate(()=>{fixture.disconnect();fixture.resumeBoard();});await expect(el(page,'privatePanel')).toBeHidden();await expect(el(page,'formalTasks')).toBeEmpty();await expect(el(page,'formalTodos')).toBeEmpty();
});
test('failed board reload clears previous rows and revocation removes the panel',async({page})=>{
 await login(page);await bound(page);await expect(el(page,'formalTodos')).toContainText('Alice only');await page.evaluate(()=>fixture.setBoardFailure(true));await el(page,'formalBoardReload').click();
 await expect(el(page,'formalBoardStatus')).toContainText('\u8aad\u307f\u8fbc\u3081\u307e\u305b\u3093');await expect(el(page,'formalTodos')).toBeEmpty();await page.evaluate(()=>fixture.setApproval(false));await expect(el(page,'privatePanel')).toBeHidden();await expect(el(page,'formalTasks')).toBeEmpty();
});

const boardLists=['formalTasks','formalTodos','formalSchedules','formalKnowledge','formalBusinessMemos','formalTaskStarts','formalStickyNotes','formalInbox','formalReminders'];
test('formal shared lists display titles and dates as literal text',async({page})=>{
 await login(page);await bound(page);await expect(el(page,'formalSchedules')).toContainText('Shared schedule');await expect(el(page,'formalSchedules')).toContainText('2026-12-03T09:00');
 await expect(el(page,'formalKnowledge')).toHaveText('Shared knowledge');await expect(el(page,'formalBusinessMemos')).toHaveText('<b>Shared memo</b>');await expect(el(page,'formalBusinessMemos').locator('b')).toHaveCount(0);
 await expect(el(page,'formalTaskStarts')).toContainText('Shared task');await expect(el(page,'formalTaskStarts')).toContainText('2026-12-03');await expect(el(page,'formalTaskStarts')).toContainText('未設定');
 for(const width of [320,390,1280]){await page.setViewportSize({width,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);}
});
test('approval withdrawal purges every shared and personal board list',async({page})=>{
 await login(page);await bound(page);await expect(el(page,'formalBusinessMemos')).toHaveText('<b>Shared memo</b>');await page.evaluate(()=>fixture.setApproval(false));await expect(el(page,'privatePanel')).toBeHidden();
 for(const id of boardLists)await expect(el(page,id)).toBeEmpty();
});
test('malformed shared payload clears all previously displayed board rows',async({page})=>{
 await login(page);await bound(page);await expect(el(page,'formalBusinessMemos')).toHaveText('<b>Shared memo</b>');await page.evaluate(()=>fixture.setMalformedBoard(true));await el(page,'formalBoardReload').click();await expect(el(page,'formalBoardStatus')).toContainText('読み込めません');
 for(const id of boardLists)await expect(el(page,id)).toBeEmpty();
});

test('private board lists follow UID and never display the former owner rows',async({page})=>{
 await login(page);await bound(page);await expect(el(page,'formalStickyNotes')).toHaveText('<b>Alice note</b>');await expect(el(page,'formalStickyNotes').locator('b')).toHaveCount(0);
 await expect(el(page,'formalInbox')).toContainText('Alice notice');await expect(el(page,'formalReminders')).toContainText('Alice reminder');
 await page.evaluate(()=>fixture.changeUser('bob'));
 for(const [id,label] of [['formalStickyNotes','note'],['formalInbox','notice'],['formalReminders','reminder']]){await expect(el(page,id)).toContainText('Bob '+label);await expect(el(page,id)).not.toContainText('Alice '+label);}
});
test('malformed private payload clears all shared and personal rows',async({page})=>{
 await login(page);await bound(page);await expect(el(page,'formalStickyNotes')).toContainText('Alice note');await page.evaluate(()=>fixture.setMalformedPrivate(true));await el(page,'formalBoardReload').click();await expect(el(page,'formalBoardStatus')).toContainText('読み込めません');
 for(const id of boardLists)await expect(el(page,id)).toBeEmpty();
});

const openTask=async page=>{await el(page,'formalTaskSelect').selectOption('task-a');await el(page,'formalTaskEdit').click();await expect(el(page,'formalEditForm')).toBeVisible();};
const openTodo=async(page,uid='alice')=>{await el(page,'formalTodoSelect').selectOption('todo-'+uid);await el(page,'formalTodoEdit').click();await expect(el(page,'formalEditForm')).toBeVisible();};
test('formal task edit preserves existing body and submits the displayed revision',async({page})=>{
 await login(page);await bound(page);await openTask(page);await expect(el(page,'formalEditDetail')).toHaveValue('Existing task body');await el(page,'formalEditText').fill('Updated title');
 for(const width of [320,390,1280]){await page.setViewportSize({width,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);}
 await el(page,'formalEditSave').click();await expect(el(page,'formalTasks')).toHaveText('Updated title');expect(await page.evaluate(()=>fixture.writes[0].intent)).toEqual({taskKey:'task-a',expectedRevision:1,requestId:'fixture-1',title:'Updated title',description:'Existing task body'});await expect(el(page,'formalEditForm')).toBeHidden();
});
test('viewer can edit own ToDo but cannot open shared task editor',async({page})=>{
 await login(page,{email:'bob@example.invalid'});await bound(page);await expect(el(page,'formalTaskEdit')).toBeHidden();await openTodo(page,'bob');await expect(el(page,'formalEditDetail')).toHaveValue('Bob memo');await el(page,'formalEditCompleted').check();await el(page,'formalEditSave').click();await expect(el(page,'formalTodos')).toContainText('完了 Bob only');expect(await page.evaluate(()=>fixture.writes[0].intent.memo)).toBe('Bob memo');expect(await page.evaluate(()=>fixture.writes[0].uid)).toBe('bob');
});
test('formal ToDo add and delete use the same scoped editor',async({page})=>{
 await login(page);await bound(page);await el(page,'formalTodoAdd').click();await el(page,'formalEditText').fill('New private ToDo');await el(page,'formalEditDetail').fill('New memo');await el(page,'formalEditSave').click();await expect(el(page,'formalTodos')).toContainText('New private ToDo');await el(page,'formalTodoSelect').selectOption('formalTodo_'+'a'.repeat(64));await el(page,'formalTodoEdit').click();page.once('dialog',dialog=>dialog.accept());await el(page,'formalEditDelete').click();await expect(el(page,'formalTodos')).not.toContainText('New private ToDo');expect(await page.evaluate(()=>fixture.writes.map(x=>x.intent.kind))).toEqual(['create','delete']);
});
test('unknown save result freezes the original command for exact same-request retry',async({page})=>{
 await login(page);await bound(page);await openTodo(page);await el(page,'formalEditText').fill('Retained');await page.evaluate(()=>fixture.setWriteResult('indeterminate'));await el(page,'formalEditSave').click();await expect(el(page,'formalEditStatus')).toContainText('未確認');await expect(el(page,'formalEditText')).toBeDisabled();await expect(el(page,'formalEditText')).toHaveValue('Retained');await page.evaluate(()=>fixture.setWriteResult(null));await el(page,'formalEditSave').click();await expect(el(page,'formalTodos')).toContainText('Retained');const writes=await page.evaluate(()=>fixture.writes);expect(writes[0]).toEqual(writes[1]);
});
test('conflict retains draft and blocks overwrite until reopen',async({page})=>{
 await login(page);await bound(page);await openTask(page);await el(page,'formalEditText').fill('Conflicting draft');await page.evaluate(()=>fixture.setWriteResult('conflict'));await el(page,'formalEditSave').click();await expect(el(page,'formalEditStatus')).toContainText('競合');await expect(el(page,'formalEditSave')).toBeDisabled();await expect(el(page,'formalEditText')).toHaveValue('Conflicting draft');expect(await page.evaluate(()=>fixture.writes.length)).toBe(1);
});
test('same UID authority revalidation retains an open editor draft',async({page})=>{
 await login(page);await bound(page);await openTodo(page);await el(page,'formalEditText').fill('In progress');await page.evaluate(()=>fixture.refresh());await bound(page);await expect(el(page,'formalEditForm')).toBeVisible();await expect(el(page,'formalEditText')).toHaveValue('In progress');await el(page,'formalEditSave').click();await expect(el(page,'formalTodos')).toContainText('In progress');
});
test('late save completion cannot restore an earlier account editor or private rows',async({page})=>{
 await login(page);await bound(page);await openTodo(page);await el(page,'formalEditText').fill('Old private input');await page.evaluate(()=>fixture.pauseWrite());await el(page,'formalEditSave').click();await expect(el(page,'formalEditSave')).toBeDisabled();await page.evaluate(()=>fixture.changeUser('bob'));await expect(el(page,'formalTodos')).toContainText('Bob only');await page.evaluate(()=>fixture.resumeWrite());await expect(el(page,'formalEditForm')).toBeHidden();await expect(el(page,'formalEditText')).toHaveValue('');await expect(el(page,'formalTodos')).not.toContainText('Old private input');expect(await page.evaluate(()=>fixture.writes.length)).toBe(1);
});

const addLifecycleTask=async(page,title='Synthetic lifecycle task')=>{
 await el(page,'formalTaskAdd').click();await el(page,'formalEditText').fill(title);await el(page,'formalEditDetail').fill('Preserved body');await el(page,'formalEditSave').click();
 await expect(el(page,'formalTasks')).toContainText(title+' / 未着手');await expect(el(page,'formalEditForm')).toBeHidden();
 const key=await page.evaluate(title=>Array.from(document.querySelectorAll('#formalTaskSelect option')).find(o=>o.textContent===title)?.value,title);
 expect(key).toMatch(/^formalTask_[0-9a-f]{64}$/);return key;
};
const openLifecycleState=async(page,key)=>{
 await el(page,'formalTaskSelect').selectOption(key);await el(page,'formalTaskStatus').click();await expect(el(page,'formalEditTaskState')).toBeVisible();
};
test('shared lifecycle creates, completes and reopens with exact displayed revision and leaves legacy edit intact',async({page})=>{
 await login(page);await bound(page);await expect(el(page,'formalTaskStatus')).toBeDisabled();
 const key=await addLifecycleTask(page);await openLifecycleState(page,key);await expect(el(page,'formalEditTaskState')).toHaveValue('未着手');await expect(el(page,'formalEditSave')).toBeDisabled();await expect(el(page,'formalEditText')).toBeDisabled();
 await el(page,'formalEditTaskState').selectOption('完了');await el(page,'formalEditDetail').fill('Completion memo');await el(page,'formalEditSave').click();await expect(el(page,'formalTasks')).toContainText('Synthetic lifecycle task / 完了');
 await openLifecycleState(page,key);await el(page,'formalEditTaskState').selectOption('対応中');await expect(el(page,'formalEditDetail')).toBeHidden();await el(page,'formalEditSave').click();await expect(el(page,'formalTasks')).toContainText('Synthetic lifecycle task / 対応中');
 const writes=await page.evaluate(()=>fixture.writes);expect(writes.map(w=>w.route)).toEqual(['task-lifecycle','task-lifecycle','task-lifecycle']);
 expect(writes.map(w=>w.intent)).toEqual([{kind:'create',requestId:'fixture-1',title:'Synthetic lifecycle task',description:'Preserved body'},{kind:'status',requestId:'fixture-2',taskKey:key,expectedRevision:1,status:'完了',completedMemo:'Completion memo'},{kind:'status',requestId:'fixture-3',taskKey:key,expectedRevision:2,status:'対応中',completedMemo:''}]);
 await el(page,'formalTaskSelect').selectOption(key);await el(page,'formalTaskEdit').click();await expect(el(page,'formalEditDetail')).toHaveValue('Preserved body');
});
test('staged task deletion requires confirmation and never treats a server conflict as success',async({page})=>{
 await login(page);await bound(page);const key=await addLifecycleTask(page);await openLifecycleState(page,key);
 await el(page,'formalEditDelete').click();await el(page,'formalTaskDeleteCancel').click();await expect(el(page,'formalEditStatus')).toContainText('取り消し');expect(await page.evaluate(()=>fixture.writes.length)).toBe(1);
 await page.evaluate(()=>fixture.setWriteResult('conflict'));await el(page,'formalEditDelete').click();await el(page,'formalTaskDeleteAccept').click();await expect(el(page,'formalEditStatus')).toContainText('競合');await expect(el(page,'formalTasks')).toContainText('Synthetic lifecycle task');await expect(el(page,'formalEditSave')).toBeDisabled();
 page.once('dialog',dialog=>dialog.accept());await el(page,'formalEditCancel').click();await page.evaluate(()=>fixture.setWriteResult(null));await openLifecycleState(page,key);
 await el(page,'formalEditDelete').click();await el(page,'formalTaskDeleteAccept').click();await expect(el(page,'formalEditForm')).toBeHidden();await expect(el(page,'formalTasks')).not.toContainText('Synthetic lifecycle task');await expect(el(page,'formalTasks')).toContainText('Shared task');
 const {writes,reviews}=await page.evaluate(()=>({writes:fixture.writes,reviews:fixture.taskDeletionReviews}));
 const {scheduleUnlinkApproval,...plain}=writes.at(-1).intent;expect(scheduleUnlinkApproval).toMatch(/^[0-9a-f]{64}$/);
 expect(plain).toEqual({kind:'delete',requestId:'fixture-4',taskKey:key,expectedRevision:1});expect(reviews.map(row=>row.intent.requestId)).toEqual(['fixture-2','fixture-3','fixture-3','fixture-4','fixture-4']);expect(reviews.at(-1).intent).toEqual(plain);
});
test('viewer cannot open shared lifecycle operations and legacy tasks remain outside status operations',async({page})=>{
 await login(page);await bound(page);await el(page,'formalTaskSelect').selectOption('task-a');await expect(el(page,'formalTaskStatus')).toBeDisabled();
 await page.evaluate(()=>fixture.changeUser('bob'));await expect(el(page,'role')).toHaveText('閲覧者');await expect(el(page,'formalTaskAdd')).toBeHidden();await expect(el(page,'formalTaskStatus')).toBeHidden();expect(await page.evaluate(()=>fixture.writes.length)).toBe(0);
});
test('unknown lifecycle write retains immutable command and never duplicates request ID on retry',async({page})=>{
 await login(page);await bound(page);await el(page,'formalTaskAdd').click();await el(page,'formalEditText').fill('Retry lifecycle');
 await page.evaluate(()=>fixture.setWriteResult('indeterminate'));await el(page,'formalEditSave').click();await expect(el(page,'formalEditStatus')).toContainText('未確認');await expect(el(page,'formalEditText')).toBeDisabled();
 await page.evaluate(()=>fixture.setWriteResult(null));await el(page,'formalEditSave').click();await expect(el(page,'formalTasks')).toContainText('Retry lifecycle / 未着手');const writes=await page.evaluate(()=>fixture.writes);expect(writes).toHaveLength(2);expect(writes[0]).toEqual(writes[1]);
});
test('late shared lifecycle ACK after account switch does not restore the former editor',async({page})=>{
 await login(page);await bound(page);await el(page,'formalTaskAdd').click();await el(page,'formalEditText').fill('Former editor');await page.evaluate(()=>fixture.pauseWrite());await el(page,'formalEditSave').click();await expect(el(page,'formalEditSave')).toBeDisabled();
 await page.evaluate(()=>fixture.changeUser('bob'));await expect(el(page,'role')).toHaveText('閲覧者');await page.evaluate(()=>fixture.resumeWrite());await expect(el(page,'formalEditForm')).toBeHidden();await expect(el(page,'formalEditText')).toHaveValue('');await expect(el(page,'formalTaskAdd')).toBeHidden();expect(await page.evaluate(()=>fixture.writes.length)).toBe(1);
});
test('lifecycle editor and actions fit narrow phone widths and desktop',async({page})=>{
 await login(page);await bound(page);const key=await addLifecycleTask(page);await openLifecycleState(page,key);await el(page,'formalEditTaskState').selectOption('完了');
 for(const width of [320,390,1280]){await page.setViewportSize({width,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);}
});

const todoRow=(page,id)=>el(page,'formalTodos').locator('[data-formal-todo-id="'+id+'"]');
async function seedDrag(page){
 await page.evaluate(()=>fixture.seedReorderTodos());await login(page);await bound(page);
 await expect(todoRow(page,'todo-alice-3')).toHaveAttribute('draggable','true');
}
async function startDrag(page,id){
 const transfer=await page.evaluateHandle(()=>new DataTransfer());
 await todoRow(page,id).dispatchEvent('dragstart',{dataTransfer:transfer});return transfer;
}
async function dropAt(page,id,transfer,after=false){
 const row=todoRow(page,id),rect=await row.boundingBox();expect(rect).not.toBeNull();
 const event={dataTransfer:transfer,clientY:rect.y+rect.height*(after ? 0.9 : 0.1)};
 await row.dispatchEvent('dragover',event);await row.dispatchEvent('drop',event);
}
test('desktop drag moves the intended active ToDo and retains the exact baseline',async({page})=>{
 await seedDrag(page);await expect(todoRow(page,'todo-alice-done')).toHaveAttribute('draggable','false');
 await todoRow(page,'todo-alice-3').dragTo(todoRow(page,'todo-alice'),{targetPosition:{x:8,y:2}});
 await expect(el(page,'formalTodos').locator('li')).toHaveText(['未完了 Third alice','未完了 Alice only','未完了 Second alice','完了 Done alice']);
 const writes=await page.evaluate(()=>fixture.writes);
 expect(writes).toEqual([{uid:'alice',route:'todo-write',intent:{kind:'reorder',requestId:'fixture-1',todoId:'todo-alice-3',expectedRevision:1,targetId:'todo-alice',after:false,baseline:[['todo-alice',1],['todo-alice-2',1],['todo-alice-3',1]]}}]);
});
test('drag ignores no-op, completed targets, external drop and stale board generation',async({page})=>{
 await seedDrag(page);
 await dropAt(page,'todo-alice-2',await startDrag(page,'todo-alice'));
 await dropAt(page,'todo-alice-done',await startDrag(page,'todo-alice'));
 await dropAt(page,'todo-alice-3',await page.evaluateHandle(()=>new DataTransfer()),true);
 const stale=await startDrag(page,'todo-alice-3');await el(page,'formalBoardReload').click();await expect(todoRow(page,'todo-alice')).toHaveAttribute('draggable','true');
 await dropAt(page,'todo-alice',stale);
 expect(await page.evaluate(()=>fixture.writes)).toEqual([]);
 await expect(el(page,'formalTodos').locator('li').first()).toHaveText('未完了 Alice only');
});
test('uncertain drag retry uses the identical command and keeps the old order until confirmed',async({page})=>{
 await seedDrag(page);await page.evaluate(()=>fixture.setWriteResult('indeterminate'));
 await dropAt(page,'todo-alice',await startDrag(page,'todo-alice-3'));
 await expect(el(page,'formalEditStatus')).toContainText('未確認');await expect(todoRow(page,'todo-alice-3')).toHaveAttribute('draggable','false');await expect(el(page,'formalTodos').locator('li').first()).toHaveText('未完了 Alice only');
 await page.evaluate(()=>fixture.setWriteResult(null));await el(page,'formalEditSave').click();await expect(el(page,'formalTodos').locator('li').first()).toHaveText('未完了 Third alice');
 const writes=await page.evaluate(()=>fixture.writes);expect(writes).toHaveLength(2);expect(writes[0]).toEqual(writes[1]);
});
test('account switch invalidates a pending drag and absent drag hint preserves adjacent controls',async({page})=>{
 await seedDrag(page);const old=await startDrag(page,'todo-alice-3');
 await page.evaluate(()=>fixture.changeUser('bob'));await expect(el(page,'role')).toHaveText('閲覧者');await expect(todoRow(page,'todo-bob')).toHaveAttribute('draggable','true');
 await dropAt(page,'todo-bob',old);expect(await page.evaluate(()=>fixture.writes)).toEqual([]);
 await page.evaluate(()=>fixture.setDropAvailable(false));await el(page,'formalBoardReload').click();await expect(todoRow(page,'todo-bob-2')).toHaveAttribute('draggable','false');
 await el(page,'formalTodoSelect').selectOption('todo-bob-2');await expect(el(page,'formalTodoMoveUp')).toBeEnabled();await el(page,'formalTodoMoveUp').click();
 await expect(el(page,'formalTodos').locator('li').first()).toHaveText('未完了 Second bob');
 expect((await page.evaluate(()=>fixture.writes))[0].uid).toBe('bob');
});

async function seedCompletedDrag(page){
 await page.evaluate(()=>{fixture.seedReorderTodos();fixture.seedCompletedTodos();});await login(page);await bound(page);
 await expect(todoRow(page,'today-alice-c')).toHaveAttribute('draggable','true');
}
const todayRows=page=>el(page,'formalTodos').locator('[data-formal-todo-id^="today-alice-"]');
test('completed-today adjacent reorder sends only that segment and exact server day',async({page})=>{
 await seedCompletedDrag(page);
 await el(page,'formalTodoSelect').selectOption('today-alice-b');await expect(el(page,'formalTodoMoveUp')).toBeEnabled();
 await el(page,'formalTodoMoveUp').click();await expect(todayRows(page)).toHaveText(['完了 Today alice b','完了 Today alice a','完了 Today alice c']);
 expect((await page.evaluate(()=>fixture.writes))[0].intent).toEqual({kind:'reorder',requestId:'fixture-1',todoId:'today-alice-b',expectedRevision:1,direction:'up',segment:'completed-today',day:'2026-12-03',baseline:[['today-alice-a',1],['today-alice-b',1],['today-alice-c',1]]});
 await el(page,'formalTodoSelect').selectOption('todo-alice-done');await expect(el(page,'formalTodoMoveUp')).toBeDisabled();await expect(el(page,'formalTodoMoveDown')).toBeDisabled();
 await expect(el(page,'formalTodos').locator('li').first()).toHaveText('未完了 Alice only');
});
test('completed drag cannot cross segments or archive, and native drop persists within today',async({page})=>{
 await seedCompletedDrag(page);
 await dropAt(page,'todo-alice',await startDrag(page,'today-alice-c'));
 await dropAt(page,'today-alice-a',await startDrag(page,'todo-alice-3'));
 await dropAt(page,'todo-alice-done',await startDrag(page,'today-alice-c'));
 expect(await page.evaluate(()=>fixture.writes)).toEqual([]);
 await todoRow(page,'today-alice-c').dragTo(todoRow(page,'today-alice-a'),{targetPosition:{x:8,y:2}});
 await expect(todayRows(page)).toHaveText(['完了 Today alice c','完了 Today alice a','完了 Today alice b']);
 expect((await page.evaluate(()=>fixture.writes))[0].intent).toEqual({kind:'reorder',requestId:'fixture-1',todoId:'today-alice-c',expectedRevision:1,targetId:'today-alice-a',after:false,segment:'completed-today',day:'2026-12-03',baseline:[['today-alice-a',1],['today-alice-b',1],['today-alice-c',1]]});
});
test('completed move retains the exact retry command and reload invalidates a former day drag',async({page})=>{
 await seedCompletedDrag(page);
 await el(page,'formalTodoSelect').selectOption('today-alice-b');await page.evaluate(()=>fixture.setWriteResult('indeterminate'));await el(page,'formalTodoMoveUp').click();
 await expect(el(page,'formalEditStatus')).toContainText('未確認');await expect(todayRows(page).first()).toHaveText('完了 Today alice a');
 await page.evaluate(()=>fixture.setWriteResult(null));await el(page,'formalEditSave').click();await expect(todayRows(page).first()).toHaveText('完了 Today alice b');
 const writes=await page.evaluate(()=>fixture.writes);expect(writes).toHaveLength(2);expect(writes[0]).toEqual(writes[1]);
 const transfer=await startDrag(page,'today-alice-c');await page.evaluate(()=>fixture.setCompletedDay(null));await el(page,'formalBoardReload').click();await expect(todoRow(page,'today-alice-c')).toHaveAttribute('draggable','false');await dropAt(page,'today-alice-a',transfer);
 expect(await page.evaluate(()=>fixture.writes.length)).toBe(2);
 await el(page,'formalTodoSelect').selectOption('today-alice-b');await expect(el(page,'formalTodoMoveUp')).toBeDisabled();
 await el(page,'formalTodoSelect').selectOption('todo-alice-2');await expect(el(page,'formalTodoMoveUp')).toBeEnabled();
});
test('completed-day drag body limit preserves adjacent controls; stale day is rejected without local reorder',async({page})=>{
 await seedCompletedDrag(page);
 await page.evaluate(()=>fixture.setCompletedDrop(false));await el(page,'formalBoardReload').click();
 await expect(todoRow(page,'today-alice-a')).toHaveAttribute('draggable','false');await expect(todoRow(page,'todo-alice')).toHaveAttribute('draggable','true');
 await el(page,'formalTodoSelect').selectOption('today-alice-b');await expect(el(page,'formalTodoMoveUp')).toBeEnabled();
 await page.evaluate(()=>fixture.setCompletedDay(null));await el(page,'formalTodoMoveUp').click();
 await expect(el(page,'formalEditStatus')).toContainText('競合');await expect(todayRows(page).first()).toHaveText('完了 Today alice a');
 await expect(el(page,'formalEditSave')).toBeDisabled();
 expect((await page.evaluate(()=>fixture.writes))[0].intent.day).toBe('2026-12-03');
});

async function openStickyContent(page,id='note-alice'){
 await el(page,'formalStickySelect').selectOption(id);await el(page,'formalStickyEdit').click();
 await expect(el(page,'formalEditDetail')).toBeVisible();
}
test('approved viewer can create a blank own note on chosen page',async({page})=>{
 await page.evaluate(()=>fixture.seedStickyEditors());await login(page,{email:'bob@example.invalid'});await bound(page);
 await expect(el(page,'formalStickyNotes')).toHaveText('Bob note');
 await el(page,'formalStickyAdd').click();await el(page,'formalStickyPage').selectOption('3');await el(page,'formalEditSave').click();
 await expect(el(page,'formalStickyNotes')).toContainText('空の付箋');await expect(el(page,'formalEditForm')).toBeHidden();
 expect(await page.evaluate(()=>fixture.writes)).toEqual([{uid:'bob',route:'sticky-write',intent:{kind:'create',requestId:'fixture-1',page:3}}]);
});
test('sticky text edits retarget existing formatting and keep the content revision',async({page})=>{
 await page.evaluate(()=>fixture.seedStickyEditors());await login(page);await bound(page);await openStickyContent(page);
 await expect(el(page,'formalEditDetail')).toHaveText('Hello!');await el(page,'formalEditDetail').press('End');
 await el(page,'formalEditDetail').pressSequentially(' X');await el(page,'formalEditSave').click();
 await expect(el(page,'formalStickyNotes')).toContainText('Hello! X');
 expect((await page.evaluate(()=>fixture.writes))[0].intent).toEqual({kind:'update',requestId:'fixture-1',noteId:'note-alice',field:'content',expectedRevision:2,values:{text:'Hello! X',format:{text:'Hello! X',runs:[{start:0,end:5,flags:3,color:'blue',size:'large'}]}}});
});
test('sticky appearance write preserves other groups and deletion uses all four latest revisions',async({page})=>{
 await page.evaluate(()=>fixture.seedStickyEditors());await login(page);await bound(page);
 await el(page,'formalStickySelect').selectOption('note-alice');await el(page,'formalStickyAppearance').click();
 await expect(el(page,'formalStickyColor')).toHaveValue('mint');await el(page,'formalStickyColor').selectOption('peach');await el(page,'formalEditSave').click();
 await expect(el(page,'formalEditForm')).toBeHidden();
 expect((await page.evaluate(()=>fixture.writes))[0].intent).toEqual({kind:'update',requestId:'fixture-1',noteId:'note-alice',field:'appearance',expectedRevision:3,values:{color:'peach'}});
 await openStickyContent(page);page.once('dialog',d=>d.dismiss());await el(page,'formalEditDelete').click();
 expect(await page.evaluate(()=>fixture.writes.length)).toBe(1);
 page.once('dialog',d=>d.accept());await el(page,'formalEditDelete').click();
 await expect(el(page,'formalStickyNotes')).toHaveText('Legacy note');
 expect((await page.evaluate(()=>fixture.writes))[1].intent).toEqual({kind:'delete',requestId:'fixture-2',noteId:'note-alice',expectedRevisions:{content:2,appearance:4,layout:4,mobile:5}});
});
test('legacy and invalid optional sticky metadata remain readable but cannot be edited',async({page})=>{
 await page.evaluate(()=>fixture.seedStickyEditors());await login(page);await bound(page);
 await el(page,'formalStickySelect').selectOption('old-alice');await expect(el(page,'formalStickyEdit')).toBeDisabled();await expect(el(page,'formalStickyAppearance')).toBeDisabled();
 await page.evaluate(()=>fixture.corruptStickyEditor());await el(page,'formalBoardReload').click();
 await el(page,'formalStickySelect').selectOption('note-alice');await expect(el(page,'formalStickyEdit')).toBeDisabled();
 await expect(el(page,'formalStickyNotes')).toContainText('Hello!');expect(await page.evaluate(()=>fixture.writes)).toEqual([]);
});
test('sticky uncertain retry preserves exact empty body command and former UID draft is purged',async({page})=>{
 await page.evaluate(()=>fixture.seedStickyEditors());await login(page);await bound(page);await openStickyContent(page);
 await el(page,'formalEditDetail').fill('');await page.evaluate(()=>fixture.setWriteResult('indeterminate'));await el(page,'formalEditSave').click();
 await expect(el(page,'formalEditStatus')).toContainText('未確認');await expect(el(page,'formalEditDetail')).toHaveAttribute('contenteditable','false');
 await page.evaluate(()=>fixture.setWriteResult(null));await el(page,'formalEditSave').click();await expect(el(page,'formalStickyNotes')).toContainText('空の付箋');
 const writes=await page.evaluate(()=>fixture.writes);expect(writes).toHaveLength(2);expect(writes[0]).toEqual(writes[1]);expect(writes[0].intent.values).toEqual({text:'',format:null});
 await openStickyContent(page);await page.evaluate(()=>fixture.pauseWrite());await el(page,'formalEditDetail').fill('Former private');await el(page,'formalEditSave').click();
 await page.evaluate(()=>fixture.changeUser('bob'));await page.evaluate(()=>fixture.resumeWrite());
 await expect(el(page,'formalEditForm')).toBeHidden();await expect(el(page,'formalEditDetail')).toHaveValue('');
 await expect(el(page,'formalStickyNotes')).toHaveText('Bob note');
});

async function openStickyLayout(page,id='note-alice'){
 await el(page,'formalStickySelect').selectOption(id);await el(page,'formalStickyLayout').click();
 await expect(el(page,'formalStickyLayoutFields')).toBeVisible();
}
test('sticky geometry and page updates preserve other groups and omit unchanged values',async({page})=>{
 await page.evaluate(()=>fixture.seedStickyEditors());await login(page);await bound(page);await openStickyLayout(page);
 await expect(el(page,'formalStickyX')).toHaveValue('320');await expect(el(page,'formalStickyWidth')).toHaveValue('300');await expect(el(page,'formalStickyPage')).toHaveValue('3');
 await expect(el(page,'formalEditDetail')).toBeHidden();await el(page,'formalEditSave').click();
 expect(await page.evaluate(()=>fixture.writes)).toEqual([]);
 await el(page,'formalStickyWidth').fill('219');await el(page,'formalEditSave').click();
 expect(await page.evaluate(()=>fixture.writes)).toEqual([]);
 await el(page,'formalStickyWidth').fill('350');await el(page,'formalStickyPage').selectOption('4');await el(page,'formalEditSave').click();
 await expect(el(page,'formalEditForm')).toBeHidden();
 expect((await page.evaluate(()=>fixture.writes))[0].intent).toEqual({kind:'update',requestId:'fixture-1',noteId:'note-alice',field:'layout',expectedRevision:4,values:{width:350,page:4}});
 await openStickyLayout(page);await expect(el(page,'formalStickyWidth')).toHaveValue('350');await expect(el(page,'formalStickyPage')).toHaveValue('4');
 page.once('dialog',d=>d.accept());await el(page,'formalEditCancel').click();await openStickyContent(page);
 await expect(el(page,'formalEditDetail')).toHaveText('Hello!');
});
test('sticky layout unknown ACK retains identical request and clears former UID input',async({page})=>{
 await page.evaluate(()=>fixture.seedStickyEditors());await login(page);await bound(page);await openStickyLayout(page);
 await el(page,'formalStickyPage').selectOption('5');await page.evaluate(()=>fixture.setWriteResult('indeterminate'));await el(page,'formalEditSave').click();
 await expect(el(page,'formalEditStatus')).toContainText('未確認');await expect(el(page,'formalStickyX')).toBeDisabled();await expect(el(page,'formalStickyPage')).toBeDisabled();
 await page.evaluate(()=>fixture.setWriteResult(null));await el(page,'formalEditSave').click();await expect(el(page,'formalEditForm')).toBeHidden();
 const writes=await page.evaluate(()=>fixture.writes);expect(writes).toHaveLength(2);expect(writes[0]).toEqual(writes[1]);
 await openStickyLayout(page);await el(page,'formalStickyX').fill('888');await page.evaluate(()=>fixture.changeUser('bob'));
 await expect(el(page,'formalEditForm')).toBeHidden();await expect(el(page,'formalStickyX')).toHaveValue('');await expect(el(page,'formalStickyNotes')).toHaveText('Bob note');
});
test('sticky mobile reorder sends both revisions and retains selection after authoritative reload',async({page})=>{
 await page.evaluate(()=>{fixture.seedStickyEditors();fixture.seedStickyPeers();});await login(page);await bound(page);
 await el(page,'formalStickySelect').selectOption('note-alice');await expect(el(page,'formalStickyMoveUp')).toBeDisabled();await expect(el(page,'formalStickyMoveDown')).toBeEnabled();
 await el(page,'formalStickyMoveDown').click();await expect(el(page,'formalStickyNotes').locator('li')).toHaveText(['Peer note','Hello!','Legacy note']);
 await expect(el(page,'formalStickySelect')).toHaveValue('note-alice');await expect(el(page,'formalStickyMoveUp')).toBeEnabled();await expect(el(page,'formalStickyMoveDown')).toBeDisabled();
 expect((await page.evaluate(()=>fixture.writes))[0].intent).toEqual({kind:'move',requestId:'fixture-1',noteId:'note-alice',direction:'down',expectedRevision:5,expectedLayoutRevision:4});
 await el(page,'formalBoardReload').click();await expect(el(page,'formalStickySelect')).toHaveValue('note-alice');
 await el(page,'formalStickySelect').selectOption('old-alice');await expect(el(page,'formalStickyLayout')).toBeDisabled();await expect(el(page,'formalStickyMoveUp')).toBeDisabled();
 await page.evaluate(()=>fixture.invalidStickyMoveHint());await el(page,'formalBoardReload').click();await el(page,'formalStickySelect').selectOption('note-alice');
 await expect(el(page,'formalStickyMoveUp')).toBeDisabled();await expect(el(page,'formalStickyMoveDown')).toBeDisabled();
});

test('same verified account recheck restores selected schedule, sticky and ToDo after private DOM purge',async({page})=>{
 await page.evaluate(()=>{fixture.seedScheduleEditors();fixture.seedStickyEditors();fixture.seedStickyPeers();fixture.seedReorderTodos();});
 await login(page);await bound(page);
 const selections=[['formalScheduleSelect','canonical-schedule'],['formalStickySelect','peer-alice'],['formalTodoSelect','todo-alice-2']];
 for(const [id,value] of selections)await el(page,id).selectOption(value);
 await page.evaluate(()=>{fixture.pauseRead();void fixture.refresh();});
 await expect(el(page,'privatePanel')).toBeHidden();
 for(const [id] of selections)await expect(el(page,id).locator('option')).toHaveCount(0);
 await page.evaluate(()=>fixture.resumeRead());await bound(page);
 for(const [id,value] of selections)await expect(el(page,id)).toHaveValue(value);
});
test('denied access discards previous selections even when the same account reauthenticates',async({page})=>{
 await page.evaluate(()=>{fixture.seedScheduleEditors();fixture.seedStickyEditors();fixture.seedStickyPeers();fixture.seedReorderTodos();});
 await login(page);await bound(page);
 const selections=[['formalScheduleSelect','canonical-schedule','schedule-a'],['formalStickySelect','peer-alice','note-alice'],['formalTodoSelect','todo-alice-2','todo-alice']];
 for(const [id,value] of selections)await el(page,id).selectOption(value);
 await page.evaluate(()=>fixture.setApproval(false));await expect(el(page,'privatePanel')).toBeHidden();
 for(const [id] of selections)await expect(el(page,id).locator('option')).toHaveCount(0);
 await page.evaluate(()=>{fixture.setApproval(true);return fixture.refresh();});await bound(page);
 for(const [id,,initial] of selections)await expect(el(page,id)).toHaveValue(initial);
});

const richSurface=page=>page.locator('#formalEditDetail.origin-note-editable');
const richToolbar=page=>el(page,'formalEditForm').locator('.origin-note-format-tools');
async function selectRichRange(surface,start,end){
 await surface.evaluate((node,[a,b])=>{
  node.focus();
  const point=n=>{const walker=document.createTreeWalker(node,NodeFilter.SHOW_TEXT);let text;while((text=walker.nextNode())){if(n<=text.length)return [text,n];n-=text.length;}return [node,node.childNodes.length];};
  document.getSelection().setBaseAndExtent(...point(a),...point(b));
  node.dispatchEvent(new KeyboardEvent('keyup',{bubbles:true,key:'Shift'}));
 },[start,end]);
}
test('sticky reuses direct rich editor; formatting-only write persists exactly and keeps other revisions',async({page})=>{
 await page.evaluate(()=>fixture.seedStickyEditors());await login(page);await bound(page);await openStickyContent(page);
 const surface=richSurface(page),toolbar=richToolbar(page);await expect(surface.locator('strong em,em strong')).toHaveText('Hello');
 await selectRichRange(surface,0,5);await toolbar.getByRole('button',{name:'下線',exact:true}).click();await expect(surface.locator('u')).toHaveText('Hello');
 await toolbar.getByRole('combobox',{name:'文字色'}).selectOption('red');await toolbar.getByRole('combobox',{name:'文字サイズ'}).selectOption('xlarge');
 await expect(surface.locator('[data-note-format-color=red][data-note-format-size=xlarge]')).toHaveText('Hello');
 await el(page,'formalEditSave').click();await expect(el(page,'formalEditForm')).toBeHidden();await expect(toolbar).toHaveCount(0);
 expect((await page.evaluate(()=>fixture.writes))[0].intent).toEqual({kind:'update',requestId:'fixture-1',noteId:'note-alice',field:'content',expectedRevision:2,values:{text:'Hello!',format:{text:'Hello!',runs:[{start:0,end:5,flags:7,color:'red',size:'xlarge'}]}}});
 await openStickyContent(page);await expect(surface.locator('u')).toHaveText('Hello');await expect(surface.locator('[data-note-format-color=red]')).toHaveText('Hello');
 page.once('dialog',d=>d.accept());await el(page,'formalEditCancel').click();await openStickyLayout(page);await expect(el(page,'formalStickyPage')).toHaveValue('3');
});
test('sticky editor treats typed HTML literally and undo restores canonical formatting',async({page})=>{
 await page.evaluate(()=>fixture.seedStickyEditors());await login(page);await bound(page);await openStickyContent(page);
 const surface=richSurface(page),toolbar=richToolbar(page);
 await surface.fill('<img src=x onerror=alert(1)>');await expect(surface).toHaveText('<img src=x onerror=alert(1)>');await expect(surface.locator('img')).toHaveCount(0);
 await surface.press('Control+z');await expect(surface).toHaveText('Hello!');
 await selectRichRange(surface,0,5);await toolbar.getByRole('button',{name:'太字',exact:true}).click();await expect(surface.locator('strong')).toHaveCount(0);
 await surface.press('Control+z');await expect(surface.locator('strong')).toHaveText('Hello');
 await el(page,'formalEditSave').click();await expect(el(page,'formalEditForm')).toBeHidden();
 expect((await page.evaluate(()=>fixture.writes))[0].intent.values.format.runs).toEqual([{start:0,end:5,flags:3,color:'blue',size:'large'}]);
});
test('uncertain rich save locks selection controls and retries the exact immutable formatted command',async({page})=>{
 await page.evaluate(()=>fixture.seedStickyEditors());await login(page);await bound(page);await openStickyContent(page);
 const surface=richSurface(page),toolbar=richToolbar(page);await selectRichRange(surface,0,5);await toolbar.getByRole('button',{name:'下線',exact:true}).click();
 await page.evaluate(()=>fixture.setWriteResult('indeterminate'));await el(page,'formalEditSave').click();
 await expect(el(page,'formalEditStatus')).toContainText('未確認');await expect(surface).toHaveAttribute('contenteditable','false');
 await expect(toolbar.locator('button[aria-label="太字"]')).toBeDisabled();expect(await toolbar.evaluate(node=>node.inert)).toBe(true);
 await page.evaluate(()=>fixture.setWriteResult(null));await el(page,'formalEditSave').click();await expect(el(page,'formalEditForm')).toBeHidden();await expect(toolbar).toHaveCount(0);
 const writes=await page.evaluate(()=>fixture.writes);expect(writes).toHaveLength(2);expect(writes[0]).toEqual(writes[1]);expect(writes[0].intent.values.format.runs[0].flags).toBe(7);
});
test('rich editor cancel and former account ACK leave no editable DOM or private draft',async({page})=>{
 await page.evaluate(()=>fixture.seedStickyEditors());await login(page);await bound(page);await openStickyContent(page);
 const surface=richSurface(page),toolbar=richToolbar(page);await surface.fill('Private former');
 page.once('dialog',d=>d.accept());await el(page,'formalEditCancel').click();await expect(toolbar).toHaveCount(0);await expect(el(page,'formalEditDetail')).toHaveValue('');
 await openStickyContent(page);await expect(surface).toHaveText('Hello!');await surface.fill('Former account secret');
 await page.evaluate(()=>fixture.pauseWrite());await el(page,'formalEditSave').click();
 await page.evaluate(()=>fixture.changeUser('bob'));await page.evaluate(()=>fixture.resumeWrite());
 await expect(el(page,'formalEditForm')).toBeHidden();await expect(toolbar).toHaveCount(0);await expect(surface).toHaveCount(0);await expect(el(page,'formalEditDetail')).toHaveValue('');
 await expect(el(page,'formalStickyNotes')).toHaveText('Bob note');await openStickyContent(page,'note-bob');await expect(surface).toHaveText('Bob note');await expect(surface.locator('strong,em,u')).toHaveCount(0);
});
test('unconfirmed composition cannot be submitted and rejected write re-enables editor',async({page})=>{
 await page.evaluate(()=>fixture.seedStickyEditors());await login(page);await bound(page);await openStickyContent(page);
 const surface=richSurface(page),toolbar=richToolbar(page);await surface.dispatchEvent('compositionstart',{data:'a'});
 await el(page,'formalEditSave').click();expect(await page.evaluate(()=>fixture.writes)).toEqual([]);
 await surface.dispatchEvent('compositionend',{data:'a'});
 await page.evaluate(()=>fixture.setWriteResult('invalid-request'));await el(page,'formalEditSave').click();
 await expect(surface).toHaveAttribute('contenteditable','plaintext-only');await expect(toolbar.getByRole('button',{name:'太字',exact:true})).toBeEnabled();
 await page.evaluate(()=>fixture.setWriteResult(null));await el(page,'formalEditSave').click();await expect(el(page,'formalEditForm')).toBeHidden();
 expect(await page.evaluate(()=>fixture.writes.length)).toBe(2);
});

const mountedCanvas=page=>el(page,'formalStickyCanvasHost');
const mountedNote=page=>mountedCanvas(page).locator('[data-sticky-text]');
async function openCanvas(page){
 await page.evaluate(()=>fixture.seedCanvasNotes());await login(page);await bound(page);
 await el(page,'formalStickyCanvasOpen').click();await expect(mountedNote(page)).toHaveText('Canvas alice');
 await expect(el(page,'formalEditor')).toBeHidden();await expect(el(page,'formalBoardReload')).toBeDisabled();
}
test('formal login mounts only the existing sticky canvas and autosaves through the scoped command',async({page})=>{
 await openCanvas(page);
 await mountedNote(page).fill('Edited canvas');await expect.poll(()=>page.evaluate(()=>fixture.writes.length)).toBe(1);
 await expect(el(page,'formalStickyCanvasClose')).toBeEnabled();
 expect((await page.evaluate(()=>fixture.writes))[0]).toEqual({uid:'alice',route:'sticky-write',intent:{kind:'update',noteId:'note-alice',field:'content',expectedRevision:2,values:{text:'Edited canvas'},requestId:'fixture-1'}});
 await el(page,'formalStickyCanvasClose').click();await expect(mountedNote(page)).toHaveCount(0);await expect(el(page,'formalEditor')).toBeVisible();
 await expect(el(page,'formalStickyNotes')).toHaveText('Edited canvas');
});
test('same account recheck retains an unresolved canvas autosave and retries the exact operation',async({page})=>{
 await openCanvas(page);await page.evaluate(()=>fixture.setWriteResult('indeterminate'));
 await mountedNote(page).fill('Pending canvas');await expect(el(page,'formalStickyCanvasRetry')).toBeVisible();
 await expect(el(page,'formalStickyCanvasClose')).toBeDisabled();expect(await mountedCanvas(page).evaluate(node=>node.inert)).toBe(true);
 await page.evaluate(()=>{fixture.pauseRead();void fixture.refresh();});await expect(el(page,'privatePanel')).toBeHidden();
 await page.evaluate(()=>fixture.resumeRead());await bound(page);await expect(el(page,'formalStickyCanvasRetry')).toBeVisible();await expect(mountedNote(page)).toHaveText('Pending canvas');
 await page.evaluate(()=>fixture.setWriteResult(null));await el(page,'formalStickyCanvasRetry').click();await expect(el(page,'formalStickyCanvasRetry')).toBeHidden();
 const commands=await page.evaluate(()=>fixture.writes);expect(commands).toHaveLength(2);expect(commands[0]).toEqual(commands[1]);
 await mountedNote(page).fill('Next revision');await expect.poll(()=>page.evaluate(()=>fixture.writes.length)).toBe(3);
 expect((await page.evaluate(()=>fixture.writes))[2].intent.expectedRevision).toBe(3);
});
test('confirmed canvas save with failed readback retries only the read',async({page})=>{
 await openCanvas(page);await page.evaluate(()=>fixture.setBoardFailure(true));await mountedNote(page).fill('Confirmed canvas');
 await expect(el(page,'formalStickyCanvasRetry')).toHaveText('読み出しを再試行');
 await page.evaluate(()=>fixture.setBoardFailure(false));await el(page,'formalStickyCanvasRetry').click();await expect(el(page,'formalStickyCanvasRetry')).toBeHidden();
 expect(await page.evaluate(()=>fixture.writes.length)).toBe(1);await expect(el(page,'formalStickyCanvasClose')).toBeEnabled();
 await el(page,'formalStickyCanvasClose').click();await expect(el(page,'formalStickyNotes')).toHaveText('Confirmed canvas');
});
test('canvas scope loss destroys private shadow DOM and never retries the former command',async({page})=>{
 await openCanvas(page);await page.evaluate(()=>fixture.setWriteResult('indeterminate'));await mountedNote(page).fill('Former private canvas');
 await expect(el(page,'formalStickyCanvasRetry')).toBeVisible();
 await page.evaluate(()=>fixture.changeUser('bob'));await expect(el(page,'role')).toHaveText('閲覧者');await expect(mountedNote(page)).toHaveCount(0);
 await expect(el(page,'formalStickyCanvasRegion')).toBeHidden();await expect(el(page,'formalStickyCanvasRetry')).toBeHidden();
 await page.evaluate(()=>fixture.setWriteResult(null));await el(page,'formalStickyCanvasOpen').click();await expect(mountedNote(page)).toHaveText('Canvas bob');
 expect(await page.evaluate(()=>fixture.writes.length)).toBe(1);
});
test('mixed legacy sticky collection keeps ordinary view and cannot mount partial canvas',async({page})=>{
 await page.evaluate(()=>fixture.seedStickyEditors());await login(page);await bound(page);
 await expect(el(page,'formalStickyNotes')).toContainText('Legacy note');await expect(el(page,'formalStickyCanvasOpen')).toBeDisabled();
 await expect(el(page,'formalEditor')).toBeVisible();
});

async function openScheduleEditor(page,id='canonical-schedule'){
 await el(page,'formalScheduleSelect').selectOption(id);await el(page,'formalScheduleEdit').click();await expect(el(page,'formalScheduleFields')).toBeVisible();
}
async function seedScheduleEditor(page){
 await page.evaluate(()=>fixture.seedScheduleEditors());await login(page);await bound(page);await expect(el(page,'formalScheduleAdd')).toBeEnabled();
}
test('schedule create sends JST as canonical UTC through the shared editor',async({page})=>{
 await seedScheduleEditor(page);await el(page,'formalScheduleAdd').click();
 await expect(el(page,'formalScheduleAssignee')).toHaveText('Member');await expect(el(page,'formalScheduleCategory')).toHaveText('その他');
 await expect(el(page,'formalEditDelete')).toBeHidden();await expect(el(page,'formalTodoAdd')).toBeDisabled();
 await el(page,'formalEditText').fill('New schedule');await el(page,'formalScheduleStart').fill('2027-01-02T00:00');await el(page,'formalScheduleEnd').fill('2027-01-02T01:00');
 await el(page,'formalScheduleLocation').fill('Room B');await el(page,'formalEditDetail').fill('New memo');await el(page,'formalEditSave').click();
 await expect(el(page,'formalSchedules')).toContainText('New schedule');await expect(el(page,'formalEditForm')).toBeHidden();
 expect(await page.evaluate(()=>fixture.writes)).toEqual([{uid:'alice',route:'schedule-write',intent:{kind:'create',requestId:'fixture-1',title:'New schedule',startAt:'2027-01-01T15:00:00.000Z',endAt:'2027-01-01T16:00:00.000Z',location:'Room B',memo:'New memo'}}]);
 await el(page,'formalScheduleSelect').selectOption({label:'New schedule'});await el(page,'formalScheduleEdit').click();
 await expect(el(page,'formalScheduleStart')).toHaveValue('2027-01-02T00:00');await expect(el(page,'formalEditDetail')).toHaveValue('New memo');
 await expect(el(page,'formalEditDelete')).toBeEnabled();
});
test('schedule edit preserves milliseconds, assignee, category and captured revision; rejects unchanged and reversed dates',async({page})=>{
 await seedScheduleEditor(page);await openScheduleEditor(page);
 await expect(el(page,'formalEditDelete')).toBeHidden();
 await expect(el(page,'formalScheduleStart')).toHaveValue('2027-01-01T00:00:12.345');await expect(el(page,'formalScheduleEnd')).toHaveValue('2027-01-01T01:00:12.345');
 await expect(el(page,'formalScheduleAssignee')).toHaveText('Assigned colleague');await expect(el(page,'formalScheduleCategory')).toHaveText('Meeting');
 await el(page,'formalEditSave').click();await expect(el(page,'formalEditStatus')).toContainText('変更内容がありません');
 await el(page,'formalScheduleEnd').fill('2026-12-31T23:59');await el(page,'formalEditSave').click();await expect(el(page,'formalEditStatus')).toContainText('終了日時');
 expect(await page.evaluate(()=>fixture.writes)).toEqual([]);
 await el(page,'formalScheduleEnd').fill('2027-01-01T01:00:12.345');await el(page,'formalEditDetail').fill('Updated memo');await el(page,'formalEditSave').click();
 await expect(el(page,'formalEditForm')).toBeHidden();await expect(el(page,'formalScheduleSelect')).toHaveValue('canonical-schedule');
 expect((await page.evaluate(()=>fixture.writes))[0].intent).toEqual({kind:'update',requestId:'fixture-1',scheduleId:'canonical-schedule',expectedRevision:4,title:'Canonical schedule',startAt:'2026-12-31T15:00:12.345Z',endAt:'2026-12-31T16:00:12.345Z',location:'Room A',memo:'Updated memo'});
 await openScheduleEditor(page);await expect(el(page,'formalEditDetail')).toHaveValue('Updated memo');
 await expect(el(page,'formalScheduleAssignee')).toHaveText('Assigned colleague');await expect(el(page,'formalScheduleCategory')).toHaveText('Meeting');
});
test('legacy, linked and lossy schedules stay readable; viewer has no shared schedule actions',async({page})=>{
 await seedScheduleEditor(page);
 for(const id of ['schedule-a','linked-schedule','lossy-schedule']){await el(page,'formalScheduleSelect').selectOption(id);await expect(el(page,'formalScheduleEdit')).toBeDisabled();}
 await page.evaluate(()=>fixture.changeUser('bob'));await expect(el(page,'role')).toHaveText('閲覧者');
 await expect(el(page,'formalScheduleActions')).toBeHidden();await expect(el(page,'formalScheduleAdd')).toBeDisabled();
 await expect(el(page,'formalSchedules')).toContainText('Linked schedule');expect(await page.evaluate(()=>fixture.writes)).toEqual([]);
});
test('schedule stale revision conflict leaves remote winner and locks stale form',async({page})=>{
 await seedScheduleEditor(page);await openScheduleEditor(page);await el(page,'formalEditDetail').fill('Local stale');
 await page.evaluate(()=>fixture.updateScheduleRemotely());await el(page,'formalEditSave').click();
 await expect(el(page,'formalEditStatus')).toContainText('更新が競合');await expect(el(page,'formalSchedules')).toContainText('Remote schedule');
 await expect(el(page,'formalScheduleStart')).toBeDisabled();await expect(el(page,'formalEditSave')).toBeDisabled();
 expect((await page.evaluate(()=>fixture.writes))[0].intent.expectedRevision).toBe(4);
});
test('schedule generation change during save rejects late ACK and retries the identical command',async({page})=>{
 await seedScheduleEditor(page);await openScheduleEditor(page);await page.evaluate(()=>fixture.pauseWrite());
 await el(page,'formalEditDetail').fill('Pending memo');await el(page,'formalEditSave').click();await expect.poll(()=>page.evaluate(()=>fixture.writes.length)).toBe(1);
 await page.evaluate(()=>fixture.refresh());await bound(page);await expect(el(page,'formalSchedules')).toContainText('Canonical schedule');
 await page.evaluate(()=>fixture.resumeWrite());await expect(el(page,'formalEditStatus')).toContainText('未確認');
 await expect(el(page,'formalScheduleStart')).toBeDisabled();await expect(el(page,'formalEditDetail')).toBeDisabled();await el(page,'formalEditSave').click();
 await expect(el(page,'formalEditForm')).toBeHidden();const writes=await page.evaluate(()=>fixture.writes);expect(writes).toHaveLength(2);expect(writes[0]).toEqual(writes[1]);
 await openScheduleEditor(page);await expect(el(page,'formalEditDetail')).toHaveValue('Pending memo');
});
test('schedule confirmed save with failed board reload requires a read, not another write',async({page})=>{
 await seedScheduleEditor(page);await openScheduleEditor(page);await page.evaluate(()=>fixture.setBoardFailure(true));
 await el(page,'formalEditDetail').fill('Confirmed memo');await el(page,'formalEditSave').click();
 await expect(el(page,'formalEditForm')).toBeHidden();await expect(el(page,'formalScheduleAdd')).toBeDisabled();expect(await page.evaluate(()=>fixture.writes.length)).toBe(1);
 await page.evaluate(()=>fixture.setBoardFailure(false));await el(page,'formalBoardReload').click();await expect(el(page,'formalScheduleAdd')).toBeEnabled();
 await openScheduleEditor(page);await expect(el(page,'formalEditDetail')).toHaveValue('Confirmed memo');expect(await page.evaluate(()=>fixture.writes.length)).toBe(1);
});
test('schedule account change clears form metadata and rejects former pending ACK',async({page})=>{
 await seedScheduleEditor(page);await openScheduleEditor(page);await page.evaluate(()=>fixture.pauseWrite());
 await el(page,'formalEditDetail').fill('Former edit');await el(page,'formalEditSave').click();await expect.poll(()=>page.evaluate(()=>fixture.writes.length)).toBe(1);
 await page.evaluate(()=>fixture.changeUser('bob'));await expect(el(page,'role')).toHaveText('閲覧者');await page.evaluate(()=>fixture.resumeWrite());
 await expect(el(page,'formalEditForm')).toBeHidden();await expect(el(page,'formalScheduleStart')).toHaveValue('');await expect(el(page,'formalScheduleEnd')).toHaveValue('');
 await expect(el(page,'formalScheduleLocation')).toHaveValue('');await expect(el(page,'formalScheduleAssignee')).toBeEmpty();await expect(el(page,'formalScheduleCategory')).toBeEmpty();await expect(el(page,'formalEditDetail')).toHaveValue('');
 await expect(el(page,'formalScheduleActions')).toBeHidden();
});

const scheduleOptions={assignees:['Team','Member','Assigned colleague','Other colleague'],categories:['Meeting','Other','その他']};
const scheduleOverlap={status:'ok',review:{status:'overlap',confirmation:'a'.repeat(64),conflicts:[{id:'peer-schedule',revision:1,title:'Overlapping meeting',startAt:'2026-12-31T15:15:00.000Z',endAt:'2026-12-31T15:45:00.000Z',assignee:'Other colleague'}]}};
async function openSelectedSchedule(page){
 await page.evaluate(options=>fixture.setScheduleOptions(options),scheduleOptions);
 await seedScheduleEditor(page);await openScheduleEditor(page);
 await expect(el(page,'formalScheduleAssigneeChoice')).toBeEnabled();
 await el(page,'formalScheduleAssigneeChoice').selectOption('Other colleague');
 await el(page,'formalScheduleCategoryChoice').selectOption('Other');
}
test('schedule assignment is included in exact reviewed command and actual write',async({page})=>{
 await openSelectedSchedule(page);
 await el(page,'formalEditSave').click();await expect(el(page,'formalEditForm')).toBeHidden();
 const {reviews,writes}=await page.evaluate(()=>({reviews:fixture.scheduleReviews,writes:fixture.writes}));
 expect(reviews).toHaveLength(1);expect(writes).toHaveLength(1);expect(writes[0].intent).toEqual(reviews[0].intent);
 expect(writes[0].intent.assignment).toEqual({assignee:'Other colleague',category:'Other'});
 await openScheduleEditor(page);await expect(el(page,'formalScheduleAssigneeChoice')).toHaveValue('Other colleague');await expect(el(page,'formalScheduleCategoryChoice')).toHaveValue('Other');
});
test('overlap cancellation performs no write; accepted review is reused on uncertain retry',async({page})=>{
 await openSelectedSchedule(page);await page.evaluate(review=>fixture.setScheduleReview(review),scheduleOverlap);
 let message='';page.once('dialog',dialog=>{message=dialog.message();return dialog.dismiss();});await el(page,'formalEditSave').click();
 await expect(el(page,'formalEditStatus')).toContainText('取り消');expect(message).toContain('Overlapping meeting');expect(message).toContain('2027-01-01 00:15');
 expect(await page.evaluate(()=>fixture.writes)).toEqual([]);
 await page.evaluate(()=>fixture.setWriteResult('indeterminate'));page.once('dialog',dialog=>dialog.accept());await el(page,'formalEditSave').click();await expect(el(page,'formalEditStatus')).toContainText('未確認');
 await expect(el(page,'formalScheduleAssigneeChoice')).toBeDisabled();
 await page.evaluate(()=>fixture.setWriteResult(null));await el(page,'formalEditSave').click();await expect(el(page,'formalEditForm')).toBeHidden();
 const {reviews,writes}=await page.evaluate(()=>({reviews:fixture.scheduleReviews,writes:fixture.writes}));
 expect(reviews).toHaveLength(2);expect(writes).toHaveLength(2);expect(writes[0]).toEqual(writes[1]);expect(writes[0].intent).toEqual({...reviews[1].intent,overlapApproval:'a'.repeat(64)});
});
test('read failure stays editable and does not create an uncertain write',async({page})=>{
 await openSelectedSchedule(page);await page.evaluate(()=>fixture.setScheduleReview({status:'unavailable'}));await el(page,'formalEditSave').click();
 await expect(el(page,'formalEditStatus')).toContainText('確認');await expect(el(page,'formalEditSave')).toHaveText('保存');await expect(el(page,'formalScheduleAssigneeChoice')).toBeEnabled();expect(await page.evaluate(()=>fixture.writes)).toEqual([]);
 await page.evaluate(()=>fixture.setScheduleReview({status:'ok',review:{status:'clear',conflicts:[]}}));await el(page,'formalEditSave').click();await expect(el(page,'formalEditForm')).toBeHidden();
 expect(await page.evaluate(()=>fixture.writes.length)).toBe(1);
});
test('scope change while reviewing discards old choices and prevents the late write',async({page})=>{
 await openSelectedSchedule(page);await page.evaluate(()=>fixture.pauseScheduleReview());await el(page,'formalEditSave').click();await expect.poll(()=>page.evaluate(()=>fixture.scheduleReviews.length)).toBe(1);
 await page.evaluate(()=>fixture.changeUser('bob'));await expect(el(page,'role')).toHaveText('閲覧者');await page.evaluate(()=>fixture.resumeScheduleReview());
 await expect(el(page,'formalEditForm')).toBeHidden();await expect(el(page,'formalScheduleAssigneeChoice').locator('option')).toHaveCount(0);await expect(el(page,'formalScheduleCategoryChoice').locator('option')).toHaveCount(0);
 expect(await page.evaluate(()=>fixture.writes)).toEqual([]);
});
test('definitive conflict with unchanged target revision requires fresh review, not a blind retry',async({page})=>{
 await openSelectedSchedule(page);await page.evaluate(()=>fixture.setWriteResult('conflict'));await el(page,'formalEditSave').click();
 await expect(el(page,'formalEditSave')).toBeEnabled();await expect(el(page,'formalEditSave')).toHaveText('保存');
 await page.evaluate(()=>fixture.setWriteResult(null));await el(page,'formalEditSave').click();await expect(el(page,'formalEditForm')).toBeHidden();
 const {reviews,writes}=await page.evaluate(()=>({reviews:fixture.scheduleReviews,writes:fixture.writes}));expect(reviews).toHaveLength(2);expect(writes).toHaveLength(2);expect(writes[0].intent.requestId).not.toBe(writes[1].intent.requestId);
});

const deletableScheduleId='formalSchedule_'+'a'.repeat(64);
async function openDeletableSchedule(page){
 await page.evaluate(()=>{fixture.seedScheduleEditors();fixture.seedDeletableSchedule();});
 await login(page);await bound(page);await openScheduleEditor(page,deletableScheduleId);
 await expect(el(page,'formalEditDelete')).toBeEnabled();
}
test('schedule delete reviews the stored target, cancellation writes nothing, approval deletes only that target',async({page})=>{
 await openDeletableSchedule(page);await el(page,'formalEditText').fill('Unsaved title');
 let message='';page.once('dialog',dialog=>{message=dialog.message();return dialog.dismiss();});
 await el(page,'formalEditDelete').click();await expect(el(page,'formalEditStatus')).toContainText('取り消');
 expect(message).toContain('Deletable schedule');expect(message).toContain('Assigned colleague');expect(message).toContain('2027-01-01 00:00:12.345');expect(message).not.toContain('Unsaved title');
 expect(await page.evaluate(()=>fixture.writes)).toEqual([]);
 page.once('dialog',dialog=>dialog.accept());await el(page,'formalEditDelete').click();
 await expect(el(page,'formalEditForm')).toBeHidden();await expect(el(page,'formalSchedules')).not.toContainText('Deletable schedule');await expect(el(page,'formalSchedules')).toContainText('Canonical schedule');
 const {reviews,writes}=await page.evaluate(()=>({reviews:fixture.scheduleDeletionReviews,writes:fixture.writes}));
 expect(reviews).toHaveLength(2);expect(writes).toEqual([{uid:'alice',route:'schedule-write',intent:{kind:'delete',requestId:'fixture-2',scheduleId:deletableScheduleId,expectedRevision:4}}]);expect(writes[0].intent).toEqual(reviews[1].intent);
});
test('schedule delete read failure remains editable; definitive mutation conflict requires reopening',async({page})=>{
 await openDeletableSchedule(page);await page.evaluate(()=>fixture.setScheduleDeletionReview({status:'unavailable'}));
 await el(page,'formalEditDelete').click();await expect(el(page,'formalEditStatus')).toContainText('削除前の確認');await expect(el(page,'formalEditDelete')).toBeEnabled();expect(await page.evaluate(()=>fixture.writes)).toEqual([]);
 await page.evaluate(()=>{fixture.setScheduleDeletionReview({status:'ok',review:{status:'eligible'}});fixture.setWriteResult('conflict');});
 page.once('dialog',dialog=>dialog.accept());await el(page,'formalEditDelete').click();await expect(el(page,'formalEditStatus')).toContainText('削除できません');await expect(el(page,'formalEditSave')).toBeDisabled();await expect(el(page,'formalEditDelete')).toBeDisabled();await expect(el(page,'formalSchedules')).toContainText('Deletable schedule');
 expect(await page.evaluate(()=>fixture.writes.length)).toBe(1);
});
test('uncertain schedule delete retries the exact approved command without another read or prompt',async({page})=>{
 await openDeletableSchedule(page);await page.evaluate(()=>fixture.setWriteResult('indeterminate'));
 page.once('dialog',dialog=>dialog.accept());await el(page,'formalEditDelete').click();await expect(el(page,'formalEditStatus')).toContainText('未確認');await expect(el(page,'formalEditDelete')).toBeDisabled();
 await page.evaluate(()=>fixture.setWriteResult(null));await el(page,'formalEditSave').click();await expect(el(page,'formalEditForm')).toBeHidden();
 const {reviews,writes}=await page.evaluate(()=>({reviews:fixture.scheduleDeletionReviews,writes:fixture.writes}));expect(reviews).toHaveLength(1);expect(writes).toHaveLength(2);expect(writes[1]).toEqual(writes[0]);expect(writes[0].intent).toEqual(reviews[0].intent);await expect(el(page,'formalSchedules')).not.toContainText('Deletable schedule');
});
test('account switch during schedule deletion review discards late eligibility without writing',async({page})=>{
 await openDeletableSchedule(page);await page.evaluate(()=>fixture.pauseScheduleReview());await el(page,'formalEditDelete').click();
 await expect.poll(()=>page.evaluate(()=>fixture.scheduleDeletionReviews.length)).toBe(1);
 await page.evaluate(()=>fixture.changeUser('bob'));await expect(el(page,'role')).toHaveText('閲覧者');await page.evaluate(()=>fixture.resumeScheduleReview());
 await expect(el(page,'formalEditForm')).toBeHidden();await expect(el(page,'formalEditDelete')).toBeHidden();expect(await page.evaluate(()=>fixture.writes)).toEqual([]);
});

const linkedScheduleId='formalSchedule_'+'b'.repeat(64);
async function openLinkedSchedule(page){
 await page.evaluate(()=>{fixture.seedScheduleEditors();fixture.seedRelationTasks();fixture.seedLinkedSchedule();});
 await login(page);await bound(page);await openScheduleEditor(page,linkedScheduleId);
 await expect(el(page,'formalScheduleRelation')).toBeEnabled();
}
test('linked schedule editor preserves association and requires explicit change or unlink',async({page})=>{
 await openLinkedSchedule(page);
 await expect(el(page,'formalScheduleRelation')).toHaveValue('task-a');await expect(el(page,'formalEditDelete')).toBeHidden();
 await el(page,'formalEditDetail').fill('Changed memo');await el(page,'formalEditSave').click();await expect(el(page,'formalEditForm')).toBeHidden();
 expect((await page.evaluate(()=>fixture.writes))[0].intent).not.toHaveProperty('relation');
 await openScheduleEditor(page,linkedScheduleId);await expect(el(page,'formalScheduleRelation')).toHaveValue('task-a');
 await el(page,'formalScheduleRelation').selectOption('task-b');await el(page,'formalEditSave').click();await expect(el(page,'formalEditForm')).toBeHidden();
 await openScheduleEditor(page,linkedScheduleId);await expect(el(page,'formalScheduleRelation')).toHaveValue('task-b');await expect(el(page,'formalEditDelete')).toBeHidden();
 await el(page,'formalScheduleRelation').selectOption('');await expect(el(page,'formalEditDelete')).toBeHidden();
 await el(page,'formalEditSave').click();await expect(el(page,'formalEditForm')).toBeHidden();
 const {reviews,writes}=await page.evaluate(()=>({reviews:fixture.scheduleReviews,writes:fixture.writes}));
 expect(writes).toHaveLength(3);expect(writes[1].intent.relation).toEqual({taskId:'task-b',expectedTaskRevision:7});expect(writes[2].intent.relation).toEqual({taskId:'',expectedTaskRevision:null});expect(writes.map(row=>row.intent)).toEqual(reviews.map(row=>row.intent));
 await openScheduleEditor(page,linkedScheduleId);await expect(el(page,'formalScheduleRelation')).toHaveValue('');await expect(el(page,'formalEditDelete')).toBeEnabled();
});
test('new linked schedule retains exact relation through uncertain retry',async({page})=>{
 await page.evaluate(()=>fixture.seedRelationTasks());await login(page);await bound(page);await el(page,'formalScheduleAdd').click();
 await expect(el(page,'formalScheduleRelation')).toHaveValue('');await el(page,'formalScheduleRelation').selectOption('task-b');
 await el(page,'formalEditText').fill('New linked schedule');await el(page,'formalScheduleStart').fill('2027-01-02T00:00');await el(page,'formalScheduleEnd').fill('2027-01-02T01:00');
 await page.evaluate(()=>fixture.setWriteResult('indeterminate'));await el(page,'formalEditSave').click();await expect(el(page,'formalEditStatus')).toContainText('未確認');
 await expect(el(page,'formalScheduleRelation')).toBeDisabled();await page.evaluate(()=>fixture.setWriteResult(null));await el(page,'formalEditSave').click();await expect(el(page,'formalEditForm')).toBeHidden();
 const {reviews,writes}=await page.evaluate(()=>({reviews:fixture.scheduleReviews,writes:fixture.writes}));
 expect(reviews).toHaveLength(1);expect(writes).toHaveLength(2);expect(writes[0]).toEqual(writes[1]);expect(writes[0].intent.relation).toEqual({taskId:'task-b',expectedTaskRevision:7});expect(writes[0].intent).toEqual(reviews[0].intent);
 await el(page,'formalScheduleSelect').selectOption({label:'New linked schedule'});await el(page,'formalScheduleEdit').click();await expect(el(page,'formalScheduleRelation')).toHaveValue('task-b');await expect(el(page,'formalEditDelete')).toBeHidden();
});
test('changed relation revision after refresh cannot silently rebase or write',async({page})=>{
 await openLinkedSchedule(page);await el(page,'formalScheduleRelation').selectOption('task-b');
 await page.evaluate(()=>fixture.updateRelationTaskRemotely());await el(page,'formalBoardReload').click();await expect(el(page,'formalScheduleRelation')).toBeEnabled();await expect(el(page,'formalScheduleRelation')).toHaveValue('task-b');
 await el(page,'formalEditSave').click();await expect(el(page,'formalEditStatus')).toContainText('関連タスク');
 expect(await page.evaluate(()=>fixture.writes)).toEqual([]);expect(await page.evaluate(()=>fixture.scheduleReviews)).toEqual([]);
});
test('scope switch while reviewing relation clears selection DOM and prevents write',async({page})=>{
 await openLinkedSchedule(page);await el(page,'formalScheduleRelation').selectOption('task-b');
 await page.evaluate(()=>fixture.pauseScheduleReview());await el(page,'formalEditSave').click();await expect.poll(()=>page.evaluate(()=>fixture.scheduleReviews.length)).toBe(1);
 await page.evaluate(()=>fixture.changeUser('bob'));await expect(el(page,'role')).toHaveText('閲覧者');await page.evaluate(()=>fixture.resumeScheduleReview());
 await expect(el(page,'formalScheduleRelation').locator('option')).toHaveCount(0);await expect(el(page,'formalEditForm')).toBeHidden();expect(await page.evaluate(()=>fixture.writes)).toEqual([]);
});

async function openTaskFromSchedule(page){
 await page.evaluate(()=>{fixture.seedScheduleEditors();fixture.setScheduleOptions({assignees:['Member','Assigned colleague'],categories:['Meeting','その他']});});
 await login(page);await bound(page);await el(page,'formalScheduleSelect').selectOption('canonical-schedule');
 await expect(el(page,'formalScheduleTaskAdd')).toBeEnabled();await el(page,'formalScheduleTaskAdd').click();
 await expect(el(page,'formalTaskFromScheduleAssignee')).toBeEnabled();
}
test('schedule-to-task uses saved schedule seed and one full edited composite command',async({page})=>{
 await openTaskFromSchedule(page);
 await expect(el(page,'formalEditText')).toHaveValue('Canonical scheduleの準備');
 await expect(el(page,'formalTaskFromScheduleAssignee')).toHaveValue('Assigned colleague');
 await expect(el(page,'formalTaskFromScheduleCategory')).toHaveValue('Meeting');
 await expect(el(page,'formalTaskFromScheduleDueDate')).toHaveValue('2027-01-01');await expect(el(page,'formalTaskFromScheduleDueTime')).toHaveValue('00:00');
 expect(await el(page,'formalEditDetail').inputValue()).toContain('Original memo');
 await expect(el(page,'formalEditDelete')).toBeHidden();
 await el(page,'formalEditText').fill('Preparation task');await el(page,'formalEditDetail').fill('Edited task body');
 await el(page,'formalTaskFromScheduleAssignee').selectOption('Member');await el(page,'formalTaskFromSchedulePriority').selectOption('高');
 await el(page,'formalTaskFromScheduleRequester').fill('Ward');
 await el(page,'formalTaskFromScheduleTagAdd').click();await page.locator('[data-task-seed-tag]').last().fill('Equipment');
 await page.locator('[data-task-seed-check-done]').first().check();await el(page,'formalTaskFromSchedulePinned').check();
 await el(page,'formalEditSave').click();await expect(el(page,'formalEditForm')).toBeHidden();await expect(el(page,'formalTasks')).toContainText('Preparation task');
 const writes=await page.evaluate(()=>fixture.writes);expect(writes).toEqual([{uid:'alice',route:'task-lifecycle',intent:{kind:'create-from-schedule',requestId:'fixture-1',scheduleId:'canonical-schedule',expectedScheduleRevision:4,values:{title:'Preparation task',description:'Edited task body',assignee:'Member',category:'Meeting',status:'未着手',priority:'高',dueDate:'2027-01-01',dueTime:'00:00',requester:'Ward',tags:['予定関連','Equipment'],checklist:[{text:'準備内容確認',done:true},{text:'関係者へ連絡',done:false},{text:'当日対応',done:false},{text:'完了確認',done:false}],pinned:true,recurrence:'none'}}}]);
 await expect(el(page,'formalScheduleTaskAdd')).toBeDisabled();await openScheduleEditor(page);
 await expect(el(page,'formalScheduleRelation')).not.toHaveValue('');await expect(el(page,'formalEditDelete')).toBeHidden();
});
test('schedule-to-task cancellation and stale source do not dispatch a mutation',async({page})=>{
 await openTaskFromSchedule(page);page.once('dialog',dialog=>dialog.accept());await el(page,'formalEditCancel').click();
 await expect(el(page,'formalEditForm')).toBeHidden();expect(await page.evaluate(()=>fixture.writes)).toEqual([]);
 await expect(el(page,'formalScheduleTaskAdd')).toBeEnabled();await el(page,'formalScheduleTaskAdd').click();
 await expect(el(page,'formalTaskFromScheduleAssignee')).toBeEnabled();await page.evaluate(()=>fixture.updateScheduleRemotely());
 await el(page,'formalBoardReload').click();await expect(el(page,'formalTaskFromScheduleAssignee')).toBeEnabled();await expect(el(page,'formalSchedules')).toContainText('Remote schedule');
 await el(page,'formalEditSave').click();await expect(el(page,'formalEditStatus')).toContainText('元の予定');await expect(el(page,'formalEditSave')).toBeDisabled();
 expect(await page.evaluate(()=>fixture.writes)).toEqual([]);
});
test('schedule-to-task uncertain save retries exact nested fields without creating a second operation',async({page})=>{
 await openTaskFromSchedule(page);await page.evaluate(()=>fixture.setWriteResult('indeterminate'));await el(page,'formalEditSave').click();
 await expect(el(page,'formalEditStatus')).toContainText('未確認');await expect(el(page,'formalTaskFromScheduleAssignee')).toBeDisabled();
 await expect(el(page,'formalEditSave')).toHaveText('同じ操作を再試行');await page.evaluate(()=>fixture.setWriteResult(null));
 await el(page,'formalEditSave').click();await expect(el(page,'formalEditForm')).toBeHidden();const writes=await page.evaluate(()=>fixture.writes);
 expect(writes).toHaveLength(2);expect(writes[0]).toEqual(writes[1]);await expect(el(page,'formalTasks')).toContainText('Canonical scheduleの準備');
});
test('schedule-to-task account change clears native fields and unsupported sources cannot open a draft',async({page})=>{
 await openTaskFromSchedule(page);await el(page,'formalEditText').fill('Private task draft');await page.evaluate(()=>fixture.changeUser('bob'));
 await expect(el(page,'role')).toHaveText('閲覧者');await expect(el(page,'formalScheduleTaskFields').locator('input,select,option,button')).toHaveCount(0);
 await expect(el(page,'formalEditText')).toHaveValue('');await expect(el(page,'formalEditDetail')).toHaveValue('');await expect(el(page,'formalScheduleTaskAdd')).toBeDisabled();
 expect(await page.evaluate(()=>fixture.writes)).toEqual([]);
});

async function openDependentTaskDeletion(page,count=2){
 await login(page);await bound(page);const key=await addLifecycleTask(page);
 await page.evaluate(({key,count})=>fixture.seedTaskDeletionLinks(key,count),{key,count});await el(page,'formalBoardReload').click();
 await expect(el(page,'formalSchedules')).toContainText('Linked inspection');await openLifecycleState(page,key);
 return key;
}
test('task delete confirmation lists all linked schedules and cancellation does not mutate',async({page})=>{
 const key=await openDependentTaskDeletion(page);
 const before=await page.evaluate(()=>fixture.taskDeletionLinks());
 await el(page,'formalEditDelete').click();const dialog=el(page,'formalTaskDeleteDialog');await expect(dialog).toBeVisible();
 for(const text of ['Synthetic lifecycle task','Linked meeting','Linked inspection','2026-12-04 23:30:12.345','予定自体は削除しません'])await expect(dialog).toContainText(text);
 await expect(dialog.locator('li')).toHaveCount(2);await el(page,'formalTaskDeleteCancel').click();
 await expect(el(page,'formalEditStatus')).toContainText('取り消し');
 expect(await page.evaluate(()=>fixture.taskDeletionLinks())).toEqual(before);expect(await page.evaluate(()=>fixture.writes.length)).toBe(1);
 await el(page,'formalEditDelete').click();await el(page,'formalTaskDeleteAccept').click();await expect(el(page,'formalEditForm')).toBeHidden();
 await expect(el(page,'formalTasks')).not.toContainText('Synthetic lifecycle task');await expect(el(page,'formalSchedules')).toContainText('Linked meeting');await expect(el(page,'formalSchedules')).toContainText('Linked inspection');
 const state=await page.evaluate(()=>({links:fixture.taskDeletionLinks(),writes:fixture.writes,reviews:fixture.taskDeletionReviews}));
 expect(state.links.map(row=>[row.id,row.editor.relatedTaskId,row.editor.revision])).toEqual([['dependent-a',undefined,5],['dependent-b',undefined,5]]);
 const {scheduleUnlinkApproval,...plain}=state.writes.at(-1).intent;expect(scheduleUnlinkApproval).toMatch(/^[a-f0-9]{64}$/);expect(plain).toEqual({kind:'delete',requestId:'fixture-3',taskKey:key,expectedRevision:1});expect(state.reviews.at(-1).intent).toEqual(plain);
});
test('reviewed task deletion refuses a concurrent schedule edit without silent re-review',async({page})=>{
 await openDependentTaskDeletion(page);await page.evaluate(()=>fixture.pauseWrite());await el(page,'formalEditDelete').click();await el(page,'formalTaskDeleteAccept').click();
 await expect.poll(()=>page.evaluate(()=>fixture.writes.length)).toBe(2);
 await page.evaluate(()=>{fixture.changeTaskDeletionLink();fixture.resumeWrite();});await expect(el(page,'formalEditStatus')).toContainText('競合');
 await expect(el(page,'formalEditSave')).toBeDisabled();await expect(el(page,'formalEditDelete')).toBeDisabled();
 await expect(el(page,'formalTasks')).toContainText('Synthetic lifecycle task');await expect(el(page,'formalSchedules')).toContainText('Changed inspection');
 const state=await page.evaluate(()=>({links:fixture.taskDeletionLinks(),reviews:fixture.taskDeletionReviews,writes:fixture.writes}));
 expect(state.links.map(row=>row.editor.revision)).toEqual([4,5]);expect(state.links.every(row=>row.editor.relatedTaskId)).toBe(true);expect(state.reviews).toHaveLength(2);expect(state.writes).toHaveLength(2);
});
test('uncertain task deletion retries exact approval without another review or confirmation',async({page})=>{
 await openDependentTaskDeletion(page);await page.evaluate(()=>fixture.setWriteResult('indeterminate'));await el(page,'formalEditDelete').click();await el(page,'formalTaskDeleteAccept').click();
 await expect(el(page,'formalEditStatus')).toContainText('未確認');await expect(el(page,'formalEditSave')).toHaveText('同じ操作を再試行');await expect(el(page,'formalEditDelete')).toBeDisabled();
 await page.evaluate(()=>fixture.setWriteResult(null));await el(page,'formalEditSave').click();await expect(el(page,'formalEditForm')).toBeHidden();
 const state=await page.evaluate(()=>({links:fixture.taskDeletionLinks(),reviews:fixture.taskDeletionReviews,writes:fixture.writes}));
 expect(state.reviews).toHaveLength(2);expect(state.writes).toHaveLength(3);expect(state.writes[1]).toEqual(state.writes[2]);expect(state.links.every(row=>!row.editor.relatedTaskId&&row.editor.revision===5)).toBe(true);
});
test('late task deletion review after account switch never prompts or writes',async({page})=>{
 await openDependentTaskDeletion(page);await page.evaluate(()=>fixture.pauseScheduleReview());
 await el(page,'formalEditDelete').click();await expect.poll(()=>page.evaluate(()=>fixture.taskDeletionReviews.length)).toBe(1);
 await page.evaluate(()=>fixture.changeUser('bob'));await expect(el(page,'role')).toHaveText('閲覧者');await page.evaluate(()=>fixture.resumeScheduleReview());
 await expect(el(page,'formalEditForm')).toBeHidden();await expect(el(page,'formalEditText')).toHaveValue('');
 await expect(el(page,'formalTaskDeleteDialog')).toHaveCount(0);expect(await page.evaluate(()=>fixture.writes.length)).toBe(1);
});
test('unreviewed task dependency rejects deletion without revealing private information',async({page})=>{
 await openDependentTaskDeletion(page);await page.evaluate(()=>fixture.setTaskDeletionReview({status:'conflict'}));
 await el(page,'formalEditDelete').click();await expect(el(page,'formalEditStatus')).toContainText('競合');
 await expect(el(page,'formalTaskDeleteDialog')).toHaveCount(0);expect(await page.evaluate(()=>fixture.writes.length)).toBe(1);await expect(el(page,'formalTasks')).toContainText('Synthetic lifecycle task');
});

test('50 linked schedules remain reviewable across same-account checks and renew only the original approval',async({page})=>{
 await page.setViewportSize({width:360,height:640});await openDependentTaskDeletion(page,50);
 await el(page,'formalEditDelete').click();const dialog=el(page,'formalTaskDeleteDialog'),list=el(page,'formalTaskDeleteList');
 await expect(dialog).toBeVisible();await expect(list.locator('li')).toHaveCount(50);await expect(list.locator('li').last()).toContainText('Linked schedule 50');
 await list.evaluate(node=>{node.scrollTop=node.scrollHeight/2;});const before=await list.evaluate(node=>node.scrollTop);expect(before).toBeGreaterThan(0);
 await page.evaluate(()=>{fixture.pauseRead();void fixture.refresh();});await expect(dialog).toHaveCount(0);await expect(el(page,'privatePanel')).toBeHidden();
 await page.evaluate(()=>{fixture.pauseBoard();fixture.resumeRead();});await bound(page);await expect(dialog).toHaveCount(0);
 await page.evaluate(()=>fixture.resumeBoard());await expect(dialog).toBeVisible();await expect(list.locator('li')).toHaveCount(50);
 expect(Math.abs(await list.evaluate(node=>node.scrollTop)-before)).toBeLessThanOrEqual(1);
 await el(page,'formalTaskDeleteAccept').click();await expect(el(page,'formalEditForm')).toBeHidden();
 const state=await page.evaluate(()=>({reviews:fixture.taskDeletionReviews,writes:fixture.writes,links:fixture.taskDeletionLinks()}));
 expect(state.reviews).toHaveLength(2);expect(state.reviews[0]).toEqual(state.reviews[1]);expect(state.writes).toHaveLength(2);expect(state.links).toHaveLength(50);expect(state.links.every(row=>!row.editor.relatedTaskId&&row.editor.revision===5)).toBe(true);
});
test('changed association while reading the impact aborts at the fresh confirmation check',async({page})=>{
 await openDependentTaskDeletion(page);await el(page,'formalEditDelete').click();await expect(el(page,'formalTaskDeleteDialog')).toBeVisible();
 await page.evaluate(()=>fixture.changeTaskDeletionLink());await el(page,'formalTaskDeleteAccept').click();
 await expect(el(page,'formalEditStatus')).toContainText('競合');await expect(el(page,'formalEditDelete')).toBeDisabled();
 expect(await page.evaluate(()=>fixture.taskDeletionReviews.length)).toBe(2);expect(await page.evaluate(()=>fixture.writes.length)).toBe(1);
});
test('changed saved target cancels a hidden review instead of restoring stale protected content',async({page})=>{
 const key=await openDependentTaskDeletion(page);await el(page,'formalEditDelete').click();await expect(el(page,'formalTaskDeleteDialog')).toBeVisible();
 await page.evaluate(key=>{fixture.pauseRead();void fixture.refresh();fixture.changeTaskDeletionTarget(key);},key);await expect(el(page,'formalTaskDeleteDialog')).toHaveCount(0);
 await page.evaluate(()=>fixture.resumeRead());await expect(el(page,'formalTasks')).toContainText('Changed target task');await expect(el(page,'formalEditStatus')).toContainText('競合');
 await expect(el(page,'formalTaskDeleteDialog')).toHaveCount(0);expect(await page.evaluate(()=>fixture.writes.length)).toBe(1);
});
test('account change during renewed review cannot dispatch an approved delete',async({page})=>{
 await openDependentTaskDeletion(page);await el(page,'formalEditDelete').click();await expect(el(page,'formalTaskDeleteDialog')).toBeVisible();
 await page.evaluate(()=>fixture.pauseScheduleReview());await el(page,'formalTaskDeleteAccept').click();
 await expect.poll(()=>page.evaluate(()=>fixture.taskDeletionReviews.length)).toBe(2);
 await page.evaluate(()=>fixture.changeUser('bob'));await expect(el(page,'role')).toHaveText('閲覧者');await page.evaluate(()=>fixture.resumeScheduleReview());
 await expect(el(page,'formalTaskDeleteDialog')).toHaveCount(0);await expect(el(page,'formalEditForm')).toBeHidden();expect(await page.evaluate(()=>fixture.writes.length)).toBe(1);
});

test('formal custom status is literal read-only text while the title editor remains available',async({page})=>{
 const status='<b>pending</b>',suffix=' / '+status+'\uff08\u53c2\u7167\u306e\u307f\uff09';
 await page.evaluate(status=>fixture.setTaskStatusFields({readOnlyStatus:status}),status);
 await login(page);await bound(page);
 await expect(el(page,'formalTasks')).toHaveText('Shared task'+suffix);
 await expect(el(page,'formalTasks').locator('b')).toHaveCount(0);
 await el(page,'formalTaskSelect').selectOption('task-a');
 await expect(el(page,'formalTaskStatus')).toBeDisabled();
 await openTask(page);await el(page,'formalEditText').fill('Updated title');await el(page,'formalEditSave').click();
 await expect(el(page,'formalTasks')).toHaveText('Updated title'+suffix);
 expect(await page.evaluate(()=>fixture.writes[0].intent)).toEqual({taskKey:'task-a',expectedRevision:1,requestId:'fixture-1',title:'Updated title',description:'Existing task body'});
 await page.evaluate(()=>fixture.changeUser('bob'));
 await expect(el(page,'formalTasks')).toHaveText('Updated title'+suffix);
 await expect(el(page,'formalTaskEdit')).toBeHidden();
});
test('conflicting custom and writable status metadata clears the board',async({page})=>{
 await login(page);await bound(page);await expect(el(page,'formalTasks')).toHaveText('Shared task');
 await page.evaluate(()=>fixture.setTaskStatusFields({readOnlyStatus:'custom',lifecycleStatus:'\u5b8c\u4e86'}));
 await el(page,'formalBoardReload').click();
 await expect(el(page,'formalBoardStatus')).toContainText('\u8aad\u307f\u8fbc\u3081\u307e\u305b\u3093');
 await expect(el(page,'formalTasks')).toBeEmpty();
 expect(await page.evaluate(()=>fixture.writes.length)).toBe(0);
});

test('own status settings show literal ordered labels for both roles without enlarging the write options',async({page})=>{
 const done='\u5b8c\u4e86',a=['<b>Waiting A</b>','Review A',done],b=['Waiting B',done];
 await page.evaluate(({a,b})=>{fixture.setStatusSettings('alice',{status:'ok',settings:{statuses:a}});fixture.setStatusSettings('bob',{status:'ok',settings:{statuses:b}});},{a,b});
 await expect(el(page,'formalStatusSettingsPanel')).toBeHidden();
 await login(page);await bound(page);
 await el(page,'formalStatusSettingsPanel').locator('summary').click();
 const rows=el(page,'formalStatusSettingsList').locator('li');
 await expect(rows).toHaveText(a);await expect(el(page,'formalStatusSettingsList').locator('b')).toHaveCount(0);
 await expect(el(page,'formalEditTaskState').locator('option')).toHaveText(['\u672a\u7740\u624b','\u5bfe\u5fdc\u4e2d','\u78ba\u8a8d\u5f85\u3061','\u4fdd\u7559',done]);
 await page.evaluate(()=>fixture.changeUser('bob'));await expect(el(page,'role')).toHaveText('\u95b2\u89a7\u8005');
 await expect(rows).toHaveText(b);await expect(el(page,'formalStatusSettingsList')).not.toContainText('Waiting A');
 await expect(el(page,'formalTaskStatus')).toBeHidden();
 expect(await page.evaluate(()=>fixture.writes.length)).toBe(0);
});
test('missing and malformed settings are distinct; isolated reload leaves the shared board intact',async({page})=>{
 await login(page);await bound(page);await el(page,'formalStatusSettingsPanel').locator('summary').click();
 await expect(el(page,'formalStatusSettingsNotice')).toContainText('\u672a\u767b\u9332');
 await expect(el(page,'formalStatusSettingsList')).toBeEmpty();
 await expect(el(page,'formalTasks')).toHaveText('Shared task');
 await page.evaluate(()=>fixture.setStatusSettings('alice',{status:'ok',settings:{statuses:['Invalid missing completed']}}));
 await el(page,'formalStatusSettingsReload').click();
 await expect(el(page,'formalStatusSettingsNotice')).toContainText('\u53d6\u5f97\u3067\u304d\u307e\u305b\u3093');
 await expect(el(page,'formalStatusSettingsList')).toBeEmpty();await expect(el(page,'formalTasks')).toHaveText('Shared task');
 await page.evaluate(()=>fixture.setStatusSettings('alice',{status:'ok',settings:{statuses:['Recovered','\u5b8c\u4e86']}}));
 await el(page,'formalStatusSettingsReload').click();await expect(el(page,'formalStatusSettingsList').locator('li')).toHaveText(['Recovered','\u5b8c\u4e86']);
 await expect(el(page,'formalTasks')).toHaveText('Shared task');
});
test('late settings reply after account switch or authority loss cannot restore private DOM',async({page})=>{
 const done='\u5b8c\u4e86';
 await page.evaluate(done=>{fixture.setStatusSettings('alice',{status:'ok',settings:{statuses:['Late A',done]}});fixture.setStatusSettings('bob',{status:'ok',settings:{statuses:['Current B',done]}});fixture.pauseStatusSettings('alice');},done);
 await login(page);await bound(page);
 await expect.poll(()=>page.evaluate(()=>fixture.statusSettingsReads.includes('alice'))).toBe(true);
 await page.evaluate(()=>fixture.changeUser('bob'));await expect(el(page,'role')).toHaveText('\u95b2\u89a7\u8005');
 await expect(el(page,'formalStatusSettingsList').locator('li')).toHaveText(['Current B',done]);
 await page.evaluate(()=>fixture.resumeStatusSettings('alice'));
 await expect(el(page,'formalStatusSettingsList').locator('li')).toHaveText(['Current B',done]);
 await page.evaluate(()=>fixture.setApproval(false));
 await expect(el(page,'privatePanel')).toBeHidden();await expect(el(page,'formalStatusSettingsPanel')).toBeHidden();
 await expect(el(page,'formalStatusSettingsList')).toBeEmpty();await expect(el(page,'formalStatusSettingsNotice')).toBeEmpty();
});

test('sticky move committed during a locked recheck retains the exact uncertain operation until manual replay',async({page})=>{
 await page.evaluate(()=>{fixture.seedStickyEditors();fixture.seedStickyPeers();});
 await login(page);await bound(page);
 await el(page,'formalStickySelect').selectOption('note-alice');
 await page.evaluate(()=>fixture.pauseWrite());
 await el(page,'formalStickyMoveDown').click();
 await expect.poll(()=>page.evaluate(()=>fixture.writes.length)).toBe(1);
 await page.evaluate(()=>{fixture.pauseRead();void fixture.refresh();});
 await expect(el(page,'privatePanel')).toBeHidden();
 await expect(el(page,'formalStickySelect').locator('option')).toHaveCount(0);
 await page.evaluate(()=>fixture.resumeWrite());
 await expect(el(page,'formalEditStatus')).toContainText('\u672a\u78ba\u8a8d');
 await page.evaluate(()=>fixture.resumeRead());await bound(page);
 await expect(el(page,'formalStickyNotes').locator('li')).toHaveText(['Peer note','Hello!','Legacy note']);
 await expect(el(page,'formalStickySelect')).toBeDisabled();
 await expect(el(page,'formalEditSave')).toHaveText('\u540c\u3058\u64cd\u4f5c\u3092\u518d\u8a66\u884c');
 await el(page,'formalEditSave').click();
 await expect(el(page,'formalEditForm')).toBeHidden();
 await expect(el(page,'formalStickySelect')).toHaveValue('note-alice');
 await expect(el(page,'formalStickySelect')).toBeEnabled();
 await expect(el(page,'formalStickyNotes').locator('li')).toHaveText(['Peer note','Hello!','Legacy note']);
 const writes=await page.evaluate(()=>fixture.writes);
 expect(writes).toHaveLength(2);expect(writes[0]).toEqual(writes[1]);
 expect(writes[0].intent).toEqual({kind:'move',requestId:'fixture-1',noteId:'note-alice',direction:'down',expectedRevision:5,expectedLayoutRevision:4});
});

test('own custom choices support ordinary lifecycle changes without granting custom-source deletion',async({page})=>{
 const done='\u5b8c\u4e86',custom='<b>Waiting A</b>',peer='Waiting B';
 await page.evaluate(({done,custom,peer})=>{fixture.setStatusSettings('alice',{status:'ok',settings:{statuses:[custom,done]}});fixture.setStatusSettings('bob',{status:'ok',settings:{statuses:[peer,done]}});},{done,custom,peer});
 await login(page);await bound(page);
 await expect(el(page,'formalStatusSettingsList').locator('li')).toHaveText([custom,done]);
 const key=await addLifecycleTask(page,'Custom lifecycle');
 await openLifecycleState(page,key);
 const options=el(page,'formalEditTaskState').locator('option');
 await expect(options).toHaveText(['\u672a\u7740\u624b','\u5bfe\u5fdc\u4e2d','\u78ba\u8a8d\u5f85\u3061','\u4fdd\u7559',done,custom]);
 await expect(options.locator('b')).toHaveCount(0);
 await el(page,'formalEditTaskState').selectOption(custom);
 await expect(el(page,'formalEditDetail')).toBeHidden();
 await el(page,'formalEditSave').click();await expect(el(page,'formalEditForm')).toBeHidden();
 await expect(el(page,'formalTasks')).toContainText('Custom lifecycle / '+custom);
 await openLifecycleState(page,key);await expect(el(page,'formalEditTaskState')).toHaveValue(custom);
 await expect(el(page,'formalEditDelete')).toBeHidden();
 await expect(el(page,'formalEditSave')).toBeDisabled();
 await el(page,'formalEditTaskState').selectOption(done);
 await el(page,'formalEditDetail').fill('Complete memo');await el(page,'formalEditSave').click();
 await expect(el(page,'formalTasks')).toContainText('Custom lifecycle / '+done);
 await openLifecycleState(page,key);await el(page,'formalEditTaskState').selectOption(custom);await el(page,'formalEditSave').click();
 await expect(el(page,'formalTasks')).toContainText('Custom lifecycle / '+custom);
 const writes=await page.evaluate(()=>fixture.writes);
 expect(writes.slice(1).map(w=>w.intent)).toEqual([
  {kind:'status',requestId:'fixture-2',taskKey:key,expectedRevision:1,status:custom,completedMemo:''},
  {kind:'status',requestId:'fixture-3',taskKey:key,expectedRevision:2,status:done,completedMemo:'Complete memo'},
  {kind:'status',requestId:'fixture-4',taskKey:key,expectedRevision:3,status:custom,completedMemo:''}
 ]);
 await page.evaluate(()=>fixture.changeUser('bob'));
 await expect(el(page,'role')).toHaveText('\u95b2\u89a7\u8005');
 await expect(el(page,'formalTaskStatus')).toBeHidden();
 await expect(options).toHaveText(['\u672a\u7740\u624b','\u5bfe\u5fdc\u4e2d','\u78ba\u8a8d\u5f85\u3061','\u4fdd\u7559',done]);
});
test('settings refresh and authority recheck remove private options; a removed choice cannot submit a new write',async({page})=>{
 const done='\u5b8c\u4e86',custom='Waiting A';
 await page.evaluate(({done,custom})=>{fixture.setTaskStatusFields({lifecycleStatus:'\u5bfe\u5fdc\u4e2d'});fixture.setStatusSettings('alice',{status:'ok',settings:{statuses:[custom,done]}});},{done,custom});
 await login(page);await bound(page);await expect(el(page,'formalStatusSettingsList').locator('li')).toHaveText([custom,done]);
 await openLifecycleState(page,'task-a');await el(page,'formalEditTaskState').selectOption(custom);
 await expect(el(page,'formalEditSave')).toBeEnabled();
 await page.evaluate(done=>{fixture.setStatusSettings('alice',{status:'ok',settings:{statuses:[done]}});fixture.pauseRead();void fixture.refresh();},done);
 await expect(el(page,'privatePanel')).toBeHidden();
 await expect(el(page,'formalEditTaskState').locator('option')).toHaveText(['\u672a\u7740\u624b','\u5bfe\u5fdc\u4e2d','\u78ba\u8a8d\u5f85\u3061','\u4fdd\u7559',done]);
 await page.evaluate(()=>fixture.resumeRead());await bound(page);
 await expect(el(page,'formalStatusSettingsList').locator('li')).toHaveText([done]);
 await expect(el(page,'formalEditTaskState')).toHaveValue('');
 await expect(el(page,'formalEditSave')).toBeDisabled();
 expect(await page.evaluate(()=>fixture.writes.length)).toBe(0);
 await el(page,'formalEditTaskState').selectOption(done);await el(page,'formalEditSave').click();
 await expect(el(page,'formalTasks')).toContainText('Shared task / '+done);
});
test('canonical peer source may be completed without adding its name to private choices on other tasks',async({page})=>{
 const peer='Former status',done='\u5b8c\u4e86';
 await page.evaluate(peer=>fixture.setTaskStatusFields({customLifecycleStatus:peer}),peer);
 await login(page);await bound(page);await openLifecycleState(page,'task-a');
 await expect(el(page,'formalEditTaskState')).toHaveValue(peer);
 await expect(el(page,'formalEditDelete')).toBeHidden();
 await el(page,'formalEditTaskState').selectOption(done);await el(page,'formalEditSave').click();
 await expect(el(page,'formalTasks')).toContainText('Shared task / '+done);
 await openLifecycleState(page,'task-a');await expect(el(page,'formalEditTaskState').locator('option')).toHaveText(['\u672a\u7740\u624b','\u5bfe\u5fdc\u4e2d','\u78ba\u8a8d\u5f85\u3061','\u4fdd\u7559',done]);
});

test('personal settings editor appends and reorders verified lists, then updates shared task choices',async({page})=>{
 const done='\u5b8c\u4e86',custom='<b>Review A</b>',base=['Waiting A',done];
 await page.evaluate(({base,done})=>{fixture.setStatusSettings('alice',{status:'ok',settings:{statuses:base}});fixture.setStatusSettings('bob',{status:'ok',settings:{statuses:['Peer B',done]}});fixture.setTaskStatusFields({lifecycleStatus:'\u5bfe\u5fdc\u4e2d'});},{base,done});
 await login(page);await bound(page);await el(page,'formalStatusSettingsPanel').locator('summary').click();
 const name=el(page,'formalStatusSettingsName'),select=el(page,'formalStatusSettingsSelect'),rows=el(page,'formalStatusSettingsList').locator('li');
 await expect(rows).toHaveText(base);await expect(el(page,'formalStatusSettingsUp')).toBeDisabled();
 await name.fill('waiting a');await expect(el(page,'formalStatusSettingsAdd')).toBeDisabled();
 await name.fill(custom);await el(page,'formalStatusSettingsAdd').click();
 await expect(rows).toHaveText([...base,custom]);await expect(name).toHaveValue('');
 await expect(rows.locator('b')).toHaveCount(0);await expect(select.locator('option')).toHaveText([...base,custom]);
 await select.selectOption(custom);await expect(el(page,'formalStatusSettingsDown')).toBeDisabled();
 await el(page,'formalStatusSettingsUp').click();await expect(rows).toHaveText(['Waiting A',custom,done]);await expect(select).toHaveValue(custom);
 const writes=await page.evaluate(()=>fixture.statusSettingsWrites);
 expect(writes).toEqual([
  {uid:'alice',intent:{kind:'add',requestId:'fixture-1',baseline:base,status:custom}},
  {uid:'alice',intent:{kind:'reorder',requestId:'fixture-2',baseline:[...base,custom],statuses:['Waiting A',custom,done]}}
 ]);
 await openLifecycleState(page,'task-a');
 await expect(el(page,'formalEditTaskState').locator('option')).toHaveText(['\u672a\u7740\u624b','\u5bfe\u5fdc\u4e2d','\u78ba\u8a8d\u5f85\u3061','\u4fdd\u7559',done,'Waiting A',custom]);
 await expect(el(page,'formalTasks')).toHaveText('Shared task / \u5bfe\u5fdc\u4e2d');
 await page.evaluate(()=>fixture.changeUser('bob'));await expect(el(page,'role')).toHaveText('\u95b2\u89a7\u8005');
 await expect(rows).toHaveText(['Peer B',done]);await expect(name).toHaveValue('');
 await name.fill('Viewer extra');await el(page,'formalStatusSettingsAdd').click();await expect(rows).toHaveText(['Peer B',done,'Viewer extra']);
 await expect(el(page,'formalTaskStatus')).toBeHidden();
 const final=await page.evaluate(()=>fixture.statusSettingsWrites);
 expect(final.at(-1)).toEqual({uid:'bob',intent:{kind:'add',requestId:'fixture-3',baseline:['Peer B',done],status:'Viewer extra'}});
 expect(await page.evaluate(()=>fixture.writes)).toEqual([]);
});
test('stale settings refresh without automatic rebasing and missing settings cannot initialize',async({page})=>{
 const done='\u5b8c\u4e86',base=['Waiting A',done];
 await login(page);await bound(page);await el(page,'formalStatusSettingsPanel').locator('summary').click();
 await expect(el(page,'formalStatusSettingsControls')).toBeHidden();
 await page.evaluate(base=>fixture.setStatusSettings('alice',{status:'ok',settings:{statuses:base}}),base);
 await el(page,'formalStatusSettingsReload').click();
 await el(page,'formalStatusSettingsName').fill('Draft label');
 await page.evaluate(({base})=>fixture.setStatusSettings('alice',{status:'ok',settings:{statuses:[...base,'Remote label']}}),{base});
 await el(page,'formalStatusSettingsAdd').click();
 await expect(el(page,'formalStatusSettingsWriteNotice')).toContainText('\u8a2d\u5b9a\u304c\u5909\u66f4');
 await expect(el(page,'formalStatusSettingsList').locator('li')).toHaveText([...base,'Remote label']);
 await expect(el(page,'formalStatusSettingsName')).toHaveValue('Draft label');
 expect(await page.evaluate(()=>fixture.statusSettingsWrites.length)).toBe(1);
 await el(page,'formalStatusSettingsAdd').click();
 await expect(el(page,'formalStatusSettingsList').locator('li')).toHaveText([...base,'Remote label','Draft label']);
 expect(await page.evaluate(()=>fixture.statusSettingsWrites.map(x=>x.intent))).toEqual([
  {kind:'add',requestId:'fixture-1',baseline:base,status:'Draft label'},
  {kind:'add',requestId:'fixture-2',baseline:[...base,'Remote label'],status:'Draft label'}
 ]);
});
test('committed settings ACK during recheck requires exact manual replay and clears private DOM while locked',async({page})=>{
 const done='\u5b8c\u4e86',base=['Waiting A',done];
 await page.evaluate(base=>fixture.setStatusSettings('alice',{status:'ok',settings:{statuses:base}}),base);
 await login(page);await bound(page);await el(page,'formalStatusSettingsPanel').locator('summary').click();
 await el(page,'formalStatusSettingsName').fill('Late A');await page.evaluate(()=>fixture.pauseStatusWrite());
 await el(page,'formalStatusSettingsAdd').click();await expect.poll(()=>page.evaluate(()=>fixture.statusSettingsWrites.length)).toBe(1);
 await page.evaluate(()=>{fixture.pauseRead();void fixture.refresh();});await expect(el(page,'privatePanel')).toBeHidden();
 await expect(el(page,'formalStatusSettingsName')).toHaveValue('');await expect(el(page,'formalStatusSettingsSelect').locator('option')).toHaveCount(0);
 await page.evaluate(()=>fixture.resumeStatusWrite());await page.evaluate(()=>fixture.resumeRead());await bound(page);
 await expect(el(page,'formalStatusSettingsRetry')).toBeVisible();await expect(el(page,'formalStatusSettingsAdd')).toBeDisabled();
 await expect(el(page,'formalStatusSettingsList').locator('li')).toHaveText([...base,'Late A']);
 await el(page,'formalStatusSettingsRetry').click();await expect(el(page,'formalStatusSettingsWriteNotice')).toContainText('\u4fdd\u5b58\u3092\u78ba\u8a8d');
 await expect(el(page,'formalStatusSettingsRetry')).toBeHidden();await expect(el(page,'formalStatusSettingsList').locator('li')).toHaveText([...base,'Late A']);
 const writes=await page.evaluate(()=>fixture.statusSettingsWrites);expect(writes).toHaveLength(2);expect(writes[1]).toEqual(writes[0]);
});
test('account changes destroy unsaved settings and late ACK cannot affect new owner',async({page})=>{
 const done='\u5b8c\u4e86',base=['Waiting A',done],peer=['Peer B',done];
 await page.evaluate(({base,peer})=>{fixture.setStatusSettings('alice',{status:'ok',settings:{statuses:base}});fixture.setStatusSettings('bob',{status:'ok',settings:{statuses:peer}});},{base,peer});
 await login(page);await bound(page);await el(page,'formalStatusSettingsPanel').locator('summary').click();
 await el(page,'formalStatusSettingsName').fill('Private draft');
 await page.evaluate(()=>{fixture.pauseRead();void fixture.refresh();});await expect(el(page,'privatePanel')).toBeHidden();
 await expect(el(page,'formalStatusSettingsName')).toHaveValue('');await page.evaluate(()=>fixture.resumeRead());await bound(page);
 await expect(el(page,'formalStatusSettingsName')).toHaveValue('Private draft');
 await page.evaluate(()=>fixture.pauseStatusWrite());await el(page,'formalStatusSettingsAdd').click();
 await expect.poll(()=>page.evaluate(()=>fixture.statusSettingsWrites.length)).toBe(1);
 await page.evaluate(()=>fixture.changeUser('bob'));await expect(el(page,'role')).toHaveText('\u95b2\u89a7\u8005');
 await expect(el(page,'formalStatusSettingsList').locator('li')).toHaveText(peer);await expect(el(page,'formalStatusSettingsName')).toHaveValue('');
 await page.evaluate(()=>fixture.resumeStatusWrite());
 await expect(el(page,'formalStatusSettingsSelect').locator('option')).toHaveText(peer);
 await expect(el(page,'formalStatusSettingsRetry')).toBeHidden();await expect(el(page,'formalStatusSettingsWriteNotice')).toBeEmpty();
 await el(page,'formalStatusSettingsName').fill('Bob draft');
 page.once('dialog',dialog=>dialog.accept());await el(page,'switchAccount').click();
 await expect(el(page,'authPanel')).toBeVisible();await expect(el(page,'formalStatusSettingsName')).toHaveValue('');
 await expect(el(page,'formalStatusSettingsSelect').locator('option')).toHaveCount(0);
});

test('unused custom rename and confirmed removal refresh the exact ordered list and task choices',async({page})=>{
 const done='\u5b8c\u4e86',open='\u672a\u7740\u624b',base=[open,'Waiting A',done],renamed='<b>Review A</b>';
 await page.evaluate(({base,open})=>{fixture.setStatusSettings('alice',{status:'ok',settings:{statuses:base}});fixture.setTaskStatusFields({lifecycleStatus:open});},{base,open});
 await login(page);await bound(page);await el(page,'formalStatusSettingsPanel').locator('summary').click();
 const rows=el(page,'formalStatusSettingsList').locator('li'),select=el(page,'formalStatusSettingsSelect'),name=el(page,'formalStatusSettingsRenameName'),rename=el(page,'formalStatusSettingsRename'),remove=el(page,'formalStatusSettingsDelete');
 await expect(rows).toHaveText(base);await expect(rename).toBeDisabled();await expect(remove).toBeDisabled();
 await select.selectOption(done);await expect(name).toBeDisabled();await expect(remove).toBeDisabled();
 await select.selectOption('Waiting A');await name.fill('waiting a');await expect(rename).toBeDisabled();await name.fill(renamed);
 await rename.click();await expect(rows).toHaveText([open,renamed,done]);await expect(select).toHaveValue(renamed);
 await expect(name).toHaveValue('');await expect(rows.locator('b')).toHaveCount(0);
 await openLifecycleState(page,'task-a');await expect(el(page,'formalEditTaskState').locator('option')).toHaveText([open,'\u5bfe\u5fdc\u4e2d','\u78ba\u8a8d\u5f85\u3061','\u4fdd\u7559',done,renamed]);
 page.once('dialog',dialog=>dialog.dismiss());await remove.click();await expect(rows).toHaveText([open,renamed,done]);
 expect(await page.evaluate(()=>fixture.statusSettingsWrites.length)).toBe(1);
 let confirmation='';page.once('dialog',async dialog=>{confirmation=dialog.message();await dialog.accept();});await remove.click();
 await expect(rows).toHaveText([open,done]);expect(confirmation).toContain(renamed);
 await expect(el(page,'formalEditTaskState').locator('option')).toHaveText([open,'\u5bfe\u5fdc\u4e2d','\u78ba\u8a8d\u5f85\u3061','\u4fdd\u7559',done]);
 expect(await page.evaluate(()=>fixture.statusSettingsWrites)).toEqual([
  {uid:'alice',intent:{kind:'rename',requestId:'fixture-1',baseline:base,status:'Waiting A',nextStatus:renamed}},
  {uid:'alice',intent:{kind:'delete',requestId:'fixture-2',baseline:[open,renamed,done],status:renamed}}
 ]);
 expect(await page.evaluate(()=>fixture.writes)).toEqual([]);
});
test('retirement conflict leaves the verified list unchanged and does not auto-retry',async({page})=>{
 const done='\u5b8c\u4e86',base=['In use A',done];
 await page.evaluate(base=>{fixture.setStatusSettings('alice',{status:'ok',settings:{statuses:base}});fixture.setTaskStatusFields({customLifecycleStatus:'In use A'});fixture.setStatusWriteResult({status:'conflict'});},base);
 await login(page);await bound(page);await el(page,'formalStatusSettingsPanel').locator('summary').click();
 const rows=el(page,'formalStatusSettingsList').locator('li'),name=el(page,'formalStatusSettingsRenameName');
 await expect(rows).toHaveText(base);await name.fill('New name');await el(page,'formalStatusSettingsRename').click();
 await expect(el(page,'formalStatusSettingsWriteNotice')).toContainText('\u4f7f\u7528\u4e2d');await expect(rows).toHaveText(base);
 await expect(name).toHaveValue('New name');await expect(el(page,'formalStatusSettingsRetry')).toBeHidden();
 expect(await page.evaluate(()=>fixture.statusSettingsWrites.length)).toBe(1);
 page.once('dialog',dialog=>dialog.accept());await el(page,'formalStatusSettingsDelete').click();
 await expect(el(page,'formalStatusSettingsWriteNotice')).toContainText('\u4f7f\u7528\u4e2d');await expect(rows).toHaveText(base);
 await expect(el(page,'formalTasks')).toHaveText('Shared task / In use A');
 expect(await page.evaluate(()=>fixture.statusSettingsWrites.length)).toBe(2);expect(await page.evaluate(()=>fixture.writes)).toEqual([]);
});
test('rename drafts are cleared on selection change and hidden during account recheck',async({page})=>{
 const done='\u5b8c\u4e86',base=['Waiting A','Review A',done];
 await page.evaluate(({base,done})=>{fixture.setStatusSettings('alice',{status:'ok',settings:{statuses:base}});fixture.setStatusSettings('bob',{status:'ok',settings:{statuses:['Waiting A',done]}});},{base,done});
 await login(page);await bound(page);await el(page,'formalStatusSettingsPanel').locator('summary').click();
 const name=el(page,'formalStatusSettingsRenameName'),select=el(page,'formalStatusSettingsSelect');
 await expect(select.locator('option')).toHaveText(base);await name.fill('Draft A');await select.selectOption('Review A');await expect(name).toHaveValue('');
 await select.selectOption('Waiting A');await name.fill('Private draft');
 await page.evaluate(()=>{fixture.pauseRead();void fixture.refresh();});await expect(el(page,'privatePanel')).toBeHidden();await expect(name).toHaveValue('');
 await page.evaluate(()=>fixture.resumeRead());await bound(page);await expect(name).toHaveValue('Private draft');
 await page.evaluate(()=>fixture.changeUser('bob'));await expect(el(page,'role')).toHaveText('\u95b2\u89a7\u8005');await expect(select.locator('option')).toHaveText(['Waiting A',done]);await expect(name).toHaveValue('');
 expect(await page.evaluate(()=>fixture.statusSettingsWrites.length)).toBe(0);
});
