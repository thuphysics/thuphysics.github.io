import { $, esc, figure } from './common.js';
import { katex } from './math.js';
export function customMath(s) {
  return katex.renderToString(s,{output:'mathml',throwOnError:true,trust:false,maxSize:12,maxExpand:600,strict:'error'});
}
export function checkMath(s){
  const parts=s.split('$');
  if(!(parts.length%2))throw Error('请检查公式两侧的 $ 是否成对。');
  for(let i=1;i<parts.length;i+=2)if(!tex[parts[i]]){
    try{customMath(parts[i]);}catch{throw Error('无法识别公式 $'+parts[i].slice(0,70)+'$，请检查写法。');}
  }
}
const tex = Object.create(null),
  breaks = Object.create(null),
  inlineGroups = Object.create(null);
// 题目和整卷共用字形，保留浏览过的公式以供重新排版。
const loaded = new WeakSet();
export function addMath(values) {
  if (loaded.has(values)) return;
  loaded.add(values);
  Object.assign(tex, values.tex);
  Object.assign(breaks, values.breaks);
  Object.assign(inlineGroups, values.groups);
}
// 只根据公式的排印尺寸和上下文决定断行，题目的 LaTeX 原文与复制内容保持不变。
function formulaMetrics(s) {
  if(!tex[s])return {width:Math.min(40,s.length*.62),height:1.5,complex:false};
  const [, w, h] = tex[s];
  const width = parseFloat(w),
    height = parseFloat(h);
  const links = (
    s.match(
      /=|\\(?:approx|simeq|sim|equiv|propto|leq?|geq?|neq?|to|Rightarrow|Longrightarrow|Leftrightarrow)\b|[<>]/g,
    ) || []
  ).length;
  const complex = /\\(?:int|oint|iint|sum|prod|lim|begin|coprod|displaystyle)\b/.test(s);
  return { width, height, links, complex };
}
function mathImage(s) {
  if(!tex[s]){
    try{return '<span class="live-math">'+customMath(s)+'</span>';}catch{return esc('$'+s+'$');}
  }
  const [src, w, h, v] = tex[s];
  const label = esc(s);
  const tag = (source, width, height, align, cls = '') =>
    '<svg class="tex' +
    cls +
    '" role="img" alt="' +
    label +
    '" aria-label="' +
    label +
    '" style="width:' +
    width +
    ';height:' +
    height +
    ';vertical-align:' +
    align +
    '" ' +
    source.slice(5);
  let img = tag(src, w, h, v || 'baseline');
  if (parseFloat(w) <= 20) return img;
  const alt = breaks[s];
  let kind = '';
  if (alt) {
    const [folded, aw, ah] = tex[alt];
    kind = ' wrapmath';
    img += tag(folded, aw, ah, 'middle', ' folded');
  }
  return '<span class="mathrow' + kind + '">' + img + '</span>';
}
function words(s) {
  return esc(s)
    .replace(
      /([\u3400-\u9fff]?[，。；：？！]?)\[　\]([，。；：？！]?)/g,
      '<span class="mathend">$1<span class="bracket">[　]$2</span></span>',
    )
    .replace(/____([，。、；：？！）]?)/g, (_, p) => {
      const blank = '<span class="blank"></span>';
      return p ? '<span class="mathend">' + blank + p + '</span>' : blank;
    });
}
export function inlineText(s) {
  const chunks = s.split('$');
  if(chunks.length%2===0)return words(s);
  // 图片作为一个整体换行时，浏览器可能把左括号单独留在上一行。
  const opening = [];
  for (let j = 1; j < chunks.length; j += 2) {
    if (parseFloat(tex[chunks[j]]?.[1]) < 20 && /[（(《【]$/.test(chunks[j - 1])) {
      opening[j] = chunks[j - 1].slice(-1);
      chunks[j - 1] = chunks[j - 1].slice(0, -1);
    }
  }
  return chunks
    .map((t, j) => {
      if (j % 2 === 0) return words(t);
      const img = (opening[j] || '') + mathImage(t);
      // 填空题中把较短的“量名 =”与它的答题线放在一起。
      if (t.trimEnd().endsWith('=') && parseFloat(tex[t]?.[1]) < 15 && chunks[j + 1].startsWith('____')) {
        const suffix = chunks[j + 1].match(/^____[，。、；：？！）]?/)[0];
        chunks[j + 1] = chunks[j + 1].slice(suffix.length);
        return '<span class="mathend">' + img + words(suffix) + '</span>';
      }
      if (/^\[　\]/.test(chunks[j + 1]) && parseFloat(tex[t]?.[1]) < 16) {
        const end = chunks[j + 1].match(/^\[　\][，。；：？！]?/)[0];
        chunks[j + 1] = chunks[j + 1].slice(end.length);
        return '<span class="mathend">' + img + words(end) + '</span>';
      }
      const punct = chunks[j + 1].match(/^[，。、：；？！）》】)]+/);
      if (!punct) return opening[j] ? '<span class="mathend">' + img + '</span>' : img;
      chunks[j + 1] = chunks[j + 1].slice(punct[0].length);
      return '<span class="mathend">' + img + '<span class="math-stop">' + punct[0] + '</span></span>';
    })
    .join('');
}
function displayMath(parts, tag, note = '') {
  // 句末标点随公式，但不参与居中宽度的计算。
  return (
    '<' +
    tag +
    ' class="display-equation">' +
    parts
      .map((m) => {
        const stop = m.stop ? '<span class="eq-stop">' + m.stop + '</span>' : '';
        return '<span class="eq-piece">' + mathImage(m.eq) + stop + '</span>';
      })
      .join('<wbr>') +
    (note
      ? '<span class="eq-note' +
        (note.includes('当') ? ' condition' : '') +
        '">' +
        inlineText(note) +
        '</span>'
      : '') +
    '</' +
    tag +
    '>'
  );
}
// 只对连续列举的完整表达式分栏，保留小问与正文中引用的序号。
function formulaList(series) {
  let minWidth = 0;
  const items = Array.from(
    series.matchAll(/([（(]\d+[）)])\s*\$([^$]+)\$([，；。]?)/g),
    ([, index, eq, stop]) => {
      minWidth = Math.max(minWidth, formulaMetrics(eq).width);
      return (
        '<span class="eq-piece"><span class="eq-index' +
        (index[0] === '（' ? ' full-index' : '') +
        '">' +
        index +
        '</span>' +
        mathImage(eq) +
        (stop ? '<span class="eq-stop">' + stop + '</span>' : '') +
        '</span>'
      );
    },
  );
  return (
    '<span class="display-equation eq-list" style="--item-size:' +
    Math.max(14, Math.ceil(minWidth * 0.48 + 4.6)) +
    'em">' +
    items.join('') +
    '</span>'
  );
}
export function choiceResult(letter, value) {
  return (
    '<span class="answer-option"><b>' +
    esc(letter) +
    '</b><span>' +
    typeset(value, 'choiceAnswer') +
    '</span></span>'
  );
}
// 量值按各项的尺寸判断。并列给出的多个数值无需组成一块推导式。
function simpleValue(m) {
  if (m.complex || m.width > 33 || m.height > 3.5) return false;
  const s = m.eq.replace(/\s/g, '').replace(/\\[,;!]/g, '');
  const pieces = s.split(/=|\\(?:approx|simeq)/);
  if (pieces.length < 2 || pieces.length > 3) return false;
  const value = pieces.pop();
  if (
    pieces.some(
      (x) => !x || /[+*/^()-]/.test(x.replace(/^\(/, '')) || /\\(?:frac|cos|sin|tan|log|ln|sqrt|vec)/.test(x),
    )
  )
    return false;
  const rhs = value.replace(/\\mathrm\{[^{}]*\}|\\(?:mu|uppi|circ|times|cdot|Omega|%)/g, '');
  return /^[+-]?(?:\d+\.?\d*|\.\d+)[\d.{}^/()-]*$/.test(rhs) && !/\d[-+]\d/.test(rhs);
}
function shortInline(parts, stem) {
  if (parts.every(simpleValue)) return true;
  // 并列的距离、比例、符号约定等。保留较高分式、三角函数及推导链。
  if (
    stem &&
    parts.every(
      (p) =>
        p.width <= 25 &&
        p.height < 3.25 &&
        !p.complex &&
        p.eq.includes(',') &&
        !/\\(?:sin|cos|tan|exp|vec)|[<>]/.test(p.eq),
    )
  )
    return true;
  return (
    parts.length > 1 && parts.every((p) => p.width <= 15 && p.height < 3.1 && !p.complex && p.links === 1)
  );
}

// 原卷以换行区分题干中的独立公式和行内公式。题干和选项不按公式宽度推断排版。
function paperText(input) {
  const lines = input
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean);
  const parts = [];
  function text(html, block) {
    if (!block && parts.length && !parts.at(-1).block) html = '<br>' + html;
    parts.push({ html, block });
  }
  for (let i = 0; i < lines.length; i++) {
    const s = lines[i];
    // 同一组公式的序号在原卷左侧时并排，在右侧时逐行对齐。
    const group = s.match(/^(①|②|③|④|（\d+）)\s*\$([^$]+)\$([；。，]?)$/);
    if (group) {
      const kind = group[1].startsWith('（') ? 'tuples' : 'numbered';
      let values = '',
        g = group;
      while (g) {
        values +=
          '<span class="paper-item"><span>' +
          esc(g[1]) +
          '</span>' +
          inlineText('$' + g[2] + '$' + g[3]) +
          '</span>';
        g = lines[i + 1]?.match(/^(①|②|③|④|（\d+）)\s*\$([^$]+)\$([；。，]?)$/);
        if (g) i++;
      }
      text('<span class="display-equation paper-series ' + kind + '">' + values + '</span>', true);
      continue;
    }
    const single = s.match(/^\$([^$]+)\$([，；。]?)([①②③④]?)$/);
    if (single) {
      const [, eq, stop, number] = single;
      if (number)
        text(
          '<span class="display-equation numbered-row">' +
            mathImage(eq) +
            '<span>' +
            number +
            '</span></span>',
          true,
        );
      else text(displayMath([{ eq, stop }], 'span'), true);
    } else text('<span class="paper-line">' + inlineText(s) + '</span>', false);
  }
  return parts.map((p) => p.html).join('');
}
export function paperFormulas(value, position) {
  if (!value) return '';
  return (
    '<section class="paper-formulas ' +
    position +
    '" aria-label="参考公式">' +
    value
      .split('\n')
      .map((row) => '<div>' + inlineText(row) + '</div>')
      .join('') +
    '</section>'
  );
}

