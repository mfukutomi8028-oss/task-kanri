import {test,expect} from '@playwright/test';
const el=(page,id)=>page.locator('#'+id);
const tags=page=>page.locator('[data-task-collection="tags"]');
const checks=page=>page.locator('[data-task-collection="checklist"]');
const details={assignee:'Member',category:'IT',priority:'中',requester:'',dueDate:'',dueTime:'',pinned:false};
const collections={tags:['Network'],checklist:[{id:'old-a',text:'Inspect',done:false},{id:'old-b',text:'Report',done:true}]};
test.beforeEach(async({page})=>{
  await page.route('**/staged-auth-ui-v580/client.js',route=>route.fulfill({contentType:'text/javascript',body:"import {installFormalUiFixture} from '/tests/fixtures/staged-formal-account-ui.mjs';window.fixture=installFormalUiFixture();"}));
  await page.goto('/test-harness/staged-auth-ui-v580/index.html');await expect(el(page,'authPanel')).toBeVisible();
});
async function open(page,lists=collections){
  await page.evaluate(({details,lists})=>{fixture.setTaskDetails(details);fixture.setTaskCollections(lists);fixture.setScheduleOptions({assignees:['Member'],categories:['IT']});},{details,lists});
  await el(page,'formalEmail').fill('alice@example.invalid');await el(page,'password').fill('synthetic');await el(page,'signIn').click();
  await expect(el(page,'formalTaskEdit')).toBeEnabled();await el(page,'formalTaskEdit').click();await expect(el(page,'formalTaskDetail_assignee')).toBeVisible();
}
test('edit preserves old IDs and completion, supports reorder and new entries',async({page})=>{
  await open(page);await expect(checks(page).locator('[data-task-collection-done]').nth(1)).toBeChecked();
  await tags(page).locator('input').fill('IT');await checks(page).locator('[data-task-collection-down]').first().click();
  await checks(page).locator('[data-task-collection-done]').first().uncheck();await checks(page).locator('[data-task-collection-text]').first().fill('Revised report');
  await checks(page).getByRole('button',{name:'チェックリストの項目を削除'}).last().click();
  await el(page,'formalTaskDetail_checklistAdd').click();await checks(page).locator('[data-task-collection-text]').last().fill('New');
  await el(page,'formalEditSave').click();await expect(el(page,'formalEditStatus')).toContainText('保存を確認');
  const writes=await page.evaluate(()=>fixture.writes);expect(writes).toHaveLength(1);expect(writes[0].intent.collections).toEqual({tags:['IT'],checklist:[{id:'old-b',text:'Revised report',done:false},{id:'',text:'New',done:false}]});
});
test('explicit empty lists clear without downgrading the command',async({page})=>{
  await open(page);await tags(page).getByRole('button',{name:'タグの項目を削除'}).click();
  while(await checks(page).getByRole('button',{name:'チェックリストの項目を削除'}).count())await checks(page).getByRole('button',{name:'チェックリストの項目を削除'}).first().click();
  await el(page,'formalEditSave').click();await expect(el(page,'formalEditStatus')).toContainText('保存を確認');
  expect((await page.evaluate(()=>fixture.writes))[0].intent.collections).toEqual({tags:[],checklist:[]});
});
test('legacy unprojected lists retain the scalar-only editor',async({page})=>{
  await open(page,null);await expect(tags(page)).toHaveCount(0);await el(page,'formalEditText').fill('Scalar change');await el(page,'formalEditSave').click();
  await expect(el(page,'formalEditStatus')).toContainText('保存を確認');expect((await page.evaluate(()=>fixture.writes))[0].intent).not.toHaveProperty('collections');
});
test('same-account recheck preserves list draft and user switch removes it',async({page})=>{
  await open(page);await tags(page).locator('input').fill('Draft');await page.evaluate(()=>{fixture.pauseRead();void fixture.refresh();});
  await expect(tags(page)).toHaveCount(0);await page.evaluate(()=>fixture.resumeRead());await expect(tags(page).locator('input')).toHaveValue('Draft');
  await page.evaluate(()=>fixture.changeUser('bob'));await expect(el(page,'role')).toHaveText('閲覧者');await expect(checks(page)).toHaveCount(0);
});
test('uncertain save freezes exact list payload and retries the same command',async({page})=>{
  await open(page);await checks(page).locator('[data-task-collection-done]').first().check();await page.evaluate(()=>fixture.setWriteResult('indeterminate'));
  await el(page,'formalEditSave').click();await expect(el(page,'formalEditSave')).toHaveText('同じ操作を再試行');await expect(checks(page).locator('[data-task-collection-done]').first()).toBeDisabled();
  await page.evaluate(()=>fixture.setWriteResult(null));await el(page,'formalEditSave').click();await expect(el(page,'formalEditStatus')).toContainText('保存を確認');
  const writes=await page.evaluate(()=>fixture.writes);expect(writes).toHaveLength(2);expect(writes[0]).toEqual(writes[1]);
});
