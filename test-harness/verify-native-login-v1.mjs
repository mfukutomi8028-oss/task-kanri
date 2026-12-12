// Operator-only direct-write safety gates, pinned to the reviewed candidate.
// No installation, broad regression, production deployment or runtime activation.
import {spawn,spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,existsSync,realpathSync,mkdirSync,appendFileSync} from 'node:fs';
import {createServer} from 'node:net';
import {createInterface} from 'node:readline/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const BASE='d5d34a7a4321c3f4550b6091996ad7a9f3ec2016';
const TREE='8094cdda4e0d2792d54797ecb13037bad8f449df';
const BRANCH='feature/firebase-native-login-20261211';
const PROJECT='demo-task-kanri-native-login';
const CONFIG='firebase.native-login-v1.candidate.json';
const LOCK='e6b9146dc328b6ba14c9e8eae5db85a262577d08';
const RULES='security/database.rules.firebase-native-login-v1.candidate.json';
const RULES_BLOB='0c44e787e8bc469516271880a25a8229f83eb1f5';
const CONFIG_BLOB='d22b8e7ba629a1a7df5fa551581f1ffc1b3a4e53';
const STAGE_TIMEOUT_MS=240000;
const versions={firebase:'13.1.0','firebase-admin':'14.5.0','firebase-tools':'15.30.0','@firebase/rules-unit-testing':'6.0.0','@playwright/test':'1.55.0'};
export function isExpectedRemote(value){
 return ['https://github.com/mfukutomi8028-oss/task-kanri','https://github.com/mfukutomi8028-oss/task-kanri.git','git@github.com:mfukutomi8028-oss/task-kanri.git','ssh://git@github.com/mfukutomi8028-oss/task-kanri.git'].includes(value);
}
export function demoEnvironment(source=process.env){
 const env=Object.fromEntries(Object.entries(source).filter(([k])=>!/^(?:FIREBASE_|GCLOUD_|GOOGLE_|GCP_|CLOUDSDK_|HTTP_PROXY$|HTTPS_PROXY$|ALL_PROXY$|NO_PROXY$|NODE_OPTIONS$|NODE_PATH$)/i.test(k)));
 return {...env,GCLOUD_PROJECT:PROJECT,GOOGLE_CLOUD_PROJECT:PROJECT,NO_PROXY:'127.0.0.1,localhost',CI:'true',NO_COLOR:'1'};
}
export function verificationStages(){
 // Explicit allowlist of actual direct-write operation contracts. Counts include
 // top-level TAP test containers. No discovery/glob or legacy regression suite.
 return [
  ['color','user-color-rules',1,'82b7f11fab81d2b3dd2f46f42882f0ca325fe784'],
  ['schedule-knowledge','schedule-knowledge-rules',6,'ffa18878c99d9e77f4a71fbc85c4eb6e91c4f47a'],
  ['business-memo','business-memo-rules',6,'67e1f65b718cbeb10382433d4b0e3788140b2e7e'],
  ['personal-sticky','personal-sticky-rules',5,'01be6f4842bb0b8fcdff519e4a3a2688db8284ad'],
  ['task-start','task-start-rules',6,'6e39a66a3616e186a88891f4a88106459081d8db'],
  ['task-link-guard','task-link-guard',4,'14d56da3b3e255e54ad5968b0cbf06dee66a3ce5'],
  ['schedule-task','schedule-task-rules',5,'839dafc518e609da35010c19d392ecba6ab6f0a5'],
  ['promotion-start','promotion-start-rules',5,'6c1c0944540450d182ac4126c82fe058ef79ef6f'],
  ['knowledge-link','knowledge-link-rules',6,'46619267dc52cbbee70ddd94d7b9512a58517a28'],
  ['knowledge-delete','knowledge-delete-rules',7,'775792487632ebdf103e5d8b1dc55645e5509c9b'],
  ['schedule-delete','schedule-delete-rules',7,'89243cca2f228272314ad2f27c2e309a2bf1da0b'],
  ['memo-delete','memo-delete-rules',6,'8e25db77a51a14fc7c55301910bfbce0ce324b94']
 ].map(([id,name,expectedPass,blob])=>({id,services:'database',test:'test-harness/firebase-native-'+name+'-v1.test.mjs',expectedPass,blob}));
}
export function renderVerificationSummary({preflight='PENDING',results=[],activeStage=null,finished=false,error=''}={}){
 const stages=verificationStages();
 const unique=new Map(results.map(r=>[r.id,r]));
 const allPass=preflight==='PASS'&&results.length===stages.length&&unique.size===stages.length&&stages.every(s=>unique.get(s.id)?.status==='PASS');
 const lines=['NATIVE_LOGIN_DIRECT_SAFETY_V1','TEST_REVISION='+BASE,'TEST_TREE='+TREE,'TEST_RULES_BLOB='+RULES_BLOB,'PROJECT='+PROJECT,'NODE='+process.version,
  'REPORT='+(finished?'FINISHED':'IN_PROGRESS'),'PREFLIGHT='+preflight,'STAGES_TOTAL='+stages.length,'EXPECTED_TAP_CASES='+stages.reduce((sum,s)=>sum+s.expectedPass,0)];
 if(error)lines.push('REASON='+String(error).replace(/[\r\n]/g,' '));
 for(const stage of stages)lines.push('STAGE '+JSON.stringify(unique.get(stage.id)??{id:stage.id,status:stage.id===activeStage?'RUNNING':'NOT_RUN'}));
 if(finished)lines.push('FINAL_EXIT_CODE='+(allPass?'0':'1'));
 return lines.join('\n')+'\n';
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
 // Check actual tracked inputs, not just the HEAD tree metadata. Git's
 // canonical hashing also accommodates normal Windows CRLF checkout filters.
 for(const [file,blob] of [[CONFIG,CONFIG_BLOB],[RULES,RULES_BLOB],['package-lock.json',LOCK],...verificationStages().map(s=>[s.test,s.blob])]){
  if(!existsSync(path.join(root,file))||git(root,['hash-object','--',file])!==blob)throw Error('Pinned verification input mismatch: '+file);
 }
 return root;
}
// Bound only the process tree that this runner starts. A timeout always halts
// subsequent gates, even if process cleanup succeeds; never reuse its emulator.
export function runBoundedChild(args,{cwd,env,timeoutMs=STAGE_TIMEOUT_MS,onOutput=()=>{}}){
 return new Promise(resolve=>{
  let output='',settled=false,timer;
  const child=spawn(process.execPath,args,{cwd,env,stdio:['ignore','pipe','pipe'],windowsHide:true,detached:process.platform!=='win32'});
  const finish=(exitCode,timedOut,halt=false)=>{
   if(settled)return;settled=true;clearTimeout(timer);
   resolve({exitCode,timedOut,halt,output});
  };
  const stop=()=>{
   if(child.pid&&child.exitCode===null&&child.signalCode===null){
    try{
     if(process.platform==='win32')spawnSync('taskkill',['/PID',String(child.pid),'/T','/F'],{stdio:'ignore',windowsHide:true,timeout:10000});
     else process.kill(-child.pid,'SIGKILL');
    }catch{/* No later stage may use a potentially occupied emulator. */}
   }
   child.stdout.destroy();child.stderr.destroy();child.unref();
  };
  const receive=chunk=>{
   if(settled)return;
   output=(output+chunk.toString('utf8')).slice(-1000000);
   try{onOutput(chunk);}catch{stop();finish(null,false,true);}
  };
  child.stdout.on('data',receive);child.stderr.on('data',receive);
  child.once('error',()=>finish(null,false,true));
  child.once('close',code=>finish(code,false,code===null));
  timer=setTimeout(()=>{stop();finish(null,true,true);},timeoutMs);
 });
}
async function runStage(root,cli,stage,log){
 // Separate emulator processes: test-specific rules/data cannot leak forward.
 await requireFreePort(9017);await requireFreePort(9097);
 const args=[cli,'emulators:exec','--only',stage.services,'--project',PROJECT,'--config',CONFIG,'--non-interactive','node --test --test-reporter=tap '+stage.test];
 console.log('\n=== '+stage.id+' ===');appendFileSync(log,'\n=== '+stage.id+' ===\n');
 const run=await runBoundedChild(args,{cwd:root,env:demoEnvironment(),onOutput:chunk=>{process.stdout.write(chunk);appendFileSync(log,chunk);}});
 const result=stageResult(stage,run.exitCode,run.output);
 if(run.timedOut)return {...result,status:'TIMEOUT',halt:true};
 return run.halt?{...result,halt:true}:result;
}
async function main(){
 const output=path.join(path.dirname(fileURLToPath(import.meta.url)),'NATIVE_LOGIN_DIRECT_SAFETY_'+new Date().toISOString().replace(/[:.]/g,'-')+'_'+process.pid);
 mkdirSync(output);const log=path.join(output,'details.log'),summary=path.join(output,'summary.txt');
 const report={preflight:'PENDING',results:[],activeStage:null,finished:false,error:''};
 const saveSummary=()=>writeFileSync(summary,renderVerificationSummary(report),'utf8');
 const rl=createInterface({input:process.stdin,output:process.stdout});
 const ask=q=>rl.question(q);
 let folder=process.argv[2];
 try{
  saveSummary();console.log('Progress summary: '+summary);
  if(Number(process.versions.node.split('.')[0])<22)throw Error('Node.js 22 or later is required.');
  console.log('Use ONLY the existing isolated verification checkout (not the live deployment folder).');
  folder=folder||await ask('Repository folder (paste full path): ');
  folder=folder.trim().replace(/^"(.*)"$/,'$1');if(!folder)throw Error('No checkout selected.');
  const root=await prepareCheckout(folder,ask);
  const java=spawnSync('java',['-version'],{encoding:'utf8',windowsHide:true,timeout:10000});
  if(java.status!==0)throw Error('Java unavailable; no emulator launched.');
  appendFileSync(log,java.stderr||java.stdout||'');
  const cli=path.join(root,'node_modules','firebase-tools','lib','bin','firebase.js');
  if(!existsSync(cli))throw Error('Locked Firebase CLI entry unavailable.');
  report.preflight='PASS';saveSummary();
  const stages=verificationStages();
  for(const [index,stage] of stages.entries()){
   report.activeStage=stage.id;saveSummary();
   console.log('Stage '+(index+1)+'/'+stages.length+' (timeout '+STAGE_TIMEOUT_MS/1000+' seconds)');
   let result;
   try{result=await runStage(root,cli,stage,log);}
   catch(error){result={id:stage.id,status:'BLOCKED',reason:error.message,halt:true};}
   report.results.push(result);report.activeStage=null;saveSummary();
   console.log(stage.id+': '+result.status);
   if(result.halt)break;
  }
 }catch(error){if(report.preflight!=='PASS')report.preflight='BLOCKED';report.error=String(error.message);}
 finally{
  rl.close();report.finished=true;report.activeStage=null;
  saveSummary();const text=renderVerificationSummary(report);console.log('\n'+text);console.log('Summary: '+summary);
  console.log('Direct-write proof only. Other release gates remain outstanding. Review details locally before sharing.');
  process.exitCode=/^FINAL_EXIT_CODE=0$/m.test(text)?0:1;
 }
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))await main();
