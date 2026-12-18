import { packs } from './manifest.js';
import { createSearch } from './search.js';
import { makeIndex, query } from './indexing.js';

const libraries = new Map(), sheets = new Map(), records = new Map();
const inFlight = new Map(), urls = new Map();
let guest, catalog, client;
async function unpack(bytes, expected) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  if (Array.from(hash, b => b.toString(16).padStart(2,'0')).join('') !== expected)
    throw Error('题库文件校验失败，请刷新网页或联系管理员更新资源。');
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).json();
}
function load(part) {
  if (!inFlight.has(part)) inFlight.set(part, (async()=>{
    const { filename, hash } = packs[part];
    let bytes;
    if (part === 'guest') {
      const response = await fetch(new URL(filename,import.meta.url));
      if (!response.ok) throw Error('无法读取力学题库，请检查网页部署目录。');
      bytes = await response.arrayBuffer();
    } else {
      if (!client) throw Error('请先登录。');
      const {data,error} = await client.storage.from('qinggewu').download(filename);
      if (error) throw Error('登录后题库加载失败，请检查网络、账号权限和私有题库文件。');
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
export async function openBank(authClient) {
  client=authClient;
  [guest,catalog] = await Promise.all([load('guest'),client?load('catalog'):null]);
  const {meta,aliases}=catalog||guest;
  const all=catalog?guest.rows.concat(catalog.rows):guest.rows;
  for (const q of all) records.set(q.id,q);
  for (const lib of meta.libraries) {
    const rows=all.filter(q=>q.slug===lib.slug).sort((a,b)=>a.number-b.number);
    let lookup;
    libraries.set(lib.slug,{index:makeIndex(lib,rows),lookup(term){
      if (!term.trim()) return {matches:()=>true};
      lookup??=createSearch(lib.slug,rows,lib.slug==='tsinghua'?aliases:{},lib.papers);
      return lookup(term);
    }});
    for(const paper of lib.papers||[]) {
      const set=rows.filter(q=>q.paper===paper.id).sort((a,b)=>Number(a.no)-Number(b.no));
      sheets.set(paper.id,{index:makeIndex(lib,set),rows:set});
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
  const pack=guest.rows.includes(question)? guest : await load(question.slug);
  return {question,math:pack.math};
}
export async function getPaper(id){
  const paper=catalog?.papers.find(p=>p.id===Number(id));
  if(!paper) throw Error('无法读取这份试卷，请检查登录状态。');
  const questions=sheets.get(paper.id).rows;
  return {paper,questions,math:(await load('exams')).math};
}
