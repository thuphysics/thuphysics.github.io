import { search } from './api.js';
import { $, displayNo, esc, problem } from './common.js';
import { get, onListsChanged, savedLists, saveFlag } from './progress.js';

const labels = { 错题: '错题本', 收藏: '收藏夹' };

const actions = {
  fav: ['收藏', '取消收藏', 'm12 2 3 6.5 7 1-5 5 1.2 7L12 18l-6.2 3.5 1.2-7-5-5 7-1Z'],
  wrong: ['加入错题', '移出错题', 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 7v6m0 4v.1'],
};

// 逐题练习保留原按钮 ID，整卷按每道题的容器定位，避免重复 ID。
export function questionActions(q,single = false) {
  return '<div class="question-actions">' + Object.entries(actions).map(([key, [, , path]]) =>
    `<button${single ? ' id="' + key + '"' : ''} data-list-action="${key}">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg><span></span>
    </button>`).join('') + `<button data-feedback="${esc(q.id)}" aria-label="反馈" title="反馈这道题"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h16v12H9l-5 4zM8 8h8m-8 4h5"/></svg><span>反馈</span></button></div>`;
}

export function syncQuestionActions(container, q) {
  const state = get(q);
  for (const button of container.querySelectorAll('[data-list-action]')) {
    const key = button.dataset.listAction;
    const active = !!state[key];
    const label = actions[key][active ? 1 : 0];
    button.setAttribute('aria-pressed', String(active));
    button.title = label;
    button.querySelector('span').textContent = label;
  }
}

export function toggleQuestionList(q, key) {
  const state = get(q);
  state[key] = !state[key];
  saveFlag(q,key);
}

export function initReview(libraries, practice, onRemove) {
  const dialog = $('review');
  const list = $('reviewList');
  const source = $('reviewBook');
  const buttons = { 错题: $('reviewWrong'), 收藏: $('reviewFav') };
  let mode = '错题';
  let records;
  let catalog;
  let request = 0;

  // 复用不含答案的题目目录。只在有记录且首次打开清单时加载，不上传个人清单。
  async function summaries() {
    catalog ??= Promise.all(libraries.map(async ({ slug, name }) => {
      const { items } = await search(slug, {});
      return { slug, name, items };
    })).catch((error) => {
      catalog = null;
      throw error;
    });
    return catalog;
  }

  function update() {
    const { favorites, mistakes } = savedLists();
    records = { 错题: new Set(mistakes), 收藏: new Set(favorites) };
    $('mistakeCount').textContent = mistakes.length;
    $('favoriteCount').textContent = favorites.length;
    for (const [name, button] of Object.entries(buttons)) {
      button.querySelector('span').textContent = records[name].size;
    }
    if (dialog.open) draw(list.scrollTop);
  }

  function empty(title, message) {
    list.innerHTML = `<div class="review-empty"><h3>${title}</h3><p>${message}</p></div>`;
  }

  function row(q, book) {
    const origin = q.source_topic || book.name;
    const number = q.paper ? '第' + displayNo(q) + '题' : displayNo(q);
    const other = records[mode === '错题' ? '收藏' : '错题'].has(q.id);
    const mark = other ? (mode === '错题' ? '已收藏' : '错题') : '';
    const remove = mode === '错题'
      ? `<button class="review-remove" data-remove="${esc(q.id)}" aria-label="从错题本移除${esc(origin)} ${number}">移除</button>`
      : '';
    return `<div class="review-row"><button class="review-item" data-id="${esc(q.id)}" data-book="${book.slug}">
      <span class="review-key">
        <span class="review-number">${number}</span>
        ${mark ? '<span class="review-mark">' + mark + '</span>' : ''}
      </span>
      <span class="review-text">
        <strong>${esc(q.title)}</strong>
        <span>${esc(origin)} · ${esc(q.type)} · ${esc(q.difficulty)}</span>
      </span>
      <span class="review-arrow" aria-hidden="true">›</span>
    </button>${remove}</div>`;
  }

  async function draw(scrollTop = 0) {
    const ticket = ++request;
    const ids = records[mode];
    const selected = source.value;
    for (const [name, button] of Object.entries(buttons)) {
      button.setAttribute('aria-pressed', String(mode === name));
    }
    if (!ids.size) {
      source.disabled = true;
      source.replaceChildren(new Option('全部题库', ''));
      empty('还没有' + mode, mode === '错题'
        ? '答错后会自动加入。也可以在题目右上角点「加入错题」。'
        : '在题目右上角点「收藏」，即可把题目加入收藏夹。');
      return;
    }
    if (!catalog) list.textContent = '正在加载题目目录…';
    try {
      const books = await summaries();
      if (!dialog.open || ticket !== request) return;
      const groups = books.map((book) => ({
        ...book, items: book.items.filter((q) => ids.has(q.id)),
      }));
      source.replaceChildren(new Option('全部题库', ''),
        ...groups.map((book) => new Option(book.name + ' · ' + book.items.length, book.slug)));
      source.disabled = false;
      source.value = selected;
      const rows = groups.filter((book) => !selected || book.slug === selected)
        .flatMap((book) => book.items.map((q) => row(q, book)));
      if (rows.length) {
        list.innerHTML = rows.join('');
        list.scrollTop = scrollTop;
      } else if (selected) {
        empty('这个题库暂无' + mode, '选择「全部题库」查看其他记录。');
      } else {
        empty('未找到对应题目', '当前题库没有与记录相符的题目。原记录已保留。');
      }
    } catch (error) {
      if (!dialog.open || ticket !== request) return;
      empty('清单加载失败', esc(problem(error)));
      const retry = document.createElement('button');
      retry.className = 'plain';
      retry.textContent = '重试';
      retry.onclick = () => draw();
      list.firstElementChild.append(retry);
    }
  }

  function open(value) {
    mode = value;
    source.value = '';
    dialog.showModal();
    draw();
  }

  for (const [name, button] of Object.entries(buttons)) {
    button.onclick = () => {
      mode = name;
      source.value = '';
      draw();
    };
  }
  $('mistakes').onclick = () => open('错题');
  $('favorites').onclick = () => open('收藏');
  $('closeReview').onclick = () => dialog.close();
  source.onchange = () => draw();
  list.addEventListener('click', (event) => {
    const remove = event.target.closest('[data-remove]');
    if (remove) {
      const q = { id:remove.dataset.remove };
      get(q).wrong = false;
      saveFlag(q,'wrong');
      onRemove();
      return;
    }
    const button = event.target.closest('[data-id]');
    if (!button) return;
    dialog.close();
    practice(button.dataset.book, mode, button.dataset.id);
  });
  onListsChanged(update);
  update();
  return open;
}

export function reviewBar(tab, index, total) {
  if (!labels[tab]) return '';
  const count = total ? (index + 1) + ' / ' + total : '0 题';
  return `<div class="review-bar">
    <button id="backToReview">‹ ${labels[tab]}</button>
    <span>${count}</span>
    <button id="leaveReview">退出复习</button>
  </div>`;
}
