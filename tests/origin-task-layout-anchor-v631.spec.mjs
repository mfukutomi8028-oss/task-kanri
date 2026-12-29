import {test,expect} from '@playwright/test';

// Local-only room; exercise real Origin and the canonical bridge without Firebase writes.
async function launch(page,width,slug){
 await page.setViewportSize({width,height:width<800?844:900});
 await page.route('**/*',route=>
  new URL(route.request().url()).origin==='http://127.0.0.1:4173'
   ?route.continue():route.abort('blockedbyclient'));
 const room='origin-layout-anchor-'+slug+'-'+width;
 await page.addInitScript(id=>{
  Object.defineProperty(window,'firebaseConfig',{configurable:true,get(){return null},set(){}});
  localStorage.setItem('systemTaskRoomId',id);
  localStorage.setItem('systemTaskUser','LayoutAnchorQA');
 },room);
 await page.goto('/?room='+room,{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>window.WORK_BOARD_ASSETS_READY===true,undefined,{timeout:30000});
 await page.waitForFunction(()=>document.documentElement.dataset.modernOriginReady==='true');
 const root=page.locator('#modernOriginRoot');
 await expect(root).toBeVisible();
 await root.locator((width<768?'#mobileNav':'#desktopNav')+' [data-route="tasks"]').click();
 return root;
}
async function seed(page){
 return page.evaluate(async()=>{
  const bridge=window.WorkBoardPaletteBridge,s=bridge.readSnapshot();
  const ids=[];
  for(let i=0;i<36;i++){
   const result=await bridge.dispatch({type:'task.create',ownerRoom:s.roomId,ownerUser:s.currentUser,
    revision:0,title:'画面位置保持 '+String(i+1).padStart(2,'0'),
    description:'表示切替でも操作位置を失わない',status:s.statuses[0],priority:'中',
    assignee:s.users[0],category:s.categories[0],requester:'',tags:'',
    checklist:'確認手順',checklistDone:[false],
    dueDate:(()=>{const day=new Date();day.setDate(day.getDate()+3);return [day.getFullYear(),String(day.getMonth()+1).padStart(2,'0'),String(day.getDate()).padStart(2,'0')].join('-')})(),dueTime:'14:00',pinned:false});
   if(!result?.ok)throw Error('task.create failed '+JSON.stringify(result));
   ids.push(result.id);
  }
  return ids;
 });
}
for(const width of [390,1366]){
 test('Origin '+width+'px layout change resets to top and can reveal every task beyond 24 rows',async({page})=>{
  test.setTimeout(120000);
  const root=await launch(page,width,'more-than-batch');
  const ids=await seed(page);
  const original=await page.evaluate(()=>window.WorkBoardPaletteBridge.readSnapshot().tasks
   .map(t=>({id:t.id,revision:t.revision,status:t.status})));
  if(width<768)await root.locator('[data-action="task-advanced-toggle"]').click();
  await root.locator('#groupSelect').selectOption('status');
  await root.locator('#originTaskSort').selectOption('updated');
  const list=root.locator('.origin-task-collection');
  // Some restored views already show every task, so the optional expansion
  // control does not exist. In both cases require all 36 real rows to be visible.
  const showAll=list.locator('[data-action="task-show-all"]');
  if(await showAll.count())await showAll.click();
  await expect(list.locator('.item-row')).toHaveCount(ids.length);
  const target=ids[29];
  await expect(list.locator('.item-name[data-id="'+target+'"]')).toBeVisible();
  await page.evaluate(id=>{
   const host=document.querySelector('#modernOriginRoot').shadowRoot;
   const row=[...host.querySelectorAll('.origin-task-collection .item-row')]
    .find(el=>el.querySelector('.item-name')?.dataset.id===id);
   window.scrollTo(0,window.scrollY+row.getBoundingClientRect().top-190);
  },target);
  await expect.poll(()=>page.evaluate(()=>window.scrollY)).toBeGreaterThan(500);
  const before=await list.locator('.item-name[data-id="'+target+'"]').evaluate(el=>
   el.closest('.item-row').getBoundingClientRect().top);
  expect(before).toBeGreaterThan(115);
  expect(before).toBeLessThan(320);
  // Ver.656 deliberately resets layout changes to the top; it no longer
  // preserves the previous row anchor when the presentation changes.
  await root.locator('[data-action="task-layout"][data-value="board"]').evaluate(el=>el.click());
  await expect(root.locator('[data-action="task-layout"][data-value="board"]')).toHaveAttribute('aria-pressed','true');
  await expect.poll(()=>page.evaluate(()=>window.scrollY)).toBeLessThan(20);
  const board=root.locator('.origin-task-layout-board');
  await expect(board.locator('.item-row')).toHaveCount(24);
  const more=board.locator('[data-action="task-show-all"]');
  await expect(more).toHaveCount(1);
  await more.evaluate(el=>el.click());
  await expect(board.locator('.item-row')).toHaveCount(ids.length);
  await expect(board.locator('.item-name[data-id="'+target+'"]')).toBeVisible();
  await expect(root.locator('#originTaskSort')).toHaveValue('updated');
  await expect(root.locator('#originTaskQuery')).toHaveValue('');
  expect(await page.evaluate(()=>window.WorkBoardPaletteBridge.readSnapshot().tasks
   .map(t=>({id:t.id,revision:t.revision,status:t.status})))).toEqual(original);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(3);
 });
}
