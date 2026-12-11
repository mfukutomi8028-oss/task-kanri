// One explicit entry for the existing board. Constructing it starts no work.
// The future login boundary will invoke it only after approved scope and safe
// storage are established. This is not the database authorization boundary.
export function createBoardStartupV1({prepare,startAssets,loadCore}={}){
  if([prepare,startAssets,loadCore].some(fn=>typeof fn!=='function'))throw new TypeError('Board startup adapters required');
  let boot;
  return function start(){
    // A failed or partial boot cannot be retried in the same document. Reload
    // deliberately rather than re-executing scripts or attaching listeners twice.
    if(!boot)boot=Promise.resolve().then(()=>{
      prepare();
      const assets=startAssets();
      // Retain parallel loading of the old asset chain and core module.
      return Promise.all([assets,Promise.resolve().then(loadCore)]).then(()=>undefined);
    });
    return boot;
  };
}
