'use strict';
const fs=require('node:fs'), path=require('node:path'), crypto=require('node:crypto');
const BASE=(process.env.PAGES_BASE_URL||'https://jhdez171108-bit.github.io/-JinchonicAddons/').replace(/\/?$/,'/');
const OUT=path.resolve('dist'), CAT='jinchonic-live-01-00-eventos-deportivos', GROUP='00 - EVENTOS DEPORTIVOS', TTL=86400000;
function save(p,v){const f=path.join(OUT,p);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,typeof v==='string'?v:JSON.stringify(v)+'\n');}
async function get(p){let last;for(let attempt=0;attempt<6;attempt++){try{const r=await fetch(new URL(p,BASE),{signal:AbortSignal.timeout(30000)});if(r.ok){const v=await r.json();save(p,v);return v;}last=Error(p+' HTTP '+r.status);if(r.status!==429&&r.status<500)throw last;}catch(e){last=e;if(!/HTTP 429|HTTP 5\d\d|fetch failed|timed out|abort/i.test(String(e)))throw e;}if(attempt<5)await new Promise(resolve=>setTimeout(resolve,1000*Math.pow(2,attempt)));}throw last;}
async function main(){
if(process.argv[2]==='expire'){
  try { const probe=await fetch(new URL('events-state.json',BASE),{signal:AbortSignal.timeout(10000)}); if(!probe.ok){console.log('changed=false');return;} const s=await probe.json(); if(!s?.publishedAt||s.expired||Date.now()-Date.parse(s.publishedAt)<TTL){console.log('changed=false');return;} } catch { console.log('changed=false'); return; }
}
fs.rmSync(OUT,{recursive:true,force:true});fs.mkdirSync(OUT,{recursive:true});
const manifest=await get('manifest.json');const ix=manifest.catalogs.findIndex(c=>c.id===CAT&&c.name===GROUP);if(ix<0)throw Error('No existe la categoría independiente en el manifiesto publicado.');
const cats=[];for(const c of manifest.catalogs)cats.push(await get('catalog/tv/'+c.id+'.json'));const permanentOpps=[...new Map((cats[ix].metas||[]).filter(m=>/^OPP[1-5]$/i.test(String(m.name||'').trim())).map(m=>[String(m.name).trim().toUpperCase(),m])).values()];
const metas=cats.flatMap(c=>c.metas||[]);let cursor=0;const workers=Array.from({length:2},async()=>{while(cursor<metas.length){const m=metas[cursor++];await Promise.all([get('meta/tv/'+m.id+'.json'),get('stream/tv/'+m.id+'.json')]);}});await Promise.all(workers);
for(const p of ['index.html','.nojekyll','build-info.json','events-state.json']){try{const r=await fetch(new URL(p,BASE));if(r.ok)save(p,await r.text());}catch{}}
let state=null;try{state=JSON.parse(fs.readFileSync(path.join(OUT,'events-state.json'),'utf8'));}catch{}
if(process.argv[2]==='expire'){if(!state?.publishedAt||Date.now()-Date.parse(state.publishedAt)<TTL||state.expired){console.log('changed=false');return;}cats[ix].metas=permanentOpps;save('catalog/tv/'+CAT+'.json',cats[ix]);save('events-state.json',{...state,expired:true,expiredAt:new Date().toISOString()});console.log('changed=true');return;}
const raw=fs.readFileSync('site-data/events.m3u','utf8');const lines=raw.split(/\r?\n/);const entries=[];let name='';for(const line0 of lines){const line=line0.trim();const h=line.match(/^#EXTINF:[^,]*,(.+)$/);if(h){name=h[1].trim();continue;}if(/^https?:\/\//i.test(line)&&name&&(/\bvs\.?\b/i.test(name)||/^OPP\d+$/i.test(name)||/^WWE\b/i.test(name)))entries.push({name,url:line});}
const unique=[...new Map(entries.filter(e=>!/^OPP[1-5]$/i.test(e.name)).map(e=>[e.name+'\0'+e.url,e])).values()];const valid=unique;
cats[ix].metas=[...permanentOpps,...valid.map(e=>{const id='jinchonic-event-'+crypto.createHash('sha256').update(e.name+'\0'+e.url).digest('hex').slice(0,24);const meta={id,type:'tv',name:e.name,posterShape:'square',description:'Evento deportivo · válido durante 24 horas',genres:[GROUP]};save('meta/tv/'+id+'.json',{meta});save('stream/tv/'+id+'.json',{streams:[{title:'JINCHONIC ADDONS GOLD',url:e.url}]});return meta;})];
save('catalog/tv/'+CAT+'.json',cats[ix]);save('events-state.json',{publishedAt:new Date().toISOString(),expiresAt:new Date(Date.now()+TTL).toISOString(),eventCount:valid.length,permanentOppCount:permanentOpps.length});console.log('changed=true; publicados '+valid.length+' eventos; manifiesto y catálogos restantes intactos.');
}
main().catch(e=>{console.error(e);process.exit(1);});