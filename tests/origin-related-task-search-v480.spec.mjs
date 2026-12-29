import { test, expect } from '@playwright/test';

test('Origin related task search keeps selection, and unlink changes only the schedule', async ({page}) => {
  test.setTimeout(90000);
  await page.setViewportSize({width:390,height:844});
  await page.route('**/*', route => new URL(route.request().url()).origin === 'http://127.0.0.1:4173'
    ? route.continue() : route.abort('blockedbyclient'));
  await page.addInitScript(() => {
    Object.defineProperty(window,'firebaseConfig',{configurable:true,get(){return null},set(){}});
    localStorage.setItem('systemTaskUser','福冨');
    localStorage.setItem('systemTaskRoomId','origin-related-search-room');
  });
  await page.goto('/?room=origin-related-search-room',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(() => window.WORK_BOARD_ASSETS_READY === true,undefined,{timeout:30000});
  await page.waitForFunction(()=>document.documentElement.dataset.modernOriginReady==='true');
  const host=page.locator('#modernOriginRoot');
  const ids=await page.evaluate(async () => {
    const bridge=window.WorkBoardPaletteBridge;
    const s=bridge.readSnapshot();
    for(const title of ['検索対象：月次点検','無関係：テスト会議']) {
      const res=await bridge.dispatch({type:'task.create',ownerRoom:s.roomId,ownerUser:s.currentUser,
        assignee:s.currentUser,revision:0,status:s.statuses[0],category:s.categories[0],
        title,description:'',requester:'',tags:'',checklist:'',checklistDone:[],
        priority:'中',dueDate:'',dueTime:'',pinned:false});
      if(!res?.ok)throw Error('task.create '+res?.error);
    }
    const tasks=bridge.readSnapshot().tasks;
    return {wanted:tasks.find(t=>t.title==='検索対象：月次点検').id,
      unrelated:tasks.find(t=>t.title==='無関係：テスト会議').id};
  });
  await host.locator('#mobileNav [data-route="calendar"]').click();
  await host.locator('.agenda-day-head button[data-kind="events"]').first().click();
  const form=host.locator('#editForm[data-kind="events"]');
  await expect(form).toBeVisible();
  await form.locator('[name="title"]').fill('関連する予定のテスト');
  const value=form.locator('[name="relatedTaskId"]');
  const open=form.locator('[data-action="related-task-pick"]');
  const picker=host.locator('.origin-task-picker');
  await open.click();
  await expect(picker.locator('input[type="search"]')).toBeFocused();
  await picker.locator('input[type="search"]').fill('月次点検');
  await expect(picker.locator('.origin-task-picker-choice')).toHaveCount(1);
  await picker.locator('.origin-task-picker-choice[data-task-id="'+ids.wanted+'"]').click();
  await expect(picker).toHaveCount(0);
  await expect(value).toHaveValue(ids.wanted);
  await expect(form.locator('.origin-related-picker')).toContainText('検索対象：月次点検');
  // Closing the picker without a choice keeps the selection and the draft.
  await open.click();
  await picker.locator('input[type="search"]').fill('該当なしの検索語');
  await expect(picker.locator('.origin-task-picker-choice')).toHaveCount(0);
  // The browser clears a search box with the first Escape and closes the dialog with the next.
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(picker).toHaveCount(0);
  await expect(form).toBeVisible();
  await expect(value).toHaveValue(ids.wanted);
  await host.locator('button[form="editForm"]').click();
  await expect(form).toHaveCount(0);
  const saved=await page.evaluate(() => {
    const s=window.WorkBoardPaletteBridge.readSnapshot();
    return s.schedules.find(x=>x.title==='関連する予定のテスト')?.id;
  });
  expect(saved).toBeTruthy();
  // A generic first match selects the hidden PC calendar button on phones.
  // Click the displayed mobile agenda record to test the user's actual path.
  await expect(host.locator('.cal-grid')).toBeHidden();
  // The current mobile agenda folds days other than the selected day.
  // Open the saved appointment's actual day before looking for its card.
  const savedDate=await page.evaluate(id=>{
    const start=window.WorkBoardPaletteBridge.readSnapshot()
      .schedules.find(item=>item.id===id)?.startAt;
    if(!start)return '';
    const day=new Date(start);
    return [day.getFullYear(),String(day.getMonth()+1).padStart(2,'0'),
      String(day.getDate()).padStart(2,'0')].join('-');
  },saved);
  expect(savedDate).toBeTruthy();
  const day=host.locator('.mobile-agenda .agenda-day[data-date="'+savedDate+'"]');
  await expect(day).toBeVisible();
  const openDay=day.locator('[data-action="schedule-week-focus"]');
  if(await openDay.count())await openDay.click();
  const mobileEvent=host.locator('.mobile-agenda .agenda-entry[data-action="open"][data-kind="events"][data-id="'+saved+'"]');
  await expect(mobileEvent).toBeVisible();
  await mobileEvent.click();
  await expect(host.locator('#sheet [data-action="related-open"][data-kind="tasks"]')).toHaveCount(1);
  await host.locator('#sheet [data-action="edit"][data-kind="events"]').click();
  await host.locator('#editForm [data-action="related-task-clear"]').click();
  await expect(host.locator('#editForm [name="relatedTaskId"]')).toHaveValue('');
  await host.locator('button[form="editForm"]').click();
  const result=await page.evaluate(({wanted,unrelated,saved})=>{
    const s=window.WorkBoardPaletteBridge.readSnapshot();
    return {related:s.schedules.find(x=>x.id===saved)?.relatedTaskId,
      exists:s.tasks.some(t=>t.id===wanted),other:s.tasks.some(t=>t.id===unrelated)};
  },{...ids,saved});
  expect(result).toEqual({related:'',exists:true,other:true});
});
