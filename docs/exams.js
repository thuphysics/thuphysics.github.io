import { getPaper, search } from './api.js';
import { get, onListsChanged } from './progress.js';
import { questionActions, syncQuestionActions, toggleQuestionList } from './review.js';
import {
  chooseOption, clearAnswers, gradeAnswer, gradeLabel, onAnswerChange, selfCheck, syncAnswers,
} from './answers.js';
import { $, esc, displayNo, figure, pic, showFigure, hideExamSide, report } from './common.js';
import {
  addMath,
  typeset,
  inlineText,
  paperFormulas,
  settleLines,
  choiceResult,
  explanationHTML,
} from './typeset.js';
let exams,
  examsById,
  requestId = 0;
let sheetRows = [];

function showSheetAnswer(article) {
  const q = sheetRows[article.dataset.index];
  if (!q) return;
  const { pick, grade } = get(q);
  const open = article.querySelector('details').open;
  syncQuestionActions(article, q);
  syncAnswers(article, q, open);
  const summary = article.querySelector('summary');
  const submit = !!pick && !grade && !open;
  summary.classList.toggle('submit', submit);
  summary.textContent = submit ? '提交答案' : open ? '收起解析' : '答案与解析';
  article.querySelector('.sheet-status').hidden = !grade;
  const label = article.querySelector('.last-grade');
  label.className = 'last-grade ' + (grade || '');
  label.textContent = grade ? gradeLabel(grade) : '';
}
const active = () => document.body.dataset.library === 'exams';
export const selectedPaper = () => Number($('whichExam').value) || 0;
const shelfHeading = (p) => (p.isMock ? '模拟卷' : p.year);
let matchingPapers = null, shelfRequest = 0, shelfTimer;
const visiblePapers = () =>
  exams.papers.filter(
    (p) =>
      (!matchingPapers || matchingPapers.has(p.id)) &&
      ['course', 'kind', 'year'].every(
        (k, i) => !$('exFilter' + i).value || $('exFilter' + i).value === p[k],
      ),
  );
// 目录和逐题练习使用同一检索规则。按试卷去重后保留原来的分组和卷序。
function searchShelf() {
  clearTimeout(shelfTimer);
  const ticket = ++shelfRequest;
  const q = $('exFind').value.trim();
  if (!q) {
    matchingPapers = null;
    drawShelf();
    return;
  }
  $('sheetCount').textContent = '检索中…';
  $('sheetResults').replaceChildren();
  shelfTimer = setTimeout(async () => {
    try {
      const result = await search('exams', { q });
      if (ticket !== shelfRequest) return;
      matchingPapers = new Set(result.items.map((row) => row.paper));
      drawShelf();
    } catch (error) {
      if (ticket !== shelfRequest) return;
      $('sheetCount').textContent = '检索失败';
      if (active() && examHome) report(error);
    }
  }, 110);
}
export let examHome = true;
function drawShelf() {
  const shown = visiblePapers();
  $('sheetCount').textContent = shown.length + ' 份';
  $('sheetResults').innerHTML =
    shown
      .map((p, i) => {
        const prev = shown[i - 1],
          boundary = prev && (p.course !== prev.course || p.kind !== prev.kind);
        const caption = [p.teacher, p.edition].filter(Boolean).join(' · ');
        return (
          '<section class="sheet-entry' +
          (boundary ? ' new-group' : '') +
          '"><div class="sheet-title"><div class="sheet-label"><span class="course">' +
          esc(p.course + ' ' + p.kind) +
          '</span>' +
          (caption ? '<span>' + esc(caption) + '</span>' : '') +
          '</div><h3>' +
          esc(shelfHeading(p)) +
          '</h3></div><div class="sheet-count">' +
          p.count +
          ' 题' +
          (p.total ? '<span>' + p.total + ' 分</span>' : '') +
          '</div><div class="sheet-actions"><button class="plain" data-practice="' +
          p.id +
          '">逐题练习</button><button class="open-sheet" data-open="' +
          p.id +
          '" aria-label="打开整卷 ' +
          esc(p.title) +
          '">打开整卷</button></div></section>'
        );
      })
      .join('') || '<p class="none">没有匹配的试卷。请更换关键词或清除筛选。</p>';
}
export function showExams(home) {
  if (!home) requestId++;
  const on = active();
  $('examNav').hidden = !on;
  $('examScope').hidden = !on;
  $('shelf').hidden = !(on && home);
  $('area').hidden = on && home;
  if (!on) return;
  examHome = home;
  $('examIndex').setAttribute('aria-pressed', String(home));
  $('examPractice').setAttribute('aria-pressed', String(!home));
  if (home) searchShelf();
}

