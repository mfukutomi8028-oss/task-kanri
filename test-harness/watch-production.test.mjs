// 外からの見張りが、止まっているものだけを挙げることを確かめる。
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {check} from './watch-production.mjs';
const config=await readFile(new URL('../config.js',import.meta.url),'utf8');
const site=change=>async url=>{
  const answers={page:()=>new Response('<title>Matoria</title>'),config:()=>new Response(config),server:()=>Response.json({status:'ok',incidents:[],fresh:{site:true,backup:true}}),store:()=>new Response('null'),...change};
  return answers[url.endsWith('config.js')?'config':url.includes('supabase')?'server':url.includes('intakeForms')?'store':'page']();
};
test('すべて動いていれば何も挙げない',async()=>assert.deepEqual(await check(site({})),[]));
test('止まっている作業と、つながらない保存先を挙げる',async()=>{
  assert.deepEqual(await check(site({server:()=>Response.json({status:'ok',fresh:{site:true,backup:false}}),store:()=>new Response('',{status:503})})),['自動の控え（30時間以上、終わっていません）','データの保存先：HTTP 503']);
  assert.match((await check(site({page:()=>new Response('',{status:404})}))).join(),/画面：HTTP 404/);
});
