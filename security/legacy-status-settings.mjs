// Read-only legacy status-settings migration planner. Trusted JSON snapshots
// and an externally reviewed display-name mapping only; never authenticate an
// approval, infer identity from a normalized label, or grant state changes.
import {record,own,safeKey} from './staged-personal-write-scope.mjs';
const completed='\u5b8c\u4e86';
const reserved=new Set(['constructor','prototype','__proto__']);
const ownerKey=value=>value.normalize('NFKC').replace(/\s+/g,'').slice(0,12);
const statusKey=value=>value.normalize('NFKC').toLowerCase().replace(/\s+/g,'');
const dense=(value,max)=>Array.isArray(value)&&value.length<=max&&Reflect.ownKeys(value).length===value.length+1&&Array.from({length:value.length},(_,i)=>own(value,i)).every(Boolean);
const label=value=>typeof value==='string'&&value.length>0&&value.length<=20&&value===value.normalize('NFKC')&&value===value.trim()&&!/[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u.test(value);
const statusList=value=>dense(value,500)&&value.every(label)&&value.includes(completed)&&new Set(value.map(statusKey)).size===value.length;

export function planLegacyStatusSettings(meta,identityByDisplayName){
  const byUid={};
  const report={result:'NO_GO',scope:'legacy-status-settings',settingsMapReviewed:false,configuredOwners:0,eligibleOwners:0,blockedOwners:0,legacyFallbackPresent:false,identityApprovalVerified:false,deviceReconciliationRequired:true};
  try{
    if(!record(meta))return {report,byUid};
    report.legacyFallbackPresent=own(meta,'statuses');
    const settings=own(meta,'statusesByUser')?meta.statusesByUser:{};
    if(!record(settings)||Object.keys(settings).length>5000)return {report,byUid};
    const entries=Object.entries(settings);
    report.configuredOwners=entries.length;
    report.blockedOwners=entries.length;
    if(!record(identityByDisplayName))return {report,byUid};
    const mappings=Object.entries(identityByDisplayName);
    if(mappings.length>5000||mappings.some(([name,uid])=>!name||!safeKey(uid))||new Set(mappings.map(([,uid])=>uid)).size!==mappings.length)return {report,byUid};
    const users=own(meta,'users')?meta.users:[];
    if(!dense(users,5000)||users.some(name=>typeof name!=='string'||!name))return {report,byUid};
    const duplicateKeys=new Set(),seenUsers=new Set();
    for(const name of users){if(seenUsers.has(name))duplicateKeys.add(ownerKey(name));seenUsers.add(name);}
    const owners=new Map();
    for(const name of new Set([...mappings.map(([name])=>name),...users])){
      const key=ownerKey(name),group=owners.get(key)??[];group.push(name);owners.set(key,group);
    }
    for(const [key,statuses] of entries){
      // Classic's 12-unit owner key is only a collision detector. Even a
      // unique alias must be manually reconciled rather than autoassigned.
      if(!key||reserved.has(key)||key!==ownerKey(key)||!own(identityByDisplayName,key)||duplicateKeys.has(key)||owners.get(key)?.length!==1||!statusList(statuses))continue;
      const uid=identityByDisplayName[key];
      byUid[uid]={ownerUid:uid,statuses:[...statuses]};
      report.eligibleOwners++;
    }
    report.blockedOwners=report.configuredOwners-report.eligibleOwners;
    report.settingsMapReviewed=report.blockedOwners===0;
    return {report,byUid};
  }catch{
    // Never return a partially evaluated mapping after an exception.
    return {report:{...report,settingsMapReviewed:false,eligibleOwners:0,blockedOwners:report.configuredOwners},byUid:{}};
  }
}
