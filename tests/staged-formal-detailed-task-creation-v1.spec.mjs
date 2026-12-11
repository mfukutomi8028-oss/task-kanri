import {test,expect} from '@playwright/test';
const el=(page,id)=>page.locator('#'+id);
const field=(page,name)=>el(page,'formalTaskFromSchedule'+name);
const path='/test-harness/staged-auth-ui-v580/index.html';
const choices={assignees:['Member','Bob'],categories:['その他','IT']};
test.beforeEach(async({page})=>{
  await page.route('**/staged-auth-ui-v580/client.js',route=>route.fulfill({contentType:'text/javascript',body:"import {installFormalUiFixture} from '/tests/fixtures/staged-formal-account-ui.mjs';window.fixture=installFormalUiFixture();"}));
  await page.goto(path);await expect(el(page,'authPanel')).toBeVisible();
});
async function open(page,enabled=true,options=choices){
  await page.evaluate(({enabled,options})=>{fixture.setTaskCreationDetailsAvailable(enabled);fixture.setScheduleOptions(options);},{enabled,options});
  await el(page,'formalEmail').fill('alice@example.invalid');await el(page,'password').fill('synthetic');await el(page,'signIn').click();
  await expect(el(page,'formalTaskAdd')).toBeEnabled();await el(page,'formalTaskAdd').click();
}
test('ordinary creation shares detailed fields and saves explicit tags/checklist without schedule links',async({page})=>{
  await open(page);await expect(field(page,'Assignee')).toHaveValue('Member');
  await el(page,'formalEditText').fill('New inspection');await el(page,'formalEditDetail').fill('Body');
  await field(page,'Assignee').selectOption('Bob');await field(page,'Category').selectOption('IT');await field(page,'Priority').selectOption('高');
  await field(page,'DueDate').fill('2028-02-29');await field(page,'DueTime').fill('09:30');await field(page,'Requester').fill('Request');await field(page,'Pinned').check();
  await field(page,'TagAdd').click();await page.locator('[data-task-seed-tag]').fill('Network');await field(page,'ChecklistAdd').click();await page.locator('[data-task-seed-check-text]').fill('Check');
  await el(page,'formalEditSave').click();await expect(el(page,'formalEditStatus')).toContainText('保存を確認');
  const writes=await page.evaluate(()=>fixture.writes);expect(writes).toHaveLength(1);expect(writes[0]).toMatchObject({route:'task-lifecycle',intent:{kind:'create',values:{title:'New inspection',description:'Body',assignee:'Bob',category:'IT',priority:'高',dueDate:'2028-02-29',dueTime:'09:30',requester:'Request',pinned:true,tags:['Network'],checklist:[{text:'Check',done:false}],recurrence:'none'}}});
  expect(writes[0].intent).not.toHaveProperty('scheduleId');await expect(el(page,'formalTasks')).toContainText('New inspection');
});
test('disabled capability keeps the old basic creation form',async({page})=>{
  await open(page,false);await expect(el(page,'formalScheduleTaskFields')).toBeHidden();
  await el(page,'formalEditText').fill('Basic task');await el(page,'formalEditSave').click();await expect(el(page,'formalEditStatus')).toContainText('保存を確認');
  const writes=await page.evaluate(()=>fixture.writes);expect(writes[0].intent).toMatchObject({kind:'create',title:'Basic task',description:''});expect(writes[0].intent).not.toHaveProperty('values');
});
test('unavailable choices block save without downgrading the command',async({page})=>{
  await open(page,true,null);await expect(el(page,'formalEditStatus')).toContainText('確認できません');await expect(el(page,'formalEditSave')).toBeDisabled();expect(await page.evaluate(()=>fixture.writes)).toEqual([]);
});
test('uncertain detailed creation retries the exact command and explicit empty lists',async({page})=>{
  await open(page);await expect(field(page,'Assignee')).toBeVisible();await el(page,'formalEditText').fill('Retry task');
  await page.evaluate(()=>fixture.setWriteResult('indeterminate'));await el(page,'formalEditSave').click();await expect(el(page,'formalEditSave')).toHaveText('同じ操作を再試行');
  await expect(field(page,'Assignee')).toBeDisabled();await page.evaluate(()=>fixture.setWriteResult(null));await el(page,'formalEditSave').click();await expect(el(page,'formalEditStatus')).toContainText('保存を確認');
  const writes=await page.evaluate(()=>fixture.writes);expect(writes).toHaveLength(2);expect(writes[0]).toEqual(writes[1]);expect(writes[0].intent.values.tags).toEqual([]);expect(writes[0].intent.values.checklist).toEqual([]);
});
