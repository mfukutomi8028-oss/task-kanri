import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {dispatchFormalPreviewRequest} from './staged-auth-ui-v580/formal-preview-http.mjs';
const origin='http://127.0.0.1:12345';
const request=pathname=>({method:'GET',pathname,origin,originHeader:origin});
test('the isolated preview serves only the two fixed schedule editor assets and preserves restrictive CSP',async()=>{
 const deps={inspect:()=>{throw Error('Static asset must not inspect authority');}};
 for(const name of ['formal-schedule-time.mjs','formal-schedule-editor.mjs']){
  const response=await dispatchFormalPreviewRequest(request('/formal/'+name),deps);
  assert.ok(response,'missing reviewed schedule asset');assert.equal(response.code,200);
  assert.equal(response.headers['content-type'],'text/javascript; charset=utf-8');assert.equal(response.headers['cache-control'],'no-store');
  assert.equal(response.body,readFileSync(new URL('./staged-auth-ui-v580/'+name,import.meta.url),'utf8'));
  assert.ok(!response.headers['content-security-policy'].includes("'unsafe-inline'")&&!response.headers['content-security-policy'].includes("'unsafe-eval'"));
 }
 assert.equal(await dispatchFormalPreviewRequest(request('/security/staged-schedule-write.mjs'),deps),null);
 assert.equal(await dispatchFormalPreviewRequest(request('/formal/../formal-schedule-editor.mjs'),deps),null);
});
