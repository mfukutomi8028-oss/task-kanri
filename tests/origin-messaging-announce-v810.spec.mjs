import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';

const open=async(page,width,height,query)=>{
  await page.setViewportSize({width,height});
  await page.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:4173'?r.continue():r.abort('blockedbyclient'));
  await page.goto('/test-harness/messaging-preview/index.html?channels=1&announce=1'+query);
};
const shot=(page,name)=>process.env.SHOT?page.screenshot({path:process.env.SHOT+'/'+name+'.png'}):null;
const settings=async page=>{const button=page.getByRole('button',{name:'会話設定',exact:true});if(!await button.isVisible())await page.getByRole('button',{name:'検索',exact:true}).click();await button.click();};

for(const [width,height,theme] of [[1366,900,'light'],[390,844,'dark'],[320,740,'light']]){
  test('お知らせ専用の会話を読み、すべての会話から探して、書き出す '+width,async({page})=>{
    await open(page,width,height,'&theme='+theme);
    await expect(page.locator('.om-keep-notice')).toContainText('1年を過ぎたメッセージと添付は、');
    await page.getByRole('button',{name:'メッセージの本文から探す'}).click();
    const dialog=page.getByRole('dialog');
    await dialog.getByRole('searchbox',{name:'探す言葉'}).fill('当番');
    await dialog.getByRole('button',{name:'探す',exact:true}).click();
    await expect(dialog.getByRole('status')).toHaveText('3件見つかりました。');
    await shot(page,'msg-everywhere-'+width);
    await dialog.getByRole('searchbox',{name:'探す言葉'}).fill('どこにもない言葉');
    await dialog.getByRole('button',{name:'探す',exact:true}).click();
    await expect(dialog.getByRole('status')).toHaveText('見つかりませんでした。');
    await dialog.getByRole('searchbox',{name:'探す言葉'}).fill('窓口');
    await dialog.getByRole('button',{name:'探す',exact:true}).click();
    await dialog.locator('.om-everywhere-hit').filter({hasText:'全社'}).click();
    await expect(dialog).toBeHidden();
    await expect(page.locator('.om-chat-title h2')).toHaveText('全社');
    await expect(page.locator('.om-post-note')).toHaveText('お知らせ専用の会話です。書き込めるのは管理者だけです。');
    await expect(page.locator('.om-composer')).toBeHidden();
    await shot(page,'msg-announce-'+width);
    await settings(page);
    await expect(dialog).toContainText('残したい会話は、ここから書き出してください。');
    await page.evaluate(()=>{globalThis.records=[];globalThis.WorkBoardAudit={around:async(...args)=>{globalThis.records.push(args.slice(0,2));return args[2]();}};});
    const download=page.waitForEvent('download');
    await dialog.getByRole('button',{name:'この会話を書き出す'}).click();
    const file=await download,text=await readFile(await file.path(),'utf8');
    expect(file.suggestedFilename()).toBe('Matoria_会話_全社.csv');
    expect(text.split(/\r?\n/).filter(Boolean)).toHaveLength(3);
    expect(text).toContain('年末年始の窓口は、1月4日から開きます。');
    expect(await page.evaluate(()=>globalThis.records)).toEqual([['export.file','会話']]);
    await shot(page,'msg-export-'+width);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  });
}

test('管理者は、お知らせ専用の会話へ書き込め、切り替えられる',async({page})=>{
  await open(page,1366,900,'&chief=1');
  await page.getByRole('button',{name:'全社、お知らせ専用',exact:true}).click();
  await expect(page.locator('.om-composer')).toBeVisible();
  await expect(page.locator('.om-post-note')).toBeHidden();
  await settings(page);
  await page.getByRole('button',{name:'参加者を見る'}).click();
  const dialog=page.getByRole('dialog'),box=dialog.getByRole('checkbox',{name:'お知らせ専用'});
  await expect(box).toBeChecked();
  await shot(page,'msg-posting');
  await box.uncheck();
  await expect(page.getByRole('button',{name:'全社',exact:true})).toHaveCount(1);
});
