// Real Chromium + installed Firebase browser Auth SDK + local trusted Admin RTDB.
// All addresses and accounts are synthetic; no requests to production hosts.
import assert from 'node:assert/strict';
import {chromium,expect} from '@playwright/test';
import {initializeApp,deleteApp} from 'firebase-admin/app';
import {getDatabase} from 'firebase-admin/database';
import {DEMO_PROJECT_V573,DEMO_DB_URL_V573} from '../../security/firebase-admin-staging-v573.mjs';
import {startStagedAuthPreviewV580} from './server.mjs';
import {settleFormalAckReplay} from './formal-ack-replay.mjs';

if(process.env.FIREBASE_AUTH_EMULATOR_HOST!=='127.0.0.1:9099'||process.env.FIREBASE_DATABASE_EMULATOR_HOST!=='127.0.0.1:9001'||DEMO_PROJECT_V573!=='demo-task-kanri-v568')throw Error('Local emulator required');
const preview=await startStagedAuthPreviewV580({formalMode:true,knowledgePreview:true});
let browser,settingsApp,settingsRoot,settingsBefore,diagnosticContext;
const recentRequests=[];
const diagnosticPaths=new Set(['/formal/access','/formal/board','/formal/status-settings','/formal/status-settings-write','/formal/task-edit','/formal/task-lifecycle','/formal/sticky-write','/formal/todo-write','/formal/schedule-write','/formal/knowledge-write','/formal/task-delete-v2']);
function recordDiagnostic(kind,request,code){
 const path=new URL(request.url()).pathname;
 if(!diagnosticPaths.has(path))return;
 recentRequests.push({kind,path,...(code===undefined?{}:{code}),at:Date.now()});
 if(recentRequests.length>60)recentRequests.shift();
}
async function restoreStatusSettings(){
  if(!settingsApp)return;
  try{if(settingsBefore)await settingsRoot.update(settingsBefore);}finally{await deleteApp(settingsApp);settingsApp=null;}
}
try{
  settingsApp=initializeApp({projectId:DEMO_PROJECT_V573,databaseURL:DEMO_DB_URL_V573},'formal-browser-status-settings-test');
  settingsRoot=getDatabase(settingsApp).ref('roomsV2/room-a/personal');
  settingsBefore=Object.fromEntries(await Promise.all(['alice','bob'].map(async uid=>[uid+'/statusSettings',(await settingsRoot.child(uid+'/statusSettings').get()).val()])));
  await settingsRoot.update({'alice/statusSettings':{ownerUid:'alice',statuses:['<b>A waiting</b>','\u5b8c\u4e86']},'bob/statusSettings':{ownerUid:'bob',statuses:['B waiting','\u5b8c\u4e86']}});
  browser=await chromium.launch({headless:true});
  const context=await browser.newContext();diagnosticContext=context;
  context.on('request',request=>recordDiagnostic('request',request));
  context.on('response',response=>recordDiagnostic('response',response.request(),response.status()));
  context.on('requestfailed',request=>recordDiagnostic('failed',request));
  const blocked=[];
  await context.route('**/*',route=>{const url=new URL(route.request().url());if(url.hostname==='127.0.0.1'&&url.protocol==='http:'&&[new URL(preview.url).port,'9099'].includes(url.port))return route.continue();blocked.push(url.origin);return route.abort();});
  const page=await context.newPage();const el=id=>page.locator('#'+id);
  const login=async(email,password,remember=false)=>{await el('formalEmail').fill(email);await el('rememberAccount').setChecked(remember);await el('password').fill(password);await el('signIn').click();};
  const authPanel=()=>expect(el('authPanel')).toBeVisible({timeout:15000});
  const bound=()=>expect(el('privatePanel')).toBeVisible({timeout:15000});
  async function sharedLists(){
    await expect(el('formalTasks')).toHaveText('架空の業務タスク',{timeout:15000});
    await expect(el('formalSchedules')).toContainText('架空の予定');
    await expect(el('formalSchedules')).toContainText('2026-12-03T09:00');
    await expect(el('formalKnowledge')).toHaveText('架空のナレッジ');
    await expect(el('formalBusinessMemos')).toHaveText('架空の業務メモ');
    await expect(el('formalTaskStarts')).toContainText('架空の業務タスク / 2026-12-03');
    await expect(el('formalTaskStarts')).toContainText('未設定');
  }
  async function privateLists(label,other){
    for(const [id,kind] of [['formalStickyNotes','note'],['formalInbox','notice'],['formalReminders','reminder']]){
      await expect(el(id)).toContainText('Synthetic '+label+' '+kind,{timeout:15000});
      await expect(el(id)).not.toContainText('Synthetic '+other+' '+kind);
    }
  }
  // Exercise the real settings controls for both approved roles. The
  // original synthetic room (including receipts) is restored before the
  // rest of the authentication and shared board scenarios.
  async function exerciseSettingsEdit(uid,baseline,label){
    const root=getDatabase(settingsApp).ref('roomsV2/room-a');
    const original=(await root.get()).val();let comparison=original;
    const panel=el('formalStatusSettingsPanel');
    if(await panel.getAttribute('open')===null)await panel.locator('summary').click();
    const rows=el('formalStatusSettingsList').locator('li'),name=el('formalStatusSettingsName'),select=el('formalStatusSettingsSelect');
    const submit=async id=>{
      const response=page.waitForResponse(r=>new URL(r.url()).pathname==='/formal/status-settings-write'&&r.request().method()==='POST',{timeout:15000});
      await el(id).click();const answer=await response;
      return {command:answer.request().postDataJSON(),code:answer.status(),answer:await answer.json()};
    };
    async function save(id,expected,expectedCommand){
      const first=await submit(id);
      assert.equal(first.code,200);assert.equal(first.answer.status,'applied');assert.equal(first.answer.requestId,first.command.requestId);
      assert.deepEqual({...first.command,requestId:'synthetic'},expectedCommand);
      const saved=(await root.get()).val();
      assert.deepEqual(saved.personal[uid].statusSettings,{ownerUid:uid,statuses:expected});
      assert.equal(saved.operations.personalStatusSettingsWrites[uid][first.command.requestId].kind,first.command.kind);
      const strip=value=>{const copy=structuredClone(value);delete copy.personal[uid].statusSettings;if(copy.operations){delete copy.operations.personalStatusSettingsWrites;if(!Object.keys(copy.operations).length)delete copy.operations;}return copy;};
      assert.deepEqual(strip(saved),strip(comparison));
      const waitPhase=async()=>{
        let phase;
        await expect.poll(async()=>{
          phase=await page.evaluate(()=>{
            const get=id=>document.getElementById(id);
            if(get('privatePanel').hidden||get('formalStatusSettingsPanel').hidden)return 'locked';
            if(!get('formalStatusSettingsRetry').hidden&&!get('formalStatusSettingsRetry').disabled)return 'uncertain';
            if(get('formalStatusSettingsWriteNotice').textContent==='\u4fdd\u5b58\u3092\u78ba\u8a8d\u3057\u307e\u3057\u305f\u3002'&&!get('formalStatusSettingsSelect').disabled)return 'confirmed';
            return 'pending';
          });return phase;
        },{timeout:15000}).toMatch(/^(confirmed|uncertain)$/);
        return phase;
      };
      await settleFormalAckReplay({command:first.command,ack:first.answer,waitPhase,retry:()=>submit('formalStatusSettingsRetry'),assertUnchanged:async()=>assert.deepEqual((await root.get()).val(),saved)});
      await expect(rows).toHaveText(expected,{timeout:15000});await expect(select.locator('option')).toHaveText(expected);
      assert.deepEqual((await root.get()).val(),saved);
    }
    try{
      await expect(rows).toHaveText(baseline,{timeout:15000});
      await name.fill(label);
      const added=[...baseline,label];
      await save('formalStatusSettingsAdd',added,{kind:'add',requestId:'synthetic',baseline,status:label});
      await expect(name).toHaveValue('');
      await select.selectOption(label);
      const ordered=[...baseline.slice(0,-1),label,baseline.at(-1)];
      await save('formalStatusSettingsUp',ordered,{kind:'reorder',requestId:'synthetic',baseline:added,statuses:ordered});
      await expect(select).toHaveValue(label);
      // The original demo sample has no status. Retirement must fail closed
      // on that legacy shape. Supply an explicit ordinary status only in
      // this synthetic scenario, then restore the complete original room.
      await root.child('shared/tasks/sample/status').set('\u672a\u7740\u624b');
      comparison=(await root.get()).val();
      const renamed=uid==='alice'?'<b>A renamed</b>':'B renamed';
      await el('formalStatusSettingsRenameName').fill(renamed);
      const afterRename=ordered.map(value=>value===label?renamed:value);
      await save('formalStatusSettingsRename',afterRename,{kind:'rename',requestId:'synthetic',baseline:ordered,status:label,nextStatus:renamed});
      await expect(select).toHaveValue(renamed);
      await expect(el('formalStatusSettingsRenameName')).toHaveValue('');
      page.once('dialog',dialog=>dialog.accept());
      await save('formalStatusSettingsDelete',baseline,{kind:'delete',requestId:'synthetic',baseline:afterRename,status:renamed});
      await expect(select.locator('option')).toHaveText(baseline);
    }finally{await root.set(original);}
    assert.deepEqual((await root.get()).val(),original);
    await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
    await expect(rows).toHaveText(baseline,{timeout:15000});
  }
  await page.goto(preview.formalUrl);await authPanel();await expect(el('rememberAccount')).not.toBeChecked();
  await login('alice@example.invalid','Demo-Only-A!580');await bound();await expect(el('displayName')).toHaveText('職員A');
  await sharedLists();
  await expect(el('formalTodos')).toContainText('Synthetic Alice ToDo');await expect(el('formalTodos')).not.toContainText('Synthetic Bob ToDo');
  await privateLists('Alice','Bob');
  await expect(el('formalStatusSettingsPanel')).toBeVisible({timeout:15000});
  await el('formalStatusSettingsPanel').locator('summary').click();
  await expect(el('formalStatusSettingsList').locator('li')).toHaveText(['<b>A waiting</b>','\u5b8c\u4e86'],{timeout:15000});
  await expect(el('formalStatusSettingsList').locator('b')).toHaveCount(0);
  await exerciseSettingsEdit('alice',['<b>A waiting</b>','\u5b8c\u4e86'],'<i>A extra</i>');
  await page.reload();await bound();await expect(el('displayName')).toHaveText('職員A');
  await preview.setDemoApprovalForTest('alice',false);await page.evaluate(()=>window.dispatchEvent(new Event('focus')));await expect(el('offlinePanel')).toBeVisible({timeout:15000});await expect(el('privatePanel')).toBeHidden();await expect(el('displayName')).toHaveText('-');
  for(const id of ['formalTasks','formalTodos','formalSchedules','formalKnowledge','formalBusinessMemos','formalTaskStarts','formalStickyNotes','formalInbox','formalReminders','formalStatusSettingsList','formalStatusSettingsNotice','formalStatusSettingsWriteNotice','formalStatusSettingsSelect'])await expect(el(id)).toBeEmpty();
  await expect(el('formalStatusSettingsName')).toHaveValue('');
  await expect(el('formalStatusSettingsRenameName')).toHaveValue('');
  await el('lockedSignOut').click();await authPanel();await preview.setDemoApprovalForTest('alice',true);
  await el('formalEmail').fill('alice@example.invalid');await el('requestReset').click();await expect(el('status')).toContainText('登録されている場合',{timeout:15000});
  await preview.setDemoEmailVerifiedForTest('bob',false);await login('bob@example.invalid','Demo-Only-B!580');await expect(el('verificationPanel')).toBeVisible({timeout:15000});await expect(el('privatePanel')).toBeHidden();
  await el('sendVerification').click();await expect(el('status')).toContainText('確認メールを要求しました',{timeout:15000});
  const codes=await fetch('http://127.0.0.1:9099/emulator/v1/projects/demo-task-kanri-v568/oobCodes',{signal:AbortSignal.timeout(5000)});assert.equal(codes.ok,true);const {oobCodes}=await codes.json();assert.ok(oobCodes.some(c=>c.email==='alice@example.invalid'&&c.requestType==='PASSWORD_RESET'));assert.ok(oobCodes.some(c=>c.email==='bob@example.invalid'&&c.requestType==='VERIFY_EMAIL'));
  // Actual OOB application was covered by the preceding SDK emulator scenario.
  await preview.setDemoEmailVerifiedForTest('bob',true);await el('checkVerification').click();await bound();await expect(el('displayName')).toHaveText('職員B');await expect(el('role')).toHaveText('閲覧者');
  await sharedLists();
  await expect(el('formalTodos')).toContainText('Synthetic Bob ToDo');await expect(el('formalTodos')).not.toContainText('Synthetic Alice ToDo');
  await privateLists('Bob','Alice');
  await expect(el('formalStatusSettingsList').locator('li')).toHaveText(['B waiting','\u5b8c\u4e86'],{timeout:15000});
  await exerciseSettingsEdit('bob',['B waiting','\u5b8c\u4e86'],'B extra');
  await expect(el('formalTaskStatus')).toBeHidden();
  console.log('FORMAL_ORIGIN_STATUS_SETTINGS_EDIT_BROWSER_EMULATOR_PASSED: demo only');
  console.log('FORMAL_ORIGIN_STATUS_SETTINGS_RETIREMENT_BROWSER_EMULATOR_PASSED: demo only');
  await restoreStatusSettings();
  console.log('FORMAL_ORIGIN_STATUS_SETTINGS_BROWSER_EMULATOR_PASSED: demo only');
  await el('switchAccount').click();await authPanel();await login('alice@example.invalid','Demo-Only-A!580',true);await bound();
  await preview.setDemoSuspensionForTest('alice',true);await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await expect(el('offlinePanel')).toBeVisible({timeout:15000});await expect(el('formalTodos')).toBeEmpty();
  await el('lockedSignOut').click();await authPanel();await preview.setDemoSuspensionForTest('alice',false);
  await login('alice@example.invalid','Demo-Only-A!580',true);await bound();await expect(el('formalTodos')).toContainText('Synthetic Alice ToDo');
  await page.close();const restored=await context.newPage();await restored.goto(preview.formalUrl);await expect(restored.locator('#privatePanel')).toBeVisible({timeout:15000});await expect(restored.locator('#displayName')).toHaveText('職員A');
  // Actual SDK local persistence synchronizes a second tab. A shared logout
  // removes its private DOM; an already signed-out peer acknowledges completion.
  const peer=await context.newPage();await peer.goto(preview.formalUrl);
  const expectBound=target=>expect(target.locator('#privatePanel')).toBeVisible({timeout:15000});
  const expectLogin=target=>expect(target.locator('#authPanel')).toBeVisible({timeout:15000});
  const loginAs=async(target,email,password,remember=false)=>{await target.locator('#formalEmail').fill(email);await target.locator('#rememberAccount').setChecked(remember);await target.locator('#password').fill(password);await target.locator('#signIn').click();await expectBound(target);};
  await expectBound(peer);await peer.locator('#draft').fill('Synthetic private draft');
  await restored.locator('#signOut').click();await expectLogin(restored);await expectLogin(peer);
  await expect(peer.locator('#draft')).toHaveValue('');await expect(peer.locator('#displayName')).toHaveText('-');
  // Session persistence is per-tab. The same browser fence must still hide
  // the independently signed-in peer until that peer confirms its own logout.
  await loginAs(restored,'alice@example.invalid','Demo-Only-A!580');
  await loginAs(peer,'bob@example.invalid','Demo-Only-B!580');
  await peer.locator('#draft').fill('Synthetic peer draft');
  await restored.locator('#signOut').click();await expectLogin(restored);
  await expect(peer.locator('#offlinePanel')).toBeVisible({timeout:15000});await expect(peer.locator('#privatePanel')).toBeHidden();await expect(peer.locator('#draft')).toHaveValue('');
  await peer.locator('#lockedSignOut').click();await expectLogin(peer);await expectLogin(restored);
  // A page entering back-forward cache is locked synchronously. The event
  // simulation checks this contract, not an actual browser cache admission.
  await loginAs(restored,'alice@example.invalid','Demo-Only-A!580',true);
  await restored.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})));
  await expect(restored.locator('#privatePanel')).toBeHidden();await expect(restored.locator('#displayName')).toHaveText('-');
  await restored.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));await expectBound(restored);
  // Synthetic interruption after durable intent write but before SDK logout.
  // Close every tab and reopen with the actual remembered credential still saved.
  await peer.evaluate(()=>localStorage.setItem('wb-formal-logout-v2:demo-task-kanri-v568:intent',crypto.randomUUID()));
  await expect(restored.locator('#privatePanel')).toBeHidden();await restored.close();await peer.close();
  const reopened=await context.newPage();await reopened.goto(preview.formalUrl);
  await expect(reopened.locator('#offlinePanel')).toBeVisible({timeout:15000});await expect(reopened.locator('#status')).toContainText('ログアウトは未確認');await expect(reopened.locator('#privatePanel')).toBeHidden();
  await reopened.locator('#lockedSignOut').click();await expectLogin(reopened);
  // Use actual SDK bearer transport and existing trusted mutation endpoints.
  // Keep these mutations last so previous read-only scenarios retain fixtures.
  await loginAs(reopened,'alice@example.invalid','Demo-Only-A!580');
  const edit=id=>reopened.locator('#'+id);
  // A board read may expose the durable mutation before the editor has
  // accepted its ACK. Only a closed editor with a ready list is confirmed.
  async function waitReplayPhase(selectId){
    let phase;
    await expect.poll(async()=>{
      phase=await reopened.evaluate(id=>{
        const get=key=>document.getElementById(key);
        if(get('privatePanel').hidden||get('formalBoardPanel').hidden)return 'locked';
        if(get('formalEditForm').hidden)return get(id).disabled?'list-disabled':'confirmed';
        const save=get('formalEditSave');
        return save.textContent==='\u540c\u3058\u64cd\u4f5c\u3092\u518d\u8a66\u884c'&&!save.disabled?'uncertain':'editor-open';
      },selectId);
      return phase;
    },{timeout:15000}).toMatch(/^(confirmed|uncertain)$/);
    return phase;
  }
  await edit('formalTaskSelect').selectOption('sample');await edit('formalTaskEdit').click();
  await expect(edit('formalEditDetail')).toHaveValue('Synthetic existing task body');
  await edit('formalEditText').fill('Synthetic edited task');await edit('formalEditSave').click();
  await expect(edit('formalTasks')).toHaveText('Synthetic edited task',{timeout:15000});
  await edit('formalTaskSelect').selectOption('sample');await edit('formalTaskEdit').click();await expect(edit('formalEditDetail')).toHaveValue('Synthetic existing task body');
  reopened.once('dialog',dialog=>dialog.accept());await edit('formalEditCancel').click();
  // Actual formal browser lifecycle through the trusted HTTP and room transaction.
  await expect(edit('formalTaskStatus')).toBeDisabled();
  await edit('formalTaskAdd').click();await edit('formalEditText').fill('Synthetic browser lifecycle');await edit('formalEditDetail').fill('Synthetic lifecycle body');await edit('formalEditSave').click();
  await expect(edit('formalTasks')).toContainText('Synthetic browser lifecycle / 未着手',{timeout:15000});
  await edit('formalTaskSelect').selectOption({label:'Synthetic browser lifecycle'});await edit('formalTaskStatus').click();await expect(edit('formalEditTaskState')).toHaveValue('未着手');
  await edit('formalEditTaskState').selectOption('完了');await edit('formalEditDetail').fill('Synthetic completion memo');await edit('formalEditSave').click();await expect(edit('formalTasks')).toContainText('Synthetic browser lifecycle / 完了',{timeout:15000});
  await edit('formalTaskSelect').selectOption({label:'Synthetic browser lifecycle'});await edit('formalTaskStatus').click();await edit('formalEditTaskState').selectOption('対応中');await expect(edit('formalEditDetail')).toBeHidden();await edit('formalEditSave').click();await expect(edit('formalTasks')).toContainText('Synthetic browser lifecycle / 対応中',{timeout:15000});
  await edit('formalTaskSelect').selectOption({label:'Synthetic browser lifecycle'});await edit('formalTaskStatus').click();
  await edit('formalEditDelete').click();await edit('formalTaskDeleteCancel').click();await expect(edit('formalEditStatus')).toContainText('取り消し',{timeout:15000});await expect(edit('formalTasks')).toContainText('Synthetic browser lifecycle');
  await edit('formalEditDelete').click();await edit('formalTaskDeleteAccept').click();await expect(edit('formalEditForm')).toBeHidden({timeout:15000});await expect(edit('formalTasks')).toHaveText('Synthetic edited task',{timeout:15000});
  console.log('FORMAL_ORIGIN_TASK_LIFECYCLE_BROWSER_EMULATOR_PASSED: demo only');

  // Exercise the custom state editor with actual verified SDK/HTTP/RTDB.
  // Restore the complete synthetic room, including receipts, afterwards.
  {
    const customApp=initializeApp({projectId:DEMO_PROJECT_V573,databaseURL:DEMO_DB_URL_V573},'formal-browser-custom-status-test');
    const customRoom=getDatabase(customApp).ref('roomsV2/room-a');
    let before;
    const custom='<b>Waiting A</b>',done='\u5b8c\u4e86',open='\u5bfe\u5fdc\u4e2d';
    const endpoint='/formal/task-lifecycle';
    const submit=async()=>{
      const pending=reopened.waitForResponse(response=>new URL(response.url()).pathname===endpoint&&response.request().method()==='POST',{timeout:15000});
      await edit('formalEditSave').click();
      const response=await pending;
      return {command:response.request().postDataJSON(),code:response.status(),answer:await response.json()};
    };
    const saveAndConfirm=async(validate)=>{
      const first=await submit();
      assert.equal(first.code,200);assert.equal(first.answer.status,'applied');
      const saved=(await customRoom.get()).val();
      validate(first,saved);
      await settleFormalAckReplay({command:first.command,ack:first.answer,waitPhase:()=>waitReplayPhase('formalTaskSelect'),retry:submit,assertUnchanged:async()=>assert.deepEqual((await customRoom.get()).val(),saved)});
      assert.deepEqual((await customRoom.get()).val(),saved);
      return first.answer.taskKey;
    };
    try{
      before=(await customRoom.get()).val();
      await customRoom.child('personal/alice/statusSettings').set({ownerUid:'alice',statuses:[custom,done]});
      await customRoom.child('personal/bob/statusSettings').set({ownerUid:'bob',statuses:['Waiting B',done]});
      await reopened.evaluate(()=>window.dispatchEvent(new Event('focus')));
      await expect(edit('formalStatusSettingsList').locator('li')).toHaveText([custom,done],{timeout:15000});
      await expect(edit('formalTaskAdd')).toBeEnabled({timeout:15000});
      await edit('formalTaskAdd').click();await edit('formalEditText').fill('Synthetic custom UI task');await edit('formalEditDetail').fill('Keep body');
      const key=await saveAndConfirm((first,saved)=>{
        assert.equal(first.command.kind,'create');assert.equal(first.answer.revision,1);
        assert.equal(saved.shared.tasks[first.answer.taskKey].status,'\u672a\u7740\u624b');
      });
      async function openState(expected){
        await edit('formalTaskSelect').selectOption(key);await edit('formalTaskStatus').click();
        await expect(edit('formalEditTaskState')).toHaveValue(expected);
      }
      await openState('\u672a\u7740\u624b');
      await expect(edit('formalEditTaskState').locator('option')).toHaveText(['\u672a\u7740\u624b',open,'\u78ba\u8a8d\u5f85\u3061','\u4fdd\u7559',done,custom]);
      await expect(edit('formalEditTaskState').locator('b')).toHaveCount(0);
      await edit('formalEditTaskState').selectOption(custom);await expect(edit('formalEditDetail')).toBeHidden();
      await saveAndConfirm((first,saved)=>{
        assert.equal(first.command.status,custom);assert.equal(first.command.expectedRevision,1);assert.equal(first.command.completedMemo,'');
        const row=saved.shared.tasks[key];assert.equal(row.status,custom);assert.equal(row.revision,2);assert.equal(row.completedAt,0);assert.equal(row.description,'Keep body');
      });
      await expect(edit('formalTasks')).toContainText('Synthetic custom UI task / '+custom);
      await openState(custom);await expect(edit('formalEditDelete')).toBeHidden();
      await edit('formalEditTaskState').selectOption(done);await edit('formalEditDetail').fill('Synthetic completion memo');
      await saveAndConfirm((first,saved)=>{
        assert.equal(first.command.expectedRevision,2);assert.equal(first.command.status,done);
        const row=saved.shared.tasks[key];assert.equal(row.status,done);assert.equal(row.revision,3);assert.ok(row.completedAt>0);assert.equal(row.completedMemo,'Synthetic completion memo');
      });
      await openState(done);await edit('formalEditTaskState').selectOption(custom);
      await saveAndConfirm((first,saved)=>{
        assert.equal(first.command.expectedRevision,3);assert.equal(first.command.status,custom);assert.equal(first.command.completedMemo,'');
        const row=saved.shared.tasks[key];assert.equal(row.status,custom);assert.equal(row.revision,4);assert.equal(row.completedAt,0);assert.equal(row.completedMemo,'');assert.equal(row.description,'Keep body');
      });
      await openState(custom);await expect(edit('formalEditDelete')).toBeHidden();
      reopened.once('dialog',dialog=>dialog.accept());await edit('formalEditCancel').click();
      await expect(edit('formalEditForm')).toBeHidden();
      console.log('FORMAL_ORIGIN_CUSTOM_STATUS_BROWSER_EMULATOR_PASSED: demo only');
    }finally{
      try{if(before)await customRoom.set(before);}finally{await deleteApp(customApp);}
    }
    await reopened.evaluate(()=>window.dispatchEvent(new Event('focus')));
    await expect(edit('formalTasks')).toHaveText('Synthetic edited task',{timeout:15000});
    await expect(edit('formalStatusSettingsList')).toBeEmpty();
  }


  // The legacy demo schedule is intentionally noncanonical. Make a temporary
  // canonical fixture only in the isolated demo emulator, then restore it.
  await expect(edit('formalScheduleEdit')).toBeDisabled();
  const scheduleApp=initializeApp({projectId:DEMO_PROJECT_V573,databaseURL:DEMO_DB_URL_V573},'formal-browser-schedule-test');
  const scheduleRoom=getDatabase(scheduleApp).ref('roomsV2/room-a');
  const scheduleRef=scheduleRoom.child('shared/schedules'),receiptRef=scheduleRoom.child('operations/scheduleWrites');
  const metaRef=scheduleRoom.child('internal/meta'),tombstoneRef=scheduleRoom.child('operations/scheduleTombstones');
  const originalSchedules=(await scheduleRef.get()).val(),originalReceipts=(await receiptRef.get()).val(),originalMeta=(await metaRef.get()).val(),originalTombstones=(await tombstoneRef.get()).val();
  try{
    const original=originalSchedules['sample-schedule'];
    await scheduleRef.child('sample-schedule').set({...original,assignee:'職員A',category:'会議',startAt:'2026-12-03T00:00:12.345Z',endAt:'2026-12-03T01:00:12.345Z',location:'Synthetic room A',memo:'Synthetic existing memo',relatedTaskId:'',recurrenceSeriesId:'',recurrenceDate:''});
    await edit('formalBoardReload').click();await expect(edit('formalScheduleEdit')).toBeEnabled({timeout:15000});
    await edit('formalScheduleEdit').click();await expect(edit('formalScheduleStart')).toHaveValue('2026-12-03T09:00:12.345');
    await expect(edit('formalScheduleEnd')).toHaveValue('2026-12-03T10:00:12.345');await expect(edit('formalScheduleAssignee')).toHaveText('職員A');await expect(edit('formalScheduleCategory')).toHaveText('会議');
    await edit('formalEditDetail').fill('Synthetic updated existing memo');await edit('formalEditSave').click();
    await expect(edit('formalEditForm')).toBeHidden({timeout:15000});await expect(edit('formalScheduleEdit')).toBeEnabled({timeout:15000});
    const changed=(await scheduleRef.child('sample-schedule').get()).val();
    assert.equal(changed.revision,original.revision+1);assert.equal(changed.startAt,'2026-12-03T00:00:12.345Z');assert.equal(changed.endAt,'2026-12-03T01:00:12.345Z');
    assert.equal(changed.memo,'Synthetic updated existing memo');assert.equal(changed.assignee,'職員A');assert.equal(changed.category,'会議');
    await edit('formalScheduleAdd').click();await expect(edit('formalScheduleAssignee')).toHaveText('職員A');await expect(edit('formalScheduleCategory')).toHaveText('その他');
    await expect(edit('formalEditDelete')).toBeHidden();await edit('formalEditText').fill('Synthetic browser schedule');
    await edit('formalScheduleStart').fill('2027-01-02T00:00');await edit('formalScheduleEnd').fill('2027-01-02T01:00');await edit('formalScheduleLocation').fill('Synthetic room B');await edit('formalEditDetail').fill('Synthetic browser schedule memo');
    await edit('formalEditSave').click();await expect(edit('formalSchedules')).toContainText('Synthetic browser schedule',{timeout:15000});
    const created=Object.values((await scheduleRef.get()).val()).find(row=>row.title==='Synthetic browser schedule');
    assert.ok(created);assert.match(created.id,/^formalSchedule_[0-9a-f]{64}$/);assert.equal(created.startAt,'2027-01-01T15:00:00.000Z');assert.equal(created.endAt,'2027-01-01T16:00:00.000Z');assert.equal(created.assignee,'職員A');assert.equal(created.category,'その他');assert.equal(created.location,'Synthetic room B');assert.equal(created.memo,'Synthetic browser schedule memo');
    await edit('formalScheduleSelect').selectOption(created.id);await edit('formalScheduleEdit').click();
    await expect(edit('formalScheduleStart')).toHaveValue('2027-01-02T00:00');await expect(edit('formalEditDetail')).toHaveValue('Synthetic browser schedule memo');
    await expect(edit('formalEditDelete')).toBeEnabled();reopened.once('dialog',dialog=>dialog.accept());await edit('formalEditCancel').click();

    // Actual UI -> verified options/review -> existing trusted transaction.
    await metaRef.set({users:['職員A','職員B'],categories:['会議','その他'],roomName:'検証ルーム'});
    await edit('formalScheduleSelect').selectOption(created.id);await edit('formalScheduleEdit').click();
    await expect(edit('formalScheduleAssigneeChoice')).toBeEnabled({timeout:15000});
    await expect(edit('formalScheduleAssigneeChoice')).toHaveValue('職員A');
    await expect(edit('formalScheduleAssigneeChoice').locator('option')).toHaveText(['選択してください','検証ルーム','職員A','職員B']);
    await edit('formalScheduleAssigneeChoice').selectOption('職員B');await edit('formalScheduleCategoryChoice').selectOption('会議');
    await edit('formalScheduleStart').fill('2026-12-03T09:15');await edit('formalScheduleEnd').fill('2026-12-03T09:45');
    await edit('formalEditSave').click();await expect(edit('formalEditForm')).toBeHidden({timeout:15000});
    const selected=(await scheduleRef.child(created.id).get()).val();
    assert.equal(selected.assignee,'職員B');assert.equal(selected.category,'会議');assert.equal(selected.updatedBy,'職員A');assert.equal(selected.revision,2);
    assert.equal(selected.startAt,'2026-12-03T00:15:00.000Z');assert.equal(selected.endAt,'2026-12-03T00:45:00.000Z');
    await edit('formalScheduleSelect').selectOption(created.id);await edit('formalScheduleEdit').click();
    await expect(edit('formalScheduleAssigneeChoice')).toHaveValue('職員B');await edit('formalScheduleAssigneeChoice').selectOption('職員A');
    let overlapText='';
    reopened.once('dialog',dialog=>{overlapText=dialog.message();return dialog.dismiss();});
    await edit('formalEditSave').click();await expect(edit('formalEditStatus')).toContainText('取り消',{timeout:15000});
    assert.ok(overlapText.includes('架空の予定'));assert.ok(overlapText.includes('2026-12-03 09:00:12.345'));assert.ok(overlapText.includes('職員A'));
    assert.deepEqual((await scheduleRef.child(created.id).get()).val(),selected);
    reopened.once('dialog',dialog=>dialog.accept());await edit('formalEditSave').click();await expect(edit('formalEditForm')).toBeHidden({timeout:15000});
    const approved=(await scheduleRef.child(created.id).get()).val();
    assert.equal(approved.assignee,'職員A');assert.equal(approved.category,'会議');assert.equal(approved.revision,3);assert.equal(approved.updatedBy,'職員A');
    assert.deepEqual((await scheduleRef.child('sample-schedule').get()).val(),changed);
    console.log('FORMAL_ORIGIN_SCHEDULE_SELECTION_REVIEW_BROWSER_EMULATOR_PASSED: demo only');
    await edit('formalScheduleSelect').selectOption(created.id);await edit('formalScheduleEdit').click();await expect(edit('formalEditDelete')).toBeEnabled();
    let deleteText='';reopened.once('dialog',dialog=>{deleteText=dialog.message();return dialog.dismiss();});
    await edit('formalEditDelete').click();await expect(edit('formalEditStatus')).toContainText('取り消');
    assert.ok(deleteText.includes('Synthetic browser schedule'));assert.deepEqual((await scheduleRef.child(created.id).get()).val(),approved);
    reopened.once('dialog',dialog=>dialog.accept());await edit('formalEditDelete').click();await expect(edit('formalEditForm')).toBeHidden({timeout:15000});
    assert.equal((await scheduleRef.child(created.id).get()).val(),null);assert.equal((await tombstoneRef.child(created.id).get()).val(),4);
    assert.deepEqual((await scheduleRef.child('sample-schedule').get()).val(),changed);
    console.log('FORMAL_ORIGIN_SCHEDULE_DELETE_REVIEW_BROWSER_EMULATOR_PASSED: demo only');
    // Use the actual shared task projection, native selector and trusted
    // relation-aware review/write. Keep the task unchanged throughout.
    const taskBeforeRelation=(await scheduleRoom.child('shared/tasks/sample').get()).val();
    assert.ok(taskBeforeRelation);
    // A real schedule commit can cross the five-second authority recheck,
    // leaving the editor correctly uncertain despite HTTP 200. Require the
    // original durable effect and matching receipt before an explicit retry.
    // No retries of a failed/unconfirmed initial transaction.
    async function saveRelation(trigger,kind,expectedRevision,expectedId=null){
      const submit=async id=>{
        const pending=reopened.waitForResponse(response=>new URL(response.url()).pathname==='/formal/schedule-write'&&response.request().method()==='POST',{timeout:15000});
        await edit(id).click();const response=await pending;
        return {command:response.request().postDataJSON(),code:response.status(),answer:await response.json()};
      };
      const first=await submit(trigger);
      assert.equal(first.code,200);assert.equal(first.command.kind,kind);
      assert.equal(first.answer.status,'applied');assert.equal(first.answer.revision,expectedRevision);
      const id=first.answer.scheduleId;
      if(expectedId!==null){assert.equal(id,expectedId);assert.equal(first.command.scheduleId,expectedId);assert.equal(first.command.expectedRevision,expectedRevision-1);}
      else assert.match(id,/^formalSchedule_[0-9a-f]{64}$/);
      const saved=(await scheduleRoom.get()).val(),receipt=saved.operations.scheduleWrites.alice[first.command.requestId];
      assert.equal(receipt.kind,kind);assert.equal(receipt.authorUid,'alice');assert.equal(receipt.scheduleId,id);assert.equal(receipt.revision,expectedRevision);assert.match(receipt.digest,/^[0-9a-f]{64}$/);
      if(kind==='delete'){assert.equal(Object.hasOwn(saved.shared.schedules,id),false);assert.equal(saved.operations.scheduleTombstones[id],expectedRevision);}
      else assert.equal(saved.shared.schedules[id].revision,expectedRevision);
      assert.deepEqual(saved.shared.tasks.sample,taskBeforeRelation);
      await settleFormalAckReplay({command:first.command,ack:first.answer,waitPhase:()=>waitReplayPhase('formalScheduleSelect'),retry:()=>submit('formalEditSave'),assertUnchanged:async()=>assert.deepEqual((await scheduleRoom.get()).val(),saved)});
      await expect(edit('formalEditForm')).toBeHidden({timeout:15000});
      await expect(edit('formalScheduleSelect')).toBeEnabled({timeout:15000});
      assert.deepEqual((await scheduleRoom.get()).val(),saved);
      return id;
    }
    await expect(edit('formalScheduleAdd')).toBeEnabled({timeout:15000});await edit('formalScheduleAdd').click();
    await expect(edit('formalScheduleRelation')).toBeEnabled({timeout:15000});
    await expect(edit('formalScheduleRelation')).toHaveValue('');
    await edit('formalScheduleRelation').selectOption('sample');
    await edit('formalEditText').fill('Synthetic browser linked schedule');
    await edit('formalScheduleStart').fill('2027-01-02T03:00');await edit('formalScheduleEnd').fill('2027-01-02T04:00');
    const linkedId=await saveRelation('formalEditSave','create',1);
    await expect(edit('formalSchedules')).toContainText('Synthetic browser linked schedule',{timeout:15000});
    const linked=(await scheduleRef.child(linkedId).get()).val();
    assert.equal(linked.title,'Synthetic browser linked schedule');
    assert.ok(linked);assert.equal(linked.relatedTaskId,'sample');assert.equal(linked.revision,1);
    await expect(edit('formalScheduleSelect')).toBeEnabled({timeout:15000});
    await edit('formalScheduleSelect').selectOption(linked.id);await edit('formalScheduleEdit').click();
    await expect(edit('formalScheduleRelation')).toHaveValue('sample');await expect(edit('formalEditDelete')).toBeHidden();
    await edit('formalEditDetail').fill('Synthetic linked memo');await saveRelation('formalEditSave','update',2,linked.id);
    const editedLink=(await scheduleRef.child(linked.id).get()).val();
    assert.equal(editedLink.revision,2);assert.equal(editedLink.relatedTaskId,'sample');assert.equal(editedLink.memo,'Synthetic linked memo');
    await edit('formalScheduleSelect').selectOption(linked.id);await edit('formalScheduleEdit').click();
    await expect(edit('formalScheduleRelation')).toBeEnabled({timeout:15000});await expect(edit('formalScheduleRelation')).toHaveValue('sample');
    await edit('formalScheduleRelation').selectOption('');await expect(edit('formalEditDelete')).toBeHidden();
    await saveRelation('formalEditSave','update',3,linked.id);
    const unlinked=(await scheduleRef.child(linked.id).get()).val();
    assert.equal(unlinked.revision,3);assert.equal(unlinked.relatedTaskId,'');assert.equal(unlinked.memo,'Synthetic linked memo');
    await edit('formalScheduleSelect').selectOption(linked.id);await edit('formalScheduleEdit').click();await expect(edit('formalScheduleRelation')).toHaveValue('');
    await expect(edit('formalEditDelete')).toBeEnabled();
    reopened.once('dialog',dialog=>dialog.accept());await saveRelation('formalEditDelete','delete',4,linked.id);
    assert.equal((await scheduleRef.child(linked.id).get()).val(),null);assert.equal((await tombstoneRef.child(linked.id).get()).val(),4);
    assert.deepEqual((await scheduleRoom.child('shared/tasks/sample').get()).val(),taskBeforeRelation);
    console.log('FORMAL_ORIGIN_SCHEDULE_RELATION_BROWSER_EMULATOR_PASSED: demo only');
    // Actual full task editor and one composite write. Keep all synthetic
    // shared/operation data isolated, including the new task receipt.
    const compositeBrowserBefore=(await scheduleRoom.get()).val();
    try{
      await expect(edit('formalScheduleSelect')).toBeEnabled({timeout:15000});await edit('formalScheduleSelect').selectOption('sample-schedule');
      await expect(edit('formalScheduleTaskAdd')).toBeEnabled();await edit('formalScheduleTaskAdd').click();
      await expect(edit('formalTaskFromScheduleAssignee')).toHaveValue('職員A',{timeout:15000});
      await expect(edit('formalTaskFromScheduleCategory')).toHaveValue('会議');
      await expect(edit('formalTaskFromScheduleDueDate')).toHaveValue('2026-12-03');await expect(edit('formalTaskFromScheduleDueTime')).toHaveValue('09:00');
      assert.ok((await edit('formalEditDetail').inputValue()).includes(changed.memo));
      reopened.once('dialog',dialog=>dialog.accept());await edit('formalEditCancel').click();
      await expect(edit('formalEditForm')).toBeHidden({timeout:15000});assert.deepEqual((await scheduleRoom.get()).val(),compositeBrowserBefore);
      await expect(edit('formalScheduleTaskAdd')).toBeEnabled({timeout:15000});await edit('formalScheduleTaskAdd').click();
      await expect(edit('formalTaskFromScheduleAssignee')).toBeEnabled({timeout:15000});
      await edit('formalEditText').fill('Synthetic preparation task');
      await edit('formalTaskFromScheduleAssignee').selectOption('職員B');await edit('formalTaskFromSchedulePriority').selectOption('高');
      await edit('formalTaskFromScheduleTagAdd').click();await reopened.locator('[data-task-seed-tag]').last().fill('Synthetic tag');
      await reopened.locator('[data-task-seed-check-done]').first().check();await edit('formalTaskFromSchedulePinned').check();
      const commands=[],answers=[],routeName='**/formal/task-lifecycle';
      const loseCompositeAck=async route=>{
        const command=route.request().postDataJSON();commands.push(command);
        const response=await route.fetch({maxRedirects:0,timeout:10000});const answer=await response.json();answers.push({code:response.status(),answer});
        if(commands.length===1)await route.fulfill({status:503,contentType:'application/json',headers:{'cache-control':'no-store'},body:JSON.stringify({status:'indeterminate',retrySameRequestId:true})});
        else await route.fulfill({response});
      };
      await reopened.route(routeName,loseCompositeAck);
      try{
        await edit('formalEditSave').click();
        await expect(edit('formalEditStatus')).toContainText('未確認',{timeout:15000});
        assert.equal(commands.length,1);assert.equal(answers.length,1);assert.equal(answers[0].code,200);assert.equal(answers[0].answer.status,'applied');
        const taskId=answers[0].answer.taskKey;
        assert.equal(answers[0].answer.scheduleId,'sample-schedule');assert.equal(answers[0].answer.scheduleRevision,changed.revision+1);
        const beforeRetry=(await scheduleRoom.get()).val(),saved=beforeRetry.shared.tasks[taskId],source=beforeRetry.shared.schedules['sample-schedule'];
        assert.equal(saved.title,'Synthetic preparation task');assert.equal(saved.assignee,'職員B');assert.equal(saved.priority,'高');assert.equal(saved.pinned,true);
        assert.equal(saved.dueDate,'2026-12-03');assert.equal(saved.dueTime,'09:00');assert.deepEqual(saved.tags,['予定関連','Synthetic tag']);
        assert.equal(saved.checklist[0].done,true);assert.equal(saved.checklist.length,4);assert.equal(source.relatedTaskId,taskId);assert.equal(source.revision,changed.revision+1);
        assert.deepEqual(beforeRetry.shared.tasks.sample,compositeBrowserBefore.shared.tasks.sample);assert.deepEqual(beforeRetry.personal,compositeBrowserBefore.personal);
        const retries=await settleFormalAckReplay({
          command:commands[0],ack:answers[0].answer,
          waitPhase:()=>waitReplayPhase('formalScheduleSelect'),
          retry:async()=>{
            const index=commands.length;
            const response=reopened.waitForResponse(r=>new URL(r.url()).pathname==='/formal/task-lifecycle'&&r.request().method()==='POST',{timeout:15000});
            await edit('formalEditSave').click();await response;
            assert.equal(commands.length,index+1);assert.equal(answers.length,index+1);
            return {...answers[index],command:commands[index]};
          },
          assertUnchanged:async()=>assert.deepEqual((await scheduleRoom.get()).val(),beforeRetry)
        });
        assert.ok(retries>=1);assert.equal(commands.length,1+retries);
        assert.deepEqual((await scheduleRoom.get()).val(),beforeRetry);
        await expect(edit('formalEditForm')).toBeHidden({timeout:15000});
        await expect(edit('formalTasks')).toContainText('Synthetic preparation task',{timeout:15000});await expect(edit('formalScheduleTaskAdd')).toBeDisabled();
        console.log('FORMAL_ORIGIN_SCHEDULE_TASK_CREATE_BROWSER_EMULATOR_PASSED: demo only');
      }finally{await reopened.unroute(routeName,loseCompositeAck);}

      // Exercise the same real composite-created task through the existing
      // task-status editor. Consent must follow an actual read-only review;
      // losing a committed ACK must never cause a fresh unlink operation.
      const targetId=answers[0].answer.taskKey,reviewRoute='**/formal/task-delete-review',deleteCommands=[],deleteAnswers=[],reviews=[];
      const beforeDelete=(await scheduleRoom.get()).val();
      const observeReview=async route=>{
        const command=route.request().postDataJSON(),response=await route.fetch({maxRedirects:0,timeout:10000});
        const answer=await response.json();reviews.push({command,code:response.status(),answer});await route.fulfill({response});
      };
      const loseDeleteAck=async route=>{
        const command=route.request().postDataJSON();deleteCommands.push(command);
        const response=await route.fetch({maxRedirects:0,timeout:10000});const answer=await response.json();deleteAnswers.push({code:response.status(),answer});
        if(deleteCommands.length===1)await route.fulfill({status:503,contentType:'application/json',headers:{'cache-control':'no-store'},body:JSON.stringify({status:'indeterminate',retrySameRequestId:true})});
        else await route.fulfill({response});
      };
      await reopened.route(reviewRoute,observeReview);await reopened.route(routeName,loseDeleteAck);
      try{
        await expect(edit('formalTaskSelect')).toBeEnabled({timeout:15000});await edit('formalTaskSelect').selectOption(targetId);await edit('formalTaskStatus').click();
        await expect(edit('formalEditDelete')).toBeEnabled({timeout:15000});
        await edit('formalEditDelete').click();
        const deletionDialog=edit('formalTaskDeleteDialog');
        await expect(deletionDialog).toBeVisible({timeout:15000});
        await expect(deletionDialog).toContainText('Synthetic preparation task');
        await expect(deletionDialog).toContainText(beforeDelete.shared.schedules['sample-schedule'].title);
        await expect(deletionDialog).toContainText('予定自体は削除しません');
        await expect(deletionDialog.locator('li')).toHaveCount(1);
        await edit('formalTaskDeleteCancel').click();await expect(edit('formalEditStatus')).toContainText('取り消し',{timeout:15000});
        assert.equal(reviews.length,1);assert.equal(reviews[0].code,200);assert.equal(deleteCommands.length,0);
        assert.deepEqual((await scheduleRoom.get()).val(),beforeDelete);
        await edit('formalEditDelete').click();await edit('formalTaskDeleteAccept').click();
        await expect(edit('formalEditStatus')).toContainText('未確認',{timeout:15000});
        assert.equal(reviews.length,3);assert.equal(reviews[1].code,200);assert.equal(reviews[2].code,200);assert.deepEqual(reviews[1],reviews[2]);assert.equal(deleteCommands.length,1);assert.equal(deleteAnswers[0].code,200);
        const approved=deleteCommands[0],{scheduleUnlinkApproval,...plain}=approved;
        assert.deepEqual(plain,reviews[1].command);assert.equal(scheduleUnlinkApproval,reviews[1].answer.review.confirmation);
        assert.deepEqual(deleteAnswers[0].answer,{status:'applied',taskKey:targetId,revision:2});
        const afterDelete=(await scheduleRoom.get()).val();
        assert.equal(Object.hasOwn(afterDelete.shared.tasks,targetId),false);
        assert.equal(afterDelete.operations.taskLifecycleTombstones[targetId],2);
        const oldSource=beforeDelete.shared.schedules['sample-schedule'],newSource=afterDelete.shared.schedules['sample-schedule'];
        assert.equal(newSource.relatedTaskId,'');assert.equal(newSource.revision,oldSource.revision+1);
        for(const key of Object.keys(oldSource).filter(key=>!['relatedTaskId','revision','updatedAt','updatedBy','lastChange'].includes(key)))assert.deepEqual(newSource[key],oldSource[key]);
        assert.deepEqual(afterDelete.shared.tasks.sample,beforeDelete.shared.tasks.sample);assert.deepEqual(afterDelete.personal,beforeDelete.personal);
        await expect(edit('formalEditSave')).toBeEnabled({timeout:15000});await edit('formalEditSave').click();
        await expect(edit('formalEditForm')).toBeHidden({timeout:15000});
        assert.equal(reviews.length,3);assert.equal(deleteCommands.length,2);assert.deepEqual(deleteCommands[0],deleteCommands[1]);
        assert.deepEqual(deleteAnswers[1],{code:200,answer:{status:'already-applied',taskKey:targetId,revision:2}});
        assert.deepEqual((await scheduleRoom.get()).val(),afterDelete);
        await expect(edit('formalTasks')).not.toContainText('Synthetic preparation task',{timeout:15000});
        await expect(edit('formalSchedules')).toContainText(oldSource.title,{timeout:15000});
        console.log('FORMAL_ORIGIN_TASK_DELETE_REVIEW_BROWSER_EMULATOR_PASSED: demo only');
        console.log('FORMAL_ORIGIN_TASK_DELETE_DIALOG_BROWSER_EMULATOR_PASSED: demo only');
      }finally{await reopened.unroute(reviewRoute,observeReview);await reopened.unroute(routeName,loseDeleteAck);}
    }finally{await scheduleRoom.set(compositeBrowserBefore);}
  }finally{
    try{await scheduleRef.set(originalSchedules);await receiptRef.set(originalReceipts);await tombstoneRef.set(originalTombstones);await metaRef.set(originalMeta);}finally{await deleteApp(scheduleApp);}
  }
  await edit('formalBoardReload').click();await expect(edit('formalSchedules')).toContainText('架空の予定',{timeout:15000});await expect(edit('formalSchedules')).not.toContainText('Synthetic browser schedule');
  console.log('FORMAL_ORIGIN_SCHEDULE_EDITOR_BROWSER_EMULATOR_PASSED: demo only');
  // Real mounted editor, SDK, opt-in HTTP and RTDB in a temporary synthetic
  // snapshot. Restore before the following viewer and personal-data scenarios.
  const knowledgeApp=initializeApp({projectId:DEMO_PROJECT_V573,databaseURL:DEMO_DB_URL_V573},'formal-browser-knowledge-test');
  const knowledgeRoom=getDatabase(knowledgeApp).ref('roomsV2/room-a');
  const knowledgeBefore=(await knowledgeRoom.get()).val();
  try{
    await expect(edit('formalTaskAdd')).toBeEnabled({timeout:15000});
    await edit('formalTaskAdd').click();await edit('formalEditText').fill('Synthetic knowledge task');await edit('formalEditDetail').fill('Original task body');await edit('formalEditSave').click();
    await expect(edit('formalTasks')).toContainText('Synthetic knowledge task / 未着手',{timeout:15000});
    const task=Object.values((await knowledgeRoom.child('shared/tasks').get()).val()).find(row=>row.title==='Synthetic knowledge task');assert.ok(task);
    async function openKnowledge(){
      await expect(edit('formalTaskSelect')).toBeEnabled({timeout:15000});await edit('formalTaskSelect').selectOption(task.id);
      await expect(edit('formalKnowledgeOpen')).toBeEnabled({timeout:15000});await edit('formalKnowledgeOpen').click();
      await expect(edit('formalKnowledgeFields')).toBeVisible({timeout:15000});
      await expect(edit('formalKnowledgeTitle')).toBeEnabled();
    }
    const input={Title:'Synthetic browser guide',Summary:'Synthetic summary',Symptom:'Synthetic issue',Action:'Synthetic solution',Checkpoint:'Synthetic checkpoint'};
    await openKnowledge();
    const beforeCancel=(await knowledgeRoom.get()).val();
    await expect(edit('formalKnowledgeTitle')).toBeFocused();await edit('formalKnowledgeTitle').fill('Unsaved guide');
    reopened.once('dialog',dialog=>dialog.accept());await edit('formalEditCancel').click();await expect(edit('formalEditForm')).toBeHidden({timeout:15000});
    assert.deepEqual((await knowledgeRoom.get()).val(),beforeCancel);
    await openKnowledge();await expect(edit('formalKnowledgeTitle')).toHaveValue('');
    for(const [key,value] of Object.entries(input))await edit('formalKnowledge'+key).fill(value);
    await edit('formalEditSave').click();
    await expect(edit('formalKnowledge')).toContainText(input.Title,{timeout:15000});
    const created=(await knowledgeRoom.child('shared/tasks/'+task.id).get()).val(),knowledgeId=created.knowledgeId;
    assert.match(knowledgeId,/^formalKnowledge_[0-9a-f]{64}$/);assert.equal(created.revision,2);
    const saved=(await knowledgeRoom.child('shared/knowledge/'+knowledgeId).get()).val();
    for(const [key,value] of Object.entries(input))assert.equal(saved[key[0].toLowerCase()+key.slice(1)],value);
    await openKnowledge();await expect(edit('formalKnowledgeAction')).toHaveValue(input.Action);
    await edit('formalKnowledgeAction').fill('Synthetic revised solution');
    const commands=[],routeName='**/formal/knowledge-write';let injected=false,injectionError=null;
    const loseEditAck=async route=>{
      try{
        const intent=route.request().postDataJSON();assert.equal(intent.kind,'edit');commands.push(intent);
        const response=await route.fetch();assert.equal(response.status(),200);
        const ack=await response.json();
        if(!injected){assert.deepEqual(ack,{status:'applied',taskKey:task.id,taskRevision:3,knowledgeId,knowledgeRevision:2});injected=true;
          await route.fulfill({status:503,contentType:'application/json',headers:{'cache-control':'no-store'},body:JSON.stringify({status:'indeterminate',retrySameRequestId:true})});
        }else{assert.deepEqual(ack,{status:'already-applied',taskKey:task.id,taskRevision:3,knowledgeId,knowledgeRevision:2});await route.fulfill({response});}
      }catch(error){injectionError=error;await route.abort().catch(()=>{});}
    };
    await reopened.route(routeName,loseEditAck);
    try{
      await edit('formalEditSave').click();await expect(edit('formalEditStatus')).toContainText('未確認',{timeout:15000});
      if(injectionError)throw injectionError;assert.equal(injected,true);await expect(edit('formalKnowledgeAction')).toBeDisabled();
      await expect(edit('formalEditSave')).toBeEnabled({timeout:15000});const afterFirst=(await knowledgeRoom.get()).val();
      await edit('formalEditSave').click();await expect(edit('formalEditForm')).toBeHidden({timeout:15000});
      await expect(edit('formalEditStatus')).toContainText('保存を確認',{timeout:15000});if(injectionError)throw injectionError;
      assert.equal(commands.length,2);assert.deepEqual(commands[0],commands[1]);assert.deepEqual((await knowledgeRoom.get()).val(),afterFirst);
    }finally{await reopened.unroute(routeName,loseEditAck);}
    await openKnowledge();await expect(edit('formalKnowledgeAction')).toHaveValue('Synthetic revised solution');
    const beforeUnlink=(await knowledgeRoom.get()).val();
    reopened.once('dialog',dialog=>dialog.dismiss());await edit('formalEditDelete').click();await expect(edit('formalEditStatus')).toContainText('取り消し');assert.deepEqual((await knowledgeRoom.get()).val(),beforeUnlink);
    reopened.once('dialog',dialog=>dialog.accept());await edit('formalEditDelete').click();
    await expect(edit('formalKnowledge')).not.toContainText(input.Title,{timeout:15000});await expect(edit('formalTasks')).toContainText('Synthetic knowledge task');
    const unlinked=(await knowledgeRoom.get()).val();
    assert.equal(unlinked.shared.knowledge[knowledgeId],undefined);assert.equal(unlinked.shared.tasks[task.id].knowledgeId,'');assert.equal(unlinked.shared.tasks[task.id].revision,4);assert.equal(unlinked.shared.tasks[task.id].description,'Original task body');
    // Exercise the mounted mixed deletion flow in the existing isolated
    // synthetic snapshot. The original knowledge task remains for revocation.
    await expect(edit('formalEditForm')).toBeHidden({timeout:15000});
    await expect(edit('formalTaskAdd')).toBeEnabled({timeout:15000});
    await edit('formalTaskAdd').click();await edit('formalEditText').fill('Synthetic mixed browser target');await edit('formalEditDetail').fill('Synthetic mixed task body');await edit('formalEditSave').click();
    await expect(edit('formalTasks')).toContainText('Synthetic mixed browser target / 未着手',{timeout:15000});
    const mixedTask=Object.values((await knowledgeRoom.child('shared/tasks').get()).val()).find(row=>row.title==='Synthetic mixed browser target');assert.ok(mixedTask);
    await expect(edit('formalTaskSelect')).toBeEnabled({timeout:15000});await edit('formalTaskSelect').selectOption(mixedTask.id);await edit('formalKnowledgeOpen').click();
    await expect(edit('formalKnowledgeTitle')).toBeEnabled({timeout:15000});await edit('formalKnowledgeTitle').fill('Synthetic mixed deleted guide');await edit('formalEditSave').click();
    await expect(edit('formalKnowledge')).toContainText('Synthetic mixed deleted guide',{timeout:15000});
    const mixedSaved=(await knowledgeRoom.child('shared/tasks/'+mixedTask.id).get()).val();assert.equal(mixedSaved.revision,2);
    const mixedKnowledgeId=mixedSaved.knowledgeId;assert.match(mixedKnowledgeId,/^formalKnowledge_[0-9a-f]{64}$/);
    // Only the exact legacy synthetic schedule is isolated; finally below
    // restores the complete pre-scenario emulator snapshot.
    const legacySchedule=knowledgeRoom.child('shared/schedules/sample-schedule');
    assert.deepEqual((await legacySchedule.get()).val(),{id:'sample-schedule',title:'架空の予定',startAt:'2026-12-03T09:00',endAt:'2026-12-03T10:00',revision:1});
    await legacySchedule.remove();await edit('formalBoardReload').click();
    await expect(edit('formalScheduleAdd')).toBeEnabled({timeout:15000});await edit('formalScheduleAdd').click();
    await expect(edit('formalScheduleRelation')).toBeEnabled({timeout:15000});await edit('formalScheduleRelation').selectOption(mixedTask.id);
    await edit('formalEditText').fill('Synthetic mixed retained schedule');await edit('formalScheduleStart').fill('2027-02-03T09:00');await edit('formalScheduleEnd').fill('2027-02-03T10:00');await edit('formalEditDetail').fill('Synthetic retained memo');await edit('formalEditSave').click();
    await expect(edit('formalSchedules')).toContainText('Synthetic mixed retained schedule',{timeout:15000});
    const beforeMixed=(await knowledgeRoom.get()).val(),mixedSchedule=Object.values(beforeMixed.shared.schedules).find(row=>row.title==='Synthetic mixed retained schedule');assert.ok(mixedSchedule);assert.equal(mixedSchedule.relatedTaskId,mixedTask.id);
    const mixedReviews=[],mixedCommands=[],mixedAnswers=[],mixedReviewRoute='**/formal/task-delete-review-v2',mixedWriteRoute='**/formal/task-delete-v2';
    const watchMixedReview=async route=>{
      const command=route.request().postDataJSON(),response=await route.fetch({maxRedirects:0,timeout:10000}),answer=await response.json();
      mixedReviews.push({command,code:response.status(),answer});await route.fulfill({response});
    };
    const loseMixedAck=async route=>{
      mixedCommands.push(route.request().postDataJSON());const response=await route.fetch({maxRedirects:0,timeout:10000}),answer=await response.json();
      mixedAnswers.push({code:response.status(),answer});
      if(mixedCommands.length===1&&response.status()===200)await route.fulfill({status:503,contentType:'application/json',headers:{'cache-control':'no-store'},body:JSON.stringify({status:'indeterminate',retrySameRequestId:true})});
      else await route.fulfill({response});
    };
    await reopened.route(mixedReviewRoute,watchMixedReview);await reopened.route(mixedWriteRoute,loseMixedAck);
    try{
      await expect(edit('formalTaskSelect')).toBeEnabled({timeout:15000});await edit('formalTaskSelect').selectOption(mixedTask.id);await edit('formalTaskStatus').click();
      await expect(edit('formalEditDelete')).toBeEnabled({timeout:15000});await edit('formalEditDelete').click();
      await expect(edit('formalTaskDeleteDialog')).toBeVisible({timeout:15000});
      await expect(edit('formalTaskDeleteList')).toContainText(mixedSchedule.title);
      await expect(edit('formalTaskDeleteKnowledgeList')).toHaveText('Synthetic mixed deleted guide');
      await expect(edit('formalTaskDeleteKnowledgeCount')).toContainText('1件');
      await expect(edit('formalTaskDeleteCancel')).toBeFocused();
      await edit('formalTaskDeleteCancel').click();await expect(edit('formalEditStatus')).toContainText('取り消し',{timeout:15000});
      assert.equal(mixedCommands.length,0);assert.equal(mixedReviews.length,1);assert.deepEqual((await knowledgeRoom.get()).val(),beforeMixed);
      await edit('formalEditDelete').click();await expect(edit('formalTaskDeleteDialog')).toBeVisible({timeout:15000});await edit('formalTaskDeleteAccept').click();
      await expect(edit('formalEditStatus')).toContainText('未確認',{timeout:15000});
      assert.equal(mixedReviews.length,3);assert.deepEqual(mixedReviews[1],mixedReviews[2]);assert.equal(mixedCommands.length,1);
      assert.deepEqual(mixedCommands[0],{...mixedReviews[2].command,effectsApproval:mixedReviews[2].answer.review.confirmation});
      assert.deepEqual(mixedAnswers[0],{code:200,answer:{status:'applied',taskKey:mixedTask.id,revision:4}});
      const afterMixed=(await knowledgeRoom.get()).val();
      assert.equal(afterMixed.shared.tasks[mixedTask.id],undefined);assert.equal(afterMixed.shared.knowledge?.[mixedKnowledgeId],undefined);
      assert.equal(afterMixed.operations.taskLifecycleTombstones[mixedTask.id],4);
      const kept=afterMixed.shared.schedules[mixedSchedule.id];assert.equal(kept.relatedTaskId,'');assert.equal(kept.revision,mixedSchedule.revision+1);
      for(const key of Object.keys(mixedSchedule).filter(key=>!['relatedTaskId','revision','updatedAt','updatedBy','lastChange'].includes(key)))assert.deepEqual(kept[key],mixedSchedule[key]);
      assert.deepEqual(afterMixed.shared.tasks[task.id],beforeMixed.shared.tasks[task.id]);assert.deepEqual(afterMixed.personal,beforeMixed.personal);
      await expect(edit('formalEditSave')).toBeEnabled({timeout:15000});await edit('formalEditSave').click();await expect(edit('formalEditForm')).toBeHidden({timeout:15000});
      assert.equal(mixedReviews.length,3);assert.equal(mixedCommands.length,2);assert.deepEqual(mixedCommands[0],mixedCommands[1]);
      assert.deepEqual(mixedAnswers[1],{code:200,answer:{status:'already-applied',taskKey:mixedTask.id,revision:4}});assert.deepEqual((await knowledgeRoom.get()).val(),afterMixed);
      await expect(edit('formalTasks')).not.toContainText(mixedTask.title,{timeout:15000});
      await expect(edit('formalKnowledge')).not.toContainText('Synthetic mixed deleted guide',{timeout:15000});
      await expect(edit('formalSchedules')).toContainText(mixedSchedule.title,{timeout:15000});
      console.log('FORMAL_ORIGIN_MIXED_TASK_DELETE_BROWSER_EMULATOR_PASSED: demo only');
    }finally{await reopened.unroute(mixedReviewRoute,watchMixedReview);await reopened.unroute(mixedWriteRoute,loseMixedAck);}
    await openKnowledge();await expect(edit('formalKnowledgeTitle')).toHaveValue('');await edit('formalKnowledgeTitle').fill('Synthetic private draft');
    await preview.setDemoApprovalForTest('alice',false);await reopened.evaluate(()=>window.dispatchEvent(new Event('focus')));
    await expect(edit('offlinePanel')).toBeVisible({timeout:15000});await expect(edit('formalKnowledgeFields')).toBeHidden();
    for(const key of Object.keys(input))await expect(edit('formalKnowledge'+key)).toHaveValue('');
    await edit('lockedSignOut').click();await expectLogin(reopened);
    console.log('FORMAL_ORIGIN_KNOWLEDGE_EDITOR_BROWSER_EMULATOR_PASSED: demo only');
  }finally{
    try{await knowledgeRoom.set(knowledgeBefore);await preview.setDemoApprovalForTest('alice',true);}finally{await deleteApp(knowledgeApp);}
  }
  await loginAs(reopened,'bob@example.invalid','Demo-Only-B!580');
  await expect(edit('formalTaskEdit')).toBeHidden();await expect(edit('formalTaskAdd')).toBeHidden();await expect(edit('formalTaskStatus')).toBeHidden();await expect(edit('formalKnowledgeOpen')).toBeHidden();
  await expect(edit('formalScheduleActions')).toBeHidden();await expect(edit('formalScheduleAdd')).toBeDisabled();
  await edit('formalTodoSelect').selectOption('sample-bob');await edit('formalTodoEdit').click();await expect(edit('formalEditDetail')).toHaveValue('Synthetic Bob memo');
  await edit('formalEditCompleted').check();await edit('formalEditSave').click();await expect(edit('formalTodos')).toContainText('完了 Synthetic Bob ToDo',{timeout:15000});
  await edit('formalTodoAdd').click();await edit('formalEditText').fill('Synthetic browser ToDo');await edit('formalEditDetail').fill('Synthetic browser memo');await edit('formalEditSave').click();
  await expect(edit('formalTodos')).toContainText('Synthetic browser ToDo',{timeout:15000});
  // Reorder through the real browser SDK, HTTP service and RTDB; do not use
  // optimistic UI-only changes as evidence of a persisted order.
  await expect(edit('formalTodoMoveUp')).toBeDisabled();await expect(edit('formalTodoMoveDown')).toBeDisabled();
  await edit('formalTodoAdd').click();await edit('formalEditText').fill('Synthetic reorder peer');await edit('formalEditDetail').fill('Synthetic peer memo');await edit('formalEditSave').click();
  const rows=edit('formalTodos').locator('li');
  const initial=['未完了 Synthetic reorder peer','未完了 Synthetic browser ToDo','完了 Synthetic Bob ToDo'];
  const moved=['未完了 Synthetic browser ToDo','未完了 Synthetic reorder peer','完了 Synthetic Bob ToDo'];
  await expect(rows).toHaveText(initial,{timeout:15000});
  await edit('formalTodoSelect').selectOption({label:'Synthetic browser ToDo'});await expect(edit('formalTodoMoveUp')).toBeEnabled();
  await edit('formalTodoMoveUp').click();await expect(rows).toHaveText(moved,{timeout:15000});
  await expect(edit('formalTodoSelect').locator('option:checked')).toHaveText('Synthetic browser ToDo');
  await expect(edit('formalTodoMoveUp')).toBeDisabled();await expect(edit('formalTodoMoveDown')).toBeEnabled();
  await edit('formalBoardReload').click();await expect(rows).toHaveText(moved,{timeout:15000});
  await edit('formalTodoSelect').selectOption({label:'Synthetic browser ToDo'});await edit('formalTodoMoveDown').click();
  await expect(rows).toHaveText(initial,{timeout:15000});
  await expect(edit('formalTodoDragHint')).toBeVisible();
  await expect(rows.nth(0)).toHaveAttribute('draggable','true');
  await expect(rows.nth(1)).toHaveAttribute('draggable','true');
  await expect(rows.nth(2)).toHaveAttribute('draggable','false');
  await rows.nth(1).dragTo(rows.nth(0),{targetPosition:{x:8,y:2}});
  await expect(rows).toHaveText(moved,{timeout:15000});
  await edit('formalBoardReload').click();await expect(rows).toHaveText(moved,{timeout:15000});
  console.log('FORMAL_ORIGIN_TODO_DROP_BROWSER_EMULATOR_PASSED: demo only');
  await edit('formalTodoSelect').selectOption('sample-bob');await expect(edit('formalTodoMoveUp')).toBeDisabled();await expect(edit('formalTodoMoveDown')).toBeDisabled();
  await edit('formalTodoSelect').selectOption({label:'Synthetic reorder peer'});await edit('formalTodoEdit').click();await expect(edit('formalEditDetail')).toHaveValue('Synthetic peer memo');
  reopened.once('dialog',dialog=>dialog.accept());await edit('formalEditDelete').click();await expect(edit('formalEditForm')).toBeHidden({timeout:15000});await expect(rows).toHaveText(['未完了 Synthetic browser ToDo','完了 Synthetic Bob ToDo'],{timeout:15000});
  console.log('FORMAL_ORIGIN_TODO_REORDER_BROWSER_EMULATOR_PASSED: demo only');
  await edit('formalTodoSelect').selectOption({label:'Synthetic browser ToDo'});await edit('formalTodoEdit').click();await expect(edit('formalEditDetail')).toHaveValue('Synthetic browser memo');
  reopened.once('dialog',dialog=>dialog.accept());await edit('formalEditDelete').click();await expect(edit('formalEditForm')).toBeHidden({timeout:15000});await expect(edit('formalTodos')).toContainText('Synthetic Bob ToDo');await expect(edit('formalTodos')).not.toContainText('Synthetic browser ToDo');
  // Create two real current-day completed rows; reuse the same controls.
  for(const title of ['Synthetic completed first','Synthetic completed second']){
    await edit('formalTodoAdd').click();await edit('formalEditText').fill(title);await edit('formalEditCompleted').check();await edit('formalEditSave').click();
    await expect(rows.filter({hasText:'完了 '+title})).toHaveCount(1,{timeout:15000});
  }
  const completedInitial=['完了 Synthetic completed second','完了 Synthetic completed first','完了 Synthetic Bob ToDo'];
  const completedMoved=['完了 Synthetic completed first','完了 Synthetic completed second','完了 Synthetic Bob ToDo'];
  await expect(rows).toHaveText(completedInitial,{timeout:15000});
  await edit('formalTodoSelect').selectOption({label:'Synthetic completed first'});await expect(edit('formalTodoMoveUp')).toBeEnabled();
  await edit('formalTodoMoveUp').click();await expect(rows).toHaveText(completedMoved,{timeout:15000});
  await expect(rows.nth(1)).toHaveAttribute('draggable','true');
  await rows.nth(1).dragTo(rows.nth(0),{targetPosition:{x:8,y:2}});
  await expect(rows).toHaveText(completedInitial,{timeout:15000});
  await edit('formalBoardReload').click();await expect(rows).toHaveText(completedInitial,{timeout:15000});
  let remainingCompleted=[...completedInitial];
  for(const title of ['Synthetic completed first','Synthetic completed second']){
    await edit('formalTodoSelect').selectOption({label:title});await edit('formalTodoEdit').click();
    reopened.once('dialog',dialog=>dialog.accept());await edit('formalEditDelete').click();
    remainingCompleted=remainingCompleted.filter(text=>text!=='完了 '+title);
    await expect(rows).toHaveText(remainingCompleted,{timeout:15000});
  }
  await expect(rows).toHaveText(['完了 Synthetic Bob ToDo'],{timeout:15000});
  console.log('FORMAL_ORIGIN_COMPLETED_TODO_REORDER_BROWSER_EMULATOR_PASSED: demo only');
  // The viewer manages only their own notes through the existing trusted path.
  await expect(edit('formalStickyNotes')).toHaveText('Synthetic Bob note',{timeout:15000});
  await edit('formalStickyAdd').click();await edit('formalStickyPage').selectOption('3');await edit('formalEditSave').click();
  await expect(edit('formalStickyNotes')).toContainText('空の付箋',{timeout:15000});
  await edit('formalStickySelect').selectOption({label:'空の付箋'});await edit('formalStickyEdit').click();
  const stickySurface=edit('formalEditDetail'),stickyToolbar=edit('formalEditForm').locator('.origin-note-format-tools');
  await expect(stickySurface).toHaveText('');await stickySurface.fill('Synthetic browser sticky');
  await stickySurface.evaluate(node=>{
    node.focus();const text=node.firstChild,selection=document.getSelection();
    selection.setBaseAndExtent(text,0,text,9);node.dispatchEvent(new KeyboardEvent('keyup',{bubbles:true,key:'Shift'}));
  });
  await stickyToolbar.getByRole('button',{name:'太字',exact:true}).click();
  await stickyToolbar.getByRole('button',{name:'斜体',exact:true}).click();
  await stickyToolbar.getByRole('button',{name:'下線',exact:true}).click();
  await stickyToolbar.getByRole('combobox',{name:'文字色'}).selectOption('red');
  await stickyToolbar.getByRole('combobox',{name:'文字サイズ'}).selectOption('xlarge');
  await expect(stickySurface.locator('strong')).toHaveText('Synthetic');
  await expect(stickySurface.locator('em')).toHaveText('Synthetic');await expect(stickySurface.locator('u')).toHaveText('Synthetic');
  const styled=stickySurface.locator('[data-note-format-color=red][data-note-format-size=xlarge]');
  await expect(styled).toHaveText('Synthetic');
  // Prove the actual CSP permits the canonical stylesheet, not just its DOM.
  assert.equal(await styled.evaluate(node=>getComputedStyle(node).color),'rgb(143, 32, 52)');
  assert.ok(await styled.evaluate(node=>parseFloat(getComputedStyle(node).fontSize)>parseFloat(getComputedStyle(node.closest('.origin-note-editable')).fontSize)));
  await edit('formalEditSave').click();await expect(edit('formalEditForm')).toBeHidden({timeout:15000});
  await expect(edit('formalStickyNotes')).toContainText('Synthetic browser sticky',{timeout:15000});
  await edit('formalBoardReload').click();await edit('formalStickySelect').selectOption({label:'Synthetic browser sticky'});await edit('formalStickyEdit').click();
  await expect(stickySurface.locator('u')).toHaveText('Synthetic');await expect(styled).toHaveText('Synthetic');
  await expect(stickySurface).toHaveText('Synthetic browser sticky');
  reopened.once('dialog',dialog=>dialog.accept());await edit('formalEditCancel').click();await expect(stickyToolbar).toHaveCount(0);
  console.log('FORMAL_ORIGIN_STICKY_RICH_BROWSER_EMULATOR_PASSED: demo only');
  await expect(edit('formalStickyNotes')).toContainText('Synthetic browser sticky',{timeout:15000});
  await edit('formalStickySelect').selectOption({label:'Synthetic browser sticky'});await edit('formalStickyAppearance').click();
  await expect(edit('formalStickyColor')).toHaveValue('lemon');await edit('formalStickyColor').selectOption('peach');await edit('formalEditSave').click();
  await expect(edit('formalEditForm')).toBeHidden({timeout:15000});await edit('formalBoardReload').click();
  await edit('formalStickySelect').selectOption({label:'Synthetic browser sticky'});await edit('formalStickyAppearance').click();await expect(edit('formalStickyColor')).toHaveValue('peach');
  reopened.once('dialog',dialog=>dialog.accept());await edit('formalEditCancel').click();
  await edit('formalStickySelect').selectOption({label:'Synthetic browser sticky'});await edit('formalStickyLayout').click();
  await expect(edit('formalStickyPage')).toHaveValue('3');await edit('formalStickyX').fill('320');await edit('formalStickyY').fill('64');
  await edit('formalStickyWidth').fill('300');await edit('formalStickyHeight').fill('240');await edit('formalStickyPage').selectOption('4');await edit('formalEditSave').click();
  await expect(edit('formalEditForm')).toBeHidden({timeout:15000});await edit('formalBoardReload').click();
  await edit('formalStickySelect').selectOption({label:'Synthetic browser sticky'});await edit('formalStickyLayout').click();
  for(const [id,value] of [['formalStickyX','320'],['formalStickyY','64'],['formalStickyWidth','300'],['formalStickyHeight','240'],['formalStickyPage','4']])await expect(edit(id)).toHaveValue(value);
  reopened.once('dialog',dialog=>dialog.accept());await edit('formalEditCancel').click();
  await edit('formalStickyAdd').click();await edit('formalStickyPage').selectOption('4');await edit('formalEditSave').click();
  await expect(edit('formalStickyNotes')).toContainText('空の付箋',{timeout:15000});await edit('formalStickySelect').selectOption({label:'空の付箋'});await edit('formalStickyEdit').click();
  await edit('formalEditDetail').fill('Synthetic mobile peer');await edit('formalEditSave').click();
  const stickyRows=edit('formalStickyNotes').locator('li');await expect(stickyRows).toHaveText(['Synthetic Bob note','Synthetic browser sticky','Synthetic mobile peer'],{timeout:15000});
  await edit('formalStickySelect').selectOption({label:'Synthetic browser sticky'});await expect(edit('formalStickyMoveUp')).toBeDisabled();await expect(edit('formalStickyMoveDown')).toBeEnabled();
  async function moveSelectedSticky(direction,expectedRows,{overlap=false}={}){
    const id=await edit('formalStickySelect').inputValue();
    assert.ok(id);
    const routeName='**/formal/sticky-write',accessName='**/formal/access',commands=[],answers=[];
    const moveApp=initializeApp({projectId:DEMO_PROJECT_V573,databaseURL:DEMO_DB_URL_V573},'formal-browser-sticky-move-test');
    const moveRoom=getDatabase(moveApp).ref('roomsV2/room-a');
    let releaseAccess,releaseAck,holdAccess=false,heldAccess=0;
    const accessGate=new Promise(resolve=>{releaseAccess=resolve;});
    const ackGate=new Promise(resolve=>{releaseAck=resolve;});
    const matching=request=>{
      if(new URL(request.url()).pathname!=='/formal/sticky-write'||request.method()!=='POST')return false;
      try{const command=request.postDataJSON();return command?.kind==='move'&&command.noteId===id;}catch{return false;}
    };
    const capture=async route=>{
      if(!matching(route.request()))return route.continue();
      commands.push(route.request().postDataJSON());
      const response=await route.fetch({maxRedirects:0,timeout:5000});
      answers.push({code:response.status(),answer:await response.json()});
      if(overlap&&commands.length===1)await ackGate;
      await route.fulfill({response});
    };
    const hold=async route=>{
      if(holdAccess){heldAccess++;await accessGate;}
      await route.continue();
    };
    try{
      await reopened.route(routeName,capture);
      if(overlap)await reopened.route(accessName,hold);
      const before=(await moveRoom.get()).val();
      const firstResponse=reopened.waitForResponse(r=>matching(r.request()),{timeout:15000});
      await edit(direction==='up'?'formalStickyMoveUp':'formalStickyMoveDown').click();
      await expect.poll(()=>answers.length,{timeout:5000}).toBe(1);
      assert.equal(commands.length,1);
      assert.equal(commands[0].direction,direction);
      assert.deepEqual(answers[0],{code:200,answer:{status:'applied',noteId:id}});
      const saved=(await moveRoom.get()).val(),previous=before.personal.bob.stickyNotes[id],next=saved.personal.bob.stickyNotes[id];
      assert.equal(next.mobile.revision,previous.mobile.revision+1);
      assert.deepEqual(next.layout,previous.layout);assert.deepEqual(next.content,previous.content);assert.deepEqual(next.appearance,previous.appearance);
      assert.deepEqual(saved.shared,before.shared);assert.deepEqual(saved.personal.alice,before.personal.alice);
      const marker=saved.operations.personalStickyWrites.bob[commands[0].requestId];
      assert.equal(marker.kind,'move');assert.equal(marker.noteId,id);
      if(overlap){
        // The write really committed. Keep its actual HTTP 200 response on
        // hold while an independently requested authority check locks the
        // UI. Deliver the old ACK during checking, not after a new binding.
        assert.equal(await reopened.evaluate(()=>document.hidden),false);
        holdAccess=true;
        await reopened.evaluate(()=>window.dispatchEvent(new Event('focus')));
        await expect(edit('privatePanel')).toBeHidden({timeout:5000});
        await expect(edit('formalStickySelect').locator('option')).toHaveCount(0);
        await expect.poll(()=>heldAccess,{timeout:5000}).toBeGreaterThan(0);
        releaseAck();await firstResponse;
        await expect(edit('formalEditStatus')).toContainText('\u672a\u78ba\u8a8d',{timeout:5000});
        holdAccess=false;releaseAccess();
        assert.equal(await waitReplayPhase('formalStickySelect'),'uncertain');
        await expect(edit('formalStickySelect')).toBeDisabled();
        await expect(stickyRows).toHaveText(expectedRows,{timeout:15000});
      }else await firstResponse;
      const retries=await settleFormalAckReplay({
        command:commands[0],ack:answers[0].answer,waitPhase:()=>waitReplayPhase('formalStickySelect'),
        retry:async()=>{
          const index=commands.length;
          const response=reopened.waitForResponse(r=>matching(r.request()),{timeout:15000});
          await edit('formalEditSave').click();await response;
          assert.equal(commands.length,index+1);assert.equal(answers.length,index+1);
          return {...answers[index],command:commands[index]};
        },
        assertUnchanged:async()=>assert.deepEqual((await moveRoom.get()).val(),saved)
      });
      if(overlap)assert.ok(retries>=1);
      assert.equal(commands.length,1+retries);
      assert.deepEqual((await moveRoom.get()).val(),saved);
      await expect(edit('formalEditForm')).toBeHidden({timeout:15000});
      await expect(stickyRows).toHaveText(expectedRows,{timeout:15000});
      await expect(edit('formalStickySelect')).toBeEnabled({timeout:15000});
      await expect(edit('formalStickySelect')).toHaveValue(id);
      if(overlap)console.log('FORMAL_ORIGIN_STICKY_MOVE_RECHECK_REPLAY_PASSED: demo only');
    }finally{
      holdAccess=false;releaseAccess();releaseAck();
      try{await reopened.unroute(routeName,capture);if(overlap)await reopened.unroute(accessName,hold);}
      finally{await deleteApp(moveApp);}
    }
  }
  await moveSelectedSticky('down',['Synthetic Bob note','Synthetic mobile peer','Synthetic browser sticky']);
  await expect(edit('formalStickySelect').locator('option:checked')).toHaveText('Synthetic browser sticky');await expect(edit('formalStickyMoveDown')).toBeDisabled();
  await moveSelectedSticky('up',['Synthetic Bob note','Synthetic browser sticky','Synthetic mobile peer'],{overlap:true});
  await edit('formalBoardReload').click();await edit('formalStickySelect').selectOption({label:'Synthetic browser sticky'});await edit('formalStickyAppearance').click();await expect(edit('formalStickyColor')).toHaveValue('peach');
  // The list may be refreshed while a mutation ACK is still unresolved.
  // Never interpret list disappearance alone as a confirmed deletion. Capture
  // only synthetic operation metadata; do not log tokens, URLs or note bodies.
  const deleteRoute='**/formal/sticky-write';
  async function deleteSelectedSticky(expectedRows,{loseAck=false}={}){
    const id=await edit('formalStickySelect').inputValue(),commands=[],events=[];
    assert.ok(id);
    const matching=request=>{
      if(new URL(request.url()).pathname!=='/formal/sticky-write'||request.method()!=='POST')return false;
      try{const command=request.postDataJSON();return command?.kind==='delete'&&command.noteId===id;}catch{return false;}
    };
    const onRequest=request=>{if(matching(request)){commands.push(request.postDataJSON());events.push('delete-request');}};
    const onResponse=response=>{const path=new URL(response.url()).pathname;if(matching(response.request()))events.push('delete-http-'+response.status());else if(path==='/formal/access'||path==='/formal/board')events.push(path.slice(8)+'-http-'+response.status());};
    const onFailed=request=>{if(matching(request))events.push('delete-request-failed');};
    let injected=false,injectionError=null;
    const loseResponse=async route=>{
      if(injected||!matching(route.request()))return route.continue();
      injected=true;
      try{
        // The real server commits first. Only the response to this synthetic
        // browser is replaced, preserving the actual transaction and receipt.
        const response=await route.fetch({maxRedirects:0,timeout:5000});
        assert.equal(response.status(),200);
        assert.deepEqual(await response.json(),{status:'applied',noteId:id});
        await route.fulfill({status:503,contentType:'application/json',headers:{'cache-control':'no-store'},body:JSON.stringify({status:'indeterminate',retrySameRequestId:true})});
      }catch(error){injectionError=error;await route.abort().catch(()=>{});}
    };
    const phase=()=>reopened.evaluate(()=>{
      const byId=id=>document.getElementById(id);
      if(byId('privatePanel').hidden)return 'locked';
      if(!byId('formalEditForm').hidden){
        const save=byId('formalEditSave');
        return save.textContent==='同じ操作を再試行'&&!save.disabled?'uncertain':'editor-open';
      }
      return byId('formalStickySelect').disabled?'list-disabled':'confirmed';
    });
    reopened.on('request',onRequest);reopened.on('response',onResponse);reopened.on('requestfailed',onFailed);
    if(loseAck)await reopened.route(deleteRoute,loseResponse);
    try{
      reopened.once('dialog',dialog=>dialog.accept());await edit('formalEditDelete').click();
      let observed;
      await expect.poll(async()=>{observed=await phase();return observed;},{timeout:15000}).toMatch(/^(confirmed|uncertain)$/);
      if(injectionError)throw injectionError;
      if(loseAck){assert.equal(injected,true);assert.equal(observed,'uncertain');}
      assert.equal(commands.length,1,'exactly one initial deletion command');
      if(observed==='uncertain'){
        await expect(edit('formalEditStatus')).toContainText('未確認');
        await expect(edit('formalStickySelect')).toBeDisabled();
        // Simulate the documented user action, not an automatic retry or a
        // fresh delete. Reconcile only the exact historical operation.
        const retryResponse=reopened.waitForResponse(response=>matching(response.request()),{timeout:15000});
        await edit('formalEditSave').click();
        const ack=await retryResponse;
        assert.equal(ack.status(),200);
        assert.deepEqual(await ack.json(),{status:'already-applied',noteId:id});
        assert.equal(commands.length,2);assert.deepEqual(commands[1],commands[0]);
        console.log('FORMAL_STICKY_DELETE_SAME_REQUEST_REPLAY: '+(loseAck?'injected':'observed')+'; demo only');
      }
      await expect(edit('formalEditForm')).toBeHidden({timeout:15000});
      await expect(stickyRows).toHaveText(expectedRows,{timeout:15000});
      await expect(edit('formalStickySelect')).toBeEnabled({timeout:15000});
      assert.ok(!(await edit('formalStickySelect').locator('option').evaluateAll(options=>options.map(option=>option.value))).includes(id));
    }catch(error){
      // Bound diagnostic output and omit data, credentials and operation IDs.
      console.log('FORMAL_STICKY_DELETE_DIAGNOSTIC: '+JSON.stringify({phase:await phase().catch(()=> 'unavailable'),events:events.slice(-30),attempts:commands.length,injected}));
      throw error;
    }finally{
      if(loseAck)await reopened.unroute(deleteRoute,loseResponse);
      reopened.off('request',onRequest);reopened.off('response',onResponse);reopened.off('requestfailed',onFailed);
    }
  }
  await deleteSelectedSticky(['Synthetic Bob note','Synthetic mobile peer']);
  await edit('formalStickySelect').selectOption({label:'Synthetic mobile peer'});await edit('formalStickyEdit').click();
  await deleteSelectedSticky(['Synthetic Bob note'],{loseAck:true});
  console.log('FORMAL_ORIGIN_STICKY_DELETE_LOST_ACK_BROWSER_EMULATOR_PASSED: demo only');
  console.log('FORMAL_ORIGIN_STICKY_LAYOUT_MOBILE_BROWSER_EMULATOR_PASSED: demo only');
  await expect(edit('formalEditDetail')).toHaveValue('');
  console.log('FORMAL_ORIGIN_STICKY_BASIC_BROWSER_EMULATOR_PASSED: demo only');
  // Actual existing Origin canvas mounted in the formal authenticated view.
  await edit('formalStickyCanvasOpen').click();
  const canvasHost=edit('formalStickyCanvasHost'),canvasCards=canvasHost.locator('.sticky-origin-card');
  await expect(canvasCards).toHaveCount(1,{timeout:15000});
  await expect(canvasCards.first().locator('[data-sticky-text]')).toHaveText('Synthetic Bob note');
  await expect(edit('formalEditor')).toBeHidden();await expect(edit('formalBoardReload')).toBeDisabled();
  assert.equal(await canvasCards.first().evaluate(node=>getComputedStyle(node).position),'absolute');
  await canvasHost.getByRole('button',{name:'＋ 付箋を追加',exact:true}).click();
  await expect(canvasCards).toHaveCount(2,{timeout:15000});
  const createdCard=canvasHost.locator('.sticky-origin-card[data-id^="formalNote_"]');
  await expect(createdCard).toHaveCount(1);
  const autosave=reopened.waitForResponse(response=>{
    const request=response.request();
    if(!new URL(request.url()).pathname.endsWith('/formal/sticky-write')||request.method()!=='POST')return false;
    const intent=request.postDataJSON();return intent?.kind==='update'&&intent.field==='content';
  },{timeout:15000});
  await createdCard.locator('[data-sticky-text]').fill('Synthetic canvas autosave');
  assert.equal((await autosave).status(),200);
  await expect(edit('formalStickyCanvasClose')).toBeEnabled({timeout:15000});
  await expect(edit('formalStickyCanvasStatus')).toContainText('自動保存');
  await edit('formalStickyCanvasClose').click();
  await expect(edit('formalEditor')).toBeVisible();
  await expect(edit('formalStickyNotes')).toContainText('Synthetic canvas autosave',{timeout:15000});
  await edit('formalStickyCanvasOpen').click();
  await expect(createdCard.locator('[data-sticky-text]')).toHaveText('Synthetic canvas autosave',{timeout:15000});
  reopened.once('dialog',dialog=>dialog.accept());await createdCard.locator('[data-sticky-delete]').click();
  await expect(canvasCards).toHaveCount(1,{timeout:15000});
  await expect(edit('formalStickyCanvasClose')).toBeEnabled({timeout:15000});
  await edit('formalStickyCanvasClose').click();
  await expect(edit('formalStickyNotes')).toHaveText('Synthetic Bob note',{timeout:15000});
  console.log('FORMAL_ORIGIN_STICKY_CANVAS_MOUNT_BROWSER_EMULATOR_PASSED: demo only');
  await edit('signOut').click();await expectLogin(reopened);
  console.log('FORMAL_ORIGIN_BOARD_EDITOR_EMULATOR_PASSED: demo only');
  console.log('FORMAL_BROWSER_LOGOUT_FENCE_EMULATOR_PASSED: demo only');
  console.log('FORMAL_ORIGIN_BOARD_READ_EMULATOR_PASSED: demo only');
  console.log('FORMAL_ORIGIN_SHARED_COLLECTIONS_EMULATOR_PASSED: demo only');
  console.log('FORMAL_ORIGIN_PRIVATE_COLLECTIONS_EMULATOR_PASSED: demo only');
  assert.deepEqual(blocked,[]);await context.close();console.log('FORMAL_BROWSER_UI_AUTH_EMULATOR_PASSED: demo only');
}catch(error){
 // A failed assertion must remain a failure. This bounded structural dump
 // distinguishes a locked session, loading board and uncertain save without
 // printing task/note bodies, private status names or authentication material.
 const states=await Promise.allSettled((diagnosticContext?.pages()??[]).map(page=>page.evaluate(()=>{
  const get=id=>document.getElementById(id),hidden=id=>get(id)?.hidden??null;
  const select=get('formalStickySelect'),form=get('formalEditForm'),save=get('formalEditSave');
  return {privateHidden:hidden('privatePanel'),boardHidden:hidden('formalBoardPanel'),editorHidden:hidden('formalEditor'),formHidden:hidden('formalEditForm'),formBusy:form?.getAttribute('aria-busy')??null,saveDisabled:save?.disabled??null,retrySame:save?.textContent==='\u540c\u3058\u64cd\u4f5c\u3092\u518d\u8a66\u884c',stickyDisabled:select?.disabled??null,stickyOptions:select?.options.length??null,statusSettingsHidden:hidden('formalStatusSettingsPanel')};
 })));
 console.error('FORMAL_BROWSER_FAILURE_STATE',JSON.stringify({recentRequests,states:states.map(value=>value.status==='fulfilled'?value.value:{unavailable:true})}));
 throw error;
}finally{try{await restoreStatusSettings();}finally{await browser?.close();await preview.close();}}
