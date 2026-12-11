// Explicit candidate composition, not a public or default preview entry.
// The formal server, Rules and identity migration must be independently gated.
import {createFormalMessagingBoardBridgeV1} from '../../security/formal-messaging-board-bridge-v1.mjs';
import {createFormalMessagingConnectionV1} from '../../security/formal-messaging-browser-auth-v1.mjs';
import {resolveMessagingLaunchConfig} from '../../origin-messaging-launcher.js';
import {installOriginMessagingEntry} from '../../origin-messaging-entry.js';
import {mountCloudOriginMessaging} from '../../origin-messaging-live.js';

export function mountFormalMessagingHostV1({document,auth,sdk,roomId,projectId,logoutGuard,session,readScope,readProjection,focusRecord,messaging}={}){
  const config=resolveMessagingLaunchConfig(messaging);
  if(!config||messaging.candidateOnly!==true)throw new TypeError('Explicit formal messaging candidate configuration required');
  const root=document.getElementById('formalMessagingHost'),anchor=document.getElementById('formalMessagingAnchor'),back=document.getElementById('formalMessagingReturn'),notice=document.getElementById('formalMessagingNotice');
  if(!root||!anchor||!back||!notice||![anchor,back,notice].every(node=>root.contains(node)))throw new Error('Formal messaging markup unavailable');
  const bridge=createFormalMessagingBoardBridgeV1({readScope,readProjection,
    focusRecord(ref){if(focusRecord(ref)!==true)return false;back.hidden=false;return true;},
    onReturnInvalidated(){clearReturn();}
  });
  let connection,entry,disposed=false,returning=false,returnGeneration=0;
  const readConfig=()=>({enabled:true,...config});
  function clearReturn(){returnGeneration++;returning=false;back.hidden=true;back.disabled=false;notice.textContent='';}
  async function resume(){
    if(disposed||returning||back.hidden||!connection.auth.getScope())return;
    const scope=connection.auth.getScope(),ticket=++returnGeneration;returning=true;back.disabled=true;
    try{
      const restored=await entry.resume();
      if(disposed||ticket!==returnGeneration||connection.auth.getScope()!==scope)return;
      back.hidden=restored===true;
      if(!restored)notice.textContent='会話に戻れませんでした。メッセージを開き直してください。';
    }catch{if(!disposed&&ticket===returnGeneration&&connection.auth.getScope()===scope)notice.textContent='会話に戻れませんでした。';}
    finally{if(ticket===returnGeneration){returning=false;back.disabled=false;}}
  }
  try{
    connection=createFormalMessagingConnectionV1({auth,sdk,roomId,projectId,logoutGuard,session,databaseSdk:messaging.databaseSdk,board:bridge.board});
    entry=installOriginMessagingEntry({root,anchor,formalConnection:connection,readConfig,mountCloud:mountCloudOriginMessaging,
      cssUrl:new URL('../../origin-messaging.css',import.meta.url).href,warmOnStart:true,
      isActive:()=>!disposed,onNotification(kind){if(connection.auth.getScope())notice.textContent=kind==='invite'?'新しい招待があります。':'新着メッセージがあります。';}
    });
    if(!entry)throw new Error('Formal messaging entry unavailable');
    back.addEventListener('click',resume);root.hidden=false;
  }catch(error){disposed=true;try{entry?.dispose();}finally{connection?.dispose();bridge.dispose();clearReturn();root.hidden=true;}throw error;}
  return Object.freeze({
    publish(){if(!disposed)bridge.publish();},
    hasDrafts:()=>!disposed&&entry.hasDrafts(),
    purge(){if(disposed)return;bridge.purge();entry.purge();clearReturn();},
    dispose(){if(disposed)return;disposed=true;back.removeEventListener('click',resume);try{entry.dispose();}finally{bridge.dispose();clearReturn();root.hidden=true;}}
  });
}
