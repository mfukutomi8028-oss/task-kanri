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
export function buildNativeLoginPreviewHtml(source){
  if(typeof source!=='string')throw Error('Board HTML required');
  let html=replaceOnce(source.replace(/\r\n/g,'\n'),'<title>業務管理ボード</title>','<title>業務管理ボード | 隔離ログイン検証</title><meta name="robots" content="noindex,nofollow,noarchive">');
  const required=['wbBootMessage','wbBootRetry','wbNativeLoginForm','wbNativeEmail','wbNativePassword',
    'wbNativeRemember','wbNativeSignIn','wbNativeResetPassword','wbNativeVerifyPanel','wbNativeSendVerification',
    'wbNativeRefreshVerification','wbNativeSessionActions','wbNativeSignOutPending','wbNativeSignOutAnonymous',
    'wbNativeAnonymousNote','wbNativeSignOut'];
  if(required.some(id=>!html.includes('id="'+id+'"')))throw Error('Production login controls are incomplete');
  if(html.includes('rel="modulepreload" href="app.js'))throw Error('Unauthenticated core preload is not allowed');
  html=replaceOnce(html,'<link rel="modulepreload" href="board-login-entry-v1.mjs?v=683" />','');
  const marker="  <script type=\"module\">\n    import('./board-login-entry-v1.mjs?v=683').then(({startBoardLoginEntryV1})=>startBoardLoginEntryV1()).catch(error => {";
  if(html.split(marker).length!==2)throw Error('Unreviewed authenticated entry');
  const start=html.indexOf(marker),end=html.indexOf('</script>',start);
  if(end<0||!/^\s*<\/body>\s*<\/html>\s*$/.test(html.slice(end+9)))throw Error('Unreviewed board entry tail');
  return html.slice(0,start)+'  <script type="module" src="/test-harness/native-login-preview-entry-v1.mjs"></script>'+html.slice(end+9);
}
export function buildNativeLoginPreviewConfig(source,{enableFormalWrites=false}={}){
  const marker='// Ver.241:';
  if(typeof source!=='string'||source.split(marker).length!==2||source.split('window.firebaseConfig').length!==2||source.split('window.WORK_BOARD_MESSAGING =').length>2||!source.includes('window.WorkBoardStartAssetsV1 =')&&!source.includes('window.WorkBoardStartAssetsV1='))throw Error('Unreviewed board configuration');
  const config={apiKey:'demo-api-key',authDomain:PROJECT+'.firebaseapp.com',databaseURL:'http://'+DB+'/?ns='+PROJECT,projectId:PROJECT,appId:'1:000000000000:web:demo-native-login'};
  return 'window.firebaseConfig=Object.freeze('+JSON.stringify(config)+');\nwindow.WORK_BOARD_TEST=Object.freeze({emulator:true,host:"127.0.0.1",port:9017});\nwindow.WORK_BOARD_MESSAGING=Object.freeze({enabled:false,attachmentsEnabled:false,recordLinksEnabled:false});\nwindow.WORK_BOARD_NATIVE_LOGIN_PREVIEW=Object.freeze({roomId:'+JSON.stringify(ROOM)+',authUrl:"http://127.0.0.1:9097"'+(enableFormalWrites===true?',enableFormalWrites:true':'')+'});\n'+source.slice(source.indexOf(marker));
}
export async function startNativeLoginPreviewServer({root=rootDefault,port=4187,enableFormalWrites=false}={}){
  requireNativeLoginPreviewEnvironment();
  const base=realpathSync(root);
  const html=buildNativeLoginPreviewHtml(readFileSync(path.join(base,'index.html'),'utf8'));
  const config=buildNativeLoginPreviewConfig(readFileSync(path.join(base,'config.js'),'utf8'),{enableFormalWrites});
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
