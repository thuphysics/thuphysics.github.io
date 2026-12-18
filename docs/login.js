import { connection, shortSession, configured, remember, authData, changedSession, explain } from './auth.js';
const $=id=>document.getElementById(id);
const form=$('entry');
const field=name=>form.elements.namedItem(name);
const args=new URLSearchParams(location.search);
const book=args.get('book');
const home=['workbook','exams'].includes(book)?'./#'+book:'./';
let mode, busy=false, timer, until=0;
const pages={
  login:['欢迎回来','使用邮箱和密码登录，继续上次的练习。','登录'],
  register:['创建账号','邮箱验证通过后，就能同步答题记录。','注册并发送验证码'],
  confirm:['验证邮箱','请输入发送到注册邮箱的验证码。','完成注册'],
  forgot:['找回密码','输入注册时使用的邮箱，我们会向它发送验证码。','发送验证码'],
  reset:['设置新密码','输入邮件验证码，并设置新密码。','确认重置']
};
function show(next,notice=''){
  mode=next;
  const [title,desc,action]=pages[mode];
  const verifying=['reset','confirm'].includes(mode);
  document.title=title+' · 清格物';
  $('title').textContent=title;
  $('hint').textContent=notice||desc;
  $('submit').textContent=action;
  $('error').textContent='';
  form.hidden=false;
  $('error').hidden=false;
  $('modes').hidden=!['login','register'].includes(mode);
  for(const b of $('modes').children)b.setAttribute('aria-pressed',String(b.dataset.mode===mode));
  for(const [id,name,visible] of [
    ['nickname','name',mode==='register'],['credential','code',verifying],
    ['passwordRow','password',!['forgot','confirm'].includes(mode)]
  ]){
    $(id).hidden=!visible;
    field(name).disabled=!visible||!configured;
    field(name).required=visible;
  }
  field('email').readOnly=verifying;
  field('email').disabled=!configured;
  field('code').value='';
  field('password').type='password';
  field('password').value='';
  field('password').autocomplete=mode==='login'?'current-password':'new-password';
  $('pwLabel').textContent=mode==='reset'?'新密码':'密码';
  $('revealPw').textContent='显示';
  $('options').hidden=mode!=='login';
  $('back').hidden=['login','register'].includes(mode);
  $('resend').hidden=!verifying;
  $('submit').disabled=!configured;
  $('revealPw').disabled=!configured;
  if(!configured){
    $('service').hidden=false;
    $('service').textContent='邮箱服务尚未配置。你可以先返回首页，以游客身份练习力学。';
  }
}
for(const b of $('modes').children)b.onclick=()=>show(b.dataset.mode);
$('forgot').onclick=()=>show('forgot');
$('back').onclick=()=>show('login');
$('revealPw').onclick=()=>{
  const hidden=field('password').type==='password';
  field('password').type=hidden?'text':'password';
  $('revealPw').textContent=hidden?'隐藏':'显示';
};
function cooldown(){
  clearInterval(timer);
  until=Date.now()+60000;
  function tick(){
    const sec=Math.ceil((until-Date.now())/1000);
    $('resend').disabled=sec>0;
    $('resend').textContent=sec>0?sec+' 秒后可重发':'重新发送验证码';
    if(sec<=0)clearInterval(timer);
  }
  tick();
  timer=setInterval(tick,1000);
}
async function run(fn){
  if(busy||!configured)return;
  busy=true;
  $('error').textContent='';
  $('modes').inert=form.inert=true;
  try{
    const db=await connection();
    await fn(db,field('email').value.trim());
  }catch(e){
    $('error').textContent=explain(e);
  }finally{
    busy=false;
    $('modes').inert=form.inert=false;
  }
}
$('resend').onclick=()=>run(async(db,email)=>{
  if(mode==='confirm')await authData(db.auth.resend({type:'signup',email}));
  else await authData(db.auth.resetPasswordForEmail(email));
  cooldown();
  $('hint').textContent='请查收新邮件，输入最新的验证码。';
});
function enter(){
  form.reset();
  changedSession();
  location.replace(home);
}
form.onsubmit=e=>{
  e.preventDefault();
  run(async(db,email)=>{
    const password=field('password').value,token=field('code').value.trim();
    if(mode==='forgot'){
      await authData(db.auth.resetPasswordForEmail(email));
      show('reset');cooldown();return;
    }
    if(mode==='reset'){
      const temp=await shortSession();
      await authData(temp.auth.verifyOtp({email,token,type:'recovery'}));
      try{await authData(temp.auth.updateUser({password}));}
      finally{await temp.auth.signOut().catch(()=>{});}
      show('login','密码已重置，请使用新密码登录。');return;
    }
    remember(mode==='login' && field('remember').checked);
    if(mode==='login'){
      const result=await db.auth.signInWithPassword({email,password});
      if(result.error?.code==='email_not_confirmed'){
        await authData(db.auth.resend({type:'signup',email}));
        show('confirm');cooldown();return;
      }
      await authData(result);
    }else if(mode==='register'){
      const name=field('name').value.trim();
      if(!name)throw Error('请填写昵称。');
      const result=await authData(db.auth.signUp({email,password,options:{data:{name}}}));
      if(!result.session){show('confirm');cooldown();return;}
    }else{
      await authData(db.auth.verifyOtp({type:'email',email,token}));
    }
    enter();
  });
};
show(location.hash==='#register'?'register':'login',args.has('expired')?'账号已停用或登录已过期，请重新登录。':'');
if(configured){
  try{
    const db=await connection();
    if((await authData(db.auth.getSession())).session)location.replace(home);
  }catch(e){$('error').textContent=explain(e);}
}
