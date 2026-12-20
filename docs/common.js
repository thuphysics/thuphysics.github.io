import { assetUrl } from './api.js';
export const $ = (id) => document.getElementById(id);
export const pad = (n) => String(n).padStart(4, '0');
export const esc = (value) =>
  String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
export const displayNo = (q) => (q.no != null ? esc(q.no) : pad(q.number));
export function problem(error) {
  console.error(error);
  return error instanceof TypeError || error.name === 'TimeoutError'
    ? '资源加载失败，请检查网络后重试。'
    : error.message;
}
export function report(error) {
  showDialog('操作未完成', '<p>' + esc(problem(error)) + '</p>');
}
export function pic(q, src, desc) {
  const caption = '第' + displayNo(q) + '题' + desc;
  return (
    '<img class="figure"  data-figure="' +
    src +
    '" title="点击放大" alt="' +
    esc(caption) +
    '" src="' +
    assetUrl(src) +
    '">'
  );
}
export function figure(q, k, indices) {
  const src = k === 'figure' ? q.figures : q.solution_figures;
  if (!src.length) return '';
  const kind = k === 'figure' ? '图' : '解析图';
  const selected = indices ?? src.map((_, i) => i);
  const imgs = selected.map((i) => pic(q, src[i], kind + (src.length > 1 ? '（' + (i + 1) + '）' : ''))).join('');
  return selected.length === 1 ? imgs : '<div class="panels">' + imgs + '</div>';
}
export function showFigure(img) {
  showDialog(img.alt, '<img alt="' + esc(img.alt) + '" src="' + img.src + '">');
}
export function showDialog(title, content) {
  $('dtitle').textContent = title;
  $('dbody').innerHTML = content;
  $('dlg').showModal();
  const img = $('dbody').querySelector('img');
  if (img) {
    img.onload = () => {
      const w = img.naturalWidth;
      img.style.setProperty('--zoom-width', w + 'px');
      img.style.setProperty('--zoom-wide', Math.max(w * 2, $('dbody').clientWidth * 1.7) + 'px');
    };
    img.onclick = () => img.classList.toggle('full');
    img.title = '点击切换放大比例';
  }
}
export function hideExamSide() {
  $('side').classList.remove('open');
  $('menu').setAttribute('aria-expanded', 'false');
}
