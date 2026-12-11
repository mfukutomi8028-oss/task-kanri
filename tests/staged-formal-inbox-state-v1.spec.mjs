import {test,expect} from '@playwright/test';
const el=(page,id)=>page.locator('#'+id);
const notice=page=>el(page,'formalInbox');
const archive=page=>el(page,'formalInboxArchive');
test.beforeEach(async({page})=>{
  await page.route('**/staged-auth-ui-v580/client.js',route=>route.fulfill({contentType:'text/javascript',body:"import {installFormalUiFixture} from '/tests/fixtures/staged-formal-account-ui.mjs';window.fixture=installFormalUiFixture();"}));
  await page.goto('/test-harness/staged-auth-ui-v580/index.html');
  await expect(el(page,'authPanel')).toBeVisible();
  await page.evaluate(()=>fixture.setInboxStateAvailable(true));
});
async function login(page,email='alice@example.invalid'){
  await el(page,'formalEmail').fill(email);await el(page,'password').fill('synthetic');await el(page,'signIn').click();
  await expect(notice(page)).toContainText('notice');
}
test('read/unread and archive/restore use confirmed private state and preserve identity',async({page})=>{
  await login(page);await expect(el(page,'formalInboxSummary')).toContainText('未読 1件');
  await notice(page).getByRole('button',{name:'既読にする',exact:true}).click();
  await expect(el(page,'formalEditStatus')).toContainText('保存を確認');await expect(el(page,'formalInboxSummary')).toContainText('未読 0件');
  await notice(page).getByRole('button',{name:'未読に戻す',exact:true}).click();await expect(el(page,'formalInboxSummary')).toContainText('未読 1件');
  await notice(page).getByRole('button',{name:'アーカイブ',exact:true}).click();await expect(el(page,'formalInboxSummary')).toContainText('未読 0件');
  await el(page,'formalInboxArchiveSection').locator('summary').click();await expect(archive(page)).toContainText('Alice notice');
  await archive(page).getByRole('button',{name:'一覧に戻す',exact:true}).click();await expect(notice(page)).toContainText('Alice notice');
  const writes=await page.evaluate(()=>fixture.writes);expect(writes.map(w=>[w.route,w.intent.inboxId,w.intent.expectedRevision,w.intent.read,w.intent.archived])).toEqual([
    ['inbox-write','event-alice',0,true,false],['inbox-write','event-alice',1,false,false],['inbox-write','event-alice',2,false,true],['inbox-write','event-alice',3,false,false]]);
});
test('viewer can operate own notification and navigate without editing a shared task',async({page})=>{
  await login(page,'bob@example.invalid');await expect(el(page,'role')).toHaveText('閲覧者');
  await notice(page).getByRole('button',{name:'対象タスクを表示'}).click();
  await expect(page.locator('[data-formal-task-id="task-a"]')).toBeFocused();
  await notice(page).getByRole('button',{name:'既読にする'}).click();await expect(el(page,'formalInboxSummary')).toContainText('未読 0件');
  expect((await page.evaluate(()=>fixture.writes))[0]).toMatchObject({uid:'bob',route:'inbox-write',intent:{inboxId:'event-bob'}});
});
test('uncertain operation retries the same request and account switch clears private archive',async({page})=>{
  await login(page);await page.evaluate(()=>fixture.setWriteResult('indeterminate'));await notice(page).getByRole('button',{name:'アーカイブ',exact:true}).click();
  await expect(el(page,'formalEditSave')).toHaveText('同じ操作を再試行');await expect(notice(page)).toContainText('Alice notice');
  await page.evaluate(()=>fixture.setWriteResult(null));await el(page,'formalEditSave').click();
  await expect(archive(page)).toContainText('Alice notice');const writes=await page.evaluate(()=>fixture.writes);expect(writes[0]).toEqual(writes[1]);
  await page.evaluate(()=>fixture.changeUser('bob'));await expect(el(page,'role')).toHaveText('閲覧者');await expect(notice(page)).toContainText('Bob notice');await expect(archive(page)).not.toContainText('Alice notice');
});
