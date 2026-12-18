import { record } from './bank.js';
import { progressRows } from './progress.js';
const day = time => new Date(time+28800000).toISOString().slice(0,10);
export function learning(meta,rows=progressRows()) {
  const stats=meta.libraries.map(({name,slug,count})=>({name,slug,count,done:0,correct:0}));
  const days=Array.from({length:28},(_,i)=>({day:day(Date.now()-(27-i)*86400000),total:0}));
  const chapters=new Map(),tags=new Map(),recent=[];
  let fav=0, wrong=0;
  function count(map,name,ok){
    if(!map.has(name))map.set(name,{name,done:0,correct:0});
    const b=map.get(name);b.done++;if(ok)b.correct++;
  }
  for (const [id,r] of rows.sort((a,b)=>(b[1].updated||0)-(a[1].updated||0))){
    const q=record(id);
    if(!q)continue;
    const book=stats.find(b=>b.slug===q.slug);
    if (r.fav) fav++;
    if (r.wrong) wrong++;
    if (r.updated&&recent.length<6) recent.push({id,slug:q.slug,title:q.title,grade:r.grade,
      label:q.paper?q.source_topic+' · 第'+q.no+'题':book.name+' · '+String(q.number).padStart(4,'0')});
    for(const d of days)if(r.days?.includes(d.day))d.total++;
    if (!r.grade)continue;
    const ok=r.grade==='correct';
    book.done++;if(ok)book.correct++;
    count(chapters,q.chapter,ok);
    for(const tag of q.knowledge)count(tags,tag,ok);
  }
  const weak=[...tags.values()].filter(t=>t.done>t.correct)
    .sort((a,b)=>a.correct/a.done-b.correct/b.done||b.done-a.done).slice(0,6);
  return {stats,recent,chapters:[...chapters.values()],weak,fav,wrong,days};
}
