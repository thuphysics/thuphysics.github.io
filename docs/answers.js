import { get, save, announceLists } from './progress.js';
export { onAnswerChange } from './progress.js';

export function hasAnswer(q) {
  const a = get(q);
  return !!(a.pick || a.text || a.grade);
}

function draft(q, pick, text) {
  const a = get(q);
  if (a.grade) return;
  Object.assign(a, {pick,text});
  save({op:'draft',id:q.id,pick,text});
}
export function chooseOption(q,option) { draft(q,option,null); }
export function saveDraft(q,text) { draft(q,null,text); }

export function gradeAnswer(q,correct) {
  const a = get(q);
  if (a.grade) return;
  a.grade = correct ? 'correct' : 'incorrect';
  a.wrong = !correct;
  save({op:'grade',id:q.id,pick:a.pick,text:a.text || '',grade:a.grade});
  announceLists();
}

export function clearAnswers(questions,redo=false) {
  const items = [];
  for (const q of questions) {
    if (!hasAnswer(q)) continue;
    const a = get(q);
    a.pick = a.text = a.grade = null;
    items.push({id:q.id});
  }
  if (items.length) save(redo ? {op:'redo',id:items[0].id} : {op:'clear',items});
}

export function gradeLabel(grade) {
  return grade === 'correct' ? '已做 · 答对' : grade === 'incorrect' ? '已做 · 答错' : '未判分';
}

// 展开解析只控制可见性。已判分的题目即使收起解析，也保留选项配色和锁定状态。
export function syncAnswers(container, q, expanded) {
  const { pick, grade } = get(q);
  const locked = !!grade || expanded;
  for (const button of container.querySelectorAll('[data-opt]')) {
    const chosen = button.dataset.opt === pick;
    const correct = button.dataset.opt === q.answers[0];
    button.setAttribute('aria-pressed', String(chosen));
    button.setAttribute('aria-disabled', String(locked));
    // 整卷内仍允许点击选项图片放大。
    button.disabled = locked && !button.querySelector('img');
    button.classList.toggle('picked', !grade && chosen);
    button.classList.toggle('yes', correct && (!!grade || (expanded && !pick)));
    button.classList.toggle('no', !!grade && chosen && !correct);
  }
  for (const button of container.querySelectorAll('[data-grade]')) {
    button.setAttribute('aria-pressed', String(button.dataset.grade === grade));
    button.disabled = !!grade;
  }
}

export function selfCheck() {
  return '<div class="self-check" role="group" aria-label="自评结果">' +
    '<span>自行核对</span>' +
    '<button class="plain" data-grade="correct">答对了</button>' +
    '<button class="plain" data-grade="incorrect">答错了</button></div>';
}
