// ボードの機能を受け持つサーバー（添付・閉じていても届くお知らせ）で共用する、本人と権限の確認と、HTTPの入口。
import {createHash} from 'node:crypto';
import {isPersonId,isSubRoomId} from '../workspace-messaging-core.js';
export const fail=status=>({status});
export const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
export const key=(v,max)=>typeof v==='string'&&v.length>=1&&v.length<=max&&!/[.#$/\[\]\u0000-\u001f\u007f]/.test(v);
export const board=v=>key(v,60)&&v===v.trim();
export const exact=(v,fields)=>record(v)&&Object.keys(v).length===fields.length&&fields.every(field=>Object.hasOwn(v,field));
export const token=v=>typeof v==='string'&&v.length>0&&v.length<=16384;
export const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
// 部署での権限に終わり（until）を付けた人は、過ぎると使えない。
export const isBoardMember=member=>record(member)&&['admin','editor','contributor','viewer'].includes(member.role)&&!(member.until<=Date.now());

// 停止中の企業は、だれも使えない。部署と限定プロジェクトは、それを持つ企業を抜けた人も使えない。
// ログインした時刻と、2段階認証を使ったか。外された端末（logins の out）と、企業が求める2段階認証を使っていないログイン、企業が決めた日数を過ぎたログインは断る。
// 社外の人（企業の guests）は、決めた1つの場所だけを、期限まで使える。
// 許可の設定（account-rules.mjs）の keptIn・isStrong・isFresh・isGuestHere と同じ判定。
export const loginOf=identity=>({at:identity.auth_time,strong:typeof identity.firebase?.sign_in_second_factor==='string'});
/** サーバーが本人の代わりに書き込むときの印。許可の設定は、ここでも本人のログインの時刻と2段階認証を確かめる。 */
export const loginClaims=login=>({auth_time:login?.at??0,...(login?.strong?{firebase:{sign_in_second_factor:'verified'}}:{})});
/** その場所を持つ企業のルームの番号。企業のルームなら、その番号のまま。 */
export async function companyOf(read,room){
  const origin=isSubRoomId(room)?await read(`roomsV2/${room}/access/origin`):null;
  return origin?.company||origin?.from||room;
}
export async function mayUseCompany(read,room,uid,login){
  const company=await companyOf(read,room);
  const [paused,guest,member,out,needed,days]=await Promise.all([read(`companies/${company}/paused`),company===room?null:read(`roomsV2/${company}/access/guests/${uid}`),company===room||read(`roomsV2/${company}/access/members/${uid}`),read(`roomsV2/${company}/access/logins/${uid}/s${login?.at}/out`),read(`roomsV2/${company}/access/secondFactor`),read(`roomsV2/${company}/access/loginDays`)]);
  return paused===null&&out===null&&(needed===null||login?.strong===true)&&(days===null||Date.now()<(login?.at+days*86400)*1000)&&(member===true||isBoardMember(member)||record(guest)&&guest.place===room&&guest.until>Date.now());
}

/** ログインの方法。メールアドレスとパスワードか、会社のMicrosoftアカウント。許可の設定（account-rules.mjs の signedIn）と同じ判定。 */
export const isAccount=identity=>['password','microsoft.com'].includes(identity?.firebase?.sign_in_provider);

// お試し期間（trialEnd）が過ぎた企業は、読むことだけできる。許可の設定（account-rules.mjs の inTerm）と同じ判定。
export async function isCompanyWritable(read,room,now=Date.now()){
  const end=await read(`companies/${await companyOf(read,room)}/trialEnd`);
  return !(Number.isFinite(end)&&end<now);
}

// メッセージの本人登録があれば同じ番号を使い、1日の上限をメッセージと合算する。
export async function readBoardActor({verifyToken,read},value,room){
  let identity;try{identity=await verifyToken(value);}catch(_){return null;}
  const uid=identity?.uid;
  if(!key(uid,128)||!isAccount(identity))return null;
  const [company,member,binding,allowed,writable]=await Promise.all([companyOf(read,room),read(`roomsV2/${room}/access/members/${uid}`),read(`messagingAccessV1/${room}/${uid}`),mayUseCompany(read,room,uid,loginOf(identity)),isCompanyWritable(read,room)]);
  if(!isBoardMember(member)||!allowed)return null;
  const linked=record(binding)&&binding.uid===uid&&binding.active===true&&isPersonId(binding.personId);
  return {uid,company,name:typeof member.name==='string'?member.name.slice(0,12):'',canEdit:writable&&(member.role==='admin'||member.role==='editor'),canAdd:writable&&member.role!=='viewer',personId:linked?binding.personId:'p_'+sha(uid).slice(0,32)};
}

const CODES=Object.freeze({ok:200,invalid:400,forbidden:403,missing:404,conflict:409,expired:409,'storage-limit':429,'daily-limit':429,limit:429,unavailable:503});
/** 許可した画面からの要求だけを通す。答えが決まったときは response、続けてよいときは bearer を返す。openRead は、ログインの要らない読み取り（GET）も受けて open を返す指定。 */
export function createBoardGate({allowedOrigins,requestHeaders,openRead=false}){
  if(!Array.isArray(allowedOrigins)||!allowedOrigins.length)throw new TypeError('Allowed origins required');
  const origins=new Set(allowedOrigins);
  return request=>{
    const origin=request.headers.get('Origin'),allowed=origins.has(origin);
    const headers=new Headers({'Cache-Control':'no-store','Vary':'Origin','X-Content-Type-Options':'nosniff'});
    if(allowed)headers.set('Access-Control-Allow-Origin',origin);
    const json=(status,value)=>{const h=new Headers(headers);h.set('Content-Type','application/json; charset=utf-8');return new Response(JSON.stringify(value),{status,headers:h});};
    const reply=value=>record(value)&&Object.hasOwn(CODES,value.status)?json(CODES[value.status],value):json(503,{status:'unavailable'});
    if(!allowed)return {response:json(403,{status:'forbidden'})};
    if(request.method==='OPTIONS'){
      headers.set('Access-Control-Max-Age','600');headers.set('Access-Control-Allow-Methods','POST, OPTIONS');headers.set('Access-Control-Allow-Headers',requestHeaders);
      return {response:new Response(null,{status:204,headers})};
    }
    if(openRead&&request.method==='GET')return {open:true,json,reply};
    if(request.method!=='POST')return {response:json(405,{status:'invalid'})};
    const bearer=/^Bearer ([^\s,]+)$/i.exec(request.headers.get('Authorization')||'')?.[1];
    return bearer?{bearer,headers,json,reply}:{response:json(401,{status:'forbidden'})};
  };
}
// 決まった時刻の呼び出し。画面からではないので出所が無い。中身は返さず、画面からの要求なら null を返す。
// データベースは本文を {"action": "tick"} のように空白入りで送るため、文字の並びではなく中身で見分ける。
export async function answerTick(request,tick){
  if(request.method!=='POST'||request.headers.has('Origin'))return null;
  try{const body=JSON.parse((await request.text()).slice(0,200));if(exact(body,['action'])&&body.action==='tick')await tick();}catch(_){/* 次の回にやり直す。 */}
  return new Response(null,{status:204,headers:{'Cache-Control':'no-store'}});
}
/** {action,payload} の形の要求を読む。形が違えば null。 */
export async function readBoardAction(request,actions,max){
  const text=Number(request.headers.get('Content-Length')||0)>max?'':await request.text();
  let body;try{body=JSON.parse(text.length>max?'':text);}catch(_){return null;}
  return exact(body,['action','payload'])&&record(body.payload)&&!Object.hasOwn(body.payload,'token')&&actions.includes(body.action)?body:null;
}
