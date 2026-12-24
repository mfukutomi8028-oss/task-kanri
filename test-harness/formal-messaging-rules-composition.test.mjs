import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as candidate from '../security/compose-formal-messaging-rules.mjs';

const original="root.child('messagingControlV1').child('enabled').val() === true && auth != null";
const room='messagingV1/$roomId/';
const grants=[
 'messagingAccessV1/$roomId/$uid/.read',
 room+'control/$conversationId/.read',room+'control/$conversationId/.write',
 room+'messages/$conversationId/$messageId/.read',room+'messages/$conversationId/$messageId/.write',
 room+'personal/$personId/$conversationId/$epoch/preferences/.read',
 ...['favorite','muted','archived','pinned'].map(k=>room+'personal/$personId/$conversationId/$epoch/preferences/'+k+'/.write'),
 ...['readCursor','bookmarks/$messageId'].flatMap(k=>['.read','.write'].map(a=>room+'personal/$personId/$conversationId/$epoch/'+k+'/'+a)),
 ...['confirmationReceipts/$conversationId/$messageId/$round','confirmationReceipts/$conversationId/$messageId/$round/$personId','reactions/$conversationId/$messageId','reactions/$conversationId/$messageId/$personId','sharedPins/$conversationId/$messageId','activity/$conversationId','recordLinks/$type/$recordId'].flatMap((k,i)=>[0,2,5,6].includes(i)?[room+k+'/.read']:i===3?[room+k+'/.write']:[room+k+'/.read',room+k+'/.write']),
 'messagingControlV1/enabled/.read'
];
// Synthetic structural fixtures, not a Firebase Rules interpreter.
function assign(root,path,value){const parts=path.split('/'),last=parts.pop();let node=root;for(const part of parts)node=node[part]??={};node[last]=value;}
function at(root,path){return path.split('/').reduce((n,k)=>n?.[k],root);}
function fixture(){
 const base={rules:{'.read':false,'.write':false,boardAccessV1:{$roomId:{$uid:{'.read':"auth != null && auth.uid === $uid",'.write':false}}},rooms:{$roomId:{tasks:{'.read':false}}},boardPrivateV1:{$roomId:{$uid:{'.read':false}}}}};
 const messaging={rules:{'.read':false,'.write':false,messagingAccessV1:{},messagingV1:{},messagingRosterV1:{'.read':false,'.write':false},messagingControlV1:{'.read':false,'.write':false}}};
 for(const path of grants)assign(messaging.rules,path,path==='messagingControlV1/enabled/.read'?'auth != null':original);
 assign(messaging.rules,room+'messages/$conversationId/.read',false);
 assign(messaging.rules,room+'messages/$conversationId/.write',false);
 assign(messaging.rules,linkWrite,false);
 assign(messaging.rules,room+'personal/$personId/$conversationId/$epoch/preferences/favorite/.validate','newData.isBoolean()');
 return {base,messaging};
}
const compose=({base,messaging})=>{assert.equal(typeof candidate.composeFormalMessagingRules,'function','missing composition');return candidate.composeFormalMessagingRules(base,messaging);};
const dataRead=room+'messages/$conversationId/$messageId/.read';
const favorite=room+'personal/$personId/$conversationId/$epoch/preferences/favorite/.write';
const linkWrite=room+'recordLinks/$type/$recordId/.write';
const serverWrites=[room+'control/$conversationId/.write',room+'messages/$conversationId/$messageId/.write'];

