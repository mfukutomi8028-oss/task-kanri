// Synthetic integration only: existing loopback messaging emulator, never live data.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertFails,assertSucceeds} from '@firebase/rules-unit-testing';
import {get,ref,set,update} from 'firebase/database';
import {createFormalMessagingRulesCandidate} from '../security/staged-formal-messaging-rules.mjs';

if(process.env.FIREBASE_DATABASE_EMULATOR_HOST!=='127.0.0.1:9002')throw Error('Isolated messaging database emulator required');
const read=name=>JSON.parse(readFileSync(new URL('../security/'+name,import.meta.url),'utf8'));
const candidate=createFormalMessagingRulesCandidate(read('database.rules.v577.candidate.json'),read('database.rules.messaging.candidate.json'));
const env=await initializeTestEnvironment({projectId:'demo-task-kanri-messaging',database:{host:'127.0.0.1',port:9002,rules:JSON.stringify(candidate)}});
const roomId='roomA',uid='uidA',peerUid='uidB',alias='oldDevice',p='p_'+'a'.repeat(32),q='p_'+'b'.repeat(32);
const group='group_g_'+'c'.repeat(32),self='self_'+p;
const board='roomsV2/'+roomId,root='messagingV1/'+roomId,access='messagingAccessV1/'+roomId;
const identity=board+'/internal/identities/'+uid,reverse=board+'/internal/messagingAccountUids/'+p;
const task=board+'/shared/tasks/taskA',todo=board+'/personal/'+uid+'/todos/todoA';
const control=root+'/control/'+group,history=root+'/messages/'+group;
const msgId='msg_'+q+'_q_'+'1'.repeat(32),newId='msg_'+p+'_q_'+'2'.repeat(32),otherId='msg_'+p+'_q_'+'3'.repeat(32);
const item=history+'/'+msgId,newMessage=history+'/'+newId,otherMessage=history+'/'+otherId;
const favorite=root+'/personal/'+p+'/'+group+'/1000/preferences/favorite',peerFavorite=root+'/personal/'+q+'/'+group+'/1000/preferences/favorite';
const reaction=root+'/reactions/'+group+'/'+msgId+'/'+p;
const profile=(displayName,personId)=>({approved:true,displayName,personId});
const binding=(uid,displayName,personId)=>({uid,roomId,displayName,personId,approved:true,active:true});
const member=role=>({active:true,joinedAt:1000,role});
const message=(id,senderId)=>({id,senderId,createdAt:2000,body:'Synthetic message',revision:1,sendDigest:'a'.repeat(64)});
const browser=(id=uid,provider='password',verified=true,extra={})=>env.authenticatedContext(id,{email:id+'@example.invalid',email_verified:verified,firebase:{sign_in_provider:provider,identities:{email:[id+'@example.invalid']}},...extra});
const scopedMessage=(extra={})=>env.authenticatedContext(uid,{workboardFormalAccountV1:true,workboardMessageMutationV1:true,roomId,conversationId:group,personId:p,joinedAt:1000,messageId:newId,...extra});
const scopedConversation=(extra={})=>env.authenticatedContext(uid,{workboardFormalAccountV1:true,workboardConversationMutationV1:true,roomId,conversationId:self,personId:p,rosterRevision:1,...extra});
const path=(ctx,key)=>ref(ctx.database(),key);
const readAs=(ctx,key)=>get(path(ctx,key));
const writeAs=(ctx,key,value)=>set(path(ctx,key),value);
const adminSet=(key,value)=>env.withSecurityRulesDisabled(admin=>writeAs(admin,key,value));
const adminUpdate=(key,value)=>env.withSecurityRulesDisabled(admin=>update(path(admin,key),value));
const fullRoom=()=>env.withSecurityRulesDisabled(async admin=>(await readAs(admin,'/')).val());
const selfControl={id:self,roomId,kind:'self',status:'active',revision:1,createdAt:2000,updatedAt:2000,members:{[p]:member('owner')}};

