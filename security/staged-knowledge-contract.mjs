// Read-only structural contract for staged knowledge operations. Neither a
// permission decision nor proof of creation history or complete dependencies.
import {record,own,safeKey} from './staged-personal-write-scope.mjs';

const contentKeys=['title','summary','symptom','action','checkpoint'];
const recordKeys=[...contentKeys,'id','taskId','author','revision','createdAt'];
const baseKeys=['kind','requestId','taskKey','expectedTaskRevision'];
const linkKeys=['knowledgeId','expectedKnowledgeRevision'];
const commandKeys={create:[...baseKeys,'values'],edit:[...baseKeys,...linkKeys,'values'],unlink:[...baseKeys,...linkKeys]};
const field=(value,key)=>{const descriptor=Object.getOwnPropertyDescriptor(value,key);return Boolean(descriptor?.enumerable&&own(descriptor,'value'));};
const exact=(value,keys)=>record(value)&&Reflect.ownKeys(value).length===keys.length&&keys.every(key=>field(value,key));
const key=value=>typeof value==='string'&&value.length>0&&Buffer.byteLength(value,'utf8')<=768&&!/[.#$\/\[\]\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(value)&&!['constructor','prototype','__proto__'].includes(value);
const positiveInteger=value=>Number.isSafeInteger(value)&&value>0;
const revision=value=>positiveInteger(value)&&value<Number.MAX_SAFE_INTEGER;
const body=(value,max)=>typeof value==='string'&&value.length<=max&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\uD800-\uDFFF]/u.test(value);
const label=(value,max)=>body(value,max)&&value.length>0&&value===value.trim()&&!/[\t\r\n\u2028\u2029]/u.test(value);
const validContent=value=>label(value.title,120)&&body(value.summary,2000)&&body(value.symptom,2000)&&body(value.action,2000)&&body(value.checkpoint,8192);

export function validStagedKnowledgeValues(value){
  try{return exact(value,contentKeys)&&validContent(value);}catch{return false;}
}
export function validStagedKnowledgeRecord(value,knowledgeId,taskKey){
  try{return exact(value,recordKeys)&&key(knowledgeId)&&key(taskKey)&&value.id===knowledgeId&&value.taskId===taskKey&&validContent(value)&&label(value.author,64)&&revision(value.revision)&&positiveInteger(value.createdAt);}catch{return false;}
}
export function validStagedKnowledgeIntent(value){
  try{
    if(!record(value)||!field(value,'kind')||typeof value.kind!=='string'||!own(commandKeys,value.kind)||!exact(value,commandKeys[value.kind]))return false;
    if(!safeKey(value.requestId)||!key(value.taskKey)||!revision(value.expectedTaskRevision))return false;
    if(value.kind!=='create'&&(!key(value.knowledgeId)||!revision(value.expectedKnowledgeRevision)))return false;
    return value.kind==='unlink'||validStagedKnowledgeValues(value.values);
  }catch{return false;}
}

const unreviewed=()=>({status:'unreviewed'});
const boundedMap=value=>record(value)&&Reflect.ownKeys(value).length<=500&&Reflect.ownKeys(value).every(id=>key(id)&&field(value,id)&&record(value[id]));
function readLink(row,name){
  if(!own(row,name))return '';
  if(!field(row,name))return null;
  const value=row[name];return value===''||key(value)?value:null;
}
// Accept only a single bilateral association. Unrelated legacy rows may retain
// unknown fields, but malformed keys/link types make this inspection unsafe.
// Full-room reference scan and staged receipt checks belong to the writer.
export function inspectStagedKnowledgeLink(room,taskKey){
  try{
    if(!key(taskKey)||!record(room)||!field(room,'shared')||!record(room.shared)||!field(room.shared,'tasks'))return unreviewed();
    const tasks=room.shared.tasks,knowledge=own(room.shared,'knowledge')?(field(room.shared,'knowledge')?room.shared.knowledge:null):{};
    if(!boundedMap(tasks)||!boundedMap(knowledge)||!own(tasks,taskKey))return unreviewed();
    const target=tasks[taskKey];
    if(own(target,'id')&&(!field(target,'id')||target.id!==taskKey))return unreviewed();
    const forward=readLink(target,'knowledgeId');if(forward===null)return unreviewed();
    for(const [id,row] of Object.entries(tasks)){
      const link=readLink(row,'knowledgeId');
      if(link===null||id!==taskKey&&forward!==''&&link===forward)return unreviewed();
    }
    const reverse=[];
    for(const [id,row] of Object.entries(knowledge)){
      const link=readLink(row,'taskId');if(link===null)return unreviewed();
      if(link===taskKey)reverse.push(id);
    }
    if(forward==='')return reverse.length===0?{status:'unlinked'}:unreviewed();
    if(reverse.length!==1||reverse[0]!==forward||!own(knowledge,forward)||!validStagedKnowledgeRecord(knowledge[forward],forward,taskKey))return unreviewed();
    return {status:'linked',knowledgeId:forward};
  }catch{return unreviewed();}
}
