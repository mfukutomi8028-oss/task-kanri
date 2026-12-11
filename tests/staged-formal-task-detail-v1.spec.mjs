import {test,expect} from '@playwright/test';
const path='/test-harness/staged-auth-ui-v580/index.html';
const el=(page,id)=>page.locator('#'+id);
const field=(page,name)=>el(page,'formalTaskDetail_'+name);
const original={assignee:'Legacy',category:'Old',priority:'中',requester:'',dueDate:'',dueTime:'',pinned:false};
const options={assignees:['Alice','Bob'],categories:['IT']};
test.beforeEach(async({page})=>{
  await page.route('**/staged-auth-ui-v580/client.js',route=>route.fulfill({contentType:'text/javascript',body:"import {installFormalUiFixture} from '/tests/fixtures/staged-formal-account-ui.mjs';window.fixture=installFormalUiFixture();"}));
  await page.goto(path);await expect(el(page,'authPanel')).toBeVisible();
});
async function open(page,choices=options){
  await page.evaluate(({details,choices})=>{fixture.setTaskDetails(details);fixture.setScheduleOptions(choices);},{details:original,choices});
  await el(page,'formalEmail').fill('alice@example.invalid');await el(page,'password').fill('synthetic');await el(page,'signIn').click();
  await expect(el(page,'formalTaskEdit')).toBeEnabled();await el(page,'formalTaskEdit').click();
}
test('extended editor retains original labels, saves exact details and reloads',async({page})=>{
  await open(page);await expect(field(page,'assignee')).toHaveValue('Legacy');await expect(field(page,'category')).toHaveValue('Old');
  await field(page,'assignee').selectOption('Bob');await field(page,'category').selectOption('IT');await field(page,'priority').selectOption('高');await field(page,'requester').fill('Request');await field(page,'dueDate').fill('2028-02-29');await field(page,'dueTime').fill('09:30');await field(page,'pinned').check();
  await el(page,'formalEditText').fill('Updated');await el(page,'formalEditSave').click();
  await expect(el(page,'formalEditStatus')).toContainText('保存を確認');await expect(el(page,'formalTaskEdit')).toBeEnabled();
  const writes=await page.evaluate(()=>fixture.writes);expect(writes).toHaveLength(1);
  expect(writes[0]).toMatchObject({route:'task-edit',intent:{taskKey:'task-a',expectedRevision:1,title:'Updated',details:{assignee:'Bob',category:'IT',priority:'高',requester:'Request',dueDate:'2028-02-29',dueTime:'09:30',pinned:true}}});
  await el(page,'formalTaskEdit').click();await expect(field(page,'assignee')).toHaveValue('Bob');await expect(field(page,'pinned')).toBeChecked();
});
test('missing reviewed choices cannot fall back to a title-only save',async({page})=>{
  await open(page,null);await expect(el(page,'formalEditStatus')).toContainText('確認できません');
  await expect(el(page,'formalEditSave')).toBeDisabled();await expect(el(page,'formalTaskDetailFields')).toBeHidden();expect(await page.evaluate(()=>fixture.writes)).toEqual([]);
});
test('same-scope recheck removes detail DOM temporarily and restores input; account change clears it',async({page})=>{
  await open(page);await expect(field(page,'requester')).toBeVisible();await field(page,'requester').fill('Draft');
  await page.evaluate(()=>{fixture.pauseRead();void fixture.refresh();});await expect(field(page,'requester')).toHaveCount(0);
  await page.evaluate(()=>fixture.resumeRead());await expect(field(page,'requester')).toHaveValue('Draft');
  await page.evaluate(()=>fixture.changeUser('bob'));await expect(el(page,'role')).toHaveText('閲覧者');await expect(field(page,'requester')).toHaveCount(0);
});
test('uncertain detailed write retries the same complete command',async({page})=>{
  await open(page);await expect(field(page,'requester')).toBeVisible();await field(page,'requester').fill('Retry draft');
  await page.evaluate(()=>fixture.setWriteResult('indeterminate'));await el(page,'formalEditSave').click();
  await expect(el(page,'formalEditSave')).toHaveText('同じ操作を再試行');await expect(field(page,'requester')).toBeDisabled();
  await page.evaluate(()=>fixture.setWriteResult(null));await el(page,'formalEditSave').click();await expect(el(page,'formalEditStatus')).toContainText('保存を確認');
  const writes=await page.evaluate(()=>fixture.writes);expect(writes).toHaveLength(2);expect(writes[0]).toEqual(writes[1]);
});
