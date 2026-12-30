// 災害のとき、1日分の自動の控えを1つのJSONへ組み立て直す。Firebaseの画面の「JSONをインポート」で戻せる形になる。
// 使い方：node security/restore-backup.mjs <1日分のフォルダー> <書き出すファイル.json>
// 1日分のフォルダーは、Supabaseの Storage → workboard-backups-v1 から、日付のフォルダーごと取り出したもの。書き出したファイルは公開の場所へ置かない。
import {readdir,readFile,writeFile} from 'node:fs/promises';
import {Buffer} from 'node:buffer';
import {gunzipSync} from 'node:zlib';
import {pathToFileURL} from 'node:url';

export function assemble(files){
  const tree={};
  for(const {name,bytes} of files){
    const [,kind,code]=/^(room|messages|branch)\.([A-Za-z0-9_-]+)\.json\.gz$/.exec(name)||[];
    if(!kind)throw new Error(`控えではないファイルがあります：${name}`);
    const place=Buffer.from(code,'base64url').toString('utf8'),value=JSON.parse(gunzipSync(bytes).toString('utf8'));
    if(kind==='branch')tree[place]=value;else (tree[kind==='room'?'roomsV2':'messagingV1']??={})[place]=value;
  }
  if(!tree.roomsV2||!tree.companies)throw new Error('1日分がそろっていません。日付のフォルダーごと取り出してください。');
  return tree;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [folder,out]=process.argv.slice(2);
  if(!folder||!out){console.error('使い方：node security/restore-backup.mjs <1日分のフォルダー> <書き出すファイル.json>');process.exit(2);}
  const names=(await readdir(folder)).filter(name=>name.endsWith('.gz')),tree=assemble(await Promise.all(names.map(async name=>({name,bytes:await readFile(`${folder}/${name}`)}))));
  await writeFile(out,JSON.stringify(tree));
  console.log(`${names.length}個のファイルから、${Object.keys(tree.roomsV2).length}か所を組み立てました。`);
}
