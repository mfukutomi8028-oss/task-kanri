import {test,expect} from '@playwright/test';

// The real preview uses the production stylesheet and message renderer.
// Compact text and bubbles must not shrink the composer or touch targets.
for(const [width,height,theme] of [[1366,900,'light'],[390,844,'light'],[320,740,'dark']]){
  test('compact message density '+width+' '+theme,async({page})=>{
    await page.setViewportSize({width,height});
    await page.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:4173'?r.continue():r.abort('blockedbyclient'));
    await page.goto('/test-harness/messaging-preview/index.html?theme='+theme);
    const conversation=page.getByRole('button',{name:'自分宛てメッセージ',exact:true});
    await expect(conversation).toBeVisible();
    const listHeight=(await conversation.boundingBox()).height;
    expect(listHeight).toBeGreaterThanOrEqual(44);
    expect(listHeight).toBeLessThanOrEqual(60);
    await conversation.click();
    const search=page.getByRole('searchbox',{name:'読み込んだ履歴を検索'});
    await expect(search).toBeHidden();
    await page.getByRole('button',{name:'検索',exact:true}).click();
    await expect(search).toBeVisible();
    await page.getByRole('button',{name:'検索を閉じる',exact:true}).click();
    await expect(search).toBeHidden();
    const timeline=page.getByRole('log'),composer=page.getByRole('textbox',{name:'メッセージ本文'});
    const send=page.getByRole('button',{name:'送信',exact:true});
    const short='表示密度の確認です。';
    await composer.fill(short);
    await send.click();
    const row=timeline.locator('.om-message').filter({hasText:short});
    const body=row.locator('.om-message-text');
    await expect(body).toHaveText(short);
    await expect(body).toHaveCSS('font-size','13px');
    const metrics=await body.evaluate(el=>({
      line:parseFloat(getComputedStyle(el).lineHeight),
      bubble:el.closest('.om-message-body').getBoundingClientRect().height,
      gap:parseFloat(getComputedStyle(el.closest('.om-timeline')).rowGap)
    }));
    expect(metrics.line).toBeGreaterThanOrEqual(20);
    expect(metrics.bubble).toBeLessThanOrEqual(width<=760?35:39);
    expect(metrics.gap).toBeLessThanOrEqual(width<=760?6:8);
    const rowMetrics=await row.evaluate(el=>{
      const r=el.getBoundingClientRect(),b=el.querySelector('.om-message-body').getBoundingClientRect(),meta=el.querySelector('.om-message-meta').getBoundingClientRect();
      return {height:r.height,side:meta.right<=b.left,overlap:Math.min(b.bottom,meta.bottom)-Math.max(b.top,meta.top)};
    });
    expect(rowMetrics.height).toBeLessThanOrEqual(width<=760?50:44);
    expect(rowMetrics.side).toBe(true);
    expect(rowMetrics.overlap).toBeGreaterThan(0);
    for(const action of ['返信','編集','削除','その他'])await expect(row.getByRole('button',{name:action,exact:true})).toHaveCount(0);
    const menu=page.getByRole('group',{name:'メッセージの操作',exact:true});
    const control=row.getByRole('button',{name:'メッセージの操作',exact:true});
    if(width<=760){await expect(control).toBeVisible();expect((await control.boundingBox()).height).toBeGreaterThanOrEqual(44);await control.click();}
    else{await expect(control).toBeHidden();await row.locator('.om-message-body').click({button:'right'});}
    await expect(menu).toBeVisible();
    for(const action of ['返信','編集','削除','その他']){const item=menu.getByRole('button',{name:action,exact:true});await expect(item).toBeVisible();expect((await item.boundingBox()).height).toBeGreaterThanOrEqual(44);}
    const menuBox=await menu.boundingBox();expect(menuBox.x).toBeGreaterThanOrEqual(0);expect(menuBox.y).toBeGreaterThanOrEqual(0);expect(menuBox.x+menuBox.width).toBeLessThanOrEqual(width);expect(menuBox.y+menuBox.height).toBeLessThanOrEqual(height);
    await page.keyboard.press('Escape');await expect(menu).toBeHidden();
    await row.focus();await page.keyboard.press('Shift+F10');await expect(menu).toBeVisible();await page.keyboard.press('Escape');await expect(menu).toBeHidden();
    expect((await send.boundingBox()).height).toBeGreaterThanOrEqual(44);
    if(width<=760)await expect(composer).toHaveCSS('font-size','16px');

    const long='長い日本語の文章も折り返して表示します。'.repeat(5)+'W'.repeat(90);
    await composer.fill(long);
    await send.click();
    const wrapped=timeline.locator('.om-message-text').filter({hasText:long});
    await expect(wrapped).toHaveText(long);
    expect(await wrapped.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
    expect(await page.locator('html').evaluate(el=>el.scrollWidth<=innerWidth)).toBe(true);
  });
}

test('a queued scroll event does not dismiss a new menu, but actual movement does',async({page})=>{
  await page.setViewportSize({width:1366,height:900});
  await page.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:4173'?r.continue():r.abort('blockedbyclient'));
  await page.goto('/test-harness/messaging-preview/index.html?theme=light');
  await page.getByRole('button',{name:'自分宛てメッセージ',exact:true}).click();
  const timeline=page.getByRole('log'),composer=page.getByRole('textbox',{name:'メッセージ本文'});
  const tall=Array.from({length:60},(_,i)=>'Scroll fixture '+i).join('\n');
  await composer.fill(tall);
  await page.getByRole('button',{name:'送信',exact:true}).click();
  await expect(timeline.locator('.om-message:not(.om-pending) .om-message-text').filter({hasText:'Scroll fixture 59'})).toBeVisible();
  await expect.poll(()=>timeline.evaluate(el=>el.scrollHeight-el.clientHeight)).toBeGreaterThan(100);
  // Write scrollTop synchronously; its notification can arrive after contextmenu.
  // Use the real renderer and event handlers, with a deterministic event order.
  const opened=await timeline.evaluate(el=>{
    el.scrollTop=0;
    const bubble=el.querySelector('.om-message:not(.om-pending) .om-message-body'),r=bubble.getBoundingClientRect();
    bubble.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,button:2,clientX:r.left+5,clientY:r.top+5}));
    el.dispatchEvent(new Event('scroll'));
    return !el.closest('.om-shell').querySelector('.om-context-menu').hidden;
  });
  expect(opened).toBe(true);
  const menu=page.getByRole('group',{name:'メッセージの操作',exact:true});
  await expect(menu).toBeVisible();
  await timeline.evaluate(el=>{el.scrollTop=el.scrollHeight;});
  await expect(menu).toBeHidden();
});
