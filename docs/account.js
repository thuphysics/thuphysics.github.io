import { $, esc } from './common.js';
import { json, user, changedSession, restart } from './api.js';
import { contactPage } from './community.js';
import { saved } from './progress.js';

const rate = (ok,n) => n ? Math.round(ok*1000/n)/10 + '%' : '—';
const date = time => new Date(time).toLocaleDateString('zh-CN');
const ratio = (a,b) => b ? (a/b*100).toFixed(1) : '0';
const empty = text => '<p class="quiet">' + text + '</p>';
const metric = (label,value) => `<div><span>${label}</span><b>${value}</b></div>`;

function learning(data) {
  const total = key => data.stats.reduce((sum,b)=>sum+b[key],0);
  const done = total('done'), correct = total('correct');
  const bar = b => `<button class="book-row" data-book="${b.slug}">
    <strong>${esc(b.name)}</strong><span>${b.done} / ${b.count} 题</span>
    <progress max="${b.count}" value="${b.done}" aria-label="${esc(b.name)}"></progress>
    <span>正确率 ${rate(b.correct,b.done)} ›</span>
    </button>`;
  const item = q => `<button class="recent-row" data-book="${q.slug}" data-question-id="${esc(q.id)}">
    <span><b>${esc(q.title)}</b><small>${esc(q.label)}</small></span>
    <span class="last-grade ${q.grade||''}">${q.grade==='correct'?'答对':q.grade?'答错':'草稿'} ›</span></button>`;
  const detail = b => `<div class="breakdown"><b>${esc(b.name)}</b><span>答对 ${b.correct} / ${b.done} 题</span>
    <strong>${rate(b.correct,b.done)}</strong></div>`;
  const days = data.days.map(({day,total})=>`<span class="day level-${total===0?0:total<5?1:total<15?2:3}"
    title="${day} · ${total} 题" aria-label="${day} 完成 ${total} 题">${total||'·'}</span>`).join('');
  const active = data.days.filter(d=>d.total).length;
  return `<div class="metrics">
    ${metric('已做题目',done)}${metric('未做题目',total('count')-done)}
    ${metric('答对题目',correct)}${metric('正确率',rate(correct,done))}
    </div>
    <div class="quick">
      <button data-review="错题">错题本 <b>${data.wrong}</b> ›</button>
      <button data-review="收藏">收藏夹 <b>${data.fav}</b> ›</button>
    </div>
    <section><h3>各题库进度</h3>${data.stats.map(bar).join('')}</section>
    <section><h3>最近练习</h3>${data.recent.map(item).join('')||empty('开始答题后，可以从这里回到最近练过的题目。')}</section>
    <section><h3>近 28 天 <small>练习了 ${active} 天 · 今天 ${data.days.at(-1).total} 题</small></h3>
      <div class="days">${days}</div>
      <div class="day-label"><span>${data.days[0].day.slice(5)}</span><span>每天完成的题数，同题当天只计一次</span><span>今天</span></div>
    </section>
    <section><h3>易错知识点</h3>${data.weak.map(detail).join('')||empty('暂时没有答错的知识点。')}</section>
    <section><h3>章节正确率</h3>${data.chapters.map(detail).join('')||empty('完成判分后显示各章节的正确率。')}</section>`;
}

function settings() {
  return `<section><h3>个人资料</h3>
      <form data-action="profile"><label>昵称<input name="name" maxlength="24" value="${esc(user.name)}" required></label>
      <button class="primary">保存昵称</button></form></section>
    <section><h3>更改密码</h3><p>请验证当前密码，并设置至少 10 个字符的新密码。</p>
      <form data-action="password">
      <label>当前密码<input name="current" type="password" autocomplete="current-password" minlength="10" maxlength="128" required></label>
      <label>新密码<input name="password" type="password" autocomplete="new-password" minlength="10" maxlength="128" required placeholder="至少 10 个字符"></label>
      <button class="primary">更改密码</button></form></section>
    <section><h3>我的数据</h3><p>草稿、答题结果、收藏和错题随账号同步。管理员可查看注册信息、登录时间、已提交的作答、错题、收藏以及你主动发送的反馈和资料。未提交的草稿仅供自己查看。清除部分作答记录，请在题目目录中筛选后点「清除记录」。</p>
    ${user.role==='admin'?'':`<details><summary>注销账号</summary><p>这会永久删除当前账号及其在线答题记录、收藏和错题，无法撤销。已提交的反馈和资料会保留。</p>
      <form data-action="delete"><label>当前密码<input name="current" type="password" autocomplete="current-password" required></label>
      <button class="danger">注销并删除记录</button></form></details>`}
    </section>`;
}

