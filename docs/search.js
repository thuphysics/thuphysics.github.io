// 索引和查询使用同一套规则。保留原始题目供显示和导出。
const normalize = (text) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\$\\(?:mathrm|text)\{x\}\$|\$x\$/g, 'x')
    .replace(/(?:x[\s-]*(?:射线|光线?)|伦琴射线)/g, 'x射线')
    .replaceAll('电场强度和电势', '电场强度与电势')
    .replace(/[\s\p{P}\p{S}]+/gu, '');
function numberLookup(slug,s){
  if (/^\d+$/.test(s)) return q=>q.number===Number(s)
}

// 允许同一字段中的关键词省写。限定间隔，避免把长题干中相距很远的字拼成一个词。
function contains(text, term) {
  if (text.includes(term)) return true;
  if (term.length < 2 || term.length > 32 || /\d/.test(term)) return false;
  const extra = term.length === 2 ? 1 : Math.min(5, term.length);
  for (let i = text.indexOf(term[0]); i >= 0; i = text.indexOf(term[0], i + 1)) {
    const end = Math.min(text.length, i + term.length + extra);
    let matched = 1;
    for (let j = i + 1; j < end && text[j] !== '\n'; j++) {
      if (text[j] === term[matched] && ++matched === term.length) return true;
    }
  }
  return false;
}

// 没有正常结果时才尝试一个错字，避免把“电场强度”和“磁场强度”混在一起。
function typoPattern(term) {
  if (!/^[\u3400-\u9fff]{4,16}$/.test(term)) return null;
  const variants = [...term].map((_, i) => term.slice(0, i) + '[\u3400-\u9fff]' + term.slice(i + 1));
  return new RegExp(variants.join('|'));
}

export function createSearch(slug, questions, aliases = {}, papers = []) {
  const labels = new Map(Object.entries(aliases).map(([k, ids]) => [normalize(k), new Set(ids)]));
  const paperInfo = new Map(papers.map((p) => [
    p.id, [p.title, p.teacher, p.course, p.kind, p.year, p.date, p.edition, p.keywords, p.isMock && '模拟卷'],
  ]));
  const explanations = new Map(questions.map((q) => [q.id, normalize(q.explanation)]));
  const texts = new Map(
    questions.map((q) => {
      const text = [
        q.chapter,
        q.title,
        q.topic,
        q.stem,
        q.after_options || '',
        q.parameters || '',
        slug !== 'exams' && q.id,
        ...q.knowledge,
        ...q.sections,
        q.source_topic,
        ...(paperInfo.get(q.paper) || []),
        ...Object.values(q.options),
      ]
        .filter(Boolean)
        .map(normalize)
        .join('\n');
      return [q.id, text];
    }),
  );
  return (term) => {
    const s = term.normalize('NFKC').trim().toLowerCase();
    if (!s) return { matches: () => true };
    if (slug !== 'exams') {
      const byNumber = numberLookup(slug, s, questions.length);
      if (byNumber) return { matches: byNumber, byNumber: true };
    } else {
      // 年份是试卷关键词。纯题号、卷内编号和带 # 的原编号均不用于定位真题。
      if (/^(?:19|20)\d{2}$/.test(s)) return { matches: (q) => q.source_topic.includes(s) };
      if (/^(?:第|#|原编号)?\s*\d+\s*题?$/.test(s)) return { matches: () => false };
    }
    const key = normalize(s);
    if (!key) return { matches: () => false };
    const legacy = labels.get(key);
    if (legacy && ['简谐振动的描述', '简谐振动的合成'].includes(key)) {
      return { matches: (q) => legacy.has(q.id) };
    }
    const terms = [...new Set(s.split(/[\s,、;]+/).map(normalize).filter(Boolean))];
    const patterns = terms.map(typoPattern);
    return {
      matches(q) {
        if (legacy?.has(q.id)) return true;
        const text = texts.get(q.id);
        return terms.every((word) => contains(text, word));
      },
      inExplanation(q) {
        const text = texts.get(q.id);
        const explanation = explanations.get(q.id);
        return terms.every((word) => contains(text, word) || explanation.includes(word));
      },
      approximate: patterns.some(Boolean) && ((q) => {
        const text = texts.get(q.id);
        return terms.every((word, i) => contains(text, word) || patterns[i]?.test(text));
      }),
    };
  };
}
