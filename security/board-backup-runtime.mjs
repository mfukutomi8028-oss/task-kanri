// 自動の控えの、取る・置く・読む・消すの実際の処理。取り方の決まりは board-backup-job.mjs。
import '../backup-core.js';
import {Buffer} from 'node:buffer';
import {createHash} from 'node:crypto';
import {createBackupJob} from './board-backup-job.mjs';
const TABLE='workboard_backups_v1',BUCKET='workboard-backups-v1',RAW_MAX=60000000,AT_ONCE=100;
// 場所の番号には日本語も入る。保存場所の名前は英数字に直し、後から元の番号へ戻せる形にする。
export const pathOf=(day,kind,place)=>`${day}/${kind}.${Buffer.from(place,'utf8').toString('base64url')}.json.gz`;

export function createBackupAdapters({supabase,read,open,clock=Date.now}={}){
  if(typeof supabase?.from!=='function'||typeof supabase?.storage?.from!=='function'||typeof read!=='function'||typeof open!=='function')throw new TypeError('Trusted backup adapters required');
  const must=({data,error})=>{if(error)throw Object.assign(new Error('Backup storage unavailable'),{code:'storage'});return data;};
  const bucket=()=>supabase.storage.from(BUCKET),names=async path=>Object.keys(await (await open(`${path}.json?shallow=true`)).json()||{});
  const SOURCES={room:'roomsV2/',messages:'messagingV1/',branch:''};
  // 中身を組み立て直さず、届いた順に縮める。大きな場所でも、サーバーの計算時間を使い切らない。
  async function copy(day,{kind,place,company}){
    const response=await open(`${SOURCES[kind]}${encodeURIComponent(place)}.json`),hash=createHash('sha256'),parts=[];
    let raw=0;
    const count=new TransformStream({transform(chunk,controller){raw+=chunk.byteLength;if(raw>RAW_MAX)throw Object.assign(new Error('Too large'),{code:'too-large'});controller.enqueue(chunk);}});
    for await(const chunk of response.body.pipeThrough(count).pipeThrough(new CompressionStream('gzip'))){parts.push(chunk);hash.update(chunk);}
    if(!raw)throw Object.assign(new Error('Empty body'),{code:'empty'});
    const sha256=hash.digest('hex'),path=pathOf(day,kind,place),body=new Blob(parts,{type:'application/gzip'});
    must(await bucket().upload(path,body,{contentType:'application/gzip',upsert:true}));
    // 置いたものを読み直し、同じ中身であることを確かめてから台帳に載せる。
    const stored=createHash('sha256').update(new Uint8Array(await must(await bucket().download(path)).arrayBuffer())).digest('hex');
    if(stored!==sha256)throw Object.assign(new Error('Stored body differs'),{code:'differs'});
    must(await supabase.from(TABLE).upsert({day,kind,place,company,path,raw_bytes:raw,bytes:body.size,sha256,made_at:new Date(clock()).toISOString()},{onConflict:'day,kind,place'}));
    return raw;
  }
  const FIELDS='day,kind,place,company,path,bytes,made_at';
  async function removeBackups(rows){
    for(let at=0;at<rows.length;at+=AT_ONCE){
      const part=rows.slice(at,at+AT_ONCE).map(row=>row.path);
      must(await bucket().remove(part));
      must(await supabase.from(TABLE).delete().in('path',part));
    }
  }
  const job=createBackupJob({clock,copy,removeBackups,
    listBranches:()=>names(''),listRooms:()=>names('roomsV2'),listMessages:()=>names('messagingV1'),
    companyOf:async place=>{const origin=/^[dp]-/.test(place)?await read(`roomsV2/${place}/access/origin`):null;return origin?.company||origin?.from||place;},
    listBackups:async day=>{const query=supabase.from(TABLE).select(FIELDS);return must(await (day?query.eq('day',day):query).order('day',{ascending:false}))||[];}
  });
  return Object.freeze({job,
    /** 1つの企業の、場所の控えの一覧。新しい日から並べる。 */
    listRoomBackups:async company=>must(await supabase.from(TABLE).select(FIELDS).eq('company',company).eq('kind','room').order('day',{ascending:false}))||[],
    /** 1つの控えを、画面の「控えを保存」と同じ形にして返す。会話や個人の記録など、画面で戻せない分は渡さない。access は渡してよいかの確認に使う。 */
    async openRoomBackup({path,made_at},name){
      const text=await new Response(must(await bucket().download(path)).stream().pipeThrough(new DecompressionStream('gzip'))).text(),room=JSON.parse(text);
      return {access:room?.access,file:await globalThis.WorkBoardBackupCore.make(room||{},{name,by:'自動の控え',now:Date.parse(made_at)})};
    },
    async forgetCompany(company){await removeBackups(must(await supabase.from(TABLE).select(FIELDS).eq('company',company))||[]);}
  });
}
