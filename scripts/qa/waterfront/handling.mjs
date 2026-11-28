import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';

const [origin,output] = process.argv.slice(2);
if(!origin || !output) throw Error('Supply the candidate URL and the result file.');
const browser=await chromium.launch({channel:'chrome'});
try {
  const page=await browser.newPage({viewport:{width:960,height:600}});
  const url=new URL(origin);
  url.search=new URLSearchParams({view:'marina',weather:'clear',perf:'1',cab:'convertible'});
  await page.addInitScript(()=>{let seed=159;Math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);});
  await page.goto(url.href);
  await page.locator('#drive').click({timeout:90000});
  const sample=()=>page.evaluate(()=>{
    const v=window.__waterfront.info(), c=v.car;
    return {tick:v.simTick,x:c.x,z:c.z,speed:c.speed,heading:c.heading,sideSpeed:c.lateral,yawRate:c.yawRate,hits:c.hits};
  });
  async function ticks(duration) {
    const start=(await sample()).tick;
    await page.waitForFunction(end=>window.__waterfront.info().simTick>=end,start+duration,{polling:'raf',timeout:10000});
    return sample();
  }
  const start=await sample();
  await page.keyboard.down('s');
  await page.waitForFunction(()=>window.__waterfront.info().car.speed < -7,null,{polling:'raf',timeout:6000});
  const backing=await sample();
  await page.keyboard.down('d');
  const turned=await ticks(38);
  await page.keyboard.up('d');
  await page.keyboard.up('s');
  const settled=await ticks(75);
  const delta=turned.heading-backing.heading;
  const turnDegrees=Math.atan2(Math.sin(delta),Math.cos(delta))*180/Math.PI;
  await writeFile(output,JSON.stringify({start,backing,turned,settled,turnDegrees},null,2));
  assert(turnDegrees < -12,'Cab failed to whip in reverse: '+turnDegrees);
  assert(Math.abs(settled.sideSpeed)<.5 && Math.abs(settled.yawRate)<.09,'Cab kept sliding after release');
  assert.equal(settled.hits,start.hits,'Unexpected impact during the maneuver');
} finally {await browser.close();}
