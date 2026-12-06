import {test,expect} from '@playwright/test';
const el=(page,id)=>page.locator('#'+id);
const cardCheck=page=>page.locator('[data-task-activity-action="checklist-set"][data-item-id="check-a"]');
const commentButton=page=>page.locator('[data-task-activity-action="comment-add"][data-task-id="task-a"]');
const details={assignee:'Member',category:'IT',priority:'中',requester:'',dueDate:'',dueTime:'',pinned:false};
const collections={tags:['IT'],checklist:[{id:'check-a',text:'Inspect',done:false},{id:'check-b',text:'Report',done:true}]};
const preview={total:1,recent:[{id:'old',author:'Member',type:'作業メモ',text:'Previous comment',createdAt:1796428700000}],canAppend:true};
test.beforeEach(async({page})=>{
  await page.route('**/staged-auth-ui-v580/client.js',route=>route.fulfill({contentType:'text/javascript',body:"import {installFormalUiFixture} from '/tests/fixtures/staged-formal-account-ui.mjs';window.fixture=installFormalUiFixture();"}));
  await page.goto('/test-harness/staged-auth-ui-v580/index.html');await expect(el(page,'authPanel')).toBeVisible();
});
async function login(page,email='alice@example.invalid'){
  await page.evaluate(({details,collections,preview})=>{fixture.setTaskDetails(details);fixture.setTaskCollections(collections);fixture.setTaskCommentPreview(preview);},{details,collections,preview});
  await el(page,'formalEmail').fill(email);await el(page,'password').fill('synthetic');await el(page,'signIn').click();await expect(el(page,'formalTasks')).toContainText('Shared task');
}
test('direct checklist operation sends one item and reflects only confirmed result',async({page})=>{
  await login(page);await expect(cardCheck(page)).toBeEnabled();await expect(cardCheck(page)).not.toBeChecked();await cardCheck(page).click();
  await expect(el(page,'formalEditStatus')).toContainText('保存を確認');await expect(cardCheck(page)).toBeChecked();
  const writes=await page.evaluate(()=>fixture.writes);expect(writes).toHaveLength(1);expect(writes[0]).toMatchObject({route:'task-edit',intent:{taskKey:'task-a',expectedRevision:1,activity:{kind:'checklist-set',itemId:'check-a',done:true}}});expect(writes[0].intent).not.toHaveProperty('details');
});
test('comment add preserves category, uses scoped actor, and displays literal text',async({page})=>{
  await login(page);await commentButton(page).click();await expect(el(page,'formalTaskCommentType')).toBeEnabled();
  await el(page,'formalTaskCommentType').selectOption('業者回答');await el(page,'formalEditDetail').fill('<b>Reply</b>');
  await el(page,'formalEditSave').click();await expect(el(page,'formalEditStatus')).toContainText('保存を確認');
  const writes=await page.evaluate(()=>fixture.writes);expect(writes).toHaveLength(1);expect(writes[0].intent.activity).toEqual({kind:'comment-add',type:'業者回答',text:'<b>Reply</b>'});
  const thread=el(page,'formalTasks').locator('.task-comment-preview');await thread.locator('summary').click();await expect(thread).toContainText('Previous comment');await expect(thread).toContainText('<b>Reply</b>');await expect(thread.locator('b')).toHaveCount(0);
});
test('viewer reads comments but never gets mutation controls',async({page})=>{
  await login(page,'bob@example.invalid');await expect(el(page,'role')).toHaveText('閲覧者');await expect(el(page,'formalTasks')).toContainText('Previous comment');await expect(cardCheck(page)).toHaveCount(0);await expect(commentButton(page)).toHaveCount(0);expect(await page.evaluate(()=>fixture.writes)).toEqual([]);
});
test('uncertain direct operation keeps confirmed state and retries the exact ID',async({page})=>{
  await login(page);await page.evaluate(()=>fixture.setWriteResult('indeterminate'));await cardCheck(page).click();
  await expect(el(page,'formalEditSave')).toHaveText('同じ操作を再試行');await expect(cardCheck(page)).not.toBeChecked();await expect(cardCheck(page)).toBeDisabled();
  await page.evaluate(()=>fixture.setWriteResult(null));await el(page,'formalEditSave').click();await expect(el(page,'formalEditStatus')).toContainText('保存を確認');
  const writes=await page.evaluate(()=>fixture.writes);expect(writes).toHaveLength(2);expect(writes[0]).toEqual(writes[1]);await expect(cardCheck(page)).toBeChecked();
});
test('transient authority check preserves the same account draft; user switch clears it',async({page})=>{
  await login(page);await commentButton(page).click();await el(page,'formalEditDetail').fill('Draft');await el(page,'formalTaskCommentType').selectOption('申し送り');
  await page.evaluate(()=>{fixture.pauseRead();void fixture.refresh();});await expect(commentButton(page)).toHaveCount(0);await page.evaluate(()=>fixture.resumeRead());
  await expect(el(page,'formalEditDetail')).toHaveValue('Draft');await expect(el(page,'formalTaskCommentType')).toHaveValue('申し送り');
  await page.evaluate(()=>fixture.changeUser('bob'));await expect(el(page,'role')).toHaveText('閲覧者');await expect(el(page,'formalEditDetail')).toHaveValue('');await expect(commentButton(page)).toHaveCount(0);
});
