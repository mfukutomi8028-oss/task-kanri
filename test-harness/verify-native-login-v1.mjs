// Operator-only, fixed-revision demo verification. No installation or deployment.
import {spawn,spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,existsSync,realpathSync,mkdirSync,appendFileSync} from 'node:fs';
import {createServer} from 'node:net';
import {createInterface} from 'node:readline/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const BASE='6d0e1638d3bfcf47e45af5ffb239dab16990e634';
const TREE='9a0e3a828c761c9351ac04de0191e198ff5f7a7b';
const BRANCH='feature/firebase-native-login-20261211';
const PROJECT='demo-task-kanri-native-login';
const CONFIG='firebase.native-login-v1.candidate.json';
const LOCK='e6b9146dc328b6ba14c9e8eae5db85a262577d08';
const versions={firebase:'13.1.0','firebase-admin':'14.5.0','firebase-tools':'15.30.0','@firebase/rules-unit-testing':'6.0.0','@playwright/test':'1.55.0'};
export function isExpectedRemote(value){
 return ['https://github.com/mfukutomi8028-oss/task-kanri','https://github.com/mfukutomi8028-oss/task-kanri.git','git@github.com:mfukutomi8028-oss/task-kanri.git','ssh://git@github.com/mfukutomi8028-oss/task-kanri.git'].includes(value);
}
export function demoEnvironment(source=process.env){
 const env=Object.fromEntries(Object.entries(source).filter(([k])=>!/^(?:FIREBASE_|GCLOUD_|GOOGLE_|GCP_|CLOUDSDK_|HTTP_PROXY$|HTTPS_PROXY$|ALL_PROXY$|NO_PROXY$|NODE_OPTIONS$|NODE_PATH$)/i.test(k)));
 return {...env,GCLOUD_PROJECT:PROJECT,GOOGLE_CLOUD_PROJECT:PROJECT,NO_PROXY:'127.0.0.1,localhost',CI:'true',NO_COLOR:'1'};
}
export function verificationStages(){
 return [
  {id:'rules',services:'database',test:'test-harness/firebase-native-login-rules-v1.test.mjs',expectedPass:5},
  {id:'browser',services:'auth,database',test:'test-harness/native-login-preview-smoke-v1.test.mjs',expectedPass:1},
  {id:'messaging',services:'database',test:'test-harness/formal-messaging-rules-emulator.test.mjs',expectedPass:5}
 ];
}
export function checkDependencies(root){
 const manifest=JSON.parse(readFileSync(path.join(root,'package.json'),'utf8'));
 for(const [name,version] of Object.entries(versions)){
  const installed=path.join(root,'node_modules',name,'package.json');
  if(manifest.devDependencies?.[name]!==version||!existsSync(installed)||JSON.parse(readFileSync(installed,'utf8')).version!==version)throw Error('Missing or changed dependency: '+name+' (required '+version+')');
 }
}
export function requireFreePort(port){
 return new Promise((resolve,reject)=>{
  const server=createServer();
  server.once('error',()=>reject(Error('Required local port unavailable: '+port)));
  server.listen(port,'127.0.0.1',()=>server.close(error=>error?reject(Error('Port probe failed: '+port)):resolve()));
 });
}
export function stageResult(stage,exitCode,output){
 const count=key=>{const values=[...output.matchAll(new RegExp('^# '+key+' (\\d+)\\r?$','gm'))];return values.length===1?Number(values[0][1]):null;};
 const counts=Object.fromEntries(['tests','pass','fail','cancelled','skipped','todo'].map(k=>[k,count(k)]));
 const ok=exitCode===0&&counts.tests===stage.expectedPass&&counts.pass===stage.expectedPass&&['fail','cancelled','skipped','todo'].every(k=>counts[k]===0);
 return {id:stage.id,status:ok?'PASS':'FAIL_OR_INCOMPLETE',exitCode,counts};
}
function git(root,args,{optional=false,inherit=false}={}){
 const result=spawnSync('git',['-C',root,...args],{encoding:'utf8',stdio:inherit?'inherit':['ignore','pipe','pipe'],windowsHide:true});
 if(result.status!==0){if(optional)return null;throw Error('Git command failed: '+args[0]+' (exit '+(result.status??'unavailable')+')');}
 return (result.stdout||'').trim();
}
const samePath=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
function requireClean(root){
 if(git(root,['status','--porcelain=v1','--untracked-files=no']))throw Error('Tracked files changed; use a clean isolated verification checkout.');
 for(const marker of ['MERGE_HEAD','CHERRY_PICK_HEAD','REVERT_HEAD','rebase-merge','rebase-apply','BISECT_LOG']){
  const location=git(root,['rev-parse','--git-path',marker]);
  if(existsSync(path.resolve(root,location)))throw Error('Git operation in progress; verification stopped.');
 }
}
async function prepareCheckout(folder,ask){
 const root=realpathSync(folder);
 const top=realpathSync(git(root,['rev-parse','--show-toplevel']));
 if(!samePath(root,top))throw Error('Select the repository root folder.');
 if(!isExpectedRemote(git(root,['remote','get-url','origin'])))throw Error('Unexpected repository origin.');
 requireClean(root);
 const branch=git(root,['branch','--show-current']);
 if(branch&&branch!==BRANCH)throw Error('Use the previous detached verification checkout, not a different working branch.');
 if(git(root,['rev-parse','HEAD'])!==BASE){
  const answer=await ask('Switch this isolated checkout to the exact reviewed revision '+BASE.slice(0,7)+'? Type YES: ');
  if(answer.trim()!=='YES')throw Error('Checkout switch cancelled.');
  if(git(root,['cat-file','-e',BASE+'^{commit}'],{optional:true})===null)git(root,['fetch','--no-tags','origin','refs/heads/'+BRANCH],{inherit:true});
  git(root,['switch','--detach',BASE],{inherit:true});
 }
 requireClean(root);
 if(git(root,['rev-parse','HEAD'])!==BASE||git(root,['rev-parse','HEAD^{tree}'])!==TREE||git(root,['rev-parse','HEAD:package-lock.json'])!==LOCK)throw Error('Exact reviewed revision or lockfile mismatch.');
 checkDependencies(root);
 const cfg=JSON.parse(readFileSync(path.join(root,CONFIG),'utf8'));
 if(cfg.database?.rules!=='security/database.rules.firebase-native-login-v1.candidate.json'||cfg.emulators?.auth?.host!=='127.0.0.1'||cfg.emulators.auth.port!==9097||cfg.emulators?.database?.host!=='127.0.0.1'||cfg.emulators.database.port!==9017)throw Error('Dedicated demo emulator configuration mismatch.');
 for(const stage of verificationStages())if(!existsSync(path.join(root,stage.test)))throw Error('Missing reviewed test: '+stage.id);
 return root;
}
async function runStage(root,cli,stage,log){
 // Separate emulator processes: test-specific rules/data cannot leak forward.
 await requireFreePort(9017);await requireFreePort(9097);
 const args=[cli,'emulators:exec','--only',stage.services,'--project',PROJECT,'--config',CONFIG,'--non-interactive','node --test --test-reporter=tap '+stage.test];
 console.log('\n=== '+stage.id+' ===');appendFileSync(log,'\n=== '+stage.id+' ===\n');
 let tail='';
 const exit=await new Promise(resolve=>{
  const child=spawn(process.execPath,args,{cwd:root,env:demoEnvironment(),stdio:['ignore','pipe','pipe'],windowsHide:true});
  const receive=chunk=>{process.stdout.write(chunk);appendFileSync(log,chunk);tail=(tail+chunk.toString('utf8')).slice(-1000000);};
  child.stdout.on('data',receive);child.stderr.on('data',receive);
  child.once('error',()=>resolve(null));child.once('close',code=>resolve(code));
 });
 return stageResult(stage,exit,tail);
}
async function main(){
 const output=path.join(path.dirname(fileURLToPath(import.meta.url)),'NATIVE_LOGIN_VERIFY_'+new Date().toISOString().replace(/[:.]/g,'-')+'_'+process.pid);
 mkdirSync(output);const log=path.join(output,'details.log'),summary=path.join(output,'summary.txt');
 const lines=['NATIVE_LOGIN_VERIFICATION_V1','TEST_REVISION='+BASE,'TEST_TREE='+TREE,'PROJECT='+PROJECT,'NODE='+process.version];
 const rl=createInterface({input:process.stdin,output:process.stdout});
 const ask=q=>rl.question(q);
 let folder=process.argv[2];
 try{
  if(Number(process.versions.node.split('.')[0])<22)throw Error('Node.js 22 or later is required.');
  console.log('Use ONLY the existing isolated verification checkout (not the live deployment folder).');
  folder=folder||await ask('Repository folder (paste full path): ');
  folder=folder.trim().replace(/^"(.*)"$/,'$1');if(!folder)throw Error('No checkout selected.');
  const root=await prepareCheckout(folder,ask);
  const java=spawnSync('java',['-version'],{encoding:'utf8',windowsHide:true});
  if(java.status!==0)throw Error('Java unavailable; no emulator launched.');
  appendFileSync(log,java.stderr||java.stdout||'');
  const cli=path.join(root,'node_modules','firebase-tools','lib','bin','firebase.js');
  if(!existsSync(cli))throw Error('Locked Firebase CLI entry unavailable.');
  lines.push('PREFLIGHT=PASS');
  for(const stage of verificationStages()){
   try{const result=await runStage(root,cli,stage,log);lines.push('STAGE '+JSON.stringify(result));console.log(stage.id+': '+result.status);}
   catch(error){lines.push('STAGE '+JSON.stringify({id:stage.id,status:'BLOCKED',reason:error.message}));console.log(stage.id+': BLOCKED');}
  }
  lines.push('FINAL_EXIT_CODE='+(lines.filter(l=>l.startsWith('STAGE ')&&JSON.parse(l.slice(6)).status==='PASS').length===3?'0':'1'));
 }catch(error){lines.push('PREFLIGHT=BLOCKED','REASON='+String(error.message).replace(/[\r\n]/g,' '),'FINAL_EXIT_CODE=1');}
 finally{rl.close();writeFileSync(summary,lines.join('\n')+'\n','utf8');console.log('\n'+lines.join('\n'));console.log('\nSummary: '+summary);console.log('Details remain local; review before sharing. No production release decision is implied.');process.exitCode=lines.at(-1)==='FINAL_EXIT_CODE=0'?0:1;}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))await main();
