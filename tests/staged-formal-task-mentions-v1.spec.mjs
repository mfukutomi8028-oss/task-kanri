import {test,expect} from '@playwright/test';
const el=(page,id)=>page.locator('#'+id);
const add=page=>page.locator('[data-task-activity-action="comment-add"][data-task-id="task-a"]');
test.beforeEach(async({page})=>{
  await page.route('**/staged-auth-ui-v580/client.js',route=>route.fulfill({contentType:'text/javascript',body:"import {installFormalUiFixture} from '/tests/fixtures/staged-formal-account-ui.mjs';window.fixture=installFormalUiFixture();"}));
  await page.goto('/test-harness/staged-auth-ui-v580/index.html');
  await expect(el(page,'authPanel')).toBeVisible();
  await page.evaluate(()=>{fixture.setTaskDetails({assignee:'Member',category:'IT',priority:'中',requester:'',dueDate:'',dueTime:'',pinned:false});fixture.setTaskCommentThread([]);});
  await el(page,'formalEmail').fill('alice@example.invalid');await el(page,'password').fill('synthetic');await el(page,'signIn').click();await expect(add(page)).toBeEnabled();
});
test('verified candidate is inserted into the existing comment body; no separate client notification write',async({page})=>{
  await add(page).click();await el(page,'formalTaskMentionLoad').click();
  await expect(el(page,'formalTaskMentionSelect')).toHaveValue('Reviewer');
  await el(page,'formalEditDetail').fill('Please review');
  await el(page,'formalTaskMentionAdd').click();await expect(el(page,'formalEditDetail')).toHaveValue('Please review @{Reviewer} ');
  await el(page,'formalEditSave').click();await expect(el(page,'formalEditStatus')).toContainText('保存を確認');
  const writes=await page.evaluate(()=>fixture.writes);expect(writes).toHaveLength(1);expect(writes[0].intent.activity).toEqual({kind:'comment-add',type:'作業メモ',text:'Please review @{Reviewer} '});
});
test('account switch clears the candidate DOM and disables mention editing',async({page})=>{
  await add(page).click();await el(page,'formalTaskMentionLoad').click();await expect(el(page,'formalTaskMentionSelect').locator('option')).toHaveCount(1);
  await page.evaluate(()=>fixture.changeUser('bob'));await expect(el(page,'role')).toHaveText('閲覧者');
  await expect(el(page,'formalTaskMentionSelect').locator('option')).toHaveCount(0);await expect(el(page,'formalTaskMentionFields')).toBeHidden();
});
