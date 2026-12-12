// Local test-harness only. Never deploy this entry or serve a production config.
import http from 'node:http';
import {readFileSync,realpathSync,statSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const HOST='127.0.0.1',PROJECT='demo-task-kanri-native-login';
const ROOM='test-native-login-preview-v1';
const AUTH='127.0.0.1:9097',DB='127.0.0.1:9017';
const rootDefault=fileURLToPath(new URL('..',import.meta.url));
const MIME={'.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.ico':'image/x-icon','.woff2':'font/woff2'};
const headers={'cache-control':'no-store','x-content-type-options':'nosniff','x-frame-options':'DENY','referrer-policy':'no-referrer','content-security-policy':"default-src 'none'; script-src 'self' 'unsafe-inline' https://www.gstatic.com/firebasejs/10.12.5/; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' http://127.0.0.1:9097 http://127.0.0.1:9017 ws://127.0.0.1:9017; frame-src http://127.0.0.1:9017; form-action 'none'; base-uri 'none'; frame-ancestors 'none'"};
export function requireNativeLoginPreviewEnvironment(env=process.env){
  if(env.GCLOUD_PROJECT!==PROJECT||env.FIREBASE_AUTH_EMULATOR_HOST!==AUTH||env.FIREBASE_DATABASE_EMULATOR_HOST!==DB)throw Error('Dedicated demo Auth/RTDB emulators required');
}
function replaceOnce(source,old,next){
  if(source.split(old).length!==2)throw Error('Unreviewed board entry; inspect before preview');
  return source.replace(old,()=>next);
}
const form=`<form id="wbNativeLoginForm" hidden autocomplete="off">
  <p class="wb-native-note">隔離検証専用・架空のアカウントのみ</p>
  <label for="wbNativeEmail">デモアカウント</label>
  <select id="wbNativeEmail" name="email" required><option value="editor@example.invalid">編集者（DemoEditor）</option><option value="viewer@example.invalid">閲覧者（DemoViewer）</option></select>
  <label for="wbNativePassword">デモパスワード</label>
  <input id="wbNativePassword" name="password" type="password" autocomplete="off" required maxlength="128">
  <label class="wb-native-remember"><input id="wbNativeRemember" type="checkbox"> このデモ端末でログインを保持</label>
  <button id="wbNativeSignIn" type="submit">ログイン</button>
</form>
<button id="wbNativeClearSession" type="button" hidden>ログアウトして再確認</button>
`;
const style=`<style>
#wbNativeLoginForm[hidden],#wbNativeClearSession[hidden],#wbNativeLogout[hidden]{display:none!important}
#wbNativeLoginForm{box-sizing:border-box;display:grid;gap:10px;text-align:left;width:min(100%,340px);padding:20px;border:1px solid #d6e0e8;border-radius:12px;background:#fff;color:#263c50}
#wbNativeLoginForm label{font-size:13px;font-weight:600}
#wbNativeLoginForm select,#wbNativeLoginForm input:not([type=checkbox]){width:100%;box-sizing:border-box;min-height:40px;border:1px solid #9fb2c2;border-radius:6px;padding:8px;background:#fff;color:#263c50;font:inherit}
#wbNativeLoginForm .wb-native-note{color:#51677a;font-size:12px}
#wbNativeLoginForm .wb-native-remember{display:flex;gap:8px;align-items:center;font-weight:400}
#wbNativeSignIn,#wbNativeClearSession,#wbNativeLogout{min-height:40px;padding:8px 16px;border:1px solid #255f9f;border-radius:6px;background:#255f9f;color:white;font:inherit;cursor:pointer}
#wbNativeLoginForm :focus-visible,#wbNativeClearSession:focus-visible,#wbNativeLogout:focus-visible{outline:3px solid #146fa5;outline-offset:3px}
#wbNativeSignIn:disabled,#wbNativeClearSession:disabled,#wbNativeLogout:disabled{opacity:.65;cursor:default}
#wbNativeLogout{position:fixed;right:12px;bottom:12px;z-index:10000;font-size:12px}
@media(prefers-reduced-motion:reduce){#wbBootScreen .wb-boot-mark{animation:none!important}}
</style>`;
export function buildNativeLoginPreviewHtml(source){
  if(typeof source!=='string')throw Error('Board HTML required');
  // Git on Windows may use CRLF. Normalize only line endings before exact entry checks.
  let html=replaceOnce(source.replace(/\r\n/g,'\n'),'<title>業務管理ボード</title>','<title>業務管理ボード | 隔離ログイン検証</title><meta name="robots" content="noindex,nofollow,noarchive">'+style);
  html=replaceOnce(html,'<button id="wbBootRetry"',form+'<button id="wbBootRetry"');
  html=replaceOnce(html,'<link rel="modulepreload" href="app.js?v=683" />','<button id="wbNativeLogout" type="button" hidden>デモ：ログアウト</button>');
  const marker="  <script type=\"module\">\n    import { createBoardStartupV1 } from './board-startup-v1.mjs?v=683';";
  if(html.split(marker).length!==2)throw Error('Unreviewed unsigned entry');
  const start=html.indexOf(marker),end=html.indexOf('</script>',start);
  if(end<0||!/^\s*<\/body>\s*<\/html>\s*$/.test(html.slice(end+9)))throw Error('Unreviewed board entry tail');
  return html.slice(0,start)+'  <script type="module" src="/test-harness/native-login-preview-entry-v1.mjs"></script>'+html.slice(end+9);
}
export function buildNativeLoginPreviewConfig(source){
  const marker='// Ver.241:';
  if(typeof source!=='string'||source.split(marker).length!==2||source.split('window.firebaseConfig').length!==2||source.split('window.WORK_BOARD_MESSAGING =').length>2||!source.includes('window.WorkBoardStartAssetsV1 =')&&!source.includes('window.WorkBoardStartAssetsV1='))throw Error('Unreviewed board configuration');
  // Discard the entire production config prefix, including the messaging URL.
  const config={apiKey:'demo-api-key',authDomain:PROJECT+'.firebaseapp.com',databaseURL:'http://'+DB+'/?ns='+PROJECT,projectId:PROJECT,appId:'1:000000000000:web:demo-native-login'};
  return 'window.firebaseConfig=Object.freeze('+JSON.stringify(config)+');\nwindow.WORK_BOARD_TEST=Object.freeze({emulator:true,host:"127.0.0.1",port:9017});\nwindow.WORK_BOARD_MESSAGING=Object.freeze({enabled:false,attachmentsEnabled:false,recordLinksEnabled:false});\nwindow.WORK_BOARD_NATIVE_LOGIN_PREVIEW=Object.freeze({roomId:'+JSON.stringify(ROOM)+',authUrl:"http://127.0.0.1:9097"});\n'+source.slice(source.indexOf(marker));
}
export async function startNativeLoginPreviewServer({root=rootDefault,port=4187}={}){
  requireNativeLoginPreviewEnvironment();
  const base=realpathSync(root);
  // Validate before listening, so an unfamiliar entry cannot fall back to the
  // unsigned page. Serve only reviewed transformed index/config and assets.
  const html=buildNativeLoginPreviewHtml(readFileSync(path.join(base,'index.html'),'utf8'));
  const config=buildNativeLoginPreviewConfig(readFileSync(path.join(base,'config.js'),'utf8'));
  const entry='test-harness/native-login-preview-entry-v1.mjs';
  function respond(res,status,body,type='text/plain; charset=utf-8'){
    res.writeHead(status,{...headers,'content-type':type});res.end(body);
  }
  const server=http.createServer((req,res)=>{
    if(req.headers.host!==HOST+':'+server.address()?.port)return respond(res,400,'Invalid host');
    if(req.method!=='GET')return respond(res,405,'Method not allowed');
    let relative;
    try{relative=decodeURIComponent(new URL(req.url,'http://'+req.headers.host).pathname).slice(1);}catch{return respond(res,404,'Not found');}
    if(relative===''||relative==='index.html')return respond(res,200,html,MIME['.html']);
    if(relative==='config.js')return respond(res,200,config,MIME['.js']);
    const isModule=/^[A-Za-z0-9_-][A-Za-z0-9_.-]*\.(?:js|mjs|css)$/.test(relative);
    const isAsset=/^assets\/(?:[A-Za-z0-9_-][A-Za-z0-9_.-]*\/)*[A-Za-z0-9_-][A-Za-z0-9_.-]*\.(?:svg|png|jpe?g|webp|ico|woff2|css)$/.test(relative);
    if(relative!==entry&&!isModule&&!isAsset)return respond(res,404,'Not found');
    try{
      const full=realpathSync(path.join(base,relative));
      if(!full.startsWith(base+path.sep)||!statSync(full).isFile())return respond(res,404,'Not found');
      return respond(res,200,readFileSync(full),MIME[path.extname(full)]);
    }catch{return respond(res,404,'Not found');}
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,HOST,resolve);});
  return Object.freeze({url:'http://'+HOST+':'+server.address().port+'/',close:()=>new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()))});
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  startNativeLoginPreviewServer().then(preview=>{
    console.log('Native login demo preview: '+preview.url);
    for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>preview.close().then(()=>process.exit(0)));
  }).catch(()=>{console.error('Native login demo preview could not start. Check local demo emulator and reviewed source.');process.exitCode=1;});
}
