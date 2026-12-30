// ブラウザを閉じていても届くお知らせ。だれの、どの端末へ、何を送るかをここで決める。
// 通知はブラウザ会社の配信サービスを通るため、件名・名前・本文は送らない。送るのは種類と、開くための番号だけ。
import '../notice-core.js';
import '../notice-list-core.js';
import {getJapaneseHolidayName} from '../japanese-holidays.js';
import {answerTick,board,createBoardGate,exact,fail,isBoardMember,key,readBoardAction,readBoardActor,record,sha,token} from './board-access.mjs';
import {isPushEndpoint,isPushKeys} from './web-push.mjs';

const {isQuiet,kindOfType,normalize}=globalThis.WorkBoardNoticeCore,{dueNotices}=globalThis.WorkBoardNoticeListCore;
const EVENT_KINDS=Object.freeze(['assign','mention']);
const EVENT_AGE=10*60*1000,EVENT_TTL=24*3600,REMINDER_TTL=24*3600,SCHEDULE_TTL=15*60,LATE_JOB=15*60000,NEXT_TICK=5000,REMINDER='reminder:',DUE_TTL=6*3600,DUE_EVERY=5,DUE_LATE=15*60000,MAX_ITEMS=200;
const everyone=new Set(['システム','全員','共通']);
// 利用者名とボード名は、画面と同じく12文字までで比べる。
const plain=value=>String(value||'').normalize('NFKC').replace(/\s+/g,'').slice(0,12).toLowerCase();

// サーバーの時計は世界標準時なので、端末の時差で、その人の手元の日付と時刻に直す。
export function localTime(now,offsetMinutes){
  const at=new Date(now+offsetMinutes*60000);
  return new Date(at.getUTCFullYear(),at.getUTCMonth(),at.getUTCDate(),at.getUTCHours(),at.getUTCMinutes());
}
// 予定を知らせる相手。画面（app.js の shouldScheduleReminderNotify）と同じ決まりにする。
export function scheduleReceivers(schedule,members,roomName){
  const assignee=String(schedule.assignee||''),toAll=!assignee||everyone.has(assignee)||Boolean(plain(roomName))&&plain(assignee)===plain(roomName);
  return Object.entries(members).filter(([,member])=>isBoardMember(member)&&(toAll||plain(member.name)===plain(assignee))).map(([uid])=>uid);
}

// 確認リマインダーは本人だけのものなので、予定と同じ表に、だれの、どのタスクのものかを番号にして置く。
export const reminderJob=(uid,taskId)=>`${REMINDER}${uid}:${taskId}`;
export function readReminderJob(id){
  const found=id.startsWith(REMINDER)?/^([^:]+):(.+)$/.exec(id.slice(REMINDER.length)):null;
  return found&&{uid:found[1],taskId:found[2]};
}

// いま知らせる期限。中身の決まりは画面（notice-list-core.js）と同じで、知らせる時刻から15分を過ぎたものは送らない。
export function dueToSend(tasks,name,now,offsetMinutes,times){
  const local=value=>localTime(value,offsetMinutes).getTime(),mine=plain(name);
  const list=Object.values(tasks||{}).filter(task=>record(task)&&mine&&plain(task.assignee)===mine)
    .map(task=>({title:'',assignee:'me',completed:plain(task.status)==='完了',dueDate:task.dueDate,createdAt:task.createdAt?local(Number(task.createdAt)):0}));
  return dueNotices({tasks:list,me:'me',now:local(now),times}).filter(notice=>local(now)-notice.at<DUE_LATE);
}

