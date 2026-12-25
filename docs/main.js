import * as api from './api.js';
import {
  $,
  esc,
  pad,
  displayNo,
  showDialog,
  showFigure,
  figure,
  pic,
  problem,
  hideExamSide,
} from './common.js';
import { addMath, watchLines, choiceResult, inlineText, typeset, answersHTML, explanationHTML } from './typeset.js';
import { examHome, examLocation, initExams, showExams, cancelSheet } from './exams.js';
import { get, onListsChanged, initProgress } from './progress.js';
import { initFeedback } from './community.js';
import { initAccount } from './account.js';
import { initHandouts } from './handouts.js';
import { initReview, questionActions, reviewBar, syncQuestionActions, toggleQuestionList } from './review.js';
import {
  chooseOption, clearAnswers, gradeAnswer, gradeLabel, hasAnswer,
  onAnswerChange, saveDraft, selfCheck, syncAnswers,
} from './answers.js';

function requestError(error, retry) {
  $('area').removeAttribute('aria-busy');
  $('area').inert = false;
  $('area').innerHTML =
    '<article class="paper" role="alert"><h2>无法加载题库</h2><p class="request-error">' +
    esc(problem(error)) +
    '</p><button class="primary" id="retry">重新加载</button></article>';
  $('retry').onclick = retry;
}
async function start() {
  await api.initSession();
  const [meta, glyphs] = await Promise.all([api.getMeta(), api.getGlyphs(), initProgress()]);
  $('glyphs').innerHTML = glyphs;
  const { libraries, difficultyOrder, definitions } = meta;
  document.querySelectorAll('#sources small').forEach((el, i) => {
    if (!libraries[i]) {
      el.textContent = '需登录';
      el.parentElement.classList.add('locked-book');
      return;
    }
    el.textContent = i === 2 ? libraries[i].papers.length + ' 卷' : libraries[i].count;
  });
  const guest = !api.user;
  const handouts = initHandouts(api.user?.role === 'admin');
  if (guest && libraries.length !== 1) throw Error('请刷新页面以更新登录状态。');
  let selectedBook = -1,
    catalog,
    disciplines,
    counts = {},
    chapter = '',
    opened = '',
    discipline = '';
  let matched = [],
    filtered = [],
    now,
    answer = false,
    tab = '全部',
    searchTimer,
    queryId = 0,
    detailId = 0;
  const sessions = [];
  const controls = ['kind', 'difficulty', 'topic', 'search'];
  const values = () => Object.fromEntries(controls.map((id) => [id, $(id).value]));
  const resetValues = () => {
    for (const id of controls) $(id).value = '';
  };
  const slug = () => libraries[selectedBook].slug;
  const isProgressTab = () => tab === '已做' || tab === '未做';
  if (!guest) initExams(libraries[2], {
    practicePaper, render, getCurrent: () => now,
    updateDirectory: () => list(false),
    updatePractice: () => {
      answer = !!now && !!get(now).grade;
      updatePractice();
    },
  });
  function visit(book, mode, id) {
    if (location.hash !== '#' + book) history.pushState(null, '', '#' + book);
    switchLibrary({ tab: mode, id });
  }
  const openReview = initReview(libraries, visit, updatePractice);
  function locked(title,book='tsinghua') {
    const url='./login.html?book='+book;
    showDialog('登录后继续', '<p>'+esc(title)+'需要登录。游客可以练习经典题库中的 '+libraries[0].count+
      ' 道力学题。游客记录留在当前浏览器，与账号记录分开保存。</p><div class="guest-cta"><a href="'+url+'">登录</a><a href="'+url+'#register">注册账号</a></div>');
  }
  initFeedback();
  if (guest) {
    $('guestNote').hidden=false;
    const button=$('myAccount');
    button.textContent='登录';
    button.setAttribute('aria-label','登录');
    button.removeAttribute('aria-haspopup');
    button.onclick=()=>location.assign('./login.html');
  } else initAccount({visit,openReview});
  onListsChanged((event) => {
    if (selectedBook < 0 || event.detail !== 'external' || $('area').inert || $('list').inert) return;
    if (tab === '错题' || tab === '收藏') query({ keepId: now?.id, keepAnswer: answer });
    else {
      if (now?.stem) syncQuestionActions($('area'), now);
      list(false);
    }
  });
  function updatePractice() {
    if (selectedBook < 0 || $('list').inert || $('area').inert) return;
    if (tab !== '全部') query({ keepId: now?.id, keepAnswer: answer });
    else render();
  }
  onAnswerChange((ids) => {
    if (selectedBook < 0 || $('list').inert) return;
    const currentChanged = now && ids.has(now.id);
    if (currentChanged) answer = !!get(now).grade;
    if (isProgressTab()) {
      if (!matched.some((q) => ids.has(q.id))) return;
      if (!now || (currentChanged && !matchesTab(now))) selectQuestion();
      render();
    } else if (currentChanged && !$('area').inert) render();
    else list(false);
  });
  function matchesTab(q) {
    if (tab === '已做') return !!get(q).grade;
    if (tab === '未做') return !get(q).grade;
    if (tab === '错题') return !!get(q).wrong;
    if (tab === '收藏') return !!get(q).fav;
    return true;
  }
  function selectQuestion(keepId, keepAnswer = false) {
    filtered = matched.filter(matchesTab);
    now = filtered.find((q) => q.id === keepId) || filtered[0];
    answer = !!now && (!!get(now).grade || (!!keepAnswer && now.id === keepId));
  }
  function setTab(value) {
    tab = value;
    for (const button of $('tabs').children) {
      const active = button.textContent === value;
      button.classList.toggle('on', active);
      button.setAttribute('aria-pressed', String(active));
    }
  }
  function switchLibrary(review = null) {
    const requested=location.hash.slice(1);
    if (requested === 'handouts') {
      cancelSheet();
      hideExamSide();
      $('dlg').close();
      $('review').close();
      document.body.dataset.library = requested;
      document.title = '复习讲义 · 清格物';
      document.querySelector('#sources [aria-current]')?.removeAttribute('aria-current');
      document.querySelector('#sources a[href="#handouts"]').setAttribute('aria-current','page');
      handouts.open();
      window.scrollTo(0,0);
      return;
    }
    if (!$('handouts').hidden) {
      handouts.close();
      if (selectedBook >= 0) {
        document.body.dataset.library = slug();
        heading();
      }
    }
    if (guest && ['workbook','exams'].includes(requested)) {
      history.replaceState(null,'','#tsinghua');
      if (selectedBook < 0) switchLibrary();
      locked(requested==='workbook'?'模拟习题':'考试真题',requested);
      return;
    }
    const next = Math.max(
      0,
      libraries.findIndex((lib) => location.hash === '#' + lib.slug),
    );
    if (next === selectedBook && !review) return;
    if (selectedBook >= 0) {
      sessions[selectedBook] = {
        chapter, opened, discipline, tab, id: now?.id, filters: values(),
        answer: answer && !!now && !get(now).grade,
      };
    }
    cancelSheet();
    hideExamSide();
    if ($('dlg').open) $('dlg').close();
    if ($('review').open) $('review').close();
    selectedBook = next;
    document.body.dataset.library = slug();
    catalog = libraries[next].catalog;
    disciplines = [...new Set(catalog.map((c) => c.subject))];
    const prev = review || sessions[next];
    if (review && selectedBook === 2) $('whichExam').value = '';
    chapter = prev?.chapter || '';
    opened = prev?.opened || '';
    discipline = prev?.discipline || (guest ? '力学' : '');
    setTab(prev?.tab || '全部');
    resetValues();
    $('search').value = prev?.filters?.search || '';
    $('matchHint').textContent = '';
    counts = {};
    now = null;
    matched = [];
    filtered = [];
    $('tree').replaceChildren();
    $('list').replaceChildren();
    $('list')._context = null;
    $('area').innerHTML = '<article class="paper loading" role="status">正在加载题目…</article>';
    heading();
    showExams(review ? false : examHome);
    query({ filters: prev?.filters, keepId: prev?.id, keepAnswer: prev?.answer });
    window.scrollTo(0, 0);
  }
  function heading() {
    const lib = libraries[selectedBook];
    document.title = lib.name + ' · 清格物';
    document.querySelectorAll('#sources a').forEach((a, i) => {
      if (i === selectedBook) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    $('whole').textContent = '全部 ' + lib.count + ' 题';
    $('search').placeholder =
      selectedBook === 2
        ? '搜索关键词，多个词用空格隔开'
        : '搜索关键词或题号';
  }
  function chapterButton(c) {
    const id = c.title,
      n = counts[id],
      open = opened === id;
    return (
      '<div class="branch"><button data-ch="' +
      esc(id) +
      '" class="unit ' +
      (chapter === id ? 'selected' : '') +
      '" aria-expanded="' +
      open +
      '" ' +
      (!n ? 'disabled' : '') +
      '><i></i><span>' +
      esc(id) +
      '</span><small>' +
      n +
      '</small></button><div class="leaves" ' +
      (open ? '' : 'hidden') +
      '>' +
      c.sections
        .filter((s) => counts[s.title])
        .map((s) => {
          const label = esc(s.title),
            n = counts[s.title],
            current = chapter === s.title;
          return (
            '<button class="leaf ' +
            (current ? 'selected' : '') +
            '" data-sec="' +
            label +
            '" aria-pressed="' +
            current +
            '" ' +
            (!n ? 'disabled' : '') +
            '><span>' +
            label +
            '</span><small>' +
            n +
            '</small></button>'
          );
        })
        .join('') +
      '</div></div>'
    );
  }
  function showTree() {
    $('tree').innerHTML = disciplines
      .filter((id) => counts[id])
      .map((id) => {
        const open = id === discipline;
        return (
          '<div class="group"><button data-subject="' +
          esc(id) +
          '" class="subject ' +
          (chapter === id ? 'selected' : '') +
          '" aria-expanded="' +
          open +
          '"><i></i><span>' +
          esc(id) +
          '</span><small>' +
          counts[id] +
          '</small></button><div class="chapters" ' +
          (open ? '' : 'hidden') +
          '>' +
          catalog
            .filter((c) => c.subject === id && counts[c.title])
            .map(chapterButton)
            .join('') +
          '</div></div>'
        );
      })
      .join('');
    if (guest) for (const subject of meta.lockedSubjects) {
      const b=document.createElement('button');
      b.className='subject locked-topic';
      b.innerHTML='<span>'+esc(subject)+'</span><small>需登录</small>';
      b.onclick=()=>locked(subject);
      $('tree').append(b);
    }
    $('whole').classList.toggle('selected', !chapter);
    $('scope').textContent = chapter || (guest?'全部力学题':'全部题目');
    $('scope').title = $('scope').textContent;
  }
  function syncTree() {
    const nav = $('tree'),
      el = nav.querySelector('.leaf.selected') || nav.querySelector('.unit[aria-expanded=true]');
    if (!el) return;
    const r = el.getBoundingClientRect(),
      a = nav.getBoundingClientRect();
    if (r.top < a.top || r.bottom > a.bottom) nav.scrollTop += r.top - a.top - 16;
  }

  function choose(id, keepId) {
    chapter = id;
    if (disciplines.includes(id)) {
      discipline = id;
      opened = '';
    } else if (id) {
      const parent = catalog.find((c) => c.title === id || c.sections.some((s) => s.title === id));
      opened = parent.title;
      discipline = parent.subject;
    } else {
      opened = '';
      discipline = '';
    }
    if (!id || !isProgressTab()) setTab('全部');
    resetValues();
    showTree();
    showExams(false);
    query({ keepId });
    if (!id || (id !== discipline && id !== opened)) {
      hideExamSide();
      window.scrollTo(0, 0);
    }
  }
  function practicePaper(id, keepId) {
    $('whichExam').value = String(id || '');
    choose('', keepId);
  }
  $('tree').onclick = (e) => {
    let b = e.target.closest('button');
    if (!b || b.disabled) return;
    if (b.dataset.subject) {
      const id = b.dataset.subject;
      if (id === discipline) {
        discipline = '';
        opened = '';
        showTree();
        return;
      }
      choose(id);
      $('tree')
        .querySelector('[data-subject="' + id + '"]')
        .scrollIntoView({ block: 'nearest' });
    } else if (b.dataset.sec) choose(b.dataset.sec);
    else if (b.dataset.ch) {
      const id = b.dataset.ch;
      if (id === opened) {
        opened = '';
        showTree();
        return;
      }
      choose(id);
      let el = $('tree').querySelector('[data-ch="' + id + '"]');
      $('tree').scrollTop += el.getBoundingClientRect().top - $('tree').getBoundingClientRect().top - 3;
      window.scrollTo(0, 0);
    }
  };

  const clearAll = () => (selectedBook === 2 ? practicePaper(0) : choose(''));
  $('whole').onclick = clearAll;
  $('clear').onclick = clearAll;
  $('clearRecords').onclick = () => {
    if ($('list').inert) return;
    const records = filtered.filter(hasAnswer);
    if (!records.length) return;
    const book = libraries[selectedBook].name;
    showDialog('清除答题记录？',
      '<p>将清除「' + esc(book) + '」当前目录中 <strong>' + records.length +
      ' 道题</strong>的作答、草稿和对错标记。此操作无法撤销。</p>' +
      '<p>其他题目、错题本和收藏夹不受影响。</p>' +
      '<div class="clear-actions"><button class="plain" id="cancelClear">取消</button>' +
      '<button id="confirmClear">确认清除</button></div>');
    $('cancelClear').focus();
    $('cancelClear').onclick = () => $('dlg').close();
    $('confirmClear').onclick = () => {
      clearAnswers(records);
      $('dlg').close();
      selectQuestion(now?.id);
      render();
    };
  };
  function options(id, choices, value) {
    const field = $(id);
    field.options.length = 1;
    for (const name of choices) field.add(new Option(name, name));
    field.value = value || '';
  }
  function filter(keep = false, keepAnswer = false) {
    showExams(false);
    query({ keepId: keep ? now?.id : null, keepAnswer: keepAnswer && answer });
  }
  // 查询和题目详情有各自的序号，避免快速切库或连点时旧响应覆盖新内容。
  async function query({ filters = values(), auto = false, keepId, keepAnswer = false } = {}) {
    clearTimeout(searchTimer);
    const ticket = ++queryId;
    ++detailId;
    $('clearRecords').disabled = true;
    $('list').inert = true;
    $('area').inert = true;
    $('area').setAttribute('aria-busy', 'true');
    try {
      const result = await api.search(slug(), {
        scope: chapter,
        paper: selectedBook === 2 ? $('whichExam').value : '',
        type: filters.kind,
        difficulty: filters.difficulty,
        topic: filters.topic,
        q: filters.search,
        auto: auto ? '1' : '0',
      });
      if (ticket !== queryId) return;
      counts = result.counts;
      if (result.reset) {
        chapter = '';
        opened = '';
        discipline = '';
        filters = {};
      }
      showTree();
      syncTree();
      options('kind', result.types, filters.kind);
      options('difficulty', difficultyOrder, filters.difficulty);
      options('topic', result.topics, filters.topic);
      matched = result.items;
      selectQuestion(keepId, keepAnswer);
      const hints = { explanation: '在解析中找到关键词，可展开答案查看。', typo: '以下为字词相近的结果。' };
      $('matchHint').textContent = filtered.length ? hints[result.fallback] || '' : '';
      $('list').inert = false;
      render();
    } catch (error) {
      if (ticket !== queryId) return;
      matched = [];
      filtered = [];
      now = null;
      $('matchHint').textContent = '';
      list();
      requestError(error, () => query({ filters, auto, keepId, keepAnswer }));
      if ($('area').hidden) showExams(false);
    }
  }
  for (const id of ['kind', 'difficulty', 'topic']) $(id).onchange = () => filter();
  $('search').oninput = () => {
    clearTimeout(searchTimer);
    // 输入期间让旧请求立即失效，防止打开上一次搜索的题目。
    ++queryId;
    ++detailId;
    $('list').inert = true;
    $('area').inert = true;
    showExams(false);
    $('clearRecords').disabled = true;
    searchTimer = setTimeout(() => query({ auto: true }), 110);
  };
  $('tabs').onclick = (e) => {
    if (e.target.tagName === 'BUTTON') {
      setTab(e.target.textContent);
      showExams(false);
      if ($('list').inert) return;
      selectQuestion();
      render();
    }
  };
  function updateStats() {
    // 以检索范围为准，切换下方的状态筛选不改变统计范围。
    let done = 0, correct = 0;
    for (const q of matched) {
      const { grade } = get(q);
      if (grade) done++;
      if (grade === 'correct') correct++;
    }
    $('doneCount').textContent = done;
    $('scopeTotal').textContent = matched.length;
    $('accuracy').textContent = done ? Math.round(correct * 1000 / done) / 10 + '%' : '—';
    $('completion').max = matched.length || 1;
    $('completion').value = done;
  }
  function list(scroll = true) {
    if (isProgressTab()) filtered = matched.filter(matchesTab);
    updateStats();
    $('hit').textContent = filtered.length + ' 题';
    $('clearRecords').disabled = $('list').inert || !filtered.some(hasAnswer);
    const context = filtered
      .map((q) => q.id + ':' + (get(q).fav ? 1 : 0) + ':' + (get(q).grade || ''))
      .join(',');
    if ($('list')._context !== context) {
      $('list')._context = context;
      $('list').innerHTML = filtered
        .map((q, i) => {
          const a = get(q);
          const status = gradeLabel(a.grade);
          const label =
            selectedBook === 2 && filtered[i - 1]?.paper !== q.paper
              ? '<div class="exam-list-title">' + esc(q.source_topic.replace('大学物理 ', '')) + '</div>'
              : '';
          return (
            label +
            '<button title="' +
            displayNo(q) +
            ' · ' +
            q.type +
            ' · ' +
            q.difficulty +
            ' · ' +
            esc(q.title) +
            ' · ' + status +
            '" class="' +
            (a.grade === 'correct' ? 'answered done' : a.grade === 'incorrect' ? 'answered miss' : '') +
            (a.fav ? ' starred' : '') +
            '" aria-label="' + displayNo(q) + '，' + status +
            '" data-n="' +
            q.number +
            '">' +
            displayNo(q) +
            '</button>'
          );
        })
        .join('');
    }
    $('list').querySelector('.active')?.classList.remove('active');
    if (now)
      $('list')
        .querySelector('[data-n="' + now.number + '"]')
        ?.classList.add('active');
    if (scroll) {
      let l = $('list'),
        b = l.querySelector('.active');
      if (
        b &&
        (b.getBoundingClientRect().bottom > l.getBoundingClientRect().bottom ||
          b.getBoundingClientRect().top < l.getBoundingClientRect().top)
      )
        l.scrollTop =
          b.getBoundingClientRect().top - l.getBoundingClientRect().top + l.scrollTop - l.clientHeight * 0.33;
    }
  }
  function tags(q) {
    return (
      '<section class="concepts" aria-label="知识点"><h2>知识点</h2><div class="tokens" id="point-list">' +
      q.knowledge
        .map(
          (t) =>
            '<button class="token" data-point="' +
            esc(t) +
            '" aria-pressed="' +
            ($('topic').value === t) +
            '" title="按此知识点筛选">' +
            esc(t) +
            '</button>',
        )
        .join('') +
      '</div></section>'
    );
  }

  $('area').addEventListener('click', (event) => {
    if (event.target.id === 'backToReview') openReview(tab);
    if (event.target.id === 'leaveReview') {
      setTab('全部');
      filter(true, true);
    }
  });

  function render() {
    list();
    const ticket = ++detailId;
    if (selectedBook === 2 && examHome) {
      $('area').inert = false;
      $('area').removeAttribute('aria-busy');
      return;
    }
    if (now && !now.stem) {
      $('area').inert = true;
      $('area').setAttribute('aria-busy', 'true');
      api
        .getQuestion(now.id)
        .then(({ question, math }) => {
          if (ticket !== detailId) return;
          addMath(math);
          Object.assign(now, question);
          render();
        })
        .catch((error) => {
          if (ticket === detailId) requestError(error, render);
        });
      return;
    }
    $('area').inert = false;
    $('area').removeAttribute('aria-busy');
    if (!now) {
      const emptyProgress = isProgressTab() && matched.length;
      const title = emptyProgress
        ? (tab === '已做' ? '当前范围内还没有已做题目' : '当前范围内的题目都已完成')
        : '没有匹配的题目';
      const message = tab === '错题' || tab === '收藏'
        ? '当前范围内没有' + tab + '。可点上方清单查看其他题库，或清除筛选继续练习。'
        : '可更换关键词或放宽筛选条件。';
      $('area').innerHTML = reviewBar(tab, -1, 0) +
        '<article class="paper empty"><h2>' + title + '</h2>' +
        (emptyProgress ? '' : '<p>' + message + '</p>') +
        '<button class="plain" id="all">' +
        (emptyProgress ? '查看当前范围全部题目' : '清除筛选') + '</button></article>';
      $('all').onclick = () => {
        if (emptyProgress) $('tabs').firstElementChild.click();
        else clearAll();
      };
      return;
    }
    // 提交或重做后，题号立即离开当前筛选。保留题面，并按原题序找到前后题。
    const steps = isProgressTab() && !filtered.includes(now)
      ? matched.filter((item) => item === now || matchesTab(item)) : filtered;
    let q = now,
      a = get(q),
      i = steps.indexOf(q),
      choice = q.type === '选择题' && Object.keys(q.options).length > 0,
      picked = a.pick,
      correct = q.answers[0];

    let options = Object.entries(q.options)
      .map(
        ([k, v]) =>
          '<button class="choice" data-opt="' +
          k +
          '"><b>' +
          k +
          '</b><span>' +
          (q.option_figures[k] ? pic(q, q.option_figures[k], '选项' + k) : typeset(v, 'option')) +
          '</span></button>',
      )
      .join('');
    let result =
      choice && picked
        ? picked === correct
          ? '<span class="result good">回答正确</span>'
          : '<span class="result bad">你选了 ' + esc(picked) + '</span>'
        : '';
    let answers = choice
      ? choiceResult(correct, (q.answerOption ?? q.options[correct]).replace(/[；。]$/, ''))
      : answersHTML(q);

    let sol = answer
      ? '<section id="solution"><div class="row"><h2>参考答案</h2>' +
        result +
        '</div><p>' +
        answers +
        '</p>' +
        (choice ? '' : selfCheck()) +
        tags(q) +
        '<div class="method"><h2>解析</h2>' +
        explanationHTML(q) +
        '</div></section>'
      : '';
    const paired = q.stem.endsWith('\n是____型　　是____型');
    const lead = paired ? q.stem.split('\n是____型')[0] : q.stem;
    const body = q.table
      ? typeset(lead.slice(0, lead.lastIndexOf('\n')), 'stem') +
        '<table class="values">' +
        q.table
          .map(
            (row) =>
              '<tr>' +
              row
                .map((cell, i) =>
                  i ? '<td>' + inlineText(cell) + '</td>' : '<th scope="row">' + inlineText(cell) + '</th>',
                )
                .join('') +
              '</tr>',
          )
          .join('') +
        '</table>'
      : typeset(lead, 'stem');
    const fig =
      figure(q, 'figure') +
      (paired
        ? '<div class="under-pair"><span>' +
          inlineText('是____型') +
          '</span><span>' +
          inlineText('是____型') +
          '</span></div>'
        : '');
    const toRight = q.id === 'PH-09-109';
    $('area').innerHTML =
      reviewBar(tab, i, filtered.length) +
      '<article class="paper' +
      (selectedBook === 1 ? ' workbook' : '') +
      '" data-question="' +
      q.number +
      '">' +
      (selectedBook === 2 ? examLocation(q) : '') +
      '<div class="meta"><span class="num">' +
      displayNo(q) +
      '</span><button class="plain" id="prev" ' +
      (i <= 0 ? 'disabled' : '') +
      '>上一题</button><button class="plain" id="next" ' +
      (i + 1 >= steps.length ? 'disabled' : '') +
      '>下一题</button><span class="question-kind"><span class="tag">' +
      q.type +
      '</span><span class="level" data-level="' +
      q.difficulty +
      '" aria-label="难度' +
      q.difficulty +
      '">' +
      q.difficulty +
      '</span></span>' + questionActions(q,true) +
      '</div><div class="stem">' +
      body +
      '</div>' +
      (toRight ? '<div class="diagram-pair">' : '') +
      fig +
      (choice
        ? '<div class="choices' +
          (!Object.values(q.options).some((v) => v) && !Object.keys(q.option_figures).length
            ? ' letters'
            : '') +
          '">' +
          options +
          '</div>'
        : '<textarea class="scratch" rows="' +
          (q.type === '填空题' ? 2 : 4) +
          '" id="draft" maxlength="10000" placeholder="可在此记录答案，展开后自行核对" aria-label="我的答案"></textarea>') +
      (toRight ? '</div>' : '') +
      (q.after_options ? '<div class="after-options">' + inlineText(q.after_options) + '</div>' : '') +
      (q.parameters ? '<div class="parameters"><b>参数：</b>' + inlineText(q.parameters) + '</div>' : '') +
      '<div class="bar"><button id="reveal" class="primary">' +
      (answer ? '收起答案' : choice && picked && !a.grade ? '提交答案' : '查看答案') +
      '</button><button id="redo" class="lite">重做</button>' +
      (a.grade ? '<span class="last-grade ' + a.grade + '">' + gradeLabel(a.grade) + '</span>' : '') +
      '</div>' + sol + '</article>';
    syncQuestionActions($('area'), q);
    syncAnswers($('area'), q, answer);
    watchLines();
    if (!choice) {
      $('draft').value = a.text || '';
      $('draft').readOnly = !!a.grade;
      $('draft').oninput = (e) => {
        const refresh = !!a.text !== !!e.target.value;
        saveDraft(q, e.target.value);
        if (refresh) list(false);
      };
      $('area').querySelectorAll('[data-grade]').forEach((button) => {
        button.onclick = () => {
          gradeAnswer(q, button.dataset.grade === 'correct');
          render();
        };
      });
    }
    $('area')
      .querySelectorAll('[data-point]')
      .forEach(
        (b) =>
          (b.onclick = () => {
            const t = b.dataset.point;
            $('topic').value = $('topic').value === t ? '' : t;
            filter(true, true);
          }),
      );
    $('area')
      .querySelectorAll('[data-opt]')
      .forEach(
        (el) =>
          (el.onclick = () => {
            if (answer || a.grade) return;
            chooseOption(q, a.pick === el.dataset.opt ? null : el.dataset.opt);
            render();
          }),
      );
    $('area')
      .querySelectorAll('.choice img')
      .forEach((el) => {
        el.onload = () => {
          const g = el.closest('.choices');
          if (g && el.naturalWidth > g.clientWidth / 2 - 120) g.classList.add('wide-pics');
        };
      });
    $('area')
      .querySelectorAll('[data-figure]:not(.choice *)')
      .forEach((el) => (el.onclick = () => showFigure(el)));
    for (const button of $('area').querySelectorAll('[data-list-action]')) {
      button.onclick = () => {
        const key = button.dataset.listAction;
        toggleQuestionList(q, key);
        if (!a[key] && tab === (key === 'fav' ? '收藏' : '错题')) {
          query({ keepId: (filtered[i + 1] || filtered[i - 1])?.id });
        } else {
          syncQuestionActions($('area'), q);
          list(false);
        }
      };
    }
    $('reveal').onclick = () => {
      answer = !answer;
      if (answer && choice && picked && !a.grade) gradeAnswer(q, picked === correct);
      render();
    };
    if (Object.keys(q.option_figures).length) {
      $('area')
        .querySelectorAll('.choice')
        .forEach((btn) => {
          const k = btn.dataset.opt;
          if (!q.option_figures[k]) return;
          let zoom = document.createElement('button');
          zoom.className = 'zoom';
          zoom.textContent = '放大 ' + k;
          zoom.onclick = () => showFigure(btn.querySelector('img.figure'));
          btn.after(zoom);
        });
    }
    $('prev').onclick = () => move(steps[i - 1]);
    $('next').onclick = () => move(steps[i + 1]);
    $('redo').onclick = () => {
      clearAnswers([q],true);
      answer = false;
      render();
    };
  }

  function move(item) {
    if (!item) return;
    showExams(false);
    now = item;
    answer = !!get(item).grade;
    if (tab === '错题') filter(true);
    else render();
    hideExamSide();
    window.scrollTo(0, 0);
  }
  $('close').onclick = () => { if(!$('dbody').querySelector('form[inert]')) $('dlg').close(); };
  $('list').onclick = (e) => {
    let n = e.target.closest('[data-n]');
    if (n) move(filtered.find((q) => q.number === +n.dataset.n));
  };
  $('menu').onclick = () => {
    $('menu').setAttribute('aria-expanded', $('side').classList.toggle('open'));
    list();
    syncTree();
  };

  const reviewHelp = '<p>选中的答案显示蓝色。提交后，正确选项显示绿色，选错的选项显示红色。其他题型可在参考答案下自行判分。已做题会保留作答和判题结果，再次打开时自动展开解析。</p>' +
    '<p>「已做」只统计已判分的题目，未提交的选项和草稿归入「未做」。正确率等于答对题数除以已做题数。切换目录下方的筛选按钮时，统计范围保持不变。</p>' +
    '<p>点「重做」可重新作答当前题。点「清除记录」只清除本人当前目录内的答题记录，保留错题和收藏。登录后，记录随账号同步，点「我的」查看学习中心。游客记录只保存在当前浏览器。</p>' +
    '<p>每道题右上角可以收藏、加入错题或提交反馈。登录后在「我的」中选择「联系我们」，可以发送建议或分享资料。点顶部「错题本」或「收藏夹」查看三套题库的记录。点「移除」可从错题本移出该题，保留作答和收藏。选一道题进入复习，用题号右侧的按钮切换题目。点「退出复习」回到普通练习。</p>';
  $('help').onclick = () =>
    !$('handouts').hidden
      ? showDialog('复习讲义','<p>讲义可以直接预览或下载。预览时可输入页码跳转，用左右方向键翻页，点击缩放百分比恢复整页显示。</p>')
      : selectedBook === 2
      ? showDialog(
          '考试真题',
          reviewHelp +
          '<p>整卷目录和逐题练习都支持关键词模糊搜索。输入「张华」可以找到张卫华的试卷。输入「碰撞 角动量」可以找到同时涉及这两个知识点的题目。多个词用空格隔开，顺序不限。</p><p>在整卷目录可按课程、学期和考试类型筛选。点「逐题练习」练习本卷，选择「全部试卷」可跨卷查题。打开整卷后可用下拉菜单跳题，逐题查看解析或展开全部解析。</p>',
        )
      : showDialog(
          '使用说明',
          '<p>当前为「' +
            libraries[selectedBook].name +
            '」，共 ' +
            libraries[selectedBook].count +
            ' 题。点击顶部名称切换题库。经典题库与模拟习题分别从 0001 开始编号。</p>' + reviewHelp + '<p>输入题号可直接定位题目。关键词支持模糊搜索。例如，输入「动守恒」可以找到「动量守恒」。多个词用空格隔开，顺序不限，例如「碰撞 角动量」。</p><h3>难度怎么划分</h3><p>' +
            difficultyOrder.map((k) => '<b>' + k + '</b>　' + esc(definitions[k])).join('<br>') +
            '</p><p>答错会自动加入错题本，答对后自动移出。也可手动管理错题和收藏。</p><p>点击知识点可筛选同类题，再点一次取消。方向键可切换题目，点击插图可放大。</p>',
        );
  document.addEventListener('keydown', (e) => {
    if (
      !$('handouts').hidden ||
      document.querySelector('dialog[open]') ||
      (selectedBook === 2 && examHome) ||
      e.target.matches('input,textarea,select') ||
      !now ||
      $('area').inert
    )
      return;
    if (e.key === 'ArrowLeft') $('prev')?.click();
    if (e.key === 'ArrowRight') $('next')?.click();
  });

  window.addEventListener('hashchange', () => switchLibrary());
  switchLibrary();
}
start().catch(error=>{
  requestError(error,()=>location.reload());
  if (!new URLSearchParams(location.search).has('guest')) {
    const button=document.createElement('button');
    button.className='lite';
    button.textContent='先以游客身份练习';
    button.onclick=()=>location.replace('./?guest=1');
    $('retry').after(button);
  }
});
