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
// Reviewed shared and private collections, explicitly
// scoped to a freshly verified server-owned identity. Never read /rooms or
// a parent /personal node; never project unmigrated private ownership.
const plain=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&Object.getPrototypeOf(value)===Object.prototype;
const scopeKey=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(value)&&!['constructor','prototype','__proto__'].includes(value);
const recordKey=value=>typeof value==='string'&&value.length>0&&Buffer.byteLength(value,'utf8')<=768&&!/[.#$\/\[\]\u0000-\u001f\u007f]/.test(value)&&!['constructor','prototype','__proto__'].includes(value);
const validText=(value,limit)=>typeof value==='string'&&value.trim().length>0&&value.length<=limit;
function boardScope(result){
  const s=result?.session;
  if(result?.status!=='bound'||!plain(s)||!scopeKey(s.uid)||!scopeKey(s.roomId)||!validText(s.displayName,64)||!['viewer','editor','admin'].includes(s.role)||s.canWriteShared!==(s.role!=='viewer'))return null;
  return {uid:s.uid,roomId:s.roomId,displayName:s.displayName,role:s.role,canWriteShared:s.canWriteShared};
}
function projectRows(value,project,limit=500){
  if(value===null)return [];
  if(!plain(value))throw Error('Invalid collection');
  const entries=Object.entries(value);
  if(entries.length>limit)throw Error('Preview limit exceeded');
  return entries.map(([id,item])=>{
    if(!recordKey(id)||!plain(item)||(item.id!==undefined&&item.id!==id))throw Error('Invalid record');
    return project(id,item);
  });
}
const deniedAuthority=result=>result?.status==='unauthenticated'?json(401,{status:'unauthenticated'}):result?.status==='unavailable'?json(503,{status:'unavailable'}):json(403,{status:'forbidden'});
async function readFormalBoard(authorizationHeader,inspect,readCollection){
  if(typeof readCollection!=='function')return json(503,{status:'unavailable'});
  const first=await inspect(authorizationHeader),scope=boardScope(first);
  if(!scope)return deniedAuthority(first);
  const base='roomsV2/'+scope.roomId;
  const personal=base+'/personal/'+scope.uid;
  const [rawTasks,rawTodos,rawSchedules,rawKnowledge,rawMemos,rawStarts,rawSticky,rawInbox,rawReminders]=await Promise.all([
    readCollection(base+'/shared/tasks'),readCollection(personal+'/todos'),
    readCollection(base+'/shared/schedules'),readCollection(base+'/shared/knowledge'),
    readCollection(base+'/shared/businessMemos'),readCollection(base+'/shared/taskStarts'),
    readCollection(personal+'/stickyNotes'),readCollection(personal+'/inbox'),readCollection(personal+'/reminders')
  ]);
  const titled=(id,item)=>{
    if(!validText(item.title,512))throw Error('Invalid shared title');
    return {id,title:item.title};
  };
  const tasks=projectRows(rawTasks,titled);
  const knowledge=projectRows(rawKnowledge,titled);
  const businessMemos=projectRows(rawMemos,titled);
  const validDateTime=value=>validText(value,64)&&Number.isFinite(Date.parse(value));
  const schedules=projectRows(rawSchedules,(id,item)=>{
    if(!validDateTime(item.startAt)||!validDateTime(item.endAt))throw Error('Invalid schedule time');
    return {...titled(id,item),startAt:item.startAt,endAt:item.endAt};
  });
  const taskStarts=projectRows(rawStarts,(id,item)=>{
    const date=item.date;
    // A stored empty string explicitly overrides a recurrence-derived date.
    // Keep that value, and reject impossible dates rather than normalizing them.
    if(typeof date!=='string'||(date!==''&&(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)))throw Error('Invalid task start date');
    return {id,date};
  });
  const todos=projectRows(rawTodos,(id,item)=>{
    if(item.id!==id||item.ownerUid!==scope.uid||!validText(item.text,100)||typeof item.completed!=='boolean')throw Error('Invalid private record');
    return {id,text:item.text,completed:item.completed};
  });
  // Sticky records explicitly identify their owner and room. The older inbox
  // and reminder schemas derive ownership from the server-migrated UID leaf;
  // reject conflicting ownership metadata when present, never infer from names.
  const checkPrivate=item=>{
    if((Object.hasOwn(item,'ownerUid')&&item.ownerUid!==scope.uid)||
       (Object.hasOwn(item,'roomId')&&item.roomId!==scope.roomId))throw Error('Invalid private owner');
  };
  const stickyNotes=projectRows(rawSticky,(id,item)=>{
    if(item.schemaVersion!==1||item.id!==id||item.ownerUid!==scope.uid||item.roomId!==scope.roomId||
      !plain(item.content)||typeof item.content.text!=='string'||item.content.text.length>2000)throw Error('Invalid sticky projection');
    return {id,text:item.content.text};
  },200);
  const inbox=projectRows(rawInbox,(id,item)=>{
    checkPrivate(item);
    if(!recordKey(item.taskId)||!validText(item.title,120)||!Number.isSafeInteger(item.readAt)||item.readAt<0)throw Error('Invalid notification');
    return {id,taskId:item.taskId,title:item.title,read:item.readAt>0};
  });
  const reminders=projectRows(rawReminders,(id,item)=>{
    checkPrivate(item);
    if(!Number.isSafeInteger(item.at)||item.at<=0||!Number.isFinite(new Date(item.at).getTime())||
      typeof item.note!=='string'||item.note.length>240)throw Error('Invalid reminder');
    return {id,at:item.at,note:item.note};
  });
  // Re-read authorization after protected reads. This is a disclosure fence,
  // not a transactional lock or an alternative to server-side Rules.
  const last=await inspect(authorizationHeader),current=boardScope(last);
  if(!current)return deniedAuthority(last);
  if(Object.keys(scope).some(key=>scope[key]!==current[key]))return json(403,{status:'forbidden'});
  return json(200,{status:'ok',board:{...scope,tasks,todos,schedules,knowledge,businessMemos,taskStarts,stickyNotes,inbox,reminders}});
}
export async function dispatchFormalPreviewRequest({method,pathname,origin,originHeader,authorizationHeader,hasBody=false},{inspect,readAsset=textAsset,readCollection}){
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
  if(method!=='POST'||!['/formal/access','/formal/board'].includes(pathname))return null;
  if(originHeader!==origin)return json(403,{status:'forbidden'});
  if(hasBody)return json(400,{status:'invalid-request'});
  if(typeof authorizationHeader!=='string'||!/^Bearer \S{1,16384}$/.test(authorizationHeader))return json(401,{status:'unauthenticated'});
  try{
    if(pathname==='/formal/board')return await readFormalBoard(authorizationHeader,inspect,readCollection);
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
