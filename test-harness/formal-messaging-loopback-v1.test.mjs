import test from 'node:test';
import assert from 'node:assert/strict';
import * as mod from '../security/formal-messaging-browser-auth-v1.mjs';
const projectId='demo-task-kanri-v568',databaseURL='https://'+projectId+'-default-rtdb.firebaseio.com',roomId='room-demo';
function fixture(){
  const app={options:{projectId,databaseURL,apiKey:'demo',authDomain:projectId+'.firebaseapp.com'}};
  const auth={app,currentUser:{uid:'alice',isAnonymous:false},emulatorConfig:{host:'127.0.0.1',port:9099,protocol:'http'}};
  let snapshot=Object.freeze({status:'bound',uid:'alice',roomId,displayName:'Alice',role:'editor',canWriteShared:true});
  const listeners=new Set(),calls=[],db={app};
  const session={getSnapshot:()=>snapshot,subscribe(fn){listeners.add(fn);fn(snapshot);return()=>listeners.delete(fn);}};
  const databaseSdk={getDatabase(a){calls.push(['get',a]);return db;},connectDatabaseEmulator(d,h,p){calls.push(['connect',d,h,p]);},...Object.fromEntries(['ref','get','onValue','set','update','runTransaction','serverTimestamp'].map(k=>[k,()=>{}]))};
  const board={readSnapshot:()=>({uid:'alice',roomId,currentUser:'Alice',connectionMode:'remote-online',tasks:[],schedules:[]}),readMemos:()=>[],canReadRecord:()=>true,openRecord:()=>true,subscribe:()=>()=>{}};
  const sdk={getIdTokenResult:async()=>({token:'synthetic',signInProvider:'password',claims:{sub:'alice',email_verified:true}})};
  const options={auth,sdk,session,logoutGuard:{isPending:()=>false},projectId,roomId,databaseSdk,board};
  return {options,app,auth,db,calls,listeners,publish(value){snapshot=value;for(const fn of [...listeners])fn(value);}};
}
function local(options){assert.equal(typeof mod.createLoopbackFormalMessagingConnectionV1,'function');return mod.createLoopbackFormalMessagingConnectionV1(options);}
test('the same demo app explicitly connects its DB to the exact board emulator',async()=>{const f=fixture(),c=local(f.options);assert.deepEqual(f.calls,[['get',f.app],['connect',f.db,'127.0.0.1',9001]]);const connected=await c.connect();assert.equal(connected.sdk.db,f.db);assert.equal(await connected.auth.getToken(),'synthetic');c.dispose();assert.equal(f.listeners.size,0);});
test('normal formal host still refuses an emulator even when project and app match',()=>{const f=fixture();assert.throws(()=>mod.createFormalMessagingConnectionV1({...f.options,databaseSdk:{...f.options.databaseSdk,db:f.db}}));assert.deepEqual(f.calls,[]);});
test('isolated constructor rejects non-demo or wrong-host Auth before requesting DB',()=>{assert.equal(typeof mod.createLoopbackFormalMessagingConnectionV1,'function');for(const alter of [f=>f.auth.emulatorConfig=null,f=>f.auth.emulatorConfig.host='192.0.2.1',f=>f.auth.emulatorConfig.port=9098,f=>f.auth.emulatorConfig.protocol='https',f=>f.app.options.databaseURL='https://example.firebaseio.com',f=>f.app.options.apiKey='other',f=>f.app.options.projectId='production-project']){const f=fixture();alter(f);assert.throws(()=>local(f.options),TypeError);assert.deepEqual(f.calls,[]);}});
test('isolated constructor refuses foreign app DB and preconnected SDK objects',()=>{assert.equal(typeof mod.createLoopbackFormalMessagingConnectionV1,'function');let f=fixture();f.options.databaseSdk.getDatabase=()=>({app:{}});assert.throws(()=>local(f.options),TypeError);assert.deepEqual(f.calls,[]);f=fixture();f.options.databaseSdk.db=f.db;assert.throws(()=>local(f.options),TypeError);assert.deepEqual(f.calls,[]);});
test('a bound local account loses access during recheck and hard lock',async()=>{const f=fixture(),c=local(f.options);assert.equal(await c.auth.getToken(),'synthetic');f.publish({status:'locked',reason:'checking'});assert.equal(await c.connect(),null);assert.equal(c.board.readSnapshot().connectionMode,'remote-offline');f.publish({status:'locked',reason:'signed-out'});assert.equal(c.auth.getOwner(),null);c.dispose();});
