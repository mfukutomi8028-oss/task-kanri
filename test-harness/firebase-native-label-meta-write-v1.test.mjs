// Isolated demo emulator only. Do not load production credentials or data.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertSucceeds,assertFails} from '@firebase/rules-unit-testing';
import {get,ref,set,update} from 'firebase/database';
const projectId='demo-task-kanri-native-login',host='127.0.0.1',port=9017;
if(process.env.FIREBASE_DATABASE_EMULATOR_HOST!==host+':'+port||process.env.GCLOUD_PROJECT!==projectId)throw Error('Dedicated demo emulator required');
const rules=readFileSync(new URL('../security/database.rules.firebase-native-login-v1.candidate.json',import.meta.url),'utf8');
const path='rooms/room-a/meta/sharedV1';
const seed={users:{n_alice:{name:'Alice',position:0},n_bob:{name:'Bob',position:1},n_chief:{name:'Chief',position:2}},userColors:{n_alice:{name:'Alice',color:'#123456'}},categories:{n_pc:{name:'PC',position:0},'n_web%2Fhp':{name:'Web/HP',position:1}},usersUpdatedAt:10,categoriesUpdatedAt:11,_revisions:{users:1,userColors:2,usersUpdatedAt:3,categories:4,categoriesUpdatedAt:5}};
const cat={categoriesUpdatedAt:12,'_revisions/categories':5,'_revisions/categoriesUpdatedAt':6};
const roster={usersUpdatedAt:12,'_revisions/users':2,'_revisions/userColors':3,'_revisions/usersUpdatedAt':4};
const member=(displayName,role,approved=true)=>({displayName,role,approved});

test('stable label records enforce role, identity, deletion and revision boundaries',{timeout:120000},async t=>{
  const env=await initializeTestEnvironment({projectId,database:{host,port,rules}});
  try{
    const privileged=fn=>env.withSecurityRulesDisabled(ctx=>fn(ctx.database()));
    const who=(uid,claims={})=>env.authenticatedContext(uid,{email_verified:true,firebase:{sign_in_provider:'password'},...claims});
    const alice=who('alice'),chief=who('chief');
    const at=(ctx,p=path)=>ref(ctx.database(),p);
    const read=async()=>{let value;await privileged(async db=>{value=(await get(ref(db,path))).val();});return value;};
    const restore=()=>privileged(db=>set(ref(db),{boardAccessV1:{'room-a':{alice:member('Alice','editor'),bob:member('Bob','viewer'),chief:member('Chief','admin'),revoked:member('Revoked','admin',false)},'room-b':{chief:member('Chief','viewer')}},rooms:{'room-a':{meta:{sharedV1:seed,statusesByUser:{Bob:['private']}}},'room-b':{meta:{sharedV1:seed}}}}));
    const addCat={...cat,'categories/n_web%252fhp':{name:'Web%2FHP',position:2},'categories/n_pc/position':1,'categories/n_web%2Fhp/position':0};
    const addUser={...roster,'users/n_10':{name:'10',position:3},'userColors/n_10':{name:'10',color:'#abc'}};
    await t.test('editor can reorder/add categories but only admin can change roster and colors',async()=>{
      await restore();
      for(const ctx of [who('bob'),who('revoked'),who('outsider'),who('alice',{email_verified:false}),who('alice',{firebase:{sign_in_provider:'anonymous'}}),env.unauthenticatedContext()])await assertFails(update(at(ctx),addCat));
      await assertFails(update(at(chief,'rooms/room-b/meta/sharedV1'),addCat));
      await assertFails(update(at(alice),addUser));
      await assertSucceeds(update(at(alice),addCat));await assertSucceeds(update(at(chief),addUser));
      const saved=await read();assert.deepEqual(saved.categories['n_web%252fhp'],{name:'Web%2FHP',position:2});assert.deepEqual(saved.categories['n_web%2Fhp'],{name:'Web/HP',position:0});assert.deepEqual(saved.users.n_10,{name:'10',position:3});assert.deepEqual(saved.userColors.n_10,{name:'10',color:'#abc'});assert.equal(saved.users.n_alice.name,'Alice');
    });
    await t.test('record removal, parent replacement and relabeling are denied even with correct revisions',async()=>{
      await restore();
      for(const patch of [{...cat,'categories/n_pc':null},{...cat,categories:{n_pc:{name:'PC',position:0}}},{...cat,'categories/n_pc/name':null},{...cat,'categories/n_pc/name':'pc'},{...cat,'categories/n_pc/name':'Other'},{...cat,'categories/n_pc/position':null}])await assertFails(update(at(alice),patch));
      for(const patch of [{...roster,'users/n_bob':null},{...roster,users:null},{...roster,'users/n_alice/name':'alice'},{...roster,'userColors/n_alice':null},{...roster,'userColors/n_alice/color':null}])await assertFails(update(at(chief),patch));
      assert.deepEqual(await read(),seed);
    });
    await t.test('forged keys and malformed records cannot bypass shape validation',async()=>{
      await restore();
      for(const patch of [{...cat,'categories/n_bad':{name:'PC',position:3}},{...cat,'categories/n_pc/extra':'x'},{...cat,'categories/n_pc/position':-1},{...cat,'categories/n_pc/position':0.5},{...cat,'categories/n_':{name:'',position:3}},{...cat,'categories/n_constructor':{name:'constructor',position:3}},{...cat,'categories/n_abcdef':{name:'abcdef',position:'3'}}])await assertFails(update(at(alice),patch));
      for(const color of ['url(x)','#xyz',3])await assertFails(update(at(chief),{...roster,'userColors/n_alice/color':color}));
      await assertFails(update(at(chief),{...roster,'userColors/n_wrong':{name:'Alice',color:'#abc'}}));
      assert.deepEqual(await read(),seed);
    });
    await t.test('missing/stale revisions and concurrent updates cannot both commit',async()=>{
      await restore();
      for(const patch of [{'categories/n_pc/position':1},{...addCat,'_revisions/categories':4},{...addCat,'_revisions/categoriesUpdatedAt':null},{...addCat,'_revisions/categoriesUpdatedAt':7},{...addUser,'_revisions/userColors':2}])await assertFails(update(at(chief),patch));
      const results=await Promise.allSettled([update(at(alice),addCat),update(at(chief),{...cat,'categories/n_new':{name:'New',position:2}})]);
      assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(results.filter(r=>r.status==='rejected').length,1);assert.equal((await read())._revisions.categories,5);await assertFails(update(at(chief),addCat));
    });
    await t.test('no mixed parent, private data or account approval write grant',async()=>{
      await restore();await assertFails(set(at(chief),seed));await assertFails(set(at(chief,path+'/_revisions'),seed._revisions));
      await assertFails(update(at(chief),{...addUser,statusesByUser:{Bob:['secret']}}));
      const full=Object.fromEntries(Object.entries(addUser).map(([k,v])=>[path+'/'+k,v]));
      await assertFails(update(ref(chief.database()),{...full,'boardAccessV1/room-a/bob/role':'admin'}));
      await privileged(db=>set(ref(db,'boardAccessV1/room-a/chief/approved'),false));await assertFails(update(at(chief),addUser));
      assert.deepEqual(await read(),seed);
    });
  }finally{await env.cleanup();}
});
