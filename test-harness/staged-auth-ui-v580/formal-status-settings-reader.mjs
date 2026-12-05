import {validStatusSettingsList} from '../../security/staged-status-settings-contract.mjs';

const exact=(value,keys)=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));

// The owning account session must clear this reader on every authority change.
// No retained list, fallback, or write capability. The newest current read wins.
export function createFormalStatusSettingsReader({readStatusSettings,publish}){
  let generation=0;
  function clear(){generation++;publish({status:'hidden'});}
  async function load(scope,isCurrent){
    if(scope?.status!=='bound'||typeof readStatusSettings!=='function'||typeof isCurrent!=='function'||!isCurrent()){clear();return;}
    const ticket=++generation;
    const current=()=>ticket===generation&&isCurrent();
    publish({status:'loading'});
    try{
      const result=await readStatusSettings(scope,current);
      if(!current())return;
      if(exact(result,['status','settings'])&&result.status==='ok'){
        if(result.settings===null){publish({status:'missing'});return;}
        if(exact(result.settings,['statuses'])&&validStatusSettingsList(result.settings.statuses)){
          publish({status:'ready',statuses:[...result.settings.statuses]});return;
        }
      }
      publish({status:'unavailable'});
    }catch{if(current())publish({status:'unavailable'});}
  }
  return Object.freeze({clear,load});
}
