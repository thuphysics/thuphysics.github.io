import { $, esc } from './common.js';
import { connection } from './auth.js';

const storage = async () => (await connection()).storage.from('qgw-handouts');
const limit = 20 * 1024 * 1024;
const opticsVideo = 'https://cloud.tsinghua.edu.cn/d/aea1d0c55e4f4a8ea92c/';

// Storage keys must be ASCII. Keep the original title and page count with the
// object so an upload or deletion never needs a second, separate index write.
function describe({name, metadata}) {
  const match = /^[a-z0-9-]+_(\d+)_([\w-]+)\.pdf$/i.exec(name);
  const item = {key:name, size:Number(metadata?.size), title:name.slice(0,-4)};
  if (match) {
    try {
      const bytes = Uint8Array.from(atob(match[2].replaceAll('-','+').replaceAll('_','/')), c=>c.charCodeAt(0));
      item.title = new TextDecoder('utf-8',{fatal:true}).decode(bytes);
      item.pages = Number(match[1]);
    } catch { /* A PDF added directly in Storage can also use a plain name. */ }
  }
  return item;
}

async function listFiles() {
  const bucket = await storage();
  const files = [];
  for (let offset=0; ; offset+=100) {
    const {data,error} = await bucket.list('',{limit:100,offset,sortBy:{column:'name',order:'asc'}});
    if (error) throw error;
    for (const entry of data) {
      if (/^[\w-]+\.pdf$/i.test(entry.name)) files.push(describe(entry));
    }
    if (data.length < 100) return files;
  }
}

async function loadFile(item) {
  const {data} = (await storage()).getPublicUrl(item.key);
  const response = await fetch(data.publicUrl,{signal:AbortSignal.timeout(60000)});
  if (!response.ok) throw Error('无法读取这份讲义。');
  const file = await response.blob();
  if (!(await file.slice(0,1024).text()).includes('%PDF-')) throw Error('PDF 文件无效。');
  return file;
}

function save(item, file) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = item.title + '.pdf';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(()=>URL.revokeObjectURL(link.href),60000);
}

async function openDocument(file) {
  const pdfjs = await import('./pdfjs.js');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('./pdfjs-worker.js', import.meta.url).href;
  return pdfjs.getDocument({data:await file.arrayBuffer(), useWasm:false, isEvalSupported:false});
}

