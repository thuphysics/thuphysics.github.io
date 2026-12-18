import {projectUrl,publishableKey} from './config.js';
export const configured = /^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(projectUrl)
  && /^sb_publishable_[A-Za-z0-9_-]+$/.test(publishableKey);
const key='qinggewu:'+location.pathname.replace(/[^/]*$/,'')+':'+projectUrl;
const channel = typeof BroadcastChannel==='function'?new BroadcastChannel(key):null;
export const changedSession=()=>channel?.postMessage('session');
export const changedProgress=()=>channel?.postMessage('progress');
export function onSignal(fn){channel?.addEventListener('message',e=>fn(e.data));}
const store={
  getItem:k=>sessionStorage.getItem(k)??localStorage.getItem(k),
  setItem(k,v) {
    const keep=localStorage.getItem(key+':keep')==='true';
    (keep?sessionStorage:localStorage).removeItem(k);
    (keep?localStorage:sessionStorage).setItem(k,v);
  },
  removeItem(k){localStorage.removeItem(k);sessionStorage.removeItem(k);}
};
export function remember(value){
  localStorage.setItem(key+':keep',String(!!value));
}
let instance;
async function create(ephemeral) {
  if(!configured)throw Error('管理员尚未连接邮箱登录服务，暂时可用游客模式练习力学。');
  const {createClient}=await import('./supabase.js');
  return createClient(projectUrl,publishableKey,{auth:{
    storageKey:ephemeral?key+':once:'+crypto.randomUUID():key,
    storage:ephemeral?undefined:store,
    detectSessionInUrl:false,persistSession:!ephemeral,autoRefreshToken:!ephemeral
  }});
}
export const connection=()=>instance??=create(false);
export const shortSession=()=>create(true);
export function explain(error) {
  const messages={
    invalid_credentials:'邮箱或密码不正确。',email_not_confirmed:'邮箱尚未验证，请先完成邮箱验证。',
    user_already_exists:'请直接登录，或使用「忘记密码」找回账号。',weak_password:'密码强度不足，请换用更长的密码。',
    same_password:'新密码不能与当前密码相同。',otp_expired:'验证码已过期或不正确，请重新获取。',
    email_address_invalid:'请检查邮箱地址。',over_email_send_rate_limit:'邮件发送过于频繁，请稍后重试。',
    over_request_rate_limit:'操作过于频繁，请稍后再试。',signup_disabled:'当前暂未开放注册。',
    user_banned:'此账号已停用。',reauthentication_needed:'请重新登录后修改密码。'
  };
  if (messages[error.code])return messages[error.code];
  if (error.status===429)return '请求过于频繁，请稍后重试。';
  if (/fetch|network|timeout|连接/i.test(error.message)) return '网络连接失败，请检查网络后重试。';
  if (/sending.*email/i.test(error.message)) return '邮件发送失败，请联系管理员检查发信设置。';
  if (/[\u4e00-\u9fa5]/.test(error.message))return error.message;
  return '操作未完成，请检查邮箱、验证码和网络连接后重试。';
}
export async function authData(action) {
  const {data,error}=await action;
  if(error)throw Error(explain(error));
  return data;
}
