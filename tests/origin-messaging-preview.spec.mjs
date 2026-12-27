import {test, expect} from '@playwright/test';

test('a compact mobile composer leaves room to read several recent messages', async ({page}) => {
  await page.setViewportSize({width:375,height:650});
  await page.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:4173'?r.continue():r.abort('blockedbyclient'));
  await page.goto('/test-harness/messaging-preview/index.html');
  await page.getByRole('button',{name:'自分宛てメッセージ',exact:true}).click();
  const body=page.getByRole('textbox',{name:'メッセージ本文'}),timeline=page.getByRole('log');
  for(let index=1;index<=5;index++){
    const text='表示範囲を確認する架空のメッセージ '+index;
    await body.fill(text);
    await page.getByRole('button',{name:'送信',exact:true}).click();
    await expect(timeline.getByText(text,{exact:true})).toBeVisible();
  }
  await body.fill('まだ送信していない下書き');
  const measure=()=>timeline.evaluate(log=>{
    const frame=log.getBoundingClientRect();
    return {height:log.clientHeight,visible:[...log.querySelectorAll('.om-message-body')].filter(bubble=>{
      const box=bubble.getBoundingClientRect();return box.top>=frame.top-1&&box.bottom<=frame.bottom+1;
    }).length};
  });
  const space=await measure();
  console.log('MOBILE_TIMELINE_WITH_DRAFT',JSON.stringify(space));
  expect(space.height).toBeGreaterThanOrEqual(350);
  expect(space.visible).toBeGreaterThanOrEqual(3);
  const search=page.getByRole('searchbox',{name:'読み込んだ履歴を検索'});
  await expect(search).toBeHidden();
  await page.getByRole('button',{name:'検索',exact:true}).click();
  await expect(search).toBeVisible();
  await search.fill('メッセージ 3');
  await expect(timeline.locator('.om-message')).toHaveCount(1);
  await page.getByRole('button',{name:'検索を閉じる',exact:true}).click();
  await expect(timeline.locator('.om-message')).toHaveCount(6);
  await expect(body).toHaveText('まだ送信していない下書き');
});

async function exposeMobileControl(page,name){
  const disclosure=page.getByRole('button',{name,exact:true});
  if(await disclosure.isVisible()&&await disclosure.getAttribute('aria-expanded')==='false')await disclosure.click();
}

// Uses only the isolated fixture and the production-intended view/store modules.
for(const [width,height,theme] of [[1366,900,'light'],[390,844,'light'],[320,740,'dark']]){
  test('messaging preview '+width+' '+theme+' supports work-linked conversation',async({page})=>{
    await page.setViewportSize({width,height});
    await page.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:4173'?r.continue():r.abort('blockedbyclient'));
    const errors=[];page.on('pageerror',e=>errors.push(String(e)));
    await page.goto('/test-harness/messaging-preview/index.html?theme='+theme);
    await expect(page.getByRole('heading',{name:'メッセージ',exact:true})).toBeVisible();
    await page.getByRole('button',{name:'システム課',exact:true}).click();
    const timeline=page.getByLabel('メッセージ履歴');
    await expect(timeline.getByText('外来PC初期設定',{exact:true})).toBeVisible();
    const incoming=timeline.locator('.om-message').filter({hasText:'作業内容を確認しました。追加があれば共有します。'});
    const confirm=incoming.getByRole('button',{name:'確認しました',exact:true});
    await expect(confirm).toBeEnabled();
    await confirm.click();
    await expect(incoming.getByText(/確認済み/)).toBeVisible();
    const outgoing=timeline.locator('.om-message').filter({hasText:'ありがとうございます。明日の設置作業も確認をお願いします。'});
    await expect(outgoing.getByText(/0\s*\/\s*2人\s*(?:未確認|確認済み)/)).toBeVisible();
    await expect(outgoing.getByText('担当者B',{exact:true})).toHaveCount(0);
    await expect(outgoing.getByText('担当者C',{exact:true})).toHaveCount(0);
    await outgoing.getByRole('button',{name:'詳細',exact:true}).click();
    const dialog=page.getByRole('dialog');
    await expect(dialog.getByText('担当者B',{exact:true})).toBeVisible();
    await expect(dialog.getByText('担当者C',{exact:true})).toBeVisible();
    await expect(dialog.getByText('未確認',{exact:true})).toHaveCount(2);
    await dialog.getByRole('button',{name:'閉じる',exact:true}).click();
    const body=page.getByRole('textbox',{name:'メッセージ本文'});
    await body.fill('新しい確認依頼です');
    await exposeMobileControl(page,'入力オプション');
    await page.getByRole('checkbox',{name:'確認依頼',exact:true}).check();
    await page.getByRole('button',{name:'送信',exact:true}).click();
    const fresh=timeline.locator('.om-message').filter({hasText:'新しい確認依頼です'});
    await expect(fresh.getByText(/0\s*\/\s*2人\s*(?:未確認|確認済み)/)).toBeVisible();
    await expect(fresh.getByRole('button',{name:'詳細',exact:true})).toBeVisible();
    await fresh.locator('.om-message-body').click({button:'right'});
    await page.getByRole('group',{name:'メッセージの操作',exact:true}).getByRole('button',{name:'編集',exact:true}).click();
    await body.fill('更新した確認依頼です');
    await page.getByRole('button',{name:'更新',exact:true}).click();
    const edited=timeline.locator('.om-message').filter({hasText:'更新した確認依頼です'});
    await expect(edited.getByText(/0\s*\/\s*2人\s*(?:未確認|確認済み)/)).toBeVisible();
    await edited.getByRole('button',{name:'詳細',exact:true}).click();
    await expect(dialog.getByText('未確認',{exact:true})).toHaveCount(2);
    await dialog.getByRole('button',{name:'閉じる',exact:true}).click();
    await body.fill('確認テスト');
    await body.dispatchEvent('keydown',{key:'Enter',ctrlKey:true,isComposing:true});
    await expect(timeline.getByText('確認テスト',{exact:true})).toHaveCount(0);
    await page.getByRole('button',{name:'送信',exact:true}).click();
    await expect(timeline.getByText('確認テスト',{exact:true})).toBeVisible();
    await exposeMobileControl(page,'入力オプション');
    await page.getByRole('button',{name:'業務リンク挿入',exact:true}).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('checkbox',{name:'PC初期設定手順書',exact:true}).check();
    await page.getByRole('button',{name:'添付する',exact:true}).click();
    await expect(page.getByLabel('会話',{exact:true}).getByText('PC初期設定手順書',{exact:true})).toBeVisible();
    await body.fill('手順書を共有します');
    await page.getByRole('button',{name:'送信',exact:true}).click();
    await expect(timeline.getByText('手順書を共有します',{exact:true})).toBeVisible();
    await page.getByRole('button',{name:'共有データ',exact:true}).click();
    await expect(page.getByRole('heading',{name:'共有データ',exact:true})).toBeVisible();
    await expect(page.locator('.om-shared').getByRole('button',{name:'PC初期設定手順書',exact:true})).toBeVisible();
    await page.getByRole('button',{name:'共有データを閉じる'}).click();
    await exposeMobileControl(page,'入力オプション');
    await expect(page.getByRole('button',{name:'日次報告',exact:true})).toHaveCount(0);
    if(width<680)await page.getByRole('button',{name:'一覧',exact:true}).click();
    await page.getByRole('button',{name:'自分宛てメッセージ',exact:true}).click();
    await exposeMobileControl(page,'入力オプション');
    await expect(page.getByRole('checkbox',{name:'確認依頼',exact:true})).toBeDisabled();
    expect(await page.locator('html').evaluate(e=>e.scrollWidth<=innerWidth)).toBe(true);
    expect(errors).toEqual([]);
  });
}

