// Local operator CLI. This file is never imported by the public browser entry.
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createBoardAccessAdmin} from './board-access-admin-service.mjs';
import {adminDeadlineMs,withAdminDeadline,AdminDeadlineError} from './messaging-admin-deadline.mjs';

const production='task-kanri-2ad16',demo='demo-task-kanri-native-login';
const actions=new Set(['create-account','grant-access','change-role','revoke-access','reactivate-access','inspect-access','list-access']);
const usage='Usage: node security/board-access-admin.mjs <create-account|grant-access|change-role|revoke-access|reactivate-access|inspect-access|list-access> --project <project> [--email <email>] [--room <room> --uid <uid> [--name <display name>] [--role <viewer|editor|admin>]] [--apply] [--emulator]';
const values={
  'create-account':['--email'],
  'grant-access':['--room','--uid','--name','--role'],
  'change-role':['--room','--uid','--role'],
  'revoke-access':['--room','--uid'],
  'reactivate-access':['--room','--uid'],
  'inspect-access':['--room','--uid'],
  'list-access':['--room']
};
const roleSet=new Set(['viewer','editor','admin']);
export function parseBoardAccessAdminArgs(args){
  const [action,...rest]=args;
  if(!actions.has(action))throw new Error(usage);
  const options=new Map(),required=new Set(['--project',...values[action]]),flags=new Set(['--apply','--emulator']);
  for(let i=0;i<rest.length;i++){
    const key=rest[i];
    if(options.has(key))throw new Error('Duplicate option');
    if(flags.has(key)){options.set(key,true);continue;}
    if(!required.has(key)||typeof rest[i+1]!=='string'||!rest[i+1]||rest[i+1].startsWith('--'))throw new Error(usage);
    options.set(key,rest[++i]);
  }
  if([...required].some(key=>!options.has(key)))throw new Error(usage);
  if([...options.keys()].some(key=>!required.has(key)&&!flags.has(key)))throw new Error(usage);
  const emulator=options.has('--emulator'),projectId=options.get('--project'),apply=options.has('--apply');
  if(projectId!==(emulator?demo:production))throw new Error('Explicit project does not match target');
  if(apply&&!['create-account','grant-access','change-role','revoke-access','reactivate-access'].includes(action))throw new Error('Read-only command cannot be applied');
  if(action==='grant-access'&&!roleSet.has(options.get('--role')))throw new Error('Invalid room role');
  if(action==='change-role'&&!roleSet.has(options.get('--role')))throw new Error('Invalid room role');
  const command=action==='create-account'
    ?{action,email:options.get('--email')}
    :{action,roomId:options.get('--room'),...(action==='list-access'?{}:{uid:options.get('--uid')}),...(options.has('--name')?{displayName:options.get('--name')} : {}),...(options.has('--role')?{role:options.get('--role')} : {})};
  return {projectId,emulator,apply,command};
}
export function boardAccessAdminProject(projectId,emulator,env){
  if(emulator===true){
    if(projectId!==demo||env.FIREBASE_AUTH_EMULATOR_HOST!=='127.0.0.1:9097'
      ||env.FIREBASE_DATABASE_EMULATOR_HOST!=='127.0.0.1:9017')
      throw new Error('Both isolated native-login loopback emulators are required');
    return {projectId,databaseURL:'http://127.0.0.1:9017/?ns='+demo};
  }
  if(emulator!==false||projectId!==production||env.FIREBASE_AUTH_EMULATOR_HOST||env.FIREBASE_DATABASE_EMULATOR_HOST)
    throw new Error('Production target rejected');
  return {projectId,databaseURL:'https://'+production+'-default-rtdb.firebaseio.com'};
}
export function createFirebaseBoardAccessAdmin({auth,database}={}){
  if(typeof auth?.getUser!=='function'||typeof auth?.getUserByEmail!=='function'
    ||typeof auth?.createUser!=='function'||typeof database?.ref!=='function')
    throw new TypeError('Trusted Firebase Admin SDK required');
  const roomRef=({roomId})=>database.ref('boardAccessV1/'+roomId);
  async function transact(scope,decide){
    let decision,coldNullProbe=false;
    const result=await roomRef(scope).transaction(current=>{
      decision=decide(current);
      // Admin RTDB may first invoke the update callback with a cold null before
      // it has fetched an existing server value. Aborting here would prevent
      // role changes/revocations from ever retrying against the real map.
      if(current===null&&decision?.status!=='ok'&&!coldNullProbe){
        coldNullProbe=true;
        return null;
      }
      return decision?.status==='ok'&&decision.changed===true?decision.value:undefined;
    },undefined,false);
    // A null probe against a genuinely empty room can be reported as a
    // committed no-op by the SDK. It must not turn a rejected command into
    // a successful mutation.
    const committed=Boolean(result.committed&&decision?.status==='ok'&&decision.changed===true);
    return {decision,committed};
  }
  return createBoardAccessAdmin({
    async lookupUserByEmail(email){
      try{return await auth.getUserByEmail(email);}
      catch(error){if(error?.code==='auth/user-not-found')return null;throw error;}
    },
    createUser:input=>auth.createUser(input),
    async lookupUser(uid){
      try{return await auth.getUser(uid);}
      catch(error){if(error?.code==='auth/user-not-found')return null;throw error;}
    },
    async readRoom(scope){return (await roomRef(scope).get()).val();},
    transactRoom:transact
  });
}
async function main(args){
  if(args.length===1&&args[0]==='--help'){console.log(usage);return;}
  const options=parseBoardAccessAdminArgs(args);
  const project=boardAccessAdminProject(options.projectId,options.emulator,process.env);
  const [{initializeApp,deleteApp,applicationDefault},{getAuth},{getDatabase}]=await Promise.all([
    import('firebase-admin/app'),import('firebase-admin/auth'),import('firebase-admin/database')
  ]);
  const app=initializeApp({...project,...(options.emulator?{}:{credential:applicationDefault()})},'board-access-admin');
  try{
    const admin=createFirebaseBoardAccessAdmin({auth:getAuth(app),database:getDatabase(app)});
    const result=await admin.run(options.command,{apply:options.apply});
    const output={projectId:options.projectId,mode:options.apply?'apply':'dry-run',...result};
    if(options.command.action==='create-account'&&result.status==='ok'&&result.applied===true)
      output.nextStep='本人がログイン画面の「パスワードを忘れた場合」からパスワードを設定し、メール確認を完了した後にgrant-accessを実行してください。';
    console.log(JSON.stringify(output,null,2));
    if(result.status!=='ok')process.exitCode=1;
  }finally{await deleteApp(app);}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{await withAdminDeadline(()=>main(process.argv.slice(2)),adminDeadlineMs(process.env));}
  catch(error){
    if(error instanceof AdminDeadlineError){console.error(error.message);process.exit(1);}
    console.error('Board access administration failed; verify arguments, project and local Admin credentials.');
    process.exitCode=1;
  }
}
