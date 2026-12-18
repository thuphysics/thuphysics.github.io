import { $,esc,showDialog } from './common.js';
import { user,community,sendFeedback,downloadFeedback } from './api.js';
import { lookupAny } from './bank.js';
const email='thuphysics@163.com';
const kinds={tsinghua:'经典题库',workbook:'模拟习题',exams:'考试真题'};
export function label(q){
  return (q.paper ? q.source_topic+' · 第'+q.no+'题' : kinds[q.slug]+' · '+String(q.number).padStart(4,'0'))+'　'+q.title;
}
const formats={pdf:'application/pdf',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',txt:'text/plain',zip:'application/zip',
  docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation'};
const fileTypes=Object.keys(formats).map(k=>'.'+k).join(',');
const address=subject=>`<a class="mail" href="mailto:${email}?subject=${encodeURIComponent(subject||'清格物 · 意见建议')}">${email}</a>`;
function composer(q){
  return `<div class="compose">${q?`<div class="context">${esc(label(q))}</div>`:''}
    <form>
      <label>${q?'反馈内容':'留言'}<textarea name="note" rows="4" maxlength="4000" placeholder="${q?'请描述题干、答案或解析中的问题，也欢迎提供修改建议。':'告诉我们你的建议，或简单介绍你分享的资料。'}"></textarea></label>
      <label>上传资料 <small>可选，每次 1 份，最多 10 MB</small><input type="file" accept="${fileTypes}" name="attachment"></label>
      <small>支持 PDF、图片、DOCX、PPTX、TXT 和 ZIP。请仅上传有权分享的资料。反馈和附件仅你与管理员可查看。</small>
      <div class="form-foot"><span role="status"></span><button class="primary">提交反馈</button></div>
    </form></div>`;
}
function wire(root,q,done){
  const form=root.querySelector('.compose form'),button=form.querySelector('button'),note=form.querySelector('[role=status]');
  form.onsubmit=async e=>{
    e.preventDefault();e.stopPropagation();
    if(form.inert)return;
    const body=form.elements.note.value.trim(),file=form.elements.attachment.files[0];
    const ext=file?.name.split('.').pop().toLowerCase();
    note.className='error';
    if(!body&&!file){note.textContent='请填写内容或选择资料。';return;}
    if(file&&(!Object.hasOwn(formats,ext)||!file.size||file.size>10485760||file.name.length>140)){
      note.textContent='请检查文件格式、文件名和大小，不能上传空文件。';return;
    }
    form.inert=true;button.disabled=true;note.textContent='';button.textContent='正在提交…';
    try{
      const ok=await sendFeedback({question:q?.id,label:q?label(q):undefined,body},file,formats[ext]);
      form.reset();
      note.className=ok?'success':'error';
      note.textContent=ok?'提交成功，感谢你的反馈。':'留言已登记，但附件上传失败。请重新选择文件单独提交。';
      if(ok&&q){
        root.querySelector('.compose').innerHTML='<p class="context" role="status">反馈已提交。可在「我的 → 联系我们」查看处理状态。</p>';
      }
      done?.();
    }catch(err){note.textContent=err.message;}
    finally{form.inert=false;button.disabled=false;button.textContent='提交反馈';}
  };
}
export function initFeedback(){
  function open(q){
    const title=q?'题目反馈':'联系我们';
    if(!user){
      showDialog(title,`${q?`<p>${esc(label(q))}</p>`:''}<p>联系邮箱　${address(q?label(q):'')}</p>
      <p>登录后可以在线提交反馈、上传资料并查看处理状态。</p>
      <div class="guest-cta"><a href="./login.html">登录</a><a href="./login.html#register">注册账号</a></div>`);
      return;
    }
    showDialog(title,composer(q));
    wire($('dbody'),q);
  }
  $('guestContact').onclick=()=>open(null);
  document.addEventListener('click',e=>{
    const b=e.target.closest('button[data-feedback]');
    if(b)open(lookupAny(b.dataset.feedback));
  });
  $('dlg').addEventListener('cancel',e=>{if($('dbody').querySelector('form[inert]'))e.preventDefault();});
}
export async function messages({root,act,current,openQuestion,admin=false}){
  let offset=0,request=0;
  root.innerHTML=`<div class="work-row"><h3>${admin?'反馈与资料':'我的反馈'}</h3>
    <select aria-label="反馈类型"><option value="">全部类型</option><option>题目反馈</option><option>意见建议</option><option>资料分享</option></select>
    <button class="outline" data-pending aria-pressed="false">只看待处理</button></div><div class="thread"></div>`;
  const list=root.querySelector('.thread'), filter=root.querySelector('select'),pending=root.querySelector('[data-pending]');
  const render=async()=>{
    const id=++request;
    try{
      const rows=await community(admin?'inbox':'mine',{offset,kind:filter.value,pending:pending.getAttribute('aria-pressed')==='true'});
      if(id!==request||!current()||!root.isConnected)return;
      if(!rows.length&&offset){offset-=20;return render();}
      list.innerHTML=(rows.slice(0,20).map((r,i)=>{
        const q=lookupAny(r.question);
        return `<div class="message">
          <div class="work-row"><b>${esc(r.kind)}</b><span class="chip ${r.handled?'resolved':''}">${r.handled?'已处理':'待处理'}</span>
            <small>${new Date(r.stamp).toLocaleString('zh-CN')}</small></div>
          ${admin?`<small>${esc(r.name||'已注销账号')}　${esc(r.email||'')}</small>`:''}
          ${r.question?`<button class="question-link" data-jump="${i}" ${!q||q.removed?'disabled':''}>${esc(r.label||(q?label(q):r.question))} ${q&&!q.removed?'›':'（已删除）'}</button>`:''}
          <div class="message-body">${esc(r.body||'')}</div>
          <div class="work-row">${r.path?`<button class="outline file" data-file="${i}">下载 · ${esc(r.filename)}</button>`:r.filename?'<small>附件未上传</small>':''}
            ${admin?`<button class="outline" data-flag="${i}">${r.handled?'恢复待处理':'标记已处理'}</button>`:''}</div>
        </div>`;
      }).join('')||'<p class="quiet">暂无反馈。</p>')+pager(offset,rows.length>20);
      list.onclick=e=>{
        const d=e.target.closest('button')?.dataset;
        if(!d)return;
        if(d.jump)openQuestion(lookupAny(rows[d.jump].question));
        if(d.file)act(()=>downloadFeedback(rows[d.file].path,rows[d.file].filename));
        if(d.flag)act(async()=>{const r=rows[d.flag];await community('handle',{id:r.id,handled:!r.handled});await render();});
        if(d.step){offset+=+d.step;render();root.scrollIntoView({block:'start'});}
      };
    }catch(error){if(id===request)list.textContent=error.message;}
  };
  filter.onchange=()=>{offset=0;render();};
  pending.onclick=()=>{pending.setAttribute('aria-pressed',String(pending.getAttribute('aria-pressed')!=='true'));filter.onchange();};
  await render();
  return render;
}
export function pager(offset,more){
  return offset||more?`<div class="work-row pages"><button class="outline" data-step="-20" ${offset?'':'disabled'}>上一页</button>
    <small>第 ${offset/20+1} 页</small><button class="outline" data-step="20" ${more?'':'disabled'}>下一页</button></div>`:'';
}
export async function contactPage(ctx){
  ctx.body.innerHTML=`<section><div class="work-row"><h3>联系我们</h3>${address()}</div>${composer()}</section><section id="myMessages"></section>`;
  const refresh=messages({...ctx,root:$('myMessages')});
  wire(ctx.body,null,async()=>{(await refresh)();});
  await refresh;
}
