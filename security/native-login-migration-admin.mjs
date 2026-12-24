// Local operator CLI for the one-time move of a room to formal login, and for
// room backups. Never exposed through Pages. The pure plan and all comparisons
// live in the offline modules; this file only moves complete room snapshots.
//
//   snapshot  read all branches of one room into a new local file
//   stage     add the planned formal paths; the legacy records are not touched
//   unstage   remove exactly those paths again, only while nobody has used them
//   restore   write a snapshot into a completely empty destination
//
// Every write is a single atomic update after an exact comparison with the live
// data, and is read back. Output is aggregate; it never contains record values.
import {readFileSync,statSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {adminDeadlineMs,withAdminDeadline,AdminDeadlineError} from './messaging-admin-deadline.mjs';
import {snapshotBranches,verifyNativeLoginBackupRestore} from './native-login-backup-verify-v1.mjs';
import {migrationReason,planNativeLoginStage} from './native-login-migration-reconcile-v1.mjs';
import {reviewNativeLoginPreflight,writeRestrictedFile} from './native-login-migration-review-v1.mjs';

const production='task-kanri-2ad16',demo='demo-task-kanri-native-login',MAX_BYTES=10000000;
const branches=Object.entries(snapshotBranches);
const fileOptions={snapshot:['--output'],stage:['--before','--mappings'],unstage:['--before','--mappings'],restore:['--snapshot']};
const usage='Usage: node security/native-login-migration-admin.mjs <snapshot --output <new file>|stage --before <file> --mappings <file>|unstage --before <file> --mappings <file>|restore --snapshot <file>> --project <project> --room <room> [--apply] [--emulator]';
const done=(status,changed,extra={})=>({status,changed,...extra});
const valid=snapshot=>verifyNativeLoginBackupRestore({backup:snapshot,restored:snapshot}).status==='MATCH';
const hasPriority=value=>value!==null&&typeof value==='object'&&(Object.hasOwn(value,'.priority')||Object.values(value).some(hasPriority));
const matches=(a,b)=>verifyNativeLoginBackupRestore({backup:a,restored:b}).status==='MATCH';

export function parseMigrationAdminArgs(args){
  const [action,...rest]=args;
  if(!Object.hasOwn(fileOptions,action))throw new Error(usage);
  const required=new Set(['--project','--room',...fileOptions[action]]),flags=new Set(['--emulator',...(action==='snapshot'?[]:['--apply'])]),options=new Map();
  for(let i=0;i<rest.length;i++){
    const key=rest[i];
    if(options.has(key))throw new Error('Duplicate option');
    if(flags.has(key)){options.set(key,true);continue;}
    if(!required.has(key)||typeof rest[i+1]!=='string'||!rest[i+1]||rest[i+1].startsWith('--'))throw new Error(usage);
    options.set(key,rest[++i]);
  }
  if([...required].some(key=>!options.has(key)))throw new Error(usage);
  const emulator=options.has('--emulator'),projectId=options.get('--project');
  if(projectId!==(emulator?demo:production))throw new Error('Explicit project does not match target');
  return {action,projectId,emulator,apply:options.has('--apply'),roomId:options.get('--room'),files:fileOptions[action].map(key=>options.get(key))};
}
export function migrationAdminProject(projectId,emulator,env){
  if(emulator===true){
    if(projectId!==demo||env.FIREBASE_DATABASE_EMULATOR_HOST!=='127.0.0.1:9017')throw new Error('The isolated native-login loopback emulator is required');
    return {projectId,databaseURL:'http://127.0.0.1:9017/?ns='+demo};
  }
  if(emulator!==false||projectId!==production||env.FIREBASE_AUTH_EMULATOR_HOST||env.FIREBASE_DATABASE_EMULATOR_HOST)throw new Error('Production target rejected');
  return {projectId,databaseURL:'https://'+production+'-default-rtdb.firebaseio.com'};
}

export function createNativeLoginMigrationAdmin(database){
  if(typeof database?.ref!=='function')throw new TypeError('Trusted Firebase Admin SDK required');
  async function readOnce(roomId){
    const values=await Promise.all(branches.map(async([name,root])=>{
      const snapshot=await database.ref(root+'/'+roomId).get();
      // JSON does not carry RTDB priorities. The board never sets one, so a
      // record with a priority is unknown data and must not be dropped.
      if(hasPriority(snapshot.exportVal()))throw new Error('priority-present');
      return [name,snapshot.val()];
    }));
    return {roomId,...Object.fromEntries(values)};
  }
  // The branches are separate reads. Two equal rounds show that no writer was
  // active in between; otherwise the copy could mix two states.
  async function readStable(roomId){
    const first=await readOnce(roomId),second=await readOnce(roomId);
    if(!isDeepStrictEqual(first,second))throw new Error('writers-active');
    return first;
  }
  const guard=operation=>async(...args)=>{
    try{return await operation(...args);}
    catch(error){return done(['priority-present','writers-active'].includes(error?.message)?error.message:'unavailable',false);}
  };
  // After the update was sent, a failure no longer means "nothing changed".
  async function write(roomId,paths,expected,extra={}){
    try{
      await database.ref().update(paths);
      const after=await readStable(roomId);
      return done(matches(expected(after),after)?'ok':'readback-mismatch',true,extra);
    }catch{return done('outcome-unknown',true,extra);}
  }
  function stagePaths(roomId,plan){
    const {meta,...rest}=plan.derived,paths={['rooms/'+roomId+'/meta/sharedV1']:meta.sharedV1};
    for(const [key,value] of Object.entries(rest))paths['rooms/'+roomId+'/'+key]=value;
    for(const [uid,value] of Object.entries(plan.privateData??{}))paths['boardPrivateV1/'+roomId+'/'+uid]=value;
    return paths;
  }
  async function prepare(roomId,before,mappings){
    if(!valid(before)||before.roomId!==roomId)return {stop:done('invalid-input',false)};
    const preflight=reviewNativeLoginPreflight(before,mappings);
    if(preflight.status!=='CLEAR')return {stop:done('preflight-review',false,{preflight})};
    let plan;
    try{plan=planNativeLoginStage({room:before.room,mappings});}catch(error){return {stop:done(migrationReason(error),false)};}
    return {plan,paths:stagePaths(roomId,plan),live:await readStable(roomId)};
  }
  const snapshot=guard(async roomId=>{
    const value=await readStable(roomId);
    return valid(value)?done('ok',false,{snapshot:value}):done('invalid-room',false);
  });
  const stage=guard(async({roomId,before,mappings},{apply=false}={})=>{
    const {stop,plan,paths,live}=await prepare(roomId,before,mappings);
    if(stop)return stop;
    if(!matches(before,live))return done('source-changed',false);
    const counts={...plan.counts,paths:Object.keys(paths).length};
    if(!apply)return done('ok',false,{counts});
    return write(roomId,paths,()=>({...before,room:plan.room,privateData:plan.privateData}),{counts});
  });
  // Access approvals and messaging bindings belong to their own CLIs and stay.
  const unstage=guard(async({roomId,before,mappings},{apply=false}={})=>{
    const {stop,plan,paths,live}=await prepare(roomId,before,mappings);
    if(stop)return stop;
    if(!matches({...live,room:plan.room,privateData:plan.privateData},live))return done('formal-data-changed',false);
    if(!apply)return done('ok',false,{counts:{paths:Object.keys(paths).length}});
    return write(roomId,Object.fromEntries(Object.keys(paths).map(key=>[key,null])),after=>({...after,room:before.room,privateData:before.privateData}));
  });
  const restore=guard(async({roomId,snapshot:source},{apply=false}={})=>{
    if(!valid(source)||source.roomId!==roomId)return done('invalid-input',false);
    const live=await readStable(roomId);
    if(branches.some(([name])=>live[name]!==null))return done('destination-not-empty',false);
    if(!apply)return done('ok',false);
    return write(roomId,Object.fromEntries(branches.filter(([name])=>source[name]!==null).map(([name,root])=>[root+'/'+roomId,source[name]])),()=>source);
  });
  return Object.freeze({snapshot,stage,unstage,restore});
}

function readLocalJson(file){
  const info=statSync(file);if(!info.isFile()||info.size>MAX_BYTES)throw new Error('invalid-input');
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(readFileSync(file)));
}
async function main(args){
  if(args.length===1&&args[0]==='--help'){console.log(usage);return;}
  const {action,projectId,emulator,apply,roomId,files}=parseMigrationAdminArgs(args),project=migrationAdminProject(projectId,emulator,process.env);
  const inputs=action==='snapshot'?[]:files.map(readLocalJson);
  const [{initializeApp,deleteApp,applicationDefault},{getDatabase}]=await Promise.all([import('firebase-admin/app'),import('firebase-admin/database')]);
  const app=initializeApp({...project,...(emulator?{}:{credential:applicationDefault()})},'native-login-migration-admin');
  try{
    const admin=createNativeLoginMigrationAdmin(getDatabase(app));
    let result;
    if(action==='snapshot'){
      const {snapshot,...report}=await admin.snapshot(roomId);result=report;
      if(snapshot){
        const text=JSON.stringify(snapshot);
        // The offline tools refuse a larger file, so do not leave one behind.
        if(Buffer.byteLength(text,'utf8')>MAX_BYTES)result=done('too-large',false);
        else writeRestrictedFile(files[0],text);
      }
    }else if(action==='restore')result=await admin.restore({roomId,snapshot:inputs[0]},{apply});
    else result=await admin[action]({roomId,before:inputs[0],mappings:inputs[1]},{apply});
    console.log(JSON.stringify({projectId,action,mode:action==='snapshot'?'read-only':apply?'apply':'dry-run',...result,productionReady:false},null,2));
    if(result.status!=='ok')process.exitCode=1;
  }finally{await deleteApp(app);}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{await withAdminDeadline(()=>main(process.argv.slice(2)),adminDeadlineMs(process.env));}
  catch(error){
    if(error instanceof AdminDeadlineError){console.error(error.message);process.exit(1);}
    console.error('Room migration administration failed; verify arguments, project, files and local Admin credentials.');process.exitCode=1;
  }
}
