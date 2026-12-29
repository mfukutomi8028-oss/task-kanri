import test from 'node:test';
import assert from 'node:assert/strict';
import {createPushKeys,encryptPush,isPushEndpoint,isPushKeys,pushAuthorization,sendPush} from '../security/web-push.mjs';

const {subtle}=globalThis.crypto,decode=value=>new Uint8Array(Buffer.from(value,'base64url'));
// RFC 8291 付録Aの公開の例。
const RFC={message:'When I grow up, I want to be a watermelon',auth:'BTBZMqHH6r4Tts7J_aSIgg',salt:'DGv6ra1nlYgDCS1FRnbzlw',
  serverPublic:'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',serverPrivate:'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
  clientPublic:'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  body:'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN'};
const endpoint='https://fcm.googleapis.com/fcm/send/synthetic';

test('公式の例と同じ暗号文になる',async()=>{
  const raw=decode(RFC.serverPublic),part=(from,to)=>Buffer.from(raw.slice(from,to)).toString('base64url'),jwk={kty:'EC',crv:'P-256',x:part(1,33),y:part(33,65)};
  const pair={publicKey:await subtle.importKey('raw',raw,{name:'ECDH',namedCurve:'P-256'},true,[]),privateKey:await subtle.importKey('jwk',{...jwk,d:RFC.serverPrivate},{name:'ECDH',namedCurve:'P-256'},false,['deriveBits'])};
  const body=await encryptPush(RFC.message,{p256dh:RFC.clientPublic,auth:RFC.auth},{pair,salt:decode(RFC.salt)});
  assert.equal(Buffer.from(body).toString('base64url'),RFC.body);
  assert.notDeepEqual(await encryptPush(RFC.message,{p256dh:RFC.clientPublic,auth:RFC.auth}),await encryptPush(RFC.message,{p256dh:RFC.clientPublic,auth:RFC.auth}),'毎回違う鍵と塩を使う');
});

test('差出人の印は、公開の鍵で確かめられ、送り先ごとに違う',async()=>{
  const keys=await createPushKeys(),value=await pushAuthorization(endpoint,keys,'https://board.example.test',1e12);
  const [,head,claims,signature,shown]=/^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(value);
  assert.equal(shown,keys.publicKey);assert.equal(JSON.parse(Buffer.from(head,'base64url')).alg,'ES256');
  assert.deepEqual(JSON.parse(Buffer.from(claims,'base64url')),{aud:'https://fcm.googleapis.com',exp:1e9+43200,sub:'https://board.example.test'});
  const verifier=await subtle.importKey('raw',decode(keys.publicKey),{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
  assert.equal(await subtle.verify({name:'ECDSA',hash:'SHA-256'},verifier,decode(signature),new TextEncoder().encode(`${head}.${claims}`)),true);
});

test('配信サービス以外の住所には送らない',async()=>{
  for(const value of ['https://web.push.apple.com/x','https://wns2-sg2p.notify.windows.com/w/?token=x','https://updates.push.services.mozilla.com/wpush/v2/x',endpoint])assert.equal(isPushEndpoint(value),true,value);
  for(const value of ['http://fcm.googleapis.com/x','https://fcm.googleapis.com.example.test/x','https://169.254.169.254/latest','https://user@fcm.googleapis.com/x','https://fcm.googleapis.com:8443/x','https://a.b.notify.windows.com/x','x',null])assert.equal(isPushEndpoint(value),false,String(value));
  assert.equal(isPushKeys(RFC.clientPublic,RFC.auth),true);assert.equal(isPushKeys('A'.repeat(87),RFC.auth),false);assert.equal(isPushKeys(RFC.clientPublic,'x'),false);
  let called=0;const keys=await createPushKeys(),device={endpoint,p256dh:RFC.clientPublic,auth:RFC.auth};
  const send=(change,status)=>sendPush({device:{...device,...change},message:{k:'x'},keys,subject:'https://board.example.test',ttl:60,fetchImpl:async(_,options)=>{called++;assert.equal(options.redirect,'error');if(!status)throw Error('net');return new Response(null,{status});}});
  assert.equal(await send({endpoint:'https://example.test/'},201),'gone');assert.equal(called,0);
  assert.deepEqual(await Promise.all([send({},201),send({},410),send({},404),send({},500),send({},0)]),['sent','gone','gone','failed','failed']);
});
