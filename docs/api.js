import { configured,connection,authData,onSignal,explain } from './auth.js';
import { openBank,glyphs } from './bank.js';
export { assetUrl,search,getQuestion,getPaper } from './bank.js';
export { changedProgress,changedSession } from './auth.js';

let db, loading;
export let user=null;
export function restart() {
  document.body.hidden=true;
  location.replace('./');
}
onSignal(event=>{if(event==='session') restart();});
export const onProgress = fn=>onSignal(event=>{if(event==='progress')fn();});
window.addEventListener('pageshow',event=>{if(event.persisted)restart();});

async function rpc(name,args={}) {
  const {data,error,status}=await db.rpc('qgw_'+name,args).abortSignal(AbortSignal.timeout(20000));
  if (!error)return data;
  if (error.code==='42501'||status===401) {
    await db.auth.signOut({scope:'local'}).catch(()=>{});
    // 已停用的用户不能继续使用内存里已解码的题目。
    if(user)location.replace('./login.html?expired=1');
    throw Object.assign(Error('当前账号已停用或登录已过期，请重新登录。'),{status:403});
  }
  const text=error.code==='PGRST202'?'服务正在更新，请稍后再试。':explain(error);
  throw Object.assign(Error(text),{status:error.code==='PT409'?409:status});
}
export async function initSession(){
  if(configured && !new URLSearchParams(location.search).has('guest')){
    db=await connection();
    const {session}=await authData(db.auth.getSession());
    if(session){
      user=await rpc('profile');
      if(user.id!==session.user.id) return restart();
      db.auth.onAuthStateChange((event,current)=>{
        if(event==='SIGNED_OUT'||(current&&current.user.id!==user.id)) restart();
      });
    }
  }
  loading=openBank(user?db:null,configured?readChanges():[]);

  return {user};
}
async function readChanges(){
  const client=db||await connection();
  const {data,error}=await client.rpc('qgw_changes').abortSignal(AbortSignal.timeout(user?12000:5000));
  if(error&&!user){
    document.getElementById('storage').textContent='暂时无法更新题目，正在显示随网页保存的力学题。';
    return [];
  }
  if(error) throw Error('暂时无法获取最新题目，请稍后重试。');
  return data;
}
export function community(op,p={}) {
  if(!user)throw Error('请先登录。');
  return rpc('community',{op,p});
}
export async function sendFeedback(info,file,mime){
  const {path}=await community('send',{...info,filename:file?.name});
  if(!path)return true;
  try{
    const {error}=await db.storage.from('qgw-feedback').upload(path,file.slice(0,file.size,mime),{contentType:mime,upsert:false});
    return !error;
  }catch{return false;}
}
export async function downloadFeedback(path,name){
  const {data,error}=await db.storage.from('qgw-feedback').download(path);
  if(error)throw Error('附件下载失败，请稍后重试。');
  const a=document.createElement('a');
  a.href=URL.createObjectURL(data);
  a.download=name;
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),60000);
}
export const getMeta=()=>loading;
export async function getGlyphs(){await loading;return glyphs();}

export async function json(path,data){
  if (!user)throw Error('请先登录。');
  const owner_id=user.id;
  if(path.startsWith('progress?'))return rpc('sync',{owner_id,since_version:Number(new URLSearchParams(path.split('?')[1]).get('since'))});
  if(path==='progress')return rpc('sync',{owner_id,change:data});
  if(path==='learning')return (await import('./learning.js')).learning(await loading);
  if(path==='admin')return rpc('admin',{owner_id});
  if(path==='admin/disable')return rpc('admin',{owner_id,member:data.id,suspend:data.disabled});
  if(path==='logout')return authData(db.auth.signOut({scope:'local'}));
  if(path==='profile'){
    const name=data.name.trim();
    if(!name||name.length>24)throw Error('请输入不超过 24 个字符的昵称。');
    return rpc('rename',{owner_id,nickname:name});
  }
  if(path==='password'||path==='delete'){
    const {shortSession}=await import('./auth.js');
    const check=await shortSession();
    const session=await authData(check.auth.signInWithPassword({email:user.email,password:data.current}));
    try {
      if(session.user.id!==user.id)throw Error('当前登录账号已改变，请刷新。');
      if(path==='password'){
        if(data.password.length<10)throw Error('新密码至少需要 10 个字符。');
        if ((await authData(db.auth.getUser())).user.id!==owner_id)throw Error('登录状态已改变。');
        await authData(db.auth.updateUser({password:data.password,current_password:data.current}));
      }else{
        const {error}=await check.rpc('qgw_delete_self',{owner_id});
        if(error)throw Error(explain(error));
        await db.auth.signOut({scope:'local'});
      }
    } finally { await check.auth.signOut({scope:'local'}).catch(()=>{}); }
    return;
  }
  throw Error('未识别的账号操作。');
}
