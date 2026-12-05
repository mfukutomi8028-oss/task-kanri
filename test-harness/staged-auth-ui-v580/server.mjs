// Ver.580 local-only Auth UI: NEVER expose this process beyond loopback.
// All records, credentials and authorization checks use Firebase Emulators.
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getDatabase } from 'firebase-admin/database';
import {
  createDemoAdminServiceV573, DEMO_PROJECT_V573, DEMO_DB_URL_V573
} from '../../security/firebase-admin-staging-v573.mjs';
import { inspectApprovedAccount } from '../../security/staged-identity-session-v579.mjs';
import { dispatchFormalPreviewRequest } from './formal-preview-http.mjs';
import {createFormalSharedStatusReviewStore} from './formal-shared-status-review-store.mjs';
import { handleRoomTaskEditV578, handlePersonalTodoWrite, handleRoomTaskLifecycle, handlePersonalStickyWrite, handleRoomScheduleWrite, handleRoomKnowledgeWrite, handleRoomTaskDeletionV2, handlePersonalStatusSettingsWrite, handleRoomSharedStatusReview, handleRoomSharedStatusRetirement } from '../../security/room-promotion-request-v572.mjs';

const AUTH_HOST = '127.0.0.1:9099';
const DATABASE_HOST = '127.0.0.1:9001';
const HOST = '127.0.0.1';
const ROOM = 'room-a';
const COOKIE = 'wb_v580_demo';
const SESSION_LIFETIME_MS = 15 * 60 * 1000;
const USERS = Object.freeze([
  { uid:'alice', email:'alice@example.invalid', password:'Demo-Only-A!580',
    displayName:'職員A', role:'editor' },
  { uid:'bob', email:'bob@example.invalid', password:'Demo-Only-B!580',
    displayName:'職員B', role:'viewer' }
]);
const STATIC = Object.freeze({
  '/': ['index.html','text/html; charset=utf-8'],
  '/index.html': ['index.html','text/html; charset=utf-8'],
  '/client.js': ['client.js','text/javascript; charset=utf-8'],
  '/style.css': ['style.css','text/css; charset=utf-8']
});
let instanceNumber = 0;

function requireDemoEmulators() {
  if (process.env.FIREBASE_AUTH_EMULATOR_HOST !== AUTH_HOST
    || process.env.FIREBASE_DATABASE_EMULATOR_HOST !== DATABASE_HOST
    || !DEMO_PROJECT_V573.startsWith('demo-')) {
    throw new Error('Ver.580 requires LOCAL demo Auth and RTDB Emulators; no live endpoints');
  }
}
const makeCookie = (value, maxAge = 900) =>
  COOKIE + '=' + value + '; HttpOnly; SameSite=Strict; Path=/; Max-Age=' + maxAge;
function cookieId(req) {
  const header = String(req.headers.cookie || '');
  const match = new RegExp('(?:^|;\\s*)' + COOKIE + '=([a-f0-9]{64})(?:;|$)').exec(header);
  return match ? match[1] : null;
}
function headers(extra = {}) {
  return {
    'cache-control':'no-store',
    'x-content-type-options':'nosniff',
    'x-frame-options':'DENY',
    'referrer-policy':'no-referrer',
    'content-security-policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'",
    ...extra
  };
}
function json(res, code, value, extra = {}) {
  res.writeHead(code, headers({'content-type':'application/json; charset=utf-8',...extra}));
  res.end(JSON.stringify(value));
}
async function readBody(req) {
  if (!String(req.headers['content-type'] || '').startsWith('application/json')) return null;
  let bytes = 0, value = '';
  for await (const chunk of req) {
    bytes += chunk.byteLength;
    if (bytes > 4096) return null;
    value += chunk.toString('utf8');
  }
  try {
    const data = JSON.parse(value);
    return data && typeof data === 'object' && !Array.isArray(data) ? data : null;
  } catch { return null; }
}
const publicAccount = session => ({
  status:'signed-in',
  displayName:session.displayName, role:session.role,
  canWriteShared:session.canWriteShared, mode:'emulator-only'
});