/** Trusted adapters only: `read` is an Admin database handle, so every path is built from validated keys. */
export function createBoardPushService({verifyToken,read,readPublicKey,saveDevice,removeDevice,listDevices,listReceivers,syncJobs,claimJobs,mark,send,reserveRequest,beginJob,endJob,clock=Date.now}={}){
  if([beginJob,endJob,verifyToken,read,readPublicKey,saveDevice,removeDevice,listDevices,listReceivers,syncJobs,claimJobs,mark,send,reserveRequest,clock].some(fn=>typeof fn!=='function'))throw new TypeError('Trusted push adapters required');
  // need は、その操作に要る権限（canEdit / canAdd）。なければ読める人みんな。
  async function guard(request,units,operation,need=''){
    if(!token(request.token)||!board(request.board))return fail('invalid');
    try{
      const actor=await readBoardActor({verifyToken,read},request.token,request.board);
      if(!actor||need&&!actor[need])return fail('forbidden');
      const budget=await reserveRequest(units,actor.personId,actor.company);
      if(budget?.status!=='ok')return fail(budget?.status==='limit'?'limit':'unavailable');
      return await operation(actor);
    }catch(_){return fail('unavailable');}
  }
  // 時刻を預かる。始まる直前に登録した予定のように、知らせる時刻が過ぎたばかりのものは、次の回で送る。
  // 前に送ったものがもう一度届いても、送った印（mark）があるので2回は送らない。
  async function keepJobs(room,items){
    const now=clock();
    return known((await syncJobs(room,items.map(item=>item.sendAt<=now&&item.sendAt>now-LATE_JOB?{...item,sendAt:now+NEXT_TICK}:item)))?.status);
  }
  const known=status=>fail(['ok','limit','invalid'].includes(status)?status:'unavailable');

  // 1人へ送る。利用を停止された人の端末は、届け先ごと消す。設定と止める時間は、送る直前に本人の設定を読む。
  async function deliver(room,uid,{kind,item,eventKey,ttl}){
    const devices=await listDevices(room,uid);
    if(!devices.length)return;
    const member=await read(`roomsV2/${room}/access/members/${uid}`);
    if(!isBoardMember(member)){await Promise.all(devices.map(device=>removeDevice(room,uid,device.id)));return;}
    const settings=normalize(await read(`roomsV2/${room}/personal/${uid}/noticeSettings`));
    if(!settings.kinds[kind==='reminder'?'schedule':kind].on)return;
    const open=devices.filter(device=>{const at=localTime(clock(),device.tzOffset);return !isQuiet(settings.quiet,at.getTime(),Boolean(getJapaneseHolidayName(at)));});
    if(!open.length||(await mark(room,uid,eventKey))?.status!=='ok')return;
    await Promise.all(open.map(async device=>{if(await send(device,{kind,board:room,item,tag:eventKey},ttl)==='gone')await removeDevice(room,uid,device.id);}));
  }

  async function sendSchedule({room,id,startAt}){
    const schedule=await read(`roomsV2/${room}/shared/schedules/${id}`);
    if(!record(schedule)||schedule.startAt!==startAt)return; // 消された、または時刻が変わった予定
    const [members,roomName]=await Promise.all([read(`roomsV2/${room}/access/members`),read(`roomsV2/${room}/shared/meta/roomName`)]);
    for(const uid of scheduleReceivers(schedule,members||{},roomName))await deliver(room,uid,{kind:'schedule',item:id,eventKey:`${id}:${startAt}`,ttl:SCHEDULE_TTL});
  }
  // 設定では「予定・確認リマインダー」が1つの種類なので、受け取るかどうかは予定と同じ設定で決まる。
  async function sendReminder({room,startAt},{uid,taskId}){
    const [reminder,task]=await Promise.all([read(`roomsV2/${room}/personal/${uid}/reminders/${taskId}`),read(`roomsV2/${room}/shared/tasks/${taskId}`)]);
    if(!record(reminder)||String(reminder.at)!==startAt||!record(task)||plain(task.status)==='完了')return; // 確認した、時刻を変えた、または終わったタスク
    await deliver(room,uid,{kind:'reminder',item:taskId,eventKey:`task:${taskId}:${startAt}`,ttl:REMINDER_TTL});
  }

  // 期限のお知らせ。設定した時刻は人によって違うので、5分ごとに、時刻の来た人だけタスクを読む。
  async function sendDue(){
    const now=clock(),tasksOf=new Map();
    if(Math.floor(now/60000)%DUE_EVERY)return;
    for(const {room,uid,tzOffset} of await listReceivers())try{
      if(!board(room)||!key(uid,128))continue;
      const settings=normalize(await read(`roomsV2/${room}/personal/${uid}/noticeSettings`)),here=localTime(now,tzOffset),minutes=here.getHours()*60+here.getMinutes();
      const coming=Object.values(settings.due).some(time=>{const [hour,minute]=time.split(':').map(Number),late=minutes-hour*60-minute;return late>=0&&late<DUE_LATE/60000;});
      if(!settings.kinds.due.on||!coming)continue;
      if(!tasksOf.has(room))tasksOf.set(room,await read(`roomsV2/${room}/shared/tasks`));
      const name=await read(`roomsV2/${room}/access/members/${uid}/name`);
      for(const notice of dueToSend(tasksOf.get(room),name,now,tzOffset,settings.due))await deliver(room,uid,{kind:'due',item:notice.id,eventKey:notice.key,ttl:DUE_TTL});
    }catch(_){/* 1人の失敗で、ほかの人のお知らせを止めない。 */}
  }

  return Object.freeze({
    key:request=>exact(request,['token','board'])?guard(request,2,async()=>({status:'ok',publicKey:await readPublicKey()})):fail('invalid'),
    subscribe(request){
      if(!exact(request,['token','board','endpoint','p256dh','auth','tzOffset'])||!isPushEndpoint(request.endpoint)||!isPushKeys(request.p256dh,request.auth)
        ||!Number.isSafeInteger(request.tzOffset)||Math.abs(request.tzOffset)>840)return fail('invalid');
      return guard(request,4,async actor=>known((await saveDevice({room:request.board,uid:actor.uid,id:sha(request.endpoint),endpoint:request.endpoint,p256dh:request.p256dh,auth:request.auth,tzOffset:request.tzOffset}))?.status));
    },
    unsubscribe(request){
      if(!exact(request,['token','board','endpoint'])||!isPushEndpoint(request.endpoint))return fail('invalid');
      return guard(request,4,async actor=>{await removeDevice(request.board,actor.uid,sha(request.endpoint));return {status:'ok'};});
    },
    // 登録した端末へ、試しに1通送る。
    test(request){
      if(!exact(request,['token','board','endpoint'])||!isPushEndpoint(request.endpoint))return fail('invalid');
      return guard(request,8,async actor=>{
        const device=(await listDevices(request.board,actor.uid)).find(item=>item.id===sha(request.endpoint));
        if(!device)return fail('missing');
        const result=await send(device,{kind:'test',board:request.board,item:'',tag:'test'},60);
        if(result==='gone')await removeDevice(request.board,actor.uid,device.id);
        return fail(result==='sent'?'ok':result==='gone'?'missing':'unavailable');
      });
    },
    // 受信箱へ書いた人からの合図。中身は信用せず、受信箱に本人が書いた新しいお知らせがあるときだけ送る。
    event(request){
      if(!exact(request,['token','board','uid','eventId'])||!key(request.uid,128)||!key(request.eventId,180))return fail('invalid');
      return guard(request,8,async actor=>{
        const item=await read(`roomsV2/${request.board}/personal/${request.uid}/inbox/${request.eventId}`),kind=record(item)?kindOfType(item.type)?.id:'';
        if(!record(item)||item.from!==actor.uid)return fail('forbidden');
        if(request.uid!==actor.uid&&EVENT_KINDS.includes(kind)&&!item.readAt&&Math.abs(clock()-Number(item.createdAt))<EVENT_AGE&&key(item.taskId,120))
          await deliver(request.board,request.uid,{kind,item:item.taskId,eventKey:`inbox:${request.eventId}`,ttl:EVENT_TTL});
        return {status:'ok'};
      },'canAdd');
    },
    // これからの予定の時刻。だれかが画面を開くたび・予定を変えるたびに届き、送る直前にもう一度確かめる。
    schedules(request){
      if(!exact(request,['token','board','items'])||!Array.isArray(request.items)||request.items.length>MAX_ITEMS
        ||request.items.some(item=>!exact(item,['id','startAt','sendAt'])||!key(item.id,120)||item.id.startsWith(REMINDER)||typeof item.startAt!=='string'||!item.startAt||item.startAt.length>40||!Number.isSafeInteger(item.sendAt)))return fail('invalid');
      return guard(request,8,()=>keepJobs(request.board,request.items),'canEdit');
    },
    // 本人の確認リマインダーの時刻。ログインした本人の分としてだけ預かる。
    reminders(request){
      if(!exact(request,['token','board','items'])||!Array.isArray(request.items)||request.items.length>MAX_ITEMS
        ||request.items.some(item=>!exact(item,['id','at'])||!key(item.id,120)||!Number.isSafeInteger(item.at)||item.at<=0))return fail('invalid');
      return guard(request,8,async actor=>{
        const items=request.items.map(item=>({id:reminderJob(actor.uid,item.id),startAt:String(item.at),sendAt:item.at}));
        return items.every(item=>key(item.id,120))?keepJobs(request.board,items):fail('invalid');
      });
    },
    async tick(){
      // 呼び出しに秘密の値は無い。続けて呼ばれても、1分の枠に1回しか動かさない。
      if(!await beginJob('push',Math.floor(clock()/60000)))return {status:'ok'};
      for(const job of await claimJobs())try{
        if(!board(job.room)||!key(job.id,120))continue;
        const reminder=readReminderJob(job.id);
        await (reminder?sendReminder(job,reminder):sendSchedule(job));
      }catch(_){/* 1件の失敗で、ほかの予定のお知らせを止めない。 */}
      await sendDue();
      await endJob('push',true,'');
      return {status:'ok'};
    }
  });
}

const ACTIONS=Object.freeze(['key','subscribe','unsubscribe','test','event','schedules','reminders']),MAX_JSON=40000;
export function createBoardPushHandler({allowedOrigins,service}={}){
  if([...ACTIONS,'tick'].some(name=>typeof service?.[name]!=='function'))throw new TypeError('Board push service required');
  const gate=createBoardGate({allowedOrigins,requestHeaders:'Authorization, Content-Type'});
  return async function handle(request){
    // 1分ごとの呼び出しは画面からではないので、出所もログインの印も無い。時刻の来たものを送るだけで、何も返さない。
    const ticked=await answerTick(request,service.tick);
    if(ticked)return ticked;
    const {response,bearer,json,reply}=gate(request);
    if(response)return response;
    try{
      const body=await readBoardAction(request,ACTIONS,MAX_JSON);
      return body?reply(await service[body.action]({...body.payload,token:bearer})):json(400,{status:'invalid'});
    }catch(_){return json(503,{status:'unavailable'});}
  };
}
