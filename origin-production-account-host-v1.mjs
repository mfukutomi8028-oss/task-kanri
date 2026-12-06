// Candidate composition only; not loaded by the legacy Origin entry point.
// The host must supply its approved Firebase Auth app and explicit HTTPS API.
import {createBrowserLogoutGuard} from './security/staged-browser-account-session.mjs';
import {createBrowserAccountHostEnvironmentV1} from './security/browser-account-host-environment-v1.mjs';
import {createProductionSharedStatusTransportV1} from './origin-production-shared-status-transport-v1.mjs';
export function createProductionAccountHostV1({window,document,auth,sdk,projectId,roomId,apiBaseUrl,fetcher}={}){
  if(!auth||auth.app?.options?.projectId!==projectId||auth.emulatorConfig!==null)throw new TypeError('Approved non-emulator Auth app required');
  const environment=createBrowserAccountHostEnvironmentV1({window,document,projectId});
  const logoutGuard=createBrowserLogoutGuard(environment.guardOptions);
  const transport=createProductionSharedStatusTransportV1({auth,sdk,guard:logoutGuard,roomId,apiBaseUrl,fetcher});
  return Object.freeze({auth,sdk,roomId,logoutGuard,...transport,
    watchAccess:environment.watchAccess,watchConnection:environment.watchConnection});
}
