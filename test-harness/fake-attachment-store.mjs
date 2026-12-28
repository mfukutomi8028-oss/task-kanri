// Supabaseの代わり。台帳と保存場所の決まりだけを、記憶の中でまねる。サーバー側の検査と、画面の通しの検査で使う。
// 本物のSQLは messaging-postgres-regression.sh が確かめる。
import assert from 'node:assert/strict';
const clone=value=>value===undefined?undefined:structuredClone(value);
export function createFakeAttachmentStore(){
  const rows=new Map(),objects=new Map();
  const state={budget:{status:'ok'},downloads:0,failAttach:0,failRemove:0,refuse:'',afterPut:null,uploaders:[],used:30};
  const rpc={
    workboard_reserve_messaging_request_v2:args=>{assert.ok(args.p_units>=1);return state.budget;},
    workboard_reserve_attachment_download_v1:()=>{state.downloads++;return {status:'ok'};},
    workboard_reserve_attachment_v1(args){
      assert.equal(args.p_conversation_id,'board_files');if(state.refuse)return {status:state.refuse};state.uploaders.push(args.p_uploader_id);
      const found=[...rows.values()].find(row=>row.room_id===args.p_room_id&&row.uploader_id===args.p_uploader_id&&row.request_id===args.p_request_id);
      if(found)return ['deleting','deleted'].includes(found.state)||found.filename!==args.p_filename?{status:'conflict'}:{status:'ok',attachmentId:found.attachment_id};
      const id=`00000000-0000-4000-8000-${String(rows.size+1).padStart(12,'0')}`;
      rows.set(id,{attachment_id:id,room_id:args.p_room_id,conversation_id:args.p_conversation_id,uploader_id:args.p_uploader_id,membership_joined_at:args.p_joined_at,request_id:args.p_request_id,request_slot:0,filename:args.p_filename,mime:args.p_mime,declared_bytes:args.p_bytes,state:'reserved',expires_at:new Date(Date.now()+60000).toISOString(),actual_bytes:null,sha256:null,message_id:null});
      return {status:'ok',attachmentId:id};
    },
    workboard_finalize_attachment_v1(args){Object.assign(rows.get(args.p_attachment_id),{state:'ready',actual_bytes:args.p_actual_bytes,sha256:args.p_sha256});return {status:'ok'};},
    workboard_attach_board_file_v1(args){if(state.failAttach-->0)return {status:'unavailable'};const row=rows.get(args.p_attachment_id);if(row.state==='attached')return {status:row.message_id==='board:'+args.p_target?'ok':'conflict'};Object.assign(row,{state:'attached',message_id:'board:'+args.p_target});return {status:'ok'};},
    workboard_remove_board_file_v1(args){const row=rows.get(args.p_attachment_id);if(row.room_id!==args.p_room_id)return {status:'missing'};if(args.p_stage==='start')row.state='deleting';else{if(objects.has(args.p_attachment_id))return {status:'object-present'};row.state='deleted';}return {status:'ok'};},
    workboard_attachment_usage_v1:()=>({status:'ok',globalBytes:state.used,personBytes:9,conversationBytes:20,dailyBytes:10,limitBytes:800000000,warnBytes:600000000,cleanupBytes:720000000,dailyLimitBytes:20000000})
  };
  const supabase={rpc:async(name,args)=>({data:rpc[name](args),error:null}),from:()=>({select:()=>({eq:(_field,id)=>({maybeSingle:async()=>({data:clone(rows.get(id))??null,error:null})})})}),
    storage:{from:()=>({upload:async(id,value,options)=>{assert.equal(options.upsert,false);if(objects.has(id))return {error:Error('exists')};objects.set(id,value.slice());state.afterPut?.();return {data:{path:id}};},download:async id=>objects.has(id)?{data:new Blob([objects.get(id)])}:{error:Error('missing')},remove:async([id])=>{if(state.failRemove-->0)return {error:Error('remove')};objects.delete(id);return {data:[]};}})}};
  return {supabase,rows,objects,state};
}
