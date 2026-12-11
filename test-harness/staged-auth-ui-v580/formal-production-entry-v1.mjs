// Explicit candidate entry for the existing isolated formal UI. No automatic
// SDK initialization, public registration, deployment or legacy fallback.
import {createProductionAccountHostV1} from '../../origin-production-account-host-v1.mjs';
import {mountFormalAccountUi} from './formal-ui.mjs';
import {mountFormalMessagingHostV1} from './formal-messaging-host-v1.mjs';
const documents=new WeakSet(),authInstances=new WeakSet();

export function mountProductionFormalAccountUiV1(config){
  const {window,document,auth}=config??{};
  if(!window||!document||document.defaultView!==window||!auth)throw new TypeError('Dedicated formal UI host required');
  if(documents.has(document)||authInstances.has(auth))throw new Error('Formal account UI already owned');
  const host=createProductionAccountHostV1(config);
  // No endpoint is inferred from legacy configuration. Only an explicitly
  // supplied candidate connection can opt in; the default remains disabled.
  const messaging=config.messaging;
  const mountMessaging=messaging?.enabled===true&&messaging.candidateOnly===true?options=>mountFormalMessagingHostV1({...options,auth,sdk:host.sdk,roomId:host.roomId,projectId:config.projectId,logoutGuard:host.logoutGuard,messaging}):undefined;
  // The existing UI creates DOM controls and owns a session. A document is
  // single-use even after disposal; replace it rather than stacking controls.
  documents.add(document);authInstances.add(auth);
  let mounted;
  try{mounted=mountFormalAccountUi({...host,document,window,mountMessaging,enableTaskStartEdit:true,enableScheduleBatch:true,enableBusinessMemo:true,enableBoardConfig:true,enableTaskTemplates:true,enableTaskDuplicate:true,enableTaskBulk:true,enableTodoPromotion:true,enableTaskArchive:config.enableTaskArchive===true,enableTaskFavorites:config.enableTaskFavorites===true,enableLegacyFavoriteImport:config.enableLegacyFavoriteImport===true,enableTaskSort:config.enableTaskSort===true,enableTaskFilters:config.enableTaskFilters===true,enableFormalTheme:config.enableFormalTheme===true,enableTaskLayout:config.enableTaskLayout===true,enableScheduleDisplay:config.enableScheduleDisplay===true,enableTaskLinks:config.enableTaskLinks===true,enableTaskMerge:config.enableTaskMerge===true&&config.enableTaskLinks===true&&config.enableTaskArchive===true,enablePersonalReminders:config.enablePersonalReminders===true,enableTaskRecurrence:config.enableTaskRecurrence===true,enableTaskReservationView:config.enableTaskReservationView===true||config.enableTaskRecurrence===true});}
  catch(error){
    // A partially mounted UI must never be reused. Detach interactive/private
    // panels; keep this document and Auth instance reserved until reload.
    for(const id of ['privatePanel','authPanel','offlinePanel','verificationPanel'])document.getElementById(id)?.remove();
    const status=document.getElementById('status');if(status){status.textContent='認証画面を開始できませんでした。画面を再読み込みしてください。';status.dataset.level='error';}
    throw error;
  }
  let disposal;
  return Object.freeze({refresh:()=>mounted.refresh(),dispose(){
    if(!disposal)disposal=Promise.resolve().then(()=>mounted.dispose()).then(()=>{authInstances.delete(auth);});
    return disposal;
  }});
}