for(const [width,height,theme] of [[1366,900,'light'],[390,844,'light'],[320,740,'dark']]){
  test('messaging preferences and shared message actions '+width+' '+theme,async({page})=>{
    await page.setViewportSize({width,height});
    await page.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:4173'?r.continue():r.abort('blockedbyclient'));
    const errors=[];page.on('pageerror',e=>errors.push(String(e)));
    await page.goto('/test-harness/messaging-preview/index.html?theme='+theme);
    await expect(page.getByLabel('メッセージの未読件数')).toHaveText('未読 2件');
    const group=page.getByRole('button',{name:'システム課',exact:true});await group.click();
    const incoming=page.locator('.om-message').filter({hasText:'外来PCの設定が完了しました。'});
    const menu=page.getByRole('dialog',{name:'メッセージの操作'});
    await incoming.locator('.om-message-body').click({button:'right'});
    await page.getByRole('group',{name:'メッセージの操作',exact:true}).getByRole('button',{name:'その他',exact:true}).click();
    const like=menu.getByRole('button',{name:'いいね',exact:true});
    await expect(like).toBeEnabled();await like.click();await expect(like).toHaveAttribute('aria-pressed','true');
    await menu.getByRole('button',{name:'ブックマークに追加',exact:true}).click();
    await expect(menu.getByRole('button',{name:'ブックマークを解除',exact:true})).toBeEnabled();
    await menu.getByRole('button',{name:'会話に固定',exact:true}).click();
    await expect(menu.getByRole('button',{name:'固定を解除',exact:true})).toBeEnabled();
    await menu.getByRole('button',{name:'閉じる',exact:true}).click();
    await expect(incoming.getByRole('img',{name:'いいね 1件（自分もリアクション済み）',exact:true})).toBeVisible();
    await incoming.locator('.om-message-body').click({button:'right'});
    await page.getByRole('group',{name:'メッセージの操作',exact:true}).getByRole('button',{name:'その他',exact:true}).click();
    await expect(like).toHaveAttribute('aria-pressed','true');
    await expect(menu.getByRole('button',{name:'固定を解除',exact:true})).toBeEnabled();
    await like.click();await expect(like).toHaveAttribute('aria-pressed','false');
    await menu.getByRole('button',{name:'ブックマークを解除',exact:true}).click();
    await expect(menu.getByRole('button',{name:'ブックマークに追加',exact:true})).toBeEnabled();
    await menu.getByRole('button',{name:'固定を解除',exact:true}).click();
    await expect(menu.getByRole('button',{name:'会話に固定',exact:true})).toBeEnabled();
    await menu.getByRole('button',{name:'閉じる',exact:true}).click();
    await expect(incoming.getByRole('group',{name:'リアクション',exact:true})).toBeHidden();
    const settings=page.getByRole('dialog',{name:'会話設定'});
    const openSettings=async()=>{await exposeMobileControl(page,'検索');await page.getByRole('button',{name:'会話設定',exact:true}).click();};
    const closeSettings=()=>settings.getByRole('button',{name:'閉じる',exact:true}).click();
    const back=async()=>{if(width<=760)await page.getByRole('button',{name:'一覧',exact:true}).click();};
    await openSettings();
    for(const label of ['お気に入り','通知をミュート','会話を固定']){
      const control=settings.getByRole('checkbox',{name:label,exact:true});
      await expect(control).toBeEnabled();await control.check();await expect(control).toBeEnabled();await expect(control).toBeChecked();
    }
    await closeSettings();await back();
    await page.getByRole('button',{name:'お気に入り',exact:true}).click();await expect(group).toBeVisible();
    await group.click();await openSettings();
    await expect(settings.getByRole('checkbox',{name:'通知をミュート',exact:true})).toBeChecked();
    const archive=settings.getByRole('checkbox',{name:'アーカイブ',exact:true});
    await archive.check();await expect(archive).toBeEnabled();await closeSettings();await back();
    await expect(group).toHaveCount(0);await page.getByRole('button',{name:'アーカイブ',exact:true}).click();await expect(group).toBeVisible();
    await group.click();await openSettings();await expect(archive).toBeChecked();
    await archive.uncheck();await expect(archive).toBeEnabled();await closeSettings();await back();
    await page.getByRole('button',{name:'すべて',exact:true}).click();await expect(group).toBeVisible();
    await page.getByRole('button',{name:'院内PC更新プロジェクト',exact:true}).click();
    await page.locator('.om-message').filter({hasText:'更新計画を確認してください。'}).locator('.om-message-body').click({button:'right'});
    await page.getByRole('group',{name:'メッセージの操作',exact:true}).getByRole('button',{name:'その他',exact:true}).click();
    await expect(menu.getByRole('button',{name:'会話に固定',exact:true})).toHaveCount(0);
    await expect(menu.getByText('共有固定は管理者が変更できます。',{exact:true})).toBeVisible();
    await menu.getByRole('button',{name:'閉じる',exact:true}).click();
    expect(await page.locator('html').evaluate(e=>e.scrollWidth<=innerWidth)).toBe(true);
    expect(errors).toEqual([]);
  });
}

