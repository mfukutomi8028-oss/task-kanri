// One internal selection contract for the three legacy deletion scopes.
// The reviewed planners own authorization, confirmation and receipts; this
// module never decides whether a row may be removed on its own.
const scopes=['one','following','all'];
const kinds=Object.freeze({whole:'recurring-delete',middle:'recurring-middle-delete',stop:'recurring-stop-delete',tail:'recurring-tail-delete',root:'recurring-root-delete','repeated-middle':'recurring-middle-delete'});
export function recurringDeleteKindV1(scope,mode){
  if(!scopes.includes(scope)||typeof mode!=='string'||!Object.hasOwn(kinds,mode))return null;
  if(mode!=='whole'&&(mode==='stop'?scope!=='following':scope!=='one'))return null;
  return kinds[mode];
}
export function selectRecurringDeleteModeV1(scope,review){
  if(!scopes.includes(scope)||review?.status!=='ready')return null;
  const flags=[['canApply','whole'],['survivorProofReady','middle'],['stopProofReady','stop'],['tailProofReady','tail'],['rootProofReady','root']];
  if(flags.some(([flag])=>typeof review[flag]!=='boolean'))return null;
  const selected=flags.filter(([flag])=>review[flag]);
  if(selected.length!==1)return null;
  const mode=selected[0][1];
  return recurringDeleteKindV1(scope,mode)?mode:null;
}