async function seedDemo(app,formalMode) {
  const auth = getAuth(app), db = getDatabase(app);
  for (const user of USERS) {
    try { await auth.createUser({uid:user.uid,email:user.email,password:user.password,emailVerified:true}); }
    catch (error) {
      if (error?.code !== 'auth/uid-already-exists'
        && error?.code !== 'auth/email-already-exists') throw error;
      await auth.updateUser(user.uid,{email:user.email,password:user.password,disabled:false,emailVerified:true});
    }
  }
  const members = {}, identities = {};
  for (const user of USERS) {
    members[user.uid] = user.role;
    identities[user.uid] = {displayName:user.displayName,approved:true};
  }
  // Synthetic data on a demo project only; never touches /rooms or real data.
  await db.ref('roomsV2/' + ROOM).set({
    access:{members},internal:{identities},
    shared:{
      tasks:{sample:{title:'架空の業務タスク',revision:1,...(formalMode?{description:'Synthetic existing task body'}:{})}},
      ...(formalMode?{
        schedules:{'sample-schedule':{id:'sample-schedule',title:'架空の予定',startAt:'2026-12-03T09:00',endAt:'2026-12-03T10:00',revision:1}},
        knowledge:{'sample-knowledge':{id:'sample-knowledge',title:'架空のナレッジ',summary:'Synthetic only',revision:1}},
        businessMemos:{'sample-memo':{id:'sample-memo',title:'架空の業務メモ',body:'Synthetic only',revision:1}},
        taskStarts:{sample:{date:'2026-12-03',revision:1},'sample-unassigned':{date:'',revision:1}}
      }:{})
    },
    ...(formalMode?{personal:Object.fromEntries(USERS.map(({uid})=>{
      const label=uid==='alice'?'Alice':'Bob',noteId='note-'+uid;
      return [uid,{
        todos:{['sample-'+uid]:{id:'sample-'+uid,ownerUid:uid,text:'Synthetic '+label+' ToDo',memo:'Synthetic '+label+' memo',completed:false,revision:1,order:0}},
        stickyNotes:{[noteId]:{schemaVersion:1,id:noteId,ownerUid:uid,roomId:ROOM,createdAt:1000,updatedAt:1000,
          content:{revision:1,text:'Synthetic '+label+' note',updatedAt:1000},appearance:{revision:1,color:'lemon',updatedAt:1000},
          layout:{revision:1,x:24,y:24,width:280,height:220,zIndex:1,page:1,updatedAt:1000},mobile:{revision:1,order:0,updatedAt:1000}}},
        inbox:{['event-'+uid]:{taskId:'sample',type:'update',title:'Synthetic '+label+' notice',body:'Synthetic only',actor:'Demo',createdAt:1000,readAt:0}},
        reminders:{sample:{at:1796263200000,note:'Synthetic '+label+' reminder',updatedAt:1000}}
      }];
    }))}:{})
  });
}

/**
 * Start the demo server on a random 127.0.0.1 port. Session IDs and Firebase
 * tokens remain server-side; the browser only receives a SameSite HttpOnly
 * cookie and the approved display name / role.
 */