test('messaging invitation and file controls keep unknown unread totals and attachment retries explicit',async({page})=>{
  await page.setViewportSize({width:1366,height:900});
  await page.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:4173'?r.continue():r.abort('blockedbyclient'));
  const errors=[];page.on('pageerror',e=>errors.push(String(e)));
  await page.goto('/test-harness/messaging-preview/index.html?liveControls=1');
  await expect(page.getByLabel('メッセージの未読件数')).toContainText('取得済みの未読');
  const invite=page.getByRole('region',{name:'グループ招待'});
  await expect(invite.getByText('新規プロジェクト',{exact:true})).toBeVisible();
  await invite.getByRole('button',{name:'承諾',exact:true}).click();
  await expect(invite).toBeHidden();
  await expect(page.getByRole('button',{name:'新規プロジェクト',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'システム課',exact:true}).click();
  const composer=page.getByLabel('会話',{exact:true});
  await expect(composer.getByRole('button',{name:'ファイルを添付',exact:true})).toBeEnabled();
  await page.locator('.om-file-input').setInputFiles({name:'報告.txt',mimeType:'text/plain',buffer:Buffer.from('synthetic report')});
  await expect(composer.getByText('報告.txt',{exact:true})).toBeVisible();
  await composer.getByRole('button',{name:'送信',exact:true}).click();
  const message=page.getByLabel('メッセージ履歴').locator('.om-message').filter({hasText:'添付ファイル 1 をダウンロード'});
  await expect(message).toHaveCount(1);
  await message.getByRole('button',{name:'添付ファイル 1 をダウンロード',exact:true}).click({button:'right'});
  await page.getByRole('group',{name:'メッセージの操作',exact:true}).getByRole('button',{name:'編集',exact:true}).click();
  await expect(composer.getByText('添付ファイル 1件を維持',{exact:true})).toBeVisible();
  await composer.getByRole('textbox',{name:'メッセージ本文'}).fill('添付の説明');
  await composer.getByRole('button',{name:'更新',exact:true}).click();
  await expect(message.getByText('添付の説明',{exact:true})).toBeVisible();
  const download=page.waitForEvent('download');
  await message.getByRole('button',{name:'添付ファイル 1 をダウンロード'}).click();
  expect((await download).suggestedFilename()).toBe('報告.txt');
  expect(errors).toEqual([]);
});

test('selected images are prepared once, failures never send the original, and originals need an explicit choice',async({page})=>{
  await page.setViewportSize({width:1366,height:900});
  await page.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:4173'?r.continue():r.abort('blockedbyclient'));
  const errors=[];page.on('pageerror',e=>errors.push(String(e)));
  await page.goto('/test-harness/messaging-preview/index.html?liveControls=1');
  await page.getByRole('button',{name:'システム課',exact:true}).click();
  const composer=page.getByLabel('会話',{exact:true}),input=page.locator('.om-file-input');
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC','base64');
  await input.setInputFiles({name:'photo.png',mimeType:'image/png',buffer:png});
  await expect(composer.getByText('photo.png',{exact:true})).toBeVisible();
  await composer.getByRole('button',{name:'解除',exact:true}).click();
  await input.setInputFiles({name:'broken.png',mimeType:'image/png',buffer:Buffer.from('not an image')});
  await expect(page.getByText('画像を準備できませんでした',{exact:false})).toBeVisible();
  await expect(composer.getByText('broken.png',{exact:true})).toHaveCount(0);
  const original=composer.getByLabel('原本のまま送る');
  await expect(page.getByText('位置情報などのメタデータが残る場合があります')).toBeHidden();
  await original.check();
  await expect(page.getByText('位置情報などのメタデータが残る場合があります')).toBeVisible();
  await input.setInputFiles({name:'raw.png',mimeType:'image/png',buffer:png});
  await expect(composer.getByText('raw.png',{exact:true})).toBeVisible();
  await composer.getByRole('button',{name:'送信',exact:true}).click();
  await expect(page.getByLabel('メッセージ履歴').locator('.om-message').filter({hasText:'添付ファイル 1 をダウンロード'})).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('capacity is fetched only on demand, cached, compact, and warns before attaching',async({page})=>{
  await page.setViewportSize({width:1366,height:900});
  await page.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:4173'?r.continue():r.abort('blockedbyclient'));
  const errors=[];page.on('pageerror',e=>errors.push(String(e)));
  await page.goto('/test-harness/messaging-preview/index.html?liveControls=1');
  await page.getByRole('button',{name:'システム課',exact:true}).click();
  await page.waitForTimeout(500);
  expect(await page.evaluate(()=>globalThis.__usageReads)).toBe(0);
  await page.getByLabel('会話',{exact:true}).getByRole('button',{name:'ファイルを添付',exact:true}).click();
  await expect(page.getByText('保存容量が少なくなっています',{exact:false})).toBeVisible();
  await page.getByRole('button',{name:'共有データ',exact:true}).click();
  const usage=page.locator('.om-usage');
  await expect(usage).toContainText('全体 650MB/800MB');
  await expect(usage).toContainText('本人 3.0MB');
  await expect(usage).toContainText('本日 1.0MB/20.0MB');
  await expect(usage).toContainText('残りが少なくなっています');
  expect(await page.evaluate(()=>globalThis.__usageReads)).toBe(1);
  expect(errors).toEqual([]);
});

test('image preparation stays consistent across conversation switches, draft return, upload failure retry and revoked sessions',async({page})=>{
  await page.setViewportSize({width:1366,height:900});
  await page.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:4173'?r.continue():r.abort('blockedbyclient'));
  const errors=[];page.on('pageerror',e=>errors.push(String(e)));
  await page.addInitScript(()=>{const original=globalThis.createImageBitmap.bind(globalThis);globalThis.__holdImages=false;globalThis.createImageBitmap=async(...args)=>{if(globalThis.__holdImages)await new Promise(resolve=>{globalThis.__releaseImages=resolve;});return original(...args);};});
  await page.goto('/test-harness/messaging-preview/index.html?liveControls=1');
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC','base64');
  const composer=page.getByLabel('会話',{exact:true}),input=page.locator('.om-file-input');
  const team=()=>page.getByRole('button',{name:'システム課',exact:true}).click();
  const self=()=>page.getByRole('button',{name:'自分宛てメッセージ',exact:true}).click();
  // 1) Switching conversation while an image is being prepared never attaches it anywhere.
  await team();await page.evaluate(()=>{globalThis.__holdImages=true;});
  await input.setInputFiles({name:'photo.png',mimeType:'image/png',buffer:png});
  await expect(page.getByText('画像を準備しています…',{exact:true})).toBeVisible();
  await expect(composer.getByRole('button',{name:'送信',exact:true})).toBeDisabled();
  await page.waitForFunction(()=>typeof globalThis.__releaseImages==='function');
  await self();await page.evaluate(()=>{globalThis.__holdImages=false;globalThis.__releaseImages();globalThis.__releaseImages=null;});
  await expect(composer.getByText('photo.png',{exact:true})).toHaveCount(0);
  await team();await expect(composer.getByText('photo.png',{exact:true})).toHaveCount(0);
  // 2) A prepared image stays in the draft when leaving and returning.
  await input.setInputFiles({name:'photo.png',mimeType:'image/png',buffer:png});
  await expect(composer.getByText('photo.png',{exact:true})).toBeVisible();
  await self();await team();
  await expect(composer.getByText('photo.png',{exact:true})).toBeVisible();
  // 3) An upload failure is retried with the identical prepared bytes and one message.
  await page.evaluate(()=>{globalThis.__failUploads=1;globalThis.__uploads=[];});
  await composer.getByRole('button',{name:'送信',exact:true}).click();
  await expect(page.getByText('添付を保存できません',{exact:false})).toBeVisible();
  await composer.getByRole('button',{name:'送信',exact:true}).click();
  await expect(page.getByLabel('メッセージ履歴').locator('.om-message').filter({hasText:'添付ファイル 1 をダウンロード'})).toHaveCount(1);
  const uploads=await page.evaluate(()=>globalThis.__uploads);
  expect(uploads).toHaveLength(2);
  expect(uploads[1].requestId).toBe(uploads[0].requestId);
  expect(uploads[1].bytes).toEqual(uploads[0].bytes);
  expect(Buffer.from(uploads[0].bytes).equals(png)).toBe(false);
  // 4) Losing authorization during preparation discards the result.
  await page.evaluate(()=>{globalThis.__holdImages=true;});
  await input.setInputFiles({name:'late.png',mimeType:'image/png',buffer:png});
  await page.waitForFunction(()=>typeof globalThis.__releaseImages==='function');
  await page.evaluate(async()=>{await globalThis.__previewSession.setContext(null);globalThis.__holdImages=false;globalThis.__releaseImages();});
  await page.evaluate(()=>globalThis.__previewSession.setContext(globalThis.__previewContext));
  await team();
  await expect(composer.getByText('late.png',{exact:true})).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('the original choice covers one attach action only and never carries to the next attachment or conversation',async({page})=>{
  await page.setViewportSize({width:1366,height:900});
  await page.route('**/*',r=>new URL(r.request().url()).origin===(process.env.WB_TEST_ORIGIN||'http://127.0.0.1:4173')?r.continue():r.abort('blockedbyclient'));
  const errors=[];page.on('pageerror',e=>errors.push(String(e)));
  await page.goto('/test-harness/messaging-preview/index.html?liveControls=1');
  // A PNG carrying a text metadata chunk: kept only when sent as the original.
  const base=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC','base64');
  const {crc32}=await import('node:zlib');
  const data=Buffer.from('Comment\0synthetic-metadata','latin1'),type=Buffer.from('tEXt');
  const chunk=Buffer.concat([Buffer.alloc(4),type,data,Buffer.alloc(4)]);chunk.writeUInt32BE(data.length,0);chunk.writeUInt32BE(crc32(Buffer.concat([type,data]))>>>0,8+data.length);
  const png=Buffer.concat([base.subarray(0,33),chunk,base.subarray(33)]);
  const composer=page.getByLabel('会話',{exact:true}),input=page.locator('.om-file-input'),original=composer.getByLabel('原本のまま送る');
  const has=bytes=>Buffer.from(bytes).includes('synthetic-metadata');
  await page.getByRole('button',{name:'システム課',exact:true}).click();
  await page.evaluate(()=>{globalThis.__uploads=[];});
  await original.check();
  await input.setInputFiles({name:'raw.png',mimeType:'image/png',buffer:png});
  await expect(composer.getByText('raw.png',{exact:true})).toBeVisible();
  // The choice is consumed by that attach action.
  await expect(original).not.toBeChecked();
  await expect(page.getByText('位置情報などのメタデータが残る場合があります')).toBeHidden();
  await input.setInputFiles({name:'next.png',mimeType:'image/png',buffer:png});
  await expect(composer.getByText('next.png',{exact:true})).toBeVisible();
  await composer.getByRole('button',{name:'送信',exact:true}).click();
  await expect.poll(()=>page.evaluate(()=>(globalThis.__uploads||[]).length)).toBe(2);
  const uploads=await page.evaluate(()=>globalThis.__uploads);
  expect(has(uploads.find(u=>u.filename==='raw.png').bytes)).toBe(true);
  expect(has(uploads.find(u=>u.filename==='next.png').bytes)).toBe(false);
  // Checking it and switching conversation clears it too.
  await original.check();
  await page.getByRole('button',{name:'自分宛てメッセージ',exact:true}).click();
  await expect(original).not.toBeChecked();
  expect(errors).toEqual([]);
});

test('confirmation counts update without opening details or reloading history',async({page})=>{
  test.setTimeout(60000);
  await page.setViewportSize({width:1366,height:900});
  await page.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:4173'?r.continue():r.abort('blockedbyclient'));
  await page.goto('/test-harness/messaging-preview/index.html?confirmationControls=1');
  await page.getByRole('button',{name:'システム課',exact:true}).click();
  const request=page.getByRole('log').locator('.om-message').filter({hasText:'ありがとうございます。明日の設置作業も確認をお願いします。'});
  const summary=request.locator('.om-confirm-summary');
  await expect(summary).toHaveText('0 / 2人 未確認');
  await page.evaluate(()=>window.__previewConfirmation.setCount(1));
  await expect(summary).toHaveText('1 / 2人 確認済み',{timeout:18000});
  await page.evaluate(()=>window.__previewConfirmation.setCount(2));
  await expect(summary).toHaveText('2 / 2人 確認済み',{timeout:18000});
  await expect(request.getByText('担当者B',{exact:true})).toHaveCount(0);
  await request.getByRole('button',{name:'詳細',exact:true}).click();
  await expect(page.getByRole('dialog',{name:'確認状況'}).getByText('確認済み',{exact:true})).toHaveCount(2);
});

for(const [width,height] of [[1366,900],[320,740]]){
  test('business reference picker preserves selection across search and type filters at '+width+'px',async({page})=>{
    await page.setViewportSize({width,height});
    await page.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:4173'?r.continue():r.abort('blockedbyclient'));
    await page.goto('/test-harness/messaging-preview/index.html');
    await page.getByRole('button',{name:'システム課',exact:true}).click();
    const body=page.getByRole('textbox',{name:'メッセージ本文'});
    await body.fill('更新のない業務も含めて報告します。');
    await exposeMobileControl(page,'入力オプション');
    await page.getByRole('button',{name:/^(業務を添付|業務リンク挿入)$/}).click();
    const picker=page.getByRole('dialog');
    // 最初は未完了だけを表示し、完了したものは切り替えて選ぶ。
    await expect(picker.getByRole('checkbox',{name:'外来PC初期設定',exact:true})).toHaveCount(0);
    await picker.getByRole('button',{name:/^全表示/}).click();
    await expect(picker.getByRole('checkbox',{name:'外来PC初期設定',exact:true})).toBeVisible();
    await picker.getByRole('tab',{name:'タスク',exact:true}).click();
    await picker.getByLabel('状態',{exact:true}).selectOption({label:'完了'});
    await expect(picker.getByRole('checkbox',{name:'外来PC初期設定',exact:true})).toBeVisible();
    await expect(picker.getByRole('checkbox',{name:'ネットワーク障害調査',exact:true})).toHaveCount(0);
    await picker.getByRole('checkbox',{name:'外来PC初期設定',exact:true}).check();
    await picker.getByRole('tab',{name:'業務メモ',exact:true}).click();
    await picker.getByRole('checkbox',{name:'PC初期設定手順書',exact:true}).check();
    const selected=picker.getByRole('list',{name:'選択済みの業務データ'});
    await expect(selected.getByRole('listitem')).toHaveCount(2);
    await picker.getByRole('button',{name:'PC初期設定手順書を上へ',exact:true}).click();
    await expect(selected.getByRole('listitem').first()).toContainText('PC初期設定手順書');
    await picker.getByRole('tab',{name:'タスク',exact:true}).click();
    await picker.getByRole('searchbox',{name:'業務データを検索'}).fill('外来PC');
    await expect(picker.getByRole('checkbox',{name:'外来PC初期設定',exact:true})).toBeChecked();
    await expect(selected.getByRole('listitem')).toHaveCount(2);
    expect(await picker.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
    await picker.getByRole('button',{name:'取消',exact:true}).click();
    await expect(body).toHaveText('更新のない業務も含めて報告します。');
    await expect(page.getByRole('dialog')).toBeHidden();
  });
}

for(const [width,height,theme] of [[1366,900,'light'],[320,740,'dark']]){
  test('stored inline business links render in text, open the exact record and preserve legacy attachments '+width,async({page})=>{
    await page.setViewportSize({width,height});
    await page.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:4173'?r.continue():r.abort('blockedbyclient'));
    await page.goto('/test-harness/messaging-preview/index.html?inlineLinks=1&theme='+theme);
    await page.getByRole('button',{name:'システム課',exact:true}).click();
    const timeline=page.getByRole('log');
    const message=timeline.locator('.om-message').filter({has:page.locator('.om-message-text').filter({hasText:'電話対応も実施しました。'})});
    const paragraph=message.locator('.om-message-text');
    const task=paragraph.getByRole('button',{name:'外来PC初期設定',exact:true});
    const memo=paragraph.getByRole('button',{name:'PC初期設定手順書',exact:true});
    await expect(task).toBeEnabled();
    await expect(memo).toBeEnabled();
    await expect(paragraph).toContainText('業務報告：外来PC初期設定は完了しました。');
    await expect(paragraph).toContainText('参照できない業務データ');
    await expect(paragraph).not.toContainText('missing-record');
    await expect(paragraph).not.toContainText('業務リンク形式:1');
    await expect(message.locator('.om-reference')).toHaveCount(1);
    await expect(message.locator('.om-reference').getByText('外来PC設置作業',{exact:true})).toBeVisible();
    expect(await task.evaluate(el=>getComputedStyle(el).fontSize===getComputedStyle(el.parentElement).fontSize)).toBe(true);
    await task.click();
    const detail=page.locator('.preview-detail');
    await expect(detail.getByRole('heading',{name:'外来PC初期設定',exact:true})).toBeVisible();
    await detail.getByRole('button',{name:'会話に戻る'}).click();
    await expect(detail).toBeHidden();
    await memo.click();
    await expect(detail.getByRole('heading',{name:'PC初期設定手順書',exact:true})).toBeVisible();
    await detail.getByRole('button',{name:'会話に戻る'}).click();
    await expect(timeline.locator('.om-quote')).toContainText('業務報告：［業務リンク］は完了しました。');
    await expect(timeline.locator('.om-quote')).not.toContainText('task1');
    await expect(timeline.locator('.om-message').filter({hasText:'外来PCの設定が完了しました。'}).locator('.om-reference')).toHaveCount(1);
    expect(await page.locator('html').evaluate(el=>el.scrollWidth<=innerWidth+1)).toBe(true);
  });
}


// Check the actual composer/store/resolver path, not only the codec.
for(const [width,height] of [[1366,900],[320,740]]){
  test('inline composer inserts at the selected position, retains draft, edits and sends '+width,async({page})=>{
    await page.setViewportSize({width,height});
    await page.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:4173'?r.continue():r.abort('blockedbyclient'));
    await page.goto('/test-harness/messaging-preview/index.html');
    await page.getByRole('button',{name:'システム課',exact:true}).click();
    const body=page.getByRole('textbox',{name:'メッセージ本文'});
    const report='1.  完了しました。\n2. 電話対応を実施しました。';
    await body.fill(report);
    await body.evaluate(e=>{
      e.focus();
      if(e instanceof HTMLTextAreaElement){e.setSelectionRange(3,3);return;}
      const s=e.getRootNode().getSelection?.()||e.ownerDocument.getSelection();
      s.setBaseAndExtent(e.firstChild,3,e.firstChild,3);
    });
    await exposeMobileControl(page,'入力オプション');
    await page.getByRole('button',{name:'業務リンク挿入',exact:true}).click();
    const picker=page.getByRole('dialog');
    await picker.getByRole('button',{name:/^全表示/}).click();
    await picker.getByRole('checkbox',{name:'外来PC初期設定',exact:true}).check();
    await picker.getByRole('checkbox',{name:'PC初期設定手順書',exact:true}).check();
    await picker.getByRole('button',{name:'本文に挿入',exact:true}).click();
    await expect(picker).toBeHidden();
    await expect(body).toContainText('1. 外来PC初期設定、PC初期設定手順書 完了しました。');
    await expect(body).toContainText('2. 電話対応を実施しました。');
    await expect(body.locator('[contenteditable=false]')).toHaveCount(2);
    await expect(body).not.toContainText('業務リンク形式:1');
    await page.keyboard.insertText('について');
    await expect(body).toContainText('PC初期設定手順書について 完了しました。');
    await page.keyboard.press('Control+z');
    await expect(body).not.toContainText('について');
    await page.keyboard.press('Control+Shift+z');
    await expect(body).toContainText('PC初期設定手順書について');
    if(width<680)await page.getByRole('button',{name:'一覧',exact:true}).click();
    await page.getByRole('button',{name:'自分宛てメッセージ',exact:true}).click();
    await expect(body).toHaveText('');
    if(width<680)await page.getByRole('button',{name:'一覧',exact:true}).click();
    await page.getByRole('button',{name:'システム課',exact:true}).click();
    await expect(body).toContainText('PC初期設定手順書について');
    await expect(body.locator('[contenteditable=false]')).toHaveCount(2);
    await page.getByRole('button',{name:'送信',exact:true}).click();
    const timeline=page.getByRole('log');
    const sent=timeline.locator('.om-message').filter({has:page.locator('.om-message-text').filter({hasText:'2. 電話対応を実施しました。'})});
    await expect(sent.locator('.om-message-text').getByRole('button',{name:'外来PC初期設定',exact:true})).toBeEnabled();
    await expect(sent.locator('.om-message-text').getByRole('button',{name:'PC初期設定手順書',exact:true})).toBeEnabled();
    await expect(sent.locator('.om-reference')).toHaveCount(0);
    await expect(body).toHaveText('');
    await sent.locator('.om-message-body').click({button:'right'});
    await page.getByRole('group',{name:'メッセージの操作',exact:true}).getByRole('button',{name:'編集',exact:true}).click();
    await expect(body.locator('[contenteditable=false]')).toHaveCount(2);
    await body.evaluate(e=>{
      e.focus();const atom=e.querySelector('[contenteditable=false]'),i=[...e.childNodes].indexOf(atom);
      const s=e.getRootNode().getSelection?.()||e.ownerDocument.getSelection();
      s.setBaseAndExtent(e,i,e,i+1);
    });
    await page.keyboard.press('Backspace');
    await expect(body.locator('[contenteditable=false]')).toHaveCount(1);
    await page.getByRole('button',{name:'更新',exact:true}).click();
    await expect(sent.locator('.om-message-text').getByRole('button',{name:'外来PC初期設定',exact:true})).toHaveCount(0);
    await expect(sent.locator('.om-message-text').getByRole('button',{name:'PC初期設定手順書',exact:true})).toBeEnabled();
    await expect(sent.locator('.om-message-text')).toContainText('電話対応を実施しました。');
  });
}

test('inline composer treats pasted markup and typed marker strings as plain text',async({page})=>{
  await page.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:4173'?r.continue():r.abort('blockedbyclient'));
  await page.goto('/test-harness/messaging-preview/index.html');
  await page.getByRole('button',{name:'システム課',exact:true}).click();
  const body=page.getByRole('textbox',{name:'メッセージ本文'});
  await body.fill('貼付検査：');
  await body.evaluate(e=>{
    const data=new DataTransfer();data.setData('text/plain','<b>literal</b>');data.setData('text/html','<img src=x onerror=alert(1)>');
    e.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
  });
  await expect(body).toContainText('<b>literal</b>');
  await expect(body.locator('b,img')).toHaveCount(0);
  await page.getByRole('button',{name:'送信',exact:true}).click();
  await expect(page.getByRole('log').getByText('貼付検査：<b>literal</b>',{exact:true})).toBeVisible();
});


for(const [width,height] of [[1366,900],[320,740]]){
  test('manual inline link insertion preserves the free draft, attachment and confirmation request '+width,async({page})=>{
    await page.setViewportSize({width,height});
    await page.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:4173'?r.continue():r.abort('blockedbyclient'));
    await page.goto('/test-harness/messaging-preview/index.html?referenceControls=1');
    await page.getByRole('button',{name:'システム課',exact:true}).click();
    const body=page.getByRole('textbox',{name:'メッセージ本文'});
    await body.fill('電話対応を実施。既存の下書きです。');
    await exposeMobileControl(page,'入力オプション');
    await page.getByRole('checkbox',{name:'確認依頼',exact:true}).check();
    await page.getByRole('button',{name:'業務リンク挿入',exact:true}).click();
    await page.getByRole('dialog').getByRole('checkbox',{name:'PC初期設定手順書',exact:true}).check();
    await page.getByRole('dialog').getByRole('button',{name:'添付する',exact:true}).click();
    await expect(page.locator('.om-compose-context').getByText('PC初期設定手順書',{exact:true})).toBeVisible();
    await exposeMobileControl(page,'入力オプション');
    // End moves to the end of a visual line, not the entire draft on narrow screens.
    await body.press('Control+End');
    await expect.poll(()=>body.evaluate(e=>{
      const selection=e.getRootNode().getSelection?.()||e.ownerDocument.getSelection();
      if(!selection?.isCollapsed||!e.contains(selection.anchorNode))return null;
      const rest=e.ownerDocument.createRange();rest.selectNodeContents(e);rest.setStart(selection.anchorNode,selection.anchorOffset);
      return rest.toString();
    })).toBe('');
    await body.press('Enter');
    await page.keyboard.insertText('追加の自由記述です。');
    await expect(body).toHaveText('電話対応を実施。既存の下書きです。\n追加の自由記述です。');
    await page.getByRole('button',{name:'業務リンク挿入',exact:true}).click();
    const dialog=page.getByRole('dialog');
    await dialog.getByRole('checkbox',{name:'ネットワーク障害調査',exact:true}).check();
    await dialog.getByRole('checkbox',{name:'外来PC設置作業',exact:true}).check();
    await dialog.getByRole('button',{name:'本文に挿入',exact:true}).click();
    await expect(dialog).toBeHidden();
    await expect(body).toContainText('電話対応を実施。既存の下書きです。');
    await expect(body).toContainText('追加の自由記述です。');
    await expect(body.locator('[contenteditable=false]').getByText('ネットワーク障害調査',{exact:true})).toBeVisible();
    await expect(body.locator('[contenteditable=false]').getByText('外来PC設置作業',{exact:true})).toBeVisible();
    await expect(page.locator('.om-compose-context').getByText('PC初期設定手順書',{exact:true})).toBeVisible();
    await exposeMobileControl(page,'入力オプション');
    await expect(page.getByRole('checkbox',{name:'確認依頼',exact:true})).toBeChecked();
    const sent=page.getByRole('log').locator('.om-message').filter({has:page.locator('.om-message-text').filter({hasText:'追加の自由記述です。'})});
    await expect(sent).toHaveCount(0);
    await page.getByRole('button',{name:'送信',exact:true}).click();
    await expect(sent.locator('.om-message-text').getByRole('button',{name:'ネットワーク障害調査',exact:true})).toBeEnabled();
    await expect(sent.locator('.om-reference').getByText('PC初期設定手順書',{exact:true})).toBeVisible();
  });
}

test('large business picker exposes every result and preserves selected records across owner filters',async({page})=>{
  await page.setViewportSize({width:320,height:740});
  await page.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:4173'?r.continue():r.abort('blockedbyclient'));
  await page.goto('/test-harness/messaging-preview/index.html?largePicker=1');
  await page.getByRole('button',{name:'システム課',exact:true}).click();
  await exposeMobileControl(page,'入力オプション');
  await page.getByRole('button',{name:'業務リンク挿入',exact:true}).click();
  const picker=page.getByRole('dialog');
  await picker.getByRole('tab',{name:'タスク',exact:true}).click();
  // 大量候補は完了済みなので、未完了だけの初期表示から切り替える。
  await picker.getByRole('button',{name:/^全表示/}).click();
  await picker.getByRole('searchbox',{name:'業務データを検索'}).fill('大量候補');
  await picker.getByRole('combobox',{name:'並び替え',exact:true}).selectOption({label:'件名順'});
  const results=picker.getByRole('tabpanel');
  await expect(results.getByRole('checkbox')).toHaveCount(60);
  await results.getByRole('checkbox',{name:'大量候補001',exact:true}).check();
  await picker.getByRole('button',{name:/さらに表示/}).click();
  await expect(results.getByRole('checkbox')).toHaveCount(120);
  await picker.getByRole('button',{name:/さらに表示/}).click();
  await expect(results.getByRole('checkbox')).toHaveCount(125);
  await results.getByRole('checkbox',{name:'大量候補125',exact:true}).check();
  const owner=picker.getByRole('combobox',{name:'担当者・更新者',exact:true});
  await owner.selectOption({label:'自分以外'});
  await expect(results.getByRole('checkbox',{name:'大量候補002',exact:true})).toBeVisible();
  await expect(results.getByRole('checkbox',{name:'大量候補001',exact:true})).toHaveCount(0);
  await expect(results.getByRole('checkbox',{name:'大量候補125',exact:true})).toHaveCount(0);
  await expect(picker.getByRole('list',{name:'選択済みの業務データ'}).getByRole('listitem')).toHaveCount(2);
  await owner.selectOption({label:'担当者・更新者なし'});
  await expect(results.getByRole('checkbox')).toHaveCount(1);
  await expect(results.getByRole('checkbox',{name:'大量候補125',exact:true})).toBeChecked();
  await picker.getByRole('button',{name:'本文に挿入',exact:true}).click();
  await expect(picker).toBeHidden();
  await expect(page.getByRole('textbox',{name:'メッセージ本文'})).toHaveText('大量候補001、大量候補125');
});

test('revoked picker record is removed from choices and selection without modifying the existing draft',async({page})=>{
  await page.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:4173'?r.continue():r.abort('blockedbyclient'));
  await page.goto('/test-harness/messaging-preview/index.html?referenceControls=1');
  await page.getByRole('button',{name:'システム課',exact:true}).click();
  const body=page.getByRole('textbox',{name:'メッセージ本文'});
  await body.fill('維持する下書き');
  await page.getByRole('button',{name:'業務リンク挿入',exact:true}).click();
  const picker=page.getByRole('dialog');
  await picker.getByRole('checkbox',{name:'ネットワーク障害調査',exact:true}).check();
  await picker.getByRole('checkbox',{name:'PC初期設定手順書',exact:true}).check();
  await page.evaluate(()=>globalThis.__previewReferences.deny('task','task2'));
  await picker.getByRole('button',{name:'本文に挿入',exact:true}).click();
  await expect(picker).toBeVisible();
  await expect(picker.getByText(/参照できない業務データ/)).toBeVisible();
  await expect(picker.getByText('ネットワーク障害調査',{exact:true})).toHaveCount(0);
  await expect(picker.getByRole('checkbox',{name:'ネットワーク障害調査',exact:true})).toHaveCount(0);
  await expect(picker.getByRole('list',{name:'選択済みの業務データ'}).getByRole('listitem')).toHaveCount(1);
  await expect(body).toHaveText('維持する下書き');
  await picker.getByRole('button',{name:'本文に挿入',exact:true}).click();
  await expect(picker).toBeHidden();
  await expect(body).toContainText('維持する下書き');
  await expect(body.locator('[contenteditable=false]')).toHaveText('PC初期設定手順書');
});

test('revoked received inline reference cannot open a detail or retain its title after activation',async({page})=>{
  await page.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:4173'?r.continue():r.abort('blockedbyclient'));
  await page.goto('/test-harness/messaging-preview/index.html?inlineLinks=1&referenceControls=1');
  await page.getByRole('button',{name:'システム課',exact:true}).click();
  const message=page.getByRole('log').locator('.om-message-text').filter({hasText:'電話対応も実施しました。'});
  const link=message.getByRole('button',{name:'外来PC初期設定',exact:true});
  await expect(link).toBeEnabled();
  await page.evaluate(()=>globalThis.__previewReferences.deny('task','task1'));
  await link.click();
  await expect(page.locator('.preview-detail')).toBeHidden();
  await expect(link).toHaveCount(0);
  await expect(message.getByRole('button',{name:'参照できない業務データ',exact:true})).toHaveCount(2);
});


test('daily report generator is retired while historical inline reports and manual business links remain available',async({page})=>{
  await page.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:4173'?r.continue():r.abort('blockedbyclient'));
  await page.goto('/test-harness/messaging-preview/index.html?inlineLinks=1');
  await page.getByRole('button',{name:'システム課',exact:true}).click();
  await expect(page.getByRole('button',{name:'日次報告',exact:true})).toHaveCount(0);
  const message=page.getByRole('log').locator('.om-message-text').filter({hasText:'電話対応も実施しました。'});
  await expect(message.getByRole('button',{name:'外来PC初期設定',exact:true})).toBeEnabled();
  await expect(message).toContainText('電話対応も実施しました。');
  const body=page.getByRole('textbox',{name:'メッセージ本文'});
  await body.fill('自由記述の報告：');
  await page.getByRole('button',{name:'業務リンク挿入',exact:true}).click();
  await page.getByRole('dialog').getByRole('checkbox',{name:'PC初期設定手順書',exact:true}).check();
  await page.getByRole('dialog').getByRole('button',{name:'本文に挿入',exact:true}).click();
  await expect(body).toHaveText('自由記述の報告：PC初期設定手順書');
});

for(const [width,height,theme] of [[1366,900,'light'],[320,740,'dark']]){
  test('stored rich messages project only validated styles and preserve authorized links '+width,async({page})=>{
    await page.setViewportSize({width,height});
    await page.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:4173'?r.continue():r.abort('blockedbyclient'));
    await page.goto('/test-harness/messaging-preview/index.html?richFormatting=1&theme='+theme);
    await page.getByRole('button',{name:'システム課',exact:true}).click();
    const timeline=page.getByRole('log'), paragraph=timeline.locator('.om-message-text').filter({hasText:'通常文：'});
    const emphasis=paragraph.getByText('強調書式',{exact:true}), normal=paragraph.getByText('通常に戻る。',{exact:false});
    await expect(emphasis).toBeVisible();
    await expect(emphasis).toHaveCSS('font-weight','700');
    await expect(emphasis).toHaveCSS('font-style','italic');
    await expect(emphasis).toHaveCSS('text-decoration-line','underline');
    expect(await emphasis.evaluate(e=>parseFloat(getComputedStyle(e).fontSize)>parseFloat(getComputedStyle(e.parentElement).fontSize))).toBe(true);
    await expect(paragraph.getByText('取消書式',{exact:true})).toHaveCSS('text-decoration-line','line-through');
    await expect(normal).not.toHaveCSS('font-style','italic');
    await expect(paragraph.getByRole('button',{name:'外来PC初期設定',exact:true})).toBeEnabled();
    await expect(paragraph).not.toContainText('書式:');
    const unsafe=timeline.locator('.om-message-text').filter({hasText:'安全な強調'});
    await expect(unsafe).toContainText('<img src=x onerror=alert(1)>');
    await expect(unsafe.locator('img')).toHaveCount(0);
    await expect(unsafe).not.toContainText('書式:');
  });
}

test('keyboard formatting keeps selection, history and sent text runs intact',async({page})=>{
  await page.setViewportSize({width:1366,height:900});
  await page.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:4173'?r.continue():r.abort('blockedbyclient'));
  await page.goto('/test-harness/messaging-preview/index.html');
  await page.getByRole('button',{name:'システム課',exact:true}).click();
  const body=page.getByRole('textbox',{name:'メッセージ本文'});
  await body.fill('ABCDEF');
  await body.evaluate(e=>{
    e.focus();const s=e.getRootNode().getSelection?.()||e.ownerDocument.getSelection();
    s.setBaseAndExtent(e.firstChild,1,e.firstChild,3);
  });
  await page.keyboard.press('Control+b');
  await expect(body.getByText('BC',{exact:true})).toHaveCSS('font-weight','700');
  expect(await body.evaluate(e=>(e.getRootNode().getSelection?.()||e.ownerDocument.getSelection()).toString())).toBe('BC');
  await page.keyboard.press('Control+i');
  await expect(body.getByText('BC',{exact:true})).toHaveCSS('font-style','italic');
  await page.keyboard.press('Control+z');
  await expect(body.getByText('BC',{exact:true})).toHaveCSS('font-style','normal');
  await page.keyboard.press('Control+Shift+z');
  await expect(body.getByText('BC',{exact:true})).toHaveCSS('font-style','italic');
  await page.keyboard.insertText('XY');
  await expect(body).toHaveText('AXYDEF');
  await expect(body.getByText('XY',{exact:true})).toHaveCSS('font-weight','700');
  await expect(body.getByText('XY',{exact:true})).toHaveCSS('font-style','italic');
  await page.getByRole('button',{name:'送信',exact:true}).click();
  const sent=page.getByRole('log').locator('.om-message').filter({has:page.locator('.om-message-text').filter({hasText:'AXYDEF'})});
  await expect(sent.getByText('XY',{exact:true})).toHaveCSS('font-weight','700');
  await sent.locator('.om-message-body').click({button:'right'});
  await page.getByRole('group',{name:'メッセージの操作',exact:true}).getByRole('button',{name:'編集',exact:true}).click();
  await expect(body.getByText('XY',{exact:true})).toHaveCSS('font-style','italic');
  await body.getByText('XY',{exact:true}).evaluate(e=>{
    const s=e.getRootNode().getSelection?.()||e.ownerDocument.getSelection();
    e.closest('[contenteditable]').focus();s.setBaseAndExtent(e.firstChild,1,e.firstChild,1);
  });
  await page.keyboard.insertText('Z');
  await expect(body.getByText('XZY',{exact:true})).toHaveCSS('font-weight','700');
  await page.getByRole('button',{name:'更新',exact:true}).click();
  await expect(sent.locator('.om-message-text')).toHaveCount(0);
  await expect(page.getByRole('log').getByText('XZY',{exact:true})).toHaveCSS('font-style','italic');
});

test('collapsed formatting controls next input and does not leak to another conversation',async({page})=>{
  await page.setViewportSize({width:1366,height:900});
  await page.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:4173'?r.continue():r.abort('blockedbyclient'));
  await page.goto('/test-harness/messaging-preview/index.html');
  await page.getByRole('button',{name:'システム課',exact:true}).click();
  const body=page.getByRole('textbox',{name:'メッセージ本文'});
  await body.fill('通常');
  await body.press('End');
  await page.keyboard.press('Control+b');
  await page.keyboard.insertText('強調');
  await expect(body.getByText('強調',{exact:true})).toHaveCSS('font-weight','700');
  await page.keyboard.press('Control+b');
  await page.keyboard.insertText('標準');
  await expect(body).toHaveText('通常強調標準');
  await expect(body.getByText('強調',{exact:true})).toHaveCSS('font-weight','700');
  await page.keyboard.press('Control+b');
  await page.getByRole('button',{name:'自分宛てメッセージ',exact:true}).click();
  await body.fill('別会話');
  await expect(body).toHaveText('別会話');
  await expect(body.locator('.om-format-bold')).toHaveCount(0);
  await page.getByRole('button',{name:'システム課',exact:true}).click();
  await expect(body.getByText('強調',{exact:true})).toHaveCSS('font-weight','700');
});

test('composition inherits the selected next-input marks at a style boundary',async({page})=>{
  await page.setViewportSize({width:1366,height:900});
  await page.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:4173'?r.continue():r.abort('blockedbyclient'));
  await page.goto('/test-harness/messaging-preview/index.html');
  await page.getByRole('button',{name:'システム課',exact:true}).click();
  const body=page.getByRole('textbox',{name:'メッセージ本文'});
  await body.fill('標準');
  await body.press('End');
  await page.keyboard.press('Control+b');
  await body.evaluate(e=>{
    const t=e.firstChild,s=e.getRootNode().getSelection?.()||e.ownerDocument.getSelection();
    e.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
    t.appendData('日本');s.setBaseAndExtent(t,t.length,t,t.length);
    e.dispatchEvent(new InputEvent('input',{bubbles:true,isComposing:true,inputType:'insertCompositionText'}));
    e.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:'日本'}));
  });
  await expect(body.getByText('日本',{exact:true})).toHaveCSS('font-weight','700');
  await page.keyboard.press('Control+b');
  await body.evaluate(e=>{
    const t=e.lastChild.firstChild,s=e.getRootNode().getSelection?.()||e.ownerDocument.getSelection();
    e.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
    t.appendData('終了');s.setBaseAndExtent(t,t.length,t,t.length);
    e.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:'終了'}));
  });
  await expect(body).toHaveText('標準日本終了');
  await expect(body.getByText('日本',{exact:true})).toHaveCSS('font-weight','700');
  await page.keyboard.press('Control+z');
  await expect(body).toHaveText('標準日本');
  await page.getByRole('button',{name:'送信',exact:true}).click();
  await expect(page.getByRole('log').getByText('日本',{exact:true})).toHaveCSS('font-weight','700');
});

