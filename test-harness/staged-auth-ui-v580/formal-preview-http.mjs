// Fixed routes for the explicitly enabled loopback emulator preview only.
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
const version='13.1.0';
const importMap=JSON.stringify({imports:{
  ['https://www.gstatic.com/firebasejs/'+version+'/firebase-app.js']:'/formal/vendor/firebase-app.js',
  '@firebase/app':'/formal/vendor/firebase-app.js'
}});
const csp="default-src 'none'; script-src 'self' 'sha256-"+createHash('sha256').update(importMap).digest('base64')+"'; style-src 'self'; connect-src 'self' http://127.0.0.1:9099; form-action 'self'; frame-ancestors 'none'";
const baseHeaders={'cache-control':'no-store','x-content-type-options':'nosniff','x-frame-options':'DENY','referrer-policy':'no-referrer','content-security-policy':csp};
const assets=new Map([
  ['/formal/','index.html'],['/formal/style.css','style.css'],['/formal/formal-entry.mjs','formal-entry.mjs'],['/formal/formal-ui.mjs','formal-ui.mjs'],
  ['/formal/vendor/firebase-app.js','../../node_modules/firebase/firebase-app.js'],['/formal/vendor/firebase-auth.js','../../node_modules/firebase/firebase-auth.js'],
  ['/security/staged-browser-account-session.mjs','../../security/staged-browser-account-session.mjs']
]);
const response=(code,body,type='application/json; charset=utf-8')=>({code,body,headers:{...baseHeaders,'content-type':type}});
const json=(code,body)=>response(code,JSON.stringify(body));
const textAsset=name=>readFileSync(new URL(name,import.meta.url),'utf8');
export async function dispatchFormalPreviewRequest({method,pathname,origin,originHeader,authorizationHeader,hasBody=false},{inspect,readAsset=textAsset}){
  if(!/^http:\/\/127\.0\.0\.1:[0-9]{1,5}$/.test(origin))throw Error('Local preview origin required');
  if(method==='GET'&&assets.has(pathname)){
    const name=assets.get(pathname);let body=readAsset(name);
    if(name==='index.html'){
      const original='<script type="module" src="./client.js"></script>';
      if(body.split(original).length!==2)throw Error('Shared preview template changed');
      body=body.replace(original,'<script type="importmap">'+importMap+'</script>\n  <script type="module" src="./formal-entry.mjs"></script>');
    }
    return response(200,body,name==='index.html'?'text/html; charset=utf-8':name.endsWith('.css')?'text/css; charset=utf-8':'text/javascript; charset=utf-8');
  }
  if(method!=='POST'||pathname!=='/formal/access')return null;
  if(originHeader!==origin)return json(403,{status:'forbidden'});
  if(hasBody)return json(400,{status:'invalid-request'});
  if(typeof authorizationHeader!=='string'||!/^Bearer \S{1,16384}$/.test(authorizationHeader))return json(401,{status:'unauthenticated'});
  try{
    const result=await inspect(authorizationHeader);
    if(result?.status==='bound'){
      const {uid,roomId,displayName,role,canWriteShared}=result.session;
      return json(200,{status:'bound',session:{uid,roomId,displayName,role,canWriteShared,approved:true}});
    }
    if(result?.status==='forbidden')return json(403,{status:'forbidden'});
    if(result?.status==='unauthenticated')return json(401,{status:'unauthenticated'});
    return json(503,{status:'unavailable'});
  }catch{return json(503,{status:'unavailable'});}
}
