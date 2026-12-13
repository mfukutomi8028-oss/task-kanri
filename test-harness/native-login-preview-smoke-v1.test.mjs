// Dedicated NEW browser integration check. Synthetic demo users/data only.
// Run explicitly via the native-login demo Auth + RTDB emulators, not old CI.
import test from 'node:test';
import assert from 'node:assert/strict';
import {requireNativeLoginPreviewEnvironment,startNativeLoginPreviewServer} from './native-login-preview-server-v1.mjs';
requireNativeLoginPreviewEnvironment();
// Keep the pinned Chromium default, but allow an installed stable browser for
// Windows PCs where the Playwright browser download cannot be completed.
const browserChannel=process.env.TASK_KANRI_TEST_BROWSER_CHANNEL??'chromium';
if(!['chromium','chrome','msedge'].includes(browserChannel))throw new Error('TASK_KANRI_TEST_BROWSER_CHANNEL must be chromium, chrome or msedge');
const PROJECT='demo-task-kanri-native-login',ROOM='test-native-login-preview-v1';
const users=[{uid:'demo-editor',email:'editor@example.invalid',password:'DemoOnly-Editor!1',displayName:'DemoEditor',role:'editor'},{uid:'demo-viewer',email:'viewer@example.invalid',password:'DemoOnly-Viewer!1',displayName:'DemoViewer',role:'viewer'}];