export function initAccount({visit,openReview}) {
  const dialog = $('account'), body = $('accountBody'), note = $('accountNote');
  let panel, ticket=0, busy=false;
  function identity() {
    $('displayName').textContent = user.name + (user.role==='admin'?' · 管理员':'');
    $('accountMail').textContent = user.email;
    $('avatar').textContent = [...user.name][0];
    $('myAccount').title = user.name + ' · 学习中心';
  }
  identity();
  $('accountNav').querySelector('[data-panel=admin]').hidden = user.role !== 'admin';
  function message(text,error=false) {
    note.textContent = text;
    note.classList.toggle('error',error);
  }
  async function show(next) {
    const seq = ++ticket;
    panel = next;
    message('');
    for(const b of $('accountNav').children) b.setAttribute('aria-pressed',String(b.dataset.panel===panel));
    body.scrollTop=0;
    body.innerHTML=empty('正在加载…');
    try {
      await saved();
      const current=()=>ticket===seq && dialog.open;
      const openQuestion=q=>{dialog.close();visit(q.slug,'全部',q.id);};
      dialog.classList.toggle('managing',panel==='admin');
      if(panel==='admin'){
        const {manage}=await import('./manager.js');
        if(current())await manage({body,act,message,current,openQuestion});
        return;
      }
      if(panel==='contact'){
        if(current())await contactPage({body,act,message,current,openQuestion});
        return;
      }
      const html = panel === 'settings' ? settings() : learning(await json('learning'));
      if (ticket!==seq || !dialog.open) return;
      body.innerHTML=html;
      body.scrollTop=0;
    } catch(error) {
      if (seq===ticket) {
        message(error.message,true);
        body.innerHTML='<button id="reloadPanel">重新加载</button>';
        $('reloadPanel').onclick=()=>show(panel);
      }
    }
  }
  async function act(fn) {
    if (busy) return;
    busy=true;
    body.inert=$('accountNav').inert=true;
    message('');
    try { await saved(); await fn(); }
    catch(error) { message(error.message,true); }
    finally { body.inert=$('accountNav').inert=busy=false; }
  }
  $('myAccount').onclick=()=>{dialog.showModal();show('learn');};
  if(user.role==='admin'&&sessionStorage.getItem('qgw:admin:bank')){
    dialog.showModal();show('admin');
  }
  $('closeAccount').onclick=()=>{if (!busy) dialog.close();};
  dialog.oncancel=e=>{if(busy)e.preventDefault();};
  dialog.onclose=()=>{ticket++;body.replaceChildren();message('');};
  $('signOut').onclick=()=>act(async()=>{await json('logout',{});changedSession();restart();});
  $('accountNav').onclick=e=>{if(e.target.dataset.panel)show(e.target.dataset.panel);};
  body.onclick=e=>{
    const b=e.target.closest('button');
    if(!b) return;
    const d=b.dataset;
    if (d.book) {
      dialog.close();
      visit(d.book,'全部',d.questionId);
    } else if (d.review) {
      dialog.close();
      openReview(d.review);
    }
  };
  body.onsubmit=e=>{
    e.preventDefault();
    const form=e.target, action=form.dataset.action;
    if(!action)return;
    const data=Object.fromEntries(new FormData(form));
    if (action==='delete' && !confirm('确定永久注销账号并删除所有在线记录吗？')) return;
    act(async()=>{
      await json(action,data);
      if(action==='profile'){
        user.name=data.name.trim();identity();message('昵称已更新。');
      } else if(action==='password'){
        form.reset();message('密码已更新。');
      } else {changedSession();restart();}
    });
  };
}
