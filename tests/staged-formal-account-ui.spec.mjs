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
