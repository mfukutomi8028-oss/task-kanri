import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
import {dispatchFormalPreviewRequest} from './staged-auth-ui-v580/formal-preview-http.mjs';
const origin='http://127.0.0.1:12345';
const request=pathname=>({method:'GET',pathname,origin,originHeader:origin});
const source=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
const deps={inspect:()=>{throw Error('Static asset must not query authority');}};
test('the fixed rich editor asset returns only the reviewed JavaScript',async()=>{
 const response=await dispatchFormalPreviewRequest(request('/origin-note-editor-v671.js'),deps);
 assert.ok(response);assert.equal(response.code,200);assert.equal(response.body,source('origin-note-editor-v671.js'));
 assert.equal(response.headers['content-type'],'text/javascript; charset=utf-8');assert.equal(response.headers['cache-control'],'no-store');
 assert.equal(await dispatchFormalPreviewRequest(request('/personal-sticky-core-v659.js'),deps),null);
 assert.equal(await dispatchFormalPreviewRequest(request('/formal/../origin-note-editor-v671.js'),deps),null);
});
test('CSP permits the exact stylesheet emitted by the canonical editor without unsafe-inline',async()=>{
 let emitted;const doc={nodeType:9,createElement(){return {};},head:{appendChild(sheet){emitted=sheet.textContent;}}};
 const context=vm.createContext({window:{}});
 vm.runInContext(source('note-text-format-v671.js'),context);
 context.window.WorkBoardNoteTextFormatV671=context.WorkBoardNoteTextFormatV671;
 vm.runInContext(source('origin-note-editor-v671.js'),context);
 context.window.WorkBoardOriginNoteEditorV671.installStyles(doc);
 assert.ok(emitted.includes('.origin-note-editable'));
 const expected="style-src 'self' 'sha256-"+createHash('sha256').update(emitted).digest('base64')+"'";
 const response=await dispatchFormalPreviewRequest(request('/formal/'),deps);
 const policy=response.headers['content-security-policy'];assert.ok(policy.split('; ').find(value=>value.startsWith('style-src '))?.split(' ').includes(expected.split(' ').at(-1)));
 assert.ok(policy.startsWith("default-src 'none'; script-src 'self' 'sha256-"));assert.ok(policy.includes("connect-src 'self' http://127.0.0.1:9099"));
 assert.ok(!policy.includes("'unsafe-inline'")&&!policy.includes("'unsafe-eval'"));
});

test('canvas assets are fixed routes and only exact reviewed inline styles are permitted',async()=>{
 for(const [path,file] of [['/origin-personal-sticky-v659.js','origin-personal-sticky-v659.js'],['/formal/formal-sticky-canvas-adapter.mjs','test-harness/staged-auth-ui-v580/formal-sticky-canvas-adapter.mjs']]){
  const response=await dispatchFormalPreviewRequest(request(path),deps);
  assert.equal(response?.code,200);assert.equal(response.body,source(file));assert.equal(response.headers['content-type'],'text/javascript; charset=utf-8');
 }
 assert.equal(await dispatchFormalPreviewRequest(request('/personal-sticky-store-v659.js'),deps),null);
 const styles=source('origin-personal-sticky-v659.js').match(/const STYLES = `([\s\S]*?)`;/)?.[1];assert.ok(styles);
 const expected="'sha256-"+createHash('sha256').update(styles).digest('base64')+"'";
 const policy=(await dispatchFormalPreviewRequest(request('/formal/'),deps)).headers['content-security-policy'];
 const directive=policy.split('; ').find(value=>value.startsWith('style-src '));assert.equal(directive?.split(' ').length,4);assert.ok(directive?.split(' ').includes(expected));
 assert.ok(!policy.includes("'unsafe-inline'")&&!policy.includes("'unsafe-eval'"));
});
