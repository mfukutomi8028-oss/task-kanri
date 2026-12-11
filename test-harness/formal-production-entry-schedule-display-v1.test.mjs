import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,copyFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

// Exercise the actual entry module's opt-in contract with stand-ins for the
// external account host and UI mount. This is not a browser/auth test.
test('production candidate forwards schedule display only for explicit boolean opt-in',async()=>{
  const root=await mkdtemp(join(tmpdir(),'formal-entry-schedule-'));
  try{
    const dir=join(root,'test-harness','staged-auth-ui-v580');
    await mkdir(dir,{recursive:true});
    const entry=join(dir,'formal-production-entry-v1.mjs');
    await copyFile(new URL('./staged-auth-ui-v580/formal-production-entry-v1.mjs',import.meta.url),entry);
    await writeFile(join(root,'origin-production-account-host-v1.mjs'),`export function createProductionAccountHostV1(config){return {auth:config.auth,sdk:config.sdk,roomId:config.roomId,logoutGuard:{}};}`);
    await writeFile(join(dir,'formal-ui.mjs'),`export function mountFormalAccountUi(options){options.document.mountedOptions=options;return {refresh(){},dispose(){}};}`);
    await writeFile(join(dir,'formal-messaging-host-v1.mjs'),`export function mountFormalMessagingHostV1(){throw Error('Messaging must remain disabled');}`);
    const {mountProductionFormalAccountUiV1}=await import(pathToFileURL(entry).href);
    for(const [requested,expected] of [[true,true],[false,false],[undefined,false],['true',false],[1,false]]){
      const window={},document={defaultView:window},auth={},sdk={};
      const mounted=mountProductionFormalAccountUiV1({window,document,auth,sdk,roomId:'room-a',enableScheduleDisplay:requested});
      assert.equal(document.mountedOptions.enableScheduleDisplay,expected);
      assert.equal(document.mountedOptions.auth,auth);
      assert.equal(document.mountedOptions.mountMessaging,undefined);
      await mounted.dispose();
    }
  }finally{await rm(root,{recursive:true,force:true});}
});