function initPreview() {
  const dialog = $('pdfView'), page = $('pdfPage'), status = $('pdfStatus'), input = $('pdfNumber');
  let file, task, pdf, drawing, number, zoom, generation = 0, frame;
  function controls() {
    input.value = number;
    input.max = $('pdfTotal').textContent = pdf?.numPages || '–';
    input.disabled = !pdf;
    $('pdfPrev').disabled = !pdf || number <= 1;
    $('pdfNext').disabled = !pdf || number >= pdf.numPages;
    $('pdfLess').disabled = !pdf || zoom <= 1;
    $('pdfMore').disabled = !pdf || zoom >= 4;
    $('pdfScale').disabled = !pdf;
    $('pdfScale').textContent = Math.round(zoom*100)+'%';
  }
  function reset() {
    generation++;
    cancelAnimationFrame(frame);
    drawing?.cancel();
    task?.destroy().catch(()=>{});
    drawing = task = pdf = file = null;
    $('pdfCanvas').width = 0;
    $('pdfCanvas').hidden = true;
    $('pdfSave').disabled = true;
    $('pdfSave').onclick = null;
  }
  async function render() {
    if (!pdf) return;
    const id = ++generation;
    drawing?.cancel();
    controls();
    try {
      const sheet = await pdf.getPage(number);
      if (generation !== id) return;
      const {width,height} = sheet.getViewport({scale:1});
      const fit = Math.min((page.clientWidth-16)/width,(page.clientHeight-16)/height);
      const scale = Math.max(0.1,fit)*zoom;
      const dpr = Math.min(devicePixelRatio || 1, 2.5, 4096/(Math.max(width,height)*scale),
        Math.sqrt(12000000/(width*height))/scale);
      const viewport = sheet.getViewport({scale:scale*dpr});
      const canvas = document.createElement('canvas');
      canvas.id = 'pdfCanvas';
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      canvas.style.width = width*scale+'px';
      canvas.setAttribute('aria-label','第 '+number+' 页');
      drawing = sheet.render({canvas,viewport});
      await drawing.promise;
      if (generation !== id) return;
      status.hidden = true;
      $('pdfCanvas').replaceWith(canvas);
      page.scrollTo(0,0);
      sheet.cleanup();
    } catch {
      if (generation !== id) return;
      $('pdfCanvas').hidden = true;
      status.hidden = false;
      status.textContent = '此页无法预览，请下载 PDF 查看。';
    }
  }
  function go(n) {
    if (!pdf) return;
    const next = Math.max(1,Math.min(pdf.numPages,Math.trunc(n)||number));
    input.value = next;
    if (number !== next) { number = next; render(); }
  }
  $('pdfPrev').onclick = ()=>go(number-1);
  $('pdfNext').onclick = ()=>go(number+1);
  input.onchange = ()=>go(input.valueAsNumber);
  input.onkeydown = e=>{ if (e.key==='Enter') input.blur(); };
  $('pdfLess').onclick = ()=>{ zoom /= 1.5; zoom = Math.max(1,zoom); render(); };
  $('pdfMore').onclick = ()=>{ zoom = Math.min(4,zoom*1.5); render(); };
  $('pdfScale').onclick = ()=>{ zoom = 1; render(); };
  dialog.onkeydown = e=>{
    if (e.target===input || !['ArrowLeft','ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    go(number+(e.key==='ArrowLeft'?-1:1));
  };
  $('pdfClose').onclick = ()=>dialog.close();
  dialog.onclose = ()=>{ if (!dialog.open) reset(); };
  new ResizeObserver(()=>{
    if (pdf && dialog.open) {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(render);
    }
  }).observe(page);
  return async item=>{
    reset();
    const id = generation;
    number = zoom = 1;
    controls();
    $('pdfName').textContent = item.title;
    status.textContent = '正在打开讲义…';
    status.hidden = false;
    dialog.showModal();
    try {
      const blob = await loadFile(item);
      if (generation !== id) return;
      file = blob;
      $('pdfSave').disabled = false;
      $('pdfSave').onclick = ()=>save(item,file);
      const pending = await openDocument(blob);
      if (generation !== id) { await pending.destroy(); return; }
      task = pending;
      const doc = await pending.promise;
      if (generation !== id) return;
      pdf = doc;
      render();
    } catch {
      if (generation === id) status.textContent = file ? '无法在线预览，请下载 PDF 查看。' : '讲义加载失败，请关闭后重试。';
    }
  };
}

export function initHandouts(admin) {
  const list = $('handoutList'), notice = $('handoutNotice'), upload = $('uploadPdf');
  const preview = initPreview();
  let files = [], loading = false, editing = false;
  const message = (text,error=false)=>{
    notice.textContent = text;
    notice.classList.toggle('error',error);
  };
  function buttons() {
    upload.disabled = editing || loading;
    list.querySelectorAll('[data-action=delete]').forEach(b=>b.disabled=editing || loading);
  }
  function draw() {
    $('handoutCount').textContent = '共 '+files.length+' 份 · 无需登录，可直接预览和下载';
    list.innerHTML = files.map(({title,pages,size},i)=>{
      const info = ['PDF', pages && pages+' 页', size && (size/1048576).toFixed(2)+' MB'].filter(Boolean);
      const video = title === '大物2期末复习（光学+量子）'
        ? `<a class="handout-video" href="${opticsVideo}" target="_blank" rel="noopener noreferrer"><svg aria-hidden="true" viewBox="0 0 20 20" width="17" height="17"><circle cx="10" cy="10" r="8.5" stroke="currentColor" stroke-width="1.5" fill="none"/><path d="M8 5.8 14 10 8 14.2Z" fill="currentColor"/></svg>讲解视频</a>`
        : '';
      return `<article class="handout" data-index="${i}">
        <span class="pdf-icon" aria-hidden="true">PDF</span>
        <div class="handout-body"><h2>${esc(title)}</h2><p class="handout-info"><span>${info.join('　·　')}</span>${video}</p></div>
        <div class="handout-actions">
          <button class="primary" data-action="preview" aria-haspopup="dialog">预览</button>
          <button class="plain" data-action="save">下载</button>
          ${admin?'<button class="danger" data-action="delete">删除</button>':''}
        </div></article>`;
    }).join('') || '<p>暂无讲义</p>';
  }
  async function refresh(success='') {
    if (loading) return;
    loading = true;
    buttons();
    message('正在读取讲义目录…');
    try {
      files = await listFiles();
      draw();
      message(success);
    } catch {
      message('讲义目录加载失败，请稍后重试。',true);
      list.innerHTML = '<button class="plain" data-action="retry">重新加载</button>';
    } finally { loading = false; buttons(); }
  }
  async function edit(text,action) {
    if (!admin || editing || loading) return;
    editing = true;
    buttons();
    message(text);
    try { await refresh(await action()); }
    catch (error) { message(error instanceof TypeError ? '网络连接失败，请刷新后重试。' : error.message,true); }
    finally { editing = false; buttons(); }
  }
  if (admin) {
    $('uploadHint').hidden = false;
    upload.hidden = false;
    upload.onclick = ()=>$('selectPdf').click();
    $('selectPdf').onchange = event=>{
      const [file] = event.target.files;
      event.target.value = '';
      if (!file) return;
      edit('正在检查并上传讲义…',async()=>{
        const title = file.name.slice(0,-4).trim();
        if (!/\.pdf$/i.test(file.name) || !file.size || !title) throw Error('请选择有效的 PDF 文件。');
        if (file.size>limit) throw Error('单份讲义不能超过 20 MB。');
        if (files.some(f=>f.title===title)) throw Error('已有同名讲义，请修改文件名后再上传。');
        const bytes = new TextEncoder().encode(title);
        if (bytes.length>150) throw Error('文件名过长，请缩短后再上传。');
        const slug = btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
        let check, pages;
        try {
          if (!(await file.slice(0,1024).text()).includes('%PDF-')) throw Error();
          check = await openDocument(file);
          pages = (await check.promise).numPages;
          if (!pages) throw Error();
        } catch { throw Error('无法读取 PDF，请检查文件是否损坏或加密。'); }
        finally { await check?.destroy(); }
        const key = `x${crypto.randomUUID()}_${pages}_${slug}.pdf`;
        const {error} = await (await storage()).upload(key,file.slice(0,file.size,'application/pdf'),
          {contentType:'application/pdf',cacheControl:'60',upsert:false});
        if (error) throw Error('上传失败，请检查管理员权限和网络后重试。');
        return '已发布《'+title+'》。';
      });
    };
  }
  list.onclick = async event=>{
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const action = button.dataset.action;
    if (action==='retry') return refresh();
    const item = files[button.closest('[data-index]').dataset.index];
    if (action==='preview') return preview(item);
    if (action==='save') {
      button.disabled = true;
      button.textContent = '下载中…';
      try { save(item,await loadFile(item)); }
      catch { message('下载失败，请刷新后重试。',true); }
      finally { button.disabled = false; button.textContent = '下载'; }
    }
    if (admin && action==='delete' && confirm('确定删除《'+item.title+'》？删除后所有人都将无法再从目录访问，且无法撤销。')) {
      edit('正在删除讲义…',async()=>{
        const {data,error} = await (await storage()).remove([item.key]);
        if (error || !data?.length) throw Error('未能删除讲义，请刷新并检查管理员权限。');
        return '已删除《'+item.title+'》。';
      });
    }
  };
  return {
    open() { $('handouts').hidden = false; if (!editing) refresh(); },
    close() { $('pdfView').close(); $('handouts').hidden = true; }
  };
}
