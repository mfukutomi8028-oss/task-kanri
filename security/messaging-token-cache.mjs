// Login-token verification cache for the Edge runtime (latency).
// verifyIdToken(token,true) is a network call to Firebase Auth, and one
// messaging request used to make it three or more times (request gate, service
// check, final re-check). A successful result is reused for at most
// TOKEN_CACHE_MS and never past the token's own expiry; failures are never
// cached. Device revocation stays immediate: every request still reads the
// device binding (messagingAccessV1) fresh before and after its reads. Only a
// Firebase Auth account-level revocation can lag by up to TOKEN_CACHE_MS on a
// token that was already verified.
export const TOKEN_CACHE_MS=60000,TOKEN_CACHE_MAX=256;
export function createCachedTokenVerifier(auth,now=Date.now){
  if(typeof auth?.verifyIdToken!=='function')throw new TypeError('Firebase Auth adapter required');
  const cache=new Map();
  return Object.freeze({verifyIdToken(token,checkRevoked){
    const key=(checkRevoked===true?'r:':'n:')+String(token),at=now(),hit=cache.get(key);
    if(hit&&hit.until>at)return hit.promise;
    if(hit)cache.delete(key);
    const entry={until:at+TOKEN_CACHE_MS,promise:null};
    // The shared result is frozen so no caller can alter what another one sees.
    entry.promise=Promise.resolve().then(()=>auth.verifyIdToken(token,checkRevoked)).then(identity=>identity!==null&&typeof identity==='object'?Object.freeze(identity):identity);
    entry.promise.then(identity=>{
      const expires=Number(identity?.exp)*1000;
      if(Number.isFinite(expires))entry.until=Math.min(entry.until,expires);
      else if(cache.get(key)===entry)cache.delete(key);
    },()=>{if(cache.get(key)===entry)cache.delete(key);});
    cache.set(key,entry);
    while(cache.size>TOKEN_CACHE_MAX)cache.delete(cache.keys().next().value);
    return entry.promise;
  }});
}
