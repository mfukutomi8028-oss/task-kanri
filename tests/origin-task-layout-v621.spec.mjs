import {test,expect} from '@playwright/test';
import { openTaskSearch } from './helpers/origin-phone.mjs';

// Exercise Origin's real presentation and canonical bridge in a self-contained room.
async function launch(page,width,slug){
 await page.setViewportSize({width,height:width<800?844:900});
 await page.route('**/*',route=>
  new URL(route.request().url()).origin==='http://127.0.0.1:4173'
   ?route.continue():route.abort('blockedbyclient'));
 const room='origin-board-timeline-v621-'+slug+'-'+width;
 await page.addInitScript(id=>{
  Object.defineProperty(window,'firebaseConfig',{configurable:true,get(){return null},set(){}});
  localStorage.setItem('systemTaskRoomId',id);
  localStorage.setItem('systemTaskUser','LayoutQA');
 },room);
 await page.goto('/?room='+room,{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>window.WORK_BOARD_ASSETS_READY===true,undefined,{timeout:30000});
 await page.waitForFunction(()=>document.documentElement.dataset.modernOriginReady==='true');
 const root=page.locator('#modernOriginRoot');
 await expect(root).toBeVisible();
 await root.locator((width<768?'#mobileNav':'#desktopNav')+' [data-route="tasks"]').click();
 return root;
}

async function addTasks(page,records){
 return page.evaluate(async items=>{
  const bridge=window.WorkBoardPaletteBridge,s=bridge.readSnapshot();
  const dateOffset=offset=>{
   if(offset===null)return '';
   const day=new Date();day.setDate(day.getDate()+offset);
   return [day.getFullYear(),String(day.getMonth()+1).padStart(2,'0'),
    String(day.getDate()).padStart(2,'0')].join('-');
  };
  const result=[];
  for(const item of items){
   const created=await bridge.dispatch({
    type:'task.create',ownerRoom:s.roomId,ownerUser:s.currentUser,revision:0,
    title:item.title,description:'確認用の説明 '+item.title,
    status:item.status||'未着手',priority:item.priority||'中',
    assignee:s.users?.[0]||s.currentUser,category:s.categories[0],
    requester:'',tags:'',dueDate:dateOffset(item.days),dueTime:item.days===null?'':'14:00',
    checklist:'設計確認\n動作確認',checklistDone:[true,false],pinned:false
   });
   if(!created?.ok)throw Error(JSON.stringify(created));
   result.push(created.id);
   if(!item.start)continue;
   // 開始日はタスク本体とは別に保存されるため、日程の変更として入れる。
   const task=bridge.readSnapshot().tasks.find(x=>x.id===created.id);
   const planned=await bridge.dispatch({type:'task.plan',ownerRoom:s.roomId,ownerUser:s.currentUser,
    items:[{id:task.id,revision:Number(task.revision),patch:{startDate:dateOffset(item.start),dueDate:task.dueDate}}]});
   if(!planned?.ok)throw Error(JSON.stringify(planned));
  }
  return result;
 },records);
}
async function taskRevisionSnapshot(page){
 return page.evaluate(()=>window.WorkBoardPaletteBridge.readSnapshot().tasks.map(t=>({
  id:t.id,revision:t.revision,status:t.status,dueDate:t.dueDate,completed:t.completed
 })).sort((a,b)=>a.id.localeCompare(b.id)));
}

for(const width of [320,390,1366]){
 test('Origin '+width+'px board shows ordered status columns and card facts without overflow',async({page})=>{
  test.setTimeout(90000);
  const root=await launch(page,width,'board-facts');
  const ids=await addTasks(page,[
   {title:'最終確認の手配',days:-2,status:'確認待ち',priority:'高'},
   {title:'保守点検の開始',days:4,status:'未着手'},
   {title:'設定変更の作業',days:0,status:'対応中'}
  ]);
  const initial=await taskRevisionSnapshot(page);
  await root.locator('[data-action="task-layout"][data-value="board"]').click();
  const board=root.locator('.origin-task-layout-board');
  await expect(board).toBeVisible();
  const groupNames=await board.locator(':scope > .origin-task-group .group-title strong').allTextContents();
  const statusOrder=await page.evaluate(()=>window.WorkBoardPaletteBridge.readSnapshot().statuses);
  expect(groupNames).toEqual([...statusOrder.filter(name=>name!=='完了'),'完了']);
  const row=board.locator('.item-row',{hasText:'最終確認の手配'});
  if(width<768){
   await expect(row.locator('.phone-meta .is-late')).toContainText('期限超過');
   await expect(row.locator('.phone-meta .is-high')).toContainText('優先度 高');
   await expect(row.locator('.phone-meta')).toContainText('1/2');
   await expect(row.locator('.phone-more')).toBeAttached();
  }else{
   await expect(row.locator('.origin-board-card-person')).toContainText('担当');
   await expect(row.locator('.origin-board-card-due.urgent')).toContainText('期限');
   await expect(row.locator('.origin-board-card-due.urgent')).toBeVisible();
   await expect(row.locator('.origin-task-progress-pill')).toContainText('残り1件');
   await expect(row.locator('[data-action="list-quick-edit"]')).toBeVisible();
   await expect(row.locator('[data-action="task-inline-status"]')).toBeVisible();
  }
  const dimensions=await board.evaluate(el=>({
   documentOverflow:document.documentElement.scrollWidth-window.innerWidth,
   boardOverflow:el.scrollWidth-el.clientWidth,
   display:getComputedStyle(el).display
  }));
  expect(dimensions.documentOverflow).toBeLessThanOrEqual(3);
  // スマホは、列を横に並べて1列ずつ送る。
  if(width<768)expect(dimensions.boardOverflow).toBeGreaterThan(width);
  expect(await taskRevisionSnapshot(page)).toEqual(initial);
  if(width===1366){
   const select=board.locator('[data-action="task-inline-status"][data-id="'+ids[0]+'"]');
   await select.selectOption('対応中');
   await expect.poll(()=>page.evaluate(id=>
    window.WorkBoardPaletteBridge.readSnapshot().tasks.find(t=>t.id===id)?.status,ids[0])
   ).toBe('対応中');
   const destination=board.locator('.origin-task-group').filter({has:page.locator('.group-title strong',{hasText:'対応中'})});
   await expect(destination.locator('.item-row',{hasText:'最終確認の手配'}).locator('.origin-board-card-meta')).toBeVisible();
  }
 });
}

// タスク画面のガントチャートは、プロジェクトのガントチャートと同じ部品で描く。
for(const width of [320,390,1366]){
 test('Origin '+width+'px task gantt draws dated bars, undated list and future starts',async({page})=>{
  test.setTimeout(90000);
  const root=await launch(page,width,'task-gantt');
  const ids=await addTasks(page,[
   {title:'将来の確認',days:5,priority:'高'},
   {title:'期限切れの対応',days:-2,priority:'低'},
   {title:'今日の対応',days:0,priority:'中'},
   {title:'期限なしの棚卸し',days:null,priority:'高'},
   {title:'来週から始める更新',days:12,start:8}
  ]);
  const initial=await taskRevisionSnapshot(page);
  await expect(root.locator('.origin-task-collection .item-row',{hasText:'来週から始める更新'})).toHaveCount(0);
  const tab=root.locator('[data-action="task-layout"][data-value="timeline"]');
  await expect(tab).toHaveText('ガントチャート');
  await tab.click();
  const chart=root.locator('.origin-task-layout-timeline #projectGantt');
  await expect(chart).toBeVisible();
  await expect(chart.locator('.gantt-row:not(.gantt-group) .gantt-name [data-action="open"]')).toHaveText([/期限切れの対応/,/今日の対応/,/将来の確認/,/来週から始める更新/]);
  await expect(chart.locator('.gantt-task.is-late')).toHaveCount(1);
  await expect(root.locator('.gantt-undated')).toContainText('期限なしの棚卸し');
  await expect(root.locator('.origin-task-summary')).toContainText('表示 5件');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(3);
  const opener=chart.locator('[data-action="open"][data-id="'+ids[2]+'"]');
  await opener.click();
  await expect(root.locator('#sheet')).toContainText('今日の対応');
  await root.locator('#sheet .sheet-close').click();
  await expect(opener).toBeFocused();
  // 検索と表示条件は、一覧・ボードと同じものが効く。
  await openTaskSearch(root);await root.locator('#originTaskQuery').fill('今日');
  await expect(chart.locator('.gantt-task')).toHaveCount(1);
  await root.locator('#originTaskQuery').fill('');
  await expect(chart.locator('.gantt-task')).toHaveCount(4);
  expect(await taskRevisionSnapshot(page)).toEqual(initial);
 });
}
test('Origin task gantt moves dates and keeps grouping, scale and scroll position',async({page})=>{
 test.setTimeout(90000);
 const root=await launch(page,1366,'task-gantt-move');
 const [id]=await addTasks(page,[{title:'機器の更新',days:6,start:2,status:'対応中'},{title:'定例の確認',days:3}]);
 const dates=()=>page.evaluate(key=>[window.WorkBoardOriginStartBridge.readSnapshot()[key]?.date||'',
  window.WorkBoardPaletteBridge.readSnapshot().tasks.find(x=>x.id===key).dueDate],id);
 const later=(date,days)=>new Date(Date.parse(date)+days*864e5).toISOString().slice(0,10);
 await root.locator('[data-action="task-layout"][data-value="timeline"]').click();
 const [start,due]=await dates(),bar=root.locator('[data-bar="'+id+'"]');
 const box=await bar.boundingBox();
 await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();
 await page.mouse.move(box.x+box.width/2+61,box.y+box.height/2,{steps:6});await page.mouse.up();
 await expect.poll(dates).toEqual([later(start,2),later(due,2)]);
 await bar.focus();await page.keyboard.press('Shift+ArrowRight');await page.keyboard.press('Enter');
 await expect.poll(dates).toEqual([later(start,2),later(due,3)]);
 await expect(bar).toBeFocused();
 // まとめ方と目盛りは、開き直しても残る。
 await root.locator('#projectGroup').selectOption('status');
 await expect(root.locator('.gantt-group .gantt-name span')).toHaveText(['未着手','対応中']);
 await root.locator('[data-action="project-scale"][data-value="week"]').click();
 await root.locator('#desktopNav [data-route="today"]').click();
 await root.locator('#desktopNav [data-route="tasks"]').click();
 await expect(root.locator('#projectGroup')).toHaveValue('status');
 await page.reload({waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>window.WORK_BOARD_ASSETS_READY===true,undefined,{timeout:30000});
 await page.waitForFunction(()=>document.documentElement.dataset.modernOriginReady==='true');
 await root.locator('#desktopNav [data-route="tasks"]').click();
 await expect(root.locator('#projectGroup')).toHaveValue('status');
 await expect(root.locator('[data-action="project-scale"][data-value="week"]')).toHaveAttribute('aria-pressed','true');
});
// 完了の処理は一覧と同じもの（task-done）を使う。
for(const width of [390,1366]){
 test('Origin '+width+'px gantt rows complete and reopen a task without opening it',async({page})=>{
  test.setTimeout(90000);
  const root=await launch(page,width,'gantt-done');
  // 残ったチェック項目があると、一覧と同じ確認が出る。
  const asked=[];page.on('dialog',dialog=>{asked.push(dialog.message());void dialog.accept();});
  const [first,second]=await addTasks(page,[{title:'先に終える作業',days:1},{title:'次の作業',days:3}]);
  const completed=id=>page.evaluate(key=>window.WorkBoardPaletteBridge.readSnapshot().tasks.find(t=>t.id===key).completed,id);
  await root.locator('[data-action="task-layout"][data-value="timeline"]').click();
  const done=root.locator('.gantt-done[data-id="'+first+'"]');
  await expect(done).toHaveAccessibleName('先に終える作業を完了にする');
  const box=await done.boundingBox();
  if(width<768){expect(box.width).toBeGreaterThanOrEqual(44);expect(box.height).toBeGreaterThanOrEqual(42);}
  await done.click();
  await expect.poll(()=>completed(first)).toBe(true);
  // 完了メモは、広い画面でだけ毎回たずねる。
  expect(asked).toHaveLength(width<771?0:1);
  await expect(root.locator('#overlay')).toBeHidden();
  await expect(done).toHaveCount(0);
  // 行が消えたあとは、次の行から続けられる。
  await expect(root.locator('.gantt-name [data-action="open"][data-id="'+second+'"]')).toBeFocused();
  await expect(root.locator('#originDoneNotice')).toContainText('理由');
  await root.locator('#originDoneNotice [data-done-undo]').click();
  await expect.poll(()=>completed(first)).toBe(false);
  await done.click();
  await expect.poll(()=>completed(first)).toBe(true);
  await root.locator('[data-action="task-filter"][data-value="done"]').click();
  await expect(done).toHaveText('戻す');
  await done.click();
  await expect.poll(()=>completed(first)).toBe(false);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(3);
 });
}