export function cancelSheet() {
  requestId++;
  if ($('reader').open) $('reader').close();
}
export function initExams(library, { practicePaper, render, getCurrent, updateDirectory, updatePractice }) {
  exams = library;
  examsById = new Map(exams.papers.map((p) => [p.id, p]));
  for (const [i, label, k] of [
    [0, '全部课程', 'course'],
    [1, '全部类型', 'kind'],
    [2, '全部学期', 'year'],
  ]) {
    const field = $('exFilter' + i);
    field.add(new Option(label, ''));
    const values = [...new Set(exams.papers.map((p) => p[k]))];
    if (k === 'year')
      values.sort(
        (a, b) =>
          (parseInt(b) || 0) - (parseInt(a) || 0) || Number(b.endsWith('秋')) - Number(a.endsWith('秋')),
      );
    for (const v of values) field.add(new Option(v, v));
    field.onchange = drawShelf;
  }
  for (const p of exams.papers) $('whichExam').add(new Option(p.title, p.id));
  $('exFind').oninput = searchShelf;
  $('exReset').onclick = () => {
    for (const id of ['exFilter0', 'exFilter1', 'exFilter2', 'exFind']) $(id).value = '';
    searchShelf();
  };
  $('examIndex').onclick = () => {
    showExams(true);
    window.scrollTo(0, 0);
  };
  $('examPractice').onclick = () => {
    showExams(false);
    render();
    if (matchMedia('(max-width:780px)').matches && !$('side').classList.contains('open')) $('menu').click();
  };
  $('whichExam').onchange = () => practicePaper(selectedPaper());

  $('examScope').querySelector('button').onclick = () => {
    practicePaper(0);
    showExams(true);
    hideExamSide();
  };
  $('sheetResults').onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.practice) practicePaper(+b.dataset.practice);
    if (b.dataset.open) openSheet(+b.dataset.open);
  };
  $('area').addEventListener('click', (e) => {
    const b = e.target.closest('[data-exam]');
    if (!b) return;

    const now = getCurrent();
    if (!now) return;
    if (b.dataset.exam === 'whole') openSheet(now.paper, now.number);
    if (b.dataset.exam === 'scope') practicePaper(now.paper, now.id);
  });
  $('sources')
    .querySelector('a[href="#exams"]')
    .addEventListener('click', () => {
      if (active()) {
        showExams(true);
        hideExamSide();
      }
    });
  $('sheetClose').onclick = () => $('reader').close();
  $('reader').addEventListener('close', () => {
    if ($('reader').open) return;
    $('pageStack').replaceChildren();
    sheetRows = [];
    document.body.classList.remove('viewing-exam');
    if (active()) updatePractice();
  });
  onListsChanged((event) => {
    if (event.detail !== 'external' || !$('reader').open) return;
    for (const article of $('pageStack').children) {
      syncQuestionActions(article, sheetRows[article.dataset.index]);
    }
  });
  onAnswerChange((ids) => {
    if (!$('reader').open) return;
    for (const article of $('pageStack').children) {
      const q = sheetRows[article.dataset.index];
      if (!ids.has(q.id)) continue;
      article.querySelector('details').open = !!get(q).grade;
      showSheetAnswer(article);
    }
  });
  $('sheetPage').onchange = () => jumpSheet(+$('sheetPage').value);
  $('sheetPrev').onclick = () => jumpSheet(+$('sheetPage').value - 1);
  $('sheetNext').onclick = () => jumpSheet(+$('sheetPage').value + 1);
  $('sheetMode').onclick = () => {
    const all = [...$('pageStack').querySelectorAll('details')],
      to = all.some((d) => !d.open);
    const current = $('pageStack').children[+$('sheetPage').value],
      before = current.offsetTop;
    all.forEach((d) => (d.open = to));
    layoutSheet();
    $('pageStack').scrollTop += current.offsetTop - before;
    syncMode();
  };
  $('pageStack').addEventListener(
    'toggle',
    (e) => {
      if (e.target.tagName === 'DETAILS' && $('reader').open) {
        const article = e.target.closest('article');
        showSheetAnswer(article);
        syncMode();
        if (e.target.open) settleLines(article);
      }
    },
    true,
  );
  $('pageStack').addEventListener(
    'scroll',
    () => {
      let n = 0;
      for (const box of $('pageStack').children) {
        if (box.offsetTop > $('pageStack').scrollTop + 50) break;
        n = +box.dataset.index;
      }
      if ($('pageStack').scrollTop + $('pageStack').clientHeight >= $('pageStack').scrollHeight - 2)
        n = $('pageStack').childElementCount - 1;
      pageButtons(n);
    },
    { passive: true },
  );
  $('pageStack').addEventListener('click', (e) => {
    if (e.target.matches('img.figure')) return showFigure(e.target);
    const b = e.target.closest('[data-opt], [data-grade], [data-redo], [data-list-action], summary');
    if (!b) return;
    const article = b.closest('article');
    const q = sheetRows[article.dataset.index];
    if (b.dataset.listAction) {
      toggleQuestionList(q, b.dataset.listAction);
      syncQuestionActions(article, q);
      updateDirectory();
      return;
    }
    const details = article.querySelector('details');
    const a = get(q);
    if (b.matches('summary')) {
      // 只有点击本题的「提交答案」才判分。展开整卷解析不会提交未完成的题目。
      if (!details.open && a.pick && !a.grade) {
        gradeAnswer(q, a.pick === q.answers[0]);
        updateDirectory();
      }
      return;
    }
    if (b.matches('[data-redo]')) {
      clearAnswers([q],true);
      details.open = false;
    } else if (b.dataset.grade) {
      gradeAnswer(q, b.dataset.grade === 'correct');
    } else {
      if (details.open || a.grade) return;
      chooseOption(q, a.pick === b.dataset.opt ? null : b.dataset.opt);
    }
    updateDirectory();
    showSheetAnswer(article);
  });
  new ResizeObserver(() => {
    if ($('reader').open) layoutSheet();
  }).observe($('pageStack'));
}
function examOrder(q) {
  return (q.score ? q.score + ' 分' : '') + (q.code && q.code !== '—' ? '　原编号 ' + esc(q.code) : '');
}
export function examLocation(q) {
  const p = examsById.get(q.paper);
  return (
    '<div class="exam-source"><div><button data-exam="scope" title="筛选本卷">' +
    esc(p.title) +
    '</button><div>' +
    examOrder(q) +
    '</div></div><div class="where"><button data-exam="whole">打开整卷</button></div></div>'
  );
}
function sheetQuestion(q, i) {
  const paper = examsById.get(q.paper);
  const head = i === 0 ? paperFormulas(paper.header, 'header') : '',
    foot = i + 1 === paper.count ? paperFormulas(paper.footer, 'footer') : '';
  const choice = q.type === '选择题' && Object.keys(q.options).length > 0,
    correct = q.answers[0];
  const options = Object.entries(q.options)
    .map(
      ([k, v]) =>
        '<button class="choice" data-opt="' +
        k +
        '" aria-pressed="false"><b>' +
        k +
        '</b><span>' +
        (q.option_figures[k] ? pic(q, q.option_figures[k], '选项' + k) : typeset(v, 'option')) +
        '</span></button>',
    )
    .join('');
  const ans = choice
    ? choiceResult(correct, (q.answerOption ?? q.options[correct]).replace(/[；。]$/, ''))
    : q.answers
        .map((v, j) =>
          ['填空题', '简答题'].includes(q.type) && q.answers.length > 1
            ? typeset('(' + (j + 1) + ') ' + v, 'numbered')
            : typeset(v, 'answer'),
        )
        .join('<br>');
  const sol =
    '<div class="sheet-status" hidden><span class="last-grade"></span>' +
    '<button class="plain" data-redo>重做</button></div>' +
    '<details' + (get(q).grade ? ' open' : '') + '><summary>答案与解析</summary>' +
    '<section class="sheetSolution"><h2>参考答案</h2><p>' +
    ans +
    '</p>' + (choice ? '' : selfCheck()) +
    '<div class="method"><h2>解析</h2>' +
    figure(q, 'solution_figure') +
    explanationHTML(q) +
    '</div><div class="sheet-points">' +
    esc(q.knowledge.join('　·　')) +
    '</div></section></details>';
  return (
    '<article data-index="' +
    i +
    '" class="paper" data-question="' +
    q.number +
    '">' +
    head +
    '<div class="meta"><span class="num">' +
    displayNo(q) +
    '</span><span class="question-kind"><span class="tag">' +
    q.type +
    '</span><span class="level" data-level="' +
    q.difficulty +
    '">' +
    q.difficulty +
    '</span></span><small>' +
    examOrder(q) +
    '</small>' + questionActions(q) + '</div><div class="stem">' +
    typeset(q.stem, 'stem') +
    '</div>' +
    figure(q, 'figure') +
    (choice
      ? '<div class="choices' +
        (!Object.values(q.options).some(Boolean) && !Object.keys(q.option_figures).length ? ' letters' : '') +
        '">' +
        options +
        '</div>'
      : '') +
    (q.after_options ? '<div class="after-options">' + inlineText(q.after_options) + '</div>' : '') +
    (q.parameters ? '<div class="parameters"><b>参数：</b>' + inlineText(q.parameters) + '</div>' : '') +
    sol +
    foot +
    '</article>'
  );
}
function syncMode() {
  $('sheetMode').textContent = $('pageStack').querySelector('details:not([open])')
    ? '展开全部解析'
    : '收起全部解析';
}
function layoutSheet() {
  for (const node of $('pageStack').children) settleLines(node);
}
function pageButtons(i) {
  const selector = $('sheetPage');
  if (+selector.value !== i) selector.value = String(i);
  $('sheetPrev').disabled = i <= 0;
  $('sheetNext').disabled = i >= selector.length - 1;
}
function jumpSheet(n) {
  const node = $('pageStack').children[n];
  if (!node) return;
  $('pageStack').scrollTop = node.offsetTop;
  pageButtons(n);
}

