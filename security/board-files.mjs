// タスクと文書への添付。だれが、どのボードの、どのファイルを扱えるかをここで決める。
// 台帳・保存場所・上限はメッセージの添付と共用し、宛先を 'board_files' にして分ける。
// 一覧（roomsV2/{board}/files）はサーバーだけが書き、ブラウザは読むだけにする。
// ファイルへのリンクは発行しない。開くたびに、ログインとボードの権限を確かめて中身を渡す。
import {isMessagingAttachmentId} from '../workspace-messaging-core.js';
import {board,createBoardGate,exact,fail,key,readBoardAction,readBoardActor,record,sha,token} from './board-access.mjs';
import {inspectMessagingAttachment,readMessagingAttachmentBody,MESSAGING_ATTACHMENT_MAX_BYTES} from './messaging-attachment-content.mjs';

export const BOARD_FILES_SCOPE='board_files';
const KINDS=Object.freeze({task:{prefix:'t_',source:(board,id)=>`roomsV2/${board}/shared/tasks/${id}/title`},document:{prefix:'d_',source:(board,id)=>`roomsV2/${board}/documents/index/${id}/title`}});
const requestId=v=>typeof v==='string'&&/^q_[0-9a-f]{32}$/.test(v);
const target=v=>Object.hasOwn(KINDS,v.kind)&&key(v.target,120);
export const boardFilePath=(room,kind,id)=>`roomsV2/${room}/files/${KINDS[kind].prefix}${id}`;

/**
 * Trusted adapters only. `read`/`write` are Admin database handles, so every
 * path below is built from validated keys and never from raw input.
 */
