// 管理者ボードのサーバー側。無料枠の残りと月末の人数を1日1回測り、解約した企業の中身を消す。
// 使えるのは全体の管理者（siteAdmins）だけ。企業の中のタスクや会話は、ここからも返さない。
// 例外は releaseMember で、企業の管理者が、スマートフォンをなくしたメンバーの2段階認証を外すときに使う。
import {board,createBoardGate,exact,fail,isBoardMember,key,loginOf,mayUseCompany,readBoardAction,record,token} from './board-access.mjs';
const DAY=86400000,HOUR=3600000,JST=9*HOUR;
export const KEEP_DAYS=30,COOL_HOURS=24,MEASURE_GAP=6*HOUR,SHOWN_DAYS=31;
export const dayOf=now=>new Date(now+JST).toISOString().slice(0,10);
const isMonth=value=>typeof value==='string'&&/^20\d{2}-(0[1-9]|1[0-2])$/.test(value);
const isCompanyId=value=>board(value)&&!/^[dp]-/.test(value);
const count=value=>record(value)?Object.values(value).filter(Boolean).length:Array.isArray(value)?value.filter(Boolean).length:0;

/** 消してよいかを、保存されている値だけで決める。画面から届いた日時は信用しない。 */
export function removalBlock(company,name,now){
  if(!record(company)||!record(company.plan))return 'missing';
  const paused=Number(company.paused?.at),armed=Number(company.closing?.armedAt);
  if(!(paused>0)||paused+KEEP_DAYS*DAY>now||!(armed>paused)||armed+COOL_HOURS*HOUR>now)return 'conflict';
  return typeof name==='string'&&name===company.plan.name?'':'invalid';
}

export function createBoardSiteService({clock=Date.now,verifyToken,read,listBoards,measure,saveUsage,lastMeasured,listUsage,saveBilling,listMonths,listBilling,removeStored,unlink,removePeople,removeBoards,finish,reserveRequest,allowSecondFactor,findPerson,clearSecondFactor,recordRelease}={}){
  if([clock,verifyToken,read,listBoards,measure,saveUsage,lastMeasured,listUsage,saveBilling,listMonths,listBilling,removeStored,unlink,removePeople,removeBoards,finish,reserveRequest,allowSecondFactor,findPerson,clearSecondFactor,recordRelease].some(fn=>typeof fn!=='function'))throw new TypeError('Trusted site adapters required');
  const isSiteAdmin=async({uid})=>await read(`siteAdmins/${uid}`)===true;
  async function guard(value,work,allowed=isSiteAdmin){
    if(!token(value))return fail('invalid');
    let identity;try{identity=await verifyToken(value);}catch(_){return fail('forbidden');}
    const uid=identity?.uid;
    if(!key(uid,128)||identity.firebase?.sign_in_provider!=='password'||!await allowed(identity))return fail('forbidden');
    const budget=await reserveRequest(uid);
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
  // 1日1回の測定。同じ日の値は上書きするので、月の最後の値が月末の人数として残る。
  async function takeRecords(now){
    const day=dayOf(now),month=day.slice(0,7),companies=await read('companies')||{};
    const rows=await Promise.all(Object.entries(companies).filter(([id,item])=>isCompanyId(id)&&record(item)&&record(item.plan)).map(async([id,item])=>{
      const [seats,slots]=await Promise.all([read(`roomsV2/${id}/access/seats`),read(`roomsV2/${id}/access/departmentSlots`)]);
      return {month,company_id:id,measured_on:day,name:String(item.plan.name||'').slice(0,40),people:count(seats),seat_limit:Number(item.plan.seats)||0,departments:count(slots),department_limit:Number(item.plan.departments)||0,
        state:item.paused?'paused':item.closing?'closing':item.trialEnd?'trial':'active'};
    }));
    if(rows.length)await saveBilling(rows);
    await saveUsage({day,...await measure(now)});
  }
  return Object.freeze({
    usage(request){
      if(!exact(request,['token']))return fail('invalid');
      return guard(request.token,async()=>{const [days,months]=await Promise.all([listUsage(dayOf(clock()-SHOWN_DAYS*DAY)),listMonths()]);return {status:'ok',days,months};});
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
      },async identity=>identity.uid!==uid&&(await read(`roomsV2/${company}/access/members/${identity.uid}`))?.role==='admin'&&mayUseCompany(read,company,identity.uid,loginOf(identity)));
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
    async tick(){
      const now=clock(),last=await lastMeasured();
      if(!(last+MEASURE_GAP>now)){await allowSecondFactor();await takeRecords(now);}
      return {status:'ok'};
    }
  });
}

const ACTIONS=Object.freeze(['usage','billing','remove','releaseMember','release']),MAX_JSON=2000;
export function createBoardSiteHandler({allowedOrigins,service}={}){
  if([...ACTIONS,'tick'].some(name=>typeof service?.[name]!=='function'))throw new TypeError('Board site service required');
  const gate=createBoardGate({allowedOrigins,requestHeaders:'Authorization, Content-Type'});
  return async function handle(request){
    // 1日1回の呼び出しは画面からではない。測って残すだけで何も返さず、続けて呼ばれても測り直さない。
    if(request.method==='POST'&&!request.headers.has('Origin')){
      try{if((await request.text()).trim()==='{"action":"tick"}')await service.tick();}catch(_){/* 次の日にやり直す。 */}
      return new Response(null,{status:204,headers:{'Cache-Control':'no-store'}});
    }
    const {response,bearer,json,reply}=gate(request);
    if(response)return response;
    try{
      const body=await readBoardAction(request,ACTIONS,MAX_JSON);
      return body?reply(await service[body.action]({...body.payload,token:bearer})):json(400,{status:'invalid'});
    }catch(_){return json(503,{status:'unavailable'});}
  };
}
