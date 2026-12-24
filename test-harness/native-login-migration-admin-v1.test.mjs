import test from 'node:test';
import assert from 'node:assert/strict';
import {createNativeLoginMigrationAdmin,migrationAdminProject,parseMigrationAdminArgs} from '../security/native-login-migration-admin.mjs';
import {legacyFixtureNames as names,legacyRoomSnapshot} from './native-login-legacy-room-fixture-v1.mjs';

const roomId='課内 共有';
const mappings=()=>[{displayName:names.member,uid:'uidA'},{displayName:names.colleague,uid:'uidB'},{displayName:names.former,uid:null}];
// In-memory database with the few calls that the CLI uses. RTDB keeps no empty
// objects, so a removed last child removes its parents as well.
function memory(source){
 const roots={room:'rooms',privateData:'boardPrivateV1',access:'boardAccessV1',messagingAccess:'messagingAccessV1',messagingRoster:'messagingRosterV1',messagingContent:'messagingV1'};
 const data={},updates=[],hooks={};
 const put=(path,value)=>{
  const keys=path.split('/'),chain=[data];
  for(const key of keys.slice(0,-1))chain.push(chain.at(-1)[key]??={});
  if(value===null)delete chain.at(-1)[keys.at(-1)];else chain.at(-1)[keys.at(-1)]=structuredClone(value);
  for(let i=chain.length-1;i>0;i--)if(!Object.keys(chain[i]).length)delete chain[i-1][keys[i-1]];
 };
 // The SDK exports a list as a keyed object, and a prioritized leaf as .value.
 const exported=value=>value===null||typeof value!=='object'?value:Object.fromEntries(Object.entries(value).map(([key,child])=>[key,hooks.priority===key?{'.value':child,'.priority':1}:exported(child)]));
 const read=path=>structuredClone(path.split('/').reduce((node,key)=>node?.[key],data)??null);
 for(const [name,root] of Object.entries(roots))if(source&&source[name]!==null)put(root+'/'+source.roomId,source[name]);
 return {put,read,updates,hooks,ref:path=>({
  async get(){hooks.get?.(path);const value=read(path);return {val:()=>value,exportVal:()=>exported(value)};},
  async update(paths){updates.push(Object.keys(paths));for(const [key,value] of Object.entries(paths))put(key,value);hooks.update?.();}
 })};
}
const setup=()=>{const {snapshot,ids}=legacyRoomSnapshot({roomId}),db=memory(snapshot);return {before:snapshot,ids,db,admin:createNativeLoginMigrationAdmin(db)};};
const live=async admin=>(await admin.snapshot(roomId)).snapshot;