test('retains existing native branches without mutating either input',()=>{
 const f=fixture(),before=structuredClone(f),result=compose(f);
 assert.deepEqual(f,before);
 for(const k of Object.keys(f.base.rules))assert.deepEqual(result.rules[k],f.base.rules[k]);
 assert.equal(at(result.rules,room+'messages/$conversationId/.read'),false);
 assert.equal(at(result.rules,room+'messages/$conversationId/.write'),false);
 assert.equal(at(result.rules,room+'personal/$personId/$conversationId/$epoch/preferences/favorite/.validate'),'newData.isBoolean()');
});
const claims=["auth.token.workboardMessageMutationV1 === true && auth.token.workboardConversationMutationV1 !== true","auth.token.workboardConversationMutationV1 === true && auth.token.workboardMessageMutationV1 !== true"];
test('every protected grant requires current membership, binding and roster; only exact server rows accept a server claim',()=>{
 const result=compose(fixture()),serverRows=[...serverWrites,...serverWrites.map(path=>path.replace('.write','.read'))];
 for(const path of grants.filter(p=>p.startsWith(room))){
  const rule=at(result.rules,path),write=serverWrites.includes(path);
  assert.equal(rule.includes("auth.token.email_verified === true"),!write,path);
  assert.equal(rule.includes("auth.token.firebase.sign_in_provider === 'password'"),!write,path);
  assert.equal(rule.includes("auth.token.workboardMessageMutationV1 !== true && auth.token.workboardConversationMutationV1 !== true"),!write,path);
  for(const claim of claims)assert.equal(rule.includes(claim),serverRows.includes(path),path);
  assert.ok(rule.includes("root.child('boardAccessV1').child($roomId).child(auth.uid).child('approved').val() === true"));
  assert.ok(rule.includes("root.child('messagingRosterV1').child($roomId).child('people')"));
  assert.ok(rule.includes("root.child('messagingAccessV1').child($roomId).child(auth.uid).child('active').val() === true"));
  assert.ok(rule.endsWith(' && ('+original+')'));
 }
});
test('approval details are own-leaf only and can be read before a messaging binding exists',()=>{
 const result=compose(fixture()),rule=at(result.rules,'messagingAccessV1/$roomId/$uid/.read');
 assert.ok(rule.includes('auth.uid === $uid'));assert.ok(rule.includes("root.child('boardAccessV1')"));
 assert.ok(!rule.includes("root.child('messagingAccessV1')"));
 assert.equal(at(result.rules,'messagingRosterV1/.read'),false);
});
test('the global stop flag requires verified password but does not guess a room',()=>{
 const rule=at(compose(fixture()).rules,'messagingControlV1/enabled/.read');
 assert.ok(rule.includes("auth.token.firebase.sign_in_provider === 'password'"));
 assert.ok(!rule.includes('$roomId'));
});
test('rejects unreviewed positive grant at a parent or a new leaf',()=>{
 for(const path of [room+'.read',room+'new/$id/.write','messagingAccessV1/$roomId/.read']){
  const f=fixture();assign(f.messaging.rules,path,original);assert.throws(()=>compose(f),/grant/i);
 }
});
test('rejects missing or unconditional replacement of a reviewed grant',()=>{
 for(const value of [false,true,'true','auth != null']){
  const f=fixture();assign(f.messaging.rules,dataRead,value);assert.throws(()=>compose(f),/grant/i);
 }
});
test('rejects root grants, wildcard, overlapping namespaces and changed membership write boundary',()=>{
 assert.equal(typeof candidate.composeFormalMessagingRules,'function','missing composition');
 for(const change of [f=>{f.base.rules['.read']=true;},f=>{f.messaging.rules['.write']='true';},f=>{f.base.rules.$any={};},f=>{f.base.rules.messagingV1={};},f=>{f.base.rules.boardAccessV1.$roomId.$uid['.write']=true;},f=>{f.base.rules.boardAccessV1.$roomId['.write']=true;},f=>{f.messaging.rules.rooms={};}]){
  const f=fixture();change(f);assert.throws(()=>compose(f));
 }
});
test('a record link opens for direct members only and needs its reviewed closed boundary',()=>{
 const rule=at(compose(fixture()).rules,linkWrite);
 for(const part of ["root.child('messagingControlV1').child('enabled').val() === true","auth.token.email_verified === true","auth.token.workboardMessageMutationV1 !== true","child('messagingRosterV1')",'!data.exists()'])assert.ok(rule.includes(part),part);
 for(const value of [undefined,true,original]){const f=fixture();assign(f.messaging.rules,linkWrite,value);assert.throws(()=>compose(f));}
});
test('the composed candidate stays within the approved 400000-byte development budget',()=>{
 const [native,messaging]=['firebase-native-login-v1','messaging'].map(name=>JSON.parse(readFileSync(new URL('../security/database.rules.'+name+'.candidate.json',import.meta.url),'utf8')));
 const bytes=Buffer.byteLength(JSON.stringify(candidate.composeFormalMessagingRules(native,messaging)));
 assert.ok(bytes<=400000,'composed Rules are '+bytes+' bytes');
});
