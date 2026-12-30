// 管理者ボードのサーバー側。無料枠の残りと月末の人数を1日1回測り、解約した企業の中身を消す。
// 使えるのは全体の管理者（siteAdmins）だけ。企業の中のタスクや会話は、ここからも返さない。
// 例外は releaseMember で、企業の管理者が、スマートフォンをなくしたメンバーの2段階認証を外すときに使う。
import '../company-core.js';
import {answerTick,board,createBoardGate,exact,fail,isAccount,isBoardMember,key,loginOf,mayUseCompany,readBoardAction,record,token} from './board-access.mjs';
const DAY=86400000,HOUR=3600000,JST=9*HOUR;
export const KEEP_DAYS=30,COOL_HOURS=24,MEASURE_GAP=6*HOUR,SHOWN_DAYS=31;
// 会話の保存期間。決めてから30日は消さず、残したい会話を書き出す時間にする。
export const MESSAGE_KEEP_MONTHS=Object.freeze([12,36,60]);
const MESSAGES_AT_ONCE=1000;
// 稼働状況のページに出す知らせ。続けて開かれても、この時間は読み直さない。
export const INCIDENT_STATES=Object.freeze(['checking','fixing','done']);
const STATUS_CACHE=20000;
// 定期の作業が、この時間うまく終わっていなければ止まっているとみなす。外からの見張りと管理者ボードが使う。
const SLOT=600000,LIMITS_OF_JOBS=Object.freeze({site:26*HOUR,backup:30*HOUR});
export const jobsFresh=(jobs,now)=>Object.fromEntries(Object.entries(LIMITS_OF_JOBS).map(([name,limit])=>[name,Date.parse(jobs.find(item=>item.job===name)?.ok_at||'')+limit>now]));
export const dayOf=now=>new Date(now+JST).toISOString().slice(0,10);
const isMonth=value=>typeof value==='string'&&/^20\d{2}-(0[1-9]|1[0-2])$/.test(value);
const isCompanyId=value=>board(value)&&!/^[dp]-/.test(value);
const count=value=>record(value)?Object.values(value).filter(Boolean).length:Array.isArray(value)?value.filter(Boolean).length:0;

/** この日時までのメッセージを消す。決めていないときと、決めてから30日のうちは 0。 */
export function messageCutoff(keep,now){
  if(!record(keep)||!MESSAGE_KEEP_MONTHS.includes(keep.months)||!(keep.at>0)||keep.at+KEEP_DAYS*DAY>now)return 0;
  const at=new Date(now);at.setUTCMonth(at.getUTCMonth()-keep.months);
  return at.getTime();
}

/** 消してよいかを、保存されている値だけで決める。画面から届いた日時は信用しない。 */
export function removalBlock(company,name,now){
  if(!record(company)||!record(company.plan))return 'missing';
  const paused=Number(company.paused?.at),armed=Number(company.closing?.armedAt);
  if(!(paused>0)||paused+KEEP_DAYS*DAY>now||!(armed>paused)||armed+COOL_HOURS*HOUR>now)return 'conflict';
  return typeof name==='string'&&name===company.plan.name?'':'invalid';
}

