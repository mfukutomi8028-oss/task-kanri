// Offline operator audit only. Never downloads, restores, changes permissions,
// or prints identifiers, paths or message text. Input must be protected local
// exports taken from the same quiescent source and independently inventoried.
import {createHash} from 'node:crypto';
import {constants,lstatSync,openSync,fstatSync,readSync,closeSync,readdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.getPrototypeOf(v)===Object.prototype;
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v);
const person=v=>typeof v==='string'&&/^p_[0-9a-f]{32}$/.test(v);
const conversation=v=>typeof v==='string'&&/^(self_p_[0-9a-f]{32}|dm_p_[0-9a-f]{32}_p_[0-9a-f]{32}|group_g_[0-9a-f]{32})$/.test(v);
const message=v=>typeof v==='string'&&/^msg_p_[0-9a-f]{32}_q_[0-9a-f]{32}$/.test(v);
const room=v=>typeof v==='string'&&v.length>0&&v.length<=60&&v.trim()===v&&!/[.#$/\[\]\u0000-\u001f\u007f]/.test(v)&&!['constructor','prototype','__proto__'].includes(v);
const digest=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
const states=new Set(['reserved','uploaded','ready','attached','deleting','deleted']);
const maxBytes=5000000,maxJsonBytes=64*1024*1024,maxRows=100000,maxMessages=500000;
const invalid=()=>({status:'invalid-input',productionReady:false});
const sameFile=(a,b)=>a.isFile()&&b.isFile()&&a.dev===b.dev&&a.ino===b.ino&&a.size===b.size&&a.mtimeMs===b.mtimeMs&&a.ctimeMs===b.ctimeMs;
function readBounded(path,limit){
  const before=lstatSync(path);
  if(!before.isFile()||before.size>limit)throw Error('invalid file');
  const fd=openSync(path,constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_NONBLOCK??0));
  try{
    const start=fstatSync(fd);if(!sameFile(before,start))throw Error('file changed');
    const data=Buffer.alloc(start.size);let offset=0;
    while(offset<data.length){const n=readSync(fd,data,offset,data.length-offset,offset);if(n===0)throw Error('file truncated');offset+=n;}
    if(!sameFile(start,fstatSync(fd))||!sameFile(start,lstatSync(path)))throw Error('file changed');
    return data;
  }finally{closeSync(fd);}
}
const readJson=path=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(readBounded(path,maxJsonBytes)));
function validMetadata(row){
  if(!record(row)||!uuid(row.attachment_id)||!room(row.room_id)||!conversation(row.conversation_id)||!person(row.uploader_id)||!states.has(row.state)||!Number.isSafeInteger(row.declared_bytes)||row.declared_bytes<1||row.declared_bytes>maxBytes||!(row.actual_bytes===null||Number.isSafeInteger(row.actual_bytes)&&row.actual_bytes>=1&&row.actual_bytes<=row.declared_bytes)||!(row.sha256===null||digest(row.sha256))||!(row.message_id===null||message(row.message_id)))return false;
  if(['ready','attached'].includes(row.state)&&(row.actual_bytes!==row.declared_bytes||!digest(row.sha256)))return false;
  return row.state!=='attached'||message(row.message_id);
}
export function verifyAttachmentBackupV1({metadataPath,messagingPath,objectsDir}={}){
  try{
    const metadata=readJson(metadataPath),messaging=readJson(messagingPath);
    if(!Array.isArray(metadata)||metadata.length>maxRows||!record(messaging)||!lstatSync(objectsDir).isDirectory())return invalid();
    const byId=new Map();
    for(const row of metadata){if(!validMetadata(row)||byId.has(row.attachment_id))return invalid();byId.set(row.attachment_id,row);}
    const counts={metadata:metadata.length,objects:0,references:0,messages:0};
    const issues={missingObjects:0,corruptObjects:0,invalidObjects:0,unexpectedObjects:0,deletedObjects:0,referenceConflicts:0,unlinkedAttached:0,pendingStates:0};
    const referenced=new Set();
    for(const [roomId,scope] of Object.entries(messaging)){
      if(!room(roomId)||!record(scope)||Object.hasOwn(scope,'messages')&&!record(scope.messages))return invalid();
      for(const [conversationId,rows] of Object.entries(scope.messages??{})){
        if(!conversation(conversationId)||!record(rows))return invalid();
        for(const [messageId,row] of Object.entries(rows)){
          if(++counts.messages>maxMessages||!message(messageId)||!record(row)||row.id!==messageId||!person(row.senderId)||!messageId.startsWith('msg_'+row.senderId+'_'))return invalid();
          if(row.deletedAt!=null){if(!Number.isSafeInteger(row.deletedAt)||row.deletedAt<0)return invalid();continue;}
          const ids=row.attachmentIds??[];
          if(!Array.isArray(ids)||ids.length>5||ids.some(id=>!uuid(id))||new Set(ids).size!==ids.length)return invalid();
          for(const id of ids){
            counts.references++;
            const attachment=byId.get(id);
            if(referenced.has(id)||!attachment||attachment.state!=='attached'||attachment.room_id!==roomId||attachment.conversation_id!==conversationId||attachment.uploader_id!==row.senderId||attachment.message_id!==messageId)issues.referenceConflicts++;
            referenced.add(id);
          }
        }
      }
    }
    const names=readdirSync(objectsDir);
    if(names.length>maxRows)return invalid();
    const present=new Set(names);
    counts.objects=names.length;
    for(const id of names){
      if(!uuid(id)||!byId.has(id)){issues.unexpectedObjects++;continue;}
      const row=byId.get(id);
      if(row.state==='deleted')issues.deletedObjects++;
      let data;
      try{data=readBounded(join(objectsDir,id),maxBytes);}catch{issues.invalidObjects++;continue;}
      if(row.actual_bytes!==null&&data.length!==row.actual_bytes||row.sha256!==null&&createHash('sha256').update(data).digest('hex')!==row.sha256)issues.corruptObjects++;
    }
    for(const row of metadata){
      if(['ready','attached'].includes(row.state)&&!present.has(row.attachment_id))issues.missingObjects++;
      if(row.state==='attached'&&!referenced.has(row.attachment_id))issues.unlinkedAttached++;
      // Unsettled uploads/claims/deletions require operator reconciliation;
      // never infer that a missing object should be removed or recreated.
      if(row.state!=='attached'&&row.state!=='deleted')issues.pendingStates++;
    }
    return {status:Object.values(issues).some(n=>n>0)?'review-required':'verified-files',productionReady:false,counts,issues};
  }catch{return invalid();}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const args=process.argv.slice(2);
  const result=args.length===3?verifyAttachmentBackupV1({metadataPath:args[0],messagingPath:args[1],objectsDir:args[2]}):invalid();
  process.stdout.write(JSON.stringify(result)+'\n');
  process.exitCode=result.status==='verified-files'?0:result.status==='review-required'?2:1;
}
