import { record } from './bank.js';
import { $ } from './common.js';
import { user, json, changedProgress, onProgress } from './api.js';

const state = Object.create(null);
export const get = q => (state[q.id] ??= { revision:0 });
const changes = new EventTarget();
export const onListsChanged = fn => changes.addEventListener('change',fn);
export const onAnswerChange = fn => changes.addEventListener('answer',e=>fn(e.detail));

export function savedLists() {
  const favorites = [], mistakes = [];
  for (const [id,v] of Object.entries(state)) {
    if (!record(id)) continue;
    if (v.fav) favorites.push(id);
    if (v.wrong) mistakes.push(id);
  }
  return {favorites,mistakes};
}

let watermark = 0, writing, syncing, retry, generation = 0;
const queue = [];
function status(text) {
  $('syncState').textContent = text;
}
function notice(text) {
  $('storage').textContent = text;
}
function apply(rows) {
  const answers = new Set();
  let lists = false;
  for (const row of rows) {
    const a = get(row);
    if (row.revision <= a.revision) continue;
    if (a.pick !== row.pick || a.text !== row.text || a.grade !== row.grade) answers.add(row.id);
    if (!!a.fav !== !!row.fav || !!a.wrong !== !!row.wrong) lists = true;
    Object.assign(a,row,{fav:!!row.fav,wrong:!!row.wrong});
  }
  if (lists) changes.dispatchEvent(new CustomEvent('change',{detail:'external'}));
  if (answers.size) changes.dispatchEvent(new CustomEvent('answer',{detail:answers}));
}
async function pull() {
  if (syncing || queue.length) return;
  const stamp = generation;
  syncing = true;
  try {
    const data = await json('progress?since=' + watermark);
    if (stamp !== generation || queue.length) return;
    apply(data.rows);
    watermark = data.revision;
    status('已同步');
  } finally { syncing = false; }
}
export function refresh() {
  if (document.hidden) return;
  if (queue.length) return flush();
  pull().catch(()=>status('连接中断'));
}
const guestKey = 'qinggewu.guest.v1:'+location.pathname.replace(/[^/]*$/,'');
export async function initProgress() {
  if (!user) {
    try {
      const rows = JSON.parse(localStorage.getItem(guestKey) || '{}');
      for (const [id,a] of Object.entries(rows)) {
        if (/^[\w.-]+$/.test(id) && a && typeof a === 'object') state[id]=a;
      }
      status('仅本机');
    } catch { status('仅本页'); }
    return;
  }
  await pull();
  onProgress(refresh);
  document.addEventListener('visibilitychange',refresh);
  window.addEventListener('focus',refresh);
  window.addEventListener('online',refresh);
  setInterval(refresh,90000);
  window.addEventListener('beforeunload',e=>{
    if (queue.length) { e.preventDefault(); e.returnValue = ''; }
  });
}

// 按操作顺序提交。只合并尚未发出的同题草稿，提交和清除始终单独处理。
export function save(operation) {
  if (!user) {
    try {
      const active = Object.entries(state).filter(([,a])=>a.pick||a.grade||a.text||a.fav||a.wrong);
      localStorage.setItem(guestKey, JSON.stringify(Object.fromEntries(active)));
      status('仅本机');
    } catch { status('仅本页'); notice('浏览器存储不可用，游客记录仅在本次打开期间保留。'); }
    return;
  }
  generation++;
  const last = queue.at(-1);
  if (operation.op === 'draft' && last?.op === 'draft' && last.id === operation.id && !last.sent) {
    Object.assign(last,operation);
  } else queue.push({...operation,request:crypto.randomUUID()});
  status('保存中…');
  flush();
}
export function saveFlag(q,key) {
  save({op:key,id:q.id,value:get(q)[key]});
  announceLists();
}
export const announceLists = () => changes.dispatchEvent(new Event('change'));

async function sendAll() {
  while (queue.length) {
    const job = queue[0];
    if (!job.sent) {
      for (const item of job.items || [job]) item.revision = get(item).revision;
      job.sent = true;
    }
    try {
      const {results} = await json('progress',job);
      for (const row of results) Object.assign(get(row), {revision:row.revision,updated:row.updated,days:row.days});
      queue.shift();
      changedProgress();
    } catch (error) {
      if (!error.status || error.status===429 || error.status >= 500) {
        status('待同步');
        notice('暂时无法保存，请保持页面打开，恢复连接后会自动重试。');
        retry = setTimeout(flush,4000);
        return;
      }
      // 相同题目在另一设备已被更新，停止覆盖，重新读取该账号的记录。
      const stale = new Set((job.items || [job]).map(q=>q.id));
      queue.shift();
      for (let i=queue.length-1;i>=0;i--) {
        const pending = queue[i];
        if (pending.items) pending.items = pending.items.filter(item=>!stale.has(item.id));
        if (pending.items ? !pending.items.length : stale.has(pending.id)) queue.splice(i,1);
      }
      for (const id of stale) get({id}).revision = -1;
      watermark = 0;
      notice(error.message);
      continue;
    }
  }
  if ($('storage').textContent.startsWith('暂时无法保存')) notice('');
  status('已同步');
}
export function flush() {
  clearTimeout(retry);
  if (!writing && queue.length) {
    writing = sendAll().finally(()=>{
      writing = null;
      if (!queue.length && watermark === 0) refresh();
    });
  }
  return writing;
}
export async function saved() {
  await flush();
  if (queue.length) throw Error('尚有未同步的记录，请在连接恢复后重试。');
}

export const progressRows=()=>Object.entries(state);
