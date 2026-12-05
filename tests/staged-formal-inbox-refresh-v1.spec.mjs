import {test,expect} from '@playwright/test';
const el=(page,id)=>page.locator('#'+id);
test.beforeEach(async({page})=>{
  await page.route('**/staged-auth-ui-v580/client.js',route=>route.fulfill({contentType:'text/javascript',body:"import {installFormalUiFixture} from '/tests/fixtures/staged-formal-account-ui.mjs';window.fixture=installFormalUiFixture();"}));
  await page.goto('/test-harness/staged-auth-ui-v580/index.html');
  await expect(el(page,'authPanel')).toBeVisible();
  await page.evaluate(()=>fixture.setInboxStateAvailable(true));
  await el(page,'formalEmail').fill('alice@example.invalid');await el(page,'password').fill('synthetic');await el(page,'signIn').click();
  await expect(el(page,'formalInbox')).toContainText('Alice notice');
});
test('refresh updates only inbox while a task draft and existing task DOM stay intact',async({page})=>{
  await el(page,'formalTaskEdit').click();
  await el(page,'formalEditDetail').fill('Unsubmitted draft');
  await page.evaluate(()=>{window.priorTask=document.querySelector('[data-formal-task-id="task-a"]');fixture.addInboxNotice('alice',{id:'new',taskId:'task-a',title:'New notice',read:false,revision:0,archived:false});});
  await el(page,'formalInboxRefresh').click();
  await expect(el(page,'formalInbox')).toContainText('New notice');await expect(el(page,'formalInboxSummary')).toContainText('未読 2件');
  await expect(el(page,'formalEditDetail')).toHaveValue('Unsubmitted draft');
  expect(await page.evaluate(()=>document.querySelector('[data-formal-task-id="task-a"]')===window.priorTask)).toBe(true);
});
test('revision conflict retains last confirmed list and account switch clears it',async({page})=>{
  await page.evaluate(()=>fixture.addInboxNotice('alice',{id:'event-alice',taskId:'task-a',title:'Alice notice',read:true,revision:0,archived:false}));
  await el(page,'formalInboxRefresh').click();await expect(el(page,'formalInboxRefreshStatus')).toContainText('最新状態を確認できません');
  await expect(el(page,'formalInboxSummary')).toContainText('未読 1件');
  await page.evaluate(()=>fixture.changeUser('bob'));await expect(el(page,'role')).toHaveText('閲覧者');
  await expect(el(page,'formalInbox')).toContainText('Bob notice');await expect(el(page,'formalInbox')).not.toContainText('Alice notice');
});
