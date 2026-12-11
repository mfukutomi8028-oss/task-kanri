import {test,expect} from '@playwright/test';
const el=(page,id)=>page.locator('#'+id);
const open=page=>page.locator('[data-task-comment-thread-open="task-a"]');
const entries=page=>page.locator('[data-task-comment-thread-page="task-a"] .task-comment-entry');
const details={assignee:'Member',category:'IT',priority:'中',requester:'',dueDate:'',dueTime:'',pinned:false};
const comments=[{id:'owned',author:'Member',authorUid:'alice',type:'作業メモ',text:'Original',createdAt:1796428800000},{id:'other',author:'Other',authorUid:'bob',type:'作業メモ',text:'Reply',createdAt:1796428800001,replyTo:'owned'}];
test.beforeEach(async({page})=>{
  await page.route('**/staged-auth-ui-v580/client.js',route=>route.fulfill({contentType:'text/javascript',body:"import {installFormalUiFixture} from '/tests/fixtures/staged-formal-account-ui.mjs';window.fixture=installFormalUiFixture();"}));
  await page.goto('/test-harness/staged-auth-ui-v580/index.html');await expect(el(page,'authPanel')).toBeVisible();
  await page.evaluate(({details,comments})=>{fixture.setTaskDetails(details);fixture.setTaskCommentThread(comments);},{details,comments});
  await el(page,'formalEmail').fill('alice@example.invalid');await el(page,'password').fill('synthetic');await el(page,'signIn').click();await expect(open(page)).toBeVisible();
});
test('own comment can be edited and deleted with confirmation; other comment cannot',async({page})=>{
  await open(page).click();await expect(entries(page)).toHaveCount(2);
  await expect(entries(page).last().getByRole('button',{name:'編集',exact:true})).toHaveCount(0);
  await entries(page).first().getByRole('button',{name:'編集',exact:true}).click();await expect(el(page,'formalEditDetail')).toHaveValue('Original');
  await el(page,'formalEditDetail').fill('Edited');await el(page,'formalEditSave').click();await expect(el(page,'formalEditStatus')).toContainText('保存を確認');
  await open(page).click();await expect(entries(page).first()).toContainText('Edited');await expect(entries(page).first()).toContainText('編集済み');
  await entries(page).first().getByRole('button',{name:'削除',exact:true}).click();await expect(el(page,'formalEditHeading')).toContainText('削除しますか');
  expect((await page.evaluate(()=>fixture.writes)).length).toBe(1);
  await el(page,'formalEditSave').click();await expect(el(page,'formalEditStatus')).toContainText('保存を確認');
  await open(page).click();await expect(entries(page).first()).toContainText('削除されたコメント');await expect(entries(page).first().getByRole('button',{name:'返信'})).toHaveCount(0);
  await expect(entries(page).last()).toContainText('返信先');await expect(entries(page).last()).toContainText('Reply');
});
test('reaction shows pressed state and removes only current account selection',async({page})=>{
  await open(page).click();const like=()=>entries(page).last().getByRole('button',{name:/👍/});
  await expect(like()).toHaveAttribute('aria-pressed','false');await like().click();await expect(el(page,'formalEditStatus')).toContainText('保存を確認');
  await open(page).click();await expect(like()).toHaveAttribute('aria-pressed','true');await expect(like()).toContainText('1');await like().click();await expect(el(page,'formalEditStatus')).toContainText('保存を確認');
  await open(page).click();await expect(like()).toHaveAttribute('aria-pressed','false');await expect(like()).toContainText('0');
  const writes=await page.evaluate(()=>fixture.writes);expect(writes.map(w=>w.intent.activity.enabled)).toEqual([true,false]);
});
