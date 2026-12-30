// 毎日の自動の控え。0時から6時（日本時間）の間に、場所ごとに1つずつ取って、非公開の保存場所へ置く。
// 途中で止まっても、次の呼び出しが残りから続ける。取る・置く・消すの実際の処理は board-backup-runtime.mjs が受け持つ。
const DAY=86400000,HOUR=3600000,JST=9*HOUR,MB=1000000;
export const NIGHT_END=6,DAYS=7,SUNDAYS=5,RUN_TIME=40000,RUN_BYTES=15*MB,STORED_MAX=150*MB,DAYS_MIN=3;
// 旧ログイン方式のころのデータ。もう書き込まれず、手元に控えがある。
const SKIPPED=new Set(['rooms','roomsV2','messagingV1']);
const dayOf=now=>new Date(now+JST).toISOString().slice(0,10);
const isPlace=value=>typeof value==='string'&&value.length>=1&&value.length<=60&&!/[.#$/\[\]\u0000-\u001f\u007f]/.test(value);

/** 残す日。直近7日と、日曜の分を5回。いちばん古いもので35日前になる。 */
export function keptDays(days,today){
  const age=day=>Math.round((Date.parse(today)-Date.parse(day))/DAY);
  return days.filter(day=>age(day)<DAYS||new Date(day).getUTCDay()===0&&age(day)<=SUNDAYS*7);
}
/** 量が上限を超えるとき、古い日から減らす。直近の3日は必ず残す。 */
export function daysWithin(totals,max=STORED_MAX){
  const days=[...totals.keys()].sort().reverse(),kept=[];
  let sum=0;
  for(const day of days){sum+=totals.get(day);if(kept.length>=DAYS_MIN&&sum>max)break;kept.push(day);}
  return kept;
}

export function createBackupJob({clock=Date.now,listBranches,listRooms,listMessages,companyOf,copy,listBackups,removeBackups}={}){
  if([clock,listBranches,listRooms,listMessages,companyOf,copy,listBackups,removeBackups].some(fn=>typeof fn!=='function'))throw new TypeError('Trusted backup adapters required');
  async function units(){
    const [branches,rooms,messages]=await Promise.all([listBranches(),listRooms(),listMessages()]);
    return [...branches.filter(name=>!SKIPPED.has(name)).map(place=>({kind:'branch',place})),...rooms.map(place=>({kind:'room',place})),...messages.map(place=>({kind:'messages',place}))].filter(unit=>isPlace(unit.place));
  }
  async function prune(today){
    const rows=await listBackups(),totals=new Map();
    for(const row of rows)totals.set(row.day,(totals.get(row.day)||0)+row.bytes);
    const kept=new Set(daysWithin(new Map(keptDays([...totals.keys()],today).map(day=>[day,totals.get(day)]))));
    const old=rows.filter(row=>!kept.has(row.day));
    if(old.length)await removeBackups(old);
    return {days:kept.size,bytes:[...kept].reduce((sum,day)=>sum+totals.get(day),0)};
  }
  const isNight=now=>new Date(now+JST).getUTCHours()<NIGHT_END;
  return Object.freeze({
    isNight,
    /** 1回分を進める。finished は今日の分がそろっているとき、left は残り、failed は取れなかった場所の数。 */
    async run(){
      const started=clock(),day=dayOf(started),done=new Set((await listBackups(day)).map(row=>`${row.kind}/${row.place}`));
      const left=(await units()).filter(unit=>!done.has(`${unit.kind}/${unit.place}`));
      let raw=0,at=0,failed=0;
      for(;at<left.length&&clock()-started<RUN_TIME&&raw<RUN_BYTES;at++)try{
        const unit=left[at];
        raw+=await copy(day,{...unit,company:unit.kind==='room'?await companyOf(unit.place):unit.kind==='messages'?unit.place:''});
      }catch(error){failed++;if(failed>=5)throw error;}
      if(at<left.length||failed)return {finished:false,left:left.length-at+failed,failed};
      return {finished:true,units:done.size+left.length,...await prune(day)};
    }
  });
}
