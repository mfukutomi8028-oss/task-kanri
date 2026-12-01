// Convert an authorized source message into an unsaved task or schedule draft.
import {isConversationId,isPersonId,projectMessagingMessage} from './workspace-messaging-core.js';
import {inlineBodyPreview} from './workspace-messaging-inline-refs.js';
export function prepareBusinessDraftFromMessage(message,{kind,context,canRead}={}){
  if(!['task','schedule'].includes(kind)||canRead!==true||!context||!isConversationId(context.conversationId)||!isPersonId(context.personId))return null;
  try{
    const item=projectMessagingMessage(message,context);if(item.deletedAt!=null)return null;
    const preview=inlineBodyPreview(item.body,item.refs);
    if(!preview.trim())return null;
    const title=Array.from(preview.split(/\r?\n/).find(s=>s.trim()).trim()).slice(0,80).join('');
    const source={roomId:context.roomId,conversationId:context.conversationId,messageId:item.id};
    const excerpt=Array.from(preview).slice(0,500).join('');
    return kind==='task'?{kind,title,description:excerpt,source}:{kind,title,memo:excerpt,source};
  }catch(_){return null;}
}
