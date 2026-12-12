import test from 'node:test';
import assert from 'node:assert/strict';
import * as verify from './verify-native-login-v1.mjs';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createServer} from 'node:net';
const method=k=>{assert.equal(typeof verify[k],'function',k+' missing');return verify[k]};
test('only the intended repository remote is accepted, never a sibling or arbitrary host',()=>{
 const valid=method('isExpectedRemote');
 for(const value of ['https://github.com/mfukutomi8028-oss/task-kanri.git','https://github.com/mfukutomi8028-oss/task-kanri','git@github.com:mfukutomi8028-oss/task-kanri.git','ssh://git@github.com/mfukutomi8028-oss/task-kanri.git'])assert.equal(valid(value),true);
 for(const value of ['https://github.com/mfukutomi8028-oss/task-kanri-old','https://github.com.evil.invalid/mfukutomi8028-oss/task-kanri','https://alice:secret@github.com/mfukutomi8028-oss/task-kanri.git','https://github.com/other/task-kanri',''])assert.equal(valid(value),false);
});
test('production project and credential environment is discarded before demo CLI launch',()=>{
 const env=method('demoEnvironment')({Path:'C:/Windows',GCLOUD_PROJECT:'live',GOOGLE_CLOUD_PROJECT:'live',FIREBASE_CONFIG:'live',FIREBASE_TOKEN:'secret',GOOGLE_APPLICATION_CREDENTIALS:'private',FIREBASE_AUTH_EMULATOR_HOST:'remote:9099',FIREBASE_DATABASE_EMULATOR_HOST:'remote:9000',HTTP_PROXY:'proxy'});
 assert.equal(env.Path,'C:/Windows');assert.equal(env.GCLOUD_PROJECT,'demo-task-kanri-native-login');assert.equal(env.GOOGLE_CLOUD_PROJECT,'demo-task-kanri-native-login');
 for(const key of ['FIREBASE_CONFIG','FIREBASE_TOKEN','GOOGLE_APPLICATION_CREDENTIALS','FIREBASE_AUTH_EMULATOR_HOST','FIREBASE_DATABASE_EMULATOR_HOST','HTTP_PROXY'])assert.equal(Object.hasOwn(env,key),false);
 assert.equal(env.NO_PROXY,'127.0.0.1,localhost');
});
test('direct safety: exact twelve new operation stages, no broad regression',()=>{
 const stages=method('verificationStages')();
 assert.deepEqual(stages.map(x=>[x.id,x.services,x.test,x.expectedPass]),[
  ['color','database','test-harness/firebase-native-user-color-rules-v1.test.mjs',1],
  ['schedule-knowledge','database','test-harness/firebase-native-schedule-knowledge-rules-v1.test.mjs',6],
  ['business-memo','database','test-harness/firebase-native-business-memo-rules-v1.test.mjs',6],
  ['personal-sticky','database','test-harness/firebase-native-personal-sticky-rules-v1.test.mjs',5],
  ['task-start','database','test-harness/firebase-native-task-start-rules-v1.test.mjs',6],
  ['task-link-guard','database','test-harness/firebase-native-task-link-guard-v1.test.mjs',4],
  ['schedule-task','database','test-harness/firebase-native-schedule-task-rules-v1.test.mjs',5],
  ['promotion-start','database','test-harness/firebase-native-promotion-start-rules-v1.test.mjs',5],
  ['knowledge-link','database','test-harness/firebase-native-knowledge-link-rules-v1.test.mjs',6],
  ['knowledge-delete','database','test-harness/firebase-native-knowledge-delete-rules-v1.test.mjs',7],
  ['schedule-delete','database','test-harness/firebase-native-schedule-delete-rules-v1.test.mjs',7],
  ['memo-delete','database','test-harness/firebase-native-memo-delete-rules-v1.test.mjs',6]
 ]);
 assert.equal(stages.reduce((sum,s)=>sum+s.expectedPass,0),64);
 assert.equal(new Set(stages.map(s=>s.blob)).size,12);
 assert.ok(stages.every(s=>/^[a-f0-9]{40}$/.test(s.blob)));
});
test('missing or changed installed package version blocks the whole preflight',()=>{
 const check=method('checkDependencies'),root=mkdtempSync(path.join(tmpdir(),'wb-verify-'));
 try{const manifest={devDependencies:{firebase:'13.1.0','firebase-admin':'14.5.0','firebase-tools':'15.30.0','@firebase/rules-unit-testing':'6.0.0','@playwright/test':'1.55.0'}};
 writeFileSync(path.join(root,'package.json'),JSON.stringify(manifest));assert.throws(()=>check(root),/dependency/i);
 for(const [name,version] of Object.entries(manifest.devDependencies)){const target=path.join(root,'node_modules',name);mkdirSync(target,{recursive:true});writeFileSync(path.join(target,'package.json'),JSON.stringify({version}));}
 assert.doesNotThrow(()=>check(root));writeFileSync(path.join(root,'node_modules/firebase/package.json'),JSON.stringify({version:'0.0.0'}));assert.throws(()=>check(root),/dependency/i);
 }finally{rmSync(root,{recursive:true,force:true});}
});
test('occupied loopback port is refused rather than reusing another process',async()=>{
 const check=method('requireFreePort'),server=createServer();await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const port=server.address().port;
 try{await assert.rejects(check(port),/port/i);}finally{await new Promise(resolve=>server.close(resolve));}
 await assert.doesNotReject(check(port));
});
test('exit zero without all expected TAP cases is not a passing safety gate',()=>{
 const judge=method('stageResult'),stage={id:'browser',expectedPass:1};
 const good='TAP version 13\n1..1\n# tests 1\n# pass 1\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n';
 assert.equal(judge(stage,0,good).status,'PASS');
 for(const [code,text] of [[1,good],[0,'Finished'],[0,good.replace('# pass 1','# pass 0')],[0,good.replace('# skipped 0','# skipped 1')],[0,good.replace('# fail 0','# fail 1')],[null,good]])assert.notEqual(judge(stage,code,text).status,'PASS');
});

