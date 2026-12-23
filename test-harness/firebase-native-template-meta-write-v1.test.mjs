// Candidate Rules contract; isolated demo emulator only, never production data.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertSucceeds,assertFails} from '@firebase/rules-unit-testing';
import {get,ref,set,update} from 'firebase/database';
const projectId='demo-task-kanri-native-login',host='127.0.0.1',port=9017;
if(process.env.FIREBASE_DATABASE_EMULATOR_HOST!==host+':'+port||process.env.GCLOUD_PROJECT!==projectId)throw Error('Dedicated demo emulator required');
const rules=readFileSync(new URL('../security/database.rules.firebase-native-login-v1.candidate.json',import.meta.url),'utf8');
const path='rooms/room-a/meta/sharedV1';
const row=(id,position)=>({id,name:'Name',title:'Title',category:'IT',priority:'\u4e2d',tags:'',description:'A\nB',checklist:'',position});
const first={t_old:row('old',0)},second={t_old:row('old',0),t_new:row('new',1)};
const seed={users:['Alice','Bob','Chief'],categories:['IT'],taskTemplates:first,taskTemplatesUpdatedAt:10,_revisions:{taskTemplates:2,taskTemplatesUpdatedAt:4}};
const patch={taskTemplates:second,taskTemplatesUpdatedAt:11,'_revisions/taskTemplates':3,'_revisions/taskTemplatesUpdatedAt':5};
const member=(displayName,role,approved=true)=>({displayName,role,approved});

test('stable template records use scoped role and revision checks',{timeout:120000},async t=>{
  const env=await initializeTestEnvironment({projectId,database:{host,port,rules}});
  try{
    const privileged=fn=>env.withSecurityRulesDisabled(ctx=>fn(ctx.database()));
    const who=(uid,claims={})=>env.authenticatedContext(uid,{email_verified:true,firebase:{sign_in_provider:'password'},...claims});
    const alice=who('alice'),chief=who('chief');
    const at=(ctx,p=path)=>ref(ctx.database(),p);
    const read=async()=>{let value;await privileged(async db=>{value=(await get(ref(db,path))).val();});return value;};
    const restore=()=>privileged(db=>set(ref(db),{boardAccessV1:{'room-a':{alice:member('Alice','editor'),bob:member('Bob','viewer'),chief:member('Chief','admin'),revoked:member('Revoked','editor',false)},'room-b':{alice:member('Alice','viewer')}},rooms:{'room-a':{meta:{sharedV1:seed,statusesByUser:{Bob:['private']}}},'room-b':{meta:{sharedV1:seed}}}}));
    await t.test('only approved editor or admin can create, edit and remove a template with revision pair',async()=>{
      await restore();
      for(const ctx of [who('bob'),who('revoked'),who('outsider'),who('alice',{email_verified:false}),who('alice',{firebase:{sign_in_provider:'anonymous'}}),env.unauthenticatedContext()])await assertFails(update(at(ctx),patch));
      await assertFails(update(at(alice,'rooms/room-b/meta/sharedV1'),patch));
      await assertSucceeds(update(at(alice),patch));
      await assertSucceeds(update(at(chief),{taskTemplates:{t_new:{...row('new',0),title:'Edited'}},taskTemplatesUpdatedAt:12,'_revisions/taskTemplates':4,'_revisions/taskTemplatesUpdatedAt':6}));
      const saved=await read();assert.deepEqual(saved.taskTemplates,{t_new:{...row('new',0),title:'Edited'}});assert.equal(saved._revisions.taskTemplates,4);
    });
    await t.test('malformed maps, bad IDs, missing fields and last-record removal are denied',async()=>{
      await restore();
      const {checklist,...missing}=row('old',0);
      for(const bad of [null,{},[row('old',0)],{t_other:row('old',0)},{t_old:missing},{t_old:{...row('old',0),unknown:'x'}},{t_old:row('old',-1)},{t_old:row('old',1.5)},{t_old:{...row('old',0),title:3}},{t_old:{...row('old',0),name:''}},{t_old:{...row('old',0),name:'x'.repeat(31)}},{t_old:{...row('old',0),priority:'bad'}},{t_constructor:row('constructor',0)}])await assertFails(update(at(alice),{...patch,taskTemplates:bad}));
      assert.deepEqual(await read(),seed);
    });
    await t.test('direct or stale writes cannot bypass paired revisions; concurrent stale writers lose',async()=>{
      await restore();await assertFails(set(at(alice,path+'/taskTemplates/t_old/title'),'No revisions'));
      await assertFails(set(at(alice,path+'/_revisions'),{taskTemplates:3,taskTemplatesUpdatedAt:5}));
      await assertFails(set(at(alice),{...seed,taskTemplates:second}));
      for(const bad of [{...patch,'_revisions/taskTemplates':2},{...patch,'_revisions/taskTemplatesUpdatedAt':6},{...patch,'_revisions/taskTemplates':null},{taskTemplates:second,'_revisions/taskTemplates':3},{...patch,taskTemplatesUpdatedAt:1.5}])await assertFails(update(at(alice),bad));
      const results=await Promise.allSettled([update(at(alice),patch),update(at(chief),{...patch,taskTemplates:{t_other:row('other',0)}})]);
      assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(results.filter(r=>r.status==='rejected').length,1);assert.equal((await read())._revisions.taskTemplates,3);
      await assertFails(update(at(alice),patch));
    });
    await t.test('template writes cannot grant membership or modify private or unrelated shared fields',async()=>{
      await restore();
      for(const extra of [{users:['Alice']},{categories:['Changed']},{statusesByUser:{Bob:['secret']}},{unexpected:true}])await assertFails(update(at(chief),{...patch,...extra}));
      const rootPatch=Object.fromEntries(Object.entries(patch).map(([k,v])=>[path+'/'+k,v]));
      await assertFails(update(ref(chief.database()),{...rootPatch,'boardAccessV1/room-a/bob/role':'admin'}));
      await assertFails(update(ref(chief.database()),{...rootPatch,'rooms/room-a/meta/statusesByUser/Bob':['Changed']}));
      assert.deepEqual(await read(),seed);
      await privileged(db=>set(ref(db,'boardAccessV1/room-a/alice/approved'),false));await assertFails(update(at(alice),patch));
    });
  }finally{await env.cleanup();}
});
