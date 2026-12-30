// 管理者ボードのサーバー側で使う、Supabaseの代わり。サーバー側の検査と、画面の通しの検査で使う。
// 本物のSQLは messaging-postgres-regression.sh が確かめる。
import {createFakeJobs} from './fake-jobs.mjs';
export function createFakeSiteStore({clock=Date.now}={}){
  const jobs=createFakeJobs(clock),blobs=new Map();
  const tables={workboard_jobs_v1:jobs.rows,workboard_backups_v1:[],workboard_site_usage_v1:[],workboard_site_billing_v1:[],workboard_attachments_v1:[],workboard_push_devices_v1:[],workboard_site_incidents_v1:[],workboard_company_request_usage_v1:[]},stored=new Set(),forgotten=[],state={budget:{status:'ok'},size:{database:21000000,files:3000000},broken:''};
  const KEYS={workboard_site_usage_v1:['day'],workboard_site_billing_v1:['month','company_id'],workboard_site_incidents_v1:['id'],workboard_backups_v1:['day','kind','place']};
  const done=data=>({data:structuredClone(data),error:null});
  const rpc=async(name,args)=>{
    if(state.broken===name)return {data:null,error:{message:'broken'}};
    if(jobs.rpc[name])return done(jobs.rpc[name](args));
    if(name==='workboard_reserve_request_v3')return done(state.budget);
    if(name==='workboard_site_size_v1')return done(state.size);
    if(name==='workboard_site_forget_files_v1'){tables.workboard_attachments_v1=tables.workboard_attachments_v1.filter(row=>!args.p_ids.includes(row.attachment_id));return done({status:'ok'});}
    if(name!=='workboard_site_forget_rooms_v1')throw new Error('Unexpected rpc '+name);
    forgotten.push(...args.p_rooms);tables.workboard_attachments_v1=tables.workboard_attachments_v1.filter(row=>!args.p_rooms.includes(row.room_id));
    return done({status:'ok'});
  };
  function from(table){
    let rows=[...tables[table]],single=false,erase=false;
    const chain={select:()=>chain,delete(){erase=true;return chain;},eq(field,value){rows=rows.filter(row=>row[field]===value);return chain;},in(field,values){rows=rows.filter(row=>values.includes(row[field]));return chain;},gte(field,value){rows=rows.filter(row=>row[field]>=value);return chain;},
      order(field,{ascending=true}={}){rows.sort((a,b)=>(a[field]<b[field]?-1:a[field]>b[field]?1:0)*(ascending?1:-1));return chain;},limit(count){rows=rows.slice(0,count);return chain;},maybeSingle(){single=true;return chain;},
      async upsert(value){for(const row of [value].flat()){const same=item=>KEYS[table].every(field=>item[field]===row[field]);tables[table]=[...tables[table].filter(item=>!same(item)),structuredClone(row)];}return done(null);},
      then:(resolve,reject)=>{if(erase)tables[table]=tables[table].filter(row=>!rows.includes(row));return Promise.resolve(done(single?rows[0]??null:rows)).then(resolve,reject);}};
    return chain;
  }
  // 添付は番号だけ、控えは中身まで持つ。
  const storage={from:name=>name==='workboard-backups-v1'?{
    upload:async(path,body)=>{if(state.broken==='upload')return {data:null,error:{message:'broken'}};blobs.set(path,body);return done({path});},
    download:async path=>blobs.has(path)?{data:blobs.get(path),error:null}:{data:null,error:{message:'missing'}},
    remove:async paths=>{for(const path of paths)blobs.delete(path);return done(paths);}
  }:{remove:async ids=>{for(const id of ids)stored.delete(id);return done(ids);}}};
  return {blobs,supabase:{rpc,from,storage},tables,stored,forgotten,state};
}
