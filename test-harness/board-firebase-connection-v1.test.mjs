import test from 'node:test';
import assert from 'node:assert/strict';
import * as connection from '../board-firebase-connection-v1.mjs';

const config={apiKey:'synthetic',projectId:'demo-task-kanri',databaseURL:'http://127.0.0.1:9000?ns=demo-task-kanri'};
const settings={config,roomId:'test-room',test:{emulator:true,host:'127.0.0.1',port:9000}};
function fixture({fail=false}={}){
  const calls=[],app={name:'[DEFAULT]'},db={app};
  const appModule={initializeApp(options){calls.push(['app',options]);return app;}};
  const databaseModule={getDatabase(a){assert.equal(a,app);calls.push(['db']);return db;},connectDatabaseEmulator(d,h,p){assert.equal(d,db);calls.push(['emulator',h,p]);}};
  assert.equal(typeof connection.createBoardFirebaseConnectionV1,'function');
  const connect=connection.createBoardFirebaseConnectionV1(async()=>{calls.push(['load']);if(fail)throw Error('SDK unavailable');return [appModule,databaseModule];});
  return {connect,calls,app,db,databaseModule};
}

test('concurrent core and sidecar startup shares one app, one database and one emulator setup',async()=>{
  const f=fixture();
  const [core,memo,workflow]=await Promise.all([f.connect(settings),f.connect({...settings,config:{...config}}),f.connect(settings)]);
  assert.equal(core,memo);assert.equal(core,workflow);assert.equal(core.app,f.app);assert.equal(core.db,f.db);assert.equal(core.sdk,f.databaseModule);
  assert.deepEqual(f.calls,[['load'],['app',config],['db'],['emulator','127.0.0.1',9000]]);
  assert.equal(await f.connect(settings),core);
});

test('normal startup shares one default app without emulator setup',async()=>{
  const f=fixture(),opts={config:{...config,databaseURL:'https://demo.example.invalid'},roomId:'room-a'};
  const a=await f.connect(opts),b=await f.connect({...opts,roomId:'room-a'});
  assert.equal(a,b);assert.deepEqual(f.calls,[['load'],['app',opts.config],['db']]);
});

test('invalid or inconsistent emulator settings cannot initialize a second connection or reach a live database',async()=>{
  const f=fixture();
  for(const bad of [{...settings,roomId:'live-room'},{...settings,test:{emulator:true,host:'192.0.2.1'}},{...settings,test:{emulator:true,port:0}},{...settings,config:{...config,databaseURL:'https://example.firebaseio.com'}},{...settings,config:{}}]){
    await assert.rejects(async()=>f.connect(bad));
  }
  assert.deepEqual(f.calls,[]);
  await f.connect(settings);
  for(const changed of [{...settings,test:undefined},{...settings,test:{...settings.test,port:9017}},{...settings,config:{...config,projectId:'another-demo'}}])await assert.rejects(async()=>f.connect(changed),/configuration changed/);
  assert.equal(f.calls.filter(([kind])=>kind==='app').length,1);
});

test('SDK failure is shared and cannot create an independent fallback connection',async()=>{
  const f=fixture({fail:true});
  const result=await Promise.allSettled([f.connect(settings),f.connect(settings)]);
  assert.ok(result.every(x=>x.status==='rejected'&&x.reason.message==='SDK unavailable'));
  await assert.rejects(f.connect(settings),/SDK unavailable/);
  assert.deepEqual(f.calls,[['load']]);
});