test('arguments name one exact target, and a production target never accepts emulator settings',()=>{
 const base=['--project','demo-task-kanri-native-login','--room',roomId,'--emulator'];
 assert.deepEqual(parseMigrationAdminArgs(['stage','--before','b','--mappings','m',...base]),{action:'stage',projectId:'demo-task-kanri-native-login',emulator:true,apply:false,roomId,files:['b','m']});
 for(const args of [[],['stage',...base],['snapshot','--output','o','--apply',...base],['restore','--snapshot','s',...base,'--room','x'],['delete',...base],['snapshot','--output','o','--project','task-kanri-2ad16','--room',roomId,'--emulator'],['snapshot','--output','o','--project','other','--room',roomId]])assert.throws(()=>parseMigrationAdminArgs(args));
 assert.throws(()=>migrationAdminProject('task-kanri-2ad16',false,{FIREBASE_DATABASE_EMULATOR_HOST:'127.0.0.1:9017'}));
 assert.throws(()=>migrationAdminProject('demo-task-kanri-native-login',true,{}));
});
test('stage is a dry run by default, writes once, keeps every legacy record, and can be undone exactly',async()=>{
 const {before,db,admin}=setup(),input={roomId,before,mappings:mappings()};
 assert.deepEqual(await live(admin),before);
 const dry=await admin.stage(input);assert.equal(dry.status,'ok',JSON.stringify(dry));assert.equal(dry.changed,false);assert.equal(db.updates.length,0);
 const applied=await admin.stage(input,{apply:true});assert.equal(applied.status,'ok');assert.equal(applied.changed,true);assert.equal(db.updates.length,1);
 assert.doesNotMatch(JSON.stringify(applied),/検証|確認|退職|合成|uid[AB]/);
 const staged=await live(admin);
 for(const [key,value] of Object.entries(before.room))if(key!=='meta')assert.deepEqual(staged.room[key],value,key);
 const {sharedV1,...legacyMeta}=staged.room.meta;assert.deepEqual(legacyMeta,before.room.meta);assert.deepEqual(Object.keys(staged.privateData),['uidA','uidB']);
 for(const key of ['access','messagingAccess','messagingRoster','messagingContent'])assert.deepEqual(staged[key],before[key]);
 // A repeated stage finds the destination in use.
 assert.equal((await admin.stage(input,{apply:true})).status,'source-changed');assert.equal(db.updates.length,1);
 assert.equal((await admin.unstage(input)).status,'ok');assert.equal(db.updates.length,1);
 assert.equal((await admin.unstage(input,{apply:true})).status,'ok');assert.deepEqual(await live(admin),before);
});
test('stage refuses changed source data, unfilled owners, another room and a source that needs review',async()=>{
 const changed=setup();changed.db.put('rooms/'+roomId+'/tasks/open/title','別の内容');
 assert.equal((await changed.admin.stage({roomId,before:changed.before,mappings:mappings()},{apply:true})).status,'source-changed');
 const {before,db,admin}=setup();
 const unfilled=mappings();unfilled[2].uid='';assert.equal((await admin.stage({roomId,before,mappings:unfilled},{apply:true})).status,'preflight-review');
 assert.equal((await admin.stage({roomId:'別の部屋',before,mappings:mappings()},{apply:true})).status,'invalid-input');
 const broken=structuredClone(before);broken.room.tasks.open.revision=0;assert.equal((await admin.stage({roomId,before:broken,mappings:mappings()},{apply:true})).status,'preflight-review');
 assert.equal(db.updates.length+changed.db.updates.length,0);
});
test('unstage refuses to remove anything once a formal or legacy record has changed',async()=>{
 for(const path of ['boardPrivateV1/'+roomId+'/uidA/todos/mine/text','rooms/'+roomId+'/tasks/open/title','boardPrivateV1/'+roomId+'/uidB/statusSettings/revision']){
  const {before,db,admin}=setup(),input={roomId,before,mappings:mappings()};await admin.stage(input,{apply:true});db.put(path,'利用開始後の変更');
  assert.equal((await admin.unstage(input,{apply:true})).status,'formal-data-changed',path);assert.equal(db.updates.length,1);
 }
});
test('restore recreates all branches in an empty destination only',async()=>{
 const {before,admin}=setup();await admin.stage({roomId,before,mappings:mappings()},{apply:true});const backup=await live(admin);
 assert.equal((await admin.restore({roomId,snapshot:backup},{apply:true})).status,'destination-not-empty');
 const empty=memory(),target=createNativeLoginMigrationAdmin(empty);
 assert.equal((await target.restore({roomId,snapshot:backup})).changed,false);assert.equal(empty.updates.length,0);
 assert.equal((await target.restore({roomId,snapshot:backup},{apply:true})).status,'ok');assert.deepEqual(await live(target),backup);
 // One leftover branch is enough to refuse.
 const leftover=memory();leftover.put('messagingRosterV1/'+roomId,{revision:1});
 assert.equal((await createNativeLoginMigrationAdmin(leftover).restore({roomId,snapshot:backup},{apply:true})).status,'destination-not-empty');
 assert.equal((await target.restore({roomId,snapshot:{...backup,messagingContent:undefined}},{apply:true})).status,'invalid-input');
});
test('active writers, priorities and failed reads never produce a snapshot or a write',async()=>{
 const moving=setup();let serial=0;moving.db.hooks.get=path=>{if(path.startsWith('rooms/'))moving.db.put('rooms/'+roomId+'/tasks/open/updatedAt',100+(++serial));};
 assert.deepEqual(await moving.admin.snapshot(roomId),{status:'writers-active',changed:false});
 const prioritized=setup();prioritized.db.hooks.priority='title';assert.deepEqual(await prioritized.admin.snapshot(roomId),{status:'priority-present',changed:false});
 const failing=setup();failing.db.hooks.get=()=>{throw new Error('PRIVATE '+roomId);};assert.deepEqual(await failing.admin.stage({roomId,before:failing.before,mappings:mappings()},{apply:true}),{status:'unavailable',changed:false});
 // The write happened, but the read-back differs: report it as changed.
 const {before,db,admin}=setup();db.hooks.update=()=>db.put('rooms/'+roomId+'/meta/sharedV1/roomName','x');
 const r=await admin.stage({roomId,before,mappings:mappings()},{apply:true});assert.equal(r.status,'readback-mismatch');assert.equal(r.changed,true);
 // The read-back itself fails: the operator must not believe that nothing happened.
 const lost=setup();lost.db.hooks.update=()=>{lost.db.hooks.get=()=>{throw new Error('offline');};};
 const unknown=await lost.admin.stage({roomId,before:lost.before,mappings:mappings()},{apply:true});assert.equal(unknown.status,'outcome-unknown');assert.equal(unknown.changed,true);
});