export function createBoardFilesService({verifyToken,read,write,reserve,readLedger,putObject,readObject,removeObject,finalize,attach,remove,readUsage,reserveRequest,reserveDownload,clock=Date.now}={}){
  if([verifyToken,read,write,reserve,readLedger,putObject,readObject,removeObject,finalize,attach,remove,readUsage,reserveRequest,reserveDownload,clock].some(fn=>typeof fn!=='function'))throw new TypeError('Trusted board file adapters required');
  const authorize=(value,room)=>readBoardActor({verifyToken,read},value,room);
  // 途中で権限が外れたり、別の人のログインに替わったりしたら、そこで止める。
  const still=async(actor,value,room,edit)=>{const now=await authorize(value,room);return now!==null&&now.uid===actor.uid&&now.personId===actor.personId&&(!edit||now.canEdit);};
  async function guard(request,units,edit,operation){
    if(!token(request.token)||!board(request.board))return fail('invalid');
    try{
      const actor=await authorize(request.token,request.board);
      if(!actor||edit&&!actor.canEdit)return fail('forbidden');
      const budget=await reserveRequest(units,actor.personId,actor.company);
      if(budget?.status!=='ok')return budget?.status==='limit'?{status:'limit',retryAfter:budget.retryAfter}:fail('unavailable');
      return await operation(actor);
    }catch(_){return fail('unavailable');}
  }
  const owned=(row,room)=>record(row)&&row.roomId===room&&row.conversationId===BOARD_FILES_SCOPE;

  async function upload(request){
    if(!exact(request,['token','board','kind','target','requestId','filename','mime','declaredBytes','body'])||!target(request)||!requestId(request.requestId)
      ||typeof request.filename!=='string'||typeof request.mime!=='string'||!Number.isSafeInteger(request.declaredBytes)||request.declaredBytes<1||request.declaredBytes>MESSAGING_ATTACHMENT_MAX_BYTES||typeof request.body?.getReader!=='function')return fail('invalid');
    return guard(request,64,true,async actor=>{
      const {board:room,kind,filename,mime,declaredBytes}=request;
      let bytes,content;
      try{bytes=await readMessagingAttachmentBody(request.body,declaredBytes);content=inspectMessagingAttachment({filename,mime,bytes});}catch(_){return fail('invalid');}
      if(await read(KINDS[kind].source(room,request.target))===null)return fail('missing');
      const scope={company:actor.company,roomId:room,conversationId:BOARD_FILES_SCOPE,uploaderId:actor.personId,joinedAt:0,requestId:request.requestId,slot:0};
      const reservation=await reserve({...scope,filename,mime,declaredBytes});
      if(reservation?.status!=='ok')return fail(['invalid','conflict','expired','storage-limit','daily-limit'].includes(reservation?.status)?reservation.status:'unavailable');
      const id=reservation.attachmentId;if(!isMessagingAttachmentId(id))return fail('unavailable');
      let row=await readLedger(id);
      if(!owned(row,room)||row.uploaderId!==actor.personId||row.requestId!==request.requestId)return fail('conflict');
      const same=()=>row.actualBytes===content.bytes&&row.sha256===content.sha256;
      if(row.state==='reserved'){
        if(!(row.expiresAt>clock()))return fail('expired');
        // 上書きはしない。前回の応答だけが届かなかったときは、保存済みの中身が同じかを確かめて続ける。
        let stored;try{stored=await putObject(id,bytes,mime);}catch(_){stored=fail('unavailable');}
        if(stored?.status!=='stored'){
          const prior=await readObject(id);
          if(!(prior instanceof Uint8Array))return fail('unavailable');
          if(sha(prior)!==content.sha256)return fail('conflict');
        }
        await finalize({...scope,attachmentId:id,actualBytes:content.bytes,sha256:content.sha256});
        row=await readLedger(id);
      }
      if(!owned(row,room)||!['ready','attached'].includes(row.state)||!same())return fail(row?.state==='reserved'?'unavailable':'conflict');
      if(!await still(actor,request.token,room,true))return fail('forbidden');
      const path=`${boardFilePath(room,kind,request.target)}/${id}`,existing=await read(path);
      const item=existing??{name:content.filename,mime:content.mime,bytes:content.bytes,at:clock(),uid:actor.uid,by:actor.name};
      // 一覧へ載せてから付け先を確定する。逆にすると、画面に出ないまま容量だけを使うファイルが残る。
      if(existing===null)await write({[path]:item});
      if((await attach({roomId:room,attachmentId:id,target:`${kind}:${request.target}`}))?.status!=='ok')return fail('unavailable');
      return {status:'ok',id,name:item.name,mime:item.mime,bytes:item.bytes,at:item.at,by:item.by};
    });
  }

  async function download(request){
    if(!exact(request,['token','board','kind','target','id'])||!target(request)||!isMessagingAttachmentId(request.id))return fail('invalid');
    return guard(request,64,false,async actor=>{
      const room=request.board,path=`${boardFilePath(room,request.kind,request.target)}/${request.id}`;
      const [item,row]=await Promise.all([read(path),readLedger(request.id)]);
      if(!record(item)||!owned(row,room)||!['ready','attached'].includes(row.state)||!Number.isSafeInteger(row.actualBytes))return fail('missing');
      const budget=await reserveDownload({bytes:row.actualBytes});
      if(budget?.status!=='ok')return fail(budget?.status==='limit'?'limit':'unavailable');
      const bytes=await readObject(request.id);
      if(!(bytes instanceof Uint8Array)||bytes.byteLength!==row.actualBytes||sha(bytes)!==row.sha256)return fail('unavailable');
      if(!await still(actor,request.token,room,false))return fail('forbidden');
      if(await read(path)===null)return fail('missing');
      return {status:'ok',filename:row.filename,mime:row.mime,bytes};
    });
  }

  async function removeFile(request){
    if(!exact(request,['token','board','kind','target','id'])||!target(request)||!isMessagingAttachmentId(request.id))return fail('invalid');
    return guard(request,24,true,async()=>{
      const room=request.board,path=`${boardFilePath(room,request.kind,request.target)}/${request.id}`;
      const [item,row]=await Promise.all([read(path),readLedger(request.id)]);
      if(item===null&&(!owned(row,room)||row.state==='deleted'))return {status:'ok'};
      if(item===null||!owned(row,room))return fail('conflict');
      const started=await remove({roomId:room,attachmentId:request.id,stage:'start'});
      if(started?.status!=='ok')return fail(started?.status==='conflict'?'conflict':'unavailable');
      if((await removeObject(request.id))?.status!=='removed')return fail('unavailable');
      if((await remove({roomId:room,attachmentId:request.id,stage:'finish'}))?.status!=='ok')return fail('unavailable');
      // 一覧から外すのは最後。途中で止まっても画面に残るので、もう一度消せる。
      await write({[path]:null});
      return {status:'ok'};
    });
  }

  async function usage(request){
    if(!exact(request,['token','board']))return fail('invalid');
    return guard(request,12,false,async actor=>{
      const value=await readUsage({company:actor.company,roomId:request.board,conversationId:BOARD_FILES_SCOPE,personId:actor.personId,joinedAt:0});
      const fields=['globalBytes','conversationBytes','dailyBytes','limitBytes','warnBytes','dailyLimitBytes'];
      if(value?.status!=='ok'||!fields.every(field=>Number.isSafeInteger(value[field])&&value[field]>=0))return fail('unavailable');
      return {status:'ok',usedBytes:value.globalBytes,boardBytes:value.conversationBytes,todayBytes:value.dailyBytes,limitBytes:value.limitBytes,warnBytes:value.warnBytes,dailyLimitBytes:value.dailyLimitBytes};
    });
  }
  return Object.freeze({upload,download,remove:removeFile,usage});
}

