// Reproduce by supplying the same seed. Normal ride-along controls operate the cab.
import {chromium} from '@playwright/test';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
const [origin,output,seedInput]=process.argv.slice(2);
if (!origin||!output) throw Error('Usage: node drive.mjs URL NEW_DIRECTORY [seed]');
const seed=Number(seedInput??Date.now())>>>0;
let state=seed;
function random(){state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296;}
const starts=['mission','hayes-valley','chestnut-shops','marina','north-beach','pacific-heights','inner-richmond','castro','inner-sunset','wharf','fort','ballpark'];
for(let i=starts.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[starts[i],starts[j]]=[starts[j],starts[i]];}
await mkdir(output);
const browser=await chromium.launch({channel:'chrome'});
try {
  const page=await browser.newPage({viewport:{width:960,height:600},deviceScaleFactor:1});
  const runs=[];
  for(const [index,start] of starts.slice(0,4).entries()){
    const weather=['clear','night','clear','dusk'][index];
    const routeSeed=(seed+index)>>>0;
    await page.addInitScript(s=>{Math.random=()=>((s=(Math.imul(s,1664525)+1013904223)>>>0)/4294967296);},routeSeed);
    const url=new URL(origin);
    url.search=new URLSearchParams({view:start,weather,perf:'1'});
    await page.goto(url.href);
    await page.waitForFunction(()=>window.__waterfront?.info().mode==='intro',null,{timeout:120000});
    await page.locator('#tour').click();
    const run={start,weather,routeSeed,frames:[],trace:[]};
    runs.push(run);
    let previous,metres=0;
    const begun=Date.now();
    while(Date.now()-begun<70000 && run.frames.length<4){
      const s=await page.evaluate(()=>{
        const v=window.__waterfront.info();
        return {tick:v.simTick,x:v.car.x,z:v.car.z,y:v.car.y,grounded:v.car.grounded,speed:v.car.speed,
          p95Ms:v.p95,fps:v.fps,contact:v.car.hits,waiting:v.waitingFor,place:document.getElementById('place').textContent,mode:v.mode};
      });
      if(s.mode!=='tour')throw Error('Tour exited at '+start);
      if(previous)metres+=Math.hypot(s.x-previous.x,s.z-previous.z);
      previous=s;run.trace.push(s);
      if(!run.frames.length || metres>=run.frames.length*22){
        const image=start+'-'+run.frames.length+'.jpg';
        await page.screenshot({path:path.join(output,image),quality:90});
        run.frames.push({...s,image,metres});
      }
      await page.waitForTimeout(180);
    }
    run.metres=metres;
    run.complete=run.frames.length===4;
    console.log(start,Math.round(metres),run.frames.length);
    await writeFile(path.join(output,'drives.json'),JSON.stringify({seed,runs},null,2));
  }
  const incomplete=runs.filter(run=>!run.complete).map(run=>run.start);
  if(incomplete.length) throw Error('Drives stopped short: '+incomplete.join(', '));
}finally{await browser.close();}
