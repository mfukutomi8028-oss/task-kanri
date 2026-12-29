// タスクと文書への添付のサーバー側の組み立て。設定と停止の印はメッセージと共用し、
// メッセージの添付が止まっているときは、こちらも止まる。
import {configuration} from './messaging-runtime.mjs';
import {createMessagingBudget} from './messaging-budget.mjs';
import {createFirebaseSupabaseAttachmentStore} from './messaging-attachment-storage.mjs';
import {createBoardFilesHandler,createBoardFilesService} from './board-files.mjs';
const unavailable=()=>new Response(JSON.stringify({status:'unavailable'}),{status:503,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});

export function createBoardFilesAdapters({auth,database,supabase,clock}={}){
  if(typeof auth?.verifyIdToken!=='function'||typeof database?.ref!=='function')throw new TypeError('Trusted cloud adapters required');
  const store=createFirebaseSupabaseAttachmentStore({supabase}),budget=createMessagingBudget(supabase);
  return createBoardFilesService({
    ...store,...(clock?{clock}:{}),
    verifyToken:value=>auth.verifyIdToken(value,true),
    read:async path=>(await database.ref(path).get()).val(),
    write:values=>database.ref().update(values),
    attach:({roomId,attachmentId,target})=>store.rpc('workboard_attach_board_file_v1',{p_room_id:roomId,p_attachment_id:attachmentId,p_target:target}),
    remove:({roomId,attachmentId,stage})=>store.rpc('workboard_remove_board_file_v1',{p_room_id:roomId,p_attachment_id:attachmentId,p_stage:stage}),
    reserveRequest:(units,personId)=>budget.reserveRequest('files',units,personId)
  });
}

export function createBoardFilesRuntime({getEnv,cert,initializeApp,getAuth,getDatabase,deleteApp,createSupabase}={}){
  if([getEnv,cert,initializeApp,getAuth,getDatabase,deleteApp,createSupabase].some(fn=>typeof fn!=='function'))throw new TypeError('Board file runtime adapters required');
  const enabled=()=>getEnv('WORKBOARD_MESSAGING_ENABLED')==='true'&&getEnv('WORKBOARD_MESSAGING_ATTACHMENTS_ENABLED')==='true';
  let startup;
  async function boot(){
    let app;
    try{
      const config=configuration(getEnv),url=getEnv('SUPABASE_URL'),key=getEnv('SUPABASE_SERVICE_ROLE_KEY');
      if(!config||typeof url!=='string'||!/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(url)||typeof key!=='string'||!key.trim())return null;
      app=initializeApp({projectId:config.projectId,databaseURL:config.databaseURL,credential:cert(config.account)},'workboard-board-files');
      return createBoardFilesHandler({allowedOrigins:config.allowedOrigins,service:createBoardFilesAdapters({auth:getAuth(app),database:getDatabase(app),supabase:createSupabase(url,key)})});
    }catch(_){if(app)try{await deleteApp(app);}catch(_){/* 起動の失敗理由や設定値は外へ出さない。 */}return null;}
  }
  return async function handle(request){
    try{if(!enabled())return unavailable();startup??=boot();const handler=await startup;return handler?await handler(request):unavailable();}catch(_){return unavailable();}
  };
}
