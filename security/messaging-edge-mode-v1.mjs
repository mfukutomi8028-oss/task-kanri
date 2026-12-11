// Explicit server-owned runtime selector. Never infer formal mode from a token,
// browser request or board configuration. The formal runtime retains its
// existing demo-project-only gate; this wrapper does not authorize deployment.
const unavailable=()=>new Response(JSON.stringify({status:'unavailable'}),{status:503,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
function mode(getEnv){
  const value=getEnv('WORKBOARD_MESSAGING_AUTH_MODE');
  if(value===undefined||value==='legacy')return 'legacy';
  return value==='formal-candidate'?value:null;
}
export function createMessagingEdgeHandlerV1(adapters,createRuntime){
  if(typeof adapters?.getEnv!=='function'||typeof createRuntime!=='function')throw new TypeError('Trusted edge runtime required');
  try{
    const selected=mode(adapters.getEnv);
    if(!selected)return async()=>unavailable();
    const handle=createRuntime({...adapters,formalAccounts:selected==='formal-candidate'});
    if(typeof handle!=='function')return async()=>unavailable();
    return async request=>{
      try{return mode(adapters.getEnv)===selected?await handle(request):unavailable();}catch{return unavailable();}
    };
  }catch{return async()=>unavailable();}
}