for(const [width,height,theme] of [[1366,900,'light'],[320,740,'dark']]){
  test('collapsible formatting tools apply and clear styles without losing text or selection '+width,async({page})=>{
    await page.setViewportSize({width,height});
    await page.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:4173'?r.continue():r.abort('blockedbyclient'));
    await page.goto('/test-harness/messaging-preview/index.html?theme='+theme);
    await page.getByRole('button',{name:'システム課',exact:true}).click();
    const body=page.getByRole('textbox',{name:'メッセージ本文'}),panel=page.getByRole('group',{name:'文字書式',exact:true});
    await expect(panel).toBeHidden();
    await body.fill('通常重要末尾');
    await body.evaluate(e=>{e.focus();const s=e.getRootNode().getSelection?.()||e.ownerDocument.getSelection();s.setBaseAndExtent(e.firstChild,2,e.firstChild,4);});
    await exposeMobileControl(page,'入力オプション');
    const toggle=page.getByRole('button',{name:'書式',exact:true});
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded','true');
    const bold=panel.getByRole('button',{name:'太字',exact:true});
    await bold.click();await expect(bold).toHaveAttribute('aria-pressed','true');
    const important=body.getByText('重要',{exact:true});
    await expect(important).toHaveCSS('font-weight','700');
    await panel.getByRole('combobox',{name:'文字色',exact:true}).selectOption('red');
    await panel.getByRole('combobox',{name:'文字サイズ',exact:true}).selectOption('huge');
    await panel.getByRole('combobox',{name:'フォント',exact:true}).selectOption('serif');
    await panel.getByRole('button',{name:'下線',exact:true}).click();
    await expect(important).toHaveCSS('font-size','24px');
    await expect(important).toHaveCSS('text-decoration-line','underline');
    expect(await important.evaluate(e=>getComputedStyle(e).color!==getComputedStyle(e.parentElement).color)).toBe(true);
    expect(await important.evaluate(e=>getComputedStyle(e).fontFamily.toLowerCase().includes('serif'))).toBe(true);
    await panel.getByRole('button',{name:'書式解除',exact:true}).click();
    await expect(body).toHaveText('通常重要末尾');
    await expect(body.locator('.om-format-run')).toHaveCount(0);
    await panel.getByRole('button',{name:'元に戻す',exact:true}).click();
    await expect(important).toHaveCSS('font-size','24px');
    await panel.getByRole('button',{name:'やり直す',exact:true}).click();
    await expect(body.locator('.om-format-run')).toHaveCount(0);
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded','false');
    await expect(panel).toBeHidden();
    expect(await page.locator('html').evaluate(e=>e.scrollWidth<=innerWidth)).toBe(true);
  });
}