test('direct safety: checkpoint summary cannot claim a complete pass while running or after an incomplete run',()=>{
 const render=method('renderVerificationSummary');
 const first=verify.verificationStages()[0].id;
 const start=render({preflight:'PENDING'});
 assert.match(start,/^TEST_REVISION=d5d34a7a4321c3f4550b6091996ad7a9f3ec2016$/m);
 assert.match(start,/^TEST_RULES_BLOB=0c44e787e8bc469516271880a25a8229f83eb1f5$/m);
 assert.match(start,/^REPORT=IN_PROGRESS$/m);
 assert.equal(start.match(/"status":"NOT_RUN"/g).length,12);
 assert.doesNotMatch(start,/FINAL_EXIT_CODE=0/);
 const running=render({preflight:'PASS',activeStage:first});
 assert.match(running,/"id":"color","status":"RUNNING"/);
 const stopped=render({preflight:'PASS',results:[{id:first,status:'PASS'}],finished:true});
 assert.match(stopped,/^FINAL_EXIT_CODE=1$/m);
 assert.equal(stopped.match(/"status":"NOT_RUN"/g).length,11);
});
test('direct safety: only one complete passing result for every selected stage yields exit zero',()=>{
 const render=method('renderVerificationSummary');
 const results=verify.verificationStages().map(s=>({id:s.id,status:'PASS'}));
 assert.match(render({preflight:'PASS',results,finished:true}),/^FINAL_EXIT_CODE=0$/m);
 for(const args of [{preflight:'BLOCKED',results},{preflight:'PASS',results:results.slice(1)},{preflight:'PASS',results:[...results,results[0]]},{preflight:'PASS',results:[...results.slice(1),{...results[0],status:'TIMEOUT'}]},{preflight:'PASS',results:[...results.slice(1),{id:'unknown',status:'PASS'}]}]){
  assert.match(render({...args,finished:true}),/^FINAL_EXIT_CODE=1$/m);
 }
});
test('direct safety: bounded subprocess captures normal output and stops a hanging child',async()=>{
 const run=method('runBoundedChild');
 const ok=await run(['-e','console.log("proof-output")'],{cwd:process.cwd(),env:process.env,timeoutMs:2000});
 assert.equal(ok.exitCode,0);assert.equal(ok.timedOut,false);assert.match(ok.output,/proof-output/);
 const timeout=await run(['-e','setInterval(()=>{},1000)'],{cwd:process.cwd(),env:process.env,timeoutMs:150});
 assert.equal(timeout.timedOut,true);assert.equal(timeout.exitCode,null);
});
