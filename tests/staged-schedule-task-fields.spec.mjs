import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
const moduleUrl=new URL('../test-harness/staged-auth-ui-v580/formal-schedule-editor.mjs',import.meta.url);
const dataUrl=source=>'data:text/javascript;base64,'+Buffer.from(source).toString('base64');
const time=dataUrl(readFileSync(new URL('./formal-schedule-time.mjs',moduleUrl),'utf8'));
const editor=dataUrl(readFileSync(moduleUrl,'utf8').replace("'./formal-schedule-time.mjs'",JSON.stringify(time)));
const draft={title:'Equipment preparation',description:'Stored notes',assignee:'Bob',category:'Meeting',status:'未着手',priority:'中',dueDate:'2026-12-04',dueTime:'23:30',requester:'',tags:['Scheduled','Equipment'],checklist:[{text:'Prepare',done:false},{text:'Check',done:true}],pinned:false,recurrence:'none'};
test.beforeEach(async({page})=>{
 await page.setContent('<form id="form"><input id="title"><textarea id="description"></textarea><fieldset id="group" hidden disabled></fieldset></form>');
 await page.evaluate(async({editor,draft})=>{const mod=await import(editor);window.fields=mod.createScheduleTaskFields({group:document.querySelector('#group'),title:document.querySelector('#title'),description:document.querySelector('#description')});window.draft=draft;fields.fill(draft);fields.setOptions({assignees:['Alice','Bob'],categories:['Meeting','Other']});fields.render(true,true,true);},{editor,draft});
});
test('native task fields retain seed and every edited collection item',async({page})=>{
 expect(await page.evaluate(()=>fields.read())).toEqual(draft);
 await page.locator('#title').fill('Changed title');await page.locator('#description').fill('Changed body');
 await page.locator('#formalTaskFromScheduleAssignee').selectOption('Alice');await page.locator('#formalTaskFromSchedulePriority').selectOption('高');
 await page.locator('#formalTaskFromScheduleTagAdd').click();await page.locator('[data-task-seed-tag]').last().fill('New tag');
 await page.locator('#formalTaskFromScheduleChecklistAdd').click();await page.locator('[data-task-seed-check-text]').last().fill('New item');await page.locator('[data-task-seed-check-done]').last().check();await page.locator('#formalTaskFromSchedulePinned').check();
 expect(await page.evaluate(()=>fields.read())).toEqual({...draft,title:'Changed title',description:'Changed body',assignee:'Alice',priority:'高',tags:[...draft.tags,'New tag'],checklist:[...draft.checklist,{text:'New item',done:true}],pinned:true});
});
test('checking and close purge private form DOM; same verified scope restores input',async({page})=>{
 await page.locator('#title').fill('Changed title');await page.locator('[data-task-seed-tag]').first().fill('Private draft');const expected=await page.evaluate(()=>fields.read());
 await page.evaluate(()=>fields.render(true,false,true));await expect(page.locator('#formalTaskFromScheduleAssignee')).toBeDisabled();
 await page.evaluate(()=>fields.render(false,false,false));await expect(page.locator('#group input,#group select,#group option,#group button')).toHaveCount(0);await expect(page.locator('#title')).toHaveValue('');await expect(page.locator('#description')).toHaveValue('');expect(await page.evaluate(()=>fields.read())).toBeNull();
 await page.evaluate(()=>fields.render(true,true,true));expect(await page.evaluate(()=>fields.read())).toEqual(expected);
 await page.evaluate(()=>fields.clear());await expect(page.locator('#group input,#group select')).toHaveCount(0);await expect(page.locator('#title')).toHaveValue('');
});
test('obsolete labels require explicit selection and unavailable options do not produce a draft',async({page})=>{
 await page.evaluate(()=>{fields.clear();fields.fill(draft);fields.setOptions({assignees:['Alice'],categories:['Other']});fields.render(true,true,true);});
 await expect(page.locator('#formalTaskFromScheduleAssignee')).toHaveValue('');await expect(page.locator('#formalTaskFromScheduleCategory')).toHaveValue('');
 await page.locator('#formalTaskFromScheduleAssignee').selectOption('Alice');await page.locator('#formalTaskFromScheduleCategory').selectOption('Other');
 expect(await page.evaluate(()=>fields.read().category)).toBe('Other');
 await page.evaluate(()=>{fields.clear();fields.fill(draft);fields.setOptions(null);fields.render(true,true,true);});
 expect(await page.evaluate(()=>fields.read())).toBeNull();await expect(page.locator('#group input,#group select')).toHaveCount(0);
});
