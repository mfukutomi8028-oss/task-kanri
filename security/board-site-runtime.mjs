// 管理者ボードのサーバー側の組み立て。設定と停止の印はメッセージと共用する。
import {configuration} from './messaging-runtime.mjs';
import {createMessagingBudget} from './messaging-budget.mjs';
import {createBoardSiteHandler,createBoardSiteService} from './board-site.mjs';
import {record,sha} from './board-access.mjs';
import {createBackupAdapters} from './board-backup-runtime.mjs';
const unavailable=()=>new Response(JSON.stringify({status:'unavailable'}),{status:503,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const USAGE='workboard_site_usage_v1',BILLING='workboard_site_billing_v1',FILES='workboard_attachments_v1',DEVICES='workboard_push_devices_v1',INCIDENTS='workboard_site_incidents_v1',JOBS='workboard_jobs_v1',BUCKET='workboard-attachments-v1';
const DAY=86400000,FILES_AT_ONCE=100,PATHS_AT_ONCE=200;
// Googleの計測から読む値。connections は直近1日の最大、ほかは最後の値。
const METRICS=Object.freeze({firebase_bytes:['storage/total_bytes','last'],firebase_sent:['network/monthly_sent','last'],firebase_connections:['network/active_connections','max']});

export function createBoardSiteAdapters({auth,verifyToken,database,supabase,projectId,databaseURL,getAccessToken,fetchImpl=globalThis.fetch,clock=Date.now}={}){
  if(typeof verifyToken!=='function'||['deleteUsers','updateUser','getUserByEmail','projectConfigManager'].some(name=>typeof auth?.[name]!=='function')||typeof database?.ref!=='function'||typeof supabase?.rpc!=='function'||typeof supabase?.from!=='function'||typeof supabase?.storage?.from!=='function'||typeof getAccessToken!=='function')throw new TypeError('Trusted cloud adapters required');
  const budget=createMessagingBudget(supabase),read=async path=>(await database.ref(path).get()).val();
  const must=({data,error})=>{if(error)throw new Error('Site database unavailable');return data;};
  const openGoogle=async url=>{
    const {access_token}=await getAccessToken(),response=await fetchImpl(url,{headers:{Authorization:'Bearer '+access_token},redirect:'error'});
    if(!response.ok){
      // Googleが決めた理由の符号（IAM_PERMISSION_DENIED など）だけを読む。
      const reason=(await response.json().catch(()=>null))?.error?.details?.find(item=>item?.reason)?.reason;
      throw Object.assign(new Error('Google request failed'),{code:`http-${response.status}${typeof reason==='string'?`-${reason}`:''}`});
    }
    return response;
  };
  const google=async url=>(await openGoogle(url)).json();
  const backup=createBackupAdapters({supabase,read,clock,open:path=>openGoogle(new URL(path,databaseURL).href)});
  // 種類を表す短い符号だけを残す。文面には設定値や番号が入りうるので書かない。
  const report=(step,error)=>console.error(`board-site ${step}: ${/^[a-z0-9/_-]{1,60}$/i.exec(error?.code||error?.name||'')?.[0]||'error'}`);
  // 読む許可が無い、まだ値が無い、といったときは空にする。0とは区別する。
  async function metric([name,pick],now){
    try{
      const query=new URLSearchParams({filter:`metric.type="firebasedatabase.googleapis.com/${name}"`,'interval.startTime':new Date(now-DAY).toISOString(),'interval.endTime':new Date(now).toISOString()});
      const found=await google(`https://monitoring.googleapis.com/v3/projects/${projectId}/timeSeries?${query}`);
      const series=(found?.timeSeries||[]).map(item=>(item.points||[]).map(point=>Number(point.value?.int64Value??point.value?.doubleValue)).filter(Number.isFinite)).filter(points=>points.length);
      return series.length?Math.round(series.reduce((sum,points)=>sum+(pick==='max'?Math.max(...points):points[0]),0)):null;
    }catch(error){report(`metric ${name}`,error);return null;}
  }
  async function update(changes){
    const entries=Object.entries(changes);
    for(let at=0;at<entries.length;at+=PATHS_AT_ONCE)await database.ref().update(Object.fromEntries(entries.slice(at,at+PATHS_AT_ONCE)));
  }
  // ほかの企業でも使っている人と、全体の管理者のアカウントは残す。
  async function removePeople(people){
    const gone=[];
    for(const uid of people)if(await read(`userBoards/${uid}`)===null&&await read(`siteAdmins/${uid}`)!==true)gone.push(uid);
    for(let at=0;at<gone.length;at+=1000){const result=await auth.deleteUsers(gone.slice(at,at+1000));if(result.failureCount)throw new Error('Accounts were not removed');}
    return gone.length;
  }
  return createBoardSiteService({
    clock,read,verifyToken,backup,
    report,
    beginJob:async(job,slot)=>must(await supabase.rpc('workboard_job_begin_v1',{p_job:job,p_slot:slot}))===true,
    endJob:async(job,ok,note)=>{must(await supabase.rpc('workboard_job_end_v1',{p_job:job,p_ok:ok,p_note:note}));},
    listJobs:async()=>must(await supabase.from(JOBS).select('job,finished_at,ok_at,note').in('job',['push','site','backup']))||[],
    reserveRequest:(uid,company)=>budget.reserveRequest(8,'p_'+sha(uid).slice(0,32),company),
    // 中身を読まず、場所の番号だけを取り出す。
    listBoards:async()=>{const found=await google(new URL('roomsV2.json?shallow=true',databaseURL).href);if(!record(found))throw new Error('Board list unavailable');return Object.keys(found);},
    measure:async now=>{
      const [values,size]=await Promise.all([Promise.all(Object.values(METRICS).map(item=>metric(item,now))),supabase.rpc('workboard_site_size_v1',{})]),stored=must(size);
      return {...Object.fromEntries(Object.keys(METRICS).map((name,at)=>[name,values[at]])),database_bytes:stored.database,file_bytes:stored.files};
    },
    saveUsage:async row=>{must(await supabase.from(USAGE).upsert({...row,measured_at:new Date(clock()).toISOString()},{onConflict:'day'}));},
    lastMeasured:async()=>{const row=must(await supabase.from(USAGE).select('measured_at').order('day',{ascending:false}).limit(1).maybeSingle());return row?Date.parse(row.measured_at):0;},
    listUsage:async from=>must(await supabase.from(USAGE).select('day,firebase_bytes,firebase_sent,firebase_connections,database_bytes,file_bytes').gte('day',from).order('day',{ascending:false}))||[],
    saveBilling:async rows=>{must(await supabase.from(BILLING).upsert(rows,{onConflict:'month,company_id'}));},
    listMonths:async()=>[...new Set((must(await supabase.from(BILLING).select('month').order('month',{ascending:false}))||[]).map(row=>row.month))],
    listBilling:async month=>must(await supabase.from(BILLING).select('company_id,name,plan,people,guests,seat_limit,departments,department_limit,state,measured_on').eq('month',month).order('name'))||[],
    // 添付と控えは、保存場所の中身を消してから台帳の行を消す。逆にすると、持ち主の分からないファイルが残る。places の先頭は企業。
    removeStored:async places=>{
      await backup.forgetCompany(places[0]);
      const ids=(must(await supabase.from(FILES).select('attachment_id').in('room_id',places))||[]).map(row=>row.attachment_id);
      for(let at=0;at<ids.length;at+=FILES_AT_ONCE)must(await supabase.storage.from(BUCKET).remove(ids.slice(at,at+FILES_AT_ONCE)));
      must(await supabase.rpc('workboard_site_forget_rooms_v1',{p_rooms:places}));
      must(await supabase.from('workboard_company_request_usage_v1').delete().eq('company',places[0]));
      return ids.length;
    },
    listOldMessages:async(company,before,limit)=>{
      const rows=[];
      for(const conversation of Object.keys(await read(`messagingV1/${company}/control`)||{})){
        if(rows.length>=limit)break;
        const found=(await database.ref(`messagingV1/${company}/messages/${conversation}`).orderByChild('createdAt').endAt(before).limitToFirst(limit-rows.length).get()).val();
        for(const [id,message] of Object.entries(found||{}))rows.push({conversation,id,files:Object.values(message?.attachmentIds||{})});
      }
      return rows;
    },
    // 添付、本文の順に消す。途中で止まっても、本文が残っていれば次の回に続きから消せる。
    removeMessages:async(company,rows)=>{
      const ids=rows.flatMap(row=>row.files);
      for(let at=0;at<ids.length;at+=FILES_AT_ONCE){const part=ids.slice(at,at+FILES_AT_ONCE);must(await supabase.storage.from(BUCKET).remove(part));must(await supabase.rpc('workboard_site_forget_files_v1',{p_ids:part}));}
      await update(Object.fromEntries(rows.flatMap(({conversation,id})=>['confirmationReceipts','reactions','sharedPins','messages'].map(branch=>[`messagingV1/${company}/${branch}/${conversation}/${id}`,null]))));
    },
    // 使える人の一覧、受付、問い合わせ、会話を先に外す。
    unlink:async(company,places,people)=>{
      const inside=new Set(places),changes={};
      for(const uid of people)for(const id of Object.keys(await read(`userBoards/${uid}`)||{}))if(inside.has(id))changes[`userBoards/${uid}/${id}`]=null;
      const asked=(await database.ref('siteInquiries').orderByChild('company').equalTo(company).get()).val();
      for(const id of Object.keys(asked||{}))changes[`siteInquiries/${id}`]=null;
      for(const id of places){
        const form=await read(`roomsV2/${id}/shared/intakeForm/token`);
        if(typeof form==='string'&&form)changes[`intakeForms/${form}`]=null;
        for(const branch of ['intakeStatus','messagingAccessV1','messagingRosterV1','messagingV1'])changes[`${branch}/${id}`]=null;
        changes[`siteSupport/${id}`]=null;
      }
      await update(changes);
    },
    // 企業のルームは最後。
    removeBoards:async places=>{for(const id of [...places].reverse())await database.ref(`roomsV2/${id}`).remove();},
    removePeople,
    // 1人の、その人だけの記録。使ったことの印になる記録は最後に消し、途中で止まってもやり直せるようにする。
    forgetPerson:async(company,places,uid)=>{
      must(await supabase.from(DEVICES).delete().eq('uid',uid).in('room_id',places));
      await update(Object.fromEntries(places.map(id=>[`userBoards/${uid}/${id}`,null])));
      const removed=await removePeople([uid]),person=(await read(`messagingAccessV1/${company}/${uid}`))?.personId;
      await update({
        ...Object.fromEntries(places.flatMap(id=>['people','peopleNotes','absences','sent','approvals/index','access/requests'].map(branch=>[`roomsV2/${id}/${branch}/${uid}`,null]))),
        ...(typeof person==='string'&&/^p_[0-9a-f]{32}$/.test(person)?{[`messagingV1/${company}/personal/${person}`]:null}:{})
      });
      await update(Object.fromEntries([...places.flatMap(id=>['personal','access/logins'].map(branch=>`roomsV2/${id}/${branch}/${uid}`)),`messagingAccessV1/${company}/${uid}`].map(path=>[path,null])));
      return removed===1;
    },
    // 認証アプリの6桁のコードを使えるようにする。Firebaseの画面には切り替えが無いため、ここで整える。電話の番号（SMS）は使わない。
    allowSecondFactor:async()=>{
      const manager=auth.projectConfigManager(),{multiFactorConfig:now}=await manager.getProjectConfig();
      if(now?.providerConfigs?.some(item=>item.state==='ENABLED'&&item.totpProviderConfig))return;
      await manager.updateProjectConfig({multiFactorConfig:{state:'ENABLED',providerConfigs:[{state:'ENABLED',totpProviderConfig:{adjacentIntervals:1}}]}});
    },
    findPerson:async email=>{try{return (await auth.getUserByEmail(email)).uid;}catch(error){if(error?.code==='auth/user-not-found')return '';throw error;}},
    clearSecondFactor:uid=>auth.updateUser(uid,{multiFactor:{enrolledFactors:null}}),
    recordRelease:(by,uid)=>database.ref().update({[`siteAudit/${database.ref('siteAudit').push().key}`]:{at:clock(),uid:by,action:'site.release',target:uid.slice(0,60)}}),
    listIncidents:async from=>(must(await supabase.from(INCIDENTS).select('id,title,body,state,started_at,updated_at').gte('updated_at',from).order('started_at',{ascending:false}).limit(20))||[]),
    saveIncident:async(id,row)=>{
      const known=id?must(await supabase.from(INCIDENTS).select('started_at').eq('id',id).maybeSingle()):{started_at:row.updated_at};
      if(known)must(await supabase.from(INCIDENTS).upsert({...row,id:id||crypto.randomUUID(),started_at:known.started_at},{onConflict:'id'}));
      return Boolean(known);
    },
    recordIncident:(by,title)=>database.ref().update({[`siteAudit/${database.ref('siteAudit').push().key}`]:{at:clock(),uid:by,action:'site.incident',target:'site',detail:title}}),
    changePeople:(company,changes,logs)=>{const audit=`roomsV2/${company}/audit`;return database.ref().update({...changes,...Object.fromEntries(logs.map(log=>[`${audit}/${database.ref(audit).push().key}`,log]))});},
    finish:(company,uid,detail)=>database.ref().update({[`companies/${company}`]:null,[`siteAudit/${database.ref('siteAudit').push().key}`]:{at:clock(),uid,action:'company.remove',target:company,detail}})
  });
}

export function createBoardSiteRuntime({getEnv,cert,initializeApp,getAuth,getDatabase,deleteApp,createSupabase,createVerifier}={}){
  if([getEnv,cert,initializeApp,getAuth,getDatabase,deleteApp,createSupabase,createVerifier].some(fn=>typeof fn!=='function'))throw new TypeError('Board site runtime adapters required');
  let startup;
  async function boot(){
    let app;
    try{
      const config=configuration(getEnv),url=getEnv('SUPABASE_URL'),key=getEnv('SUPABASE_SERVICE_ROLE_KEY');
      if(!config||typeof url!=='string'||!/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(url)||typeof key!=='string'||!key.trim())return null;
      const credential=cert(config.account);
      app=initializeApp({projectId:config.projectId,databaseURL:config.databaseURL,credential},'workboard-board-site');
      const auth=getAuth(app),verifier=createVerifier(auth);
      return createBoardSiteHandler({allowedOrigins:config.allowedOrigins,service:createBoardSiteAdapters({auth,verifyToken:value=>verifier.verifyIdToken(value,true),database:getDatabase(app),supabase:createSupabase(url,key),
        projectId:config.projectId,databaseURL:config.databaseURL,getAccessToken:()=>credential.getAccessToken()})});
    }catch(_){if(app)try{await deleteApp(app);}catch(_){/* 起動の失敗理由や設定値は外へ出さない。 */}return null;}
  }
  return async function handle(request){
    try{if(getEnv('WORKBOARD_MESSAGING_ENABLED')!=='true')return unavailable();startup??=boot();const handler=await startup;return handler?await handler(request):unavailable();}catch(_){return unavailable();}
  };
}
