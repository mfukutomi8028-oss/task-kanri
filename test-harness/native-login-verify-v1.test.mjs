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
test('only three explicitly reviewed isolated test commands, no CI or broad regression',()=>{
 const stages=method('verificationStages')();
 assert.deepEqual(stages.map(x=>[x.id,x.services,x.test]),[['rules','database','test-harness/firebase-native-login-rules-v1.test.mjs'],['browser','auth,database','test-harness/native-login-preview-smoke-v1.test.mjs'],['messaging','database','test-harness/formal-messaging-rules-emulator.test.mjs']]);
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
