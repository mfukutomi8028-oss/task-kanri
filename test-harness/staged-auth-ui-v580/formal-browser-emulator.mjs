// Real Chromium + installed Firebase browser Auth SDK + local trusted Admin RTDB.
// All addresses and accounts are synthetic; no requests to production hosts.
import assert from 'node:assert/strict';
import {chromium,expect} from '@playwright/test';
import {startStagedAuthPreviewV580} from './server.mjs';

if(process.env.FIREBASE_AUTH_EMULATOR_HOST!=='127.0.0.1:9099'||process.env.FIREBASE_DATABASE_EMULATOR_HOST!=='127.0.0.1:9001')throw Error('Local emulator required');
const preview=await startStagedAuthPreviewV580({formalMode:true});
let browser;
try{
  browser=await chromium.launch({headless:true});
  const context=await browser.newContext();
  const blocked=[];
  await context.route('**/*',route=>{const url=new URL(route.request().url());if(url.hostname==='127.0.0.1'&&url.protocol==='http:'&&[new URL(preview.url).port,'9099'].includes(url.port))return route.continue();blocked.push(url.origin);return route.abort();});
  const page=await context.newPage();const el=id=>page.locator('#'+id);
  const login=async(email,password,remember=false)=>{await el('formalEmail').fill(email);await el('rememberAccount').setChecked(remember);await el('password').fill(password);await el('signIn').click();};
  const authPanel=()=>expect(el('authPanel')).toBeVisible({timeout:15000});
  const bound=()=>expect(el('privatePanel')).toBeVisible({timeout:15000});
  await page.goto(preview.formalUrl);await authPanel();await expect(el('rememberAccount')).not.toBeChecked();
  await login('alice@example.invalid','Demo-Only-A!580');await bound();await expect(el('displayName')).toHaveText('職員A');
  await page.reload();await bound();await expect(el('displayName')).toHaveText('職員A');
  await preview.setDemoApprovalForTest('alice',false);await page.evaluate(()=>window.dispatchEvent(new Event('focus')));await expect(el('offlinePanel')).toBeVisible({timeout:15000});await expect(el('privatePanel')).toBeHidden();await expect(el('displayName')).toHaveText('-');
  await el('lockedSignOut').click();await authPanel();await preview.setDemoApprovalForTest('alice',true);
  await el('formalEmail').fill('alice@example.invalid');await el('requestReset').click();await expect(el('status')).toContainText('登録されている場合',{timeout:15000});
  await preview.setDemoEmailVerifiedForTest('bob',false);await login('bob@example.invalid','Demo-Only-B!580');await expect(el('verificationPanel')).toBeVisible({timeout:15000});await expect(el('privatePanel')).toBeHidden();
  await el('sendVerification').click();await expect(el('status')).toContainText('確認メールを要求しました',{timeout:15000});
  const codes=await fetch('http://127.0.0.1:9099/emulator/v1/projects/demo-task-kanri-v568/oobCodes',{signal:AbortSignal.timeout(5000)});assert.equal(codes.ok,true);const {oobCodes}=await codes.json();assert.ok(oobCodes.some(c=>c.email==='alice@example.invalid'&&c.requestType==='PASSWORD_RESET'));assert.ok(oobCodes.some(c=>c.email==='bob@example.invalid'&&c.requestType==='VERIFY_EMAIL'));
  // Actual OOB application was covered by the preceding SDK emulator scenario.
  await preview.setDemoEmailVerifiedForTest('bob',true);await el('checkVerification').click();await bound();await expect(el('displayName')).toHaveText('職員B');await expect(el('role')).toHaveText('閲覧者');
  await el('switchAccount').click();await authPanel();await login('alice@example.invalid','Demo-Only-A!580',true);await bound();
  await page.close();const restored=await context.newPage();await restored.goto(preview.formalUrl);await expect(restored.locator('#privatePanel')).toBeVisible({timeout:15000});await expect(restored.locator('#displayName')).toHaveText('職員A');await restored.locator('#signOut').click();await expect(restored.locator('#authPanel')).toBeVisible({timeout:15000});
  assert.deepEqual(blocked,[]);await context.close();console.log('FORMAL_BROWSER_UI_AUTH_EMULATOR_PASSED: demo only');
}finally{await browser?.close();await preview.close();}