test('actual board entry waits for demo approval; logout and revocation isolate private ToDo',{timeout:180000},async()=>{
  const {initializeApp,deleteApp}=await import('firebase-admin/app');
  const {getAuth}=await import('firebase-admin/auth');
  const {getDatabase}=await import('firebase-admin/database');
  const {chromium}=await import('@playwright/test');
  const {encodeSharedLabels}=await import('../board-shared-labels-v1.mjs');
  const app=initializeApp({projectId:PROJECT,databaseURL:'https://'+PROJECT+'.firebaseio.com'},'native-login-preview-smoke');
  const auth=getAuth(app),db=getDatabase(app),created=[];
  const paths=['boardAccessV1/'+ROOM,'rooms/'+ROOM,'boardPrivateV1/'+ROOM];
  let seeded=false,server,browser;
  try{
    // Fail at browser launch before creating synthetic accounts or records.
    browser=await chromium.launch({headless:true,channel:browserChannel});
    console.log(`Native login browser: ${browserChannel} ${browser.version()}`);
    // Never overwrite a prior fixture or touch another room.
    for(const p of paths)assert.equal((await db.ref(p).get()).exists(),false,'Dedicated fixture room must be empty');
    for(const user of users){
      await auth.createUser({uid:user.uid,email:user.email,password:user.password,emailVerified:true});created.push(user.uid);
    }
    const now=Date.now(),members=Object.fromEntries(users.map(u=>[u.uid,{approved:true,role:u.role,displayName:u.displayName}]));
    const privateRows=Object.fromEntries(users.map(u=>[u.uid,{todos:{['todo-'+u.uid]:{id:'todo-'+u.uid,owner:u.displayName,text:'Private '+u.uid,memo:'',completed:false,completedAt:0,order:0,revision:1,createdAt:now,updatedAt:now}}}]));
    await db.ref().update({[paths[0]]:members,[paths[1]]:{meta:{sharedV1:{users:encodeSharedLabels(users.map(u=>u.displayName),'users'),roomName:'Synthetic login preview'}},tasks:{'demo-task':{id:'demo-task',title:'Synthetic shared task',assignee:'DemoEditor',status:'未着手',priority:'中',category:'その他',revision:1,createdAt:now,updatedAt:now,createdBy:'DemoEditor',updatedBy:'DemoEditor'}}},[paths[2]]:privateRows});
    seeded=true;
    server=await startNativeLoginPreviewServer({port:0});
    const context=await browser.newContext({serviceWorkers:'block'}),page=await context.newPage(),unexpected=[];
    await context.route('**/*',route=>{
      const u=new URL(route.request().url());
      if(u.origin===new URL(server.url).origin||['http://127.0.0.1:9097','http://127.0.0.1:9017'].includes(u.origin)||(u.origin==='https://www.gstatic.com'&&u.pathname.startsWith('/firebasejs/10.12.5/')))return route.continue();
      unexpected.push(u.origin);return route.abort();
    });
    const waitVisible=selector=>page.locator(selector).waitFor({state:'visible',timeout:60000});
    async function revealLogout(){
      // Classic's desktop sidebar hides all side-cards when collapsed.
      // Open it using the real pointer interaction, not a forced click or CSS override.
      await page.locator('.sidebar').hover({position:{x:20,y:20}});
      await waitVisible('#wbNativeSignOut');
    }
    async function login(user){
      let phase='login form';
      try{
        await waitVisible('#wbNativeLoginForm');assert.equal(await page.evaluate(()=>Object.hasOwn(window,'WorkBoardStorageV1')),false);
        phase='submit credentials';
        await page.fill('#wbNativeEmail',user.email);await page.fill('#wbNativePassword',user.password);await page.click('#wbNativeSignIn');
        phase='approved scope and private ToDo';
        await page.waitForFunction(({room,uid})=>{
          const store=window.WorkBoardStorageV1;if(store?.readScope()?.uid!==uid)return false;
          const data=JSON.parse(store.getItem('system-task-todos:'+room)||'[]');return Array.isArray(data)&&data.some(row=>row.id==='todo-'+uid);
        },{room:ROOM,uid:user.uid},{timeout:60000});
        const own=await page.evaluate(room=>JSON.parse(window.WorkBoardStorageV1.getItem('system-task-todos:'+room)||'[]'),ROOM);
        assert.deepEqual(own.map(row=>row.id),['todo-'+user.uid]);
        phase='core, assets and first paint';
        await page.waitForFunction(()=>window.WORK_BOARD_CORE_READY===true&&window.WORK_BOARD_ASSETS_READY===true&&Boolean(document.documentElement.dataset.firstPaintVersion),undefined,{timeout:60000});
        phase='expand sidebar and locate logout';
        await revealLogout();
        console.log('Native login verified: '+user.role);
      }catch(error){
        // Only synthetic fixture identity and non-sensitive UI state; no credentials,
        // token values, localStorage contents or network request bodies.
        const details=await page.evaluate(()=>{
          const node=document.getElementById('wbNativeSignOut'),card=node?.closest('.side-card');
          return {bootMessage:document.getElementById('wbBootMessage')?.textContent,
            coreReady:window.WORK_BOARD_CORE_READY===true,assetsReady:window.WORK_BOARD_ASSETS_READY===true,
            firstPaintVersion:document.documentElement.dataset.firstPaintVersion??null,
            display:document.documentElement.dataset.wbDisplay??null,
            sidebar:document.body.dataset.desktopSidebarState??null,
            hasScope:Boolean(window.WorkBoardStorageV1?.readScope()),
            logoutHidden:node?.hidden??null,logoutVisibility:node?getComputedStyle(node).visibility:null,
            cardDisplay:card?getComputedStyle(card).display:null};
        }).catch(()=>null);
        console.error('Native login failed at '+phase+' ('+user.role+'): '+JSON.stringify(details));
        throw error;
      }
    }
    await page.goto(server.url);await login(users[0]);
    // Origin hides the canonical sidebar, so its settings must expose the
    // same logout operation and must not offer a different signed-in identity.
    await page.locator('#wbDisplayChoiceV356 [data-wb-display-choice="modern"]').click();
    await waitVisible('#originSettingsToggle');
    await page.locator('#originSettingsToggle').click();
    await waitVisible('#originNativeSignOut');
    assert.equal(await page.locator('#originUserSelect').isDisabled(),true);
    await page.locator('#originNativeSignOut').click();
    await waitVisible('#wbNativeLoginForm');await login(users[1]);
    await db.ref(paths[0]+'/demo-viewer/approved').set(false);await waitVisible('#wbNativeSignOutPending');
    assert.equal(await page.evaluate(()=>window.WorkBoardStorageV1.readScope()),null);
    assert.equal(await page.evaluate(room=>window.WorkBoardStorageV1.getItem('system-task-todos:'+room),ROOM),null);
    assert.equal(await page.locator('#wbNativeSignOut').isVisible(),false);assert.equal(await page.locator('#wbNativeSignOutPending').isVisible(),true);assert.equal(await page.locator('#wbNativeSignOutAnonymous').isVisible(),false);
    await page.click('#wbNativeSignOutPending');await waitVisible('#wbNativeLoginForm');
    assert.equal(await page.evaluate(()=>Object.hasOwn(window,'WorkBoardStorageV1')),false);assert.deepEqual(unexpected,[]);
  }finally{
    await browser?.close();await server?.close();
    if(seeded)await db.ref().update(Object.fromEntries(paths.map(p=>[p,null])));
    for(const uid of created)await auth.deleteUser(uid);
    await deleteApp(app);
  }
});