export function typeset(input, role) {
  if (role === 'option' || role === 'choiceAnswer') return input.split('\n').map(inlineText).join('<br>');
  if (role === 'stem' && document.body.dataset.library === 'exams') return paperText(input);
  const method = role === 'method',
    stem = role === 'stem';
  if (stem) input = input.replace(/\$([^$]+)\$/g, (full, s) => inlineGroups[s] || full);
  // 旧稿中单独断行的短条件，接回前面尚未结束的引句。独立推导保留原段落。
  if (method)
    input = input.replace(/([^\n$。！？；：，、])\n\$([^$\n]+)\$([，。；]?)(?=\n|$)/g, (all, p, eq, stop) => {
      const m = { eq, ...formulaMetrics(eq) };
      return simpleValue(m) && m.width < 23 ? p + '$' + eq + '$' + stop : all;
    });
  const labelled = role === 'numbered';
  const tag = method ? 'p' : 'span';
  function paragraph(s) {
    if (!s.trim()) return '';
    return method ? '<p>' + inlineText(s.trim()) + '</p>' : inlineText(s.trim());
  }
  function line(s) {
    // 数学对象两侧的空隙由 CSS 统一控制，不再叠加半角空格。
    s = s
      .trim()
      .replace(/([\u3400-\u9fff，。：；、（]) +(?=\$)/g, '$1')
      .replace(/\$ +(?=[\u3400-\u9fff，。：；、）])/g, '$');

    if (labelled || role === 'answer') {
      const item = s.match(/^([（(]\d+[）)])\s*(.+)$/);
      if (item) {
        return '<span class="answer-part"><span class="part-index">' + esc(item[1]) +
          '</span><span class="part-body">' + inlineText(item[2]) + '</span></span>';
      }
    }
    if (!s.includes('$')) return paragraph(s);
    if (stem) {
      const hint = s.match(/[【［](积分公式|提示)[，：]?\s*\$(\\int[^$]+)\$[】］]$/);
      if (hint) {
        return (
          line(s.slice(0, hint.index)) +
          '<span class="math-hint"><span class="hint-title">' +
          hint[1] +
          '</span>' +
          displayMath([{ eq: hint[2] }], tag) +
          '</span>'
        );
      }
    }
    const parts = Array.from(s.matchAll(/\$([^$]+)\$([，。；？！]?)/g), (m) => ({
      eq: m[1],
      start: m.index,
      end: m.index + m[0].length,
      stop: m[2],
      ...formulaMetrics(m[1]),
    }));
    if (!parts.length) return paragraph(s);
    const first = parts[0],
      last = parts[parts.length - 1];
    // 量的单位制及分段公式的取值条件随同公式居中。
    const suffix = s.slice(first.end).trim();
    if (!first.start && method && first.width >= 24 && /^个\$\/[^$]+\$[。，；]?$/.test(suffix)) {
      return displayMath([first], tag, suffix);
    }
    if (!first.start && /^[（(]当[^（）()]+时[）)][。，；]?$/.test(suffix) && first.links) {
      return displayMath([first], tag, suffix);
    }
    if (stem && first.links) {
      // 有编号的方程和取值范围与主体一起排，避免编号或右括号单独成行。
      if (!first.start && /^\(\$\d+\.\d+\$\)$/.test(suffix)) return displayMath([first], tag, suffix);
      const note = suffix.match(/^（\$[^$]+?\$）[。，；]?/);
      if (
        note &&
        first.height >= 5 &&
        first.width >= 16 &&
        /(?:为|关系式|表示为)$/.test(s.slice(0, first.start).trim())
      ) {
        return (
          paragraph(s.slice(0, first.start)) +
          displayMath([first], tag, note[0]) +
          paragraph(suffix.slice(note[0].length))
        );
      }
    }
    const unit = suffix.match(/^[（(]SI[）)][。，；]?/);
    if (unit && parts.length >= 2 && /分别为[：:]?$/.test(s.slice(0, first.start))) {
      const group = [];
      let pos = first.start;
      for (const m of parts) {
        if (m.start !== pos || !m.links) break;
        const si = s.slice(m.end).match(/^[（(]SI[）)][，。；]?/);
        if (!si) break;
        group.push(displayMath([m], tag, si[0]));
        pos = m.end + si[0].length;
      }
      if (group.length > 1) return paragraph(s.slice(0, first.start)) + group.join('') + line(s.slice(pos));
    }
    if (unit && first.width >= 18 && (first.links || first.complex)) {
      const lead = s.slice(0, first.start);
      if (!lead || /[：为是]$/.test(lead)) {
        return paragraph(lead) + displayMath([first], tag, unit[0]) + paragraph(suffix.slice(unit[0].length));
      }
    }

    if (role === 'answer') {
      const series = s.match(/依次为(\$[^$]+\$(?:、\$[^$]+\$){2,})(。?)$/);
      if (series) {
        const terms = series[1].split('、').map((x) => x.slice(1, -1));
        if (terms.some((x) => formulaMetrics(x).height >= 5)) {
          const items = terms.map((eq, j) => ({ eq, stop: j < terms.length - 1 ? '、' : series[2] }));
          return paragraph(s.slice(0, series.index + 3)) + displayMath(items, tag);
        }
      }
      // 各运动阶段与相应速度式放在同一行内，长式允许在小屏上另行折叠。
      if (/。进入前.*。部分进入时.*。全部进入后/.test(s)) {
        return s
          .split(/(?<=。)(?=进入前|部分进入时|全部进入后)/)
          .map(paragraph)
          .join('<br>');
      }
    }
    const pure =
      first.start === 0 &&
      last.end === s.length &&
      parts.every((m, i) => !i || !s.slice(parts[i - 1].end, m.start).trim());
    const equation = (m) => m.links || m.complex || m.height >= 4 || m.width >= 26;
    if (pure) {
      if (!method && shortInline(parts, stem)) return paragraph(s);
      if (labelled) return paragraph(s);
      if (method || stem || parts.some(equation)) return displayMath(parts, tag);
      return paragraph(s);
    }
    let out = '',
      prev = 0;
    for (let i = 0; i < parts.length; i++) {
      const m = parts[i];
      const lead = s.slice(prev, m.start).trim();
      const attached = !lead && labelled;
      if (attached) continue;
      // 同一组并列的等式一起排，避免把枚举的量或数字拆出来。
      let lastIndex = i;
      while (lastIndex + 1 < parts.length) {
        const a = parts[lastIndex],
          b = parts[lastIndex + 1];
        if (!/^[，；]$/.test(a.stop) || s.slice(a.end, b.start).trim() || !a.links || !b.links) break;
        lastIndex++;
      }
      const end = parts[lastIndex],
        after = s.slice(end.end).trim();
      const run = parts.slice(i, lastIndex + 1);
      i = lastIndex;
      if (shortInline(run, stem)) continue;
      const extent = run.reduce((x, v) => x + v.width, 0) + (run.length - 1) * 3;
      const maxHeight = Math.max(...run.map((v) => v.height));
      const relates = run.some((v) => v.links);
      const chain = run.some((v) => v.links >= 2);
      const intricate = run.some((v) => v.complex);
      // 证明题给出的长目标式、带上下限的积分提示、单列的方程编号。
      if (stem && run.length === 1 && relates && maxHeight >= 5.3 && extent >= 15) {
        const tail = after.match(/^（\$[^$]+?\$）[。，；]?/);
        if (tail && /(?:为|关系式)$/.test(lead)) {
          out += paragraph(lead) + displayMath(run, tag, tail[0]);
          prev = end.end + tail[0].length;
          while (i + 1 < parts.length && parts[i + 1].start < prev) i++;
          continue;
        }
        if (
          /(?:为[：:]?|表达式|角距离|公式|】)$/.test(lead) &&
          (/^(?:并说明|导出|中，|其中|式中)/.test(after) || end.stop || !after)
        ) {
          out += paragraph(lead) + displayMath(run, tag);
          prev = end.end;
          continue;
        }
      }
      // 系数、量值、条件、下接单位和量词的表达式都保留在句中。
      if (stem && run.length === 1 && extent >= 30 && /另一列波$/.test(lead) && /^与它/.test(after)) {
        out += paragraph(lead) + displayMath(run, tag);
        prev = end.end;
        continue;
      }
      if (
        stem &&
        run.length === 1 &&
        extent >= 29 &&
        maxHeight >= 4 &&
        relates &&
        /若$/.test(lead) &&
        end.stop
      ) {
        out += paragraph(lead) + displayMath(run, tag);
        prev = end.end;
        continue;
      }
      if (
        !end.stop &&
        after &&
        !/^(?:（其中|其中|式中|[（(]式|故选|所以选)/.test(after) &&
        !(method && chain && extent >= 28 && /^得/.test(after))
      )
        continue;
      if (/^[、，。；：）】,.;)]/.test(after) || /[（《【、]$/.test(lead)) continue;
      const substitution =
        method &&
        chain &&
        extent >= 30 &&
        /(?:令|代入|用[^，。；]+和)$/.test(lead) &&
        /^(得|解得|可得|代入|所以|则)/.test(after);
      if (
        !substitution &&
        /(?:当|若|在|取|设|将|(?<![所可])以|把|令|及|或|和|与|从|为例|等于零时)$/.test(lead)
      )
        continue;
      if (/^(?:时|且|及|或|并且|而且|和|以及|之间|的|等于|倍|个|至|到)/.test(after) && end.stop !== '。')
        continue;
      if (lead && !/[\u3400-\u9fff]/.test(lead)) continue;
      if (
        lead &&
        lead.length <= 3 &&
        extent < 34 &&
        !substitution &&
        !/(?:得|有|是|为|则|因此|故|所以|即|满足|从而|于是|[：。])$/.test(lead)
      )
        continue;
      if (
        after &&
        after.length <= 2 &&
        !(method && extent >= 24 && /^(?:[，；]?[得故有]|于是|所以|则|从而|解得|即|因此)$/.test(after))
      )
        continue;
      const intro =
        /(?:[，。；：]|到|得|为|有|是|成|写作|表示为|于是|因此|所以|从而|故|则|即|满足|如下|推出|相加|可知|可见|给出|解出|化简|可写|关系式|代入)$/.test(
          lead,
        );
      const newResult =
        /(?:求得|可得|得到|解得|即得|有|因此|得|故|所以|算得|于是|满足|可写成|可写为|给出|由此|关系式|代入|[：])$/.test(
          lead,
        );
      const resultLine =
        method &&
        ((extent >= 30 && chain && end.stop) ||
          (maxHeight >= 5.5 &&
            extent >= 14 &&
            relates &&
            /^(?:.*[为是]|.*(?:解得|得出|最终|正根|速率|河宽|时间差|大小|安培力|合场))$/.test(lead)));
      if (lead && !intro && !substitution && !resultLine && extent < 34) continue;
      // 题干和选项保留给定量，解析突出实质推导、长连等式、积分和较高的分式。
      let display = resultLine || extent >= 34 || (extent >= 26 && (relates || maxHeight >= 4 || intricate));
      if (stem) {
        display = display || (intro && extent >= 20 && (maxHeight >= 4 || chain || intricate));
        if (
          stem &&
          !newResult &&
          /(?:已知|设|折射率|波长|质量|半径|强度|常量|带电量|电荷量|长度|取值|大小|数值|常数)/.test(
            lead.slice(-10),
          ) &&
          !chain &&
          maxHeight < 4
        )
          display = false;
      } else {
        display =
          display ||
          (extent >= 19 && relates && (newResult || chain || maxHeight >= 4 || intricate)) ||
          (extent >= 13 && (chain || intricate) && maxHeight >= 3.6) ||
          (extent >= 12 && maxHeight >= 4.1 && relates && newResult) ||
          (extent >= 16 && maxHeight >= 4.8 && intro) ||
          (extent >= 21 && run.length > 1 && intro);
      }
      if (!display && !substitution) continue;
      out += paragraph(lead) + displayMath(run, tag);
      prev = end.end;
    }
    return out + paragraph(s.slice(prev));
  }
  const prose = (s) =>
    s
      .split('\n')
      .filter((p) => p.trim())
      .map(line)
      .join(method ? '' : '<br>')
      .replace(/<br>(?=<span class="display-equation)/g, '');
  if (!stem) return prose(input);
  const series = /(?:[（(]\d+[）)]\s*\$[^$\n]+\$(?:[，；。]|(?=$))\s*){2,}/g;
  let out = '',
    pos = 0;
  for (const m of input.matchAll(series)) {
    if (!/\$[^$]*(?:\\(?:frac|sqrt|int|sum|vec)|=)/.test(m[0])) continue;
    out += prose(input.slice(pos, m.index)) + formulaList(m[0]);
    pos = m.index + m[0].length;
  }
  return out + prose(input.slice(pos));
}
// 多行公式的标点跟在末行末字后，不能停在整幅 SVG 的右侧中间。
// 用真实字形边界和末行基线定位。只测量当前题用到的公式。
const punctuationOffsets = new Map();
function lastLineOffset(key) {
  if (!tex[key] || parseFloat(tex[key][2]) < 5) return null;
  if (!punctuationOffsets.has(key)) {
    let point = null;
    const xml = tex[key][0];
    if (xml.includes('data-mml-node="mtable"')) {
      const svg = new DOMParser().parseFromString(xml, 'image/svg+xml').documentElement;
      const last = svg.querySelector(
        '[data-mml-node="math"] > [data-mml-node="mtable"]:only-child > [data-mml-node="mtr"]:last-child',
      );
      if (last) {
        svg.style.cssText = 'position:fixed;top:0;left:0;visibility:hidden;pointer-events:none';
        document.body.append(svg);
        try {
          const bounds = last.getBBox(),
            box = svg.viewBox.baseVal;
          const tr = last.transform.baseVal.consolidate()?.matrix;
          if (bounds.width && box.width && box.height) {
            point = [(bounds.x + bounds.width + (tr?.e || 0)) / box.width - 1, -(tr?.f || 0) / box.height];
          }
        } finally {
          svg.remove();
        }
      }
    }
    punctuationOffsets.set(key, point);
  }
  return punctuationOffsets.get(key);
}
function placeStops(paper) {
  for (const stop of paper.querySelectorAll('.mathrow+.eq-stop,.mathrow+.math-stop')) {
    stop.style.removeProperty('transform');
    const row = stop.previousElementSibling;
    const key = row.firstElementChild.getAttribute('alt');
    // 打印总是使用宽版公式，按字号计算偏移，避免沿用手机上的像素距离。
    const printPoint = lastLineOffset(key);
    if (printPoint) {
      const [, w, h] = tex[key];
      stop.style.setProperty(
        '--print-offset',
        'translate(' +
          Math.min(0, printPoint[0] * parseFloat(w) + 0.1) +
          'ex,' +
          printPoint[1] * parseFloat(h) +
          'ex)',
      );
    }
    const img = [...row.children].find((el) => el.getBoundingClientRect().width > 0);
    if (!img) continue;
    const point = img.classList.contains('folded') ? lastLineOffset(breaks[key]) : printPoint;
    if (!point || row.scrollWidth > row.clientWidth + 1) continue;
    const rect = img.getBoundingClientRect();
    stop.style.transform =
      'translate(' + Math.min(0, point[0] * rect.width + 1) + 'px,' + point[1] * rect.height + 'px)';
  }
}
// 对宽的行内公式检查一次自然断行。若它使上一行留下很大空隙，
// 保留该处换行，让上一行按段末行的正常字距排印。
export function settleLines(paper) {
  if (!paper || !paper.isConnected || !paper.clientWidth) return;
  paper.querySelectorAll('span.natural').forEach((el) => el.remove());
  // 依据当前栏宽实测。整行能容下原式时不改变原式，也不缩小字号。
  paper.querySelectorAll('.fit-tex').forEach((row) => row.classList.remove('fit-tex'));
  const rows = [...paper.querySelectorAll('.wrapmath')];
  rows.forEach((row) => row.classList.remove('split'));
  const overflow = (row) => row.scrollWidth > row.clientWidth + 1;
  // 使用选项内容列的实际宽度判断是否折行。
  const wide = rows.filter(overflow);
  // 同一行列中的并列条件采用相同的折行方式。
  for (const series of paper.querySelectorAll('.stem .eq-list')) {
    const items = [...series.querySelectorAll('.wrapmath')];
    if (items.some((item) => wide.includes(item))) items.forEach((item) => item.classList.add('split'));
  }
  wide.forEach((row) => row.classList.add('split'));
  // 窄屏先按算式结构折行，剩余的长式在本栏内按比例收窄，保留选项字母的固定位置。
  const selector =
    document.body.dataset.library !== 'tsinghua' ? '.mathrow' : '.choice .mathrow,.answer-option .mathrow,.answer-part .mathrow';
  const tight = [...paper.querySelectorAll(selector)].filter((row) => row.clientWidth && overflow(row));
  for (const row of tight) row.classList.add('fit-tex');
  placeStops(paper);
  const atoms = [...paper.querySelectorAll('.tex:not(.folded),.blank')].filter(
    (el) => !el.closest('.display-equation'),
  );
  if (!atoms.length) return;
  paper.classList.add('measure-lines');
  const stops = new Set(),
    range = document.createRange();
  for (const el of atoms) {
    const item = el.closest('.mathend') || el.closest('.mathrow') || el;
    if (item.matches('.mathend:has(>.split)')) continue;
    const prev = item.previousSibling;
    if (!prev || prev.nodeName === 'BR' || prev.classList?.contains('display-equation')) continue;
    const rect = item.getBoundingClientRect();
    if (rect.width < 40) continue;
    const block = item.parentElement.getBoundingClientRect();
    if (rect.left > block.left + 2) continue;
    range.selectNodeContents(prev);
    const pieces = prev.nodeType === 3 ? range.getClientRects() : prev.getClientRects();
    const last = pieces[pieces.length - 1];
    if (last && block.right - last.right > Math.max(36, block.width * 0.115)) stops.add(item);
  }
  paper.classList.remove('measure-lines');
  for (const item of stops) {
    const br = document.createElement('span');
    br.className = 'natural';
    item.before(br);
  }
}
let watchedWidth = 0;
const textReflow = new ResizeObserver(([entry]) => {
  const w = entry.target.clientWidth;
  if (w === watchedWidth) return;
  watchedWidth = w;
  settleLines(entry.target);
});
export function watchLines() {
  const paper = $('area').querySelector('.paper');
  textReflow.disconnect();
  if (!paper) return;
  watchedWidth = paper.clientWidth;
  settleLines(paper);
  textReflow.observe(paper);
}
// 题目原有的分项号只排一次。曲线编号“(2)”本身也可能是填空答案。
export function answersHTML(q) {
  const multiple = q.answers.length > 1;
  const auto = multiple && ['填空题', '简答题'].includes(q.type);
  return q.answers.map((value, i) => {
    const label = /^[（(](\d+)[）)]\s*(?=\S)/.exec(value);
    if (auto && Number(label?.[1]) !== i + 1) value = '(' + (i + 1) + ') ' + value;
    return typeset(value, multiple ? 'numbered' : 'answer');
  }).join('<br>');
}

// 以图和所在段的文字定位，避免题目重排、解析增删段落后错位。
// 没有明确对应步骤的总览图仍放在开头。同一张图可以用于不同试卷。
const beforeStep = new Map([
  ['v329', '根据旋转矢量图'], ['v330', '或者根据旋转矢量图'], ['v331', '根据旋转矢量图'],
  ['v333', '图中质点先到达'], ['v334', '为相位差'], ['v338', '及初位移'],
  ['v342', '从旋转矢量图看'], ['s2_3022a', '分别对应'], ['solmech103', '旋转振幅矢量逆时针'],
  ['v356', '等压线在最上方'], ['v363', '取电荷元'], ['v364', '取图中所示窄条'],
  ['v367', '再求半圆弧'], ['v370', '为从底面向上量的纬度角'],
  ['s09a_image18', '再取一个跨过地表'], ['s09a_image24', '板间电势曲线'],
  ['s09a_image71', '如图作矩形'], ['v384', '曲线的最低点'],
  ['v387', '如俯视图所示'], ['v388', '故只有径向速度'], ['v390', '如上图'],
  ['optp8-19a', '一个周期为'], ['optp22-47a', '可进一步标出谱线'],
  ['optp22-52a', '按末态分组'], ['ex04well1', '图中各曲线'], ['ex14a', '图中从上到下'],
  ['ex01ts', '图中先画等温段'], ['solopt160', '球面面积不同'],
]);
const afterStep = new Map([
  ['v348', '即得图示波形'], ['s2_3333a', '再各移'], ['s2_3332a', '图形向右移动'],
  ['s2_5524a', /故曲线从|画图时由/], ['s2_4706a', '沿比等温线更陡'],
  ['s2_4707a', '因挡环限制'], ['v357', '如图所示'], ['v375', '受力方向如图'],
  ['help467', '图线关于横轴翻转'], ['sol1016', '如图所示'], ['s_11-331', '以径向直段连接'],
  ['v389', '图线如图所示'], ['v378', '图像为矩形波'], ['s13a_image1', '两个矩形脉冲'],
  ['solheat-potential', '按玻耳兹曼分布'], ['elem-th-column', '按玻耳兹曼分布'],
  ['elem-th-pipe', '稳态下的传热功率'], ['solheat-thermal', '半径越大'],
]);
function figurePosition(lines, path, single) {
  const name = path.split('/').pop().replace(/\.svg$/, '');
  const before = beforeStep.get(name);
  const after = afterStep.get(name);
  const target = before || after;
  if (target) {
    const i = lines.findIndex((s) => typeof target === 'string' ? s.includes(target) : target.test(s));
    if (i >= 0) return before ? i : i + 1;
  }
  if (single || name === 'v366') {
    const i = lines.findIndex((s) => /如下图|图如下所示|以下旋转矢量图/.test(s));
    if (i >= 0) return i + 1;
  }
  return 0;
}
export function explanationHTML(q) {
  const images = q.solution_figures || [];
  if (!images.length) return typeset(q.explanation, 'method');
  const lines = q.explanation.split('\n');
  const groups = new Map();
  images.forEach((path, index) => {
    const at = figurePosition(lines, path, images.length === 1);
    if (!groups.has(at)) groups.set(at, []);
    groups.get(at).push(index);
  });
  let html = '', start = 0;
  for (const at of [...groups.keys()].sort((a, b) => a - b)) {
    if (at > start) html += typeset(lines.slice(start, at).join('\n'), 'method');
    html += figure(q, 'solution_figure', groups.get(at));
    start = at;
  }
  return html + typeset(lines.slice(start).join('\n'), 'method');
}