for(const [width,height,theme] of [[1366,900,'light'],[320,740,'dark']]){
  test('paragraph and emoji controls retain editable text, history and layout '+width,async({page})=>{
    await page.setViewportSize({width,height});
    await page.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:4173'?r.continue():r.abort('blockedbyclient'));
    await page.goto('/test-harness/messaging-preview/index.html?theme='+theme);
    await page.getByRole('button',{name:'システム課',exact:true}).click();
    const body=page.getByRole('textbox',{name:'メッセージ本文'}),panel=page.getByRole('group',{name:'文字書式',exact:true});
    await body.fill('Alpha\nBeta');
    await body.press('Control+a');
    await exposeMobileControl(page,'入力オプション');
    await page.getByRole('button',{name:'書式',exact:true}).click();
    const number=panel.getByRole('button',{name:'番号付きリスト',exact:true});
    await number.click();await expect(number).toHaveAttribute('aria-pressed','true');
    await expect(body).toHaveText('1. Alpha\n2. Beta');
    await page.keyboard.press('Control+z');await expect(body).toHaveText('Alpha\nBeta');
    await page.keyboard.press('Control+Shift+z');await expect(body).toHaveText('1. Alpha\n2. Beta');
    await body.press('Control+End');await body.press('Enter');
    await expect(body).toHaveText('1. Alpha\n2. Beta\n3.');
    await body.press('Enter');await expect(body).toHaveText('1. Alpha\n2. Beta');
    await body.fill('確認');
    await body.press('End');
    const bullet=panel.getByRole('button',{name:'箇条書き',exact:true});
    await bullet.click();await panel.getByRole('button',{name:'字下げ',exact:true}).click();
    expect(await body.evaluate(e=>e.textContent)).toBe('  • 確認');
    await panel.getByRole('button',{name:'字下げ解除',exact:true}).click();
    await expect(body).toHaveText('• 確認');
    const emoji=panel.getByRole('combobox',{name:'絵文字',exact:true});
    await emoji.selectOption('✅');await expect(body).toHaveText('• 確認✅');
    await expect(emoji).toHaveValue('');
    await page.keyboard.insertText('👩🏽‍💻');
    await body.press('Backspace');await expect(body).toHaveText('• 確認✅');
    await page.getByRole('button',{name:'書式',exact:true}).click();
    await expect(panel).toBeHidden();
    expect(await page.locator('html').evaluate(e=>e.scrollWidth<=innerWidth)).toBe(true);
    await page.getByRole('button',{name:'送信',exact:true}).click();
    await expect(page.getByRole('log').getByText('• 確認✅',{exact:true})).toBeVisible();
  });
}

