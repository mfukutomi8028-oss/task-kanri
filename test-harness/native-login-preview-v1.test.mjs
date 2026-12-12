import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import * as preview from './native-login-preview-server-v1.mjs';
const env={GCLOUD_PROJECT:'demo-task-kanri-native-login',FIREBASE_AUTH_EMULATOR_HOST:'127.0.0.1:9097',FIREBASE_DATABASE_EMULATOR_HOST:'127.0.0.1:9017'};
const html=`<!doctype html><html><head><title>業務管理ボード</title><script src="config.js?v=683"></script></head><body>
<div id="wbBootScreen"><p id="wbBootMessage">Loading</p>
<form id="wbNativeLoginForm"><input id="wbNativeEmail"><input id="wbNativePassword"><input id="wbNativeRemember" type="checkbox"><button id="wbNativeSignIn">Login</button><button id="wbNativeResetPassword" type="button">Reset</button></form>
<div id="wbNativeVerifyPanel"><button id="wbNativeSendVerification"></button><button id="wbNativeRefreshVerification"></button></div>
<div id="wbNativeSessionActions"><p id="wbNativeAnonymousNote" hidden></p><button id="wbNativeSignOutPending"></button><button id="wbNativeSignOutAnonymous"></button></div>
<button id="wbNativeSignOut"></button><button id="wbBootRetry" type="button" hidden>Reload</button></div>
<div class="app-shell">Existing board</div><link rel="modulepreload" href="board-login-entry-v1.mjs?v=683" />
  <script type="module">
    import('./board-login-entry-v1.mjs?v=683').then(({startBoardLoginEntryV1})=>startBoardLoginEntryV1()).catch(error => {});
  </script>
</body></html>`;
const config=`window.firebaseConfig={databaseURL:'https://production.invalid/'};
window.WORK_BOARD_MESSAGING={enabled:true,endpoint:'https://production.invalid/'};
// Ver.241: existing loader
window.WorkBoardStartAssetsV1=function loadStableWorkBoard() {};`;
const method=name=>{assert.equal(typeof preview[name],'function',name+' missing');return preview[name];};
test('only exact dedicated demo emulator environment is accepted',()=>{
  const check=method('requireNativeLoginPreviewEnvironment');assert.doesNotThrow(()=>check(env));
  for(const patch of [{GCLOUD_PROJECT:'production'},{FIREBASE_AUTH_EMULATOR_HOST:'localhost:9097'},{FIREBASE_DATABASE_EMULATOR_HOST:'127.0.0.1:9000'},{FIREBASE_AUTH_EMULATOR_HOST:undefined}])assert.throws(()=>check({...env,...patch}),/demo/i);
});
test('HTML retains the existing board and replaces only the authenticated entry',()=>{
  const result=method('buildNativeLoginPreviewHtml')(html);
  assert.ok(result.includes('Existing board'));assert.ok(result.includes('id="wbNativeLoginForm"'));assert.ok(result.includes('native-login-preview-entry-v1.mjs'));
  assert.ok(result.includes('id="wbNativeSignOut"'));assert.ok(result.includes('id="wbNativeSignOutPending"'));assert.ok(result.includes('id="wbNativeSignOutAnonymous"'));assert.ok(result.includes('id="wbNativeAnonymousNote"'));
  assert.ok(!result.includes('startBoardLoginEntryV1'));assert.ok(!result.includes('rel="modulepreload" href="app.js'));
  for(const bad of [html.replace('id="wbBootRetry"','id="other"'),html.replace('startBoardLoginEntryV1','unknownEntry'),html+html])assert.throws(()=>preview.buildNativeLoginPreviewHtml(bad));
});
test('preview configuration contains only fixed demo endpoints, and keeps the existing asset loader',()=>{
  const result=method('buildNativeLoginPreviewConfig')(config);
  assert.ok(result.includes('demo-task-kanri-native-login'));assert.ok(result.includes('http://127.0.0.1:9017/'));assert.ok(result.includes('enabled:false'));assert.ok(result.endsWith(config.slice(config.indexOf('// Ver.241:'))));
  assert.ok(!result.includes('production.invalid'));assert.throws(()=>preview.buildNativeLoginPreviewConfig('unknown'));assert.throws(()=>preview.buildNativeLoginPreviewConfig(config+config));
});
test('HTTP preview serves a transformed board and only local demo configuration, blocks private files and writes',async()=>{
  const start=method('startNativeLoginPreviewServer'),root=mkdtempSync(path.join(tmpdir(),'wb-demo-'));
  const prior=Object.fromEntries(Object.keys(env).map(k=>[k,process.env[k]]));Object.assign(process.env,env);
  let server;
  try{
    mkdirSync(path.join(root,'test-harness'));mkdirSync(path.join(root,'security'));mkdirSync(path.join(root,'assets'));
    writeFileSync(path.join(root,'index.html'),html);writeFileSync(path.join(root,'config.js'),config);writeFileSync(path.join(root,'security','private.json'),'sensitive');writeFileSync(path.join(root,'assets','test.svg'),'<svg/>');writeFileSync(path.join(root,'app.js'),'// actual board');writeFileSync(path.join(root,'test-harness','native-login-preview-entry-v1.mjs'),'// actual preview module');
    server=await start({root,port:0});
    const response=await fetch(server.url);assert.equal(response.status,200);const body=await response.text();assert.ok(body.includes('wbNativeLoginForm'));assert.ok(body.includes('Existing board'));
    const csp=response.headers.get('content-security-policy');assert.ok(csp.includes("connect-src 'self' http://127.0.0.1:9097 http://127.0.0.1:9017 ws://127.0.0.1:9017"));assert.ok(csp.includes("form-action 'none'"));assert.equal(response.headers.get('cache-control'),'no-store');
    const cfg=await fetch(server.url+'config.js?v=683');assert.equal(cfg.status,200);assert.ok(!(await cfg.text()).includes('production.invalid'));
    for(const p of ['security/private.json','.git/config','test-harness/other.mjs','package.json','%2e%2e%2fsecurity/private.json'])assert.equal((await fetch(server.url+p)).status,404,p);
    assert.equal((await fetch(server.url+'assets/test.svg')).status,200);assert.equal((await fetch(server.url+'app.js?v=683')).status,200);
    assert.equal((await fetch(server.url+'test-harness/native-login-preview-entry-v1.mjs')).status,200);
    assert.equal((await fetch(server.url,{method:'POST'})).status,405);
  }finally{await server?.close();rmSync(root,{recursive:true,force:true});for(const [k,v] of Object.entries(prior)){if(v===undefined)delete process.env[k];else process.env[k]=v;}}
});
test('Windows CRLF entry produces the same isolated HTML as LF without weakening the entry guard',()=>{
  const windows=html.replace(/\n/g,'\r\n');
  const result=method('buildNativeLoginPreviewHtml')(windows);
  assert.equal(result,preview.buildNativeLoginPreviewHtml(html));
  assert.ok(result.includes('id="wbNativeLoginForm"'));
  assert.ok(result.includes('/test-harness/native-login-preview-entry-v1.mjs'));
  assert.ok(!result.includes('startBoardLoginEntryV1'));
  assert.throws(()=>preview.buildNativeLoginPreviewHtml(windows.replace('startBoardLoginEntryV1','unknownEntry')),/Unreviewed authenticated entry/);
  assert.throws(()=>preview.buildNativeLoginPreviewHtml(windows.replace('</body>','<script>unexpected()</script></body>')),/Unreviewed board entry tail/);
});
