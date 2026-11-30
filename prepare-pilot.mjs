// Local preparation only. No network writes, authentication, or production enablement.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import vm from 'node:vm';

export const MAIN = 'fdbe111e11f45cc747dc4af68f791609dcb3e63f';
export const CANDIDATE = '57f6479f053b2c8f18f5d43e1543f1ed2e8c31e1';
// Edge routing pin near the Firebase database (us-central1); see the r2 latency history.
export const REGION = 'us-east-1';
export const PILOT_PATH = 'messaging-pilot-dcb1dce4';
export const ENDPOINT = 'https://aocorhluftiqcygqxdeu.supabase.co/functions/v1/workboard-messaging';
const here = path.dirname(fileURLToPath(import.meta.url));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
export function inventory(root, prefix = '') {
  return fs.readdirSync(path.join(root, prefix), {withFileTypes:true}).flatMap(entry => {
    assert.ok(!entry.isSymbolicLink(), 'No published symbolic links');
    const name = path.posix.join(prefix, entry.name);
    return entry.isDirectory() ? inventory(root, name) : [{file:name, sha256:sha(fs.readFileSync(path.join(root, name)))}];
  }).sort((a,b)=>a.file.localeCompare(b.file));
}
export async function stage(baseline, candidate, output, report) {
  assert.equal(execFileSync('git', ['rev-parse','HEAD'], {cwd:baseline,encoding:'utf8'}).trim(), MAIN);
  assert.equal(execFileSync('git', ['rev-parse','HEAD'], {cwd:candidate,encoding:'utf8'}).trim(), CANDIDATE);
  assert.ok(!fs.existsSync(output), 'Use a fresh output directory; never remove an existing payload');
  const {buildPages:buildMain} = await import(pathToFileURL(path.join(baseline,'test-harness/build-pages-runtime-v382.mjs')));
  const {buildPages:buildCandidate} = await import(pathToFileURL(path.join(candidate,'test-harness/build-pages-runtime-v382.mjs')));
  const mainOutput=path.join(baseline,'.pages-runtime');
  const candidateOutput=path.join(candidate,'.pages-runtime');
  assert.ok(!fs.existsSync(mainOutput)&&!fs.existsSync(candidateOutput),'Fresh runtime directories required');
  buildMain(baseline, mainOutput);
  buildCandidate(candidate, candidateOutput);
  fs.cpSync(mainOutput,output,{recursive:true,errorOnExist:true});
  const before = inventory(output);
  assert.ok(!fs.existsSync(path.join(output,PILOT_PATH)), 'Pilot path must not overwrite a baseline asset');
  fs.cpSync(candidateOutput,path.join(output,PILOT_PATH),{recursive:true,errorOnExist:true});
  const configPath = path.join(output,PILOT_PATH,'config.js');
  const original = fs.readFileSync(configPath,'utf8');
  const oldLine = "window.WORK_BOARD_MESSAGING = Object.freeze({ enabled: false, endpoint: '', attachmentsEnabled: false, recordLinksEnabled: false });";
  assert.equal(original.split(oldLine).length,2,'Exactly one approved configuration declaration');
  const enabledLine = `window.WORK_BOARD_MESSAGING = Object.freeze({ enabled: true, endpoint: '${ENDPOINT}', attachmentsEnabled: true, recordLinksEnabled: false, region: '${REGION}' });`;
  fs.writeFileSync(configPath,original.replace(oldLine,enabledLine));
  const config = {};
  vm.runInNewContext(enabledLine,{window:config,Object});
  assert.deepEqual(JSON.parse(JSON.stringify(config.WORK_BOARD_MESSAGING)),{enabled:true,endpoint:ENDPOINT,attachmentsEnabled:true,recordLinksEnabled:false,region:REGION});
  const after = inventory(output).filter(item=>!item.file.startsWith(PILOT_PATH+'/'));
  assert.deepEqual(after,before,'Every existing root asset is byte-identical');
  const pilot = inventory(path.join(output,PILOT_PATH));
  // Every candidate output except its one public configuration line remains exact.
  for(const item of pilot) {
    const source = path.join(candidate,item.file);
    if(item.file === 'config.js') continue;
    if(fs.existsSync(source)) assert.equal(item.sha256,sha(fs.readFileSync(source)),'Exact candidate '+item.file);
  }
  const manifest = {main:MAIN,candidate:CANDIDATE,pilotPath:PILOT_PATH,
    deployment:'NOT_DEPLOYED',backendEnabled:false,
    rootFiles:before.length,pilotFiles:pilot.length,
    configDifference:{enabled:[false,true],endpoint:['',ENDPOINT],attachmentsEnabled:[false,true],recordLinksEnabled:[false,false],region:[null,REGION]},
    root:before,pilot};
  fs.writeFileSync(report,JSON.stringify(manifest,null,2)+'\n');
  console.log(JSON.stringify({rootFiles:before.length,pilotFiles:pilot.length,rootUnchanged:true,configChanges:4,region:REGION,recordLinksEnabled:false,report}));
  return manifest;
}
if(process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  if(process.argv.length===5) await stage(...process.argv.slice(2),path.join(path.dirname(process.argv[4]),'payload-manifest.json'));
  else if(process.argv.length===2) {
    const repo=path.resolve(here,'../remediation-pr1014');
    for(const [name,ref] of [['baseline',MAIN],['candidate',CANDIDATE]]) {
      const target=path.join(here,name);
      assert.ok(!fs.existsSync(target),'Fresh source directory required');
      fs.mkdirSync(target,{recursive:true});
      const archive=path.join(here,name+'.tar');
      execFileSync('git',['-c','core.autocrlf=false','archive','--format=tar','--output='+archive,ref],{cwd:repo});
      execFileSync('tar',['-xf',archive,'-C',target]);
      // Attach the exact source revision for stage() without touching any shared repository.
      execFileSync('git',['init','--quiet'],{cwd:target});
      execFileSync('git',['fetch','--quiet',repo,ref],{cwd:target});
      execFileSync('git',['reset','--mixed','--quiet','FETCH_HEAD'],{cwd:target});
    }
    await stage(path.join(here,'baseline'),path.join(here,'candidate'),path.join(here,'payload'),path.join(here,'payload-manifest.json'));
  } else throw new Error('Usage: node prepare-pilot.mjs [baseline candidate output]');
}
