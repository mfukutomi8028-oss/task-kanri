// Read-only static deployment check; never opens Firebase or a room in the browser.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {inventory,PILOT_PATH,MAIN,CANDIDATE} from './prepare-pilot.mjs';
const here=path.dirname(fileURLToPath(import.meta.url));
const report=JSON.parse(fs.readFileSync(path.join(here,'payload-manifest.json'),'utf8'));
assert.equal(report.main,MAIN);assert.equal(report.candidate,CANDIDATE);
assert.deepEqual(inventory(path.join(here,'payload')).filter(x=>!x.file.startsWith(PILOT_PATH+'/')),report.root);
assert.deepEqual(inventory(path.join(here,'payload',PILOT_PATH)),report.pilot);
const candidateFiles=inventory(path.join(here,'candidate','.pages-runtime'));
const changed=report.pilot.filter((x,i)=>x.sha256!==candidateFiles[i]?.sha256||x.file!==candidateFiles[i]?.file);
assert.equal(candidateFiles.length,report.pilot.length);assert.deepEqual(changed.map(x=>x.file),['config.js']);
console.log('PASS local: root '+report.root.length+' unchanged; pilot '+report.pilot.length+'; only config.js changed');
if(process.argv.includes('--live-baseline')||process.argv.includes('--live-all')){
  const all=process.argv.includes('--live-all');
  // .nojekyll is an artifact processing marker, not an HTTP-served runtime asset.
  const targets=[...report.root.filter(x=>x.file!=='.nojekyll').map(x=>({...x,url:x.file})),...(all?report.pilot.filter(x=>x.file!=='.nojekyll').map(x=>({...x,url:PILOT_PATH+'/'+x.file})):[])];
  let cursor=0,count=0;const failures=[];
  async function worker(){while(cursor<targets.length){const item=targets[cursor++];try{
    const response=await fetch('https://mfukutomi8028-oss.github.io/task-kanri/'+item.url+'?pilot_verify='+CANDIDATE.slice(0,8),{redirect:'error',signal:AbortSignal.timeout(15000),headers:{'Cache-Control':'no-cache'}});
    assert.equal(response.status,200);
    assert.equal(createHash('sha256').update(Buffer.from(await response.arrayBuffer())).digest('hex'),item.sha256);
    count++;
  }catch(error){failures.push({file:item.url,error:error.code??error.cause?.code??error.name});}}}
  await Promise.all(Array.from({length:4},worker));
  if(failures.length){console.error(JSON.stringify({failed:failures.length,examples:failures.slice(0,4)}));throw new Error('Live static payload not verified');}
  console.log('PASS live: '+count+' assets match ('+(all?'root and pilot':'existing root only')+')');
}
