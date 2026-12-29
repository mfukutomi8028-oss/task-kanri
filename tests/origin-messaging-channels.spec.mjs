import {test,expect} from '@playwright/test';

// 一覧は「チャット」と「部署」の2つ。部署の会話の参加者は、画面からは変えられない。
for(const [width,height,theme] of [[1366,900,'light'],[390,844,'dark'],[320,740,'light']]){
  test('chats and departments are listed apart '+width+' '+theme,async({page})=>{
    await page.setViewportSize({width,height});
    await page.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:4173'?r.continue():r.abort('blockedbyclient'));
    await page.goto('/test-harness/messaging-preview/index.html?channels=1&theme='+theme);
    await expect(page.getByRole('button',{name:'全社',exact:true})).toBeVisible();
    const order=await page.locator('.om-conversations h3,.om-conversations .om-conversation').evaluateAll(rows=>rows.map(row=>row.getAttribute('aria-label')||row.textContent));
    expect(order[0]).toBe('チャット');
    expect(order.slice(order.indexOf('部署'))).toEqual(['部署','全社','営業部','経理部']);
    if(process.env.SHOT)await page.screenshot({path:process.env.SHOT+'/msg-list-'+width+'.png'});
    await page.getByRole('button',{name:'営業部',exact:true}).click();
    await expect(page.locator('.om-chat-title p')).toHaveText('部署の全員・2人');
    await page.getByRole('button',{name:'検索',exact:true}).click();
    await page.getByRole('button',{name:'会話設定',exact:true}).click();
    await page.getByRole('button',{name:'参加者を見る'}).click();
    const dialog=page.getByRole('dialog');
    await expect(dialog.getByText('担当者B（メンバー）')).toBeVisible();
    await expect(dialog.getByText(/部署のメンバーと同じになります/)).toBeVisible();
    await expect(dialog.getByRole('button',{name:/招待|退出|保存|外す/})).toHaveCount(0);
    if(process.env.SHOT)await page.screenshot({path:process.env.SHOT+'/msg-members-'+width+'.png'});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  });
}