try{
  await adminSet('/',{
    rooms:{[roomId]:{meta:{secret:'Legacy data'}}},
    roomsV2:{[roomId]:{access:{members:{[uid]:'editor',[peerUid]:'viewer',[alias]:'editor'}},internal:{identities:{[uid]:profile('Alice',p),[peerUid]:profile('Bob',q),[alias]:profile('Alice',p)},messagingAccountUids:{[p]:uid,[q]:peerUid}},shared:{tasks:{taskA:{title:'Board task'}}},personal:{[uid]:{todos:{todoA:{text:'Private ToDo'}}},[peerUid]:{todos:{todoB:{text:'Peer ToDo'}}}}}},
    messagingControlV1:{enabled:true},messagingRosterV1:{[roomId]:{revision:1,people:{[p]:{displayName:'Alice'},[q]:{displayName:'Bob'}}}},
    messagingAccessV1:{[roomId]:{[uid]:binding(uid,'Alice',p),[peerUid]:binding(peerUid,'Bob',q),[alias]:binding(alias,'Alice',p)}},
    messagingV1:{[roomId]:{control:{[group]:{kind:'group',status:'active',revision:1,members:{[p]:member('owner'),[q]:member('member')}}},messages:{[group]:{[msgId]:message(msgId,q)}}}}
  });
  // Positive direct SDK reads/writes and isolation of unrelated data.
  const alice=browser(),bob=browser(peerUid);
  assert.equal((await assertSucceeds(readAs(alice,item))).val().body,'Synthetic message');
  await assertSucceeds(readAs(alice,control));await assertSucceeds(readAs(alice,task));await assertSucceeds(readAs(alice,todo));
  await assertSucceeds(readAs(alice,access+'/'+uid));await assertSucceeds(readAs(alice,'messagingControlV1/enabled'));
  await assertSucceeds(writeAs(alice,favorite,true));await assertSucceeds(writeAs(alice,reaction,'like'));
  await assertFails(readAs(bob,todo));await assertFails(writeAs(alice,peerFavorite,true));
  for(const key of ['/',root,history,access,board,board+'/internal','rooms/'+roomId+'/meta'])await assertFails(readAs(alice,key));
  await assertFails(writeAs(alice,'rooms/'+roomId+'/meta/secret','Changed'));
  await assertFails(writeAs(alice,task,{title:'Direct write not authorized'}));
  await assertFails(writeAs(alice,access+'/'+uid+'/approved',true));
  await assertFails(writeAs(alice,reverse,alias));
  // A stale binding alone is insufficient. Wrong credentials or reverse mapping deny.
  for(const ctx of [env.unauthenticatedContext(),browser(uid,'anonymous'),browser(uid,'password',false),browser(uid,'google.com'),browser(alias)]){
    await assertFails(readAs(ctx,item));await assertFails(readAs(ctx,control));await assertFails(writeAs(ctx,favorite,false));await assertFails(writeAs(ctx,reaction,'thanks'));
  }
  await assertFails(readAs(browser(uid,'anonymous'),'messagingControlV1/enabled'));
  // Existing scoped server tokens alone are insufficient. The new formal
  // attestation can only act on the precise message or conversation path.
  const server=scopedMessage(),legacyServer=scopedMessage({workboardFormalAccountV1:false});
  await assertFails(writeAs(legacyServer,newMessage,message(newId,p)));
  await assertFails(readAs(server,item));await assertFails(readAs(server,task));await assertFails(readAs(server,todo));
  await assertFails(writeAs(server,otherMessage,message(otherId,p)));
  await assertFails(writeAs(scopedMessage({personId:q}),newMessage,message(newId,p)));
  await assertFails(writeAs(scopedMessage({workboardConversationMutationV1:true}),newMessage,message(newId,p)));
  await assertSucceeds(readAs(server,newMessage));await assertSucceeds(writeAs(server,newMessage,message(newId,p)));
  assert.equal((await assertSucceeds(readAs(browser(),newMessage))).val().senderId,p);
  await assertFails(writeAs(scopedConversation({workboardFormalAccountV1:false}),root+'/control/'+self,selfControl));
  await assertSucceeds(writeAs(scopedConversation(),root+'/control/'+self,selfControl));
  // Revoke the board authority while the old device flags and scoped credentials
  // remain active. Neither ordinary reads nor server-scoped commits may proceed.
  await adminUpdate(identity,{approved:false,suspendedAt:3000,suspendedByUid:peerUid});
  const stopped=await fullRoom();
  await assertFails(readAs(browser(),item));await assertFails(readAs(browser(),task));await assertFails(readAs(browser(),todo));
  await assertFails(writeAs(browser(),favorite,false));await assertFails(writeAs(browser(),reaction,'thanks'));
  await assertFails(writeAs(scopedMessage({messageId:otherId}),otherMessage,message(otherId,p)));
  await assertFails(writeAs(scopedConversation(),root+'/control/'+self,{...selfControl,revision:2,updatedAt:2001}));
  assert.deepEqual(await fullRoom(),stopped);
  // Accidental reapproval alone cannot clear the suspension fence.
  await adminSet(identity+'/approved',true);
  await assertFails(readAs(browser(),item));await assertFails(readAs(browser(),task));
  await assertFails(writeAs(scopedMessage({messageId:otherId}),otherMessage,message(otherId,p)));
  assert.equal((await assertSucceeds(readAs(browser(peerUid),item))).val().body,'Synthetic message');
  assert.equal((await assertSucceeds(readAs(browser(peerUid),task))).val().title,'Board task');
  // Synthetic setup only: clear suspension markers to test the other predicates.
  await adminUpdate(identity,{suspendedAt:null,suspendedByUid:null});
  await adminSet(reverse,alias);await assertFails(readAs(browser(),item));await assertFails(writeAs(browser(),favorite,false));
  await adminSet(reverse,uid);await adminSet(access+'/'+uid+'/displayName','Wrong name');await assertFails(readAs(browser(),item));
  await adminSet(access+'/'+uid+'/displayName','Alice');await assertSucceeds(readAs(browser(),item));
  await adminSet('messagingControlV1/enabled',false);await assertFails(readAs(browser(),item));await assertFails(writeAs(browser(),favorite,false));
  assert.equal((await assertSucceeds(readAs(browser(),'messagingControlV1/enabled'))).val(),false);
  console.log('FORMAL_MESSAGING_COMBINED_RULES_EMULATOR_OK: synthetic only');
}finally{await env.cleanup();}
