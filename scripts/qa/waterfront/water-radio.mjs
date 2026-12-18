import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
import {mkdir, writeFile} from 'node:fs/promises';
import path from 'node:path';

const [origin,output]=process.argv.slice(2);
if(!origin||!output)throw Error('Supply the candidate URL and a new results directory.');
await mkdir(output);
const browser=await chromium.launch({channel:'chrome'});
try {
  const page=await browser.newPage({viewport:{width:960,height:600}});
  // Bay FM is off by default and remembers the player's choice: this check needs it on.
  await page.addInitScript(()=>{try{localStorage.setItem('bayFmOn','1');}catch{}});
  const errors=[], results=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('response',r=>{if(r.status()>=400 && r.url().startsWith(origin))errors.push(r.status()+' '+r.url());});
  for(const view of ['palace-lagoon-bank','ocean-beach-shore']){
    const url=new URL(origin);url.search=new URLSearchParams({view,perf:'1',weather:'clear',cab:'convertible'});
    await page.goto(url.href);await page.locator('#drive').click({timeout:90000});
    await page.waitForFunction(()=>window.__waterfront?.info().mode==='driver');
    // Sample the rendered state every frame so screenshots never hide a blink from the check.
    await page.evaluate(()=>{
      window.waterTrace=[];
      const sample=()=>{
        const v=window.__waterfront.info(),c=v.waterCrash;
        window.waterTrace.push({phase:c.phase,age:c.age,visible:c.visible,flash:c.flash,id:c.event?.id,x:v.car.x,y:v.car.y,z:v.car.z});
        if(window.waterTrace.length<3000)requestAnimationFrame(sample);
      };sample();
    });
    await page.keyboard.down('w');
    await page.waitForFunction(()=>window.__waterfront.info().waterCrash.phase==='burst',null,{timeout:16000});
    await page.keyboard.up('w');
    const event=await page.evaluate(()=>window.__waterfront.info().waterCrash.event);
    await page.waitForFunction(()=>window.__waterfront.info().waterCrash.age>.36);
    await page.screenshot({path:path.join(output,view+'-impact.jpg'),quality:90});
    await page.waitForFunction(()=>window.waterTrace.some(s=>s.flash===3)&&window.__waterfront.info().waterCrash.phase==='driving');
    const trace=await page.evaluate(()=>window.waterTrace);
    const flashes=trace.filter(s=>s.phase==='flashing'), last=trace.at(-1);
    const metres=Math.hypot(event.hit.x-last.x,event.hit.z-last.z);
    assert(Math.abs(metres-12.192)<1,'Respawn distance '+metres);
    for(const i of [1,2,3])assert(flashes.some(s=>s.flash===i&&s.visible)&&flashes.some(s=>s.flash===i&&!s.visible),'Missing visible/off pair '+i);
    assert.equal(new Set(trace.map(s=>s.id).filter(Boolean)).size,1);
    await page.screenshot({path:path.join(output,view+'-recovered.jpg'),quality:88});
    await page.waitForFunction(()=>{const v=window.__waterfront.info().radio;return v?.playing && v.elapsed>1 && v.spokenCount>0;},null,{timeout:24000});
    const first=await page.evaluate(()=>window.__waterfront.info().radio);
    await page.locator('#menu').click();await page.locator('#next-track').click();
    await page.waitForFunction(old=>{const r=window.__waterfront.info().radio;return r.playing&&r.title!==old&&r.elapsed>.2;},first.title);
    const next=await page.evaluate(()=>window.__waterfront.info().radio);
    results.push({view,event,metres,flashes:[...new Set(flashes.map(s=>s.flash))],first,next,errors:[...errors]});
    await writeFile(path.join(output,view+'.json'),JSON.stringify({trace,results:results.at(-1)},null,2));
  }
  const businessBreaks=[];
  for(const sight of ['y-combinator','rh-san-francisco','corgi-cafe','capital-one-cafe']){
    const url=new URL(origin);
    url.search=new URLSearchParams({sight,perf:'1',weather:'clear'});
    await page.goto(url.href);
    await page.locator('#drive').click({timeout:90000});
    try {
      await page.waitForFunction(id=>window.__waterfront.info().radio?.lastBreak===id,sight,{timeout:15000});
    } catch(error) {
      const state=await page.evaluate(()=>{const {car,radio}=window.__waterfront.info();return {x:car.x,z:car.z,radio};});
      throw new Error('Missing Bay FM break at '+sight+' '+JSON.stringify(state),{cause:error});
    }
    const radio=await page.evaluate(()=>window.__waterfront.info().radio);
    assert(radio.playing && radio.elapsed>0);
    businessBreaks.push({sight,radio});
    await writeFile(path.join(output,'business-breaks.json'),JSON.stringify(businessBreaks,null,2));
  }
  assert(!errors.length,errors.join('\n'));await writeFile(path.join(output,'results.json'),JSON.stringify(results,null,2));
} finally {await browser.close();}
