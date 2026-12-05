import {test,expect} from '@playwright/test';
const el=(page,id)=>page.locator('#'+id);
const open=page=>page.locator('[data-task-comment-thread-open="task-a"]');
const thread=page=>page.locator('.task-comment-thread');
const entries=page=>page.locator('[data-task-comment-thread-page="task-a"] .task-comment-entry');
const details={assignee:'Member',category:'IT',priority:'中',requester:'',dueDate:'',dueTime:'',pinned:false};
const comments=Array.from({length:31},(_,i)=>({id:'c-'+i,author:'Member',type:'作業メモ',text:'Entry '+i,createdAt:1796428800000,...(i===30?{replyTo:'c-0'}:{})}));
test.beforeEach(async({page})=>{
  await page.route('**/staged-auth-ui-v580/client.js',route=>route.fulfill({contentType:'text/javascript',body:"import {installFormalUiFixture} from '/tests/fixtures/staged-formal-account-ui.mjs';window.fixture=installFormalUiFixture();"}));
  await page.goto('/test-harness/staged-auth-ui-v580/index.html');await expect(el(page,'authPanel')).toBeVisible();
});
async function login(page,email='alice@example.invalid'){
  await page.evaluate(({details,comments})=>{fixture.setTaskDetails(details);fixture.setTaskCommentThread(comments);},{details,comments});
  await el(page,'formalEmail').fill(email);await el(page,'password').fill('synthetic');await el(page,'signIn').click();
  await expect(open(page)).toBeVisible();
}
test('full thread is on demand, paginated, and preserves reply relation without exposing raw data',async({page})=>{
  await login(page);await expect(entries(page)).toHaveCount(0);await open(page).click();
  await expect(entries(page)).toHaveCount(25);await expect(entries(page).first()).toContainText('Entry 0');
  await thread(page).getByRole('button',{name:'次のページ'}).click();await expect(entries(page)).toHaveCount(6);await expect(entries(page).last()).toContainText('返信（前のページのコメント）');
  await thread(page).getByRole('button',{name:'前のページ'}).click();await expect(entries(page)).toHaveCount(25);
  await thread(page).getByRole('button',{name:'閉じる'}).click();await expect(entries(page)).toHaveCount(0);
});
test('reply references only the chosen same-task parent and reloads the new thread',async({page})=>{
  await login(page);await open(page).click();await expect(entries(page)).toHaveCount(25);
  await entries(page).first().getByRole('button',{name:'返信'}).click();await expect(el(page,'formalEditHeading')).toContainText('Entry 0');
  await el(page,'formalEditDetail').fill('New reply');await el(page,'formalEditSave').click();await expect(el(page,'formalEditStatus')).toContainText('保存を確認');
  const writes=await page.evaluate(()=>fixture.writes);expect(writes).toHaveLength(1);expect(writes[0].intent.activity).toEqual({kind:'comment-reply',type:'作業メモ',text:'New reply',replyTo:'c-0'});
  await open(page).click();await thread(page).getByRole('button',{name:'次のページ'}).click();await expect(entries(page)).toHaveCount(7);await expect(entries(page).last()).toContainText('New reply');
});
test('viewer sees all pages but cannot reply; switching account removes prior page',async({page})=>{
  await login(page);await open(page).click();await expect(entries(page)).toHaveCount(25);await page.evaluate(()=>fixture.changeUser('bob'));
  await expect(el(page,'role')).toHaveText('閲覧者');await expect(entries(page)).toHaveCount(0);await open(page).click();
  await expect(entries(page)).toHaveCount(25);await expect(entries(page).getByRole('button',{name:'返信'})).toHaveCount(0);
});
