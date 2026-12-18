import { packs } from './manifest.js';
import { createSearch } from './search.js';
import { makeIndex, query } from './indexing.js';

const libraries = new Map(), sheets = new Map(), records = new Map();
const inFlight = new Map(), urls = new Map();
let guest, catalog, client;
async function unpack(bytes, expected) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  if (Array.from(hash, b => b.toString(16).padStart(2,'0')).join('') !== expected)
    throw Error('题目加载不完整，请刷新后重试。');
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).json();
}
function load(part) {
  if (!inFlight.has(part)) inFlight.set(part, (async()=>{
    const { filename, hash } = packs[part];
    let bytes;
    if (part === 'guest') {
      const response = await fetch(new URL(filename,import.meta.url));
      if (!response.ok) throw Error('力学题库暂时无法打开，请刷新后重试。');
      bytes = await response.arrayBuffer();
    } else {
      if (!client) throw Error('请先登录。');
      const {data,error} = await client.storage.from('qinggewu').download(filename);
      if (error) throw Error('题库加载失败，请检查网络或重新登录。');
      bytes = await data.arrayBuffer();
    }
    const pack = await unpack(bytes,hash);
    for (const [key,svg] of Object.entries(pack.images||{})) {
      if (!urls.has(key)) urls.set(key,URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'})));
    }
    return pack;
  })().catch(e=>{inFlight.delete(part);throw e;}));
  return inFlight.get(part);
}
const archive = new Map();
export function editorRows(){return [...records.values(),...archive.values()];}
export const lookupAny=id=>records.get(id)||archive.get(id);
function mergeChanges(base,updates,meta){
  const rows=new Map(base.map(q=>[q.id,q]));
  const disciplines=new Map(meta.libraries.map(l=>[l.slug,l]));
  for(const change of updates){
    const {id,slug,number,guest:publicRow,paper,seq,removed,version,content}=change;
    if(!disciplines.has(slug)||(!client&&!publicRow))continue;
    const old=rows.get(id);
    if(removed&&!content&&!old){rows.delete(id);continue;}
    const q={figures:[],solution_figures:[],option_figures:{},...old,...content,
      id,slug,number,version,removed,publicRow};
    const lib=disciplines.get(slug);
    const chapter=lib.catalog.find(c=>c.title===q.chapter);
    if(!chapter||!chapter.sections.some(s=>s.title===q.sections?.[0]))throw Error('题目目录已更新，请刷新页面。');
    if(content){
      q.topic=q.knowledge[0];
      if(q.type!=='选择题'||old?.answers[0]!==q.answers[0]||old?.options[q.answers[0]]!==q.options[q.answers[0]]) delete q.answerOption;
      if(q.type!=='选择题')q.option_figures={};
    }
    if(paper){
      q.paper=paper;q.no=seq;
      q.source_topic=lib.papers.find(p=>p.id===paper).title;
    }else q.source_topic=slug==='tsinghua'?chapter.subject:lib.name;
    if(removed){rows.delete(id);archive.set(id,q);}else rows.set(id,q);
  }
  return [...rows.values()];
}
export async function openBank(authClient,updates=[]) {
  client=authClient;
  let changes;
  [guest,catalog,changes] = await Promise.all([load('guest'),client?load('catalog'):null,updates]);
  for(const m of [libraries,sheets,records,archive])m.clear();
  const {aliases}=catalog||guest;
  const meta=structuredClone((catalog||guest).meta);
  const all=mergeChanges(catalog?guest.rows.concat(catalog.rows):guest.rows,changes,meta);
  for (const q of all) records.set(q.id,q);
  for (const lib of meta.libraries) {
    const rows=all.filter(q=>q.slug===lib.slug).sort((a,b)=>a.number-b.number);
    lib.count=rows.length;
    let lookup;
    libraries.set(lib.slug,{index:makeIndex(lib,rows),lookup(term){
      if (!term.trim()) return {matches:()=>true};
      lookup??=createSearch(lib.slug,rows,lib.slug==='tsinghua'?aliases:{},lib.papers);
      return lookup(term);
    }});
    for(const paper of lib.papers||[]) {
      const set=rows.filter(q=>q.paper===paper.id).sort((a,b)=>Number(a.no)-Number(b.no));
      paper.count=set.length;
      const detail=catalog.papers.find(p=>p.id===paper.id);
      const sheet={...detail,count:set.length};
      if(changes.some(c=>c.paper===paper.id))sheet.total=paper.total=set.reduce((a,q)=>a+(Number(q.score)||0),0);
      sheets.set(paper.id,{index:makeIndex(lib,set),rows:set,paper:sheet});
    }
  }
  return meta;
}
export const glyphs=()=>guest.glyphs;
export const record=id=>records.get(id);
export const assetUrl=path=>urls.get(path)||'';
export async function search(slug,params={}) {
  const clean=Object.fromEntries(Object.entries(params).filter(([,v])=>v!=null&&v!=='').map(([k,v])=>[k,String(v)]));
  if (clean.paper && slug!=='exams') throw Error('请在考试真题中选择试卷。');
  return query(libraries,sheets,slug,clean);
}
export async function getQuestion(id){
  const question=records.get(id);
  if (!question) throw Error('未找到这道题，请检查登录状态。');
  const pack=(!client||question.publicRow||guest.rows.includes(question))? guest : await load(question.slug);
  return {question,math:pack.math};
}
export async function getPaper(id){
  const paper=sheets.get(Number(id))?.paper;
  if(!paper) throw Error('无法读取这份试卷，请检查登录状态。');
  const questions=sheets.get(paper.id).rows;
  return {paper,questions,math:(await load('exams')).math};
}