export async function startStagedAuthPreviewV580({formalMode=false,knowledgePreview=false,sharedStatusPreview=false}={}) {
  requireDemoEmulators();
  if(typeof formalMode!=='boolean')throw new TypeError('Explicit formal preview mode required');
  if(typeof knowledgePreview!=='boolean'||(knowledgePreview&&!formalMode))throw new TypeError('Explicit formal knowledge preview mode required');
  if(typeof sharedStatusPreview!=='boolean'||(sharedStatusPreview&&!formalMode))throw new TypeError('Explicit formal shared status preview mode required');
  const app = initializeApp({
    projectId:DEMO_PROJECT_V573,databaseURL:DEMO_DB_URL_V573
  }, 'v580-auth-preview-' + (++instanceNumber));
  let server;
  try {
    const service = createDemoAdminServiceV573(app);
    const sharedStatusReviews=sharedStatusPreview?createFormalSharedStatusReviewStore():null;
    await seedDemo(app,formalMode);
    const sessions = new Map();
    let simulateOffline = false, sessionPause = null;

    // A GET must not modify the browser cookie. A delayed response for an old
    // session could otherwise erase a newly issued cookie in another tab.
    function rejectStaleSession(id, stored, res) {
      if (!stored || sessions.get(id) !== stored) {
        json(res,200,{status:'signed-out'});
        return true;
      }
      if (stored.expiresAt <= Date.now()) {
        sessions.delete(id);
        json(res,401,{status:'session-expired'});
        return true;
      }
      return false;
    }

    async function inspectSession(req, res) {
      const id = cookieId(req), stored = id && sessions.get(id);
      if (rejectStaleSession(id, stored, res)) return;
      if (simulateOffline) {
        json(res,503,{status:'offline'});
        return;
      }
      const verified = await inspectApprovedAccount({
        authorizationHeader:'Bearer ' + stored.idToken, roomId:ROOM
      },service);
      // The demo-only Node test harness can pause this exact boundary.
      const pause = sessionPause;
      if (pause && !pause.claimed) {
        pause.claimed = true;
        pause.enter();
        await pause.wait;
        if (sessionPause === pause) sessionPause = null;
      }
      // Auth and membership checks are asynchronous. Recheck session identity
      // and expiry before publishing any private account information.
      if (rejectStaleSession(id, stored, res)) return;
      if (simulateOffline || verified.status === 'unavailable') {
        json(res,503,{status:'offline'});
        return;
      }
      if (verified.status !== 'bound' || verified.session.uid !== stored.uid) {
        sessions.delete(id);
        json(res,401,{status:'sign-in-required'});
        return;
      }
      json(res,200,publicAccount(verified.session));
    }

    async function login(req,res) {
      const body = await readBody(req);
      if (!body || Object.keys(body).sort().join(',') !== 'email,password'
        || typeof body.email !== 'string' || body.email.length > 150
        || typeof body.password !== 'string' || body.password.length > 128
        || !body.password) {
        json(res,400,{status:'invalid-request'});
        return;
      }
      if (simulateOffline) {
        json(res,503,{status:'offline'});
        return;
      }
      let response;
      try {
        response = await fetch('http://' + AUTH_HOST
          + '/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo', {
          method:'POST',headers:{'content-type':'application/json'},
          body:JSON.stringify({email:body.email,password:body.password,returnSecureToken:true}),
          signal:AbortSignal.timeout(4500)
        });
      } catch {
        json(res,503,{status:'offline'});
        return;
      }
      if (!response.ok) {
        json(res,response.status >= 500 ? 503 : 401,{
          status:response.status >= 500 ? 'offline' : 'invalid-credentials'
        });
        return;
      }
      let payload;
      try { payload = await response.json(); }
      catch { json(res,503,{status:'offline'}); return; }
      if (!payload || typeof payload.idToken !== 'string') {
        json(res,503,{status:'offline'});
        return;
      }
      const verified = await inspectApprovedAccount({
        authorizationHeader:'Bearer ' + payload.idToken, roomId:ROOM
      },service);
      if (verified.status !== 'bound') {
        json(res,verified.status === 'unavailable' ? 503 : 403,
          {status:verified.status === 'unavailable' ? 'offline' : 'not-authorized'});
        return;
      }
      const previous = cookieId(req);
      if (previous) sessions.delete(previous);
      const id = randomBytes(32).toString('hex');
      sessions.set(id,{
        idToken:payload.idToken, uid:verified.session.uid, expiresAt:Date.now()+SESSION_LIFETIME_MS
      });
      json(res,200,publicAccount(verified.session), {'set-cookie':makeCookie(id)});
    }

    server = http.createServer(async (req,res) => {
      const port = server.address()?.port;
      const origin = 'http://' + HOST + ':' + port;
      if (req.headers.host !== HOST + ':' + port) {
        json(res,400,{status:'invalid-host'});
        return;
      }
      let pathname;
      try { pathname = new URL(req.url || '/',origin).pathname; }
      catch { json(res,400,{status:'invalid-request'}); return; }
      // Optional SDK preview. Do not mix its bearer authority with cookie sessions.
      if(formalMode){
        try{
          const formal=await dispatchFormalPreviewRequest({
            method:req.method,pathname,origin,originHeader:req.headers.origin,
            authorizationHeader:req.headers.authorization,
            contentType:req.headers['content-type'],bodyStream:req,
            hasBody:Boolean(req.headers['transfer-encoding']||Number(req.headers['content-length']||0)>0)
          },{
            inspect:async authorizationHeader=>simulateOffline?{status:'unavailable'}:
              inspectApprovedAccount({authorizationHeader,roomId:ROOM},service),
            writeTask:request=>handleRoomTaskEditV578(request,service),
            writeTodo:request=>handlePersonalTodoWrite(request,service),
            writeStatusSettings:request=>handlePersonalStatusSettingsWrite(request,service),
            sharedStatusPreview,sharedStatusReviews,
            reviewSharedStatus:request=>simulateOffline?{status:'unavailable'}:handleRoomSharedStatusReview(request,service),
            writeSharedStatus:request=>simulateOffline?{status:'unavailable'}:handleRoomSharedStatusRetirement(request,service),
            writeSticky:request=>handlePersonalStickyWrite(request,service),
            writeLifecycle:request=>handleRoomTaskLifecycle(request,service),
            writeSchedule:request=>handleRoomScheduleWrite(request,service),
            knowledgePreview,
            writeKnowledge:request=>handleRoomKnowledgeWrite(request,service),
            writeMixedDeletion:request=>handleRoomTaskDeletionV2(request,service),
            async readScheduleDeletionRoom(roomId){
              // Explicitly selected demo-room deletion review only. The complete
              // room is needed for dependency checks; never return it to clients
              // or add this parent read to ordinary board projection.
              // The dispatcher bounds processing after the SDK snapshot read.
              if(simulateOffline||roomId!==ROOM)throw Error('Deletion review unavailable');
              return (await getDatabase(app).ref('roomsV2/'+ROOM).get()).val();
            },
            async readScheduleSettings(roomId){
              // Fixed leaves only. No caller-selected metadata path, full
              // internal/meta snapshot, identity map or other private data.
              if(simulateOffline||roomId!==ROOM)throw Error('Schedule settings unavailable');
              const base='roomsV2/'+ROOM+'/internal/meta/';
              const [users,categories,roomName]=await Promise.all([
                getDatabase(app).ref(base+'users').orderByKey().limitToFirst(501).get(),
                getDatabase(app).ref(base+'categories').orderByKey().limitToFirst(501).get(),
                getDatabase(app).ref(base+'roomName').get()
              ]);
              const name=roomName.val();
              return {users:users.val(),categories:categories.val(),...(name===null?{}:{roomName:name})};
            },
            async readCollection(path){
              // Restrict even trusted adapter inputs to the synthetic room's
              // reviewed leaf collection types and known fixture identities.
              const allowed=[
                ...['tasks','schedules','knowledge','businessMemos','taskStarts'].map(key=>'roomsV2/'+ROOM+'/shared/'+key),
                ...USERS.flatMap(user=>['todos','stickyNotes','inbox','reminders','statusSettings'].map(key=>'roomsV2/'+ROOM+'/personal/'+user.uid+'/'+key))
              ];
              if(simulateOffline||!allowed.includes(path))throw Error('Collection unavailable');
              return (await getDatabase(app).ref(path).orderByKey().limitToFirst(path.endsWith('/stickyNotes')?201:501).get()).val();
            }
          });
          if(formal){res.writeHead(formal.code,formal.headers);res.end(formal.body);return;}
        }catch{json(res,503,{status:'offline'});return;}
      }
      if (req.method === 'GET' && STATIC[pathname]) {
        const [file,type] = STATIC[pathname];
        res.writeHead(200,headers({'content-type':type}));
        res.end(readFileSync(new URL(file,import.meta.url)));
        return;
      }
      if (req.method === 'GET' && pathname === '/api/session') {
        try { await inspectSession(req,res); }
        catch { json(res,503,{status:'offline'}); }
        return;
      }
      if (req.method !== 'POST' ||
        !['/api/login','/api/logout'].includes(pathname)) {
        json(res,404,{status:'not-found'});
        return;
      }
      if (req.headers.origin !== origin) {
        json(res,403,{status:'invalid-origin'});
        return;
      }
      if (pathname === '/api/logout') {
        const id = cookieId(req);
        if (id) sessions.delete(id);
        json(res,200,{status:'signed-out'},{'set-cookie':makeCookie('',0)});
        return;
      }
      try { await login(req,res); }
      catch { json(res,503,{status:'offline'}); }
    });
    await new Promise((resolve,reject) => {
      server.once('error',reject);
      server.listen(0,HOST,resolve);
    });
    return Object.freeze({
      url:'http://' + HOST + ':' + server.address().port,
      ...(formalMode?{formalUrl:'http://'+HOST+':'+server.address().port+'/formal/'}:{}),
      setOfflineForTest(value) { simulateOffline = value === true; },
      // Test-only helpers are returned to the Node harness; no HTTP endpoint
      // mutates roles, approvals or sessions. Emulator data only.
      async setDemoRoleForTest(uid, role) {
        if (!USERS.some(user => user.uid === uid)
          || (role !== null && !['viewer','editor','admin'].includes(role))) {
          throw new Error('Invalid demo-only role');
        }
        const target = getDatabase(app).ref('roomsV2/' + ROOM + '/access/members/' + uid);
        if (role === null) await target.remove();
        else await target.set(role);
      },
      async setDemoApprovalForTest(uid, approved) {
        if (!USERS.some(user => user.uid === uid) || typeof approved !== 'boolean') {
          throw new Error('Invalid demo-only approval');
        }
        await getDatabase(app).ref('roomsV2/' + ROOM + '/internal/identities/'
          + uid + '/approved').set(approved);
      },
      async setDemoSuspensionForTest(uid, suspended) {
        if (!formalMode || !USERS.some(user => user.uid === uid) || typeof suspended !== 'boolean')
          throw new Error('Invalid demo-only suspension');
        // Keep the approval flag unchanged to exercise the persisted fence.
        await getDatabase(app).ref('roomsV2/' + ROOM + '/internal/identities/' + uid)
          .update({suspendedAt:suspended?Date.now():null,suspendedByUid:suspended?'synthetic-admin':null});
      },
      async setDemoEmailVerifiedForTest(uid, emailVerified) {
        if (!USERS.some(user => user.uid === uid) || typeof emailVerified !== 'boolean') {
          throw new Error('Invalid demo-only email verification state');
        }
        await getAuth(app).updateUser(uid,{emailVerified});
      },
      pauseNextSessionCheckForTest() {
        if (sessionPause) throw new Error('A demo-only session check is already paused');
        let enter, release;
        const entered = new Promise(resolve => { enter = resolve; });
        const wait = new Promise(resolve => { release = resolve; });
        sessionPause = {enter,wait,release,claimed:false};
        return Object.freeze({entered,release});
      },
      expireSessionForTest(cookieHeader) {
        const id = cookieId({headers:{cookie:String(cookieHeader || '')}});
        const stored = id && sessions.get(id);
        if (!stored) throw new Error('No demo session to expire');
        stored.expiresAt = Date.now() - 1;
      },
      async close() {
        sessionPause?.release();
        sessions.clear();
        await new Promise(resolve => server.close(resolve));
        await deleteApp(app);
      }
    });
  } catch(error) {
    if(server?.listening)await new Promise(resolve=>server.close(resolve));
    await deleteApp(app);
    throw error;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  startStagedAuthPreviewV580({formalMode:process.argv.includes('--formal'),sharedStatusPreview:process.argv.includes('--shared-status')}).then(preview => {
    // Never print credentials, cookies, tokens or Firebase real project IDs.
    process.stdout.write('Auth Emulator preview: ' + (preview.formalUrl||preview.url) + '\n');
    for (const signal of ['SIGINT','SIGTERM'])
      process.once(signal,() => preview.close().then(() => process.exit(0)));
  }).catch(() => {
    console.error('Local Auth/RTDB Emulators are required; server was not started.');
    process.exitCode = 1;
  });
}
