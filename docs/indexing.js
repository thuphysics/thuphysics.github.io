const types = ['选择题', '填空题', '计算题', '证明题', '简答题', '作图题', '改错题'];
export class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
function requireItem(map, key) {
  if (!map.has(key)) throw new RequestError(404, '找不到指定的题库、题目或试卷。');
  return map.get(key);
}
export function makeIndex(lib, rows) {
  const buckets = new Map([['', rows]]);
  const chaptersBySubject = new Map();
  for (const c of lib.catalog) {
    if (!chaptersBySubject.has(c.subject)) chaptersBySubject.set(c.subject, []);
    chaptersBySubject.get(c.subject).push(c.title);
    buckets.set(c.title, []);
    for (const s of c.sections) buckets.set(s.title, []);
  }
  for (const q of rows) {
    buckets.get(q.chapter).push(q);
    buckets.get(q.sections[0]).push(q);
  }
  if (lib.slug !== 'exams')
    for (const c of lib.catalog) {
      if (c.subject === '量子物理' || c.title === '振动')
        buckets.set(
          c.title,
          c.sections.flatMap((s) => buckets.get(s.title)),
        );
    }
  for (const [subject, chapters] of chaptersBySubject) {
    const ordered = subject === '量子物理' && lib.slug !== 'exams';
    buckets.set(
      subject,
      ordered ? chapters.flatMap((c) => buckets.get(c)) : rows.filter((q) => chapters.includes(q.chapter)),
    );
  }
  return { buckets, counts: Object.fromEntries([...buckets].map(([key, qs]) => [key, qs.length])) };
}
export function query(libraries,sheets,slug,params) {

  const lib = requireItem(libraries, slug);
  const { q = '', type = '', difficulty = '', topic = '', paper = '', auto = '' } = params;
  if (paper && slug !== 'exams') throw new RequestError(400, '只有考试真题支持按卷筛选。');
  const { buckets, counts } = paper ? requireItem(sheets, Number(paper)).index : lib.index;
  const { matches, byNumber, inExplanation, approximate } = lib.lookup(q);
  let scope = params.scope || '';
  let pool = requireItem(buckets, scope);
  // 经典题库和习题册可以按题号跨章节定位。
  const reset = !!(scope && auto === '1' && byNumber && !pool.some(matches) && buckets.get('').some(matches));
  if (reset) {
    scope = '';
    pool = buckets.get('');
  }
  const present = new Set(pool.map((row) => row.type));
  const candidates = reset ? pool : pool.filter((row) =>
    (!type || row.type === type) &&
    (!difficulty || row.difficulty === difficulty) &&
    (!topic || row.knowledge.includes(topic))
  );
  let rows = candidates.filter(matches);
  let fallback = '';
  if (!rows.length && inExplanation) {
    rows = candidates.filter(inExplanation);
    if (rows.length) fallback = 'explanation';
  }
  if (!rows.length && approximate) {
    rows = candidates.filter(approximate);
    if (rows.length) fallback = 'typo';
  }
  const items = rows.map((row) => {
    const { id, number, no, paper, title, type: kind, difficulty: level, source_topic } = row;
    return {
      id,
      number,
      no,
      paper,
      title,
      type: kind,
      difficulty: level,
      source_topic: paper ? source_topic : undefined,
    };
  });
  return {
    scope,
    counts,
    reset,
    fallback,
    types: types.filter((t) => present.has(t)),
    topics: [...new Set(pool.flatMap((q) => q.knowledge))],
    total: items.length,
    items,
  };
}

