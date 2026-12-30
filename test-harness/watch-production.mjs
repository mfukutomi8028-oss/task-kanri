// 本番の画面とサーバーが動いているかを外から確かめる。.github/workflows/watch.yml が3時間ごとに動かす。
// 一時的な失敗で知らせないよう、間をあけて3回まで試す。
import {pathToFileURL} from 'node:url';
const PAGE='https://mfukutomi8028-oss.github.io/task-kanri/',ORIGIN=new URL(PAGE).origin,TRIES=3,WAIT=60000;
const JOBS={site:'測定と異動（26時間以上、終わっていません）',backup:'自動の控え（30時間以上、終わっていません）'};

/** 見つかった問題の一覧。空なら動いている。 */
export async function check(fetchImpl=fetch){
  const load=async(url,headers={})=>{const response=await fetchImpl(url,{headers,signal:AbortSignal.timeout(20000)});if(!response.ok)throw new Error(`HTTP ${response.status}`);return response;};
  const problems=[],step=async(name,work)=>{try{await work();}catch(error){problems.push(`${name}：${error.message}`);}};
  let config='';
  await step('画面',async()=>{const html=await (await load(PAGE)).text();if(!html.includes('Matoria'))throw new Error('中身が違います');config=await (await load(`${PAGE}config.js`)).text();});
  await step('サーバー',async()=>{
    const [,endpoint,region]=/WORK_BOARD_SITE = Object\.freeze\(\{ enabled: true, endpoint: '([^']+)', region: '([^']+)'/.exec(config)||[];
    if(!endpoint)throw new Error('接続先を読めませんでした');
    const answer=await (await load(`${endpoint}?forceFunctionRegion=${region}`,{Origin:ORIGIN})).json();
    if(answer.status!=='ok')throw new Error('答えが違います');
    for(const [name,label] of Object.entries(JOBS))if(answer.fresh?.[name]!==true)problems.push(label);
  });
  await step('データの保存先',async()=>{
    const [,url]=/databaseURL:\s*["']([^"']+)["']/.exec(config)||[];
    if(!url)throw new Error('接続先を読めませんでした');
    await load(new URL('intakeForms/status-check.json',url).href);
  });
  return problems;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  let problems=[];
  for(let at=1;at<=TRIES;at++){
    problems=await check();
    if(!problems.length)break;
    console.log(`${at}回目：${problems.join('、')}`);
    if(at<TRIES)await new Promise(resolve=>setTimeout(resolve,WAIT));
  }
  if(problems.length){for(const item of problems)console.log(`::error::${item}`);process.exit(1);}
  console.log('画面、サーバー、データの保存先、定期の作業は、どれも動いています。');
}
