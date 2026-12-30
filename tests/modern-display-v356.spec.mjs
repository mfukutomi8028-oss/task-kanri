import { openSettings } from './helpers/origin-nav.mjs';
import { test, expect } from '@playwright/test';

const ROOM='modern-origin-v373-browser';
async function boot(page,width=1366){
  await page.setViewportSize({width,height:900});
  await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    return url.origin==='http://127.0.0.1:4173'?route.continue():route.abort('blockedbyclient');
  });
  await page.addInitScript(room=>{
    Object.defineProperty(window,'firebaseConfig',{configurable:true,get(){return null},set(){}});
    localStorage.setItem('systemTaskUser','OriginModernTester');
    localStorage.setItem('systemTaskRoomId',room);
  }, ROOM);
  await page.goto('/?room='+ROOM,{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.WORK_BOARD_ASSETS_READY===true,undefined,{timeout:30000});
}
async function modern(page){
  await page.waitForFunction(()=>document.documentElement.dataset.modernOriginReady==='true');
  const root=page.locator('#modernOriginRoot');
  await expect(page.locator('html')).toHaveAttribute('data-modern-origin-ready','true');
  await expect(root).toBeVisible();
  await expect(root.locator('#workspace')).toBeVisible();
  await expect(page.locator('.app-shell')).toHaveCount(0);
  return root;
}
for(const width of [390,768,980,1366]){
  test('Origin navigation is usable without page overflow at '+width+'px',async ({page})=>{
    test.setTimeout(90000);
    await boot(page,width);
    const root=await modern(page);
    const nav=root.locator(width<=770?'#mobileNav':'#desktopNav');
    await expect(nav.locator('[data-route="tasks"]')).toBeVisible();
    await nav.locator('[data-route="tasks"]').click();
    await expect(root.locator('#workspace')).toContainText('タスク');
    await nav.locator('[data-route="calendar"]').click();
    await expect(root.locator('#workspace')).toContainText('予定');
    const metrics=await page.evaluate(()=>({document:document.documentElement.scrollWidth,body:document.body.scrollWidth}));
    expect(metrics.document).toBeLessThanOrEqual(width+3);
    expect(metrics.body).toBeLessThanOrEqual(width+3);
  });
}
test('Origin dark mode can be switched from the settings panel',async ({page})=>{
  await boot(page);
  const root=await modern(page);
  const previous=await root.getAttribute('data-theme');
  await openSettings(root);
  await expect(root.locator('#originSettingsPanel')).toBeVisible();
  await root.locator('#themeBtn').click();
  await expect(root).not.toHaveAttribute('data-theme',previous);
});
