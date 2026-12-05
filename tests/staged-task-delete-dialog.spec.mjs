import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
const root=new URL('../test-harness/staged-auth-ui-v580/',import.meta.url);
const dataUrl=source=>'data:text/javascript;base64,'+Buffer.from(source).toString('base64');
const time=dataUrl(readFileSync(new URL('formal-schedule-time.mjs',root),'utf8'));
const editor=dataUrl(readFileSync(new URL('formal-schedule-editor.mjs',root),'utf8').replace("'./formal-schedule-time.mjs'",JSON.stringify(time)));
const css=readFileSync(new URL('style.css',root),'utf8');
test.use({viewport:{width:360,height:640}});
test.beforeEach(async({page})=>{
 await page.setContent('<html lang="ja"><meta name="viewport" content="width=device-width, initial-scale=1"><button id="open">Open</button></html>');
 await page.addStyleTag({content:css});
 await page.evaluate(async url=>{
   const mod=await import(url);window.controller=mod.createTaskDeletionDialog(document);
   window.scope={status:'bound',uid:'alice',roomId:'room-a',role:'editor',displayName:'Alice',canWriteShared:true};
   window.impact={title:'<b>Saved task</b>',schedules:Array.from({length:50},(_,i)=>({title:'Schedule '+(i+1)+' '+('<img src=x>'.repeat(5)),startLocal:'2026-12-04T23:30:12.345',endLocal:'2026-12-05T01:15:00.000'}))};
   window.result=null;window.begin=(v=impact)=>{window.result=null;void controller.request(v,scope).then(r=>{window.result=r;});};
   document.querySelector('#open').addEventListener('click',()=>begin());
 },editor);
});
const dialog=page=>page.locator('#formalTaskDeleteDialog');
const list=page=>page.locator('#formalTaskDeleteList');
test('all 50 schedules are readable with safe focus and text-only rendering at mobile width',async({page})=>{
 await page.locator('#open').click();await expect(dialog(page)).toBeVisible();await expect(dialog(page).locator('li')).toHaveCount(50);await expect(dialog(page).locator('li').last()).toContainText('Schedule 50');
 await expect(dialog(page).locator('b,img')).toHaveCount(0);await expect(dialog(page)).toContainText('<b>Saved task</b>');await expect(page.locator('#formalTaskDeleteCancel')).toBeFocused();
 expect(await list(page).evaluate(el=>el.scrollHeight>el.clientHeight)).toBe(true);
 expect(await dialog(page).evaluate(el=>el.getBoundingClientRect().width<=innerWidth&&el.getBoundingClientRect().height<=innerHeight)).toBe(true);
 await expect(page.locator('#formalTaskDeleteAccept')).toBeVisible();expect(await page.evaluate(()=>result)).toBeNull();
});
test('same verified scope restores the scroll position only after its protected board is ready',async({page})=>{
 await page.locator('#open').click();await expect(dialog(page)).toBeVisible();await list(page).evaluate(el=>{el.scrollTop=el.scrollHeight/2;});
 const pos=await list(page).evaluate(el=>el.scrollTop);expect(pos).toBeGreaterThan(0);
 await page.evaluate(()=>controller.sync({status:'locked',reason:'checking'},false));await expect(dialog(page)).toHaveCount(0);expect(await page.evaluate(()=>result)).toBeNull();
 await page.evaluate(()=>controller.sync({...scope},false));await expect(dialog(page)).toHaveCount(0);
 await page.evaluate(()=>controller.sync({...scope},true));await expect(dialog(page)).toBeVisible();await expect(dialog(page).locator('li')).toHaveCount(50);expect(Math.abs(await list(page).evaluate(el=>el.scrollTop)-pos)).toBeLessThanOrEqual(1);
});
test('Escape cancels and only explicit deletion consent resolves true',async({page})=>{
 await page.locator('#open').click();await expect(dialog(page)).toBeVisible();await page.keyboard.press('Escape');await expect.poll(()=>page.evaluate(()=>result)).toBe(false);await expect(dialog(page)).toHaveCount(0);
 await page.locator('#open').click();await expect(dialog(page)).toBeVisible();await page.locator('#formalTaskDeleteAccept').click();await expect.poll(()=>page.evaluate(()=>result)).toBe(true);await expect(dialog(page)).toHaveCount(0);
});
test('scope change and offline permanently purge pending confirmation',async({page})=>{
 await page.locator('#open').click();await page.evaluate(()=>controller.sync({status:'locked',reason:'checking'},false));await page.evaluate(()=>controller.sync({...scope,uid:'bob'},true));await expect.poll(()=>page.evaluate(()=>result)).toBe(false);await expect(dialog(page)).toHaveCount(0);
 await page.evaluate(()=>controller.sync(scope,true));await expect(dialog(page)).toHaveCount(0);
 await page.locator('#open').click();await page.evaluate(()=>controller.sync({status:'locked',reason:'offline'},false));await expect.poll(()=>page.evaluate(()=>result)).toBe(false);await expect(dialog(page)).toHaveCount(0);
});
test('over-limit impact never opens a partial confirmation',async({page})=>{
 await page.evaluate(()=>begin({...impact,schedules:[...impact.schedules,impact.schedules[0]]}));await expect.poll(()=>page.evaluate(()=>result)).toBe(false);await expect(dialog(page)).toHaveCount(0);
});

test('mixed dialog separates all retained schedules from the one deleted knowledge title at mobile width',async({page})=>{
 await page.evaluate(()=>begin({...impact,knowledge:[{title:'<img src=x> Deleted guide'}]}));
 await expect(dialog(page)).toBeVisible();await expect(list(page).locator('li')).toHaveCount(50);
 await expect(page.locator('#formalTaskDeleteKnowledgeCount')).toHaveText('削除するナレッジ：1件');
 await expect(page.locator('#formalTaskDeleteKnowledgeList')).toHaveText('<img src=x> Deleted guide');
 await expect(dialog(page).locator('img,b')).toHaveCount(0);
 await expect(page.locator('#formalTaskDeleteCancel')).toBeFocused();
 expect(await dialog(page).evaluate(el=>el.getBoundingClientRect().width<=innerWidth&&el.getBoundingClientRect().height<=innerHeight)).toBe(true);
 await page.evaluate(()=>controller.sync({status:'locked',reason:'checking'},false));await expect(dialog(page)).toHaveCount(0);
 await page.evaluate(()=>controller.sync({...scope},true));await expect(page.locator('#formalTaskDeleteKnowledgeList')).toHaveText('<img src=x> Deleted guide');
 await page.keyboard.press('Escape');await expect.poll(()=>page.evaluate(()=>result)).toBe(false);await expect(dialog(page)).toHaveCount(0);
});
test('historical-only mixed impact explicitly shows zero deleted knowledge rows and cannot show protected fields',async({page})=>{
 await page.evaluate(()=>begin({...impact,knowledge:[]}));
 await expect(page.locator('#formalTaskDeleteKnowledgeCount')).toHaveText('削除するナレッジ：0件');
 await expect(page.locator('#formalTaskDeleteKnowledgeList')).toBeHidden();
 await page.locator('#formalTaskDeleteCancel').click();await expect.poll(()=>page.evaluate(()=>result)).toBe(false);
 await page.evaluate(()=>begin({...impact,knowledge:[{title:'Guide',summary:'Private'}]}));
 await expect.poll(()=>page.evaluate(()=>result)).toBe(false);await expect(dialog(page)).toHaveCount(0);
});
