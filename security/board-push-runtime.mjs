// 閉じていても届くお知らせの、サーバー側の組み立て。設定と停止の印はメッセージと共用する。
import {configuration} from './messaging-runtime.mjs';
import {createMessagingBudget} from './messaging-budget.mjs';
import {createBoardPushHandler,createBoardPushService} from './board-push.mjs';
import {createPushKeys,sendPush} from './web-push.mjs';
const unavailable=()=>new Response(JSON.stringify({status:'unavailable'}),{status:503,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const DEVICES='workboard_push_devices_v1',KEYS='workboard_push_keys_v1';

export function createBoardPushAdapters({auth,database,supabase,subject,fetchImpl,clock}={}){
  if(typeof auth?.verifyIdToken!=='function'||typeof database?.ref!=='function'||typeof supabase?.rpc!=='function'||typeof supabase?.from!=='function')throw new TypeError('Trusted cloud adapters required');
  const budget=createMessagingBudget(supabase),read=async path=>(await database.ref(path).get()).val();
  const must=({data,error})=>{if(error)throw new Error('Push database unavailable');return data;};
  const rpc=async(name,args)=>must(await supabase.rpc(name,args));
  // 差出人の鍵は、最初の1回だけサーバーの中で作って表に置く。人の手や設定の画面を通さない。
  let keys;
  const loadKeys=()=>keys??=(async()=>{
    const stored=async()=>must(await supabase.from(KEYS).select('public_key,private_key').maybeSingle());
    let row=await stored();
    if(!row){
      const made=await createPushKeys();
      must(await supabase.from(KEYS).upsert({singleton:true,public_key:made.publicKey,private_key:made.privateKey},{onConflict:'singleton',ignoreDuplicates:true}));
      row=await stored(); // 同時に作られたときは、先に入った方を使う。
    }
    return {publicKey:row.public_key,privateKey:row.private_key};
  })().catch(error=>{keys=undefined;throw error;});
  return createBoardPushService({
    ...(clock?{clock}:{}),read,
    verifyToken:value=>auth.verifyIdToken(value,true),
    readPublicKey:async()=>(await loadKeys()).publicKey,
    saveDevice:({room,uid,id,endpoint,p256dh,auth:secret,tzOffset})=>rpc('workboard_push_save_device_v1',{p_room_id:room,p_device_id:id,p_uid:uid,p_endpoint:endpoint,p_p256dh:p256dh,p_auth:secret,p_tz_offset:tzOffset}),
    removeDevice:async(room,uid,id)=>{must(await supabase.from(DEVICES).delete().eq('room_id',room).eq('uid',uid).eq('device_id',id));},
    listDevices:async(room,uid)=>(must(await supabase.from(DEVICES).select('device_id,endpoint,p256dh,auth,tz_offset').eq('room_id',room).eq('uid',uid))||[])
      .map(row=>({id:row.device_id,endpoint:row.endpoint,p256dh:row.p256dh,auth:row.auth,tzOffset:row.tz_offset})),
    // 受け取る端末のある人。端末が複数あれば、最後に登録した端末の時差を使う。
    listReceivers:async()=>[...new Map((must(await supabase.from(DEVICES).select('room_id,uid,tz_offset').order('updated_at'))||[])
      .map(row=>[`${row.room_id}/${row.uid}`,{room:row.room_id,uid:row.uid,tzOffset:row.tz_offset}])).values()],
    syncJobs:(room,items)=>rpc('workboard_push_sync_jobs_v1',{p_room_id:room,p_items:items}),
    claimJobs:async()=>(await rpc('workboard_push_claim_jobs_v1',{})||[]).map(row=>({room:row.room_id,id:row.item_id,startAt:row.start_at})),
    mark:(room,uid,eventKey)=>rpc('workboard_push_mark_v1',{p_room_id:room,p_uid:uid,p_event_key:eventKey}),
    send:async(device,message,ttl)=>sendPush({device,message,keys:await loadKeys(),subject,ttl,...(fetchImpl?{fetchImpl}:{})}),
    beginJob:async(job,slot)=>await rpc('workboard_job_begin_v1',{p_job:job,p_slot:slot})===true,
    endJob:(job,ok,note)=>rpc('workboard_job_end_v1',{p_job:job,p_ok:ok,p_note:note}),
    reserveRequest:(units,personId)=>budget.reserveRequest('push',units,personId)
  });
}

export function createBoardPushRuntime({getEnv,cert,initializeApp,getAuth,getDatabase,deleteApp,createSupabase}={}){
  if([getEnv,cert,initializeApp,getAuth,getDatabase,deleteApp,createSupabase].some(fn=>typeof fn!=='function'))throw new TypeError('Board push runtime adapters required');
  let startup;
  async function boot(){
    let app;
    try{
      const config=configuration(getEnv),url=getEnv('SUPABASE_URL'),key=getEnv('SUPABASE_SERVICE_ROLE_KEY');
      if(!config||typeof url!=='string'||!/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(url)||typeof key!=='string'||!key.trim())return null;
      app=initializeApp({projectId:config.projectId,databaseURL:config.databaseURL,credential:cert(config.account)},'workboard-board-push');
      return createBoardPushHandler({allowedOrigins:config.allowedOrigins,service:createBoardPushAdapters({auth:getAuth(app),database:getDatabase(app),supabase:createSupabase(url,key),subject:config.allowedOrigins[0]})});
    }catch(_){if(app)try{await deleteApp(app);}catch(_){/* 起動の失敗理由や設定値は外へ出さない。 */}return null;}
  }
  return async function handle(request){
    try{if(getEnv('WORKBOARD_MESSAGING_ENABLED')!=='true')return unavailable();startup??=boot();const handler=await startup;return handler?await handler(request):unavailable();}catch(_){return unavailable();}
  };
}
