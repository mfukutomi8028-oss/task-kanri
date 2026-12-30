// 閉じていても届くお知らせの、Supabaseの代わり。サーバー側の検査と、画面の通しの検査で使う。
// 本物のSQLは messaging-postgres-regression.sh が確かめる。
import {createFakeJobs} from './fake-jobs.mjs';
export function createFakePushStore({clock=Date.now}={}){
  const work=createFakeJobs(clock);
  const devices=[],jobs=new Map(),sent=new Set(),state={budget:{status:'ok'},keys:null,keyWrites:0};
  const done=data=>({data:structuredClone(data),error:null});
  const rpc={
    ...work.rpc,
    workboard_reserve_messaging_request_v2:()=>state.budget,
    workboard_push_save_device_v1(args){
      const row={room_id:args.p_room_id,device_id:args.p_device_id,uid:args.p_uid,endpoint:args.p_endpoint,p256dh:args.p_p256dh,auth:args.p_auth,tz_offset:args.p_tz_offset};
      if(devices.filter(item=>item.room_id===row.room_id&&item.uid===row.uid&&item.device_id!==row.device_id).length>=10)return {status:'limit'};
      const at=devices.findIndex(item=>item.room_id===row.room_id&&item.device_id===row.device_id);
      if(at<0)devices.push(row);else devices[at]=row;
      return {status:'ok'};
    },
    workboard_push_sync_jobs_v1(args){
      for(const item of args.p_items)if(item.sendAt>=clock()&&item.sendAt<=clock()+40*86400000)jobs.set(`${args.p_room_id}/${item.id}`,{room_id:args.p_room_id,item_id:item.id,start_at:item.startAt,sendAt:item.sendAt});
      return {status:'ok'};
    },
    workboard_push_claim_jobs_v1(){
      const due=[...jobs].filter(([,job])=>job.sendAt<=clock());due.forEach(([key])=>jobs.delete(key));
      return due.map(([,job])=>job).filter(job=>job.sendAt>clock()-600000);
    },
    workboard_push_mark_v1(args){const key=[args.p_room_id,args.p_uid,args.p_event_key].join('/');if(sent.has(key))return {status:'sent'};sent.add(key);return {status:'ok'};}
  };
  function query(table){
    const filters=[];let removing=false;
    const run=()=>{
      if(table==='workboard_push_keys_v1')return state.keys;
      const hit=row=>filters.every(([field,value])=>row[field]===value),found=devices.filter(hit);
      if(removing)for(const row of found)devices.splice(devices.indexOf(row),1);
      return removing?null:found;
    };
    const chain={select:()=>chain,order:()=>chain,delete(){removing=true;return chain;},eq(field,value){filters.push([field,value]);return chain;},maybeSingle:async()=>done(run()),
      upsert:async row=>{state.keyWrites++;state.keys??=structuredClone(row);return done(null);},then:(resolve,reject)=>Promise.resolve(done(run())).then(resolve,reject)};
    return chain;
  }
  return {supabase:{rpc:async(name,args)=>done(rpc[name](args)),from:query},devices,jobs,sent,state,work:work.rows};
}