test('composer refresh respects formatting control history and selection state',async({page})=>{
  await page.setViewportSize({width:1366,height:900});
  await page.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:4173'?r.continue():r.abort('blockedbyclient'));
  await page.goto('/test-harness/messaging-preview/index.html');
  await page.getByRole('button',{name:'システム課',exact:true}).click();
  const body=page.getByRole('textbox',{name:'メッセージ本文'});
  await page.getByRole('button',{name:'書式',exact:true}).click();
  const panel=page.getByRole('group',{name:'文字書式',exact:true}),undo=panel.getByRole('button',{name:'元に戻す',exact:true}),redo=panel.getByRole('button',{name:'やり直す',exact:true}),outdent=panel.getByRole('button',{name:'字下げ解除',exact:true});
  await expect(undo).toBeDisabled();await expect(redo).toBeDisabled();await expect(outdent).toBeDisabled();
  await body.fill('確認');await body.press('End');
  await expect(undo).toBeEnabled();await expect(redo).toBeDisabled();await expect(outdent).toBeDisabled();
  await panel.getByRole('button',{name:'字下げ',exact:true}).click();
  await expect(outdent).toBeEnabled();
  await undo.click();await expect(body).toHaveText('確認');await expect(outdent).toBeDisabled();await expect(redo).toBeEnabled();
  await page.keyboard.insertText('済');
  await expect(body).toHaveText('確認済');await expect(redo).toBeDisabled();
  await page.getByRole('button',{name:'送信',exact:true}).click();
  await expect(page.getByRole('log').getByText('確認済',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'書式',exact:true}).click();
  await expect(undo).toBeDisabled();await expect(redo).toBeDisabled();await expect(outdent).toBeDisabled();
});

