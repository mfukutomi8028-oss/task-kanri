// ブラウザ会社の配信サービスへ、暗号化したお知らせを送る（Web Push：RFC 8291・8292）。
// 追加の部品は使わず、実行環境に備わった暗号の機能だけで作る。
import {Buffer} from 'node:buffer';
const subtle=globalThis.crypto.subtle,text=new TextEncoder();
const encode=bytes=>Buffer.from(bytes).toString('base64url');
const decode=value=>new Uint8Array(Buffer.from(value,'base64url'));
const join=(...parts)=>new Uint8Array(Buffer.concat(parts.map(part=>Buffer.from(part))));
const CURVE=Object.freeze({name:'ECDH',namedCurve:'P-256'}),SIGN=Object.freeze({name:'ECDSA',namedCurve:'P-256'});
const hkdf=async(salt,secret,info,bytes)=>new Uint8Array(await subtle.deriveBits({name:'HKDF',hash:'SHA-256',salt,info},await subtle.importKey('raw',secret,'HKDF',false,['deriveBits']),bytes*8));

// 送り先は端末から届く値なので、配信サービスの住所だけに限る。
const HOSTS=[/^fcm\.googleapis\.com$/,/^updates\.push\.services\.mozilla\.com$/,/^[a-z0-9-]+\.notify\.windows\.com$/,/^web\.push\.apple\.com$/];
export function isPushEndpoint(value){
  if(typeof value!=='string'||value.length>1000)return false;
  try{const url=new URL(value);return url.protocol==='https:'&&!url.port&&!url.username&&!url.password&&!url.hash&&HOSTS.some(host=>host.test(url.hostname));}catch(_){return false;}
}
export const isPushKeys=(p256dh,auth)=>typeof p256dh==='string'&&/^[A-Za-z0-9_-]{87}$/.test(p256dh)&&decode(p256dh)[0]===4&&typeof auth==='string'&&/^[A-Za-z0-9_-]{22}$/.test(auth);

export async function createPushKeys(){
  const pair=await subtle.generateKey(SIGN,true,['sign','verify']);
  return {publicKey:encode(await subtle.exportKey('raw',pair.publicKey)),privateKey:await subtle.exportKey('jwk',pair.privateKey)};
}
/** `fixed` は公式の例と照らし合わせる検査だけで使う。ふだんは毎回新しい鍵と塩を作る。 */
export async function encryptPush(message,{p256dh,auth},fixed){
  const client=decode(p256dh),pair=fixed?.pair??await subtle.generateKey(CURVE,true,['deriveBits']),salt=fixed?.salt??globalThis.crypto.getRandomValues(new Uint8Array(16));
  const own=new Uint8Array(await subtle.exportKey('raw',pair.publicKey));
  const shared=new Uint8Array(await subtle.deriveBits({name:'ECDH',public:await subtle.importKey('raw',client,CURVE,false,[])},pair.privateKey,256));
  const secret=await hkdf(decode(auth),shared,join(text.encode('WebPush: info\0'),client,own),32);
  const [content,nonce]=await Promise.all([hkdf(salt,secret,text.encode('Content-Encoding: aes128gcm\0'),16),hkdf(salt,secret,text.encode('Content-Encoding: nonce\0'),12)]);
  const sealed=await subtle.encrypt({name:'AES-GCM',iv:nonce},await subtle.importKey('raw',content,'AES-GCM',false,['encrypt']),join(text.encode(message),[2]));
  return join(salt,[0,0,16,0,own.length],own,new Uint8Array(sealed));
}
export async function pushAuthorization(endpoint,{publicKey,privateKey},subject,now=Date.now()){
  const part=value=>encode(text.encode(JSON.stringify(value)));
  const claim=part({typ:'JWT',alg:'ES256'})+'.'+part({aud:new URL(endpoint).origin,exp:Math.floor(now/1000)+12*3600,sub:subject});
  const signature=await subtle.sign({name:'ECDSA',hash:'SHA-256'},await subtle.importKey('jwk',privateKey,SIGN,false,['sign']),text.encode(claim));
  return `vapid t=${claim}.${encode(signature)}, k=${publicKey}`;
}
/** 結果は sent・gone（届け先が無くなった）・failed のどれか。 */
export async function sendPush({device,message,keys,subject,ttl,fetchImpl=globalThis.fetch,timeout=10000}){
  if(!isPushEndpoint(device.endpoint))return 'gone';
  try{
    const body=await encryptPush(JSON.stringify(message),device);
    const response=await fetchImpl(device.endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(timeout),body,
      headers:{Authorization:await pushAuthorization(device.endpoint,keys,subject),'Content-Encoding':'aes128gcm','Content-Type':'application/octet-stream',TTL:String(ttl),Urgency:'high'}});
    await response.body?.cancel();
    return response.ok?'sent':[404,410].includes(response.status)?'gone':'failed';
  }catch(_){return 'failed';}
}
