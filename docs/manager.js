import { user,json,community,getMeta,getQuestion } from './api.js';
import { editorRows,lookupAny } from './bank.js';
import { esc } from './common.js';
import { messages,pager,label } from './community.js';
import { learning } from './learning.js';
import { checkMath,addMath,typeset } from './typeset.js';
const rate=(a,b)=>b?Math.round(a/b*1000)/10+'%':'—';
const metric=(k,v)=>`<div><span>${k}</span><b>${v}</b></div>`;
const opt=(value,name,chosen)=>`<option value="${esc(value)}" ${value===chosen?'selected':''}>${esc(name)}</option>`;
const button=(name,attrs='',cls='outline')=>`<button type="button" class="${cls}" ${attrs}>${name}</button>`;
const resume='qgw:admin:bank';
export async function manage(ctx){
  if(user?.role!=='admin')throw Error('需要管理员权限。');
  const {body,act,current,message,openQuestion}=ctx;
  const meta=await getMeta();
  if(!current())return;
  const libs=meta.libraries;
  const books=(chosen,all=false)=>(all?opt('','全部题库',chosen):'')+libs.map(l=>opt(l.slug,l.name,chosen)).join('');
  const last=sessionStorage.getItem(resume);
  sessionStorage.removeItem(resume);
  body.innerHTML=`<div class="workspace"><nav aria-label="后台功能">
  ${['用户管理','题库管理','反馈与资料'].map((x,i)=>button(x,`data-page="${i}"`)).join('')}</nav>
  <div class="workbench"></div></div>`;
  const workspace=body.querySelector('.workspace'),root=workspace.querySelector('.workbench');
  const find=s=>root.querySelector(s);
  let seq=0,memberSearch='',filter=last?JSON.parse(last):{book:'tsinghua',term:'',archived:false,offset:0};
  async function show(i){
    const ticket=++seq;
    message('');
    workspace.querySelectorAll('[data-page]').forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.page===i)));
    root.innerHTML='<p>正在加载…</p>';body.scrollTop=0;
    try{
      if(i===0){
        const {users}=await json('admin');
        if(ticket===seq&&current())members(users);
      }else if(i===1)bank();
      else{
        root.innerHTML='<section class="inbox"></section>';
        await messages({...ctx,root:find('.inbox'),admin:true,current:()=>current()&&ticket===seq});
      }
    }catch(error){if(ticket===seq&&current())message(error.message,true);}
  }
  workspace.querySelector('nav').onclick=e=>{if(e.target.dataset.page)show(+e.target.dataset.page);};
  function members(users){
    root.innerHTML=`<div class="metrics admin-metrics">${metric('学习账号',users.length)}${metric('近 7 天登录',users.filter(u=>u.lastLogin>Date.now()-604800000).length)}${metric('已停用',users.filter(a=>a.disabled).length)}</div>
      <section><h3>用户管理</h3><input id="userSearch" type="search" aria-label="搜索用户" placeholder="搜索昵称或邮箱" value="${esc(memberSearch)}"><div class="people"></div></section>`;
    const people=find('.people');
    const render=()=>{
      people.innerHTML=users.map((u,i)=>`<div class="manage-row" ${[u.name,u.email].join(' ').toLowerCase().includes(memberSearch.toLowerCase())?'':'hidden'}>
        <div><b>${esc(u.name)} · ${u.role==='admin'?'管理员':u.disabled?'已停用':'学员'}</b><small>${esc(u.email)}</small>
        <small>最近登录 ${new Date(u.lastLogin).toLocaleDateString('zh-CN')} · 已做 ${u.done} 题</small></div>
        ${button('练习数据',`data-detail="${i}"`)}
        ${u.role==='admin'?'':button(u.disabled?'启用':'停用',`data-disable="${i}"`)}</div>`).join('');
      if(!people.querySelector('.manage-row:not([hidden])'))people.innerHTML='<p class="quiet">没有匹配的用户。</p>';
    };
    render();
    find('#userSearch').oninput=e=>{memberSearch=e.target.value.trim();render();};
    people.onclick=e=>{
      const d=e.target.closest('button')?.dataset;
      if(d?.detail)act(async()=>{
        const u=users[d.detail],rows=await community('practice',{id:u.id});
        if(current())practice(u,rows);
      });
      if(d?.disable){
        const u=users[d.disable];
        if(!u.disabled&&!confirm('停用「'+u.name+'」后，将无法加载新题目或同步记录。已保存的数据会保留。确认停用？'))return;
        act(async()=>{await json('admin/disable',{id:u.id,disabled:!u.disabled});await show(0);message(u.disabled?'账号已启用。':'账号已停用。');});
      }
    };
  }
  function practice(u,rows){
    const data=learning(meta,rows.map(r=>[r.id,r]));
    const done=rows.filter(r=>r.grade),ok=done.filter(r=>r.grade==='correct').length;
    body.scrollTop=0;
    root.innerHTML=`<section><div class="work-row">${button('‹ 返回用户','data-back')}<b>${esc(u.name)}</b><small>${esc(u.email)}</small></div>
      <div class="metrics">${metric('已做',done.length)}${metric('正确率',rate(ok,done.length))}${metric('错题',rows.filter(r=>r.wrong).length)}${metric('收藏',rows.filter(r=>r.fav).length)}</div>
      <p>近 28 天练习 ${data.days.filter(d=>d.total).length} 天 · 今天完成 ${data.days.at(-1).total} 题</p>
      ${data.stats.map(b=>`<div class="breakdown"><b>${esc(b.name)}</b><span>答对 ${b.correct} / 已做 ${b.done}</span><strong>${rate(b.correct,b.done)}</strong></div>`).join('')}
      <details><summary>查看章节正确率</summary>${data.chapters.map(c=>`<div class="breakdown"><b>${esc(c.name)}</b><span>${c.correct} / ${c.done}</span><strong>${rate(c.correct,c.done)}</strong></div>`).join('')||'<p>暂无已判分的题目。</p>'}</details>
      </section><section><h3>逐题记录</h3><div class="work-row"><select aria-label="记录所属题库">${books('',true)}</select><select aria-label="记录筛选" id="gradeFilter">
      <option value="">全部记录</option><option value="correct">答对</option><option value="incorrect">答错</option><option value="wrong">错题本</option><option value="fav">收藏夹</option></select></div><div class="records"></div></section>`;
    find('[data-back]').onclick=()=>show(0);
    const list=find('.records');
    const render=(offset=0)=>{
      const book=find('select').value,f=find('#gradeFilter').value;
      const all=rows.filter(r=>(!book||lookupAny(r.id)?.slug===book)&&(!f||r.grade===f||r[f]));
      list.innerHTML=(all.slice(offset,offset+20).map(r=>{
        const q=lookupAny(r.id);
        return `<div class="message"><button class="question-link" data-id="${esc(r.id)}" ${q&&!q.removed?'':'disabled'}>${esc(q?label(q):r.id)} ${q&&!q.removed?'›':'（已删除）'}</button>
        <small>${r.grade==='correct'?'答对':r.grade?'答错':'未判分'}${r.wrong?' · 错题':''}${r.fav?' · 已收藏':''}　${r.updated?new Date(r.updated).toLocaleString('zh-CN'):''}</small>
        ${r.grade?`<div class="message-body">作答　${esc(r.pick||r.text||'仅自评')}</div>`:''}</div>`;
      }).join('')||'<p>暂无对应的练习记录。</p>')+pager(offset,all.length>offset+20);
      list.onclick=e=>{const d=e.target.closest('button')?.dataset;if(d?.id)openQuestion(lookupAny(d.id));if(d?.step){render(offset+Number(d.step));list.scrollIntoView();}};
    };
    root.querySelectorAll('select').forEach(s=>s.onchange=()=>render());render();
  }
  function bank(){
    body.scrollTop=0;
    root.innerHTML=`<section><div class="work-row"><h3>题库管理</h3>${button('＋ 新增题目','data-new','primary')}</div>
    <div class="work-row bank-filters"><select aria-label="管理题库">${books(filter.book)}</select><input type="search" aria-label="搜索题库" placeholder="题号、标题、题干或知识点" value="${esc(filter.term)}">
    ${button('回收站','data-bin aria-pressed="'+filter.archived+'"')}</div>
    <div class="bank-results"></div></section>`;
    const list=find('.bank-results');
    find('[data-new]').onclick=()=>edit(null);
    const render=()=>{
      const term=filter.term.toLowerCase().trim();
      const all=editorRows().filter(q=>q.slug===filter.book&&!!q.removed===filter.archived&&
        (!term||[label(q),q.id,q.chapter,...q.knowledge,q.stem].join(' ').toLowerCase().includes(term))).sort((a,b)=>a.number-b.number);
      if(filter.offset>=all.length)filter.offset=0;
      const visible=all.slice(filter.offset,filter.offset+20);
      list.innerHTML=`<p>${filter.archived?'已删除':'使用中'} · 共 ${all.length} 题</p>`+visible.map((q,i)=>`<div class="manage-row">
        <div><b>${esc(label(q))}</b><small>${esc(q.chapter)} · ${esc(q.type)} · ${esc(q.difficulty)}</small></div>
        ${q.removed?button('恢复',`data-restore="${i}"`):button('编辑',`data-edit="${i}"`)+button('删除',`data-remove="${i}"`,'danger')}</div>`).join('')+pager(filter.offset,filter.offset+20<all.length);
      list.onclick=e=>{
        const d=e.target.closest('button')?.dataset;if(!d)return;
        if(d.step){filter.offset+=Number(d.step);render();body.scrollTop=0;return;}
        if(d.edit){act(()=>edit(visible[d.edit]));return;}
        const q=visible[d.restore||d.remove||d.confirmRemove];
        if(!q)return;
        if(!d.restore&&!d.confirmRemove){
          const row=e.target.closest('.manage-row');
          row.innerHTML='<div><b>'+esc(q.title)+'</b><small>移入回收站后可恢复，历史作答会保留。</small></div>'+button('取消','data-cancel')+button('确认移除','data-confirm-remove="'+d.remove+'"','danger');
          row.querySelector('[data-cancel]').onclick=render;
          return;
        }
        act(async()=>{await community(d.restore?'restore':'remove',{id:q.id,version:q.version||0});reload(d.restore?'题目已恢复。':'已移入回收站。');});
      };
    };
    find('select').onchange=e=>{filter.book=e.target.value;filter.offset=0;render();};
    find('input').oninput=e=>{filter.term=e.target.value;filter.offset=0;render();};
    find('[data-bin]').onclick=e=>{filter.archived=!filter.archived;filter.offset=0;e.currentTarget.setAttribute('aria-pressed',String(filter.archived));render();};
    render();
  }
  function reload(notice){
    sessionStorage.setItem(resume,JSON.stringify({...filter,notice}));
    location.reload();
  }

  async function edit(q){
    if(q)addMath((await getQuestion(q.id)).math);
    if(!current())return;
    body.scrollTop=0;
    const field=(name,title,text='',rows=0,attrs='')=>`<label>${title}${rows?
      `<textarea name="${name}" rows="${rows}" ${attrs}>${esc(text)}</textarea>`:
      `<input name="${name}" value="${esc(text)}" ${attrs}>`}</label>`;
    const select=(k,h,choices,v)=>`<label>${h}<select name="${k}">${choices.map(x=>opt(x,x,v)).join('')}</select></label>`;
    const fixed=q?'disabled':'';
    root.innerHTML=`<section><div class="work-row">${button('‹ 返回题库','data-back')}<h3>${q?'编辑题目':'新增题目'}</h3></div>
      <form class="editor">
        <div class="pair"><label>所属题库<select name="slug" ${fixed}>${books(q?.slug||filter.book)}</select></label>
        ${field('title','目录小标题',q?.title,0,'maxlength="80" required')}</div>
        <div class="pair exam-fields"><label>所属试卷<select name="paper" ${fixed}>${libs[2].papers.map(p=>opt(p.id,p.title,q?.paper)).join('')}</select></label>
        ${field('score','分值',q?.score||0,0,'type="number" min="0" max="100" step="0.5"')}</div>
        <div class="pair"><label>章<select name="chapter"></select></label><label>节<select name="part"></select></label></div>
        <small class="access"></small>
        <div class="pair">${select('type','题型',['选择题','填空题','简答题','计算题','证明题','作图题','改错题'],q?.type)}
          ${select('difficulty','难度',['易','中','难'],q?.difficulty||'中')}</div>
        ${field('knowledge','知识点（用逗号分隔）',q?.knowledge.join('，'),0,'required')}
        ${field('stem','题干',q?.stem,5,'required')}
        <small>可用 $…$ 输入行内公式。${q?'原题插图和表格会保留，修改只影响当前题目。':'题号在保存时自动分配。'}</small>
        <div class="choices-edit"><h3>选项</h3>
          ${[...'ABCDEF'].map(k=>field('opt'+k,k+(q?.option_figures[k]?'（保留原图）':''),q?.options[k],1,q?.option_figures[k]?'readonly':'')).join('')}
          ${select('answer','正确选项',[...'ABCDEF'],q?.answers[0])}</div>
        <div class="written">${field('answers','参考答案（多项答案用空行分隔）',q&&!Object.keys(q.options).length?q.answers.join('\n\n'):'',3)}</div>
        ${field('explanation','解析',q?.explanation,5)}
        <details ${q?.parameters||q?.after_options?'open':''}><summary>补充条件与选项附注</summary>
        ${field('parameters','参数',q?.parameters,2)}${field('after_options','选项附注',q?.after_options,2)}</details>
        <div class="preview" hidden></div>
        <div class="form-foot">${button('预览','data-preview')}<button class="primary">保存并发布</button></div>
      </form></section>`;
    const form=find('form'),f=form.elements,val=k=>f.namedItem(k).value.trim();
    const lib=()=>libs.find(l=>l.slug===val('slug'));
    const chapter=()=>lib().catalog.find(c=>c.title===val('chapter'));
    function sections(){
      f.part.innerHTML=chapter().sections.map(s=>opt(s.title,s.title,q?.sections[0])).join('');
      find('.access').textContent=lib().slug==='tsinghua'&&chapter().subject==='力学'?'此题对游客公开。':'此题仅登录后可见。';
    }
    function chapters(){
      const visible=lib().catalog.filter(c=>!q||q.slug!=='tsinghua'||(c.subject==='力学')===(lib().catalog.find(k=>k.title===q.chapter).subject==='力学'));
      f.chapter.innerHTML=visible.map(c=>opt(c.title,c.subject+' · '+c.title,q?.chapter)).join('');
      find('.exam-fields').hidden=val('slug')!=='exams';sections();
    }
    const choice=()=>val('type')==='选择题';
    function toggle(){find('.choices-edit').hidden=!choice();find('.written').hidden=choice();}
    f.slug.onchange=chapters;f.chapter.onchange=sections;f.type.onchange=toggle;chapters();toggle();
    function extract(){
      const options={};
      if(choice()){
        for(const k of 'ABCDEF')if(val('opt'+k)||q?.option_figures[k])options[k]=val('opt'+k);
        const letters=Object.keys(options).join('');
        if(letters.length<2||!'ABCDEF'.startsWith(letters)||!Object.hasOwn(options,val('answer')))
          throw Error('请从 A 开始连续填写至少两个选项，并检查正确选项。');
      }
      const answers=choice()?[val('answer')]:val('answers').split(/\n\s*\n/).map(x=>x.trim()).filter(Boolean);
      const knowledge=[...new Set(val('knowledge').split(/[,，、\n]/).map(x=>x.trim()).filter(Boolean))];
      if(!answers.length||!knowledge.length||!val('title')||!val('stem'))throw Error('请填写标题、知识点、题干和参考答案。');
      const c={knowledge,options,answers,sections:[val('part')]};
      for(const k of ['type','difficulty','chapter','title','stem','explanation','parameters','after_options'])c[k]=val(k);
      if(val('slug')==='exams')c.score=Number(val('score'));
      for(const s of [c.stem,c.explanation,c.parameters,c.after_options,...Object.values(options),...answers])checkMath(s);
      return c;
    }
    find('[data-preview]').onclick=()=>{
      try{
        const c=extract(),out=find('.preview');message('');
        out.hidden=false;
        out.innerHTML=`<h3>${esc(c.title)}</h3><div>${typeset(c.stem,'stem')}</div>${Object.entries(c.options).map(([k,v])=>`<p>${k}　${typeset(v||'（选项图）','option')}</p>`).join('')}
         <h4>参考答案</h4>${c.answers.map(v=>typeset(v,'answer')).join('<br>')}<h4>解析</h4>${typeset(c.explanation,'method')}`;
        out.scrollIntoView({block:'nearest'});
      }catch(err){message(err.message,true);}
    };
    find('[data-back]').onclick=()=>{message('');bank();};
    form.onsubmit=e=>{
      e.preventDefault();e.stopPropagation();
      act(async()=>{
        const content=extract(),slug=val('slug');
        if(q&&q.answers.join('\n')!==content.answers.join('\n')&&!confirm('答案已更改，历史成绩会保留。确认发布？'))return;
        const result=await community(q?'edit':'create',{slug,id:q?.id,version:q?.version||0,paper:Number(val('paper')),content});
        filter={book:slug,term:q?'':content.title,archived:false,offset:q?filter.offset:0};
        reload(q?'修改已发布。':'已新增题目 · '+(result.no?'卷内第 '+result.no+' 题':String(result.number).padStart(4,'0')));
      });
    };
  }
  await show(last?1:0);
  if(last&&current())message(filter.notice||'已更新。');
}