async function openSheet(id, num) {
  const ticket = ++requestId;
  hideExamSide();
  try {
    const { paper: p, questions: qs, math } = await getPaper(id);
    if (ticket !== requestId || !active()) return;
    if(!qs.length)throw Error('这份试卷暂时没有题目。');
    addMath(math);
    examsById.set(id, p);
    $('sheetName').textContent = p.title;
    $('sheetNote').textContent = [qs.length + ' 题', p.total ? p.total + ' 分' : '']
      .filter(Boolean)
      .join('　');
    $('sheetPage').replaceChildren(...qs.map((q, i) => new Option(q.no + '　' + q.type, i)));
    sheetRows = qs;
    $('pageStack').innerHTML = qs.map(sheetQuestion).join('');
    for (const article of $('pageStack').children) showSheetAnswer(article);
    $('reader').showModal();
    document.body.classList.add('viewing-exam');
    syncMode();
    const at = Math.max(
        0,
        qs.findIndex((q) => q.number === num),
      ),
      stack = $('pageStack'),
      first = stack.firstElementChild;
    layoutSheet();
    jumpSheet(at);
    Promise.allSettled([...stack.querySelectorAll('img')].map((el) => el.decode())).then(() =>
      requestAnimationFrame(() => {
        if ($('reader').open && first === stack.firstElementChild) {
          layoutSheet();
          jumpSheet(at);
        }
      }),
    );
    $('pageStack').focus({ preventScroll: true });
  } catch (error) {
    if (ticket === requestId) report(error);
  }
}
