const fs=require('fs');
const code=fs.readFileSync(process.argv[2]+'/nodes/collect-existing.js','utf8');
const slugs=fs.readFileSync(process.argv[2]+'/fixtures/existing-slugs.txt','utf8').trim().split('\n');
const topics=process.argv.slice(3);
const run=(topic, list)=>{
  const fn=new Function('$input','$','return (function(){'+code+'})();');
  const $=n=>{ if(n==='Find First Pending Topic') return {first:()=>({json:{topic,colA:'Topic',colB:'Status'}})}; if(n==='Read Wady Topics') return {all:()=>[]}; };
  return fn({all:()=>list.map(s=>({json:{name:s+'.md'}}))},$)[0].json;
};
if(topics.length){ for(const t of topics){const r=run(t,slugs); console.log(r.isDuplicate, r.duplicateOf, r.duplicateReason,'<=',t);} }
else for(const s of slugs){ const r=run(s.replace(/-/g,' '), slugs.filter(x=>x!==s)); if(r.isDuplicate) console.log(s,'~',r.duplicateOf,r.duplicateReason); }
