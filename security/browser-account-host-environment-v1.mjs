// Candidate browser host adapters. Online/visibility events are only hints;
// the existing session controller and server API make authorization decisions.
const validProject=value=>typeof value==='string'&&/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(value)&&!value.startsWith('demo-');
export function createBrowserAccountHostEnvironmentV1({window,document,projectId}={}){
  if(!validProject(projectId)||window?.isSecureContext!==true||window.location?.protocol!=='https:'||document?.defaultView!==window||
    typeof window.navigator?.locks?.request!=='function'||typeof window.crypto?.randomUUID!=='function'||
    [window,document].some(target=>typeof target?.addEventListener!=='function'||typeof target?.removeEventListener!=='function')||
    typeof window.setInterval!=='function'||typeof window.clearInterval!=='function')throw new TypeError('Secure browser host required');
  const sharedStorage=window.localStorage,tabStorage=window.sessionStorage;
  const guardOptions=Object.freeze({sharedStorage,tabStorage,scope:projectId,
    randomId:()=>window.crypto.randomUUID(),
    watchChanges(keys,listener){
      const changed=event=>{if(event.storageArea===sharedStorage&&(event.key===null||keys.includes(event.key)))listener();};
      window.addEventListener('storage',changed);return()=>window.removeEventListener('storage',changed);
    },
    runExclusive:operation=>window.navigator.locks.request('wb-formal-auth:'+projectId,{mode:'exclusive'},()=>operation())
  });
  function watchAccess(_scope,changed){
    let active=true;
    const visible=()=>{if(active&&!document.hidden)changed();};
    const timer=window.setInterval(visible,5000);
    window.addEventListener('focus',visible);window.addEventListener('pageshow',visible);
    document.addEventListener('visibilitychange',visible);
    return()=>{if(!active)return;active=false;window.clearInterval(timer);
      window.removeEventListener('focus',visible);window.removeEventListener('pageshow',visible);
      document.removeEventListener('visibilitychange',visible);};
  }
  function watchConnection(changed){
    let active=true;
    const update=()=>{if(active)changed(window.navigator.onLine===true);};
    const stop=()=>{if(!active)return;active=false;window.removeEventListener('online',update);window.removeEventListener('offline',update);};
    window.addEventListener('online',update);window.addEventListener('offline',update);
    try{update();}catch(error){stop();throw error;}
    return stop;
  }
  return Object.freeze({guardOptions,watchAccess,watchConnection});
}
