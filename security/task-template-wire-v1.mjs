// Legacy preset strings remain authoritative. Task application is only a draft;
// the ordinary task writer still validates every field and current choices.
import {validDetailedTaskCreationV1} from './task-creation-fields-v1.mjs';
import {configRevisionV1} from './board-config-wire-v1.mjs';
const defaults=[
  {id:'printer',name:'プリンタ不具合',title:'プリンタ不具合対応',category:'プリンタ',priority:'中',tags:'現地確認, 印刷',description:'現象：\n対象端末：\n対象プリンタ：\n確認したこと：',checklist:'現地確認\nプリンタ電源・紙詰まり確認\nIPアドレス確認\nping確認\n印刷キュー確認\nドライバ確認\nテスト印刷\n依頼元へ確認'},
  {id:'pc-setup',name:'PCキッティング',title:'PCキッティング',category:'PC',priority:'中',tags:'キッティング, 端末',description:'用途：\n設置場所：\n利用者：',checklist:'初期設定\nPC名設定\nドメイン参加\n必要ソフト導入\nプリンタ設定\n電子カルテ接続確認\n現地設置\n利用者確認'},
  {id:'account',name:'アカウント作成',title:'アカウント作成',category:'アカウント',priority:'中',tags:'アカウント',description:'対象者：\n所属：\n必要な権限：',checklist:'申請内容確認\nアカウント作成\n権限設定\n初期パスワード連絡\nログイン確認'},
  {id:'karte',name:'電子カルテ端末確認',title:'電子カルテ端末確認',category:'電子カルテ',priority:'高',tags:'電子カルテ, 現地確認',description:'対象端末：\n場所：\n症状：',checklist:'端末起動確認\nネットワーク確認\nMALL接続確認\nプリンタ確認\n資格確認関連の影響確認\n利用者確認'},
  {id:'web',name:'Web/HP修正',title:'ホームページ修正',category:'Web/HP',priority:'中',tags:'Web, HP',description:'対象ページ：\n修正内容：\n確認者：',checklist:'修正内容確認\nテスト反映\n表示確認\nスマホ表示確認\n本番反映\n依頼元へ報告'},
  {id:'vendor',name:'業者問い合わせ',title:'業者問い合わせ',category:'業者対応',priority:'中',tags:'業者待ち',description:'業者名：\n問い合わせ内容：\n回答期限：',checklist:'問い合わせ内容整理\n業者へ連絡\n回答確認\n院内共有\n必要に応じて再依頼'}
];
const record=v=>v!==null&&typeof v==='object'&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
const exact=(v,keys)=>record(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const op=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(v)&&!['constructor','prototype','__proto__'].includes(v);
const id=v=>typeof v==='string'&&v.length>0&&new TextEncoder().encode(v).length<=768&&!/[.#$\/\[\]\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(v)&&!['constructor','prototype','__proto__'].includes(v);
const label=(v,max)=>typeof v==='string'&&v.length>0&&v.length<=max&&v.trim()===v&&!/[\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(v);
const body=(v,max)=>typeof v==='string'&&v.length<=max&&!/[\u0000-\u0008\u000b-\u001f\u007f\uD800-\uDFFF]/u.test(v);
const fields=['name','title','priority','category','tags','description','checklist'];
const rows=v=>v.split('\n').map(s=>s.trim()).filter(Boolean);
function draft(v,assignee){return {title:v.title,description:v.description,assignee,category:v.category,status:'未着手',priority:v.priority,dueDate:'',dueTime:'',requester:'',tags:v.tags.split(/[,\n、]/).map(s=>s.trim()).filter(Boolean),checklist:rows(v.checklist).map(s=>({text:s.replace(/^\[(x| )\]\s*/i,'').trim(),done:/^\[x\]\s*/i.test(s)})),pinned:false,recurrence:'none'};}
function validValues(v){return exact(v,fields)&&label(v.name,30)&&label(v.title,80)&&label(v.category,20)&&body(v.tags,1500)&&body(v.description,2000)&&body(v.checklist,8300)&&validDetailedTaskCreationV1({kind:'create',requestId:'check',values:draft(v,'User')});}
function validRow(v){if(!exact(v,['id',...fields])||!id(v.id))return false;const {id:_,...values}=v;return validValues(values);}
export function taskTemplateDraftV1(v,assignee){if(!validRow(v))return null;const values=draft(v,assignee);return validDetailedTaskCreationV1({kind:'create',requestId:'check',values})?values:null;}
export function validTaskTemplatesV1(v){return exact(v,['revision','templates'])&&configRevisionV1(v.revision)&&Array.isArray(v.templates)&&v.templates.length>0&&v.templates.length<=500&&Reflect.ownKeys(v.templates).length===v.templates.length+1&&Array.from({length:v.templates.length},(_,i)=>Object.hasOwn(v.templates,i)&&validRow(v.templates[i])).every(Boolean)&&new Set(v.templates.map(t=>t.id)).size===v.templates.length;}
export function projectTaskTemplatesV1(meta){if(!record(meta))return null;const raw=Object.hasOwn(meta,'taskTemplates')?meta.taskTemplates:[],result={revision:Object.hasOwn(meta,'taskTemplatesRevisionV1')?meta.taskTemplatesRevisionV1:0,templates:Array.isArray(raw)&&raw.length===0?defaults:raw};return validTaskTemplatesV1(result)?structuredClone(result):null;}
export function validTaskTemplateIntentV1(v){if(!exact(v,['kind','requestId','expectedRevision','change'])||v.kind!=='update'||!op(v.requestId)||!configRevisionV1(v.expectedRevision)||!record(v.change))return false;const c=v.change;return c.action==='template-add'?exact(c,['action','values'])&&validValues(c.values):c.action==='template-edit'?exact(c,['action','templateId','values'])&&id(c.templateId)&&validValues(c.values):c.action==='template-remove'&&exact(c,['action','templateId'])&&id(c.templateId);}
