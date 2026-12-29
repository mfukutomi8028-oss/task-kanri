// サーバーは、毎回いまのメンバー表と停止の印を読む。会話の動きだけを確かめる検査では、メンバーが続けて入っている状態にする。
const answer=value=>({get:async()=>({val:()=>value})});
export const asCompanyMember=database=>({...database,ref:path=>/\/access\/(logins\/|secondFactor$|loginDays$)/.test(path||'')?answer(null):path?.startsWith('roomsV2/')?answer({role:'editor',name:'合成利用者'}):path?.startsWith('companies/')?answer(null):database.ref(path)});
export const withCompanyMember=factory=>options=>factory({...options,database:asCompanyMember(options.database)});
