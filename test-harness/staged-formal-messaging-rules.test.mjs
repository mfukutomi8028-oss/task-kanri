import test from 'node:test';
import assert from 'node:assert/strict';
import * as candidate from '../security/staged-formal-messaging-rules.mjs';

const boardGrants=[
  ...['tasks','schedules','knowledge','businessMemos','taskStarts'].map(k=>`roomsV2/$roomId/shared/${k}/.read`),
  ...['todos','inbox','reminders'].map(k=>`roomsV2/$roomId/personal/$uid/${k}/.read`),
  'roomsV2/$roomId/access/members/$uid/.read'
];
const msg='messagingV1/$roomId/', personal=msg+'personal/$personId/$conversationId/$epoch/';
const control=msg+'control/$conversationId/', message=msg+'messages/$conversationId/$messageId/';
const messageGrants=[
  'messagingAccessV1/$roomId/$uid/.read','messagingControlV1/enabled/.read',
  control+'.read',control+'.write',message+'.read',message+'.write',
  personal+'preferences/.read',...['favorite','muted','archived','pinned'].map(k=>personal+'preferences/'+k+'/.write'),
  personal+'readCursor/.read',personal+'readCursor/.write',personal+'bookmarks/$messageId/.read',personal+'bookmarks/$messageId/.write',
  msg+'confirmationReceipts/$conversationId/$messageId/$round/.read',
  msg+'confirmationReceipts/$conversationId/$messageId/$round/$personId/.read',
  msg+'confirmationReceipts/$conversationId/$messageId/$round/$personId/.write',
  msg+'reactions/$conversationId/$messageId/.read',msg+'reactions/$conversationId/$messageId/$personId/.write',
  msg+'sharedPins/$conversationId/$messageId/.read',msg+'sharedPins/$conversationId/$messageId/.write',
  msg+'activity/$conversationId/.read',msg+'recordLinks/$type/$recordId/.read'
];
const get=(root,path)=>path.split('/').reduce((v,k)=>v?.[k],root);
function put(root,path,value){const keys=path.split('/'),last=keys.pop();let parent=root;for(const key of keys)parent=parent[key]??={};parent[last]=value;}
function fixture(){
  const board={rules:{'.read':false,'.write':false,roomsV2:{}}};
  const messaging={rules:{'.read':false,'.write':false,messagingAccessV1:{},messagingV1:{},messagingRosterV1:{'.read':false,'.write':false},messagingControlV1:{}}};
  for(const path of boardGrants)put(board.rules,path,'auth != null && auth.uid === $uid');
  for(const path of messageGrants)put(messaging.rules,path,'auth != null && data.exists()');
  put(messaging.rules,msg+'messages/$conversationId/.read',false);
  put(messaging.rules,msg+'messages/$conversationId/.indexOn',['createdAt']);
  put(messaging.rules,message+'confirmation/.validate','newData.exists()');
  return {board,messaging};
}
function build(f=fixture()){assert.equal(typeof candidate.createFormalMessagingRulesCandidate,'function','formal Rules composition not implemented');return candidate.createFormalMessagingRulesCandidate(f.board,f.messaging);}

test('combines the reviewed namespaces without a legacy rooms grant or mutating either source',()=>{
  const f=fixture(),before=structuredClone(f),out=build(f);
  assert.deepEqual(f,before);assert.deepEqual(Object.keys(out.rules).sort(),['.read','.write','messagingAccessV1','messagingControlV1','messagingRosterV1','messagingV1','roomsV2']);
  assert.equal(out.rules['.read'],false);assert.equal(out.rules['.write'],false);assert.equal(out.rules.rooms,undefined);
});
test('keeps the complete original rule expression and validation rather than replacing the membership checks',()=>{
  const f=fixture(),out=build(f).rules;
  for(const path of [...boardGrants,...messageGrants]){
    const source=get(path.startsWith('roomsV2')?f.board.rules:f.messaging.rules,path);
    assert.ok(get(out,path).endsWith(' && ('+source+')'),path);
  }
  assert.deepEqual(get(out,msg+'messages/$conversationId/.indexOn'),['createdAt']);
  assert.equal(get(out,msg+'messages/$conversationId/.read'),false);
  assert.equal(get(out,message+'confirmation/.validate'),'newData.exists()');
});
test('all protected paths require current authority; global control exposes only a formal token check',()=>{
  const out=build().rules;
  for(const path of [...boardGrants,...messageGrants.filter(p=>p!=='messagingControlV1/enabled/.read')]){
    const rule=get(out,path);assert.match(rule,/suspendedAt.*exists\(\)/);assert.match(rule,/suspendedByUid.*exists\(\)/);
    if(path.startsWith('messaging')){assert.match(rule,/messagingAccountUids/);assert.match(rule,/approved.*=== true/);assert.match(rule,/members.*viewer/);}
    if(path.startsWith(msg)){assert.match(rule,/messagingAccessV1.*personId/);assert.match(rule,/displayName/);}
  }
  const global=get(out,'messagingControlV1/enabled/.read');assert.match(global,/email_verified === true/);assert.match(global,/sign_in_provider === 'password'/);assert.doesNotMatch(global,/roomsV2/);
});
test('scoped proof is allowed only at the exact conversation or message grant with its matching scope',()=>{
  const out=build().rules;
  for(const path of messageGrants){const rule=get(out,path);const scoped=path.startsWith(control)||path.startsWith(message);
    assert.match(rule,/email_verified === true/);assert.match(rule,/sign_in_provider === 'password'/);
    assert.equal(rule.includes('auth.token.workboardFormalAccountV1 === true'),scoped,path);
    if(scoped){assert.match(rule,/auth.token.roomId === \$roomId/);assert.match(rule,/auth.token.conversationId === \$conversationId/);assert.match(rule,/auth.token.personId === /);}
    if(path.startsWith(message))assert.match(rule,/auth.token.messageId === \$messageId/);
  }
});
test('rejects new namespaces, root or ancestor grants, and unexpected new writable paths',()=>{
  const mutations=[f=>f.board.rules.rooms={'.read':true},f=>f.messaging.rules['.write']=true,f=>f.messaging.rules.$wildcard={'.read':true},f=>put(f.messaging.rules,msg+'.read','auth != null'),f=>put(f.messaging.rules,msg+'unexpected/.write','auth != null'),f=>put(f.board.rules,'roomsV2/$roomId/shared/tasks/.write','auth != null'),f=>put(f.messaging.rules,control+'.read',true)];
  for(const mutate of mutations){const f=fixture();mutate(f);assert.throws(()=>build(f),/Unexpected|Unsafe|Missing/);}
});
test('missing reviewed grant fails closed instead of silently producing an incomplete candidate',()=>{
  const f=fixture();delete f.messaging.rules.messagingControlV1.enabled['.read'];assert.throws(()=>build(f),/Missing/);
});

test('board data grants do not allow a scoped messaging override to act as a browser credential',()=>{
  const out=build().rules;
  for(const path of boardGrants){const rule=get(out,path);assert.match(rule,/auth.token.workboardFormalAccountV1 !== true/);assert.match(rule,/auth.token.workboardConversationMutationV1 !== true/);assert.match(rule,/auth.token.workboardMessageMutationV1 !== true/);}
});
