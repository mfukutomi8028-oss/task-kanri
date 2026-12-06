// Trusted server-only proof of ownership; a display label or imported UID is
// never enough. The caller must supply the current room snapshot and verified UID.
import {createHash} from 'node:crypto';
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const record=v=>v!==null&&typeof v==='object'&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
const own=(v,k)=>record(v)&&Object.hasOwn(v,k);
const safe=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(v)&&!['constructor','prototype','__proto__'].includes(v);
export function verifiedTaskCommentOwnerV1(room,{uid,roomId,taskKey,comment}={}){
  try{
    if(!safe(uid)||!safe(roomId)||typeof taskKey!=='string'||!taskKey||!record(comment)||comment.authorUid!==uid||typeof comment.id!=='string'||!/^taskComment_[a-f0-9]{64}$/.test(comment.id))return false;
    const tasks=room?.shared?.tasks,all=room?.operations?.taskEdits;
    if(!own(tasks,taskKey)||!own(all,uid)||!record(all[uid]))return false;
    const row=tasks[taskKey];
    if(!record(row)||!Number.isSafeInteger(row.revision)||!Array.isArray(row.comments)||!Array.isArray(row.history))return false;
    const matches=row.comments.filter(c=>c?.id===comment.id);
    if(matches.length!==1||!record(matches[0]))return false;
    const saved=matches[0];
    for(const field of ['id','authorUid','author','text','type','createdAt','replyTo'])if(saved[field]!==comment[field])return false;
    if(typeof saved.text!=='string'||typeof saved.type!=='string'||typeof saved.author!=='string'||!Number.isSafeInteger(saved.createdAt)||saved.createdAt<=0)return false;
    const reply=Object.hasOwn(saved,'replyTo');
    if(reply&&(typeof saved.replyTo!=='string'||!saved.replyTo||!row.comments.slice(0,row.comments.indexOf(saved)).some(c=>c?.id===saved.replyTo)))return false;
    for(const [op,receipt] of Object.entries(all[uid])){
      if(!safe(op)||!record(receipt)||Reflect.ownKeys(receipt).length!==5||receipt.taskKey!==taskKey||receipt.authorUid!==uid||!Number.isSafeInteger(receipt.revision)||receipt.revision<1||receipt.revision>row.revision||receipt.committedAt!==saved.createdAt)continue;
      const seed=[roomId,uid,taskKey,op];
      if(saved.id!=='taskComment_'+hash(seed))continue;
      const digest=hash(['task-activity-v1',roomId,uid,taskKey,receipt.revision-1,reply?'comment-reply':'comment-add',saved.type,saved.text.trim(),...(reply?[saved.replyTo]:[])]);
      if(receipt.digest!==digest)return false;
      const events=row.history.filter(e=>e?.id==='taskActivity_'+hash(seed));
      return events.length===1&&events[0].author===saved.author&&events[0].createdAt===saved.createdAt&&events[0].text===saved.type+(reply?'で返信しました。':'を追加しました。');
    }
    return false;
  }catch{return false;}
}