export function createBoardSiteService({clock=Date.now,backup,beginJob,endJob,listJobs,verifyToken,read,listBoards,measure,saveUsage,lastMeasured,listUsage,saveBilling,listMonths,listBilling,removeStored,unlink,removePeople,removeBoards,finish,reserveRequest,allowSecondFactor,findPerson,clearSecondFactor,recordRelease,changePeople,listIncidents,saveIncident,recordIncident,listOldMessages,removeMessages,forgetPerson,report}={}){
  if(['listRoomBackups','openRoomBackup'].some(name=>typeof backup?.[name]!=='function')||typeof backup?.job?.run!=='function'||[beginJob,endJob,listJobs,clock,verifyToken,read,listBoards,measure,saveUsage,lastMeasured,listUsage,saveBilling,listMonths,listBilling,removeStored,unlink,removePeople,removeBoards,finish,reserveRequest,allowSecondFactor,findPerson,clearSecondFactor,recordRelease,changePeople,listIncidents,saveIncident,recordIncident,listOldMessages,removeMessages,forgetPerson,report].some(fn=>typeof fn!=='function'))throw new TypeError('Trusted site adapters required');
  let shown=null;
  const isSiteAdmin=async({uid})=>await read(`siteAdmins/${uid}`)===true;
  async function guard(value,work,allowed=isSiteAdmin,company=null){
    if(!token(value))return fail('invalid');
    let identity;try{identity=await verifyToken(value);}catch(_){return fail('forbidden');}
    const uid=identity?.uid;
    if(!key(uid,128)||!isAccount(identity)||!await allowed(identity))return fail('forbidden');
    const budget=await reserveRequest(uid,company);
    return budget?.status==='ok'?work(uid):fail(budget?.status==='limit'?'limit':'unavailable');
  }
  async function placesOf(company){
    const found=[company];
    for(const id of await listBoards())if(/^[dp]-/.test(id)&&board(id)){
      const origin=await read(`roomsV2/${id}/access/origin`);
      if(record(origin)&&(origin.company||origin.from)===company)found.push(id);
    }
    return found;
  }
  // その人が使う場所が、すべてこの企業の中にあるか。ほかの企業でも使う人のログインは、1つの企業の判断では弱められない。
  async function onlyIn(company,uid){
    for(const id of Object.keys(await read(`userBoards/${uid}`)||{})){
      if(id===company)continue;
      const origin=/^[dp]-/.test(id)&&board(id)?await read(`roomsV2/${id}/access/origin`):null;
      if(!record(origin)||(origin.company||origin.from)!==company)return false;
    }
    return true;
  }
  // 期間が終わった部署の権限を外し、予約した異動を入れ替える。前の日の夜に動くので、1時間先の日付で当日の分を選ぶ。
  // 企業の管理者の権限は変えない。1つの企業でうまくいかなくても、ほかの企業は続ける。
  async function movePeople(now){
    const core=globalThis.WorkBoardCompanyCore,day=dayOf(now+HOUR),places=new Map();
    for(const id of await listBoards())if(/^[dp]-/.test(id)&&board(id)){
      const origin=await read(`roomsV2/${id}/access/origin`),company=record(origin)&&(origin.company||origin.from);
      if(company)places.set(company,[...places.get(company)||[],{id,from:origin.from,members:await read(`roomsV2/${id}/access/members`)||{}}]);
    }
    for(const [company,all] of places)try{
      const at=`roomsV2/${company}/access`,[members,moves,directory]=await Promise.all(['members','moves','departments'].map(child=>read(`${at}/${child}`))),changes={},logs=[];
      const log=(action,uid,name,target,detail)=>logs.push({at:now,uid,name,action,target:String(target).slice(0,120),detail:String(detail).slice(0,80)});
      for(const place of all)for(const [uid,item] of Object.entries(place.members))if(item?.until<=now){
        Object.assign(changes,core.assign([],place.id,uid,null));
        if(place.id.startsWith('d-'))log('member.expire',uid,item.name,item.name,directory?.[place.id]?.name||'部署');
      }
      for(const [id,move] of Object.entries(moves||{}).sort(([,a],[,b])=>String(a?.date).localeCompare(String(b?.date))))if(move?.date<=day){
        const person=members?.[move.uid];changes[`${at}/moves/${id}`]=null;
        if(!isBoardMember(person)||person.role==='admin')continue;
        for(const [department,role] of Object.entries(move.roles||{})){
          const place=all.find(item=>item.id===department);
          if(!place||!directory?.[department]||directory[department].archivedAt)continue;
          Object.assign(changes,core.assign(all,department,move.uid,role==='none'?null:{role,name:person.name}));
          const names=Object.values(await read(`roomsV2/${department}/shared/meta/users`)||{});
          if(role!=='none'&&!names.includes(person.name))changes[`roomsV2/${department}/shared/meta/users`]=[...names,person.name];
          log('member.move',move.byUid,move.by,person.name,`${directory[department].name}：${role==='none'?'なし':{admin:'管理者',editor:'編集者',contributor:'登録のみ',viewer:'閲覧者'}[role]}`);
        }
      }
      if(Object.keys(changes).length)await changePeople(company,changes,logs);
    }catch(_){/* 次に動いたときにやり直す。 */}
  }
  // 保存期間を過ぎたメッセージを消す。1回に消す数を区切り、残りは次に動いたときに続ける。
  async function clearMessages(now){
    for(const company of Object.keys(await read('companies')||{}))if(isCompanyId(company))try{
      const before=messageCutoff(await read(`roomsV2/${company}/access/messageKeep`),now);
      if(!before)continue;
      const rows=await listOldMessages(company,before,MESSAGES_AT_ONCE);
      if(rows.length)await removeMessages(company,rows);
    }catch(_){/* 次に動いたときにやり直す。 */}
  }
  // 1日1回の測定。同じ日の値は上書きするので、月の最後の値が月末の人数として残る。
  async function takeRecords(now){
    const day=dayOf(now),month=day.slice(0,7),companies=await read('companies')||{};
    const rows=await Promise.all(Object.entries(companies).filter(([id,item])=>isCompanyId(id)&&record(item)&&record(item.plan)).map(async([id,item])=>{
      const [seats,guests,slots]=await Promise.all(['seats','guestSeats','departmentSlots'].map(child=>read(`roomsV2/${id}/access/${child}`)));
      return {month,company_id:id,measured_on:day,name:String(item.plan.name||'').slice(0,40),plan:String(item.plan.label||'').slice(0,20),people:count(seats),guests:count(guests),seat_limit:Number(item.plan.seats)||0,departments:count(slots),department_limit:Number(item.plan.departments)||0,
        state:item.paused?'paused':item.closing?'closing':item.trialEnd?'trial':'active'};
    }));
    if(rows.length)await saveBilling(rows);
    await saveUsage({day,...await measure(now)});
  }
  // 控えを渡してよい場所と、その名前。いま入っている場所だけにする。場所がもう無いときは、部署だけを渡す。
  async function backupPlaces(company,uid,places){
    const directory=await read(`roomsV2/${company}/access/departments`)||{},found=new Map();
    await Promise.all(places.map(async id=>{
      const members=await read(`roomsV2/${id}/access/members`);
      if(members===null?!id.startsWith('d-'):!isBoardMember(members[uid]))return;
      found.set(id,id===company?'全社':String(directory[id]?.name||await read(`roomsV2/${id}/shared/meta/roomName`)||'名前の無い場所').slice(0,60));
    }));
    return found;
  }
  // 企業の管理者が、自分のメンバーについて行う操作。
  const byCompanyAdmin=(company,uid)=>async identity=>identity.uid!==uid&&(await read(`roomsV2/${company}/access/members/${identity.uid}`))?.role==='admin'&&mayUseCompany(read,company,identity.uid,loginOf(identity));
  return Object.freeze({
    usage(request){
      if(!exact(request,['token']))return fail('invalid');
      return guard(request.token,async()=>{const [days,months,jobs]=await Promise.all([listUsage(dayOf(clock()-SHOWN_DAYS*DAY)),listMonths(),listJobs()]);return {status:'ok',days,months,jobs,fresh:jobsFresh(jobs,clock())};});
    },
    billing(request){
      if(!exact(request,['token','month'])||!isMonth(request.month))return fail('invalid');
      return guard(request.token,async()=>({status:'ok',rows:await listBilling(request.month)}));
    },
    remove(request){
      if(!exact(request,['token','company','name'])||!isCompanyId(request.company)||typeof request.name!=='string'||request.name.length>40)return fail('invalid');
      return guard(request.token,async uid=>{
        const {company,name}=request,item=await read(`companies/${company}`),block=removalBlock(item,name,clock());
        if(block)return fail(block);
        // 自分が入っている企業を消すと、管理者ボードを使うアカウントまで失いかねない。
        if(await read(`roomsV2/${company}/access/members/${uid}`)!==null)return fail('forbidden');
        // 途中で止まってもやり直せるよう、人の一覧を持つ本体は後ろに、企業の登録と記録は最後に書き換える。
        const places=await placesOf(company),people=new Set();
        for(const id of places)for(const member of Object.keys(await read(`roomsV2/${id}/access/members`)||{}))people.add(member);
        const files=await removeStored(places);
        await unlink(company,places,[...people]);
        const accounts=await removePeople([...people]);
        await removeBoards(places);
        const detail=`${name}：${places.length}か所・${accounts}人・添付${files}件を削除`.slice(0,120);
        await finish(company,uid,detail);
        return {status:'ok',places:places.length,accounts,files};
      });
    },
    // 認証アプリの入ったスマートフォンをなくした人の、2段階認証を外す。本人は、パスワードだけでログインして設定し直す。
    releaseMember(request){
      if(!exact(request,['token','company','uid'])||!isCompanyId(request.company)||!key(request.uid,128))return fail('invalid');
      const {company,uid}=request;
      return guard(request.token,async()=>{
        if(!isBoardMember(await read(`roomsV2/${company}/access/members/${uid}`)))return fail('missing');
        if(await read(`siteAdmins/${uid}`)!==null||!await onlyIn(company,uid))return fail('conflict');
        await clearSecondFactor(uid);
        return {status:'ok'};
      },byCompanyAdmin(company,uid),company);
    },
    // 利用を停止した人の、その人だけの記録を消す。タスクやコメントなど、企業の仕事の記録には触れない。
    forgetPerson(request){
      if(!exact(request,['token','company','uid'])||!isCompanyId(request.company)||!key(request.uid,128))return fail('invalid');
      const {company,uid}=request;
      return guard(request.token,async()=>{
        if(await read(`roomsV2/${company}/access/members/${uid}`)!==null||await read(`siteAdmins/${uid}`)!==null)return fail('conflict');
        // この企業を使ったことがない人の番号では、何もしない。
        const traces=await Promise.all([`roomsV2/${company}/access/logins/${uid}`,`roomsV2/${company}/personal/${uid}`,`messagingAccessV1/${company}/${uid}`].map(read));
        if(traces.every(item=>item===null))return fail('missing');
        return {status:'ok',account:await forgetPerson(company,await placesOf(company),uid)};
      },byCompanyAdmin(company,uid),company);
    },
    // 毎日の自動の控えの一覧。日付と、本人が入っている場所の名前だけを返す。
    backups(request){
      if(!exact(request,['token','company'])||!isCompanyId(request.company))return fail('invalid');
      const {company}=request;
      return guard(request.token,async uid=>{
        const rows=await backup.listRoomBackups(company),names=await backupPlaces(company,uid,[...new Set(rows.map(row=>row.place))]),days=new Map();
        for(const row of rows)if(names.has(row.place))days.set(row.day,[...days.get(row.day)||[],{id:row.place,name:names.get(row.place),at:Date.parse(row.made_at)}]);
        return {status:'ok',days:[...days].map(([day,places])=>({day,places}))};
      },byCompanyAdmin(company,''),company);
    },
    // 1つの場所の控えを、画面の「控えを保存」と同じ形で渡す。渡したことは、企業の操作の記録に残す。
    backup(request){
      if(!exact(request,['token','company','day','place'])||!isCompanyId(request.company)||!/^20\d{2}-\d{2}-\d{2}$/.test(request.day)||!board(request.place))return fail('invalid');
      const {company,day,place}=request;
      return guard(request.token,async uid=>{
        const row=(await backup.listRoomBackups(company)).find(item=>item.day===day&&item.place===place),name=(await backupPlaces(company,uid,[place])).get(place);
        if(!row||!name)return fail('missing');
        const {access,file}=await backup.openRoomBackup(row,name);
        // 控えを取った日に入っていなかった限定プロジェクトは渡さない。
        if(place.startsWith('p-')&&!isBoardMember(access?.members?.[uid]))return fail('forbidden');
        const person=await read(`roomsV2/${company}/access/members/${uid}`);
        await changePeople(company,{},[{at:clock(),uid,name:person.name,action:'backup.open',target:name.slice(0,120),detail:`${day}の自動の控え`}]);
        return {status:'ok',file};
      },byCompanyAdmin(company,''),company);
    },
    // 企業の中に外せる人がいないときは、全体の管理者が、本人かどうかを確かめたうえで外す。
    release(request){
      if(!exact(request,['token','email'])||typeof request.email!=='string'||request.email.length>254||!/^[^\s@]+@[^\s@]+$/.test(request.email))return fail('invalid');
      return guard(request.token,async by=>{
        const uid=await findPerson(request.email);
        if(!uid)return fail('missing');
        await clearSecondFactor(uid);
        await recordRelease(by,uid);
        return {status:'ok'};
      });
    },
    // 稼働状況のページ。ログインしていない人へ返すのは、全体の管理者が載せた知らせと、定期の作業が動いているかだけ。
    async status(){
      const now=clock();
      if(!shown||shown.at+STATUS_CACHE<=now){const [incidents,jobs]=await Promise.all([listIncidents(new Date(now-SHOWN_DAYS*DAY).toISOString()),listJobs()]);shown={at:now,incidents,fresh:jobsFresh(jobs,now)};}
      return {status:'ok',incidents:shown.incidents,fresh:shown.fresh};
    },
    incident(request){
      if(!exact(request,['token','id','title','body','state'])||!INCIDENT_STATES.includes(request.state)||!(request.id===null||/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(request.id))
        ||![['title',60],['body',500]].every(([field,max])=>typeof request[field]==='string'&&request[field].trim()===request[field]&&request[field].length>=1&&request[field].length<=max))return fail('invalid');
      return guard(request.token,async uid=>{
        const {id,title,body,state}=request,at=new Date(clock()).toISOString();
        if(!await saveIncident(id,{title,body,state,updated_at:at}))return fail('missing');
        shown=null;await recordIncident(uid,title);
        return {status:'ok'};
      });
    },
    async tick(){
      const now=clock();
      // 呼び出しに秘密の値は無い。続けて呼ばれても、10分の枠に1回しか動かさない。
      if(!await beginJob('tick',Math.floor(now/SLOT)))return {status:'ok'};
      if(await lastMeasured()+MEASURE_GAP<=now){
        // 1つがうまくいかなくても、残りは進める。止まった所は記録に残し、次の日にやり直す。
        const stopped=[];
        for(const [step,work] of Object.entries({movePeople,clearMessages,allowSecondFactor,takeRecords})){
          try{await work(now);}catch(error){stopped.push(step);report(step,error);}
        }
        await endJob('site',!stopped.length,stopped.join('、'));
      }
      // 夜に取れないまま日がたったときと、まだ1つも無いときは、次の夜を待たずに取る。
      if(backup.job.isNight(now)||!jobsFresh(await listJobs(),now).backup){
        try{
          const result=await backup.job.run();
          await endJob('backup',result.finished,result.finished?`${result.units}か所・${(result.bytes/1000000).toFixed(1)}MB・${result.days}日分`:`残り${result.left}か所${result.failed?`（${result.failed}か所は取れませんでした）`:''}`);
        }catch(error){report('backup',error);await endJob('backup',false,'控えを取れませんでした');}
      }
      return {status:'ok'};
    }
  });
}

const ACTIONS=Object.freeze(['usage','billing','remove','releaseMember','forgetPerson','release','incident','backups','backup']),MAX_JSON=4000;
export function createBoardSiteHandler({allowedOrigins,service}={}){
  if([...ACTIONS,'tick','status'].some(name=>typeof service?.[name]!=='function'))throw new TypeError('Board site service required');
  const gate=createBoardGate({allowedOrigins,requestHeaders:'Authorization, Content-Type',openRead:true});
  return async function handle(request){
    // 1日1回の呼び出しは画面からではない。測って残すだけで何も返さず、続けて呼ばれても測り直さない。
    const ticked=await answerTick(request,service.tick);
    if(ticked)return ticked;
    const {response,bearer,open,json,reply}=gate(request);
    if(open)try{return reply(await service.status());}catch(_){return json(503,{status:'unavailable'});}
    if(response)return response;
    try{
      const body=await readBoardAction(request,ACTIONS,MAX_JSON);
      return body?reply(await service[body.action]({...body.payload,token:bearer})):json(400,{status:'invalid'});
    }catch(_){return json(503,{status:'unavailable'});}
  };
}