const MAX_JSON=4096;
const encodeName=v=>encodeURIComponent(v).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase());

/** HTTPの入口。許可した画面からの、ログイン済みの要求だけを受け付ける。 */
export function createBoardFilesHandler({allowedOrigins,service}={}){
  if([service?.upload,service?.download,service?.remove,service?.usage].some(fn=>typeof fn!=='function'))throw new TypeError('Board file service required');
  const gate=createBoardGate({allowedOrigins,requestHeaders:'Authorization, Content-Type, X-Workboard-Upload'});
  return async function handle(request){
    const {response,bearer,headers,json,reply}=gate(request);
    if(response)return response;
    try{
      if(request.headers.get('Content-Type')==='application/octet-stream'){
        const raw=request.headers.get('X-Workboard-Upload');
        if(!raw||raw.length>MAX_JSON||!request.body)return json(400,{status:'invalid'});
        let metadata;try{metadata=JSON.parse(decodeURIComponent(raw));}catch(_){return json(400,{status:'invalid'});}
        if(!record(metadata)||Object.hasOwn(metadata,'token')||Object.hasOwn(metadata,'body'))return json(400,{status:'invalid'});
        return reply(await service.upload({...metadata,token:bearer,body:request.body}));
      }
      const body=await readBoardAction(request,['download','remove','usage'],MAX_JSON);
      if(!body)return json(400,{status:'invalid'});
      const result=await service[body.action]({...body.payload,token:bearer});
      if(body.action!=='download'||result?.status!=='ok')return reply(result);
      const encoded=encodeName(result.filename);
      headers.set('Content-Type','application/octet-stream');headers.set('Content-Disposition',"attachment; filename=download; filename*=UTF-8''"+encoded);
      headers.set('Content-Length',String(result.bytes.byteLength));headers.set('X-Workboard-Filename',encoded);headers.set('X-Workboard-Mime',result.mime);
      headers.set('Access-Control-Expose-Headers','X-Workboard-Filename, X-Workboard-Mime, Content-Length');
      return new Response(result.bytes,{status:200,headers});
    }catch(_){return json(503,{status:'unavailable'});}
  };
}
