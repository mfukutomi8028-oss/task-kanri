// The existing board and its sidecars share one default Firebase App and DB.
// Load lazily once; no authentication polling or extra database reads here.
const loadFirebaseSdk=()=>Promise.all([
  import('https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js'),
  import('https://www.gstatic.com/firebasejs/10.12.5/firebase-database.js')
]);

export function createBoardFirebaseConnectionV1(loadSdk=loadFirebaseSdk){
  let connection=null, fingerprint=null;
  return async function connect({config,roomId,test}={}){
    if(!config?.apiKey||!config.databaseURL)throw Error('firebase-config-missing');
    const options={...config};
    let emulator=null;
    if(test?.emulator===true){
      const host=String(test.host||'127.0.0.1');
      const port=Number(test.port??9000);
      if(!['127.0.0.1','localhost'].includes(host)||!Number.isInteger(port)||port<1||port>65535||
        /firebaseio\.com|firebasedatabase\.app/i.test(String(options.databaseURL))||!String(roomId).startsWith('test-')){
        throw Error('test-emulator-configuration-rejected');
      }
      emulator={host,port};
    }
    const next=JSON.stringify([Object.entries(options).sort(([a],[b])=>a<b?-1:a>b?1:0),emulator]);
    if(connection){
      if(next!==fingerprint)throw Error('Firebase connection configuration changed; reload required');
      return connection;
    }
    fingerprint=next;
    // One promise also serializes concurrent startup and retains failure;
    // a sidecar must not silently initialize an independent app on error.
    connection=Promise.resolve().then(async()=>{
      const [appSdk,sdk]=await loadSdk();
      const app=appSdk.initializeApp(options);
      const db=sdk.getDatabase(app);
      if(emulator)sdk.connectDatabaseEmulator(db,emulator.host,emulator.port);
      return Object.freeze({app,db,sdk});
    });
    return connection;
  };
}

export const connectBoardFirebaseV1=createBoardFirebaseConnectionV1();
