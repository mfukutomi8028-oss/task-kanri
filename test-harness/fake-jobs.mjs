// 定期の作業の記録（workboard-ops-v1.sql）の代わり。お知らせと管理者ボードの検査で共用する。
export function createFakeJobs(clock=Date.now){
  const rows=[],find=job=>{let row=rows.find(item=>item.job===job);if(!row)rows.push(row={job,slot:0,finished_at:null,ok_at:null,note:''});return row;};
  return {rows,rpc:{
    workboard_job_begin_v1({p_job,p_slot}){const row=find(p_job);if(row.slot>=p_slot)return false;row.slot=p_slot;return true;},
    workboard_job_end_v1({p_job,p_ok,p_note}){const row=find(p_job),at=new Date(clock()).toISOString();Object.assign(row,{finished_at:at,note:p_note},p_ok?{ok_at:at}:{});return null;}
  }};
}