for(const [width,height,theme] of [[1366,900,'light'],[320,740,'dark']]){
  test('visible reactions update for remote users and disappear on denial or conversation change '+width,async({page})=>{
    await page.setViewportSize({width,height});
    await page.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:4173'?r.continue():r.abort('blockedbyclient'));
    await page.goto('/test-harness/messaging-preview/index.html?reactionControls=1&theme='+theme);
    await page.getByRole('button',{name:'システム課',exact:true}).click();
    const own=page.getByRole('log').locator('.om-message').filter({hasText:'ありがとうございます。明日の設置作業も確認をお願いします。'});
    await own.scrollIntoViewIfNeeded();
    await expect(own.getByRole('img',{name:'いいね 1件',exact:true})).toBeVisible();
    const group=own.getByRole('group',{name:'リアクション',exact:true});
    await page.evaluate(()=>window.__previewReactions.setPeer('thanks'));
    await expect(group.getByRole('img',{name:'ありがとう 1件',exact:true})).toBeVisible();
    await expect(group.getByRole('img',{name:'いいね 1件',exact:true})).toHaveCount(0);
    await page.evaluate(()=>window.__previewReactions.setPeer(null));
    await expect(group).toBeHidden();
    await page.evaluate(()=>window.__previewReactions.setPeer('like'));
    await expect(own.getByRole('img',{name:'いいね 1件',exact:true})).toBeVisible();
    await page.evaluate(()=>window.__previewReactions.deny());
    await expect(group).toBeHidden();
    if(width<=760)await page.getByRole('button',{name:'一覧',exact:true}).click();
    await page.getByRole('button',{name:'自分宛てメッセージ',exact:true}).click();
    await expect(page.getByRole('log').getByText('後で手順書を確認する。',{exact:true})).toBeVisible();
    await expect.poll(()=>page.evaluate(()=>window.__previewReactions.watches().some(path=>path.includes('group_g_'+'d'.repeat(32))))).toBe(false);
    await expect(page.getByRole('log').getByRole('group',{name:'リアクション',exact:true})).toHaveCount(0);
    expect(await page.locator('html').evaluate(e=>e.scrollWidth<=innerWidth)).toBe(true);
  });
}
