// Trusted cloud adapters. The supplied Supabase client must be a server-only
// service-role client; never construct this adapter in a browser.
import {createCompanyBindingReader} from './messaging-authorization.mjs';
import {randomUUID} from 'node:crypto';
import {inspectMessagingAttachment} from './messaging-attachment-recovery.mjs';
import {createMessagingAttachmentUploadService} from './messaging-attachment-upload.mjs';
import {createMessagingAttachmentAccessService} from './messaging-attachment-access.mjs';
import {MESSAGING_ATTACHMENT_MAX_BYTES} from './messaging-attachment-content.mjs';
const bucket='workboard-attachments-v1',table='workboard_attachments_v1';
const columns='attachment_id,room_id,conversation_id,uploader_id,membership_joined_at,request_id,request_slot,filename,mime,declared_bytes,state,expires_at,actual_bytes,sha256,message_id';
const unavailable=()=>({status:'unavailable'});
// 台帳と非公開の保存場所への読み書き。メッセージの添付と、タスク・文書の添付（board-files-runtime.mjs）で共用する。
export function createFirebaseSupabaseAttachmentStore({supabase}={}){
  if(typeof supabase?.rpc!=='function'||typeof supabase?.from!=='function'||typeof supabase?.storage?.from!=='function')throw new TypeError('Trusted cloud attachment adapters required');
  const scope=target=>({p_room_id:target.roomId,p_conversation_id:target.conversationId,p_uploader_id:target.uploaderId,p_joined_at:target.joinedAt,p_request_id:target.requestId,p_slot:target.slot});
  // 会話は企業のルームにだけあるので、メッセージの添付では企業の番号は roomId と同じ。
  const companyOf=({company,roomId})=>company??roomId;
  async function rpc(name,args){const {data,error}=await supabase.rpc(name,args);return error||!data||typeof data.status!=='string'?unavailable():data;}
  return Object.freeze({
    rpc,
    async readLedger(attachmentId){
      const {data,error}=await supabase.from(table).select(columns).eq('attachment_id',attachmentId).maybeSingle();
      if(error)throw new Error('Attachment ledger unavailable');if(!data)return null;
      return {attachmentId:data.attachment_id,roomId:data.room_id,conversationId:data.conversation_id,uploaderId:data.uploader_id,joinedAt:data.membership_joined_at,requestId:data.request_id,slot:data.request_slot,filename:data.filename,mime:data.mime,declaredBytes:data.declared_bytes,state:data.state,expiresAt:Date.parse(data.expires_at),actualBytes:data.actual_bytes,sha256:data.sha256,messageId:data.message_id};
    },
    async readObject(attachmentId){
      const {data,error}=await supabase.storage.from(bucket).download(attachmentId);
      if(error||!Number.isSafeInteger(data?.size)||data.size<1||data.size>MESSAGING_ATTACHMENT_MAX_BYTES||typeof data.arrayBuffer!=='function')return null;
      const bytes=new Uint8Array(await data.arrayBuffer());return bytes.byteLength===data.size?bytes:null;
    },
    async putObject(attachmentId,bytes,mime){
      const {data,error}=await supabase.storage.from(bucket).upload(attachmentId,bytes,{upsert:false,contentType:mime,cacheControl:'0'});
      return !error&&data?.path===attachmentId?{status:'stored'}:unavailable();
    },
    // 無いものを消しても失敗にならないので、途中で切れたときにやり直せる。
    async removeObject(attachmentId){
      const {error}=await supabase.storage.from(bucket).remove([attachmentId]);
      return error?unavailable():{status:'removed'};
    },
    reserve:target=>rpc('workboard_reserve_attachment_v2',{p_company:companyOf(target),...scope(target),p_filename:target.filename,p_mime:target.mime,p_bytes:target.declaredBytes}),
    finalize:target=>rpc('workboard_finalize_attachment_v1',{p_attachment_id:target.attachmentId,...scope(target),p_actual_bytes:target.actualBytes,p_sha256:target.sha256}),
    readUsage:({company,roomId,conversationId,personId,joinedAt})=>rpc('workboard_attachment_usage_v2',{p_company:companyOf({company,roomId}),p_room_id:roomId,p_conversation_id:conversationId,p_person_id:personId,p_joined_at:joinedAt}),
    reserveDownload:({bytes})=>rpc('workboard_reserve_attachment_download_v1',{p_bytes:bytes})
  });
}
export function createFirebaseSupabaseAttachmentUploadService({auth,database,supabase,clock}={}){
  if(typeof auth?.verifyIdToken!=='function'||typeof database?.ref!=='function')throw new TypeError('Trusted cloud attachment adapters required');
  const {rpc,readLedger,readObject,putObject,reserve,finalize,readUsage,reserveDownload}=createFirebaseSupabaseAttachmentStore({supabase});
  const read=async path=>(await database.ref(path).get()).val();
  const common={
    verifyToken:token=>auth.verifyIdToken(token,true),
    readBinding:createCompanyBindingReader(database),
    readControl:({roomId,conversationId})=>read('messagingV1/'+roomId+'/control/'+conversationId)};
  const upload=createMessagingAttachmentUploadService({clock,...common,readLedger,readObject,putObject,reserve,finalize});
  const readMessage=({roomId,conversationId,messageId})=>read('messagingV1/'+roomId+'/messages/'+conversationId+'/'+messageId);
  const access=createMessagingAttachmentAccessService({...common,readLedger,readObject,readMessage,
    readUsage,reserveDownload,
    claimBatch:({roomId,conversationId,personId,joinedAt,requestId,messageId,attachmentIds})=>rpc('workboard_claim_attachments_v1',{p_room_id:roomId,p_conversation_id:conversationId,p_uploader_id:personId,p_joined_at:joinedAt,p_request_id:requestId,p_message_id:messageId,p_attachment_ids:attachmentIds})
  });
  async function acquireSend({roomId,conversationId,messageId}){
    const args={p_room_id:roomId,p_conversation_id:conversationId,p_message_id:messageId,p_lease_id:randomUUID()};
    const result=await rpc('workboard_acquire_attachment_send_v1',args);
    return result.status==='ok'?{status:'ok',release:()=>rpc('workboard_release_attachment_send_v1',args)}:unavailable();
  }
  async function readFence({roomId,conversationId,messageId}){
    const {data,error}=await supabase.from('workboard_attachment_send_fences_v1').select('kind').eq('room_id',roomId).eq('conversation_id',conversationId).eq('message_id',messageId).maybeSingle();
    if(error)throw Error('Attachment fence unavailable');
    return data;
  }
  return Object.freeze({...upload,...access,acquireSend,inspect:target=>inspectMessagingAttachment(target,{readLedger,readMessage,readObject,readFence})});
}
