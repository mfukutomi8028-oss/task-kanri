// Device-local visual preferences only; no business data or legacy key discovery.
const group=(id,label,rows)=>Object.freeze({id,label,themes:Object.freeze(rows.map(([id,label])=>Object.freeze({id,label})))});
export const formalThemeGroupsV1=Object.freeze([
  group('light','ライトテーマ',[
    ['default','オリジナル'],['sky','スカイブルー'],['lavender','ラベンダー'],['mint','ミントグリーン'],['rose','ローズピンク'],['peach','ピーチ'],['amber','アンバー'],['slate','スレート']
  ]),
  group('pure','純色テーマ',[
    ['pure-blue','ピュアブルー'],['pure-red','ピュアレッド'],['pure-green','ピュアグリーン'],['pure-yellow','ピュアイエロー'],['pure-orange','ピュアオレンジ'],['pure-purple','ピュアパープル'],['pure-cyan','ピュアシアン'],['pure-pink','ピュアピンク']
  ]),
  group('pastel','パステルテーマ',[
    ['pastel-blue','パステルブルー'],['pastel-lilac','パステルライラック'],['pastel-mint','パステルミント'],['pastel-rose','パステルローズ'],['pastel-peach','パステルピーチ'],['pastel-lemon','パステルレモン']
  ]),
  group('dark','ダークテーマ',[
    ['night-navy','ミッドナイト'],['night-charcoal','チャコール'],['night-forest','ディープフォレスト'],['night-plum','ナイトプラム'],['night-mocha','モカブラウン']
  ])
]);
const ids=new Set(formalThemeGroupsV1.flatMap(group=>group.themes.map(theme=>theme.id)));
export const validFormalThemeV1=value=>ids.has(value);
const scopeKey=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(v)&&!['constructor','prototype','__proto__'].includes(v);
export function formalThemeKeyV1(scope){
  return scope?.status==='bound'&&['viewer','editor','admin'].includes(scope.role)&&scopeKey(scope.uid)&&scopeKey(scope.roomId)?'formal-theme-v1:'+scope.roomId+':'+scope.uid:null;
}
export function readFormalThemeV1(storage,scope){
  const key=formalThemeKeyV1(scope);if(!key)return {status:'invalid'};
  try{const stored=storage.getItem(key);return stored===null||validFormalThemeV1(stored)?{status:'ok',theme:stored??'default',stored}:{status:'unavailable'};}catch{return {status:'unavailable'};}
}
export function setFormalThemeV1(storage,scope,expected,theme){
  const key=formalThemeKeyV1(scope);if(!key||!(expected===null||validFormalThemeV1(expected))||!validFormalThemeV1(theme))return {status:'invalid'};
  const current=readFormalThemeV1(storage,scope);if(current.status!=='ok')return current;
  if(current.stored!==expected)return {status:'conflict'};
  try{storage.setItem(key,theme);}catch{return {status:'unavailable'};}
  const saved=readFormalThemeV1(storage,scope);return saved.status==='ok'&&saved.stored===theme?saved:{status:'unavailable'};
}
export function formalThemeAttributeV1(scope,preference){
  return formalThemeKeyV1(scope)&&preference?.status==='ok'&&validFormalThemeV1(preference.theme)&&preference.theme!=='default'?preference.theme:null;
}
